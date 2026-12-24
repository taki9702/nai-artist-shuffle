// 폰 안에 저장: 설정·즐겨찾기(kv), 뽑기 기록(runs), 그림 PNG(images), 상황 뽑기 기록(gens). 모두 IndexedDB.
// v2(상황 뽑기)에서 gens, v3(작가 도감)에서 marks(작가마다 분류)·dgens(도감에서 뽑은 그림), v4(상황 뽑기 · 태그 사전, v3.17에서 상황 뽑기로 합침)에서 tgens, v5(업스케일·도구)에서 ugens가 새로 생겼다. 예전 저장소는 그대로 둔다.
const DB_NAME = 'nai-artist-shuffle';

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 5);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const s of ['kv', 'runs', 'images', 'gens', 'marks', 'dgens', 'tgens', 'ugens']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const req = fn(s);
    if (req) req.onsuccess = () => { result = req.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('저장하지 못했습니다.'));
  });
}

export const kvGet = (key) => tx('kv', 'readonly', (s) => s.get(key));
export const kvSet = (key, value) => tx('kv', 'readwrite', (s) => s.put(value, key));
export const kvDelete = (key) => tx('kv', 'readwrite', (s) => s.delete(key));

export const runPut = (run) => tx('runs', 'readwrite', (s) => s.put(run, run.id));
export const runDelete = (id) => tx('runs', 'readwrite', (s) => s.delete(id));
export async function runList() {
  const all = await tx('runs', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.created - a.created);
}

export const imagePut = (id, blob) => tx('images', 'readwrite', (s) => s.put(blob, id));
export const imageGet = (id) => tx('images', 'readonly', (s) => s.get(id));
export const imageDelete = (id) => tx('images', 'readwrite', (s) => s.delete(id));

export const genPut = (g) => tx('gens', 'readwrite', (s) => s.put(g, g.id));
export const genDelete = (id) => tx('gens', 'readwrite', (s) => s.delete(id));
export async function genList() {
  const all = await tx('gens', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.created - a.created || (b.no || 0) - (a.no || 0));
}

// 상황 뽑기 · 태그 사전 모드의 생성 기록 (원래 상황 뽑기 기록과 따로)
export const tgenPut = (g) => tx('tgens', 'readwrite', (s) => s.put(g, g.id));
export const tgenDelete = (id) => tx('tgens', 'readwrite', (s) => s.delete(id));
export async function tgenList() {
  const all = await tx('tgens', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.created - a.created || (b.no || 0) - (a.no || 0));
}

// 업스케일·도구 모드: 고른 원본과 거기서 만든 결과 (상황 뽑기 기록과 따로)
export const ugenPut = (g) => tx('ugens', 'readwrite', (s) => s.put(g, g.id));
export const ugenDelete = (id) => tx('ugens', 'readwrite', (s) => s.delete(id));
export async function ugenList() {
  const all = await tx('ugens', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => (a.created || 0) - (b.created || 0) || (a.no || 0) - (b.no || 0));
}

// 작가 도감: 작가 한 명의 분류를 한 줄씩 따로 저장한다 (1만 명이 넘어도 누를 때마다 한 줄만 쓴다)
export const markPut = (m) => tx('marks', 'readwrite', (s) => s.put(m, m.tag));
export const markDelete = (tag) => tx('marks', 'readwrite', (s) => s.delete(tag));
export const markList = () => tx('marks', 'readonly', (s) => s.getAll()).then((x) => x || []);
export const dgenPut = (g) => tx('dgens', 'readwrite', (s) => s.put(g, g.id));
export const dgenDelete = (id) => tx('dgens', 'readwrite', (s) => s.delete(id));
export async function dgenList() {
  const all = await tx('dgens', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.created - a.created || (a.no || 0) - (b.no || 0));
}

export async function usage() {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? e.usage : null;
  } catch { return null; }
}

// 통째 백업용: 저장소 이름을 받아 읽고 쓴다
export const storeNames = async () => [...(await db()).objectStoreNames];
export const storeKeys = (name) => tx(name, 'readonly', (s) => s.getAllKeys());
// 키와 값을 한 트랜잭션에서 같이 읽는다 (그 사이에 바뀌어도 짝이 어긋나지 않게)
export async function storeEntries(name) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(name, 'readonly'), s = t.objectStore(name);
    const k = s.getAllKeys(), v = s.getAll();
    t.oncomplete = () => resolve(k.result.map((key, i) => [key, v.result[i]]));
    t.onerror = () => reject(t.error);
  });
}
export const storeGet = (name, key) => tx(name, 'readonly', (s) => s.get(key));
export const storeClear = (name) => tx(name, 'readwrite', (s) => s.clear());
export const storePutMany = (name, pairs) => tx(name, 'readwrite', (s) => { for (const [k, v] of pairs) s.put(v, k); });
