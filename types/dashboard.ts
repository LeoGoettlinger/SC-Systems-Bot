export interface DashboardSession {
  userId: string;
  username: string;
  avatar: string | null;
  guilds: DashboardGuild[];
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface DashboardGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
  features: string[];
  activated: boolean;
  modules: Record<string, GuildModuleConfig>;
}

export interface GuildModuleConfig {
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface HealthCheckResponse {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  uptime: number;
  checks: HealthCheck[];
}

export interface HealthCheck {
  name: string;
  status: "pass" | "warn" | "fail";
  latencyMs?: number;
  message?: string;
  details?: Record<string, unknown>;
}

export interface MetricsResponse {
  commandsTotal: number;
  errorsTotal: number;
  guilds: number;
  users: number;
  voiceConnections: number;
  queueDepth: number;
  dbLatencyMs: number;
  shardStatus: Record<number, ShardStatus>;
}

export interface ShardStatus {
  id: number;
  status: number;
  latency: number;
  guilds: number;
}

export interface AuditLogEntry {
  id: number;
  guildId: string;
  userId: string;
  action: string;
  targetId?: string;
  targetType?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
}

export interface ServerTemplate {
  name: string;
  description: string;
  modules: Record<string, GuildModuleConfig>;
  config: Partial<import("./config").ServerConfig>;
}