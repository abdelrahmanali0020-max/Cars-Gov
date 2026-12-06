import { HttpError, bad, forbidden, notFound, conflict, normPlate, normText, signJwt, verifyJwt, unauth, stripCtl } from './util.mjs';
import { validateRecord, assertValid, validatePlate, isDate } from './validate.mjs';
import { RECEIVED_FROM } from './schema.mjs';
import { streamXlsx, stamp } from './export.mjs';
import { RAW } from './app.mjs';

const COUNT_CAP = 100000;
const SELECT = `r.id, r.center_id, c.name AS center_name, r.vehicle_id, r.breakdown_id, v.number AS vehicle_number, vc.code, r.breakdown_date, r.breakdown_type, r.maintenance_date,
  t.name AS maintenance_type, r.maintenance_type_id, r.tires_qty, r.batteries_qty, r.spare_parts, r.received_from, r.filters_qty, r.oil_qty, r.odometer,
  r.officer, r.driver, r.tire_size, r.notes, r.created_at, cu.full_name AS created_by, r.user_id, r.updated_at, r.deleted_at,
  a.id AS attachment_id, a.name AS attachment_name, a.size AS attachment_size`;
const FROM = `maintenance_records r JOIN vehicles v ON v.id = r.vehicle_id JOIN vehicle_codes vc ON vc.id = v.code_id JOIN centers c ON c.id = r.center_id
  JOIN maintenance_types t ON t.id = r.maintenance_type_id JOIN users cu ON cu.id = r.user_id LEFT JOIN attachments a ON a.record_id = r.id`;
const SORTS = { id: 'r.id', maintenance_date: 'r.maintenance_date', breakdown_date: 'r.breakdown_date', vehicle_number: 'v.number_norm', code: 'vc.code', center: 'c.sort', maintenance_type: 't.name' };
const likeEsc = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const int = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

const ADMIN_ONLY = () => ({ roles: ['super_admin'] });

export function registerData(A) {
  const { db, cfg } = A;
  const isAdmin = (u) => u.role === 'super_admin';

  // ───── فلاتر السجلات (عزل المركز يُفرض هنا من الخادم دائمًا) ─────
  function recordFilter(user, p, { forceDeleted } = {}) {
    const w = []; const a = [];
    const add = (sql, v) => { a.push(v); return sql.replace('?', `$${a.length}`); };
    if (!isAdmin(user)) w.push(add('r.center_id = ?', user.center_id));
    else if (int(p.center_id)) w.push(add('r.center_id = ?', int(p.center_id)));
    if (isAdmin(user) && p.deleted === 'any') { /* كل السجلات بما فيها المحذوفة حذفًا ناعمًا */ } else w.push(isAdmin(user) && (p.deleted === '1' || forceDeleted) ? 'r.deleted_at IS NOT NULL' : 'r.deleted_at IS NULL');
    if (p.id) w.push(add('r.id = ?', int(p.id) || -1));
    if (p.vehicle_id) w.push(add('r.vehicle_id = ?', int(p.vehicle_id) || -1));
    if (p.breakdown_id) w.push(add('r.breakdown_id = ?', int(p.breakdown_id) || -1));
    const q = normPlate(p.q || '');
    if (q) w.push(add(`r.vehicle_id IN (SELECT id FROM vehicles WHERE number_norm LIKE ? ESCAPE '\\')`, `%${likeEsc(q)}%`));
    if (p.code !== undefined && p.code !== '') { const c = int(normText(p.code)); w.push(add('r.vehicle_id IN (SELECT v2.id FROM vehicles v2 JOIN vehicle_codes c2 ON c2.id = v2.code_id WHERE c2.code = ?)', c || -1)); }
    const bt = stripCtl(p.breakdown_type || '').trim();
    if (bt) w.push(add(`r.breakdown_type LIKE ? ESCAPE '\\'`, `%${likeEsc(bt)}%`));
    if (int(p.type_id)) w.push(add('r.maintenance_type_id = ?', int(p.type_id)));
    if (isAdmin(user) && int(p.user_id)) w.push(add('r.user_id = ?', int(p.user_id)));
    const col = p.date_field === 'breakdown' ? 'r.breakdown_date' : 'r.maintenance_date';
    if (p.from) { if (!isDate(p.from)) throw bad('تاريخ البداية غير صحيح'); w.push(add(`${col} >= ?`, p.from)); }
    if (p.to) { if (!isDate(p.to)) throw bad('تاريخ النهاية غير صحيح'); w.push(add(`${col} <= ?`, p.to)); }
    const MON = /^\d{4}-(0[1-9]|1[0-2])$/;
    if (p.month) { if (!MON.test(p.month)) throw bad('الشهر غير صحيح'); w.push(add(`${col} >= ?`, `${p.month}-01`)); w.push(add(`${col} <= ?`, `${p.month}-31`)); }
    if (p.from_month) { if (!MON.test(p.from_month)) throw bad('شهر البداية غير صحيح'); w.push(add(`${col} >= ?`, `${p.from_month}-01`)); }
    if (p.to_month) { if (!MON.test(p.to_month)) throw bad('شهر النهاية غير صحيح'); w.push(add(`${col} <= ?`, `${p.to_month}-31`)); }
    const dir = p.dir === 'asc' ? 'ASC' : 'DESC';
    const sk = SORTS[p.sort] ? p.sort : 'maintenance_date';
    const order = `${SORTS[sk]} ${dir}, r.id ${dir}`;
    return { where: w.join(' AND '), params: a, order, sortKey: sk, dir };
  }

  async function getRecord(user, id, { allowDeleted } = {}) {
    const f = recordFilter(user, { id }, { forceDeleted: false });
    const row = await db.one(`SELECT ${SELECT} FROM ${FROM} WHERE ${f.where.replace('r.deleted_at IS NULL', allowDeleted ? 'true' : 'r.deleted_at IS NULL')}`, f.params);
    if (!row) throw notFound('السجل غير موجود');
    return row;
  }
  const slim = (r) => { const o = { ...r }; delete o.center_name; delete o.vehicle_number; delete o.code; delete o.maintenance_type; delete o.created_by; return o; };
  const FIELDS = ['breakdown_date', 'breakdown_type', 'notes', 'maintenance_date', 'maintenance_type_id', 'tires_qty', 'batteries_qty', 'spare_parts', 'received_from', 'filters_qty', 'oil_qty', 'odometer', 'officer', 'driver', 'tire_size'];
  const pick = (r) => Object.fromEntries(FIELDS.map((k) => [k, r[k] ?? null]));

  // ───── بيانات مرجعية للنماذج ─────
  A.route('GET', '/api/meta', async ({ user }) => {
    const types = (await A.cached('types', 60_000, async () => (await db.q('SELECT id, name FROM maintenance_types WHERE active ORDER BY sort, id')).rows));
    const centers = isAdmin(user) ? (await A.cached('centers', 60_000, async () => (await db.q('SELECT id, name, code_from, code_to FROM centers WHERE active ORDER BY sort, id')).rows))
      : [{ id: user.center_id, name: user.center_name }];
    return { types, centers, received_from: RECEIVED_FROM };
  });
  A.route('GET', '/api/spare-parts', async ({ query }) => {
    const q = stripCtl(query.q || '').trim();
    const r = await db.q(q ? `SELECT name FROM spare_parts WHERE name LIKE $1 ESCAPE '\\' ORDER BY uses DESC LIMIT 10` : 'SELECT name FROM spare_parts ORDER BY uses DESC LIMIT 10', q ? [`%${likeEsc(q)}%`] : []);
    return r.rows.map((x) => x.name);
  });

  // ───── الأكواد ─────
  A.route('GET', '/api/codes', async ({ user, query }) => {
    const w = []; const a = []; const P = (v) => { a.push(v); return `$${a.length}`; };
    if (!isAdmin(user)) w.push(`vc.center_id = ${P(user.center_id)}`); else if (int(query.center_id)) w.push(`vc.center_id = ${P(int(query.center_id))}`);
    if (query.status === 'available') w.push('v.id IS NULL AND vc.active');
    else if (query.status === 'used') w.push('v.id IS NOT NULL');
    else if (query.status === 'disabled') w.push('NOT vc.active');
    const q = normText(query.q || '');
    if (q) { const n = /^\d{1,5}$/.test(q) ? Number(q) : null; w.push(n !== null ? `(vc.code = ${P(n)} OR v.number_norm LIKE ${P('%' + likeEsc(normPlate(q)) + '%')} ESCAPE '\\')` : `v.number_norm LIKE ${P('%' + likeEsc(normPlate(q)) + '%')} ESCAPE '\\'`); }
    const limit = Math.min(Number(query.limit) || 2000, 5000);
    const r = await db.q(`SELECT vc.id, vc.code, vc.center_id, c.name AS center_name, vc.active, v.id AS vehicle_id, v.number AS vehicle_number
      FROM vehicle_codes vc JOIN centers c ON c.id = vc.center_id LEFT JOIN vehicles v ON v.code_id = vc.id
      ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY vc.code LIMIT ${limit}`, a);
    return r.rows.map((x) => ({ ...x, status: x.vehicle_id ? 'used' : x.active ? 'available' : 'disabled' }));
  });

  // ───── السيارات ─────
  A.route('GET', '/api/vehicles', async ({ user, query }) => {
    const w = []; const a = []; const P = (v) => { a.push(v); return `$${a.length}`; };
    if (!isAdmin(user)) w.push(`v.center_id = ${P(user.center_id)}`); else if (int(query.center_id)) w.push(`v.center_id = ${P(int(query.center_id))}`);
    const q = normPlate(query.q || '');
    if (q) { const n = /^\d{1,5}$/.test(q) ? Number(q) : null; const like = `v.number_norm LIKE ${P('%' + likeEsc(q) + '%')} ESCAPE '\\'`; w.push(n !== null ? `(${like} OR vc.code = ${P(n)})` : like); }
    const page = Math.max(1, Number(query.page) || 1); const limit = Math.min(Number(query.limit) || 20, 100);
    const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
    const rows = (await db.q(`SELECT v.id, v.number, v.center_id, c.name AS center_name, vc.code,
        (SELECT count(*) FROM (SELECT 1 FROM maintenance_records r WHERE r.vehicle_id = v.id AND r.deleted_at IS NULL LIMIT 1000) x) AS records_count,
        (SELECT max(r.maintenance_date) FROM maintenance_records r WHERE r.vehicle_id = v.id AND r.deleted_at IS NULL) AS last_maintenance
      FROM vehicles v JOIN vehicle_codes vc ON vc.id = v.code_id JOIN centers c ON c.id = v.center_id ${where}
      ORDER BY v.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, a)).rows;
    const total = (await db.one(`SELECT count(*) AS n FROM (SELECT 1 FROM vehicles v JOIN vehicle_codes vc ON vc.id = v.code_id ${where} LIMIT ${COUNT_CAP + 1}) x`, a)).n;
    return { rows, total, capped: total > COUNT_CAP, page, limit };
  });
  A.route('PUT', '/api/vehicles/:id', { perm: 'records.edit' }, async ({ user, params, body, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    const pl = validatePlate(body.number); if (pl.error) throw bad(pl.error, { errors: { number: pl.error } });
    return db.tx(async (t) => {
      const v = await t.one('SELECT id, center_id, number FROM vehicles WHERE id = $1', [id]);
      if (!v || (!isAdmin(user) && v.center_id !== user.center_id)) throw notFound('السيارة غير موجودة');
      try { await t.q('UPDATE vehicles SET number = $1, number_norm = $2 WHERE id = $3', [pl.value, normPlate(pl.value), id]); }
      catch (e) { if (e.code === '23505') throw conflict('رقم السيارة مسجل بالفعل لسيارة أخرى في هذا المركز', { errors: { number: 'رقم السيارة مسجل بالفعل' } }); throw e; }
      await A.audit(t, user, ip, 'update', 'vehicle', id, v.center_id, { number: v.number }, { number: pl.value });
      return { id, number: pl.value };
    });
  });

  // ───── سجلات الصيانة ─────
  A.route('GET', '/api/records', async ({ user, query }) => {
    const f = recordFilter(user, query);
    const page = Math.max(1, Math.min(Number(query.page) || 1, 100000)); const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 500);
    const countFrom = 'maintenance_records r';
    const [rows, cnt] = await Promise.all([
      db.q(`SELECT ${SELECT} FROM ${FROM} WHERE ${f.where} ORDER BY ${f.order} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, f.params),
      db.one(`SELECT count(*) AS n FROM (SELECT 1 FROM ${countFrom} WHERE ${f.where} LIMIT ${COUNT_CAP + 1}) x`, f.params),
    ]);
    return { rows: rows.rows, total: Math.min(cnt.n, COUNT_CAP), capped: cnt.n > COUNT_CAP, page, limit };
  });
  A.route('GET', '/api/records/:id', async ({ user, params }) => {
    if (!int(params.id)) throw notFound();
    return getRecord(user, int(params.id), { allowDeleted: isAdmin(user) });
  });

  // تسجيل سيارة جديدة بكود (داخل معاملة كتابة واحدة → لا يمكن أن يأخذ كودًا واحدًا طلبان معًا)
  async function registerVehicle(t, user, ip, plate, codeId) {
    const code = await t.one('SELECT id, center_id, code, active FROM vehicle_codes WHERE id = $1', [codeId]);
    if (!code || code.center_id !== user.center_id) throw bad('هذا الكود غير تابع لمركزك', { errors: { code_id: 'هذا الكود غير تابع لمركزك' } });
    if (!code.active) throw bad('هذا الكود معطّل', { errors: { code_id: 'هذا الكود معطّل' } });
    if (await t.one('SELECT 1 FROM vehicles WHERE code_id = $1', [code.id])) throw conflict('هذا الكود مستخدم بالفعل لسيارة أخرى', { errors: { code_id: 'هذا الكود مستخدم بالفعل' } });
    let id;
    try { id = (await t.one('INSERT INTO vehicles(center_id, number, number_norm, code_id, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [user.center_id, plate, normPlate(plate), code.id, user.id])).id; }
    catch (e) {
      if (e.code === '23505') { const isCode = String(e.constraint).includes('code'); throw conflict(isCode ? 'هذا الكود مستخدم بالفعل لسيارة أخرى' : 'رقم السيارة مسجل بالفعل في هذا المركز', { errors: isCode ? { code_id: 'هذا الكود مستخدم بالفعل' } : { vehicle_number: 'رقم السيارة مسجل بالفعل' } }); }
      throw e;
    }
    await A.audit(t, user, ip, 'create', 'vehicle', id, user.center_id, null, { number: plate, code: code.code });
    return { id, number: plate, code: code.code, center_id: user.center_id };
  }
  A.registerVehicle = registerVehicle;
  A.route('POST', '/api/vehicles', { perm: 'records.create' }, async ({ user, body, ip }) => {
    if (isAdmin(user)) throw forbidden('تسجيل السيارات مخصص لمستخدمي المراكز');
    const pl = validatePlate(body.vehicle_number); const errs = {};
    if (pl.error) errs.vehicle_number = pl.error; if (!int(body.code_id)) errs.code_id = 'اختر كود السيارة';
    if (Object.keys(errs).length) throw bad('يرجى تصحيح الحقول المحددة', { errors: errs });
    const v = await db.tx((t) => registerVehicle(t, user, ip, pl.value, int(body.code_id)));
    A.invalidate('centers:sum'); A.invalidate('dash');
    return A.status(201, v);
  });

  A.route('POST', '/api/records', { perm: 'records.create' }, async ({ user, body: body0, ip }) => {
    let body = body0;
    if (isAdmin(user)) throw forbidden('تسجيل الصيانة مخصص لمستخدمي المراكز');
    let bd = null; const bdId = int(body.breakdown_id);
    if (bdId) { // العطل يحدد السيارة وبياناته (يُتحقق من تبعيته لمركز المستخدم)
      bd = await db.one('SELECT id, vehicle_id, breakdown_date, breakdown_type, notes FROM breakdowns WHERE id = $1 AND center_id = $2 AND deleted_at IS NULL', [bdId, user.center_id]);
      if (!bd) throw notFound('العطل غير موجود في مركزك');
      body = { ...body, vehicle_id: bd.vehicle_id, breakdown_date: bd.breakdown_date, breakdown_type: bd.breakdown_type, notes: body.notes ?? bd.notes };
    }
    const data = assertValid(validateRecord(body));
    const rid = typeof body.request_id === 'string' && /^[\w-]{8,64}$/.test(body.request_id) ? body.request_id : null;
    const errs = {}; let plate = null;
    if (!int(body.vehicle_id)) {
      const pl = validatePlate(body.vehicle_number); if (pl.error) errs.vehicle_number = pl.error; else plate = pl.value;
      if (!int(body.code_id)) errs.code_id = 'اختر كود السيارة';
    }
    if (Object.keys(errs).length) throw bad('يرجى تصحيح الحقول المحددة', { errors: errs });
    const id = await db.tx(async (t) => {
      if (rid) { // منع الحفظ المزدوج: نفس الطلب يعيد نفس السجل
        const dup = await t.one('SELECT id, user_id FROM maintenance_records WHERE request_id = $1', [rid]);
        if (dup) { if (dup.user_id !== user.id) throw forbidden(); return dup.id; }
      }
      let vehicleId = int(body.vehicle_id);
      if (vehicleId) {
        const v = await t.one('SELECT id FROM vehicles WHERE id = $1 AND center_id = $2', [vehicleId, user.center_id]);
        if (!v) throw notFound('السيارة غير موجودة في مركزك');
      } else {
        vehicleId = (await registerVehicle(t, user, ip, plate, int(body.code_id))).id;
      }
      const bdRow = bd ? { id: bd.id } : await A.ensureBreakdown(t, user, ip, vehicleId, user.center_id, data);
      const cols = Object.keys(data);
      const ins = await t.one(`INSERT INTO maintenance_records(vehicle_id, center_id, user_id, request_id, breakdown_id, ${cols.join(',')}) VALUES ($1,$2,$3,$4,$5,${cols.map((_, i) => `$${i + 6}`).join(',')}) RETURNING id`,
        [vehicleId, user.center_id, user.id, rid, bdRow.id, ...cols.map((k) => data[k])]);
      if (data.spare_parts) {
        for (const nm of data.spare_parts.split(/[\n,،;؛]+/).map((s) => s.trim()).filter((s) => s && s.length <= 80).slice(0, 10)) {
          await t.q('INSERT INTO spare_parts(name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET uses = uses + 1', [nm]);
        }
      }
      await A.audit(t, user, ip, 'create', 'record', ins.id, user.center_id, null, { vehicle_id: vehicleId, ...data });
      return ins.id;
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return A.status(201, await getRecord(user, id));
  });

  A.route('PUT', '/api/records/:id', { perm: 'records.edit' }, async ({ user, params, body, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    const data = assertValid(validateRecord(body, { partial: true }));
    if (!Object.keys(data).length) throw bad('لا توجد تغييرات');
    await db.tx(async (t) => {
      const cur = await t.one('SELECT * FROM maintenance_records WHERE id = $1 AND deleted_at IS NULL', [id]);
      if (!cur || (!isAdmin(user) && cur.center_id !== user.center_id)) throw notFound('السجل غير موجود');
      const oldV = {}; const newV = {};
      for (const k of Object.keys(data)) { if (String(cur[k] ?? '') !== String(data[k] ?? '')) { oldV[k] = cur[k]; newV[k] = data[k]; } }
      if (!Object.keys(newV).length) return;
      if ('breakdown_date' in newV || 'breakdown_type' in newV) { // تغيير بيانات العطل من الجدول الشهري ينقل السجل إلى العطل المناسب
        const nb = await A.ensureBreakdown(t, user, ip, cur.vehicle_id, cur.center_id, { breakdown_date: data.breakdown_date ?? cur.breakdown_date, breakdown_type: data.breakdown_type ?? cur.breakdown_type, notes: cur.notes });
        newV.breakdown_id = nb.id; oldV.breakdown_id = cur.breakdown_id;
      }
      const cols = Object.keys(newV);
      await t.q(`UPDATE maintenance_records SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = ${A.NOW}, updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newV[k]), user.id, id]);
      await A.audit(t, user, ip, 'update', 'record', id, cur.center_id, oldV, newV);
    });
    A.invalidate('dash');
    return getRecord(user, id);
  });

  A.route('DELETE', '/api/records/:id', { perm: 'records.delete' }, async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const cur = await t.one('SELECT id, center_id, vehicle_id FROM maintenance_records WHERE id = $1 AND deleted_at IS NULL', [id]);
      if (!cur || (!isAdmin(user) && cur.center_id !== user.center_id)) throw notFound('السجل غير موجود');
      await t.q(`UPDATE maintenance_records SET deleted_at = ${A.NOW}, deleted_by = $1 WHERE id = $2`, [user.id, id]);
      await A.audit(t, user, ip, 'delete', 'record', id, cur.center_id, { vehicle_id: cur.vehicle_id }, null);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true };
  });
  A.route('POST', '/api/records/:id/restore', { roles: ['super_admin'] }, async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const cur = await t.one('SELECT id, center_id FROM maintenance_records WHERE id = $1 AND deleted_at IS NOT NULL', [id]);
      if (!cur) throw notFound('السجل غير موجود في المحذوفات');
      await t.q('UPDATE maintenance_records SET deleted_at = NULL, deleted_by = NULL WHERE id = $1', [id]);
      await A.audit(t, user, ip, 'restore', 'record', id, cur.center_id, null, null);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true };
  });

  // ───── التصدير: رابط موقّع قصير العمر ثم تنزيل بالبث ─────
  const canExport = (u) => isAdmin(u) || u.perms.has('records.export');
  // قراءة دفعات بمفتاح الترتيب (السيارة ثم تاريخ الصيانة ثم المعرّف تصاعديًا): لا أوفست ولا مؤشرات خادم → يعمل على Turso/HTTP
  async function* exportRows(f) {
    let last = null;
    for (;;) {
      const n = f.params.length;
      const where = last ? `${f.where} AND (r.vehicle_id > $${n + 1} OR (r.vehicle_id = $${n + 1} AND (r.maintenance_date > $${n + 2} OR (r.maintenance_date = $${n + 2} AND r.id > $${n + 3}))))` : f.where;
      const rows = (await db.q(`SELECT ${SELECT} FROM ${FROM} WHERE ${where} ORDER BY r.vehicle_id ASC, r.maintenance_date ASC, r.id ASC LIMIT 2000`, last ? [...f.params, last.vehicle_id, last.maintenance_date, last.id] : f.params)).rows;
      if (!rows.length) return;
      yield rows; last = rows[rows.length - 1];
      if (rows.length < 2000) return;
    }
  }
  A.route('POST', '/api/export/link', async ({ user, body }) => {
    if (!canExport(user)) throw forbidden('ليست لديك صلاحية التصدير');
    const keep = ['id', 'center_id', 'q', 'code', 'breakdown_type', 'type_id', 'user_id', 'from', 'to', 'month', 'from_month', 'to_month', 'date_field', 'vehicle_id', 'deleted'];
    const filters = {}; for (const k of keep) if (body[k] !== undefined && body[k] !== '' && body[k] !== null) filters[k] = String(body[k]).slice(0, 200);
    const st = signJwt({ sub: user.id, p: 'exp', f: filters }, cfg.jwtSecret, 60);
    return { url: `/api/export/download?st=${st}` };
  });
  A.route('GET', '/api/export/download', { auth: false }, async ({ query, res, req }) => {
    const pl = verifyJwt(query.st, cfg.jwtSecret);
    if (!pl || pl.p !== 'exp') throw unauth('رابط التصدير منتهي، أعد المحاولة');
    const row = await db.one('SELECT token_version FROM users WHERE id = $1', [pl.sub]);
    const user = row && await A.loadUser(pl.sub, row.token_version);
    if (!user || !canExport(user)) throw forbidden();
    A.rateLimit(`exp:${user.id}`, 20, 60_000);
    const f = recordFilter(user, pl.f || {});
    let centerLabel = 'جميع المراكز والوحدات';
    if (!isAdmin(user)) centerLabel = user.center_name; else if (int(pl.f?.center_id)) centerLabel = (await db.one('SELECT name FROM centers WHERE id = $1', [int(pl.f.center_id)]))?.name || centerLabel;
    const single = int(pl.f?.id);
    const filterText = Object.entries(pl.f || {}).filter(([k]) => !['sort', 'dir', 'center_id'].includes(k)).map(([k, v]) => `${k}=${v}`).join('، ') || 'بدون';
    const name = `${single ? `سجل-صيانة-${single}` : `سجلات-الصيانة-${centerLabel.replace(/[\\/:*?"<>|\s]+/g, '-')}`}-${stamp(cfg.tz).slice(0, 10)}.xlsx`;
    if ((A.exporting || 0) >= (cfg.maxExports ?? 3)) throw new HttpError(429, 'عمليات تصدير كثيرة حاليًا، أعد المحاولة بعد لحظات');
    const rows = exportRows(f);
    await A.db.tx((t) => A.audit(t, user, A.clientIp(req), 'export', 'record', single || null, int(pl.f?.center_id) || user.center_id, null, { filters: pl.f || {} }));
    A.exporting = (A.exporting || 0) + 1;
    try { await streamXlsx(res, { filename: name, rows, tz: cfg.tz, info: [
      ['اسم النظام', 'منظومة الصيانة العامة للحملة الميكانيكية بالديوان العام'], ['المركز / الوحدة', centerLabel],
      ['تاريخ ووقت الاستخراج', `${stamp(cfg.tz)} (${cfg.tz})`], ['استخرجه', user.full_name], ['الفلاتر المطبقة', filterText],
    ] }); } finally { A.exporting--; }
    return RAW;
  });

  // ───── المرفقات (اختيارية: صورة / PDF / Word / Excel) ─────
  const MAX_FILE = 3 * 1024 * 1024; // أقل من حد جسم الطلب في Vercel (4.5MB)
  const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const has = (buf, str) => buf.includes(Buffer.from(str, 'latin1'));
  function sniff(buf, ext) {
    if (!buf.length) return 'الملف فارغ';
    const head = buf.subarray(0, 8);
    const ole = head.equals(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]));
    if (ext === 'pdf') { if (!buf.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'الملف ليس PDF صحيحًا'; if (has(buf, '/JavaScript') || has(buf, '/JS') || has(buf, '/Launch') || has(buf, '/EmbeddedFile') || has(buf, '/OpenAction') || has(buf, '/AA') || has(buf, '/RichMedia') || has(buf, '/XFA') || has(buf, '/SubmitForm') || has(buf, '/ImportData')) return 'ملف PDF يحتوي على محتوى نشط غير مسموح'; return null; }
    if (ext === 'png') return head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47])) ? null : 'الملف ليس صورة PNG صحيحة';
    if (ext === 'jpg' || ext === 'jpeg') return head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF ? null : 'الملف ليس صورة JPEG صحيحة';
    if (ext === 'webp') return buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP' ? null : 'الملف ليس صورة WebP صحيحة';
    if (ext === 'docx' || ext === 'xlsx') {
      if (!(buf[0] === 0x50 && buf[1] === 0x4B)) return 'الملف ليس بصيغة Office صحيحة';
      if (!has(buf, ext === 'docx' ? 'word/' : 'xl/')) return `الملف ليس ${ext === 'docx' ? 'Word' : 'Excel'} صحيحًا`;
      if (has(buf, 'vbaProject.bin') || has(buf, 'oleObject') || has(buf, 'externalLinks')) return 'الملف يحتوي على ماكرو أو عناصر مضمّنة غير مسموحة';
      return null;
    }
    if (ext === 'doc' || ext === 'xls') { if (!ole) return 'الملف ليس بصيغة Office صحيحة'; const u16 = (t) => Buffer.from(t, 'utf16le'); if (has(buf, '_VBA_PROJECT') || has(buf, 'VBA') || buf.includes(u16('VBA')) || buf.includes(u16('Macros')) || buf.includes(u16('_VBA_PROJECT')) || buf.includes(u16('ObjectPool')) || has(buf, 'Macros')) return 'الملف يحتوي على ماكرو غير مسموح'; return null; }
    return 'نوع الملف غير مسموح';
  }
  const cleanName = (n) => stripCtl(String(n || '')).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(-120);
  const extOf = (n) => (/\.([A-Za-z0-9]{2,5})$/.exec(n)?.[1] || '').toLowerCase();
  async function recordInScope(t, user, id) {
    const r = await t.one('SELECT id, center_id FROM maintenance_records WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (!r || (!isAdmin(user) && r.center_id !== user.center_id)) throw notFound('السجل غير موجود');
    return r;
  }
  A.route('POST', '/api/records/:id/attachment', { raw: MAX_FILE }, async ({ user, params, query, raw, ip }) => {
    if (!isAdmin(user) && !user.perms.has('records.create') && !user.perms.has('records.edit')) throw forbidden();
    const id = int(params.id); if (!id) throw notFound();
    const name = cleanName(query.name); const ext = extOf(name);
    if (!name || !TYPES[ext]) throw bad('نوع الملف غير مسموح. المسموح: صور (PNG/JPG/WebP) أو PDF أو Word أو Excel');
    const err = sniff(raw, ext); if (err) throw bad(err);
    const out = await db.tx(async (t) => {
      const r = await recordInScope(t, user, id);
      const old = await t.one('SELECT id, name FROM attachments WHERE record_id = $1', [id]);
      if (old) await t.q('DELETE FROM attachments WHERE id = $1', [old.id]);
      const ins = await t.one('INSERT INTO attachments(record_id, name, mime, size, data, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [id, name, TYPES[ext], raw.length, raw, user.id]);
      await A.audit(t, user, ip, 'attach', 'record', id, r.center_id, old ? { file: old.name } : null, { file: name, size: raw.length });
      return { id: ins.id, name, size: raw.length };
    });
    return A.status(201, out);
  });
  A.route('DELETE', '/api/attachments/:id', async ({ user, params, ip }) => {
    if (!isAdmin(user) && !user.perms.has('records.edit')) throw forbidden();
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const a = await t.one('SELECT a.id, a.name, r.center_id, r.id AS rid FROM attachments a JOIN maintenance_records r ON r.id = a.record_id WHERE a.id = $1', [id]);
      if (!a || (!isAdmin(user) && a.center_id !== user.center_id)) throw notFound('المرفق غير موجود');
      await t.q('DELETE FROM attachments WHERE id = $1', [id]);
      await A.audit(t, user, ip, 'detach', 'record', a.rid, a.center_id, { file: a.name }, null);
    });
    return { ok: true };
  });
  A.route('POST', '/api/attachments/:id/link', async ({ user, params }) => {
    const id = int(params.id); if (!id) throw notFound();
    const a = await db.one('SELECT a.id, r.center_id FROM attachments a JOIN maintenance_records r ON r.id = a.record_id WHERE a.id = $1 AND r.deleted_at IS NULL', [id]);
    if (!a || (!isAdmin(user) && a.center_id !== user.center_id)) throw notFound('المرفق غير موجود');
    return { url: `/api/attachments/${id}/file?st=${signJwt({ sub: user.id, p: 'att', a: id }, cfg.jwtSecret, 60)}` };
  });
  A.route('GET', '/api/attachments/:id/file', { auth: false }, async ({ params, query, res }) => {
    const pl = verifyJwt(query.st, cfg.jwtSecret); const id = int(params.id);
    if (!pl || pl.p !== 'att' || pl.a !== id) throw unauth('رابط المرفق منتهي، أعد المحاولة');
    const row = await db.one('SELECT token_version FROM users WHERE id = $1', [pl.sub]);
    const user = row && await A.loadUser(pl.sub, row.token_version); if (!user) throw unauth();
    const a = await db.one('SELECT a.name, a.mime, a.size, a.data, r.center_id FROM attachments a JOIN maintenance_records r ON r.id = a.record_id WHERE a.id = $1 AND r.deleted_at IS NULL', [id]);
    if (!a || (!isAdmin(user) && a.center_id !== user.center_id)) throw notFound('المرفق غير موجود');
    const buf = Buffer.from(a.data); const inline = a.mime.startsWith('image/');
    res.writeHead(200, { 'content-type': a.mime, 'content-length': buf.length, 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="file"; filename*=UTF-8''${encodeURIComponent(a.name)}`, 'cache-control': 'private, no-store', 'content-security-policy': "sandbox; default-src 'none'; img-src 'self'", 'x-content-type-options': 'nosniff' });
    res.end(buf); return RAW;
  });

  // ───── الحذف النهائي (Hard delete) — للمدير فقط، لتفريغ مساحة قاعدة البيانات ─────
  // يُبقي سجل التدقيق (ملخص ما حُذف) ولا يُبقي بيانات السجلات نفسها ولا مرفقاتها
  A.route('DELETE', '/api/records/:id/purge', ADMIN_ONLY(), async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const r = await t.one('SELECT r.id, r.center_id, v.number, vc.code, r.maintenance_date, r.breakdown_type FROM maintenance_records r JOIN vehicles v ON v.id = r.vehicle_id JOIN vehicle_codes vc ON vc.id = v.code_id WHERE r.id = $1', [id]);
      if (!r) throw notFound('السجل غير موجود');
      await t.q('DELETE FROM attachments WHERE record_id = $1', [id]); await t.q('DELETE FROM maintenance_records WHERE id = $1', [id]);
      await A.audit(t, user, ip, 'purge', 'record', id, r.center_id, { vehicle: r.number, code: r.code, maintenance_date: r.maintenance_date, breakdown_type: r.breakdown_type }, null);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true };
  });
  // حذف سيارة نهائيًا مع كل سجلاتها ومرفقاتها → يتحرر كودها للاستخدام من جديد
  A.route('DELETE', '/api/vehicles/:id', ADMIN_ONLY(), async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    const out = await db.tx(async (t) => {
      const v = await t.one('SELECT v.id, v.number, v.center_id, vc.code FROM vehicles v JOIN vehicle_codes vc ON vc.id = v.code_id WHERE v.id = $1', [id]);
      if (!v) throw notFound('السيارة غير موجودة');
      const n = (await t.one('SELECT count(*) AS n FROM maintenance_records WHERE vehicle_id = $1', [id])).n;
      await t.q('DELETE FROM attachments WHERE record_id IN (SELECT id FROM maintenance_records WHERE vehicle_id = $1)', [id]);
      await t.q('DELETE FROM maintenance_records WHERE vehicle_id = $1', [id]); await t.q('DELETE FROM breakdowns WHERE vehicle_id = $1', [id]); await t.q('DELETE FROM vehicles WHERE id = $1', [id]);
      await A.audit(t, user, ip, 'purge', 'vehicle', id, v.center_id, { number: v.number, code: v.code, records: n }, null);
      return { records: n };
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true, ...out };
  });
  // حذف نهائي بالجملة: مركز و/أو نطاق شهور. dry=true يعرض العدد فقط. التنفيذ يتطلب عبارة تأكيد.
  A.route('POST', '/api/admin/purge', ADMIN_ONLY(), async ({ user, body, ip }) => {
    const f = recordFilter(user, { center_id: body.center_id, from_month: body.from_month, to_month: body.to_month, deleted: body.only_deleted ? '1' : 'any' });
    const hasScope = int(body.center_id) || body.from_month || body.to_month || body.only_deleted;
    if (!hasScope && body.all !== true) throw bad('حدّد المركز أو الشهور، أو اختر «كل البيانات» صراحةً');
    const count = (await db.one(`SELECT count(*) AS n FROM maintenance_records r WHERE ${f.where || '1=1'}`, f.params)).n;
    if (body.dry) return { count };
    if (body.confirm !== 'حذف نهائي') throw bad('اكتب عبارة التأكيد «حذف نهائي» لإتمام العملية');
    await db.tx(async (t) => {
      const affected = (await t.q(`SELECT DISTINCT r.breakdown_id AS b FROM maintenance_records r WHERE r.breakdown_id IS NOT NULL AND ${f.where || '1=1'}`, f.params)).rows.map((x) => x.b);
      await t.q(`DELETE FROM attachments WHERE record_id IN (SELECT r.id FROM maintenance_records r WHERE ${f.where || '1=1'})`, f.params);
      await t.q(`DELETE FROM maintenance_records WHERE id IN (SELECT r.id FROM maintenance_records r WHERE ${f.where || '1=1'})`, f.params);
      for (let i = 0; i < affected.length; i += 500) { const ch = affected.slice(i, i + 500); await t.q(`DELETE FROM breakdowns WHERE id IN (${ch.map((_, j) => `$${j + 1}`).join(',')}) AND NOT EXISTS (SELECT 1 FROM maintenance_records r WHERE r.breakdown_id = breakdowns.id)`, ch); } // أعطال بلا عمليات بعد الحذف
      if (body.all === true && !hasScope) await t.q('DELETE FROM breakdowns WHERE NOT EXISTS (SELECT 1 FROM maintenance_records r WHERE r.breakdown_id = breakdowns.id)');
      await A.audit(t, user, ip, 'purge', 'records', null, int(body.center_id), null, { count, center_id: int(body.center_id), from_month: body.from_month || null, to_month: body.to_month || null, only_deleted: !!body.only_deleted });
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true, count };
  });
  void slim; void pick;
}
