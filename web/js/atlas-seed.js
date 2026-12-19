// 작가 도감 노트의 기본 내용. 처음 켤 때 한 번 들어가고, 그 뒤로는 사용자 것이다(고치거나 지운 것을 되돌리지 않는다).
// SEED_VERSION을 올리면 새로 생긴 id만 더 들어간다.
// [id, 폴더, 제목, 프롬프트, 네거티브, 설명, 출처]
// 퀄리티: 공유 글의 프롬프트에서 작가 태그·nsfw·인원 태그는 뺐다. 설명의 '원문'은 글의 태그 그대로, '조합'은 여러 글을 보고 엮은 것.
export const SEED_VERSION = 1;

const SRC = {
  semi: ['아카라이브 「v5, 반실사)) 드디어 그림체 80% 만들어진거같다.」', 'https://arca.live/b/aiart/184447883'],
  share: ['아카라이브 「V5 그림체 공유」', 'https://arca.live/b/aiart/180827467'],
  single: ['아카라이브 「NAI V5 단일작가 그림체 및 세팅 공유」', 'https://arca.live/b/aiart/180836545'],
  one: ['아카라이브 「NAI V5 작태 하나 공유」', 'https://arca.live/b/aiart/180667570'],
  cg: ['아카라이브 「NAI V5 그림체 공유」', 'https://arca.live/b/aiart/180640984'],
  guide: ['아카라이브 「[V5 미반영] AI 그림 기초 가이드 + 그림체 1,000+@ 종」', 'https://arca.live/b/aiart/159947900'],
  teaser: ['아카라이브 「NAI V5 티저이미지 프롬프트 공개됨」', 'https://arca.live/b/aiart/175610298'],
  llm: ['아카라이브 「AI에게 이미지 프롬을 짜게 하는 프롬」', 'https://arca.live/b/aiart/156119602'],
  citrus: ['note 「A Review of How to Use NovelAI V5」 シトラス', 'https://note.com/aiillust000/n/n239e76e3d07d'],
  citrus2: ['note 「[NovelAI V5] A Collection of Potentially Useful Prompts 1」 シトラス', 'https://note.com/aiillust000/n/n002d479adf7a'],
  intro: ['note 「Introduction to Art Style Prompts for NovelAI」', 'https://note.com/legal_pansy7543/n/n9341f34ad921'],
  docs: ['NovelAI 공식 문서 「Add Quality Tags」', 'https://docs.novelai.net/en/image/qualitytags'],
  journal: ['NovelAI 공식 글 「NovelAI Diffusion V5 is here!」', 'https://journal.novelai.net/image-generation-novelai-diffusion-v5-is-here-c2df7c6b8d2d/'],
};

const Q = [
  // 실사 계열
  ['q-semi', '실사 계열', '반실사', '20::highres::, year 2025, 20::realistic::, 8::photorealistic::, 10::hyperrealistic ::, 10::high detail::, 10::high detail texture::, 4::sss::, 2::Path Tracing::, 10::very realistic skin, very realistic texture::, 10::fine Texture emphasis::, 2::masterpiece::, 2::very aesthetic, best quality, incredibly absurdres, absurdres::, 8::ultra high resolution::', '', '원문에서 작가·인원·nsfw만 뺌. 가중치가 아주 세서 작가 그림체를 덮을 수 있어요. 공통 네거티브에 realistic·3d가 있으면 빼세요.', 'semi'],
  ['q-semi2', '실사 계열', '반실사 (약하게)', 'year 2025, 1.5::realistic::, 0.8::photorealistic::, 1.2::realistic skin texture, subsurface scattering::, depthness, high complexity, very aesthetic, masterpiece', 'flat color, sketch', '조합. 위 글의 방향을 낮은 가중치로 옮긴 것. 작가 그림체를 남기고 싶을 때.', 'semi'],
  ['q-real', '실사 계열', '실사', 'photorealistic, ultra-detailed, 8k resolution, soft lighting, {realistic skin texture}, vivid colors', 'flat color, lineart, sketch', '원문 Realistic Style. 네거티브는 덧붙인 것.', 'intro'],
  ['q-real2', '실사 계열', '극실사 피부', 'photorealistic, realistic, 1.2::subsurface scattering, realistic skin texture::, 0.6::pores::, photo background, depth of field', 'flat color, lineart, shiny skin', '조합. 글에 따르면 pores를 높이면 나이 들어 보일 수 있어요.', 'guide'],
  ['q-share', '실사 계열', '화사한 사실풍', 'photorealistic, [[year 2026, year 2025, year 2024]], shiny skin, bright color, Color shadow, best illustration, novel illustration, highly detailed, detailed face, very aesthetic, masterpiece, official art, -1::blurry::, -2.5::artist collaboration ::', 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing', '원문에서 작가만 뺌(일부 태그는 글에서 확인되는 것만). 글 설정: 28스텝 · CFG 5 · 리스케일 0.5. 얼굴만 크게 나오면 3::full body:: 를 더하라고 해요.', 'share'],
  // 2D·애니 계열
  ['q-2d', '2D · 애니', '2D 애니풍 (선명한 선)', 'amazing quality, very aesthetic, high complexity, anime style illustration, thick lineart, anime coloring, vivid tone, -2::realistic::, -0.8::muted colors::', 'realistic, shiny skin, 2::muted colors::, chibi', '원문. 글쓴이 설명: 일러스트 느낌과 색의 선명함.', 'citrus'],
  ['q-cel', '2D · 애니', '셀 채색', 'anime coloring, cel shading, clean lines, hard edges, medium complexity, very aesthetic, masterpiece, -1::realistic::', 'realistic, soft shading', '조합. 명암 경계가 또렷한 애니 채색.', 'guide'],
  ['q-cap', '2D · 애니', '애니 방송 캡처풍', '1.2::anime screencap::, anime coloring, cel shading, flat color, medium complexity, very aesthetic', 'realistic, sketch', '조합. 공통 네거티브·프롬프트의 -1::flat color::와 부딪히니 있으면 빼세요.', 'guide'],
  ['q-flat', '2D · 애니', '플랫 · 낮은 복잡도', 'low complexity, flat color, limited palette, no lineart, very aesthetic, masterpiece', 'realistic, hatching (texture)', '조합. 글쓴이 설명: low complexity는 선 없는 그림에 가까운 질감.', 'citrus2'],
  ['q-ligne', '2D · 애니', '또렷한 윤곽 (리뉴 클레르)', '1.2::ligne claire::, clean lines, flat color, medium complexity, very aesthetic', 'sketch, jaggy lines', '조합. 선명한 윤곽선과 평면 색.', 'citrus2'],
  ['q-neonline', '2D · 애니', '네온 선화 · 임파스토', 'best quality, very aesthetic, high complexity, anime style illustration, 1.5::very thick lineart::, neon lineart, impasto, brush stroke', 'muted colors, sepia, realistic', '원문. 굵은 외곽선과 네온풍 색.', 'citrus'],
  ['q-webtoon', '2D · 애니', '웹툰풍', 'digital painting (medium), clean lines, soft cel shading, year 2025, high complexity, very aesthetic, masterpiece', 'realistic, sketch', '조합. 글에서 digital painting을 웹툰 느낌으로 설명.', 'guide'],
  ['q-one', '2D · 애니', '채도 살린 부드러운 채색', '-1::muted color, pale color::, 0.4::soft shading::, year 2025, year 2026, jaggy lines, depth of field, very aesthetic, masterpiece, no text', 'lowres, worst quality, bad quality, very displeasing, jpeg artifacts, scan artifacts, film grain, chromatic aberration, dithering, halftone, screentone, blurry', '원문에서 작가만 뺌, 네거티브는 앞부분만. 글 설정: 20스텝 · CFG 5 · 리스케일 0.4. 개성 강한 작가는 0.5 이하를 권해요.', 'one'],
  // 게임·일러스트
  ['q-gamecg', '게임 · 일러스트', '게임 CG풍', '2::game cg, detail coloring, commission::, 2::photoshop, commission, game cg::, 2::game cg, official style::, year 2024, year 2025', '', '원문에서 작가만 뺌.', 'cg'],
  ['q-vncg', '게임 · 일러스트', '비주얼노벨 CG', 'visual novel cg, high complexity, very aesthetic, masterpiece', '', '조합. V5에서 새로 생긴 태그.', 'journal'],
  ['q-depth', '게임 · 일러스트', '깊은 음영 일러스트', '1.2::depthness::, high complexity, dramatic shadows, best illustration, novel illustration, very aesthetic, masterpiece', '-', '조합. depthness는 음영을 깊게 하는 V5 새 태그.', 'journal'],
  ['q-thick', '게임 · 일러스트', '두꺼운 채색 (도전자용)', 'thick painting, realistic, masterpiece, aesthetic, highres, absurdres, best quality, very awa, no text, -3::simple illustration::, best illustration, novel illustration', '', '원문. V4.5 시절 글이라 V5에서는 다를 수 있어요.', 'llm'],
  ['q-general', '게임 · 일러스트', '일반용 (애니 · 셀)', 'anime style, cel shading, flat color, masterpiece, aesthetic, highres, absurdres, best quality, very awa, no text, -3::simple illustration::, best illustration, novel illustration', '', '원문. V4.5 시절 글이라 V5에서는 다를 수 있어요.', 'llm'],
  // 분위기·장르
  ['q-cyber', '분위기 · 장르', '사이버펑크풍', 'cyberpunk, neon glow, vibrant colors, futuristic cityscape, dynamic lighting, 8k resolution, masterpiece, best quality', '', '원문. 글쓴이 설명: 배경 요소가 강조되는 편.', 'intro'],
  ['q-cyber2', '분위기 · 장르', '사이버펑크풍 (V5 조합)', '1.2::cyberpunk::, neon theme, neon lights, high contrast, wet, reflection, high complexity, depthness, very aesthetic, masterpiece', 'muted colors, sepia', '조합. 배경은 배경 노트로 고르고 색·빛만 남긴 것.', 'guide'],
  ['q-retro', '분위기 · 장르', '레트로풍', 'faux retro artstyle, retro artstyle, film grain, 2000s (style), ligne claire, -1.5::flat color::', '', '원문. V4.5 시절 글. 공통 네거티브에 film grain·1990s (style)이 있으면 빼세요.', 'guide'],
  ['q-noir', '분위기 · 장르', '누아르', 'noir, high contrast, limited palette, dramatic shadows, film grain, high complexity, very aesthetic', 'colorful', '조합.', 'guide'],
  ['q-gothic', '분위기 · 장르', '고딕 · 다크', 'gothic, dark, 1.1::high contrast::, ominous, depthness, high complexity, very aesthetic, masterpiece', 'pastel colors', '조합.', 'guide'],
  ['q-dreamy', '분위기 · 장르', '몽환풍', 'dreamy, ethereal, soft shading, bloom, light particles, 0.8::pastel colors::, high complexity, very aesthetic, masterpiece', 'high contrast', '조합.', 'guide'],
  ['q-vapor', '분위기 · 장르', '베이퍼웨이브', 'vaporwave, neon theme, gradient, glitch, 2000s (style), very aesthetic', 'muted colors', '조합.', 'guide'],
  // 재료·질감
  ['q-wcp', '재료 · 질감', '수채 색연필 · 거친 선', '0.8::rough lines::, 0.4::jaggy lines, aliasing::, year 2025, watercolor pencil (medium), incredibly absurdres, very aesthetic, highres, masterpiece, best quality, amazing quality, best illustration, novel illustration, -1::artist collaboration, flat color, muted color, saturated, pale color, japanese text::, high complexity, depthness', 'lowres, artistic error, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, multiple views, logo, halftone, too many watermarks, negative space, blank page, @_@, mismatched pupils, glowing eyes, bad anatomy, cropped legs, one-hour drawing challenge', '원문에서 작가만 뺌. 글 설정: 14스텝 · CFG 4.5 · 리스케일 0.3.', 'single'],
  ['q-teaser', '재료 · 질감', '수채 · 연필 해칭 (공식 티저)', '1.5::traditional media, watercolor pencil (medium), watercolor effect, graphite (medium)::, hatching (texture)', '', '원문. NovelAI가 V5 티저 그림에 쓴 화풍 부분.', 'teaser'],
  ['q-water', '재료 · 질감', '맑은 수채화', '1.3::watercolor (medium)::, traditional media, soft edges, pale color, medium complexity, very aesthetic', 'hard edges, high contrast', '조합.', 'guide'],
  ['q-oil', '재료 · 질감', '유화풍', '1.3::oil painting (medium), impasto::, painterly, brush stroke, high complexity, depthness, very aesthetic', 'flat color, clean lines', '조합.', 'guide'],
  ['q-ink', '재료 · 질감', '잉크 · 펜화', 'ink (medium), nib pen (medium), hatching (texture), monochrome, high contrast, very aesthetic', 'colorful', '조합.', 'guide'],
  ['q-pixel', '재료 · 질감', '픽셀아트', '2::pixel art, dithering::', 'dithering', '원문. 공통 네거티브에 dithering이 있으면 빼세요.', 'guide'],
  ['q-impress', '재료 · 질감', '인상파 · 파스텔', 'best quality, masterpiece, ultra complexity, anime style illustration, thick lineart, impressionism, pastel colors, -3::realistic::', 'muted color', '원문에서 피규어·투명 배경 태그만 뺌.', 'citrus'],
  // 만화
  ['q-cover', '만화', '만화 표지풍', 'best quality, very aesthetic, medium complexity, anime style illustration, thick lineart, anime coloring, manga cover, -2::realistic::', 'realistic, muted color, chibi', '원문.', 'citrus'],
  ['q-mono', '만화', '흑백 만화 · 색 배경', 'best quality, very aesthetic, high complexity, anime style illustration, lineart, greyscale with colored background, 0.2::pale pink theme::, monochrome, comic style, halftone, border', 'realistic, shiny skin, muted color, chibi', '원문. 테두리가 싫으면 border를 빼세요.', 'citrus'],
  // 기본·보정
  ['q-std', '기본 · 보정', '공식 Standard', 'very aesthetic, masterpiece, no text', '', '원문. NAI의 Add Quality Tags Standard와 같은 문구(V5).', 'docs'],
  ['q-light', '기본 · 보정', '공식 Light', 'very aesthetic, amazing quality, no text', '', '원문. NAI의 Add Quality Tags Light와 같은 문구(V5).', 'docs'],
  ['q-soft', '기본 · 보정', '쨍한 색 가라앉히기', '0.7::vibrant colors::, 1.3::soft colors::, 1.1::muted tones::', '', '원문. 색이 너무 쨍할 때.', 'guide'],
  ['q-pastel', '기본 · 보정', '파스텔 강제', '1.5::pastel colors::, -1.0::vibrant colors::, -1.0::high contrast::', '', '원문.', 'guide'],
  ['q-bg', '기본 · 보정', '배경 퀄리티 올리기', '3::3d background, photo background, ai-generated background, back lighting, screenshot background, game screenshot background, morning, atmospheric perspective::', '', '원문. V4.5 시절 글이고 가중치가 세요. 아침 배경이 싫으면 morning을 빼세요.', 'guide'],
];

const C = [
  ['c-knight', '중세 판타지', '여기사', 'girl, knight, determined, straight posture', ''],
  ['c-mage', '중세 판타지', '마법사', 'girl, mage, calm, mysterious', ''],
  ['c-priest', '중세 판타지', '성직자', 'girl, priestess, gentle smile, serene', ''],
  ['c-elf', '중세 판타지', '엘프 궁수', 'girl, elf, pointy ears, long hair, tsurime', '', '공통 네거티브에 pointy ears가 있으면 빼세요.'],
  ['c-witch', '중세 판타지', '마녀', 'girl, witch, smirk, half-closed eyes', ''],
  ['c-princess', '중세 판타지', '공주', 'girl, princess, elegant, very long hair, tiara', ''],
  ['c-demon', '중세 판타지', '악마', 'girl, demon girl, demon horns, demon tail, red eyes, evil smile', ''],
  ['c-dragon', '중세 판타지', '용인', 'girl, dragon girl, dragon horns, dragon tail, slit pupils, scales', ''],
  ['c-office', '현대', '직장인', 'girl, office lady, serious, hair bun, glasses', ''],
  ['c-college', '현대', '대학생', 'girl, medium hair, light smile, relaxed', ''],
  ['c-idol', '현대', '아이돌', 'girl, idol, one eye closed, grin, sparkling eyes', ''],
  ['c-delinq', '현대', '불량한 느낌', 'girl, tsurime, ear piercing, two-tone hair, smug', ''],
  ['c-android', 'SF', '안드로이드', 'girl, android, mechanical parts, expressionless, glowing eyes, joints', ''],
  ['c-merc', 'SF', '용병', 'girl, mercenary, short hair, scar on face, serious', ''],
  ['c-miko', '동양', '무녀', 'girl, long hair, hime cut, black hair, calm', ''],
  ['c-ninja', '동양', '닌자', 'girl, ninja, high ponytail, narrowed eyes', ''],
  ['c-boy', '남성', '청년 (기본)', 'boy, short hair, light smile', '', '공통 베이스의 1girl을 1boy로 바꿔야 해요.'],
  ['c-boyk', '남성', '남기사', 'boy, knight, broad shoulders, serious, short hair', '', '공통 베이스의 1girl을 1boy로 바꿔야 해요.'],
];

const O = [
  ['o-plate', '중세 판타지', '판금 갑옷', 'silver plate armor, breastplate, pauldrons, vambraces, gauntlets, faulds, greaves', 'tabard, layered dress'],
  ['o-dark', '중세 판타지', '검은 갑주', 'black armor, spiked armor, single pauldron, clawed gauntlets, faulds, torn cape', 'shiny clothes, latex'],
  ['o-light', '중세 판타지', '가벼운 가죽 갑옷', 'brown leather armor, leather belt, multiple belts, belt pouch, bracer, knee boots', ''],
  ['o-robe', '중세 판타지', '마법사 로브', 'dark blue robe, wide sleeves, hooded robe, hood down, embroidery, belt pouch', ''],
  ['o-holy', '중세 판타지', '성직자 로브', 'white robe, long sleeves, stole, cross necklace, long skirt', ''],
  ['o-witch', '중세 판타지', '마녀 옷', 'witch hat, black dress, black cape, long sleeves, corset', ''],
  ['o-noble', '중세 판타지', '귀족 드레스', 'red dress, ball gown, frilled dress, off-shoulder dress, long skirt, elbow gloves', ''],
  ['o-cloak', '중세 판타지', '여행자 망토', 'thick linen cloak, brown cloak, hood up, scarf, tunic, boots', ''],
  ['o-suit', '현대', '정장', 'black suit, black jacket, white shirt, collared shirt, black necktie, black pants', ''],
  ['o-ol', '현대', '오피스룩', 'white shirt, collared shirt, grey pencil skirt, black pantyhose, high heels, lanyard', ''],
  ['o-trench', '현대', '트렌치코트', 'beige trench coat, open coat, turtleneck sweater, black pants, ankle boots', ''],
  ['o-knit', '현대', '니트 · 청바지', 'cream sweater, ribbed sweater, blue jeans, shoulder bag', ''],
  ['o-hoodie', '현대', '후드 · 반바지', 'grey hoodie, oversized clothes, drawstring, black shorts, sneakers', 'naked hoodie, bottomless'],
  ['o-dress', '현대', '여름 원피스', 'white sundress, sleeveless dress, straw hat, sandals', ''],
  ['o-street', '현대', '스트리트 · 테크웨어', 'black jacket, techwear, hooded jacket, cargo pants, multiple belts, sneakers', 'down jacket, puffy jacket'],
  ['o-leather', '현대', '가죽 재킷', 'black leather jacket, open jacket, white tank top, black pants, boots', ''],
  ['o-sailor', '교복', '세일러 교복', 'school uniform, serafuku, white shirt, blue sailor collar, red neckerchief, blue pleated skirt, kneehighs', ''],
  ['o-blazer', '교복', '블레이저 교복', 'school uniform, navy blazer, white shirt, red necktie, plaid skirt, pleated skirt, loafers', ''],
  ['o-cardi', '교복', '가디건 교복', 'school uniform, beige cardigan, open cardigan, white shirt, neck ribbon, pleated skirt', ''],
  ['o-gakuran', '교복', '가쿠란', 'school uniform, black gakuran, long sleeves, black pants', ''],
  ['o-hanbok', '전통', '한복', 'hanbok, korean clothes, white jeogori, red chima, long skirt', 'kimono'],
  ['o-kimono', '전통', '기모노', 'blue kimono, floral print, wide sleeves, obi, sash', ''],
  ['o-miko', '전통', '무녀복', 'miko, japanese clothes, white kimono, red hakama, wide sleeves', ''],
  ['o-china', '전통', '치파오', 'red china dress, side slit, sleeveless dress, gold trim', ''],
  ['o-body', 'SF', '바디슈트', 'black bodysuit, skin tight, gloves, headset, glowing lines', ''],
  ['o-mech', 'SF', '기계 갑옷', 'power armor, mechanical parts, white armor, headgear, thrusters', ''],
  ['o-cyber', 'SF', '사이버펑크 재킷', 'yellow jacket, cropped jacket, open jacket, black bodysuit, goggles on head, fingerless gloves', ''],
  ['o-mil', 'SF', '군복', 'military uniform, black jacket, peaked cap, epaulettes, belt, gloves, boots', ''],
  ['o-maid', '특수', '메이드복', 'maid, black dress, white apron, maid headdress, frilled apron, white thighhighs', ''],
  ['o-lolita', '특수', '고딕 로리타', 'gothic lolita, lolita fashion, black dress, frilled dress, lace trim, hairband', ''],
  ['o-idol', '특수', '아이돌 의상', 'idol clothes, frilled skirt, hair bow, detached sleeves, thigh boots', ''],
  ['o-nurse', '특수', '간호사복', 'nurse, nurse cap, white dress, short sleeves', ''],
];

const I = [
  ['i-sword', '무기', '장검', 'holding sword, longsword, glowing sword', 'energy sword, lightsaber'],
  ['i-great', '무기', '대검', 'greatsword, huge weapon, holding sword', 'energy sword'],
  ['i-katana', '무기', '카타나', 'katana, holding sword, sheath', ''],
  ['i-spear', '무기', '창', 'holding polearm, spear', ''],
  ['i-bow', '무기', '활', 'holding bow (weapon), drawing bow, arrow (projectile)', ''],
  ['i-staff', '무기', '지팡이', 'holding staff, magic staff, gem, glowing', ''],
  ['i-dagger', '무기', '쌍단검', 'dual wielding, holding dagger, reverse grip', ''],
  ['i-scythe', '무기', '낫', 'holding scythe, scythe', ''],
  ['i-shield', '무기', '방패', 'holding shield, shield', ''],
  ['i-rifle', '무기', '소총', 'holding gun, assault rifle', ''],
  ['i-pistol', '무기', '권총', 'holding gun, handgun', ''],
  ['i-book', '소품', '책', 'holding book, open book', ''],
  ['i-grimoire', '소품', '마도서', 'floating book, magic circle, glowing', ''],
  ['i-umbrella', '소품', '우산', 'holding umbrella, transparent umbrella', ''],
  ['i-phone', '소품', '휴대폰', 'holding phone, smartphone', ''],
  ['i-camera', '소품', '카메라', 'holding camera, camera', ''],
  ['i-flower', '소품', '꽃다발', 'holding bouquet, bouquet, rose', ''],
  ['i-lantern', '소품', '랜턴', 'holding lantern, lantern, glowing', ''],
  ['i-guitar', '소품', '일렉 기타', 'holding guitar, electric guitar, playing instrument', ''],
  ['i-coffee', '먹을 것', '커피', 'holding cup, disposable cup, coffee', ''],
  ['i-ice', '먹을 것', '아이스크림', 'holding ice cream, ice cream cone', ''],
  ['i-wine', '먹을 것', '와인잔', 'holding cup, wine glass, red wine', ''],
];

const B = [
  ['b-castle', '중세 판타지', '성 안뜰', 'castle, courtyard, stone wall, banner, outdoors', ''],
  ['b-throne', '중세 판타지', '왕좌의 방', 'throne room, throne, red carpet, pillar, indoors', ''],
  ['b-cathedral', '중세 판타지', '대성당', 'cathedral, stained glass, light rays, pillar, indoors', ''],
  ['b-dungeon', '중세 판타지', '던전', 'dungeon, stone wall, torch, dark, indoors', ''],
  ['b-ruins', '중세 판타지', '폐허', 'ruins, rubble, overgrown, broken pillar, outdoors', ''],
  ['b-tavern', '중세 판타지', '주점', 'tavern, wooden table, candle, wooden wall, indoors', ''],
  ['b-forest', '자연', '숲', 'forest, dappled sunlight, moss, tree, outdoors', ''],
  ['b-beach', '자연', '바다', 'beach, ocean, horizon, blue sky, outdoors', ''],
  ['b-snow', '자연', '눈밭', 'snow, snowing, bare tree, outdoors', ''],
  ['b-field', '자연', '꽃밭', 'flower field, petals, blue sky, wind, outdoors', ''],
  ['b-lake', '자연', '밤의 호수', 'lake, night, full moon, reflection, starry sky, outdoors', ''],
  ['b-street', '현대', '밤거리', 'city, street, night, city lights, blurry background, outdoors', ''],
  ['b-sunset', '현대', '노을 진 옥상', 'rooftop, chain-link fence, sunset, orange sky, outdoors', ''],
  ['b-class', '현대', '교실', 'classroom, school desk, window, sunlight, indoors', ''],
  ['b-cafe', '현대', '카페', 'cafe, wooden table, window, warm colors, indoors', ''],
  ['b-room', '현대', '방', 'bedroom, bed, curtains, window, indoors', ''],
  ['b-train', '현대', '전철 안', 'train interior, sunset, window, indoors', ''],
  ['b-neon', 'SF', '네온 골목', 'alley, neon lights, rain, puddle, reflection, cyberpunk, night, outdoors', ''],
  ['b-cityfuture', 'SF', '미래 도시', 'science fiction, cityscape, skyscraper, hologram, night, outdoors', ''],
  ['b-ship', 'SF', '우주선 안', 'spacecraft interior, window, space, planet, indoors', ''],
  ['b-white', '단순', '흰 배경', 'simple background, white background', ''],
  ['b-black', '단순', '검은 배경', 'simple background, black background', ''],
  ['b-grad', '단순', '그라데이션', 'simple background, gradient background', ''],
  ['b-half', '단순', '망점 배경', 'halftone background, two-tone background', ''],
];

const A = [
  ['a-swing', '전투', '검 휘두르기', 'cowboy shot, dynamic pose, 1.15::slashing::, attack trail, motion blur, from below, dutch angle', ''],
  ['a-dash', '전투', '돌진', 'dynamic pose, running, leaning forward, speed lines, wind, floating hair, foreshortening', ''],
  ['a-cast', '전투', '마법 쓰기', 'cowboy shot, dynamic pose, outstretched arm, casting spell, magic circle, light particles, floating hair', ''],
  ['a-jump', '전투', '공중', 'midair, jumping, dynamic pose, from below, floating hair, floating clothes', ''],
  ['a-aim', '전투', '조준', 'upper body, aiming, outstretched arm, foreshortening, narrowed eyes', ''],
  ['a-stance', '전투', '전투 자세', 'cowboy shot, fighting stance, dynamic pose, dutch angle, determined', ''],
  ['a-land', '전투', '착지', 'full body, on one knee, hand on ground, debris, dust, looking up', ''],
  ['a-reach', '시선', '손 뻗기', 'upper body, reaching towards viewer, foreshortening, looking at viewer', ''],
  ['a-back', '시선', '뒤돌아보기', 'cowboy shot, from behind, looking back, floating hair, wind', ''],
  ['a-three', '시선', '사선 상반신', 'upper body, three quarter view, looking at viewer, light smile', ''],
  ['a-above', '시선', '올려다보기', 'upper body, from above, looking up, looking at viewer', ''],
  ['a-below', '시선', '아래에서 본 구도', 'cowboy shot, from below, dutch angle, hand on own hip, looking down', ''],
  ['a-stand', '일상', '기본 서기', 'cowboy shot, standing, contrapposto, looking at viewer', ''],
  ['a-sit', '일상', '의자에 앉기', 'sitting, on chair, crossed legs, leaning back, looking at viewer', ''],
  ['a-walk', '일상', '걷기', 'full body, walking, hand in pocket, wind, looking to the side', ''],
  ['a-lie', '일상', '누워 있기', 'lying, on back, from above, hair spread out, arm up', ''],
  ['a-lean', '일상', '벽에 기대기', 'cowboy shot, against wall, crossed arms, looking to the side', ''],
  ['a-think', '일상', '턱 괴기', 'upper body, head rest, hand on own chin, half-closed eyes', ''],
  ['a-v', '일상', '브이', 'upper body, v, v over eye, grin, one eye closed, head tilt', ''],
  ['a-laugh', '일상', '활짝 웃기', 'upper body, laughing, closed eyes, open mouth, hand to own mouth', ''],
];

const GROUPS = { q: Q, c: C, o: O, i: I, b: B, a: A };
export function seedNotes(now = 0) {
  const out = [];
  for (const [kind, list] of Object.entries(GROUPS)) {
    for (const [id, folder, name, pos, neg, desc, src] of list) {
      const s = src && SRC[src];
      out.push({ id: `seed-${id}`, kind, folder, name, pos, neg: neg === '-' ? '' : neg || '', desc: desc || '', src: s ? s[0] : '', url: s ? s[1] : '', fav: false, seed: true, created: now, updated: now });
    }
  }
  return out;
}

// '태그 섞기': 묶음마다 몇 개씩 무작위로 골라 새 퀄리티 조합을 만든다. [최소, 최대, 후보]
export const MIX_POOL = [
  [1, 2, ['masterpiece', 'best quality', 'amazing quality', 'best illustration', 'novel illustration']],
  [1, 1, ['very aesthetic', 'aesthetic']],
  [0, 1, ['medium complexity', 'high complexity', 'high complexity', 'ultra complexity', 'low complexity']],
  [0, 1, ['year 2023', 'year 2024', 'year 2025', 'year 2026']],
  [0, 1, ['clean lines', 'thick lineart', 'rough lines', 'jaggy lines', 'ligne claire', 'no lineart']],
  [1, 2, ['anime coloring', 'cel shading', 'soft shading', 'depthness', 'painterly', 'flat color', 'impasto', 'game cg', 'visual novel cg', 'realistic skin texture']],
  [0, 1, ['colorful', 'pastel colors', 'limited palette', 'high contrast', 'vivid tone', 'muted color', 'warm colors', 'neon theme']],
  [0, 1, ['backlighting', 'dramatic shadows', 'bloom', 'light particles', 'depth of field', 'film grain']],
];
