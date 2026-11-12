// Lưu sách trong IndexedDB của WebView. Trên Android, dữ liệu này nằm trong bộ nhớ riêng của app
// và còn nguyên khi bạn cập nhật app (miễn là APK ký cùng một khoá, xem README).
// Hai kho: "meta" (thông tin nhẹ để hiện tủ sách) và "content" (toàn bộ chữ).

export const store = {
  db: null,
  mem: { meta: new Map(), content: new Map() },

  async init() {
    try {
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('doc-ho', 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore('meta', { keyPath: 'id' });
          d.createObjectStore('content', { keyPath: 'id' });
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    } catch { this.db = null; }
  },

  tx(name, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(name, mode);
      const r = fn(t.objectStore(name));
      t.oncomplete = () => res(r && r.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  },

  async all() {
    if (!this.db) return [...this.mem.meta.values()];
    try { return await this.tx('meta', 'readonly', s => s.getAll()); } catch { return [...this.mem.meta.values()]; }
  },
  async get(name, id) {
    if (!this.db) return this.mem[name].get(id);
    try { return await this.tx(name, 'readonly', s => s.get(id)); } catch { return this.mem[name].get(id); }
  },
  async put(name, obj) {
    if (!this.db) { this.mem[name].set(obj.id, obj); return; }
    try { await this.tx(name, 'readwrite', s => s.put(obj)); } catch (e) { this.mem[name].set(obj.id, obj); console.warn(e); }
  },
  async del(id) {
    this.mem.meta.delete(id); this.mem.content.delete(id);
    if (!this.db) return;
    try {
      await this.tx('meta', 'readwrite', s => s.delete(id));
      await this.tx('content', 'readwrite', s => s.delete(id));
    } catch {}
  }
};

export const LS = {
  get(k, d) { try { const v = localStorage.getItem('dh:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dh:' + k, JSON.stringify(v)); } catch {} }
};
