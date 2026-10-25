export interface ModuleManifest {
  name: string;
  version: string;
  description: string;
  author: string;
  depends: string[];
  permissions: ModulePermission[];
  configSchema: Record<string, unknown>;
}

export interface ModulePermission {
  name: string;
  description: string;
  default?: boolean;
}

export interface Module {
  id: string;
  onLoad?: (client: import("discord.js").Client) => Promise<void>;
  onUnload?: (client: import("discord.js").Client) => Promise<void>;
  registerEvents?: Record<string, (...args: unknown[]) => void>;
  getSlashCommands?: () => SlashCommand[];
  getPrefixCommands?: () => Record<string, PrefixCommand>;
}

export interface SlashCommand {
  data: import("discord.js").SlashCommandBuilder | import("discord.js").APIApplicationCommand;
  execute: (interaction: import("discord.js").ChatInputCommandInteraction, client: import("discord.js").Client) => Promise<void>;
  autocomplete?: (interaction: import("discord.js").AutocompleteInteraction) => Promise<void>;
  moduleId: string;
}

export interface PrefixCommand {
  (message: import("discord.js").Message, args: string[], client: import("discord.js").Client): Promise<void>;
}

export interface ModuleInfo {
  id: string;
  loaded: boolean;
  enabled: boolean;
  version?: string;
  description?: string;
  depends?: string[];
  loadTime?: number;
  memoryUsage?: number;
  lastError?: string;
}