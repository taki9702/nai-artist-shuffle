// NAI V4·V4.5·V5 프롬프트가 쓰는 T5 토큰 수 세기 (상황 뽑기의 토큰 게이지).
// web/data/t5vocab.json: T5 v1.1 SentencePiece(Unigram) 어휘와 점수 (Google, Apache-2.0).
// 글자 정리(NFKC, 오른쪽 공백 지우기, 띄어쓰기마다 ▁) 후 단어마다 점수가 가장 큰 조각 나누기(Viterbi)로 센다.
// NAI 가중치 문법(1.2:: … ::, { }, [ ])은 모델에 들어가지 않으므로 빼고 센다.
let VOCAB = null, MAXLEN = 1, UNK = -23.6, loading = null;

export function loadT5() {
  if (VOCAB) return Promise.resolve(true);
  if (!loading) loading = fetch('data/t5vocab.json').then((r) => r.json()).then((d) => {
    VOCAB = new Map();
    for (let i = 0; i < d.p.length; i++) { VOCAB.set(d.p[i], d.s[i]); if (d.p[i].length > MAXLEN) MAXLEN = d.p[i].length; }
    UNK = d.min - 10;
    return true;
  }).catch((e) => { loading = null; throw e; });
  return loading;
}
export const t5Ready = () => !!VOCAB;

// 한 단어(앞에 ▁가 붙은)를 조각 몇 개로 나누는지
function pieces(word) {
  const n = word.length;
  const best = new Float64Array(n + 1).fill(-Infinity), cnt = new Int32Array(n + 1), unk = new Uint8Array(n + 1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === -Infinity) continue;
    let hit = false;
    for (let l = 1; l <= MAXLEN && i + l <= n; l++) {
      const s = VOCAB.get(word.slice(i, i + l));
      if (s === undefined) continue;
      if (l === 1) hit = true;
      const v = best[i] + s;
      if (v > best[i + l]) { best[i + l] = v; cnt[i + l] = cnt[i] + 1; unk[i + l] = 0; }
    }
    if (!hit) {  // 어휘에 없는 글자 한 개 = <unk> (연달아 나오면 하나로 친다)
      const v = best[i] + UNK;
      if (v > best[i + 1]) { best[i + 1] = v; cnt[i + 1] = cnt[i] + (unk[i] ? 0 : 1); unk[i + 1] = 1; }
    }
  }
  return cnt[n];
}

export function stripWeights(text) {
  return String(text || '').replace(/-?\d*\.?\d+::/g, ' ').replace(/::/g, ' ').replace(/[{}[\]]/g, '');
}

// 토큰 수 (끝 표시 </s>는 빼고). 어휘를 아직 안 읽었으면 null.
export function countT5(text) {
  if (!VOCAB) return null;
  let s = stripWeights(text).normalize('NFKC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  s = s.replace(/[\t\n\r]/g, ' ').replace(/\s+$/, '').replace(/ {2,}/g, '▁');
  if (!s.trim()) return 0;
  let n = 0;
  for (const w of s.split(' ')) if (w) n += pieces(`▁${w}`);
  return n;
}
