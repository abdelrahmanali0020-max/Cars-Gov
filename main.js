import { html, ic, $, $$, api, S, refreshSession, toast, closeModal, isAdmin, ApiError } from './core.js';
import { dpClick, dpClose } from './datepicker.js';
import { field } from './ui.js';

const TITLE = 'منظومة الصيانة العامة للحملة الميكانيكية بالديوان العام';
let renderSeq = 0;

// ───────── الدخول ─────────
function loginScreen() {
  $('#app').innerHTML = html`<main class="login"><section class="login-brand"><div class="brand-in"><div class="emblem">${ic('wrench')}</div><h1>${TITLE}</h1><p>تسجيل ومتابعة صيانة السيارات والمعدات بالمراكز والوحدات التابعة، بدقة وسرعة وأمان.</p>
    <ul><li>${ic('check')} عزل كامل لبيانات كل مركز</li><li>${ic('check')} تصدير التقارير إلى Excel</li><li>${ic('check')} سجل تدقيق دائم لكل العمليات</li></ul></div></section>
    <section class="login-form"><form id="lf" class="lf-card" novalidate><h2>تسجيل الدخول</h2><p class="sub">أدخل بيانات حسابك للمتابعة</p>
    ${field('اسم المستخدم', html`<input class="inp lg" name="username" autocomplete="username" autofocus dir="ltr" style="text-align:right" maxlength="64">`)}
    ${field('كلمة المرور', html`<input class="inp lg" type="password" name="password" autocomplete="current-password" maxlength="200">`)}
    <div class="ferr" id="lerr" hidden></div><button class="btn primary lg block" type="submit" id="lbtn">دخول</button></form></section></main>`.s;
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
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const b = $('#pbtn'); const er = $('#perr'); er.hidden = true; b.disabled = true;
    try { const r = await api('POST', '/me/password', { current: f.current.value, new: f.new.value }); S.token = r.token; S.user = r.user; toast('تم تغيير كلمة المرور'); f.reset(); done(); }
    catch (x) { er.textContent = x.message; er.hidden = false; b.disabled = false; }
  });
}

// ───────── الإطار العام ─────────
const NAV_ADMIN = [['', 'home', 'لوحة التحكم'], ['records', 'table', 'جميع سجلات الصيانة'], ['users', 'users', 'المستخدمون'], ['codes', 'key', 'إدارة الأكواد'], ['audit', 'shield', 'سجل التدقيق'], ['account', 'user', 'حسابي']];
const NAV_USER = [['', 'table', 'الجدول الشهري'], ['entry', 'plus', 'تسجيل صيانة (نموذج)'], ['records', 'table', 'سجلات الصيانة'], ['vehicles', 'car', 'سيارات المركز'], ['account', 'user', 'حسابي']];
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
  const host = $('#view'); if (!host) return; $('#side')?.classList.remove('open'); mark(hash); window.scrollTo({ top: 0 });
  const titles = { '': isAdmin() ? 'لوحة التحكم' : 'الجدول الشهري', entry: 'تسجيل صيانة', records: 'سجلات الصيانة', users: 'المستخدمون', codes: 'الأكواد', audit: 'سجل التدقيق', account: 'حسابي', vehicles: 'سيارات المركز' };
  $('#ttl').textContent = hash.startsWith('center/') ? 'بيانات المركز' : titles[hash] || ''; document.title = `${$('#ttl').textContent} — ${TITLE}`;
  const fresh = () => { const h = document.createElement('div'); h.id = 'view'; h.className = 'content'; host.replaceWith(h); return h; };
  const h = fresh();
  try {
    const admin = isAdmin();
    if (hash === 'account') return accountPage(h);
    if (!admin && !['', 'entry', 'records', 'vehicles'].includes(hash)) { location.hash = '#/'; return; }
    if (hash === '' && !admin) { const m = await import('./month.js'); if (my === renderSeq) await m.monthView(h); return; }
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
