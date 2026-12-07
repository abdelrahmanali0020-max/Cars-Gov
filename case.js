import { html, ic, $, api, toast, fmtD, can, isAdmin, openModal, closeModal, confirmBox } from './core.js';
import { breakdownFields, readForm, showErrors } from './forms.js';
import { monthView, preloadCase } from './month.js';

// صفحة «بيانات الصيانة» لعطل: ملخص السيارة والعطل + الجدول الثابت لعمليات الصيانة (شهر بشهر)
export async function caseView(host, id) {
  if (!Number.isInteger(id) || id < 1) { location.hash = '#/records'; return; }
  const admin = isAdmin(); let bd;
  const pre = preloadCase(id);
  try { bd = await api('GET', `/breakdowns/${id}`); } catch (e) { host.innerHTML = html`<div class="empty err">${ic('alert')}<h4>تعذر فتح العطل</h4><p>${e.message}</p><p><a class="btn outline" href="#/records">الرجوع للسجلات</a></p></div>`.s; return; }
  const canEdit = can('records.edit') && !admin; const canDel = can('records.delete');
  const head = () => html`<div class="card case-head">
    <div class="ch-main"><a class="back" href="#/records" title="الرجوع إلى سجلات الصيانة">${ic('arrow')} السجلات</a>
      <div class="ch-id"><span class="ch-plate">${bd.vehicle_number}</span><span class="cn big">كود ${bd.code}</span>${admin ? html`<span class="chip">${bd.center_name}</span>` : ''}${bd.deleted_at ? html`<span class="chip off">محذوف</span>` : ''}</div></div>
    <dl class="ch-meta"><div><dt>تاريخ العطل</dt><dd>${fmtD(bd.breakdown_date)}</dd></div><div><dt>نوع العطل</dt><dd>${bd.breakdown_type}</dd></div>${bd.notes ? html`<div class="wide"><dt>ملاحظات</dt><dd>${bd.notes}</dd></div>` : ''}</dl>
    <div class="ch-act">${canEdit ? html`<button class="btn outline sm" data-c="edit">${ic('edit')} تعديل بيانات العطل</button>` : ''}${canDel && !admin ? html`<button class="btn danger-o sm" data-c="del">${ic('trash')} حذف العطل</button>` : ''}${admin ? html`<button class="btn danger-o sm" data-c="purge">${ic('trash')} حذف نهائي</button>` : ''}</div></div>`;
  host.innerHTML = html`<div id="ch">${head()}</div><div id="cg"></div>`.s;
  const redraw = () => { $('#ch', host).innerHTML = head().s; };
  await monthView($('#cg', host), { breakdown: bd, preload: pre, hashBase: `#/case/${id}`, readOnly: admin || !!bd.deleted_at });

  host.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return; const a = b.dataset.c;
    if (a === 'edit') {
      openModal(html`<form id="bf" novalidate><div class="m-head"><h3>${ic('edit')} تعديل بيانات العطل</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div>
        <div class="m-body"><div class="grid g2">${breakdownFields(bd)}</div></div>
        <div class="m-foot"><button class="btn primary" type="submit">حفظ</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
      const f = $('#bf'); f.addEventListener('submit', async (ev) => {
        ev.preventDefault(); const v = readForm(f);
        try { bd = await api('PUT', `/breakdowns/${id}`, { breakdown_date: v.breakdown_date, breakdown_type: v.breakdown_type, notes: v.notes }); closeModal(); toast('تم تحديث بيانات العطل'); redraw(); }
        catch (er) { if (er.data?.errors) showErrors(f, er.data.errors); else toast(er.message, 'err'); }
      });
    } else if (a === 'del') {
      if (!(await confirmBox({ title: 'حذف العطل', text: `سيتم حذف العطل وكل عمليات الصيانة المسجلة تحته (${bd.ops} عملية). يمكن للمدير استعادتها لاحقًا.`, ok: 'حذف', danger: true }))) return;
      try { await api('DELETE', `/breakdowns/${id}`); toast('تم حذف العطل'); location.hash = '#/records'; } catch (er) { toast(er.message, 'err'); }
    } else if (a === 'purge') {
      const v = await confirmBox({ title: 'حذف العطل نهائيًا', text: `سيُحذف العطل وكل عملياته ومرفقاته نهائيًا من قاعدة البيانات ولا يمكن استعادته.`, ok: 'حذف نهائي', danger: true, input: 'للتأكيد اكتب: حذف نهائي' });
      if (v === null) return; if (v !== 'حذف نهائي') return toast('عبارة التأكيد غير صحيحة', 'err');
      try { await api('DELETE', `/breakdowns/${id}/purge`); toast('تم الحذف نهائيًا'); location.hash = '#/records'; } catch (er) { toast(er.message, 'err'); }
    }
  });
}
