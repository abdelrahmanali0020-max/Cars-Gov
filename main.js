import { html, ic, $, $$, api, S, refreshSession, toast, closeModal, isAdmin, ApiError, pwToggle, raw } from './core.js';
import { dpClick, dpClose } from './datepicker.js';
import { field } from './ui.js';

const TITLE = 'منظومة الصيانة العامة للحملة الميكانيكية بالديوان العام';
let renderSeq = 0;

// ───────── الدخول ─────────
const BG = `<svg class="bgscene" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="bgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A2342"/><stop offset=".6" stop-color="#0E2F55"/><stop offset="1" stop-color="#0A2342"/></linearGradient><pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#fff" stroke-opacity=".045" stroke-width="1"/></pattern><radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#2F7F86" stop-opacity=".35"/><stop offset="1" stop-color="#2F7F86" stop-opacity="0"/></radialGradient><linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#C9A24D" stop-opacity="0"/><stop offset=".5" stop-color="#C9A24D"/><stop offset="1" stop-color="#C9A24D" stop-opacity="0"/></linearGradient></defs><rect width="1440" height="800" fill="url(#bgg)"/><rect width="1440" height="800" fill="url(#grid)"/><circle cx="1120" cy="260" r="460" fill="url(#glow)"/><g transform="translate(1160,300)"><g class="spin"><path d="M263.3,-19.0 L299.7,-12.6 L299.7,12.6 L263.3,19.0 L259.3,49.8 L292.8,65.4 L286.3,89.7 L249.4,86.5 L237.5,115.2 L265.9,139.0 L253.3,160.7 L218.5,148.1 L199.6,172.8 L220.8,203.1 L203.1,220.8 L172.8,199.6 L148.1,218.5 L160.7,253.3 L139.0,265.9 L115.2,237.5 L86.5,249.4 L89.7,286.3 L65.4,292.8 L49.8,259.3 L19.0,263.3 L12.6,299.7 L-12.6,299.7 L-19.0,263.3 L-49.8,259.3 L-65.4,292.8 L-89.7,286.3 L-86.5,249.4 L-115.2,237.5 L-139.0,265.9 L-160.7,253.3 L-148.1,218.5 L-172.8,199.6 L-203.1,220.8 L-220.8,203.1 L-199.6,172.8 L-218.5,148.1 L-253.3,160.7 L-265.9,139.0 L-237.5,115.2 L-249.4,86.5 L-286.3,89.7 L-292.8,65.4 L-259.3,49.8 L-263.3,19.0 L-299.7,12.6 L-299.7,-12.6 L-263.3,-19.0 L-259.3,-49.8 L-292.8,-65.4 L-286.3,-89.7 L-249.4,-86.5 L-237.5,-115.2 L-265.9,-139.0 L-253.3,-160.7 L-218.5,-148.1 L-199.6,-172.8 L-220.8,-203.1 L-203.1,-220.8 L-172.8,-199.6 L-148.1,-218.5 L-160.7,-253.3 L-139.0,-265.9 L-115.2,-237.5 L-86.5,-249.4 L-89.7,-286.3 L-65.4,-292.8 L-49.8,-259.3 L-19.0,-263.3 L-12.6,-299.7 L12.6,-299.7 L19.0,-263.3 L49.8,-259.3 L65.4,-292.8 L89.7,-286.3 L86.5,-249.4 L115.2,-237.5 L139.0,-265.9 L160.7,-253.3 L148.1,-218.5 L172.8,-199.6 L203.1,-220.8 L220.8,-203.1 L199.6,-172.8 L218.5,-148.1 L253.3,-160.7 L265.9,-139.0 L237.5,-115.2 L249.4,-86.5 L286.3,-89.7 L292.8,-65.4 L259.3,-49.8Z" fill="none" stroke="#9FC3E6" stroke-opacity=".14" stroke-width="2"/><circle r="215" fill="none" stroke="#9FC3E6" stroke-opacity=".1"/><circle r="60" fill="none" stroke="#9FC3E6" stroke-opacity=".14"/></g></g><g transform="translate(860,640)"><g class="spin rev"><path d="M131.2,-14.2 L149.7,-9.4 L149.7,9.4 L131.2,14.2 L126.7,37.1 L141.9,48.6 L134.7,66.0 L115.8,63.4 L102.9,82.7 L112.5,99.2 L99.2,112.5 L82.7,102.9 L63.4,115.8 L66.0,134.7 L48.6,141.9 L37.1,126.7 L14.2,131.2 L9.4,149.7 L-9.4,149.7 L-14.2,131.2 L-37.1,126.7 L-48.6,141.9 L-66.0,134.7 L-63.4,115.8 L-82.7,102.9 L-99.2,112.5 L-112.5,99.2 L-102.9,82.7 L-115.8,63.4 L-134.7,66.0 L-141.9,48.6 L-126.7,37.1 L-131.2,14.2 L-149.7,9.4 L-149.7,-9.4 L-131.2,-14.2 L-126.7,-37.1 L-141.9,-48.6 L-134.7,-66.0 L-115.8,-63.4 L-102.9,-82.7 L-112.5,-99.2 L-99.2,-112.5 L-82.7,-102.9 L-63.4,-115.8 L-66.0,-134.7 L-48.6,-141.9 L-37.1,-126.7 L-14.2,-131.2 L-9.4,-149.7 L9.4,-149.7 L14.2,-131.2 L37.1,-126.7 L48.6,-141.9 L66.0,-134.7 L63.4,-115.8 L82.7,-102.9 L99.2,-112.5 L112.5,-99.2 L102.9,-82.7 L115.8,-63.4 L134.7,-66.0 L141.9,-48.6 L126.7,-37.1Z" fill="none" stroke="#C9A24D" stroke-opacity=".22" stroke-width="2"/><circle r="40" fill="none" stroke="#C9A24D" stroke-opacity=".2"/></g></g><path d="M0 800 L1440 560 L1440 800Z" fill="#fff" fill-opacity=".03"/><rect x="0" y="796" width="1440" height="4" fill="url(#gold)"/></svg>`;
function loginScreen() {
  $('#app').innerHTML = html`<main class="login lg2">${raw(BG)}<div class="lg-shade"></div><div class="lg-wrap"><section class="lg-welcome"><div class="brand-top"><div class="emblem">${ic('wrench')}</div><div class="org"><b>الديوان العام</b><span>الحملة الميكانيكية</span></div></div><div class="rule"></div><h1 class="hello">${TITLE}</h1><p class="hello-s">منظومة موحّدة لتسجيل ومتابعة أعمال صيانة السيارات والمعدات بالمراكز والوحدات التابعة.</p></section>
    <section class="login-form"><form id="lf" class="lf-card" novalidate><h2>تسجيل الدخول</h2><p class="sub">أدخل بيانات حسابك للمتابعة</p>
    ${field('اسم المستخدم', html`<input class="inp lg" name="username" autocomplete="username" autofocus dir="ltr" style="text-align:right" maxlength="64">`)}
    ${field('كلمة المرور', html`<input class="inp lg" type="password" name="password" autocomplete="current-password" maxlength="200">`)}
    <div class="ferr" id="lerr" hidden></div><button class="btn primary lg block" type="submit" id="lbtn">دخول</button></form></section></div></main>`.s;
  pwToggle($('#lf'));
  $('#lf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const b = $('#lbtn'); const er = $('#lerr'); er.hidden = true;
    if (!f.username.value.trim() || !f.password.value) { er.textContent = 'أدخل اسم المستخدم وكلمة المرور'; er.hidden = false; return; }
    b.disabled = true; b.classList.add('loading');
    try { const r = await fetchLogin(f.username.value, f.password.value); S.token = r.token; S.user = r.user; location.hash = '#/'; await start(); }
    catch (x) { er.textContent = x.message; er.hidden = false; b.disabled = false; b.classList.remove('loading'); f.password.select(); }
  });
}
async function fetchLogin(username, password) {
  let r; try { r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ username, password }), credentials: 'same-origin' }); } catch { throw new ApiError('تعذر الاتصال بالخادم'); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new ApiError(d.error || 'تعذر تسجيل الدخول', r.status); return d;
}
function changePwScreen(forced) {
  const card = html`<form id="pf" class="lf-card" novalidate><h2>${forced ? 'تغيير كلمة المرور' : 'تغيير كلمة المرور'}</h2>${forced ? html`<p class="sub">حسابك يستخدم كلمة مرور مؤقتة. اختر كلمة مرور جديدة للمتابعة.</p>` : ''}
    ${field('كلمة المرور الحالية', html`<input class="inp lg" type="password" name="current" autocomplete="current-password" maxlength="200">`)}
    ${field('كلمة المرور الجديدة', html`<input class="inp lg" type="password" name="new" autocomplete="new-password" maxlength="200">`, { hint: '10 أحرف على الأقل، تجمع حروفًا وأرقامًا أو رموزًا، ولا تحتوي اسم المستخدم.' })}
    <div class="ferr" id="perr" hidden></div><button class="btn primary lg block" type="submit" id="pbtn">حفظ كلمة المرور</button></form>`;
  return card;
}
function bindPw(done) {
  pwToggle($('#pf'));
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const b = $('#pbtn'); const er = $('#perr'); er.hidden = true; b.disabled = true;
    try { const r = await api('POST', '/me/password', { current: f.current.value, new: f.new.value }); S.token = r.token; S.user = r.user; toast('تم تغيير كلمة المرور'); f.reset(); done(); }
    catch (x) { er.textContent = x.message; er.hidden = false; b.disabled = false; }
  });
}

// ───────── الإطار العام ─────────
const NAV_ADMIN = [['', 'home', 'لوحة التحكم'], ['records', 'table', 'جميع سجلات الصيانة'], ['users', 'users', 'المستخدمون'], ['codes', 'key', 'إدارة الأكواد'], ['audit', 'shield', 'سجل التدقيق'], ['account', 'user', 'حسابي']];
const NAV_USER = [['', 'home', 'لوحة المركز'], ['entry', 'plus', 'تسجيل صيانة (نموذج)'], ['records', 'table', 'سجلات الصيانة'], ['vehicles', 'car', 'سيارات المركز'], ['account', 'user', 'حسابي']];
function shell() {
  const nav = isAdmin() ? NAV_ADMIN : NAV_USER; const u = S.user;
  $('#app').innerHTML = html`<div class="shell"><aside class="side" id="side"><div class="side-brand"><span class="emblem sm">${ic('wrench')}</span><b>${TITLE}</b></div>
    <nav>${nav.map(([h, i, l]) => html`<a href="#/${h}" data-nav="${h}">${ic(i)}<span>${l}</span></a>`)}</nav>
    <div class="side-foot"><div class="who"><span class="av">${u.full_name.trim().charAt(0)}</span><div><b>${u.full_name}</b><small>${isAdmin() ? 'مدير النظام' : u.center_name}</small></div></div><button class="ib light" data-act="logout" title="تسجيل الخروج" aria-label="تسجيل الخروج">${ic('logout')}</button></div></aside>
    <div class="side-bd" data-act="menu"></div>
    <div class="main"><header class="top"><button class="ib menu-btn" data-act="menu" aria-label="القائمة">${ic('menu')}</button><div class="top-title" id="ttl"></div><div class="top-user"><span class="chip">${ic(isAdmin() ? 'shield' : 'building')} ${isAdmin() ? 'مدير النظام' : u.center_name}</span></div></header>
    <main class="content" id="view"></main></div></div>`.s;
}
function mark(route) { const base = route.split('/')[0]; $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === (base === 'center' ? '' : base))); }

async function route() {
  if (!S.user) return;
  closeModal(); dpClose(); const my = ++renderSeq; const hash = (location.hash || '#/').slice(2).split('?')[0].replace(/\/$/, '');
  const host = $('#view'); if (!host) return; $('#side')?.classList.remove('open'); mark(hash.startsWith('case/') ? 'records' : hash); window.scrollTo({ top: 0 });
  const titles = { '': isAdmin() ? 'لوحة التحكم' : 'لوحة المركز', month: 'الجدول الشهري', entry: 'تسجيل صيانة', records: 'سجلات الصيانة', users: 'المستخدمون', codes: 'الأكواد', audit: 'سجل التدقيق', account: 'حسابي', vehicles: 'سيارات المركز' };
  $('#ttl').textContent = hash.startsWith('center/') ? 'بيانات المركز' : hash.startsWith('case/') ? 'بيانات الصيانة' : titles[hash] || ''; document.title = `${$('#ttl').textContent} — ${TITLE}`;
  const fresh = () => { const h = document.createElement('div'); h.id = 'view'; h.className = 'content'; host.replaceWith(h); return h; };
  const h = fresh();
  try {
    const admin = isAdmin();
    if (hash === 'account') return accountPage(h);
    if (hash.startsWith('case/')) { const m = await import('./case.js'); if (my === renderSeq) await m.caseView(h, Number(hash.split('/')[1])); return; }
    if (!admin && !['', 'month', 'entry', 'records', 'vehicles'].includes(hash)) { location.hash = '#/'; return; }
    if (hash === '' && !admin) { const m = await import('./admin.js'); if (my === renderSeq) await m.centerDashboard(h); return; }
    if (hash === 'month' && !admin) { const m = await import('./month.js'); if (my === renderSeq) await m.monthView(h); return; }
    if (hash === 'entry' && !admin) { const m = await import('./entry.js'); if (my === renderSeq) await m.entryView(h); return; }
    if (hash === 'records') { const m = await import('./records.js'); if (my === renderSeq) await m.recordsView(h, { title: admin ? 'جميع سجلات الصيانة' : 'سجلات الصيانة', sub: admin ? 'جدول موحّد لجميع المراكز مع بحث وتصفية وتصدير.' : `سجلات ${S.user.center_name}` }); return; }
    const a = await import('./admin.js'); if (my !== renderSeq) return;
    if (hash === '') return a.adminDashboard(h);
    if (hash === 'vehicles' && !admin) return a.vehiclesView(h);
    if (!admin) { location.hash = '#/'; return; }
    if (hash.startsWith('center/')) return a.centerPage(h, Number(hash.split('/')[1]));
    if (hash === 'users') return a.usersView(h); if (hash === 'codes') return a.codesView(h); if (hash === 'audit') return a.auditView(h);
    location.hash = '#/';
  } catch (e) { if (my === renderSeq) h.innerHTML = html`<div class="empty err">${ic('alert')}<h4>حدث خطأ</h4><p>${e.message}</p></div>`.s; }
}
function accountPage(h) {
  const u = S.user;
  h.innerHTML = html`<div class="page-head"><div><h1>حسابي</h1></div></div><div class="cols"><div class="card"><div class="who big"><span class="av lg">${u.full_name.trim().charAt(0)}</span><div><h3>${u.full_name}</h3><p class="sub">${isAdmin() ? 'مدير النظام' : u.center_name} · <span dir="ltr">@${u.username}</span></p></div></div>
    <button class="btn danger-o block" data-act="logout">${ic('logout')} تسجيل الخروج</button></div><div class="card">${changePwScreen(false)}</div></div>`.s;
  bindPw(() => {});
}

// ───────── الأحداث العامة ─────────
document.addEventListener('click', async (e) => {
  const t = e.target; if (!(t instanceof Element)) return;
  if (dpClick(t)) return;
  const a = t.closest('[data-act]')?.dataset.act;
  if (a === 'modal-close') closeModal();
  else if (a === 'modal-bd' && t.classList.contains('modal-bd')) closeModal();
  else if (a === 'menu') $('#side')?.classList.toggle('open');
  else if (a === 'logout') { try { await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-requested-with': 'fetch' } }); } catch { /* */ } S.token = null; S.user = null; S.meta = null; location.hash = '#/'; loginScreen(); }
});
addEventListener('hashchange', route);
addEventListener('session-expired', () => { toast('انتهت الجلسة، سجّل الدخول من جديد', 'err'); loginScreen(); });
addEventListener('must-change-password', forcePw);
function forcePw() {
  $('#app').innerHTML = html`<main class="login single"><section class="login-form">${changePwScreen(true)}<button class="btn ghost block" data-act="logout" style="margin-top:12px">تسجيل الخروج</button></section></main>`.s;
  bindPw(() => start());
}
async function start() {
  if (S.user.must_change_password) return forcePw();
  try { S.meta = await api('GET', '/meta'); } catch (e) { toast(e.message, 'err'); return loginScreen(); }
  shell(); route();
}
(async () => {
  $('#app').innerHTML = '<div class="loading-page full"><span class="spin"></span></div>';
  if (await refreshSession()) await start(); else loginScreen();
})();
