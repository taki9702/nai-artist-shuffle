// 업스케일·도구 모드: 상황 뽑기 그림이나 갤러리 그림을 원본으로 골라 NAI 도구(업스케일·Enhance·Director…)를 돌리고,
// 한 원본에서 나온 결과를 한 줄로 세워 비교한다. 그림 위에 손가락이 닿아 있는 동안은 '이전'(그 결과를 만든 그림), 떼면 '바꾼 것'.
// 도구 창·인페인트 칠하기는 상황 뽑기의 것을 빌려 쓴다(openTools(g, host)). 결과는 이 모드에만 남는다(저장소 ugens, 키 u…).
// 원본은 고를 때 그림을 복사해 둔다: 상황 뽑기에서 지워도 이 줄은 그대로다.
import * as store from './store.js';
import { openTools, enqueueToolNative, sceneRecords, galleryMeta, sceneImageSize, toolBusy } from './scene.js';

let C = null;
const h = (...a) => C.h(...a);
export const isUpKey = (k) => /^u\d+_\d+$/.test(String(k || ''));
let L = [];            // 원본과 결과 전부 (저장소 순서: 만든 시각)
let loaded = false;
const S = { src: null, sel: null, picker: false, pickLimit: 60, hold: false };
const ZOOM = {};        // 원본마다 확대 배율·위치 (결과를 바꿔 봐도 같은 자리)
const urls = new Map();
const LQ = { items: [], busy: false };

export function initUp(ctx) { C = ctx; }
export async function loadUp() {
  L = await store.ugenList();
  if (!C.native) for (const g of L) if (g.status === 'wait' || g.status === 'run') { g.status = 'stop'; g.error = '앱을 다시 켜서 멈췄어요'; store.ugenPut(g).catch(() => {}); }
  const ui = await store.kvGet('up').catch(() => null);
  if (ui && L.some((x) => x.id === ui.src)) { S.src = ui.src; S.sel = L.some((x) => x.id === ui.sel) ? ui.sel : ui.src; }
  loaded = true;
}
const saveUi = () => store.kvSet('up', { src: S.src, sel: S.sel }).catch(() => {});

// ---------------------------------------------------------------- 기록
const sources = () => L.filter((x) => x.kind === 'src');
const outsOf = (src) => L.filter((x) => x.kind === 'out' && x.src === src).sort((a, b) => a.created - b.created || (a.no || 0) - (b.no || 0));
const rowOf = (src) => { const s = L.find((x) => x.id === src); return s ? [s, ...outsOf(src)] : []; };
const lastAt = (src) => Math.max(...rowOf(src).map((x) => x.created || 0));
const byId = (id) => L.find((x) => x.id === id);
const isDone = (g) => g && g.status === 'done' && g.imgId;
const parentOf = (g) => (g?.kind === 'out' ? byId(g.from) || byId(g.src) : null);
const labelOf = (g) => (g.kind === 'src' ? '원본' : g.toolLabel || g.tool || '결과');
const put = (g) => store.ugenPut(g).catch(() => {});

async function urlFor(id) {
  if (!id) return null;
  if (urls.has(id)) return urls.get(id);
  const b = await store.imageGet(id).catch(() => null);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urls.set(id, u);
  return u;
}
const thumbUrl = async (g) => (await urlFor(`ut_${g.id}`)) || urlFor(g.imgId);
// 줄에 쓰는 작은 그림 (큰 업스케일 그림을 여러 장 풀지 않게)
async function makeThumb(id, blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const t = await new Promise((r) => c.toBlob(r, 'image/webp', 0.85));
    if (t) await store.imagePut(`ut_${id}`, t);
  } catch { /* 없으면 큰 그림을 쓴다 */ }
}

// ---------------------------------------------------------------- 원본 고르기
async function addSource(blob, meta) {
  const ts = Date.now();
  const id = `us${ts}${Math.floor(Math.random() * 1000)}`;
  const [w, hh] = await sceneImageSize(blob).catch(() => [meta.width || 832, meta.height || 1216]);
  await store.imagePut(id, blob);
  await makeThumb(id, blob);
  const g = { id, kind: 'src', created: ts, status: 'done', imgId: id, width: w, height: hh, seed: meta.seed || 0, params: meta.params || {}, origin: meta.origin, fromId: meta.fromId || '', name: meta.name || '' };
  L.push(g);
  await put(g);
  return g;
}
async function pickRecord(r) {
  // 같은 그림을 또 고르면 있던 줄을 연다 (그림 하나 = 한 줄)
  const had = sources().find((x) => x.origin === 'scene' && x.fromId === r.id);
  if (had) { openRow(had.id); return; }
  const blob = await store.imageGet(r.imgId).catch(() => null);
  if (!blob) { C.toast('그림을 찾지 못했어요', 'bad'); return; }
  const g = await addSource(blob, { params: r.params, seed: r.seed, width: r.width, height: r.height, origin: 'scene', fromId: r.id });
  S.picker = false;
  openRow(g.id);
}
async function pickGallery(files, input) {
  const list = [...(files || [])].filter((f) => String(f.type || '').startsWith('image/'));
  if (input) input.value = '';
  if (!list.length) return;
  let last = null;
  for (const f of list) {
    let blob = f;
    // PNG가 아니면 한 번 PNG로 바꿔 둔다 (도구에 PNG로 보낸다)
    if (f.type !== 'image/png') {
      try {
        const bmp = await createImageBitmap(f);
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        bmp.close?.();
        blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      } catch { C.toast(`${f.name}을(를) 읽지 못했어요`, 'bad'); continue; }
    }
    const meta = await galleryMeta(f);
    last = await addSource(blob, { ...meta, origin: 'gallery', name: f.name });
  }
  if (!last) return;
  if (list.length === 1) openRow(last.id);
  else { C.toast(`${list.length}장을 원본으로 넣었어요`, 'ok'); C.renderView(); }
}
function openRow(src, sel = null) {
  S.src = src;
  const row = rowOf(src);
  S.sel = sel || row[row.length - 1]?.id || src;
  S.picker = false;
  saveUi();
  C.renderView();
}

// ---------------------------------------------------------------- 도구 실행 (상황 뽑기 도구 창을 빌림)
function host(srcId) {
  return {
    newId: (ts, i) => `u${ts}_${i}`,
    add: async (recs) => {
      for (const r of recs) {
        Object.assign(r, { kind: 'out', src: srcId, from: r.source || srcId });
        if (r.status === 'done' && r.imgId) { const b = await store.imageGet(r.imgId).catch(() => null); if (b) await makeThumb(r.id, b); }
        L.push(r);
        await put(r);
      }
      if (S.src === srcId) S.sel = recs[recs.length - 1].id;
      saveUi();
      C.renderView();
    },
    local: (recs, specs) => { recs.forEach((r, i) => { r._spec = specs[i]; LQ.items.push(r); }); if (!LQ.busy) runLocal(); },
    fail: (recs, e) => { for (const r of recs) { r.status = 'stop'; r.error = String(e?.message || e); put(r); } C.renderView(); },
  };
}
// 브라우저 미리보기: 가짜 결과 (실제 요청은 폰에서만)
async function runLocal() {
  LQ.busy = true;
  while (LQ.items.length) {
    const g = LQ.items.shift();
    if (!L.includes(g) || g.status !== 'wait') continue;
    g.status = 'run';
    refreshStrip();
    try {
      if (!globalThis.__mock) throw new Error('도구는 폰 앱에서만 실행돼요');
      const sp = g._spec;
      const c = document.createElement('canvas');
      c.width = Math.max(64, Math.round(sp.size[0] / 4)); c.height = Math.max(64, Math.round(sp.size[1] / 4));
      const x = c.getContext('2d');
      const src = await store.imageGet(byId(g.from)?.imgId);
      if (src) { const b = await createImageBitmap(src); x.drawImage(b, 0, 0, c.width, c.height); b.close?.(); }
      x.fillStyle = '#ff5c8a'; x.fillRect(0, 0, c.width, 22);
      x.fillStyle = '#fff'; x.font = 'bold 14px sans-serif'; x.fillText(g.toolLabel || g.tool, 6, 16);
      await new Promise((r) => setTimeout(r, 400));
      const png = await new Promise((r) => c.toBlob(r, 'image/png'));
      await store.imagePut(g.id, png);
      await makeThumb(g.id, png);
      Object.assign(g, { imgId: g.id, status: 'done', error: '' });
    } catch (e) { g.status = 'fail'; g.error = e?.message || String(e); }
    delete g._spec;
    await put(g);
    refreshStrip();
  }
  LQ.busy = false;
}

// 폰의 생성 서비스가 끝낸 결과 (app.js syncNative가 넘겨준다)
export async function upTake(r) {
  if (!isUpKey(r.key)) return false;
  if (!loaded) return false;  // 아직 못 읽었으면 받지 않고 남겨 둔다 (다음에 다시 온다)
  const g = byId(r.key);
  if (!g) {  // 지운 결과: 받은 파일만 치운다
    for (let k = 1; k < (Number(r.count) || 1); k++) C.Filesystem.deleteFile({ path: `gen/img/${r.key}_${k}.png`, directory: 'DATA' }).catch(() => {});
    return true;
  }
  if (r.status === 'done') {
    try {
      const f = await C.Filesystem.readFile({ path: `gen/img/${r.key}.png`, directory: 'DATA' });
      const blob = new Blob([C.fromBase64(f.data)], { type: 'image/png' });
      await store.imagePut(g.id, blob);
      const [w, hh] = await sceneImageSize(blob).catch(() => [g.width, g.height]);
      Object.assign(g, { imgId: g.id, status: 'done', error: '', width: w, height: hh });
      await makeThumb(g.id, blob);
      // 배경 제거처럼 여러 장이 오면 같은 줄에 붙인다
      for (let k = 1; k < (Number(r.count) || 1); k++) {
        const path = `gen/img/${r.key}_${k}.png`;
        try {
          const fk = await C.Filesystem.readFile({ path, directory: 'DATA' });
          const bk = new Blob([C.fromBase64(fk.data)], { type: 'image/png' });
          const id = `${g.id}x${k}`;
          await store.imagePut(id, bk);
          await makeThumb(id, bk);
          const [w2, h2] = await sceneImageSize(bk).catch(() => [g.width, g.height]);
          const extra = { ...g, id, no: (g.no || 0) + k / 10, imgId: id, width: w2, height: h2 };
          L.push(extra);
          await put(extra);
          C.Filesystem.deleteFile({ path, directory: 'DATA' }).catch(() => {});
        } catch { /* 없으면 넘어간다 */ }
      }
    } catch (e) { g.status = 'fail'; g.error = `그림 파일을 읽지 못했어요: ${e?.message || e}`; }
  } else {
    g.status = r.status === 'fail' ? 'fail' : 'stop';
    g.error = r.error || '';
  }
  await put(g);
  refreshStrip();
  return true;
}
// 대기열 상태 (상황 뽑기 syncStatus와 같은 방식, u… 키만)
let qKeys = [], qCur = null;
export function upSync({ current, queueKeys, busy, pending }) {
  const keys = (queueKeys || []).filter(isUpKey);
  const changed = keys.join() !== qKeys.join() || current !== qCur;
  qKeys = keys; qCur = current;
  const queued = new Set(keys);
  let any = false;
  for (const g of L) {
    if (g.status !== 'wait' && g.status !== 'run') continue;
    let next = g.status;
    if (g.id === current) next = 'run';
    else if (queued.has(g.id)) next = 'wait';
    else if (!busy && !pending) next = 'stop';
    if (next !== g.status) { g.status = next; if (next === 'stop') { g.error = g.error || '대기열에서 빠졌어요'; put(g); } any = true; }
  }
  if ((any || changed) && C.app() === 'up') refreshStrip();
}

// ---------------------------------------------------------------- 지우기
async function removeItem(g) {
  const gone = g.kind === 'src' ? rowOf(g.id) : [g, ...L.filter((x) => x.id.startsWith(`${g.id}x`))];
  const wait = gone.filter((x) => (x.status === 'wait' || x.status === 'run') && isUpKey(x.id)).map((x) => x.id);
  if (wait.length && C.native) await C.Gen.genRemove({ keys: wait }).catch(() => {});
  const ids = new Set(gone.map((x) => x.id));
  // 지운 결과로 만든 결과는 그 위 그림을 '이전'으로 본다
  if (g.kind === 'out') for (const x of L) if (x.from === g.id) { x.from = g.from; put(x); }
  L = L.filter((x) => !ids.has(x.id));
  for (const x of gone) {
    await store.ugenDelete(x.id).catch(() => {});
    for (const k of [x.imgId, `ut_${x.id}`]) if (k) { await store.imageDelete(k).catch(() => {}); const u = urls.get(k); if (u) URL.revokeObjectURL(u); urls.delete(k); }
  }
  if (g.kind === 'src') { S.src = null; S.sel = null; } else if (ids.has(S.sel)) S.sel = g.from && byId(g.from) ? g.from : S.src;
  saveUi();
  C.renderView();
}

// ---------------------------------------------------------------- 화면
export function viewUp() {
  if (S.picker) return pickerView();
  if (S.src && byId(S.src)) return compareView();
  S.src = null;
  return homeView();
}
export function upBack() {
  if (S.picker) { S.picker = false; C.renderView(); return true; }
  if (S.src) { S.src = null; S.sel = null; saveUi(); C.renderView(); return true; }
  return false;
}
const fmt = (g) => `${g.width}×${g.height}`;

function pickButtons() {
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => pickGallery(e.target.files, e.target) });
  return h('div', { class: 'up-pick' },
    h('button', { type: 'button', class: 'btn', onclick: () => { S.picker = true; S.pickLimit = 60; C.renderView(); } }, '기록에서 고르기'),
    h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, '갤러리에서 고르기'), file);
}

function thumbCell(g, { sel, parent, onclick, size }) {
  const st = g.status;
  const cls = `up-cell${sel ? ' on' : ''}${parent ? ' par' : ''}${st !== 'done' ? ' wait' : ''}`;
  const ar = g.width && g.height ? `${g.width}/${g.height}` : '2/3';
  const el = h('button', { type: 'button', class: cls, style: `aspect-ratio:${ar}`, 'data-id': g.id, onclick, 'aria-label': `${labelOf(g)} ${fmt(g)}` });
  if (isDone(g)) {
    const img = h('img', { alt: '', draggable: 'false', decoding: 'async' });
    thumbUrl(g).then((u) => { if (u) img.src = u; });
    el.append(img);
  } else el.append(h('span', { class: 'up-st' }, st === 'run' ? '생성 중' : st === 'wait' ? '대기' : '실패'));
  if (size !== 'mini') el.append(h('span', { class: 'up-cap' }, labelOf(g)));
  return el;
}

function homeView() {
  const list = sources().sort((a, b) => lastAt(b.id) - lastAt(a.id));
  return h('div', { class: 'up' },
    pickButtons(),
    list.length ? null : h('p', { class: 'muted up-empty' }, '상황 뽑기에서 뽑은 그림이나 갤러리 그림을 원본으로 골라 주세요. 업스케일·Enhance 같은 도구 결과가 원본 옆에 한 줄로 쌓여요.'),
    ...list.map((s) => {
      const row = rowOf(s.id);
      const outs = row.length - 1;
      return h('section', { class: 'up-row' },
        h('div', { class: 'up-meta' }, h('span', {}, s.origin === 'gallery' ? '갤러리' : '상황 뽑기'), h('span', { class: 'up-num' }, `${fmt(s)} · 결과 ${outs}`)),
        h('div', { class: 'up-strip' }, row.map((g) => thumbCell(g, { onclick: () => openRow(s.id, g.id) }))));
    }));
}

function pickerView() {
  const recs = sceneRecords();
  const grid = h('div', { class: 'up-grid' });
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); e.target._load?.(); }
  }, { rootMargin: '200px' }) : null;
  for (const r of recs.slice(0, S.pickLimit)) {
    const img = h('img', { alt: '', draggable: 'false' });
    const cell = h('button', { type: 'button', class: 'up-gcell', style: `aspect-ratio:${r.width}/${r.height}`, onclick: () => pickRecord(r), 'aria-label': `${r.toolLabel || '그림'} ${r.width}×${r.height}` }, img);
    // 큰 그림을 그대로 풀지 않고 작게 줄여서 보여 준다 (고르는 동안만)
    cell._load = async () => {
      try {
        const b = await store.imageGet(r.imgId);
        if (!b) return;
        const bmp = await createImageBitmap(b, { resizeWidth: 220, resizeQuality: 'medium' });
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0); bmp.close?.();
        const t = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
        if (t && cell.isConnected) img.src = URL.createObjectURL(t);
      } catch { /* 없음 */ }
    };
    if (io) io.observe(cell); else cell._load();
    grid.append(cell);
  }
  return h('div', { class: 'up' },
    h('div', { class: 'up-bar' }, h('button', { type: 'button', class: 'btn small ghost', onclick: upBack }, '‹ 뒤로'), h('b', {}, '상황 뽑기 기록에서 고르기')),
    recs.length ? grid : h('p', { class: 'muted up-empty' }, '상황 뽑기에 뽑은 그림이 아직 없어요.'),
    recs.length > S.pickLimit ? h('button', { type: 'button', class: 'btn wide ghost', onclick: () => { S.pickLimit += 60; C.renderView(); } }, `더 보기 (${recs.length - S.pickLimit}장 남음)`) : null);
}

// ---------------------------------------------------------------- 비교 화면
let stageRef = null;
function compareView() {
  const row = rowOf(S.src);
  let g = byId(S.sel);
  if (!g || g.src !== S.src && g.id !== S.src) { g = row[row.length - 1]; S.sel = g.id; }
  const before = parentOf(g);
  const tag = h('span', { class: 'up-tag' });
  const frame = h('div', { class: `up-frame${g.tool === 'bg-removal' ? ' clear' : ''}${g.tool === 'pixel-snap' ? ' px' : ''}` });
  const stage = h('div', { class: 'up-stage' }, frame, tag);
  const strip = h('div', { class: 'up-strip big' });
  const fill = (row2) => {
    strip.replaceChildren(...row2.map((x) => thumbCell(x, { sel: x.id === S.sel, size: 'mini', onclick: () => { S.sel = x.id; saveUi(); C.renderView(); } })));
    requestAnimationFrame(() => strip.querySelector('.up-cell.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
  };
  fill(row);
  const done = isDone(g);
  const can = done && isDone(before);
  const setTag = (old) => {
    tag.classList.toggle('old', old);
    const x = old ? before : g;
    tag.textContent = old ? `이전 · ${labelOf(before)} · ${fmt(before)}` : `${labelOf(x)} · ${fmt(x)}${x.status !== 'done' ? ` · ${x.status === 'fail' || x.status === 'stop' ? '실패' : '만드는 중'}` : ''}`;
    strip.querySelectorAll('.up-cell.par').forEach((e) => e.classList.remove('par'));
    if (old) strip.querySelector(`.up-cell[data-id="${before.id}"]`)?.classList.add('par');
  };
  setTag(false);
  if (done) {
    const after = h('img', { class: 'up-after', alt: '바꾼 그림', draggable: 'false' });
    frame.append(after);
    let oldImg = null;
    if (can) {
      oldImg = h('img', { class: 'up-before', alt: '이전 그림', draggable: 'false', hidden: true });
      // 크기 비율이 거의 같으면 꽉 채워 겹친다 (2배 업스케일·64 단위 반올림), 많이 다르면 비율을 지킨다
      const ra = g.width / g.height, rb = before.width / before.height;
      if (Math.abs(ra - rb) / ra > 0.02) oldImg.classList.add('fit');
      frame.prepend(oldImg);
    }
    Promise.all([urlFor(g.imgId), can ? urlFor(before.imgId) : null]).then(async ([ua, ub]) => {
      if (ua) after.src = ua;
      if (ub) oldImg.src = ub;
      await Promise.all([after.decode?.().catch(() => {}), oldImg?.decode?.().catch(() => {})]);
      frame.dataset.ready = '1';
    });
    stageRef = { g, frame };
    stageRef.restore = gestures(stage, frame, g, can ? (on) => { if (!frame.dataset.ready) return; oldImg.hidden = !on; after.style.visibility = on ? 'hidden' : ''; setTag(on); } : null);
  } else {
    frame.append(h('p', { class: 'up-note' }, g.status === 'fail' || g.status === 'stop' ? `실패했어요${g.error ? `: ${g.error}` : ''}` : g.status === 'run' ? '만드는 중이에요…' : '대기 중이에요…'));
  }
  if (!done) stageRef = { g, frame };
  requestAnimationFrame(() => {
    const m = document.getElementById('main');
    if (m) document.documentElement.style.setProperty('--up-top', `${Math.round(m.getBoundingClientRect().top + window.scrollY)}px`);
    fitFrame();
  });
  const del = C.confirmBtn('지우기', g.kind === 'src' ? `원본과 결과 ${row.length - 1}장 지울까요?` : '한 번 더', () => removeItem(g), 'btn');
  const view = h('div', { class: 'up up-cmp' },
    h('div', { class: 'up-bar' }, h('button', { type: 'button', class: 'btn small ghost', onclick: upBack }, '‹ 목록'), h('span', { class: 'up-num' }, `${row.indexOf(g) + 1} / ${row.length}`), h('span', { class: 'grow' }), h('span', { class: 'muted small up-hint' }, can ? '누르고 있으면 이전' : '')),
    stage, strip,
    h('div', { class: 'up-act' },
      h('button', { type: 'button', class: 'btn primary', disabled: !done, onclick: () => openTools(g, host(S.src)) }, '도구'),
      h('button', { type: 'button', class: 'btn', disabled: !done, onclick: () => withBlob(g, C.saveBlob) }, '저장'),
      h('button', { type: 'button', class: 'btn', disabled: !done, onclick: () => withBlob(g, C.shareBlob) }, '공유'),
      del));
  return view;
}
async function withBlob(g, fn) {
  const b = await store.imageGet(g.imgId).catch(() => null);
  if (!b) { C.toast('그림을 찾지 못했어요', 'bad'); return; }
  fn(`NAI_${C.stamp()}_${g.kind === 'src' ? 'original' : g.tool}_${g.seed || 0}.png`, b);
}
function refreshStrip() { if (C.app() === 'up' && !S.picker && !S.hold && !toolBusy()) C.renderView(); }

// 무대 크기에 맞춰 그림 틀(바꾼 그림 비율)을 가운데에 놓는다
function fitFrame() {
  const r = stageRef;
  if (!r || !r.frame.isConnected) return;
  const st = r.frame.parentElement, W = st.clientWidth, H = st.clientHeight;
  const ar = (r.g.width || 2) / (r.g.height || 3);
  let w = W, hh = W / ar;
  if (hh > H) { hh = H; w = H * ar; }
  Object.assign(r.frame.style, { width: `${w}px`, height: `${hh}px`, left: `${(W - w) / 2}px`, top: `${(H - hh) / 2}px` });
  r.restore?.();
}
window.addEventListener('resize', () => requestAnimationFrame(fitFrame));
window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(fitFrame));

// 손가락: 하나라도 닿아 있으면 이전, 전부 떼면 바꾼 것. 두 손가락으로 벌리면 확대(1~6배), 확대 중 한 손가락으로 끌면 이동.
// 확대한 배율·위치는 원본(줄)마다 남아서 다른 결과를 눌러 봐도 같은 자리를 본다.
function gestures(stage, frame, g, press) {
  const key = S.src;
  const pts = new Map();
  let s = 1, tx = 0, ty = 0, pinch = null, pan = null;
  const paint = () => {
    const w = frame.clientWidth || 1, hh = frame.clientHeight || 1;
    if (s <= 1.02) { s = 1; tx = 0; ty = 0; }
    tx = Math.min(0, Math.max(w * (1 - s), tx));
    ty = Math.min(0, Math.max(hh * (1 - s), ty));
    frame.style.transform = s === 1 ? '' : `translate(${tx}px, ${ty}px) scale(${s})`;
    ZOOM[key] = s === 1 ? null : { s, fx: tx / w, fy: ty / hh };
  };

  const local = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left - frame.offsetLeft, y: e.clientY - r.top - frame.offsetTop }; };
  const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  const release = () => { pts.clear(); pinch = null; pan = null; if (S.hold) { S.hold = false; press?.(false); } };
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, local(e));
    if (!S.hold && press) { S.hold = true; press(true); }
    if (pts.size === 2) { const m = mid(); pinch = { s0: s, d0: m.d, px: (m.x - tx) / s, py: (m.y - ty) / s }; pan = null; }
    else if (pts.size === 1) { const p = local(e); pan = { x: p.x, y: p.y, tx, ty }; }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, local(e));
    if (pinch && pts.size >= 2) {
      const m = mid();
      s = Math.min(6, Math.max(1, pinch.s0 * (m.d / pinch.d0)));
      tx = m.x - pinch.px * s; ty = m.y - pinch.py * s;
      paint();
    } else if (pan && s > 1) {
      const p = local(e);
      tx = pan.tx + p.x - pan.x; ty = pan.ty + p.y - pan.y;
      paint();
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 1) { const p = [...pts.values()][0]; pan = { x: p.x, y: p.y, tx, ty }; }
    if (!pts.size) release();
  };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(ev, up);
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  // 틀 크기가 정해진 뒤(fitFrame) 이 줄에서 보던 배율·자리로 맞춘다
  let restored = false;
  return () => { const z2 = ZOOM[key]; if (restored || !z2) { if (s > 1) paint(); return; } restored = true; s = z2.s; tx = z2.fx * frame.clientWidth; ty = z2.fy * frame.clientHeight; paint(); };
  const off = () => release();
  window.addEventListener('blur', off, { once: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); }, { once: true });
}

export const upOverlayOpen = () => toolBusy();
