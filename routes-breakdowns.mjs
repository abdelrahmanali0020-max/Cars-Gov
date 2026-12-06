import { bad, forbidden, notFound, normPlate, normText, stripCtl } from './util.mjs';
import { validateRecord, assertValid, validatePlate, isDate } from './validate.mjs';

const likeEsc = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const int = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const COUNT_CAP = 100000;
const SEL = `b.id, b.center_id, c.name AS center_name, b.vehicle_id, v.number AS vehicle_number, vc.code, b.breakdown_date, b.breakdown_type, b.notes,
  b.created_at, cu.full_name AS created_by, b.user_id, b.updated_at, b.deleted_at,
  (SELECT count(*) FROM maintenance_records r WHERE r.breakdown_id = b.id AND r.deleted_at IS NULL) AS ops`;
const FRM = `breakdowns b JOIN vehicles v ON v.id = b.vehicle_id JOIN vehicle_codes vc ON vc.id = v.code_id JOIN centers c ON c.id = b.center_id JOIN users cu ON cu.id = b.user_id`;
const SORTS = { id: 'b.id', breakdown_date: 'b.breakdown_date', vehicle_number: 'v.number_norm', code: 'vc.code', breakdown_type: 'b.breakdown_type', center: 'c.sort' };

export function registerBreakdowns(A) {
  const { db } = A;
  const isAdmin = (u) => u.role === 'super_admin';

  // عطل بنفس (سيارة + تاريخ + نوع) يُعاد استخدامه بدل تكراره
  A.ensureBreakdown = async (t, user, ip, vehicleId, centerId, { breakdown_date, breakdown_type, notes }) => {
    const ex = await t.one('SELECT id FROM breakdowns WHERE vehicle_id = $1 AND breakdown_date = $2 AND breakdown_type = $3 AND deleted_at IS NULL ORDER BY id LIMIT 1', [vehicleId, breakdown_date, breakdown_type]);
    if (ex) return { id: ex.id, created: false };
    const id = (await t.one('INSERT INTO breakdowns(vehicle_id, center_id, user_id, breakdown_date, breakdown_type, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [vehicleId, centerId, user.id, breakdown_date, breakdown_type, notes ?? null])).id;
    await A.audit(t, user, ip, 'create', 'breakdown', id, centerId, null, { vehicle_id: vehicleId, breakdown_date, breakdown_type });
    return { id, created: true };
  };

  function filter(user, p) {
    const w = []; const a = [];
    const add = (sql, v) => { a.push(v); return sql.replace('?', `$${a.length}`); };
    if (!isAdmin(user)) w.push(add('b.center_id = ?', user.center_id)); else if (int(p.center_id)) w.push(add('b.center_id = ?', int(p.center_id)));
    if (isAdmin(user) && p.deleted === 'any') { /* الكل */ } else w.push(isAdmin(user) && p.deleted === '1' ? 'b.deleted_at IS NOT NULL' : 'b.deleted_at IS NULL');
    if (p.id) w.push(add('b.id = ?', int(p.id) || -1));
    if (p.vehicle_id) w.push(add('b.vehicle_id = ?', int(p.vehicle_id) || -1));
    const q = normPlate(p.q || ''); if (q) w.push(add(`b.vehicle_id IN (SELECT id FROM vehicles WHERE number_norm LIKE ? ESCAPE '\\')`, `%${likeEsc(q)}%`));
    if (p.code !== undefined && p.code !== '') { const c = int(normText(p.code)); w.push(add('b.vehicle_id IN (SELECT v2.id FROM vehicles v2 JOIN vehicle_codes c2 ON c2.id = v2.code_id WHERE c2.code = ?)', c || -1)); }
    const bt = stripCtl(p.breakdown_type || '').trim(); if (bt) w.push(add(`b.breakdown_type LIKE ? ESCAPE '\\'`, `%${likeEsc(bt)}%`));
    if (p.from) { if (!isDate(p.from)) throw bad('تاريخ البداية غير صحيح'); w.push(add('b.breakdown_date >= ?', p.from)); }
    if (p.to) { if (!isDate(p.to)) throw bad('تاريخ النهاية غير صحيح'); w.push(add('b.breakdown_date <= ?', p.to)); }
    const dir = p.dir === 'asc' ? 'ASC' : 'DESC'; const sk = SORTS[p.sort] ? p.sort : 'breakdown_date';
    return { where: w.join(' AND '), params: a, order: `${SORTS[sk]} ${dir}, b.id ${dir}` };
  }
  const getOne = async (user, id, allowDeleted) => {
    const f = filter(user, { id, deleted: allowDeleted && isAdmin(user) ? 'any' : undefined });
    const r = await db.one(`SELECT ${SEL} FROM ${FRM} WHERE ${f.where}`, f.params);
    if (!r) throw notFound('العطل غير موجود'); return r;
  };
  const parse = (body, partial) => {
    const src = {}; for (const k of ['breakdown_date', 'breakdown_type', 'notes']) if (body[k] !== undefined) src[k] = body[k];
    const d = assertValid(validateRecord(src, { partial: true }));
    if (!partial) { const e = {}; if (!d.breakdown_date) e.breakdown_date = 'تاريخ العطل مطلوب'; if (!d.breakdown_type) e.breakdown_type = 'نوع العطل مطلوب'; if (Object.keys(e).length) throw bad('يرجى تصحيح الحقول المحددة', { errors: e }); }
    return d;
  };

  A.route('GET', '/api/breakdowns', async ({ user, query }) => {
    const f = filter(user, query);
    const page = Math.max(1, Math.min(Number(query.page) || 1, 100000)); const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 200);
    const [rows, cnt] = await Promise.all([
      db.q(`SELECT ${SEL} FROM ${FRM} WHERE ${f.where} ORDER BY ${f.order} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, f.params),
      db.one(`SELECT count(*) AS n FROM (SELECT 1 FROM breakdowns b WHERE ${f.where} LIMIT ${COUNT_CAP + 1}) x`, f.params),
    ]);
    return { rows: rows.rows, total: Math.min(cnt.n, COUNT_CAP), capped: cnt.n > COUNT_CAP, page, limit };
  });
  A.route('GET', '/api/breakdowns/:id', async ({ user, params }) => { if (!int(params.id)) throw notFound(); return getOne(user, int(params.id), true); });

  // إنشاء عطل (الخطوة الأولى في النموذج) — يسجّل السيارة الجديدة بكودها إن لزم
  A.route('POST', '/api/breakdowns', { perm: 'records.create' }, async ({ user, body, ip }) => {
    if (isAdmin(user)) throw forbidden('تسجيل الأعطال مخصص لمستخدمي المراكز');
    const d = parse(body, false); const errs = {}; let plate = null;
    if (!int(body.vehicle_id)) { const pl = validatePlate(body.vehicle_number); if (pl.error) errs.vehicle_number = pl.error; else plate = pl.value; if (!int(body.code_id)) errs.code_id = 'اختر كود السيارة'; }
    if (Object.keys(errs).length) throw bad('يرجى تصحيح الحقول المحددة', { errors: errs });
    const out = await db.tx(async (t) => {
      let vid = int(body.vehicle_id);
      if (vid) { if (!(await t.one('SELECT id FROM vehicles WHERE id = $1 AND center_id = $2', [vid, user.center_id]))) throw notFound('السيارة غير موجودة في مركزك'); }
      else vid = (await A.registerVehicle(t, user, ip, plate, int(body.code_id))).id;
      return A.ensureBreakdown(t, user, ip, vid, user.center_id, d);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return A.status(out.created ? 201 : 200, await getOne(user, out.id));
  });

  A.route('PUT', '/api/breakdowns/:id', { perm: 'records.edit' }, async ({ user, params, body, ip }) => {
    const id = int(params.id); if (!id) throw notFound(); const d = parse(body, true);
    if (!Object.keys(d).length) throw bad('لا توجد تغييرات');
    await db.tx(async (t) => {
      const cur = await t.one('SELECT * FROM breakdowns WHERE id = $1 AND deleted_at IS NULL', [id]);
      if (!cur || (!isAdmin(user) && cur.center_id !== user.center_id)) throw notFound('العطل غير موجود');
      const oldV = {}; const newV = {};
      for (const k of Object.keys(d)) if (String(cur[k] ?? '') !== String(d[k] ?? '')) { oldV[k] = cur[k]; newV[k] = d[k]; }
      if (!Object.keys(newV).length) return;
      const cols = Object.keys(newV);
      await t.q(`UPDATE breakdowns SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = ${A.NOW}, updated_by = $${cols.length + 1} WHERE id = $${cols.length + 2}`, [...cols.map((k) => newV[k]), user.id, id]);
      await t.q(`UPDATE maintenance_records SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE breakdown_id = $${cols.length + 1}`, [...cols.map((k) => newV[k]), id]); // نسخ مطابقة داخل السجلات
      await A.audit(t, user, ip, 'update', 'breakdown', id, cur.center_id, oldV, newV);
    });
    A.invalidate('dash');
    return getOne(user, id);
  });

  A.route('DELETE', '/api/breakdowns/:id', { perm: 'records.delete' }, async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const cur = await t.one('SELECT id, center_id, vehicle_id FROM breakdowns WHERE id = $1 AND deleted_at IS NULL', [id]);
      if (!cur || (!isAdmin(user) && cur.center_id !== user.center_id)) throw notFound('العطل غير موجود');
      await t.q(`UPDATE breakdowns SET deleted_at = ${A.NOW}, deleted_by = $1 WHERE id = $2`, [user.id, id]);
      await t.q(`UPDATE maintenance_records SET deleted_at = ${A.NOW}, deleted_by = $1 WHERE breakdown_id = $2 AND deleted_at IS NULL`, [user.id, id]);
      await A.audit(t, user, ip, 'delete', 'breakdown', id, cur.center_id, { vehicle_id: cur.vehicle_id }, null);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true };
  });
  A.route('POST', '/api/breakdowns/:id/restore', { roles: ['super_admin'] }, async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const cur = await t.one('SELECT id, center_id, deleted_at FROM breakdowns WHERE id = $1 AND deleted_at IS NOT NULL', [id]);
      if (!cur) throw notFound('العطل غير موجود في المحذوفات');
      await t.q('UPDATE breakdowns SET deleted_at = NULL, deleted_by = NULL WHERE id = $1', [id]);
      await t.q('UPDATE maintenance_records SET deleted_at = NULL, deleted_by = NULL WHERE breakdown_id = $1 AND deleted_at = $2', [id, cur.deleted_at]);
      await A.audit(t, user, ip, 'restore', 'breakdown', id, cur.center_id, null, null);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true };
  });
  A.route('DELETE', '/api/breakdowns/:id/purge', { roles: ['super_admin'] }, async ({ user, params, ip }) => {
    const id = int(params.id); if (!id) throw notFound();
    await db.tx(async (t) => {
      const b = await t.one('SELECT id, center_id, vehicle_id, breakdown_date, breakdown_type FROM breakdowns WHERE id = $1', [id]);
      if (!b) throw notFound('العطل غير موجود');
      await t.q('DELETE FROM attachments WHERE record_id IN (SELECT id FROM maintenance_records WHERE breakdown_id = $1)', [id]);
      await t.q('DELETE FROM maintenance_records WHERE breakdown_id = $1', [id]); await t.q('DELETE FROM breakdowns WHERE id = $1', [id]);
      await A.audit(t, user, ip, 'purge', 'breakdown', id, b.center_id, { vehicle_id: b.vehicle_id, breakdown_date: b.breakdown_date, breakdown_type: b.breakdown_type }, null);
    });
    A.invalidate('dash'); A.invalidate('centers:sum');
    return { ok: true };
  });
}
