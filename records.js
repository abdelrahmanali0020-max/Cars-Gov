import { html, raw, ic, esc, $, $$, api, qs, S, can, isAdmin, fmtD, fmtDT, fmtN, dash, toast, openModal, closeModal, confirmBox, debounce, ApiError } from './core.js';
import { pager, skeletonRows, empty, badge, MT_KIND, opts } from './ui.js';
import { dateField, dpSet } from './datepicker.js';
import { maintFields, breakdownFields, readForm, showErrors, suggestSpare } from './forms.js';

const COLS = [ // [key, عنوان, sortKey, render]
  ['serial', 'مسلسل'], ['vehicle_number', 'رقم السيارة', 'vehicle_number'], ['code', 'الكود', 'code'], ['breakdown_date', 'تاريخ العطل', 'breakdown_date'], ['breakdown_type', 'نوع العطل'],
  ['maintenance_date', 'تاريخ الصيانة', 'maintenance_date'], ['maintenance_type', 'نوع الصيانة', 'maintenance_type'], ['tires_qty', 'الكاوتش'], ['batteries_qty', 'البطاريات'], ['spare_parts', 'قطع الغيار'],
  ['received_from', 'واردة من'], ['filters_qty', 'الفلاتر'], ['oil_qty', 'الزيت'], ['odometer', 'العداد'], ['officer', 'مسؤول الصيانة'], ['driver', 'السائق'], ['tire_size', 'مقاس الكاوتش'], ['notes', 'الملاحظات'],
];
const cell = (k, r, i, off) => {
  switch (k) {
    case 'serial': return html`<td class="c-serial">${off + i + 1}</td>`;
    case 'vehicle_number': return html`<td class="c-veh"><b>${r.vehicle_number}</b></td>`;
    case 'code': return html`<td class="c-num"><span class="codechip">${r.code}</span></td>`;
    case 'breakdown_date': case 'maintenance_date': return html`<td class="nowrap">${fmtD(r[k])}</td>`;
    case 'maintenance_type': return html`<td>${badge(r.maintenance_type, MT_KIND[r.maintenance_type] || 'gray')}</td>`;
    case 'oil_qty': case 'odometer': return html`<td class="c-num">${r[k] ? fmtN(r[k]) : '—'}</td>`;
    case 'tires_qty': case 'batteries_qty': case 'filters_qty': return html`<td class="c-num">${r[k] || '—'}</td>`;
    case 'breakdown_type': case 'spare_parts': case 'notes': return html`<td class="c-text" title="${r[k] || ''}">${dash(r[k])}</td>`;
    default: return html`<td>${dash(r[k])}</td>`;
  }
};
const FILTER_KEYS = ['vehicle_id', 'q', 'code', 'breakdown_type', 'type_id', 'from', 'to', 'date_field', 'center_id', 'user_id', 'deleted'];

// عارض السجلات المشترك (المستخدم / المدير / صفحة مركز)
export async function recordsView(host, { fixedCenter = null, title = 'سجلات الصيانة', sub = '', before = '', stats = '' } = {}) {
  const admin = isAdmin();
  const st = Object.assign({ page: 1, sort: 'maintenance_date', dir: 'desc' }, Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || '')));
  st.page = Number(st.page) || 1; if (fixedCenter) st.center_id = fixedCenter;
  const [centers, users] = admin ? await Promise.all([Promise.resolve(S.meta.centers), api('GET', '/users').catch(() => [])]) : [[], []];
  const showCenter = admin && !fixedCenter; let rows = []; let total = 0; let capped = false; let loading = false; let seq = 0;
  const cols = COLS.filter(() => true);
  const filterBar = () => html`<form class="filters" id="rf" autocomplete="off">
    <div class="f-search">${ic('search')}<input class="inp" name="q" value="${st.q || ''}" placeholder="بحث برقم السيارة…" inputmode="search"></div>
    <div class="f-code"><input class="inp" name="code" value="${st.code || ''}" placeholder="الكود" inputmode="numeric"></div>
    <div class="f-bt"><input class="inp" name="breakdown_type" value="${st.breakdown_type || ''}" placeholder="نوع العطل"></div>
    <select class="inp f-sel" name="type_id">${opts(S.meta.types, st.type_id, 'كل أنواع الصيانة')}</select>
    ${showCenter ? html`<select class="inp f-sel" name="center_id">${opts(centers, st.center_id, 'كل المراكز والوحدات')}</select>` : ''}
    ${admin ? html`<select class="inp f-sel" name="user_id">${opts(users.filter((u) => u.role === 'center_user').map((u) => ({ id: u.id, name: u.full_name })), st.user_id, 'كل المستخدمين')}</select>` : ''}
    <select class="inp f-sel" name="date_field"><option value="maintenance" ${st.date_field !== 'breakdown' ? 'selected' : ''}>التاريخ: الصيانة</option><option value="breakdown" ${st.date_field === 'breakdown' ? 'selected' : ''}>التاريخ: العطل</option></select>
    <div class="f-date">${dateField('from', st.from, { placeholder: 'من تاريخ' })}</div><div class="f-date">${dateField('to', st.to, { placeholder: 'إلى تاريخ' })}</div>
    ${admin ? html`<label class="chk"><input type="checkbox" name="deleted" value="1" ${st.deleted === '1' ? 'checked' : ''}> المحذوفة</label>` : ''}
    <button type="button" class="btn ghost sm" data-r="reset">${ic('x')} مسح التصفية</button></form>`;
  host.innerHTML = String(before) + html`<div class="page-head"><div><h1>${title}</h1>${sub ? html`<p class="sub">${sub}</p>` : ''}</div><div class="head-actions" id="rec-actions"></div></div>${stats}
    <div class="card flush">${filterBar()}<div class="tbl-wrap"><table class="tbl" id="rt"><thead></thead><tbody></tbody></table></div><div id="rpager"></div></div>`.s;
  const thead = () => html`<tr>${cols.map(([k, l, sk]) => html`<th class="${k === 'serial' ? 'c-serial' : k === 'vehicle_number' ? 'c-veh' : ''} ${sk ? 'sortable' : ''}" ${sk ? `data-sort="${sk}"` : ''}>${l}${sk && st.sort === sk ? html`<i class="sd">${st.dir === 'asc' ? '▲' : '▼'}</i>` : ''}</th>`)}${showCenter ? html`<th>المركز / الوحدة</th>` : ''}<th class="c-act"></th></tr>`;
  const params = (extra = {}) => { const o = {}; for (const k of FILTER_KEYS) if (st[k]) o[k] = st[k]; return { ...o, sort: st.sort, dir: st.dir, ...extra }; };
  const syncUrl = () => { const base = location.hash.split('?')[0]; history.replaceState(null, '', base + qs({ ...params(), page: st.page > 1 ? st.page : undefined, sort: st.sort !== 'maintenance_date' ? st.sort : undefined, dir: st.dir !== 'desc' ? st.dir : undefined })); };
  const actions = () => {
    const box = $('#rec-actions', host); if (!box) return;
    box.innerHTML = can('records.export') ? html`<div class="menu-wrap"><button class="btn outline" data-r="menu">${ic('download')} تصدير Excel ${ic('chevD')}</button><div class="menu" id="exp-menu" hidden>
      <button data-r="exp" data-k="current">${ic('filter')} نتائج البحث الحالية</button>
      <button data-r="exp" data-k="months">${ic('calendar')} تصدير حسب الشهور…</button>
      ${st.center_id || !admin ? html`<button data-r="exp" data-k="center">${ic('building')} كل سجلات ${admin ? 'هذا المركز' : 'مركزي'}</button>` : ''}
      ${admin ? html`<button data-r="exp" data-k="all">${ic('table')} كل سجلات جميع المراكز</button>` : ''}</div></div>`.s : '';
    if (admin) box.insertAdjacentHTML('beforeend', html`<button class="btn danger-o" data-r="purge">${ic('trash')} حذف نهائي…</button>`.s);
  };
  async function load() {
    const my = ++seq; loading = true;
    const body = $('#rt tbody', host); if (!rows.length) body.innerHTML = skeletonRows(cols.length + 1 + (showCenter ? 1 : 0)).s; else body.classList.add('busy');
    try {
      const r = await api('GET', `/records${qs({ ...params(), page: st.page, limit: 25 })}`); if (my !== seq) return;
      rows = r.rows; total = r.total; capped = r.capped;
      if (st.page > 1 && !rows.length && total) { st.page = Math.max(1, Math.ceil(total / 25)); return load(); }
    } catch (e) { if (my !== seq) return; body.classList.remove('busy'); body.innerHTML = `<tr><td colspan="30">${html`<div class="empty err">${ic('alert')}<h4>تعذر تحميل السجلات</h4><p>${e.message}</p><button class="btn outline" data-r="retry">إعادة المحاولة</button></div>`.s}</td></tr>`; return; }
    loading = false; $('#rt thead', host).innerHTML = thead().s; body.classList.remove('busy');
    const off = (st.page - 1) * 25; const span = cols.length + 1 + (showCenter ? 1 : 0);
    body.innerHTML = rows.length ? rows.map((r, i) => html`<tr data-id="${r.id}" class="${r.deleted_at ? 'is-del' : ''}">${cols.map(([k]) => cell(k, r, i, off))}${showCenter ? html`<td class="c-text">${r.center_name}</td>` : ''}<td class="c-act"><button class="ib" data-r="view" data-id="${r.id}" title="عرض التفاصيل" aria-label="عرض التفاصيل">${ic('eye')}</button></td></tr>`).map(String).join('')
      : `<tr><td colspan="${span}">${empty('لا توجد سجلات', Object.keys(params()).some((k) => FILTER_KEYS.includes(k)) ? 'لا نتائج مطابقة للتصفية الحالية.' : 'لم يتم تسجيل أي عملية صيانة بعد.').s}</td></tr>`;
    $('#rpager', host).innerHTML = pager({ page: st.page, limit: 25, total, capped }).s; syncUrl(); actions();
    void loading; void raw; void esc;
  }
  const readFilters = () => { const f = readForm($('#rf', host)); for (const k of ['q', 'code', 'breakdown_type', 'type_id', 'from', 'to', 'date_field', 'center_id', 'user_id']) { if (k in f) st[k] = f[k] || undefined; } if ($('#rf [name=deleted]', host)) st.deleted = $('#rf [name=deleted]', host).checked ? '1' : undefined; if (fixedCenter) st.center_id = fixedCenter; st.page = 1; };
  const apply = debounce(() => { readFilters(); load(); }, 300);
  host.addEventListener('input', (e) => { if (e.target.closest('#rf') && e.target.matches('input[type=text]')) apply(); });
  host.addEventListener('change', (e) => { if (e.target.closest('#rf') && !e.target.matches('input[type=text]')) { readFilters(); actions(); load(); } });
  host.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-r],[data-page],[data-sort]'); if (!t) { const m = $('#exp-menu', host); if (m && !e.target.closest('.menu-wrap')) m.hidden = true; return; }
    if (t.dataset.page) { st.page = Number(t.dataset.page); load(); $('.tbl-wrap', host).scrollIntoView({ block: 'nearest' }); return; }
    if (t.dataset.sort) { if (st.sort === t.dataset.sort) st.dir = st.dir === 'asc' ? 'desc' : 'asc'; else { st.sort = t.dataset.sort; st.dir = 'asc'; } st.page = 1; load(); return; }
    const a = t.dataset.r;
    if (a === 'reset') { for (const k of FILTER_KEYS) if (k !== 'center_id' || !fixedCenter) delete st[k]; st.page = 1; host.querySelector('#rf').outerHTML = filterBar().s; actions(); load(); }
    else if (a === 'retry') load();
    else if (a === 'purge') (await import('./tools.js')).purgeDialog({ center_id: st.center_id || '', onDone: load });
    else if (a === 'menu') { const m = $('#exp-menu', host); m.hidden = !m.hidden; }
    else if (a === 'exp') {
      $('#exp-menu', host).hidden = true;
      const k = t.dataset.k; if (k === 'months') { (await import('./tools.js')).exportDialog({ center_id: st.center_id || '' }); return; }
      const p = k === 'current' ? params() : k === 'center' ? { center_id: st.center_id } : {};
      try { const r = await api('POST', '/export/link', p); toast('بدأ تنزيل ملف Excel…'); location.href = r.url; } catch (er) { toast(er.message, 'err'); }
    } else if (a === 'view') openDetails(Number(t.dataset.id), { onChange: load });
  });
  host.addEventListener('click', (e) => { const tr = e.target.closest('tbody tr[data-id]'); if (tr && !e.target.closest('button')) openDetails(Number(tr.dataset.id), { onChange: load }); });
  await load();
  void dpSet; void closeModal;
}

const DET = [['vehicle_number', 'رقم السيارة'], ['code', 'الكود'], ['center_name', 'المركز / الوحدة'], ['breakdown_date', 'تاريخ العطل', fmtD], ['breakdown_type', 'نوع العطل'], ['maintenance_date', 'تاريخ الصيانة', fmtD], ['maintenance_type', 'نوع الصيانة'],
  ['received_from', 'واردة من'], ['tires_qty', 'عدد الكاوتش المنصرف'], ['tire_size', 'مقاس الكاوتش'], ['batteries_qty', 'عدد البطاريات المنصرفة'], ['filters_qty', 'الفلاتر المنصرفة'], ['oil_qty', 'كمية الزيت (لتر)', fmtN], ['odometer', 'العداد (كم / ساعة)', fmtN],
  ['spare_parts', 'قطع الغيار المنصرفة'], ['officer', 'مسؤول الصيانة'], ['driver', 'السائق'], ['created_by', 'أدخله'], ['created_at', 'تاريخ ووقت الإدخال', fmtDT], ['updated_at', 'آخر تعديل', fmtDT], ['notes', 'الملاحظات']];

export async function openDetails(id, { onChange } = {}) {
  let r; try { r = await api('GET', `/records/${id}`); } catch (e) { toast(e.message, 'err'); return; }
  const full = new Set(['spare_parts', 'notes']);
  const del = !!r.deleted_at;
  openModal(html`<div class="m-head"><h3>${ic('wrench')} تفاصيل سجل الصيانة <small>#${r.id}</small></h3><button class="ib" data-act="modal-close" aria-label="إغلاق">${ic('x')}</button></div>
    <div class="m-body">${del ? html`<div class="alert warn">${ic('alert')} هذا السجل محذوف (حذف ناعم) ويظهر للمدير فقط.</div>` : ''}<dl class="dgrid">${DET.map(([k, l, f]) => (r[k] === null || r[k] === undefined || r[k] === '' ? (k === 'updated_at' ? '' : html`<div class="${full.has(k) ? 'full' : ''}"><dt>${l}</dt><dd>—</dd></div>`) : html`<div class="${full.has(k) ? 'full' : ''}"><dt>${l}</dt><dd>${f ? f(r[k]) : r[k]}</dd></div>`))}</dl>${r.attachment_id ? html`<div class="att-box">${ic('clipboard')} <b>المرفق:</b> <span>${r.attachment_name}</span> <small class="mut">(${fmtN(Math.round(r.attachment_size / 1024))} ك.ب)</small> <button type="button" class="btn outline sm" id="d-att">${ic('download')} فتح / تنزيل</button></div>` : ''}</div>
    <div class="m-foot">${del ? (isAdmin() ? html`<button class="btn primary" id="d-restore">${ic('restore')} استعادة السجل</button>` : '') : html`
      ${can('records.edit') ? html`<button class="btn primary" id="d-edit">${ic('edit')} تعديل</button>` : ''}
      ${can('records.export') ? html`<button class="btn outline" id="d-exp">${ic('download')} تصدير Excel</button>` : ''}
      ${can('records.delete') ? html`<button class="btn danger-o" id="d-del">${ic('trash')} حذف</button>` : ''}`}
      ${isAdmin() ? html`<button class="btn danger-o" id="d-purge" title="حذف السجل نهائيًا من قاعدة البيانات">${ic('trash')} حذف نهائي</button><button class="btn danger-o" id="d-purge-v" title="حذف السيارة وكل سجلاتها نهائيًا وتحرير كودها">${ic('car')} حذف السيارة نهائيًا</button>` : ''}
      <button class="btn ghost" data-act="modal-close">إغلاق</button></div>`.s, { wide: true });
  $('#d-att')?.addEventListener('click', async () => { try { const l = await api('POST', `/attachments/${r.attachment_id}/link`); window.open(l.url, '_blank', 'noopener'); } catch (e) { toast(e.message, 'err'); } });
  const hard = async (title, text, path) => { const v = await confirmBox({ title, text, ok: 'حذف نهائي', danger: true, input: 'للتأكيد اكتب: حذف نهائي' }); if (v === null) return; if (v !== 'حذف نهائي') return toast('عبارة التأكيد غير صحيحة', 'err'); try { await api('DELETE', path); toast('تم الحذف نهائيًا'); onChange?.(); } catch (e) { toast(e.message, 'err'); } };
  $('#d-purge')?.addEventListener('click', () => hard('حذف السجل نهائيًا', `سيُحذف سجل الصيانة #${r.id} ومرفقه من قاعدة البيانات ولا يمكن استعادته.`, `/records/${r.id}/purge`));
  $('#d-purge-v')?.addEventListener('click', () => hard('حذف السيارة نهائيًا', `سيتم حذف السيارة ${r.vehicle_number} وكل سجلات صيانتها ومرفقاتها نهائيًا، ويعود الكود ${r.code} متاحًا للتسجيل.`, `/vehicles/${r.vehicle_id}`));
  $('#d-edit')?.addEventListener('click', () => openEdit(r, onChange));
  $('#d-exp')?.addEventListener('click', async () => { try { const l = await api('POST', '/export/link', { id: r.id }); location.href = l.url; } catch (e) { toast(e.message, 'err'); } });
  $('#d-del')?.addEventListener('click', async () => {
    const ok = await confirmBox({ title: 'حذف سجل الصيانة', text: `سيتم حذف سجل الصيانة الخاص بالسيارة ${r.vehicle_number} (كود ${r.code}). يمكن للمدير استعادته لاحقًا.`, ok: 'نعم، احذف', danger: true });
    if (!ok) return; try { await api('DELETE', `/records/${r.id}`); toast('تم حذف السجل'); onChange?.(); } catch (e) { toast(e.message, 'err'); }
  });
  $('#d-restore')?.addEventListener('click', async () => { try { await api('POST', `/records/${r.id}/restore`); closeModal(); toast('تمت استعادة السجل'); onChange?.(); } catch (e) { toast(e.message, 'err'); } });
}

function openEdit(r, onChange) {
  openModal(html`<form id="ef" novalidate><div class="m-head"><h3>${ic('edit')} تعديل سجل الصيانة <small>#${r.id}</small></h3><button type="button" class="ib" data-act="modal-close" aria-label="إغلاق">${ic('x')}</button></div>
    <div class="m-body"><section class="fgroup"><h4>${ic('car')} السيارة والعطل</h4><div class="grid g3">
      <div class="fld"><label class="lbl">رقم السيارة</label><input class="inp" name="vehicle_number" value="${r.vehicle_number}" maxlength="40"></div>
      <div class="fld"><label class="lbl">الكود</label><input class="inp" value="${r.code}" disabled></div><div></div>${breakdownFields(r)}</div></section>${maintFields(r)}</div>
    <div class="m-foot"><button class="btn primary" type="submit" id="ef-save">${ic('check')} حفظ التعديلات</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s, { wide: true });
  const f = $('#ef'); suggestSpare(f, api);
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const b = $('#ef-save'); if (b.disabled) return; b.disabled = true; b.classList.add('loading');
    const v = readForm(f); const num = v.vehicle_number; delete v.vehicle_number;
    try {
      if (num.trim() !== r.vehicle_number) await api('PUT', `/vehicles/${r.vehicle_id}`, { number: num });
      await api('PUT', `/records/${r.id}`, v); closeModal(); toast('تم حفظ التعديلات'); onChange?.();
    } catch (er) { const ee = { ...(er.data?.errors || {}) }; if (ee.number) ee.vehicle_number = ee.number; showErrors(f, ee); toast(er.message, 'err'); b.disabled = false; b.classList.remove('loading'); }
  });
}
void ApiError; void $$;
