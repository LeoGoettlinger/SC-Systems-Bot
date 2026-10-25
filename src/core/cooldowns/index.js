const DEFAULT_COOLDOWNS = {
  global: { limit: 50, windowMs: 60000 },
  guild: { limit: 20, windowMs: 60000 },
  channel: { limit: 10, windowMs: 60000 },
  user: { limit: 5, windowMs: 60000 },
};

class SlidingWindowRateLimiter {
  constructor(options = {}) {
    this.buckets = new Map();
    this.defaultLimits = { ...DEFAULT_COOLDOWNS, ...options.defaultLimits };
    this.commandOverrides = new Map(options.commandOverrides || []);
    this.cleanupInterval = setInterval(() => this.cleanup(), options.cleanupIntervalMs || 300000);
    this.cleanupInterval.unref();
  }

  getBucketKey(type, identifier, commandName) {
    return `${type}:${identifier}:${commandName}`;
  }

  getLimits(commandName) {
    return this.commandOverrides.get(commandName) || this.defaultLimits;
  }

  setCommandOverride(commandName, limits) {
    this.commandOverrides.set(commandName, { ...this.defaultLimits, ...limits });
  }

  removeCommandOverride(commandName) {
    this.commandOverrides.delete(commandName);
  }

  checkLimit(type, identifier, commandName, cost = 1) {
    const limits = this.getLimits(commandName);
    const limit = limits[type];
    if (!limit) return { allowed: true, remaining: Infinity, resetAt: null };

    const key = this.getBucketKey(type, identifier, commandName);
    const now = Date.now();
    const windowStart = now - limit.windowMs;

    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { requests: [], createdAt: now };
      this.buckets.set(key, bucket);
    }

    bucket.requests = bucket.requests.filter(ts => ts > windowStart);

    if (bucket.requests.length + cost > limit.limit) {
      const oldest = bucket.requests[0];
      const resetAt = oldest ? oldest + limit.windowMs : now + limit.windowMs;
      return { allowed: false, remaining: 0, resetAt, retryAfter: resetAt - now };
    }

    for (let i = 0; i < cost; i++) {
      bucket.requests.push(now);
    }

    return {
      allowed: true,
      remaining: limit.limit - bucket.requests.length,
      resetAt: now + limit.windowMs,
    };
  }

  checkAll(identifier, commandName, context = {}) {
    const results = {
      global: this.checkLimit('global', 'global', commandName),
      guild: context.guildId
        ? this.checkLimit('guild', context.guildId, commandName)
        : { allowed: true, remaining: Infinity, resetAt: null },
      channel: context.channelId
        ? this.checkLimit('channel', context.channelId, commandName)
        : { allowed: true, remaining: Infinity, resetAt: null },
      user: this.checkLimit('user', identifier, commandName),
    };

    const denied = Object.entries(results).find(([, r]) => !r.allowed);
    if (denied) {
      return { allowed: false, bucket: denied[0], ...denied[1] };
    }

    return { allowed: true, buckets: results };
  }

  consume(identifier, commandName, context = {}, cost = 1) {
    const limits = this.getLimits(commandName);
    const now = Date.now();

    const bucketsToUpdate = [{ type: 'global', id: 'global' }];

    if (context.guildId) bucketsToUpdate.push({ type: 'guild', id: context.guildId });
    if (context.channelId) bucketsToUpdate.push({ type: 'channel', id: context.channelId });
    bucketsToUpdate.push({ type: 'user', id: identifier });

    for (const { type, id } of bucketsToUpdate) {
      const limit = limits[type];
      if (!limit) continue;

      const key = this.getBucketKey(type, id, commandName);
      const windowStart = now - limit.windowMs;

      let bucket = this.buckets.get(key);
      if (!bucket) {
        bucket = { requests: [], createdAt: now };
        this.buckets.set(key, bucket);
      }

      bucket.requests = bucket.requests.filter(ts => ts > windowStart);

      for (let i = 0; i < cost; i++) {
        bucket.requests.push(now);
      }
    }

    return this.checkAll(identifier, commandName, context);
  }

  getRemaining(identifier, commandName, context = {}) {
    const results = this.checkAll(identifier, commandName, context);
    if (!results.allowed) return results;

    const limits = this.getLimits(commandName);
    const now = Date.now();

    return {
      allowed: true,
      buckets: {
        global: this.getBucketRemaining('global', 'global', commandName, limits.global, now),
        guild: context.guildId
          ? this.getBucketRemaining('guild', context.guildId, commandName, limits.guild, now)
          : { remaining: Infinity },
        channel: context.channelId
          ? this.getBucketRemaining('channel', context.channelId, commandName, limits.channel, now)
          : { remaining: Infinity },
        user: this.getBucketRemaining('user', identifier, commandName, limits.user, now),
      },
    };
  }

  getBucketRemaining(type, identifier, commandName, limit, now) {
    if (!limit) return { remaining: Infinity };
    const key = this.getBucketKey(type, identifier, commandName);
    const bucket = this.buckets.get(key);
    if (!bucket) return { remaining: limit.limit, resetAt: now + limit.windowMs };
    const windowStart = now - limit.windowMs;
    const validRequests = bucket.requests.filter(ts => ts > windowStart);
    return {
      remaining: Math.max(0, limit.limit - validRequests.length),
      resetAt: now + limit.windowMs,
    };
  }

  reset(identifier, commandName, context = {}) {
    const keys = [this.getBucketKey('global', 'global', commandName)];
    if (context.guildId) keys.push(this.getBucketKey('guild', context.guildId, commandName));
    if (context.channelId) keys.push(this.getBucketKey('channel', context.channelId, commandName));
    keys.push(this.getBucketKey('user', identifier, commandName));

    for (const key of keys) {
      this.buckets.delete(key);
    }
  }

  cleanup() {
    const now = Date.now();
    for (const [key, bucket] of this.buckets.entries()) {
      const parts = key.split(':');
      const type = parts[0];
      const limits = this.defaultLimits[type];
      if (!limits) continue;
      const windowStart = now - limits.windowMs;
      bucket.requests = bucket.requests.filter(ts => ts > windowStart);
      if (bucket.requests.length === 0 && now - bucket.createdAt > limits.windowMs * 2) {
        this.buckets.delete(key);
      }
    }
  }

  getStats() {
    return {
      totalBuckets: this.buckets.size,
      commandOverrides: this.commandOverrides.size,
    };
  }

  destroy() {
    clearInterval(this.cleanupInterval);
    this.buckets.clear();
    this.commandOverrides.clear();
  }
}

const cooldownManager = new SlidingWindowRateLimiter();

module.exports = {
  SlidingWindowRateLimiter,
  cooldownManager,
  DEFAULT_COOLDOWNS,
};
