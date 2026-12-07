import { html, ic, esc, $, api, qs, S, toast, openModal, closeModal, confirmBox, fmtD, fmtDT, fmtN, debounce } from './core.js';
import { pager, skeletonRows, empty, badge, barChart, hbars, field, opts, MT_KIND } from './ui.js';
import { recordsView, openDetails } from './records.js';
import { readForm, showErrors } from './forms.js';
import { dateField } from './datepicker.js';
import { startMaintenance } from './entry.js';

const kpi = (icon, label, val, tone = 'navy') => html`<div class="kpi ${tone}"><span class="kico">${ic(icon)}</span><div><b>${Number(val).toLocaleString('en-US')}</b><span>${label}</span></div></div>`;
const loading = (host) => { host.innerHTML = '<div class="loading-page"><span class="spin"></span> جاري التحميل…</div>'; };
const fail = (host, e) => { host.innerHTML = html`<div class="empty err">${ic('alert')}<h4>تعذر تحميل الصفحة</h4><p>${e.message}</p><button class="btn outline" onclick="location.reload()">إعادة المحاولة</button></div>`.s; };
const folderCard = (c) => html`<a class="folder" href="#/center/${c.id}"><span class="fico">${ic('folder')}</span><div class="fbody"><h3>${c.name}</h3><div class="fmeta"><span><b>${c.records.toLocaleString('en-US')}</b> سجل صيانة</span><span><b>${c.vehicles.toLocaleString('en-US')}</b> سيارة</span></div>
  <div class="fbar" title="الأكواد المستخدمة"><i style="width:${c.codes_total ? Math.round((c.codes_used / c.codes_total) * 100) : 0}%"></i></div><small>أكواد ${c.code_from}–${c.code_to} · مستخدم ${c.codes_used} من ${c.codes_total}</small></div>${ic('chevL', 'go')}</a>`;

// ───────── لوحة المركز (للمستخدم): رسوم وإحصاءات فقط ─────────
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export async function centerDashboard(host) {
  loading(host);
  let d; try { d = await api('GET', `/centers/${S.user.center_id}/dashboard`); } catch (e) { return fail(host, e); }
  const t = d.totals; const free = Math.max(0, t.codes_total - t.codes_used);
  host.innerHTML = html`<div class="page-head"><div><span class="eyebrow">أهلًا بك</span><h1>لوحة ${d.center.name}</h1><p class="sub">إحصائيات المركز مباشرة من قاعدة البيانات — أكواد ${d.center.code_from}–${d.center.code_to}</p></div>
      <div class="head-acts"><a class="btn primary" href="#/entry">${ic('plus')} تسجيل صيانة</a><a class="btn outline" href="#/records">${ic('table')} سجلات الصيانة</a></div></div>
    <div class="kpis">${kpi('car', 'سيارات المركز', t.vehicles)}${kpi('clipboard', 'أعطال مسجلة', t.breakdowns, 'amber')}${kpi('wrench', 'إجمالي عمليات الصيانة', t.records, 'teal')}${kpi('refresh', 'عمليات هذا الشهر', t.month_ops, 'green')}${kpi('key', 'أكواد متاحة', free)}</div>
    <div class="cols"><div class="card"><div class="card-h"><h3>${ic('chart')} عمليات الصيانة — آخر 12 شهرًا</h3></div>${barChart(d.monthly, { label: (x) => MONTHS_AR[+x.m.slice(5) - 1].slice(0, 4), val: (x) => x.n })}</div>
      <div class="card"><div class="card-h"><h3>${ic('table')} حسب نوع الصيانة</h3></div>${hbars(d.by_type)}</div></div>
    <div class="cols"><div class="card"><div class="card-h"><h3>${ic('car')} أكثر السيارات صيانة</h3></div>${d.top_vehicles.length ? hbars(d.top_vehicles) : html`<p class="sub">لا توجد بيانات بعد.</p>`}</div>
      <div class="card"><div class="card-h"><h3>${ic('gauge')} المنصرف هذا الشهر</h3></div><div class="mini-kpis"><div><b>${t.month_tires}</b><span>كاوتش</span></div><div><b>${t.month_batteries}</b><span>بطاريات</span></div><div><b>${t.month_filters}</b><span>فلاتر</span></div><div><b>${t.month_oil}</b><span>لتر زيت</span></div></div>
      <div class="card-h sp"><h3>${ic('key')} استخدام الأكواد</h3></div><div class="fbar big" title="الأكواد المستخدمة"><i style="width:${t.codes_total ? Math.round((t.codes_used / t.codes_total) * 100) : 0}%"></i></div><small class="sub">مستخدم ${t.codes_used} من ${t.codes_total}</small></div></div>`.s;
}

// ───────── لوحة المدير ─────────
export async function adminDashboard(host) {
  loading(host);
  let d; let centers; try { [d, centers] = await Promise.all([api('GET', '/admin/dashboard'), api('GET', '/centers')]); } catch (e) { return fail(host, e); }
  const t = (n) => d.by_type.find((x) => x.name === n)?.n || 0;
  const mlabel = (m) => ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'][+m.slice(5) - 1].slice(0, 4);
  host.innerHTML = html`<div class="page-head"><div><span class="eyebrow">أهلًا بك</span><h1>لوحة تحكم مدير النظام</h1><p class="sub">إحصائيات حقيقية مباشرة من قاعدة البيانات (تُحدَّث كل 30 ثانية).</p></div></div>
    <div class="kpis">${kpi('car', 'إجمالي السيارات المسجلة', d.totals.vehicles)}${kpi('wrench', 'إجمالي عمليات الصيانة', d.totals.records, 'teal')}${kpi('refresh', 'صيانة دورية', t('دورية'), 'green')}${kpi('alert', 'صيانة بسبب أعطال', t('عطل'), 'amber')}${kpi('tag', 'عمليات التوكيل', t('توكيل'), 'navy')}${kpi('building', 'المراكز والوحدات', d.totals.centers, 'slate')}${kpi('users', 'المستخدمون النشطون', d.totals.users, 'teal')}</div>
    <div class="cols"><div class="card"><div class="card-h"><h3>${ic('chart')} عمليات الصيانة — آخر 12 شهرًا</h3></div>${barChart(d.monthly, { label: (x) => mlabel(x.m), val: (x) => x.n })}</div>
      <div class="card"><div class="card-h"><h3>${ic('table')} حسب نوع الصيانة</h3></div>${hbars(d.by_type)}<div class="card-h sp"><h3>${ic('building')} حسب المركز</h3></div>${hbars(d.by_center.map((c) => ({ name: c.name, n: c.records })))}</div></div>
    <div class="sec-h"><h2>${ic('folder')} المراكز والوحدات</h2><a class="link" href="#/records">جميع سجلات الصيانة ${ic('chevL')}</a></div>
    <div class="folders">${centers.map(folderCard)}</div>
    <div class="sec-h"><h2>${ic('clipboard')} أحدث عمليات الصيانة</h2></div>
    <div class="card flush"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>المركز / الوحدة</th><th>رقم السيارة</th><th>الكود</th><th>نوع الصيانة</th><th>نوع العطل</th><th>تاريخ الصيانة</th><th>وقت الإدخال</th></tr></thead><tbody>
    ${d.latest.length ? d.latest.map((r) => html`<tr data-id="${r.id}" class="rowlink"><td class="c-text">${r.center_name}</td><td><b>${r.vehicle_number}</b></td><td class="c-num"><span class="codechip">${r.code}</span></td><td>${badge(r.maintenance_type, MT_KIND[r.maintenance_type] || 'gray')}</td><td class="c-text">${r.breakdown_type}</td><td class="nowrap">${fmtD(r.maintenance_date)}</td><td class="nowrap">${fmtDT(r.created_at)}</td></tr>`) : html`<tr><td colspan="7">${empty('لا توجد عمليات صيانة بعد', 'ستظهر هنا أحدث العمليات فور تسجيلها من المراكز.')}</td></tr>`}</tbody></table></div></div>`.s;
  host.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) openDetails(Number(tr.dataset.id)); });
}

// ───────── صفحة مركز ─────────
export async function centerPage(host, id) {
  loading(host);
  let c; try { c = await api('GET', `/centers/${id}`); } catch (e) { return fail(host, e); }
  const before = html`<a class="back" href="#/">${ic('chevR')} لوحة التحكم</a>`;
  const stats = html`<div class="kpis sm">${kpi('car', 'السيارات المسجلة', c.vehicles)}${kpi('wrench', 'عمليات الصيانة', c.records, 'teal')}${kpi('key', `الأكواد المستخدمة من ${c.codes_total}`, c.codes_used, 'green')}${kpi('users', 'المستخدمون', c.users, 'slate')}${c.by_type.map((x) => kpi('tag', x.name, x.n, x.name === 'عطل' ? 'amber' : 'navy'))}</div>`;
  await recordsView(host, { fixedCenter: String(id), title: c.name, sub: `نطاق الأكواد ${c.code_from} – ${c.code_to}`, before, stats });
}

// ───────── سيارات المركز (مستخدم) ─────────
export async function vehiclesView(host) {
  let page = 1; let q = '';
  host.innerHTML = html`<div class="page-head"><div><h1>سيارات المركز</h1><p class="sub">السيارات المسجلة بأكوادها، ويمكن تسجيل صيانة جديدة لأي منها.</p></div></div>
    <div class="card flush"><div class="filters"><div class="f-search">${ic('search')}<input class="inp" id="vq" placeholder="بحث برقم السيارة أو الكود…"></div></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>رقم السيارة</th><th>الكود</th><th>عدد عمليات الصيانة</th><th>آخر صيانة</th><th></th></tr></thead><tbody id="vb"></tbody></table></div><div id="vp"></div></div>`.s;
  let rows = [];
  async function load() {
    $('#vb', host).innerHTML = skeletonRows(6, 6).s;
    try {
      const r = await api('GET', `/vehicles${qs({ q, page, limit: 20 })}`); rows = r.rows;
      $('#vb', host).innerHTML = rows.length ? rows.map((v, i) => html`<tr><td class="c-serial">${(page - 1) * 20 + i + 1}</td><td><b>${v.number}</b></td><td class="c-num"><span class="codechip">${v.code}</span></td><td class="c-num">${v.records_count}</td><td class="nowrap">${fmtD(v.last_maintenance)}</td>
        <td class="row-actions"><button class="btn outline sm" data-new="${v.id}">${ic('wrench')} صيانة جديدة</button><a class="btn ghost sm" href="#/records?vehicle_id=${v.id}">${ic('table')} السجل</a></td></tr>`).map(String).join('') : `<tr><td colspan="6">${empty('لا توجد سيارات', q ? 'لا نتائج مطابقة.' : 'لم يتم تسجيل أي سيارة بعد.', 'car').s}</td></tr>`;
      $('#vp', host).innerHTML = pager({ page, limit: 20, total: r.total, capped: r.capped }).s;
    } catch (e) { $('#vb', host).innerHTML = `<tr><td colspan="6">${esc(e.message)}</td></tr>`; }
  }
  host.addEventListener('input', debounce((e) => { if (e.target.id === 'vq') { q = e.target.value; page = 1; load(); } }, 300));
  host.addEventListener('click', (e) => { const p = e.target.closest('[data-page]'); if (p) { page = Number(p.dataset.page); load(); } const n = e.target.closest('[data-new]'); if (n) { const v = rows.find((x) => x.id === Number(n.dataset.new)); startMaintenance(v); } });
  load();
}

// ───────── المستخدمون ─────────
const PERM = { 'records.create': 'تسجيل الصيانة', 'records.edit': 'تعديل السجلات', 'records.delete': 'حذف السجلات', 'records.export': 'تصدير Excel' };
const permBoxes = (sel = ['records.create', 'records.edit']) => html`<div class="perm-grid">${Object.entries(PERM).map(([k, l]) => html`<label class="chk"><input type="checkbox" name="perm" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${l}</label>`)}</div>`;
export async function usersView(host) {
  loading(host); let users;
  const draw = async () => {
    try { users = await api('GET', '/users'); } catch (e) { return fail(host, e); }
    host.innerHTML = html`<div class="page-head"><div><h1>إدارة المستخدمين</h1><p class="sub">إضافة المستخدمين وربطهم بالمراكز وتحديد صلاحياتهم.</p></div><div class="head-actions"><button class="btn primary" data-u="add">${ic('plus')} إضافة مستخدم</button></div></div>
      <div class="card flush"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الدور</th><th>المركز / الوحدة</th><th>الصلاحيات</th><th>عدد السجلات</th><th>آخر دخول</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${users.map((u) => html`<tr class="${u.active ? '' : 'is-del'}"><td><b>${u.full_name}</b></td><td dir="ltr" class="ltr">${u.username}</td><td>${badge(u.role === 'super_admin' ? 'مدير نظام' : 'مستخدم مركز', u.role === 'super_admin' ? 'navy' : 'teal')}</td><td class="c-text">${u.center_name || 'كل المراكز'}</td>
        <td class="c-text">${u.role === 'super_admin' ? 'كاملة' : u.permissions.length ? u.permissions.map((p) => PERM[p]).join('، ') : 'قراءة فقط'}</td><td class="c-num">${u.records_count.toLocaleString('en-US')}</td><td class="nowrap">${u.last_login_at ? fmtDT(u.last_login_at) : 'لم يسجل دخولًا'}</td>
        <td>${u.active ? badge('نشط', 'green') : badge('معطّل', 'red')}${u.must_change_password ? badge('كلمة مؤقتة', 'amber') : ''}</td><td class="row-actions"><button class="ib" data-u="edit" data-id="${u.id}" title="تعديل">${ic('edit')}</button><button class="ib" data-u="pw" data-id="${u.id}" title="إعادة تعيين كلمة المرور">${ic('lock')}</button></td></tr>`)}</tbody></table></div></div>`.s;
  };
  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-u]'); if (!b) return; const u = users.find((x) => x.id === Number(b.dataset.id));
    if (b.dataset.u === 'add') userForm(null, draw); else if (b.dataset.u === 'edit') userForm(u, draw); else if (b.dataset.u === 'pw') pwForm(u);
  });
  await draw();
}
function userForm(u, done) {
  const edit = !!u; const centers = S.meta.centers;
  openModal(html`<form id="uf" novalidate><div class="m-head"><h3>${ic('user')} ${edit ? 'تعديل مستخدم' : 'إضافة مستخدم'}</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div><div class="m-body"><div class="grid g2">
    ${field('الاسم الكامل', html`<input class="inp" name="full_name" value="${u?.full_name || ''}" maxlength="100">`, { req: true })}
    ${edit ? field('اسم المستخدم', html`<input class="inp ltr" value="${u.username}" disabled>`) : field('اسم المستخدم (إنجليزي)', html`<input class="inp ltr" name="username" maxlength="32" autocomplete="off" placeholder="مثال: khargah1">`, { req: true })}
    ${!edit ? field('الدور', html`<select class="inp" name="role"><option value="center_user">مستخدم مركز / وحدة</option><option value="super_admin">مدير نظام</option></select>`) : ''}
    ${(!edit || u.role === 'center_user') ? field('المركز / الوحدة', html`<select class="inp" name="center_id">${opts(centers, u?.center_id, 'اختر المركز')}</select>`, { req: true }) : ''}
    ${!edit ? field('كلمة المرور المؤقتة', html`<input class="inp ltr" type="text" name="password" autocomplete="new-password" placeholder="10 أحرف على الأقل" maxlength="200">`, { req: true, hint: 'سيُطلب من المستخدم تغييرها عند أول دخول.', cls: 'span2' }) : ''}</div>
    ${(!edit || u.role === 'center_user') ? html`<section class="fgroup"><h4>${ic('shield')} الصلاحيات</h4>${permBoxes(u?.permissions)}</section>` : ''}
    ${edit ? html`<label class="chk"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> الحساب نشط</label>` : ''}</div>
    <div class="m-foot"><button class="btn primary" type="submit" id="uf-s">${ic('check')} حفظ</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
  const f = $('#uf');
  f.elements.role?.addEventListener('change', () => { const sa = f.elements.role.value === 'super_admin'; f.elements.center_id.closest('.fld').hidden = sa; f.querySelector('.fgroup').hidden = sa; });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = $('#uf-s'); if (b.disabled) return; b.disabled = true;
    const v = readForm(f); const perms = [...f.querySelectorAll('[name=perm]:checked')].map((x) => x.value);
    try {
      if (edit) await api('PUT', `/users/${u.id}`, { full_name: v.full_name, ...(u.role === 'center_user' ? { center_id: Number(v.center_id), permissions: perms } : {}), active: f.elements.active.checked });
      else await api('POST', '/users', { ...v, center_id: v.center_id ? Number(v.center_id) : undefined, permissions: v.role === 'super_admin' ? undefined : perms });
      closeModal(); toast(edit ? 'تم تحديث المستخدم' : 'تمت إضافة المستخدم'); done();
    } catch (er) { showErrors(f, er.data?.errors || {}); toast(er.message, 'err'); b.disabled = false; }
  });
}
function pwForm(u) {
  openModal(html`<form id="pf" novalidate><div class="m-head"><h3>${ic('lock')} إعادة تعيين كلمة المرور</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div><div class="m-body"><p class="m-text">المستخدم: <b>${u.full_name}</b>. ستُنهى جلساته الحالية ويُطلب منه تغيير كلمة المرور عند الدخول.</p>
    ${field('كلمة المرور المؤقتة الجديدة', html`<input class="inp ltr" type="text" name="password" autocomplete="new-password" maxlength="200">`, { req: true })}</div><div class="m-foot"><button class="btn primary" type="submit" id="pf-s">حفظ</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
  const f = $('#pf'); f.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = $('#pf-s'); b.disabled = true;
    try { await api('POST', `/users/${u.id}/reset-password`, { password: f.elements.password.value }); closeModal(); toast('تمت إعادة تعيين كلمة المرور'); } catch (er) { showErrors(f, er.data?.errors || {}); toast(er.message, 'err'); b.disabled = false; } });
}

// ───────── إدارة الأكواد ─────────
export async function codesView(host) {
  const st = { center: String(S.meta.centers[0].id), status: '', q: '' }; let list = [];
  host.innerHTML = html`<div class="page-head"><div><h1>إدارة أكواد السيارات</h1><p class="sub">لكل جهة نطاق أكواد مستقل. لا يُسمح بتكرار الكود ولا بنقله إلا بإجراء إداري موثق.</p></div><div class="head-actions"><button class="btn primary" id="addc">${ic('plus')} إضافة كود</button></div></div>
    <div class="card flush"><div class="filters"><select class="inp f-sel" id="cc">${opts(S.meta.centers, st.center)}</select><select class="inp f-sel" id="cs"><option value="">كل الحالات</option><option value="available">متاح</option><option value="used">مستخدم</option><option value="disabled">معطّل</option></select><div class="f-search">${ic('search')}<input class="inp" id="cq" placeholder="بحث بالكود أو رقم السيارة…"></div></div>
    <div id="csum" class="csum"></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الكود</th><th>الحالة</th><th>السيارة المرتبطة</th><th></th></tr></thead><tbody id="cb"></tbody></table></div></div>`.s;
  async function load() {
    $('#cb', host).innerHTML = skeletonRows(4, 8).s;
    try {
      list = await api('GET', `/codes${qs({ center_id: st.center, status: st.status, q: st.q, limit: 5000 })}`);
      const all = st.status || st.q ? await api('GET', `/codes${qs({ center_id: st.center, limit: 5000 })}`) : list; const c = S.meta.centers.find((x) => String(x.id) === st.center);
      const cnt = (s) => all.filter((x) => x.status === s).length;
      $('#csum', host).innerHTML = html`<span>النطاق الأصلي: <b>${c.code_from} – ${c.code_to}</b></span><span>الإجمالي: <b>${all.length}</b></span><span class="g">متاح: <b>${cnt('available')}</b></span><span class="n">مستخدم: <b>${cnt('used')}</b></span><span class="r">معطّل: <b>${cnt('disabled')}</b></span>`.s;
      $('#cb', host).innerHTML = list.length ? list.map((c2) => html`<tr><td class="c-num"><span class="codechip lg">${c2.code}</span></td><td>${c2.status === 'used' ? badge('مستخدم', 'navy') : c2.status === 'available' ? badge('متاح', 'green') : badge('معطّل', 'red')}</td>
        <td>${c2.vehicle_number ? html`<a class="link" href="#/records?vehicle_id=${c2.vehicle_id}&center_id=${c2.center_id}">${c2.vehicle_number}</a>` : '—'}</td>
        <td class="row-actions">${c2.status !== 'used' ? html`<button class="btn outline sm" data-c="toggle" data-id="${c2.id}">${c2.status === 'disabled' ? 'إعادة تفعيل' : 'تعطيل'}</button><button class="btn ghost sm" data-c="move" data-id="${c2.id}">${ic('swap')} نقل لجهة أخرى</button>` : ''}</td></tr>`).map(String).join('') : `<tr><td colspan="4">${empty('لا أكواد', 'لا توجد أكواد مطابقة.', 'key').s}</td></tr>`;
    } catch (e) { $('#cb', host).innerHTML = `<tr><td colspan="4">${esc(e.message)}</td></tr>`; }
  }
  host.addEventListener('change', (e) => { if (e.target.id === 'cc') st.center = e.target.value; else if (e.target.id === 'cs') st.status = e.target.value; else return; load(); });
  host.addEventListener('input', debounce((e) => { if (e.target.id === 'cq') { st.q = e.target.value; load(); } }, 300));
  host.addEventListener('click', async (e) => {
    if (e.target.closest('#addc')) {
      openModal(html`<form id="cf" novalidate><div class="m-head"><h3>${ic('key')} إضافة كود جديد</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div><div class="m-body"><div class="grid g2">${field('الجهة', html`<select class="inp" name="center_id">${opts(S.meta.centers, st.center)}</select>`, { req: true })}${field('رقم الكود', html`<input class="inp num" name="code" type="number" min="1" inputmode="numeric">`, { req: true })}</div><p class="fhint">يُرفض الكود إذا كان مكررًا أو يقع ضمن نطاق جهة أخرى.</p></div><div class="m-foot"><button class="btn primary" type="submit" id="cf-s">إضافة</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
      const f = $('#cf'); f.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = $('#cf-s'); b.disabled = true; try { await api('POST', '/codes', { center_id: Number(f.elements.center_id.value), code: f.elements.code.value }); closeModal(); toast('تمت إضافة الكود'); st.center = f.elements.center_id.value; $('#cc', host).value = st.center; load(); } catch (er) { toast(er.message, 'err'); b.disabled = false; } });
      return;
    }
    const b = e.target.closest('[data-c]'); if (!b) return; const c = list.find((x) => x.id === Number(b.dataset.id));
    if (b.dataset.c === 'toggle') { try { await api('PATCH', `/codes/${c.id}`, { active: c.status === 'disabled' }); toast(c.status === 'disabled' ? 'تم تفعيل الكود' : 'تم تعطيل الكود'); load(); } catch (er) { toast(er.message, 'err'); } }
    else {
      openModal(html`<form id="mf" novalidate><div class="m-head"><h3>${ic('swap')} نقل الكود ${c.code}</h3><button type="button" class="ib" data-act="modal-close">${ic('x')}</button></div><div class="m-body"><div class="alert warn">${ic('alert')} إجراء إداري موثق في سجل التدقيق. لا يمكن نقل كود مرتبط بسيارة.</div>${field('الجهة المستلمة', html`<select class="inp" name="to">${opts(S.meta.centers.filter((x) => x.id !== c.center_id), '', 'اختر الجهة')}</select>`, { req: true })}${field('سبب النقل', html`<textarea class="inp" name="reason" rows="3" maxlength="300"></textarea>`, { req: true })}</div><div class="m-foot"><button class="btn primary" type="submit" id="mf-s">تأكيد النقل</button><button type="button" class="btn ghost" data-act="modal-close">إلغاء</button></div></form>`.s);
      const f = $('#mf'); f.addEventListener('submit', async (ev) => { ev.preventDefault(); const bb = $('#mf-s'); bb.disabled = true; try { await api('POST', `/codes/${c.id}/transfer`, { to_center_id: Number(f.elements.to.value), reason: f.elements.reason.value }); closeModal(); toast('تم نقل الكود'); load(); } catch (er) { toast(er.message, 'err'); bb.disabled = false; } });
    }
  });
  void confirmBox; await load();
}

// ───────── سجل التدقيق ─────────
const ACT = { create: 'إضافة', update: 'تعديل', delete: 'حذف', restore: 'استعادة', login: 'تسجيل دخول', login_failed: 'محاولة دخول فاشلة', password_change: 'تغيير كلمة المرور', reset_password: 'إعادة تعيين كلمة المرور', export: 'تصدير', disable: 'تعطيل', enable: 'تفعيل', transfer: 'نقل', refresh_reuse_detected: 'إعادة استخدام رمز جلسة' };
const ENT = { record: 'سجل صيانة', vehicle: 'سيارة', code: 'كود', user: 'مستخدم', auth: 'دخول' };
const FLD = { breakdown_date: 'تاريخ العطل', breakdown_type: 'نوع العطل', notes: 'الملاحظات', maintenance_date: 'تاريخ الصيانة', maintenance_type_id: 'نوع الصيانة', tires_qty: 'الكاوتش', batteries_qty: 'البطاريات', spare_parts: 'قطع الغيار', received_from: 'واردة من', filters_qty: 'الفلاتر', oil_qty: 'الزيت', odometer: 'العداد', officer: 'مسؤول الصيانة', driver: 'السائق', tire_size: 'مقاس الكاوتش', number: 'رقم السيارة', code: 'الكود', active: 'نشط', full_name: 'الاسم', center_id: 'المركز', permissions: 'الصلاحيات', reason: 'السبب', username: 'المستخدم', role: 'الدور', vehicle_id: 'السيارة', filters: 'الفلاتر', center: 'الجهة' };
const dv = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const diff = (o, n) => {
  const empt = (v) => v === null || v === undefined || v === '' || v === 0;
  const keys = [...new Set([...Object.keys(o || {}), ...Object.keys(n || {})])].filter((k) => !(!o && empt(n?.[k])));
  const shown = keys.slice(0, 5);
  return html`${shown.map((k) => html`<div class="dif"><b>${FLD[k] || k}</b>${o && k in o ? html`<s>${dv(o[k])}</s>` : ''}${n && k in n ? html`<span>${dv(n[k])}</span>` : ''}</div>`)}${keys.length > 5 ? html`<div class="dif mut">+${keys.length - 5} حقول أخرى</div>` : ''}`;
};
export async function auditView(host) {
  const st = { page: 1 };
  host.innerHTML = html`<div class="page-head"><div><h1>سجل العمليات والتدقيق</h1><p class="sub">سجل دائم لا يمكن تعديله أو حذفه: من فعل ماذا ومتى، مع القيم القديمة والجديدة.</p></div></div>
    <div class="card flush"><form class="filters" id="af"><select class="inp f-sel" name="entity"><option value="">كل الكيانات</option>${Object.entries(ENT).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select><select class="inp f-sel" name="action"><option value="">كل العمليات</option>${Object.entries(ACT).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select>
    <div class="f-date">${dateField('from', '', { placeholder: 'من تاريخ' })}</div><div class="f-date">${dateField('to', '', { placeholder: 'إلى تاريخ' })}</div></form>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>الكيان</th><th>التفاصيل</th><th>IP</th></tr></thead><tbody id="ab"></tbody></table></div><div id="ap"></div></div>`.s;
  async function load() {
    $('#ab', host).innerHTML = skeletonRows(6, 8).s; const f = readForm($('#af', host));
    try {
      const r = await api('GET', `/audit${qs({ ...f, page: st.page, limit: 30 })}`);
      $('#ab', host).innerHTML = r.rows.length ? r.rows.map((a) => html`<tr><td class="nowrap">${fmtDT(a.at)}</td><td>${a.username || '—'}</td><td>${badge(ACT[a.action] || a.action, a.action === 'delete' || a.action === 'login_failed' ? 'red' : a.action === 'create' ? 'green' : 'navy')}</td><td>${ENT[a.entity] || a.entity}${a.entity_id ? html` <span class="mut">#${a.entity_id}</span>` : ''}</td><td class="dcell">${diff(a.old_data, a.new_data)}</td><td dir="ltr" class="ltr mut">${a.ip || ''}</td></tr>`).map(String).join('') : `<tr><td colspan="6">${empty('لا عمليات', 'لا توجد عمليات مطابقة.', 'shield').s}</td></tr>`;
      $('#ap', host).innerHTML = pager({ page: st.page, limit: 30, total: r.total, capped: r.capped }).s;
    } catch (e) { $('#ab', host).innerHTML = `<tr><td colspan="6">${esc(e.message)}</td></tr>`; }
  }
  host.addEventListener('change', (e) => { if (e.target.closest('#af')) { st.page = 1; load(); } });
  host.addEventListener('click', (e) => { const p = e.target.closest('[data-page]'); if (p) { st.page = Number(p.dataset.page); load(); } });
  load(); void fmtN;
}
export { recordsView };
