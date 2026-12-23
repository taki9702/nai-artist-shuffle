// 태그 사전 창 ('상황 뽑기 · 태그 사전' 모드의 📖 버튼).
// 단부루 일반 태그 1만 9천 개(web/data/tagdict.json, scripts/make-tagdict.py로 만든다)를 큰 탭(대분류) → 작은 묶음(소분류) → 한 줄씩 보여 준다.
// 줄마다 체크칸 + 한글 뜻 + 태그. 체크하면 고른 곳(베이스나 캐릭터 칸) 프롬프트 끝에 붙고, 끄면 빠진다.
// 체크 상태는 따로 저장하지 않고 늘 프롬프트 글에서 읽는다(손으로 고쳐도 맞게 보인다).
// 직접 더한 태그와 고친 태그는 kv 'tdict'에 { tags: { 키: {tag, kor, big, sub, at, user?} } }로 둔다.
// 키는 원래 태그(고친 기본 태그) 또는 u…(직접 더한 태그). 기본 데이터를 새 CSV로 다시 만들어도 고친 내용이 남는다.
import * as store from './store.js';

let B = null;  // 모드 쪽 연결 (tscene.js의 DICT)
const h = (...a) => B.h(...a);
const S = { open: false, big: null, q: '', openSubs: new Set(), edit: null, limit: 200 };

// ---------------------------------------------------------------- 데이터
let BASE = null, loading = null, USER = { tags: {} }, ROWS = null;
function loadBase() {
  if (BASE) return Promise.resolve(BASE);
  if (!loading) loading = Promise.all([
    fetch('data/tagdict.json').then((r) => r.json()),
    store.kvGet('tdict').catch(() => null),
  ]).then(([d, u]) => {
    BASE = d;
    USER = u && typeof u === 'object' && u.tags ? u : { tags: {} };
    build();
    return BASE;
  }).catch((e) => { loading = null; throw e; });
  return loading;
}
const saveUser = () => store.kvSet('tdict', USER).catch(() => {});

// 기본 데이터 + 고친 것 → 줄 목록과 분류
let BIGS = [], SUBS = new Map();  // SUBS: 큰 탭 → [작은 묶음 이름…]
function build() {
  const rows = [];
  const byTag = new Map();
  for (const [tag, kor, si, kw] of BASE.t) {
    const [bi, sub] = BASE.sub[si];
    const r = { key: tag, tag, kor, big: BASE.big[bi], sub, kw: kw || '', base: true };
    rows.push(r);
    byTag.set(tag, r);
  }
  for (const [k, x] of Object.entries(USER.tags)) {
    if (!x || !x.tag) continue;
    if (x.user) rows.push({ key: k, tag: x.tag, kor: x.kor || '', big: x.big || '미분류', sub: x.sub || '기타', kw: '', user: true });
    else {
      const r = byTag.get(k);
      if (r) Object.assign(r, { tag: x.tag, kor: x.kor ?? r.kor, big: x.big || r.big, sub: x.sub || r.sub, edited: true });
    }
  }
  ROWS = rows;
  BIGS = [...BASE.big];
  SUBS = new Map(BIGS.map((b) => [b, []]));
  for (const [bi, sub] of BASE.sub) SUBS.get(BASE.big[bi]).push(sub);
  for (const r of rows) {
    if (!SUBS.has(r.big)) { BIGS.push(r.big); SUBS.set(r.big, []); }
    if (!SUBS.get(r.big).includes(r.sub)) SUBS.get(r.big).push(r.sub);
  }
}
const rowsOf = (big, sub) => ROWS.filter((r) => r.big === big && (sub == null || r.sub === sub));
const countOf = (big) => ROWS.reduce((n, r) => n + (r.big === big), 0);

// ---------------------------------------------------------------- 프롬프트 글 읽고 고치기
// 한 조각(쉼표·줄바꿈 사이)을 비교용으로: 가중치(1.2:: … ::, { }, [ ])와 \ 를 벗기고 소문자·밑줄→띄어쓰기
export function normTag(seg) {
  let s = String(seg || '').trim();
  s = s.replace(/^-?\d*\.?\d+::/, '').replace(/::$/, '').trim();
  for (let i = 0; i < 20 && /^[{[]/.test(s); i++) s = s.slice(1).trim();
  for (let i = 0; i < 20 && /[}\]]$/.test(s); i++) s = s.slice(0, -1).trim();
  return s.replace(/\\/g, '').replace(/_/g, ' ').replace(/\s+/g, ' ').toLowerCase();
}
// 다른 태그와 같이 묶인 가중치 조각인지 (이런 건 끌 때 글을 건드리지 않는다)
function selfContained(seg) {
  const s = String(seg).trim();
  const open = (s.match(/[{[]/g) || []).length, close = (s.match(/[}\]]/g) || []).length;
  if (open !== close) return false;
  const num = /^-?\d*\.?\d+::/.test(s), end = /::$/.test(s);
  return num === end && !(!num && /::/.test(s));
}
export function tagSet(text) {
  return new Set(String(text || '').split(/[,\n|]/).map(normTag).filter(Boolean));
}
// 켜기: 끝에 ", 태그" / 끄기: 그 태그만 든 조각을 지운다. 반환 { text, ok }
export function toggleTag(text, tag, on) {
  const want = normTag(tag);
  const t = String(text || '');
  if (on) {
    if (tagSet(t).has(want)) return { text: t, ok: true };
    const c = t.replace(/\s+$/, '');
    return { text: !c ? tag : /[,|]$/.test(c) ? `${c} ${tag}` : `${c}, ${tag}`, ok: true };
  }
  let hit = false, stuck = false;
  const lines = [];
  for (const line of t.split('\n')) {
    const parts = line.split(/([,|])/);  // [조각, 구분자, 조각, …]
    let mine = false, first = false;
    for (let i = 0; i < parts.length; i += 2) {
      if (normTag(parts[i]) !== want) continue;
      if (!selfContained(parts[i])) { stuck = true; continue; }
      mine = true;
      if (i === 0) first = true;
      parts[i] = null;
      // 뒤 구분자가 있으면 같이 지우고, 없으면(줄 끝) 앞 구분자를 지운다
      if (i + 1 < parts.length) parts[i + 1] = null;
      else if (i > 0) parts[i - 1] = null;
    }
    if (!mine) { lines.push(line); continue; }
    hit = true;
    let out = parts.filter((x) => x !== null).join('');
    if (first) out = out.replace(/^\s+/, '');
    if (line.trim() && !out.replace(/[\s,|]/g, '')) continue;  // 그 태그만 있던 줄은 줄째 뺀다
    lines.push(out);
  }
  if (!hit) return { text: t, ok: !stuck };
  const out = lines.join('\n');
  return { text: out.trim() ? out : '', ok: !stuck };
}

// ---------------------------------------------------------------- 창
export function openDict(bridge) {
  B = bridge;
  S.open = true; S.edit = null;
  render();
  if (!BASE) loadBase().then(render).catch((e) => { B.toast(`태그 사전을 읽지 못했어요: ${e?.message || e}`, 'bad'); });
}
function closeDict() {
  S.open = false; S.edit = null;
  render();
  B?.closed();
}
export function dictBack() {
  if (!S.open) return false;
  if (S.edit) { S.edit = null; render(); return true; }
  if (S.q) { S.q = ''; render(); return true; }
  if (S.big) { S.big = null; render(); return true; }
  closeDict();
  return true;
}

function render(keep = false) {
  const root = document.getElementById('tdict');
  if (!root) return;
  const top = keep ? root.querySelector('.td-list')?.scrollTop || 0 : 0;
  root.innerHTML = '';
  root.hidden = !S.open;
  document.body.classList.toggle('sheet-open', S.open);
  if (!S.open) return;
  const panel = h('div', { class: 'sheet-panel td-panel', role: 'dialog', 'aria-label': '태그 사전' });
  root.append(h('div', { class: 'sheet-back', onclick: closeDict }), panel);
  if (!BASE) { panel.append(head(), h('p', { class: 'empty' }, '태그 사전을 여는 중…')); return; }
  if (S.edit) { panel.append(h('div', { class: 'td-list td-form' }, ...editor(S.edit))); return; }
  const list = h('div', { class: 'td-list' });
  panel.append(head(), targetRow(), searchBox(list), list);
  drawList(list);
  if (top) list.scrollTop = top;
}

function head() {
  return h('div', { class: 'td-head' },
    S.big && !S.q ? h('button', { type: 'button', class: 'td-crumb', onclick: () => { S.big = null; render(); } }, `‹ ${S.big}`) : h('b', { class: 'td-title' }, '📖 태그 사전'),
    h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'btn small', onclick: () => openEditor(null) }, '+ 태그'),
    h('button', { type: 'button', class: 'btn small ghost', onclick: closeDict }, '닫기'));
}

// 넣을 곳: 베이스 / 캐릭터 칸 (캐릭터는 프롬프트 앞부분을 같이 보여 준다)
function targetRow() {
  const cur = B.getTarget();
  return h('div', { class: 'td-targets', role: 'radiogroup', 'aria-label': '넣을 곳' },
    h('span', { class: 'td-tl' }, '넣을 곳'),
    B.targets().map((t) => {
      const peek = t.id === 'base' ? '' : String(t.text || '').replace(/\s+/g, ' ').trim().slice(0, 14);
      return h('button', { type: 'button', role: 'radio', 'aria-checked': cur === t.id ? 'true' : 'false', class: `subtab td-t${cur === t.id ? ' on' : ''}${t.off ? ' off' : ''}`,
        onclick: () => { B.setTarget(t.id); render(true); } }, t.label, peek ? h('small', {}, ` · ${peek}`) : null);
    }));
}

function searchBox(list) {
  let timer;
  const inp = h('input', { type: 'search', class: 'notes-search td-search', placeholder: '한글 뜻·태그·비슷한 말로 찾기', value: S.q, enterkeyhint: 'search',
    oninput: (e) => { clearTimeout(timer); timer = setTimeout(() => { const was = !!S.q; S.q = e.target.value; S.limit = 200; list.scrollTop = 0; if (was !== !!S.q) { const p = inp.parentElement; p.querySelector('.td-head')?.replaceWith(head()); } drawList(list); }, 150); } });
  return inp;
}

function drawList(list) {
  list.innerHTML = '';
  const have = tagSet(B.read(B.getTarget()));
  const q = S.q.trim().toLowerCase().replace(/_/g, ' ');
  if (q) {
    const hit = search(q);
    if (!hit.length) list.append(h('p', { class: 'empty' }, '맞는 태그가 없어요.'));
    list.append(...hit.slice(0, S.limit).map((r) => row(r, have, true)));
    if (hit.length > S.limit) list.append(h('button', { type: 'button', class: 'btn wide ghost', onclick: () => { S.limit += 200; drawList(list); } }, `더 보기 (${hit.length - S.limit}개 남음)`));
    list.append(h('button', { type: 'button', class: 'sc-add', onclick: () => openEditor(null, { tag: /[a-z]/.test(q) ? S.q.trim() : '', kor: /[가-힣]/.test(q) ? S.q.trim() : '' }) }, `+ "${S.q.trim()}" 새 태그로 더하기`));
    return;
  }
  if (!S.big) {
    list.append(h('div', { class: 'td-bigs' }, BIGS.map((b) => {
      const n = countOf(b);
      return n ? h('button', { type: 'button', class: 'td-big', onclick: () => { S.big = b; render(); } }, h('b', {}, b), h('span', {}, n.toLocaleString('ko-KR'))) : null;
    })));
    list.append(h('p', { class: 'muted small td-hint' }, '태그를 꾹 누르면 고칠 수 있어요.'));
    return;
  }
  for (const sub of SUBS.get(S.big) || []) {
    const rs = rowsOf(S.big, sub);
    if (!rs.length) continue;
    const key = `${S.big}/${sub}`;
    const opened = S.openSubs.has(key);
    const on = rs.reduce((n, r) => n + have.has(normTag(r.tag)), 0);
    const box = h('div', { class: 'td-sec' });
    const hd = h('button', { type: 'button', class: `td-sub${opened ? ' open' : ''}`, 'aria-expanded': opened ? 'true' : 'false',
      onclick: () => { const y = list.scrollTop; if (S.openSubs.has(key)) S.openSubs.delete(key); else S.openSubs.add(key); drawList(list); list.scrollTop = y; } },
      h('span', { class: 'td-arrow' }, opened ? '▾' : '▸'), h('b', {}, sub), h('span', { class: 'grow' }), on ? h('span', { class: 'td-on' }, `✓${on}`) : null, h('span', { class: 'td-n' }, String(rs.length)));
    box.append(hd);
    if (opened) {
      box.append(...rs.map((r) => row(r, have, false)));
      box.append(h('button', { type: 'button', class: 'sc-add', onclick: () => openEditor(null, { big: S.big, sub }) }, `+ ${sub}에 태그 더하기`));
    }
    list.append(box);
  }
}

function search(q) {
  const hangul = /[가-힣ㄱ-ㅎ]/.test(q);
  const a = [], b = [], c = [];
  for (const r of ROWS) {
    const t = r.tag.toLowerCase(), k = r.kor;
    if (!hangul) {
      if (t === q) a.push(r);
      else if (t.startsWith(q) || t.includes(` ${q}`)) b.push(r);
      else if (t.includes(q)) c.push(r);
    } else if (k === q) a.push(r);
    else if (k && k.includes(q)) b.push(r);
    else if (r.kw && r.kw.includes(q)) c.push(r);
  }
  return [...a, ...b, ...c];
}

// 한 줄: [체크] 한글 뜻 | 태그. 줄 아무 데나 누르면 켜고 끈다. 꾹 누르면 고치기.
function row(r, have, withCat) {
  const on = have.has(normTag(r.tag));
  const cb = h('input', { type: 'checkbox', checked: on, 'aria-label': `${r.kor || r.tag} ${r.tag}` });
  const el = h('label', { class: `td-row${on ? ' on' : ''}` }, cb,
    h('span', { class: `td-ko${r.kor ? '' : ' none'}` }, r.kor || '—', withCat ? h('small', { class: 'td-cat' }, `${r.big} › ${r.sub}`) : null),
    h('span', { class: 'td-tag' }, r.tag, r.user ? h('small', { class: 'td-mine' }, ' 내 태그') : r.edited ? h('small', { class: 'td-mine' }, ' 고침') : null));
  cb.addEventListener('change', () => {
    const id = B.getTarget();
    const res = toggleTag(B.read(id), r.tag, cb.checked);
    B.write(id, res.text);
    const now = tagSet(res.text).has(normTag(r.tag));
    cb.checked = now;
    el.classList.toggle('on', now);
    if (!res.ok) B.toast('가중치 묶음 안에 있는 태그라서 프롬프트에서 직접 지워 주세요', 'bad');
    const sec = el.closest('.td-sec');
    if (sec) { const hd = sec.querySelector('.td-sub'); const n = [...sec.querySelectorAll('.td-row.on')].length; let o = hd.querySelector('.td-on'); if (n) { if (!o) { o = h('span', { class: 'td-on' }); hd.querySelector('.td-n').before(o); } o.textContent = `✓${n}`; } else o?.remove(); }
  });
  // 꾹 누르기 → 고치기
  let timer = null, fired = false, x0 = 0, y0 = 0;
  el.addEventListener('pointerdown', (e) => { fired = false; x0 = e.clientX; y0 = e.clientY; clearTimeout(timer); timer = setTimeout(() => { fired = true; openEditor(r); }, 550); });
  el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10) clearTimeout(timer); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => clearTimeout(timer));
  el.addEventListener('click', (e) => { if (fired) { e.preventDefault(); fired = false; } });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}

// ---------------------------------------------------------------- 더하기·고치기
function openEditor(r, pre = {}) {
  S.edit = r ? { row: r, tag: r.tag, kor: r.kor, big: r.big, sub: r.sub } : { row: null, tag: pre.tag || '', kor: pre.kor || '', big: pre.big || S.big || '', sub: pre.sub || '' };
  render();
}
function editor(e) {
  const r = e.row;
  const lbl = (t, el) => h('label', { class: 'td-field' }, h('span', { class: 'field-label' }, t), el);
  const inp = (k, ph, list) => h('input', { type: 'text', value: e[k] || '', placeholder: ph, list, autocomplete: 'off', oninput: (ev) => { e[k] = ev.target.value; } });
  const subList = () => (SUBS.get(String(e.big || '').trim()) || []);
  const subDl = h('datalist', { id: 'td-subs' }, subList().map((s) => h('option', { value: s })));
  const bigIn = inp('big', '예: 사물', 'td-bigs');
  bigIn.addEventListener('input', () => { subDl.replaceChildren(...subList().map((s) => h('option', { value: s }))); });
  const back = () => { S.edit = null; render(); };
  const save = () => {
    const tag = String(e.tag || '').trim().replace(/\s+/g, ' ');
    if (!tag) { B.toast('태그를 적어 주세요', 'bad'); return; }
    if (/[,\n|]/.test(tag)) { B.toast('태그에는 쉼표를 넣을 수 없어요. 한 줄에 태그 하나씩 더해 주세요', 'bad'); return; }
    const x = { tag, kor: String(e.kor || '').trim(), big: String(e.big || '').trim() || '미분류', sub: String(e.sub || '').trim() || '기타', at: Date.now() };
    if (r?.user || !r) USER.tags[r ? r.key : `u${Date.now()}`] = { ...x, user: true };
    else USER.tags[r.key] = x;
    saveUser(); build();
    S.edit = null;
    if (!r) { S.big = x.big; S.q = ''; S.openSubs.add(`${x.big}/${x.sub}`); }
    render();
    B.toast(r ? '고쳤어요' : '더했어요', 'ok');
  };
  return [
    h('div', { class: 'td-head' }, h('button', { type: 'button', class: 'td-crumb', onclick: back }, '‹ 사전'), h('span', { class: 'grow' }), h('b', {}, r ? '태그 고치기' : '새 태그')),
    lbl('한글 뜻', inp('kor', '예: 검')),
    lbl('태그', inp('tag', '예: sword')),
    lbl('큰 탭', bigIn), h('datalist', { id: 'td-bigs' }, BIGS.map((b) => h('option', { value: b }))),
    lbl('작은 묶음', inp('sub', '예: 무기', 'td-subs')), subDl,
    h('p', { class: 'muted small' }, '없는 이름을 적으면 그 이름으로 새 탭·묶음이 생겨요. 이미 프롬프트에 넣은 글자는 바뀌지 않아요.'),
    h('button', { type: 'button', class: 'btn primary wide', onclick: save }, '저장'),
    r && !r.user && r.edited ? h('button', { type: 'button', class: 'btn wide', onclick: () => { delete USER.tags[r.key]; saveUser(); build(); S.edit = null; render(); B.toast('원래대로 돌렸어요', 'ok'); } }, '원래대로') : null,
    r?.user ? B.confirmBtn('이 태그 지우기', '한 번 더 누르면 지워요', () => { delete USER.tags[r.key]; saveUser(); build(); S.edit = null; render(); B.toast('지웠어요'); }, 'btn wide ghost danger') : null,
  ].filter(Boolean);
}
