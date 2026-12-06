import { html, ic, esc, $, api, S, toast, fmtDL, fmtD } from './core.js';
import { field, comboHTML, comboInit } from './ui.js';
import { breakdownFields, maintFields, readForm, showErrors, suggestSpare } from './forms.js';

// مسودة الإدخال تبقى في الذاكرة: الرجوع للخطوة السابقة أو التنقل بين الصفحات لا يفقد البيانات
const blank = () => ({ step: 1, mode: 'new', vehicle_number: '', code_id: '', code_text: '', vehicle_id: '', vehicle_text: '', showUsed: false, v1: {}, v2: {}, rid: null, done: null });
let D = blank();
let codes = [];
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export async function entryView(host) {
  const u = S.user;
  const draw = () => {
    host.innerHTML = html`<div class="welcome"><div><span class="eyebrow">أهلًا بك</span><h1>${u.center_name}</h1><p class="sub">سجّل سيارة أو معدة جديدة، أو أضف عملية صيانة لسيارة مسجلة.</p></div>
      ${D.done ? '' : html`<ol class="steps"><li class="${D.step === 1 ? 'on' : 'done'}"><i>${D.step === 1 ? 1 : ic('check')}</i><span>بيانات السيارة والعطل</span></li><li class="${D.step === 2 ? 'on' : ''}"><i>2</i><span>بيانات الصيانة</span></li></ol>`}</div>
      <div id="step"></div>`.s;
    (D.done ? stepDone : D.step === 1 ? step1 : step2)();
  };

  // ─── الخطوة 1 ───
  async function step1() {
    const box = $('#step', host); const e = D.err || {}; D.err = null;
    if (!codes.length) { try { codes = await api('GET', '/codes'); } catch (er) { toast(er.message, 'err'); } }
    const avail = codes.filter((c) => c.status === 'available').length;
    box.innerHTML = html`<form class="card form-card" id="f1" novalidate>
      <div class="seg" role="tablist"><button type="button" class="${D.mode === 'new' ? 'on' : ''}" data-m="new">${ic('plus')} سيارة جديدة</button><button type="button" class="${D.mode === 'existing' ? 'on' : ''}" data-m="existing">${ic('car')} سيارة مسجلة (صيانة جديدة)</button></div>
      <section class="fgroup"><h4>${ic('car')} بيانات السيارة</h4>
      ${D.mode === 'new' ? html`<div class="grid g3">
        ${field('رقم السيارة', html`<input class="inp" name="vehicle_number" value="${D.vehicle_number}" maxlength="40" placeholder="مثال: ق ا ن 1234" autocomplete="off">`, { req: true, err: e.vehicle_number })}
        ${field('الكود', comboHTML('code', { name: 'code_id', ph: 'ابحث أو اختر الكود…', value: D.code_id, text: D.code_text }), { req: true, err: e.code_id, hint: `المتاح للتسجيل: ${avail} كود من ${codes.length}` })}
        <div class="fld fld-chk"><label class="chk"><input type="checkbox" id="showUsed" ${D.showUsed ? 'checked' : ''}> إظهار الأكواد المستخدمة</label></div></div>`
        : html`<div class="grid g3">${field('السيارة المسجلة', comboHTML('veh', { name: 'vehicle_id', ph: 'ابحث برقم السيارة أو الكود…', value: D.vehicle_id, text: D.vehicle_text }), { req: true, err: e.vehicle_id, cls: 'span2' })}</div>`}
      </section>
      <section class="fgroup"><h4>${ic('alert')} بيانات العطل</h4><div class="grid g3">${breakdownFields(D.v1, e)}</div></section>
      <div class="form-foot"><button type="submit" class="btn primary lg">الانتقال إلى إدخال بيانات الصيانة ${ic('arrow')}</button></div></form>`.s;
    const f = $('#f1', host);
    if (D.mode === 'new') {
      comboInit(f, 'code', {
        source: async (q) => codes.filter((c) => (D.showUsed || c.status === 'available') && (!q || String(c.code).startsWith(q.replace(/\D/g, '') || '\u0000'))).slice(0, 120)
          .map((c) => ({ id: c.id, label: String(c.code), text: String(c.code), disabled: c.status !== 'available', status: c.status, sub: c.vehicle_number })),
        render: (it) => `<span class="cn">${esc(it.label)}</span>${it.status === 'used' ? `<span class="cs used">مستخدم — ${esc(it.sub || '')}</span>` : it.status === 'disabled' ? '<span class="cs off">معطّل</span>' : '<span class="cs free">متاح</span>'}`,
        empty: D.showUsed ? 'لا أكواد مطابقة' : 'لا أكواد متاحة مطابقة — فعّل «إظهار الأكواد المستخدمة» للاطلاع على الباقي',
        onPick: (it) => { D.code_id = it ? it.id : ''; D.code_text = it ? it.text : ''; },
      });
      $('#showUsed', f).addEventListener('change', (ev) => { D.showUsed = ev.target.checked; });
    } else {
      comboInit(f, 'veh', {
        source: async (q) => (await api('GET', `/vehicles?limit=8&q=${encodeURIComponent(q)}`)).rows.map((v) => ({ id: v.id, label: v.number, text: `${v.number} — كود ${v.code}`, sub: `كود ${v.code} · ${v.records_count} عملية صيانة${v.last_maintenance ? ' · آخرها ' + fmtD(v.last_maintenance) : ''}` })),
        render: (it) => `<span class="cn">${esc(it.label)}</span><span class="cs">${esc(it.sub)}</span>`, empty: 'لا توجد سيارة مطابقة',
        onPick: (it) => { D.vehicle_id = it ? it.id : ''; D.vehicle_text = it ? it.text : ''; },
      });
    }
    f.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { keep(f); D.mode = b.dataset.m; step1(); }));
    f.addEventListener('submit', (ev) => {
      ev.preventDefault(); keep(f); const er = {};
      if (D.mode === 'new') { if (!D.vehicle_number.trim()) er.vehicle_number = 'رقم السيارة مطلوب'; if (!D.code_id) er.code_id = 'اختر كود السيارة من القائمة'; } else if (!D.vehicle_id) er.vehicle_id = 'اختر السيارة المسجلة';
      if (!D.v1.breakdown_date) er.breakdown_date = 'تاريخ العطل مطلوب'; if (!D.v1.breakdown_type?.trim()) er.breakdown_type = 'نوع العطل مطلوب';
      if (Object.keys(er).length) { showErrors(f, er); return; }
      const b = $('button[type=submit]', f); b.disabled = true;
      const body = { ...D.v1, ...(D.mode === 'new' ? { vehicle_number: D.vehicle_number, code_id: D.code_id } : { vehicle_id: D.vehicle_id }) };
      api('POST', '/breakdowns', body).then((r) => { D = blank(); codes = []; location.hash = `#/case/${r.id}`; })
        .catch((er) => { b.disabled = false; if (er.data?.errors) showErrors(f, er.data.errors); else toast(er.message, 'err'); });
    });
  }
  function keep(f) { const v = readForm(f); D.vehicle_number = v.vehicle_number ?? D.vehicle_number; D.v1 = { breakdown_date: v.breakdown_date, breakdown_type: v.breakdown_type, notes: v.notes }; }

  // ─── الخطوة 2 ───
  function step2() {
    const box = $('#step', host); const e = D.err || {}; D.err = null;
    const label = D.mode === 'new' ? `${D.vehicle_number} — كود ${D.code_text}` : D.vehicle_text;
    box.innerHTML = html`<form class="card form-card" id="f2" novalidate>
      <div class="recap">${ic('car')}<div><b>${label}</b><span>عطل: ${D.v1.breakdown_type} · بتاريخ ${fmtDL(D.v1.breakdown_date)}</span></div><button type="button" class="btn ghost sm" id="back">${ic('edit')} تعديل</button></div>
      ${maintFields(D.v2, e)}
      <div class="form-foot"><button type="submit" class="btn primary lg" id="save">${ic('check')} حفظ بيانات الصيانة</button><button type="button" class="btn ghost" id="back2">${ic('chevR')} رجوع للخطوة السابقة</button></div></form>`.s;
    const f = $('#f2', host); suggestSpare(f, api);
    const back = () => { D.v2 = readForm(f); D.step = 1; draw(); window.scrollTo({ top: 0 }); };
    $('#back', host).onclick = back; $('#back2', host).onclick = back;
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const b = $('#save', host); if (b.disabled) return; D.v2 = readForm(f);
      const er = {}; if (!D.v2.maintenance_date) er.maintenance_date = 'تاريخ الصيانة مطلوب'; if (!D.v2.maintenance_type_id) er.maintenance_type_id = 'نوع الصيانة مطلوب';
      if (Object.keys(er).length) { showErrors(f, er); return; }
      b.disabled = true; b.classList.add('loading');
      const body = { ...D.v1, ...D.v2, request_id: D.rid, ...(D.mode === 'new' ? { vehicle_number: D.vehicle_number, code_id: D.code_id } : { vehicle_id: D.vehicle_id }) };
      try {
        const r = await api('POST', '/records', body);
        codes = []; D.done = r; draw(); toast('تم حفظ بيانات الصيانة بنجاح');
      } catch (er2) {
        b.disabled = false; b.classList.remove('loading'); const errs = er2.data?.errors || {};
        if (errs.vehicle_number || errs.code_id || errs.vehicle_id || errs.breakdown_date || errs.breakdown_type) { D.err = errs; D.step = 1; codes = []; if (errs.code_id) { D.code_id = ''; D.code_text = ''; } draw(); }
        else showErrors(f, errs);
        toast(er2.message, 'err');
      }
    });
  }

  // ─── نجاح الحفظ ───
  function stepDone() {
    const r = D.done;
    $('#step', host).innerHTML = html`<div class="card success-card"><div class="ok-ico">${ic('check')}</div><h2>تم تسجيل عملية الصيانة</h2>
      <p class="sub">${r.vehicle_number} — كود ${r.code} · ${r.maintenance_type} · ${fmtDL(r.maintenance_date)}</p>
      <div class="actions"><button class="btn primary lg" id="again">${ic('wrench')} تسجيل صيانة جديدة لنفس السيارة</button><button class="btn outline lg" id="newcar">${ic('plus')} تسجيل سيارة جديدة</button><a class="btn ghost lg" href="#/records?vehicle_id=${r.vehicle_id}">${ic('table')} عرض سجلات السيارة</a></div></div>`.s;
    $('#again', host).onclick = () => { D = { ...blank(), mode: 'existing', vehicle_id: r.vehicle_id, vehicle_text: `${r.vehicle_number} — كود ${r.code}` }; draw(); };
    $('#newcar', host).onclick = () => { D = blank(); draw(); };
  }
  draw();
}

// بدء تسجيل صيانة جديدة لسيارة محددة (من صفحة السيارات)
export function startMaintenance(v) { D = { ...blank(), mode: 'existing', vehicle_id: v.id, vehicle_text: `${v.number} — كود ${v.code}` }; location.hash = '#/entry'; }
