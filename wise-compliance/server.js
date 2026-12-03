// Wise Compliance Manager – server
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { db, DB_PATH, DATA_DIR, UPLOAD_DIR, getSettings, setSetting } = require('./db');
const AdmZip = require('adm-zip');
const { STATUS, todayStr, enrich, worst } = require('./status');
const reminders = require('./reminders');

const PORT = process.env.PORT || 3000;

// Wise Trucking Solutions logo is installed as the default brand logo (can be replaced in Settings)
{
  const s = getSettings();
  const src = path.join(__dirname, 'public', 'wise-logo.png');
  if (!s.logo && fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(UPLOAD_DIR, 'wise-logo.png'));
    setSetting('logo', 'wise-logo.png');
  }
}
const app = express();
app.set('trust proxy', 1); // correct https detection when hosted online (Render etc.)
app.use(express.json({ limit: '2mb' }));
app.get('/healthz', (req, res) => res.send('ok'));

/* ---------------- Auth ---------------- */
function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPw(pw, stored) {
  const [salt, h] = String(stored).split(':');
  const c = crypto.scryptSync(pw, salt, 64);
  const hb = Buffer.from(h, 'hex');
  return hb.length === c.length && crypto.timingSafeEqual(c, hb);
}
if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) {
  const email = (process.env.ADMIN_EMAIL || 'admin@wisetrucking.ca').toLowerCase();
  const pw = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,?)').run('Administrator', email, hashPw(pw), 'admin');
  console.log(`Created first admin login: ${email} / ${pw}  (change it in Settings)`);
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
function currentUser(req) {
  const t = cookies(req).wcm_session;
  if (!t) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token=?').get(t);
  if (!s || s.expires_at < Date.now()) return null;
  return db.prepare(`SELECT u.id,u.name,u.email,u.role,u.company_id,c.legal_name AS company_name, c.active AS company_active
    FROM users u LEFT JOIN companies c ON c.id=u.company_id WHERE u.id=?`).get(s.user_id);
}
function auth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Please sign in' });
  req.user = u; next();
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' });
  next();
}

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase().trim());
  if (!u || !checkPw(String(password || ''), u.password_hash)) return res.status(401).json({ error: 'Wrong email or password' });
  if (u.role === 'client') {
    const c = db.prepare('SELECT active FROM companies WHERE id=?').get(u.company_id);
    if (!c || !c.active) return res.status(403).json({ error: 'This client account is not active. Please contact Wise Trucking Solutions.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,expires_at) VALUES (?,?,?)').run(token, u.id, Date.now() + 14 * 864e5);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  res.setHeader('Set-Cookie', `wcm_session=${token}; HttpOnly; Path=/; Max-Age=${14 * 86400}; SameSite=Lax${req.secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  const t = cookies(req).wcm_session;
  if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(t);
  res.setHeader('Set-Cookie', 'wcm_session=; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/public-settings', (req, res) => {
  const s = getSettings();
  res.json({ business_name: s.business_name, app_name: s.app_name, logo: s.logo });
});
app.get('/brand-logo', (req, res) => {
  const s = getSettings();
  const f = s.logo && path.join(UPLOAD_DIR, path.basename(s.logo));
  if (!f || !fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
});

app.use('/api', auth);
app.get('/api/me', (req, res) => res.json(req.user));

/* ---------------- Client portal permissions ----------------
   Client logins see and update ONLY their own company. They cannot delete anything,
   see other companies, or change settings, reminders or users. */
const CLIENT_ALLOWED = [
  ['GET', /^\/api\/(me|meta|dashboard|documents|documents\.csv|renewals|companies|drivers|trucks|trailers|activity)$/],
  ['GET', /^\/api\/(companies|drivers|trucks|trailers)\/\d+$/],
  ['GET', /^\/api\/documents\/\d+\/history$/],
  ['GET', /^\/api\/files\/[^/]+$/],
  ['POST', /^\/api\/(documents|drivers|trucks|trailers|password|logout)$/],
  ['PUT', /^\/api\/(documents|drivers|trucks|trailers)\/\d+$/],
  ['POST', /^\/api\/documents\/\d+\/(renew|pending)$/]
];
const isClient = req => req.user && req.user.role === 'client';
function forbid() { const e = new Error('You do not have access to this record'); e.status = 403; throw e; }
function own(req, companyId) { if (isClient(req) && String(companyId) !== String(req.user.company_id)) forbid(); }
app.use('/api', (req, res, next) => {
  if (!isClient(req)) return next();
  const p = req.baseUrl + req.path;
  if (!CLIENT_ALLOWED.some(([m, re]) => m === req.method && re.test(p))) return res.status(403).json({ error: 'Not available for client accounts' });
  if (req.method === 'GET') req.query.company_id = String(req.user.company_id);
  next();
});
function logActivity(req, companyId, action, details) {
  db.prepare('INSERT INTO activity(user_id,user_name,role,company_id,action,details) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, req.user.name, req.user.role, companyId, action, details);
  if (isClient(req)) {
    const c = db.prepare('SELECT legal_name FROM companies WHERE id=?').get(companyId);
    reminders.notifyClientUpdate({ user: req.user, company: c?.legal_name || '', action, details }).catch(e => console.error('[client update email]', e.message));
  }
}
function docLabel(d) {
  const name = d.entity_type === 'driver' ? db.prepare('SELECT full_name n FROM drivers WHERE id=?').get(d.entity_id)?.n
    : d.entity_type === 'truck' ? 'Truck ' + (db.prepare('SELECT unit_number n FROM trucks WHERE id=?').get(d.entity_id)?.n || '')
    : d.entity_type === 'trailer' ? 'Trailer ' + (db.prepare('SELECT unit_number n FROM trailers WHERE id=?').get(d.entity_id)?.n || '') : null;
  return `"${d.doc_type}"${name ? ' for ' + name : ''}`;
}

/* ---------------- Uploads ---------------- */
const ALLOWED = ['.pdf', '.jpg', '.jpeg', '.png'];
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, f, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + path.extname(f.originalname).toLowerCase())
});
const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, f, cb) => ALLOWED.includes(path.extname(f.originalname).toLowerCase())
    ? cb(null, true) : cb(new Error('Only PDF, JPG, JPEG and PNG files are allowed'))
});
const imgUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, f, cb) => ['.jpg', '.jpeg', '.png'].includes(path.extname(f.originalname).toLowerCase())
    ? cb(null, true) : cb(new Error('Logo must be JPG or PNG'))
});
function removeFile(name) {
  if (name) fs.unlink(path.join(UPLOAD_DIR, path.basename(name)), () => {});
}
app.get('/api/files/:name', (req, res) => {
  const f = path.join(UPLOAD_DIR, path.basename(req.params.name));
  if (!fs.existsSync(f)) return res.status(404).json({ error: 'File not found' });
  const doc = db.prepare('SELECT file_name, company_id FROM documents WHERE file_path=? UNION SELECT file_name, company_id FROM renewals WHERE file_path=?').get(req.params.name, req.params.name);
  if (isClient(req)) {
    const logoOf = db.prepare('SELECT id FROM companies WHERE logo=?').get(req.params.name);
    const cid = doc ? doc.company_id : logoOf?.id;
    if (String(cid) !== String(req.user.company_id)) return res.status(403).json({ error: 'You do not have access to this file' });
  }
  if (doc && req.query.download) res.download(f, doc.file_name);
  else res.sendFile(f);
});

/* ---------------- Generic CRUD helpers ---------------- */
const FIELDS = {
  companies: ['legal_name', 'dba_name', 'address', 'city', 'province', 'postal', 'country', 'usdot', 'mc', 'cvor', 'cra_bn', 'ein', 'scac',
    'irp_account', 'ifta_account', 'cbsa_code', 'carm_info', 'insurance_provider', 'insurance_policy', 'contact_person', 'email', 'phone',
    'notify_emails', 'reminders_enabled', 'notes', 'active'],
  drivers: ['company_id', 'full_name', 'dob', 'phone', 'email', 'address', 'licence_number', 'licence_jurisdiction', 'licence_class', 'hire_date', 'employment_status', 'notes'],
  trucks: ['company_id', 'unit_number', 'vin', 'year', 'make', 'model', 'plate', 'jurisdiction', 'registration_jurisdiction', 'irp_account', 'vehicle_type', 'ownership', 'insurance_info', 'status', 'notes'],
  trailers: ['company_id', 'unit_number', 'vin', 'year', 'make', 'plate', 'jurisdiction', 'ownership', 'assigned_truck_id', 'status', 'notes'],
  documents: ['company_id', 'module', 'entity_type', 'entity_id', 'category', 'doc_type', 'doc_number', 'issuing_authority', 'country', 'jurisdiction',
    'date_type', 'issue_date', 'due_date', 'reminder_days', 'notify_client', 'workflow', 'pending_since', 'pending_notes', 'notes',
    'responsible_person', 'responsible_email', 'ifta_year', 'ifta_quarter', 'filing_status', 'submission_date', 'confirmation_number', 'payment_status']
};
const REQUIRED = { companies: ['legal_name'], drivers: ['company_id', 'full_name'], trucks: ['company_id', 'unit_number'], trailers: ['company_id', 'unit_number'], documents: ['company_id', 'doc_type', 'module'] };
const ENTITY_OF = { drivers: 'driver', trucks: 'truck', trailers: 'trailer' };

function pick(kind, body) {
  const o = {};
  for (const f of FIELDS[kind]) if (f in body) {
    let v = body[f];
    if (v === '' || v === undefined || v === 'null') v = null;
    if (typeof v === 'boolean') v = v ? 1 : 0;
    o[f] = v;
  }
  return o;
}
function validate(kind, o, isNew) {
  for (const f of REQUIRED[kind]) if (isNew && (o[f] == null || o[f] === '')) throw new Error(`${f.replace(/_/g, ' ')} is required`);
}
function insert(table, o) {
  const keys = Object.keys(o);
  return db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map(k => o[k])).lastInsertRowid;
}
function update(table, id, o) {
  const keys = Object.keys(o);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`).run(...keys.map(k => o[k]), id);
}
const wrap = fn => (req, res) => {
  try {
    const r = fn(req, res);
    if (r instanceof Promise) r.catch(e => res.status(e.status || 400).json({ error: e.message }));
  } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
};

/* ---------------- Documents with computed status ---------------- */
const DOC_SQL = `
SELECT d.*, c.legal_name AS company_name, c.country AS company_country, c.active AS company_active,
  CASE d.entity_type
    WHEN 'driver'  THEN (SELECT full_name FROM drivers WHERE id=d.entity_id)
    WHEN 'truck'   THEN 'Truck ' || (SELECT unit_number FROM trucks WHERE id=d.entity_id)
    WHEN 'trailer' THEN 'Trailer ' || (SELECT unit_number FROM trailers WHERE id=d.entity_id)
    ELSE c.legal_name END AS entity_name,
  (SELECT MAX(renewed_on) FROM renewals r WHERE r.document_id=d.id) AS last_renewed
FROM documents d JOIN companies c ON c.id = d.company_id`;

function allDocs() {
  const t = todayStr(getSettings().timezone);
  return db.prepare(DOC_SQL).all().map(d => enrich(d, t));
}
function matchCountry(docCountry, companyCountry, want) {
  if (!want) return true;
  const c = docCountry || companyCountry || '';
  return c === want || c === 'Both';
}
function filterDocs(docs, q) {
  const s = q.q ? String(q.q).toLowerCase() : '';
  return docs.filter(d => {
    if (q.company_id && String(d.company_id) !== String(q.company_id)) return false;
    if (q.module && d.module !== q.module) return false;
    if (q.entity_type && d.entity_type !== q.entity_type) return false;
    if (q.entity_id && String(d.entity_id) !== String(q.entity_id)) return false;
    if (q.category && d.category !== q.category) return false;
    if (!matchCountry(d.country, d.company_country, q.country)) return false;
    if (q.include_inactive !== '1' && !d.company_active && !q.company_id) return false;
    if (q.status) {
      const list = String(q.status).split(',');
      if (!list.includes(d.status) && !list.includes(d.time_status)) return false;
    }
    if (q.period) {
      if (q.period === 'expired') { if (d.time_status !== 'EXPIRED') return false; }
      else { const n = +q.period; if (d.days_left == null || d.days_left < 0 || d.days_left > n || d.workflow === 'not_applicable') return false; }
    }
    if (s && ![d.doc_type, d.doc_number, d.company_name, d.entity_name, d.jurisdiction, d.category, d.issuing_authority].join(' ').toLowerCase().includes(s)) return false;
    return true;
  });
}
function sortDocs(docs) {
  return docs.sort((a, b) => (STATUS[a.time_status].rank - STATUS[b.time_status].rank) || ((a.days_left ?? 1e9) - (b.days_left ?? 1e9)));
}

app.get('/api/documents', wrap((req, res) => res.json(sortDocs(filterDocs(allDocs(), req.query)))));

app.get('/api/documents.csv', wrap((req, res) => {
  const docs = sortDocs(filterDocs(allDocs(), req.query));
  const cols = ['status', 'days_left', 'company_name', 'module', 'category', 'entity_name', 'doc_type', 'doc_number', 'issuing_authority', 'country', 'jurisdiction', 'date_type', 'issue_date', 'due_date', 'responsible_person', 'notes'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const body = [cols.join(','), ...docs.map(d => cols.map(c => q(c === 'status' ? STATUS[d.status].label : d[c])).join(','))].join('\r\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="compliance-report-${todayStr()}.csv"`);
  res.send('﻿' + body);
}));

function checkEntity(o) {
  if (!o.entity_type || o.entity_type === 'company') return;
  const t = { driver: 'drivers', truck: 'trucks', trailer: 'trailers' }[o.entity_type];
  const e = db.prepare(`SELECT company_id FROM ${t} WHERE id=?`).get(o.entity_id);
  if (!e || String(e.company_id) !== String(o.company_id)) throw new Error('That ' + o.entity_type + ' does not belong to this company');
}
function docFromBody(body, isNew) {
  const o = pick('documents', body);
  if (o.date_type === 'none') o.due_date = null; // never invent a date
  if (o.module) {
    o.entity_type = { driver: 'driver', truck: 'truck', trailer: 'trailer' }[o.module] || 'company';
    if (o.entity_type === 'company') o.entity_id = null;
    else if (isNew && !o.entity_id) throw new Error('Choose which ' + o.entity_type + ' this document belongs to');
  }
  if (o.date_type && o.date_type !== 'none' && 'due_date' in o && !o.due_date && o.workflow !== 'not_applicable')
    throw new Error('Enter the date, or choose "No Expiry Date"');
  return o;
}
app.post('/api/documents', upload.single('file'), wrap((req, res) => {
  if (isClient(req)) req.body.company_id = String(req.user.company_id);
  const o = docFromBody(req.body, true);
  validate('documents', o, true);
  checkEntity(o);
  if (req.file) { o.file_path = req.file.filename; o.file_name = req.file.originalname; }
  const id = insert('documents', o);
  logActivity(req, o.company_id, 'Added document', `Added ${docLabel(o)}${o.due_date ? ' – date ' + o.due_date : ''}${req.file ? ' (file uploaded)' : ''}`);
  res.json({ id });
}));
app.put('/api/documents/:id', upload.single('file'), wrap((req, res) => {
  const old = db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
  if (!old) throw new Error('Document not found');
  own(req, old.company_id);
  if (isClient(req)) req.body.company_id = String(req.user.company_id);
  const o = docFromBody(req.body, false);
  checkEntity({ ...old, ...o, company_id: o.company_id ?? old.company_id, entity_type: o.entity_type ?? old.entity_type, entity_id: (o.entity_type ?? old.entity_type) === 'company' ? null : (o.entity_id ?? old.entity_id) });
  if (req.file) { o.file_path = req.file.filename; o.file_name = req.file.originalname; }
  if (req.body.remove_file === '1' && !req.file) { o.file_path = null; o.file_name = null; }
  o.updated_at = new Date().toISOString();
  update('documents', old.id, o);
  if ((req.file || req.body.remove_file === '1') && old.file_path && !db.prepare('SELECT 1 FROM renewals WHERE file_path=?').get(old.file_path)) removeFile(old.file_path);
  const chg = [];
  if (o.due_date !== undefined && (o.due_date || null) !== (old.due_date || null)) chg.push(`date ${old.due_date || '—'} → ${o.due_date || '—'}`);
  if (o.doc_number !== undefined && (o.doc_number || null) !== (old.doc_number || null)) chg.push('number changed');
  if (req.file) chg.push('new file uploaded');
  logActivity(req, old.company_id, req.file ? 'Uploaded file' : 'Updated document', `Updated ${docLabel(old)}${chg.length ? ': ' + chg.join(', ') : ''}`);
  res.json({ ok: true });
}));
app.delete('/api/documents/:id', wrap((req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
  if (!d) throw new Error('Not found');
  const files = db.prepare('SELECT file_path FROM renewals WHERE document_id=?').all(d.id).map(r => r.file_path);
  db.prepare('DELETE FROM documents WHERE id=?').run(d.id);
  [d.file_path, ...files].forEach(removeFile);
  res.json({ ok: true });
}));

// Module 9 – Renewal management
app.post('/api/documents/:id/renew', upload.single('file'), wrap((req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
  if (!d) throw new Error('Document not found');
  own(req, d.company_id);
  const b = req.body;
  if (d.date_type !== 'none' && !b.new_due_date) throw new Error('Enter the new date');
  const s = getSettings();
  const tx = db.transaction(() => {
    insert('renewals', {
      document_id: d.id, company_id: d.company_id, renewed_on: b.renewed_on || todayStr(s.timezone), renewed_by: req.user.name,
      old_doc_number: d.doc_number, new_doc_number: b.new_doc_number || d.doc_number,
      old_issue_date: d.issue_date, new_issue_date: b.new_issue_date || null,
      old_due_date: d.due_date, new_due_date: b.new_due_date || null,
      file_path: req.file ? req.file.filename : d.file_path, file_name: req.file ? req.file.originalname : d.file_name,
      notes: b.notes || null
    });
    const upd = { issue_date: b.new_issue_date || d.issue_date, due_date: d.date_type === 'none' ? null : b.new_due_date, doc_number: b.new_doc_number || d.doc_number,
      workflow: 'active', pending_since: null, pending_notes: null, updated_at: new Date().toISOString() };
    if (req.file) { upd.file_path = req.file.filename; upd.file_name = req.file.originalname; }
    if (b.filing_status) upd.filing_status = b.filing_status;
    if (b.confirmation_number) upd.confirmation_number = b.confirmation_number;
    if (b.payment_status) upd.payment_status = b.payment_status;
    if (b.submission_date) upd.submission_date = b.submission_date;
    update('documents', d.id, upd);
  });
  tx();
  logActivity(req, d.company_id, 'Renewed document', `Renewed ${docLabel(d)} – new date ${b.new_due_date || 'n/a'}${req.file ? ' (renewed file uploaded)' : ''}`);
  res.json({ ok: true });
}));
app.post('/api/documents/:id/pending', wrap((req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
  if (!d) throw new Error('Document not found');
  own(req, d.company_id);
  const on = req.body.pending !== false;
  logActivity(req, d.company_id, on ? 'Marked pending' : 'Cleared pending', `${on ? 'Renewal applied for' : 'Pending flag cleared on'} ${docLabel(d)}${on && req.body.pending_notes ? ' – ' + req.body.pending_notes : ''}`);
  update('documents', req.params.id, on
    ? { workflow: 'pending_renewal', pending_since: req.body.pending_since || todayStr(getSettings().timezone), pending_notes: req.body.pending_notes || null }
    : { workflow: 'active', pending_since: null, pending_notes: null });
  res.json({ ok: true });
}));
app.get('/api/documents/:id/history', wrap((req, res) => {
  const d = db.prepare('SELECT company_id FROM documents WHERE id=?').get(req.params.id);
  if (!d) throw new Error('Document not found');
  own(req, d.company_id);
  res.json({
    renewals: db.prepare('SELECT * FROM renewals WHERE document_id=? ORDER BY renewed_on DESC, id DESC').all(req.params.id),
    reminders: db.prepare('SELECT * FROM reminder_log WHERE document_id=? ORDER BY id DESC LIMIT 50').all(req.params.id)
  });
}));
app.get('/api/renewals', wrap((req, res) => {
  const where = req.query.company_id ? 'WHERE r.company_id=?' : '';
  const args = req.query.company_id ? [req.query.company_id] : [];
  res.json(db.prepare(`SELECT r.*, d.doc_type, d.module, c.legal_name AS company_name,
      CASE d.entity_type WHEN 'driver' THEN (SELECT full_name FROM drivers WHERE id=d.entity_id)
        WHEN 'truck' THEN 'Truck ' || (SELECT unit_number FROM trucks WHERE id=d.entity_id)
        WHEN 'trailer' THEN 'Trailer ' || (SELECT unit_number FROM trailers WHERE id=d.entity_id) ELSE c.legal_name END AS entity_name
    FROM renewals r JOIN documents d ON d.id=r.document_id JOIN companies c ON c.id=d.company_id ${where}
    ORDER BY r.renewed_on DESC, r.id DESC LIMIT 300`).all(...args));
}));

/* ---------------- Companies ---------------- */
function docSummary(docs) {
  const counts = {};
  for (const k of Object.keys(STATUS)) counts[k] = 0;
  for (const d of docs) { counts[d.time_status]++; if (d.workflow === 'pending_renewal') counts.PENDING_RENEWAL++; }
  const ws = worst(docs.map(d => d.time_status).filter(s => !['NO_EXPIRY', 'NOT_APPLICABLE'].includes(s)));
  return { total: docs.length, counts, worst: ws || (docs.length ? 'VALID' : null) };
}
app.get('/api/companies', wrap((req, res) => {
  const docs = allDocs();
  const rows = db.prepare(`SELECT c.*,
     (SELECT COUNT(*) FROM drivers WHERE company_id=c.id) drivers,
     (SELECT COUNT(*) FROM trucks WHERE company_id=c.id) trucks,
     (SELECT COUNT(*) FROM trailers WHERE company_id=c.id) trailers
     FROM companies c ORDER BY c.active DESC, c.legal_name`).all().filter(c => !isClient(req) || c.id === req.user.company_id);
  res.json(rows.map(c => ({ ...c, summary: docSummary(docs.filter(d => d.company_id === c.id)) })));
}));
app.get('/api/companies/:id', wrap((req, res) => {
  const c = db.prepare('SELECT * FROM companies WHERE id=?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Company not found' });
  own(req, c.id);
  c.activity = db.prepare('SELECT * FROM activity WHERE company_id=? ORDER BY id DESC LIMIT 15').all(c.id);
  if (!isClient(req)) c.logins = db.prepare("SELECT id,name,email,created_at FROM users WHERE role='client' AND company_id=?").all(c.id);
  const docs = allDocs().filter(d => d.company_id === c.id);
  c.counts = {
    drivers: db.prepare('SELECT COUNT(*) n FROM drivers WHERE company_id=?').get(c.id).n,
    trucks: db.prepare('SELECT COUNT(*) n FROM trucks WHERE company_id=?').get(c.id).n,
    trailers: db.prepare('SELECT COUNT(*) n FROM trailers WHERE company_id=?').get(c.id).n
  };
  c.summary = docSummary(docs);
  res.json(c);
}));
app.post('/api/companies', wrap((req, res) => {
  const o = pick('companies', req.body); validate('companies', o, true);
  const id = insert('companies', o);
  update('companies', id, { code: 'WTS-' + String(id).padStart(4, '0') });
  res.json({ id });
}));
app.put('/api/companies/:id', wrap((req, res) => { update('companies', req.params.id, pick('companies', req.body)); res.json({ ok: true }); }));
app.post('/api/companies/:id/logo', imgUpload.single('logo'), wrap((req, res) => {
  if (!req.file) throw new Error('No file');
  const old = db.prepare('SELECT logo FROM companies WHERE id=?').get(req.params.id);
  update('companies', req.params.id, { logo: req.file.filename });
  if (old?.logo) removeFile(old.logo);
  res.json({ logo: req.file.filename });
}));
app.delete('/api/companies/:id', adminOnly, wrap((req, res) => {
  const files = db.prepare('SELECT file_path FROM documents WHERE company_id=? UNION SELECT file_path FROM renewals WHERE company_id=?').all(req.params.id, req.params.id);
  const logo = db.prepare('SELECT logo FROM companies WHERE id=?').get(req.params.id);
  db.prepare('DELETE FROM documents WHERE company_id=?').run(req.params.id);
  db.prepare('DELETE FROM companies WHERE id=?').run(req.params.id);
  files.forEach(f => removeFile(f.file_path)); if (logo?.logo) removeFile(logo.logo);
  res.json({ ok: true });
}));

/* ---------------- Drivers / Trucks / Trailers ---------------- */
function checkTruck(o) {
  if (!o.assigned_truck_id) return;
  const t = db.prepare('SELECT company_id FROM trucks WHERE id=?').get(o.assigned_truck_id);
  if (!t || String(t.company_id) !== String(o.company_id)) throw new Error('Assigned truck must belong to the same company');
}
for (const kind of ['drivers', 'trucks', 'trailers']) {
  const ent = ENTITY_OF[kind];
  app.get(`/api/${kind}`, wrap((req, res) => {
    const args = [];
    let where = '';
    if (req.query.company_id) { where = 'WHERE x.company_id=?'; args.push(req.query.company_id); }
    const extra = kind === 'trailers' ? `, (SELECT unit_number FROM trucks WHERE id=x.assigned_truck_id) AS assigned_truck` : '';
    const rows = db.prepare(`SELECT x.*, c.legal_name AS company_name, c.active AS company_active ${extra} FROM ${kind} x JOIN companies c ON c.id=x.company_id ${where} ORDER BY c.legal_name, ${kind === 'drivers' ? 'x.full_name' : 'x.unit_number'}`).all(...args);
    const docs = allDocs().filter(d => d.entity_type === ent);
    res.json(rows.map(r => ({ ...r, summary: docSummary(docs.filter(d => d.entity_id === r.id)) })));
  }));
  app.get(`/api/${kind}/:id`, wrap((req, res) => {
    const r = db.prepare(`SELECT x.*, c.legal_name AS company_name FROM ${kind} x JOIN companies c ON c.id=x.company_id WHERE x.id=?`).get(req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    own(req, r.company_id);
    if (kind === 'trailers' && r.assigned_truck_id) r.assigned_truck = db.prepare('SELECT unit_number FROM trucks WHERE id=?').get(r.assigned_truck_id)?.unit_number;
    res.json(r);
  }));
  app.post(`/api/${kind}`, wrap((req, res) => {
    if (isClient(req)) req.body.company_id = req.user.company_id;
    const o = pick(kind, req.body); validate(kind, o, true);
    checkTruck(o);
    const id = insert(kind, o);
    if (kind === 'drivers') update(kind, id, { code: 'DRV-' + String(id).padStart(5, '0') });
    logActivity(req, o.company_id, `Added ${ent}`, `Added ${ent} ${kind === 'drivers' ? o.full_name : o.unit_number}`);
    res.json({ id });
  }));
  app.put(`/api/${kind}/:id`, wrap((req, res) => {
    const cur = db.prepare(`SELECT * FROM ${kind} WHERE id=?`).get(req.params.id);
    if (!cur) throw new Error('Not found');
    own(req, cur.company_id);
    if (isClient(req)) req.body.company_id = req.user.company_id;
    const o = pick(kind, req.body);
    checkTruck({ ...cur, ...o });
    logActivity(req, cur.company_id, `Updated ${ent}`, `Updated ${ent} ${kind === 'drivers' ? (o.full_name || cur.full_name) : (o.unit_number || cur.unit_number)}`);
    if (o.company_id) {
      if (cur && String(cur.company_id) !== String(o.company_id))
        db.prepare('UPDATE documents SET company_id=? WHERE entity_type=? AND entity_id=?').run(o.company_id, ent, req.params.id);
    }
    update(kind, req.params.id, o); res.json({ ok: true });
  }));
  app.delete(`/api/${kind}/:id`, wrap((req, res) => {
    const files = db.prepare('SELECT file_path FROM documents WHERE entity_type=? AND entity_id=?').all(ent, req.params.id);
    db.prepare('DELETE FROM documents WHERE entity_type=? AND entity_id=?').run(ent, req.params.id);
    if (kind === 'trucks') db.prepare('UPDATE trailers SET assigned_truck_id=NULL WHERE assigned_truck_id=?').run(req.params.id);
    db.prepare(`DELETE FROM ${kind} WHERE id=?`).run(req.params.id);
    files.forEach(f => removeFile(f.file_path));
    res.json({ ok: true });
  }));
}

/* ---------------- Dashboard ---------------- */
app.get('/api/dashboard', wrap((req, res) => {
  const q = req.query;
  const companies = db.prepare('SELECT * FROM companies').all().filter(c => (!q.company_id || String(c.id) === String(q.company_id)) && (!q.country || c.country === q.country || c.country === 'Both'));
  const ids = new Set(companies.map(c => c.id));
  const activeIds = new Set(companies.filter(c => c.active).map(c => c.id));
  const docs = filterDocs(allDocs(), { ...q, include_inactive: '0' }).filter(d => activeIds.has(d.company_id));
  const countIn = (table) => db.prepare(`SELECT company_id FROM ${table}`).all().filter(r => activeIds.has(r.company_id)).length;
  const within = n => docs.filter(d => d.days_left != null && d.days_left >= 0 && d.days_left <= n && d.workflow !== 'not_applicable').length;
  const kpis = {
    total_companies: companies.length,
    active_companies: companies.filter(c => c.active).length,
    inactive_companies: companies.filter(c => !c.active).length,
    total_drivers: countIn('drivers'), total_trucks: countIn('trucks'), total_trailers: countIn('trailers'),
    expired: docs.filter(d => d.time_status === 'EXPIRED').length,
    within_7: within(7), within_30: within(30), within_60: within(60), within_90: within(90),
    pending: docs.filter(d => d.workflow === 'pending_renewal').length,
    total_documents: docs.length
  };
  const statusCounts = {};
  for (const k of Object.keys(STATUS)) statusCounts[k] = docs.filter(d => d.status === k).length;
  const companyStatus = companies.filter(c => c.active).map(c => ({ id: c.id, name: c.legal_name, country: c.country, ...docSummary(docs.filter(d => d.company_id === c.id)) }))
    .sort((a, b) => ((STATUS[a.worst]?.rank ?? 99) - (STATUS[b.worst]?.rank ?? 99)) || a.name.localeCompare(b.name));
  const sorted = sortDocs([...docs]);
  const recent = db.prepare(`SELECT r.*, d.doc_type, c.legal_name company_name, c.id cid, c.country FROM renewals r JOIN documents d ON d.id=r.document_id JOIN companies c ON c.id=d.company_id ORDER BY r.renewed_on DESC, r.id DESC LIMIT 50`).all()
    .filter(r => ids.has(r.cid)).slice(0, 8);
  const s = getSettings();
  res.json({
    kpis, statusCounts, companyStatus,
    urgent: sorted.filter(d => ['EXPIRED', 'URGENT'].includes(d.time_status)).slice(0, 15),
    upcoming: sorted.filter(d => d.days_left != null && d.days_left > 7 && d.days_left <= 90 && d.workflow !== 'not_applicable').slice(0, 15),
    pending: sorted.filter(d => d.workflow === 'pending_renewal').slice(0, 15),
    recent,
    activity: db.prepare(`SELECT a.*, c.legal_name company_name FROM activity a LEFT JOIN companies c ON c.id=a.company_id
      WHERE ${q.company_id ? 'a.company_id=?' : "a.role='client'"} ORDER BY a.id DESC LIMIT 10`).all(...(q.company_id ? [q.company_id] : [])),
    reminders: { enabled: s.reminders_enabled === '1', configured: !!s.smtp_host, last_run: s.last_run, last_error: s.last_error, admin_emails: s.admin_emails }
  });
}));

/* ---------------- Settings / reminders / users ---------------- */
const EDITABLE_SETTINGS = ['business_name', 'app_name', 'timezone', 'reminders_enabled', 'send_time', 'admin_emails', 'notify_admin', 'notify_clients',
  'remind_expired', 'expired_repeat_days', 'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_pass', 'from_email', 'from_name', 'reply_to', 'app_url', 'notify_client_updates', ...reminders.TPL_KEYS];
app.get('/api/settings', wrap((req, res) => {
  const s = getSettings();
  res.json({ ...s, smtp_pass: s.smtp_pass ? '********' : '' });
}));
app.put('/api/settings', adminOnly, wrap((req, res) => {
  for (const k of EDITABLE_SETTINGS) {
    if (!(k in req.body)) continue;
    if (k === 'smtp_pass' && req.body[k] === '********') continue;
    if (k === 'timezone') { try { new Intl.DateTimeFormat('en', { timeZone: req.body[k] }); } catch { throw new Error('Unknown time zone'); } }
    if (k === 'send_time' && !/^\d{2}:\d{2}$/.test(req.body[k])) throw new Error('Send time must be HH:MM');
    setSetting(k, req.body[k]);
  }
  res.json({ ok: true });
}));
app.post('/api/settings/logo', adminOnly, imgUpload.single('logo'), wrap((req, res) => {
  if (!req.file) throw new Error('No file');
  const old = getSettings().logo;
  setSetting('logo', req.file.filename);
  if (old) removeFile(old);
  res.json({ logo: req.file.filename });
}));
app.post('/api/reminders/test', adminOnly, wrap(async (req, res) => {
  const to = req.body.to || getSettings().admin_emails;
  if (!reminders.splitEmails(to).length) throw new Error('Enter an email address to send the test to');
  await reminders.sendTest(to);
  res.json({ ok: true });
}));
app.get('/api/reminders/preview', wrap((req, res) => {
  const items = reminders.dueItems();
  res.json(items.map(i => ({ id: i.id, company_name: i.company_name, doc_type: i.doc_type, entity_name: i.entity_name, due_date: i.due_date,
    days_left: i.days_left, time_status: i.time_status, needAdmin: i.needAdmin, needClient: i.needClient,
    client_to: reminders.splitEmails(i.company_email, i.notify_emails).join(', ') })));
}));
app.post('/api/reminders/preview-email', wrap((req, res) => {
  const o = {};
  for (const k of reminders.TPL_KEYS) if (typeof req.body[k] === 'string') o[k] = req.body[k];
  res.json(reminders.previewEmail(req.body.audience === 'admin' ? 'admin' : 'client', o));
}));
app.post('/api/reminders/run', adminOnly, wrap(async (req, res) => res.json(await reminders.run('manual'))));
app.get('/api/reminders/log', wrap((req, res) => {
  res.json(db.prepare(`SELECT l.*, d.doc_type, c.legal_name company_name FROM reminder_log l
    LEFT JOIN documents d ON d.id=l.document_id LEFT JOIN companies c ON c.id=l.company_id ORDER BY l.id DESC LIMIT 300`).all());
}));

app.get('/api/users', adminOnly, wrap((req, res) => res.json(db.prepare(`SELECT u.id,u.name,u.email,u.role,u.company_id,u.created_at,c.legal_name company_name
  FROM users u LEFT JOIN companies c ON c.id=u.company_id ORDER BY u.role='client', c.legal_name, u.id`).all())));
app.post('/api/users', adminOnly, wrap(async (req, res) => {
  const { name, email, password, role, company_id, send_invite } = req.body;
  if (!email || !password || String(password).length < 8) throw new Error('Email and a password of at least 8 characters are required');
  const r = ['admin', 'staff', 'client'].includes(role) ? role : 'staff';
  if (r === 'client' && !db.prepare('SELECT 1 FROM companies WHERE id=?').get(company_id)) throw new Error('Choose the client company for this login');
  const em = String(email).toLowerCase().trim();
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(em)) throw new Error('A login with this email already exists');
  insert('users', { name: name || em, email: em, password_hash: hashPw(String(password)), role: r, company_id: r === 'client' ? +company_id : null });
  let invited = false, inviteError = null;
  if (send_invite) {
    try {
      const c = r === 'client' ? db.prepare('SELECT legal_name FROM companies WHERE id=?').get(company_id) : null;
      await reminders.sendInvite({ to: em, name: name || '', company: c?.legal_name, password: String(password), role: r });
      invited = true;
    } catch (e) { inviteError = e.message; }
  }
  res.json({ ok: true, invited, inviteError });
}));
app.post('/api/users/:id/reset', adminOnly, wrap(async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) throw new Error('User not found');
  const pw = String(req.body.password || '');
  if (pw.length < 8) throw new Error('Password must be at least 8 characters');
  update('users', u.id, { password_hash: hashPw(pw) });
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  let invited = false, inviteError = null;
  if (req.body.send_invite) {
    try {
      const c = u.company_id ? db.prepare('SELECT legal_name FROM companies WHERE id=?').get(u.company_id) : null;
      await reminders.sendInvite({ to: u.email, name: u.name, company: c?.legal_name, password: pw, role: u.role, reset: true });
      invited = true;
    } catch (e) { inviteError = e.message; }
  }
  res.json({ ok: true, invited, inviteError });
}));
app.get('/api/activity', wrap((req, res) => {
  const q = req.query.company_id;
  res.json(db.prepare(`SELECT a.*, c.legal_name company_name FROM activity a LEFT JOIN companies c ON c.id=a.company_id
    ${q ? 'WHERE a.company_id=?' : ''} ORDER BY a.id DESC LIMIT 300`).all(...(q ? [q] : [])));
}));
app.delete('/api/users/:id', adminOnly, wrap((req, res) => {
  if (+req.params.id === req.user.id) throw new Error('You cannot delete your own login');
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.params.id);
  db.prepare('DELETE FROM users WHERE id=?').run(req.params.id);
  res.json({ ok: true });
}));
app.post('/api/password', wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!checkPw(String(req.body.current || ''), u.password_hash)) throw new Error('Current password is wrong');
  if (String(req.body.next || '').length < 8) throw new Error('New password must be at least 8 characters');
  update('users', u.id, { password_hash: hashPw(req.body.next) });
  res.json({ ok: true });
}));
app.get('/api/meta', (req, res) => res.json({ statuses: STATUS, today: todayStr(getSettings().timezone) }));

/* ---------------- Backup & restore ----------------
   Backup = one .zip with the database and every uploaded file.
   Restore replaces ALL data with the backup, then the app restarts. */
app.get('/api/backup', adminOnly, wrap((req, res) => {
  const snap = path.join(DATA_DIR, `snapshot-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`);
  try {
    const zip = new AdmZip();
    zip.addLocalFile(snap, '', 'wise-compliance.db');
    for (const f of fs.readdirSync(UPLOAD_DIR)) {
      const p = path.join(UPLOAD_DIR, f);
      if (fs.statSync(p).isFile()) zip.addLocalFile(p, 'uploads');
    }
    const buf = zip.toBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="wise-compliance-backup-${new Date().toISOString().slice(0, 10)}.zip"`);
    res.send(buf);
  } finally { fs.unlink(snap, () => {}); }
}));
const restoreUpload = multer({ dest: path.join(DATA_DIR, 'tmp'), limits: { fileSize: 2 * 1024 * 1024 * 1024 } });
app.post('/api/restore', adminOnly, restoreUpload.single('backup'), wrap((req, res) => {
  if (!req.file) throw new Error('Choose the backup .zip file');
  const stage = path.join(DATA_DIR, 'restore-staging');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(path.join(stage, 'uploads'), { recursive: true });
  try {
    let zip;
    try { zip = new AdmZip(req.file.path); } catch { throw new Error('That file is not a valid backup .zip'); }
    let hasDb = false, files = 0;
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      const name = e.entryName.replace(/\\/g, '/');
      if (name === 'wise-compliance.db') {
        const data = e.getData();
        if (data.subarray(0, 15).toString() !== 'SQLite format 3') throw new Error('The backup database is damaged');
        fs.writeFileSync(path.join(stage, 'wise-compliance.db'), data); hasDb = true;
      } else if (/^uploads\/[^/]+$/.test(name)) {
        fs.writeFileSync(path.join(stage, 'uploads', path.basename(name)), e.getData()); files++;
      }
    }
    if (!hasDb) throw new Error('This zip is not a Wise Compliance Manager backup (no database inside)');
    res.json({ ok: true, files });
  } catch (e) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw e;
  } finally { fs.unlink(req.file.path, () => {}); }
  // swap the data in, then restart
  setTimeout(() => {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const keep = path.join(DATA_DIR, `before-restore-${ts}`);
    fs.mkdirSync(keep, { recursive: true });
    db.close();
    for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(DB_PATH + ext)) fs.renameSync(DB_PATH + ext, path.join(keep, 'wise-compliance.db' + ext));
    fs.renameSync(UPLOAD_DIR, path.join(keep, 'uploads'));
    fs.renameSync(path.join(stage, 'wise-compliance.db'), DB_PATH);
    fs.renameSync(path.join(stage, 'uploads'), UPLOAD_DIR);
    fs.rmSync(stage, { recursive: true, force: true });
    console.log('Backup restored – restarting. Previous data kept in', keep);
    process.exit(75);
  }, 400);
}));

/* ---------------- Static ---------------- */
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => res.status(err.status || 400).json({ error: err.message }));

app.listen(PORT, () => {
  console.log(`Wise Compliance Manager running at http://localhost:${PORT}`);
  reminders.startScheduler();
});
