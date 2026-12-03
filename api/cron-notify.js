// Called by Vercel Cron every morning (see vercel.json). Sends the daily summary to all saved devices.
const { send, redis } = require('./_lib');
const { sendToAll, buildDigest, pakistanToday } = require('./_push');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || '';
  const ua = req.headers['user-agent'] || '';
  const allowed = secret ? auth === 'Bearer ' + secret : ua.startsWith('vercel-cron');
  if (!allowed) return send(res, 401, { error: 'Unauthorized' });
  try {
    const last = Number(await redis(['GET', 'mbs:push:lastcron'])) || 0;
    if (Date.now() - last < 6 * 3600 * 1000) return send(res, 200, { skipped: 'already ran in the last 6 hours' });
    await redis(['SET', 'mbs:push:lastcron', String(Date.now())]);
    const raw = await redis(['GET', 'mbs:data']);
    if (!raw) return send(res, 200, { sent: 0, note: 'no data yet' });
    const db = JSON.parse(JSON.parse(raw).data);
    const digest = buildDigest(db, pakistanToday());
    if (!digest) return send(res, 200, { sent: 0, note: 'nothing urgent today' });
    const result = await sendToAll(digest);
    return send(res, 200, { ok: true, count: digest.count, ...result });
  } catch (e) {
    return send(res, 503, { error: e.message || 'Server error' });
  }
};
