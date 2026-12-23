// web/js/scene.js(상황 뽑기)를 복사해서 web/js/tscene.js('상황 뽑기 · 태그 사전' 모드)를 만든다.
// 원래 scene.js는 건드리지 않는다. 바꿀 글자마다 나와야 하는 횟수를 적어 두고, 하나라도 다르면 멈춘다
// (scene.js가 바뀌어 복사본이 어긋나는 걸 막는다). scene.js를 고친 뒤 이 스크립트를 다시 돌리면 같은 고침이 복사본에도 들어간다.
// 사용: node scripts/make-tscene.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = fs.readFileSync(path.join(root, 'web/js/scene.js'), 'utf8');

// [찾을 글자, 바꿀 글자, 나와야 하는 횟수]
const SUBS = [
  // 생성 기록: 키 앞글자 s → t, 저장소 gens → tgens (원래 상황 뽑기 기록과 섞이지 않게)
  ['/^s\\d+_\\d+$/', '/^t\\d+_\\d+$/', 1],
  ['`s${ts}_', '`t${ts}_', 4],
  ['store.genPut(', 'store.tgenPut(', 3],
  ['store.genDelete(', 'store.tgenDelete(', 2],
  ['store.genList()', 'store.tgenList()', 1],
  // 저장 키: 프롬프트·설정, 노트, 레퍼런스 모음
  ["store.kvSet('scene',", "store.kvSet('tscene',", 1],
  ["const saved = await store.kvGet('scene');", "const saved = (await store.kvGet('tscene')) || (await copyFromScene());", 1],
  ["store.kvGet('refs')", "store.kvGet('trefs')", 1],
  ["store.kvSet('refs',", "store.kvSet('trefs',", 1],
  ["store.kvGet('notes')", "store.kvGet('tnotes')", 1],
  ["store.kvSet('notes',", "store.kvSet('tnotes',", 1],
  // 레퍼런스 그림·폰 안 파일 폴더, 노트 썸네일 (서로 지우지 않게)
  ['`ref_${', '`tref_${', 7],
  ['`gen/ref/${', '`gen/tref/${', 1],
  ["path: 'gen/ref',", "path: 'gen/tref',", 1],
  ['`thumb-${', '`tthumb-${', 2],
  // 모드 이름·몸통 표시
  ["C.app() === 'scene'", "C.app() === 'tscene'", 5],
  ["C.app() !== 'scene'", "C.app() !== 'tscene'", 1],
  ["document.body.classList.toggle('scene-mode', show);", "document.body.classList.toggle('tscene-mode', show);", 1],
  // 화면 요소 id (원래 시트가 숨은 채 남아 있어서 겹치면 안 된다)
  ["'scene-sheet'", "'tscene-sheet'", 4],
  ["'#scene-sheet textarea'", "'#tscene-sheet textarea'", 1],
  ["'snotes'", "'tsnotes'", 1],
  ["'sviewer'", "'tsviewer'", 1],
  ["'stools'", "'tstools'", 1],
  ["'srefs'", "'tsrefs'", 1],
  ["'spos'", "'tspos'", 1],
  ["'ssize'", "'tssize'", 1],
  ["'smask'", "'tsmask'", 2],
  ["'sc-summary'", "'tsc-summary'", 2],
  ["'sc-count'", "'tsc-count'", 2],
  ["'sc-hist-n'", "'tsc-hist-n'", 2],
  ["'sc-clear'", "'tsc-clear'", 2],
  ["'sc-count-in'", "'tsc-count-in'", 2],
  ["'sc-prompt'", "'tsc-prompt'", 1],
  // 클래스로 찾는 곳은 이 모드의 시트 안에서만 찾는다
  ['document.querySelector(', 'SHEET().querySelector(', 3],
  ['document.querySelectorAll(', 'SHEET().querySelectorAll(', 3],
  // 태그 사전 연결: 넣을 곳은 생성 설정에 안 들어가게, 노트 옆 버튼, 뒤로 가기
  ["const UI_KEYS = ['tab',", "const UI_KEYS = ['dictTarget', 'tab',", 1],
  ["onclick: openNotes }, '📒 노트'),", "onclick: openNotes }, '📒 노트'),\n      h('button', { type: 'button', class: 'btn small', onclick: () => openDict(DICT) }, '📖 태그 사전'),", 2],
  ['export function sceneBack() {\n', 'export function sceneBack() {\n  if (dictBack()) return true;\n', 1],
  // 시험용 전역 이름이 원래 상황 뽑기 것을 덮지 않게
  ['globalThis.__naiTools = ', 'globalThis.__naiToolsT = ', 1],
];

let out = src;
const bad = [];
for (const [a, b, n] of SUBS) {
  const got = out.split(a).length - 1;
  if (got !== n) bad.push(`${JSON.stringify(a)}: ${got}번 (예상 ${n}번)`);
  out = out.split(a).join(b);
}
if (bad.length) {
  console.error('scene.js 모양이 바뀌었어요. 표를 고쳐 주세요:\n  ' + bad.join('\n  '));
  process.exit(1);
}

const HEAD = `// 이 파일은 scripts/make-tscene.mjs가 web/js/scene.js에서 만든 복사본이에요. 직접 고치지 말고 scene.js를 고친 뒤 다시 만드세요.
// '상황 뽑기 · 태그 사전' 모드: 상황 뽑기와 같은 화면이지만 프롬프트·설정·기록·노트·레퍼런스를 따로 저장하고, 태그 사전 창이 붙는다.
`;
const TAIL = `

// ================================================================ 태그 사전 연결 (make-tscene.mjs가 붙임)
import { openDict, dictBack } from './tagdict.js';
const SHEET = () => document.getElementById('tscene-sheet') || document;
const DICT = {
  h: (...a) => C.h(...a), toast: (...a) => C.toast(...a), confirmBtn: (...a) => C.confirmBtn(...a),
  // 넣을 곳: 베이스 프롬프트, 캐릭터 칸들
  targets: () => [{ id: 'base', label: '베이스', text: SC.prompt || '' },
    ...SC.chars.map((c, i) => ({ id: i, label: \`캐릭터 \${i + 1}\`, text: c.prompt || '', off: c.enabled === false }))],
  getTarget: () => (SC.dictTarget === 'base' || SC.chars[SC.dictTarget] ? SC.dictTarget : 'base'),
  setTarget: (v) => { SC.dictTarget = v; save(); },
  read: (id) => (id === 'base' ? SC.prompt || '' : SC.chars[id]?.prompt ?? ''),
  write: (id, v) => { if (id === 'base') SC.prompt = v; else if (SC.chars[id]) SC.chars[id].prompt = v; save(); },
  closed: () => renderSheet(true),
};
// 처음 열 때: 지금 상황 뽑기의 프롬프트·캐릭터 칸·설정을 복사한다 (기록·노트는 복사하지 않는다).
// 쓰고 있던 레퍼런스 그림도 이 모드 쪽으로 복사해 둔다.
async function copyFromScene() {
  const s = await store.kvGet('scene');
  if (!s || typeof s !== 'object') return null;
  const o = JSON.parse(JSON.stringify(s));
  const refs = Array.isArray(o.refs) ? o.refs : [];
  for (const r of refs) {
    try { const b = await store.imageGet(\`ref_\${r.id}\`); if (b) await store.imagePut(\`tref_\${r.id}\`, b); } catch {}
  }
  if (refs.length) {
    const pool = await store.kvGet('refs');
    const ids = new Set(refs.map((r) => r.id));
    if (Array.isArray(pool)) await store.kvSet('trefs', pool.filter((x) => x && ids.has(x.id)));
  }
  await store.kvSet('tscene', o);
  return o;
}
`;
fs.writeFileSync(path.join(root, 'web/js/tscene.js'), HEAD + out + TAIL);
console.log('web/js/tscene.js 만들었어요', SUBS.length, '군데');
