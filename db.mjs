import { createClient } from '@libsql/client';
import { DDL, DDL_BREAKDOWNS, SCHEMA_VERSION, CENTERS_SEED, MAINT_TYPES_SEED } from './schema.mjs';

// $1,$2 → ?1,?2 (SQLite يدعم الوسائط المرقّمة وتكرارها)
const toSql = (s) => s.replace(/\$(\d+)/g, '?$1');
const isRead = (s) => /^\s*(select|with|pragma)\b/i.test(s) && !/\b(insert|update|delete)\b/i.test(s.split(/\bselect\b/i)[0] || '');
// توحيد أخطاء القيود لتطابق ما تتوقعه طبقة المسارات
function norm(e) {
  const m = String(e?.message || '');
  if (/UNIQUE constraint failed/i.test(m)) { e.code = '23505'; e.constraint = m.split('failed:')[1]?.trim() || ''; }
  else if (/FOREIGN KEY constraint failed/i.test(m)) e.code = '23503';
  else if (/CHECK constraint failed|NOT NULL constraint failed/i.test(m)) e.code = '23514';
  else if (/does not belong|cannot move a code/i.test(m)) e.code = '23503';
  return e;
}
const plain = (r) => r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));
const arg = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v instanceof Date ? v.toISOString() : v);

export function createDb(url, { authToken } = {}) {
  const client = createClient({ url, authToken });
  const isFile = url.startsWith('file:');
  // الكتابات تُنفَّذ واحدة تلو الأخرى داخل هذه العملية (SQLite كاتب واحد)؛ القراءات متوازية
  let chain = Promise.resolve();
  const exclusive = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
  const SLOW = Number(process.env.SLOW_QUERY_MS) || 0;
  const exec1 = async (ex, text, params = []) => { const t0 = SLOW ? performance.now() : 0; try { const r = await ex.execute({ sql: toSql(text), args: params.map(arg) }); if (SLOW && performance.now() - t0 > SLOW) console.warn(`[slow ${Math.round(performance.now() - t0)}ms]`, text.replace(/\s+/g, ' ').slice(0, 400)); return { rows: plain(r), rowCount: r.rowsAffected }; } catch (e) { throw norm(e); } };
  const q = (text, params = []) => (isRead(text) ? exec1(client, text, params) : exclusive(() => exec1(client, text, params)));
  const one = async (text, params) => (await q(text, params)).rows[0] || null;
  const tx = (fn) => exclusive(async () => {
    const t = await client.transaction('write');
    try {
      const h = { q: (text, params) => exec1(t, text, params), one: async (text, params) => (await exec1(t, text, params)).rows[0] || null };
      const out = await fn(h); await t.commit(); return out;
    } catch (e) { try { await t.rollback(); } catch { /* */ } throw e; } finally { t.close(); }
  });
  const batch = (stmts) => exclusive(async () => { try { await client.batch(stmts.map(([s, a]) => ({ sql: toSql(s), args: (a || []).map(arg) })), 'write'); } catch (e) { throw norm(e); } });
  const exec = (sql) => exclusive(() => client.executeMultiple(sql));
  return { client, q, one, tx, batch, exec, isFile, end: async () => { client.close(); } };
}

export async function migrate(db, log = () => {}) {
  if (db.isFile) { try { await db.q('PRAGMA journal_mode=WAL'); await db.q('PRAGMA busy_timeout=5000'); } catch { /* */ } }
  let st = {};
  try { for (const r of (await db.q('SELECT key, value FROM system_settings')).rows) st[r.key] = r.value; } catch { st = {}; }
  if (st.schema_version === SCHEMA_VERSION && st.seeded === '1') return;
  await db.exec(DDL);
  // ترحيل قواعد بيانات أقدم: عمود breakdown_id ثم جدول الأعطال وتعبئته من السجلات الحالية
  const cols = (await db.q('PRAGMA table_info(maintenance_records)')).rows.map((r) => r.name);
  if (!cols.includes('breakdown_id')) await db.q('ALTER TABLE maintenance_records ADD COLUMN breakdown_id INTEGER');
  await db.exec(DDL_BREAKDOWNS);
  if ((await db.one('SELECT count(*) AS n FROM maintenance_records WHERE breakdown_id IS NULL')).n > 0) {
    await db.q(`INSERT INTO breakdowns(vehicle_id, center_id, user_id, breakdown_date, breakdown_type, notes, created_at, is_demo)
      SELECT vehicle_id, center_id, min(user_id), breakdown_date, breakdown_type, max(notes), min(created_at), max(is_demo) FROM maintenance_records WHERE breakdown_id IS NULL GROUP BY vehicle_id, center_id, breakdown_date, breakdown_type`);
    await db.q(`UPDATE maintenance_records SET breakdown_id = (SELECT b.id FROM breakdowns b WHERE b.vehicle_id = maintenance_records.vehicle_id AND b.breakdown_date = maintenance_records.breakdown_date AND b.breakdown_type = maintenance_records.breakdown_type ORDER BY b.id LIMIT 1) WHERE breakdown_id IS NULL`);
  }
  await db.batch([
    ...CENTERS_SEED.map(([n, a, b, s]) => ['INSERT OR IGNORE INTO centers(name,code_from,code_to,sort) VALUES ($1,$2,$3,$4)', [n, a, b, s]]),
    ...MAINT_TYPES_SEED.map((n, i) => ['INSERT OR IGNORE INTO maintenance_types(name,sort) VALUES ($1,$2)', [n, i + 1]]),
  ]);
  if (st.seeded !== '1') { // أكواد النطاقات تُولَّد مرة واحدة فقط (لا تُعاد بعد تعطيل/نقل أكواد)
    const centers = (await db.q('SELECT id, code_from, code_to FROM centers')).rows; const stm = [];
    for (const c of centers) for (let k = c.code_from; k <= c.code_to; k++) stm.push(['INSERT OR IGNORE INTO vehicle_codes(center_id, code) VALUES ($1,$2)', [c.id, k]]);
    for (let i = 0; i < stm.length; i += 500) await db.batch(stm.slice(i, i + 500));
    await db.q(`INSERT OR REPLACE INTO system_settings(key,value) VALUES ('seeded','1')`);
  }
  await db.q(`INSERT OR REPLACE INTO system_settings(key,value) VALUES ('schema_version', $1)`, [SCHEMA_VERSION]);
  log('database ready');
}
