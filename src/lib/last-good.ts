import "server-only";

import { after } from "next/server";
import { EXPLORER_KEY, EXPLORER_TTL_SECONDS, explorerKV } from "./explorer-kv";
import { isSupabaseConfigured } from "./env";

const REFRESH_MS = 60_000;
const MAX_FRESH_MS = 5 * 60_000;
const MAX_EXPLORER_MS = EXPLORER_TTL_SECONDS * 1000;
const refreshing = new Set<string>();
const TTL_SECONDS = 6 * 60 * 60;
// Filtered lists can be several MB each. Reserve the explorer separately so
// arbitrary searches cannot evict it or grow the isolate without bound.
const MAX_LISTS = 64;
const MAX_LIST_CHARS = 6_000_000;
const lists = new Map<string, string>();
let explorer: string | undefined;

function remember(key: string, json: string) {
  if (key === "explorer") {
    explorer = json;
    return;
  }
  lists.delete(key);
  if (key.length + json.length > MAX_LIST_CHARS) return;
  lists.set(key, json);
  let size = 0;
  for (const [id, value] of lists) size += id.length + value.length;
  for (const [id, value] of lists) {
    if (lists.size <= MAX_LISTS && size <= MAX_LIST_CHARS) break;
    lists.delete(id);
    size -= id.length + value.length;
  }
}

function workerCache() {
  return (globalThis.caches as CacheStorage & { default?: Cache } | undefined)?.default;
}

async function cacheUrl(key: string) {
  // Keep user search terms out of cache URLs.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `https://aisitebijia.xiweiniboss.workers.dev/__last-good/v5/${hash}`;
}

type Snapshot = { generatedAt: string };

async function readSnapshot<T extends Snapshot>(key: string): Promise<T | null> {
  const local = key === "explorer" ? explorer : lists.get(key);
  let latest: T | undefined = local ? JSON.parse(local) : undefined;
  if (latest && Date.parse(latest.generatedAt) > Date.now() - REFRESH_MS) return latest;
  try {
    const cache = workerCache();
    const response = cache && await cache.match(await cacheUrl(key));
    if (response?.ok) {
      const shared: T = await response.json();
      if (!latest || shared.generatedAt > latest.generatedAt) latest = shared;
    }
  } catch (error) {
    console.warn("Could not read last good quotes:", error);
  }
  // A cold PoP can reuse the last cron result instead of scanning raw_offers.
  const kv = key === "explorer" && explorerKV.getStore();
  if (kv && (!latest || Date.parse(latest.generatedAt) <= Date.now() - MAX_FRESH_MS)) {
    try {
      const json = await kv.get(EXPLORER_KEY);
      if (json) {
        const shared = JSON.parse(json);
        const age = Date.now() - Date.parse(shared?.generatedAt);
        if (shared?.configured && Array.isArray(shared.products) && age >= 0 && age < MAX_EXPLORER_MS &&
            (!latest || shared.generatedAt > latest.generatedAt)) {
          remember(key, json);
          latest = shared;
        }
      }
    } catch (error) {
      console.warn("Could not read homepage snapshot:", error);
    }
  }
  return latest && Date.parse(latest.generatedAt) > Date.now() - TTL_SECONDS * 1000 ? latest : null;
}

export async function readPublicData<T extends Snapshot>(
  key: string,
  read: () => Promise<T>,
): Promise<(T & { stale?: boolean }) | null> {
  // Demo reads never touch either cache, even if a previous snapshot exists.
  if (!isSupabaseConfigured()) return read();

  // Only reuse the public summary and per-product lists on the normal path.
  // Arbitrary searches keep their error-only fallback.
  if (key === "explorer" || key.startsWith("product:")) {
    const snapshot = await readSnapshot<T>(key);
    if (snapshot) {
      const age = Date.now() - Date.parse(snapshot.generatedAt);
      if (age >= 0 && age < (key === "explorer" ? MAX_EXPLORER_MS : MAX_FRESH_MS)) {
        if (age >= REFRESH_MS && !refreshing.has(key)) {
          // Keep I/O in its originating Worker request. Other requests can
          // serve the snapshot without awaiting a cross-request promise.
          refreshing.add(key);
          after(refresh(key, read).finally(() => refreshing.delete(key)));
        }
        return age >= MAX_FRESH_MS ? { ...snapshot, stale: true } : snapshot;
      }
    }
  }

  return refresh(key, read);
}

async function refresh<T extends Snapshot>(
  key: string,
  read: () => Promise<T>,
  retry = true,
): Promise<(T & { stale?: boolean }) | null> {
  let result: T;
  try {
    result = await read();
  } catch (error) {
    console.warn(`Supabase ${key.split(":", 1)[0]} read failed:`, error);
    const previous = await readSnapshot<T>(key);
    if (previous) return { ...previous, stale: true };
    // A cold Worker has no snapshot to serve during a transient database error.
    if (retry && error && typeof error === "object") {
      const { code, message } = error as { code?: string; message?: string };
      if (code === "57014" || /timeout|timed out|fetch failed|connection reset/i.test(message || "")) {
        return refresh(key, read, false);
      }
    }
    return null;
  }

  try {
    const json = JSON.stringify(result);
    remember(key, json);
    const cache = workerCache();
    if (cache) {
      await cache.put(await cacheUrl(key), new Response(json, {
        headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${TTL_SECONDS}` },
      }));
    }
  } catch (error) {
    console.warn("Could not save last good quotes:", error);
  }
  return result;
}
