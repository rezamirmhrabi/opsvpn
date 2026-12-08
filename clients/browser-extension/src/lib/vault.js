/*
 * Secret storage for the background: VPN password and API tokens.
 *
 * Secrets are encrypted with AES-256-GCM before they are written to
 * storage.local. The key is a non-extractable WebCrypto key kept in the
 * extension's IndexedDB: it can be used by this extension but never read back
 * as bytes, so the profile's storage files never hold the secrets in plain
 * text. If WebCrypto or IndexedDB is unavailable the secrets live in memory
 * only (storage.session) and the user signs in again after a browser restart.
 */
// eslint-disable-next-line no-unused-vars
const Vault = (() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const DB = 'opsvpn-vault';
  const STORE = 'keys';
  let keyPromise = null;

  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => { open.result.close(); resolve(req.result); };
        tx.onerror = () => { open.result.close(); reject(tx.error); };
      };
    });
  }

  function key() {
    keyPromise = keyPromise || (async () => {
      const existing = await idb('readonly', (s) => s.get('aes'));
      if (existing) return existing;
      const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await idb('readwrite', (s) => s.put(k, 'aes'));
      return k;
    })().catch((e) => { keyPromise = null; throw e; });
    return keyPromise;
  }

  async function seal(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(obj));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), data);
    return { v: 1, iv: b64(iv), ct: b64(ct) };
  }

  async function unseal(box) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await key(), unb64(box.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  let cache = null;
  return {
    async get() {
      if (cache) return { ...cache };
      try {
        const { vault } = await api.storage.local.get('vault');
        cache = vault ? await unseal(vault) : {};
      } catch {
        // Key lost or crypto unavailable: fall back to the in-memory copy, if any.
        const { vaultMem } = (await api.storage.session?.get('vaultMem')) || {};
        cache = vaultMem || {};
      }
      return { ...cache };
    },
    async set(obj) {
      cache = { ...obj };
      try {
        await api.storage.local.set({ vault: await seal(cache) });
      } catch {
        await api.storage.local.remove('vault');
        await api.storage.session?.set({ vaultMem: cache });
      }
    },
    async clear() {
      cache = {};
      await api.storage.local.remove('vault');
      await api.storage.session?.remove('vaultMem');
    },
  };
})();
