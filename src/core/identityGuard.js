const fs = require('fs');
const path = require('path');

const { ActivityType } = require('discord.js');

const { ASSETS } = require('./paths');
const configManager = require('./configManager');
const logger = require('./logger');

let locked = null;

function loadLockedIdentity() {
  const cfg = configManager.cache.config?.bot || {};
  locked = {
    name: cfg.name || 'SC-Systems Bot',
    nickname: cfg.nickname || cfg.name || 'SC-Systems Bot',
    avatarPath: path.resolve(ASSETS, 'avatar.png'),
    bannerPath: path.resolve(ASSETS, 'banner.png'),
    description: cfg.description || '',
  };
}

async function applyIdentity(client) {
  loadLockedIdentity();
  const user = client.user;
  if (!user) return;

  try {
    if (user.username !== locked.name) {
      await user.setUsername(locked.name);
      logger.info('Identity: username restored');
    }
  } catch (e) {
    logger.warn('Identity: could not set username', { err: e.message });
  }

  try {
    if (fs.existsSync(locked.avatarPath)) {
      const buf = fs.readFileSync(locked.avatarPath);
      const hash = user.avatarURL();
      if (!hash || !user.avatar?.startsWith?.('a_')) {
        await user.setAvatar(buf);
      }
    }
  } catch (e) {
    logger.warn('Identity: avatar', { err: e.message });
  }

  try {
    if (fs.existsSync(locked.bannerPath)) {
      const buf = fs.readFileSync(locked.bannerPath);
      await user.setBanner(buf).catch(() => {});
    }
  } catch (e) {
    logger.warn('Identity: banner', { err: e.message });
  }

  for (const [, guild] of client.guilds.cache) {
    const me = guild.members.me;
    if (!me?.manageable) continue;
    if (me.nickname !== locked.nickname) {
      await me.setNickname(locked.nickname).catch(() => {});
    }
  }
}

function startIdentityGuard(client) {
  loadLockedIdentity();
  applyIdentity(client);

  client.on('guildMemberUpdate', async (oldM, newM) => {
    if (newM.id !== client.user.id) return;
    if (newM.nickname !== locked.nickname) {
      await newM.setNickname(locked.nickname).catch(() => {});
    }
  });

  setInterval(() => applyIdentity(client), 30_000);
}

function startActivityRotation(client) {
  let index = 0;
  const interval = configManager.cache.activities?.rotation_interval_ms || 3000;

  const tick = async () => {
    const list = configManager.cache.activities?.activities || [];
    if (!list.length) return;
    const item = list[index % list.length];
    index++;
    const typeMap = {
      PLAYING: ActivityType.Playing,
      WATCHING: ActivityType.Watching,
      LISTENING: ActivityType.Listening,
      COMPETING: ActivityType.Competing,
      STREAMING: ActivityType.Streaming,
    };
    try {
      await client.user.setPresence({
        activities: [{ name: item.name, type: typeMap[item.type] || ActivityType.Playing }],
        status: 'online',
      });
    } catch {
      /* rate limit */
    }
  };

  tick();
  return setInterval(tick, interval);
}

module.exports = { startIdentityGuard, startActivityRotation, applyIdentity, loadLockedIdentity };
