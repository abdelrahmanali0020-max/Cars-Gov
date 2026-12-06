import ExcelJS from 'exceljs';

const thin = { style: 'thin', color: { argb: 'FFD5DCE6' } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
// [key, عنوان, عرض, تنسيق]
export const EXPORT_COLS = [
  ['serial', 'مسلسل', 9], ['center_name', 'المركز / الوحدة', 30], ['vehicle_number', 'رقم السيارة', 17], ['code', 'الكود', 9],
  ['breakdown_date', 'تاريخ العطل', 13, 'yyyy-mm-dd'], ['breakdown_type', 'نوع العطل', 26],
  ['maintenance_date', 'تاريخ الصيانة', 13, 'yyyy-mm-dd'], ['maintenance_type', 'نوع الصيانة', 12],
  ['tires_qty', 'عدد الكاوتش المنصرف', 13, '0'], ['batteries_qty', 'عدد البطاريات المنصرفة', 13, '0'],
  ['spare_parts', 'قطع الغيار المنصرفة', 30], ['received_from', 'واردة من', 11], ['filters_qty', 'الفلاتر المنصرفة', 11, '0'],
  ['oil_qty', 'كمية الزيت المنصرفة', 12, '0.00'], ['odometer', 'عداد الكيلومترات / الساعات', 17, '#,##0.0'],
  ['officer', 'مسؤول الصيانة', 18], ['driver', 'السائق', 18], ['tire_size', 'مقاس الكاوتش', 14],
  ['notes', 'الملاحظات', 42], ['attachment_name', 'المرفق', 24], ['created_by', 'المُدخِل', 20], ['created_at', 'تاريخ ووقت الإدخال', 19, 'yyyy-mm-dd hh:mm'],
];
const MAX_ROWS_PER_SHEET = 1_000_000;

const dateOf = (s) => { if (!s) return null; const [y, m, d] = String(s).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
// يحوّل لحظة زمنية إلى "ساعة الحائط" بتوقيت المنطقة (Excel لا يعرف المناطق الزمنية)
function wall(ts, tz) {
  if (!ts) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second));
}
export const stamp = (tz) => { const w = wall(new Date(), tz); return w.toISOString().slice(0, 16).replace('T', ' '); };

function newSheet(wb, name) {
  const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1, xSplit: 0 }], properties: { defaultRowHeight: 20 } });
  ws.columns = EXPORT_COLS.map(([key, header, width, numFmt]) => ({ key, header, width, style: { ...(numFmt ? { numFmt } : {}) } }));
  const hr = ws.getRow(1); hr.height = 30;
  hr.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Cairo' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2A4A' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = BORDER;
  });
  hr.commit();
  return ws;
}

/**
 * يبث ملف XLSX حقيقيًا إلى res دفعة بدفعة (بدون تحميل كل السجلات في الذاكرة).
 * rows: async iterable من دفعات صفوف (db.stream). info: [[label, value], ...] لورقة "معلومات التقرير".
 */
export async function streamXlsx(res, { filename, rows, tz, info }) {
  res.writeHead(200, {
    'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition': `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'cache-control': 'no-store',
  });
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false, zip: { zlib: { level: 1 } } });
  wb.creator = 'منظومة الصيانة العامة'; wb.created = new Date();
  // تبويب لكل سيارة (باسم رقم السيارة) تظهر فيه كل أشهرها مرتبة بتاريخ الصيانة
  const used = new Set(['معلومات التقرير']);
  const sheetName = (r) => {
    let base = String(r.vehicle_number || `سيارة ${r.vehicle_id}`).replace(/[\[\]:*?/\\]/g, '-').replace(/^'+|'+$/g, '').trim().slice(0, 28) || `سيارة ${r.vehicle_id}`;
    let nm = base; if (used.has(nm.toLowerCase())) nm = `${base.slice(0, 20)}-${r.code ?? r.vehicle_id}`; let i = 2; while (used.has(nm.toLowerCase())) nm = `${base.slice(0, 20)}-${r.vehicle_id}-${i++}`;
    used.add(nm.toLowerCase()); return nm;
  };
  let ws = null; let inSheet = 0; let total = 0; let sheetVeh = null; let serial = 0; let aborted = false; let sheets = 0;
  res.on('close', () => { if (!res.writableEnded) aborted = true; });
  const closeSheet = () => { if (!ws) return; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(inSheet, 1) + 1, column: EXPORT_COLS.length } }; ws.commit(); ws = null; };
  for await (const batch of rows) {
    if (aborted) return;
    for (const r of batch) {
      if (!ws || r.vehicle_id !== sheetVeh || inSheet >= MAX_ROWS_PER_SHEET) {
        const same = ws && r.vehicle_id === sheetVeh; closeSheet();
        ws = newSheet(wb, same ? sheetName({ ...r, vehicle_number: `${r.vehicle_number}-${sheets + 1}` }) : sheetName(r)); sheets++; sheetVeh = r.vehicle_id; inSheet = 0; serial = 0;
      }
      total++; inSheet++; serial++;
      ws.addRow({
        ...r, serial, breakdown_date: dateOf(r.breakdown_date), maintenance_date: dateOf(r.maintenance_date), created_at: wall(r.created_at, tz),
        spare_parts: r.spare_parts ?? '', received_from: r.received_from ?? '', odometer: r.odometer ?? null, officer: r.officer ?? '', driver: r.driver ?? '', tire_size: r.tire_size ?? '', notes: r.notes ?? '', attachment_name: r.attachment_name ?? '',
      }).commit();
    }
  }
  closeSheet();
  if (!sheets) { const e = newSheet(wb, 'السجلات'); used.add('السجلات'); e.commit(); }
  const is = wb.addWorksheet('معلومات التقرير', { views: [{ rightToLeft: true }] });
  is.columns = [{ width: 28 }, { width: 60 }];
  const rowsInfo = [...info, ['عدد السيارات (التبويبات)', sheets], ['عدد السجلات المُصدَّرة', total]];
  rowsInfo.forEach(([k, v], i) => {
    const r = is.addRow([k, v]);
    r.getCell(1).font = { bold: true, name: 'Cairo' }; r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0F7' } };
    r.getCell(1).border = BORDER; r.getCell(2).border = BORDER; r.getCell(2).alignment = { horizontal: 'right', wrapText: true };
    r.height = 22; r.commit(); void i;
  });
  is.commit();
  await wb.commit();
  return total;
}
