import { html, ic, esc, $, $$, api, qs, S, toast, can, todayStr, MONTHS_AR, openModal, closeModal, confirmBox, refreshSession } from './core.js';
import { field, opts, pager, comboHTML, comboInit } from './ui.js';
import { dateField } from './datepicker.js';

const LIMIT = 100;
const MAX_FILE = 3 * 1024 * 1024;
const EXT_OK = /\.(png|jpe?g|webp|pdf|docx?|xlsx?)$/i;
const ALL_FIELDS = ['breakdown_date', 'breakdown_type', 'maintenance_date', 'tires_qty', 'batteries_qty', 'spare_parts', 'maintenance_type_id', 'received_from', 'filters_qty', 'oil_qty', 'odometer', 'officer', 'driver', 'tire_size', 'notes'];
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const curMonth = () => todayStr().slice(0, 7);
const recUrl = (month, page, bid) => `/records${qs({ month, sort: 'maintenance_date', dir: 'asc', page, limit: LIMIT, ...(bid ? { breakdown_id: bid } : {}) })}`;
// تحميل مسبق لعمليات الشهر الحالي بالتوازي مع تحميل بيانات العطل (يوفّر رحلة شبكة كاملة)
export const preloadCase = (id) => { const p = api('GET', recUrl(curMonth(), 1, id)); p.catch(() => {}); return { month: curMonth(), p }; };
const monthLabel = (m) => { const [y, mo] = m.split('-'); return `شهر ${MONTHS_AR[+mo - 1]} ${y}`; };
const shift = (m, d) => { let [y, mo] = m.split('-').map(Number); mo += d; while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; } return `${y}-${String(mo).padStart(2, '0')}`; };
const validMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') && +m.slice(0, 4) >= 2000 && +m.slice(0, 4) <= 2100;
let nk = 0;

async function upload(id, file) {
  const send = () => fetch(`/api/records/${id}/attachment?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { authorization: `Bearer ${S.token}`, 'x-requested-with': 'fetch', 'content-type': 'application/octet-stream' }, body: file });
  let r = await send(); if (r.status === 401 && await refreshSession()) r = await send();
  if (!r.ok) { let m = 'تعذر رفع المرفق'; try { m = (await r.json()).error || m; } catch { /* */ } throw new Error(m); }
}

export async function monthView(host, mo = {}) {
  const CASE = mo.breakdown || null; const RO = !!mo.readOnly; // وضع «عطل»: جدول عمليات عطل واحد (بدون أعمدة السيارة والعطل)
  const FIELDS = CASE ? ALL_FIELDS.filter((f) => !['breakdown_date', 'breakdown_type', 'notes'].includes(f)) : ALL_FIELDS;
  const meta = S.meta; const canEdit = can('records.edit') && !RO; const canCreate = can('records.create') && !RO; const canDel = can('records.delete') && !RO;
  const qm = new URLSearchParams((location.hash.split('?')[1] || '')).get('m');
  const st = { month: validMonth(qm) ? qm : curMonth(), page: 1, total: 0, rows: [], loading: true };
  let seq = 0;

  const mk = (r) => ({ key: `r${++nk}`, id: r?.id ?? null, rid: r ? null : rid(), v: Object.fromEntries(FIELDS.map((f) => [f, r?.[f] ?? ''])), vehicle: r ? { id: r.vehicle_id, number: r.vehicle_number, code: r.code } : (CASE ? { id: CASE.vehicle_id, number: CASE.vehicle_number, code: CASE.code } : null), att: r?.attachment_id ? { id: r.attachment_id, name: r.attachment_name } : null, file: null, dirty: new Set(), err: {} });
  const unsaved = () => st.rows.filter((r) => !r.id && (r.dirty.size || r.file)).length;
  // صف جديد: يُنسخ له السائق/المسؤول/المقاس/الوارد من من آخر صف لتقليل الكتابة
  const addRow = () => {
    const nr = mk(null); const prev = [...st.rows].reverse()[0];
    if (prev) for (const k of ['officer', 'driver', 'tire_size', 'received_from']) nr.v[k] = prev.v[k] ?? '';
    st.rows.push(nr); draw();
    const tr = $(`tr[data-k="${nr.key}"]`, host); tr?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    (tr?.querySelector('.combo-in') || tr?.querySelector('.dp button, .dp input:not([type=hidden])') || tr?.querySelector('.cell'))?.focus();
  };
  const dirtyRows = () => st.rows.filter((r) => r.dirty.size || r.file);
  const guard = async () => (!dirtyRows().length || await confirmBox({ title: 'تغييرات غير محفوظة', text: 'لديك تعديلات لم تُحفظ في هذه الصفحة. هل تريد تجاهلها والمتابعة؟', ok: 'تجاهل ومتابعة', danger: true }));
  const warn = (e) => { if (dirtyRows().length) { e.preventDefault(); e.returnValue = ''; } };
  addEventListener('beforeunload', warn);
  const obs = new MutationObserver(() => { if (!document.body.contains(host)) { removeEventListener('beforeunload', warn); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });

  async function load() {
    const my = ++seq; st.loading = true; st.rows = []; draw();
    try {
      const pre = mo.preload; mo.preload = null;
      const d = pre && pre.month === st.month && st.page === 1 ? await pre.p.catch(() => api('GET', recUrl(st.month, 1, CASE?.id))) : await api('GET', recUrl(st.month, st.page, CASE?.id));
      if (my !== seq) return; st.rows = d.rows.map(mk); st.total = d.total;
    } catch (e) { if (my !== seq) return; toast(e.message, 'err'); st.rows = []; st.total = 0; }
    st.loading = false; draw();
  }

  const go = async (m, page = 1) => { if (!validMonth(m)) return; if (!(await guard())) return; st.month = m; st.page = page; history.replaceState(null, '', `${mo.hashBase || '#/'}?m=${m}`); load(); };

  // ───── رسم ─────
  const num = (r, k, ph = '0', step = '1') => html`<input class="cell num" type="number" min="0" step="${step}" inputmode="decimal" name="${k}" value="${r.v[k]}" placeholder="${ph}">`;
  const txt = (r, k, ph = '', max = 120) => html`<input class="cell" type="text" name="${k}" value="${r.v[k]}" maxlength="${max}" placeholder="${ph}" autocomplete="off">`;
  const attCell = (r) => html`<div class="att-c">${r.file ? html`<span class="att-n" title="${r.file.name}">${ic('clipboard')} ${r.file.name}</span><button type="button" class="ib sm" data-a="att-x" title="إزالة المرفق المحدد">${ic('x')}</button>`
    : r.att ? html`<button type="button" class="link sm" data-a="att-view" title="${r.att.name}">${ic('eye')} عرض</button>${canEdit ? html`<button type="button" class="ib sm" data-a="att-del" title="حذف المرفق">${ic('trash')}</button>` : ''}` : ''}
    ${canEdit || !r.id ? html`<button type="button" class="ib sm" data-a="att-pick" title="${r.att ? 'استبدال المرفق' : 'إرفاق ملف (صورة / PDF / Word / Excel) — اختياري'}">${ic('plus')}</button>` : ''}</div>`;
  const vehCell = (r) => (r.vehicle ? html`<b class="plate">${r.vehicle.number}</b>` : html`<div class="vsel">${comboHTML('v' + r.key, { name: 'vehicle_id', ph: 'اختر السيارة…', value: '', text: '' })}</div>`);
  const rowHTML = (r, i) => html`<tr data-k="${r.key}" class="${r.id ? '' : 'new'} ${r.dirty.size || r.file ? 'dirty' : ''} ${Object.keys(r.err).length ? 'bad' : ''}">
    <td class="c-n">${(st.page - 1) * LIMIT + i + 1}</td>
    ${CASE ? '' : html`<td class="c-veh">${vehCell(r)}</td><td class="c-code">${r.vehicle ? html`<span class="cn">${r.vehicle.code}</span>` : html`<span class="mut" data-codeph>—</span>`}</td>
    <td class="c-d">${dateField('breakdown_date', r.v.breakdown_date, { placeholder: 'تاريخ العطل' })}</td><td class="c-w">${txt(r, 'breakdown_type', 'نوع العطل', 200)}</td>`}
    <td class="c-d">${dateField('maintenance_date', r.v.maintenance_date, { placeholder: 'تاريخ الصيانة' })}</td>
    <td class="c-s">${num(r, 'tires_qty')}</td><td class="c-s">${num(r, 'batteries_qty')}</td><td class="c-w">${txt(r, 'spare_parts', 'قطع الغيار', 1000)}</td>
    <td class="c-m"><select class="cell" name="maintenance_type_id">${opts(meta.types, r.v.maintenance_type_id, 'اختر')}</select></td>
    <td class="c-m"><select class="cell" name="received_from">${opts(meta.received_from, r.v.received_from, '—')}</select></td>
    <td class="c-s">${num(r, 'filters_qty')}</td><td class="c-s">${num(r, 'oil_qty', '0', '0.01')}</td><td class="c-m">${num(r, 'odometer', '—', '0.1')}</td>
    <td class="c-m">${txt(r, 'officer', 'المسؤول')}</td><td class="c-m">${txt(r, 'driver', 'السائق')}</td><td class="c-s">${txt(r, 'tire_size', 'المقاس', 60)}</td>${CASE ? '' : html`<td class="c-w">${txt(r, 'notes', 'ملاحظات', 2000)}</td>`}
    <td class="c-a">${attCell(r)}</td>
    <td class="c-x">${(r.id ? canDel : true) ? html`<button type="button" class="ib sm danger" data-a="del" title="${r.id ? 'حذف السجل' : 'إزالة الصف'}">${ic('trash')}</button>` : ''}</td></tr>`;

  function draw() {
    const cm = curMonth(); const pages = Math.max(1, Math.ceil(st.total / LIMIT));
    host.innerHTML = html`<div class="mgrid">
      <div class="mbar"><button class="mnav" data-a="prev">${ic('chevR')} الشهر السابق</button>
        <button class="mcur" data-a="jump" title="الانتقال إلى شهر محدد">${ic('calendar')} <span>${monthLabel(st.month)}</span> ${ic('chevD')}</button>
        <button class="mnav" data-a="next">الشهر التالي ${ic('chevL')}</button>
        ${st.month !== cm ? html`<button class="mnav now" data-a="now">${ic('refresh')} الشهر الحالي</button>` : ''}</div>
      <div class="card flush"><div class="tbl-wrap mtbl ${CASE ? 'fixed' : ''}"><table class="tbl grid-t ${CASE ? 'case' : ''}">${CASE ? html`<colgroup><col style="width:3%"><col style="width:9%"><col style="width:6%"><col style="width:6%"><col style="width:11%"><col style="width:7%"><col style="width:7%"><col style="width:6%"><col style="width:6%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:5%"><col style="width:46px"><col style="width:46px"></colgroup>` : ''}<thead><tr><th>#</th>${CASE ? '' : html`<th>رقم السيارة</th><th>الكود</th><th>تاريخ العطل</th><th>نوع العطل</th>`}<th>تاريخ الصيانة</th><th>عدد الكاوتش المنصرف</th><th>عدد البطاريات المنصرفة</th><th>قطع الغيار المنصرفة</th><th>الصيانة</th><th>واردة من</th><th>الفلاتر المنصرفة</th><th>كمية الزيت</th><th>عداد الكيلومترات/الساعات</th><th>مسؤول الصيانة</th><th>السائق</th><th>مقاس الكاوتش</th>${CASE ? '' : html`<th>ملاحظات</th>`}<th>مرفق</th><th></th></tr></thead>
        <tbody>${st.loading ? html`<tr><td colspan="${CASE ? 15 : 20}" class="mload"><span class="spin"></span> جارٍ التحميل…</td></tr>` : st.rows.length ? st.rows.map(rowHTML) : html`<tr><td colspan="${CASE ? 15 : 20}" class="mempty">لا توجد عمليات صيانة في هذا الشهر${canCreate ? ' — اضغط زر + لإضافة صف' : ''}.</td></tr>`}</tbody></table></div>
        ${canCreate && !st.loading ? html`<div class="addrow"><button type="button" class="plus-btn" data-a="add" title="إضافة صف جديد" aria-label="إضافة صف جديد">${ic('plus')}</button></div>` : ''}
        ${st.total > LIMIT ? pager({ page: st.page, limit: LIMIT, total: st.total }) : ''}</div>
      <div class="mfoot"><div class="mcount">إجمالي العمليات لهذا الشهر: <b>${st.total.toLocaleString('en-US')}</b> عملية${unsaved() ? html` <span class="mut">(+ ${unsaved()} غير محفوظة)</span>` : ''}${pages > 1 ? html` · صفحة ${st.page} من ${pages}` : ''}</div>
        <div class="mact"><button class="btn primary" data-a="save" ${dirtyRows().length ? '' : 'disabled'}>${ic('check')} حفظ التغييرات${dirtyRows().length ? ` (${dirtyRows().length})` : ''}</button><button class="btn ghost" data-a="refresh">${ic('refresh')} تحديث البيانات</button></div></div>
      <input type="file" id="mfile" hidden accept=".png,.jpg,.jpeg,.webp,.pdf,.doc,.docx,.xls,.xlsx"></div>`.s;
    if (st.loading) return;
    if (!CASE) st.rows.filter((r) => !r.vehicle).forEach(bindVeh);
    st.rows.forEach((r) => { for (const k of Object.keys(r.err)) mark(r, k); });
  }

  function mark(r, k) {
    const tr = $(`tr[data-k="${r.key}"]`, host); const el = tr?.querySelector(`[name="${k}"]`); const box = el?.closest('.dp') || el?.closest('.combo') || el; if (!box) return;
    box.classList.add('cell-err'); box.title = r.err[k];
  }
  const rowOf = (el) => st.rows.find((r) => r.key === el.closest('tr')?.dataset.k);
  const touch = (r, k) => { r.dirty.add(k); delete r.err[k]; const tr = $(`tr[data-k="${r.key}"]`, host); tr?.classList.add('dirty'); const b = $('[data-a="save"]', host); if (b) { b.disabled = false; b.lastChild.textContent = ` حفظ التغييرات (${dirtyRows().length})`; } };

  // ───── اختيار السيارة لصف جديد ─────
  function bindVeh(r) {
    const id = 'v' + r.key; const tr = $(`tr[data-k="${r.key}"]`, host);
    comboInit(tr, id, {
      source: async (q) => { const d = await api('GET', `/vehicles${qs({ q, limit: 8 })}`); return [...(canCreate ? [{ id: '__new', label: '＋ تسجيل سيارة جديدة…', text: '', sub: '' }] : []), ...d.rows.map((v) => ({ id: v.id, label: v.number, text: v.number, code: v.code, sub: `كود ${v.code}` }))]; },
      render: (it) => (it.id === '__new' ? `<span class="cn">${esc(it.label)}</span>` : `<span class="cn">${esc(it.label)}</span><span class="cs">${esc(it.sub)}</span>`), empty: 'لا توجد سيارة مطابقة',
      onPick: (it) => {
        if (!it) return;
        if (it.id === '__new') { tr.querySelector('input[name=vehicle_id]').value = ''; tr.querySelector('.combo-in').value = ''; newVehicle(r); return; }
        r.vehicle = { id: it.id, number: it.label, code: it.code }; r.dirty.add('vehicle'); draw();
      },
    });
  }
  async function newVehicle(r) {
    let codes = []; try { codes = (await api('GET', '/codes?status=available')) || []; } catch (e) { toast(e.message, 'err'); return; }
    openModal(html`<form id="nv" novalidate><div class="m-head"><h3>${ic('car')} تسجيل سيارة جديدة</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div>
      <div class="m-body"><div class="grid g2">${field('رقم السيارة', html`<input class="inp" name="vehicle_number" maxlength="40" placeholder="مثال: ق ا ن 1234" autocomplete="off" autofocus>`, { req: true })}
      ${field('الكود', comboHTML('nvc', { name: 'code_id', ph: 'ابحث أو اختر الكود…' }), { req: true, hint: `المتاح للتسجيل: ${codes.length} كود` })}</div><p class="fhint">الأكواد المستخدمة لا تظهر في القائمة، ولا يمكن لسيارتين مشاركة كود واحد.</p></div>
      <div class="m-foot"><button class="btn primary" type="submit" id="nv-s">تسجيل السيارة</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
    const f = $('#nv');
    comboInit(f, 'nvc', { source: async (q) => codes.filter((c) => !q || String(c.code).startsWith(q.replace(/\D/g, '') || '\u0000')).slice(0, 100).map((c) => ({ id: c.id, label: String(c.code), text: String(c.code) })), render: (it) => `<span class="cn">${esc(it.label)}</span><span class="cs free">متاح</span>`, empty: 'لا أكواد متاحة مطابقة' });
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const b = $('#nv-s'); b.disabled = true;
      $$('.ferr', f).forEach((x) => x.remove());
      try {
        const v = await api('POST', '/vehicles', { vehicle_number: f.elements.vehicle_number.value, code_id: f.elements.code_id.value });
        r.vehicle = { id: v.id, number: v.number || f.elements.vehicle_number.value.trim(), code: v.code }; r.dirty.add('vehicle'); closeModal(); toast('تم تسجيل السيارة'); draw();
      } catch (e) {
        b.disabled = false; const er = e.data?.errors || {}; const msgs = Object.entries(er);
        if (!msgs.length) return toast(e.message, 'err');
        for (const [k, m] of msgs) { const box = f.elements[k]?.closest('.fld'); if (box) { const d = document.createElement('div'); d.className = 'ferr'; d.textContent = m; box.append(d); } }
      }
    });
  }

  // ───── حفظ ─────
  async function persist(r) {
    let id = r.id;
    if (!id) {
      if (!r.vehicle) { r.err.vehicle_id = 'اختر السيارة'; throw new Error('اختر السيارة لهذا الصف'); }
      const body = CASE ? { request_id: r.rid, breakdown_id: CASE.id } : { request_id: r.rid, vehicle_id: r.vehicle.id }; for (const f of FIELDS) body[f] = r.v[f];
      id = (await api('POST', '/records', body)).id; r.id = id;
    } else if ([...r.dirty].some((k) => FIELDS.includes(k))) {
      const body = {}; for (const k of r.dirty) if (FIELDS.includes(k)) body[k] = r.v[k]; await api('PUT', `/records/${id}`, body);
    }
    r.dirty.clear();
    if (r.file) { try { await upload(id, r.file); r.file = null; } catch (e) { r.err.attachment = e.message; toast(`تم حفظ السجل لكن تعذر رفع المرفق: ${e.message}`, 'err'); } }
  }
  // حفظ تلقائي للصف الجديد (وضع العطل) عند اكتمال الحقول الإلزامية، دون إعادة رسم الجدول حتى لا يضيع التركيز
  const saving = new Set();
  async function autoSave(r) {
    if (!CASE || r.id || saving.has(r.key) || !r.v.maintenance_date || !r.v.maintenance_type_id) return;
    saving.add(r.key); r.err = {};
    try {
      await persist(r); st.total++;
      const tr = $(`tr[data-k="${r.key}"]`, host); tr?.classList.remove('new', 'dirty', 'bad'); tr?.classList.add('saved'); setTimeout(() => tr?.classList.remove('saved'), 1600);
      tr?.querySelectorAll('.cell-err').forEach((x) => { x.classList.remove('cell-err'); x.removeAttribute('title'); });
      const del = tr?.querySelector('.c-x'); if (del && canDel) del.innerHTML = html`<button type="button" class="ib sm danger" data-a="del" title="حذف السجل">${ic('trash')}</button>`.s;
      const c = $('.mcount b', host); if (c) c.textContent = st.total.toLocaleString('en-US');
      const b = $('[data-a="save"]', host); if (b) { const n = dirtyRows().length; b.disabled = !n; b.lastChild.textContent = ` حفظ التغييرات${n ? ` (${n})` : ''}`; }
      toast('تم حفظ العملية');
    } catch (e) {
      const er = e.data?.errors; if (er) { Object.assign(r.err, er); for (const k of Object.keys(er)) mark(r, k); toast(Object.values(er)[0], 'err'); } else toast(e.message, 'err');
    } finally { saving.delete(r.key); }
  }

  async function save() {
    const rows = dirtyRows(); if (!rows.length) return;
    const btn = $('[data-a="save"]', host); btn.disabled = true; btn.classList.add('loading');
    let ok = 0; let fail = 0;
    for (const r of rows) {
      r.err = {};
      try { await persist(r); ok++; } catch (e) {
        fail++; const er = e.data?.errors; if (er) Object.assign(r.err, er); else if (!Object.keys(r.err).length) r.err.breakdown_type = e.message;
        if (!er && !r.err.vehicle_id) toast(e.message, 'err');
      }
    }
    if (fail) toast(`تم حفظ ${ok} سجل، وتعذر حفظ ${fail} — راجع الحقول المحددة بالأحمر`, 'err'); else toast(`تم حفظ ${ok} سجل بنجاح`);
    if (!fail) { await load(); return; }
    // أبقِ الصفوف الفاشلة كما هي، وحدّث العدّاد فقط
    try { st.total = (await api('GET', `/records${qs({ month: st.month, limit: 1 })}`)).total; } catch { /* */ }
    draw();
  }

  // ───── الأحداث ─────
  host.addEventListener('input', (e) => { const el = e.target; if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return; const r = rowOf(el); if (!r || !FIELDS.includes(el.name) || el.type === 'hidden') return; r.v[el.name] = el.value; touch(r, el.name); });
  host.addEventListener('change', (e) => { const el = e.target; if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return; const r = rowOf(el); if (!r) return;
    if (el.id === 'mfile') return;
    if (FIELDS.includes(el.name) && (el.type === 'hidden' || el.tagName === 'SELECT')) { r.v[el.name] = el.value; touch(r, el.name); }
    if (FIELDS.includes(el.name)) autoSave(r); });
  host.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; const el = e.target; if (!(el instanceof HTMLInputElement) || !el.classList.contains('cell')) return; e.preventDefault();
    const all = $$('tbody input.cell, tbody select.cell', host); const i = all.indexOf(el); const nx = all[i + 1]; if (nx) { nx.focus(); nx.select?.(); } });
  host.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-a], [data-page]'); if (!t) return;
    if (t.dataset.page) return go(st.month, +t.dataset.page);
    const a = t.dataset.a; const r = rowOf(t);
    if (a === 'prev') go(shift(st.month, -1)); else if (a === 'next') go(shift(st.month, 1)); else if (a === 'now') go(curMonth());
    else if (a === 'jump') jump();
    else if (a === 'refresh') { if (await guard()) load(); }
    else if (a === 'save') save();
    else if (a === 'add') addRow();
    else if (a === 'att-pick') { const f = $('#mfile', host); f.value = ''; f.onchange = () => { const file = f.files[0]; if (!file) return; if (!EXT_OK.test(file.name)) return toast('نوع الملف غير مسموح: المسموح صور أو PDF أو Word أو Excel', 'err'); if (file.size > MAX_FILE) return toast('حجم الملف أكبر من 3 ميجابايت', 'err'); r.file = file; draw(); }; f.click(); }
    else if (a === 'att-x') { r.file = null; draw(); }
    else if (a === 'att-view') { try { const l = await api('POST', `/attachments/${r.att.id}/link`); window.open(l.url, '_blank', 'noopener'); } catch (er) { toast(er.message, 'err'); } }
    else if (a === 'att-del') { if (!(await confirmBox({ title: 'حذف المرفق', text: `سيتم حذف الملف «${r.att.name}» من هذا السجل.`, ok: 'حذف المرفق', danger: true }))) return; try { await api('DELETE', `/attachments/${r.att.id}`); r.att = null; toast('تم حذف المرفق'); draw(); } catch (er) { toast(er.message, 'err'); } }
    else if (a === 'del') {
      if (!r.id) { st.rows = st.rows.filter((x) => x !== r); draw(); return; }
      if (!(await confirmBox({ title: 'حذف السجل', text: `سيتم حذف عملية الصيانة للسيارة ${r.vehicle.number} (كود ${r.vehicle.code}). يمكن للمدير استعادتها لاحقًا.`, ok: 'حذف', danger: true }))) return;
      try { await api('DELETE', `/records/${r.id}`); toast('تم حذف السجل'); st.rows = st.rows.filter((x) => x !== r); st.total = Math.max(0, st.total - 1); draw(); } catch (er) { toast(er.message, 'err'); }
    }
  });

  // ───── الانتقال المباشر إلى شهر ─────
  function jump() {
    let y = +st.month.slice(0, 4);
    const body = () => html`<div class="jm-y"><button type="button" class="ib" data-j="y-1">${ic('chevR')}</button><b>${y}</b><button type="button" class="ib" data-j="y+1">${ic('chevL')}</button></div>
      <div class="jm-g">${MONTHS_AR.map((n, i) => { const m = `${y}-${String(i + 1).padStart(2, '0')}`; return html`<button type="button" class="jm ${m === st.month ? 'on' : ''} ${m === curMonth() ? 'now' : ''}" data-j="${m}">${n}</button>`; })}</div>`;
    openModal(html`<div class="m-head"><h3>${ic('calendar')} الانتقال إلى شهر</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div><div class="m-body" id="jm-b">${body()}</div>
      <div class="m-foot"><button class="btn outline" data-j="${curMonth()}">الشهر الحالي</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div>`.s);
    $('#overlay').onclick = (e) => { const b = e.target.closest('[data-j]'); if (!b) return; const j = b.dataset.j;
      if (j === 'y-1' || j === 'y+1') { y += j === 'y-1' ? -1 : 1; $('#jm-b').innerHTML = body().s; return; }
      closeModal(); go(j); };
  }

  draw(); load();
}
