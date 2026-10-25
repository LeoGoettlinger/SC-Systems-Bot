export interface KeyData {
  max_servers: number;
  expires_at: string | null;
  description: string;
  disabled: boolean;
  created_at: string;
  redemptions: import("./config").KeyRedemption[];
  modules: string[] | null;
}

export interface KeyCreateOptions {
  maxServers?: number;
  expiresAt?: string | null;
  description?: string;
  modules?: string[] | null;
}

export interface KeyValidationResult {
  allowed: boolean;
  violations: string[];
}

export interface PolicyViolation {
  code: string;
  message: string;
}

export const POLICY_VIOLATIONS = {
  PAID_KEY: "Keys must be free – price/payment fields are not allowed.",
  MONETIZATION: "Monetizing bot access violates Discord Developer Policy.",
  PAYWALL: "Paywalling standard bot features is not permitted.",
  RESALE: "Reselling or sublicensing bot activation is not permitted.",
} as const;

export type PolicyViolationCode = keyof typeof POLICY_VIOLATIONS;