const { z } = require('zod');

/**
 * @typedef {Object} PrefixConfig
 * @property {boolean} enabled
 * @property {string} char
 */

const PrefixConfigSchema = z.object({
  enabled: z.boolean().default(false),
  char: z.string().min(1).max(5).default('!'),
});

/**
 * @typedef {Object} ServerModuleConfig
 * @property {boolean} [enabled]
 * @property {Record<string, unknown>} [config]
 */

const ServerModuleConfigSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.unknown()).optional(),
});

/**
 * @typedef {Object} ServerConfig
 * @property {boolean} activated
 * @property {string|null} activation_key
 * @property {string} language
 * @property {PrefixConfig} prefix
 * @property {string|null} setup_channel_id
 * @property {Record<string, ServerModuleConfig>} modules
 * @property {string[]|null} [licensed_modules]
 * @property {string} [activated_at]
 */

const ServerConfigSchema = z.object({
  activated: z.boolean().default(false),
  activation_key: z.string().nullable().default(null),
  language: z.string().min(2).max(5).default('de'),
  prefix: PrefixConfigSchema,
  setup_channel_id: z.string().nullable().default(null),
  modules: z.record(ServerModuleConfigSchema),
  licensed_modules: z.array(z.string()).nullable().optional(),
  activated_at: z.string().datetime().optional(),
});

/**
 * @typedef {Object} ModuleEntry
 * @property {boolean} [enabled]
 * @property {Record<string, unknown>} [config]
 */

const ModuleEntrySchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.unknown()).optional(),
});

/**
 * @typedef {Object} ModuleConfig
 * @property {Record<string, ModuleEntry>} modules
 */

const ModuleConfigSchema = z.object({
  modules: z.record(ModuleEntrySchema),
});

/**
 * @typedef {Object} ModuleDefaultConfig
 * @property {boolean} [enabled]
 * @property {Record<string, unknown>} [config]
 */

const ModuleDefaultConfigSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.unknown()).optional(),
});

/**
 * @typedef {Object} KeysConfig
 * @property {boolean} enabled
 * @property {number} activation_reminder_minutes
 */

const KeysConfigSchema = z.object({
  enabled: z.boolean().default(true),
  activation_reminder_minutes: z.number().int().positive().default(60),
});

/**
 * @typedef {Object} AdminConfig
 * @property {string} guild_id
 */

const AdminConfigSchema = z.object({
  guild_id: z.string().min(1),
});

/**
 * @typedef {Object} DatabaseConfig
 * @property {string} path
 */

const DatabaseConfigSchema = z.object({
  path: z.string().min(1).default('data/sc-systems.db'),
});

/**
 * @typedef {Object} OAuthConfig
 * @property {string} client_id
 * @property {string} client_secret
 * @property {string} redirect_uri
 */

const OAuthConfigSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  redirect_uri: z.string().url(),
});

/**
 * @typedef {Object} DashboardConfig
 * @property {Object} dashboard
 * @property {boolean} dashboard.enabled
 * @property {number} dashboard.port
 * @property {string} dashboard.host
 * @property {string} dashboard.session_secret
 * @property {OAuthConfig} dashboard.oauth
 */

const DashboardConfigSchema = z.object({
  dashboard: z.object({
    enabled: z.boolean().default(false),
    port: z.number().int().min(1).max(65535).default(3000),
    host: z.string().default('0.0.0.0'),
    session_secret: z.string().min(32),
    oauth: OAuthConfigSchema,
  }),
});

/**
 * @typedef {Object} BotConfig
 * @property {DatabaseConfig} database
 * @property {KeysConfig} keys
 * @property {AdminConfig} admin
 * @property {string} default_language
 * @property {boolean} [setup_required]
 */

const BotConfigSchema = z.object({
  database: DatabaseConfigSchema,
  keys: KeysConfigSchema,
  admin: AdminConfigSchema,
  default_language: z.string().min(2).max(5).default('de'),
  setup_required: z.boolean().optional(),
});

/**
 * @typedef {Object} KeyEntry
 * @property {number} max_servers
 * @property {string|null} expires_at
 * @property {string} description
 * @property {boolean} disabled
 * @property {string} created_at
 * @property {Array<{guild_id: string, at: string}>} redemptions
 * @property {string[]|null} modules
 */

const KeyEntrySchema = z.object({
  max_servers: z.number().int().positive().default(1),
  expires_at: z.string().datetime().nullable().default(null),
  description: z.string().default(''),
  disabled: z.boolean().default(false),
  created_at: z.string().datetime(),
  redemptions: z.array(
    z.object({
      guild_id: z.string(),
      at: z.string().datetime(),
    })
  ),
  modules: z.array(z.string()).nullable().default(null),
});

/**
 * @typedef {Object} KeysFile
 * @property {Record<string, KeyEntry>} keys
 */

const KeysFileSchema = z.object({
  keys: z.record(KeyEntrySchema),
});

/**
 * @typedef {Object} ActivityEntry
 * @property {string} name
 * @property {number} type
 */

const ActivityEntrySchema = z.object({
  name: z.string().min(1),
  type: z.number().int().min(0).max(5),
});

/**
 * @typedef {Object} ActivitiesConfig
 * @property {ActivityEntry[]} activities
 */

const ActivitiesConfigSchema = z.object({
  activities: z.array(ActivityEntrySchema),
});

const ConfigSchemas = {
  config: BotConfigSchema,
  modules: ModuleConfigSchema,
  keys: KeysFileSchema,
  dashboard: DashboardConfigSchema,
  activities: ActivitiesConfigSchema,
  server: ServerConfigSchema,
  moduleDefault: ModuleDefaultConfigSchema,
};

function validateConfig(schema, data, configName) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const errors = result.error.issues.map(e => `${e.path.join('.')}: ${e.message}`).join('; ');
    throw new Error(`Invalid ${configName} config: ${errors}`);
  }
  return result.data;
}

module.exports = {
  validateConfig,
  BotConfigSchema,
  ModuleConfigSchema,
  KeysFileSchema,
  DashboardConfigSchema,
  ActivitiesConfigSchema,
  ServerConfigSchema,
  ModuleDefaultConfigSchema,
  ConfigSchemas,
  PrefixConfigSchema,
  ServerModuleConfigSchema,
  ModuleEntrySchema,
  KeysConfigSchema,
  AdminConfigSchema,
  DatabaseConfigSchema,
  OAuthConfigSchema,
  KeyEntrySchema,
  ActivityEntrySchema,
};
