# 작가 도감용 web/data/artists.json을 만든다.
# 사용: python3 -I scripts/make-artists.py <nax 작가 목록 artists.json> web/data/tags.json web/data/artists.json
# 항목: [작가, 그림 종류(1 자유 프롬프트 · 2 고정 캐릭터 · 4 남성, 0 그림 없음), 단부루 게시물 수(0 = 200개 미만이거나 모름)]
# 그림과 작가 목록: NovelAI Tag Experiments (https://nax.moe) by Zelest, CC BY 4.0
import json, sys
src, tags, out = sys.argv[1:4]
d = json.load(open(src, encoding='utf-8'))
cnt = {t[0][7:]: t[2] for t in json.load(open(tags, encoding='utf-8')) if t[3] == 1 and t[0].startswith('artist:')}
rows = {}
for r in d['rows']:
    f = (1 if r[1] is not None else 0) | (2 if r[3] is not None else 0) | (4 if r[5] is not None else 0)
    rows[r[0]] = [r[0], f, cnt.get(r[0], 0)]
for t, n in cnt.items():
    rows.setdefault(t, [t, 0, n])
key = lambda r: (0 if 'a' <= r[0][0].lower() <= 'z' else -1, r[0].lower())
res = sorted(rows.values(), key=key)
json.dump({'collected': d['collected'], 'source': 'NovelAI Tag Experiments (nax.moe) by Zelest, CC BY 4.0', 'rows': res}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(res), 'artists', sum(1 for r in res if not r[1]), 'without image', sum(1 for r in res if not r[2]), 'under 200 posts')
