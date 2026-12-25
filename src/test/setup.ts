import 'fake-indexeddb/auto';

// Node has no Cache Storage. This covers only what the app uses.
class MemoryCache {
  items = new Map<string, Blob>();
  async put(key: string, res: Response) { this.items.set(key, await res.blob()); }
  async match(key: string) { const b = this.items.get(key); return b && new Response(b); }
  async delete(key: string) { return this.items.delete(key); }
  async keys() { return [...this.items.keys()].map(k => ({ url: new URL(k, 'http://localhost/').href })); }
}
const all = new Map<string, MemoryCache>();
Object.defineProperty(globalThis, 'caches', { configurable: true, value: {
  open: async (n: string) => { if (!all.has(n)) all.set(n, new MemoryCache()); return all.get(n); },
  delete: async (n: string) => all.delete(n),
} });
