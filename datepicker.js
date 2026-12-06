import { html, raw, ic, $, todayStr, fmtDL, MONTHS_AR } from './core.js';

const WDAYS = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
const DP = { wrap: null, y: 0, m: 0 };

// حقل تاريخ: القيمة الفعلية في input مخفي (YYYY-MM-DD) والعرض بصيغة عربية؛ لا قيمة افتراضية
export function dateField(name, value, { placeholder = 'اختر التاريخ' } = {}) {
  return html`<div class="dp" data-dp data-ph="${placeholder}"><input type="hidden" name="${name}" value="${value || ''}">
    <button type="button" class="dp-btn ${value ? 'has' : ''}" data-act="dp-open" aria-haspopup="dialog">${ic('calendar')}<span class="dp-txt">${value ? fmtDL(value) : placeholder}</span></button>
    <button type="button" class="dp-clear" data-act="dp-clear" aria-label="مسح التاريخ" ${value ? '' : 'hidden'}>${ic('x')}</button></div>`;
}
export function dpClose() { $('#dp-pop')?.remove(); $('#dp-bd')?.remove(); DP.wrap?.classList.remove('open'); DP.wrap = null; }
export function dpSet(w, iso) {
  const inp = w.querySelector('input[type=hidden]'); inp.value = iso || '';
  const b = w.querySelector('.dp-btn'); b.classList.toggle('has', !!iso); b.querySelector('.dp-txt').textContent = iso ? fmtDL(iso) : w.dataset.ph;
  w.querySelector('.dp-clear').hidden = !iso; inp.dispatchEvent(new Event('change', { bubbles: true }));
}
function render() {
  const w = DP.wrap; const pop = $('#dp-pop'); if (!w || !pop) return;
  const sel = parse(w.querySelector('input[type=hidden]').value); const t = parse(todayStr());
  const lead = (new Date(DP.y, DP.m, 1).getDay() + 1) % 7; const dim = new Date(DP.y, DP.m + 1, 0).getDate();
  let cells = '<span class="dp-d off"></span>'.repeat(lead);
  for (let d = 1; d <= dim; d++) {
    const c = ['dp-d']; if (sel && sel.y === DP.y && sel.m === DP.m && sel.d === d) c.push('sel'); if (t.y === DP.y && t.m === DP.m && t.d === d) c.push('today'); if ((lead + d - 1) % 7 === 6) c.push('fri');
    cells += `<button type="button" class="${c.join(' ')}" data-dpd="${isoOf(DP.y, DP.m, d)}">${d}</button>`;
  }
  const years = []; for (let y = t.y - 15; y <= t.y + 2; y++) years.push(y); if (!years.includes(DP.y)) years.push(DP.y); years.sort((a, b) => a - b);
  pop.innerHTML = `<div class="dp-h"><button type="button" class="dp-nav" data-dpn="-1" aria-label="الشهر السابق">${ic('chevR').s}</button>
    <div class="dp-title"><select class="dp-sel" data-dpm aria-label="الشهر">${MONTHS_AR.map((n, i) => `<option value="${i}" ${i === DP.m ? 'selected' : ''}>${n}</option>`).join('')}</select><select class="dp-sel" data-dpy aria-label="السنة">${years.map((y) => `<option value="${y}" ${y === DP.y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
    <button type="button" class="dp-nav" data-dpn="1" aria-label="الشهر التالي">${ic('chevL').s}</button></div>
    <div class="dp-wd">${WDAYS.map((n, i) => `<span class="${i === 6 ? 'fri' : ''}">${n}</span>`).join('')}</div><div class="dp-grid">${cells}</div>
    <div class="dp-foot"><button type="button" class="dp-chip" data-dps="0">اليوم</button><button type="button" class="dp-chip" data-dps="-1">أمس</button><button type="button" class="dp-chip ghost" data-dpx="1">مسح</button></div>`;
}
function place(btn) {
  const pop = $('#dp-pop'); if (!pop) return;
  if (innerWidth < 640) { pop.classList.add('sheet'); return; }
  const r = btn.getBoundingClientRect(); const ph = pop.offsetHeight; const pw = pop.offsetWidth;
  let top = r.bottom + 6; if (top + ph > innerHeight - 8) top = r.top - ph - 6 >= 8 ? r.top - ph - 6 : innerHeight - ph - 8;
  pop.style.top = `${Math.max(8, top)}px`; pop.style.left = `${Math.min(Math.max(8, r.right - pw), innerWidth - pw - 8)}px`;
}
export function dpOpen(w) {
  dpClose(); DP.wrap = w; w.classList.add('open');
  const s = parse(w.querySelector('input[type=hidden]').value) || parse(todayStr()); DP.y = s.y; DP.m = s.m;
  document.body.insertAdjacentHTML('beforeend', '<div id="dp-bd" class="dp-bd"></div><div id="dp-pop" class="dp-pop" role="dialog" aria-label="اختيار التاريخ"></div>');
  render(); place(w.querySelector('.dp-btn'));
}
// يُستدعى من مستمع النقر العام: يعيد true إذا عالج الحدث
export function dpClick(t) {
  if (t.closest('#dp-pop')) {
    const d = t.closest('[data-dpd]'); const n = t.closest('[data-dpn]'); const s = t.closest('[data-dps]'); const x = t.closest('[data-dpx]');
    if (d) { dpSet(DP.wrap, d.dataset.dpd); dpClose(); }
    else if (n) { DP.m += Number(n.dataset.dpn); if (DP.m < 0) { DP.m = 11; DP.y--; } if (DP.m > 11) { DP.m = 0; DP.y++; } render(); }
    else if (s) { const [y, m, dd] = todayStr().split('-').map(Number); const o = new Date(y, m - 1, dd + Number(s.dataset.dps)); dpSet(DP.wrap, isoOf(o.getFullYear(), o.getMonth(), o.getDate())); dpClose(); }
    else if (x) { dpSet(DP.wrap, ''); dpClose(); }
    return true;
  }
  const a = t.closest('[data-act]')?.dataset.act;
  if (a === 'dp-open') { const w = t.closest('[data-dp]'); if (DP.wrap === w) dpClose(); else dpOpen(w); return true; }
  if (a === 'dp-clear') { dpSet(t.closest('[data-dp]'), ''); return true; }
  if (t.closest('#dp-bd') || (DP.wrap && !t.closest('[data-dp]'))) { dpClose(); return false; }
  return false;
}
document.addEventListener('change', (e) => {
  const t = e.target; if (!t.closest?.('#dp-pop')) return;
  if (t.matches('[data-dpm]')) DP.m = Number(t.value); if (t.matches('[data-dpy]')) DP.y = Number(t.value); render();
});
addEventListener('scroll', (e) => {
  if (!DP.wrap || innerWidth < 640 || e.target.closest?.('#dp-pop')) return;
  const btn = DP.wrap.querySelector('.dp-btn'); const r = btn.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) dpClose(); else place(btn);
}, true);
addEventListener('resize', dpClose);
void raw;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dpClose(); });
