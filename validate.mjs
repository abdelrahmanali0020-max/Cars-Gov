import { bad, normText, stripCtl } from './util.mjs';
import { RECEIVED_FROM } from './schema.mjs';

export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const num = (v) => (typeof v === 'string' ? Number(normText(v).replace(',', '.')) : v);
function text(v, max) { const s = stripCtl(v ?? '').replace(/\s+\n/g, '\n').trim(); return s.length > max ? null : s; }

// يُرجع {data, errors}. errors: {field: رسالة} لعرضها بجوار الحقل
export function validateRecord(b, { partial = false } = {}) {
  const e = {}; const d = {};
  const has = (k) => !partial || b[k] !== undefined;
  const req = (k, label, max) => {
    if (!has(k)) return;
    const s = text(b[k], max);
    if (s === null) e[k] = `${label}: الحد الأقصى ${max} حرف`;
    else if (!s) e[k] = `${label} مطلوب`;
    else d[k] = s;
  };
  const opt = (k, label, max) => {
    if (b[k] === undefined) return;
    const s = text(b[k], max);
    if (s === null) e[k] = `${label}: الحد الأقصى ${max} حرف`; else d[k] = s || null;
  };
  const date = (k, label) => {
    if (!has(k)) return;
    if (!isDate(b[k])) e[k] = `${label} مطلوب بصيغة صحيحة`; else d[k] = b[k];
  };
  const int = (k, label, max = 100000) => {
    if (b[k] === undefined || b[k] === '' || b[k] === null) { if (!partial || b[k] === '' || b[k] === null) d[k] = 0; return; }
    const n = num(b[k]);
    if (!Number.isFinite(n) || !Number.isInteger(n)) e[k] = `${label}: أدخل رقمًا صحيحًا`;
    else if (n < 0) e[k] = `${label}: لا يمكن إدخال قيمة سالبة`;
    else if (n > max) e[k] = `${label}: القيمة كبيرة جدًا`;
    else d[k] = n;
  };
  const dec = (k, label, max, nullable, places = 2) => {
    if (b[k] === undefined) return;
    if (b[k] === '' || b[k] === null) { d[k] = nullable ? null : 0; return; }
    const n = num(b[k]);
    if (!Number.isFinite(n)) e[k] = `${label}: أدخل رقمًا صحيحًا`;
    else if (n < 0) e[k] = `${label}: لا يمكن إدخال قيمة سالبة`;
    else if (n > max) e[k] = `${label}: القيمة كبيرة جدًا`;
    else d[k] = Math.round(n * 10 ** places) / 10 ** places;
  };
  date('breakdown_date', 'تاريخ العطل');
  req('breakdown_type', 'نوع العطل', 200);
  opt('notes', 'الملاحظات', 2000);
  date('maintenance_date', 'تاريخ الصيانة');
  if (has('maintenance_type_id')) {
    const n = num(b.maintenance_type_id);
    if (!Number.isInteger(n) || n <= 0) e.maintenance_type_id = 'نوع الصيانة مطلوب'; else d.maintenance_type_id = n;
  }
  int('tires_qty', 'عدد الكاوتش'); int('batteries_qty', 'عدد البطاريات'); int('filters_qty', 'الفلاتر');
  dec('oil_qty', 'كمية الزيت', 99999, false, 2);
  dec('odometer', 'العداد', 99999999, true, 1);
  opt('spare_parts', 'قطع الغيار', 1000); opt('officer', 'مسؤول الصيانة', 120); opt('driver', 'السائق', 120); opt('tire_size', 'مقاس الكاوتش', 60);
  if (b.received_from !== undefined) {
    const s = text(b.received_from, 20);
    if (!s) d.received_from = null; else if (!RECEIVED_FROM.includes(s)) e.received_from = 'قيمة "واردة من" غير صحيحة'; else d.received_from = s;
  }
  return { data: d, errors: e };
}
export function assertValid({ data, errors }) {
  if (Object.keys(errors).length) throw bad('يرجى تصحيح الحقول المحددة', { errors });
  return data;
}
export function validatePlate(v) {
  const s = text(v, 40);
  if (s === null) return { error: 'رقم السيارة: الحد الأقصى 40 حرفًا' };
  if (!s) return { error: 'رقم السيارة مطلوب' };
  return { value: s };
}
