// 정밀 레퍼런스(Precise Reference): 요청에 들어갈 값과 그림 크기 맞추기.
// V5(2026-11-24~): 캐릭터·스타일·캐릭터+스타일·의상, '같은 의상 우선', 세기 0~5(직접 치면 음수·5 초과도), Fidelity 없음.
// V4.5: 의상 없음, 세기 0~1, Fidelity 있음. V4 이하: 없음. V5 인페인트: 아직 지원 안 함. Medium: High로 바뀐다.
// 값의 근거: novelai.net 웹 요청 실측(Saltmu/nai-tagdeck docs/novelai-api.md), LlmKira/novelai-python 0.9.3, Mooshieblob1/MooshieUI.
export const REF_KINDS = [['char', '캐릭터', '생김새를 따라가요'], ['cs', '캐릭터+스타일', '생김새와 그림체를 같이'], ['style', '스타일', '그림체만 따라가요'], ['outfit', '의상', '옷만 따라가요 (V5)']];
export const REF_MAX = 16;
export const REF_ANLAS = 5;   // 한 장마다, 생성할 때마다 (Opus 무료 범위여도 든다)

const is5 = (m) => /^nai-diffusion-5/.test(String(m || ''));
const is45 = (m) => /^nai-diffusion-4-5/.test(String(m || ''));
export const refMode = (model) => (/^nai-diffusion-5.*inpainting/.test(String(model || '')) ? '' : is5(model) ? 'v5' : is45(model) ? 'v45' : '');
// 지금 모델에서 실제로 보내는 레퍼런스
export function activeRefs(refs, model) {
  const mode = refMode(model);
  if (!mode || !Array.isArray(refs)) return [];
  return refs.filter((r) => r && r.on !== false && (mode === 'v5' || r.kind !== 'outfit')).slice(0, REF_MAX);
}
// 웹 기본값: '같은 의상 우선'은 캐릭터+스타일이면 켜짐, 캐릭터면 꺼짐
export const defaultSame = (kind) => kind === 'cs';
export function describe(r, mode) {
  if (r.kind === 'style') return 'style';
  if (r.kind === 'outfit') return 'costume';
  const same = r.same ?? defaultSame(r.kind);
  if (r.kind === 'cs') return mode === 'v5' && !same ? 'character&style_anyoutfit' : 'character&style';
  return mode === 'v5' && same ? 'character_mainoutfit' : 'character';
}
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);

// V4.5는 0~1까지만
export const strengthOf = (r, mode) => { const v = num(r.strength, 1); return mode === 'v45' ? Math.min(1, Math.max(0, v)) : v; };

const keys = new Map();   // 같은 그림이면 같은 키 (서버 캐시용, 앱을 켤 때마다 새로)
function cacheKey(id, mode) {
  const k = `${id}|${mode}`;
  if (!keys.has(k)) keys.set(k, [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join(''));
  return keys.get(k);
}
export const partName = (i) => `director_ref_${i}`;
// 그림은 multipart의 director_ref_N 파트로 따로 보내고, JSON에는 파트 이름만 적는다.
export function addRefs(parameters, refs, model) {
  const mode = refMode(model);
  const list = activeRefs(refs, model);
  if (!list.length) return list;
  parameters.director_reference_images_cached = list.map((r, i) => ({ cache_secret_key: cacheKey(r.id, mode), data: partName(i) }));
  parameters.director_reference_descriptions = list.map((r) => ({ caption: { base_caption: describe(r, mode), char_captions: [] }, legacy_uc: false }));
  parameters.director_reference_strength_values = list.map((r) => strengthOf(r, mode));
  parameters.director_reference_secondary_strength_values = list.map((r) => (mode === 'v5' ? 0 : Math.round((1 - num(r.fidelity, 1)) * 100) / 100));
  parameters.director_reference_information_extracted = list.map(() => 1);
  return list;
}

// ---------------------------------------------------------------- 그림 크기 맞추기
// V5: 비율이 가장 가까운 칸(97개)에 꽉 차게 키우고 가운데를 자른다. V4.5: 세 가지 크기 중 하나에 맞추고 남는 곳은 검게.
const HALF = [
  ...[4096, 4032, 3968, 3904, 3840, 3776, 3712, 3648, 3584, 3520, 3456, 3392, 3328].map((h) => [256, h]),
  ...[3264, 3200, 3136, 3072, 3008, 2944, 2880, 2816, 2752].map((h) => [320, h]),
  ...[2688, 2624, 2560, 2496, 2432, 2368].map((h) => [384, h]), ...[2304, 2240, 2176, 2112].map((h) => [448, h]),
  ...[2048, 1984, 1920, 1856].map((h) => [512, h]), ...[1792, 1728, 1664].map((h) => [576, h]),
  [640, 1600], [640, 1536], [704, 1472], [704, 1408], [768, 1344], [768, 1280], [832, 1216], [896, 1152], [960, 1088],
];
export const V5_BUCKETS = [...HALF, [1024, 1024], ...HALF.slice().reverse().map(([w, h]) => [h, w])];
export const V45_SIZES = [[1024, 1536], [1536, 1024], [1472, 1472]];
const closest = (list, f) => list.reduce((a, b) => (f(b) < f(a) ? b : a));
export const v5Bucket = (w, h) => closest(V5_BUCKETS, ([a, b]) => Math.abs(Math.log(w / h) - Math.log(a / b)));
export const v45Size = (w, h) => closest(V45_SIZES, ([a, b]) => Math.abs(w / h - a / b));
export function fitRect(w, h, mode) {
  const [cw, ch] = mode === 'v5' ? v5Bucket(w, h) : v45Size(w, h);
  const k = mode === 'v5' ? Math.max(cw / w, ch / h) : Math.min(cw / w, ch / h);
  const dw = Math.round(w * k), dh = Math.round(h * k);
  return { cw, ch, dx: Math.round((cw - dw) / 2), dy: Math.round((ch - dh) / 2), dw, dh };
}
export async function prepareRef(blob, mode) {
  const bmp = await createImageBitmap(blob);
  // NAI 그림은 투명도 맨 끝자리에 생성 정보를 숨겨 둔다(254·255). 진짜로 투명한 곳이 없으면 투명도를 버려서 그 정보도 없앤다.
  let clear = false;
  if (mode === 'v5') {
    const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const t = document.createElement('canvas');
    t.width = Math.max(1, Math.round(bmp.width * k)); t.height = Math.max(1, Math.round(bmp.height * k));
    const x = t.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, t.width, t.height);
    const d = x.getImageData(0, 0, t.width, t.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { clear = true; break; }
  }
  const { cw, ch, dx, dy, dw, dh } = fitRect(bmp.width, bmp.height, mode);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d', { alpha: clear });
  if (!clear) { g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch); }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, dx, dy, dw, dh);
  bmp.close?.();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('레퍼런스 그림을 준비하지 못했어요'))), 'image/png'));
}

// 세기 막대: 가운데가 1, 오른쪽 끝이 5 (novelai.net과 같다)
export const barToStrength = (t, max) => Math.round((max <= 1 ? t * max : t <= 0.5 ? t * 2 : 1 + (t - 0.5) * 2 * (max - 1)) * 20) / 20;
export const strengthToBar = (v, max) => { const x = Math.min(max, Math.max(0, num(v, 1))); return max <= 1 ? x / max : x <= 1 ? x / 2 : 0.5 + (x - 1) / (max - 1) / 2; };
