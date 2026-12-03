// POST /api/push-subscribe { subscription }   DELETE /api/push-subscribe { endpoint }
const { send, readBody, authed } = require('./_lib');
const { loadSubs, saveSubs } = require('./_push');

module.exports = async (req, res) => {
  if (!authed(req)) return send(res, 401, { error: 'Unauthorized' });
  try {
    const body = await readBody(req);
    let subs = await loadSubs();
    if (req.method === 'POST') {
      const s = body.subscription;
      const valid = s && typeof s.endpoint === 'string' && s.endpoint.startsWith('https://') && s.keys && s.keys.p256dh && s.keys.auth;
      if (!valid) return send(res, 400, { error: 'Invalid subscription' });
      subs = subs.filter((x) => x.endpoint !== s.endpoint);
      subs.push({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
      if (subs.length > 10) subs = subs.slice(-10);
      await saveSubs(subs);
      return send(res, 200, { ok: true, devices: subs.length });
    }
    if (req.method === 'DELETE') {
      subs = subs.filter((x) => x.endpoint !== body.endpoint);
      await saveSubs(subs);
      return send(res, 200, { ok: true, devices: subs.length });
    }
    return send(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    return send(res, 503, { error: e.message || 'Server error' });
  }
};
