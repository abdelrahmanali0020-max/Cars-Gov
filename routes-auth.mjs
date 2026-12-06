import { HttpError, bad, unauth, verifyPassword, hashPassword, DUMMY_HASH, signJwt, randomToken, sha256, passwordProblem, normText } from './util.mjs';

const ACCESS_TTL = 15 * 60;          // ثوانٍ
const REFRESH_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_FAILS = 5; const LOCK_MIN = 15;

export function registerAuth(A) {
  const { db, cfg } = A;
  const cookieAttrs = (maxAge) => `Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cfg.secureCookies ? '; Secure' : ''}`;
  const publicUser = (u) => ({ id: u.id, username: u.username, full_name: u.full_name, role: u.role, center_id: u.center_id, center_name: u.center_name, must_change_password: u.must_change_password, perms: [...u.perms] });
  const accessFor = (u) => signJwt({ sub: u.id, tv: u.token_version, p: 'acc' }, cfg.jwtSecret, ACCESS_TTL);

  async function issueRefresh(t, userId, family) {
    const tok = randomToken(32);
    await t.q('INSERT INTO refresh_tokens(user_id, token_hash, family, expires_at) VALUES ($1,$2,$3,$4)', [userId, sha256(tok), family, new Date(Date.now() + REFRESH_TTL_MS)]);
    return tok;
  }
  const readCookie = (req, name) => { const m = (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name}=`)); return m ? m.slice(name.length + 1) : null; };

  A.route('POST', '/api/auth/login', { auth: false }, async ({ body, ip }) => {
    const username = normText(body.username).toLowerCase(); const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password || username.length > 64 || password.length > 200) throw bad('أدخل اسم المستخدم وكلمة المرور');
    const keys = [`u:${username}|${ip}`, `ip:${ip}`];
    const th = await db.q('SELECT key, fails, locked_until FROM login_throttle WHERE key IN ($1, $2)', keys);
    for (const r of th.rows) if (r.locked_until && new Date(r.locked_until) > new Date()) throw new HttpError(429, `تم إيقاف المحاولات مؤقتًا، أعد المحاولة بعد ${LOCK_MIN} دقيقة`);
    const row = await db.one('SELECT id, password_hash, active FROM users WHERE username = $1', [username]);
    const ok = await verifyPassword(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok || !row.active) {
      await db.tx(async (t) => {
        const now = Date.now();
        for (const k of keys) {
          const lim = k.startsWith('ip:') ? MAX_FAILS * 6 : MAX_FAILS;
          const r = await t.one('SELECT fails, updated_at FROM login_throttle WHERE key = $1', [k]);
          const fails = !r || now - new Date(r.updated_at).getTime() > 30 * 60_000 ? 1 : r.fails + 1;
          await t.q('INSERT OR REPLACE INTO login_throttle(key, fails, locked_until, updated_at) VALUES ($1,$2,$3,$4)', [k, fails, fails >= lim ? new Date(now + LOCK_MIN * 60_000).toISOString() : null, new Date(now).toISOString()]);
        }
        await A.audit(t, { username }, ip, 'login_failed', 'auth', row?.id ?? null, null, null, null);
      });
      throw unauth('اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    const refresh = await db.tx(async (t) => {
      await t.q('DELETE FROM login_throttle WHERE key IN ($1, $2)', keys);
      if (Math.random() < 0.05) { await t.q(`DELETE FROM refresh_tokens WHERE expires_at < $1`, [new Date(Date.now() - 86400000).toISOString()]); await t.q(`DELETE FROM login_throttle WHERE updated_at < $1`, [new Date(Date.now() - 86400000).toISOString()]); }
      await t.q(`UPDATE users SET last_login_at = ${A.NOW} WHERE id = $1`, [row.id]);
      const tok = await issueRefresh(t, row.id, randomToken(12));
      await A.audit(t, { id: row.id, username }, ip, 'login', 'auth', row.id, null, null, null);
      return tok;
    });
    A.dropUser(row.id);
    const u = await A.loadUser(row.id, (await db.one('SELECT token_version FROM users WHERE id=$1', [row.id])).token_version);
    return A.status(200, { token: accessFor(u), user: publicUser(u) }, { 'set-cookie': `rt=${refresh}; ${cookieAttrs(REFRESH_TTL_MS / 1000)}` });
  });

  // تدوير رمز التحديث: كل رمز يُستعمل مرة واحدة؛ إعادة استعمال رمز قديم (سرقة محتملة) تُبطل العائلة كلها
  A.route('POST', '/api/auth/refresh', { auth: false }, async ({ req, ip }) => {
    const tok = readCookie(req, 'rt');
    const fail = () => A.status(401, { error: 'انتهت الجلسة' }, { 'set-cookie': `rt=; ${cookieAttrs(0)}` });
    if (!tok) return fail();
    const out = await db.tx(async (t) => {
      const r = await t.one('SELECT * FROM refresh_tokens WHERE token_hash = $1', [sha256(tok)]);
      if (!r || r.revoked_at || new Date(r.expires_at) < new Date()) return null;
      if (r.used_at) {
        if (Date.now() - new Date(r.used_at).getTime() > 10_000) { await t.q(`UPDATE refresh_tokens SET revoked_at = ${A.NOW} WHERE family = $1 AND revoked_at IS NULL`, [r.family]); await A.audit(t, { id: r.user_id }, ip, 'refresh_reuse_detected', 'auth', r.user_id, null, null, null); return null; }
      } else await t.q(`UPDATE refresh_tokens SET used_at = ${A.NOW} WHERE id = $1`, [r.id]);
      return { user_id: r.user_id, next: await issueRefresh(t, r.user_id, r.family) };
    });
    if (!out) return fail();
    const tv = (await db.one('SELECT token_version FROM users WHERE id = $1', [out.user_id]))?.token_version;
    const u = tv == null ? null : await A.loadUser(out.user_id, tv);
    if (!u) return fail();
    return A.status(200, { token: accessFor(u), user: publicUser(u) }, { 'set-cookie': `rt=${out.next}; ${cookieAttrs(REFRESH_TTL_MS / 1000)}` });
  });

  A.route('POST', '/api/auth/logout', { auth: false }, async ({ req }) => {
    const tok = readCookie(req, 'rt');
    if (tok) await db.q(`UPDATE refresh_tokens SET revoked_at = ${A.NOW} WHERE family = (SELECT family FROM refresh_tokens WHERE token_hash = $1) AND revoked_at IS NULL`, [sha256(tok)]);
    return A.status(200, { ok: true }, { 'set-cookie': `rt=; ${cookieAttrs(0)}` });
  });

  A.route('GET', '/api/me', { allowMustChange: true }, async ({ user }) => publicUser(user));

  A.route('POST', '/api/me/password', { allowMustChange: true }, async ({ user, body, ip }) => {
    const cur = typeof body.current === 'string' ? body.current : ''; const nw = typeof body.new === 'string' ? body.new : '';
    const row = await db.one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    if (!(await verifyPassword(cur, row.password_hash))) throw bad('كلمة المرور الحالية غير صحيحة');
    const pr = passwordProblem(nw, user.username); if (pr) throw bad(pr);
    if (cur === nw) throw bad('كلمة المرور الجديدة يجب أن تختلف عن الحالية');
    const hash = await hashPassword(nw);
    await db.tx(async (t) => {
      // رفع token_version يُبطل كل الجلسات القديمة (رموز الدخول والتحديث)
      await t.q('UPDATE users SET password_hash = $1, must_change_password = 0, token_version = token_version + 1 WHERE id = $2', [hash, user.id]);
      await t.q(`UPDATE refresh_tokens SET revoked_at = ${A.NOW} WHERE user_id = $1 AND revoked_at IS NULL`, [user.id]);
      await A.audit(t, user, ip, 'password_change', 'user', user.id, user.center_id, null, null);
    });
    A.dropUser(user.id);
    const tv = (await db.one('SELECT token_version FROM users WHERE id = $1', [user.id])).token_version;
    const u = await A.loadUser(user.id, tv);
    const refresh = await db.tx((t) => issueRefresh(t, user.id, randomToken(12)));
    return A.status(200, { token: accessFor(u), user: publicUser(u) }, { 'set-cookie': `rt=${refresh}; ${cookieAttrs(REFRESH_TTL_MS / 1000)}` });
  });
  A.publicUser = publicUser;
}
