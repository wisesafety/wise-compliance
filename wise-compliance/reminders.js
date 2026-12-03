// Automatic email reminders – sends to Wise admins AND to each client company
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const path = require('path');
const fs = require('fs');
const { db, getSettings, setSetting, UPLOAD_DIR } = require('./db');
const { STATUS, todayStr, nowHHMM, enrich, DUE_LABEL } = require('./status');

const EMAIL_RE = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
function splitEmails(...vals) {
  return [...new Set(vals.filter(Boolean).join(',').split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(x => EMAIL_RE.test(x)))];
}

function makeTransport(s) {
  if (!s.smtp_host) throw new Error('Email server (SMTP) is not set up yet. Open Email Reminders → Email server settings.');
  const port = parseInt(s.smtp_port, 10) || 587;
  return nodemailer.createTransport({
    host: s.smtp_host,
    port,
    secure: s.smtp_secure === '1' || port === 465,
    auth: s.smtp_user ? { user: s.smtp_user, pass: s.smtp_pass } : undefined
  });
}
function fromAddress(s) {
  const email = s.from_email || s.smtp_user;
  if (!email) throw new Error('Set a "From" email address in Email server settings.');
  return s.from_name ? `"${s.from_name.replace(/"/g, '')}" <${email}>` : email;
}

const DOC_SQL = `
SELECT d.*, c.legal_name AS company_name, c.dba_name, c.country AS company_country, c.active AS company_active,
  c.email AS company_email, c.notify_emails, c.reminders_enabled AS company_reminders, c.contact_person,
  CASE d.entity_type
    WHEN 'driver'  THEN (SELECT full_name FROM drivers WHERE id=d.entity_id)
    WHEN 'truck'   THEN 'Truck ' || (SELECT unit_number FROM trucks WHERE id=d.entity_id)
    WHEN 'trailer' THEN 'Trailer ' || (SELECT unit_number FROM trailers WHERE id=d.entity_id)
    ELSE c.legal_name END AS entity_name
FROM documents d JOIN companies c ON c.id = d.company_id`;

function alreadySent(docId, key, audience, due) {
  return !!db.prepare(`SELECT 1 FROM reminder_log WHERE document_id=? AND rkey=? AND audience=? AND due_date=? AND status='sent' LIMIT 1`)
    .get(docId, key, audience, due);
}

// Works out which documents need a reminder today, and for whom.
// Catch-up logic: if the server was off on the exact reminder day, the reminder goes out on the next run.
function dueItems(s = getSettings()) {
  const today = todayStr(s.timezone);
  const repeat = Math.max(1, parseInt(s.expired_repeat_days, 10) || 7);
  const adminOn = s.notify_admin !== '0' && splitEmails(s.admin_emails).length > 0;
  const clientsOn = s.notify_clients !== '0';
  const items = [];
  for (const row of db.prepare(DOC_SQL).all()) {
    const d = enrich(row, today);
    if (!d.company_active || d.workflow === 'not_applicable' || d.days_left == null) continue;
    const ths = String(d.reminder_days || '').split(',').map(n => parseInt(n, 10)).filter(n => n > 0);
    if (!ths.length) continue; // reminders switched off for this document
    let key = null;
    if (d.days_left <= 0) {
      if (s.remind_expired === '0') continue;
      key = 'X' + Math.floor(-d.days_left / repeat); // expired: once, then every N days
    } else {
      const hit = ths.filter(n => n >= d.days_left);
      if (!hit.length) continue;
      key = 'T' + Math.min(...hit);
    }
    const needAdmin = adminOn && !alreadySent(d.id, key, 'admin', d.due_date);
    const clientEmails = splitEmails(d.company_email, d.notify_emails);
    const needClient = clientsOn && d.notify_client && d.company_reminders && clientEmails.length > 0 &&
      !alreadySent(d.id, key, 'client', d.due_date);
    if (needAdmin || needClient) items.push({ ...d, rkey: key, needAdmin, needClient });
  }
  items.sort((a, b) => a.days_left - b.days_left);
  return items;
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
function daysText(n) {
  if (n < 0) return `Expired ${-n} day${n === -1 ? '' : 's'} ago`;
  if (n === 0) return 'Due TODAY';
  return `Due in ${n} day${n === 1 ? '' : 's'}`;
}

// ---- Editable email wording ----
const TPL_KEYS = ['tpl_admin_subject', 'tpl_admin_intro', 'tpl_admin_closing', 'tpl_client_subject', 'tpl_client_intro', 'tpl_client_closing', 'tpl_signature'];
function fill(t, v) { return String(t || '').replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k] ?? '') : m)); }
function paras(text) { // plain text -> HTML paragraphs (blank line = new paragraph)
  return String(text || '').trim().split(/\n\s*\n/).filter(Boolean)
    .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}
function vars(s, items, company) {
  return { business: s.business_name, company: company ? company.company_name : 'all clients', contact: (company && company.contact_person) || 'there',
    count: items.length, expired: items.filter(i => i.days_left < 0).length, date: todayStr(s.timezone) };
}
function subjectFor(s, items, audience, company) {
  const v = vars(s, items, company);
  const t = fill(s[audience === 'client' ? 'tpl_client_subject' : 'tpl_admin_subject'], v).trim();
  return (v.expired && audience === 'client' ? 'ACTION REQUIRED – ' : '') + (t || 'Compliance reminder');
}

function digestHtml(s, items, { audience, company } = {}) {
  const logo = s.logo && fs.existsSync(path.join(UPLOAD_DIR, s.logo));
  const expired = items.filter(i => i.days_left < 0).length;
  const rows = items.map(i => {
    const st = STATUS[i.time_status] || STATUS.VALID;
    const pending = i.workflow === 'pending_renewal' ? '<br><span style="color:#1e88e5;font-size:12px">Renewal in progress</span>' : '';
    return `<tr>
      <td style="padding:10px;border-bottom:1px solid #e3e8ef"><span style="display:inline-block;padding:3px 8px;border-radius:10px;background:${st.color};color:#fff;font-size:12px;font-weight:600;white-space:nowrap">${esc(daysText(i.days_left))}</span>${pending}</td>
      ${audience === 'admin' ? `<td style="padding:10px;border-bottom:1px solid #e3e8ef">${esc(i.company_name)}</td>` : ''}
      <td style="padding:10px;border-bottom:1px solid #e3e8ef"><b>${esc(i.doc_type)}</b>${i.doc_number ? `<br><span style="color:#5b6b82;font-size:12px">#${esc(i.doc_number)}</span>` : ''}</td>
      <td style="padding:10px;border-bottom:1px solid #e3e8ef">${esc(i.entity_name)}</td>
      <td style="padding:10px;border-bottom:1px solid #e3e8ef;white-space:nowrap">${esc(fmtDate(i.due_date))}<br><span style="color:#5b6b82;font-size:12px">${esc(DUE_LABEL[i.date_type] || '')}</span></td>
    </tr>`;
  }).join('');
  const v = vars(s, items, company);
  const cl = audience === 'client';
  let introText = fill(s[cl ? 'tpl_client_intro' : 'tpl_admin_intro'], v);
  if (!v.expired) introText = introText.replace(/\s*0 of them have already expired\.?/i, ''); // hide "0 expired" sentence
  const greeting = paras(introText);
  const portal = cl && s.app_url
    ? `<p><a href="${esc(s.app_url)}" style="display:inline-block;background:#008081;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600">Upload renewed documents in my portal</a></p>` : '';
  const closing = paras(fill(s[cl ? 'tpl_client_closing' : 'tpl_admin_closing'], v)) + portal;
  const signature = paras(fill(s.tpl_signature, v)).replace(/<p>/, '<p style="margin-top:20px">');
  return `<!DOCTYPE html><html><body style="margin:0;background:#f3f7f7;font-family:Segoe UI,Arial,sans-serif;color:#1b2a41">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f7f7;padding:24px 0"><tr><td align="center">
  <table width="680" cellpadding="0" cellspacing="0" style="max-width:680px;width:100%;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #dfe6f0">
    <tr><td style="background:#0b2e30;border-bottom:4px solid #008081;padding:18px 24px;color:#fff">
      ${logo ? '<img src="cid:brandlogo" alt="" style="max-height:52px;vertical-align:middle;margin-right:12px;background:#fff;border-radius:4px;padding:6px">' : ''}
      ${logo ? '' : `<span style="font-size:18px;font-weight:700;vertical-align:middle">${esc(s.business_name)}</span>`}
      <div style="font-size:13px;color:#8fd3d1;margin-top:4px">${esc(s.app_name)} · Compliance Reminder</div>
    </td></tr>
    <tr><td style="padding:22px 24px;font-size:14px;line-height:1.5">
      ${greeting}
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin:12px 0">
        <tr style="background:#e6f4f4;color:#0b2e30;text-align:left">
          <th style="padding:10px">Status</th>${audience === 'admin' ? '<th style="padding:10px">Company</th>' : ''}
          <th style="padding:10px">Document</th><th style="padding:10px">Belongs to</th><th style="padding:10px">Date</th>
        </tr>${rows}
      </table>
      ${closing}
      ${signature}
    </td></tr>
    <tr><td style="background:#f7f9fc;padding:12px 24px;font-size:11px;color:#7a889c">This message was sent automatically by ${esc(s.app_name)}.</td></tr>
  </table></td></tr></table></body></html>`;
}

function attachments(s) {
  if (s.logo && fs.existsSync(path.join(UPLOAD_DIR, s.logo))) {
    return [{ filename: 'logo' + path.extname(s.logo), path: path.join(UPLOAD_DIR, s.logo), cid: 'brandlogo' }];
  }
  return [];
}

function logResult(items, audience, recipients, status, error, trigger) {
  const ins = db.prepare(`INSERT INTO reminder_log(document_id,company_id,rkey,audience,due_date,recipients,status,error,trigger) VALUES (?,?,?,?,?,?,?,?,?)`);
  const tx = db.transaction(() => { for (const i of items) ins.run(i.id, i.company_id, i.rkey, audience, i.due_date, recipients.join(', '), status, error || null, trigger); });
  tx();
}

let running = false;
async function run(trigger = 'manual') {
  if (running) throw new Error('A reminder run is already in progress.');
  running = true;
  const s = getSettings();
  const result = { date: todayStr(s.timezone), items: 0, emails: [], errors: [] };
  try {
    const items = dueItems(s);
    result.items = items.length;
    if (items.length) {
      const tx = makeTransport(s);
      const from = fromAddress(s);
      const base = { from, replyTo: s.reply_to || undefined, attachments: attachments(s) };

      // 1) Digest to Wise Trucking Solutions admin email(s)
      const adminItems = items.filter(i => i.needAdmin);
      if (adminItems.length) {
        const to = splitEmails(s.admin_emails);
        const exp = adminItems.filter(i => i.days_left < 0).length;
        try {
          await tx.sendMail({ ...base, to, subject: subjectFor(s, adminItems, 'admin'), html: digestHtml(s, adminItems, { audience: 'admin' }) });
          logResult(adminItems, 'admin', to, 'sent', null, trigger);
          result.emails.push({ audience: 'admin', to, count: adminItems.length });
        } catch (e) {
          logResult(adminItems, 'admin', to, 'failed', e.message, trigger);
          result.errors.push(`Admin email failed: ${e.message}`);
        }
      }

      // 2) One email per client company
      const byCompany = new Map();
      for (const i of items.filter(i => i.needClient)) {
        if (!byCompany.has(i.company_id)) byCompany.set(i.company_id, []);
        byCompany.get(i.company_id).push(i);
      }
      for (const list of byCompany.values()) {
        const c = list[0];
        const to = splitEmails(c.company_email, c.notify_emails);
        const cc = splitEmails(...list.map(i => i.responsible_email)).filter(e => !to.includes(e));
        const exp = list.some(i => i.days_left < 0);
        try {
          await tx.sendMail({ ...base, to, cc: cc.length ? cc : undefined,
            subject: subjectFor(s, list, 'client', c),
            html: digestHtml(s, list, { audience: 'client', company: c }) });
          logResult(list, 'client', [...to, ...cc], 'sent', null, trigger);
          result.emails.push({ audience: 'client', company: c.company_name, to: [...to, ...cc], count: list.length });
        } catch (e) {
          logResult(list, 'client', [...to, ...cc], 'failed', e.message, trigger);
          result.errors.push(`${c.company_name}: ${e.message}`);
        }
      }
    }
    setSetting('last_run', new Date().toISOString());
    setSetting('last_run_date', result.date);
    setSetting('last_error', result.errors.join(' | '));
    return result;
  } catch (e) {
    setSetting('last_error', e.message);
    throw e;
  } finally {
    running = false;
  }
}

async function sendTest(to) {
  const s = getSettings();
  const tx = makeTransport(s);
  const sample = [{ id: 0, company_name: 'Sample Carrier Inc.', doc_type: 'Annual Safety Inspection', doc_number: 'ASI-1234', entity_name: 'Truck 101', due_date: todayStr(s.timezone), date_type: 'fixed', days_left: 5, time_status: 'URGENT', workflow: 'active' }];
  await tx.sendMail({ from: fromAddress(s), replyTo: s.reply_to || undefined, to: splitEmails(to), attachments: attachments(s),
    subject: `Test email from ${s.app_name}`, html: digestHtml(s, sample, { audience: 'admin' }).replace('<td style="padding:22px 24px;font-size:14px;line-height:1.5">', '<td style="padding:22px 24px;font-size:14px;line-height:1.5"><p style="background:#e8f5e9;padding:10px 12px;border-radius:6px"><b>This is a test.</b> Your email settings work. Below is an example reminder.</p>') });
}

// Preview of the reminder email with sample data (for the Email wording editor)
function previewEmail(audience, overrides = {}) {
  const s = { ...getSettings(), ...overrides };
  const today = todayStr(s.timezone);
  const add = n => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const company = { company_name: 'Sample Carrier Inc.', contact_person: 'Raj Patel' };
  const items = [
    { company_name: company.company_name, doc_type: 'CVOR', doc_number: '123-456-789', entity_name: company.company_name, due_date: add(-3), date_type: 'fixed', days_left: -3, time_status: 'EXPIRED', workflow: 'active' },
    { company_name: company.company_name, doc_type: 'Annual Safety Inspection', entity_name: 'Truck 101', due_date: add(12), date_type: 'fixed', days_left: 12, time_status: 'DUE_SOON', workflow: 'active' }
  ];
  const html = digestHtml(s, items, { audience, company }).replace('cid:brandlogo', '/brand-logo');
  return { subject: subjectFor(s, items, audience, audience === 'client' ? company : null), html };
}

// Simple branded email wrapper (used for invitations and client-update notices)
function shell(s, inner) {
  const logo = s.logo && fs.existsSync(path.join(UPLOAD_DIR, s.logo));
  return `<!DOCTYPE html><html><body style="margin:0;background:#f3f7f7;font-family:Segoe UI,Arial,sans-serif;color:#1b2a41">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
  <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #dfe6f0">
    <tr><td style="background:#0b2e30;border-bottom:4px solid #008081;padding:18px 24px;color:#fff">
      ${logo ? '<img src="cid:brandlogo" alt="" style="max-height:52px;background:#fff;border-radius:4px;padding:6px">' : `<span style="font-size:18px;font-weight:700">${esc(s.business_name)}</span>`}
      <div style="font-size:13px;color:#8fd3d1;margin-top:4px">${esc(s.app_name)}</div></td></tr>
    <tr><td style="padding:22px 24px;font-size:14px;line-height:1.6">${inner}</td></tr>
  </table></td></tr></table></body></html>`;
}

// Welcome email with login details for a new client (or staff) login
async function sendInvite({ to, name, company, password, role, reset }) {
  const s = getSettings();
  const tx = makeTransport(s);
  const url = s.app_url || '';
  const inner = `<p>Hello${name ? ' ' + esc(name) : ''},</p>
    <p>${reset ? 'Your password has been reset' : `${esc(s.business_name)} has created a login for you`}${company ? ` to view and update the compliance documents for <b>${esc(company)}</b>` : ''}.</p>
    ${role === 'client' ? '<p>In your portal you can see what is expiring, upload renewed documents, and keep your drivers, trucks and trailers up to date.</p>' : ''}
    <table cellpadding="0" cellspacing="0" style="background:#f3f7f7;border-radius:8px;padding:14px 18px;margin:12px 0;font-size:14px">
      ${url ? `<tr><td style="padding:3px 12px 3px 0;color:#5b6b82">Web address</td><td><a href="${esc(url)}">${esc(url)}</a></td></tr>` : ''}
      <tr><td style="padding:3px 12px 3px 0;color:#5b6b82">Email</td><td><b>${esc(to)}</b></td></tr>
      <tr><td style="padding:3px 12px 3px 0;color:#5b6b82">Password</td><td><b>${esc(password)}</b></td></tr>
    </table>
    ${url ? `<p><a href="${esc(url)}" style="display:inline-block;background:#008081;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600">Sign in</a></p>` : ''}
    <p style="font-size:13px;color:#5b6b82">Please change your password after your first sign-in (Settings → Change my password).</p>
    <p>Thank you,<br><b>${esc(s.business_name)}</b></p>`;
  await tx.sendMail({ from: fromAddress(s), replyTo: s.reply_to || undefined, to, attachments: attachments(s),
    subject: reset ? `Your ${s.app_name} password was reset` : `Your ${s.app_name} login${company ? ' for ' + company : ''}`, html: shell(s, inner) });
}

// Tell Wise admins when a client changes something in the portal
async function notifyClientUpdate({ user, company, action, details }) {
  const s = getSettings();
  if (s.notify_client_updates === '0' || !s.smtp_host) return;
  const to = splitEmails(s.admin_emails);
  if (!to.length) return;
  const inner = `<p><b>${esc(user.name)}</b> (${esc(user.email)}) from <b>${esc(company)}</b> made a change in the client portal:</p>
    <p style="background:#f3f7f7;border-left:4px solid #008081;padding:10px 14px;border-radius:4px"><b>${esc(action)}</b><br>${esc(details)}</p>
    ${s.app_url ? `<p><a href="${esc(s.app_url)}">Open ${esc(s.app_name)}</a> to review it.</p>` : '<p>Open the app to review it.</p>'}`;
  await makeTransport(s).sendMail({ from: fromAddress(s), to, attachments: attachments(s), subject: `Client update – ${company}: ${action}`, html: shell(s, inner) });
}

// Scheduler: checks every 15 minutes; runs once per day after the chosen send time.
// If the computer/server was asleep at send time, it catches up as soon as it wakes.
function startScheduler() {
  const check = async () => {
    const s = getSettings();
    if (s.reminders_enabled === '0') return;
    const today = todayStr(s.timezone);
    if (s.last_run_date === today) return;
    if (nowHHMM(s.timezone) < (s.send_time || '08:00')) return;
    try {
      const r = await run('schedule');
      console.log(`[reminders] ${today}: ${r.items} item(s), ${r.emails.length} email(s) sent${r.errors.length ? ', errors: ' + r.errors.join('; ') : ''}`);
    } catch (e) {
      console.error('[reminders] run failed:', e.message);
      setSetting('last_run_date', today); // avoid retry storm; will try again tomorrow or via "Run now"
    }
  };
  cron.schedule('*/15 * * * *', check);
  setTimeout(check, 5000);
}

module.exports = { TPL_KEYS, previewEmail, run, dueItems, sendTest, startScheduler, splitEmails, sendInvite, notifyClientUpdate };
