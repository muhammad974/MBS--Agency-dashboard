// Web-push helpers: subscriptions are kept in Redis, notifications are sent with the VAPID keys below.
const { redis } = require('./_lib');

// Keys can be overridden with Vercel variables VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY.
const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BBTUxoYBKF4eF63mfJavZf-xV7dD8DJe3xyLcx0l1T6DKtV8DVKXd-ux0JQrEpYQQYkSPAv5xI7Tkpi8G5yC7gw';
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'sFr3Trs_9FVbUCQwobNEY3TX_aCN58ihTyVGZ5zF_nM';

// web-push is loaded lazily so a missing package gives a clear message instead of crashing the function.
let webpushModule = null;
function getWebpush() {
  if (webpushModule) return webpushModule;
  let wp;
  try {
    wp = require('web-push');
  } catch (e) {
    throw new Error('web-push package server par install nahi hua. GitHub mein naya package.json (jis mein web-push likha ho) upload karke Redeploy karein.');
  }
  wp.setVapidDetails('mailto:' + (process.env.VAPID_EMAIL || 'mbswebagency@gmail.com'), PUBLIC_KEY, PRIVATE_KEY);
  webpushModule = wp;
  return wp;
}

const SUBS_KEY = 'mbs:push:subs';
// Single place that really sends (tests replace `impl.deliver`).
const impl = { deliver: (sub, payload, opts) => getWebpush().sendNotification(sub, payload, opts) };

async function loadSubs() {
  const raw = await redis(['GET', SUBS_KEY]);
  try { return raw ? JSON.parse(raw) : []; } catch (e) { return []; }
}
async function saveSubs(subs) { await redis(['SET', SUBS_KEY, JSON.stringify(subs)]); }

// Sends one notification to every saved device. Dead subscriptions (404/410) are removed.
async function sendToAll(payload) {
  const subs = await loadSubs();
  const alive = [];
  let sent = 0, failed = 0;
  const errors = [];
  for (const s of subs) {
    try {
      await impl.deliver(s, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
      sent++; alive.push(s);
    } catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) continue; // device unsubscribed
      failed++; alive.push(s);
      const detail = (e && (e.body || e.message) ? String(e.body || e.message) : 'unknown error').replace(/\s+/g, ' ').slice(0, 180);
      errors.push((e && e.statusCode ? 'status ' + e.statusCode + ': ' : '') + detail);
    }
  }
  if (alive.length !== subs.length) await saveSubs(alive);
  return { devices: subs.length, sent, failed, removed: subs.length - alive.length, errors: errors.slice(0, 2) };
}

// ---------- the daily summary (same rules as the in-app notification bell) ----------
function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
function pakistanToday(now) { return new Date((now || Date.now()) + 5 * 3600 * 1000).toISOString().slice(0, 10); }
function remaining(p) { return Math.max(0, (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0)); }
function fmtPKR(n) { return 'PKR ' + Math.round(Number(n) || 0).toLocaleString('en-US'); }
function names(list, pick) {
  const n = list.slice(0, 2).map(pick).join(', ');
  return list.length > 2 ? n + ' +' + (list.length - 2) + ' more' : n;
}

function buildDigest(db, today) {
  const projects = db.projects || [], clients = db.clients || [], tasks = db.tasks || [], leads = db.leads || [];
  const clientOf = (p) => { const c = clients.find((x) => x.id === p.clientId); return c ? (c.company || c.name) : ''; };
  const label = (p) => p.name + (clientOf(p) ? ' (' + clientOf(p) + ')' : '');
  const lines = [];
  let count = 0;

  const open = projects.filter((p) => p.status !== 'Completed' && p.endDate);
  const overdue = open.filter((p) => p.endDate < today);
  const dueToday = open.filter((p) => p.endDate === today);
  const soon = open.filter((p) => { const d = daysBetween(today, p.endDate); return d > 0 && d <= 3; });
  if (overdue.length) { lines.push(overdue.length + ' project overdue: ' + names(overdue, label)); count += overdue.length; }
  if (dueToday.length) { lines.push('Deadline aaj: ' + names(dueToday, label)); count += dueToday.length; }
  if (soon.length) { lines.push('Deadline 3 din mein: ' + names(soon, label)); count += soon.length; }

  const overduePay = overdue.filter((p) => remaining(p) > 0);
  if (overduePay.length) {
    lines.push('Overdue payment: ' + fmtPKR(overduePay.reduce((s, p) => s + remaining(p), 0)) + ' (' + names(overduePay, (p) => clientOf(p) || p.name) + ')');
    count += overduePay.length;
  }

  const retainer = projects.filter((p) => p.retainerId && p.period === today.slice(0, 7) && remaining(p) > 0);
  if (retainer.length) { lines.push('Retainer invoice baaqi: ' + names(retainer, (p) => clientOf(p) || p.name)); count += retainer.length; }

  const openTasks = tasks.filter((t) => t.status !== 'Completed' && t.dueDate);
  const tToday = openTasks.filter((t) => t.dueDate === today), tLate = openTasks.filter((t) => t.dueDate < today);
  if (tToday.length) { lines.push('Task aaj: ' + names(tToday, (t) => t.name)); count += tToday.length; }
  if (tLate.length) { lines.push(tLate.length + ' task late: ' + names(tLate, (t) => t.name)); count += tLate.length; }

  const fu = leads.filter((l) => l.stage !== 'Won' && l.stage !== 'Lost' && l.followUp && l.followUp <= today);
  if (fu.length) { lines.push('Lead follow-up: ' + names(fu, (l) => l.name)); count += fu.length; }

  if (!count) return null;
  const totalRemaining = projects.reduce((s, p) => s + remaining(p), 0);
  if (totalRemaining > 0) lines.push('Total baaqi paisa: ' + fmtPKR(totalRemaining));
  return { title: 'MBS Agency: ' + count + ' cheezein dhyan talab', body: lines.join('\n'), tag: 'mbs-daily', url: '/', count };
}

module.exports = { getWebpush, impl, PUBLIC_KEY, loadSubs, saveSubs, sendToAll, buildDigest, pakistanToday };
