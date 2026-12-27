// 폰끼리 옮기기: 보내는 폰이 내줄 것(snapshot·sender)과 받는 폰이 합치는 방법(receive).
// 옮기는 것: 작가 도감(분류·탭·노트·작태), 상황·캐릭터 노트, 뽑은 그림과 기록(상황 뽑기·업스케일·도구·도감·셔플·CG 묶음·레퍼런스)과 거기 붙은 평가·폴더, 태그 사전에서 고친 태그.
// 안 옮기는 것: 설정, API 키, 쓰던 프롬프트. 겹치면 나중에 고친 쪽을 남기고, 이미 있는 그림은 건너뛴다. 아무것도 지우지 않는다.
import * as store from './store.js';
import { DEFAULT_FAVS } from './defaults.js';

const KV = ['atlasCats', 'atlasNotes', 'atlasMixes', 'notes', 'favs', 'styleMeta', 'folders', 'cgSets', 'refs', 'tdict', 'lookCats', 'lookMarks'];
const PART = 2 * 1024 * 1024;   // 한 번에 주고받는 크기
const arr = (x) => (Array.isArray(x) ? x : []);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const dec = (b) => JSON.parse(new TextDecoder().decode(b));

// ---------------------------------------------------------------- 보내는 폰
async function snapshot() {
  const kv = {};
  for (const k of KV) kv[k] = await store.kvGet(k);
  const runs = (await store.runList()).map((r) => ({ ...r, combos: arr(r.combos).map((c) => ({ ...c, images: arr(c.images).filter((i) => i.status === 'done' && i.id) })) }));
  return {
    kv, runs, marks: await store.markList(),
    gens: (await store.genList()).filter((g) => g.status === 'done' && g.imgId),
    dgens: (await store.dgenList()).filter((g) => g.status === 'done' && g.imgId),
    ugens: (await store.ugenList()).filter((g) => g.status === 'done' && g.imgId),
    images: await store.storeKeys('images'),
  };
}
// 받는 폰의 물음에 대답하는 함수를 만든다. on({done, total})은 받는 폰이 알려 준 진행.
export function sender(on = () => {}) {
  let data = null, last = { key: null, blob: null };
  const blobOf = async (key) => { if (last.key !== key) last = { key, blob: await store.imageGet(key) }; return last.blob; };
  return async (q) => {
    if (q.op === 'start') { data = enc(await snapshot()); return enc({ size: data.length }); }
    if (q.op === 'data') return data.subarray(q.o, q.o + q.l);
    if (q.op === 'sizes') return enc(await Promise.all(q.keys.map(async (k) => { const b = await store.imageGet(k); return b instanceof Blob ? [b.size, b.type] : null; })));
    if (q.op === 'get') {
      const out = new Uint8Array(q.parts.reduce((n, p) => n + p[2], 0));
      let at = 0;
      for (const [key, o, l] of q.parts) {
        const b = await blobOf(key);
        const bytes = b instanceof Blob ? new Uint8Array(await b.slice(o, o + l).arrayBuffer()) : null;
        if (bytes?.length !== l) throw new Error('그 사이에 지워진 그림이 있어요. 다시 시도해 주세요');
        out.set(bytes, at); at += l;
      }
      on(q.at || {});
      return out;
    }
    if (q.op === 'done') { on({ finished: true }); return enc({}); }
    throw new Error('두 폰의 앱 버전이 달라요. 둘 다 최신으로 업데이트해 주세요');
  };
}

// ---------------------------------------------------------------- 받는 폰
// ask(q) -> Uint8Array. 그림을 먼저 다 받고 기록은 맨 끝에 한꺼번에 합친다: 중간에 끊겨도 앱 내용은 그대로고, 다시 하면 받은 그림은 건너뛴다.
export async function receive(ask, step = () => {}) {
  step({ stage: '목록 받는 중' });
  const { size } = dec(await ask({ op: 'start' }));
  const raw = new Uint8Array(size);
  for (let o = 0; o < size; o += PART) raw.set(await ask({ op: 'data', o, l: Math.min(PART, size - o) }), o);
  const them = dec(raw);
  const have = new Set(await store.storeKeys('images'));
  const want = them.images.filter((k) => !have.has(k));
  const list = [];
  for (let i = 0; i < want.length; i += 100) {
    step({ stage: '새 그림 찾는 중', done: i, total: want.length });
    const keys = want.slice(i, i + 100);
    dec(await ask({ op: 'sizes', keys })).forEach((s, j) => { if (s) list.push({ key: keys[j], size: s[0], type: s[1] }); });
  }
  const bytes = list.reduce((n, x) => n + x.size, 0);
  let got = 0, done = 0, i = 0, off = 0, bits = [];
  while (i < list.length) {
    // 작은 그림은 여러 장을 묶고, 큰 그림은 나눠서 PART만큼씩 받는다
    const parts = [];
    let n = 0, j = i, o = off;
    while (j < list.length && n < PART && parts.length < 200) { const l = Math.min(list[j].size - o, PART - n); parts.push([list[j].key, o, l]); n += l; o += l; if (o >= list[j].size) { j++; o = 0; } }
    const buf = await ask({ op: 'get', parts, at: { done, total: list.length } });
    if (buf.length !== n) throw new Error('그림을 끝까지 받지 못했어요');
    const ready = [];
    let at = 0;
    for (const p of parts) {
      bits.push(buf.slice(at, at + p[2])); at += p[2]; off += p[2];
      if (off >= list[i].size) { ready.push([list[i].key, new Blob(bits, { type: list[i].type })]); bits = []; off = 0; i++; }
    }
    if (ready.length) await store.storePutMany('images', ready);
    done += ready.length; got += n;
    step({ stage: '그림 받는 중', done, total: list.length, got, bytes });
  }
  step({ stage: '합치는 중' });
  const r = await merge(them);
  await ask({ op: 'done' }).catch(() => {});
  return { ...r, images: list.length, skipped: them.images.length - want.length };
}

const byName = (mine, theirs) => {   // 탭·폴더: 번호나 이름이 같으면 같은 것으로 본다. 번호 -> 이 폰의 번호
  const map = {};
  for (const c of theirs) {
    if (!c?.id) continue;
    let m = mine.find((x) => x.id === c.id) || mine.find((x) => x.name === c.name);
    if (!m) { m = { ...c }; mine.push(m); }
    map[c.id] = m.id;
  }
  return map;
};
const addNew = (mine, theirs, same = (a, b) => a.id === b.id) => { let n = 0; for (const x of theirs) if (x && !mine.some((y) => same(x, y))) { mine.push(x); n++; } return n; };

export async function merge(them) {
  const kv = {}, count = { marks: 0, notes: 0, gens: 0 };
  for (const k of KV) kv[k] = await store.kvGet(k);
  const t = { ...obj(them.kv) };
  // v3.16 폰이 보낸 '상황 뽑기 · 태그 사전' 모드 것은 상황 뽑기 쪽에 합친다 (이 앱에서는 두 모드가 하나다)
  t.notes = [...arr(t.notes), ...arr(t.tnotes).filter((x) => !arr(t.notes).some((y) => y?.id === x?.id))];
  t.refs = [...arr(t.refs), ...arr(t.trefs).filter((x) => !arr(t.refs).some((y) => y?.id === x?.id))];
  them = { ...them, gens: [...arr(them.gens), ...arr(them.tgens)] };

  // 작가 분류: 나중에 분류한 쪽. ★은 분류 시각과 따로 켜질 수 있어서(탭째 켜기) 켠 시각도 본다
  const cats = arr(kv.atlasCats), map = { lack: 'lack', hate: 'hate', ...byName(cats, arr(t.atlasCats)) };
  const marks = new Map((await store.markList()).map((m) => [m.tag, m])), changed = [];
  for (const m0 of arr(them.marks)) {
    if (!m0?.tag) continue;
    const theirs = { ...m0 }, mine = marks.get(m0.tag);
    if (theirs.c) theirs.c = map[theirs.c];
    if (!theirs.c) delete theirs.c;
    const newer = !mine || (theirs.at || 0) > (mine.at || 0);
    const win = { ...(newer ? theirs : mine) }, lose = newer ? mine : theirs;
    if (lose?.f && !win.f && (lose.fa || 0) > (win.at || 0)) { win.f = lose.f; win.fa = lose.fa; }
    if (newer || (win.f && !mine.f)) { marks.set(win.tag, win); changed.push([win.tag, win]); }
  }
  count.marks = changed.length;
  // 즐겨찾기가 아닌 작가의 예시 그림은 이 폰에서 쓰지 않는다
  for (const k of arr(them.images)) if (k.startsWith('art_') && !marks.get(k.slice(4))?.f) await store.imageDelete(k);

  // 노트: 나중에 고친 쪽. 손대지 않은 기본 노트의 시각은 앱을 깐 때라서 비교에 쓰지 않는다. 이 폰에서 지운 기본 노트는 되살리지 않는다
  const time = (x) => (x.seed && x.updated === x.created ? 0 : x.updated || 0);
  const notes = (mine, theirs, skip = new Set()) => {
    for (const x of theirs) {
      if (!x?.id || skip.has(x.id)) continue;
      const i = mine.findIndex((y) => y.id === x.id);
      if (i < 0) { mine.push(x); count.notes++; } else if (time(x) > time(mine[i])) { mine[i] = x; count.notes++; }
    }
    return mine;
  };
  const gone = new Set(arr(await store.kvGet('atlasGone')));
  const out = { atlasCats: cats, atlasNotes: notes(arr(kv.atlasNotes), arr(t.atlasNotes), gone) };
  const mixes = arr(kv.atlasMixes);
  addNew(mixes, arr(t.atlasMixes));
  out.atlasMixes = mixes;
  const old = arr(kv.notes);
  const thumbs = new Set(old.map((x) => x.thumb).filter(Boolean));
  out.notes = notes([...old], arr(t.notes));
  // 태그 사전에서 고치거나 더한 태그: 태그마다 나중에 고친 쪽
  const dict = { tags: { ...obj(obj(kv.tdict).tags) } };
  for (const [k, x] of Object.entries(obj(obj(t.tdict).tags))) if (x && (!dict.tags[k] || (x.at || 0) > (dict.tags[k].at || 0))) dict.tags[k] = x;
  out.tdict = dict;
  // 작가 도감 보기 탭 분류(기존 분류와 따로): 탭은 이름이 같으면 같은 것, 작가마다 나중에 분류한 쪽
  const lcats = arr(kv.lookCats), lmap = { lack: 'lack', hate: 'hate', ...byName(lcats, arr(t.lookCats)) };
  const lmarks = { ...obj(kv.lookMarks) };
  for (const [tag, x] of Object.entries(obj(t.lookMarks))) { const c = lmap[x?.c]; if (c && (!lmarks[tag] || (x.at || 0) > (lmarks[tag].at || 0))) lmarks[tag] = { ...x, c }; }
  out.lookCats = lcats; out.lookMarks = lmarks;

  // CG 묶음: 나중에 고친 쪽의 순서를 따르고, 한쪽에만 있는 그림은 끝에 붙인다
  const sets = arr(kv.cgSets);
  for (const s of arr(t.cgSets)) {
    const i = sets.findIndex((x) => x.id === s.id);
    if (i < 0) { sets.push(s); continue; }
    const [win, lose] = (s.updated || 0) > (sets[i].updated || 0) ? [s, sets[i]] : [sets[i], s];
    const ids = new Set(win.items.map((x) => x.id));
    sets[i] = { ...win, items: [...win.items, ...lose.items.filter((x) => !ids.has(x.id))] };
  }
  out.cgSets = sets;

  // 그림체 평가·폴더·메모와 레퍼런스: 이 폰에 없는 것만 더한다. 손대지 않은 기본 평가는 저쪽 것으로 바꾼다
  const folders = arr(kv.folders), fmap = byName(folders, arr(t.folders));
  out.folders = folders;
  const plain = (f) => JSON.stringify([f.name, f.note, Boolean(f.pick), f.rate || 'like']);
  const favs = (Array.isArray(kv.favs) ? kv.favs : DEFAULT_FAVS.map((f) => ({ ...f }))).map((f) => {
    const base = DEFAULT_FAVS.find((x) => x.id === f.id);
    return (base && plain(base) === plain(f) && arr(t.favs).find((x) => x.id === f.id)) || f;
  });
  addNew(favs, arr(t.favs), (a, b) => a.id === b.id || Boolean(a.src && a.src === b.src));
  out.favs = favs;
  const meta = obj(kv.styleMeta);
  for (const [src, m] of Object.entries(obj(t.styleMeta))) {
    const x = { ...m };
    if (x.folder) x.folder = fmap[x.folder];
    if (!x.folder) delete x.folder;
    meta[src] = { ...x, ...Object.fromEntries(Object.entries(obj(meta[src])).filter(([, v]) => v !== '' && v != null)) };
  }
  out.styleMeta = meta;
  const refs = arr(kv.refs);
  addNew(refs, arr(t.refs));
  out.refs = refs.sort((a, b) => (b.at || 0) - (a.at || 0));

  // 뽑은 그림 기록
  const add = async (name, mine, theirs) => {
    const have = new Map(mine.map((g) => [g.id, g])), put = [];
    for (const g of arr(theirs)) {
      const m = have.get(g.id);
      if (!m) { put.push([g.id, g]); count.gens++; } else if (g.rank && !m.rank) put.push([g.id, { ...m, rank: g.rank }]);
    }
    await store.storePutMany(name, put);
  };
  await add('gens', await store.genList(), them.gens);
  await add('dgens', await store.dgenList(), them.dgens);
  await add('ugens', await store.ugenList(), them.ugens);
  const runs = new Map((await store.runList()).map((r) => [r.id, r])), put = [];
  for (const r of arr(them.runs)) {
    const mine = runs.get(r.id);
    if (!mine) { put.push([r.id, r]); count.gens += r.combos.reduce((n, c) => n + c.images.length, 0); continue; }
    let more = 0;
    for (const c of r.combos) {
      const mc = mine.combos.find((x) => x.no === c.no);
      if (!mc) { mine.combos.push(c); more += c.images.length || 1; continue; }
      const ids = new Set(mc.images.map((x) => x.id).filter(Boolean));
      for (const im of c.images) if (!ids.has(im.id)) { mc.images.push(im); more++; }
    }
    if (more) { put.push([mine.id, mine]); count.gens += more; }
  }
  await store.storePutMany('runs', put);
  await store.storePutMany('marks', changed);
  await store.storePutMany('kv', Object.entries(out));
  // 바뀐 노트의 예전 썸네일과 쓰지 않게 된 썸네일을 치운다
  const used = new Set(out.notes.map((x) => x.thumb));
  for (const k of new Set([...thumbs, ...arr(them.images).filter((x) => x.startsWith('thumb-'))])) if (!used.has(k)) await store.imageDelete(k);
  // v3.16 폰에서 온 태그 사전 모드 레퍼런스 그림은 상황 뽑기가 읽는 이름으로 옮긴다
  for (const x of arr(t.trefs)) {
    if (!x?.id) continue;
    const b = await store.imageGet(`tref_${x.id}`).catch(() => null);
    if (!b) continue;
    if (!(await store.imageGet(`ref_${x.id}`).catch(() => null))) await store.imagePut(`ref_${x.id}`, b);
    await store.imageDelete(`tref_${x.id}`).catch(() => {});
  }
  return count;
}
