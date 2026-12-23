// 폰끼리 옮기기 화면: [보내기]는 숫자 8자리를 띄우고 기다리고, [받기]는 그 숫자를 넣어 이어진다 (카메라를 쓰지 않는다).
// 두 폰은 핫스팟이나 같은 와이파이로 직접 이어진다(TransferPlugin). 인터넷은 쓰지 않는다.
import { native, Transfer, toBase64, fromBase64, keepAwake } from './platform.js';
import { sender, receive } from './merge.js';

let C = null, h = null;
const T = { mode: null, note: '', phase: '', p: null, addrs: '', code: '', typed: '', timer: 0, listen: null, drop: null, run: 0 };
const num = (n) => Number(n || 0).toLocaleString('ko-KR');
const mb = (n) => (n / 1048576 >= 1000 ? `${(n / 1073741824).toFixed(1)}GB` : `${Math.max(1, Math.round(n / 1048576))}MB`);
// 앱(폰)에서는 플러그인, 시험할 때는 시험용 연결을 쓴다
const net = () => (globalThis.__mock && globalThis.__transfer) || (native ? Transfer : null);

// 숫자를 연결 열쇠로 바꾼다. 일부러 오래 걸리게 해서 숫자를 하나씩 넣어 보는 것을 막는다
async function keyOf(code) {
  const b = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', b.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b.encode('nai-supporter-transfer'), iterations: 300000 }, k, 128);
  return [...new Uint8Array(bits)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const spaced = (c) => c.replace(/(\d{4})(?=\d)/g, '$1 ');

export function initTransfer(ctx) { C = ctx; h = ctx.h; }

export function transferCard() {
  return h('section', { class: 'card', id: 'transfer-card' },
    h('h2', {}, '다른 폰으로 옮기기'),
    h('p', { class: 'muted small' }, '작가 도감, 노트, 뽑은 그림과 기록을 두 폰끼리 바로 옮겨요. 한 폰의 핫스팟에 다른 폰을 연결하면 되고, 인터넷 데이터는 쓰지 않아요.'),
    h('div', { class: 'row gap6' },
      h('button', { class: 'btn', onclick: () => open('send') }, '보내기'),
      h('button', { class: 'btn', onclick: () => open('take') }, '받기')),
    h('p', { class: 'muted small' }, '합치기라서 받는 폰의 내용은 지워지지 않아요. 겹치면 나중에 고친 쪽이 남고, 이미 있는 그림은 건너뛰어요. 설정과 API 키는 옮기지 않아요.'));
}

function open(mode) {
  if (!net()) { C.toast('폰 앱에서만 쓸 수 있어요'); return; }
  Object.assign(T, { mode, note: '', phase: mode === 'send' ? 'code' : 'type', p: null, addrs: '' });
  T.run++;
  keepAwake(true);
  draw();
  if (mode === 'send') startSend(); else document.querySelector('.tr-in').focus();
}
async function close() {
  const reload = T.phase === 'done' && T.mode === 'take';
  T.run++;
  T.mode = null;
  clearInterval(T.timer);
  for (const l of [T.listen, T.drop]) try { (await l)?.remove?.(); } catch { /* 없음 */ }
  T.listen = T.drop = null;
  net()?.close().catch(() => {});
  keepAwake(false);
  draw();
  if (reload) location.reload();
}
// 뒤로 가기: 받는 중에는 화면의 [그만두기]로만 닫는다
export function transferBack() {
  if (!T.mode) return false;
  if (T.phase !== 'busy') close();
  return true;
}

// ---------------------------------------------------------------- 보내기
async function startSend() {
  const run = T.run, n = net();
  try {
    T.code = [...crypto.getRandomValues(new Uint32Array(8))].map((n) => n % 10).join('');
    const answer = sender((x) => {
      if (T.run !== run || T.phase === 'done') return;
      if (x.finished) { T.phase = 'done'; clearInterval(T.timer); draw(); return; }
      T.p = { stage: '그림 보내는 중', done: x.done, total: x.total };
      if (T.phase !== 'busy') { T.phase = 'busy'; draw(); } else tick();
    });
    T.listen = n.addListener('ask', async ({ id, ask }) => {
      let out;
      try { const b = await answer(JSON.parse(ask)); out = new Uint8Array(b.length + 1); out.set(b, 1); } catch (e) { const b = new TextEncoder().encode(String(e?.message || e)); out = new Uint8Array(b.length + 1); out[0] = 1; out.set(b, 1); }
      n.reply({ id, data: toBase64(out) }).catch(() => {});
    });
    await T.listen;
    // 받다가 끊기면 번호 화면으로 돌아가 다시 받을 수 있게 한다
    T.drop = n.addListener('drop', () => { if (T.run === run && T.phase === 'busy') { T.phase = 'code'; draw(); } });
    await n.serve({ key: await keyOf(T.code) });
    const look = async () => {
      const list = (await n.addresses()).list || [];
      if (T.run !== run || T.phase !== 'code' || T.addrs === list.join(',')) return;
      T.addrs = list.join(',');
      draw();
    };
    await look();
    if (T.run === run) T.timer = setInterval(() => look().catch(() => {}), 1500);
  } catch (e) { if (T.run === run) { T.phase = 'fail'; T.note = String(e?.message || e); draw(); } }
}
// ---------------------------------------------------------------- 받기
async function take() {
  if (T.phase !== 'type' || T.typed.length !== 8) return;
  const run = T.run, n = net();
  T.phase = 'busy';
  T.p = { stage: '보내는 폰을 찾는 중' };
  draw();
  try {
const key = await keyOf(T.typed);
    try { await n.connect({ key }); } catch (e) {
      throw new Error(/no-wifi/.test(e?.message) ? '이 폰이 핫스팟에 연결돼 있지 않아요. 한 폰의 핫스팟에 다른 폰의 와이파이를 연결해 주세요.' : '보내는 폰을 찾지 못했어요. 번호가 맞는지, 두 폰이 핫스팟으로 이어져 있는지, 보내는 폰에 번호가 떠 있는지 확인해 주세요.');
    }
    const ask = async (q) => {
      if (T.run !== run) throw new Error('그만뒀어요');
      const b = fromBase64((await n.ask({ ask: JSON.stringify(q) })).data);
      if (b[0] === 1) throw new Error(new TextDecoder().decode(b.subarray(1)));
      return b.subarray(1);
    };
    const r = await receive(ask, (p) => { if (T.run === run) { T.p = p; tick(); } });
    if (T.run !== run) { location.reload(); return; }
    T.phase = 'done';
    T.note = `새 그림 ${num(r.images)}장${r.skipped ? ` (이미 있던 ${num(r.skipped)}장은 건너뜀)` : ''} · 작가 분류 ${num(r.marks)}명 · 노트 ${num(r.notes)}개`;
  } catch (e) {
    if (T.run !== run) return;
    T.phase = 'fail';
    T.note = /quota/i.test(`${e?.name} ${e?.message}`) ? '이 폰의 저장 공간이 모자라요. 공간을 비우고 다시 받아 주세요.' : String(e?.message || e);
  }
  net()?.close().catch(() => {});
  draw();
}

// ---------------------------------------------------------------- 화면
const line = (p) => `${p.stage}${p.total ? ` ${num(p.done)} / ${num(p.total)}장` : '…'}${p.bytes ? ` · ${mb(p.got)} / ${mb(p.bytes)}` : ''}`;
function tick() {
  const el = document.querySelector('.tr-line'), bar = document.querySelector('.tr-bar i');
  if (el) el.textContent = line(T.p);
  if (bar) bar.style.width = `${T.p.bytes ? (T.p.got / T.p.bytes) * 100 : T.p.total ? (T.p.done / T.p.total) * 100 : 0}%`;
}
function draw() {
  let root = document.getElementById('transfer');
  if (!root) { root = h('div', { id: 'transfer', class: 'tr', role: 'dialog', 'aria-label': '다른 폰으로 옮기기' }); document.body.append(root); }
  root.hidden = !T.mode;
  root.replaceChildren();
  if (!T.mode) return;
  const send = T.mode === 'send';
  const body = {
    code: () => (T.addrs
      ? [h('p', {}, '받는 폰에서 [받기]를 누르고 이 번호를 넣어 주세요.'), h('p', { class: 'tr-code' }, spaced(T.code))]
      : [h('p', { class: 'tr-big' }, '먼저 두 폰을 연결해 주세요'), h('p', {}, '한 폰에서 핫스팟을 켜고 다른 폰의 와이파이를 거기에 연결하면 여기에 번호가 떠요.')]),
    type: () => {
      const go = h('button', { class: 'btn primary', disabled: T.typed.length !== 8, onclick: take }, '받기 시작');
      return [h('p', {}, '보내는 폰에 뜬 숫자 8자리를 넣어 주세요.'),
        h('input', { class: 'tr-in', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '0000 0000', 'aria-label': '숫자 8자리', value: spaced(T.typed),
          oninput: (e) => { T.typed = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = spaced(T.typed); go.disabled = T.typed.length !== 8; }, onkeydown: (e) => { if (e.key === 'Enter') take(); } }), go];
    },
    busy: () => [h('p', { class: 'tr-big tr-line', 'aria-live': 'polite' }, line(T.p)), h('div', { class: 'tr-bar' }, h('i')), h('p', { class: 'muted' }, '끝날 때까지 두 폰 모두 이 화면을 켜 두세요. 끊겨도 다시 하면 받은 그림은 건너뛰고 이어져요.')],
    done: () => [h('p', { class: 'tr-big' }, send ? '다 보냈어요' : '다 받았어요'), T.note ? h('p', {}, T.note) : null],
    fail: () => [h('p', { class: 'tr-big' }, '옮기지 못했어요'), h('p', {}, T.note)],
  }[T.phase]();
  root.append(
    h('div', { class: 'tr-head' }, h('b', {}, send ? '보내기' : '받기'),
      T.phase === 'busy' ? C.confirmBtn('그만두기', '한 번 더', close, 'btn small ghost') : h('button', { class: 'btn small ghost', onclick: close }, '닫기')),
    h('div', { class: 'tr-body' }, body,
      T.phase === 'fail' ? h('button', { class: 'btn primary', onclick: () => open(T.mode) }, '다시 하기') : null,
      T.phase === 'done' ? h('button', { class: 'btn primary', onclick: close }, '확인') : null));
  if (T.phase === 'busy') tick();
}
