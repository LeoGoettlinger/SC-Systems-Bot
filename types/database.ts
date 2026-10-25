export interface DatabaseRow {
  [key: string]: unknown;
}

export interface EconomyRow {
  guild_id: string;
  user_id: string;
  balance: number;
  last_daily: number;
}

export interface LevelingRow {
  guild_id: string;
  user_id: string;
  xp: number;
  level: number;
  last_xp: number;
}

export interface WarningRow {
  id: number;
  guild_id: string;
  user_id: string;
  moderator_id: string;
  reason: string | null;
  created_at: number;
}

export interface TicketRow {
  id: number;
  guild_id: string;
  channel_id: string;
  owner_id: string;
  status: string;
  claimed_by: string | null;
  priority: string;
  created_at: number;
}

export interface BirthdayRow {
  guild_id: string;
  user_id: string;
  day: number;
  month: number;
}

export interface InviteRow {
  guild_id: string;
  user_id: string;
  uses: number;
}

export interface PolicyLogRow {
  id: number;
  event: string;
  detail: string | null;
  created_at: number;
}

export interface CustomCommandRow {
  guild_id: string;
  name: string;
  response: string;
}

export interface AliasRow {
  guild_id: string;
  alias: string;
  command: string;
}

export interface ReminderRow {
  id: number;
  guild_id: string | null;
  user_id: string;
  channel_id: string;
  message: string;
  remind_at: number;
}

export interface ShopItemRow {
  id: number;
  guild_id: string;
  name: string;
  price: number;
  role_id: string | null;
}

export interface ReputationRow {
  guild_id: string;
  user_id: string;
  target_id: string;
  created_at: number;
}

export interface MessageStatsRow {
  guild_id: string;
  user_id: string;
  count: number;
}

export interface StarboardRow {
  guild_id: string;
  source_message_id: string;
  starboard_message_id: string;
}

export interface BankRow {
  guild_id: string;
  user_id: string;
  amount: number;
}

export interface ModlogEntryRow {
  id: number;
  guild_id: string;
  action: string;
  detail: string | null;
  created_at: number;
}

export interface SocialFeedRow {
  id: number;
  guild_id: string;
  url: string;
  channel_id: string;
  last_guid: string | null;
}

export interface PreparedStatementCache {
  [query: string]: any;
}