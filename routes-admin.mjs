import { bad, forbidden, notFound, conflict, hashPassword, passwordProblem, normText, stripCtl } from './util.mjs';
import { PERMISSIONS, DEFAULT_CENTER_USER_PERMS } from './schema.mjs';
import { isDate } from './validate.mjs';

const int = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export function registerAdmin(A) {
  const { db } = A;
  const ADMIN = { roles: ['super_admin'] };

  // ───── المراكز ─────
  // مسح واحد بفهرس مغطٍّ يعطي: إجمالي السجلات، لكل مركز، ولكل نوع صيانة (بدل 4 مسوح كاملة)
  const recCounts = () => A.cached('centers:sum:rc', 30_000, async () => {
    const rows = (await db.q('SELECT center_id, maintenance_type_id AS t, count(*) AS n FROM maintenance_records WHERE deleted_at IS NULL GROUP BY 1, 2')).rows;
    const byCenter = new Map(); const byType = new Map(); const byCT = new Map(); let total = 0;
    for (const r of rows) { total += r.n; byCenter.set(r.center_id, (byCenter.get(r.center_id) || 0) + r.n); byType.set(r.t, (byType.get(r.t) || 0) + r.n); byCT.set(`${r.center_id}:${r.t}`, r.n); }
    return { total, byCenter, byType, byCT };
  });
  async function centerStats() {
    return A.cached('centers:sum', 30_000, async () => {
      const [c, v, rc, k, u] = await Promise.all([
        db.q('SELECT id, name, code_from, code_to, sort FROM centers WHERE active ORDER BY sort, id'),
        db.q('SELECT center_id, count(*) AS n FROM vehicles GROUP BY 1'),
        recCounts(),
        db.q('SELECT vc.center_id, count(*) AS total, count(v.id) AS used, count(*) FILTER (WHERE NOT vc.active AND v.id IS NULL) AS disabled FROM vehicle_codes vc LEFT JOIN vehicles v ON v.code_id = vc.id GROUP BY 1'),
        db.q('SELECT center_id, count(*) AS n FROM users WHERE active AND center_id IS NOT NULL GROUP BY 1'),
      ]);
      const m = (rs) => new Map(rs.rows.map((x) => [x.center_id, x]));
      const V = m(v); const R = { get: (id) => ({ n: rc.byCenter.get(id) || 0 }) }; const K = m(k); const U = m(u);
      return c.rows.map((x) => ({ ...x, vehicles: V.get(x.id)?.n || 0, records: R.get(x.id)?.n || 0, codes_total: K.get(x.id)?.total || 0, codes_used: K.get(x.id)?.used || 0, codes_disabled: K.get(x.id)?.disabled || 0, users: U.get(x.id)?.n || 0 }));
    });
  }
  A.route('GET', '/api/centers', async ({ user }) => {
    const all = await centerStats();
    return user.role === 'super_admin' ? all : all.filter((c) => c.id === user.center_id);
  });
  A.route('GET', '/api/centers/:id', async ({ user, params }) => {
    const id = int(params.id); if (!id || (user.role !== 'super_admin' && id !== user.center_id)) throw notFound('المركز غير موجود');
    const c = (await centerStats()).find((x) => x.id === id); if (!c) throw notFound('المركز غير موجود');
    const [rc, ts] = await Promise.all([recCounts(), A.cached('types:all', 60_000, async () => (await db.q('SELECT id, name FROM maintenance_types ORDER BY sort, id')).rows)]);
    const byType = ts.map((t) => ({ name: t.name, n: rc.byCT.get(`${id}:${t.id}`) || 0 })).filter((x) => x.n);
    return { ...c, by_type: byType };
  });

  // ───── لوحة المركز (رسوم بيانية وإحصاءات فقط) ─────
  const centerDash = (id) => A.cached(`cdash:${id}`, 30_000, async () => {
    const now0 = new Date(); const months = [];
    for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(now0.getUTCFullYear(), now0.getUTCMonth() - i, 1)); months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`); }
    const nd = new Date(Date.UTC(now0.getUTCFullYear(), now0.getUTCMonth() + 1, 1)); const nextMonth = `${nd.getUTCFullYear()}-${String(nd.getUTCMonth() + 1).padStart(2, '0')}`;
    const [c, rc, ts, monthly, top, bd] = await Promise.all([
      centerStats().then((l) => l.find((x) => x.id === id)), recCounts(), A.cached('types:all', 60_000, async () => (await db.q('SELECT id, name FROM maintenance_types ORDER BY sort, id')).rows),
      db.q(`SELECT substr(maintenance_date, 1, 7) AS m, count(*) AS n, sum(tires_qty) AS tires, sum(batteries_qty) AS bat, sum(filters_qty) AS fil, sum(oil_qty) AS oil FROM maintenance_records
            WHERE deleted_at IS NULL AND center_id = $1 AND maintenance_date >= $2 AND maintenance_date < $3 GROUP BY 1 ORDER BY 1`, [id, months[0] + '-01', nextMonth + '-01']),
      db.q(`SELECT v.number AS name, count(*) AS n FROM maintenance_records r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.deleted_at IS NULL AND r.center_id = $1 GROUP BY v.id, v.number ORDER BY n DESC LIMIT 8`, [id]),
      db.one('SELECT count(*) AS n FROM breakdowns WHERE center_id = $1 AND deleted_at IS NULL', [id]),
    ]);
    if (!c) throw notFound('المركز غير موجود');
    const mm = new Map(monthly.rows.map((x) => [x.m, x])); const cur = mm.get(months[11]) || {};
    return { center: { id: c.id, name: c.name, code_from: c.code_from, code_to: c.code_to },
      totals: { vehicles: c.vehicles, records: c.records, breakdowns: bd?.n || 0, codes_total: c.codes_total, codes_used: c.codes_used, month_ops: cur.n || 0, month_tires: cur.tires || 0, month_batteries: cur.bat || 0, month_filters: cur.fil || 0, month_oil: Math.round((cur.oil || 0) * 10) / 10 },
      monthly: months.map((m) => ({ m, n: mm.get(m)?.n || 0 })), by_type: ts.map((t) => ({ name: t.name, n: rc.byCT.get(`${id}:${t.id}`) || 0 })), top_vehicles: top.rows };
  });
  A.route('GET', '/api/centers/:id/dashboard', async ({ user, params }) => {
    const id = int(params.id); if (!id || (user.role !== 'super_admin' && id !== user.center_id)) throw notFound('المركز غير موجود');
    return centerDash(id);
  });

  // ───── لوحة المدير ─────
  A.route('GET', '/api/admin/dashboard', ADMIN, async () => A.cached('dash', 30_000, async () => {
    const now0 = new Date(); const months = [];
    for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(now0.getUTCFullYear(), now0.getUTCMonth() - i, 1)); months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`); }
    const nd = new Date(Date.UTC(now0.getUTCFullYear(), now0.getUTCMonth() + 1, 1)); const nextMonth = `${nd.getUTCFullYear()}-${String(nd.getUTCMonth() + 1).padStart(2, '0')}`;
    const [rc, ts, monthly, latest, byCenter] = await Promise.all([
      recCounts(),
      db.q('SELECT id, name FROM maintenance_types ORDER BY sort, id'),
      db.q(`SELECT substr(maintenance_date, 1, 7) AS m, count(*) AS n FROM maintenance_records WHERE deleted_at IS NULL AND maintenance_date >= $1 AND maintenance_date < $2 GROUP BY 1 ORDER BY 1`, [months[0] + '-01', nextMonth + '-01']),
      db.q(`SELECT r.id, c.name AS center_name, v.number AS vehicle_number, vc.code, t.name AS maintenance_type, r.breakdown_type, r.maintenance_date, r.created_at
            FROM (SELECT * FROM maintenance_records WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 10) r JOIN vehicles v ON v.id = r.vehicle_id JOIN vehicle_codes vc ON vc.id = v.code_id
            JOIN centers c ON c.id = r.center_id JOIN maintenance_types t ON t.id = r.maintenance_type_id ORDER BY r.id DESC`),
      centerStats(),
    ]);
    const tot = { vehicles: byCenter.reduce((a, c) => a + c.vehicles, 0), records: rc.total, centers: byCenter.length, users: byCenter.reduce((a, c) => a + c.users, 0) };
    const types = { rows: ts.rows.map((t) => ({ name: t.name, n: rc.byType.get(t.id) || 0 })) };
    const mm = new Map(monthly.rows.map((x) => [x.m, x.n]));
    return { totals: tot, by_type: types.rows, monthly: months.map((m) => ({ m, n: mm.get(m) || 0 })), latest: latest.rows, by_center: byCenter.map((c) => ({ id: c.id, name: c.name, records: c.records, vehicles: c.vehicles })) };
  }));

  // ───── إدارة الأكواد ─────
  A.route('POST', '/api/codes', ADMIN, async ({ user, body, ip }) => {
    const centerId = int(body.center_id); const code = int(normText(body.code));
    if (!centerId) throw bad('اختر الجهة'); if (!code || code > 99_999_999) throw bad('أدخل رقم كود صحيحًا');
    const row = await db.tx(async (t) => {
      const c = await t.one('SELECT id, name FROM centers WHERE id = $1 AND active', [centerId]); if (!c) throw notFound('الجهة غير موجودة');
      const other = await t.one('SELECT name, code_from, code_to FROM centers WHERE id <> $1 AND $2 BETWEEN code_from AND code_to LIMIT 1', [centerId, code]);
      if (other) throw conflict(`الكود ${code} يقع ضمن نطاق جهة أخرى (${other.name}: ${other.code_from}–${other.code_to})`);
      const dup = await t.one('SELECT vc.id, c.name FROM vehicle_codes vc JOIN centers c ON c.id = vc.center_id WHERE vc.code = $1', [code]);
      if (dup) throw conflict(`الكود ${code} موجود بالفعل (${dup.name})`);
      const ins = await t.one('INSERT INTO vehicle_codes(center_id, code) VALUES ($1,$2) RETURNING id', [centerId, code]);
      await A.audit(t, user, ip, 'create', 'code', ins.id, centerId, null, { code, center: c.name });
      return ins;
    });
    A.invalidate('centers:sum');
    return A.status(201, { id: row.id });
  });
  A.route('PATCH', '/api/codes/:id', ADMIN, async ({ user, params, body, ip }) => {
    const id = int(params.id); if (!id || typeof body.active !== 'boolean') throw bad('طلب غير صالح');
    await db.tx(async (t) => {
      const c = await t.one('SELECT id, code, center_id, active FROM vehicle_codes WHERE id = $1', [id]); if (!c) throw notFound('الكود غير موجود');
      if (!body.active && await t.one('SELECT 1 FROM vehicles WHERE code_id = $1', [id])) throw conflict('لا يمكن تعطيل كود مستخدم لسيارة');
      if (c.active === body.active) return;
      await t.q('UPDATE vehicle_codes SET active = $1 WHERE id = $2', [body.active, id]);
      await A.audit(t, user, ip, body.active ? 'enable' : 'disable', 'code', id, c.center_id, { active: c.active }, { active: body.active, code: c.code });
    });
    A.invalidate('centers:sum');
    return { ok: true };
  });
  // نقل كود بين جهتين: إجراء إداري موثق بسبب مكتوب، ولا يجوز لكود مستخدم
  A.route('POST', '/api/codes/:id/transfer', ADMIN, async ({ user, params, body, ip }) => {
    const id = int(params.id); const to = int(body.to_center_id); const reason = stripCtl(body.reason || '').trim();
    if (!id || !to) throw bad('بيانات النقل غير مكتملة'); if (reason.length < 5) throw bad('اكتب سبب النقل (5 أحرف على الأقل)');
    await db.tx(async (t) => {
      const c = await t.one('SELECT id, code, center_id FROM vehicle_codes WHERE id = $1', [id]); if (!c) throw notFound('الكود غير موجود');
      if (c.center_id === to) throw bad('الكود تابع لهذه الجهة بالفعل');
      if (await t.one('SELECT 1 FROM vehicles WHERE code_id = $1', [id])) throw conflict('لا يمكن نقل كود مرتبط بسيارة');
      const dest = await t.one('SELECT id, name FROM centers WHERE id = $1 AND active', [to]); if (!dest) throw notFound('الجهة المستلمة غير موجودة');
      await t.q('UPDATE vehicle_codes SET center_id = $1 WHERE id = $2', [to, id]);
      await A.audit(t, user, ip, 'transfer', 'code', id, to, { center_id: c.center_id, code: c.code }, { center_id: to, reason });
    });
    A.invalidate('centers:sum');
    return { ok: true };
  });

  // ───── المستخدمون ─────
  const userRow = (u) => ({ ...u });
  A.route('GET', '/api/users', ADMIN, async () => {
    const r = await db.q(`SELECT u.id, u.username, u.full_name, u.role, u.center_id, c.name AS center_name, u.active, u.last_login_at, u.created_at, u.must_change_password,
        COALESCE(rc.n, 0) AS records_count, (SELECT group_concat(permission) FROM user_permissions p WHERE p.user_id = u.id) AS permissions
      FROM users u LEFT JOIN centers c ON c.id = u.center_id LEFT JOIN (SELECT user_id, count(*) AS n FROM maintenance_records WHERE deleted_at IS NULL GROUP BY 1) rc ON rc.user_id = u.id
      ORDER BY u.role, u.id`);
    return r.rows.map((u) => ({ ...u, active: !!u.active, must_change_password: !!u.must_change_password, permissions: u.permissions ? u.permissions.split(',').sort() : [] }));
  });
  const cleanPerms = (p) => { if (p === undefined) return null; if (!Array.isArray(p) || p.some((x) => !PERMISSIONS.includes(x))) throw bad('صلاحيات غير صحيحة'); return [...new Set(p)]; };
  A.route('POST', '/api/users', ADMIN, async ({ user, body, ip }) => {
    const username = normText(body.username).toLowerCase(); const fullName = stripCtl(body.full_name || '').trim();
    const role = body.role === 'super_admin' ? 'super_admin' : 'center_user';
    const errors = {};
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) errors.username = 'اسم المستخدم: 3–32 حرفًا إنجليزيًا/أرقام/(_ . -)';
    if (fullName.length < 3 || fullName.length > 100) errors.full_name = 'الاسم الكامل مطلوب (3–100 حرف)';
    const pr = passwordProblem(body.password, username); if (pr) errors.password = pr;
    const centerId = role === 'center_user' ? int(body.center_id) : null;
    if (role === 'center_user' && !centerId) errors.center_id = 'اختر المركز أو الوحدة';
    if (Object.keys(errors).length) throw bad('يرجى تصحيح الحقول المحددة', { errors });
    const perms = role === 'super_admin' ? [] : (cleanPerms(body.permissions) ?? DEFAULT_CENTER_USER_PERMS);
    const hash = await hashPassword(body.password);
    const id = await db.tx(async (t) => {
      if (centerId && !(await t.one('SELECT 1 FROM centers WHERE id = $1 AND active', [centerId]))) throw bad('المركز غير موجود', { errors: { center_id: 'المركز غير موجود' } });
      let ins;
      try { ins = await t.one('INSERT INTO users(username, full_name, password_hash, role, center_id, must_change_password) VALUES ($1,$2,$3,$4,$5,1) RETURNING id', [username, fullName, hash, role, centerId]); }
      catch (e) { if (e.code === '23505') throw conflict('اسم المستخدم مستخدم بالفعل', { errors: { username: 'اسم المستخدم مستخدم بالفعل' } }); throw e; }
      for (const p of perms) await t.q('INSERT INTO user_permissions(user_id, permission) VALUES ($1,$2)', [ins.id, p]);
      await A.audit(t, user, ip, 'create', 'user', ins.id, centerId, null, { username, full_name: fullName, role, center_id: centerId, permissions: perms });
      return ins.id;
    });
    A.invalidate('centers:sum');
    return A.status(201, { id });
  });
  A.route('PUT', '/api/users/:id', ADMIN, async ({ user, params, body, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const u = await t.one('SELECT * FROM users WHERE id = $1', [id]); if (!u) throw notFound('المستخدم غير موجود'); u.active = !!u.active;
      const oldV = {}; const newV = {};
      if (body.full_name !== undefined) { const n = stripCtl(body.full_name).trim(); if (n.length < 3 || n.length > 100) throw bad('الاسم غير صالح'); if (n !== u.full_name) { oldV.full_name = u.full_name; newV.full_name = n; } }
      if (body.center_id !== undefined && u.role === 'center_user') {
        const c = int(body.center_id); if (!c || !(await t.one('SELECT 1 FROM centers WHERE id = $1 AND active', [c]))) throw bad('المركز غير موجود');
        if (c !== u.center_id) { oldV.center_id = u.center_id; newV.center_id = c; }
      }
      let revoke = false;
      if (body.active !== undefined) {
        if (typeof body.active !== 'boolean') throw bad('طلب غير صالح');
        if (!body.active && id === user.id) throw conflict('لا يمكنك تعطيل حسابك');
        if (!body.active && u.role === 'super_admin' && (await t.one(`SELECT count(*) AS n FROM users WHERE role='super_admin' AND active AND id <> $1`, [id])).n === 0) throw conflict('لا يمكن تعطيل آخر مدير نظام');
        if (body.active !== u.active) { oldV.active = u.active; newV.active = body.active; if (!body.active) revoke = true; }
      }
      const perms = u.role === 'center_user' ? cleanPerms(body.permissions) : null;
      if (perms) {
        const cur = (await t.q('SELECT permission FROM user_permissions WHERE user_id = $1 ORDER BY 1', [id])).rows.map((r) => r.permission);
        if (JSON.stringify(cur) !== JSON.stringify([...perms].sort())) { oldV.permissions = cur; newV.permissions = [...perms].sort(); await t.q('DELETE FROM user_permissions WHERE user_id = $1', [id]); for (const p of perms) await t.q('INSERT INTO user_permissions(user_id, permission) VALUES ($1,$2)', [id, p]); }
      }
      const cols = Object.keys(newV).filter((k) => k !== 'permissions');
      if (cols.length || revoke) await t.q(`UPDATE users SET ${[...cols.map((k, i) => `${k} = $${i + 1}`), ...(revoke || newV.center_id ? ['token_version = token_version + 1'] : [])].join(', ') || 'id = id'} WHERE id = $${cols.length + 1}`, [...cols.map((k) => newV[k]), id]);
      if (revoke) await t.q(`UPDATE refresh_tokens SET revoked_at = ${A.NOW} WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
      if (Object.keys(newV).length) await A.audit(t, user, ip, 'update', 'user', id, u.center_id, oldV, newV);
    });
    A.dropUser(id); A.invalidate('centers:sum');
    return { ok: true };
  });
  A.route('POST', '/api/users/:id/reset-password', ADMIN, async ({ user, params, body, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    const u0 = await db.one('SELECT username FROM users WHERE id = $1', [id]); if (!u0) throw notFound('المستخدم غير موجود');
    const pr = passwordProblem(body.password, u0.username); if (pr) throw bad(pr, { errors: { password: pr } });
    const hash = await hashPassword(body.password);
    await db.tx(async (t) => {
      await t.q('UPDATE users SET password_hash = $1, must_change_password = 1, token_version = token_version + 1 WHERE id = $2', [hash, id]);
      await t.q(`UPDATE refresh_tokens SET revoked_at = ${A.NOW} WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
      await A.audit(t, user, ip, 'reset_password', 'user', id, null, null, null);
    });
    A.dropUser(id);
    return { ok: true };
  });

  // ───── سجل التدقيق ─────
  A.route('GET', '/api/audit', ADMIN, async ({ query }) => {
    const w = []; const a = []; const P = (v) => { a.push(v); return `$${a.length}`; };
    if (query.entity) w.push(`entity = ${P(String(query.entity).slice(0, 30))}`);
    if (query.action) w.push(`action = ${P(String(query.action).slice(0, 30))}`);
    if (int(query.user_id)) w.push(`user_id = ${P(int(query.user_id))}`);
    if (int(query.center_id)) w.push(`center_id = ${P(int(query.center_id))}`);
    if (query.entity_id) w.push(`entity_id = ${P(String(query.entity_id).slice(0, 30))}`);
    if (query.from) { if (!isDate(query.from)) throw bad('تاريخ غير صحيح'); w.push(`at >= ${P(query.from)}`); }
    if (query.to) { if (!isDate(query.to)) throw bad('تاريخ غير صحيح'); { const d = new Date(`${query.to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); w.push(`at < ${P(d.toISOString().slice(0, 10))}`); } }
    const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
    const page = Math.max(1, Math.min(Number(query.page) || 1, 100000)); const limit = Math.min(Number(query.limit) || 30, 100);
    const [rows, cnt] = await Promise.all([
      db.q(`SELECT id, at, user_id, username, action, entity, entity_id, center_id, old_data, new_data, ip FROM audit_logs ${where} ORDER BY at DESC, id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, a),
      db.one(`SELECT count(*) AS n FROM (SELECT 1 FROM audit_logs ${where} LIMIT 100001) x`, a),
    ]);
    const parse = (x) => { try { return x ? JSON.parse(x) : null; } catch { return null; } };
    return { rows: rows.rows.map((r) => ({ ...r, old_data: parse(r.old_data), new_data: parse(r.new_data) })), total: Math.min(cnt.n, 100000), capped: cnt.n > 100000, page, limit };
  });
  void forbidden;
}
