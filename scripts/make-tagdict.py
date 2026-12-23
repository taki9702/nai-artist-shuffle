# 단부루 태그 CSV(검색통합_전체.csv)에서 '태그 사전' 모드용 web/data/tagdict.json을 만든다.
# 사용: python3 -I scripts/make-tagdict.py <검색통합_전체.csv> web/data/tagdict.json
# 일반 태그(종류 일반·V5신규)만 넣는다. 큰 탭 = 대분류, 안쪽 묶음 = 소분류.
# 대분류가 비었으면 '미분류', 소분류가 비었으면 '기타'.
# 큰 탭은 태그 수가 많은 순(미분류는 맨 끝), 소분류는 CSV에 처음 나온 순, 태그는 V5게시물(없으면 V4) 많은 순.
# 결과: {"v":1, "big":[이름…], "sub":[[큰탭 번호, 이름]…], "t":[[태그, 한글명, 소분류 번호, 검색키워드]…]}
import csv, json, os, sys
from collections import Counter

src, out = sys.argv[1], sys.argv[2]
try:
    with open(src, encoding='utf-8-sig') as fh:
        rows = list(csv.DictReader(fh))
except UnicodeDecodeError:
    with open(src, encoding='cp949') as fh:
        rows = list(csv.DictReader(fh))
need = {'태그', '한글명', '종류', '대분류', '소분류', 'V5게시물', 'V4게시물', '검색키워드'}
miss = need - set(rows[0].keys() if rows else [])
if miss:
    sys.exit(f'CSV에 없는 열: {", ".join(sorted(miss))}')

def n(v):
    try: return int(v or 0)
    except ValueError: return 0

items, seen = [], set()
for r in rows:
    if r['종류'].strip() not in ('일반', 'V5신규'):
        continue
    tag = r['태그'].strip()
    if not tag or tag in seen:
        continue
    seen.add(tag)
    big = r['대분류'].strip() or '미분류'
    sub = r['소분류'].strip() or '기타'
    kor = r['한글명'].strip()
    if kor == tag: kor = ''
    kw = ', '.join(k.strip() for k in r['검색키워드'].split(',') if k.strip() and k.strip() != kor)[:60]
    items.append((big, sub, tag, kor, kw, n(r['V5게시물']) or n(r['V4게시물'])))

cnt = Counter(x[0] for x in items)
bigs = sorted(cnt, key=lambda b: (b == '미분류', -cnt[b]))
subs = []
for x in items:
    if (x[0], x[1]) not in subs: subs.append((x[0], x[1]))
subs.sort(key=lambda s: bigs.index(s[0]))
si = {s: i for i, s in enumerate(subs)}
items.sort(key=lambda x: (si[(x[0], x[1])], -x[5]))
data = {'v': 1, 'big': bigs, 'sub': [[bigs.index(b), s] for b, s in subs],
        't': [[tag, kor, si[(big, sub)], kw] for big, sub, tag, kor, kw, _ in items]}
with open(out, 'w', encoding='utf-8') as fh:
    json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
print(len(items), 'tags', len(bigs), 'big', len(subs), 'sub', os.path.getsize(out) // 1024, 'KB')
for b in bigs:
    print(f'{b} {cnt[b]}: ' + ', '.join(f'{s} {sum(1 for x in items if x[0] == b and x[1] == s)}' for bb, s in subs if bb == b))
