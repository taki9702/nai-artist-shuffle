// Pixel Snap: 생성한 도트 그림의 흐트러진 칸을 반듯한 격자로 맞춘다. 폰 안에서 처리해서 Anlas가 들지 않는다.
// NAI의 Pixel Snap과 같은 일을 하지만 직접 만든 방식이라 결과가 똑같지는 않다.
function profiles({ data, width: w, height: h }) {
  const gx = new Float64Array(w), gy = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x) gx[x] += Math.abs(data[i] - data[i - 4]) + Math.abs(data[i + 1] - data[i - 3]) + Math.abs(data[i + 2] - data[i - 2]);
      if (y) { const j = i - w * 4; gy[y] += Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]); }
    }
  }
  return [gx, gy];
}
// 칸 크기: 격자선 자리는 변화가 크고 그 사이는 잔잔해야 한다.
// 실제 칸의 2배·3배 간격은 사이에도 선이 있으므로, 사이 자리(1/2, 1/3, 1/4)의 변화량을 빼면 걸러진다.
function comb(g, s, o) {
  let sum = 0, n = 0;
  for (let p = o; p < g.length; p += s) { const k = Math.round(p); if (k > 0 && k < g.length) { sum += Math.max(g[k], (g[k - 1] || 0) * 0.8, (g[k + 1] || 0) * 0.8); n++; } }
  return n ? sum / n : 0;
}
function score(g, s) {
  let best = 0, off = 0;
  for (let o = 0; o < s; o += 0.5) { const v = comb(g, s, o); if (v > best) { best = v; off = o; } }
  return [best, off];
}
function contrast(g, s) {
  const [v, o] = score(g, s);
  const at = s >= 8 ? [1 / 2, 1 / 3, 2 / 3, 1 / 4, 3 / 4] : s >= 5 ? [1 / 2, 1 / 3, 2 / 3] : [1 / 2];
  return v - Math.max(...at.map((f) => comb(g, s, (o + s * f) % s)));
}
// 강한 윤곽선 몇 개에 끌려가지 않게, 주변 평균에 견준 값으로 바꾸고 4배에서 자른다
function level(g) {
  const sum = new Float64Array(g.length + 1);
  for (let i = 0; i < g.length; i++) sum[i + 1] = sum[i] + g[i];
  const eps = (sum[g.length] / g.length) * 0.05 + 1e-6;
  return g.map((v, i) => { const a = Math.max(0, i - 32), b = Math.min(g.length, i + 33); return Math.min(4, v / ((sum[b] - sum[a]) / (b - a) + eps)); });
}
export function detectCell(img) {
  const [gx, gy] = profiles(img).map(level);
  const side = Math.max(img.width, img.height);
  const max = Math.min(48, Math.min(img.width, img.height) / 8);
  let best = { size: 8, v: -Infinity };
  // 칸이 작을수록 조금만 틀려도 끝에서 어긋나므로 촘촘하게 살핀다
  for (let s = 3; s <= max; s += (s * s) / (2 * side)) {
    const v = contrast(gx, s) + contrast(gy, s);
    if (v > best.v) best = { size: s, v };
  }
  const size = Math.round(best.size * 100) / 100;
  const rough = roughness(img, size);
  return { size, sure: best.v > 0.2 && rough < 0.12, v: best.v, rough };
}
// 칸 가운데가 얼마나 고르지 않은지 (0 = 칸마다 한 색). 도트 그림이면 작다.
function roughness({ data: d, width: W, height: H }, s) {
  const r = Math.max(1, Math.round(s * 0.25));
  const lum = (x, y) => { const i = (y * W + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1; };
  const [ox, oy] = profiles({ data: d, width: W, height: H }).map((g) => score(level(g), s)[1]);
  let diff = 0, n = 0, sum = 0, sq = 0;
  for (let cy = oy + s / 2; cy + r < H; cy += s) for (let cx = ox + s / 2; cx + r < W; cx += s) {
    const x = Math.round(cx), y = Math.round(cy);
    if (x - r < 0 || y - r < 0) continue;
    const c = lum(x, y);
    diff += ((lum(x - r, y - r) - c) ** 2 + (lum(x + r, y - r) - c) ** 2 + (lum(x - r, y + r) - c) ** 2 + (lum(x + r, y + r) - c) ** 2) / 4;
    sum += c; sq += c * c; n++;
  }
  const v = n ? sq / n - (sum / n) ** 2 : 0;
  return v > 1 ? diff / n / v : 1;
}
// 격자선: 일정 간격으로 걷되, 가까이에 뚜렷한 경계가 있으면 거기에 맞춘다 (생성한 도트는 칸 크기가 조금씩 흔들린다)
function cuts(g, s) {
  const [, o] = score(g, s);
  const lim = g.reduce((a, b) => a + b, 0) / g.length;
  const r = Math.max(1, Math.floor(s * 0.3));
  const out = [0];
  let p = o > s * 0.4 ? o : o + s;
  while (p < g.length - s * 0.4) {
    let b = Math.round(p), v = -1;
    for (let k = Math.max(out[out.length - 1] + 1, Math.round(p) - r); k <= Math.min(g.length - 1, Math.round(p) + r); k++) { const e = g[k] * (1 - 0.35 * Math.abs(k - p) / (r + 1)); if (e > v) { v = e; b = k; } }
    const at = v > lim * 1.3 ? b : Math.round(p);
    if (at > out[out.length - 1]) out.push(at);
    p = (v > lim * 1.3 ? p * 0.4 + b * 0.6 : p) + s;
  }
  out.push(g.length);
  return out;
}
export function pixelSnap(img, { size = 0, colors = 0 } = {}) {
  const cell = size || detectCell(img).size;
  const [gx, gy] = profiles(img);
  const cx = cuts(gx, cell), cy = cuts(gy, cell);
  const w = cx.length - 1, h = cy.length - 1, d = img.data, W = img.width;
  const out = new Uint8ClampedArray(w * h * 4);
  const bins = new Map();
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const pw = cx[c + 1] - cx[c], ph = cy[r + 1] - cy[r];
      const mx = pw >= 4 ? Math.floor(pw * 0.2) : 0, my = ph >= 4 ? Math.floor(ph * 0.2) : 0;
      bins.clear();
      let top = null;
      // 칸 가운데에서 가장 많은 색 (평균을 내면 경계가 흐려진다)
      for (let y = cy[r] + my; y < cy[r + 1] - my; y++) for (let x = cx[c] + mx; x < cx[c + 1] - mx; x++) {
        const i = (y * W + x) * 4;
        const k = d[i + 3] < 128 ? -1 : (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4;
        let b = bins.get(k);
        if (!b) bins.set(k, b = [0, 0, 0, 0]);
        b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2];
        if (!top || b[0] > top[0]) { top = b; top.clear = k === -1; }
      }
      const j = (r * w + c) * 4;
      if (top && !top.clear) { out[j] = top[1] / top[0]; out[j + 1] = top[2] / top[0]; out[j + 2] = top[3] / top[0]; out[j + 3] = 255; }
    }
  }
  if (colors) reduce(out, colors);
  return { width: w, height: h, data: out, cell };
}
// 색 수 줄이기 (k-평균)
function reduce(px, k) {
  const pts = [];
  for (let i = 0; i < px.length; i += 4) if (px[i + 3]) pts.push(i);
  if (!pts.length) return;
  const dist = (i, c) => (px[i] - c[0]) ** 2 * 0.9 + (px[i + 1] - c[1]) ** 2 * 1.2 + (px[i + 2] - c[2]) ** 2 * 0.7;
  const cs = [[px[pts[0]], px[pts[0] + 1], px[pts[0] + 2]]];
  const near = new Float64Array(pts.length).fill(Infinity);
  while (cs.length < k) {
    let far = 0, fi = -1;
    const c = cs[cs.length - 1];
    pts.forEach((i, n) => { near[n] = Math.min(near[n], dist(i, c)); if (near[n] > far) { far = near[n]; fi = i; } });
    if (far < 12) break;
    cs.push([px[fi], px[fi + 1], px[fi + 2]]);
  }
  const who = new Int32Array(pts.length);
  for (let t = 0; t < 8; t++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    pts.forEach((i, n) => { let b = 0, v = Infinity; cs.forEach((c, m) => { const e = dist(i, c); if (e < v) { v = e; b = m; } }); who[n] = b; const s = sum[b]; s[0] += px[i]; s[1] += px[i + 1]; s[2] += px[i + 2]; s[3]++; });
    sum.forEach((s, m) => { if (s[3]) cs[m] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  pts.forEach((i, n) => { const c = cs[who[n]]; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; });
}
