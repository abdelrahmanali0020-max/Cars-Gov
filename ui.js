import { html, raw, ic, esc, $, api, qs, debounce, S, isAdmin } from './core.js';

// ───────── ترقيم الصفحات (من الخادم) ─────────
export function pager({ page, limit, total, capped }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const from = total ? (page - 1) * limit + 1 : 0; const to = Math.min(page * limit, total);
  const win = []; for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) win.push(i);
  return html`<div class="pager"><div class="pinfo">${total ? html`عرض <b>${from.toLocaleString('en-US')}–${to.toLocaleString('en-US')}</b> من <b>${total.toLocaleString('en-US')}${capped ? '+' : ''}</b>` : 'لا نتائج'}</div>
    <div class="pbtns"><button class="pb" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="السابق">${ic('chevR')}</button>
    ${page > 3 ? html`<button class="pb" data-page="1">1</button><span class="pdots">…</span>` : ''}
    ${win.map((p) => html`<button class="pb ${p === page ? 'on' : ''}" data-page="${p}">${p}</button>`)}
    ${page < pages - 2 && !capped ? html`<span class="pdots">…</span><button class="pb" data-page="${pages}">${pages}</button>` : ''}
    <button class="pb" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="التالي">${ic('chevL')}</button></div></div>`;
}

export const skeletonRows = (cols, rows = 8) => html`${Array.from({ length: rows }, () => html`<tr class="sk-row">${Array.from({ length: cols }, (_, i) => html`<td><span class="sk" style="width:${40 + ((i * 17) % 50)}%"></span></td>`)}</tr>`)}`;
export const empty = (title, text, icon = 'clipboard') => html`<div class="empty">${ic(icon)}<h4>${title}</h4><p>${text}</p></div>`;
export const badge = (text, kind = 'gray') => html`<span class="badge ${kind}">${text}</span>`;
export const MT_KIND = { 'دورية': 'teal', 'توكيل': 'navy', 'عطل': 'amber' };
export const field = (label, control, { err, hint, req, cls = '' } = {}) => html`<div class="fld ${cls} ${err ? 'has-err' : ''}"><label class="lbl">${label}${req ? html`<i class="req" title="مطلوب">*</i>` : ''}</label>${control}${err ? html`<div class="ferr">${err}</div>` : ''}${hint ? html`<div class="fhint">${hint}</div>` : ''}</div>`;
export const opts = (list, sel, ph) => html`${ph ? html`<option value="">${ph}</option>` : ''}${list.map((o) => { const v = typeof o === 'object' ? o.id : o; const l = typeof o === 'object' ? o.name : o; return html`<option value="${v}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${l}</option>`; })}`;

// ───────── رسوم بيانية بسيطة SVG ─────────
export function barChart(data, { h = 190, label = (d) => d.l, val = (d) => d.n } = {}) {
  const max = Math.max(1, ...data.map(val)); const w = 640; const pad = 28; const bw = (w - pad * 2) / data.length;
  const bars = data.map((d, i) => { const v = val(d); const bh = Math.round((v / max) * (h - 46)); const x = pad + i * bw + bw * 0.18;
    return `<g><rect class="bar" x="${x}" y="${h - 24 - bh}" width="${bw * 0.64}" height="${Math.max(bh, v ? 2 : 0)}" rx="4"><title>${esc(label(d))}: ${v}</title></rect>
      <text class="bv" x="${x + bw * 0.32}" y="${h - 29 - bh}" text-anchor="middle">${v || ''}</text><text class="bl" x="${x + bw * 0.32}" y="${h - 6}" text-anchor="middle">${esc(label(d))}</text></g>`; }).join('');
  return raw(`<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img"><line class="axis" x1="${pad}" x2="${w - pad}" y1="${h - 24}" y2="${h - 24}"/>${bars}</svg>`);
}
export function hbars(data, { max } = {}) {
  const m = max || Math.max(1, ...data.map((d) => d.n));
  return html`<div class="hbars">${data.map((d) => html`<div class="hb"><span class="hl">${d.name}</span><span class="ht"><i style="width:${Math.max(d.n ? 2 : 0, (d.n / m) * 100)}%"></i></span><b class="hv">${d.n.toLocaleString('en-US')}</b></div>`)}</div>`;
}

// ───────── قائمة اختيار ذكية (Smart Search) لأي عناصر ─────────
// items: [{id, label, sub, disabled, hint}] — تُفلتر محليًا؛ القيمة في input مخفي باسم name
export function comboHTML(id, { name, ph, value = '', text = '' }) {
  return html`<div class="combo" data-combo="${id}"><input type="hidden" name="${name}" value="${value}"><div class="combo-box">${ic('search')}<input type="text" class="combo-in" autocomplete="off" role="combobox" aria-expanded="false" placeholder="${ph}" value="${text}" inputmode="search"><button type="button" class="combo-x" data-act="combo-clear" ${value ? '' : 'hidden'} aria-label="مسح">${ic('x')}</button></div><div class="combo-list" role="listbox" hidden></div></div>`;
}
const COMBOS = new Map();
export function comboInit(root, id, { source, onPick, empty: emptyText = 'لا نتائج مطابقة', render }) {
  const el = root.querySelector(`[data-combo="${id}"]`); if (!el) return;
  const hid = el.querySelector('input[type=hidden]'); const inp = el.querySelector('.combo-in'); const list = el.querySelector('.combo-list'); const clr = el.querySelector('.combo-x');
  let items = []; let active = -1; let seq = 0;
  const show = () => { list.hidden = false; inp.setAttribute('aria-expanded', 'true'); };
  const hide = () => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); active = -1; };
  const draw = () => {
    list.innerHTML = items.length ? items.map((it, i) => `<div class="combo-it ${it.disabled ? 'dis' : ''} ${i === active ? 'act' : ''}" role="option" data-i="${i}" ${it.disabled ? 'aria-disabled="true"' : ''}>${render(it)}</div>`).join('') : `<div class="combo-empty">${esc(emptyText)}</div>`;
  };
  const load = async () => { const my = ++seq; const r = await source(inp.value.trim()); if (my !== seq) return; items = r; active = items.findIndex((x) => !x.disabled); draw(); show(); };
  const pick = (it) => { if (!it || it.disabled) return; hid.value = it.id; inp.value = it.text ?? it.label; clr.hidden = false; hide(); hid.dispatchEvent(new Event('change', { bubbles: true })); onPick?.(it); };
  const dl = debounce(load, 180);
  inp.addEventListener('focus', load);
  inp.addEventListener('input', () => { if (hid.value) { hid.value = ''; clr.hidden = true; hid.dispatchEvent(new Event('change', { bubbles: true })); onPick?.(null); } dl(); });
  inp.addEventListener('keydown', (e) => {
    if (list.hidden && (e.key === 'ArrowDown')) { load(); return; }
    const sel = items.map((x, i) => (x.disabled ? -1 : i)).filter((i) => i >= 0); if (!sel.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const k = sel.indexOf(active); active = sel[(k + (e.key === 'ArrowDown' ? 1 : -1) + sel.length) % sel.length]; draw(); list.querySelector('.act')?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); pick(items[active]); } else if (e.key === 'Escape') hide();
  });
  list.addEventListener('mousedown', (e) => { e.preventDefault(); const it = e.target.closest('.combo-it'); if (it) pick(items[+it.dataset.i]); });
  inp.addEventListener('blur', () => setTimeout(hide, 120));
  clr.addEventListener('click', () => { hid.value = ''; inp.value = ''; clr.hidden = true; hid.dispatchEvent(new Event('change', { bubbles: true })); onPick?.(null); inp.focus(); });
  COMBOS.set(el, { reload: load });
  void S; void isAdmin; void api; void qs;
}
