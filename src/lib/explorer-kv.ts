import { AsyncLocalStorage } from "node:async_hooks";

// Only the public homepage summary crosses regions. Never store search terms,
// product lists, admin data or credentials in this namespace.
export type ExplorerKV = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options: { expirationTtl: number }): Promise<void>;
};

export const explorerKV = new AsyncLocalStorage<ExplorerKV | undefined>();
export const EXPLORER_KEY = "explorer:v5";
// One ten-minute sync interval plus five minutes of scheduling slack.
export const EXPLORER_TTL_SECONDS = 15 * 60;
