// 폰끼리 옮기기 화면: [보내기]는 QR을 띄우고 기다리고, [받기]는 카메라로 QR을 찍어 이어진다.
// 두 폰은 핫스팟이나 같은 와이파이로 직접 이어진다(TransferPlugin). 인터넷은 쓰지 않는다.
import { native, Transfer, toBase64, fromBase64, keepAwake } from './platform.js';
import { sender, receive } from './merge.js';
import qrcode from './vendor/qrcode.js';
import jsQR from './vendor/jsqr.js';

const MARK = 'NAISUP1';
let C = null, h = null;
const T = { mode: null, note: '', phase: '', p: null, addrs: '', port: 0, key: '', timer: 0, stream: null, scan: 0, listen: null, drop: null, run: 0 };
const num = (n) => Number(n || 0).toLocaleString('ko-KR');
const mb = (n) => (n / 1048576 >= 1000 ? `${(n / 1073741824).toFixed(1)}GB` : `${Math.max(1, Math.round(n / 1048576))}MB`);
// 앱(폰)에서는 플러그인, 시험할 때는 시험용 연결을 쓴다
const net = () => (globalThis.__mock && globalThis.__transfer) || (native ? Transfer : null);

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
  Object.assign(T, { mode, note: '', phase: mode === 'send' ? 'qr' : 'scan', p: null, addrs: '' });
  T.run++;
  keepAwake(true);
  draw();
  if (mode === 'send') startSend(); else startScan();
}
async function close() {
  const reload = T.phase === 'done' && T.mode === 'take';
  T.run++;
  T.mode = null;
  clearInterval(T.timer);
  stopCam();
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
    T.key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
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
    // 받다가 끊기면 QR로 돌아가 다시 찍을 수 있게 한다
    T.drop = n.addListener('drop', () => { if (T.run === run && T.phase === 'busy') { T.phase = 'qr'; draw(); } });
    T.port = (await n.serve({ key: T.key })).port;
    const look = async () => {
      const list = (await n.addresses()).list || [];
      if (T.run !== run || T.phase !== 'qr' || T.addrs === list.join(',')) return;
      T.addrs = list.join(',');
      draw();
    };
    await look();
    if (T.run === run) T.timer = setInterval(() => look().catch(() => {}), 1500);
  } catch (e) { if (T.run === run) { T.phase = 'fail'; T.note = String(e?.message || e); draw(); } }
}
function qrCanvas(text) {
  const q = qrcode(0, 'M');
  q.addData(text, 'Alphanumeric');   // 숫자·대문자만 써서 칸이 큼직하다
  q.make();
  const n = q.getModuleCount(), k = 8, pad = 4, c = h('canvas', { class: 'tr-qr', 'aria-label': '받는 폰으로 찍을 QR', role: 'img' });
  c.width = c.height = (n + pad * 2) * k;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let i = 0; i < n; i++) if (q.isDark(r, i)) x.fillRect((i + pad) * k, (r + pad) * k, k, k);
  return c;
}

// ---------------------------------------------------------------- 받기
function stopCam() {
  clearTimeout(T.scan);
  for (const t of T.stream?.getTracks() || []) t.stop();
  T.stream = null;
}
async function startScan() {
  const run = T.run;
  T.phase = 'scan';
  draw();
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (T.run !== run) { for (const t of s.getTracks()) t.stop(); return; }
    T.stream = s;
  } catch {
    if (T.run !== run) return;
    T.phase = 'fail';
    T.note = '카메라를 켜지 못했어요. 폰 설정 → 애플리케이션 → NAI 서포터 → 권한에서 카메라를 허용해 주세요.';
    draw();
    return;
  }
  const v = document.querySelector('.tr-cam');
  v.srcObject = T.stream;
  v.play().catch(() => {});
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  let turn = 0;
  const look = () => {
    if (T.run !== run || T.phase !== 'scan') return;
    if (v.videoWidth) {
      // 크기를 바꿔 가며 읽는다: 줄이면 잡티가 뭉개지고, 원래 크기는 멀리 있는 QR에 좋다
      const k = Math.min(1, [800, 540, 1280][turn++ % 3] / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      x.drawImage(v, 0, 0, c.width, c.height);
      const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
      const m = r?.data?.split(':');
      if (m?.[0] === MARK && m.length === 4) { stopCam(); take(m); return; }
    }
    T.scan = setTimeout(look, 120);
  };
  look();
}
async function take([, port, key, addrs]) {
  const run = T.run, n = net();
  T.phase = 'busy';
  T.p = { stage: '연결하는 중' };
  draw();
  try {
    try { await n.connect({ addrs: addrs.split('/'), port: Number(port), key: key.toLowerCase() }); } catch { throw new Error('보내는 폰을 찾지 못했어요. 한 폰의 핫스팟에 다른 폰이 연결돼 있는지 확인하고 다시 찍어 주세요.'); }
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
    qr: () => (T.addrs
      ? [qrCanvas([MARK, T.port, T.key.toUpperCase(), T.addrs.replaceAll(',', '/')].join(':')), h('p', {}, '받는 폰에서 [받기]를 누르고 이 QR을 찍어 주세요.')]
      : [h('p', { class: 'tr-big' }, '먼저 두 폰을 연결해 주세요'), h('p', {}, '한 폰에서 핫스팟을 켜고 다른 폰의 와이파이를 거기에 연결하면 여기에 QR이 떠요.')]),
    scan: () => [h('video', { class: 'tr-cam', playsinline: true, muted: true }), h('p', {}, '보내는 폰의 QR을 화면에 담아 주세요.')],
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
