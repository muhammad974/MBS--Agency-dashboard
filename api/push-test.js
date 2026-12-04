// POST /api/push-test { mode: "test" | "digest" }  -> sends a notification to all saved devices now
const { send, readBody, authed, redis } = require('./_lib');
const { loadSubs, sendToAll, buildDigest, pakistanToday } = require('./_push');

module.exports = async (req, res) => {
  if (!authed(req)) return send(res, 401, { error: 'Unauthorized' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  try {
    const body = await readBody(req).catch(() => ({}));
    const subs = await loadSubs();
    if (!subs.length) return send(res, 409, { error: 'Is device ka notification subscription nahi mila. Pehle "Enable on this device" dabayein.' });
    let payload = { title: 'MBS Agency', body: 'Test: aap ke phone par notifications theek chal rahi hain.', tag: 'mbs-test', url: '/' };
    let kind = 'test';
    if (body.mode === 'digest') {
      const raw = await redis(['GET', 'mbs:data']);
      const db = raw ? JSON.parse(JSON.parse(raw).data) : {};
      const digest = buildDigest(db, pakistanToday());
      if (!digest) return send(res, 200, { ok: true, kind: 'digest', sent: 0, note: 'Abhi koi urgent cheez nahi hai.' });
      payload = digest; kind = 'digest';
    }
    const result = await sendToAll(payload);
    if (result.sent === 0 && result.failed > 0) {
      return send(res, 502, { error: 'Notification nahi bheji ja saki (' + (result.errors[0] || 'unknown error') + ')' });
    }
    if (result.sent === 0 && result.removed > 0) {
      return send(res, 409, { error: 'Is device ki purani subscription expire thi, hata di gayi. "Turn off" ke baad dobara "Enable on this device" dabayein.' });
    }
    return send(res, 200, { ok: true, kind, ...result });
  } catch (e) {
    return send(res, 503, { error: e.message || 'Server error' });
  }
};
