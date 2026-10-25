const { getDb } = require('./database');
const logger = require('./logger');

const VIOLATIONS = {
  PAID_KEY: 'Keys must be free – price/payment fields are not allowed.',
  MONETIZATION: 'Monetizing bot access violates Discord Developer Policy.',
  PAYWALL: 'Paywalling standard bot features is not permitted.',
  RESALE: 'Reselling or sublicensing bot activation is not permitted.',
};

function logPolicy(event, detail) {
  try {
    getDb()
      .prepare('INSERT INTO policy_log (event, detail, created_at) VALUES (?, ?, ?)')
      .run(event, detail, Date.now());
  } catch {
    /* db may not be ready */
  }
  logger.warn(`Policy: ${event}`, { detail });
}

/**
 * Validates key creation/redemption against Discord ToS / Developer Policy (free-only).
 * Returns { allowed: boolean, violations: string[] }
 */
function validateKey(keyData, context = 'create') {
  const violations = [];
  if (!keyData) return { allowed: false, violations: ['Invalid key data'] };

  const forbidden = [
    'price',
    'cost',
    'payment',
    'stripe',
    'paypal',
    'currency_amount',
    'paid',
    'premium_tier',
  ];
  for (const field of forbidden) {
    if (keyData[field] != null && keyData[field] !== false && keyData[field] !== 0) {
      violations.push(VIOLATIONS.PAID_KEY);
      break;
    }
  }
  if (keyData.monetization === true || keyData.sellable === true) {
    violations.push(VIOLATIONS.MONETIZATION);
  }
  if (keyData.paywall_features === true) {
    violations.push(VIOLATIONS.PAYWALL);
  }
  if (keyData.resale_allowed === true) {
    violations.push(VIOLATIONS.RESALE);
  }

  if (violations.length) {
    logPolicy(`key_${context}_blocked`, violations.join('; '));
  }

  return { allowed: violations.length === 0, violations: [...new Set(violations)] };
}

function handleViolation(client, guild, violations) {
  const msg = `⚠️ **SC-Systems Bot – Policy**\n${violations.join('\n')}\nThis action was refused and logged.`;
  if (guild) {
    guild.channels.cache
      .find(c => c.isTextBased() && c.permissionsFor(client.user)?.has('SendMessages'))
      ?.send({ content: msg })
      .catch(() => {});
  }
  return msg;
}

module.exports = { validateKey, handleViolation, logPolicy, VIOLATIONS };
