import { html, ic, $, api, S, toast, todayStr, MONTHS_AR, openModal, closeModal, isAdmin } from './core.js';
import { field } from './ui.js';

const yearsList = () => { const y = +todayStr().slice(0, 4); const a = []; for (let i = y + 1; i >= y - 8; i--) a.push(i); return a; };
const mpick = (id, m) => { const [y, mo] = m.split('-').map(Number); return html`<div class="mp"><select class="inp" name="${id}_m">${MONTHS_AR.map((n, i) => html`<option value="${i + 1}" ${i + 1 === mo ? 'selected' : ''}>${n}</option>`)}</select><select class="inp" name="${id}_y">${yearsList().map((v) => html`<option value="${v}" ${v === y ? 'selected' : ''}>${v}</option>`)}</select></div>`; };
const mval = (f, id) => `${f.elements[id + '_y'].value}-${String(f.elements[id + '_m'].value).padStart(2, '0')}`;
const centerSel = (all = 'كل المراكز') => html`<select class="inp" name="center_id"><option value="">${all}</option>${S.meta.centers.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select>`;

// ───── نافذة التصدير: شهر / عدة أشهر / كل ما أُدخل ─────
export function exportDialog({ center_id = '' } = {}) {
  const cur = todayStr().slice(0, 7); const admin = isAdmin();
  openModal(html`<form id="xf" novalidate><div class="m-head"><h3>${ic('download')} تصدير إلى Excel</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div>
    <div class="m-body"><div class="seg full"><button type="button" class="on" data-s="one">شهر واحد</button><button type="button" data-s="range">عدة أشهر</button><button type="button" data-s="all">كل ما تم إدخاله</button></div>
    <div class="grid g2" style="margin-top:16px"><div data-p="one">${field('الشهر', mpick('a', cur))}</div>
      <div data-p="range" hidden>${field('من شهر', mpick('b', cur))}</div><div data-p="range" hidden>${field('إلى شهر', mpick('c', cur))}</div>
      ${admin ? field('المركز', centerSel(), {}) : ''}</div>
    <p class="fhint" id="xh">سيتضمن الملف جميع عمليات الصيانة المسجلة في الشهر المحدد.</p></div>
    <div class="m-foot"><button class="btn primary" type="submit" id="xs">${ic('download')} تصدير</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
  const f = $('#xf'); let mode = 'one'; if (center_id && f.elements.center_id) f.elements.center_id.value = center_id;
  const hints = { one: 'سيتضمن الملف جميع عمليات الصيانة المسجلة في الشهر المحدد.', range: 'سيتضمن الملف عمليات الصيانة من أول الشهر الأول حتى آخر الشهر الأخير.', all: 'سيتضمن الملف كل السجلات المدخلة (قد يستغرق وقتًا مع البيانات الكبيرة).' };
  f.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.s; f.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); f.querySelectorAll('[data-p]').forEach((p) => { p.hidden = p.dataset.p !== mode; }); $('#xh').textContent = hints[mode]; }));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const body = {}; if (f.elements.center_id?.value) body.center_id = f.elements.center_id.value;
    if (mode === 'one') body.month = mval(f, 'a'); else if (mode === 'range') { body.from_month = mval(f, 'b'); body.to_month = mval(f, 'c'); if (body.from_month > body.to_month) return toast('الشهر الأول يجب ألا يكون بعد الشهر الأخير', 'err'); }
    const b = $('#xs'); b.disabled = true;
    try { const r = await api('POST', '/export/link', body); closeModal(); toast('بدأ تنزيل ملف Excel…'); location.href = r.url; } catch (er) { b.disabled = false; toast(er.message, 'err'); }
  });
}

// ───── الحذف النهائي بالجملة (للمدير): معاينة ثم تأكيد بعبارة ─────
export function purgeDialog({ center_id = '', onDone } = {}) {
  const cur = todayStr().slice(0, 7);
  openModal(html`<form id="pf" novalidate><div class="m-head"><h3>${ic('trash')} حذف نهائي لإخلاء مساحة</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div>
    <div class="m-body"><div class="alert warn">${ic('alert')} الحذف النهائي يزيل السجلات ومرفقاتها من قاعدة البيانات ولا يمكن التراجع عنه. صدّر نسخة Excel قبل الحذف. تبقى عملية الحذف مسجلة في سجل التدقيق.</div>
    <div class="grid g2">${field('المركز', centerSel('كل المراكز'))}
      <div class="fld"><label class="lbl">نطاق الحذف</label><select class="inp" name="scope"><option value="range">عدة أشهر محددة</option><option value="deleted">السجلات المحذوفة (حذف ناعم) فقط</option><option value="all">كل البيانات</option></select></div>
      <div data-r>${field('من شهر', mpick('b', cur))}</div><div data-r>${field('إلى شهر', mpick('c', cur))}</div></div>
    <div class="pv" id="pv"><button type="button" class="btn outline" id="pp">معاينة عدد السجلات</button> <span id="pn" class="mut"></span></div>
    <div class="fld" id="pc" hidden><label class="lbl">للتأكيد اكتب العبارة: <b>حذف نهائي</b></label><input class="inp" name="confirm" autocomplete="off" placeholder="حذف نهائي"></div></div>
    <div class="m-foot"><button class="btn danger" type="submit" id="ps" disabled>${ic('trash')} حذف نهائي</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
  const f = $('#pf'); if (center_id) f.elements.center_id.value = center_id; let previewed = null;
  const body = (dry) => { const b = { dry }; if (f.elements.center_id.value) b.center_id = f.elements.center_id.value; const s = f.elements.scope.value; if (s === 'range') { b.from_month = mval(f, 'b'); b.to_month = mval(f, 'c'); } else if (s === 'deleted') b.only_deleted = true; else b.all = true; return b; };
  const reset = () => { previewed = null; $('#pn').textContent = ''; $('#pc').hidden = true; $('#ps').disabled = true; };
  f.addEventListener('change', () => { f.querySelectorAll('[data-r]').forEach((x) => { x.hidden = f.elements.scope.value !== 'range'; }); reset(); });
  $('#pp').addEventListener('click', async () => { try { const r = await api('POST', '/admin/purge', body(true)); previewed = r.count; $('#pn').innerHTML = html`سيتم حذف <b>${r.count.toLocaleString('en-US')}</b> سجل.`.s; $('#pc').hidden = !r.count; $('#ps').disabled = !r.count; } catch (e) { toast(e.message, 'err'); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); if (previewed === null) return; if (f.elements.confirm.value.trim() !== 'حذف نهائي') return toast('اكتب عبارة «حذف نهائي» بالضبط للتأكيد', 'err');
    const b = $('#ps'); b.disabled = true;
    try { const r = await api('POST', '/admin/purge', { ...body(false), confirm: 'حذف نهائي' }); closeModal(); toast(`تم حذف ${r.count.toLocaleString('en-US')} سجل نهائيًا`); onDone?.(); } catch (er) { b.disabled = false; toast(er.message, 'err'); }
  });
}
