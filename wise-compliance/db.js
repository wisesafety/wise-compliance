// Database layer – SQLite file stored in ./data (or DATA_DIR)
// Uses the SQLite database built into Node.js (no compiling needed)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'wise-compliance.db');
const raw = new DatabaseSync(DB_PATH);
raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
const norm = args => args.map(v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const db = {
  exec: sql => raw.exec(sql),
  close: () => raw.close(),
  prepare(sql) {
    const st = raw.prepare(sql);
    return {
      run: (...a) => { const r = st.run(...norm(a)); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; },
      get: (...a) => { const r = st.get(...norm(a)); return r ? { ...r } : undefined; },
      all: (...a) => st.all(...norm(a)).map(r => ({ ...r }))
    };
  },
  transaction(fn) {
    return (...a) => {
      raw.exec('BEGIN');
      try { const out = fn(...a); raw.exec('COMMIT'); return out; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    };
  }
};

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'admin', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT,
  legal_name TEXT NOT NULL, dba_name TEXT,
  address TEXT, city TEXT, province TEXT, postal TEXT, country TEXT,
  usdot TEXT, mc TEXT, cvor TEXT, cra_bn TEXT, ein TEXT, scac TEXT,
  irp_account TEXT, ifta_account TEXT, cbsa_code TEXT, carm_info TEXT,
  insurance_provider TEXT, insurance_policy TEXT,
  contact_person TEXT, email TEXT, phone TEXT,
  notify_emails TEXT,
  reminders_enabled INTEGER DEFAULT 1,
  logo TEXT, notes TEXT,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code TEXT, full_name TEXT NOT NULL, dob TEXT, phone TEXT, email TEXT, address TEXT,
  licence_number TEXT, licence_jurisdiction TEXT, licence_class TEXT,
  hire_date TEXT, employment_status TEXT DEFAULT 'Active', notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS trucks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  unit_number TEXT NOT NULL, vin TEXT, year TEXT, make TEXT, model TEXT,
  plate TEXT, jurisdiction TEXT, registration_jurisdiction TEXT, irp_account TEXT,
  vehicle_type TEXT, ownership TEXT, insurance_info TEXT, status TEXT DEFAULT 'Active', notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS trailers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  unit_number TEXT NOT NULL, vin TEXT, year TEXT, make TEXT, plate TEXT,
  jurisdiction TEXT, ownership TEXT, assigned_truck_id INTEGER, status TEXT DEFAULT 'Active', notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  module TEXT NOT NULL,            -- authority | driver | truck | trailer | permit
  entity_type TEXT NOT NULL,       -- company | driver | truck | trailer
  entity_id INTEGER,
  category TEXT, doc_type TEXT NOT NULL, doc_number TEXT, issuing_authority TEXT,
  country TEXT, jurisdiction TEXT,
  date_type TEXT DEFAULT 'fixed',  -- fixed | review | none | filing
  issue_date TEXT, due_date TEXT,
  reminder_days TEXT DEFAULT '90,60,30,15,7,3,1',
  notify_client INTEGER DEFAULT 1,
  workflow TEXT DEFAULT 'active',  -- active | pending_renewal | not_applicable
  pending_since TEXT, pending_notes TEXT,
  file_path TEXT, file_name TEXT,
  notes TEXT, responsible_person TEXT, responsible_email TEXT,
  ifta_year TEXT, ifta_quarter TEXT, filing_status TEXT, submission_date TEXT,
  confirmation_number TEXT, payment_status TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS renewals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  company_id INTEGER,
  renewed_on TEXT, renewed_by TEXT,
  old_doc_number TEXT, new_doc_number TEXT,
  old_issue_date TEXT, new_issue_date TEXT,
  old_due_date TEXT, new_due_date TEXT,
  file_path TEXT, file_name TEXT, notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reminder_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER,
  company_id INTEGER,
  rkey TEXT, audience TEXT, due_date TEXT,
  recipients TEXT, status TEXT, error TEXT, trigger TEXT,
  sent_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_rlog ON reminder_log(document_id, rkey, audience, due_date, status);
CREATE INDEX IF NOT EXISTS ix_docs_company ON documents(company_id);
`);

// --- upgrades for existing databases ---
const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
if (!userCols.includes('company_id')) db.exec('ALTER TABLE users ADD COLUMN company_id INTEGER');
db.exec(`CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, user_name TEXT, role TEXT,
  company_id INTEGER, action TEXT, details TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

const DEFAULT_SETTINGS = {
  business_name: 'Wise Trucking Solutions',
  app_name: 'Wise Compliance Manager',
  logo: '',
  timezone: 'America/Toronto',
  reminders_enabled: '1',
  send_time: '08:00',
  admin_emails: '',
  notify_admin: '1',
  notify_clients: '1',
  remind_expired: '1',
  expired_repeat_days: '7',
  smtp_host: '', smtp_port: '587', smtp_secure: '0', smtp_user: '', smtp_pass: '',
  from_email: '', from_name: 'Wise Trucking Solutions',
  reply_to: '',
  app_url: '',
  // Email wording (editable under Email Reminders → Email wording)
  tpl_admin_subject: "Compliance reminder: {count} item(s) need attention \u2013 {date}",
  tpl_admin_intro: "Good morning,\n\nThe following {count} compliance item(s) need attention today. {expired} of them have already expired.",
  tpl_admin_closing: "Please follow up with each client and update the records in Wise Compliance Manager once the renewals are received.",
  tpl_client_subject: "Compliance reminder for {company}: {count} item(s) need renewal",
  tpl_client_intro: "Hello {contact},\n\nThis is a friendly reminder from {business}. The following compliance item(s) for {company} are expiring soon or have expired:",
  tpl_client_closing: "Please renew these items before the due date to keep your company compliant and avoid fines or out-of-service orders. Once renewed, send us a copy by replying to this email.",
  tpl_signature: "Thank you,\n{business}\nSafety & Compliance Department",
  notify_client_updates: '1',
  last_run: '', last_run_date: '', last_error: ''
};

// Environment variables can pre-fill email settings on first start
const ENV_MAP = {
  smtp_host: 'SMTP_HOST', smtp_port: 'SMTP_PORT', smtp_secure: 'SMTP_SECURE',
  smtp_user: 'SMTP_USER', smtp_pass: 'SMTP_PASS', from_email: 'FROM_EMAIL', admin_emails: 'ADMIN_EMAILS'
};

const insSetting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
  insSetting.run(k, process.env[ENV_MAP[k]] ?? v);
}

function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key,value FROM settings').all()) out[r.key] = r.value ?? '';
  return out;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, value == null ? '' : String(value));
}

module.exports = { db, DB_PATH, DATA_DIR, UPLOAD_DIR, getSettings, setSetting, DEFAULT_SETTINGS };
