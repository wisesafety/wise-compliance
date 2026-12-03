/* Wise Compliance Manager – front end */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const S = { meta: null, user: null, companies: [], charts: [] };
const IC_ACT = '<svg class="ic"><use href="#i-activity"/></svg>';
const CLIENT = () => S.user && S.user.role === 'client';
const ADMIN = () => S.user && S.user.role === 'admin';
function genPw() { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'; let s = ''; const a = crypto.getRandomValues(new Uint32Array(10)); for (const n of a) s += c[n % c.length]; return s; }
function fmtStamp(t) { if (!t) return ''; const d = new Date(String(t).replace(' ', 'T') + (String(t).includes('Z') ? '' : 'Z')); return d.toLocaleString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
function activityTable(list, showCompany) {
  if (!list.length) return '<div class="empty">No activity yet.</div>';
  return `<div class="tw"><table class="t"><tr><th>When</th>${showCompany ? '<th>Company</th>' : ''}<th>Who</th><th>What</th></tr>
    ${list.map(a => `<tr><td style="white-space:nowrap">${fmtStamp(a.created_at)}</td>${showCompany ? `<td>${a.company_id ? `<a href="#/company/${a.company_id}">${esc(a.company_name || '')}</a>` : ''}</td>` : ''}
    <td>${esc(a.user_name || '')}<br><span class="muted" style="font-size:11px">${a.role === 'client' ? 'Client' : 'Wise staff'}</span></td><td><b>${esc(a.action)}</b><br><span style="font-size:12.5px">${esc(a.details || '')}</span></td></tr>`).join('')}</table></div>`;
}

async function api(url, opts = {}) {
  const o = { ...opts, headers: { ...(opts.headers || {}) } };
  if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
  const r = await fetch(url, o);
  if (r.status === 401 && !url.endsWith('/login')) { showLogin(); throw new Error('Please sign in'); }
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data && data.error) || data || r.statusText);
  return data;
}
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(t._h); t._h = setTimeout(() => t.className = 'toast', err ? 5000 : 2800);
}
const fail = e => toast(e.message || String(e), true);
function fmtDate(iso) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); if (!m) return esc(iso);
  return new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
function badge(code) {
  if (!code) return '<span class="muted">—</span>';
  const st = S.meta.statuses[code];
  return `<span class="badge ${code}" style="background:${st.color}">${esc(st.label.replace(/ \(.*/, ''))}</span>`;
}
function daysTxt(d) {
  if (d.days_left == null) return '<span class="muted">—</span>';
  if (d.days_left < 0) return `<b style="color:var(--red)">${-d.days_left} d overdue</b>`;
  if (d.days_left === 0) return '<b style="color:var(--dorange)">Today</b>';
  return d.days_left + ' d';
}
function qs(obj) { const p = new URLSearchParams(); for (const [k, v] of Object.entries(obj)) if (v !== '' && v != null) p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; }
function opts(list, sel, blank) {
  return (blank != null ? `<option value="">${esc(blank)}</option>` : '') +
    list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('');
}

/* ---------- modal ---------- */
function openModal(title, html, wide) {
  $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html;
  $('.modal-box').style.width = wide === false ? 'min(520px,100%)' : '';
  $('#modal').classList.remove('hidden'); return $('#modalBody');
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

/* ---------- reference data ---------- */
const COUNTRIES = ['Canada', 'United States', 'Both'];
const PROV = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT', 'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC'];
const MODULES = [['authority', 'Company Authority & Documents'], ['driver', 'Driver Documents'], ['truck', 'Truck Documents'], ['trailer', 'Trailer Documents'], ['permit', 'Permits & Tax']];
const DATE_TYPES = [['fixed', 'Fixed Expiry Date'], ['review', 'Next Review Date'], ['filing', 'Renewal / Filing Due Date'], ['none', 'No Expiry Date']];
const DUE_LABEL = { fixed: 'Expiry Date', review: 'Next Review Date', filing: 'Renewal / Filing Due Date', none: 'No Expiry' };
const REMINDER_DAYS = [90, 60, 30, 15, 7, 3, 1];
// Suggested types per module; [name, suggested date type, country, issuing authority]
const CATALOG = {
  authority: {
    'United States': [['USDOT', 'none', 'United States', 'FMCSA'], ['MCS-150 Biennial Update', 'filing', 'United States', 'FMCSA'], ['MC Operating Authority', 'none', 'United States', 'FMCSA'],
      ['FMCSA Insurance Filing', 'fixed', 'United States', 'FMCSA'], ['BOC-3', 'none', 'United States', 'FMCSA'], ['UCR', 'filing', 'United States', 'UCR Plan'],
      ['EIN Documentation', 'none', 'United States', 'IRS'], ['Drug & Alcohol Consortium', 'fixed', 'United States', ''], ['FMCSA Clearinghouse Compliance Review', 'review', 'United States', 'FMCSA']],
    'Canada': [['CVOR', 'fixed', 'Canada', 'MTO Ontario'], ['IRP', 'fixed', 'Canada', ''], ['IFTA', 'fixed', 'Canada', ''], ['CBSA Carrier Code', 'review', 'Canada', 'CBSA'],
      ['CARM', 'review', 'Canada', 'CBSA'], ['Bonded Carrier Status', 'fixed', 'Canada', 'CBSA'], ['SCAC', 'filing', 'Both', 'NMFTA'], ['Provincial Registration', 'fixed', 'Canada', ''],
      ['Workers Compensation', 'fixed', 'Canada', 'WSIB / WCB']],
    'Insurance & Other': [['Cargo Insurance', 'fixed', 'Both', ''], ['General Liability Insurance', 'fixed', 'Both', ''], ['Commercial Auto Insurance', 'fixed', 'Both', ''], ['Other Company Document', 'fixed', 'Both', '']]
  },
  driver: { 'Driver Documents': ['Driver Licence', 'Medical Certificate', 'Driver Abstract', 'Passport', 'Work Permit', 'TDG Certificate', 'Training Certificate', 'ELDT Record', 'Drug & Alcohol Testing Record', 'Clearinghouse Annual Query', 'Other Driver Document'].map(n => [n, n === 'Clearinghouse Annual Query' ? 'filing' : 'fixed', '', '']) },
  truck: { 'Truck Documents': ['IRP Cab Card', 'Vehicle Registration', 'Annual Safety Inspection', 'Preventive Maintenance', 'Insurance', 'Permit Document', 'Other Inspection Document'].map(n => [n, n === 'Preventive Maintenance' ? 'review' : 'fixed', '', '']) },
  trailer: { 'Trailer Documents': ['Annual Inspection', 'Registration', 'Insurance', 'Preventive Maintenance', 'Other Document'].map(n => [n, n === 'Preventive Maintenance' ? 'review' : 'fixed', '', '']) },
  permit: {
    'IFTA': [['IFTA Licence', 'fixed', 'Both', ''], ['IFTA Decals', 'fixed', 'Both', ''], ['IFTA Quarterly Filing', 'filing', 'Both', '']],
    'US Permits': [['UCR', 'filing', 'United States', 'UCR Plan'], ['KYU', 'fixed', 'United States', 'Kentucky Transportation Cabinet'], ['New Mexico Weight Distance', 'fixed', 'United States', 'NM Taxation & Revenue'],
      ['Oregon Weight Mile', 'filing', 'United States', 'Oregon DOT'], ['New York HUT / OSCAR', 'fixed', 'United States', 'NY Dept. of Taxation'], ['Oversize / Overweight Permit', 'fixed', 'United States', ''], ['Other State Permit', 'fixed', 'United States', '']],
    'Canada Permits': [['IRP', 'fixed', 'Canada', ''], ['IFTA', 'fixed', 'Canada', ''], ['Provincial Permit', 'fixed', 'Canada', ''], ['Other Applicable Registration', 'fixed', 'Canada', '']]
  }
};
function catalogLookup(module, type) {
  for (const [cat, list] of Object.entries(CATALOG[module] || {})) { const f = list.find(x => x[0] === type); if (f) return { cat, dt: f[1], country: f[2], auth: f[3] }; }
  return null;
}

/* ---------- generic forms ---------- */
function fieldHtml(f, v = {}) {
  if (f.t === 'h') return `<h4>${esc(f.l)}</h4>`;
  const val = v[f.k] ?? f.d ?? '';
  const req = f.req ? 'required' : '';
  const cls = f.full ? 'full' : '';
  let input;
  switch (f.t) {
    case 'select': input = `<select name="${f.k}" ${req}>${opts(f.o, val, f.blank ?? '— Select —')}</select>`; break;
    case 'textarea': input = `<textarea name="${f.k}">${esc(val)}</textarea>`; break;
    case 'check': return `<label class="inline ${cls}"><input type="checkbox" name="${f.k}" ${+val ? 'checked' : ''}> ${esc(f.l)}</label>`;
    case 'company': input = `<select name="${f.k}" ${req}>${opts(S.companies.map(c => [c.id, c.legal_name + (c.active ? '' : ' (inactive)')]), val, '— Select company —')}</select>`; break;
    case 'prov': input = `<input name="${f.k}" value="${esc(val)}" list="provList" placeholder="e.g. ON, TX">`; break;
    default: input = `<input type="${f.t || 'text'}" name="${f.k}" value="${esc(val)}" ${req} ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}>`;
  }
  return `<label class="${cls}">${esc(f.l)}${f.req ? ' *' : ''}${input}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</label>`;
}
const provList = `<datalist id="provList">${PROV.map(p => `<option value="${p}">`).join('')}</datalist>`;
function readForm(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'file') continue;
    if (el.type === 'checkbox') { if (!el.dataset.group) o[el.name] = el.checked ? 1 : 0; continue; }
    o[el.name] = el.value.trim();
  }
  return o;
}
function formModal(title, fields, values, onSave) {
  const body = openModal(title, `<form class="form">${fields.map(f => fieldHtml(f, values)).join('')}${provList}
    <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`);
  const form = $('form', body);
  form.onsubmit = async e => {
    e.preventDefault(); const btn = $('.btn.primary', form); btn.disabled = true;
    try { await onSave(readForm(form)); closeModal(); } catch (err) { fail(err); } finally { btn.disabled = false; }
  };
  return form;
}

/* ---------- field definitions ---------- */
const COMPANY_FIELDS = [
  { t: 'h', l: 'Company' },
  { k: 'legal_name', l: 'Legal Company Name', req: 1 }, { k: 'dba_name', l: 'DBA Name' },
  { k: 'address', l: 'Business Address', full: 1 }, { k: 'city', l: 'City' }, { k: 'province', l: 'Province / State', t: 'prov' },
  { k: 'postal', l: 'Postal / ZIP Code' }, { k: 'country', l: 'Country', t: 'select', o: COUNTRIES },
  { t: 'h', l: 'Registration numbers' },
  { k: 'usdot', l: 'USDOT Number' }, { k: 'mc', l: 'MC Number' }, { k: 'cvor', l: 'CVOR Number' }, { k: 'cra_bn', l: 'CRA Business Number' },
  { k: 'ein', l: 'EIN' }, { k: 'scac', l: 'SCAC' }, { k: 'irp_account', l: 'IRP Account Number' }, { k: 'ifta_account', l: 'IFTA Account Number' },
  { k: 'cbsa_code', l: 'CBSA Carrier Code' }, { k: 'carm_info', l: 'CARM Account Information' },
  { k: 'insurance_provider', l: 'Insurance Provider' }, { k: 'insurance_policy', l: 'Insurance Policy Number' },
  { t: 'h', l: 'Contact & email reminders' },
  { k: 'contact_person', l: 'Contact Person' }, { k: 'phone', l: 'Phone Number', t: 'tel' },
  { k: 'email', l: 'Email', t: 'email', hint: 'Client reminders are sent to this address' },
  { k: 'notify_emails', l: 'Extra reminder emails', hint: 'Optional – separate several with commas', ph: 'safety@client.com, owner@client.com' },
  { k: 'reminders_enabled', l: 'Send expiry reminder emails to this client', t: 'check', d: 1, full: 1 },
  { k: 'notes', l: 'Notes', t: 'textarea', full: 1 }
];
const ASSETS = {
  drivers: {
    title: 'Drivers', one: 'Driver', ent: 'driver', name: r => r.full_name,
    cols: [['code', 'Driver ID'], ['full_name', 'Driver Name'], ['company_name', 'Company'], ['licence_number', 'Licence #'], ['licence_jurisdiction', 'Prov/State'], ['licence_class', 'Class'], ['employment_status', 'Employment']],
    fields: [{ k: 'company_id', l: 'Company', t: 'company', req: 1 }, { k: 'full_name', l: 'Driver Full Name', req: 1 }, { k: 'dob', l: 'Date of Birth', t: 'date' },
      { k: 'phone', l: 'Phone Number', t: 'tel' }, { k: 'email', l: 'Email', t: 'email' }, { k: 'address', l: 'Address', full: 1 },
      { k: 'licence_number', l: 'Licence Number' }, { k: 'licence_jurisdiction', l: 'Licence Province / State', t: 'prov' }, { k: 'licence_class', l: 'Licence Class', ph: 'AZ, Class A…' },
      { k: 'hire_date', l: 'Hire Date', t: 'date' }, { k: 'employment_status', l: 'Employment Status', t: 'select', o: ['Active', 'On Leave', 'Terminated', 'Applicant'], d: 'Active' },
      { k: 'notes', l: 'Notes', t: 'textarea', full: 1 }]
  },
  trucks: {
    title: 'Trucks', one: 'Truck', ent: 'truck', name: r => 'Truck ' + r.unit_number,
    cols: [['unit_number', 'Unit #'], ['company_name', 'Company'], ['vin', 'VIN'], ['year', 'Year'], ['make', 'Make'], ['model', 'Model'], ['plate', 'Plate'], ['jurisdiction', 'Prov/State']],
    fields: [{ k: 'company_id', l: 'Company', t: 'company', req: 1 }, { k: 'unit_number', l: 'Unit Number', req: 1 }, { k: 'vin', l: 'VIN' }, { k: 'year', l: 'Year' },
      { k: 'make', l: 'Make' }, { k: 'model', l: 'Model' }, { k: 'plate', l: 'Plate Number' }, { k: 'jurisdiction', l: 'Province / State', t: 'prov' },
      { k: 'registration_jurisdiction', l: 'Registration Jurisdiction' }, { k: 'irp_account', l: 'IRP Account' },
      { k: 'vehicle_type', l: 'Vehicle Type', t: 'select', o: ['Tractor', 'Straight Truck', 'Day Cab', 'Sleeper', 'Pickup / Hotshot', 'Other'] },
      { k: 'ownership', l: 'Ownership', t: 'select', o: ['Owned', 'Leased', 'Owner-Operator', 'Financed', 'Rented'] },
      { k: 'insurance_info', l: 'Insurance Information', full: 1 }, { k: 'status', l: 'Status', t: 'select', o: ['Active', 'Out of Service', 'Sold'], d: 'Active' },
      { k: 'notes', l: 'Notes', t: 'textarea', full: 1 }]
  },
  trailers: {
    title: 'Trailers', one: 'Trailer', ent: 'trailer', name: r => 'Trailer ' + r.unit_number,
    cols: [['unit_number', 'Trailer Unit #'], ['company_name', 'Company'], ['vin', 'VIN'], ['year', 'Year'], ['make', 'Make'], ['plate', 'Plate'], ['jurisdiction', 'Prov/State'], ['assigned_truck', 'Assigned Truck']],
    fields: [{ k: 'company_id', l: 'Company', t: 'company', req: 1 }, { k: 'unit_number', l: 'Trailer Unit Number', req: 1 }, { k: 'vin', l: 'VIN' }, { k: 'year', l: 'Year' },
      { k: 'make', l: 'Make' }, { k: 'plate', l: 'Plate Number' }, { k: 'jurisdiction', l: 'Registration Province / State', t: 'prov' },
      { k: 'ownership', l: 'Ownership', t: 'select', o: ['Owned', 'Leased', 'Rented', 'Interchange'] },
      { k: 'assigned_truck_id', l: 'Assigned Truck', t: 'select', o: [] },
      { k: 'status', l: 'Status', t: 'select', o: ['Active', 'Out of Service', 'Sold'], d: 'Active' },
      { k: 'notes', l: 'Notes', t: 'textarea', full: 1 }]
  }
};

async function loadCompanies() { S.companies = await api('/api/companies'); return S.companies; }

/* ---------- document table & actions ---------- */
let DOCS = new Map();
function docTable(docs, o = {}) {
  docs.forEach(d => DOCS.set(d.id, d));
  if (!docs.length) return `<div class="empty">No records found.${o.addBtn ? '' : ''}</div>`;
  return `<div class="tw"><table class="t"><thead><tr><th>Status</th>${o.noCompany ? '' : '<th>Company</th>'}${o.noEntity ? '' : '<th>Belongs to</th>'}
    <th>Document</th><th>Number</th><th>Jurisdiction</th><th>Date</th><th>Days</th>${o.ifta ? '<th>Filing</th>' : ''}<th>File</th><th></th></tr></thead><tbody>
    ${docs.map(d => `<tr>
      <td>${badge(d.status)}${d.status === 'PENDING_RENEWAL' && d.time_status !== 'VALID' ? '<br>' + badge(d.time_status) : ''}</td>
      ${o.noCompany ? '' : `<td><a href="#/company/${d.company_id}">${esc(d.company_name)}</a></td>`}
      ${o.noEntity ? '' : `<td>${d.entity_type === 'company' ? '<span class="muted">Company</span>' : `<a href="#/${d.entity_type}s/${d.entity_id}">${esc(d.entity_name)}</a>`}</td>`}
      <td><b>${esc(d.doc_type)}</b><br><span class="muted" style="font-size:12px">${esc(d.category || '')}${d.ifta_quarter ? ' · ' + esc(d.ifta_quarter + ' ' + (d.ifta_year || '')) : ''}</span></td>
      <td>${esc(d.doc_number || '')}</td>
      <td>${esc([d.jurisdiction, d.country].filter(Boolean).join(' · '))}</td>
      <td>${d.date_type === 'none' ? '<span class="muted">No expiry</span>' : `${fmtDate(d.due_date)}<br><span class="muted" style="font-size:11px">${DUE_LABEL[d.date_type]}</span>`}</td>
      <td>${daysTxt(d)}</td>
      ${o.ifta ? `<td style="font-size:12px">${esc(d.filing_status || '')}${d.payment_status ? '<br>' + esc(d.payment_status) : ''}</td>` : ''}
      <td>${d.file_path ? `<a href="/api/files/${encodeURIComponent(d.file_path)}" target="_blank" title="${esc(d.file_name)}"><svg class="ic"><use href="#i-file"/></svg> View</a>` : '<span class="muted">—</span>'}</td>
      <td><div class="actions">
        <button class="btn sm" data-act="edit-doc" data-id="${d.id}">Edit</button>
        ${d.workflow !== 'not_applicable' ? `<button class="btn sm" data-act="renew-doc" data-id="${d.id}">Renew</button>` : ''}
        <button class="btn sm" data-act="pending-doc" data-id="${d.id}">${d.workflow === 'pending_renewal' ? 'Clear pending' : 'Pending'}</button>
        <button class="btn sm" data-act="history-doc" data-id="${d.id}">History</button>
        ${CLIENT() ? '' : `<button class="btn sm danger" data-act="del-doc" data-id="${d.id}">✕</button>`}
      </div></td></tr>`).join('')}</tbody></table></div>`;
}

view.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (b) {
    e.stopPropagation();
    const id = +b.dataset.id, d = DOCS.get(id);
    try {
      switch (b.dataset.act) {
        case 'edit-doc': return docForm(d);
        case 'add-doc': return docForm(null, JSON.parse(b.dataset.preset || '{}'));
        case 'renew-doc': return renewForm(d);
        case 'pending-doc': return pendingForm(d);
        case 'history-doc': return historyModal(d);
        case 'del-doc':
          if (!confirm(`Delete "${d.doc_type}" for ${d.entity_name}? This also deletes its renewal history.`)) return;
          await api('/api/documents/' + id, { method: 'DELETE' }); toast('Deleted'); return route();
      }
    } catch (err) { fail(err); }
    return;
  }
  const row = e.target.closest('tr[data-href]');
  if (row && !e.target.closest('a,button')) location.hash = row.dataset.href;
});

async function docForm(doc, preset = {}) {
  if (!S.companies.length) await loadCompanies();
  const d = doc ? { ...doc } : { module: 'authority', date_type: 'fixed', reminder_days: REMINDER_DAYS.join(','), notify_client: 1, workflow: 'active', ...preset };
  if (CLIENT()) d.company_id = S.user.company_id;
  const rem = String(d.reminder_days ?? '').split(',').map(Number);
  const typeOptions = m => Object.entries(CATALOG[m] || {}).map(([cat, l]) => `<optgroup label="${esc(cat)}">${l.map(x => `<option value="${esc(x[0])}">`).join('')}</optgroup>`).join('');
  const body = openModal(doc ? 'Edit document' : 'Add document', `<form class="form" id="docF">
    <label>Module *<select name="module" ${doc ? 'disabled' : ''}>${opts(MODULES, d.module)}</select></label>
    <label>Company *<select name="company_id" required>${opts(S.companies.filter(c => c.active || c.id === d.company_id).map(c => [c.id, c.legal_name]), d.company_id, '— Select company —')}</select></label>
    <label id="entWrap">Belongs to *<select name="entity_id"></select></label>
    <label>Document Type *<input name="doc_type" list="typeList" value="${esc(d.doc_type || '')}" required placeholder="Choose or type a custom type"><datalist id="typeList"></datalist><span class="hint">Pick from the list or type your own (custom permits allowed)</span></label>
    <label>Category<input name="category" list="catList" value="${esc(d.category || '')}"><datalist id="catList"></datalist></label>
    <label>Document Number<input name="doc_number" value="${esc(d.doc_number || '')}"></label>
    <label>Issuing Authority<input name="issuing_authority" value="${esc(d.issuing_authority || '')}"></label>
    <label>Country<select name="country">${opts(COUNTRIES, d.country, '—')}</select></label>
    <label>Jurisdiction (Province / State)<input name="jurisdiction" value="${esc(d.jurisdiction || '')}" list="provList"></label>
    <h4>Dates</h4>
    <label>Date type *<select name="date_type">${opts(DATE_TYPES, d.date_type)}</select><span class="hint">Never guessed – registrations without an expiry should use "No Expiry Date"</span></label>
    <label>Issue Date<input type="date" name="issue_date" value="${esc(d.issue_date || '')}"></label>
    <label id="dueWrap"><span><span id="dueLbl">Expiry Date</span> *</span><input type="date" name="due_date" value="${esc(d.due_date || '')}"></label>
    <label>Status<select name="workflow">${opts([['active', 'Active (status calculated from date)'], ['pending_renewal', 'Pending Renewal'], ['not_applicable', 'Not Applicable']], d.workflow)}</select></label>
    <div class="full ${CLIENT() ? 'hidden' : ''}"><b style="font-size:13px">Email reminders (days before)</b><div class="checks" style="margin-top:6px">
      ${REMINDER_DAYS.map(n => `<label><input type="checkbox" data-group="rem" value="${n}" ${rem.includes(n) ? 'checked' : ''}> ${n} day${n > 1 ? 's' : ''}</label>`).join('')}
      <label>Custom: <input id="remCustom" style="width:90px" placeholder="e.g. 120,45" value="${esc(rem.filter(n => n && !REMINDER_DAYS.includes(n)).join(','))}"></label>
    </div><label class="inline" style="margin-top:8px"><input type="checkbox" name="notify_client" ${+d.notify_client ? 'checked' : ''}> Also email the client company about this document</label>
    <span class="hint">Uncheck every box to switch off reminders for this document. Expired items are re-sent on the schedule set in Email Reminders.</span></div>
    <div class="full hidden" id="iftaBox"><div class="form" style="padding:0">
      <h4>IFTA quarterly filing</h4>
      <label>Year<input name="ifta_year" value="${esc(d.ifta_year || new Date().getFullYear())}"></label>
      <label>Quarter<select name="ifta_quarter">${opts(['Q1', 'Q2', 'Q3', 'Q4'], d.ifta_quarter, '—')}</select></label>
      <label>Filing Status<select name="filing_status">${opts(['Not Filed', 'Filed', 'Amended', 'Late'], d.filing_status, '—')}</select></label>
      <label>Filing Submission Date<input type="date" name="submission_date" value="${esc(d.submission_date || '')}"></label>
      <label>Confirmation Number<input name="confirmation_number" value="${esc(d.confirmation_number || '')}"></label>
      <label>Payment Status<select name="payment_status">${opts(['Unpaid', 'Paid', 'No Tax Due', 'Refund Due'], d.payment_status, '—')}</select></label>
    </div></div>
    <h4>${CLIENT() ? 'File' : 'Responsibility & file'}</h4>
    <label class="${CLIENT() ? 'hidden' : ''}">Responsible Person<input name="responsible_person" value="${esc(d.responsible_person || '')}"></label>
    <label class="${CLIENT() ? 'hidden' : ''}">Responsible Person Email<input type="email" name="responsible_email" value="${esc(d.responsible_email || '')}"><span class="hint">CC'd on the client reminder</span></label>
    <label class="full">Upload document (PDF, JPG, JPEG, PNG)<input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png">
      ${d.file_path ? `<span class="hint">Current: <a href="/api/files/${encodeURIComponent(d.file_path)}" target="_blank">${esc(d.file_name)}</a> · <label class="inline" style="display:inline-flex"><input type="checkbox" name="remove_file"> remove</label></span>` : ''}</label>
    <label class="full">Renewal Notes<textarea name="notes">${esc(d.notes || '')}</textarea></label>
    ${provList}
    <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save document</button></div></form>`);
  const f = $('#docF', body);
  const sync = async (loadEnt) => {
    const m = f.module.value;
    $('#typeList').innerHTML = typeOptions(m);
    $('#catList').innerHTML = Object.keys(CATALOG[m] || {}).map(c => `<option value="${esc(c)}">`).join('');
    const ent = { driver: 'drivers', truck: 'trucks', trailer: 'trailers' }[m];
    $('#entWrap').classList.toggle('hidden', !ent);
    if (ent && loadEnt) {
      const cid = f.company_id.value;
      const list = cid ? await api(`/api/${ent}?company_id=${cid}`) : [];
      f.entity_id.innerHTML = opts(list.map(r => [r.id, ASSETS[ent].name(r)]), d.entity_id, cid ? (list.length ? '— Select —' : `No ${ent} yet for this company`) : 'Choose a company first');
    }
    const dt = f.date_type.value;
    $('#dueWrap').classList.toggle('hidden', dt === 'none');
    $('#dueLbl').textContent = DUE_LABEL[dt];
    $('#iftaBox').classList.toggle('hidden', !(m === 'permit' && /quarter/i.test(f.doc_type.value)) && !d.ifta_quarter);
  };
  f.module.onchange = () => sync(true);
  f.company_id.onchange = () => sync(true);
  f.date_type.onchange = () => sync(false);
  f.doc_type.onchange = () => {
    const c = catalogLookup(f.module.value, f.doc_type.value);
    if (c) {
      if (!f.category.value) f.category.value = c.cat;
      if (!doc) { f.date_type.value = c.dt; if (c.country && !f.country.value) f.country.value = c.country; if (c.auth && !f.issuing_authority.value) f.issuing_authority.value = c.auth; }
    }
    sync(false);
  };
  await sync(true);
  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f);
    fd.set('module', f.module.value);
    const days = [...$$('[data-group=rem]', f).filter(x => x.checked).map(x => +x.value), ...$('#remCustom').value.split(/[,\s]+/).map(Number).filter(n => n > 0)];
    fd.set('reminder_days', [...new Set(days)].sort((a, b) => b - a).join(','));
    fd.set('notify_client', f.notify_client.checked ? '1' : '0');
    fd.set('remove_file', f.remove_file?.checked ? '1' : '0');
    if (!f.file.files.length) fd.delete('file');
    if (f.date_type.value === 'none') fd.set('due_date', '');
    const btn = $('.btn.primary', f); btn.disabled = true;
    try {
      await api(doc ? '/api/documents/' + doc.id : '/api/documents', { method: doc ? 'PUT' : 'POST', body: fd });
      closeModal(); toast('Document saved'); route();
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  };
}

function renewForm(d) {
  const body = openModal(`Renew: ${d.doc_type}`, `<p class="muted" style="margin-top:0">${esc(d.company_name)} · ${esc(d.entity_name)} · current ${DUE_LABEL[d.date_type]}: <b>${d.due_date ? fmtDate(d.due_date) : '—'}</b></p>
    <form class="form" id="rnF">
      <label>Renewed On<input type="date" name="renewed_on" value="${S.meta.today}"></label>
      <label>New Document Number<input name="new_doc_number" value="${esc(d.doc_number || '')}"></label>
      <label>New Issue Date<input type="date" name="new_issue_date"></label>
      ${d.date_type === 'none' ? '' : `<label>New ${DUE_LABEL[d.date_type]} *<input type="date" name="new_due_date" required></label>`}
      ${d.ifta_quarter ? `<label>Filing Status<select name="filing_status">${opts(['Filed', 'Amended', 'Late'], 'Filed')}</select></label><label>Confirmation Number<input name="confirmation_number"></label><label>Payment Status<select name="payment_status">${opts(['Paid', 'No Tax Due', 'Refund Due', 'Unpaid'], 'Paid')}</select></label><label>Submission Date<input type="date" name="submission_date" value="${S.meta.today}"></label>` : ''}
      <label class="full">Upload renewed document<input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png"></label>
      <label class="full">Renewal notes<textarea name="notes"></textarea></label>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save renewal</button></div></form>`, false);
  const f = $('#rnF', body);
  f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f); if (!f.file.files.length) fd.delete('file');
    try { await api(`/api/documents/${d.id}/renew`, { method: 'POST', body: fd }); closeModal(); toast('Renewal saved – reminders reset for the new date'); route(); } catch (err) { fail(err); }
  };
}
async function pendingForm(d) {
  if (d.workflow === 'pending_renewal') {
    await api(`/api/documents/${d.id}/pending`, { method: 'POST', body: { pending: false } }); toast('Pending flag cleared'); return route();
  }
  const body = openModal('Mark as Pending Renewal', `<form class="form" id="pF">
    <label>Application submitted on<input type="date" name="pending_since" value="${S.meta.today}"></label>
    <label class="full">Notes<textarea name="pending_notes" placeholder="e.g. Application sent to MTO, waiting for approval"></textarea></label>
    <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, false);
  $('#pF', body).onsubmit = async e => {
    e.preventDefault();
    try { await api(`/api/documents/${d.id}/pending`, { method: 'POST', body: { pending: true, ...readForm(e.target) } }); closeModal(); toast('Marked pending renewal'); route(); } catch (err) { fail(err); }
  };
}
async function historyModal(d) {
  const h = await api(`/api/documents/${d.id}/history`);
  openModal(`History: ${d.doc_type} – ${d.entity_name}`, `
    ${d.workflow === 'pending_renewal' ? `<div class="notice">Pending renewal since ${fmtDate(d.pending_since)}${d.pending_notes ? ' – ' + esc(d.pending_notes) : ''}</div>` : ''}
    <h4 style="margin:0 0 8px;color:var(--navy)">Renewal history</h4>
    ${h.renewals.length ? `<div class="tw"><table class="t"><tr><th>Renewed</th><th>By</th><th>Old date</th><th>New date</th><th>Number</th><th>File</th><th>Notes</th></tr>
      ${h.renewals.map(r => `<tr><td>${fmtDate(r.renewed_on)}</td><td>${esc(r.renewed_by || '')}</td><td>${fmtDate(r.old_due_date)}</td><td>${fmtDate(r.new_due_date)}</td><td>${esc(r.new_doc_number || '')}</td>
      <td>${r.file_path ? `<a target="_blank" href="/api/files/${encodeURIComponent(r.file_path)}"><svg class="ic"><use href="#i-file"/></svg></a>` : ''}</td><td>${esc(r.notes || '')}</td></tr>`).join('')}</table></div>` : '<p class="muted">No renewals recorded yet.</p>'}
    <h4 style="margin:18px 0 8px;color:var(--navy)">Reminder emails sent</h4>
    ${h.reminders.length ? `<div class="tw"><table class="t"><tr><th>Sent</th><th>To</th><th>Recipients</th><th>Result</th></tr>
      ${h.reminders.map(r => `<tr><td>${esc(new Date(r.sent_at + 'Z').toLocaleString())}</td><td>${r.audience === 'admin' ? 'Wise admin' : 'Client'}</td><td>${esc(r.recipients)}</td><td>${r.status === 'sent' ? '<svg class="ic ok"><use href="#i-check"/></svg> Sent' : '<svg class="ic bad"><use href="#i-x"/></svg> ' + esc(r.error || 'Failed')}</td></tr>`).join('')}</table></div>` : '<p class="muted">No reminders sent yet.</p>'}`);
}

/* ---------- filters for document pages ---------- */
function docFilterBar(p, o = {}) {
  if (CLIENT()) { o.noCompany = 1; o.noCountry = 1; }
  return `<form class="toolbar" id="flt">
    ${o.noCompany ? '' : `<label>Company<select name="company_id">${opts(S.companies.map(c => [c.id, c.legal_name]), p.company_id, 'All companies')}</select></label>`}
    ${o.noCountry ? '' : `<label>Country<select name="country">${opts(['Canada', 'United States'], p.country, 'All')}</select></label>`}
    ${o.module === undefined ? `<label>Document category<select name="module">${opts(MODULES, p.module, 'All')}</select></label>` : ''}
    <label>Expiry period<select name="period">${opts([['expired', 'Expired'], ['7', 'Within 7 days'], ['30', 'Within 30 days'], ['60', 'Within 60 days'], ['90', 'Within 90 days']], p.period, 'Any')}</select></label>
    <label>Status<select name="status">${opts(Object.entries(S.meta.statuses).map(([k, v]) => [k, v.label]), p.status, 'All')}</select></label>
    <label>Search<input name="q" value="${esc(p.q || '')}" placeholder="Type, number, name…"></label>
    <span class="spacer"></span>
    <a class="btn" id="csvBtn" href="#"><svg class="ic"><use href="#i-download"/></svg> Export CSV</a>
    ${o.add ? `<button type="button" class="btn primary" data-act="add-doc" data-preset='${esc(JSON.stringify(o.add))}'>+ Add document</button>` : ''}
  </form>`;
}
function bindFilters(base, p) {
  const f = $('#flt'); if (!f) return;
  const go = () => { const o = readForm(f); location.hash = base + qs({ ...p, ...o, tab: p.tab }); };
  f.onchange = go; f.onsubmit = e => { e.preventDefault(); go(); };
  let t; $('[name=q]', f).oninput = () => { clearTimeout(t); t = setTimeout(go, 600); };
  $('#csvBtn').onclick = e => { e.preventDefault(); location.href = '/api/documents.csv' + qs({ ...p, ...readForm(f), tab: '' }); };
}

/* ---------- views ---------- */
const TITLES = { activity: 'Activity Log', dashboard: 'Dashboard', companies: 'Companies', company: 'Company Profile', authority: 'Company Authority & Documents', drivers: 'Drivers', trucks: 'Trucks', trailers: 'Trailers', permits: 'US & Canada Permits and Tax', tracker: 'Automatic Expiry Tracker', renewals: 'Renewal Management', reminders: 'Email Reminders', settings: 'Settings' };

async function vDashboard(p) {
  const d = await api('/api/dashboard' + qs(p));
  const k = d.kpis, f = qs({ company_id: p.company_id, country: p.country, module: p.module });
  const fx = (base, extra) => base + qs({ company_id: p.company_id, country: p.country, module: p.module, ...extra });
  const tile = (n, l, href, color) => `<a class="kpi" style="border-left-color:${color || 'var(--blue)'};text-decoration:none" href="${href}"><div class="n">${n}</div><div class="l">${l}</div></a>`;
  const st = S.meta.statuses;
  const r = d.reminders;
  const cl = CLIENT();
  view.innerHTML = `
    ${cl ? `<div class="headrow"><div><h2>${esc(S.user.company_name || '')}</h2><div class="muted">Your compliance overview. Click any number to see the records, and use Renew to upload updated documents.</div></div></div>` : !r.configured ? `<div class="notice"><svg class="ic"><use href="#i-mail"/></svg> Email reminders are not set up yet. <a href="#/reminders">Set up your email</a> so expiry reminders go to you and your clients automatically.</div>`
      : r.last_error ? `<div class="notice err">Last reminder run had a problem: ${esc(r.last_error)} – <a href="#/reminders">check Email Reminders</a></div>` : ''}
    <form class="toolbar" id="dflt">
      ${cl ? '' : `<label>Company<select name="company_id">${opts(S.companies.map(c => [c.id, c.legal_name]), p.company_id, 'All companies')}</select></label>
      <label>Country<select name="country">${opts(['Canada', 'United States'], p.country, 'All')}</select></label>`}
      <label>Document category<select name="module">${opts(MODULES, p.module, 'All')}</select></label>
      <label>Expiry period<select name="period">${opts([['expired', 'Expired'], ['7', 'Within 7 days'], ['30', 'Within 30 days'], ['60', 'Within 60 days'], ['90', 'Within 90 days']], p.period, 'Any')}</select></label>
      <label>Compliance status<select name="status">${opts(Object.entries(st).map(([k, v]) => [k, v.label]), p.status, 'All')}</select></label>
    </form>
    <div class="kpis">
      ${cl ? '' : `${tile(k.total_companies, 'Total Companies', '#/companies')}
      ${tile(k.active_companies, 'Active Companies', '#/companies?active=1', st.VALID.color)}
      ${tile(k.inactive_companies, 'Inactive Companies', '#/companies?active=0', st.NOT_APPLICABLE.color)}`}
      ${tile(k.total_drivers, 'Total Drivers', '#/drivers' + qs({ company_id: p.company_id }))}
      ${tile(k.total_trucks, 'Total Trucks', '#/trucks' + qs({ company_id: p.company_id }))}
      ${tile(k.total_trailers, 'Total Trailers', '#/trailers' + qs({ company_id: p.company_id }))}
      ${tile(k.expired, 'Expired Documents', fx('#/tracker', { period: 'expired' }), st.EXPIRED.color)}
      ${tile(k.within_7, 'Expiring Within 7 Days', fx('#/tracker', { period: 7 }), st.URGENT.color)}
      ${tile(k.within_30, 'Expiring Within 30 Days', fx('#/tracker', { period: 30 }), st.DUE_SOON.color)}
      ${tile(k.within_60, 'Expiring Within 60 Days', fx('#/tracker', { period: 60 }), st.UPCOMING.color)}
      ${tile(k.within_90, 'Expiring Within 90 Days', fx('#/tracker', { period: 90 }), st.FUTURE.color)}
      ${tile(k.pending, 'Pending Renewals', fx('#/tracker', { status: 'PENDING_RENEWAL' }), st.PENDING_RENEWAL.color)}
    </div>
    <div class="grid g2">
      <div class="card"><h3>Expiry Overview <span class="muted" style="font-weight:400;font-size:12px">${k.total_documents} documents · click a bar</span></h3><div class="chart-box"><canvas id="chart"></canvas></div></div>
      ${cl ? `<div class="card"><h3>${IC_ACT} Recent activity</h3><div class="tw" style="max-height:290px">${activityTable(d.activity, false)}</div></div>` : `<div class="card"><h3>Company Compliance Status</h3><div class="tw" style="max-height:290px">
        ${d.companyStatus.length ? `<table class="t"><tr><th>Company</th><th>Overall</th><th>Expired</th><th>≤7 d</th><th>≤30 d</th><th>Pending</th></tr>
        ${d.companyStatus.map(c => `<tr class="click" data-href="#/company/${c.id}"><td><b>${esc(c.name)}</b><br><span class="muted" style="font-size:11px">${esc(c.country || '')}</span></td><td>${badge(c.worst)}</td>
          <td>${c.counts.EXPIRED || ''}</td><td>${c.counts.URGENT || ''}</td><td>${c.counts.DUE_SOON || ''}</td><td>${c.counts.PENDING_RENEWAL || ''}</td></tr>`).join('')}</table>` : '<div class="empty">No companies yet. <a href="#/companies">Add your first company</a>.</div>'}
      </div></div>`}
    </div>
    <div class="card"><h3><svg class="ic bad"><use href="#i-alert"/></svg> Urgent Action Required <a class="btn sm" href="${fx('#/tracker', { status: 'EXPIRED,URGENT' })}">View all</a></h3>${docTable(d.urgent)}</div>
    <div class="card"><h3><svg class="ic"><use href="#i-calendar"/></svg> Upcoming Expiries (8–90 days) <a class="btn sm" href="${fx('#/tracker', { period: 90 })}">View all</a></h3>${docTable(d.upcoming)}</div>
    <div class="grid g2">
      <div class="card"><h3><svg class="ic"><use href="#i-clock"/></svg> Pending Renewal Applications</h3>${d.pending.length ? `<div class="tw"><table class="t"><tr><th>Company</th><th>Document</th><th>Since</th><th>Due</th></tr>
        ${d.pending.map(x => `<tr><td>${esc(x.company_name)}</td><td>${esc(x.doc_type)}<br><span class="muted">${esc(x.entity_name)}</span></td><td>${fmtDate(x.pending_since)}</td><td>${fmtDate(x.due_date)} ${daysTxt(x)}</td></tr>`).join('')}</table></div>` : '<div class="empty">None</div>'}</div>
      <div class="card"><h3><svg class="ic ok"><use href="#i-check"/></svg> Recently Renewed Documents <a class="btn sm" href="#/renewals">View all</a></h3>${d.recent.length ? `<div class="tw"><table class="t"><tr><th>Renewed</th><th>Company</th><th>Document</th><th>New date</th></tr>
        ${d.recent.map(x => `<tr><td>${fmtDate(x.renewed_on)}</td><td>${esc(x.company_name)}</td><td>${esc(x.doc_type)}</td><td>${fmtDate(x.new_due_date)}</td></tr>`).join('')}</table></div>` : '<div class="empty">No renewals yet</div>'}</div>
    </div>
    ${cl ? '' : `<div class="card"><h3>${IC_ACT} Recent client updates <a class="btn sm" href="#/activity">View all</a></h3>${activityTable(d.activity, true)}</div>`}
    ${cl ? '' : `<div class="card"><h3><svg class="ic"><use href="#i-mail"/></svg> Email reminders</h3>${r.enabled && r.configured ? `Automatic reminders are <b style="color:var(--green)">ON</b>. Admin emails: <b>${esc(r.admin_emails || 'none set')}</b>. Last run: ${r.last_run ? new Date(r.last_run).toLocaleString() : 'not yet'}.` : `Automatic reminders are <b style="color:var(--red)">OFF or not set up</b>.`} <a href="#/reminders">Manage</a></div>`}`;
  $('#dflt').onchange = e => location.hash = '#/dashboard' + qs(readForm(e.currentTarget));
  const keys = Object.keys(st).filter(x => d.statusCounts[x] > 0 || ['EXPIRED', 'URGENT', 'DUE_SOON', 'UPCOMING', 'FUTURE', 'VALID'].includes(x));
  if (window.Chart) {
    const ch = new Chart($('#chart'), {
      type: 'bar',
      data: { labels: keys.map(x => st[x].label.replace(/ \(/, '\n(').split('\n')), datasets: [{ data: keys.map(x => d.statusCounts[x]), backgroundColor: keys.map(x => st[x].color), borderRadius: 6 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { font: { size: 10 } } } },
        onClick: (ev, els) => { if (els.length) location.hash = fx('#/tracker', { status: keys[els[0].index] }); } }
    });
    S.charts.push(ch);
  } else {
    const max = Math.max(1, ...keys.map(x => d.statusCounts[x]));
    $('#chart').parentElement.innerHTML = keys.map(x => `<a class="hbar" href="${fx('#/tracker', { status: x })}" style="text-decoration:none;color:inherit"><span>${esc(st[x].label)}</span><span class="bar" style="width:${d.statusCounts[x] / max * 60}%;background:${st[x].color}"></span><b>${d.statusCounts[x]}</b></a>`).join('');
  }
}

async function vCompanies(p) {
  const list = S.companies.filter(c => (p.active == null || p.active === '' || String(c.active) === p.active) &&
    (!p.q || [c.legal_name, c.dba_name, c.code, c.usdot, c.cvor, c.mc, c.contact_person].join(' ').toLowerCase().includes(p.q.toLowerCase())));
  view.innerHTML = `<form class="toolbar" id="cflt">
      <label>Show<select name="active">${opts([['1', 'Active'], ['0', 'Inactive']], p.active, 'All companies')}</select></label>
      <label>Search<input name="q" value="${esc(p.q || '')}" placeholder="Name, USDOT, CVOR…"></label><span class="spacer"></span>
      <button type="button" class="btn primary" id="addCo">+ Add company</button></form>
    <div class="card">${list.length ? `<div class="tw"><table class="t"><tr><th>ID</th><th>Company</th><th>Country</th><th>Contact</th><th>Drivers</th><th>Trucks</th><th>Trailers</th><th>Compliance</th><th>Reminders</th><th>Status</th></tr>
      ${list.map(c => `<tr class="click" data-href="#/company/${c.id}"><td>${esc(c.code)}</td><td><b>${esc(c.legal_name)}</b>${c.dba_name ? `<br><span class="muted">DBA ${esc(c.dba_name)}</span>` : ''}</td>
      <td>${esc(c.country || '')}</td><td>${esc(c.contact_person || '')}<br><span class="muted">${esc(c.email || '')}</span></td><td>${c.drivers}</td><td>${c.trucks}</td><td>${c.trailers}</td>
      <td>${badge(c.summary.worst)}${c.summary.counts.EXPIRED ? ` <b style="color:var(--red)">${c.summary.counts.EXPIRED} expired</b>` : ''}</td>
      <td>${c.reminders_enabled && c.email ? '<svg class="ic"><use href="#i-mail"/></svg> On' : '<span class="muted">Off</span>'}</td>
      <td>${c.active ? '<span style="color:var(--green);font-weight:600">Active</span>' : '<span class="muted">Inactive</span>'}</td></tr>`).join('')}</table></div>` : '<div class="empty">No companies found.</div>'}</div>`;
  const f = $('#cflt');
  f.onchange = () => location.hash = '#/companies' + qs(readForm(f));
  f.onsubmit = e => { e.preventDefault(); f.onchange(); };
  $('#addCo').onclick = () => formModal('Add company', COMPANY_FIELDS, { country: 'Canada', reminders_enabled: 1 }, async o => {
    const r = await api('/api/companies', { method: 'POST', body: o }); await loadCompanies(); toast('Company created'); location.hash = '#/company/' + r.id;
  });
}

async function vCompany(id, p) {
  const c = await api('/api/companies/' + id);
  const tab = p.tab || 'overview';
  const tabs = [['overview', 'Overview'], ['authority', 'Company Documents'], ['drivers', `Drivers (${c.counts.drivers})`], ['trucks', `Trucks (${c.counts.trucks})`], ['trailers', `Trailers (${c.counts.trailers})`], ['permit', 'Permits & Tax'], ['all', 'All Documents'], ['renewals', 'Renewal History']];
  const sc = c.summary.counts;
  view.innerHTML = `<div class="headrow">
      ${c.logo ? `<img src="/api/files/${encodeURIComponent(c.logo)}" alt="">` : ''}
      <div><h2>${esc(c.legal_name)}</h2><div class="muted">${esc(c.code)}${c.dba_name ? ' · DBA ' + esc(c.dba_name) : ''} · ${esc(c.country || '')} · ${c.active ? '<b style="color:var(--green)">Active</b>' : '<b>Inactive</b>'}</div></div>
      <div>${badge(c.summary.worst)}</div><span class="spacer"></span>
      ${CLIENT() ? '' : `<div class="actions"><button class="btn" id="eCo">Edit</button><label class="btn" style="display:inline-block">Upload logo<input type="file" id="coLogo" accept=".png,.jpg,.jpeg" hidden></label>
      <button class="btn" id="tCo">${c.active ? 'Deactivate' : 'Activate'}</button>${ADMIN() ? '<button class="btn danger" id="dCo">Delete</button>' : ''}</div>`}</div>
    <div class="tabs">${tabs.map(([k, l]) => `<a href="#/company/${id}${qs({ tab: k })}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</div>
    <div id="tabBody"></div>`;
  if (!CLIENT()) {
  $('#eCo').onclick = () => formModal('Edit company', COMPANY_FIELDS, c, async o => { await api('/api/companies/' + id, { method: 'PUT', body: o }); await loadCompanies(); toast('Saved'); route(); });
  $('#tCo').onclick = async () => { if (c.active && !confirm('Deactivate this company? Reminders stop for inactive companies.')) return; await api('/api/companies/' + id, { method: 'PUT', body: { active: c.active ? 0 : 1 } }); await loadCompanies(); route(); };
  $('#coLogo').onchange = async e => { const fd = new FormData(); fd.append('logo', e.target.files[0]); try { await api(`/api/companies/${id}/logo`, { method: 'POST', body: fd }); toast('Logo uploaded'); route(); } catch (err) { fail(err); } };
  if ($('#dCo')) $('#dCo').onclick = async () => {
    if (prompt(`This permanently deletes ${c.legal_name} with ALL drivers, trucks, trailers and documents.\nType DELETE to confirm:`) !== 'DELETE') return;
    await api('/api/companies/' + id, { method: 'DELETE' }); await loadCompanies(); toast('Company deleted'); location.hash = '#/companies';
  };
  }
  const tb = $('#tabBody');
  const base = `#/company/${id}`;
  if (tab === 'overview') {
    const chip = (k, n) => `<a class="chip" href="#/tracker?company_id=${id}&status=${k}"><span class="dot" style="background:${S.meta.statuses[k].color}"></span>${S.meta.statuses[k].label}<b>${n}</b></a>`;
    tb.innerHTML = `<div class="card"><h3>Compliance overview <span class="muted" style="font-weight:400;font-size:12px">${c.summary.total} documents</span></h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px">${Object.keys(S.meta.statuses).map(k => chip(k, sc[k] || 0)).join('')}</div></div>
      ${ADMIN() ? `<div class="card" id="loginsCard"><h3><svg class="ic"><use href="#i-key"/></svg> Client portal logins <button class="btn sm primary" id="addLogin">+ Create client login</button></h3>
        <p class="hint" style="margin-top:-6px">Client logins can see only ${esc(c.legal_name)}, upload renewed documents and update their drivers, trucks and trailers. They cannot delete anything. You get an email when they make a change.</p>
        ${c.logins.length ? `<div class="tw"><table class="t"><tr><th>Name</th><th>Email</th><th>Created</th><th></th></tr>${c.logins.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${fmtStamp(u.created_at)}</td>
          <td><div class="actions"><button class="btn sm" data-reset="${u.id}" data-email="${esc(u.email)}">Reset password</button><button class="btn sm danger" data-rm="${u.id}">Remove</button></div></td></tr>`).join('')}</table></div>`
          : '<div class="empty" style="padding:12px">No client logins yet for this company.</div>'}</div>` : ''}
      <div class="card"><h3>Email reminders for this client</h3>${c.reminders_enabled && (c.email || c.notify_emails) ? `<svg class="ic"><use href="#i-mail"/></svg> Reminders go to <b>${esc([c.email, c.notify_emails].filter(Boolean).join(', '))}</b>` : '<span style="color:var(--red)">This client will not receive reminder emails</span> – add an email and tick "Send expiry reminder emails" under Edit.'}</div>
      <div class="card"><h3>Company profile</h3><div class="profile">
      ${COMPANY_FIELDS.filter(f => f.k && !['notes', 'reminders_enabled'].includes(f.k)).map(f => `<div><small>${esc(f.l)}</small>${esc(c[f.k] || '—')}</div>`).join('')}
      </div>${c.notes ? `<p><small class="muted">Notes</small><br>${esc(c.notes)}</p>` : ''}</div>
      <div class="card"><h3>${IC_ACT} Recent activity</h3>${activityTable(c.activity, false)}</div>`;
    if (ADMIN()) bindLogins(c);
  } else if (['authority', 'permit', 'all'].includes(tab)) {
    const q = { ...p, company_id: id, module: tab === 'all' ? p.module : tab };
    const docs = await api('/api/documents' + qs({ ...q, tab: '' }));
    tb.innerHTML = `<div class="card">${docFilterBar(q, { noCompany: 1, noCountry: tab !== 'all', module: tab === 'all' ? undefined : tab, add: { company_id: id, module: tab === 'all' ? 'authority' : tab } })}${docTable(docs, { noCompany: 1, noEntity: tab !== 'all', ifta: tab === 'permit' })}</div>`;
    bindFilters(base, { tab });
  } else if (['drivers', 'trucks', 'trailers'].includes(tab)) {
    await assetList(tab, { company_id: id }, tb, true);
  } else if (tab === 'renewals') {
    tb.innerHTML = `<div class="card">${renewalTable(await api('/api/renewals?company_id=' + id))}</div>`;
  }
}

function credsBox(email, pw, r) {
  const msg = r.invited ? `<div class="notice ok">Login details were emailed to <b>${esc(email)}</b>.</div>`
    : `<div class="notice">${r.inviteError ? 'The email could not be sent (' + esc(r.inviteError) + '). ' : ''}Give these details to your client:</div>`;
  return msg + `<div class="card" style="background:var(--sky)"><div class="profile"><div><small>Web address</small>${esc(S.appUrl || location.origin)}</div><div><small>Email</small><b>${esc(email)}</b></div><div><small>Password</small><b>${esc(pw)}</b></div></div></div>
    <p class="hint">${S.appUrl ? '' : 'Clients can only reach the app if it is online (see README: "Online server"). Set the web address under Settings so emails include the right link.'}</p>
    <div class="form-actions"><button class="btn" id="cpyCreds">Copy details</button><button class="btn primary" data-close>Done</button></div>`;
}
function bindCopy(email, pw) {
  const b = $('#cpyCreds'); if (!b) return;
  b.onclick = async () => { try { await navigator.clipboard.writeText(`Web address: ${S.appUrl || location.origin}\nEmail: ${email}\nPassword: ${pw}`); b.textContent = 'Copied'; } catch { toast('Copy not allowed – select the text instead', true); } };
}
function loginForm({ company }) {
  const pw = genPw();
  const body = openModal(company ? `Create client login – ${company.legal_name}` : 'Add a user', `<form class="form" id="lgF">
    ${company ? '' : `<label>Role<select name="role">${opts([['client', 'Client (one company only)'], ['staff', 'Wise compliance staff'], ['admin', 'Wise administrator']], 'client')}</select></label>
    <label id="lgCo">Client company<select name="company_id">${opts(S.companies.map(c => [c.id, c.legal_name]), '', '— Select company —')}</select></label>`}
    <label>Name<input name="name" required value="${esc(company ? company.contact_person || '' : '')}"></label>
    <label>Email (used to sign in)<input type="email" name="email" required value="${esc(company ? company.email || '' : '')}"></label>
    <label>Temporary password<input name="password" required minlength="8" value="${pw}"><span class="hint">They can change it after signing in</span></label>
    <label class="inline" style="align-self:end"><input type="checkbox" name="send_invite" checked> Email the login details to them</label>
    <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Create login</button></div></form>`, false);
  const f = $('#lgF', body);
  if (!company) { const sync = () => $('#lgCo').classList.toggle('hidden', f.role.value !== 'client'); f.role.onchange = sync; sync(); }
  f.onsubmit = async e => {
    e.preventDefault();
    const o = readForm(f); if (company) { o.role = 'client'; o.company_id = company.id; }
    const btn = $('.btn.primary', f); btn.disabled = true;
    try {
      const r = await api('/api/users', { method: 'POST', body: o });
      openModal('Login created', credsBox(o.email, o.password, r), false); bindCopy(o.email, o.password);
      $('#modal').addEventListener('click', function h(ev) { if (ev.target.closest('[data-close]')) { $('#modal').removeEventListener('click', h); route(); } });
    } catch (err) { fail(err); btn.disabled = false; }
  };
}
function resetLogin(id, email) {
  const pw = genPw();
  const body = openModal('Reset password', `<form class="form" id="rsF" style="grid-template-columns:1fr"><p style="margin:0">New password for <b>${esc(email)}</b>:</p>
    <label>New password<input name="password" required minlength="8" value="${pw}"></label>
    <label class="inline"><input type="checkbox" name="send_invite" checked> Email the new password to them</label>
    <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Reset password</button></div></form>`, false);
  $('#rsF', body).onsubmit = async e => {
    e.preventDefault(); const o = readForm(e.target);
    try { const r = await api(`/api/users/${id}/reset`, { method: 'POST', body: o }); openModal('Password reset', credsBox(email, o.password, r), false); bindCopy(email, o.password); } catch (err) { fail(err); }
  };
}
function bindLogins(c) {
  $('#addLogin').onclick = () => loginForm({ company: c });
  $$('[data-reset]').forEach(b => b.onclick = () => resetLogin(b.dataset.reset, b.dataset.email));
  $$('[data-rm]').forEach(b => b.onclick = async () => { if (!confirm('Remove this client login? They will no longer be able to sign in.')) return; try { await api('/api/users/' + b.dataset.rm, { method: 'DELETE' }); toast('Login removed'); route(); } catch (err) { fail(err); } });
}
async function vActivity(p) {
  const list = await api('/api/activity' + qs({ company_id: p.company_id }));
  view.innerHTML = `<div class="card"><form class="toolbar" id="acF">${CLIENT() ? '' : `<label>Company<select name="company_id">${opts(S.companies.map(c => [c.id, c.legal_name]), p.company_id, 'All companies')}</select></label>`}</form>${activityTable(list, !CLIENT())}</div>`;
  const f = $('#acF'); if (f) f.onchange = () => location.hash = '#/activity' + qs(readForm(f));
}

async function vDocs(module, p, tracker) {
  const q = { ...p, module };
  const docs = await api('/api/documents' + qs(q));
  view.innerHTML = `<div class="card">${docFilterBar(q, { module: tracker ? undefined : module, add: { module: module || 'authority', company_id: p.company_id ? +p.company_id : undefined } })}
    ${module === 'permit' ? '<p class="hint" style="margin-top:-4px">Track IFTA licences, decals and quarterly filings (Q1–Q4), UCR, KYU, NM Weight Distance, Oregon Weight Mile, NY HUT/OSCAR, oversize permits, IRP and provincial permits. Type any custom permit name.</p>' : ''}
    ${docTable(docs, { ifta: module === 'permit' })}</div>`;
  bindFilters(tracker ? '#/tracker' : '#/' + (module === 'permit' ? 'permits' : module), {});
}

async function assetList(kind, p, target = view, inCompany = false) {
  const A = ASSETS[kind];
  const rows = await api(`/api/${kind}` + qs({ company_id: p.company_id }));
  const hideCo = inCompany || CLIENT();
  const list = rows.filter(r => !p.q || Object.values(r).join(' ').toLowerCase().includes(p.q.toLowerCase()));
  target.innerHTML = `<div class="card"><form class="toolbar" id="aflt">
     ${hideCo ? '' : `<label>Company<select name="company_id">${opts(S.companies.map(c => [c.id, c.legal_name]), p.company_id, 'All companies')}</select></label>`}
     <label>Search<input name="q" value="${esc(p.q || '')}"></label><span class="spacer"></span>
     <button type="button" class="btn primary" id="addA">+ Add ${A.one.toLowerCase()}</button></form>
    ${list.length ? `<div class="tw"><table class="t"><tr>${A.cols.filter(c => !(hideCo && c[0] === 'company_name')).map(c => `<th>${c[1]}</th>`).join('')}<th>Documents</th><th>Compliance</th></tr>
    ${list.map(r => `<tr class="click" data-href="#/${kind}/${r.id}">${A.cols.filter(c => !(hideCo && c[0] === 'company_name')).map(c => `<td>${esc(r[c[0]] || '')}</td>`).join('')}
      <td>${r.summary.total}</td><td>${badge(r.summary.worst)}${r.summary.counts.EXPIRED ? ` <b style="color:var(--red)">${r.summary.counts.EXPIRED} expired</b>` : ''}</td></tr>`).join('')}</table></div>`
      : `<div class="empty">No ${A.title.toLowerCase()} yet.</div>`}</div>`;
  const f = $('#aflt', target);
  if (!inCompany) { f.onchange = () => location.hash = `#/${kind}` + qs(readForm(f)); f.onsubmit = e => { e.preventDefault(); f.onchange(); }; }
  else { f.onsubmit = e => e.preventDefault(); $('[name=q]', f).onchange = () => assetList(kind, { ...p, q: $('[name=q]', f).value }, target, true); }
  $('#addA', target).onclick = () => assetForm(kind, null, { company_id: p.company_id || (CLIENT() ? S.user.company_id : undefined) });
}
async function assetForm(kind, rec, preset = {}) {
  const A = ASSETS[kind];
  if (!S.companies.length) await loadCompanies();
  const v = rec || { ...preset };
  const fields = A.fields.map(f => ({ ...f }));
  if (kind === 'trailers') {
    const cid = v.company_id;
    const trucks = cid ? await api('/api/trucks?company_id=' + cid) : [];
    fields.find(f => f.k === 'assigned_truck_id').o = trucks.map(t => [t.id, 'Truck ' + t.unit_number]);
  }
  formModal(rec ? `Edit ${A.one.toLowerCase()}` : `Add ${A.one.toLowerCase()}`, fields, v, async o => {
    const r = await api(`/api/${kind}` + (rec ? '/' + rec.id : ''), { method: rec ? 'PUT' : 'POST', body: o });
    toast(`${A.one} saved`);
    if (!rec) location.hash = `#/${kind}/${r.id}`; else route();
  });
  if (kind === 'trailers') {
    const form = $('#modalBody form');
    form.company_id.onchange = async () => {
      const t = form.company_id.value ? await api('/api/trucks?company_id=' + form.company_id.value) : [];
      form.assigned_truck_id.innerHTML = opts(t.map(x => [x.id, 'Truck ' + x.unit_number]), '', '— Select —');
    };
  }
}
async function vAsset(kind, id, p) {
  const A = ASSETS[kind];
  const r = await api(`/api/${kind}/${id}`);
  const docs = await api('/api/documents' + qs({ entity_type: A.ent, entity_id: id, include_inactive: '1', status: p.status, period: p.period, q: p.q }));
  view.innerHTML = `<div class="headrow"><div><h2>${esc(A.name(r))}</h2><div class="muted"><a href="#/company/${r.company_id}">${esc(r.company_name)}</a>${r.code ? ' · ' + esc(r.code) : ''}</div></div><span class="spacer"></span>
      <div class="actions"><button class="btn" id="eA">Edit</button>${CLIENT() ? '' : '<button class="btn danger" id="dA">Delete</button>'}</div></div>
    <div class="card"><h3>${A.one} information</h3><div class="profile">${A.fields.filter(f => f.k !== 'company_id' && f.k !== 'notes').map(f => `<div><small>${esc(f.l)}</small>${esc((f.k === 'assigned_truck_id' ? r.assigned_truck : r[f.k]) || '—')}</div>`).join('')}</div>
      ${r.notes ? `<p><small class="muted">Notes</small><br>${esc(r.notes)}</p>` : ''}</div>
    <div class="card"><h3>${A.one} documents</h3>${docFilterBar(p, { noCompany: 1, noCountry: 1, module: A.ent, add: { module: A.ent, company_id: r.company_id, entity_id: r.id } })}${docTable(docs, { noCompany: 1, noEntity: 1 })}</div>`;
  bindFilters(`#/${kind}/${id}`, {});
  $('#eA').onclick = () => assetForm(kind, r);
  if ($('#dA')) $('#dA').onclick = async () => { if (!confirm(`Delete ${A.name(r)} and all of its documents?`)) return; await api(`/api/${kind}/${id}`, { method: 'DELETE' }); toast('Deleted'); location.hash = `#/${kind}`; };
}

function renewalTable(list) {
  if (!list.length) return '<div class="empty">No renewals recorded yet. Use the "Renew" button on any document.</div>';
  return `<div class="tw"><table class="t"><tr><th>Renewed On</th><th>Company</th><th>Belongs to</th><th>Document</th><th>Previous date</th><th>New date</th><th>Number</th><th>By</th><th>File</th><th>Notes</th></tr>
    ${list.map(r => `<tr><td>${fmtDate(r.renewed_on)}</td><td><a href="#/company/${r.company_id}">${esc(r.company_name)}</a></td><td>${esc(r.entity_name)}</td><td>${esc(r.doc_type)}</td>
      <td>${fmtDate(r.old_due_date)}</td><td><b>${fmtDate(r.new_due_date)}</b></td><td>${esc(r.new_doc_number || '')}</td><td>${esc(r.renewed_by || '')}</td>
      <td>${r.file_path ? `<a target="_blank" href="/api/files/${encodeURIComponent(r.file_path)}"><svg class="ic"><use href="#i-file"/></svg></a>` : ''}</td><td>${esc(r.notes || '')}</td></tr>`).join('')}</table></div>`;
}
async function vRenewals(p) {
  const pend = await api('/api/documents?status=PENDING_RENEWAL');
  const due = await api('/api/documents?status=EXPIRED,URGENT,DUE_SOON');
  view.innerHTML = `<div class="card"><h3><svg class="ic"><use href="#i-clock"/></svg> Pending renewal applications</h3>${docTable(pend)}</div>
    <div class="card"><h3>Needs renewal now (expired or due within 30 days)</h3>${docTable(due.filter(d => d.workflow !== 'pending_renewal'))}</div>
    <div class="card"><h3>Renewal history</h3>${renewalTable(await api('/api/renewals'))}</div>`;
}

async function vReminders() {
  const s = await api('/api/settings');
  const [preview, log] = await Promise.all([api('/api/reminders/preview'), api('/api/reminders/log')]);
  const isAdmin = S.user.role === 'admin';
  view.innerHTML = `
    <div class="notice ${s.smtp_host && s.admin_emails ? 'ok' : ''}">
      ${s.smtp_host ? `<svg class="ic ok"><use href="#i-check"/></svg> Email server set up (${esc(s.smtp_host)}).` : '<svg class="ic warn"><use href="#i-alert"/></svg> Step 1: fill in <b>Email server settings</b> below (Gmail, Outlook / Microsoft 365, or your own domain).'}
      ${s.admin_emails ? ` Your reminders go to <b>${esc(s.admin_emails)}</b>.` : ' Step 2: enter <b>your email</b> under "Who gets reminders".'}
      Clients receive reminders at the email saved on their company profile.
    </div>
    <div class="grid g2">
    <div class="card"><h3>Who gets reminders & when</h3><form class="form" id="remF" style="grid-template-columns:1fr">
      <label class="inline"><input type="checkbox" name="reminders_enabled" ${s.reminders_enabled === '1' ? 'checked' : ''}> <b>Send reminders automatically every day</b></label>
      <label>Your email(s) – Wise Trucking Solutions<input name="admin_emails" value="${esc(s.admin_emails)}" placeholder="you@wisetrucking.ca, office@wisetrucking.ca"><span class="hint">You get one daily summary covering all clients</span></label>
      <label class="inline"><input type="checkbox" name="notify_admin" ${s.notify_admin !== '0' ? 'checked' : ''}> Send the daily summary to me</label>
      <label class="inline"><input type="checkbox" name="notify_clients" ${s.notify_clients !== '0' ? 'checked' : ''}> Send reminders to each client company's email</label>
      <label class="inline"><input type="checkbox" name="notify_client_updates" ${s.notify_client_updates !== '0' ? 'checked' : ''}> Email me when a client uploads or updates something in their portal</label>
      <label class="inline"><input type="checkbox" name="remind_expired" ${s.remind_expired !== '0' ? 'checked' : ''}> Keep reminding after a document has expired, every <input name="expired_repeat_days" type="number" min="1" style="width:70px" value="${esc(s.expired_repeat_days)}"> days</label>
      <div class="form" style="padding:0"><label>Send time<input type="time" name="send_time" value="${esc(s.send_time)}"></label>
      <label>Time zone<select name="timezone">${opts(['America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Halifax', 'America/St_Johns', 'America/Regina', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix'], s.timezone)}</select></label></div>
      <p class="hint" style="margin:0">Reminder days (90, 60, 30, 15, 7, 3, 1) are set on each document and can be changed per document.</p>
      ${isAdmin ? '<div class="form-actions"><button class="btn primary">Save</button></div>' : ''}</form></div>

    <div class="card"><h3>Email server settings</h3><form class="form" id="smtpF">
      <label class="full">Quick setup<select id="preset"><option value="">— Choose your email provider —</option><option value="gmail">Gmail / Google Workspace</option><option value="o365">Outlook.com / Microsoft 365</option><option value="yahoo">Yahoo</option><option value="custom">Other (from your host)</option></select>
        <span class="hint" id="presetHint"></span></label>
      <label>SMTP server<input name="smtp_host" value="${esc(s.smtp_host)}" placeholder="smtp.gmail.com"></label>
      <label>Port<input name="smtp_port" value="${esc(s.smtp_port)}"></label>
      <label>Username (email)<input name="smtp_user" value="${esc(s.smtp_user)}" autocomplete="off"></label>
      <label>Password / App password<input type="password" name="smtp_pass" value="${esc(s.smtp_pass)}" autocomplete="new-password"></label>
      <label>"From" email<input name="from_email" value="${esc(s.from_email)}" placeholder="Usually the same as username"></label>
      <label>"From" name<input name="from_name" value="${esc(s.from_name)}"></label>
      <label>Reply-to email (optional)<input name="reply_to" value="${esc(s.reply_to)}"></label>
      <label class="inline" style="align-self:end"><input type="checkbox" name="smtp_secure" ${s.smtp_secure === '1' ? 'checked' : ''}> Use SSL (port 465)</label>
      ${isAdmin ? `<div class="form-actions"><button class="btn primary">Save</button></div>
      <div class="full" style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:12px">
        <label style="flex:1">Send a test email to<input id="testTo" value="${esc(s.admin_emails)}"></label><button type="button" class="btn" id="testBtn">Send test</button></div>` : ''}
    </form></div></div>

    <div class="card"><h3><svg class="ic"><use href="#i-mail"/></svg> Email wording</h3>
      <p class="hint" style="margin-top:-6px">Change what your reminder emails say. These words fill in automatically:
        <b>{contact}</b> client contact name · <b>{company}</b> client company · <b>{business}</b> your business name · <b>{count}</b> number of items · <b>{expired}</b> number expired · <b>{date}</b> today's date.
        Leave a blank line to start a new paragraph. The table of documents is always added between the opening and the closing text.</p>
      <form class="form" id="tplF">
        <h4>Email to your clients</h4>
        <label class="full">Subject<input name="tpl_client_subject" value="${esc(s.tpl_client_subject)}"><span class="hint">"ACTION REQUIRED –" is added in front automatically when something has expired.</span></label>
        <label class="full">Opening text (above the table)<textarea name="tpl_client_intro" rows="4">${esc(s.tpl_client_intro)}</textarea></label>
        <label class="full">Closing text (below the table)<textarea name="tpl_client_closing" rows="3">${esc(s.tpl_client_closing)}</textarea></label>
        <h4>Daily summary to you</h4>
        <label class="full">Subject<input name="tpl_admin_subject" value="${esc(s.tpl_admin_subject)}"></label>
        <label class="full">Opening text (above the table)<textarea name="tpl_admin_intro" rows="3">${esc(s.tpl_admin_intro)}</textarea></label>
        <label class="full">Closing text (below the table)<textarea name="tpl_admin_closing" rows="3">${esc(s.tpl_admin_closing)}</textarea></label>
        <h4>Signature (both emails)</h4>
        <label class="full">Signature<textarea name="tpl_signature" rows="3">${esc(s.tpl_signature)}</textarea></label>
        <div class="form-actions" style="flex-wrap:wrap">
          <button type="button" class="btn" id="tplReset">Reset to default wording</button>
          <button type="button" class="btn" data-prev="client">Preview client email</button>
          <button type="button" class="btn" data-prev="admin">Preview my email</button>
          ${isAdmin ? '<button class="btn primary">Save wording</button>' : ''}
        </div>
      </form></div>

    <div class="card"><h3>Reminders due today (not yet sent) ${isAdmin ? '<button class="btn primary sm" id="runBtn">Send these now</button>' : ''}</h3>
      <p class="hint" style="margin-top:-6px">Last automatic run: ${s.last_run ? new Date(s.last_run).toLocaleString() : 'not yet'}${s.last_error ? ` · <span style="color:var(--red)">${esc(s.last_error)}</span>` : ''}</p>
      ${preview.length ? `<div class="tw"><table class="t"><tr><th>Status</th><th>Company</th><th>Document</th><th>Belongs to</th><th>Date</th><th>To you</th><th>To client</th></tr>
      ${preview.map(i => `<tr><td>${badge(i.time_status)} ${daysTxt(i)}</td><td>${esc(i.company_name)}</td><td>${esc(i.doc_type)}</td><td>${esc(i.entity_name)}</td><td>${fmtDate(i.due_date)}</td>
        <td>${i.needAdmin ? '<svg class="ic"><use href="#i-mail"/></svg>' : '—'}</td><td>${i.needClient ? '<svg class="ic"><use href="#i-mail"/></svg> ' + esc(i.client_to) : '<span class="muted">—</span>'}</td></tr>`).join('')}</table></div>` : '<div class="empty">Nothing waiting – everything due today has already been emailed.</div>'}</div>

    <div class="card"><h3>Sent reminder log</h3>${log.length ? `<div class="tw" style="max-height:420px"><table class="t"><tr><th>Sent</th><th>Company</th><th>Document</th><th>Audience</th><th>Recipients</th><th>Result</th></tr>
      ${log.map(l => `<tr><td>${esc(new Date(l.sent_at.replace(' ', 'T') + 'Z').toLocaleString())}</td><td>${esc(l.company_name || '')}</td><td>${esc(l.doc_type || '(deleted)')}</td><td>${l.audience === 'admin' ? 'You' : 'Client'}</td>
      <td style="font-size:12px">${esc(l.recipients)}</td><td>${l.status === 'sent' ? '<svg class="ic ok"><use href="#i-check"/></svg> Sent' : '<svg class="ic bad"><use href="#i-x"/></svg> ' + esc(l.error || '')}</td></tr>`).join('')}</table></div>` : '<div class="empty">No reminder emails have been sent yet.</div>'}</div>`;

  const save = async (form) => {
    const o = readForm(form);
    for (const k of ['reminders_enabled', 'notify_admin', 'notify_clients', 'remind_expired', 'smtp_secure', 'notify_client_updates']) if (k in o) o[k] = o[k] ? '1' : '0';
    await api('/api/settings', { method: 'PUT', body: o }); toast('Settings saved');
  };
  $('#remF').onsubmit = async e => { e.preventDefault(); try { await save(e.target); route(); } catch (err) { fail(err); } };
  $('#smtpF').onsubmit = async e => { e.preventDefault(); try { await save(e.target); route(); } catch (err) { fail(err); } };
  const TPL_DEFAULT = {"tpl_admin_subject": "Compliance reminder: {count} item(s) need attention \u2013 {date}", "tpl_admin_intro": "Good morning,\n\nThe following {count} compliance item(s) need attention today. {expired} of them have already expired.", "tpl_admin_closing": "Please follow up with each client and update the records in Wise Compliance Manager once the renewals are received.", "tpl_client_subject": "Compliance reminder for {company}: {count} item(s) need renewal", "tpl_client_intro": "Hello {contact},\n\nThis is a friendly reminder from {business}. The following compliance item(s) for {company} are expiring soon or have expired:", "tpl_client_closing": "Please renew these items before the due date to keep your company compliant and avoid fines or out-of-service orders. Once renewed, send us a copy by replying to this email.", "tpl_signature": "Thank you,\n{business}\nSafety & Compliance Department"};
  $('#tplF').onsubmit = async e => { e.preventDefault(); try { await api('/api/settings', { method: 'PUT', body: readForm(e.target) }); toast('Email wording saved – used from the next reminder'); } catch (err) { fail(err); } };
  $('#tplReset').onclick = () => { const f = $('#tplF'); for (const [k, v] of Object.entries(TPL_DEFAULT)) f[k].value = v; toast('Default wording restored – click Save wording to keep it'); };
  $$('[data-prev]').forEach(b => b.onclick = async () => {
    try {
      const r = await api('/api/reminders/preview-email', { method: 'POST', body: { ...readForm($('#tplF')), audience: b.dataset.prev } });
      openModal('Preview – ' + (b.dataset.prev === 'client' ? 'email to your client' : 'your daily summary'),
        `<div style="font-size:13px;margin-bottom:10px"><b>Subject:</b> ${esc(r.subject)}</div><div class="email-prev"></div><p class="hint">Sample data shown. Not saved until you click Save wording.</p>`);
      $('.email-prev').innerHTML = r.html.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
    } catch (err) { fail(err); }
  });
  const P = {
    gmail: ['smtp.gmail.com', '465', 1, 'Gmail needs an <b>App Password</b>: Google Account → Security → 2-Step Verification → App passwords. Use that 16-character code here, not your normal password.'],
    o365: ['smtp.office365.com', '587', 0, 'Use your full Microsoft email and password. Your Microsoft 365 admin may need to turn on "Authenticated SMTP" for this mailbox.'],
    yahoo: ['smtp.mail.yahoo.com', '465', 1, 'Yahoo needs an App Password: Account Security → Generate app password.'],
    custom: ['', '587', 0, 'Get the SMTP server, port and login from your website/email host.']
  };
  $('#preset').onchange = e => {
    const v = P[e.target.value]; if (!v) return; const f = $('#smtpF');
    if (v[0]) f.smtp_host.value = v[0]; f.smtp_port.value = v[1]; f.smtp_secure.checked = !!v[2]; $('#presetHint').innerHTML = v[3];
  };
  if ($('#testBtn')) $('#testBtn').onclick = async e => {
    e.target.disabled = true;
    try { await save($('#smtpF')); await api('/api/reminders/test', { method: 'POST', body: { to: $('#testTo').value } }); toast('Test email sent – check your inbox (and spam folder)'); }
    catch (err) { fail(err); } finally { e.target.disabled = false; }
  };
  if ($('#runBtn')) $('#runBtn').onclick = async e => {
    if (!preview.length) return toast('Nothing to send right now');
    if (!confirm(`Send reminder emails now for ${preview.length} item(s)?`)) return;
    e.target.disabled = true;
    try {
      const r = await api('/api/reminders/run', { method: 'POST' });
      toast(r.errors.length ? 'Some emails failed: ' + r.errors.join('; ') : `${r.emails.length} email(s) sent`, r.errors.length > 0);
      route();
    } catch (err) { fail(err); e.target.disabled = false; }
  };
}

async function vSettings() {
  const s = await api('/api/settings');
  const isAdmin = S.user.role === 'admin';
  const users = isAdmin ? await api('/api/users') : [];
  view.innerHTML = `<div class="grid g2">
    ${CLIENT() ? '' : `<div class="card"><h3>Branding</h3><form class="form" id="brF" style="grid-template-columns:1fr">
      <label>Business name<input name="business_name" value="${esc(s.business_name)}"></label>
      <label>Application name<input name="app_name" value="${esc(s.app_name)}"></label>
      <label>App web address<input name="app_url" value="${esc(s.app_url || '')}" placeholder="https://compliance.wisetrucking.ca"><span class="hint">The address clients use to sign in. It is added to login emails and reminder emails. Needed for client logins.</span></label>
      ${isAdmin ? '<div class="form-actions"><button class="btn primary">Save</button></div>' : ''}</form>
      <div style="display:flex;gap:12px;align-items:center;margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
        ${s.logo ? '<img src="/brand-logo?' + Date.now() + '" style="height:60px;border:1px solid var(--line);border-radius:6px;padding:4px;background:#fff">' : '<span class="muted">No logo uploaded</span>'}
        ${isAdmin ? '<label class="btn">Upload company logo<input type="file" id="logoIn" accept=".png,.jpg,.jpeg" hidden></label>' : ''}</div>
      <p class="hint">The logo appears in the app and at the top of every reminder email.</p></div>`}
    <div class="card"><h3>Change my password</h3><form class="form" id="pwF" style="grid-template-columns:1fr">
      <label>Current password<input type="password" name="current" required></label><label>New password (min 8)<input type="password" name="next" required minlength="8"></label>
      <div class="form-actions"><button class="btn primary">Change password</button></div></form></div></div>
    ${isAdmin ? `<div class="card"><h3>Backup &amp; restore</h3>
      <p style="margin-top:0">A backup is one <b>.zip</b> file with all your companies, drivers, trucks, trailers, documents, uploaded files, logins and settings.
      Use it to keep a safe copy, or to <b>move your data</b> from your computer to the online app.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <a class="btn primary" href="/api/backup"><svg class="ic"><use href="#i-download"/></svg> Download backup</a>
        <label class="btn">Restore from backup…<input type="file" id="restoreIn" accept=".zip" hidden></label>
      </div>
      <p class="hint">Restore <b>replaces everything</b> in this app with the backup. After restoring, sign in with a login from the backup. The data that was here before is kept in a "before-restore" folder on the server.</p></div>` : ''}
    ${isAdmin ? `<div class="card"><h3>User logins <button class="btn sm primary" id="addUser">+ Add user</button></h3><div class="tw"><table class="t"><tr><th>Name</th><th>Email</th><th>Role</th><th>Company</th><th></th></tr>
      ${users.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${{ admin: 'Wise administrator', staff: 'Wise compliance staff', client: 'Client' }[u.role]}</td><td>${u.company_id ? `<a href="#/company/${u.company_id}">${esc(u.company_name || '')}</a>` : ''}</td>
      <td>${u.id !== S.user.id ? `<div class="actions"><button class="btn sm" data-reset="${u.id}" data-email="${esc(u.email)}">Reset password</button><button class="btn sm danger" data-del-user="${u.id}">Remove</button></div>` : '<span class="muted">you</span>'}</td></tr>`).join('')}</table></div>
      <p class="hint">Wise staff can manage all companies but cannot change settings. Client logins only see their own company.</p></div>` : ''}`;
  if (isAdmin) {
    $('#brF').onsubmit = async e => { e.preventDefault(); try { await api('/api/settings', { method: 'PUT', body: readForm(e.target) }); await loadBrand(); toast('Saved'); } catch (err) { fail(err); } };
    $('#logoIn').onchange = async e => { const fd = new FormData(); fd.append('logo', e.target.files[0]); try { await api('/api/settings/logo', { method: 'POST', body: fd }); await loadBrand(); toast('Logo uploaded'); route(); } catch (err) { fail(err); } };
    $('#addUser').onclick = () => loginForm({});
    $('#restoreIn').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      if (!confirm(`Replace ALL data in this app with the backup "${f.name}"? This cannot be undone from inside the app.`)) { e.target.value = ''; return; }
      const fd = new FormData(); fd.append('backup', f);
      openModal('Restoring backup', '<p>Uploading and restoring – please wait. Do not close this page.</p>', false);
      try {
        const r = await api('/api/restore', { method: 'POST', body: fd });
        $('#modalBody').innerHTML = `<p>Backup restored (${r.files} file(s)). The app is restarting…</p>`;
        for (let i = 0; i < 60; i++) { await new Promise(ok => setTimeout(ok, 2000)); try { const x = await fetch('/healthz'); if (x.ok) break; } catch {} }
        location.hash = ''; location.reload();
      } catch (err) { closeModal(); fail(err); e.target.value = ''; }
    };
    $$('[data-reset]').forEach(b => b.onclick = () => resetLogin(b.dataset.reset, b.dataset.email));
    $$('[data-del-user]').forEach(b => b.onclick = async () => { if (!confirm('Remove this user?')) return; await api('/api/users/' + b.dataset.delUser, { method: 'DELETE' }); route(); });
  }
  $('#pwF').onsubmit = async e => { e.preventDefault(); try { await api('/api/password', { method: 'POST', body: readForm(e.target) }); toast('Password changed'); e.target.reset(); } catch (err) { fail(err); } };
}

/* ---------- router ---------- */
async function route() {
  if (!S.user) return;
  const h = location.hash.slice(2) || 'dashboard';
  const [pathPart, query] = h.split('?');
  const p = Object.fromEntries(new URLSearchParams(query || ''));
  const [r, id] = pathPart.split('/');
  S.charts.forEach(c => c.destroy()); S.charts = []; DOCS = new Map();
  if (CLIENT() && ['companies', 'reminders'].includes(r)) { location.hash = '#/dashboard'; return; }
  if (CLIENT() && r === 'company' && String(id) !== String(S.user.company_id)) { location.hash = '#/company/' + S.user.company_id; return; }
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.r === r || (r === 'company' && a.dataset.r === (CLIENT() ? 'mycompany' : 'companies'))));
  $('#sidebar').classList.remove('open');
  $('#pageTitle').textContent = id && ASSETS[r] ? ASSETS[r].one + ' Profile' : (TITLES[r] || 'Dashboard');
  view.innerHTML = '<div class="empty">Loading…</div>';
  try {
    S.meta = await api('/api/meta');
    $('#todayLbl').textContent = 'Today: ' + fmtDate(S.meta.today);
    await loadCompanies();
    if (r === 'dashboard') await vDashboard(p);
    else if (r === 'companies') await vCompanies(p);
    else if (r === 'company') await vCompany(id, p);
    else if (r === 'authority') await vDocs('authority', p);
    else if (r === 'permits') await vDocs('permit', p);
    else if (r === 'tracker') await vDocs(p.module || '', p, true);
    else if (ASSETS[r] && id) await vAsset(r, id, p);
    else if (ASSETS[r]) await assetList(r, p);
    else if (r === 'renewals') await vRenewals(p);
    else if (r === 'reminders') await vReminders(p);
    else if (r === 'settings') await vSettings(p);
    else if (r === 'activity') await vActivity(p);
    else location.hash = '#/dashboard';
  } catch (e) { view.innerHTML = `<div class="notice err">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

/* ---------- boot ---------- */
async function loadBrand() {
  const b = await api('/api/public-settings');
  document.title = b.app_name;
  $('#brandName').textContent = b.business_name; $('#brandName').classList.toggle('hidden', !!b.logo); $('#brandApp').textContent = b.app_name;
  $('#loginTitle').textContent = b.app_name; $('#loginSub').textContent = b.business_name;
  for (const img of [$('#brandLogo'), $('#loginLogo')]) { if (b.logo) { img.src = '/brand-logo?' + Date.now(); img.classList.remove('hidden'); } else img.classList.add('hidden'); }
}
function showLogin() { S.user = null; $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#loginErr').textContent = '';
  try { await api('/api/login', { method: 'POST', body: readForm(e.target) }); await start(); } catch (err) { $('#loginErr').textContent = err.message; }
};
$('#logout').onclick = async e => { e.preventDefault(); await api('/api/logout', { method: 'POST' }); showLogin(); };
$('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
async function start() {
  try { S.user = await api('/api/me'); } catch { return showLogin(); }
  $('#userName').textContent = S.user.name + (CLIENT() ? ' · ' + (S.user.company_name || '') : '');
  const cl = CLIENT();
  $$('#nav a[data-r=companies], #nav a[data-r=reminders]').forEach(a => a.classList.toggle('hidden', cl));
  $('#navMyCo').classList.toggle('hidden', !cl);
  if (cl) $('#navMyCo').href = '#/company/' + S.user.company_id;
  if (!cl) { try { S.appUrl = (await api('/api/settings')).app_url; } catch { S.appUrl = ''; } }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  route();
}
loadBrand().catch(() => {}).finally(start);
