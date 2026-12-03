import type { TleApiResponse } from "@/types/satellite";

const DB_NAME = "orbital-tracker";
const DB_VERSION = 1;
const STORE_NAME = "tle-cache";
const CACHE_KEY = "active";
const LOCAL_STORAGE_KEY = "orbital-tracker:tle:v1";

/** Two hours, matching the server-side revalidation window. */
export const TLE_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

interface TleCacheEntry {
  key: string;
  storedAt: number;
  payload: TleApiResponse;
}

function isFresh(entry: TleCacheEntry, now = Date.now()): boolean {
  return now - entry.storedAt < TLE_CACHE_TTL_MS;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readIndexedDb(): Promise<TleCacheEntry | null> {
  if (typeof indexedDB === "undefined") {
    return null;
  }

  const database = await openDatabase();
  try {
    return await new Promise<TleCacheEntry | null>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(CACHE_KEY);
      request.onsuccess = () => {
        resolve((request.result as TleCacheEntry | undefined) ?? null);
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function writeIndexedDb(entry: TleCacheEntry): Promise<void> {
  if (typeof indexedDB === "undefined") {
    return;
  }

  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(entry);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

function readLocalStorage(): TleCacheEntry | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as TleCacheEntry;
  } catch {
    return null;
  }
}

function writeLocalStorage(entry: TleCacheEntry): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Quota exceeded or storage disabled — IndexedDB remains the primary store.
  }
}

export async function readTleCache(): Promise<TleCacheEntry | null> {
  try {
    const entry = await readIndexedDb();
    if (entry) {
      return entry;
    }
  } catch {
    // Fall through to localStorage.
  }

  return readLocalStorage();
}

export async function writeTleCache(payload: TleApiResponse): Promise<void> {
  const entry: TleCacheEntry = {
    key: CACHE_KEY,
    storedAt: Date.now(),
    payload,
  };

  try {
    await writeIndexedDb(entry);
  } catch {
    // Fall through to localStorage.
  }

  writeLocalStorage(entry);
}

export type TleCacheState = "network" | "cache";

export interface TleLoadResult {
  payload: TleApiResponse;
  /** Whether this session is reading a fresh network payload or a cache. */
  cacheState: TleCacheState;
}

/**
 * Load the TLE catalog from the browser cache when fresh, otherwise fetch
 * `/api/tle` and persist it. Expired cache entries are used as an offline
 * fallback if the network request fails.
 */
export async function loadTleDataWithStatus(
  fetchImpl: typeof fetch = fetch,
): Promise<TleLoadResult> {
  const cached = await readTleCache();

  if (cached && isFresh(cached)) {
    return { payload: cached.payload, cacheState: "cache" };
  }

  try {
    const response = await fetchImpl("/api/tle");
    if (!response.ok) {
      throw new Error(`TLE request failed with HTTP ${response.status}`);
    }

    const payload = (await response.json()) as TleApiResponse;
    if (!payload || !Array.isArray(payload.satellites)) {
      throw new Error("TLE response was malformed");
    }

    await writeTleCache(payload);
    return { payload, cacheState: "network" };
  } catch (error) {
    if (cached) {
      return { payload: cached.payload, cacheState: "cache" };
    }
    throw error;
  }
}

export async function loadTleData(
  fetchImpl: typeof fetch = fetch,
): Promise<TleApiResponse> {
  const result = await loadTleDataWithStatus(fetchImpl);
  return result.payload;
}