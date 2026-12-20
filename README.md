# NAI 서포터 (구 NAI 작가 셔플)

NovelAI 그림 작업을 돕는 안드로이드 앱. 왼쪽 위 ≡ 메뉴에서 모드를 고른다.

- **작가 셔플**: 프롬프트 속 `artist:` 태그의 **가중치만** 무작위로 섞어 조합을 만들고, 조합마다 그림을 몇 장씩 뽑아 **조합별 탭**으로 비교한다.
- **상황 뽑기**: novelai.net 이미지 화면(V5 모바일)처럼 생성한다. 생성 중에도 버튼을 누르면 그 순간 설정 그대로 **예약**되고(×N으로 여러 장), 백그라운드 생성 서비스가 받아 둔다. 가중치 색 표시, 단부루 태그 자동완성(한글 검색), PNG 메타데이터 불러오기, 직접 쓰는 **노트**(상황 노트·캐릭터 노트, 썸네일·폴더·[넣기])가 있다.
  - **레퍼런스**(NAI 정밀 레퍼런스): 갤러리나 뽑은 그림을 넣으면 캐릭터 / 캐릭터+스타일 / 스타일 / 의상(V5)을 따라 그린다. 세기(0~5, 직접 치면 음수도), 같은 의상 우선(V5), 충실도(V4.5). 레퍼런스 1장 × 그림 1장마다 5 Anlas. 쓰는 동안 Medium은 High로 보낸다. 이미지 투 이미지·Enhance·변형에도 켜서 쓸 수 있고, 인페인트에는 보내지 않는다.
  - **투명 배경**, **따옴표 글자 넣기**(V5, 웹의 teXt 자동 처리), **Pixel Snap**(도트 칸 맞추기, 폰 안에서 처리. NAI와 목적은 같지만 직접 만든 방식).
- **작가 도감**: 작가 17,603명의 예시 그림을 A~Z로 한 명씩 크게 보고 열외·비호·내 탭으로 나눈다(새 탭은 그 자리에서 이름만 치면 생긴다). ★ 즐겨찾기(모음에서 탭째로 넣고 빼기), 되돌리기 50번, 이어 보기, 이름 검색. 상황 뽑기와 별개인 노트(퀄리티·캐릭터·의상·사물·배경·동작, 기본 155개)를 작가와 눌러 조합해 바로 뽑고, 칸마다 무작위로 둘 수 있다. 분류·노트는 파일로 백업한다.
- **CG 묶음**: 이어지는 일러스트(아티스트 CG)를 묶음마다 순서대로 모은다. 갤러리·상황 뽑기 기록에서 넣고, 한 줄에 한 장씩 화면 너비·원래 비율로 크게 본다(크기 줄이기·두 손가락 오므리기). 그림을 누르면 전체 화면(확대·넘기기). 순서 편집에서 끌기·▲▼·번호로 이동·사이에 넣기·구분선·바꾸기·빼기, 순서대로 001부터 저장하거나 ZIP으로 저장.
- **EXIF 제거**: 메타데이터를 지우고 15자리 랜덤 이름으로 새로 저장한다.

## 설치
폰에서 아래 링크로 APK를 받아 설치한다.
https://github.com/taki9702/nai-artist-shuffle/releases/latest/download/NAI-Supporter.apk
(같은 파일이 예전 이름 NAI-Artist-Shuffle.apk로도 올라가서, v2.x 앱의 업데이트 버튼도 그대로 작동한다. 앱 ID·서명 키가 같아 덮어 설치해도 데이터가 유지된다.)

## 작가 셔플 기능
- 프롬프트 전체를 넣으면 작가 태그만 찾아 가중치를 바꾼다. 다른 태그·순서·줄바꿈은 그대로.
- 섞는 방식: 완전 무작위 / 즐겨찾기 조합(여러 개면 평균)에서 ±폭만큼 흔들기. 평균·최소·최대를 정한다.
- 작가 고정(잠금), 조합 수, 조합당 장수, 시드(조합끼리 같은 시드 / 매번 다른 시드 / 직접 지정).
- 결과는 조합마다 탭. 옆으로 밀어 넘기기, 즐겨찾기, 프롬프트·작가 블록 복사, 더 뽑기, 저장·공유.
- 기록 탭에 뽑은 회차가 쌓인다. 백그라운드 생성(알림에 진행 상황).

## 빌드
`main`에 push하면 GitHub Actions가 APK를 만들어 릴리스 `v{VERSION}`에 올린다. 버전은 `web/js/version.js`.
브라우저 미리보기: `web/`을 정적 서버로 열고 `?mock`을 붙이면 가짜 그림으로 시험할 수 있다.

태그 자동완성 사전(`web/data/tags.json`)은 단부루 태그 CSV에서 `python3 scripts/make-tags.py <CSV 폴더> web/data/tags.json`으로 만든다.

작가 도감 목록(`web/data/artists.json`)은 `python3 -I scripts/make-artists.py <작가 목록> web/data/tags.json web/data/artists.json`으로 만든다.

## 출처
- 작가 목록·예시 그림: [NovelAI Tag Experiments](https://nax.moe) by Zelest, CC BY 4.0. 그림은 앱에 넣지 않고 화면에 보이는 것만 불러온다(즐겨찾기한 작가 그림만 폰에 저장).
- 작가 목록 정리: [Las404/NAI](https://github.com/Las404/NAI)
- 글꼴: Pretendard, Atkinson Hyperlegible (SIL OFL 1.1, `web/fonts/`)
- 퀄리티 노트의 원문 글 주소는 노트마다 적혀 있다(`web/js/atlas-seed.js`).

### 레퍼런스·글자 처리의 근거
요청 형식은 [Saltmu/nai-tagdeck](https://github.com/Saltmu/nai-tagdeck)의 웹 요청 기록, [LlmKira/novelai-python](https://github.com/LlmKira/novelai-python)(Apache-2.0), [Mooshieblob1/MooshieUI](https://github.com/Mooshieblob1/MooshieUI)를 대조해 맞췄다. `web/js/autotext.js`는 novelai-python의 `auto_text.py`를 자바스크립트로 옮긴 것이다.
