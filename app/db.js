// app/db.js
// 会計・入出金・開店/閉店の記録を、iPadの中（IndexedDB）に保存する部品
'use strict';

const DB = (() => {
  let db;
  // name：本番は 'regi'。デモ・練習は別の名前（'regi-demo' など）の、まったく別の保存場所を使う
  function open(name) {
    return new Promise((res, rej) => {
      const r = indexedDB.open(name || 'regi', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        const s = d.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
        s.createIndex('day', 'day');
        const c = d.createObjectStore('cash', { keyPath: 'id', autoIncrement: true });
        c.createIndex('day', 'day');
        d.createObjectStore('days', { keyPath: 'day' });
        d.createObjectStore('kv', { keyPath: 'k' });
      };
      r.onsuccess = () => { db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  }
  function req(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('保存できませんでした'));
    });
  }
  function close() { if (db) { db.close(); db = null; } }
  const put = (store, v) => req(store, 'readwrite', s => s.put(v));
  const add = (store, v) => req(store, 'readwrite', s => s.add(v));
  const get = (store, k) => req(store, 'readonly', s => s.get(k));
  const all = store => req(store, 'readonly', s => s.getAll());
  const byDay = (store, day) => req(store, 'readonly', s => s.index('day').getAll(day));
  const clear = store => req(store, 'readwrite', s => s.clear());
  async function kvGet(k, def) { const r = await get('kv', k); return r ? r.v : def; }
  const kvSet = (k, v) => put('kv', { k, v });

  return { open, close, put, add, get, all, byDay, clear, kvGet, kvSet };
})();
