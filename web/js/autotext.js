// V5 글자 넣기: 프롬프트에 따옴표로 쓴 글자가 있으면 novelai.net처럼 베이스 맨 끝에 ", teXt: 글자"를 붙인다.
// 직접 Text: 를 써 두었으면 손대지 않는다. LlmKira/novelai-python(Apache-2.0)의 auto_text.py를 옮긴 것.
const USER = /(?:^|\s|[,.:[\]{}、。])text:(?!:)/i;
const AUTO = /(?:^|\s|[,.:[\]{}、。])teXt:(?!:)/;
const PAIRS = { '"': '"', '“': '”', '「': '」', "'": "'", '‘': '’' };
const CJK = /[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\uff00-\uff9f\u4e00-\u9faf\u3400-\u4dbf]/g;

export function quoted(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    const close = PAIRS[s[i]];
    // 작은따옴표는 낱말 앞에서만 여는 따옴표로 본다 (girl's 같은 글은 건너뛴다)
    if (!close || (s[i] === "'" && i > 0 && !/[\s,.]/.test(s[i - 1]))) { i++; continue; }
    const apo = close === "'" || close === '’';
    let j = i + 1;
    while (j < s.length && (s[j] !== close || (apo && j + 1 < s.length && /[\p{L}\p{N}]/u.test(s[j + 1])))) j++;
    if (j >= s.length) { i++; continue; }
    const t = s.slice(i + 1, j).trim();
    if (t) out.push(t);
    i = j + 1;
  }
  return out;
}
function byPosition(chars) {
  const rows = (cs) => {
    if (cs.length <= 1) return [cs];
    let cut = 1, gap = -1;
    for (let k = 1; k < cs.length; k++) { const d = cs[k].center.y - cs[k - 1].center.y; if (d > gap) { gap = d; cut = k; } }
    if (cs[cs.length - 1].center.y - cs[0].center.y <= 0.15 && gap <= 0.1) return [cs];
    return [...rows(cs.slice(0, cut)), ...rows(cs.slice(cut))];
  };
  return rows([...chars].sort((a, b) => a.center.y - b.center.y)).flatMap((r) => [...r].sort((a, b) => a.center.x - b.center.x));
}
function collect(base, chars, coords) {
  let groups = [quoted(base), ...(coords ? byPosition(chars) : chars).map((c) => quoted(c.prompt))];
  const flat = groups.flat().join('');
  if (flat && (flat.match(CJK) || []).length / flat.length > 0.3) groups = groups.map((g) => [...g].reverse());
  return groups.flat();
}
// '|'로 나눈 프롬프트면 첫 부분에만 붙인다 ('||'는 나누는 표시가 아니다)
function firstPart(s) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '|') continue;
    if (s[i + 1] === '|') { i++; continue; }
    return [s.slice(0, i), s.slice(i)];
  }
  return [s, ''];
}
export function applyAutoText(prompt, chars = [], coords = false) {
  if (USER.test(prompt) || chars.some((c) => USER.test(c.prompt))) return prompt;
  const [first, rest] = firstPart(prompt);
  const texts = collect(first, chars, coords);
  if (!texts.length) return prompt;
  const head = first.replace(/[\s,]+$/, '');
  return `${head}${head ? ', ' : ''}teXt: ${texts.join('\n\n')}${rest}`;
}
// 그림에서 프롬프트를 불러올 때: 자동으로 붙은 글자 부분만 뗀다
export function stripAutoText(prompt) {
  const [first, rest] = firstPart(prompt);
  const m = AUTO.exec(first);
  if (!m) return prompt;
  return first.slice(0, m.index).replace(/[\s,]+$/, '') + rest;
}
// 다른 태그를 뒤에 더 붙일 때: 자동으로 붙은 글자 앞에 넣는다 (글자로 읽히지 않게)
export function addBeforeText(prompt, suffix) {
  const trim = (t) => String(t).replace(/[,\s]+$/, '');
  const m = AUTO.exec(prompt);
  return m ? `${trim(prompt.slice(0, m.index))}${suffix} ${prompt.slice(m.index).replace(/^[,\s]+/, '')}` : trim(prompt) + suffix;
}
