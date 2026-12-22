// 커버 화면 맞춤: Z 플립5 이후의 네모난 커버 화면(Flex Window)처럼 작고 정사각형에 가까운 화면에서 켜면
// html에 cover를 붙여 잘리는 곳 없이 다시 배치한다. 폰 앱이면 모서리 둥글기와 카메라가 파고든 자리도 받아 비켜 간다.
import { native, Gen } from './platform.js';

const MODE = 'coverMode', PAD = 'coverPad';
export const coverMode = () => { try { return localStorage.getItem(MODE) || 'auto'; } catch { return 'auto'; } };
export const coverPad = () => { try { return Number(localStorage.getItem(PAD)) || 0; } catch { return 0; } };
let info = null, timer = 0;
const listeners = new Set();
export const onCover = (fn) => listeners.add(fn);

// 키보드가 올라와도 바뀌지 않게 창이 아니라 화면 크기로 본다
export function screenSize() {
  if (info?.sw && info?.sh && info.density) return [Math.round(info.sw / info.density), Math.round(info.sh / info.density)];
  return [Math.round(screen.width || innerWidth), Math.round(screen.height || innerHeight)];
}
export function looksCover() {
  const [w, h] = screenSize(), a = Math.min(w, h), b = Math.max(w, h);
  return b <= 640 && a >= 240 && b / a <= 1.3;
}
export const isCover = () => document.documentElement.classList.contains('cover');

function apply() {
  const mode = coverMode(), on = mode === 'on' || (mode === 'auto' && looksCover());
  const root = document.documentElement, was = isCover();
  root.classList.toggle('cover', on);
  let t = 0, b = 0, l = 0, r = 0;
  if (info?.density) {
    const d = info.density, W = info.w, H = info.h;
    for (const c of info.cuts || []) {
      if (c.b <= 0 || c.t >= H || c.r <= 0 || c.l >= W) continue;   // 웹뷰 밖(상태 표시줄 안)
      const ch = (c.b - c.t) / d, cw = (c.r - c.l) / d;
      const bottom = c.b >= H - 2, top = c.t <= 2, left = c.l <= 2, right = c.r >= W - 2;
      // 모서리에 걸친 카메라는 덜 잃는 쪽(보통 위·아래)으로 비킨다
      if (bottom && (ch <= cw || !(left || right))) b = Math.max(b, (H - c.t) / d);
      else if (top && (ch <= cw || !(left || right))) t = Math.max(t, c.b / d);
      else if (left) l = Math.max(l, c.r / d);
      else if (right) r = Math.max(r, (W - c.l) / d);
    }
    t = Math.max(t, (info.it || 0) / d); b = Math.max(b, (info.ib || 0) / d);
    // 둥근 모서리: 반지름의 약 30% 안쪽이면 잘리지 않는다
    if (on) { const k = info.corners || {}; t = Math.max(t, Math.max(k.tl || 0, k.tr || 0) * 0.3 / d); b = Math.max(b, Math.max(k.bl || 0, k.br || 0) * 0.3 / d); }
  }
  if (on) b += coverPad();
  const px = (v) => `${Math.round(v)}px`;
  root.style.setProperty('--cv-t', px(t)); root.style.setProperty('--cv-b', px(b));
  root.style.setProperty('--cv-l', px(l)); root.style.setProperty('--cv-r', px(r));
  if (was !== on) listeners.forEach((fn) => { try { fn(on); } catch { /* 무시 */ } });
}
async function measure() {
  if (native) { try { info = await Gen.screen(); } catch { info = null; } }
  apply();
}
export function setCover(mode, pad) {
  try { if (mode) localStorage.setItem(MODE, mode); if (pad !== undefined) localStorage.setItem(PAD, String(Math.max(0, Math.min(160, pad)))); } catch { /* 없음 */ }
  apply();
}
export function initCover() {
  apply();
  measure();
  const later = () => { clearTimeout(timer); timer = setTimeout(measure, 250); };
  addEventListener('resize', later);
  screen.orientation?.addEventListener?.('change', later);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later(); });
}
