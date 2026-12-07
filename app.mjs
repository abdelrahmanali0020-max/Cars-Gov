import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createDb, migrate } from './db.mjs';
import { NOW_SQL } from './schema.mjs';
import { HttpError, bad, unauth, forbidden, notFound, verifyJwt, secretEqual, hashPassword, passwordProblem, randomToken } from './util.mjs';
import { DEFAULT_CENTER_USER_PERMS } from './schema.mjs';
import { registerAuth } from './routes-auth.mjs';
import { registerData } from './routes-data.mjs';
import { registerAdmin } from './routes-admin.mjs';
import { registerBreakdowns } from './routes-breakdowns.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const CSP_PAGE = "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";
export const RAW = Symbol('raw');

export async function createApp(cfg) {
  if (!cfg.jwtSecret || cfg.jwtSecret.length < 32) throw new Error('JWT_SECRET مطلوب ويجب ألا يقل عن 32 حرفًا');
  const db = cfg.db || createDb(cfg.databaseUrl, { authToken: cfg.authToken });
  await migrate(db, cfg.log || console.log);
  const tz = cfg.tz || 'Africa/Cairo';
  const A = { db, cfg: { ...cfg, tz }, routes: [], userCache: new Map(), cache: new Map(), gz: new Map() };

  // ───── مساعدات عامة ─────
  A.NOW = NOW_SQL;
  A.route = (method, pattern, opts, handler) => {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const keys = []; const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
    A.routes.push({ method, pattern, re, keys, auth: opts.auth !== false, roles: opts.roles, perm: opts.perm, handler, allowMustChange: !!opts.allowMustChange, raw: opts.raw || 0 });
  };
  A.audit = async (t, user, ip, action, entity, entityId, centerId, oldData, newData) => {
    await t.q('INSERT INTO audit_logs(user_id,username,action,entity,entity_id,center_id,old_data,new_data,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [user?.id ?? null, user?.username ?? null, action, entity, entityId == null ? null : String(entityId), centerId ?? null, oldData ? JSON.stringify(oldData) : null, newData ? JSON.stringify(newData) : null, ip || null]);
  };
  A.cached = async (key, ttlMs, fn) => {
    const hit = A.cache.get(key);
    if (hit && hit.exp > Date.now()) return hit.v;
    const v = await fn();
    A.cache.set(key, { v, exp: Date.now() + ttlMs });
    return v;
  };
  A.invalidate = (prefix) => { for (const k of A.cache.keys()) if (k.startsWith(prefix)) A.cache.delete(k); };
  A.dropUser = (id) => A.userCache.delete(id);

  // ───── المستخدم الحالي (مع الصلاحيات) ─────
  async function loadUser(id, tv) {
    const c = A.userCache.get(id);
    if (c && c.exp > Date.now() && c.u.token_version === tv) return c.u;
    const u = await db.one(`SELECT u.id, u.username, u.full_name, u.role, u.center_id, u.active, u.token_version, u.must_change_password, u.last_login_at, c.name AS center_name
      FROM users u LEFT JOIN centers c ON c.id = u.center_id WHERE u.id = $1`, [id]);
    if (!u || !u.active || u.token_version !== tv) { A.userCache.delete(id); return null; }
    u.active = true; u.must_change_password = !!u.must_change_password;
    const p = await db.q('SELECT permission FROM user_permissions WHERE user_id = $1', [id]);
    u.perms = new Set(u.role === 'super_admin' ? ['records.create', 'records.edit', 'records.delete', 'records.export'] : p.rows.map((r) => r.permission));
    A.userCache.set(id, { u, exp: Date.now() + 3000 });
    return u;
  }
  A.loadUser = loadUser;
  A.authenticate = async (req) => {
    const h = req.headers.authorization || '';
    const tok = h.startsWith('Bearer ') ? h.slice(7) : null;
    const pl = tok && verifyJwt(tok, cfg.jwtSecret);
    if (!pl || pl.p !== 'acc') throw unauth();
    const u = await loadUser(pl.sub, pl.tv);
    if (!u) throw unauth('انتهت الجلسة');
    return u;
  };

  // ───── حد معدل الطلبات (ذاكرة) ─────
  const hits = new Map();
  A.rateLimit = (key, max, windowMs) => {
    const now = Date.now(); let e = hits.get(key);
    if (!e || e.reset < now) { e = { n: 0, reset: now + windowMs }; hits.set(key, e); }
    if (++e.n > max) throw new HttpError(429, 'محاولات كثيرة، أعد المحاولة بعد قليل');
  };
  const sweep = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60_000); sweep.unref();

  A.clientIp = (req) => {
    if (cfg.trustProxy) {
      const x = req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
      if (x) return x.slice(0, 64);
    }
    return (req.socket.remoteAddress || '').slice(0, 64);
  };

  async function readBody(req, max) {
    const ct = req.headers['content-type'] || '';
    if (!ct.includes('application/json')) { if (Number(req.headers['content-length'] || 0) === 0) return {}; throw bad('نوع المحتوى غير مدعوم'); }
    const chunks = []; let size = 0;
    for await (const ch of req) { size += ch.length; if (size > max) throw new HttpError(413, 'حجم الطلب كبير جدًا'); chunks.push(ch); }
    if (!size) return {};
    try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (v === null || typeof v !== 'object' || Array.isArray(v)) throw 0; return v; } catch { throw bad('صيغة الطلب غير صحيحة'); }
  }

  async function readRaw(req, max) {
    if (Number(req.headers['content-length'] || 0) > max) throw new HttpError(413, 'حجم الملف أكبر من المسموح');
    const chunks = []; let size = 0;
    for await (const ch of req) { size += ch.length; if (size > max) throw new HttpError(413, 'حجم الملف أكبر من المسموح'); chunks.push(ch); }
    return Buffer.concat(chunks);
  }

  const baseHeaders = (res, csp) => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (cfg.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  };

  function serveStatic(req, res, pathname) {
    const end = (code, msg = '') => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end(msg); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'Method not allowed');
    const dir = path.resolve(cfg.publicDir || 'public');
    let rel; try { rel = decodeURIComponent(pathname); } catch { return end(400, 'Bad request'); }
    if (rel.includes('\0') || rel.split(/[\\/]/).some((s) => s.startsWith('.'))) return end(404, 'Not found');
    if (rel === '/') rel = '/index.html';
    let file = path.resolve(dir, `.${path.normalize(`/${rel}`)}`);
    if (file !== dir && !file.startsWith(dir + path.sep)) return end(403, 'Forbidden');
    let st = null; try { st = fs.statSync(file); } catch { /* مفقود */ }
    if (!st || st.isDirectory()) {
      if (path.extname(rel)) return end(404, 'Not found');
      file = path.join(dir, 'index.html'); try { st = fs.statSync(file); } catch { return end(404, 'Not found'); }
    }
    const ext = path.extname(file); const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const hdr = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'public, max-age=300, stale-while-revalidate=3600', etag, vary: 'accept-encoding' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, hdr); return res.end(); }
    const zipable = ['.html', '.js', '.css', '.json', '.svg', '.webmanifest'].includes(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (zipable && req.method === 'GET') {
      let c = A.gz.get(file); if (!c || c.etag !== etag) { c = { etag, buf: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) }; A.gz.set(file, c); }
      res.writeHead(200, { ...hdr, 'content-encoding': 'gzip', 'content-length': c.buf.length }); return res.end(c.buf);
    }
    res.writeHead(200, { ...hdr, 'content-length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
    const isApi = url.pathname.startsWith('/api/');
    baseHeaders(res, isApi ? "default-src 'none'; frame-ancestors 'none'" : CSP_PAGE);
    if (!isApi) return serveStatic(req, res, url.pathname);
    const send = (status, data, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(data)); };
    try {
      let route = null; let m = null;
      for (const r of A.routes) { if (r.method !== req.method) continue; m = r.re.exec(url.pathname); if (m) { route = r; break; } }
      if (!route) throw notFound('المسار غير موجود');
      const ip = A.clientIp(req);
      A.rateLimit(`ip:${ip}`, cfg.rateLimitIp ?? 900, 60_000);
      // دفاع إضافي: الطلبات المغيِّرة للحالة لا تُقبل من أصل (Origin) مختلف عن المضيف
      if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
        let oh = null; try { oh = new URL(req.headers.origin).host; } catch { /* */ }
        const host = String((cfg.trustProxy && req.headers['x-forwarded-host']) || req.headers.host || '').split(',')[0].trim();
        if (!oh || oh !== host) throw forbidden('طلب من أصل غير مسموح');
      }
      if (route.pattern === '/api/auth/login' || route.pattern === '/api/auth/refresh') A.rateLimit(`auth:${ip}`, cfg.rateLimitAuth ?? 30, 60_000);
      // CSRF: الطلبات المغيِّرة للحالة يجب أن تحمل هذا الترويسة (لا يمكن إرسالها من نموذج/صورة عبر موقع آخر)
      if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-requested-with'] !== 'fetch') throw forbidden('طلب غير مسموح');
      let user = null;
      if (route.auth) {
        user = await A.authenticate(req);
        A.rateLimit(`u:${user.id}`, cfg.rateLimitUser ?? 600, 60_000);
        if (user.must_change_password && !route.allowMustChange) throw new HttpError(403, 'يجب تغيير كلمة المرور أولًا', { code: 'MUST_CHANGE_PASSWORD' });
        if (route.roles && !route.roles.includes(user.role)) throw forbidden();
        if (route.perm && !user.perms.has(route.perm)) throw forbidden('ليست لديك صلاحية لهذا الإجراء');
      }
      let rawBuf = null; let body = {};
      if (route.raw) rawBuf = await readRaw(req, route.raw); else if (!['GET', 'HEAD'].includes(req.method)) body = await readBody(req, 200_000);
      const ctx = { req, res, ip, user, body, raw: rawBuf, query: Object.fromEntries(url.searchParams), params: Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])), send };
      const out = await route.handler(ctx);
      if (out === RAW) return;
      if (!['GET', 'HEAD'].includes(req.method) && /^\/api\/(records|breakdowns|vehicles|admin|codes|centers)/.test(url.pathname)) { A.invalidate('cdash:'); A.invalidate('dash'); A.invalidate('centers:sum'); }
      if (out && out.__status) return send(out.__status, out.data, out.headers);
      return send(200, out ?? { ok: true });
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      if (e instanceof HttpError) return send(e.status, { error: e.message, ...(e.extra || {}) }, e.status === 413 ? { connection: 'close' } : {});
      if (e?.code === '23505') return send(409, { error: 'القيمة مسجلة بالفعل (تكرار)' });
      if (e?.code === '23503') return send(400, { error: 'بيانات غير متسقة (ارتباط غير صحيح)' });
      if (e?.code === '22P02' || e?.code === '22003' || e?.code === '22007') return send(400, { error: 'قيمة غير صالحة' });
      console.error('[error]', req.method, url.pathname, e?.stack || e);
      return send(500, { error: 'حدث خطأ غير متوقع في الخادم' });
    }
  }

  A.status = (status, data, headers) => ({ __status: status, data, headers });
  registerAuth(A); registerData(A); registerBreakdowns(A); registerAdmin(A);
  A.route('GET', '/api/health', { auth: false }, async () => { await db.q('SELECT 1'); return { ok: true }; });

  // ───── مدير النظام الأول ─────
  const adminCount = (await db.one(`SELECT count(*) AS n FROM users WHERE role='super_admin'`)).n;
  let generated = null;
  if (!adminCount) {
    const username = (cfg.adminUsername || 'admin').toLowerCase();
    let pw = cfg.adminPassword;
    if (pw) { const pr = passwordProblem(pw, username); if (pr) throw new Error(`ADMIN_PASSWORD غير صالحة: ${pr}`); }
    else { pw = `${randomToken(9)}-Aa1`; generated = { username, password: pw }; }
    const hash = await hashPassword(pw);
    await db.q(`INSERT INTO users(username, full_name, password_hash, role, must_change_password) VALUES ($1,'مدير النظام',$2,'super_admin',$3)`, [username, hash, 1]);
  }

  const server = http.createServer((req, res) => { handle(req, res).catch((e) => { console.error(e); try { res.destroy(); } catch { /* */ } }); });
  server.requestTimeout = 120_000; server.headersTimeout = 20_000; server.keepAliveTimeout = 65_000;
  return { server, db, A, generated, handle, close: async () => { clearInterval(sweep); server.close(); server.closeAllConnections?.(); if (!cfg.db) await db.end(); } };
}
export { DEFAULT_CENTER_USER_PERMS, secretEqual };
