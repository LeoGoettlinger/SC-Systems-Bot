const configManager = require('../core/configManager');
const logger = require('../core/logger');

function getOAuthConfig() {
  const dash = configManager.cache.dashboard?.dashboard || {};
  const oauth = dash.oauth || {};
  return {
    enabled: oauth.enabled !== false,
    redirectUri:
      oauth.redirect_uri ||
      process.env.DASHBOARD_OAUTH_REDIRECT ||
      `http://${dash.host || '127.0.0.1'}:${dash.port || 3921}/auth/callback`,
    allowedUserIds: oauth.allowed_user_ids || [],
    allowPasswordFallback: oauth.password_fallback !== false,
  };
}

function getAllowedUserIds(client) {
  const cfg = configManager.cache.config?.admin || {};
  const ids = new Set(cfg.user_ids || []);
  if (process.env.BOT_OWNER_ID) ids.add(String(process.env.BOT_OWNER_ID));
  const oauthIds = getOAuthConfig().allowedUserIds;
  for (const id of oauthIds) ids.add(String(id));
  if (client.application?.owner) {
    const owner = client.application.owner;
    if (owner.id) ids.add(owner.id);
    else if (owner.members) owner.members.forEach(m => ids.add(m.id));
  }
  return ids;
}

function isUserAllowed(client, userId) {
  const allowed = getAllowedUserIds(client);
  if (!allowed.size) return true;
  return allowed.has(String(userId));
}

function getClientId(client) {
  return process.env.DISCORD_CLIENT_ID || client.user?.id;
}

function getClientSecret() {
  return process.env.DISCORD_CLIENT_SECRET;
}

function buildAuthUrl(client, state) {
  const cfg = getOAuthConfig();
  const params = new URLSearchParams({
    client_id: getClientId(client),
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: 'identify guilds',
    state,
  });
  return `https://discord.com/oauth2/authorize?${params}`;
}

async function exchangeCode(client, code) {
  const secret = getClientSecret();
  if (!secret) throw new Error('DISCORD_CLIENT_SECRET not set');
  const cfg = getOAuthConfig();
  const body = new URLSearchParams({
    client_id: getClientId(client),
    client_secret: secret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: cfg.redirectUri,
  });
  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const tokens = await tokenRes.json();
  if (!tokens.access_token) throw new Error(tokens.error_description || 'OAuth token failed');

  const userRes = await fetch('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const user = await userRes.json();
  if (!user.id) throw new Error('Failed to fetch Discord user');

  return { user, accessToken: tokens.access_token };
}

function registerOAuthRoutes(app, client) {
  const cfg = getOAuthConfig();
  if (!cfg.enabled) return;

  app.get('/auth/discord', (req, res) => {
    if (!getClientSecret()) {
      return res.redirect('/login?error=oauth_not_configured');
    }
    const state = Math.random().toString(36).slice(2);
    req.session.oauthState = state;
    res.redirect(buildAuthUrl(client, state));
  });

  app.get('/auth/callback', async (req, res) => {
    try {
      if (req.query.state !== req.session.oauthState) {
        return res.redirect('/login?error=invalid_state');
      }
      delete req.session.oauthState;
      const { user } = await exchangeCode(client, req.query.code);
      if (!isUserAllowed(client, user.id)) {
        return res.redirect('/login?error=not_authorized');
      }
      req.session.user = {
        id: user.id,
        username: user.global_name || user.username,
        avatar: user.avatar,
        method: 'discord',
      };
      delete req.session.authed;
      res.redirect('/');
    } catch (e) {
      logger.error('OAuth callback failed', { err: e.message });
      res.redirect('/login?error=oauth_failed');
    }
  });
}

function isAuthenticated(req) {
  return !!(req.session?.user || req.session?.authed);
}

module.exports = {
  getOAuthConfig,
  isUserAllowed,
  registerOAuthRoutes,
  isAuthenticated,
  getAllowedUserIds,
};
