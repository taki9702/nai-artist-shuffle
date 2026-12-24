// 앱 통째 백업: IndexedDB의 모든 저장소(설정·기록·그림·작가 분류·노트·등급…)와 localStorage를 zip 파일 하나로.
// - data.json: 저장소마다 [키, 값] 목록. 값 안의 Blob(그림)은 {"$blob": n}으로 바꿔 적는다.
// - blobs/pN.bin: 그림을 압축 없이 이어 붙인 묶음(약 32MB씩). data.json의 blobs[n] = {p, o, l, t}로 찾는다.
// 묶음으로 넣는 건 zip 항목 수(65,535개) 한도와 폰 메모리 때문이다. 불러올 때는 파일을 조금씩 잘라 읽는다.
import * as store from './store.js';
import { ZipWriter, zipEntries, readEntry, textBytes, bytesText } from './zip.js';

const APP = 'nai-supporter', TYPE = 'full', FORMAT = 1;
const PACK = 32 * 1024 * 1024;
const BUSY = new Set(['wait', 'run']);

// 값 안의 Blob을 찾아 자리표로 바꾼다 (원본은 건드리지 않는다)
function strip(v, take) {
  if (v instanceof Blob) return { $blob: take(v) };
  if (Array.isArray(v)) return v.map((x) => strip(x, take));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { const o = {}; for (const k of Object.keys(v)) o[k] = strip(v[k], take); return o; }
  return v;
}
function dress(v, get) {
  if (Array.isArray(v)) return Promise.all(v.map((x) => dress(x, get)));
  if (v && typeof v === 'object') {
    if (typeof v.$blob === 'number' && Object.keys(v).length === 1) return get(v.$blob);
    return (async () => { const o = {}; for (const k of Object.keys(v)) o[k] = await dress(v[k], get); return o; })();
  }
  return Promise.resolve(v);
}

// sink(bytes)에 zip을 차례로 흘려보낸다. step({stage, done, total})로 진행을 알린다.
export async function makeBackup({ sink, step = () => {}, withKey = true, version = '' }) {
  const zw = new ZipWriter(sink);
  const names = await store.storeNames();
  const stores = {}, blobs = [], queue = [];
  const take = (b) => { queue.push(b); return queue.length - 1; };
  const count = {};
  for (const name of names) {
    step({ stage: '기록 모으는 중', done: names.indexOf(name), total: names.length });
    // 그림은 키만 먼저 모으고 하나씩 꺼내 담는다 (한꺼번에 읽으면 폰 메모리가 모자란다)
    if (name === 'images') { const keys = await store.storeKeys(name); count[name] = keys.length; stores[name] = keys.map((k) => [k, { $blob: take({ key: k }) }]); continue; }
    const list = await store.storeEntries(name);
    count[name] = list.length;
    stores[name] = list.map(([k, v]) => [k, strip(v, take)]);
  }
  if (!withKey) for (const p of stores.kv || []) if (p[0] === 'settings' && p[1]?.apiKey) p[1] = { ...p[1], apiKey: '' };
  // 그림 묶음
  let pack = [], size = 0, no = 0, lost = 0;
  const flush = async () => {
    if (!pack.length) return;
    const all = new Uint8Array(size);
    let o = 0;
    for (const b of pack) { all.set(b, o); o += b.length; }
    await zw.add(`blobs/p${no}.bin`, all);
    pack = []; size = 0; no++;
  };
  for (let i = 0; i < queue.length; i++) {
    if (i % 20 === 0) step({ stage: '그림 담는 중', done: i, total: queue.length });
    const q = queue[i];
    const b = q instanceof Blob ? q : await store.storeGet('images', q.key);
    if (!(b instanceof Blob)) { blobs.push(null); lost++; continue; }
    const bytes = new Uint8Array(await b.arrayBuffer());
    if (size && size + bytes.length > PACK) await flush();
    blobs.push({ p: no, o: size, l: bytes.length, t: b.type || '' });
    pack.push(bytes); size += bytes.length;
  }
  await flush();
  step({ stage: '마무리하는 중', done: 1, total: 1 });
  const local = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); local[k] = localStorage.getItem(k); } } catch { /* 없음 */ }
  const data = { app: APP, type: TYPE, format: FORMAT, version, created: Date.now(), withKey, count, packs: no, stores, blobs, local };
  await zw.add('data.json', textBytes(JSON.stringify(data)), { compress: true });
  await zw.finish();
  return { count, images: queue.length - lost, lost };
}

// 파일을 열어 확인만 한다. 지우기 전에 전부 읽을 수 있는지 먼저 본다.
export async function readBackup(file) {
  let entries;
  try { entries = await zipEntries(file); } catch { throw new Error('백업 파일이 아니거나, 끝까지 저장되지 않은 파일이에요'); }
  const de = entries.find((e) => e.name === 'data.json');
  if (!de) throw new Error('NAI 서포터 백업 파일이 아니에요 (작가 도감만 백업한 파일은 도감 설정에서 가져와 주세요)');
  const data = JSON.parse(bytesText(await readEntry(file, de)));
  if (data?.app !== APP || data.type !== TYPE) throw new Error('NAI 서포터 통째 백업 파일이 아니에요');
  if (data.format > FORMAT) throw new Error('더 새 버전의 앱에서 만든 백업이에요. 앱을 먼저 업데이트해 주세요');
  // 묶음마다 실제 데이터가 시작하는 곳 (압축하지 않았으니 잘라 읽으면 된다)
  const starts = [];
  for (let p = 0; p < (data.packs || 0); p++) {
    const e = entries.find((x) => x.name === `blobs/p${p}.bin`);
    if (!e || e.method !== 0) throw new Error('백업 파일의 그림 부분이 망가졌어요');
    const head = new DataView(await file.slice(e.offset, e.offset + 30).arrayBuffer());
    if (head.getUint32(0, true) !== 0x04034b50) throw new Error('백업 파일의 그림 부분이 망가졌어요');
    const start = e.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    if (start + e.size > file.size) throw new Error('백업 파일이 끝까지 저장되지 않았어요');
    starts.push(start);
  }
  for (const b of data.blobs) if (b && (b.p >= starts.length || b.o + b.l > entries.find((x) => x.name === `blobs/p${b.p}.bin`).size)) throw new Error('백업 파일의 그림 부분이 망가졌어요');
  return { data, starts, file };
}

// 지금 앱의 내용을 모두 지우고 백업 내용으로 바꾼다. keepKey: 백업에 API 키가 없으면 지금 키를 남긴다.
export async function applyBackup({ data, starts, file }, { step = () => {}, keepKey = '' } = {}) {
  const have = new Set(await store.storeNames());
  const blobAt = async (n) => { const b = data.blobs[n]; if (!b) return null; const s = starts[b.p] + b.o; return new Blob([await file.slice(s, s + b.l).arrayBuffer()], { type: b.t }); };
  const names = Object.keys(data.stores).filter((n) => have.has(n));
  let done = 0;
  const total = names.reduce((n, k) => n + data.stores[k].length, 0);
  for (const name of [...have]) await store.storeClear(name);
  for (const name of names) {
    const list = data.stores[name];
    let batch = [], bytes = 0;
    const put = async () => { if (batch.length) await store.storePutMany(name, batch); batch = []; bytes = 0; step({ stage: '되살리는 중', done, total }); };
    for (const [k, raw] of list) {
      let v = await dress(raw, async (n) => { const b = await blobAt(n); bytes += b?.size || 0; return b; });
      if (name === 'kv' && k === 'settings' && v && !v.apiKey && keepKey) v = { ...v, apiKey: keepKey };
      if ((name === 'gens' || name === 'dgens' || name === 'tgens' || name === 'ugens') && v && BUSY.has(v.status)) v = { ...v, status: 'stop', error: '백업에서 되살린 그림이에요. 다시 뽑아 주세요' };
      if (name === 'runs' && v?.combos) for (const c of v.combos) for (const im of c.images || []) if (BUSY.has(im.status)) im.status = 'stop';
      if (v === null && name === 'images') { done++; continue; }
      batch.push([k, v]); done++;
      if (batch.length >= 400 || bytes > 24 * 1024 * 1024) await put();
    }
    await put();
  }
  try { localStorage.clear(); for (const [k, v] of Object.entries(data.local || {})) localStorage.setItem(k, v); } catch { /* 없음 */ }
}
