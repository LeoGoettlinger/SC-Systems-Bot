export interface BotConfig {
  database: DatabaseConfig;
  keys: KeysConfig;
  admin: AdminConfig;
  default_language: string;
  setup_required?: boolean;
}

export interface DatabaseConfig {
  path: string;
}

export interface KeysConfig {
  enabled: boolean;
  activation_reminder_minutes?: number;
}

export interface AdminConfig {
  guild_id: string;
}

export interface DashboardConfig {
  enabled: boolean;
  port: number;
  host: string;
  session_secret: string;
  oauth: OAuthConfig;
}

export interface OAuthConfig {
  client_id: string;
  client_secret: string;
  redirect_uri: string;
}

export interface ModuleConfig {
  modules: Record<string, ModuleEntry>;
}

export interface ModuleEntry {
  enabled?: boolean;
  config?: Record<string, unknown>;
}

export interface ModuleDefaultConfig {
  enabled?: boolean;
  config?: Record<string, unknown>;
}

export interface ServerConfig {
  activated: boolean;
  activation_key: string | null;
  language: string;
  prefix: PrefixConfig;
  setup_channel_id: string | null;
  modules: Record<string, ServerModuleConfig>;
  licensed_modules?: string[] | null;
  activated_at?: string;
}

export interface PrefixConfig {
  enabled: boolean;
  char: string;
}

export interface ServerModuleConfig {
  enabled?: boolean;
  config?: Record<string, unknown>;
}

export interface KeysFile {
  keys: Record<string, KeyEntry>;
}

export interface KeyEntry {
  max_servers: number;
  expires_at: string | null;
  description: string;
  disabled: boolean;
  created_at: string;
  redemptions: KeyRedemption[];
  modules: string[] | null;
}

export interface KeyRedemption {
  guild_id: string;
  at: string;
}

export interface ActivitiesConfig {
  activities: ActivityEntry[];
}

export interface ActivityEntry {
  name: string;
  type: number;
}