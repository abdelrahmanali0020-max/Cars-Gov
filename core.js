// ───────── قالب HTML آمن: كل القيم تُهرَّب تلقائيًا إلا ما كان Safe ─────────
export class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const raw = (s) => new Safe(s);
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += (v instanceof Safe ? v.s : Array.isArray(v) ? v.map((x) => (x instanceof Safe ? x.s : esc(x))).join('') : esc(v)) + strings[i + 1]; });
  return new Safe(out);
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ───────── أيقونات (خط رفيع موحّد) ─────────
const P = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>', car: '<path d="M5 17h14M3 13l2-6h14l2 6v4h-3v-2H6v2H3zM7 13h.01M17 13h.01"/>', wrench: '<path d="M14.7 6.3a4 4 0 0 0-5 5L3 18l3 3 6.7-6.7a4 4 0 0 0 5-5l-2.5 2.5-2.2-.5-.5-2.2z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', table: '<path d="M4 5h16v14H4zM4 10h16M4 15h16M10 5v14"/>', users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3.2 3.2 0 0 1 0 6M18 14a6 6 0 0 1 3 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  logout: '<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"/>', plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>', eyeoff: '<path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 7.5A17 17 0 0 0 2 12s4 7 10 7a9.6 9.6 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>', chevR: '<path d="M9 5l7 7-7 7"/>', chevD: '<path d="M6 9l6 6 6-6"/>', calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  check: '<path d="M4 12l5 5L20 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', alert: '<path d="M12 4l9.5 16h-19zM12 10v4.5M12 17.5h.01"/>', filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  building: '<path d="M4 21V5l8-2 8 2v16M9 21v-4h6v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
  restore: '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/>', chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  arrow: '<path d="M19 12H5M11 6l-6 6 6 6"/>', clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>', tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="8" cy="9" r="1.3"/>',
  swap: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>', ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>', gauge: '<path d="M4 17a8 8 0 1 1 16 0M12 17l4-5"/>',
};
export const ic = (n, cls = '') => raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`);

// ───────── التواريخ والأرقام ─────────
export const TZ = 'Africa/Cairo';
export const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const MONTHS_AR = MONTHS;
export const fmtD = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
export const fmtDL = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : '—'; };
export const fmtDT = (s) => { if (!s) return '—'; const d = new Date(s); const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h12', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value])); return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute} ${p.dayPeriod === 'am' ? 'ص' : 'م'}`; };
export const fmtN = (n) => (n == null || n === '' ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));
export const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);

// ───────── الحالة والاتصال بالخادم ─────────
export const S = { token: null, user: null, meta: null };
let refreshing = null;
export class ApiError extends Error { constructor(m, status, data) { super(m); this.status = status; this.data = data || {}; } }
async function raw_(method, path, body) {
  const h = { 'x-requested-with': 'fetch' };
  if (S.token) h.authorization = `Bearer ${S.token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  let r;
  try { r = await fetch(`/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' }); }
  catch { throw new ApiError('تعذر الاتصال بالخادم. تحقق من الاتصال بالشبكة وأعد المحاولة.', 0); }
  let data = null; try { data = await r.json(); } catch { /* غير JSON */ }
  return { r, data };
}
export async function refreshSession() {
  if (!refreshing) refreshing = (async () => {
    try { const { r, data } = await raw_('POST', '/auth/refresh'); if (r.ok) { S.token = data.token; S.user = data.user; return true; } } catch { /* */ }
    S.token = null; return false;
  })().finally(() => { refreshing = null; });
  return refreshing;
}
const inflight = new Map();
export function api(method, path, body) {
  if (method !== 'GET') return api_(method, path, body);
  const k = path; if (inflight.has(k)) return inflight.get(k);
  const p = api_(method, path, body).finally(() => inflight.delete(k)); inflight.set(k, p); return p;
}
async function api_(method, path, body) {
  let { r, data } = await raw_(method, path, body);
  if (r.status === 401 && S.token && !path.startsWith('/auth/')) {
    if (await refreshSession()) ({ r, data } = await raw_(method, path, body));
    else { S.user = null; window.dispatchEvent(new Event('session-expired')); throw new ApiError('انتهت الجلسة، سجّل الدخول من جديد', 401); }
  }
  if (!r.ok) {
    if (r.status === 403 && data?.code === 'MUST_CHANGE_PASSWORD') window.dispatchEvent(new Event('must-change-password'));
    throw new ApiError((data?.error ? data.error + (data.detail ? ' [' + data.detail + ']' : '') : '') || (r.status === 429 ? 'محاولات كثيرة، أعد المحاولة بعد قليل' : 'حدث خطأ غير متوقع'), r.status, data);
  }
  return data;
}
export const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v); const s = p.toString(); return s ? `?${s}` : ''; };
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const can = (p) => S.user?.role === 'super_admin' || S.user?.perms?.includes(p);
export const isAdmin = () => S.user?.role === 'super_admin';

// ───────── تنبيهات ونوافذ ─────────
export function toast(msg, kind = 'ok') {
  const el = document.createElement('div'); el.className = `toast ${kind}`;
  el.innerHTML = `${ic(kind === 'ok' ? 'check' : 'alert').s}<span></span>`; el.querySelector('span').textContent = msg;
  $('#toasts').append(el); setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, kind === 'ok' ? 3200 : 5200);
}
export function openModal(content, { wide = false, onClose } = {}) {
  closeModal();
  const o = $('#overlay'); o.innerHTML = `<div class="modal-bd" data-act="modal-bd"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${content}</div></div>`;
  document.body.classList.add('noscroll'); o._onClose = onClose;
  const f = o.querySelector('[autofocus], input:not([type=hidden]), select, textarea'); if (f) setTimeout(() => f.focus(), 30);
}
export function closeModal() { const o = $('#overlay'); if (!o.firstChild) return; o.innerHTML = ''; document.body.classList.remove('noscroll'); const c = o._onClose; o._onClose = null; if (c) c(); }
export function confirmBox({ title, text, ok = 'تأكيد', danger = false, input }) {
  return new Promise((resolve) => {
    let done = false; const fin = (v) => { if (done) return; done = true; closeModal(); resolve(v); };
    openModal(html`<div class="m-head"><h3>${title}</h3></div><div class="m-body"><p class="m-text">${text}</p>${input ? html`<label class="lbl">${input}</label><textarea id="cf-in" class="inp" rows="3" maxlength="300" autofocus></textarea>` : ''}</div>
      <div class="m-foot"><button class="btn ${danger ? 'danger' : 'primary'}" id="cf-ok">${ok}</button><button class="btn ghost" id="cf-no">إلغاء</button></div>`.s, { onClose: () => fin(null) });
    $('#cf-ok').onclick = () => fin(input ? ($('#cf-in').value.trim() || null) : true); $('#cf-no').onclick = () => fin(null);
  });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

// زر إظهار/إخفاء كلمة المرور لكل حقول كلمة المرور داخل العنصر
export function pwToggle(root) {
  root.querySelectorAll('input[type=password]').forEach((inp) => {
    if (inp.parentElement.classList.contains('pw-wrap')) return;
    const w = document.createElement('div'); w.className = 'pw-wrap'; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pw-eye'; b.setAttribute('aria-label', 'إظهار كلمة المرور'); b.innerHTML = ic('eye').s; w.appendChild(b);
    b.addEventListener('click', () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.innerHTML = ic(show ? 'eyeoff' : 'eye').s; b.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'); inp.focus(); });
  });
}
