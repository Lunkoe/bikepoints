const readJson = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch (e) { return fb; } };
const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  try {
    const db = await openIdb();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (e) { return key === 'dataset' ? readJson(KEYS.data, null) : null; }
}

async function idbSet(key, value) {
  try {
    const db = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { if (key === 'dataset') writeJson(KEYS.data, value); }
}

function loadVisited() {
  const set = new Set();
  const add = (a) => Array.isArray(a) && a.forEach((id) => set.add(String(id)));
  add(readJson(KEYS.done, []));
  try { if (typeof GM_getValue === 'function') add(JSON.parse(GM_getValue(KEYS.done, '[]'))); } catch (e) {}
  return set;
}

function saveVisited(set) {
  const list = [...set].sort();
  writeJson(KEYS.done, list);
  try { if (typeof GM_setValue === 'function') GM_setValue(KEYS.done, JSON.stringify(list)); } catch (e) {}
  return list;
}