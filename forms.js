import { html, ic, S } from './core.js';
import { field, opts } from './ui.js';
import { dateField } from './datepicker.js';

const num = (name, v, { step = '1', ph = '0', max } = {}) => html`<input class="inp num" type="number" name="${name}" value="${v ?? ''}" min="0" step="${step}" ${max ? `max="${max}"` : ''} inputmode="decimal" placeholder="${ph}">`;
const txt = (name, v, ph = '', max = 120) => html`<input class="inp" type="text" name="${name}" value="${v ?? ''}" maxlength="${max}" placeholder="${ph}" autocomplete="off">`;

// حقول بيانات الصيانة (الخطوة الثانية + نافذة التعديل)
export function maintFields(v = {}, e = {}, meta = S.meta) {
  return html`
  <section class="fgroup"><h4>${ic('wrench')} بيانات الصيانة</h4><div class="grid g4">
    ${field('تاريخ الصيانة', dateField('maintenance_date', v.maintenance_date, { placeholder: 'اختر تاريخ الصيانة' }), { req: true, err: e.maintenance_date })}
    ${field('نوع الصيانة', html`<select class="inp" name="maintenance_type_id">${opts(meta.types, v.maintenance_type_id, 'اختر النوع')}</select>`, { req: true, err: e.maintenance_type_id })}
    ${field('واردة من', html`<select class="inp" name="received_from">${opts(meta.received_from, v.received_from, 'غير محدد')}</select>`, { err: e.received_from })}
    ${field('عداد الكيلومترات / الساعات', num('odometer', v.odometer, { step: '0.1', max: 99999999 }), { err: e.odometer })}
  </div></section>
  <section class="fgroup"><h4>${ic('gauge')} المواد والقطع المنصرفة</h4><div class="grid g4">
    ${field('عدد الكاوتش المنصرف', num('tires_qty', v.tires_qty), { err: e.tires_qty })}
    ${field('مقاس الكاوتش المنصرف', txt('tire_size', v.tire_size, 'مثال: 315/80R22.5', 60), { err: e.tire_size })}
    ${field('عدد البطاريات المنصرفة', num('batteries_qty', v.batteries_qty), { err: e.batteries_qty })}
    ${field('الفلاتر المنصرفة (عدد)', num('filters_qty', v.filters_qty), { err: e.filters_qty })}
    ${field('كمية الزيت المنصرفة (لتر)', num('oil_qty', v.oil_qty, { step: '0.01', max: 99999 }), { err: e.oil_qty })}
    ${field('قطع الغيار المنصرفة', html`<input class="inp" type="text" name="spare_parts" value="${v.spare_parts ?? ''}" maxlength="1000" list="sp-list" placeholder="اكتب القطع وافصل بينها بفاصلة" autocomplete="off"><datalist id="sp-list"></datalist>`, { err: e.spare_parts, cls: 'span2' })}
  </div></section>
  <section class="fgroup"><h4>${ic('users')} فريق العمل</h4><div class="grid g4">
    ${field('مسؤول الصيانة', txt('officer', v.officer, 'اسم المسؤول'), { err: e.officer, cls: 'span2' })}
    ${field('السائق', txt('driver', v.driver, 'اسم السائق'), { err: e.driver, cls: 'span2' })}
  </div></section>`;
}
// حقول العطل (الخطوة الأولى + التعديل)
export function breakdownFields(v = {}, e = {}) {
  return html`${field('تاريخ العطل', dateField('breakdown_date', v.breakdown_date, { placeholder: 'اختر تاريخ العطل' }), { req: true, err: e.breakdown_date })}
    ${field('نوع العطل', txt('breakdown_type', v.breakdown_type, 'وصف مختصر للعطل', 200), { req: true, err: e.breakdown_type })}
    ${field('الملاحظات', html`<textarea class="inp" name="notes" rows="3" maxlength="2000" placeholder="تفاصيل إضافية (اختياري)">${v.notes ?? ''}</textarea>`, { err: e.notes, cls: 'span-all' })}`;
}
export function readForm(form) {
  const o = {}; for (const el of form.elements) { if (el.name && !el.disabled) o[el.name] = el.value; } return o;
}
export function showErrors(form, errors = {}) {
  form.querySelectorAll('.has-err').forEach((n) => { n.classList.remove('has-err'); n.querySelector('.ferr')?.remove(); });
  let first = null;
  for (const [k, msg] of Object.entries(errors)) {
    const el = form.elements[k]; const box = el?.closest?.('.fld') || form.querySelector(`[data-combo] input[name="${k}"]`)?.closest('.fld'); if (!box) continue;
    box.classList.add('has-err'); const d = document.createElement('div'); d.className = 'ferr'; d.textContent = msg; box.append(d); first ||= box;
  }
  first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
export async function suggestSpare(form, api) {
  const inp = form.elements.spare_parts; if (!inp) return;
  const dl = form.querySelector('#sp-list'); let t;
  inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { const last = inp.value.split(/[,،;\n]/).pop().trim(); try { const r = await api('GET', `/spare-parts?q=${encodeURIComponent(last)}`); dl.innerHTML = r.map((n) => `<option value="${n.replace(/"/g, '&quot;')}"></option>`).join(''); } catch { /* */ } }, 250); });
}
