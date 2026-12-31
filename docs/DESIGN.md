---
name: SaiZen Yamanami — Ops Hub Design System
source: code (ops/assets/saizen-ops.css + per-page inline chrome) — code is the single source of truth
mode: light-only (no dark mode — intentional)
languages: [ja, ko, en] + furigana(ruby) toggle (ja only)
colors:
  # Brand / accent
  accent:      "#647548"   # 올리브그린 — 主アクセント(액티브·포커스·1차 버튼)
  accentDeep:  "#4F5E38"   # 올리브 hover(눌림)
  accentSoft:  "#EDF0E2"   # 올리브 연한 틴트(포커스 링·hover 배경·active 칩)
  # Surface / neutral (중립 회색 캔버스)
  bg:          "#f4f5f7"
  surface:     "#ffffff"
  surface2:    "#f6f7f9"
  surface3:    "#eceef1"
  border:      "#e3e6ea"
  border2:     "#cdd2d8"
  # Text
  text:        "#1f2937"
  text2:       "#525b66"
  muted:       "#646B75"
  # Semantic
  info:        "#2b5f9e"   # 확정·연박·조리중
  ok:          "#2f7d4f"   # 정산·완료·입실
  warn:        "#b45309"   # 대기·확인 필요
  err:         "#b13b2c"   # 미수·기한 초과 전용(+ 불러오기·저장 실패 알림)
  sun:         "#b13b2c"   # 달력의 일요일·공휴일(요일 표시 — 상태 색 아님)
  # Print-only (화면 팔레트와 독립 — 잉크용 네이비/모노톤)
  printNavy:   "#1A2540"
  printBlue:   "#1A4D8F"
typography:
  sans:  "Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif"
  mono:  "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace"
  styles:
    # 12 / 13 / 14 / 16 / 20px 다섯 단계 + 배지 11px
    title:      { size: 20px, weight: 700, color: text }
    panel-h3:   { size: 16px, weight: 700, color: text }
    kpi-value:  { size: 20px, weight: 700, color: text, font: mono }
    body:       { size: 14px, weight: 400-600, color: text }
    table:      { size: 13px, weight: 400-600, color: text }
    label:      { size: 12px, weight: 600, color: text2 }
    badge:      { size: 11px, weight: 600 }
radius:
  pill:   "99px"   # 토글·칩·pill 뱃지
  sm:     "8px"    # .btn .inp
  md:     "12px"   # .panel .card .toast
  lg:     "14px"   # 팝업 창
spacing:
  topbar:    "13px 22px"
  bar:       "8-10px 20px"   # .conn .datebar .accombar
  main:      "16px 20px"
  gap:       [6px, 8px, 10px, 12px, 14px, 16px]
  container: "max-width 1120-1280px, margin auto"
components: [topbar/so-bar, navhome, pill, btn(+ghost/sm/connected), inp, chip, kpi, panel, card, toast, so-lang, so-furi, page-help, so-audit]
---

# SaiZen Yamanami — Ops Hub Design System

> **코드가 정답.** 이 문서는 `ops/assets/saizen-ops.css`와 각 페이지 인라인 chrome에서
> 추출한 **현행 디자인 시스템의 정본**입니다. 코드와 어긋나면 코드를 신뢰하고 이 문서를 고칩니다.
> 새 ops 페이지는 `docs/ops-page-skeleton.html`을 복사해 시작하고, 색·타이포·간격은 이 문서를 따릅니다.

## Overview
아소 야마나미 리조트 **현장 운영 통합 시스템(내부 도구)**의 디자인 언어입니다. 성격은 화려한
마케팅 사이트가 아니라 **차분한 "내부 운영 콘솔"** — 평평(flat)하고 헤어라인 위주이며, 정보 밀도가
높습니다. 단일 크로마틱 액센트는 **올리브그린 `#647548`** 로 **주요 버튼과 선택·포커스 상태에만** 씁니다(2026-12-31 A안). 제목·숫자·태그코드·표 머리글·
왼쪽 선은 중립색입니다. 금갈색(`#9a7322`)은 화면에서 쓰지 않습니다 — 종이의 옛 색으로만 남아 있습니다. 캔버스는 중립 회색(`#f4f5f7`)이며 **라이트 전용**
(다크모드 없음 — 의도된 것).

핵심 메커니즘: 색 변수와 공통 부품(버튼·입력칸·알약·배지·토스트·상단 띠)은 **`saizen-ops.css` 한곳**에만 있습니다. 부품은 `:where()` 로 적어 힘이 가장 약하므로,
화면이 크기 같은 것만 따로 정할 수 있습니다. 화면마다 색 변수나 부품을 다시 정의하지 않습니다. 색을 바꿀 땐 항상 먼저
`saizen-ops.css`를 봅니다.

## Colors
모두 **CSS 변수로만** 사용합니다 — `var(--accent)` ✓ / `var(--accent,#647548)` 같은 **HEX 폴백 금지** ✗.

### Brand & Accent
- **accent** `#647548` — 올리브그린. 주요 버튼 배경, 선택된 알약·탭·줄, 포커스 링에만.
- **accentDeep** `#4F5E38` — 1차 버튼 hover(눌림).
- **accentSoft** `#EDF0E2` — 포커스 링(box-shadow), ghost hover 배경, 비활성 hover.

### Surface (중립 회색 캔버스)
- **bg** `#f4f5f7` 페이지 배경 · **surface** `#ffffff` 카드/패널 · **surface2** `#f6f7f9` 보조면(바·메모) · **surface3** `#eceef1` 헤더 셀·코드칩 배경.
- **border** `#e3e6ea` 기본 선 · **border2** `#cdd2d8` 입력·강한 선.

### Text
- **text** `#1f2937` 본문 · **text2** `#525b66` 보조·라벨 · **muted** `#646B75` 힌트·비활성(12px 에서도 읽히는 진하기).

### Semantic
각 색은 글자(`--ok`) · 연한 바탕(`--okSoft`) · 선(`--okLine`) 세 벌입니다.
- **info** `#2b5f9e` 확정·연박·조리중 · **ok** `#2f7d4f` 정산·완료·입실·연결됨 · **warn** `#b45309` 대기·확인 필요·미배정·부족.
- **err** `#b13b2c` **미수·기한 초과 전용**. 그 밖에는 불러오기·저장 실패와 로그인 오류 알림에만 씁니다. 취소·삭제는 흐린 회색입니다.
- **sun** `#b13b2c` 달력의 일요일·공휴일. 상태가 아니라 요일 표시라 이름을 나눴습니다.
- 회원 등급 배지는 등급과 관계없이 같은 중립 회색입니다(골드도 다른 등급과 같음).
- 서로를 구별하는 색표(코스 색 `--course-*`, 시설 분류 `--cat-*`, 팀·편명·묶음 색)는 상태 색과 따로 둡니다.

### Print (화면과 독립)
인쇄 산출물은 별도 네이비/모노톤 — **printNavy** `#1A2540`, **printBlue** `#1A4D8F`. 화면 팔레트로
인쇄물을 칠하지 않습니다.

> 참고: 옛 `/app/`(단일 HTML 인쇄 시스템, 2026-08 삭제)는 `accent2` 가 달랐습니다(`#4F5E38`). 지금은 Ops Hub 하나뿐입니다.

## Typography
- **Sans**: `Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui` — 한·일·영 혼용에 안정적.
- **Mono**: `SFMono-Regular, Consolas, 'Liberation Mono', Menlo` — 수치(KPI·잔액·방번호)·태그코드·코드칩.
- **화면 배율 없음**: `body{zoom:1.1}` 은 2026-12-31 에 없앴다. 아래 px 가 화면에 보이는 실제 크기다.

| 단계 | 크기 | 굵기 | 색 | 용도 |
|---|---|---|---|---|
| 큰 숫자·화면 제목 | 20px | 700 | text | KPI 수치(미수=err) · 화면 제목 |
| 제목 | 16px | 700 | text | 패널 제목 · 팝업 제목 |
| 본문 | 14px | 400–600 | text | 본문 · 버튼 · 입력칸 |
| 표 | 13px | 400–600 | text | 표 내용 · 필터 알약 · 작은 버튼 |
| 보조 | 12px | 400–600 | text2 / muted | 라벨 · 표 머리글 · 도움말 |
| 배지 | 11px | 600 | (배지별) | 상태·등급 배지 — 이보다 작은 글자는 쓰지 않는다 |

**원칙**: 숫자·식별자는 mono. 굵기 700 은 제목과 핵심 숫자에만, 나머지 강조는 600. 본문에 색을 남발하지 않음.
**예외**: 터치로 쓰는 POS 의 계산 합계와 주방 화면(KDS)의 품목 이름은 20px 보다 크다. 종이와 안내 모니터는 이 표를 따르지 않는다.

## Layout & Spacing
- **컨테이너**: `max-width 1120–1280px`, `margin:0 auto`, 좌우 패딩 20–24px.
- **세로 리듬**: 상단바 `13/22`, 바(conn·datebar·accombar) `8–10/20`, 본문 `16/20`, 카드 내부 `13–16`.
- **간격 토큰**: 6·8·10·12·14·16px(주로 8·10·12).
- **스티키**: 상단바 `position:sticky; top:0`. 상세/정산 패널은 데스크톱에서 `sticky`(목록 스크롤해도 따라옴), 모바일에선 `static`.
- **그리드**: KPI는 5열(≤760px 2열), 본문 stage는 `1fr 340px`(≤900px 1열).

## Elevation & Depth
**평평함이 기본** — "내부 운영 콘솔" 느낌. `saizen-ops.css`가 `.panel`·`.card`의 `box-shadow`를 제거(`none`)합니다.
- 0 — 면(card/panel): 그림자 없음, 1px border로 분리.
- 떠 있는 것만 그림자: **toast** `0 6px 18px rgba(20,24,28,.14)`, 모달 오버레이, 맨위로 버튼.
- **상단바**: 두꺼운 액센트 보더가 아니라 **헤어라인 border + 얇은 올리브 인셋**(`box-shadow:inset 0 -2px 0 var(--accent)`) — 제품 크롬.

## Shapes (Radius)
| 토큰 | 값 | 용도 |
|---|---|---|
| pill | 99px | 필터 알약·상태 pill |
| xs | 4px | 표 안의 작은 배지 |
| sm | 8px | `.btn` `.inp` |
| md | 12px | `.panel` `.card` `.toast` |
| lg | 14px | 팝업 창 |

## Components
- **공통 껍데기(전 화면 하나)** — `mountShell()`(saizen-ops.js)이 붙인다. 화면마다 따로 만들지 않는다.
  - 왼쪽 메뉴 `.so-side`: 232px, 접으면 64px(아이콘만, 누르면 옆에 목록), 900px 이하는 서랍. 폭은 `--sideW` — 왼쪽에 붙는 고정 부품은 `left:var(--sideW)` 를 쓴다. 선택 = `accentSoft` 바탕 + `accentDeep` 글자.
  - 메뉴 목록은 `SO_MENU` = 홈의 전체 메뉴와 같은 목록(테스트가 지킨다). 보이는 것은 홈과 같은 권한 규칙(`SZCore.areaAllowed`)과 개인 숨김 설정을 따른다.
  - 손님 화면(bill · pos_customer · signage · `?tv=1`)에는 붙지 않는다. 종이에도 나오지 않는다.
- **topbar / .so-bar** — 화면 이름(16px) + spacer + 메뉴 찾기 + 물음표(이 페이지 설명, 안 읽은 수정은 N) + `.so-controls`(계정·언어·후리가나) + 연결 상태 pill. 로고·홈 링크는 왼쪽 메뉴가 있으면 숨는다.
- **.navhome** — ghost 링크 버튼(회색 보더).
- **.pill** — 상태칩(99px). `.ok`(녹) · `.err`(적). 연결 상태 표시.
- **.btn** — 주요=올리브 채움/흰 글자. `.ghost`=흰 바탕·회색 테두리(새로고침·이동·보조). `.danger`=삭제(회색 테두리 — 빨강은 미수 전용). `.sm`·`.xs` 크기.
- **.inp** — 흰 배경, border2. 포커스=accent 보더 + accentSoft 2px 링.
- **.chip**(`.vtab` `.ffbtn` 같은 이름 포함) — 필터 알약(99px). on=accent 채움/흰 글자.
- **.badge**(`.bd` `.sbadge` `.dbadge` `.rbadge` `.gbadge` 포함) — 11px 중립 회색이 기본.
- **.panel / .card** — 흰 면, 1px border, radius 12, 그림자 없음. 제목 h3=text 16px/700.
- **.toast** — 하단 중앙 고정. 좌측 4px 컬러 바(ok/warn/err) + 그림자.
- **확인·입력·알림 창** — 브라우저 기본 `confirm`·`prompt`·`alert` 를 쓰지 않는다. `await __so_confirm(글)` → 참/거짓, `await __so_prompt(글, 처음값)` → 글자/null, `await __so_alert(글)`. 열리면 [확인]에 초점이 있어 Enter 로 바로 확인, Esc 로 취소.
- **아이콘** — 이모지를 쓰지 않는다. `__so_ic('print')` 가 인라인 SVG 선 아이콘을 돌려준다(이름은 `saizen-ops.js` 의 `IC`). 문구에 이미 있는 기호는 화면에서만 같은 아이콘으로 바뀌고(`.so-emo`), 종이와 엑셀에는 원래 기호가 그대로 나온다.
- **.so-lang** — ja/ko/en 세그먼트 토글(99→6px 그룹). active=accent 채움.
- **.so-furi** — 후리가나 ON/OFF(일본어일 때만 노출). on=accentSoft.
- **.page-help** — 설명서 단추. 누르면 따로 떠 있는 창으로 열린다.
- **.so-audit** — 공통 변경이력 패널. op 뱃지: INSERT=ok / UPDATE=info / DELETE=muted.

## Do / Don't
**Do**
- CSS 변수만 사용. 색 추가가 필요하면 먼저 `saizen-ops.css` 토큰을 확인·재사용.
- 올리브는 주요 버튼과 선택 상태에만. 제목·숫자·선은 중립색.
- 강조는 굵기로. 면은 평평하게, border로 분리.
- 새 페이지는 `docs/ops-page-skeleton.html` 복사로 시작(공통 chrome 누락 방지).
- 활성·선택 상태는 **풀 accent 배경 + 흰 글자**로 또렷하게.

**Don't**
- `var(--x,#hex)` 형태의 HEX 폴백 금지.
- 다크모드·earth/warm 토널 시프트 추가 금지(라이트 전용, 올리브 고정).
- 화면 팔레트로 인쇄물 칠하지 않기(인쇄는 네이비/모노 별도).
- 패널·카드에 그림자 부활 금지(평평 유지).
- 폐기값 `#3d5424`(구 accent) 사용 금지 → `#647548`.

## Responsive
| 분기 | 변화 |
|---|---|
| ≤900px | 본문 2열(`1fr 340px`)→1열, sticky 패널→static |
| ≤760px | KPI 5열→2열 |
| ≤560px | 바 우측 검색/필드 폭 100%로 |

- **터치 타깃**: 버튼·칩 최소 ~28–32px 높이.
- **언어**: 모든 화면 chrome은 ja/ko/en 토글 대응(데이터·인쇄물은 원본/일본어 유지). 후리가나는 일본어일 때만.

## Iteration Guide & Known Gaps
1. 색·간격을 바꾸기 전 **`saizen-ops.css`(정본)** 를 먼저 본다. 공통 변경은 거기서.
2. `saizen-ops.css/js` 수정 시 **모든 Hub 페이지의 `?v=` 캐시 버전**을 올린다.
3. 공통 부품은 2026-12-31 에 `saizen-ops.css` 한곳으로 모았다. 화면을 그대로 종이에 찍는 화면(전기카트·코스·객실 청소·일별 체류·B2B 정산·정산 보고서·
   시즈노야도·월간 숙박 현황표)은 옛 규칙을 `<style media="print">` 로 따로 갖고 있다 — 화면 디자인을 바꿔도 종이가 달라지지 않게 하기 위해서다.
   종이를 바꿀 때는 그쪽을, 화면을 바꿀 때는 `media="screen"` 쪽을 고친다. 예약 현황의 PDF 도 `data-doc="pdf"` 로 따로 있다.
4. 미수록: 모달/오버레이 토큰, 인쇄 레이아웃(@page) 세부는 각 인쇄 페이지가 자체 보유.
