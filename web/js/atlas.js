// 작가 도감: 위는 보는 판, 아래는 누르는 판.
// - 분류: 작가 한 명의 예시 그림을 크게 보고 열외 · 비호 · 내 탭으로 한 번에 나눈다.
// - 모음: 탭마다 작가 썸네일, 여러 명 골라 옮기기·조합에 넣기, 도감에서 뽑은 그림.
// - 노트: 퀄리티·캐릭터·의상·사물·배경·동작. 상황 뽑기의 프롬프트·노트와 따로 논다.
// - 섞기: ★·내 탭의 작가를 인원·가중치·순서까지 무작위로 섞어 작태만 뽑고, 고른 작태에 퀄리티 노트를 같은 시드로 대 본다.
// - 조합: 작가 + 노트를 눌러 고르고 바로 뽑는다. 칸마다 무작위로 둘 수 있다.
// 작가 예시 그림은 nax.moe(NovelAI Tag Experiments by Zelest, CC BY 4.0)에서 화면에 보이는 것만 불러온다.
import * as store from './store.js';
import { artistLine, parse, shuffleWeights } from './shuffle.js';
import { seedNotes, SEED_VERSION, MIX_POOL } from './atlas-seed.js';
import {
  SCENE_MODELS, SCENE_SIZES, SCENE_SAMPLERS, RETRY_DELAYS, AUTH_STATUSES, MAX_SEED,
  sceneEffective, buildScenePayload, generatePayload, randomSeed, isFreeForOpus,
} from './nai.js';

let C = null;
const h = (...a) => C.h(...a);

// ---------------------------------------------------------------- 상태
const KINDS = [['q', '퀄리티'], ['c', '캐릭터'], ['o', '의상'], ['i', '사물'], ['b', '배경'], ['a', '동작']];
const KIND = Object.fromEntries(KINDS);
// 열외(lack): 어떤 그림체에도 안 쓸 작가. 조합의 작가 후보에 나오지 않는다. (3.9까지 이름은 '부족')
const FIXED = [['lack', '열외'], ['hate', '비호']];
const GALS = [[1, 'danbooru-artist-tags-2-v5', '자유 프롬프트'], [2, 'danbooru-artist-tags-v5', '고정 캐릭터'], [4, 'danbooru-artist-tags-male-2-v5', '남성']];
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const DEF_COMMON = {
  base: '1girl, solo', neg: 'lowres, worst quality, bad quality, very displeasing, jpeg artifacts, scan artifacts, artistic error, bad anatomy, bad hands, logo, too many watermarks, blank page',
  char: '', charNeg: 'child', model: 'nai-diffusion-5-full', effort: 'high', size: 'normal-portrait', steps: 28, scale: 5, rescale: 0.2, sampler: 'k_euler_ancestral', seed: '', wmin: 0.3, wmax: 1.2,
};
const newSlots = () => Object.fromEntries(KINDS.map(([k]) => [k, { mode: 'pick', ids: [], folder: '' }]));
const A = {
  view: 'sort', letter: 'A', cursor: {}, scope: 'new', gal: 1,
  col: 'star', kind: 'q', folder: {}, pad: 'q', common: { ...DEF_COMMON },
  mix: { artists: [], mode: 'mix', count: 4, randW: false, slots: newSlots() },
  shuf: { from: ['star'], lo: 4, hi: 9, wlo: 0.2, whi: 1.6, avg: 0.8, count: 8, folder: '', pane: 'dir', wide: false },
  seedV: 0, catOpen: false, labTip: false, look: { text: '', i: 0, pane: 'see', col: 'lack' },
};
const DEF_SHUF = { ...A.shuf };
let ART = [], IDX = new Map(), BYL = {};   // [작가, 그림 종류, 게시물 수]
let artState = 'none';
const MARK = new Map();                    // 작가 -> { tag, c: 탭, s: 넘김, f: 즐겨찾기, memo, at }
let CATS = [], NOTES = [], MIXES = [], D = [];
let LCATS = [], LMARK = new Map();      // 보기 탭 전용 분류 (기존 분류와 따로): 탭 목록, 작가 -> { c, at }
const UI = { make: false, makeText: '', undo: [], hist: [], cur: null, sel: null, limit: 60, q: '', open: null, over: null, confirm: 0, last: {}, shot: null, artSel: null, addN: 2, moveTo: false, lastTs: 0, lab: null, star: null, dir: null, dirN: 24, rankDir: null, addRank: null };
const Q = { keys: [], cur: null, items: [], busy: false };
const urls = new Map();

let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const o = {};
    for (const k of ['view', 'letter', 'cursor', 'scope', 'gal', 'col', 'kind', 'folder', 'pad', 'common', 'mix', 'shuf', 'seedV', 'catOpen', 'labTip', 'look']) o[k] = A[k];
    store.kvSet('atlas', JSON.parse(JSON.stringify(o))).catch(() => {});
  }, 250);
}
const fail = (e) => C.toast(`저장하지 못했어요: ${e?.message || e}`, 'bad');
const saveCats = () => store.kvSet('atlasCats', CATS).catch(fail);
let noteT;
const saveNotes = () => { clearTimeout(noteT); noteT = setTimeout(() => store.kvSet('atlasNotes', NOTES).catch(fail), 200); };
const saveMixes = () => store.kvSet('atlasMixes', MIXES).catch(fail);
const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function initAtlas(ctx) {
  C = ctx;
  const vv = window.visualViewport;
  const fit = () => document.documentElement.style.setProperty('--vvh', `${Math.round(vv ? vv.height : window.innerHeight)}px`);
  fit();
  vv?.addEventListener('resize', fit);
  window.addEventListener('resize', fit);
}

export async function loadAtlas() {
  const [a, cats, notes, mixes, marks, gens, lcats, lmarks] = await Promise.all([store.kvGet('atlas'), store.kvGet('atlasCats'), store.kvGet('atlasNotes'), store.kvGet('atlasMixes'), store.markList(), store.dgenList(), store.kvGet('lookCats'), store.kvGet('lookMarks')]);
  LCATS = Array.isArray(lcats) ? lcats : [];
  LMARK = new Map(Object.entries(lmarks && typeof lmarks === 'object' ? lmarks : {}));
  if (a && typeof a === 'object') {
    Object.assign(A, a);
    A.common = { ...DEF_COMMON, ...(a.common || {}) };
    A.shuf = { ...DEF_SHUF, ...(a.shuf || {}) };
    A.shuf.only = { ...(A.shuf.only || {}) };
    A.mix = { artists: [], mode: 'mix', count: 4, randW: false, ...(a.mix || {}), slots: { ...newSlots(), ...(a.mix?.slots || {}) } };
    A.look = { text: '', i: 0, pane: 'see', col: 'lack', ...(a.look || {}) };
  }
  CATS = Array.isArray(cats) ? cats : [];
  NOTES = Array.isArray(notes) ? notes : [];
  MIXES = Array.isArray(mixes) ? mixes : [];
  for (const m of marks) MARK.set(m.tag, m);
  D = gens;
  if ((A.seedV || 0) < SEED_VERSION) {
    const have = new Set(NOTES.map((x) => x.id));
    const old = A.seedV || 0;
    // 처음이면 전부, 다음 버전이면 새로 생긴 것만 (사용자가 지운 기본 노트는 되살리지 않는다)
    const gone = new Set((await store.kvGet('atlasGone')) || []);
    NOTES.push(...seedNotes(Date.now()).filter((x) => !have.has(x.id) && !(old && gone.has(x.id))));
    A.seedV = SEED_VERSION;
    await store.kvSet('atlasNotes', NOTES);
    save();
  }
  if (!C.native) for (const g of D) if (g.status === 'wait' || g.status === 'run') { g.status = 'stop'; store.dgenPut(g); }
}

async function loadArt() {
  if (artState === 'ok' || artState === 'load') return;
  artState = 'load';
  try {
    const j = await (await fetch('data/artists.json')).json();
    ART = j.rows;
    IDX = new Map(ART.map((r, i) => [r[0], i]));
    BYL = Object.fromEntries(LETTERS.map((l) => [l, []]));
    ART.forEach((r) => BYL[letterOf(r[0])].push(r[0]));
    artState = 'ok';
  } catch { artState = 'fail'; }
  if (C.app() === 'atlas') C.renderView();
}
const letterOf = (tag) => { const c = tag[0].toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; };
const info = (tag) => ART[IDX.get(tag)] || [tag, 0, 0];

// ---------------------------------------------------------------- 아이콘 · 작은 도구
const PATHS = {
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', x: 'M6 6l12 12M18 6L6 18', ok: 'M5 12.5l5 5L19 7', down: 'M5 9l7 7 7-7', up: 'M5 15l7-7 7 7',
  find: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM16 16l4 4', shuf: 'M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3', sliders: 'M4 8h10M18 8h2M4 16h2M10 16h10M14 6v4M6 14v4', next: 'M9 5l7 7-7 7', more: 'M6 12h.01M12 12h.01M18 12h.01', back: 'M15 5l-7 7 7 7', undo: 'M9 5L4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3',
};
function icon(name, size = 22) {
  const t = document.createElement('template');
  t.innerHTML = name === 'star' || name === 'star-on'
    ? `<svg viewBox="0 0 24 24" width="${size}" height="${size}" class="at-i ${name}" aria-hidden="true"><path d="M12 3.5l2.6 5.6 6 .7-4.4 4.2 1.2 6L12 17l-5.4 3 1.2-6L3.400 9.800l6-.7z"/></svg>`
    : `<svg viewBox="0 0 24 24" width="${size}" height="${size}" class="at-i" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
  return t.content.firstChild;
}
const btn = (cls, label, onclick, extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);
const ro = (w) => { const c = w.charCodeAt(w.length - 1); if (!(c >= 0xac00 && c <= 0xd7a3)) return '로'; const j = (c - 0xac00) % 28; return j && j !== 8 ? '으로' : '로'; };
const num = (n) => Number(n || 0).toLocaleString('ko-KR');
// 길게 누르기. 길게 눌렀으면 뒤따르는 click은 막는다.
function hold(el, fn, ms = 420) {
  let t, x = 0, y = 0, fired = false;
  el.addEventListener('pointerdown', (e) => { fired = false; x = e.clientX; y = e.clientY; clearTimeout(t); t = setTimeout(() => { fired = true; navigator.vibrate?.(12); fn(e); }, ms); });
  const off = () => clearTimeout(t);
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) off(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, off);
  el.addEventListener('click', (e) => { if (fired) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}

// ---------------------------------------------------------------- 작가 그림
const cdnUrl = (tag, dir) => `https://cdn.zele.st/data/NAX/Images/${dir}/${encodeURIComponent(`${tag}.webp`).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%/g, '%25')}`;
const galsOf = (tag) => GALS.filter(([b]) => info(tag)[1] & b);
function galFor(tag, want = A.gal) { const g = galsOf(tag); return g.find(([b]) => b === want) || g[0] || null; }
function srcOf(tag, want) {
  if (globalThis.__mock) return mockArt(tag, want || A.gal);
  const g = galFor(tag, want);
  return g ? cdnUrl(tag, g[1]) : '';
}
async function blobUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const b = await store.imageGet(id).catch(() => null);
  if (!b) return '';
  const u = URL.createObjectURL(b);
  urls.set(id, u);
  return u;
}
function dropUrl(id) { const u = urls.get(id); if (u) URL.revokeObjectURL(u); urls.delete(id); }
// 썸네일: 즐겨찾기는 폰에 저장해 둔 그림을 먼저 쓴다(오프라인에서도 보이게).
function artImg(tag, cls = '') {
  const img = h('img', { class: cls, alt: tag, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', draggable: 'false' });
  const box = h('span', { class: 'at-th' }, img);
  const net = () => { const s = srcOf(tag, 1); if (s) img.src = s; else box.classList.add('none'); };
  img.addEventListener('error', () => box.classList.add('none'));
  img.addEventListener('load', () => box.classList.remove('none'));
  if (MARK.get(tag)?.f) blobUrl(`art_${tag}`).then((u) => { if (u) img.src = u; else net(); });
  else net();
  return box;
}
async function keepArt(tag) {
  if (globalThis.__mock) return;
  const g = galFor(tag, 1);
  if (!g) return;
  try {
    const r = await C.http({ url: cdnUrl(tag, g[1]), responseType: 'bytes', timeout: 30000 });
    const d = r.data;
    if (r.status !== 200 || !(d instanceof Uint8Array) || d.length < 100 || String.fromCharCode(...d.subarray(8, 12)) !== 'WEBP') return;
    if (MARK.get(tag)?.f) await store.imagePut(`art_${tag}`, new Blob([d], { type: 'image/webp' }));
  } catch { /* 다음에 온라인일 때 주소로 보여 준다 */ }
}
// 브라우저 미리보기(?mock)용 가짜 그림
const mockCache = new Map();
function mockArt(tag, gal) {
  const k = `${tag}|${gal}`;
  if (mockCache.has(k)) return mockCache.get(k);
  let n = gal * 7; for (const c of tag) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const hue = n % 360, s = 12 + (n >> 4) % 30;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 832 1216"><rect width="832" height="1216" fill="hsl(${hue} ${s}% 64%)"/><path d="M${470 + n % 90} 0h400v1216H${400 + n % 60}z" fill="hsl(${hue} ${s}% 55%)"/><path d="M250 330C230 150 340 90 440 96c130 8 190 110 178 250-8 110 30 210 70 330 30 100 10 240-20 330H180c-50-130-30-260 20-380 36-90 60-190 50-296z" fill="hsl(${(hue + 160) % 360} 18% ${18 + n % 45}%)"/><path d="M60 1216c10-210 70-330 210-380l110-40h110l110 44c130 50 170 190 180 376z" fill="hsl(${(hue + 40) % 360} 24% 82%)"/><path d="M366 640h140v150l-72 104-68-104z" fill="#cfae9c"/><path d="M306 360c0-110 60-170 130-170s130 60 130 180c0 130-50 250-128 296-84-46-132-166-132-306z" fill="#e8d0c0"/><path d="M296 440c-12-160 40-280 150-280 96 0 150 90 138 270-30-60-50-110-56-160-30 60-130 90-168 84-30 20-50 46-64 86z" fill="hsl(${(hue + 160) % 360} 18% ${18 + n % 45}%)"/></svg>`;
  const u = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  mockCache.set(k, u);
  return u;
}

// ---------------------------------------------------------------- 탭(분류)
const catName = (c) => (c === 'lack' ? '열외' : c === 'hate' ? '비호' : c === 'star' ? '즐겨찾기' : c === 'skip' ? '넘김' : CATS.find((x) => x.id === c)?.name || '');
const inCol = {
  star: (m) => m.f, skip: (m) => m.s && !m.c,
};
function tagsIn(c) {
  const ok = inCol[c] || ((m) => m.c === c);
  return [...MARK.values()].filter(ok).sort((a, b) => (c === 'star' ? (b.fa || 0) - (a.fa || 0) : (b.at || 0) - (a.at || 0))).map((m) => m.tag);
}
function countAll() {
  const n = { star: 0, skip: 0 };
  for (const m of MARK.values()) { if (m.f) n.star++; if (m.c) n[m.c] = (n[m.c] || 0) + 1; else if (m.s) n.skip++; }
  return n;
}
function putMark(tag, patch) {
  const m = { tag, ...(MARK.get(tag) || {}), ...patch, at: Date.now() };
  for (const k of Object.keys(m)) if (m[k] === null || m[k] === undefined || m[k] === '' || m[k] === false) delete m[k];
  if (!m.c && !m.s && !m.f && !m.memo) { MARK.delete(tag); store.markDelete(tag).catch(fail); } else { MARK.set(tag, m); store.markPut(m).catch(fail); }
}
function restoreMark(tag, before) {
  if (before) { MARK.set(tag, before); store.markPut(before).catch(fail); } else { MARK.delete(tag); store.markDelete(tag).catch(fail); }
}
function toggleStar(tag) {
  const on = !MARK.get(tag)?.f;
  putMark(tag, { f: on ? 1 : null, fa: on ? Date.now() : null });
  if (on) keepArt(tag); else { store.imageDelete(`art_${tag}`).catch(() => {}); dropUrl(`art_${tag}`); }
  return on;
}
// 탭에 든 작가를 한꺼번에 즐겨찾기에 넣고 뺀다. 탭 안의 순서(at)는 건드리지 않는다. 바뀐 작가의 이전 상태를 돌려준다.
function starMany(tags, on) {
  const now = Date.now(), before = [];
  for (const tag of tags) {
    const m = MARK.get(tag);
    if (!m || Boolean(m.f) === on) continue;
    before.push({ tag, f: m.f, fa: m.fa });
    setStar(m, on ? { f: 1, fa: now - before.length } : {});
  }
  return before;
}
function setStar(m, { f, fa }) {
  const x = { ...m };
  delete x.f; delete x.fa;
  if (f) { x.f = f; x.fa = fa; }
  MARK.set(m.tag, x);
  store.markPut(x).catch(fail);
  if (f) queueArt(m.tag); else { store.imageDelete(`art_${m.tag}`).catch(() => {}); dropUrl(`art_${m.tag}`); }
}
// 탭째로 켜고 끄기: 무엇을 했는지와 되돌릴 값을 같이 돌려준다
function starRun(name, tags, on) { const before = starMany(tags, on); return { before, text: `${name}: ${num(before.length)}명 ★ ${on ? '켰어요' : '껐어요'}` }; }
function starBack(last) { for (const b of last.before) { const m = MARK.get(b.tag); if (m) setStar(m, b); } }
const mineTags = () => CATS.flatMap((c) => tagsIn(c.id));
const starOn = (tags) => tags.filter((t) => MARK.get(t)?.f).length;
// 한꺼번에 넣으면 썸네일을 3장씩 차례로 받아 둔다
const artQ = [];
let artBusy = 0;
function queueArt(tag) {
  artQ.push(tag);
  while (artBusy < 3 && artQ.length) {
    artBusy++;
    (async () => { while (artQ.length) { const t = artQ.shift(); if (MARK.get(t)?.f) await keepArt(t); } artBusy--; })();
  }
}
// 이름으로 탭을 만든다. 같은 이름이 있으면 그 탭을 돌려준다.
function makeCat(name) {
  const t = String(name || '').trim().slice(0, 24);
  if (!t) return null;
  const same = [...FIXED.map(([id, n]) => ({ id, name: n })), ...CATS].find((x) => x.name === t);
  if (same) return same.id;
  const c = { id: uid('t'), name: t };
  CATS.push(c);
  UI.catNew = c.id;   // 방금 만든 탭이 바로 보이게
  saveCats();
  return c.id;
}

// ---------------------------------------------------------------- 위쪽 메뉴
const VIEWS = [['sort', '분류'], ['col', '모음'], ['shuf', '섞기'], ['note', '노트'], ['mix', '조합'], ['look', '보기']];
export function atlasNav() {
  const n = A.mix.artists.length + KINDS.filter(([k]) => slotOn(k)).length;
  return h('nav', { class: 'at-nav', 'aria-label': '작가 도감 화면' }, VIEWS.map(([id, label]) => h('button', { type: 'button', class: A.view === id ? 'on' : '', 'aria-current': A.view === id ? 'page' : null,
    onclick: () => go(id) }, label, id === 'mix' && n ? h('b', {}, n) : null)));
}
function go(view) { A.view = view; UI.lookEdit = false; UI.lookMake = false; UI.lookSel = null; UI.lookAdd = false; UI.sel = null; UI.star = null; UI.dir = null; UI.make = false; UI.confirm = 0; UI.limit = 60; UI.q = ''; save(); redraw(); }
function redraw() { C.renderBar(); C.renderView(); }

export function viewAtlas() {
  loadArt();
  if (artState !== 'ok') {
    return h('div', { class: 'at' }, h('div', { class: 'at-msg' }, artState === 'fail' ? h('b', {}, '작가 목록을 읽지 못했어요') : h('b', {}, '작가 목록을 여는 중이에요'),
      artState === 'fail' ? btn('at-k sys', '다시 열기', () => { artState = 'none'; C.renderView(); }) : null));
  }
  return ({ sort: viewSort, col: viewCol, shuf: viewShuf, note: viewNote, mix: viewMix, look: viewLook }[A.view] || viewSort)();
}

// 내 탭: 평소에는 한 줄이라 옆으로 밀어 본다(그림이 크게 남는다). 화살표를 누르면 전부 펼쳐지고, 다시 누르면 접힌다.
// 작가가 바뀌어 화면을 다시 그려도 밀어 둔 자리는 그대로다.
function catPad(onPick, opt = {}) {
  if (!CATS.length) return null;
  const { cur, counts } = opt;
  const open = Boolean(A.catOpen);
  const keys = CATS.map((c) => hold(btn(`at-k${cur === c.id ? ' on' : ''}`, [h('span', {}, c.name), counts ? h('small', {}, num(counts[c.id])) : null], () => onPick(c.id)), () => openOver('cat', { id: c.id })));
  const list = h('div', { class: 'at-cl', onscroll: (e) => { if (open) UI.catY = e.target.scrollTop; else UI.catX = e.target.scrollLeft; } }, keys);
  const pad = h('div', { class: `at-cats${open ? ' open' : ''}` }, list,
    CATS.length > 2 ? btn('at-fb', [icon(open ? 'down' : 'up', 18), h('small', {}, open ? '접기' : `${CATS.length}개`)], () => { A.catOpen = !open; save(); pad.replaceWith(catPad(onPick, opt)); }, { 'aria-label': open ? '내 탭 접기' : '내 탭 모두 펼치기', 'aria-expanded': open }) : null);
  requestAnimationFrame(() => {
    if (UI.catNew) { const k = keys[CATS.findIndex((c) => c.id === UI.catNew)]; UI.catNew = ''; k?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else if (open) list.scrollTop = UI.catY || 0; else list.scrollLeft = UI.catX || 0;
  });
  return pad;
}

// ================================================================ 분류
const isNew = (tag) => { const m = MARK.get(tag); return !m || (!m.c && !m.s); };
const inScope = (tag) => (A.scope === 'all' ? true : A.scope === 'skip' ? Boolean(MARK.get(tag)?.s && !MARK.get(tag)?.c) : isNew(tag));
function nextFrom(i, d = 1) {
  const l = BYL[A.letter];
  for (let k = i; k >= 0 && k < l.length; k += d) if (inScope(l[k])) return l[k];
  return null;
}
function curTag() {
  const l = BYL[A.letter] || [];
  if (UI.cur && letterOf(UI.cur) === A.letter && IDX.has(UI.cur)) return UI.cur;
  const i = Math.max(0, l.indexOf(A.cursor[A.letter]));
  UI.cur = nextFrom(i) || nextFrom(0);
  return UI.cur;
}
function setCur(tag) { UI.cur = tag; if (tag) A.cursor[A.letter] = tag; UI.shown = false; save(); }
function advance(from) {
  const l = BYL[A.letter];
  const i = l.indexOf(from);
  setCur(nextFrom(i + 1) || (A.scope === 'all' ? null : nextFrom(0)));
}
function classify(c) {
  const tag = UI.cur;
  if (!tag) return;
  if (!UI.shown) { C.toast('그림이 뜬 다음에 눌러 주세요'); return; }
  pushUndo(tag, catName(c));
  putMark(tag, { c, s: null });
  advance(tag);
  drawSort();
}
function skip() {
  const tag = UI.cur;
  if (!tag) return;
  if (!MARK.get(tag)?.c) { pushUndo(tag, '넘김'); putMark(tag, { s: 1 }); } else pushUndo(tag, '넘김');
  advance(tag);
  drawSort();
}
function pushUndo(tag, label) { const b = MARK.get(tag); UI.undo.push({ tag, label, before: b ? { ...b } : null }); if (UI.undo.length > 50) UI.undo.shift(); }
function undo() {
  const u = UI.undo.pop();
  if (!u) return;
  restoreMark(u.tag, u.before);
  A.letter = letterOf(u.tag);
  setCur(u.tag);
  UI.make = false;
  drawSort();
}
let sortEl = null;
function viewSort() {
  sortEl = h('div', { class: 'at at-sort' });
  drawSort();
  return sortEl;
}
function drawSort() {
  if (!sortEl) return;
  const tag = curTag();
  sortEl.innerHTML = '';
  if (!tag) { sortEl.append(doneCard(), board(null)); return; }
  sortEl.append(stage(tag), UI.make ? makePanel() : board(tag));
  // 다음 그림 미리 받기
  const l = BYL[A.letter];
  let n = 0;
  if (!globalThis.__mock) for (let i = l.indexOf(tag) + 1; i < l.length && n < 5; i++) if (inScope(l[i])) { const s = srcOf(l[i]); if (s) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = s; } n++; }
}
function doneCard() {
  const left = LETTERS.filter((l) => BYL[l].some(inScope));
  const nx = left.find((l) => LETTERS.indexOf(l) > LETTERS.indexOf(A.letter)) || left[0];
  return h('div', { class: 'at-msg' }, h('b', {}, A.scope === 'skip' ? `${A.letter}에 넘긴 작가가 없어요` : `${A.letter} 작가를 다 봤어요`),
    nx ? btn('at-k go', `${nx}로 넘어가기`, () => { A.letter = nx; UI.cur = null; save(); drawSort(); }) : h('span', { class: 'at-s' }, '남은 작가가 없어요'),
    A.scope !== 'new' ? btn('at-k sys', '안 본 작가 보기', () => { A.scope = 'new'; UI.cur = null; save(); drawSort(); }) : null);
}
function stage(tag) {
  const gs = galsOf(tag);
  const g = galFor(tag);
  const img = h('img', { class: 'at-big', alt: `${tag} 예시 그림`, referrerpolicy: 'no-referrer', draggable: 'false' });
  const box = h('div', { class: 'at-stage' }, img);
  const set = () => { UI.shown = false; box.classList.remove('bad'); box.querySelector('.at-err')?.remove(); img.src = srcOf(tag); };
  if (!g) {
    UI.shown = true;
    box.append(h('div', { class: 'at-err' }, h('b', {}, '이 작가는 예시 그림이 없어요'), btn('at-k sys', '내 설정으로 한 장 뽑기', () => drawOne(tag))));
    return box;
  }
  img.addEventListener('load', () => { if (UI.cur === tag) UI.shown = true; box.classList.add('ok'); });
  img.addEventListener('error', () => {
    if (box.querySelector('.at-err')) return;
    box.classList.add('bad');
    box.append(h('div', { class: 'at-err' }, h('b', {}, navigator.onLine === false ? '인터넷이 끊겨 있어요' : '그림을 불러오지 못했어요'), btn('at-k sys', '다시 불러오기', set)));
  });
  set();
  if (gs.length > 1) box.append(h('span', { class: 'at-gal' }, gs.map(([b]) => h('i', { class: b === g[0] ? 'on' : '' })), g[2]));
  // 누르면 다른 예시, 왼쪽으로 밀면 넘김, 오른쪽으로 밀면 이전, 꾹 누르면 확대
  touchPic(box, img, { key: 'sort', next: skip, prev, tap: () => { if (gs.length > 1) { A.gal = gs[(gs.findIndex(([b]) => b === g[0]) + 1) % gs.length][0]; save(); drawSort(); } } });
  return box;
}
// 그림 손짓: 누르면 tap, 옆으로 밀면 다음·이전, 두 손가락으로 벌리고 오므리면 확대·축소(확대한 채 한 손가락으로 끌면 옮기기).
// 확대 배율과 보던 자리는 다음 그림으로 넘어가도 이어진다(key마다: 작가 분류 / 뽑은 그림). 오므려서 원래 크기로 돌린다.
// 확대한 채 넘기려면 그림 끝까지 끈 다음 더 밀면 된다.
const ZOOM = {};
function touchPic(box, img, { tap, next, prev: back, key = 'pic' }) {
  const pts = new Map();
  let s = 1, tx = 0, ty = 0, x = 0, y = 0, moved = false, pinch = null, pan = null, wasPinch = false, over = 0;
  const keep = () => { const w = img.clientWidth || 1, hh = img.clientHeight || 1; ZOOM[key] = s === 1 ? null : { s, fx: tx / w, fy: ty / hh }; };
  const rel = (p) => { const r = box.getBoundingClientRect(); return [p.x - r.left, p.y - r.top]; };
  const paint = () => {
    s = Math.min(6, Math.max(1, s));
    const w = img.clientWidth, hh = img.clientHeight;
    tx = Math.min(0, Math.max(w * (1 - s), tx)); ty = Math.min(0, Math.max(hh * (1 - s), ty));
    if (s < 1.02) { s = 1; tx = 0; ty = 0; }
    img.style.transformOrigin = '0 0';
    img.style.transform = s === 1 ? '' : `translate(${tx}px, ${ty}px) scale(${s})`;
    box.classList.toggle('zoomed', s > 1);
    keep();
  };
  // 앞 그림에서 확대해 둔 배율·자리로 시작
  const z = ZOOM[key];
  if (z) {
    s = z.s;
    const start = () => { if (!img.clientWidth) return false; tx = z.fx * img.clientWidth; ty = z.fy * img.clientHeight; paint(); return true; };
    if (!start()) requestAnimationFrame(() => { if (!start()) setTimeout(start, 60); });
  }
  const two = () => { const [a, c] = [...pts.values()]; const [ax, ay] = rel(a), [cx, cy] = rel(c); return { d: Math.hypot(ax - cx, ay - cy) || 1, m: [(ax + cx) / 2, (ay + cy) / 2] }; };
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { box.setPointerCapture(e.pointerId); } catch { /* 없음 */ }
    if (pts.size === 1) { x = e.clientX; y = e.clientY; moved = false; wasPinch = false; pan = { tx, ty }; over = 0; }
    if (pts.size === 2) { const q = two(); pinch = { ...q, s, tx, ty }; wasPinch = true; }
  });
  box.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2 && pinch) {
      const q = two(), k = q.d / pinch.d;
      const px = (pinch.m[0] - pinch.tx) / pinch.s, py = (pinch.m[1] - pinch.ty) / pinch.s;   // 손가락 사이에 있던 그림의 점
      s = pinch.s * k; tx = q.m[0] - px * s; ty = q.m[1] - py * s;
      paint();
      return;
    }
    if (Math.hypot(e.clientX - x, e.clientY - y) > 10) moved = true;
    if (s > 1 && pan) { const want = pan.tx + e.clientX - x; tx = want; ty = pan.ty + e.clientY - y; paint(); over = want - tx; }
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size === 1) { const [p] = [...pts.values()]; x = p.x; y = p.y; pan = { tx, ty }; pinch = null; return; }
    if (pts.size) return;
    pinch = null;
    if (wasPinch || e.type !== 'pointerup') return;
    const dx = e.clientX - x, dy = e.clientY - y;
    if (s === 1 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (dx < 0) next(); else back(); return; }
    if (s > 1 && Math.abs(over) > 90) { if (over < 0) next(); else back(); return; }   // 확대한 채 끝까지 끌고 더 밀기
    if (!moved) tap();
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('contextmenu', (e) => e.preventDefault());
}
function prev() {
  const l = BYL[A.letter];
  const i = l.indexOf(UI.cur);
  if (i > 0) { setCur(l[i - 1]); drawSort(); }
}
function board(tag) {
  const left = BYL[A.letter].filter(inScope).length;
  const m = tag && MARK.get(tag);
  const u = UI.undo[UI.undo.length - 1];
  const n = tag ? info(tag)[2] : 0;
  return h('div', { class: 'at-board' },
    h('div', { class: 'at-info' },
      btn('at-jump', [h('span', {}, A.letter, icon('down', 14)), h('small', {}, num(left))], () => openOver('jump'), { 'aria-label': '알파벳·검색' }),
      tag ? btn('at-name', [h('b', {}, tag), h('span', { class: 'at-s' }, `${m?.c ? `${catName(m.c)} · ` : ''}단부루 ${n ? `${num(n)}장` : '200장 미만'}`)], () => openOver('artist', { tag })) : h('span', { class: 'at-name' }),
      tag ? btn('at-sq', icon(m?.f ? 'star-on' : 'star', 28), (e) => { const on = toggleStar(tag); e.currentTarget.replaceChildren(icon(on ? 'star-on' : 'star', 28)); e.currentTarget.setAttribute('aria-pressed', on); }, { 'aria-label': '즐겨찾기', 'aria-pressed': Boolean(m?.f) }) : null,
      u ? btn('at-undo', [icon('undo', 20), h('span', {}, h('b', {}, '되돌리기'), h('span', { class: 'at-s el' }, u.label))], undo, { 'aria-label': `되돌리기: ${u.tag}, ${u.label}` }) : null),
    catPad(classify, { cur: m?.c }),
    h('div', { class: 'at-row' },
      btn('at-k', '새 탭', () => { if (tag) { UI.make = true; UI.makeText = ''; drawSort(); } }),
      FIXED.map(([id, label]) => btn(`at-k sys${m?.c === id ? ' on' : ''}`, label, () => classify(id))),
      btn('at-k sys', '넘김', skip)));
}
// 새 탭: 그림은 그대로 두고 키판 자리에서 이름만 친다. 치는 동안 비슷한 탭이 걸러진다.
function makePanel(done = null) {
  const tag = UI.cur;
  const finish = (id) => { UI.make = false; if (done) done(id); else { UI.shown = true; classify(id); } };
  const list = h('div', { class: 'at-mk-list' });
  const input = h('input', { type: 'text', class: 'at-in', placeholder: '탭 이름', maxlength: 24, value: UI.makeText, enterkeyhint: 'done', 'aria-label': '새 탭 이름' });
  const goB = btn('at-k go', '만들고 넣기', () => { const id = makeCat(input.value); if (id) finish(id); else input.focus(); });
  const draw = () => {
    UI.makeText = input.value;
    const q = input.value.trim();
    const hit = CATS.filter((c) => !q || c.name.includes(q)).slice(0, 12);
    list.replaceChildren(...hit.map((c) => btn('at-chip', c.name, () => finish(c.id), { onpointerdown: (e) => e.preventDefault() })));
    goB.textContent = CATS.some((c) => c.name === q) ? '이 탭에 넣기' : '만들고 넣기';
    goB.disabled = !q;
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) goB.click(); });
  draw();
  setTimeout(() => input.focus(), 30);
  return h('div', { class: 'at-board' },
    h('div', { class: 'at-info' }, h('span', { class: 'at-name' }, h('b', {}, done ? `${UI.sel?.size || 0}명` : tag)), btn('at-sq', icon('x'), () => { UI.make = false; if (done) C.renderView(); else drawSort(); }, { 'aria-label': '닫기' })),
    list, h('div', { class: 'at-mk' }, input, goB));
}

// ================================================================ 보기: 붙여 넣은 작가 태그의 예시 그림을 한 장씩 넘겨 본다
// "0.6::artist:a ::, b, 0.9::artist:c, artist:d::" 같은 글에서 작가를 찾는다. 묶음 가중치는 묶인 작가 모두에게 붙는다.
// 도감 작가 목록에 없는 태그(pixel art 같은 것)는 따로 모아 보여 준다.
let LOW = null;
function findArtist(name) {
  if (IDX.has(name)) return name;
  if (!LOW) { LOW = new Map(); for (const r of ART) LOW.set(r[0].toLowerCase(), r[0]); }
  const n = name.toLowerCase();
  return LOW.get(n) || LOW.get(n.replace(/_/g, ' ')) || LOW.get(n.replace(/ /g, '_')) || null;
}
function parseLook(text) {
  const seen = new Set(), found = [], miss = [];
  let cur = null;
  for (let piece of String(text || '').replace(/\n/g, ',').split(',')) {
    let w = cur;
    const m = piece.match(/^\s*(-?\d*\.?\d+)\s*::(.*)$/s);
    if (m) { w = Number(m[1]); cur = w; piece = m[2]; }
    const close = piece.includes('::');
    piece = piece.replace(/::/g, ' ');
    if (close) cur = null;
    let name = piece.replace(/[{}[\]]/g, '').replace(/\\([()])/g, '$1').trim().replace(/\s+/g, ' ');
    name = name.replace(/^draw body like\s+/i, '').replace(/^artist\s*:\s*/i, '').trim();
    if (!name) continue;
    const tag = findArtist(name);
    const key = tag || name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (tag) found.push({ tag, w: w == null ? 1 : w });
    else miss.push(name);
  }
  return { found, miss };
}
function lookItems() {
  const { found, miss } = parseLook(A.look.text);
  const items = [];
  found.forEach((a, ai) => {
    const gs = galsOf(a.tag);
    if (!gs.length) items.push({ ...a, ai, gal: null, k: 0, n: 0 });
    gs.forEach((g, k) => items.push({ ...a, ai, gal: g, k, n: gs.length }));
  });
  return { items, found, miss };
}
// 보기 전용 분류: 기존 분류(MARK·CATS)와 따로 저장한다. 보기 모음에서 골라 기존 분류에 추가할 수 있다.
const LFIXED = [['lack', '열외'], ['hate', '비호']];
const lookName = (c) => LFIXED.find(([x]) => x === c)?.[1] || LCATS.find((x) => x.id === c)?.name || '';
const saveLookCats = () => store.kvSet('lookCats', LCATS).catch(fail);
const saveLookMarks = () => store.kvSet('lookMarks', Object.fromEntries(LMARK)).catch(fail);
function lookCounts() { const n = {}; for (const m of LMARK.values()) if (m?.c) n[m.c] = (n[m.c] || 0) + 1; return n; }
function lookTags(c) { return [...LMARK.entries()].filter(([, m]) => m?.c === c).sort((x, y) => (y[1].at || 0) - (x[1].at || 0)).map(([t]) => t); }
function makeLookCat(name) {
  const n = String(name || '').trim().slice(0, 24);
  if (!n) return null;
  const have = LCATS.find((x) => x.name === n) || (LFIXED.find(([, l]) => l === n) ? { id: LFIXED.find(([, l]) => l === n)[0] } : null);
  if (have) return have.id;
  const c = { id: uid('lc'), name: n };
  LCATS.push(c);
  saveLookCats();
  return c.id;
}
let lookEl = null;
function viewLook() {
  lookEl = h('div', { class: 'at at-look' });
  drawLook();
  return lookEl;
}
function lookSeg() {
  const { found } = lookItems(), n = LMARK.size, at = A.look.pane;
  const seg = (id, label, sub) => btn(`at-sh-t${id === at ? ' on' : ''}`, [label, h('small', {}, sub)], () => { A.look.pane = id; UI.lookSel = null; UI.lookAdd = false; UI.lookMake = false; UI.limit = 60; save(); drawLook(); }, { 'aria-pressed': id === at });
  return h('div', { class: 'at-sh-seg two' }, seg('see', '넘겨 보기', found.length ? `${num(found.length)}명` : '태그 넣기'), seg('col', '보기 모음', `${num(n)}명 분류`));
}
function lookPanel() {
  const ta = h('textarea', { class: 'at-look-ta lat', placeholder: '0.6::artist:이름 ::, 0.8::artist:이름 ::, …', spellcheck: 'false', autocapitalize: 'off', 'aria-label': '작가 태그' });
  ta.value = A.look.text;
  const goB = btn('at-k go', '그림 보기', () => {
    const t = ta.value.trim();
    if (!parseLook(t).found.length) { C.toast('도감에 있는 작가를 찾지 못했어요'); return; }
    A.look.text = t; A.look.i = 0; UI.lookK = 0; UI.lookEdit = false; ZOOM.look = null; save(); drawLook();
  });
  return h('div', { class: 'at-board grow at-look-in' },
    h('b', {}, '작가 태그를 붙여 넣으세요'),
    h('span', { class: 'at-s' }, '쉼표로 나눈 태그에서 도감에 있는 작가만 찾아 예시 그림을 보여 줘요.'),
    ta,
    h('div', { class: `at-row ${A.look.text ? 'two' : 'one'}` }, A.look.text ? btn('at-k sys', '취소', () => { UI.lookEdit = false; drawLook(); }) : null, goB));
}
function drawLook() {
  if (!lookEl) return;
  lookEl.innerHTML = '';
  if (A.look.pane === 'col') { lookEl.append(lookSeg(), ...lookCol()); return; }
  if (UI.lookEdit || !A.look.text || !lookItems().found.length) { lookEl.append(lookSeg(), lookPanel()); return; }
  lookEl.append(lookSeg(), ...lookSee());
}
// 넘겨 보기: 누르면 그 작가의 다른 예시 그림, 옆으로 밀면 다음·이전 작가, 분류 버튼을 누르면 보기 탭에 넣고 다음 작가로
function lookSee() {
  const { found, miss } = lookItems();
  const i = Math.min(Math.max(0, A.look.i || 0), found.length - 1);
  A.look.i = i;
  const a = found[i], gs = galsOf(a.tag);
  const k = gs.length ? Math.min(UI.lookK || 0, gs.length - 1) : 0;
  const g = gs[k];
  const goArt = (j) => {
    if (j < 0 || j >= found.length) { C.toast(j < 0 ? '첫 작가예요' : '마지막 작가예요'); return false; }
    A.look.i = j; UI.lookK = 0; UI.lookMake = false; save(); drawLook(); return true;
  };
  const pick = (c) => {
    const before = LMARK.get(a.tag);
    UI.lookUndo = [...(UI.lookUndo || []).slice(-49), { tag: a.tag, i, before: before ? { ...before } : null, label: lookName(c) }];
    LMARK.set(a.tag, { c, at: Date.now() });
    saveLookMarks();
    UI.lookMake = false;
    if (!goArt(i + 1)) drawLook();
  };
  const undo = () => {
    const u = UI.lookUndo?.pop();
    if (!u) return;
    if (u.before) LMARK.set(u.tag, u.before); else LMARK.delete(u.tag);
    saveLookMarks();
    A.look.i = u.i; UI.lookK = 0; UI.lookMake = false; save(); drawLook();
  };
  // 그림
  const img = h('img', { class: 'at-big', alt: `${a.tag} 예시 그림`, referrerpolicy: 'no-referrer', draggable: 'false' });
  const box = h('div', { class: 'at-stage' }, img);
  if (!g) box.append(h('div', { class: 'at-err' }, h('b', {}, '이 작가는 예시 그림이 없어요')));
  else {
    const set = () => { box.classList.remove('bad'); box.querySelector('.at-err')?.remove(); img.src = srcOf(a.tag, g[0]); };
    img.addEventListener('load', () => box.classList.add('ok'));
    img.addEventListener('error', () => {
      if (box.querySelector('.at-err')) return;
      box.classList.add('bad');
      box.append(h('div', { class: 'at-err' }, h('b', {}, navigator.onLine === false ? '인터넷이 끊겨 있어요' : '그림을 불러오지 못했어요'), btn('at-k sys', '다시 불러오기', set)));
    });
    set();
    if (gs.length > 1) box.append(h('span', { class: 'at-gal' }, gs.map((x, j) => h('i', { class: j === k ? 'on' : '' })), g[2]));
  }
  box.append(h('span', { class: 'at-look-no' }, `${num(i + 1)} / ${num(found.length)}`));
  touchPic(box, img, { key: 'look', next: () => goArt(i + 1), prev: () => goArt(i - 1), tap: () => { if (gs.length > 1) { UI.lookK = (k + 1) % gs.length; drawLook(); } } });
  // 아래 판
  const m = LMARK.get(a.tag);
  const wTxt = Number.isInteger(a.w) ? a.w.toFixed(1) : String(a.w);
  const u = UI.lookUndo?.[UI.lookUndo.length - 1];
  const info = h('div', { class: 'at-info' },
    btn('at-name', [h('b', {}, a.tag), h('span', { class: 'at-s' }, `가중치 ${wTxt}${m?.c ? ` · ${lookName(m.c)}` : ''}`)], () => openOver('artist', { tag: a.tag })),
    u ? btn('at-undo', [icon('undo', 20), h('span', {}, h('b', {}, '되돌리기'), h('span', { class: 'at-s el' }, u.label))], undo, { 'aria-label': `되돌리기: ${u.tag}, ${u.label}` }) : null,
    btn('at-sq', icon('sliders', 22), () => { UI.lookEdit = true; drawLook(); }, { 'aria-label': '태그 바꾸기' }));
  const board = UI.lookMake ? lookMakePanel(a.tag, pick) : h('div', { class: 'at-board' },
    info,
    lookPad(pick, m?.c),
    h('div', { class: 'at-row' },
      btn('at-k', '새 탭', () => { UI.lookMake = true; UI.makeText = ''; drawLook(); }),
      LFIXED.map(([id, label]) => btn(`at-k sys${m?.c === id ? ' on' : ''}`, label, () => pick(id))),
      btn('at-k sys', '넘김', () => goArt(i + 1))),
    miss.length ? h('span', { class: 'at-s el at-look-miss' }, `도감에 없음 ${num(miss.length)}개: ${miss.join(', ')}`) : null);
  if (!globalThis.__mock) for (const nx of found.slice(i + 1, i + 4)) { const ng = galsOf(nx.tag)[0]; if (ng) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = srcOf(nx.tag, ng[0]); } }
  return [box, board];
}
// 보기 전용 탭 줄 (분류 탭의 내 탭 줄과 같은 모양). 꾹 누르면 이름 바꾸기·지우기.
function lookPad(onPick, cur, counts = null) {
  if (!LCATS.length) return null;
  const open = Boolean(A.catOpen);
  const keys = LCATS.map((c) => hold(btn(`at-k${cur === c.id ? ' on' : ''}`, [h('span', {}, c.name), counts ? h('small', {}, num(counts[c.id])) : null], () => onPick(c.id)), () => openOver('lookcat', { id: c.id })));
  const list = h('div', { class: 'at-cl' }, keys);
  const pad = h('div', { class: `at-cats${open ? ' open' : ''}` }, list,
    LCATS.length > 2 ? btn('at-fb', [icon(open ? 'down' : 'up', 18), h('small', {}, open ? '접기' : `${LCATS.length}개`)], () => { A.catOpen = !open; save(); pad.replaceWith(lookPad(onPick, cur, counts)); }, { 'aria-label': open ? '보기 탭 접기' : '보기 탭 모두 펼치기', 'aria-expanded': open }) : null);
  return pad;
}
function lookMakePanel(label, done) {
  const list = h('div', { class: 'at-mk-list' });
  const input = h('input', { type: 'text', class: 'at-in', placeholder: '보기 탭 이름', maxlength: 24, value: UI.makeText, enterkeyhint: 'done', 'aria-label': '새 보기 탭 이름' });
  const goB = btn('at-k go', '만들고 넣기', () => { const id = makeLookCat(input.value); if (id) done(id); else input.focus(); });
  const draw = () => {
    UI.makeText = input.value;
    const q = input.value.trim();
    list.replaceChildren(...LCATS.filter((c) => !q || c.name.includes(q)).slice(0, 12).map((c) => btn('at-chip', c.name, () => done(c.id), { onpointerdown: (e) => e.preventDefault() })));
    goB.textContent = LCATS.some((c) => c.name === q) ? '이 탭에 넣기' : '만들고 넣기';
    goB.disabled = !q;
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) goB.click(); });
  draw();
  setTimeout(() => input.focus(), 30);
  return h('div', { class: 'at-board' },
    h('div', { class: 'at-info' }, h('span', { class: 'at-name' }, h('b', {}, label)), btn('at-sq', icon('x'), () => { UI.lookMake = false; drawLook(); }, { 'aria-label': '닫기' })),
    list, h('div', { class: 'at-mk' }, input, goB));
}
// 보기 모음: 보기 탭마다 분류한 작가. 골라서 기존 분류 탭에 추가하거나 보기 분류에서 뺀다.
function lookCol() {
  const n = lookCounts();
  if (!LFIXED.some(([x]) => x === A.look.col) && !LCATS.some((x) => x.id === A.look.col)) A.look.col = 'lack';
  const c = A.look.col, tags = lookTags(c), sel = UI.lookSel;
  const keepTop = (fn) => { const at = lookEl.querySelector('.at-grid')?.scrollTop || 0; fn(); drawLook(); const gr = lookEl.querySelector('.at-grid'); if (gr) gr.scrollTop = at; };
  const grid = tags.length ? h('div', { class: 'at-grid' }, tags.slice(0, UI.limit).map((tag) => {
    const on = sel?.has(tag);
    const b = btn(`at-cell${on ? ' on' : ''}`, [artImg(tag), h('span', { class: 'at-cap' }, tag), MARK.get(tag)?.c ? h('span', { class: 'at-s el' }, `분류: ${catName(MARK.get(tag).c)}`) : null], () => {
      if (!sel) { openOver('artist', { tag, list: tags }); return; }
      keepTop(() => { if (sel.has(tag)) sel.delete(tag); else sel.add(tag); });
    });
    return hold(b, () => keepTop(() => { UI.lookSel = UI.lookSel || new Set(); UI.lookSel.add(tag); }));
  })) : h('div', { class: 'at-msg' }, h('b', {}, `보기 ${lookName(c)}에 작가가 없어요`), h('span', { class: 'at-s' }, '넘겨 보기에서 분류하면 여기에 모여요.'));
  if (tags.length) moreOnScroll(grid, tags.length);
  // 기존 분류에 추가: 기존 분류의 내 탭·열외·비호 중 하나를 누른다
  const addTo = (to) => {
    const list = [...(sel || [])];
    if (!list.length) return;
    for (const tag of list) { pushUndo(tag, catName(to)); putMark(tag, { c: to, s: null }); }
    UI.lookSel = null; UI.lookAdd = false;
    C.toast(`${num(list.length)}명을 기존 분류 ${catName(to)}에 추가했어요`, 'ok');
    drawLook();
  };
  const bottom = UI.lookAdd && sel
    ? h('div', { class: 'at-board' },
      h('div', { class: 'at-info' }, h('span', { class: 'at-name' }, h('b', { class: 'k' }, `${num(sel.size)}명`), h('span', { class: 'at-s' }, '기존 분류의 어느 탭에 추가할까요?')), btn('at-sq', icon('x'), () => { UI.lookAdd = false; drawLook(); }, { 'aria-label': '닫기' })),
      catPad(addTo, {}),
      h('div', { class: 'at-row two' }, FIXED.map(([id, label]) => btn('at-k sys', label, () => addTo(id)))),
      CATS.length ? null : h('span', { class: 'at-s' }, '기존 분류에 내 탭이 없어요. 분류 탭에서 새 탭을 만들면 여기에 나와요.'))
    : h('div', { class: 'at-board' },
      h('div', { class: 'at-info' }, sel
        ? [h('span', { class: 'at-name' }, h('b', { class: 'k' }, `${num(sel.size)}명 골랐어요`), h('span', { class: 'at-s' }, `${lookName(c)} ${num(tags.length)}명 중`)),
          btn('at-k sm', tags.length && sel.size === tags.length ? '모두 풀기' : '모두 고르기', () => keepTop(() => { UI.lookSel = sel.size === tags.length ? new Set() : new Set(tags); })),
          btn('at-k sys sm', '기존 분류에 추가', () => { UI.lookAdd = true; drawLook(); }, { disabled: !sel.size }),
          btn('at-k sm', '빼기', () => { for (const t of sel) LMARK.delete(t); saveLookMarks(); C.toast(`${num(sel.size)}명을 보기 ${lookName(c)}에서 뺐어요`); UI.lookSel = null; drawLook(); }, { disabled: !sel.size }),
          btn('at-sq', icon('x'), () => { UI.lookSel = null; drawLook(); }, { 'aria-label': '고르기 끝' })]
        : [h('span', { class: 'at-name' }, h('b', { class: 'k' }, `보기 ${lookName(c)}`), h('span', { class: 'at-s' }, `${num(tags.length)}명`)),
          tags.length ? btn('at-k sm', '고르기', () => { UI.lookSel = new Set(); drawLook(); }) : null]),
      lookPad((id) => { A.look.col = id; UI.lookSel = null; UI.limit = 60; save(); drawLook(); }, c, n),
      h('div', { class: 'at-row two' }, LFIXED.map(([id, label]) => btn(`at-k sys${c === id ? ' on' : ''}`, [h('span', {}, label), h('small', {}, num(n[id]))], () => { A.look.col = id; UI.lookSel = null; UI.limit = 60; save(); drawLook(); }))));
  return [grid, bottom];
}
// 보기 탭 이름 바꾸기·지우기
function overLookCat(o) {
  const c = LCATS.find((x) => x.id === o.id);
  return nameSheet(`보기 탭 · ${c.name}`, c.name, (t) => { if (!LCATS.some((x) => x !== c && x.name === t)) { c.name = t.slice(0, 24); saveLookCats(); } else C.toast('같은 이름의 보기 탭이 있어요'); },
    h('p', { class: 'at-d' }, `작가 ${num(lookTags(c.id).length)}명. 지워도 기존 분류에는 영향이 없어요.`),
    C.confirmBtn('보기 탭 지우기', '한 번 더 누르기', () => { LCATS.splice(LCATS.indexOf(c), 1); for (const [t, m] of [...LMARK]) if (m?.c === c.id) LMARK.delete(t); saveLookCats(); saveLookMarks(); if (A.look.col === c.id) A.look.col = 'lack'; save(); closeOver(); }, 'at-k ghost tall'));
}

// ================================================================ 모음
function viewCol() {
  const n = countAll();
  if (A.col !== 'shots' && A.col !== 'star' && A.col !== 'skip' && !FIXED.some(([x]) => x === A.col) && !CATS.some((x) => x.id === A.col)) A.col = 'star';
  const sel = UI.sel;
  const pick = (c) => {
    if (sel) { if (!sel.size) return; moveSel(c); return; }
    A.col = c; UI.limit = 60; save(); C.renderView();
  };
  const top = A.col === 'shots' ? shotGrid() : artGrid();
  const done = D.filter((g) => g.status === 'done').length;
  const bottom = UI.make
    ? makePanel((id) => moveSel(id))
    : h('div', { class: 'at-board' },
      UI.star && !sel ? starBar() : h('div', { class: 'at-info' }, sel
        ? [h('span', { class: 'at-name' }, h('b', { class: 'k' }, `${sel.size}명 골랐어요`), h('span', { class: 'at-s' }, '아래 탭을 누르면 옮겨요')),
          btn('at-k sys sm', '조합에 넣기', () => { addArtists([...sel]); UI.sel = null; go('mix'); }, { disabled: !sel.size }),
          btn('at-k sm', '빼기', removeSel, { disabled: !sel.size }),
          btn('at-sq', icon('x'), () => { UI.sel = null; C.renderView(); }, { 'aria-label': '고르기 끝' })]
        : [h('span', { class: 'at-name' }, h('b', { class: 'k' }, A.col === 'shots' ? '뽑은 그림' : catName(A.col)), h('span', { class: 'at-s' }, A.col === 'shots' ? `${num(done)}장` : `${num(n[A.col])}명`)),
          A.col !== 'shots' && n[A.col] ? btn('at-k sm', '고르기', () => { UI.sel = new Set(); C.renderView(); }) : null,
          CATS.length ? btn('at-k sm', '★ 전체', () => { UI.star = {}; C.renderView(); }, { 'aria-label': '내 탭 전부 즐겨찾기 켜고 끄기' }) : null,
          A.col !== 'shots' && n[A.col] ? btn('at-k sys sm', '섞기', () => { A.shuf.from = [A.col]; A.shuf.pane = 'dir'; go('shuf'); }) : null]),
      catPad(pick, { cur: sel ? null : A.col, counts: n }),
      h('div', { class: 'at-row five' },
        btn(`at-k sys${!sel && A.col === 'star' ? ' on' : ''}`, [h('span', {}, '★'), h('small', {}, num(n.star))], () => pick('star'), { 'aria-label': '즐겨찾기' }),
        FIXED.map(([id, label]) => btn(`at-k sys${!sel && A.col === id ? ' on' : ''}`, [h('span', {}, label), h('small', {}, num(n[id]))], () => pick(id))),
        btn(`at-k sys${!sel && A.col === 'skip' ? ' on' : ''}`, [h('span', {}, '넘김'), h('small', {}, num(n.skip))], () => pick('skip')),
        sel ? btn('at-k', '새 탭', () => { if (sel.size) { UI.make = true; UI.makeText = ''; C.renderView(); } })
          : btn(`at-k sys${A.col === 'shots' ? ' on' : ''}`, [h('span', {}, '그림'), h('small', {}, num(done))], () => pick('shots'), { 'aria-label': '뽑은 그림' })));
  return h('div', { class: 'at' }, top, bottom);
}
// 내 탭 전부 즐겨찾기 켜기·끄기. 누른 뒤에는 처음 상태까지 한 번씩 되돌릴 수 있다.
function starBar() {
  const tags = mineTags(), on = starOn(tags), past = UI.star.past || [], last = past[past.length - 1];
  const redo = () => { const at = document.querySelector('.at-grid')?.scrollTop || 0; C.renderView(); const g = document.querySelector('.at-grid'); if (g) g.scrollTop = at; };
  const run = (v) => { UI.star = { past: [...past, starRun('내 탭 전부', tags, v)] }; redo(); };
  return h('div', { class: 'at-info at-sb' },
    h('span', { class: 'at-name' }, h('b', { class: 'k' }, '내 탭 전부'), h('span', { class: 'at-s' }, `★ ${num(on)}/${num(tags.length)}`)),
    last ? btn('at-k sm', '되돌리기', () => { starBack(last); UI.star = { past: past.slice(0, -1) }; redo(); }, { 'aria-label': `되돌리기: ${last.text}` }) : btn('at-k sm', '탭마다', () => openOver('catstar')),
    btn('at-k sys sm', '켜기', () => run(true), { disabled: on === tags.length, 'aria-label': '내 탭 전부 즐겨찾기 켜기' }),
    btn('at-k sys sm', '끄기', () => run(false), { disabled: !on, 'aria-label': '내 탭 전부 즐겨찾기 끄기' }),
    btn('at-sq', icon('x'), () => { UI.star = null; redo(); }, { 'aria-label': '닫기' }));
}
function moreOnScroll(box, total) {
  box.addEventListener('scroll', () => { if (UI.limit < total && box.scrollTop + box.clientHeight > box.scrollHeight - 900) { const at = box.scrollTop; UI.limit += 60; const nb = box.classList.contains('shots') ? shotGrid() : artGrid(); box.replaceWith(nb); nb.scrollTop = at; } }, { passive: true });
}
function artGrid() {
  const tags = tagsIn(A.col);
  if (!tags.length) {
    return h('div', { class: 'at-msg' }, h('b', {}, `${catName(A.col)}에 작가가 없어요`), btn('at-k go', '분류하러 가기', () => go('sort')));
  }
  const box = h('div', { class: 'at-grid' }, tags.slice(0, UI.limit).map((tag) => {
    const m = MARK.get(tag) || {};
    const on = UI.sel?.has(tag);
    const b = btn(`at-cell${on ? ' on' : ''}`, [artImg(tag), m.f && A.col !== 'star' ? icon('star-on', 18) : null, h('span', { class: 'at-cap' }, tag), m.memo ? h('span', { class: 'at-s el' }, m.memo) : null], () => {
      if (!UI.sel) { openOver('artist', { tag, list: tags }); return; }
      if (UI.sel.has(tag)) UI.sel.delete(tag); else UI.sel.add(tag);
      b.classList.toggle('on', UI.sel.has(tag));
      const t = document.querySelector('.at-info b.k'); if (t) t.textContent = `${UI.sel.size}명 골랐어요`;
      document.querySelectorAll('.at-info .sm').forEach((x) => { x.disabled = !UI.sel.size; });
    });
    return hold(b, () => { const at = box.scrollTop; UI.sel = UI.sel || new Set(); UI.sel.add(tag); C.renderView(); const g = document.querySelector('.at-grid'); if (g) g.scrollTop = at; });
  }));
  moreOnScroll(box, tags.length);
  return box;
}
function moveSel(c) {
  const list = [...(UI.sel || [])];
  for (const tag of list) {
    if (c === 'star') { if (!MARK.get(tag)?.f) toggleStar(tag); } else if (c === 'skip') putMark(tag, { c: null, s: 1 }); else putMark(tag, { c, s: null });
  }
  UI.sel = null; UI.make = false;
  C.toast(`${list.length}명을 ${catName(c)}${ro(catName(c))} 옮겼어요`, 'ok');
  C.renderView();
}
function removeSel() {
  const list = [...UI.sel];
  for (const tag of list) { if (A.col === 'star') { if (MARK.get(tag)?.f) toggleStar(tag); } else putMark(tag, { c: null, s: null }); }
  UI.sel = null;
  C.toast(`${list.length}명을 뺐어요`, 'ok');
  C.renderView();
}

// ================================================================ 노트
const notesOf = (k) => NOTES.filter((x) => x.kind === k);
const foldersOf = (k) => [...new Set(notesOf(k).map((x) => x.folder).filter(Boolean))];
const noteById = (id) => NOTES.find((x) => x.id === id);
function viewNote() {
  const k = A.kind;
  const folders = foldersOf(k);
  let f = A.folder[k] || '';
  if (f && !folders.includes(f)) f = A.folder[k] = '';
  const list = h('div', { class: 'at-list' });
  const draw = () => {
    const q = UI.q.trim().toLowerCase();
    const items = notesOf(k).filter((x) => (q ? `${x.name} ${x.pos} ${x.folder} ${x.desc}`.toLowerCase().includes(q) : !f || x.folder === f));
    const s = A.mix.slots[k];
    list.replaceChildren(h('div', { class: 'at-hd' }, h('h2', {}, q ? '찾은 노트' : f || KIND[k]), h('span', { class: 'at-s' }, `${items.length}개`),
      items.length && !q ? btn(`at-k sm${s.mode === 'rand' && s.folder === f ? ' on' : ''}`, '여기서 무작위', () => { const on = !(s.mode === 'rand' && s.folder === f); A.mix.slots[k] = { ...s, mode: on ? 'rand' : 'pick', folder: f }; save(); C.renderBar(); draw(); C.toast(on ? `${KIND[k]}: ${f || '전체'}에서 무작위로 뽑아요` : `${KIND[k]} 무작위를 껐어요`, 'ok'); }) : null),
    ...items.map((x) => noteRow(x, draw)),
    items.length ? '' : h('p', { class: 'at-s pad' }, q ? '맞는 노트가 없어요' : '아직 노트가 없어요'));
  };
  draw();
  const search = h('input', { type: 'search', class: 'at-in sm', placeholder: `${KIND[k]} 노트 찾기`, value: UI.q, oninput: (e) => { UI.q = e.target.value; draw(); } });
  return h('div', { class: 'at' }, list, h('div', { class: 'at-board' },
    h('div', { class: 'at-info' }, search, btn('at-k sys sm', '새 노트', () => editNote(null, k, f))),
    h('div', { class: 'at-fold' }, ['', ...folders].map((x) => {
      const b = btn(`at-k${f === x ? ' on' : ''}`, h('span', { class: 'cl2' }, x || '전체'), () => { A.folder[k] = x; UI.q = ''; UI.open = null; save(); C.renderView(); });
      return x ? hold(b, () => openOver('folder', { kind: k, name: x })) : b;
    })),
    h('div', { class: 'at-row six' }, KINDS.map(([id, label]) => btn(`at-k sys${k === id ? ' on' : ''}`, label, () => { A.kind = id; UI.q = ''; UI.open = null; save(); C.renderView(); })))));
}
function noteRow(x, draw) {
  const s = A.mix.slots[x.kind];
  const on = s.mode === 'pick' && s.ids.includes(x.id);
  const open = UI.open === x.id;
  return h('div', { class: `at-note${open ? ' open' : ''}` },
    h('div', { class: 'at-nh' },
      btn('at-nt', [h('b', {}, x.name || '(제목 없음)'), on ? h('span', { class: 'at-s g' }, '조합에 넣었어요') : h('span', { class: 'at-s p el' }, x.pos)], () => { UI.open = open ? null : x.id; draw(); }, { 'aria-expanded': open }),
      btn(`at-sq key${on ? ' go' : ''}`, icon(on ? 'ok' : 'plus'), () => { toggleNote(x); draw(); C.renderBar(); }, { 'aria-label': on ? '조합에서 빼기' : '조합에 넣기' })),
    open ? h('div', { class: 'at-nb' },
      h('span', { class: 'at-s' }, '넣을 것'), h('p', { class: 'at-p' }, x.pos || '비어 있어요'),
      x.neg ? [h('span', { class: 'at-s' }, '뺄 것'), h('p', { class: 'at-p' }, x.neg)] : null,
      x.desc ? h('p', { class: 'at-d' }, x.desc) : null,
      x.src ? h('p', { class: 'at-s' }, `출처: ${x.src}`) : null,
      h('div', { class: 'at-acts' }, btn('at-k', '고치기', () => editNote(x.id)),
        btn('at-k', '복제', () => { const c = { ...x, id: uid('n'), name: `${x.name} 복사`, seed: false, created: Date.now(), updated: Date.now() }; NOTES.splice(NOTES.indexOf(x) + 1, 0, c); saveNotes(); UI.open = c.id; draw(); }),
        x.url ? btn('at-k', '출처 열기', () => C.openExternal(x.url)) : null,
        C.confirmBtn('지우기', '한 번 더', () => { removeNote(x); draw(); C.renderBar(); }, 'at-k ghost'))) : null);
}
function removeNote(x) {
  NOTES = NOTES.filter((y) => y !== x);
  for (const [k] of KINDS) A.mix.slots[k].ids = A.mix.slots[k].ids.filter((id) => id !== x.id);
  if (x.seed) store.kvGet('atlasGone').then((g) => store.kvSet('atlasGone', [...(g || []), x.id])).catch(() => {});
  saveNotes(); save();
}
function toggleNote(x) {
  const s = A.mix.slots[x.kind];
  if (s.mode !== 'pick') { s.mode = 'pick'; s.ids = [x.id]; } else s.ids = s.ids.includes(x.id) ? s.ids.filter((i) => i !== x.id) : [...s.ids, x.id];
  save();
}
function editNote(id, kind, folder = '', preset = {}) {
  let x = id && noteById(id);
  const fresh = !x;
  if (!x) x = { id: uid('n'), kind, folder, name: '', pos: '', neg: '', desc: '', src: '', url: '', created: Date.now(), updated: Date.now(), ...preset };
  openOver('note', { x, fresh });
}

// ================================================================ 조합
const slotOn = (k) => { const s = A.mix.slots[k]; return s.mode === 'rand' || s.mode === 'mix' || s.ids.length > 0; };
const poolOf = (k, f) => notesOf(k).filter((x) => !f || x.folder === f);
function addArtists(tags) {
  for (const t of tags) if (!A.mix.artists.some((a) => a.name === t)) A.mix.artists.push({ name: t, w: 1 });
  save();
}
function addGroup(from, n) { A.mix.artists = A.mix.artists.filter((a) => a.from !== from); A.mix.artists.push({ from, n }); save(); }
function totalImages() {
  const m = A.mix;
  if (m.mode === 'mix') return m.count;
  const n = m.artists.reduce((s, a) => s + (a.name ? 1 : Math.min(a.n, tagsIn(a.from).length)), 0);
  return n * m.count;
}
function viewMix() {
  const root = h('div', { class: 'at at-mix' });
  drawMix(root);
  return root;
}
function drawMix(root = document.querySelector('.at-mix')) {
  if (!root) return;
  const keep = root.querySelector('.at-pad')?.scrollTop || 0;
  root.replaceChildren(strip(), slotGrid(), whoRow(), runRow(), padArea());
  const p = root.querySelector('.at-pad');
  if (p) p.scrollTop = keep;
}
const refreshMix = () => { save(); C.renderBar(); drawMix(); };

function strip() {
  const list = D.filter((g) => !g.roll && !g.of).slice(0, 40);
  const sel = list.find((g) => g.id === UI.shot) || list.find((g) => g.status === 'done');
  if (!list.length) {
    return h('div', { class: 'at-strip empty' }, h('b', {}, '작가와 노트를 고르고 뽑아요'), h('span', { class: 'at-s' }, '칸을 누르면 아래에서 고를 수 있어요'));
  }
  return h('div', { class: 'at-strip' },
    h('div', { class: 'at-shots' }, list.map((g) => shotCell(g, sel))),
    h('div', { class: 'at-side' }, btn('at-k', '이 조합 다시', () => again(sel), { disabled: !sel || sel.status !== 'done' }), btn('at-k', '퀄리티 킵', () => keepQ(sel), { disabled: !sel?.recipe?.notes?.q?.length })));
}
function shotCell(g, sel) {
  const b = btn(`at-shot s-${g.status}${sel === g ? ' on' : ''}`, g.status === 'done' ? thumbImg(g) : h('span', { class: 'at-s' }, { wait: '대기', run: '뽑는 중', fail: '실패', stop: '멈춤' }[g.status]), () => {
    if (g.status === 'done') { openOver('shot', { id: g.id }); UI.shot = g.id; } else if (g.status === 'fail' || g.status === 'stop') { C.toast(g.error || '멈춘 그림이에요. 다시 뽑을게요'); retry(g); }
  }, { style: `aspect-ratio:${g.width}/${g.height}`, 'aria-label': '뽑은 그림' });
  b.dataset.id = g.id;
  return b;
}
function thumbImg(g) {
  const img = h('img', { alt: '', loading: 'lazy', draggable: 'false' });
  blobUrl(`dt_${g.id}`).then((u) => u || blobUrl(g.imgId)).then((u) => { if (u) img.src = u; });
  return img;
}
function slotText(k) {
  const s = A.mix.slots[k];
  const last = UI.last[k];
  if (s.mode === 'rand') return [`무작위 ${poolOf(k, s.folder).length}개 중`, last || s.folder || '뽑을 때 골라요', 'r'];
  if (s.mode === 'mix') return ['태그 섞기', last || '뽑을 때 섞어요', 'r'];
  const ns = s.ids.map(noteById).filter(Boolean);
  if (!ns.length) return ['', '안 씀', 'n'];
  return ['', ns.map((x) => x.name).join(', '), ''];
}
function slotGrid() {
  return h('div', { class: 'at-slots' }, KINDS.map(([k, label]) => {
    const [sub, val, cls] = slotText(k);
    return btn(`at-slot ${cls}${A.pad === k ? ' on' : ''}`, [h('span', { class: 'at-s' }, label, sub ? h('em', {}, sub) : null), h('b', { class: 'el' }, val)], () => { A.pad = k; UI.artSel = null; save(); drawMix(); });
  }));
}
function whoRow() {
  const m = A.mix;
  const seg = (id, label) => btn(`at-seg${m.mode === id ? ' on' : ''}`, label, () => { m.mode = id; UI.confirm = 0; if (id === 'solo' && m.count > 1) m.count = 1; refreshMix(); });
  return h('div', { class: 'at-who' },
    h('div', { class: 'at-segs' }, seg('mix', '섞어서'), seg('solo', '한 명씩')),
    h('div', { class: 'at-arts' }, m.artists.map((a, i) => btn(`at-art${A.pad === 'art' && UI.artSel === i ? ' on' : ''}`, a.name
      ? [artImg(a.name), h('span', {}, h('b', { class: 'el' }, a.name), h('span', { class: 'at-s g' }, m.randW ? '무작위' : a.w.toFixed(1)))]
      : h('span', { class: 'grp' }, h('b', { class: 'el' }, catName(a.from) || '없는 탭'), h('span', { class: 'at-s g' }, `무작위 ${a.n}명`)), () => { A.pad = 'art'; UI.artSel = i; save(); drawMix(); }))),
    btn(`at-art add${A.pad === 'add' ? ' on' : ''}`, [icon('plus', 20), m.artists.length ? null : h('b', {}, '작가')], () => { A.pad = 'add'; UI.q = ''; save(); drawMix(); }, { 'aria-label': '작가 더하기' }));
}
const params = () => { const c = A.common; return { model: c.model, effort: c.effort, size: c.size, width: 832, height: 1216, steps: c.steps, scale: c.scale, rescale: c.rescale, sampler: c.sampler, noise: 'karras', quality: 'none', ucPreset: 'none', posMode: 'ai' }; };
function runRow() {
  const m = A.mix;
  const total = totalImages();
  const e = sceneEffective(params());
  const free = isFreeForOpus(e);
  const sub = C.sub();
  const busy = D.filter((g) => g.status === 'wait' || g.status === 'run').length;
  const ask = UI.confirm === total && total > 0;
  const step = (d) => { m.count = Math.max(1, m.count + d); UI.confirm = 0; refreshMix(); };
  const note = !free ? 'Anlas가 들어요' : sub?.usage ? `무료 ${sub.usage.percent}% 남음` : '';
  return h('div', { class: 'at-run' },
    h('div', { class: 'at-cnt' }, btn('at-sq', icon('minus'), () => step(-1), { 'aria-label': '덜', disabled: m.count <= 1 }),
      h('input', { type: 'number', inputmode: 'numeric', min: 1, value: m.count, 'aria-label': m.mode === 'solo' ? '작가마다 장수' : '장수', onfocus: (ev) => ev.target.select(), onchange: (ev) => { m.count = Math.max(1, Math.round(Number(ev.target.value)) || 1); UI.confirm = 0; refreshMix(); } }),
      btn('at-sq', icon('plus'), () => step(1), { 'aria-label': '더' })),
    btn(`at-go${ask ? ' ask' : ''}`, [h('b', {}, ask ? `${num(total)}장, 한 번 더 누르기` : `${num(total)}장 뽑기`), h('span', {}, [busy ? `대기 ${busy}` : '', note].filter(Boolean).join(' · '))], () => run(), { disabled: !total }),
    busy ? btn('at-sq key', icon('x'), () => stopAll(), { 'aria-label': '대기 중인 그림 빼기' }) : btn('at-sq key', icon('sliders'), () => openOver('common'), { 'aria-label': '공통 프롬프트와 설정' }));
}
function padArea() {
  if (A.pad === 'add') return padAdd();
  if (A.pad === 'art') return padArt();
  const k = KIND[A.pad] ? A.pad : 'q';
  const s = A.mix.slots[k];
  const folders = foldersOf(k);
  const items = poolOf(k, s.folder);
  const sort = [...items].sort((a, b) => s.ids.includes(b.id) - s.ids.includes(a.id));
  const setMode = (mode) => {
    // 붙잡기: 무작위를 끄면 방금 뽑힌 노트가 그대로 남는다
    if (s.mode === mode) { const held = (UI.lastIds?.[k] || []).filter(noteById); s.mode = 'pick'; if (held.length) { s.ids = held; C.toast(`${noteById(held[0]).name} 노트를 붙잡았어요`, 'ok'); } } else s.mode = mode;
    refreshMix();
  };
  return h('div', { class: 'at-board grow' },
    h('div', { class: 'at-fold one' }, ['', ...folders].map((f) => btn(`at-chip${s.folder === f ? ' on' : ''}`, f || '전체', () => { s.folder = f; UI.last[k] = ''; refreshMix(); }))),
    h('div', { class: 'at-pad' },
      btn(`at-k sys${s.mode === 'rand' ? ' on' : ''}`, [icon('shuf', 18), '무작위'], () => setMode('rand')),
      k === 'q' ? btn(`at-k sys${s.mode === 'mix' ? ' on' : ''}`, [icon('shuf', 18), '태그 섞기'], () => setMode('mix')) : null,
      btn(`at-k sys${!slotOn(k) ? ' on' : ''}`, '안 씀', () => { s.mode = 'pick'; s.ids = []; refreshMix(); }),
      sort.map((x) => { const on = s.mode === 'pick' && s.ids.includes(x.id); return hold(btn(`at-k${on ? ' on' : ''}`, h('span', { class: 'cl2' }, x.name || '(제목 없음)'), () => { toggleNote(x); refreshMix(); }), () => editNote(x.id)); }),
      btn('at-k dash', '새 노트', () => editNote(null, k, s.folder))));
}
function padArt() {
  const m = A.mix;
  const a = m.artists[UI.artSel];
  if (!a) { A.pad = 'add'; return padAdd(); }
  const drop = () => { m.artists.splice(UI.artSel, 1); UI.artSel = null; A.pad = 'add'; refreshMix(); };
  const val = a.name ? a.w : a.n;
  const step = (d) => { if (a.name) a.w = Math.round(Math.min(3, Math.max(0.1, a.w + d / 10)) * 10) / 10; else a.n = Math.max(1, a.n + d); m.randW = a.name ? false : m.randW; refreshMix(); };
  return h('div', { class: 'at-board grow' },
    h('div', { class: 'at-info' }, h('span', { class: 'at-name' }, h('b', {}, a.name || catName(a.from)), h('span', { class: 'at-s' }, a.name ? '가중치' : '여기서 무작위로 고를 인원')), btn('at-k sm', '빼기', drop)),
    h('div', { class: 'at-wt' }, btn('at-k sys', icon('minus'), () => step(-1), { 'aria-label': '낮추기' }), h('b', {}, a.name ? val.toFixed(1) : `${val}명`), btn('at-k sys', icon('plus'), () => step(1), { 'aria-label': '높이기' })),
    h('div', { class: 'at-row two' },
      btn(`at-k${m.randW ? ' on' : ''}`, `가중치 전부 무작위 (${A.common.wmin}~${A.common.wmax})`, () => { m.randW = !m.randW; refreshMix(); }),
      a.name ? btn('at-k', '작가 자세히', () => openOver('artist', { tag: a.name })) : btn('at-k', '작가 전부 비우기', () => { m.artists = []; A.pad = 'add'; refreshMix(); })));
}
function padAdd() {
  const n = countAll();
  const res = h('div', { class: 'at-pad' });
  const draw = () => {
    const q = UI.q.trim().toLowerCase().replace(/^artist:/, '').replace(/_/g, ' ');
    // 등급 폴더를 열었으면 그 폴더 그림 중 하나를 골라 작태(작가·가중치)를 그대로 베이스로 쓴다
    if (UI.addRank && !q) {
      const l = rankList(UI.addRank);
      res.replaceChildren(
        h('div', { class: 'at-rk-h at-span' }, btn('at-sq', icon('back'), () => { UI.addRank = null; draw(); }, { 'aria-label': '등급 폴더로' }), h('b', {}, rankName(UI.addRank)), h('span', { class: 'at-s' }, `${num(l.length)}장 · 눌러서 베이스로`)),
        ...l.map((g) => btn('at-pickc', thumbImg(g), () => useBase(g), { style: `aspect-ratio:${g.width}/${g.height}`, 'aria-label': shotLabel(g) })),
        ...(l.length ? [] : [h('p', { class: 'at-s pad at-span' }, '이 등급에 넣은 그림이 없어요.')]));
      return;
    }
    if (q) {
      const hit = searchArt(q, 24);
      res.replaceChildren(...(hit.length ? hit.map((t) => btn('at-k', h('span', { class: 'cl2 lat' }, t), () => { addArtists([t]); UI.q = ''; refreshMix(); })) : [h('p', { class: 'at-s pad' }, '찾는 작가가 없어요')]));
      return;
    }
    const src = [['star', n.star], ...CATS.map((c) => [c.id, n[c.id]])].filter(([, c]) => c);
    const ranks = RANKS.map(([v, name]) => [v, name, rankList(v).length]).filter((x) => x[2]);
    res.replaceChildren(
      ...ranks.map(([v, name, c]) => btn('at-k rk', [h('span', { class: 'cl2' }, `등급 ${name}`), h('small', {}, `${num(c)}장`)], () => { UI.addRank = v; draw(); })),
      ...src.map(([id, c]) => btn('at-k', [h('span', { class: 'cl2' }, id === 'star' ? '★ 즐겨찾기' : catName(id)), h('small', {}, `${num(c)}명`)], () => { addGroup(id, UI.addN); A.pad = 'art'; UI.artSel = A.mix.artists.length - 1; refreshMix(); })),
      ...MIXES.map((x) => hold(btn('at-k dash', [h('span', { class: 'cl2' }, x.name), h('small', {}, x.q?.name ? `${x.artists.length}명+노트` : `${x.artists.length}명`)], () => { A.mix.artists = JSON.parse(JSON.stringify(x.artists)); A.mix.mode = 'mix'; A.mix.randW = false; if (x.q) setQ(x.q); refreshMix(); C.toast(`저장한 ${x.q?.name ? `작태와 ${x.q.name} 노트` : '작가 조합'}${x.q?.name ? '를' : '을'} 불러왔어요`, 'ok'); }), () => openOver('mixname', { id: x.id }))),
      ...(src.length || MIXES.length || ranks.length ? [] : [h('p', { class: 'at-s pad' }, '아직 분류한 작가가 없어요. 이름으로 찾거나 분류부터 해 주세요.')]));
  };
  draw();
  return h('div', { class: 'at-board grow' },
    h('div', { class: 'at-info' }, h('input', { type: 'search', class: 'at-in sm', placeholder: '작가 이름으로 찾기', value: UI.q, autocapitalize: 'off', oninput: (e) => { UI.q = e.target.value; draw(); } }), btn('at-k sm', '모음에서 고르기', () => { go('col'); UI.sel = new Set(); C.renderView(); })),
    res);
}
function useBase(g) {
  const m = A.mix;
  m.artists = g.recipe.artists.map((a) => ({ name: a.name, w: a.w }));
  m.mode = 'mix'; m.randW = false; UI.addRank = null;
  refreshMix();
  C.toast(`${rankName(g.rank)} 그림의 작태(작가 ${m.artists.length}명)를 베이스로 넣었어요`, 'ok');
}
function searchArt(q, max) {
  const a = [], b = [];
  for (const r of ART) { const t = r[0].toLowerCase(); if (t.startsWith(q)) a.push(r[0]); else if (t.includes(q)) b.push(r[0]); if (a.length >= max) break; }
  return [...a, ...b].slice(0, max);
}

// ================================================================ 섞기: 작태만 뽑아 고르고, 퀄리티 노트를 같은 시드로 대 본다
const QUAL = /masterpiece|best quality|amazing quality|aesthetic|absurdres/i;
const r1 = (x) => Math.round(x * 10) / 10;
const barred = (t) => { const c = MARK.get(t)?.c; return c === 'lack' || c === 'hate'; };
// 작가 셔플 프롬프트에 든 작가 (도감의 이름과 맞춘다)
function shuffleNames() {
  const out = [];
  for (const s of parse(C.defaults().prompt)) if (s.art) { const t = s.name.replace(/_/g, ' '); out.push(IDX.has(t) ? t : s.name); }
  return [...new Set(out)];
}
// 재료: [id, 이름, 작가들] — 열외·비호는 ★여도 뺀다. 빈 탭은 나오지 않는다.
function sources() {
  return [['star', '★ 즐겨찾기', tagsIn('star')], ...CATS.map((c) => [c.id, c.name, tagsIn(c.id)]), ['shuffle', '셔플 프롬프트', shuffleNames()]]
    .map(([id, name, l]) => [id, name, l.filter((t) => !barred(t))]).filter((x) => x[2].length);
}
function shufPlan() {
  const src = sources();
  // 폴더 안에서 몇 명만 골랐으면(only) 그 작가만 쓴다
  const on = src.filter((x) => A.shuf.from.includes(x[0])).map(([id, name, l]) => [id, name, picksOf(id, l)]).filter((x) => x[2].length);
  const total = new Set(on.flatMap((x) => x[2])).size;
  const a = Math.min(A.shuf.lo, A.shuf.hi), b = Math.max(A.shuf.lo, A.shuf.hi);
  const hi = Math.min(b, total), lo = total < b ? Math.min(a, Math.max(1, Math.ceil(total / 2))) : a;
  return { src, on, total, lo, hi };
}
// 작태 만들기: 인원·작가·가중치·순서가 모두 무작위.
// 작가는 카드 더미처럼 섞어 나눠 준다(더미가 빌 때까지 같은 작가가 다시 안 나온다). 탭을 번갈아 뽑아서 큰 탭이 작은 탭을 덮지 않는다.
function rollStyles(count) {
  const { on, lo, hi } = shufPlan();
  const decks = on.map((x) => ({ all: x[2], left: [] }));
  const draw = (d, used) => {
    for (let k = 0; k < 2; k++) {
      const i = d.left.findIndex((t) => !used.has(t));
      if (i >= 0) return d.left.splice(i, 1)[0];
      d.left = sample(d.all, d.all.length);
    }
    return null;
  };
  return Array.from({ length: count }, () => {
    const n = lo + Math.floor(Math.random() * (hi - lo + 1));
    const used = new Set();
    const turn = sample(decks, decks.length);
    for (let i = 0, miss = 0; used.size < n && miss < turn.length; i++) { const t = draw(turn[i % turn.length], used); if (t) { used.add(t); miss = 0; } else miss++; }
    const names = sample([...used], used.size), w = rollWeights(names.length);
    return names.map((name, i) => ({ name, w: w[i] }));
  });
}
function rollWeights(n) {
  if (n === 1) return [1];
  const min = Math.max(0.1, Math.min(A.shuf.wlo, A.shuf.whi)), max = Math.max(0.1, A.shuf.wlo, A.shuf.whi);
  const avg = Math.min(max, Math.max(min, A.shuf.avg));
  return shuffleWeights(Array(n).fill(1), Array(n).fill(false), { avg, min, max, mode: 'random' }) || Array.from({ length: n }, () => r1(min + Math.random() * (max - min)));
}
async function runShuf() {
  const n = A.shuf.count;
  const { total } = shufPlan();
  if (!total) return;
  if ((n > 30 || !isFreeForOpus(sceneEffective(params()))) && UI.confirm !== n) { UI.confirm = n; drawShuf(); return; }
  if (Date.now() - (UI.ranAt || 0) < 800) return;   // 두 번 눌림 막기
  UI.ranAt = Date.now();
  UI.confirm = 0;
  if (A.shuf.pane !== 'pic') setPane('pic');
  const seed = fixedSeed() ?? randomSeed();   // 한 묶음은 같은 시드: 그림체 차이만 보이게
  const box = document.querySelector('.at-sh-list'); if (box) box.scrollTop = 0;
  await enqueue(rollStyles(n).map((artists) => { const recipe = { mode: 'mix', artists, notes: {} }; return { recipe, params: compose(recipe), seed, roll: true }; }));
}

// 화면은 셋: 작가 폴더(무엇을 섞을지 고르기), 뽑은 그림, 등급 폴더. 뽑기를 누르면 그림 쪽으로 넘어간다.
function viewShuf() {
  const root = h('div', { class: 'at at-sh' });
  UI.cells = new Map();
  UI.covers = new Map();
  drawShuf(root);
  return root;
}
const ofCount = (g) => D.reduce((n, x) => n + (x.of === g.id && x.status === 'done' ? 1 : 0), 0);
function setPane(v) { A.shuf.pane = v; UI.rankDir = null; UI.limit = 60; UI.confirm = 0; save(); const l = document.querySelector('.at-sh-list, .at-dir'); if (l) l.scrollTop = 0; drawShuf(); }
function drawShuf(root = document.querySelector('.at-sh'), part = false) {
  if (!root) return;
  const dir = A.shuf.pane === 'dir';
  // 뽑는 동안 폴더 화면에서는 숫자와 아래 판만 바꾼다(펼쳐 둔 폴더와 누르던 손가락을 건드리지 않게)
  if (part && dir && root.querySelector('.at-dir')) { root.querySelector('.at-sh-seg').replaceWith(shufSeg()); root.querySelector('.at-board').replaceWith(shufBoard()); return; }
  const top = root.querySelector('.at-sh-list, .at-dir')?.scrollTop || 0;
  root.replaceChildren(shufSeg(), dir ? shufDir() : A.shuf.pane === 'rank' ? shufRank() : shufList(), A.shuf.pane === 'rank' ? rankBoard() : shufBoard());
  const l = root.querySelector('.at-sh-list, .at-dir');
  if (l) l.scrollTop = top;
}
function shufSeg() {
  const on = shufPlan().on.length, n = D.filter((g) => g.roll).length, r = D.filter((g) => g.rank && g.status === 'done').length, at = A.shuf.pane;
  const seg = (id, label, sub) => btn(`at-sh-t${id === at ? ' on' : ''}`, [label, h('small', {}, sub)], () => setPane(id), { 'aria-pressed': id === at });
  return h('div', { class: 'at-sh-seg' }, seg('dir', '작가 폴더', on ? `${on}개 고름` : '고르기'), seg('pic', '뽑은 그림', `${num(n)}장`), seg('rank', '등급', `${num(r)}장 나눔`));
}
// 폴더 카드: 누르면 섞을 것으로 고르고, 화살표를 누르면 그 자리에서 펼쳐 안의 작가를 본다.
// 폴더에서 고른 작가. only가 없으면 전부.
function picksOf(id, l) { const o = A.shuf.only?.[id]; if (!o) return l; const set = new Set(o); return l.filter((t) => set.has(t)); }
// 그림 하나 고르기·빼기. 안 고른 폴더의 그림을 누르면 그 폴더를 그 작가만으로 고른다.
function pickArtist(id, l, tag) {
  const s = A.shuf, only = s.only;
  if (!s.from.includes(id)) { s.from = [...s.from, id]; only[id] = [tag]; }
  else {
    const cur = picksOf(id, l).slice(), i = cur.indexOf(tag);
    if (i >= 0) cur.splice(i, 1); else cur.push(tag);
    if (!cur.length) { s.from = s.from.filter((x) => x !== id); delete only[id]; } else if (cur.length === l.length) delete only[id]; else only[id] = cur;
  }
  UI.confirm = 0; save(); drawShuf();
}
function pickAll(id, v) {
  const s = A.shuf;
  delete s.only[id];
  s.from = v ? [...new Set([...s.from, id])] : s.from.filter((x) => x !== id);
  UI.confirm = 0; save(); drawShuf();
}
function shufDir() {
  const { src, total } = shufPlan(), from = A.shuf.from;
  const put = (v) => { A.shuf.from = v; UI.confirm = 0; save(); drawShuf(); };
  const box = h('div', { class: 'at-dir' });
  if (!src.length) return h('div', { class: 'at-msg' }, h('b', {}, '작가를 무작위로 섞어 작태만 뽑아요'), h('span', { class: 'at-d' }, '★이나 내 탭에 담은 작가가 여기에 폴더로 나와요.'));
  const mine = src.filter((x) => CATS.some((c) => c.id === x[0])).map((x) => x[0]);
  const mineOn = mine.length && mine.every((id) => from.includes(id));
  box.append(h('div', { class: 'at-dir-h' }, h('span', {}, total ? `고른 폴더에 ${num(total)}명` : '섞을 폴더를 눌러 고르세요'),
    mine.length > 1 ? btn('at-k sm', mineOn ? '내 탭 모두 빼기' : '내 탭 모두 고르기', () => put(mineOn ? from.filter((x) => !mine.includes(x)) : [...new Set([...from, ...mine])])) : null));
  const grid = h('div', { class: 'at-dir-g' });
  src.forEach(([id, name, l], i) => {
    const on = from.includes(id), open = UI.dir === id;
    const flip = () => { UI.dir = open ? null : id; UI.dirN = 24; drawShuf(); if (!open) requestAnimationFrame(() => document.querySelector('.at-dir-c.open')?.scrollIntoView({ block: 'start' })); };
    grid.append(h('div', { class: `at-dir-c${on ? ' on' : ''}${open ? ' open' : ''}` },
      btn('at-dir-m', [cover(id, l), h('span', { class: 'at-dir-n' }, h('b', { class: 'cl2' }, name), h('small', {}, on && A.shuf.only[id] ? `${num(l.length)}명 중 ${num(picksOf(id, l).length)}명` : `${num(l.length)}명`)), on ? h('i', {}, icon('ok', 20)) : null], () => put(on ? from.filter((x) => x !== id) : [...from, id]), { 'aria-pressed': on, 'aria-label': `${name} ${l.length}명 ${on ? '빼기' : '고르기'}` }),
      btn('at-dir-x', [icon(open ? 'up' : 'down', 18), open ? '접기' : '펼치기'], flip, { 'aria-expanded': open, 'aria-label': `${name} ${open ? '접기' : '펼치기'}` })));
    const last = i === src.length - 1, row = src.slice(i - (i % 2), i + 1).find((x) => x[0] === UI.dir);
    if ((i % 2 || last) && row) grid.append(dirOpen(row));
  });
  box.append(grid);
  return box;
}
// 앞의 작가 셋을 표지로. 고를 때마다 다시 불러오지 않게 만들어 둔 것을 쓴다.
function cover(id, l) {
  const key = l.slice(0, 3).join('|'), had = UI.covers.get(id);
  if (had?.key === key) return had.el;
  const el = h('span', { class: 'at-dir-p' }, l.slice(0, 3).map((t) => artImg(t)));
  UI.covers.set(id, { key, el });
  return el;
}
// 펼친 폴더: 그림을 누르면 그 작가만 고르기·빼기, 꾹 누르면 크게. 그림은 만들어 둔 것을 다시 써서 깜빡이지 않는다.
function dirOpen([id, , l]) {
  const on = A.shuf.from.includes(id), set = new Set(on ? picksOf(id, l) : []), n = set.size;
  const rest = l.length - UI.dirN;
  const cells = l.slice(0, UI.dirN).map((tag) => {
    const k = `cell:${id}:${tag}`;
    let el = UI.covers.get(k)?.el;
    if (!el) {
      el = hold(btn('at-cell at-pk', [artImg(tag), h('i', { class: 'at-cs-s' }), h('span', { class: 'at-cap' }, tag)], () => pickArtist(id, l, tag)), () => openOver('artist', { tag, list: l }));
      UI.covers.set(k, { el });
    }
    const v = set.has(tag);
    el.classList.toggle('on', v); el.classList.toggle('off', !v);
    el.setAttribute('aria-pressed', v); el.setAttribute('aria-label', `${tag} ${v ? '빼기' : '고르기'}`);
    el.querySelector('.at-cs-s').replaceChildren(...(v ? [icon('ok', 20)] : []));
    return el;
  });
  return h('div', { class: 'at-dir-o' },
    h('div', { class: 'at-pk-h' }, h('span', {}, h('b', {}, n ? `${num(l.length)}명 중 ${num(n)}명 고름` : '아직 안 골랐어요'), h('small', {}, '누르면 고르기 · 꾹 누르면 크게')),
      btn('at-k sm', '전부', () => pickAll(id, true), { disabled: n === l.length, 'aria-label': '전부 고르기' }), btn('at-k sm', '빼기', () => pickAll(id, false), { disabled: !n, 'aria-label': '전부 빼기' })),
    h('div', { class: 'at-dir-l' }, cells),
    rest > 0 ? btn('at-k tall', `${num(Math.min(60, rest))}명 더 보기 (남은 ${num(rest)}명)`, () => { UI.dirN += 60; drawShuf(); }) : null);
}
// ---------------------------------------------------------------- 뽑은 그림 등급: 작가 분류처럼 크게 보며 나누고, 등급마다 폴더로 모은다
const RANKS = [[5, '최상'], [4, '상'], [3, '중'], [2, '하'], [1, '최하']];
const RANK = Object.fromEntries(RANKS);
function setRank(g, v) { if (v) g.rank = v; else delete g.rank; store.dgenPut(g).catch(fail); }
// 0 = 안 나눈 그림(섞기에서 뽑은 것과 그 비교 그림), 1~5 = 등급
const rankList = (v) => D.filter((g) => g.status === 'done' && (v ? g.rank === v : !g.rank && (g.roll || g.of)));
const rankName = (v) => RANK[v] || '안 나눈 그림';
const shotLabel = (g) => { const q = g.recipe.notes?.q || []; return `작가 ${g.recipe.artists.length}명 · ${q.length ? q.map((x) => x.name || '노트').join(', ') : '작태만'}`; };
function shufRank() {
  if (UI.rankDir !== null) return rankDir(UI.rankDir);
  const box = h('div', { class: 'at-dir' });
  box.append(h('div', { class: 'at-dir-g pad' }, [[0, '안 나눈 그림'], ...RANKS].map(([v, name]) => {
    const l = rankList(v);
    return h('div', { class: 'at-dir-c' }, btn('at-dir-m', [h('span', { class: 'at-dir-p' }, l.slice(0, 3).map((g) => h('span', { class: 'at-th' }, thumbImg(g)))), h('span', { class: 'at-dir-n' }, h('b', {}, name), h('small', {}, `${num(l.length)}장`))], () => { UI.rankDir = v; UI.limit = 60; const d = document.querySelector('.at-dir'); if (d) d.scrollTop = 0; drawShuf(); }, { 'aria-label': `${name} ${l.length}장 열기` }));
  })));
  return box;
}
function rankDir(v) {
  const l = rankList(v);
  const box = h('div', { class: 'at-sh-list' }, h('div', { class: 'at-rk-h' }, btn('at-sq', icon('back'), () => { UI.rankDir = null; drawShuf(); }, { 'aria-label': '등급 폴더로' }), h('b', {}, rankName(v)), h('span', { class: 'at-s' }, `${num(l.length)}장`)));
  if (!l.length) box.append(h('p', { class: 'at-s pad' }, v ? '아직 이 등급에 넣은 그림이 없어요.' : '안 나눈 그림이 없어요.'));
  box.append(h('div', { class: 'at-sh-grid' }, l.slice(0, UI.limit).map((g) => {
    const key = `rank:${g.id}`, had = UI.cells.get(key);
    if (had) return had.el;
    const el = hold(btn('at-sh-c s-done', [thumbImg(g), g.of ? h('span', { class: 'at-sh-n' }, '노트') : null], () => openRank(g.rank || 0, g.id), { style: `aspect-ratio:${g.width}/${g.height}`, 'aria-label': shotLabel(g) }), () => openOver('shot', { id: g.id }));
    UI.cells.set(key, { el });
    return el;
  })));
  box.addEventListener('scroll', () => { if (UI.limit < l.length && box.scrollTop + box.clientHeight > box.scrollHeight - 900) { UI.limit += 60; drawShuf(); } }, { passive: true });
  return box;
}
// v 폴더의 그림을 한 장씩. 목록은 열 때 정해 두어, 등급을 바꿔도 순서가 흔들리지 않는다.
function openRank(v, id, ids) {
  const l = ids || rankList(v).map((g) => g.id);
  if (!l.length) { C.toast('나눌 그림이 없어요'); return; }
  openOver('rank', { v, ids: l, i: Math.max(0, l.indexOf(id)), undo: [] });
}
function overRank(R) {
  while (R.i < R.ids.length && !D.some((g) => g.id === R.ids[R.i])) R.ids.splice(R.i, 1);   // 그 사이 지운 그림
  const g = D.find((x) => x.id === R.ids[R.i]);
  const step = (d) => { const n = R.i + d; if (n < 0 || n > R.ids.length) return; R.i = n; renderOver(); };
  const undo = () => { const u = R.undo.pop(); if (!u) return; const x = D.find((y) => y.id === u.id); if (x) setRank(x, u.rank); R.i = u.i; renderOver(); };
  if (!g) {
    const left = R.v ? [] : rankList(0).map((x) => x.id);
    return h('div', { class: 'at-lab' }, h('div', { class: 'at-oh' }, btn('at-sq', icon('back'), closeOver, { 'aria-label': '돌아가기' }), h('b', {}, '등급 나누기')),
      h('div', { class: 'at-msg' }, h('b', {}, left.length ? `건너뛴 그림이 ${num(left.length)}장 있어요` : '끝까지 봤어요'),
        left.length ? btn('at-k go', '남은 그림 다시 보기', () => openRank(0, null, left)) : null,
        btn('at-k sys', '등급 폴더 보기', () => { A.shuf.pane = 'rank'; UI.rankDir = null; save(); closeOver(); }),
        R.undo.length ? btn('at-k', '마지막 되돌리기', undo) : null));
  }
  const img = h('img', { class: 'at-big', alt: shotLabel(g), draggable: 'false' });
  blobUrl(g.imgId).then((u) => { if (u) img.src = u; });
  const nx = D.find((x) => x.id === R.ids[R.i + 1]);
  if (nx) blobUrl(nx.imgId).then((u) => { if (u) new Image().src = u; });
  const box = h('div', { class: 'at-stage ok' }, img);
  touchPic(box, img, { tap: () => {}, next: () => step(1), prev: () => step(-1) });
  const put = (v) => { R.undo.push({ id: g.id, rank: g.rank || 0, i: R.i }); setRank(g, v); step(1); };
  return h('div', { class: 'at-lab rank' },
    h('div', { class: 'at-oh' }, btn('at-sq', icon('back'), closeOver, { 'aria-label': '돌아가기' }), h('b', {}, `${rankName(R.v)} ${R.i + 1}/${R.ids.length}`, h('span', { class: 'at-s el' }, shotLabel(g))),
      btn('at-sq cv-only', icon('undo'), undo, { 'aria-label': '되돌리기', disabled: !R.undo.length }), btn('at-sq cv-only', icon('next'), () => step(1), { 'aria-label': '건너뛰기' }),
      g.recipe.artists.length ? btn('at-k sm', '비교', () => openLab(g, { ...R }), { 'aria-label': '퀄리티 비교' }) : null, btn('at-k sm cv-hide', '더보기', () => openOver('shot', { id: g.id, back: { ...R } })), btn('at-sq cv-only', icon('more'), () => openOver('shot', { id: g.id, back: { ...R } }), { 'aria-label': '더보기' })),
    box,
    h('div', { class: 'at-board' }, h('div', { class: 'at-rk' }, RANKS.map(([v, name]) => btn(`at-k${g.rank === v ? ' on' : ''}`, name, () => put(v), { 'aria-pressed': g.rank === v }))),
      h('div', { class: 'at-row two thin cv-hide' }, btn('at-k ghost', [icon('undo', 18), '되돌리기'], undo, { disabled: !R.undo.length }), btn('at-k ghost', '건너뛰기', () => step(1)))));
}
function rankBoard() {
  const n = rankList(0).length, v = UI.rankDir, here = v ? rankList(v).length : 0;
  return h('div', { class: 'at-board' }, v ? btn('at-k go tall', `${rankName(v)} ${num(here)}장 크게 보며 다시 나누기`, () => openRank(v), { disabled: !here })
    : btn('at-k go tall', n ? `안 나눈 그림 ${num(n)}장 나누기` : '나눌 그림이 없어요', () => openRank(0), { disabled: !n }));
}

function shufList() {
  const all = D.filter((g) => g.roll);
  if (!all.length) return h('div', { class: 'at-msg' }, h('b', {}, '아직 뽑은 작태가 없어요'), h('span', { class: 'at-d' }, '폴더를 고르고 뽑으면 여기에 나와요. 마음에 드는 그림을 누르면 퀄리티 노트를 같은 시드로 대 볼 수 있어요.'));
  const box = h('div', { class: 'at-sh-list' });
  const shown = all.slice(0, UI.limit);
  let last = 0, grid;
  for (const g of shown) {
    if (g.roll !== last) {
      last = g.roll;
      const b = all.filter((x) => x.roll === last), done = b.filter((x) => x.status === 'done').length;
      const same = b.every((x) => x.seed === b[0].seed) && b.length > 1;
      grid = h('div', { class: 'at-sh-grid' });
      const raw = b.filter((x) => x.status === 'done' && !x.rank).map((x) => x.id);
      box.append(h('div', { class: 'at-sh-h' }, h('span', { class: 'at-s' }, [C.when(last), same ? '같은 시드' : '', done < b.length ? `${done}/${b.length}` : `${b.length}장`].filter(Boolean).join(' · ')), raw.length ? btn('at-k sm', '등급 나누기', () => openRank(0, null, raw)) : null), grid);
    }
    grid.append(shufCell(g));
  }
  box.addEventListener('scroll', () => { if (UI.limit < all.length && box.scrollTop + box.clientHeight > box.scrollHeight - 900) { UI.limit += 60; drawShuf(); } }, { passive: true });
  return box;
}
// 상태가 그대로인 칸은 다시 만들지 않는다(그림이 깜빡이지 않게)
function shufCell(g) {
  const n = ofCount(g), key = `${g.status}|${n}|${g.rank || 0}`;
  const had = UI.cells.get(g.id);
  if (had && had.key === key) return had.el;
  const word = { wait: '대기', run: '뽑는 중', fail: '실패 · 다시 뽑기', stop: '멈춤 · 다시 뽑기' }[g.status];
  const el = hold(btn(`at-sh-c s-${g.status}`, g.status === 'done' ? [thumbImg(g), g.rank ? h('span', { class: 'at-sh-n l' }, RANK[g.rank]) : null, n ? h('span', { class: 'at-sh-n' }, `비교 ${n}`) : null] : h('span', {}, word), () => {
    if (g.status === 'done') openLab(g); else if (g.status === 'fail' || g.status === 'stop') { if (g.error) C.toast(g.error); retry(g); }
  }, { style: `aspect-ratio:${g.width}/${g.height}`, 'aria-label': g.status === 'done' ? `작태 ${g.no + 1}, 작가 ${g.recipe.artists.length}명` : word }), () => { if (g.status === 'done') { UI.shot = g.id; openOver('shot', { id: g.id }); } });
  UI.cells.set(g.id, { key, el });
  return el;
}
function shufBoard() {
  const s = A.shuf, p = shufPlan();
  if (!p.src.length) return h('div', { class: 'at-board' }, h('div', { class: 'at-info' }, h('span', { class: 'at-name' }, h('b', { class: 'k' }, '섞을 작가가 없어요'), h('span', { class: 'at-s' }, '★이나 내 탭에 먼저 담아 주세요'))), btn('at-k go tall', '분류하러 가기', () => go('sort')));
  const e = sceneEffective(params()), free = isFreeForOpus(e), sub = C.sub();
  const busy = D.filter((g) => g.status === 'wait' || g.status === 'run').length;
  const ask = UI.confirm === s.count;
  const set = (v) => { s.count = Math.max(1, Math.round(v) || 1); UI.confirm = 0; save(); drawShuf(); };
  const range = (a, b) => (a === b ? `${a}` : `${a}~${b}`);
  return h('div', { class: 'at-board' },
    btn('at-k at-sh-set', [h('span', {}, p.total ? `한 장에 ${range(p.lo, p.hi)}명 · 가중치 ${s.wlo.toFixed(1)}~${s.whi.toFixed(1)}` : '섞을 폴더를 골라 주세요'), h('small', {}, p.total ? `후보 ${num(p.total)}명` : '', icon('sliders', 18))], () => openOver('shufset'), { 'aria-label': '인원과 가중치 바꾸기' }),
    QUAL.test(A.common.base) ? btn('at-k dash', '공통 프롬프트에 퀄리티 태그가 있어요. 눌러서 고치기', () => openOver('common')) : null,
    h('div', { class: 'at-run in' },
      h('div', { class: 'at-cnt' }, btn('at-sq', icon('minus'), () => set(s.count - 1), { 'aria-label': '덜', disabled: s.count <= 1 }),
        h('input', { type: 'number', inputmode: 'numeric', min: 1, value: s.count, 'aria-label': '장수', onfocus: (ev) => ev.target.select(), onchange: (ev) => set(Number(ev.target.value)) }),
        btn('at-sq', icon('plus'), () => set(s.count + 1), { 'aria-label': '더' })),
      btn(`at-go${ask ? ' ask' : ''}`, [h('b', {}, ask ? `${num(s.count)}장, 한 번 더 누르기` : `작태 ${num(s.count)}장 뽑기`), h('span', {}, [busy ? `대기 ${busy}` : '', !free ? 'Anlas가 들어요' : sub?.usage ? `무료 ${sub.usage.percent}% 남음` : ''].filter(Boolean).join(' · '))], () => runShuf(), { disabled: !p.total }),
      busy ? btn('at-sq key', icon('x'), () => stopAll(), { 'aria-label': '대기 중인 그림 빼기' }) : null));
}
function overShufSet() {
  const s = A.shuf;
  const row = (k, label, step, lo, hi, f) => h('div', { class: 'at-st' }, h('b', {}, label),
    btn('at-k sys', icon('minus'), () => put(k, s[k] - step, lo, hi), { 'aria-label': `${label} 낮추기`, disabled: s[k] <= lo }), h('span', {}, f(s[k])), btn('at-k sys', icon('plus'), () => put(k, s[k] + step, lo, hi), { 'aria-label': `${label} 높이기`, disabled: s[k] >= hi }));
  const put = (k, v, lo, hi) => {
    s[k] = r1(Math.min(hi, Math.max(lo, v)));
    if (k === 'lo' && s.hi < s.lo) s.hi = s.lo; if (k === 'hi' && s.lo > s.hi) s.lo = s.hi;
    if (k === 'wlo' && s.whi < s.wlo) s.whi = s.wlo; if (k === 'whi' && s.wlo > s.whi) s.wlo = s.whi;
    s.avg = Math.min(s.whi, Math.max(s.wlo, s.avg));
    save(); renderOver();
  };
  const p = shufPlan(), one = (v) => v.toFixed(1), man = (v) => `${v}명`;
  return h('div', { class: 'at-sheet' }, head('섞기 설정'),
    h('span', { class: 'at-s lb' }, '한 장에 섞을 작가'), row('lo', '적어도', 1, 1, Infinity, man), row('hi', '많아도', 1, 1, Infinity, man),
    p.total && p.total < Math.max(s.lo, s.hi) ? h('p', { class: 'at-d' }, `지금 고른 폴더에 ${p.total}명뿐이라 ${p.lo === p.hi ? p.lo : `${p.lo}~${p.hi}`}명씩 섞어요.`) : null,
    h('span', { class: 'at-s lb' }, '가중치'), row('wlo', '가장 낮게', 0.1, 0.1, 3, one), row('whi', '가장 높게', 0.1, 0.1, 3, one), row('avg', '평균', 0.1, 0.1, 3, one),
    h('p', { class: 'at-d' }, '작가·인원·가중치·순서는 장마다 무작위예요. 평균만 맞춰서 전부 약하거나 전부 센 작태를 막아요.'),
    btn('at-k tall', '공통 프롬프트 · 크기 · 시드', () => openOver('common', { back: { kind: 'shufset' } })),
    btn('at-k ghost tall', '처음 값으로', () => { Object.assign(s, { lo: DEF_SHUF.lo, hi: DEF_SHUF.hi, wlo: DEF_SHUF.wlo, whi: DEF_SHUF.whi, avg: DEF_SHUF.avg }); save(); renderOver(); }));
}

// ---------------------------------------------------------------- 같은 시드 퀄리티 비교
// 고른 그림의 기록에서 퀄리티만 떼어 낸다. 지금 설정(A.common)은 읽지 않는다.
// compose()는 작가 + 퀄리티 + 공통 순서라서 앞에서 작가·퀄리티를, 네거티브 뒤에서 퀄리티를 뗀다. 다시 붙여 원문과 다르면 비교하지 않는다.
function splitQ(g) {
  const r = g.recipe, q = r.notes?.q || [];
  const art = r.artists.length ? artistLine(r.artists.map((a) => a.name), r.artists.map((a) => a.w)) : '';
  const pos = joinTags(...q.map((x) => x.pos)), neg = joinTags(...q.map((x) => x.neg));
  const P = g.params.prompt, N = g.params.negative, pre = joinTags(art, pos);
  if (!P.startsWith(pre) || !N.endsWith(neg)) return null;
  const base = joinTags(P.slice(pre.length)), rest = joinTags(N.slice(0, N.length - neg.length));
  return joinTags(art, pos, base) === P && joinTags(rest, neg) === N ? { art, base, neg: rest } : null;
}
const labParams = (L, x) => ({ ...L.g.params, prompt: joinTags(L.part.art, x?.pos, L.part.base), negative: joinTags(L.part.neg, x?.neg) });
// 이미 뽑은 것 찾기: 시드와 보낸 내용이 완전히 같은 그림. 노트를 고치면 내용이 달라져 저절로 새로 뽑는다.
function labFind(L, x) {
  const want = JSON.stringify(labParams(L, x));
  return L.same.find((g) => JSON.stringify(g.params) === want) || null;
}
const labSame = (L) => { const rank = { done: 0, run: 1, wait: 2, stop: 3, fail: 4 }; L.same = D.filter((g) => g.seed === L.g.seed).sort((a, b) => rank[a.status] - rank[b.status]); };
function openLab(g, back = null) {
  const root = (g.of && D.find((x) => x.id === g.of)) || g;
  const part = splitQ(root);
  if (!part) { C.toast('이 그림은 퀄리티만 떼어 낼 수 없어 비교할 수 없어요', 'bad'); return; }
  // 누른 그림에 쓴 노트를 고른 채로 연다
  const qs = g.recipe.notes?.q || [];
  const own = qs.length ? { id: qs.length === 1 ? qs[0].id : '', name: qs.map((x) => x.name).join(', '), pos: joinTags(...qs.map((x) => x.pos)), neg: joinTags(...qs.map((x) => x.neg)) } : null;
  openOver('lab', { id: root.id, g: root, part, pick: own, raw: false, same: [], back });
  if (!A.labTip) { A.labTip = true; save(); C.toast('시드가 같아도 구도는 조금 달라질 수 있어요'); }
}
function overLab(L) {
  labSame(L);
  const img = h('img', { class: 'at-big', alt: '작태', draggable: 'false' });
  const tag = h('span', { class: 'at-lb-t', 'aria-live': 'polite' }), pill = h('div', { class: 'at-lb-p' });
  const box = h('div', { class: 'at-stage ok' }, img, tag, pill);
  const list = D.filter((x) => x.roll && x.status === 'done');
  const move = (d) => { const i = list.findIndex((x) => x.id === L.g.id), n = i < 0 ? null : list[i + d]; if (n) openLab(n, L.back); };
  touchPic(box, img, { tap: () => { if (L.pick) { L.raw = !L.raw; paintLab(); } }, next: () => move(1), prev: () => move(-1) });
  const i = list.findIndex((x) => x.id === L.g.id);
  const pad = h('div', { class: 'at-lb-pad' });
  const wide = btn('at-fb', [], () => { A.shuf.wide = !A.shuf.wide; save(); size(); });
  const size = () => { const w = A.shuf.wide; pad.classList.toggle('row', !w); wide.replaceChildren(icon(w ? 'down' : 'up', 18), h('small', {}, w ? '접기' : '펼치기')); wide.setAttribute('aria-expanded', w); wide.setAttribute('aria-label', w ? '노트 접기' : '노트 모두 펼치기'); pad.closest('.at-lab')?.classList.toggle('wide', w); };
  size();
  const folders = foldersOf('q');
  if (A.shuf.folder && !folders.includes(A.shuf.folder)) A.shuf.folder = '';
  const chips = h('div', { class: 'at-fold one' });
  const fill = () => {
    const f = A.shuf.folder;
    chips.replaceChildren(...['', ...folders].map((x) => btn(`at-chip${f === x ? ' on' : ''}`, x || '전체', () => { A.shuf.folder = x; L.all = false; save(); const x0 = chips.scrollLeft; fill(); pad.scrollTop = pad.scrollLeft = 0; chips.scrollLeft = x0; })));
    L.keys = [];
    const key = (x, label) => {
      const b = btn('at-k at-lb-k', [h('span', { class: 'th' }), h('span', { class: 'tx' }, h('span', { class: 'cl2' }, label), h('small', {}))], () => labTap(L, x));
      L.keys.push({ x, b });
      return x?.id ? hold(b, () => { editNote(x.id); UI.over.back = { ...L, back: L.back }; }) : b;
    };
    const items = poolOf('q', f);
    const extra = L.pick && !items.some((x) => x.id && x.id === L.pick.id) && !noteById(L.pick.id) ? [key(L.pick, L.pick.name || '쓴 노트')] : [];
    L.allB = f ? btn('at-k dash', '', () => labAll(L, items)) : null;
    L.items = items;
    pad.replaceChildren(key(null, '작태만'), btn('at-k sys', [icon('shuf', 18), '무작위 노트'], () => { const left = items.filter((x) => !labFind(L, x)); if (left.length) labTap(L, any(left)); else C.toast('여기 노트는 다 뽑아 봤어요'); }), ...extra, ...items.map((x) => key(x, x.name || '(제목 없음)')), ...(L.allB ? [L.allB] : []));
    paintLab();
  };
  L.el = { img, box, tag, pill, pad };
  const saved = () => MIXES.some((m) => m.from === labKey(L));
  const keep = btn(`at-k sm${saved() ? ' on' : ''}`, saved() ? '저장됨' : '작태 저장', () => { labSave(L); keep.textContent = '저장됨'; keep.classList.add('on'); });
  L.keep = () => { const on = saved(); keep.textContent = on ? '저장됨' : '작태 저장'; keep.classList.toggle('on', on); };
  const med = sceneEffective(L.g.params).medium;
  const el = h('div', { class: 'at-lab' },
    h('div', { class: 'at-oh' }, btn('at-sq', icon('back'), closeOver, { 'aria-label': '돌아가기' }), h('b', {}, i < 0 ? '퀄리티 비교' : `작태 ${i + 1}/${list.length}`, h('span', { class: 'at-s' }, ` 작가 ${L.g.recipe.artists.length}명`)), keep,
      btn('at-k sm cv-hide', '더보기', () => labMore(L)), btn('at-sq cv-only', icon('more'), () => labMore(L), { 'aria-label': '더보기' })),
    box, h('div', { class: 'at-board' }, med ? h('p', { class: 'at-s' }, '이 그림은 Medium이라 노트의 네거티브는 안 먹어요') : null, h('div', { class: 'at-lb-f' }, chips, wide), pad));
  UI.over = L;
  fill();
  el.classList.toggle('wide', Boolean(A.shuf.wide));
  return el;
}
const labMore = (L) => { const g = labNow(L); if (g?.status === 'done') openOver('shot', { id: g.id, back: { ...L } }); else C.toast('아직 뽑은 그림이 없어요'); };
// 지금 화면에 보일 그림: 고른 노트가 다 됐으면 그것, 아니면 작태만
const labNow = (L) => { const p = L.pick && !L.raw ? labFind(L, L.pick) : null; return p?.status === 'done' ? p : labFind(L, null) || (L.g.status === 'done' ? L.g : p); };
function paintLab() {
  const L = UI.over;
  if (L?.kind !== 'lab' || !L.el) return;
  labSame(L);
  const { img, box, tag, pill } = L.el;
  const rootNow = D.find((x) => x.id === L.g.id); if (rootNow) L.g = rootNow;
  const now = labNow(L), want = L.pick ? labFind(L, L.pick) : labFind(L, null);
  const show = now?.status === 'done' ? now : null;
  if (show && L.shown !== show.imgId) {
    const id = L.shown = show.imgId;
    blobUrl(id).then((u) => { if (u && L.shown === id) img.src = u; });
  }
  if (!show) { L.shown = null; img.removeAttribute('src'); }
  box.classList.toggle('ok', Boolean(show));
  const isRaw = show && !(show.recipe.notes?.q?.length);
  tag.textContent = show ? (isRaw ? '작태만' : show.recipe.notes.q.map((x) => x.name || '노트').join(', ')) : '';
  tag.classList.toggle('raw', Boolean(isRaw));
  tag.hidden = !show;
  const word = want && want.status !== 'done' ? { wait: '차례를 기다려요', run: '같은 시드로 뽑는 중', fail: `실패했어요${want.error ? `: ${want.error}` : ''}`, stop: '멈췄어요' }[want.status] : '';
  pill.replaceChildren(...(word ? [h('span', {}, `${L.pick?.name || '작태만'} · ${word}`), want.status === 'wait' ? btn('at-k sm', '빼기', async () => { if (await dropWaiting([want])) { L.pick = null; paintLab(); } else C.toast('이미 뽑기 시작했어요'); }) : want.status !== 'run' ? btn('at-k sm', '다시', () => retry(want)) : null].filter(Boolean)
    : L.pick && show && labFind(L, null)?.status === 'done' ? [h('span', { class: 'hint' }, L.raw ? '그림을 누르면 노트 적용' : '그림을 누르면 작태만')] : []));
  for (const { x, b } of L.keys || []) {
    const g = labFind(L, x), on = x ? Boolean(L.pick && (L.pick === x || (L.pick.id && L.pick.id === x.id))) : !L.pick;
    const st = g?.status || '';
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    const k = `${g?.id || ''}${st}|${L.ask === (x || 0) ? 1 : 0}`;
    if (b.dataset.k === k) continue;
    b.dataset.k = k;
    b.querySelector('.th').replaceChildren(...(st === 'done' ? [thumbImg(g)] : []));
    b.querySelector('small').textContent = L.ask === (x || 0) ? 'Anlas가 들어요, 한 번 더' : { wait: '대기', run: '뽑는 중', fail: '실패 · 다시', stop: '멈춤 · 다시' }[st] || '';
  }
  if (L.allB) {
    const left = L.items.filter((x) => !labFind(L, x)).length;
    L.allB.textContent = !left ? '다 뽑아 봤어요' : L.all ? `${left}장, 한 번 더 누르기` : `남은 ${left}장 모두`;
    L.allB.disabled = !left;
    L.allB.classList.toggle('on', Boolean(L.all && left));
  }
}
const labPaid = (L) => !isFreeForOpus(sceneEffective(L.g.params));
const labJob = (L, x) => ({ recipe: { ...L.g.recipe, notes: { ...L.g.recipe.notes, q: x ? [{ id: x.id, name: x.name, pos: x.pos, neg: x.neg }] : [] } }, params: labParams(L, x), seed: L.g.seed, of: L.g.id });
async function labTap(L, x) {
  const g = labFind(L, x);
  L.pick = x; L.raw = false; L.all = false;
  if (g) { L.ask = null; if (g.status === 'fail' || g.status === 'stop') retry(g); else paintLab(); return; }
  if (x && !joinTags(x.pos, x.neg)) { L.pick = null; C.toast('비어 있는 노트예요'); paintLab(); return; }
  if (labPaid(L) && L.ask !== (x || 0)) { L.ask = x || 0; paintLab(); return; }
  L.ask = null;
  await enqueue([labJob(L, x)], { front: true, quiet: true });   // 기록은 부르는 즉시 생기므로 연달아 눌러도 겹치지 않는다
  paintLab();
}
async function labAll(L, items) {
  const left = items.filter((x) => !labFind(L, x) && joinTags(x.pos, x.neg));
  if (!left.length) return;
  if (!L.all) { L.all = true; paintLab(); return; }
  L.all = false;
  await enqueue(left.map((x) => labJob(L, x)), { front: true });
  paintLab();
}
const labKey = (L) => `${L.part.art}|${L.pick && !L.raw ? `${L.pick.pos}|${L.pick.neg}` : ''}`;
// 작태 저장: 보고 있는 작가·가중치·순서 + 노트. 조합의 작가 + 에서 불러온다.
function labSave(L) {
  const from = labKey(L), r = L.g.recipe, q = L.pick && !L.raw ? { id: L.pick.id, name: L.pick.name, pos: L.pick.pos, neg: L.pick.neg } : null;
  if (MIXES.some((m) => m.from === from)) { C.toast('이미 저장한 작태예요'); return; }
  const top = [...r.artists].sort((a, b) => b.w - a.w).slice(0, 2).map((a) => a.name).join(' + ');
  MIXES.unshift({ id: uid('m'), name: `${top}${r.artists.length > 2 ? ` 외 ${r.artists.length - 2}` : ''}${q ? ` · ${q.name}` : ''}`, artists: JSON.parse(JSON.stringify(r.artists)), seed: L.g.seed, from, ...(q ? { q } : {}) });
  saveMixes();
  C.toast('저장했어요. 조합의 작가 + 에서 불러와요', 'ok');
}
function setQ(q) {
  const x = (q.id && noteById(q.id)) || notesOf('q').find((y) => y.pos === q.pos && y.neg === q.neg);
  if (x) A.mix.slots.q = { ...A.mix.slots.q, mode: 'pick', ids: [x.id] };
}
// 작가 셔플의 그림체를 가져와 작태만 한 장 뽑고 비교를 연다. 셔플 그림에는 퀄리티가 섞여 있어 원본으로 쓸 수 없다.
export async function atlasTry(list, seed) {
  A.shuf.pane = 'pic';
  go('shuf');
  const artists = list.map((a) => { const t = a.name.replace(/_/g, ' '); return { name: IDX.has(t) ? t : a.name, w: a.w }; });
  const recipe = { mode: 'mix', artists, notes: {} };
  const recs = await enqueue([{ recipe, params: compose(recipe), seed: Number.isFinite(seed) ? seed : undefined, roll: true }], { front: true, quiet: true });
  if (recs) openLab(recs[0]);
}

// ---------------------------------------------------------------- 뽑기
const any = (l) => l[Math.floor(Math.random() * l.length)];
function sample(list, n) { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l.slice(0, n); }
const randW = () => { const { wmin, wmax } = A.common; const lo = Math.min(wmin, wmax), hi = Math.max(wmin, wmax); return Math.max(0.1, Math.round((lo + Math.random() * (hi - lo)) * 10) / 10); };
function rollArtists(list) {
  const out = [];
  for (const a of list) if (a.name && !out.some((x) => x.name === a.name)) out.push({ name: a.name, w: A.mix.randW ? randW() : a.w });
  for (const a of list) if (a.from) for (const t of sample(tagsIn(a.from).filter((x) => !out.some((y) => y.name === x)), a.n)) out.push({ name: t, w: randW() });
  return out;
}
function rollNotes() {
  const out = {};
  UI.lastIds = {};
  for (const [k] of KINDS) {
    const s = A.mix.slots[k];
    let l = [];
    if (s.mode === 'rand') { const p = poolOf(k, s.folder); if (p.length) l = [any(p)]; } else if (s.mode === 'mix') {
      const tags = MIX_POOL.flatMap(([lo, hi, pool]) => sample([...new Set(sample(pool, pool.length))], lo + Math.floor(Math.random() * (hi - lo + 1))));
      l = [{ id: '', name: tags.slice(0, 3).join(', '), pos: tags.join(', '), neg: '' }];
    } else l = s.ids.map(noteById).filter(Boolean);
    if (l.length) out[k] = l.map(({ id, name, pos, neg }) => ({ id, name, pos, neg }));
    if (s.mode !== 'pick') { UI.last[k] = l[0]?.name || ''; UI.lastIds[k] = l.map((x) => x.id); }
  }
  return out;
}
const joinTags = (...p) => p.map((x) => String(x || '').trim().replace(/^[,\s]+|[,\s]+$/g, '')).filter(Boolean).join(', ');
// 베이스 = 작가 + 퀄리티 + 공통 베이스. 캐릭터 칸 = 공통 외형 + 캐릭터·의상·사물·동작·배경.
function compose(recipe) {
  const c = A.common, n = recipe.notes || {};
  const all = (k, f) => joinTags(...(n[k] || []).map((x) => x[f]));
  const names = recipe.artists.map((a) => a.name);
  const art = names.length ? artistLine(names, recipe.artists.map((a) => a.w)) : '';
  let char = joinTags(c.char, all('c', 'pos'), all('o', 'pos'), all('i', 'pos'), all('a', 'pos'), all('b', 'pos'));
  if (char && !/^(girl|boy|other|1girl|1boy)\b/.test(char)) char = `${/\b1boy\b/.test(c.base) && !/\b1girl\b/.test(c.base) ? 'boy' : 'girl'}, ${char}`;
  return {
    ...params(), prompt: joinTags(art, all('q', 'pos'), c.base), negative: joinTags(c.neg, all('q', 'neg')),
    chars: char ? [{ prompt: char, uc: joinTags(c.charNeg, ...['c', 'o', 'i', 'a', 'b'].map((k) => all(k, 'neg'))), enabled: true }] : [],
  };
}
async function run() {
  const m = A.mix;
  const total = totalImages();
  if (!total) return;
  if (!C.apiKey() && !globalThis.__mock) { C.toast('설정(⚙)에서 NovelAI API 키를 먼저 넣어 주세요', 'bad'); return; }
  for (const a of m.artists) if (a.from && !tagsIn(a.from).length) { C.toast(`${catName(a.from) || '지운 탭'}에 작가가 없어요`, 'bad'); return; }
  if ((total > 30 || !isFreeForOpus(sceneEffective(params()))) && UI.confirm !== total) { UI.confirm = total; drawMix(); return; }
  UI.confirm = 0;
  const recipes = [];
  if (m.mode === 'solo') {
    const list = rollArtists(m.artists).map((a) => ({ ...a, w: m.artists.find((x) => x.name === a.name)?.w ?? 1 }));
    for (const a of list) for (let i = 0; i < m.count; i++) recipes.push({ mode: 'solo', artists: [a], notes: rollNotes() });
  } else for (let i = 0; i < m.count; i++) recipes.push({ mode: 'mix', artists: rollArtists(m.artists), notes: rollNotes() });
  await enqueue(recipes.map((r) => ({ recipe: r, params: compose(r) })));
}
async function again(g) { if (g) await enqueue([{ recipe: g.recipe, params: g.params, fresh: true }]); }
async function drawOne(tag) { const r = { mode: 'solo', artists: [{ name: tag, w: 1 }], notes: rollNotes() }; await enqueue([{ recipe: r, params: compose(r) }]); }

// list: [{recipe, params, seed?, fresh?, roll?, of?}]  seed가 있으면 그 시드로 뽑는다. front: 대기 중인 그림보다 먼저.
async function enqueue(list, { front = false, quiet = false } = {}) {
  if (!C.apiKey() && !globalThis.__mock) { C.toast('설정(⚙)에서 NovelAI API 키를 먼저 넣어 주세요', 'bad'); return null; }
  const ts = Math.max(Date.now(), UI.lastTs + 1);   // 연달아 눌러도 번호가 겹치지 않게
  UI.lastTs = ts;
  const fixed = fixedSeed();
  const recs = list.map((x, i) => {
    const e = sceneEffective(x.params);
    return { id: `d${ts}_${i}`, no: i, created: ts, status: 'wait', error: '', imgId: null, seed: x.seed ?? (x.fresh || fixed === null ? randomSeed() : fixed), recipe: x.recipe, params: x.params, width: e.width, height: e.height, ...(x.roll ? { roll: ts } : {}), ...(x.of ? { of: x.of } : {}) };
  });
  let jobs;
  try { jobs = recs.map((g) => ({ key: g.id, body: JSON.stringify(buildScenePayload(g.params, g.seed)) })); } catch (err) { C.toast(err.message, 'bad'); return null; }
  D.unshift(...recs);
  UI.shot = null;
  // 기록을 먼저 저장한 뒤 맡긴다: 그 사이 앱이 꺼져도 다 된 그림이 갈 곳이 있다
  C.pending(1);
  try { await Promise.all(recs.map((g) => store.dgenPut(g))); } catch (err) { fail(err); } finally { C.pending(-1); }
  await send(recs, jobs, front);
  if (!quiet) C.toast(`${recs.length}장을 뽑기 시작했어요`, 'ok');
  if (A.view === 'mix' && !UI.over) { C.renderBar(); drawMix(); } else changed();
  return recs;
}
const fixedSeed = () => { const v = String(A.common.seed).trim(); return v === '' || !Number.isFinite(Number(v)) ? null : Math.floor(Number(v)) % MAX_SEED; };
async function send(recs, jobs, front = false) {
  if (!C.native) {
    if (front) { let i = 0; while (i < Q.items.length && Q.items[i].front) i++; recs.forEach((g) => { Object.defineProperty(g, 'front', { value: true, configurable: true }); }); Q.items.splice(i, 0, ...recs); } else Q.items.push(...recs);
    if (!Q.busy) local();
    return;
  }
  Q.keys = [...Q.keys, ...recs.map((g) => g.id)];
  try {
    C.askNotifications();
    C.pending(1);
    await C.Gen.genEnqueue({ apiKey: C.apiKey(), jobs, front });
  } catch (err) {
    for (const g of recs) { g.status = 'stop'; g.error = String(err?.message || err); store.dgenPut(g).catch(() => {}); }
    C.toast(`예약하지 못했어요: ${err?.message || err}`, 'bad');
  } finally { C.pending(-1); }
  C.sync();
}
async function retry(g) {
  g.status = 'wait'; g.error = '';
  store.dgenPut(g).catch(fail);
  await send([g], [{ key: g.id, body: JSON.stringify(buildScenePayload(g.params, g.seed)) }], Boolean(g.of));
  changed();
}
async function stopAll() {
  const wait = D.filter((g) => g.status === 'wait');
  if (!wait.length) { C.toast('지금 뽑는 그림만 남았어요'); return; }
  const n = await dropWaiting(wait);
  if (n) C.toast(`대기 중인 ${n}장을 뺐어요`, 'ok');
}
async function dropWaiting(list) {
  let keys = list.map((g) => g.id);
  if (C.native) {
    try { const r = await C.Gen.genRemove({ keys }); if (Array.isArray(r?.keys)) keys = r.keys; } catch (e) { C.toast(`빼지 못했어요: ${e?.message || e}`, 'bad'); return 0; }
  } else Q.items = Q.items.filter((g) => !keys.includes(g.id));
  const set = new Set(keys);
  for (const id of keys) store.dgenDelete(id).catch(() => {});
  D = D.filter((g) => !set.has(g.id));
  changed();
  C.sync?.();
  return set.size;
}
async function finishOne(g, blob) {
  await store.imagePut(g.id, blob);
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 320 / bmp.width), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const t = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    if (t) await store.imagePut(`dt_${g.id}`, t);
  } catch { /* 썸네일이 없으면 원본을 쓴다 */ }
  g.imgId = g.id; g.status = 'done'; g.error = '';
}
function changed() { if (C.app() === 'atlas' && UI.over?.kind === 'lab') { paintLab(); return; } if (C.app() === 'atlas' && !UI.over) { if (A.view === 'shuf') { if (!document.activeElement?.closest?.('.at-sh input')) drawShuf(undefined, true); return; } if (A.view === 'mix') { if (document.activeElement?.closest?.('.at-mix input')) return; drawMix(); } else if (A.view === 'col' && A.col === 'shots') C.renderView(); } }
async function local() {
  Q.busy = true;
  while (Q.items.length) {
    const g = Q.items.shift();
    if (!D.includes(g)) continue;
    g.status = 'run'; changed();
    let stop = false;
    for (const delay of [...RETRY_DELAYS, null]) {
      try { const png = await generatePayload(buildScenePayload(g.params, g.seed), C.apiKey()); await finishOne(g, new Blob([png], { type: 'image/png' })); break; } catch (err) {
        const st = err?.status;
        if (AUTH_STATUSES.includes(st) || st === 400 || st === 402 || delay === null) { g.status = 'fail'; g.error = err.message; stop = AUTH_STATUSES.includes(st) || st === 402; break; }
        await new Promise((r) => setTimeout(r, delay * 1000));
      }
    }
    store.dgenPut(g).catch(fail);
    if (stop) { for (const x of Q.items) { x.status = 'stop'; store.dgenPut(x).catch(() => {}); } Q.items = []; C.toast(g.error, 'bad'); }
    changed();
  }
  Q.busy = false;
  C.refreshSub();
}

// 생성 서비스(폰)가 끝낸 결과를 받는다.
export const isAtlasKey = (k) => /^d\d+_\d+$/.test(String(k));
export async function atlasTake(r) {
  const g = D.find((x) => x.id === r.key);
  if (!g) return true;
  if (r.status === 'done') {
    try {
      const f = await C.Filesystem.readFile({ path: `gen/img/${r.key}.png`, directory: 'DATA' });
      await finishOne(g, new Blob([C.fromBase64(f.data)], { type: 'image/png' }));
    } catch (e) { g.status = 'fail'; g.error = `그림 파일을 읽지 못했어요: ${e?.message || e}`; }
  } else { g.status = r.status === 'fail' ? 'fail' : 'stop'; g.error = r.error || ''; }
  await store.dgenPut(g).catch(() => {});
  changed();
  return true;
}
export function atlasSync({ current, queueKeys, busy, pending }) {
  const queued = new Set((queueKeys || []).filter(isAtlasKey));
  let ch = false;
  for (const g of D) {
    if (g.status !== 'wait' && g.status !== 'run') continue;
    const next = g.id === current ? 'run' : queued.has(g.id) ? 'wait' : !busy && !pending ? 'stop' : g.status;
    if (next !== g.status) { g.status = next; ch = true; if (next === 'stop') store.dgenPut(g).catch(() => {}); }
  }
  if (ch) changed();
}

// 결과에 실제로 쓰인 조합
const artText = (r) => r.artists.map((a) => `${a.name} ${a.w.toFixed(1)}`).join(', ');
function keepQ(g) {
  const q = g?.recipe?.notes?.q;
  if (!q?.length) { C.toast('퀄리티 노트 없이 뽑은 그림이에요'); return; }
  editNote(null, 'q', '킵', { name: q.length > 1 || !q[0].id ? `킵 ${C.when(g.created)}` : `${q[0].name} 킵`, pos: joinTags(...q.map((x) => x.pos)), neg: joinTags(...q.map((x) => x.neg)), desc: g.recipe.artists.length ? `같이 쓴 작가: ${artText(g.recipe)}` : '' });
}
function shotGrid() {
  const list = D.filter((g) => g.status === 'done');
  if (!list.length) return h('div', { class: 'at-msg' }, h('b', {}, '아직 뽑은 그림이 없어요'), btn('at-k go', '조합하러 가기', () => go('mix')));
  const box = h('div', { class: 'at-grid shots' }, list.slice(0, UI.limit).map((g) => btn('at-cell', h('span', { class: 'at-th' }, thumbImg(g)), () => openOver('shot', { id: g.id }))));
  moreOnScroll(box, list.length);
  return box;
}
async function deleteShot(g) {
  D = D.filter((x) => x !== g);
  store.dgenDelete(g.id).catch(() => {});
  for (const id of [g.id, `dt_${g.id}`]) { store.imageDelete(id).catch(() => {}); dropUrl(id); }
}

// ================================================================ 화면 위에 여는 판
function openOver(kind, data = {}) { UI.over = { kind, ...data }; renderOver(); }
function closeOver() { const was = UI.over; UI.over = null; if (was?.back) { openOver(was.back.kind, was.back); return; } renderOver(); if (was && C.app() === 'atlas') { if (A.view === 'sort') drawSort(); else if (A.view === 'shuf') { C.renderBar(); drawShuf(); } else if (A.view === 'mix') { C.renderBar(); drawMix(); } else { const at = document.querySelector('.at-grid, .at-list')?.scrollTop || 0; redraw(); const g = document.querySelector('.at-grid, .at-list'); if (g) g.scrollTop = at; } } }
function renderOver() {
  const root = document.getElementById('atlas-over');
  root.innerHTML = '';
  root.hidden = !UI.over;
  document.body.classList.toggle('viewer-open', Boolean(UI.over));
  if (!UI.over) return;
  const o = UI.over;
  const body = { jump: overJump, cat: overCat, catstar: overCatStar, folder: overFolder, artist: overArtist, note: overNote, common: overCommon, shot: overShot, mixname: overMix, lab: overLab, rank: overRank, shufset: overShufSet, lookcat: overLookCat }[o.kind](o);
  root.append(body);
  if (o.kind === 'rank' || o.kind === 'lab') root.scrollTop = 0;
}
const head = (title, ...right) => h('div', { class: 'at-oh' }, btn('at-sq', icon('back'), closeOver, { 'aria-label': '돌아가기' }), h('b', {}, title), right);

function overJump() {
  const res = h('div', { class: 'at-res' });
  const left = Object.fromEntries(LETTERS.map((l) => [l, 0]));
  for (const r of ART) if (isNew(r[0])) left[letterOf(r[0])]++;
  const pick = (t) => { A.letter = letterOf(t); setCur(t); closeOver(); };
  const draw = (q) => {
    const k = q.trim().toLowerCase().replace(/^artist:/, '').replace(/_/g, ' ');
    if (k) { res.replaceChildren(h('div', { class: 'at-grid inl' }, searchArt(k, 30).map((t) => btn('at-cell', [artImg(t), h('span', { class: 'at-cap' }, t)], () => pick(t))))); return; }
    res.replaceChildren(
      h('div', { class: 'at-abc' }, LETTERS.map((l) => btn(`at-k${A.letter === l ? ' on' : ''}`, [h('b', {}, l), h('small', {}, left[l] ? num(left[l]) : '끝')], () => { A.letter = l; UI.cur = null; save(); closeOver(); }))),
      h('span', { class: 'at-s lb' }, '볼 작가'),
      h('div', { class: 'at-row three' }, [['new', '안 본 작가'], ['skip', '넘긴 작가'], ['all', '전부']].map(([id, t]) => btn(`at-k${A.scope === id ? ' on' : ''}`, t, () => { A.scope = id; UI.cur = null; save(); renderOver(); }))),
      h('span', { class: 'at-s lb' }, '먼저 볼 예시'),
      h('div', { class: 'at-row three' }, GALS.map(([b, , t]) => btn(`at-k${A.gal === b ? ' on' : ''}`, t, () => { A.gal = b; save(); renderOver(); }))),
      h('p', { class: 'at-d' }, `모두 ${num(ART.length)}명, ${num([...MARK.values()].filter((m) => m.c).length)}명 분류했어요. 예시 그림은 nax.moe에서 불러와요.`),
      btn('at-link', 'NovelAI Tag Experiments by Zelest, CC BY 4.0', () => C.openExternal('https://nax.moe')));
  };
  draw('');
  return h('div', { class: 'at-sheet' }, head('작가 찾기'), h('input', { type: 'search', class: 'at-in', placeholder: '작가 이름', autocapitalize: 'off', oninput: (e) => draw(e.target.value) }), res);
}
const nameSheet = (title, value, onSave, ...more) => {
  const input = h('input', { type: 'text', class: 'at-in', value, maxlength: 40 });
  return h('div', { class: 'at-sheet' }, head(title), input, btn('at-k go tall', '이름 바꾸기', () => { const t = input.value.trim(); if (t) { onSave(t); closeOver(); } }), more);
};
function overCat(o) {
  const { id } = o;
  const c = CATS.find((x) => x.id === id);
  const i = CATS.indexOf(c);
  const n = countAll()[id] || 0;
  const move = (d) => { CATS.splice(i, 1); CATS.splice(i + d, 0, c); saveCats(); renderOver(); };
  const star = h('div', { class: 'at-cs-o' });
  let last = null;
  const tags = tagsIn(id), cells = new Map();
  const line = h('span', {}), undo = btn('at-k sm', '되돌리기', () => { starBack(last); last = null; draw(); });
  const onB = btn('at-k sys', [icon('star-on', 20), '전부 켜기'], () => run(true)), offB = btn('at-k sys', [icon('star', 20), '전부 끄기'], () => run(false));
  const run = (v) => { last = starRun(c.name, tags, v); draw(); };
  // 그림은 그대로 두고 ★ 표시만 바꾼다(깜빡이거나 자리가 밀리지 않게)
  const mark = (tag) => { const b = cells.get(tag), f = Boolean(MARK.get(tag)?.f); b.classList.toggle('on', f); b.setAttribute('aria-pressed', f); b.querySelector('i').replaceChildren(icon(f ? 'star-on' : 'star', 22)); };
  const draw = () => {
    const on = starOn(tags);
    line.textContent = last ? last.text : tags.length ? `★ 즐겨찾기 ${num(tags.length)}명 중 ${num(on)}명` : '이 탭에 작가가 없어요';
    undo.hidden = !last?.before.length;
    onB.disabled = on === tags.length; offB.disabled = !on;
    cells.forEach((b, tag) => mark(tag));
  };
  // 펼치면 안의 작가를 그림으로: 누르면 ★ 하나씩, 꾹 누르면 크게
  const pics = h('div', { class: 'at-cs-p' }), rest = h('div', { class: 'at-cs-m' });
  const openB = btn('at-k tall', '', () => { o.open = !o.open; o.n = 60; o.top = 0; show(); });
  const root = document.getElementById('atlas-over');
  const cell = (tag) => {
    const b = hold(btn('at-cell', [artImg(tag), h('i', { class: 'at-cs-s' }), h('span', { class: 'at-cap' }, tag)], () => { const m = MARK.get(tag); if (!m) return; setStar(m, m.f ? {} : { f: 1, fa: Date.now() }); last = null; draw(); }, { 'aria-label': `${tag} 즐겨찾기` }),
      () => { o.top = root.scrollTop; openOver('artist', { tag, list: tags, back: o }); });
    cells.set(tag, b);
    return b;
  };
  const show = () => {
    openB.replaceChildren(icon(o.open ? 'up' : 'down', 18), h('span', {}, o.open ? '그림 접기' : '그림 펼쳐서 하나씩 고르기'));
    openB.setAttribute('aria-expanded', Boolean(o.open));
    openB.hidden = !tags.length;
    sheet.classList.toggle('open', Boolean(o.open));
    cells.clear();
    if (!o.open) { pics.replaceChildren(); rest.replaceChildren(); draw(); return; }
    pics.replaceChildren(...tags.slice(0, o.n).map(cell));
    more();
    draw();
  };
  const more = () => {
    const left = tags.length - o.n;
    rest.replaceChildren(left > 0 ? btn('at-k tall', `${num(Math.min(60, left))}명 더 보기 (남은 ${num(left)}명)`, () => { const add = tags.slice(o.n, o.n + 60); o.n += 60; pics.append(...add.map(cell)); more(); draw(); }) : '');
  };
  star.append(h('div', { class: 'at-cs-u' }, line, undo), h('div', { class: 'at-row two' }, onB, offB), openB);
  const sheet = nameSheet('탭 고치기', c.name, (t) => { c.name = t; saveCats(); },
    h('span', { class: 'at-s lb' }, `${i + 1}번째 자리`),
    h('div', { class: 'at-row two' }, btn('at-k', '앞으로', () => move(-1), { disabled: i <= 0 }), btn('at-k', '뒤로', () => move(1), { disabled: i >= CATS.length - 1 })),
    h('p', { class: 'at-d' }, `탭을 지우면 안에 있던 ${num(n)}명은 다시 안 본 작가가 돼요. 즐겨찾기는 그대로예요.`),
    C.confirmBtn('탭 지우기', `${num(n)}명이 든 탭을 지워요. 한 번 더 누르기`, () => {
      CATS = CATS.filter((x) => x !== c); saveCats();
      for (const m of [...MARK.values()]) if (m.c === id) putMark(m.tag, { c: null });
      A.mix.artists = A.mix.artists.filter((a) => a.from !== id);
      A.shuf.from = A.shuf.from.filter((x) => x !== id);
      UI.undo = [];
      if (A.col === id) A.col = 'star';
      save(); closeOver();
    }, 'at-k ghost tall'));
  sheet.children[0].after(star, pics, rest);
  show();
  if (o.top) requestAnimationFrame(() => { root.scrollTop = o.top; });
  return sheet;
}
// 탭째로 즐겨찾기: 탭마다 [켜기]·[끄기], 맨 위는 내 탭 전부. 방금 한 것은 되돌릴 수 있다.
function overCatStar() {
  const list = h('div', { class: 'at-cs' });
  const bar = h('div', { class: 'at-cs-u' });
  let last = null;
  const run = (name, tags, on) => {
    last = starRun(name, tags, on);
    draw();
  };
  const back = () => {
    starBack(last);
    last = null;
    draw();
  };
  const row = (id, name, tags) => {
    const on = starOn(tags);
    return h('div', { class: `at-cs-r${id === A.col ? ' on' : ''}${id ? '' : ' all'}` },
      h('div', { class: 'at-cs-n' }, h('b', {}, name), h('span', { class: 'at-s' }, tags.length ? `${num(tags.length)}명 중 ★ ${num(on)}명` : '작가가 없어요')),
      btn('at-k', '켜기', () => run(name, tags, true), { disabled: on === tags.length, 'aria-label': `${name} 즐겨찾기 켜기` }),
      btn('at-k', '끄기', () => run(name, tags, false), { disabled: !on, 'aria-label': `${name} 즐겨찾기 끄기` }));
  };
  const draw = () => {
    const by = CATS.map((c) => [c.id, c.name, tagsIn(c.id)]);
    list.replaceChildren(...(by.length > 1 ? [row('', '내 탭 전부', by.flatMap((x) => x[2]))] : []), ...by.map((x) => row(...x)));
    bar.replaceChildren(...(last ? [h('span', {}, last.text), btn('at-k sm', '되돌리기', back)] : [h('span', { class: 'at-s' }, `지금 즐겨찾기 ${num(countAll().star)}명`)]));
  };
  draw();
  requestAnimationFrame(() => list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));
  return h('div', { class: 'at-sheet' }, head('탭째로 즐겨찾기'), bar, list,
    h('p', { class: 'at-d' }, '끄기를 누르면 따로 ★를 눌러 둔 작가도 같이 꺼져요. 탭에 든 작가는 그대로 남아요.'));
}
function overFolder({ kind, name }) {
  return nameSheet('폴더 이름', name, (t) => { for (const x of NOTES) if (x.kind === kind && x.folder === name) x.folder = t; for (const [k] of KINDS) if (k === kind && A.mix.slots[k].folder === name) A.mix.slots[k].folder = t; A.folder[kind] = t; saveNotes(); save(); }, h('p', { class: 'at-d' }, '폴더 안의 노트를 모두 지우거나 옮기면 폴더도 사라져요.'));
}
function overMix({ id }) {
  const x = MIXES.find((y) => y.id === id);
  return nameSheet('작가 조합', x.name, (t) => { x.name = t; saveMixes(); }, h('p', { class: 'at-d lat' }, x.artists.map((a) => `${a.name} ${a.w.toFixed(1)}`).join(', ')),
    C.confirmBtn('조합 지우기', '한 번 더 누르기', () => { MIXES = MIXES.filter((y) => y !== x); saveMixes(); closeOver(); }, 'at-k ghost tall'));
}
function overArtist(o) {
  const { tag, list } = o;
  const m = MARK.get(tag) || {};
  const gs = galsOf(tag);
  const g = gs.find(([b]) => b === o.gal) || galFor(tag, 1);
  const i = list ? list.indexOf(tag) : -1;
  const mine = D.filter((x) => x.status === 'done' && x.recipe.artists.some((a) => a.name === tag)).slice(0, 12);
  const step = (d) => { const t = list?.[i + d]; if (t) openOver('artist', { tag: t, list, gal: o.gal }); };
  let x0 = 0;
  const img = h('img', { alt: `${tag} 예시 그림`, referrerpolicy: 'no-referrer', src: g ? srcOf(tag, g[0]) : '' });
  return h('div', { class: 'at-sheet wide' },
    head(h('span', { class: 'lat' }, tag), btn('at-sq', icon(m.f ? 'star-on' : 'star', 28), () => { toggleStar(tag); renderOver(); }, { 'aria-label': '즐겨찾기' })),
    h('div', { class: 'at-ov-pic', onpointerdown: (e) => { x0 = e.clientX; }, onpointerup: (e) => { const dx = e.clientX - x0; if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1); } }, g ? img : h('div', { class: 'at-msg' }, h('b', {}, '예시 그림이 없어요'))),
    gs.length > 1 ? h('div', { class: 'at-row three' }, gs.map(([b, , t]) => btn(`at-k${g[0] === b ? ' on' : ''}`, t, () => { o.gal = b; renderOver(); }))) : null,
    h('div', { class: 'at-row three' },
      btn('at-k go', '조합에 넣기', () => { addArtists([tag]); C.toast('조합에 넣었어요', 'ok'); C.renderBar(); }),
      btn('at-k sys', '한 장 뽑기', () => drawOne(tag)),
      btn('at-k', '태그 복사', () => C.copy(`artist:${tag}`, '작가 태그'))),
    h('span', { class: 'at-s lb' }, `지금 탭: ${m.c ? catName(m.c) : m.s ? '넘김' : '없음'} · 단부루 ${info(tag)[2] ? `${num(info(tag)[2])}장` : '200장 미만'}`),
    h('div', { class: 'at-chips' }, [...FIXED.map(([id, name]) => ({ id, name })), ...CATS].map((c) => btn(`at-chip${m.c === c.id ? ' on' : ''}`, c.name, () => { putMark(tag, { c: m.c === c.id ? null : c.id, s: null }); renderOver(); }))),
    h('input', { type: 'text', class: 'at-in sm', placeholder: '한 줄 메모', value: m.memo || '', onchange: (e) => putMark(tag, { memo: e.target.value.trim() }) }),
    mine.length ? [h('span', { class: 'at-s lb' }, '이 작가로 뽑은 그림'), h('div', { class: 'at-grid inl' }, mine.map((s) => btn('at-cell', h('span', { class: 'at-th' }, thumbImg(s)), () => openOver('shot', { id: s.id }))))] : null);
}
function overNote({ x, fresh }) {
  const f = { ...x };
  const area = (k, label, ph, rows) => h('label', { class: 'at-f' }, h('span', { class: 'at-s' }, label), h('textarea', { rows, class: k === 'desc' ? '' : 'lat', placeholder: ph, autocapitalize: 'off', spellcheck: 'false', value: f[k] || '', oninput: (e) => { f[k] = e.target.value; } }));
  const line = (k, label, ph) => h('label', { class: 'at-f' }, h('span', { class: 'at-s' }, label), h('input', { type: 'text', class: 'at-in sm', placeholder: ph, value: f[k] || '', oninput: (e) => { f[k] = e.target.value; } }));
  const folderIn = line('folder', '폴더', '예: 중세 판타지');
  const done = () => {
    if (!String(f.name).trim() && !String(f.pos).trim()) { closeOver(); return; }
    f.name = f.name.trim() || f.pos.slice(0, 20); f.folder = f.folder.trim(); f.updated = Date.now();
    if (fresh) { NOTES.unshift(f); UI.open = f.id; } else Object.assign(noteById(x.id) || {}, f);
    saveNotes(); C.toast('노트를 저장했어요', 'ok'); closeOver();
  };
  return h('div', { class: 'at-sheet' }, head(`${KIND[x.kind]} ${fresh ? '새 노트' : '노트 고치기'}`, btn('at-k go sm', '저장', done)),
    line('name', '제목', '예: 반실사'), folderIn,
    h('div', { class: 'at-chips' }, foldersOf(x.kind).map((n) => btn('at-chip', n, () => { f.folder = n; folderIn.querySelector('input').value = n; }))),
    area('pos', '넣을 것 (프롬프트)', '태그나 영어 문장', 6), area('neg', '뺄 것 (네거티브)', '', 3), area('desc', '메모', '잘 나온 설정, 주의할 점', 2), line('url', '출처 주소', 'https://'));
}
function overCommon() {
  const c = A.common;
  const area = (k, label, rows, hint) => h('label', { class: 'at-f' }, h('span', { class: 'at-s' }, label), h('textarea', { rows, class: 'lat', autocapitalize: 'off', spellcheck: 'false', value: c[k], oninput: (e) => { c[k] = e.target.value; save(); } }), hint ? h('span', { class: 'at-s' }, hint) : null);
  const sel = (k, label, opts) => h('label', { class: 'at-f' }, h('span', { class: 'at-s' }, label), h('select', { onchange: (e) => { c[k] = e.target.value; save(); renderOver(); } }, opts.map(([v, t]) => h('option', { value: v, selected: c[k] === v }, t))));
  const n = (k, label, step, lo, hi) => h('label', { class: 'at-f' }, h('span', { class: 'at-s' }, label), h('input', { type: 'number', inputmode: 'decimal', step, value: c[k], onchange: (e) => { const v = Number(e.target.value); c[k] = Number.isFinite(v) && e.target.value !== '' ? Math.min(hi, Math.max(lo, v)) : DEF_COMMON[k]; e.target.value = c[k]; save(); } }));
  const e = sceneEffective(params());
  return h('div', { class: 'at-sheet' }, head('공통 프롬프트와 설정'),
    h('p', { class: 'at-d' }, '도감에서 뽑는 모든 그림에 붙어요. 상황 뽑기와는 따로예요.'),
    area('base', '공통 프롬프트', 2, '작가와 퀄리티 뒤에 붙어요'), area('char', '캐릭터 외형', 3, '캐릭터 칸 맨 앞에 붙어요'), area('neg', '공통 네거티브', 4, '반실사·실사 노트를 쓸 땐 realistic, 3d를 넣지 마세요'), area('charNeg', '캐릭터 네거티브', 2),
    h('div', { class: 'at-two' }, sel('model', '모델', SCENE_MODELS), sel('size', '크기', SCENE_SIZES.map(([id, t, w, hh]) => [id, `${t} ${w}×${hh}`]))),
    c.model === 'nai-diffusion-5-full' ? sel('effort', '세기', [['high', 'High'], ['medium', 'Medium (사용량이 적고 네거티브는 못 써요)']]) : null,
    h('div', { class: 'at-two' }, n('steps', '스텝', 1, 1, 50), n('scale', '가이던스 (CFG)', 0.1, 0, 10), n('rescale', '리스케일', 0.05, 0, 1), sel('sampler', '샘플러', SCENE_SAMPLERS), n('wmin', '무작위 가중치 최소', 0.1, 0.1, 3), n('wmax', '무작위 가중치 최대', 0.1, 0.1, 3)),
    h('label', { class: 'at-f' }, h('span', { class: 'at-s' }, '시드 (비우면 매번 다르게)'), h('input', { type: 'text', inputmode: 'numeric', class: 'at-in sm', value: c.seed, oninput: (ev) => { c.seed = ev.target.value.replace(/\D/g, ''); ev.target.value = c.seed; save(); } })),
    h('p', { class: 'at-d' }, isFreeForOpus(e) ? `${e.width}×${e.height}, ${e.steps}스텝이라 Opus 무료 범위예요.` : `${e.width}×${e.height}, ${e.steps}스텝은 Anlas가 들어요.`),
    h('span', { class: 'at-s lb' }, '분류·노트 백업'),
    h('div', { class: 'at-row two' }, btn('at-k', '파일로 내보내기', backup), h('label', { class: 'at-k' }, '파일에서 가져오기', h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (ev) => restore(ev.target.files?.[0]) }))),
    h('p', { class: 'at-d' }, '앱을 지우면 분류와 노트도 사라져요. 가끔 내보내 두세요.'));
}
function backup() {
  const data = { app: 'nai-supporter', type: 'atlas', version: 1, exported: Date.now(), cats: CATS, marks: [...MARK.values()], notes: NOTES, mixes: MIXES, common: A.common };
  C.saveFile(`작가도감_${C.stamp()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
}
// 가져오기는 합치기: 같은 작가·노트는 더 최근 것을 남긴다. 탭은 이름이 같으면 하나로 합친다.
async function restore(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (j?.type !== 'atlas') throw new Error('작가 도감 백업 파일이 아니에요');
    const map = { lack: 'lack', hate: 'hate' };
    for (const c of j.cats || []) { let mineC = CATS.find((x) => x.id === c.id || x.name === c.name); if (!mineC) { mineC = { id: String(c.id), name: String(c.name) }; CATS.push(mineC); } map[c.id] = mineC.id; }
    let n = 0;
    for (const m of j.marks || []) { if (!m?.tag || (MARK.get(m.tag)?.at || 0) >= (m.at || 0)) continue; const x = { ...m }; if (x.c) x.c = map[x.c]; if (!x.c) delete x.c; MARK.set(x.tag, x); await store.markPut(x); n++; }
    let k = 0;
    for (const x of j.notes || []) { if (!x?.id || !KIND[x.kind]) continue; const cur = noteById(x.id); if (!cur) { NOTES.push(x); k++; } else if ((x.updated || 0) > (cur.updated || 0)) { Object.assign(cur, x); k++; } }
    for (const x of j.mixes || []) if (x?.id && Array.isArray(x.artists) && !MIXES.some((y) => y.id === x.id)) MIXES.push(x);
    await saveCats(); saveNotes(); await saveMixes();
    C.toast(`가져왔어요: 작가 ${num(n)}명, 노트 ${num(k)}개`, 'ok');
    closeOver();
  } catch (e) { C.toast(`가져오지 못했어요: ${e?.message || e}`, 'bad'); }
}
function overShot({ id }) {
  const list = D.filter((g) => g.status === 'done');
  const i = list.findIndex((g) => g.id === id);
  const g = list[i];
  if (!g) { setTimeout(closeOver); return h('div'); }
  const step = (d) => { const n = list[i + d]; if (n) { UI.shot = n.id; openOver('shot', { id: n.id, back: UI.over?.back }); } };
  const img = h('img', { class: 'at-big', alt: '뽑은 그림', draggable: 'false' });
  blobUrl(g.imgId).then((u) => { if (u) img.src = u; });
  // 두 손가락으로 확대, 원래 크기에서 옆으로 밀면 앞뒤 그림
  const stage = h('div', { class: 'at-stage ok at-ov-pic', style: `aspect-ratio:${g.width}/${g.height}` }, img);
  touchPic(stage, img, { key: 'shot', tap: () => {}, next: () => step(1), prev: () => step(-1) });
  const r = g.recipe;
  const file = `도감_${C.stamp(g.created)}_${g.no + 1}_${g.seed}.png`;
  const withBlob = async (fn) => { const b = await store.imageGet(g.imgId); return b ? fn(file, b) : null; };
  const saveBtn = btn('at-k go sm', '갤러리에 저장', async () => { const at = await withBlob(C.saveBlob); if (at) { saveBtn.textContent = '저장됨'; saveBtn.classList.add('done'); } });
  const loadMix = () => {
    A.mix.artists = JSON.parse(JSON.stringify(r.artists)); A.mix.mode = r.mode; A.mix.randW = false;
    for (const [k] of KINDS) { const ids = (r.notes[k] || []).map((x) => x.id).filter(noteById); A.mix.slots[k] = { ...A.mix.slots[k], mode: 'pick', ids }; }
    UI.over = null; renderOver(); go('mix'); C.toast('이 그림의 조합을 불러왔어요', 'ok');
  };
  return h('div', { class: 'at-sheet wide' }, head(`${i + 1} / ${list.length}`, btn('at-k sm', '공유', () => withBlob(C.shareBlob)), saveBtn),
    stage,
    h('div', { class: 'at-rk' }, RANKS.map(([v, name]) => btn(`at-k${g.rank === v ? ' on' : ''}`, name, () => { const y = document.getElementById('atlas-over').scrollTop; setRank(g, g.rank === v ? 0 : v); renderOver(); document.getElementById('atlas-over').scrollTop = y; }, { 'aria-pressed': g.rank === v }))),
    h('div', { class: 'at-row two' }, btn('at-k sys', '이 조합 다시', () => again(g)), btn('at-k sys', '조합 불러오기', loadMix)),
    r.artists.length ? h('div', { class: 'at-row two' }, btn('at-k', '퀄리티 비교', () => openLab(g)), C.confirmBtn('작가 셔플로', '셔플 작가를 바꿔요', () => { UI.over = null; renderOver(); C.toShuffle(JSON.parse(JSON.stringify(r.artists))); }, 'at-k')) : null,
    h('div', { class: 'at-row two' }, btn('at-k', '퀄리티 킵', () => keepQ(g), { disabled: !r.notes.q?.length }),
      btn('at-k', '작가 조합 저장', () => { const x = { id: uid('m'), name: r.artists.slice(0, 2).map((a) => a.name).join(' + ') + (r.artists.length > 2 ? ` 외 ${r.artists.length - 2}` : ''), artists: JSON.parse(JSON.stringify(r.artists)) }; MIXES.unshift(x); saveMixes(); C.toast('작가 조합을 저장했어요. 조합의 + 에서 불러와요', 'ok'); }, { disabled: !r.artists.length })),
    h('dl', { class: 'at-dl' }, r.artists.length ? [h('dt', {}, '작가'), h('dd', { class: 'lat' }, artText(r))] : null, KINDS.filter(([k]) => r.notes[k]?.length).map(([k, label]) => [h('dt', {}, label), h('dd', {}, r.notes[k].map((x) => x.name).join(', '))]), h('dt', {}, '시드'), h('dd', {}, String(g.seed))),
    h('div', { class: 'at-row three' }, btn('at-k', '프롬프트 복사', () => C.copy(g.params.prompt, '프롬프트')), btn('at-k', '캐릭터 복사', () => C.copy(g.params.chars[0]?.prompt || '', '캐릭터 프롬프트'), { disabled: !g.params.chars[0] }), btn('at-k', '네거티브 복사', () => C.copy(g.params.negative, '네거티브'))),
    h('div', { class: `at-row ${r.artists.length ? 'three' : 'two'}` }, r.artists.length ? btn('at-k', '작가 복사', () => C.copy(artistLine(r.artists.map((x) => x.name), r.artists.map((x) => x.w)), '작가 조합')) : null, btn('at-k', '시드 복사', () => C.copy(String(g.seed), '시드')), C.confirmBtn('그림 지우기', '한 번 더 누르기', () => { const n = list[i + 1] || list[i - 1]; deleteShot(g); if (n) openOver('shot', { id: n.id, back: UI.over?.back }); else closeOver(); }, 'at-k ghost')));
}

export function atlasBack() {
  if (UI.over) { closeOver(); return true; }
  if (A.view === 'shuf' && A.shuf.pane === 'rank' && UI.rankDir !== null) { UI.rankDir = null; drawShuf(); return true; }
  if (A.view === 'shuf' && UI.dir) { UI.dir = null; drawShuf(); return true; }
  if (A.view === 'look') {
    if (UI.lookAdd) { UI.lookAdd = false; drawLook(); return true; }
    if (UI.lookMake) { UI.lookMake = false; drawLook(); return true; }
    if (UI.lookSel) { UI.lookSel = null; drawLook(); return true; }
    if (UI.lookEdit && A.look.text) { UI.lookEdit = false; drawLook(); return true; }
  }
  if (UI.make) { UI.make = false; C.renderView(); return true; }
  if (UI.sel) { UI.sel = null; C.renderView(); return true; }
  if (UI.open) { UI.open = null; C.renderView(); return true; }
  if (A.view !== 'sort') { go('sort'); return true; }
  return false;
}
