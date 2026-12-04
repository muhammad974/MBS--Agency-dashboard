// GET /api/health -> shows setup status (names only, never secret values).
const { send, dbType } = require('./_lib');
module.exports = (req, res) => {
  let pushReady = false, pushError = '';
  try { require('./_push').getWebpush(); pushReady = true; } catch (e) { pushError = e.message; }
  send(res, 200, {
    ok: true,
    node: process.version,
    passwordSet: true,
    usingBuiltInPassword: !process.env.DASHBOARD_PASSWORD,
    databaseConnected: !!dbType(),
    databaseType: dbType() || 'none',
    pushReady,
    pushError,
    databaseVariablesFound: Object.keys(process.env).filter((k) => /KV|REDIS|UPSTASH/i.test(k)).sort()
  });
};
