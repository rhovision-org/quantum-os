// persist/backends.ts — storage backends behind the record adapter.
//
// Production uses the browser's localStorage for synchronous room records.
// Tests and degraded mode use InMemoryStorage or injectable wrappers. No code
// outside the composition root should reach for `localStorage` directly.

import type { StorageLike } from "./records.js";

export function browserLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function browserSessionStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

export class InMemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  keys(): string[] {
    return [...this.values.keys()];
  }

  clone(): InMemoryStorage {
    const copy = new InMemoryStorage();
    for (const [key, value] of this.values) copy.setItem(key, value);
    return copy;
  }
}

export function memoryStorage(initial: Record<string, string> = {}): InMemoryStorage {
  const storage = new InMemoryStorage();
  for (const [key, value] of Object.entries(initial)) storage.setItem(key, value);
  return storage;
}
