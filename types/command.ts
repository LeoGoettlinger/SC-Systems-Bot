import { ChatInputCommandInteraction, AutocompleteInteraction, Message } from "discord.js";

export interface CommandContext {
  guildId: string | null;
  userId: string;
  channelId: string;
  locale: string;
}

export interface SlashCommandHandler {
  (interaction: ChatInputCommandInteraction, client: import("discord.js").Client): Promise<void>;
}

export interface AutocompleteHandler {
  (interaction: AutocompleteInteraction): Promise<void>;
}

export interface PrefixCommandHandler {
  (message: Message, args: string[], client: import("discord.js").Client): Promise<void>;
}

export interface CommandCooldown {
  userId: string;
  guildId: string | null;
  commandName: string;
  expiresAt: number;
}

export interface RateLimitBucket {
  key: string;
  tokens: number;
  lastRefill: number;
}

export interface RateLimitConfig {
  global: RateLimitTier;
  guild: RateLimitTier;
  channel: RateLimitTier;
  user: RateLimitTier;
}

export interface RateLimitTier {
  limit: number;
  windowMs: number;
}