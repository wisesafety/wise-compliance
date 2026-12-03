// Automatic expiry status calculation (Module 8)
const STATUS = {
  EXPIRED: { label: 'Expired', color: '#d32f2f', rank: 1 },
  URGENT: { label: 'Urgent (0–7 days)', color: '#e65100', rank: 2 },
  DUE_SOON: { label: 'Due Soon (8–30 days)', color: '#fb8c00', rank: 3 },
  UPCOMING: { label: 'Upcoming (31–60 days)', color: '#f9a825', rank: 4 },
  FUTURE: { label: 'Future (61–90 days)', color: '#7cb342', rank: 5 },
  PENDING_RENEWAL: { label: 'Pending Renewal', color: '#1e88e5', rank: 6 },
  VALID: { label: 'Valid (90+ days)', color: '#2e7d32', rank: 7 },
  NO_EXPIRY: { label: 'No Expiry Date', color: '#78909c', rank: 8 },
  NOT_APPLICABLE: { label: 'Not Applicable', color: '#9e9e9e', rank: 9 }
};

function todayStr(tz = 'America/Toronto') {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function nowHHMM(tz = 'America/Toronto') {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}
function daysBetween(from, to) {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
}
function hasDate(d) {
  return d.date_type !== 'none' && d.due_date && /^\d{4}-\d{2}-\d{2}$/.test(d.due_date);
}
function timeStatus(days) {
  if (days == null) return 'NO_EXPIRY';
  if (days < 0) return 'EXPIRED';
  if (days <= 7) return 'URGENT';
  if (days <= 30) return 'DUE_SOON';
  if (days <= 60) return 'UPCOMING';
  if (days <= 90) return 'FUTURE';
  return 'VALID';
}
// Adds days_left, time_status (by date only) and status (what is shown, includes workflow)
function enrich(d, today) {
  const days = hasDate(d) ? daysBetween(today, d.due_date) : null;
  let ts = timeStatus(days);
  if (d.workflow === 'not_applicable') ts = 'NOT_APPLICABLE';
  let status = ts;
  if (d.workflow === 'pending_renewal') status = 'PENDING_RENEWAL';
  return { ...d, days_left: days, time_status: ts, status };
}
function worst(statuses) {
  let best = null;
  for (const s of statuses) if (!best || STATUS[s].rank < STATUS[best].rank) best = s;
  return best;
}
const DUE_LABEL = { fixed: 'Expiry Date', review: 'Next Review Date', filing: 'Renewal / Filing Due', none: 'No Expiry' };

module.exports = { STATUS, todayStr, nowHHMM, daysBetween, enrich, worst, timeStatus, DUE_LABEL };
