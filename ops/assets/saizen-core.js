/* ============================================================================
 * saizen-core.js — 순수 도메인 로직 공유 모듈 (테스트 가능 단위)
 * ----------------------------------------------------------------------------
 *  · 여러 페이지가 중복 구현하던 순수 함수를 한 곳으로 모은다(단일 진실원).
 *    여기서만 고치면 room·pos 등 전 페이지에 반영된다.
 *  · 브라우저(전역 SZCore) + Node(module.exports) 양쪽에서 로드된다(UMD).
 *  · DOM·Supabase·localStorage 의존 없음 → node:test 단위 테스트 대상.
 *  ⚠ 이 파일은 saizen-ops.js 와 별개(도메인 순수 로직 전용).
 * ========================================================================== */
;(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SZCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ── 숙소·구역 표시 라벨 (ja/ko/en) ──────────────────────────────────────
  //  DB 저장값은 한국어 그대로 두고 화면 표기만 언어 토글에 맞춘다(필터 키·집계 불변).
  //  정식 명칭: 간지호텔 = くじゅう赤川温泉 ザ・ガンジー ホテル＆リゾート / The Guernsey Hotel
  //             (ガンジー = 건지 젖소 Guernsey. Gandhi 아님)
  //             시즈노야도 = 満願寺温泉 志津の宿 / Shizu-no-Yado
  //  ⚠ 인쇄 산출물(手配書 등)은 일본어 고정 → 각 페이지의 인쇄 전용 함수를 쓴다.
  //  한국어 표시명 = 2027 예약상품 이름 그대로(Min 2026-12-07 「2027년 예약상품 룸타입 그대로 표기 — 2026 예약은 곧 종료」).
  //   저장값(키)·일본어·영어 표시는 그대로 둔다: 현장(일본어 화면)은 건물의 실제 이름으로 일한다. 바뀌는 것은 한국어 화면의 글자뿐.
  var ACCOM_LABEL = {
    '야마나미리조트': { ja: 'やまなみリゾート', ko: '야마나미리조트', en: 'Yamanami Resort' },
    '쿠주힐즈':       { ja: '久住プライベートタウン',       ko: '쿠쥬 프라이빗 타운', en: 'Kuju Private Town' },
    '간지호텔':       { ja: 'ガンジーホテル',   ko: '간지호텔',       en: 'The Guernsey Hotel' },
    '시즈노야도 료칸':{ ja: '志津の宿',         ko: '시즈노야도 료칸', en: 'Shizu-no-Yado' },
    '시즈노야도':     { ja: '志津の宿',         ko: '시즈노야도',     en: 'Shizu-no-Yado' },
    // 야마나미 안의 구역(room.html 필터 등)
    '호텔':           { ja: 'やまなみホテル',   ko: '야마나미 호텔',  en: 'Yamanami Hotel' },   // 표시 라벨만 (키 '호텔'은 불변 — Min 2026-08)
    '소보5동':        { ja: '祖母テラス',          ko: '소보 테라스',    en: 'Sobo Terrace' },
    '골프텔':         { ja: 'ゴルフテル',       ko: '골프텔',         en: 'Golftel' },   // 구 명칭(2026-08 「호텔」로 변경) — 과거 데이터 표시용 유지
    '관내별장':       { ja: '館内別荘',         ko: '관내별장',       en: 'On-site Villa' },
    '소보별장':       { ja: 'ヒノキステイ',         ko: '히노키 스테이',  en: 'Hinoki Stay' },
    '아소별장':       { ja: '阿蘇プレステージ',         ko: '아소 프레스티지', en: 'Aso Prestige' },
    '돔하우스':       { ja: 'ドームステイ',     ko: '돔스테이',       en: 'Dome Stay' },
    // 시즈노야도 구역 — 2027 룸타입 「본관(개인온천X)」「별채(개인온천O)」
    '본관':           { ja: '本館',             ko: '본관(개인온천X)', en: 'Main (no private onsen)' },
    '별채':           { ja: '別棟',             ko: '별채(개인온천O)', en: 'Annex (private onsen)' }
  };
  // 미등록 이름은 원문 그대로 반환(신규 숙소가 들어와도 화면이 비지 않게).
  // ── 숙소(장소) 구분 — room.html 필터와 객실 청소 화면이 같은 기준을 쓴다 ─────
  //   야마나미리조트 안을 호텔(층)·소보별장·소보5동(4인 1동)·아소별장·돔하우스로 나눈다.
  //   「전체」는 오프사이트(간지·시즈)를 뺀 야마나미 복합 + 쿠주힐즈를 뜻한다.
  var PLACE_ITEMS = ['호텔', '소보별장', '소보5동', '아소별장', '돔하우스', '쿠주힐즈', '간지호텔', '시즈노야도'];
  var OFFSITE_PLACES = ['간지호텔', '시즈노야도'];
  function roomPlaceKeys(inv) {
    if (!inv) return [];
    var fac = inv.facility || '', z = inv.zone || '';
    if (fac === '야마나미리조트') {
      if (/^\d+층$/.test(z)) return ['호텔'];
      if (z === '돔하우스') return ['돔하우스'];
      if (z === '소보별장') return [/5\s*호/.test(inv.room_no || '') ? '소보5동' : '소보별장'];
      if (z === '아소별장') return ['아소별장'];
      return ['호텔'];
    }
    if (fac === '쿠주힐즈') return ['쿠주힐즈'];
    if (fac === '간지호텔') return ['간지호텔'];
    if (fac === '시즈노야도 료칸') return ['시즈노야도'];
    return [];
  }
  // sel 이 비면 「전체」 = 오프사이트 제외
  function placeInScope(keys, sel) {
    var has = function (k) { return sel && (sel.has ? sel.has(k) : sel.indexOf(k) >= 0); };
    var size = sel ? (sel.size !== undefined ? sel.size : sel.length) : 0;
    if (!size) return keys.some(function (k) { return OFFSITE_PLACES.indexOf(k) < 0; });
    return keys.some(has);
  }

  function accomLabel(name, lang) {
    var m = ACCOM_LABEL[name];
    if (!m) return name == null ? '' : String(name);
    return m[lang] || m.ja || String(name);
  }

  // 방 타입(room_inventory.room_type) 화면 표시명 — 저장값(한글)은 불변, 표시만 언어별로.
  var ROOM_TYPE_LABEL = {
    '디럭스더블트윈': { ja: 'デラックスダブルツイン', ko: '디럭스더블트윈', en: 'Deluxe Double Twin' },
    '디럭스트윈':     { ja: 'デラックスツイン',       ko: '디럭스트윈',     en: 'Deluxe Twin' },
    '트윈':           { ja: 'ツイン',                 ko: '트윈',           en: 'Standard Twin' },   // 2027 룸타입 「트윈」(옛 표시 「스탠다드 트윈」)
    '컴팩트트윈':     { ja: 'コンパクトツイン',       ko: '컴팩트',         en: 'Compact Twin' },    // 2027 룸타입 「컴팩트」
    '트리플':         { ja: 'トリプル',               ko: '트리플',         en: 'Triple' },
    '싱글':           { ja: 'シングル',               ko: '싱글',           en: 'Single' },
    '더블':           { ja: 'ダブル',                 ko: '더블',           en: 'Double' },
    '4인실':          { ja: '4人室',                  ko: '4인(4PERSON)',   en: 'Quad Room' },
    '8인실':          { ja: '8人室',                  ko: '8인(8PERSON)',   en: 'Octa Room' },
    '2인1동':         { ja: 'コテージ(2名)',          ko: '2인1동',         en: 'Cottage (2p)' }
  };
  function roomTypeLabel(type, lang) {
    var m = ROOM_TYPE_LABEL[type];
    if (!m) return type == null ? '' : String(type);
    return m[lang] || m.ja || String(type);
  }
  // 층 이름(room_inventory.zone, 예 '3층') 화면 표시명 — 숫자+층 패턴만 언어별 변환, 그 외(소보별장 등)는 accomLabel 위임.
  function zoneLabel(zone, lang) {
    var s = zone == null ? '' : String(zone);
    var m = s.match(/^(\d+)\s*층$/);
    if (m) return lang === 'ja' ? (m[1] + '階') : (lang === 'en' ? (m[1] + 'F') : s);
    return accomLabel(s, lang);
  }
  // 방 번호(room_inventory.room_no · rooms.room_no) 화면 표시명 — 저장값은 옛 글자 그대로 두고 표시만 바꾼다(Min 2026-12-09).
  //   별채·별동은 「호」 없는 영문 표기로 통일한다 — 키 라벨과 같은 글자, 언어를 타지 않는다(Min 「dome1 hinoki 1~4 이런 식으로 호를 빼고」):
  //   소보 1~4호 → HINOKI 1~4 · 소보 5호 → SOBO TERRACE(한 동뿐) · 아소별장 → ASO PRESTIGE(한 동뿐) · 돔 N호 → DOME N · 쿠주 N호 → KUJU N.
  //   호텔동 「1503호」는 lang 이 ja·en 일 때만 그 언어 표기(1503号 · 1503), 그 밖(시즈노야도 방 이름 등)은 그대로 돌려준다.
  //   ⚠ 배정·필터·자동배정 규칙(5호 판정)은 저장값을 본다 — 여기 결과를 키로 쓰지 않는다.
  function roomNoLabel(no, lang) {
    var s = no == null ? '' : String(no).trim();
    if (/^아소\s*별장$/.test(s)) return 'ASO PRESTIGE';
    var m = s.match(/^소보\s*(\d+)\s*호?$/);
    if (m) return m[1] === '5' ? 'SOBO TERRACE' : ('HINOKI ' + m[1]);
    m = s.match(/^돔\s*(\d+)\s*호?$/);
    if (m) return 'DOME ' + m[1];
    m = s.match(/^쿠주\s*(\d+)\s*호?$/);
    if (m) return 'KUJU ' + m[1];
    //  호텔동·간지호텔의 「1503호」 — 언어를 넘기면 그 언어로(Min 2026-12-11 「일본어 화면에 남은 한국어 표기 정리」): ja 1503号 · en 1503. 언어를 안 넘기면 저장값 그대로(손님용 한국어 인쇄물 보호).
    m = s.match(/^(\d{2,5})\s*호$/);
    if (m && lang === 'ja') return m[1] + '号';
    if (m && lang === 'en') return m[1];
    return s;
  }

  // ── 회원 판정 (3컬럼 OR · 회원 우선) ─────────────────────────────────────
  //  고객등급(T)·회원권구분(V)·회원구분(U) 셋 중 하나라도 회원신호면 회원.
  //  초기 회원등록 오류로 컬럼이 어긋난 케이스 대비(Min 결정).

  // 한 컬럼값이 '회원'을 가리키는지: 공란 아님 + '일반'·'비회원' 미포함
  //  → 회원권·정회원·다이아몬드·EWRC… = 회원신호 / 일반고객·일반·비회원·공란 = 아님
  function looksMember(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return false;
    if (/일반|비회원/.test(s)) return false;
    return true;
  }

  // 회원 판정. 객체(member) 또는 문자열(member_grade) 모두 허용.
  function isMember(m) {
    if (m && typeof m === 'object')
      return looksMember(m.member_grade) || looksMember(m.member_class) || looksMember(m.member_div);
    return looksMember(m);
  }

  // 화면 표시용 라벨: 실제 등급(회원권구분 V) 우선 → 고객등급(T) → 회원/일반
  function gradeLabel(m) {
    var obj = (m && typeof m === 'object');
    var cls = String((obj ? m.member_class : '') || '').trim();
    if (cls && !/일반|비회원/.test(cls)) return cls;           // 다이아몬드Ⅱ·EWRCⅡ 등
    var g = String((obj ? m.member_grade : m) || '').trim();
    if (g && g !== '회원권' && !/일반|비회원/.test(g)) return g; // 레거시: T에 실제 등급
    return isMember(m) ? '회원' : '일반';
  }

  // ── 날짜 유틸 ────────────────────────────────────────────────────────────
  //  현장 운영 데이터의 버그가 가장 잦았던 영역. 한 곳에 모아 회귀 방지.

  // 유효한 Date → 'YYYY-MM-DD' (로컬 기준). 무효/비Date → ''.
  function fmtDate(d) {
    if (!(d instanceof Date) || isNaN(d)) return '';
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  // 다양한 입력(Date·엑셀 직렬·한국어·YYYY선두·MM/DD/YYYY) → 'YYYY-MM-DD'. 실패 시 ''.
  //   엠클릭 엑셀이 SheetJS로 숫자(직렬)·문자 등 제각각으로 들어오는 걸 흡수.
  //  SheetJS(cellDates) 는 날짜 칸을 「1899-12-30 로컬 자정 + 일수」로 만들면서 그 기준 시각의 시간대 차이를 **분 단위로만** 본다.
  //  1899년의 서울은 지방평균시(+08:27:52)라 52초 모자란 Date 가 되어, 그대로 읽으면 날짜 칸이 하루 전으로 읽힌다(도쿄·UTC·미국은 오차 0).
  //  → 그 PC 시간대의 오차만큼만 더해 읽는다. 고정 60초를 더하면 오차가 없는 시간대에서 「23:59:30」처럼 시각이 붙은 칸이 다음 날로 넘어간다.
  //  오차 = 엔진이 분 단위로 알려 준 차이(getTimezoneOffset) − 실제 차이. 동쪽(서울 52초·상하이 43초)은 이르게 나와 그만큼 더하고,
  //  서쪽(상파울루 등)은 늦게 나와 날짜 칸이 이미 그날 0시 뒤라 더하지 않는다(0) — 빼는 보정은 하지 않는다(자정에 맞춘 보통 Date 가 하루 전으로 밀린다).
  //  ※ 표준시가 바뀐 날의 날짜 칸(서울 1954-03-21, 도쿄 1948~51 서머타임 시작일)은 30분·1시간 어긋나 하루 전으로 읽힌다 — 알려진 한계(칸이 글자면 해당 없음).
  var SHEET_FIX_MS = (function () {
    var b = new Date(1899, 11, 30), early = b.getTimezoneOffset() * 60000 - (b.getTime() - Date.UTC(1899, 11, 30));   // SheetJS 가 이르게 낸 만큼(ms)
    return (early > 0 && early < 60000) ? Math.round(early) : 0;
  })();
  function parseFlexDate(v) {
    if (v === null || v === undefined || v === '') return '';
    if (v instanceof Date && !isNaN(v)) return fmtDate(new Date(v.getTime() + SHEET_FIX_MS));
    // 엑셀 직렬 날짜(숫자) — cellDates 없이 읽으면 숫자(예: 45900). UTC 기준 환산.
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      var d = new Date(Math.round((v - 25569) * 86400000));
      return d.getUTCFullYear() + '-' +
        String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
        String(d.getUTCDate()).padStart(2, '0');
    }
    var s = String(v).trim();
    // 한국어 "2026년 8월 15일"
    var k = s.match(/(\d{4})\s*[년.\-\/]\s*(\d{1,2})\s*[월.\-\/]\s*(\d{1,2})/);
    if (k) return k[1] + '-' + k[2].padStart(2, '0') + '-' + k[3].padStart(2, '0');
    // YYYY 선두 (YYYY-MM-DD / YYYY/M/D / YYYYMMDD)
    var m = s.match(/(\d{4})[\-\/\.]?(\d{1,2})[\-\/\.]?(\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    // MM/DD/YYYY · M/D/YYYY (월 선두 — 연도가 뒤)
    var mdy = s.match(/^(\d{1,2})[\-\/\.](\d{1,2})[\-\/\.](\d{4})$/);
    if (mdy) return mdy[3] + '-' + mdy[1].padStart(2, '0') + '-' + mdy[2].padStart(2, '0');
    return '';
  }

  // 'YYYY-MM-DD…' 문자열 → 로컬 Date(시간대 밀림 방지). 빈값/무효 → Invalid Date.
  function parseLocalDate(s) {
    if (!s) return new Date(NaN);
    if (s instanceof Date) return s;
    var p = String(s).slice(0, 10).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  // 체류 구간 [dep1,arr1) 와 [dep2,arr2) 가 하룻밤이라도 겹치는지(정원 체크 기반).
  //   'YYYY-MM-DD' 문자열은 사전식 비교로 안전. 퇴실=arr(미점유)이라 경계는 비포함.
  function overlaps(dep1, arr1, dep2, arr2) {
    return dep1 < arr2 && dep2 < arr1;
  }

  // 박수 = 도착(arr) − 출발(dep). 음수 방지.
  function nightsBetween(dep, arr) {
    var a = parseLocalDate(dep), b = parseLocalDate(arr);
    if (isNaN(a) || isNaN(b)) return 0;
    return Math.max(0, Math.round((b - a) / 864e5));
  }

  // ── B2B(메리트↔사이젠 선계약) 정산 ──────────────────────────────────────
  //  ⚠ 현장 추가요금(추가라운드·미니바 등)과 별개. settle_merit·exec_stats 가 같은 식.
  //  숙소별 1인1박 단가. 미등록(빈값·미매칭)=0 → 호출부가 '단가 미등록' 경고/기본값 처리.
  //  2027 입국(dep ≥ 2027-01-01)부터 시즈노야도·쿠쥬 프라이빗 타운은 메리트투어에 1인1박 1,000엔을 두지 않고 지상비 전액을 송금한다(Min 2026-12-01):
  //   시즈노야도 본관 17,000 · 별채 19,000(엠클릭 룸타입 「별채」 = roomTypeAnnex) · 쿠주 15,000. 송영비는 6,000 그대로(전액). 2026 입국·다른 숙소는 종전.
  //   ⚠ 같은 식이 SQL 에도 있다 — settle_report(B2B 참고)·exec_stats. 단가를 바꾸면 그 둘도 같이(SQL 200).
  function accomRate(accom, dep, roomType) {
    var s = String(accom == null ? '' : accom);
    var y27 = String(dep == null ? '' : dep).slice(0, 10) >= '2027-01-01';
    if (/쿠주|久住|구주|장기숙박|별장전용/.test(s)) return y27 ? 15000 : 14000;
    if (/간지/.test(s)) return 16000;
    //  별채·본관이 같이 적힌 팀(개인별 룸타입은 파일에 없다) = 절반씩 → 1인 평균 18,000(Min 2026-12-01 「권장안대로」)
    if (/시즈|료칸/.test(s)) return y27 ? (roomTypeAnnex(roomType, dep) ? (/본관|本館/.test(String(roomType == null ? '' : roomType)) ? 18000 : 19000) : 17000) : 16000;
    if (/야마나미|돔하우스|별장|소보|아소/.test(s)) return 14000;
    return 0;
  }
  //  전액 송금 대상인가(2027 입국의 시즈노야도·쿠주) — 정산표에 표시를 붙이는 데 쓴다.
  function b2bFullRemit(accom, dep) {
    var s = String(accom == null ? '' : accom);
    return String(dep == null ? '' : dep).slice(0, 10) >= '2027-01-01' && /쿠주|久住|구주|장기숙박|별장전용|시즈|료칸/.test(s);
  }
  // 복합 상품의 시설별 박수 — 엠클릭 「현지 비고」에 「야마나미 10박, 시즈노야도 3박, 야마나미 15박」처럼 적는다(Min 2026-12-01).
  //  시설 낱말 → 단가표의 숙소 이름. 같은 식이 SQL b2b_lodge(SQL 202)에 있다 — 고치면 둘 다.
  var B2B_SEG_RE = /(야마나미|やまなみ|山並|시즈노야도|시즈|志津|료칸|쿠주|쿠쥬|구주|久住|간지|ガンジー|돔하우스|소보|아소)[^0-9,，、\/]*(\d+)\s*(?:박|泊)/g;
  function b2bSegments(remark) {
    var out = [], m, s = String(remark == null ? '' : remark);
    B2B_SEG_RE.lastIndex = 0;
    while ((m = B2B_SEG_RE.exec(s))) {
      var k = m[1], a = /쿠주|쿠쥬|구주|久住/.test(k) ? '쿠주힐즈' : /시즈|志津|료칸/.test(k) ? '시즈노야도 료칸' : /간지|ガンジー/.test(k) ? '간지호텔' : '야마나미리조트';
      out.push({ accom: a, nights: parseInt(m[2], 10) });
    }
    return out;
  }
  // 숙박비 = 인원×박수×단가 / 송영비 = 인원×6,000. {rate,lodge,transport,total,segs,check,full}.
  //  opt.remark(현지 비고)에 시설별 박수가 있고 그 합이 체류 박수와 같으면 시설별 단가로 나눠 계산(rate=0 · segs=나눔).
  //  check: '' · 'segSum'(나눔 합이 박수와 다름 → 팀 단가) · 'combo'(상품명에 「+」가 있는데 나눔이 없음 → 팀 단가). 정산표가 「확인 필요」로 보인다.
  function b2bFees(pax, nights, accom, dep, roomType, opt) {
    var p = Number(pax) || 0, n = Number(nights) || 0, rate = accomRate(accom, dep, roomType);
    //  나눔·「확인 필요」는 2027 입국부터(2026 이전 정산은 지금처럼 — Min 2026-12-01 「올해는 지금처럼」)
    var y27 = String(dep == null ? '' : dep).slice(0, 10) >= '2027-01-01';
    var segs = y27 ? b2bSegments(opt && opt.remark) : [], check = '', lodge, full = b2bFullRemit(accom, dep);
    var sum = segs.reduce(function (a, x) { return a + x.nights; }, 0);
    if (segs.length && sum === n) {
      lodge = segs.reduce(function (a, x) { return a + p * x.nights * accomRate(x.accom, dep, roomType); }, 0);
      full = segs.some(function (x) { return b2bFullRemit(x.accom, dep); });
      rate = 0;
    } else {
      if (segs.length) check = 'segSum';
      else if (y27 && /\+/.test(String(opt && opt.product || ''))) check = 'combo';
      segs = null; lodge = p * n * rate;
    }
    var transport = p * 6000;
    return { rate: rate, lodge: lodge, transport: transport, total: lodge + transport, segs: segs, check: check, full: full };
  }
  // 상품명 → 숙박지(canonical accom). ⚠ 판정 순서 중요:
  //  "야마나미CC"는 골프장(코스)이라 거의 모든 상품명에 들어감. 숙박지는 별개이므로
  //  쿠주힐즈(장기숙박형 별장전용)·간지호텔·시즈를 먼저 보고, 야마나미는 폴백.
  //  예) "야마나미CC 골프 투어 \"장기숙박형 별장전용\"" → 숙박지=쿠주힐즈(골프만 야마나미CC).
  function accomFromProduct(name) {
    var s = String(name == null ? '' : name);
    //  2027 상품명 「쿠쥬 프라이빗 타운 야마나미CC N박」(2027-07 예약리스트, Min 2026-11-03) — 숙소 키는 2026 과 같이 '쿠주힐즈'(명칭 전환은 2026 예약 종료 후).
    if (/쿠주힐즈|구주힐즈|쿠쥬|프라이빗\s*타운|久住|장기\s*숙박|별장전용/.test(s)) return '쿠주힐즈';
    if (/간지|ガーンジー|GUERNSEY/i.test(s)) return '간지호텔';
    if (/시즈노야도|しずの宿/.test(s)) return '시즈노야도 료칸';   // ⚠ 넓은 '료칸' 제거: 벳푸 무츠키 료칸 등 타지 료칸 오분류 방지
    if (/야마나미|돔하우스|관내별장|소보별장|아소별장/.test(s)) return '야마나미리조트';
    return '';   // 미해당 = 타 리조트(스가다이라·14hills·벳푸·시로사토·미야자키 등) → 운영 원장 제외
  }
  // 현지예약(일본 현지에서 직접 받은 예약) — 엠클릭 상품명에 「현지예약」이 들어 있다(「시즈노야도 현지예약」·「야마나미 현지예약」…). 화면의 「현지예약」 표시와 방배정 제외가 같은 판정을 쓴다.
  function isLocalBooking(name) { return /현지\s*예약/.test(String(name == null ? '' : name)); }
  // 판매구분(sale type) — 상품명 → 어느 객실 풀로 가는지의 단일 진실원.
  //  room.html 자동배정 라우팅(guessSaleType)·일별 체류 현황의 미배정 구역(needGroup)·現地精算表 룸타입 표기(settle_merit)가 같은 판정을 쓴다.
  //  2026 상품명: 「… 호텔 트윈 숙박」「… 호텔 소형트윈 숙박」「… 돔하우스 (숙박)」「… 관내별장 숙박」「여행사 …」(=돔하우스, Min 2026-08).
  //  2027 상품명(2027-07 예약리스트, Min 2026-11-03): 「호텔 숙박 야마나미CC N박」=호텔 트윈 · 「돔스테이 야마나미CC」=돔하우스 ·
  //    「소보 테라스 야마나미CC」(룸타입 4인)=소보 테라스(소보 5호 4인 1동 통째 자동배정) · 「히노키 스테이 야마나미CC」=히노키 스테이(=소보별장 2·3호 트윈 자동배정) ·
  //    「아소 프레스티지 야마나미CC」(8인)=아소별장(현장 수기·아소 후보 목록) — Min 2026-11-03 「소보 테라스는 5호로 자동배정해, 히노키 스테이는 소보별장이야. 2027년부터는 이름이 바뀐다」·
  //    「쿠쥬 프라이빗 타운 야마나미CC」=쿠주힐즈(accomFromProduct) · 간지·시즈는 2026 과 같다. 「관내별장」 표기는 2027 에 없다(Min).
  //  ⚠ 순서: 소형트윈 → 돔(돔하우스·돔스테이·여행사) → 소보 테라스 → 히노키(소보별장) → 아소 → 별장(관내) → 호텔 트윈. 2026 「여행사 … 호텔 소형트윈」은 소형트윈이 먼저라 호텔.
  //  accom 을 안 주면 accomFromProduct 로 판정한다. 야마나미 권역이 아니면 ''.
  function saleTypeFromProduct(name, accom) {
    var s = String(name == null ? '' : name);
    var ac = (accom == null || accom === undefined) ? accomFromProduct(s) : String(accom);
    if (isLocalBooking(s)) return '현지예약';
    if (ac === '야마나미리조트') {
      if (/소형\s*트윈/.test(s)) return '호텔 소형트윈';
      if (/돔\s*하우스|돔\s*스테이|ドーム|여행사/.test(s)) return '돔하우스';
      if (/소보\s*테라스/.test(s)) return '소보 테라스';
      if (/히노키|ヒノキ|hinoki|소보\s*별장/i.test(s)) return '히노키 스테이';
      if (/아소\s*프레스티지|아소\s*별장/.test(s)) return '아소별장';
      if (/별장/.test(s)) return '관내별장';
      return '호텔 트윈';
    }
    if (ac === '쿠주힐즈') return '장기숙박전용';
    if (ac === '간지호텔') return '호텔';
    if (ac === '시즈노야도 료칸') return '료칸';
    return '';
  }

  // ── 예약 현황(booking_status.html, Min 2026-12-30) — 팀 단위 예약을 날짜·숙소·출발지로 센다. 대기 예약은 부르는 쪽이 뺀다. ──
  //  place = 방배정 화면의 숙소 칸(PLACE_ITEMS)과 같은 구분 — 2026 「관내별장」 상품은 호텔에 배정하므로 호텔.
  var BK_PORTS = ['ICN', 'PUS', 'CJJ', 'LOCAL', 'NONE'], BK_NIGHTS = ['n2', 'n3', 'n4', 'n6', 'n7', 'n8'];
  var BK_FACS = ['야마나미리조트', '쿠주힐즈', '간지호텔', '시즈노야도 료칸'];
  //  출발지 규칙은 방문 통계(SQL 248 visitor_stats)와 같다 — 고치면 둘 다. 「구마모토」는 도착지가 잘못 적힌 것이라 항공사로 가른다(명단에는 인천으로 들어온다).
  function bookingRow(b) {
    var dep = String(b.dep_date || '').slice(0, 10), arr = String(b.arr_date || '').slice(0, 10), fac = accomFromProduct(b.product_name) || '기타', st = saleTypeFromProduct(b.product_name, fac);
    var n = Math.max(0, Math.round((Date.parse(arr + 'T00:00:00Z') - Date.parse(dep + 'T00:00:00Z')) / 86400000)) || 0;
    var o = String(b.origin || '').trim(), al = String(b.airline || '').toUpperCase(), port;
    if (o) port = /부산|김해/.test(o) ? 'PUS' : /인천/.test(o) ? 'ICN' : /청주/.test(o) ? 'CJJ' : /구마모토/.test(o) ? (/^ZE/.test(al) ? 'PUS' : 'ICN') : o;
    else port = st === '현지예약' ? 'LOCAL' : /^ZE/.test(al) ? 'PUS' : /^TW/.test(al) ? 'ICN' : 'NONE';
    var place = fac === '야마나미리조트' ? ({ '돔하우스': '돔하우스', '소보 테라스': '소보5동', '히노키 스테이': '소보별장', '아소별장': '아소별장' }[st] || '호텔') : fac === '시즈노야도 료칸' ? '시즈노야도' : fac;
    return { dep: dep, arr: arr, pax: Number(b.pax) || 0, nights: n, fac: fac, place: place, port: port, nk: n <= 2 ? 'n2' : n === 3 ? 'n3' : n === 4 ? 'n4' : n <= 6 ? 'n6' : n === 7 ? 'n7' : 'n8' };
  }
  //  o = { unit:'day'|'month'|'year', from, to, facs:[…], ports:[…] } (고른 것이 없으면 전체)
  //  → { buckets:[{ key, inT, inP, outT, outP, stay, d:{fac,place,port,nk} }], tot:(같은 모양) }. d.<구분>.<값> = { t:체크인 팀, p:체크인 인원, s:숙박(인·박) }
  //  체크인 = 현지 체크인 날, 체크아웃 = 현지 체크아웃 날, 숙박 = 그날 밤 묵는 인원(체크아웃 날 밤은 빼고, 기간 앞에 들어온 팀도 센다). 달·해는 그 날들의 합.
  function bookingStats(rows, o) {
    var cut = o.unit === 'year' ? 4 : o.unit === 'month' ? 7 : 10, by = {}, keys = [], DAY = 86400000;
    var mk = function (k) { return { key: k, inT: 0, inP: 0, outT: 0, outP: 0, stay: 0, d: { fac: {}, place: {}, port: {}, nk: {} } }; }, tot = mk('');
    var a = Date.parse(o.from + 'T00:00:00Z'), z = Date.parse(o.to + 'T00:00:00Z'), iso = function (t) { return new Date(t).toISOString().slice(0, 10); };
    for (var t = a; t <= z; t += DAY) { var k0 = iso(t).slice(0, cut); if (!by[k0]) { by[k0] = mk(k0); keys.push(k0); } }
    var has = function (l, v) { return !l || !l.length || l.indexOf(v) >= 0; };
    (rows || []).forEach(function (r) {
      if (!has(o.facs, r.fac) || !has(o.ports, r.port)) return;
      var add = function (date, f) { [by[date.slice(0, cut)], tot].forEach(function (b) { f(b); }); };
      var cell = function (b, f) { ['fac', 'place', 'port', 'nk'].forEach(function (g) { var c = b.d[g][r[g]] || (b.d[g][r[g]] = { t: 0, p: 0, s: 0 }); f(c); }); };
      if (r.dep >= o.from && r.dep <= o.to) add(r.dep, function (b) { b.inT++; b.inP += r.pax; cell(b, function (c) { c.t++; c.p += r.pax; }); });
      if (r.arr >= o.from && r.arr <= o.to) add(r.arr, function (b) { b.outT++; b.outP += r.pax; });
      for (var x = Math.max(a, Date.parse(r.dep + 'T00:00:00Z')), e = Math.min(z + DAY, Date.parse(r.arr + 'T00:00:00Z')); x < e; x += DAY)
        add(iso(x), function (b) { b.stay += r.pax; cell(b, function (c) { c.s += r.pax; }); });
    });
    return { buckets: keys.map(function (k) { return by[k]; }), tot: tot };
  }
  //  JPEG 그림들을 한 장에 한 쪽씩 넣은 PDF 로 묶는다(A4). pages=[{ bytes:Uint8Array, w, h }] → Uint8Array. 그림은 쪽 폭에 맞추고 위에 붙인다.
  function pdfFromJpegs(pages, land) {
    var W = land ? 841.89 : 595.28, H = land ? 595.28 : 841.89, parts = [], off = [], len = 0;
    var raw = function (u) { parts.push(u); len += u.length; };
    var put = function (s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; raw(u); };
    var obj = function (n, s) { off[n] = len; put(n + ' 0 obj\n' + s); };
    put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    obj(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map(function (_, i) { return (3 + i * 3) + ' 0 R'; }).join(' ') + '] >>\nendobj\n');
    pages.forEach(function (p, i) {
      var n = 3 + i * 3, k = Math.min(W / p.w, H / p.h), w = (p.w * k).toFixed(2), h = (p.h * k).toFixed(2), c = 'q ' + w + ' 0 0 ' + h + ' 0 ' + (H - h).toFixed(2) + ' cm /P Do Q';
      obj(n, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /P ' + (n + 2) + ' 0 R >> >> /Contents ' + (n + 1) + ' 0 R >>\nendobj\n');
      obj(n + 1, '<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream\nendobj\n');
      obj(n + 2, '<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.bytes.length + ' >>\nstream\n');
      raw(p.bytes); put('\nendstream\nendobj\n');
    });
    var at = len, N = 3 + pages.length * 3, x = 'xref\n0 ' + N + '\n0000000000 65535 f \n';
    for (var j = 1; j < N; j++) x += ('0000000000' + off[j]).slice(-10) + ' 00000 n \n';
    put(x + 'trailer\n<< /Size ' + N + ' /Root 1 0 R >>\nstartxref\n' + at + '\n%%EOF\n');
    var out = new Uint8Array(len), q = 0; parts.forEach(function (u) { out.set(u, q); q += u.length; }); return out;
  }

  // 엠클릭 예약리스트 「룸타입」 열 → 싱글 요청(Min 2026-11-03 「3번은 그렇게 다 설정되어 있는거야」 = 엠클릭에서 그렇게 설정된 값이니 믿고 쓴다).
  //  값: 「싱글」 / 「싱글,트윈」 / 「트윈」 / 「컴팩트」 / 「본관(개인온천X)」 / 「별채(개인온천O)」 / 「4인(4PERSON)」 / 「8인(8PERSON)」 … (2027-07 예약리스트 실측)
  //  · 「싱글」(트윈 계열 없이) = 전원 1인 1실 → {kind:'all', n:인원}
  //  · 「싱글,트윈」 = 일부만 싱글: s 싱글 + t 트윈 = 인원(s,t ≥ 1) 이 유일한 건 3명(1+1실)·4명(2+1실)뿐 →
  //      3명·홀수 = 남는 1명이 싱글(기존 홀수 규칙과 같다) {kind:'odd', n:1} / 4명 = {kind:'mixed', n:2}(누가 싱글인지는 모름) /
  //      그 외 짝수 = {kind:'mixed', n:0}(비고 확인). 자동배정은 'all' 만 1인 1실, 'mixed' 는 보류(수기), 'odd' 는 평소대로.
  //  · 싱글 언급 없음 = null(비고 규칙만).
  //  ⚠ 룸타입 규칙은 **입국일(dep_date) 2027-01-01 이후 예약에만**(Min 2026-11-03 「2026년 예약은 그대로 조건 건드리지말고 해. 2027년부터야」).
  //    세 번째 인자 dep(입국일 'YYYY-MM-DD' 또는 Date)이 ROOMTYPE_FROM 앞이거나 없으면 null — 2026 예약은 종전 규칙(비고만) 그대로.
  //    step1 도 2026 입국 예약에는 room_type 을 저장하지 않고, SQL 163 의 _shizu_autofill_impl 도 같은 날짜(ROOMTYPE_FROM)로 거른다.
  var ROOMTYPE_FROM = '2027-01-01';
  function roomTypeOn(dep) {
    if (dep == null || dep === '') return false;
    var s;
    if (dep instanceof Date) { if (isNaN(dep.getTime())) return false; var m = dep.getMonth() + 1, d = dep.getDate(); s = dep.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d; }
    else s = String(dep).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= ROOMTYPE_FROM;
  }
  function roomTypeSingles(rt, pax, dep) {
    if (!roomTypeOn(dep)) return null;   // 2026 예약 불변
    var s = String(rt == null ? '' : rt);
    if (!/싱글|single|シングル/i.test(s)) return null;
    var twin = /트윈|twin|ツイン|컴팩트|더블|더블/i.test(s), p = Number(pax) || 0;
    if (!twin) return { kind: 'all', n: p };
    if (p === 4) return { kind: 'mixed', n: 2 };
    if (p % 2 === 1) return { kind: 'odd', n: 1 };
    return { kind: 'mixed', n: 0 };
  }
  // 2027 컴팩트 트윈 = 컴팩트 예약에만(Min 2026-11-28 「컴팩트는 컴팩트 예약에만 쓰게 바꿔줘 현지 비고란에 기재할거야」 · 「컴팩트 N실」로 수량까지).
  //  2027년부터 컴팩트 트윈은 손님께 먼저 안내해 따로 판다 → 일반 트윈 예약·디럭스를 못 받은 회원은 컴팩트로 내려가지 않는다(방배정 room.html).
  //  신호: 현지 비고 「컴팩트」(팀 전원) · 「컴팩트 N실」(N실 = 짝 N개) · 엠클릭 룸타입 「컴팩트」(팀 전원). 둘 다 있으면 비고의 수량이 먼저.
  //  「컴팩트 불가·없음·아님·취소」·「0실」은 요청이 아니다. 입국일 2027-01-01 이후(roomTypeOn)만 — 2026 예약은 null(종전 규칙).
  //  확실히 읽히는 표기만 자동으로 정하고, 애매하면 {kind:'unsure'}(방배정이 팀을 보류 — 사람이 비고를 본다. 싱글 요청과 같은 원칙).
  //  (검토 2026-11-28: 「컴팩트 제외」「컴팩트→트윈 변경」「컴팩트 2명」을 팀 전원 컴팩트로 넘겨짚어 회원까지 디럭스에서 빠지고 보류되었다.)
  //   · 비고를 「/ , ; · 줄바꿈」으로 나눈 조각 중 컴팩트가 든 조각만 본다.
  //   · 조각 전체가 「컴팩트(트윈)(룸) 불가·없음·아님·취소·X」 = 요청 아님(룸타입 「컴팩트」도 무시).
  //   · 그 밖의 부정·변경 말(불가·없음·아닌·제외·말고·안됨·변경·대신·→)이 있으면 unsure.
  //   · 「컴팩트(트윈)(룸·객실)(으로) N실·개·室·객실」 또는 「N실 컴팩트」 = N실 — 조각에 다른 숫자가 있으면 unsure. 숫자가 없으면 전원.
  //   · 컴팩트 조각이 둘 이상 요청이면 unsure. 룸타입은 「컴팩트(트윈)」 단독만 전원, 다른 타입과 섞이면 unsure.
  var COMPACT_W = '(?:컴팩트|콤팩트|컴펙트|콤펙트|compact|コンパクト|소형(?=\\s*(?:트윈|twin|ツイン)))';   // 「소형 트윈」도 같은 뜻으로(Min 2026-12-09 — 엠클릭 룸타입은 컴팩트·컴팩트 트윈으로 만들지만 참고로). 「소형」만으로는 안 읽는다
  var COMPACT_RE = new RegExp(COMPACT_W, 'i');
  var COMPACT_NO_RE = new RegExp('^\\s*' + COMPACT_W + '\\s*(?:트윈|twin|ツイン)?\\s*(?:룸|room)?\\s*(?:불가|없음|아님|취소|x|×|cancel)\\s*[.!。]?\\s*$', 'i');
  //  미정·문의·거절·업그레이드 낱말도 「넘겨짚지 않는다」 쪽으로(재검수 2026-12-06 — 「컴팩트 미정」「NO 컴팩트」가 팀 전원 컴팩트로 읽혔다)
  var COMPACT_NEG_RE = /불가|없음|아님|아닌|취소|제외|말고|안\s*됨|안\s*함|안\s*돼|변경|대신|→|->|cancel|미정|미확정|문의|여부|검토|원치|원하지|싫|거부|거절|업그레이드|업글|upgrade|\bno\b|\bnot\b|[?？]|요청\s*[x×]/i;
  //  「컴팩트 N실」「컴팩트N」「컴팩트트윈으로 2실」 — 단위가 없어도 실 수(Min 2026-11-28 「트윈1,컴팩트1 이렇게면 각각 1실로 읽으면 돼」). 뒤에 명·인·박 등이 오면 실 수가 아니다.
  var COMPACT_N_RE = new RegExp(COMPACT_W + '(?:\\s*(?:트윈|twin|ツイン))?(?:\\s*(?:룸|room|객실))?\\s*(?:으로|로)?\\s*[:：(（]?\\s*(\\d{1,2})(?!\\d)(?!\\s*(?:명|인|분|박|일|시|층|호|동|번|pax|people))\\s*(?:실|室|개|룸|rooms?|객실)?\\s*[)）]?', 'i');
  //  같은 조각의 다른 룸타입 수(「트윈1」「스탠다드 2실」)는 컴팩트 수와 따로 — 남은 숫자가 있으면 unsure
  var COMPACT_OTHER_N_RE = /(?:스탠다드|스탠더드|디럭스|싱글|트윈|standard|deluxe|single|twin)\s*(?:트윈|twin)?\s*[:：]?\s*\d{1,2}\s*(?:실|室|개|룸|객실)?/gi;
  var COMPACT_N2_RE = new RegExp('(\\d{1,2})\\s*(?:실|室|개|객실)\\s*(?:은|는|을|를)?\\s*' + COMPACT_W, 'i');
  function compactRequest(remarkLocal, roomType, dep) {
    if (!roomTypeOn(dep)) return null;
    var pos = [], unsure = false, no = false;
    String(remarkLocal == null ? '' : remarkLocal).split(/[\n\/;,·|]+/).forEach(function (c) {
      if (!COMPACT_RE.test(c)) return;
      if (COMPACT_NO_RE.test(c)) { no = true; return; }
      if (COMPACT_NEG_RE.test(c)) { unsure = true; return; }
      var m = c.match(COMPACT_N_RE) || c.match(COMPACT_N2_RE);
      var rest = m ? c.replace(m[0], ' ').replace(COMPACT_OTHER_N_RE, ' ') : c;   // 다른 룸타입 수는 컴팩트 수를 찾았을 때만 떼어 낸다(못 찾으면 숫자가 남아 unsure)
      var digits = (rest.match(/\d+/g) || []).length;
      if (m && !digits) { var n = parseInt(m[1], 10); if (n > 0) pos.push({ kind: 'n', n: n }); else no = true; return; }
      if (digits || m) { unsure = true; return; }
      pos.push({ kind: 'all' });
    });
    if (unsure || pos.length > 1) return { kind: 'unsure', src: 'remark' };
    if (pos.length) return pos[0].kind === 'n' ? { kind: 'n', n: pos[0].n, src: 'remark' } : { kind: 'all', src: 'remark' };
    if (no) return null;
    var rt = String(roomType == null ? '' : roomType);
    if (!COMPACT_RE.test(rt)) return null;
    return new RegExp('^\\s*' + COMPACT_W + '\\s*(?:트윈|twin|ツイン)?\\s*$', 'i').test(rt) ? { kind: 'all', src: 'roomtype' } : { kind: 'unsure', src: 'roomtype' };
  }
  //  짝 나누기 — 전원: 모든 짝이 컴팩트(회원도) · N실: 일반 짝부터 N개, 모자라면 회원 짝을 뒤에서부터(앞의 회원 짝이 디럭스를 지킨다).
  //  결과 = {compact, member, general}(남은 회원 짝은 디럭스 패스, 일반 짝은 스탠다드 트윈 패스로).
  function compactSplit(memberPairs, generalPairs, req, usedRooms) {   // usedRooms = 그 팀이 이미 컴팩트 방에 든 실 수(수기 배정) — N 에서 뺀다
    var mp = (memberPairs || []).slice(), gp = (generalPairs || []).slice();
    if (!req) return { compact: [], member: mp, general: gp };
    if (req.kind === 'all') return { compact: mp.concat(gp), member: [], general: [] };
    var n = Math.max(0, (Number(req.n) || 0) - (Number(usedRooms) || 0)), out = [];
    while (n > 0 && gp.length) { out.push(gp.shift()); n--; }
    while (n > 0 && mp.length) { out.push(mp.pop()); n--; }
    return { compact: out, member: mp, general: gp };
  }
  // 룸타입 열 → 시즈노야도 別棟(별채) 선호(「별채(개인온천O)」). 현지비고 키워드(SHZ_ANNEX_RE)와 OR 로 쓴다. dep(입국일) 2027~ 만(roomTypeOn).
  var ROOMTYPE_ANNEX_RE = /별채|別棟|離れ/;
  function roomTypeAnnex(rt, dep) { return roomTypeOn(dep) && ROOMTYPE_ANNEX_RE.test(String(rt == null ? '' : rt)); }

  // ── 자회사 상품(구마모토 시내호텔·트라이얼 리조트) — 별도 원장 partner_bookings/partner_members(SQL 159, Min 2026-10-30) ──
  //  야마나미 권역 숙소가 아니라 step1 이 bookings 에서 버리던 상품. 야마나미 운영 표(bookings·guests…)에는 넣지 않고
  //  자회사 담당자만 보는 별도 원장에 적재한다(手配書·송영·식수·B2B·모니터 무영향). 상품명 → brand 는 여기 한 곳에서만 정한다.
  //  「트라이얼」표기 = Min 2026-11-02 확인(「일단 트라이얼이라는 단어 들어가」) — 전체 상품명은 추후, 다르면 re 한 줄만 고친다.
  var PARTNER_BRANDS = [
    { key: 'kumamoto', ref: 1, re: /구마모토\s*시내|쿠마모토\s*시내|熊本\s*市内|kumamoto\s*city/i,
      label: { ja: '熊本市内商品', ko: '구마모토 시내 상품', en: 'Kumamoto city products' },
      short: { ja: '熊本市内', ko: '구마모토 시내', en: 'Kumamoto city' } },
    { key: 'trial', ref: 2, re: /트라이얼|トライアル|\btrial\b/i,
      label: { ja: 'トライアルリゾート商品', ko: '트라이얼 리조트 상품', en: 'Trial Resort products' },
      short: { ja: 'トライアル', ko: '트라이얼', en: 'Trial' } },
    //  말레이시아 상품(Min 2026-12-22 「구마모토 시내 상품처럼」) — grp 'my' = 호텔·골프장·차량·요금·담당자를 구마모토 쪽(grp 없음 = 'jp')과 따로 둔다(SQL 233).
    //   실제 상품명(2026-12-22 첫 등록 140팀) = 「[N박 M일] 닐라이스프링스CC 골프 투어 - 항공사」. 나라·대표 도시 이름도 함께 잡는다. 새 상품이 생기면 re 한 줄만 고친다.
    { key: 'malaysia', ref: 3, grp: 'my', re: /말레이시아|닐라이|코타\s*키나발루|쿠알라\s*룸푸르|조호르?\s*바루|페낭|랑카위|말라카|マレーシア|コタキナバル|クアラルンプール|ジョホール|ペナン|ランカウイ|マラッカ|ニライ|malaysia|\bnilai\b|kota\s*kinabalu|kuala\s*lumpur|johor|penang|langkawi|malacca|melaka/i,
      label: { ja: 'マレーシア商品', ko: '말레이시아 상품', en: 'Malaysia products' },
      short: { ja: 'マレーシア', ko: '말레이시아', en: 'Malaysia' } }
  ];
  //  상품 묶음 — 'jp'(구마모토 시내·트라이얼) | 'my'(말레이시아). 기본 설정 표의 grp 열·권한 묶음과 같은 값(DB partner_brand_grp).
  function partnerGrp(key) { var d = partnerBrandDef(key); return (d && d.grp) || 'jp'; }
  function partnerBrandDef(key) {
    for (var i = 0; i < PARTNER_BRANDS.length; i++) if (PARTNER_BRANDS[i].key === key) return PARTNER_BRANDS[i];
    return null;
  }
  // 상품 번호(ref) — 인솔 요금 줄(partner_rates kind='guide')의 ref_id 로 DB 에 저장된다. 한번 쓴 번호는 바꾸지 않는다(새 상품은 다음 번호).
  function partnerBrandRef(key) { var d = partnerBrandDef(key); return d && d.ref ? d.ref : null; }
  //  상품명 → 'kumamoto' | 'trial' | ''(자회사 상품 아님). 콤보(「구마모토 시내호텔 3박 + 야마나미리조트 2박」)도 brand 를 돌려준다
  //  (야마나미 쪽 적재는 accomFromProduct 가 따로 판정 — 둘 다 참이면 양쪽 원장에 들어간다).
  function partnerBrand(name) {
    var s = String(name == null ? '' : name);
    for (var i = 0; i < PARTNER_BRANDS.length; i++) if (PARTNER_BRANDS[i].re.test(s)) return PARTNER_BRANDS[i].key;
    return '';
  }
  function partnerLabel(key, lang, short) {
    var d = partnerBrandDef(key); if (!d) return String(key || '');
    var m = short ? d.short : d.label; return m[lang] || m.ja;
  }
  function isoShift(ds, n) {
    var d = parseLocalDate(ds); if (isNaN(d)) return '';
    d.setDate(d.getDate() + n); return fmtDate(d);
  }
  //  자회사 상품 구간(그 숙소에 묵는 밤) — 예약 전체 [dep, arr) 안에서 상품명으로 자른다.
  //   · 「+」로 나눈 구간 중 **숙박 구간만** 본다 = 「N박」이 있거나 숙소 이름(brand·야마나미 권역 accomFromProduct)·호텔/리조트/宿 글자가 있는 구간.
  //     「3색 골프」「송영」같은 비숙박 구간은 무시한다 — 실제 엠클릭 상품명 「[4박 5일] 구마모토 시내 호텔 + 3색 골프」(2026-11 적재 8팀)가
  //     「+」 때문에 콤보로 읽혀 전부 「確認」이 붙었던 원인(2026-11-02 수정).
  //   · 숙박 구간이 brand 하나뿐 = 예약 기간 전체(sure=true, pos 'all')
  //   · 콤보(숙박 구간 2개+) = brand 구간의 「N박」 + 그 앞 숙박 구간들의 박수 합(offset) → [dep+offset, dep+offset+N).
  //     박수가 없는 숙박 구간이 꼭 하나면 예약 박수 − 나머지 합으로 채운다(「구마모토 시내호텔 + 야마나미리조트 2박」 5박 → 구마모토 3박).
  //     그래도 못 읽거나 합이 예약 박수와 다르면 전체 기간 + sure=false(화면 「確認」).
  //   머리 「[5박 6일]」은 어디에 있어도(「여행사 [2박 3일] …」) 떼고 읽는다.
  //   반환 {from,to,nights,sure,pos:'all'|'first'|'mid'|'last'}
  var LODGING_RE = /호텔|리조트|숙박|별장|료칸|旅館|ホテル|リゾート|宿|hotel|resort/i;
  function partnerSegment(name, dep, arr, brand) {
    var s = String(name == null ? '' : name).replace(/\[[^\]]*\d+\s*박[^\]]*\]/g, ' ').replace(/^\s*\[[^\]]*\]\s*/, '');
    var d = String(dep || '').slice(0, 10), a = String(arr || '').slice(0, 10);
    var total = nightsBetween(d, a);
    var def = partnerBrandDef(brand || partnerBrand(s));
    var full = { from: d, to: a, nights: total, sure: false, pos: 'all' };
    if (!d || !a || !total || !def) return full;
    var segs = s.split(/\s*[+＋]\s*/).filter(function (x) { return x.trim(); });
    var isLodging = function (sg) { return /\d+\s*박/.test(sg) || def.re.test(sg) || !!accomFromProduct(sg) || LODGING_RE.test(sg); };
    var lod = segs.filter(isLodging);
    var idx = -1; lod.forEach(function (sg, i) { if (idx < 0 && def.re.test(sg)) idx = i; });
    if (idx < 0 && !(def.grp === 'my' && lod.length < 2)) return full;   // 말레이시아는 상품명에 나라·도시가 없어도 담당자가 골라 등록할 수 있다
    var nOf = function (sg) { var ms = sg.match(/(\d+)\s*박/g); if (!ms) return NaN; return Number(ms[ms.length - 1].match(/(\d+)/)[1]); };
    if (lod.length < 2) {
      //  말레이시아의 「3박 5일」 = 밤 비행기로 돌아와 숙박이 하루 짧다 → 상품명 박수가 예약 박수보다 꼭 1 적으면 그 박수까지만 묵는다.
      var sn = def.grp === 'my' ? nOf(String(name)) : NaN;
      if (sn > 0 && sn === total - 1) return { from: d, to: isoShift(d, sn), nights: sn, sure: true, pos: 'all' };
      return { from: d, to: a, nights: total, sure: true, pos: 'all' };
    }
    var ns = lod.map(nOf);
    var missing = []; ns.forEach(function (n, i) { if (!(n >= 0)) missing.push(i); });
    if (missing.length > 1) return full;
    if (missing.length === 1) {
      var known = ns.reduce(function (x, y) { return x + (y >= 0 ? y : 0); }, 0);
      var rest = total - known; if (!(rest > 0)) return full;
      ns[missing[0]] = rest;
    }
    var n = ns[idx]; if (!(n > 0)) return full;
    var sum = ns.reduce(function (x, y) { return x + y; }, 0);
    if (sum !== total) return full;   // 상품명 박수 합 ≠ 예약 박수 → 날짜를 믿을 수 없다
    var offset = 0; for (var i = 0; i < idx; i++) offset += ns[i];
    var from = isoShift(d, offset), to = isoShift(from, n);
    return { from: from, to: to, nights: n, sure: true, pos: idx === 0 ? 'first' : (idx === lod.length - 1 ? 'last' : 'mid') };
  }

  //  엠클릭 두 파일(예약리스트·일행별예약) → 별도 원장 행(partner_bookings·partner_members). 데이터 등록(step1)과 말레이시아 데이터 등록이 같이 쓴다.
  //   opt.brandOf(행) → 상품 열쇠('' = 이 등록에서 받지 않음) · opt.sessYm = 출발일을 못 읽은 팀의 달 · opt.now = 동기화 시각(테스트용).
  //   전화는 읽지 않는다. 「비고」「항공비고」도 읽지 않는다(현지비고만 — Min 2026-12-09).
  var PARTNER_STATUS = ['견적', '대기', '확정', '정산'];
  function partnerImportRows(res, ilh, opt) {
    opt = opt || {};
    var out = { bookings: [], members: [], byBrand: {}, seqs: new Set(), unsure: 0 }, repOf = {}, byTeam = {}, now = opt.now || new Date().toISOString();
    var str = function (v) { return String(v == null ? '' : v).trim(); }, iso = function (v) { return parseFlexDate(v) || null; };
    var pick = function (r) { for (var i = 1; i < arguments.length; i++) { var v = str(r[arguments[i]]); if (v) return v; } return ''; };
    (res || []).forEach(function (r) {
      var status = str(r['구분']); if (PARTNER_STATUS.indexOf(status) < 0) return;
      var seq = parseInt(str(r['eventSeq']), 10); if (!seq) return;
      var pname = String(r['상품명'] || ''), brand = opt.brandOf ? opt.brandOf(r) : partnerBrand(pname); if (!brand) return;
      var dep = iso(r['출발일자']), arr = iso(r['도착일자']);
      //  말레이시아 상품명에 박수가 없으면 「기간」 열(「3박 5일」)의 박수를 쓴다
      var seg = partnerSegment(partnerGrp(brand) === 'my' && !/\d+\s*박/.test(pname) ? pname + ' [' + str(r['기간']) + ']' : pname, dep, arr, brand);
      //  상품명에 상품 이름이 없어도 사람이 그 상품으로 고른 팀(말레이시아 등록 화면)은 예약 기간 전체로 두고 「확인」을 붙인다.
      if (!seg.sure) out.unsure++;
      var rl = pick(r, '현지 비고', '현지비고', '현지전달비고', '현지 전달비고');
      var ag = partnerAgency({ explicit: pick(r, '여행사', '거래처', '판매처', '대리점'), remark: '', remark_local: rl, product_name: pname });
      //  말레이시아 상품명의 「여행사」 = 메리트와 연계된 여행사라는 뜻(Min 2026-12-22) — 이름을 적어 달라는 「미기재」로 보지 않는다. 구마모토 쪽은 그대로.
      if (ag === '여행사(미기재)' && partnerGrp(brand) === 'my') ag = '메리트 연계 여행사';
      out.bookings.push({ event_seq: seq, brand: brand, event_no: str(r['행사번호']) || null, status: status, rep_name: str(r['대표고객']) || null,
        member_type: str(r['회원권구분']) || null, pax: Number(r['예약'] || 0) || 0, dep_date: dep, arr_date: arr,
        seg_from: seg.from || dep, seg_to: seg.to || arr, seg_nights: seg.nights || null, seg_sure: !!seg.sure, combo: !!accomFromProduct(pname),
        product_name: pname || null, nights_label: str(r['기간']) || null, origin: str(r['출발지']) || null, airline: str(r['항공']) || null,
        remark: null, remark_local: rl || null,
        agency: ag,
        reserved_at: iso(r['예약일자'] || r['예약일']), session_ym: (dep || '').slice(0, 7) || opt.sessYm || null, synced_at: now });
      out.byBrand[brand] = (out.byBrand[brand] || 0) + 1; out.seqs.add(seq); repOf[seq] = str(r['대표고객']);
    });
    (ilh || []).forEach(function (r) {
      var id = parseInt(str(r['pkgPsgrSeq']), 10), seq = parseInt(str(r['eventSeq']), 10);
      if (!id || !seq || !out.seqs.has(seq)) return;
      (byTeam[seq] = byTeam[seq] || []).push({ no: Number(r['No'] || 0) || 0, row: { id: id, name_kr: str(r['고객명']) || null,
        name_en: [str(r['영문성']), str(r['영문이름'])].filter(Boolean).join(' ') || null, gender: str(r['성별']) || null,
        name_en_last: str(r['영문성']) || null, name_en_first: str(r['영문이름']) || null,
        birth: iso(r['생년월일']), passport_no: str(r['여권번호']) || null, passport_exp: iso(pick(r, '만료일', '여권만료일', '여권 만료일')), passport_country: pick(r, '발행국가', '발행국', '여권발행국', '국적') || null,
        dep_flight: str(r['출발편']) || null, ret_flight: str(r['귀국편']) || null, origin: str(r['출발지']) || null, airline: str(r['항공사']) || null,
        dep_time: str(r['한국출발']) || null, loc_arr_time: str(r['현지도착']) || null, ret_dep_time: str(r['현지출발']) || null, kor_arr_time: str(r['한국도착']) || null } });
    });
    Object.keys(byTeam).forEach(function (k) {
      var seq = +k, list = byTeam[k].sort(function (a, b) { return a.no - b.no; }).map(function (x) { return x.row; });
      var ri = repIndex(list, repOf[seq]);   // 대표자 = 예약리스트 대표고객(없으면 첫 사람)
      list.forEach(function (p, i) { out.members.push(Object.assign({}, p, { event_seq: seq, seq_in_team: i + 1, is_rep: i === ri })); });
    });
    return out;
  }
  //  비고 → 수배 자동 채움에 보낼 행. 호텔·골프장은 그 팀 상품과 같은 묶음(grp) 것만 견준다.
  function partnerPlanRows(live, hotels, courses) {
    return (live || []).map(function (b) {
      var g = partnerGrp(b.brand), mine = function (l) { return (l || []).filter(function (x) { return (x.grp || 'jp') === g; }); };
      var p = partnerRemarkPlan([b.remark, b.remark_local], { pax: b.pax, hotels: mine(hotels), courses: mine(courses), segFrom: b.seg_from, segTo: b.seg_to, product: b.product_name });
      //  말레이시아는 비고에 호텔이 없으면 기본 설정의 맨 위 호텔(목록은 정렬 순서로 온다) — 한 리조트 상품이라 비고에 적지 않는다(Min 2026-12-22)
      var dh = g === 'my' ? mine(hotels)[0] : null, hid = p.hotelId || (dh && dh.id) || null;
      return { event_seq: b.event_seq, hotel_id: hid, hr: !!hid, twin: p.twin, single: p.single, triple: p.triple, staff: null, auto_sig: p.sig,
        golf: p.golf.filter(function (x) { return x.date && x.courseId; }).map(function (x, i) { return { play_date: x.date, course_id: x.courseId, sort: i }; }) };
    });
  }
  //  말레이시아 등록 미리보기 — 파일의 상품명별 팀 수와 「말레이시아로 볼지」. auto = 상품명으로 판정, known = 이미 말레이시아로 등록된 팀이 있음(이름이 안 맞아도 계속 잡는다).
  //   야마나미 권역·구마모토 쪽 상품은 목록에 넣지 않는다(고를 수 없다).
  function partnerImportProducts(res, knownSeqs, brand) {
    var by = {}, known = knownSeqs || new Set();
    (res || []).forEach(function (r) {
      var status = String(r['구분'] == null ? '' : r['구분']).trim(), seq = parseInt(String(r['eventSeq'] || ''), 10), n = String(r['상품명'] || '').trim();
      if (PARTNER_STATUS.indexOf(status) < 0 || !seq || !n) return;
      var b = partnerBrand(n); if (b !== brand && (b || accomFromProduct(n) || /테스트\s*상품/.test(n))) return;
      var o = by[n] || (by[n] = { name: n, teams: 0, pax: 0, auto: b === brand, known: false });
      o.teams++; o.pax += Number(r['예약'] || 0) || 0; if (known.has(seq)) o.known = true;
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return (b.auto || b.known) - (a.auto || a.known) || b.teams - a.teams || a.name.localeCompare(b.name); });
  }

  //  여행사(판매처) — Min 2026-11-02 「타 여행사 원장도 엠클릭에 넣고 메리트투어가 함께 관리 · 여행사 명은 따로 적어줄거임」
  //                 + Min 2026-11-04 「비고뿐 아니라 상품명에도 여행사·여행사명을 기재할 것 — 그것도 판정」.
  //   ① 예약리스트에 여행사/거래처/판매처 열이 있으면 그 값(explicit)
  //   ② 비고·현지비고의 「여행사: ○○」「여행사(○○)」「여행사 ○○투어」「[○○투어]」「○○여행사 …」 — 그 예약에만 적은 것이라 상품명보다 먼저
  //   ③ 상품명의 같은 형태(예 「여행사 우속투어 [2박 3일] 구마모토 시내 호텔 + 3색 골프」·「여행사: SOM 트래블 [3박 4일] …」)
  //   ③-2 상품명에 「여행사」 표시가 있고 **끝에 「 - ○○투어」**가 붙은 꼴(Min 2026-11-11 실제 엠클릭 상품명
  //        「여행사 [3박 4일] 구마모토 시내 호텔 + 3색 골프 - 우석투어」) → 그 이름. 끝의 (KE) 같은 괄호는 떼고 본다.
  //   ④ 상품명에 「여행사」만 있으면 '여행사(미기재)'(어느 여행사인지 적어 달라는 표시) ⑤ 그 외 '메리트투어'(엠클릭 기본 판매처).
  //   「여행사」라는 말이 없는 「○○투어」 토큰은 보지 않는다 — 「시즈노야도 료칸 골프 투어」처럼 상품명 자체에 「투어」가 흔해 오판한다.
  var AGENCY_SUFFIX = '(?:투어|여행사|여행|트래블|관광|ツアー|トラベル|観光|旅行|tour|travel)';
  var AG_STOP = '\\n,，、/|)）\\]\\[(（·';                                  // 이름이 끝나는 글자(구분자·괄호·대괄호·가운뎃점)
  var AG_TOK = '[^\\s' + AG_STOP + ']';
  var AG_RE_COLON = new RegExp('여행사\\s*[:：=]\\s*([^' + AG_STOP + ']+)');                                                           // 여행사: ○○
  var AG_RE_PAREN = new RegExp('여행사\\s*[(（]\\s*([^)）\\n]{1,30}?)\\s*[)）]');                                                        // 여행사(○○)
  var AG_RE_WORD = new RegExp('여행사\\s+((?:[^\\s\\d' + AG_STOP + ']' + AG_TOK + '*\\s+)?' + AG_TOK + '*' + AGENCY_SUFFIX + AG_TOK + '*)', 'i');   // 여행사 ○○투어 · 여행사 SOM 트래블
  var AG_RE_BRACK = new RegExp('\\[\\s*([^\\]\\n]{1,24}?' + AGENCY_SUFFIX + ')\\s*\\]', 'i');                                        // [○○투어]
  var AG_RE_LEAD = new RegExp('^\\s*(' + AG_TOK + '{1,20}여행사)(?=\\s|\\[|$)');                                                        // 한성여행사 [2박 3일] …
  var AG_RE_SUFFIX_END = new RegExp(AGENCY_SUFFIX + '$', 'i');
  function _agencyIn(txt) {                       // 한 문자열(비고 또는 상품명)에서 여행사 이름 — 없으면 ''
    txt = String(txt == null ? '' : txt); if (!txt) return '';
    var m = txt.match(AG_RE_COLON) || txt.match(AG_RE_PAREN) || txt.match(AG_RE_WORD) || txt.match(AG_RE_BRACK) || txt.match(AG_RE_LEAD);
    if (!m) return '';
    var tok = m[1].trim().split(/\s+/).filter(Boolean);
    for (var i = 0; i < tok.length; i++) if (AG_RE_SUFFIX_END.test(tok[i])) { tok = tok.slice(0, i + 1); break; }   // 「여행사: 한성투어 늦은 도착」 → 한성투어
    var name = tok.join(' ');
    return /^여행사$/.test(name) ? '' : name;
  }
  //  상품명 끝의 「 - ○○투어」 — 「여행사」 표시가 있는 상품명에서만, 이름에 투어·여행사·트래블·관광이 들어 있을 때만(「- 대한항공」「- 골프 투어」는 아님).
  var AG_MARK = /(^|[\s\[(（])여행사(?![가-힣A-Za-z])/;
  var AG_TAIL_RE = /[-–—―−－]\s*([^-–—―−－+\/|,，、()（）\[\]]{2,24})$/;
  var AG_TAIL_NO = /골프|호텔|리조트|숙박|료칸|항공|포함|\d\s*(?:박|일|색)/;
  var AG_SUFFIX_ANY = new RegExp(AGENCY_SUFFIX, 'i'), AG_SUFFIX_ONLY = new RegExp('^' + AGENCY_SUFFIX + '$', 'i');
  function _agencyTail(pn) {
    pn = String(pn == null ? '' : pn); if (!AG_MARK.test(pn)) return '';
    var s = pn.replace(/\s+$/, '');
    for (var k = 0; k < 3; k++) s = s.replace(/\s*[(（\[][^()（）\[\]]*[)）\]]$/, '');   // 끝의 (KE)·(TW/KE)·[특가] 같은 괄호 덩어리는 떼고 본다
    var m = s.match(AG_TAIL_RE); if (!m) return '';
    var name = m[1].trim().replace(/\s+/g, ' ');
    if (!AG_SUFFIX_ANY.test(name) || AG_SUFFIX_ONLY.test(name) || AG_TAIL_NO.test(name)) return '';
    return name;
  }
  // LGC 예약번호 — LGC(현지 담당 회사)에서 받아 엠클릭으로 옮긴 예약은 비고 앞에 「LGC0001 / …」 로 적었다(Min 2026-11-11).
  //  현지 비고(remark_local) → 비고(remark) 순으로 첫 「LGC + 숫자」를 「LGC0001」 꼴로 돌려준다. 없으면 ''.
  var LGC_RE = /\bLGC[\s\-_]*([0-9]{1,8})/i;
  //  LGC 예약번호를 한 꼴로 — 숫자만 뽑아 'LGC' + 4자리(DB 의 partner_lgc_norm 과 같은 규칙, SQL 215). 숫자가 없으면 빈 값.
  function partnerLgcNorm(v) { var m = String(v == null ? '' : v).match(/([0-9]{1,6})/); if (!m) return ''; var n = String(Number(m[1])); while (n.length < 4) n = '0' + n; return 'LGC' + n; }
  function lgcNo(remarkLocal, remark) {
    var srcs = [remarkLocal, remark];
    for (var i = 0; i < srcs.length; i++) { var m = String(srcs[i] || '').match(LGC_RE); if (m) return 'LGC' + m[1]; }
    return '';
  }
  // ── 통합 수배서(엑셀 양식 SZFORM:3) → 수배 원장 등록값 (Min 2026-12-09 · 2판·3판 2026-12-11) ─────────────────
  //  여행사가 적어 보낸 수배서 파일 한 개 = 팀 하나. cells = { 'B5': 값, … } (엑셀 원값: 글자 · 숫자(날짜 일련번호·시각 분수) · Date).
  //  칸 자리는 양식 2판에 고정(스크래치의 양식 생성기와 같은 자리). 자동 계산 칸(인원·대표·박 수·트윈)은 **다시 계산한다** —
  //  수식 결과가 저장되지 않은 파일(다른 프로그램으로 저장)에서도 같은 값이 나오게.
  //  호텔·객실·골프장은 수배 화면의 「비고 자동 채움」이 읽는 글(remark)로 만들어 넘긴다 — 엠클릭 팀과 같은 길로 채워진다.
  //  2판(Min 「눈에 딱 들어오지 않는다 … 아예 바꾸자. 아직 사용 전」): 금액 계산·현지 기입 칸·변경내역을 없애고, 대표 연락처·픽업 피켓·희망 골프장(목록)·희망 티업을 넣었다. 1판 파일은 읽지 않는다.
  //  3판(Min 2026-12-11 「LGC 양식에 없는 내용을 굳이 넣지 말고 깔끔하게」): LGC 정리 시트에 없는 칸(연락처·지상비·대표 연락처·피켓·항공 비고·숙소 요청·희망 골프장·희망 티업·골프 비고·명단 비고)을 뺐다.
  //   남긴 예외 = 구분·상품·생년월일·여권(등록·호텔 제출에 쓴다). 칸 자리가 바뀌어 1·2판 파일은 읽지 않는다(쓰기 전이라 나간 파일 없음).
  var PF = { marker: 'N1', agency: 'B5', staff: 'F5', kind: 'I5', agencyRef: 'L5', dep: 'B6', arr: 'F6', product: 'B7', rep: 'F7', pax: 'I7',
    fin: 10, fout: 11, hotelWish: 'B13', twin: 'F13', single: 'H13', dbl: 'J13', triple: 'L13',
    golf0: 16, golfN: 8, mem0: 26, memN: 24, request: 'A51' };
  var PF_PORT = { ICN: '인천', PUS: '김해', GMP: '김포', TAE: '대구', CJJ: '청주', KMJ: '구마모토', FUK: '후쿠오카' };
  function _pfStr(v) { return v == null ? '' : (v instanceof Date ? '' : String(v)).replace(/ /g, ' ').trim(); }
  function _pfDate(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) { if (isNaN(v)) return ''; var d = new Date(v.getTime() + 12 * 3600000); return d.toISOString().slice(0, 10); }   // 시간대로 전날 밤이 되는 값(SheetJS)을 바로잡는다
    if (typeof v === 'number') { if (!(v > 1 && v < 80000)) return ''; return new Date(Date.UTC(1899, 11, 30) + Math.floor(v + 1e-6) * 86400000).toISOString().slice(0, 10); }
    var m = String(v).trim().match(/^(\d{4})[.\-\/년]\s*(\d{1,2})[.\-\/월]\s*(\d{1,2})/);
    if (!m) return ''; var mo = Number(m[2]), da = Number(m[3]); if (mo < 1 || mo > 12 || da < 1 || da > 31) return '';
    return m[1] + '-' + (mo < 10 ? '0' : '') + mo + '-' + (da < 10 ? '0' : '') + da;
  }
  function _pfTime(v) {
    if (v == null || v === '') return '';
    var mins = null;
    if (v instanceof Date) { if (isNaN(v)) return ''; mins = v.getUTCHours() * 60 + v.getUTCMinutes(); }
    else if (typeof v === 'number') { var f = v - Math.floor(v); mins = Math.round(f * 1440); if (mins >= 1440) mins = 0; }
    else { var m = String(v).trim().match(/^(\d{1,2})\s*[:：]\s*(\d{2})/); if (!m) return ''; mins = Number(m[1]) * 60 + Number(m[2]); }
    if (mins == null || mins < 0 || mins >= 1440) return '';
    var h = Math.floor(mins / 60), mi = mins % 60; return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }
  function _pfInt(v) { var n = Math.floor(Number(String(v == null ? '' : v).replace(/[,\s]/g, ''))); return (isFinite(n) && n > 0) ? n : 0; }
  function _pfNum(v) { var n = Number(String(v == null ? '' : v).replace(/[,\s]/g, '')); return (isFinite(n) && n > 0) ? n : 0; }
  function _pfGender(v) { var s = _pfStr(v).toUpperCase(); if (/^(M|MALE|남|男)/.test(s)) return 'M'; if (/^(F|FEMALE|여|女)/.test(s)) return 'F'; return ''; }
  function _pfFlight(cells, row) {
    var from = _pfStr(cells['D' + row]), to = _pfStr(cells['F' + row]);
    return { flight: _pfStr(cells['B' + row]).toUpperCase().replace(/\s+/g, ''), from: from, to: to,
      dep_time: _pfTime(cells['H' + row]), arr_time: _pfTime(cells['J' + row]), note: '' };
  }
  function _pfRemark(o) {   // 수배 화면 자동 채움이 읽는 글 — 양식·LGC 시트 공통
    var parts = [];
    if (o.ext_no) parts.push(o.ext_no);
    if (o.agency) parts.push('여행사: ' + o.agency);
    if (o.hotel) parts.push(o.hotel);
    if (o.singleAsked > 0) parts.push('싱글룸 ' + o.singleAsked);
    if (o.triple > 0) parts.push('트리플 ' + o.triple);
    if (o.dbl > 0) parts.push('더블 ' + o.dbl + '실');
    var gs = (o.golf || []).filter(function (g) { return g.course; }).map(function (g) { return Number(g.date.slice(5, 7)) + '/' + Number(g.date.slice(8, 10)) + ' ' + g.course; });
    if (gs.length) parts.push('골프장: ' + gs.join(', '));
    //  티오프 시각은 날짜 없이 라운드 순서대로만 적는다 — 날짜를 붙이면 자동 채움이 코스 날짜로 읽는다
    var tees = (o.golf || []).some(function (g) { return g.tee; }) ? '티오프(라운드 순): ' + o.golf.map(function (g) { return g.tee || '–'; }).join(' · ') : '';
    var tail = [tees].concat(o.tail || []).filter(Boolean).join('\n');
    return parts.join(' / ') + (tail ? '\n' + tail : '');
  }
  function partnerFormParse(cells) {
    cells = cells || {};
    var out = { ok: false, errors: [], warns: [], src: 'form' };
    var title = _pfStr(cells.A1);
    if (!/^SZFORM:3$/.test(_pfStr(cells[PF.marker])) && !(/수\s*배\s*서/.test(title) && /BOOKING REQUEST/i.test(title) && !/^SZFORM:[12]$/.test(_pfStr(cells[PF.marker])))) { out.errors.push('notForm'); return out; }
    var kind = _pfStr(cells[PF.kind]);
    out.action = /취소|キャンセル|cancel/i.test(kind) ? 'cancel' : (/변경|変更|change/i.test(kind) ? 'change' : 'new');
    out.agency = _pfStr(cells[PF.agency]); out.staff = _pfStr(cells[PF.staff]); out.contact = '';
    out.ext_no = ''; out.agencyRef = _pfStr(cells[PF.agencyRef]).slice(0, 40); out.product = _pfStr(cells[PF.product]) || '구마모토 시내 호텔 + 골프';   /* L5 = 여행사가 자기 쪽에서 쓰는 관리번호(있으면). LGC 번호는 등록할 때 시스템이 붙인다(SQL 216) */
    out.brand = /트라이얼|トライアル|trial/i.test(out.product) ? 'trial' : 'kumamoto';
    out.dep = _pfDate(cells[PF.dep]); out.arr = _pfDate(cells[PF.arr]);
    out.nights = (out.dep && out.arr) ? nightsBetween(out.dep, out.arr) : 0;
    out.repTel = ''; out.picket = '';
    if (!out.agency) out.errors.push('noAgency');
    if (!out.dep || !out.arr || !(out.arr > out.dep) || out.nights > 60) out.errors.push('badDates');
    // 명단
    var ms = [], gaps = 0, i, r;
    for (i = 0; i < PF.memN; i++) {
      r = PF.mem0 + i; var nm = _pfStr(cells['B' + r]), en = _pfStr(cells['C' + r]).replace(/[\/,]+/g, ' ').replace(/\s+/g, ' ').trim();   // 「KIM/HYUNG JU」 꼴도 받는다
      if (!nm && !en) continue;
      var sp = en.indexOf(' '), g = _pfGender(cells['E' + r]), birth = _pfDate(cells['F' + r]);
      if (!nm || !en || !g || !birth) gaps++;
      ms.push({ seq_in_team: ms.length + 1, is_rep: ms.length === 0, name_kr: nm, name_en: en.toUpperCase(),
        name_en_last: (sp > 0 ? en.slice(0, sp) : en).toUpperCase(), name_en_first: (sp > 0 ? en.slice(sp + 1) : '').toUpperCase(),
        gender: g, birth: birth, passport_no: _pfStr(cells['G' + r]).toUpperCase().replace(/\s+/g, ''), passport_exp: _pfDate(cells['H' + r]),
        passport_country: 'KOR', room: _pfStr(cells['I' + r]), grp: _pfStr(cells['K' + r]), note: '' });
    }
    /* 인원 칸에 적은 수가 명단 수와 다르면 알린다(등록은 명단 기준) */
    var paxAsk = Number((String(cells[PF.pax] == null ? '' : cells[PF.pax]).match(/\d+/) || [0])[0]);
    if (paxAsk > 0 && ms.length && paxAsk !== ms.length) out.warns.push('paxMismatch');
    /* 대표자 칸에 적은 이름이 명단에 있으면 그 사람을 맨 앞으로(등록은 첫 줄 = 대표). 명단에 없으면 알리고 첫 줄 그대로 */
    var repAsk = _pfStr(cells[PF.rep]).replace(/\s+/g, '');
    if (repAsk && ms.length) {
      var ri = -1; for (var q = 0; q < ms.length; q++) if (String(ms[q].name_kr || '').replace(/\s+/g, '') === repAsk) { ri = q; break; }
      if (ri > 0) { ms.unshift(ms.splice(ri, 1)[0]); for (q = 0; q < ms.length; q++) { ms[q].seq_in_team = q + 1; ms[q].is_rep = q === 0; } }
      else if (ri < 0) out.warns.push('repNotInList');
    }
    out.members = ms; out.pax = ms.length; out.rep = ms.length ? (ms[0].name_kr || ms[0].name_en) : '';
    if (!ms.length) out.errors.push('noMembers'); else if (gaps) out.warns.push('memberGaps');
    // 항공
    out.fin = _pfFlight(cells, PF.fin); out.fout = _pfFlight(cells, PF.fout);
    if (!out.fin.flight) out.warns.push('noFlightIn'); if (!out.fout.flight) out.warns.push('noFlightOut');
    var pc = (out.fin.from.match(/^[A-Za-z]{3}/) || [''])[0].toUpperCase();
    out.origin = PF_PORT[pc] || out.fin.from.replace(/^[A-Za-z]{3}\s*/, '');
    out.airline = (out.fin.flight.match(/^[A-Z0-9]{2}(?=\d)/) || [''])[0];
    // 객실 — 싱글·더블·트리플은 적은 값, 트윈은 인원에서. 트윈 칸에 적은 수(1 이상)가 그 계산과 다르면 알린다(0·빈칸 = 안 적음)
    var asked = _pfInt(cells[PF.single]);
    out.single = Math.min(asked, out.pax); out.triple = _pfInt(cells[PF.triple]); out.dbl = _pfInt(cells[PF.dbl]);
    var rest = out.pax - out.single - out.triple * 3 - out.dbl * 2;
    if (rest < 0) { out.warns.push('roomMismatch'); rest = Math.max(0, out.pax - out.single); out.triple = 0; out.dbl = 0; }
    out.twin = Math.floor(rest / 2); if (rest % 2) out.single += 1;
    var twAsk = _pfInt(cells[PF.twin]);
    if (twAsk > 0 && (twAsk !== out.twin || rest % 2) && out.warns.indexOf('roomMismatch') < 0) out.warns.push('roomMismatch');
    out.hotelWish = _pfStr(cells[PF.hotelWish]); out.hotelFix = ''; out.hotelNote = '';
    var hotel = out.hotelWish; if (/동급|현지\s*지정|同等|現地指定/.test(hotel)) hotel = '';
    out.hotel = hotel;
    out.price = { note: '' };   /* 금액 칸은 없다(요금은 따로 확인) */
    // 골프 — 날짜는 도착일 + 줄 순서(양식의 날짜 칸은 수식이라 다시 계산한다). 골프장은 그 날짜에 정해 적은 것만(희망 목록은 따로)
    var golf = [];
    for (i = 0; i < PF.golfN && out.dep; i++) {
      r = PF.golf0 + i; var ds = isoShift(out.dep, i); if (out.arr && ds > out.arr) break;
      var rd = _pfStr(cells['C' + r]), cw = _pfStr(cells['D' + r]), tee = _pfTime(cells['J' + r]) || '';
      var on = /^[○◯oO0〇]$/.test(rd) || (!/^[–\-−ー—xX×]?$/.test(rd)) || (!rd && (cw || tee));
      if (!on) continue;
      var course = cw; if (/현지\s*지정|現地指定|3\s*색|3\s*色/.test(course)) course = '';
      golf.push({ date: ds, course: course, hole: 18, tee: tee, wish: cw, fixed: false, note: '' });
    }
    out.golf = golf;
    out.golfWish = ''; out.teeWish = '';
    out.request = _pfStr(cells[PF.request]); out.local = '';
    out.remark = _pfRemark({ ext_no: '', agency: out.agency, hotel: hotel, singleAsked: asked > 0 ? out.single : 0, triple: out.triple, dbl: out.dbl, golf: golf,
      tail: [out.request] });
    out.ok = out.errors.length === 0;
    return out;
  }
  // ── LGC 정리 시트(시트 이름 「102」) → 수배 원장 등록값 (Min 2026-12-11 「LGC 시트 그대로 올리는 기능도 … 우선은 사용하게」) ──
  //  LGC 가 여행사 예약서를 옮겨 적어 관리하는 시트. 파일마다 칸 자리가 같다(2026-12 받은 10개 파일로 확인):
  //   A1 예약번호(LGC0113 · 비면 파일 이름에서) · B4 발주처 · T5 발주처(한글) · E5 인원 · I5 기간 「26.12.16(水)-26.12.19(土)」
  //   8~9행 항공(B8 입국편 · D8/D9 출발/도착 시각 · H8 귀국편 · J8/J9 · N9 P9 Q9 R9 공항) · 12~13행 메모
  //   15~21행 날짜별 송영 「12月17日(木) アマネクホテル → グランドチャンピオン(09:12)」 → 그날 골프장·티오프·호텔
  //   22행 객실 「ツイン 1部屋」 · 25행부터 명단(B 한글 이름 · C 영문 성 · E 영문 이름 · H 성별 · I 방 · K 조). 생년월일·여권은 없다.
  //  결과는 partnerFormParse 와 같은 꼴(src:'lgc') — 같은 등록 길을 탄다. 같은 팀 찾기 = 예약번호.
  function _lgcYmd(yy, m, d) { var y = Number(yy); if (y < 100) y += 2000; m = Number(m); d = Number(d); if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return ''; return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d; }
  function partnerLgcIsSheet(cells) { cells = cells || {}; return /発注先/.test(_pfStr(cells.A4)) && /出国/.test(_pfStr(cells.A8)); }
  function partnerLgcParse(cells, fileName) {
    cells = cells || {};
    var out = { ok: false, errors: [], warns: [], src: 'lgc', action: 'new' };
    if (!partnerLgcIsSheet(cells)) { out.errors.push('notForm'); return out; }
    var S = function (a) { return _half(_pfStr(cells[a])); };
    var no = (S('A1').match(/LGC\s*\d{3,6}/i) || String(fileName || '').match(/LGC\s*\d{3,6}/i) || [''])[0].replace(/\s+/g, '').toUpperCase();
    no = no ? partnerLgcNorm(no) : ''; out.ext_no = no; if (!no) out.warns.push('lgcNoNumber');
    out.agency = S('T5') || S('S5') || S('B4'); out.staff = S('F4'); out.contact = '';
    var loc = S('N5') + ' ' + S('B4') + ' ' + S('A12');
    out.brand = /트라이얼\s*리조트|トライアルリゾート/.test(loc) ? 'trial' : 'kumamoto';
    out.product = out.brand === 'trial' ? '아소 트라이얼 리조트 + 골프' : '구마모토 시내 호텔 + 골프';
    var pm = S('I5').match(/(\d{2,4})\.(\d{1,2})\.(\d{1,2})[^\d]*[-~〜–—][^\d]*(?:(\d{2,4})\.)?(\d{1,2})\.(\d{1,2})/);
    out.dep = pm ? _lgcYmd(pm[1], pm[2], pm[3]) : ''; out.arr = pm ? _lgcYmd(pm[4] || pm[1], pm[5], pm[6]) : '';
    if (out.dep && out.arr && out.arr < out.dep && pm && !pm[4]) out.arr = _lgcYmd(Number(pm[1]) + 1, pm[5], pm[6]);
    out.nights = (out.dep && out.arr) ? nightsBetween(out.dep, out.arr) : 0;
    if (!out.agency) out.errors.push('noAgency');
    if (!out.dep || !out.arr || !(out.arr > out.dep) || out.nights > 60) out.errors.push('badDates');
    // 명단
    var ms = [], r, blank = 0;
    for (r = 25; r <= 90 && blank < 6; r++) {
      var nm = S('B' + r), ln = S('C' + r), fn = S('E' + r);
      if (!nm && !ln && !fn) { blank++; continue; } blank = 0;
      if (/^(名前|苗字|番号)/.test(nm) || /^苗字/.test(ln)) continue;
      var en = (ln + ' ' + fn).replace(/\s+/g, ' ').trim().toUpperCase();
      ms.push({ seq_in_team: ms.length + 1, is_rep: ms.length === 0, name_kr: nm, name_en: en, name_en_last: ln.toUpperCase(), name_en_first: fn.replace(/\s+/g, ' ').toUpperCase(),
        gender: _pfGender(cells['H' + r]), birth: '', passport_no: '', passport_exp: '', passport_country: 'KOR', room: S('I' + r).replace(/\.0$/, ''), grp: S('K' + r).replace(/\.0$/, ''), note: '' });
    }
    out.members = ms; out.pax = ms.length; out.rep = ms.length ? (ms[0].name_kr || ms[0].name_en) : '';
    if (!ms.length) out.errors.push('noMembers');
    var px = _pfInt(S('E5')); if (px && ms.length && px !== ms.length) out.warns.push('paxMismatch');
    // 항공
    out.fin = { flight: S('B8').toUpperCase().replace(/\s+/g, ''), from: S('N9'), to: S('P9'), dep_time: _pfTime(cells.D8), arr_time: _pfTime(cells.D9), note: '' };
    out.fout = { flight: S('H8').toUpperCase().replace(/\s+/g, ''), from: S('Q9'), to: S('R9'), dep_time: _pfTime(cells.J8), arr_time: _pfTime(cells.J9), note: '' };
    if (!out.fin.flight) out.warns.push('noFlightIn'); if (!out.fout.flight) out.warns.push('noFlightOut');
    out.origin = PF_PORT[out.fin.from.toUpperCase()] || out.fin.from; out.airline = (out.fin.flight.match(/^[A-Z0-9]{2}(?=\d)/) || [''])[0];
    // 날짜별 송영 줄 → 골프장·티오프·호텔
    var golf = [], hotel = '', memo = [], i;
    for (r = 12; r <= 13; r++) { if (S('A' + r)) memo.push(S('A' + r)); }
    for (r = 14; r <= 22; r++) {
      var line = S('A' + r), dm = line.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/); if (!dm || !out.dep) continue;
      var ds = _mdToIso(Number(dm[1]), Number(dm[2]), out.dep); if (!ds || ds < out.dep || (out.arr && ds > out.arr)) continue;
      var segs = line.slice(line.indexOf(dm[0]) + dm[0].length).replace(/^\s*[(（][^)）]*[)）]/, '').split(/→|⇒|->/);
      for (i = 0; i < segs.length; i++) {
        var sg = segs[i].trim(), tm = sg.match(/[(（]\s*(\d{1,2}[:：]\d{2})/), name = sg.replace(/[(（].*$/, '').replace(/[※＊*].*$/, '').trim();
        if (!name) continue;
        if (/ホテル|ﾎﾃﾙ|イン$|INN|hotel/i.test(name)) { if (!hotel) hotel = name; continue; }
        if (/空港|やまなみ|送迎|駅|港$/.test(name)) continue;
        if (!golf.some(function (g) { return g.date === ds; })) golf.push({ date: ds, course: name, hole: 18, tee: tm ? _pfTime(tm[1].replace('：', ':')) : '', wish: name, fixed: true, note: '' });
      }
    }
    out.golf = golf; out.hotelWish = hotel; out.hotelFix = hotel; out.hotel = hotel; out.hotelNote = '';
    // 객실 — 「ツイン6部屋、シングル1部屋」
    var rt = ''; for (r = 19; r <= 23; r++) { if (/ツイン|シングル|ダブル|トリプル/.test(S('A' + r))) rt += ' ' + S('A' + r); }
    var cnt = function (re) { var m = rt.match(re); return m ? Number(m[1]) : 0; };
    var tw = cnt(/ツイン\s*(\d{1,2})/), sgl = cnt(/シングル\s*(\d{1,2})/), db = cnt(/ダブル\s*(\d{1,2})/), tr = cnt(/トリプル\s*(\d{1,2})/);
    out.single = Math.min(sgl, out.pax); out.dbl = db; out.triple = tr;
    var rest = out.pax - out.single - tr * 3 - db * 2;
    if (rest < 0) { out.warns.push('roomMismatch'); rest = Math.max(0, out.pax - out.single); out.triple = 0; out.dbl = 0; }
    out.twin = Math.floor(rest / 2); if (rest % 2) out.single += 1;
    if (rt && tw && tw !== out.twin) out.warns.push('roomMismatch');
    if (!rt) out.warns.push('lgcNoRooms');
    out.price = { note: '' }; out.golfWish = ''; out.teeWish = ''; out.request = memo.join(' / '); out.local = ''; out.repTel = ''; out.picket = '';
    out.remark = _pfRemark({ ext_no: no, agency: out.agency, hotel: hotel, singleAsked: sgl > 0 ? out.single : 0, triple: out.triple, dbl: out.dbl, golf: golf, tail: [memo.join(' / ')] });
    out.ok = out.errors.length === 0;
    return out;
  }
  //  같은 팀 찾기(다시 올린 수배서) — 수배서로 들어온 팀(source='form') 가운데서만: ① 예약번호가 같다 ② 여행사 + 도착일 + 대표자가 같다. 없으면 null(새 팀).
  function partnerFormMatch(f, existing) {
    var norm = function (x) { return String(x == null ? '' : x).replace(/\s+/g, '').toLowerCase(); };
    var list = (existing || []).filter(function (e) { return e && e.source === 'form'; });
    var no = norm(f && f.ext_no), i;
    if (no) for (i = 0; i < list.length; i++) if (norm(list[i].ext_no) === no) return list[i].seq;
    var a = norm(f && f.agency), d = String((f && f.dep) || ''), rp = norm(f && f.rep);
    var rf = norm(f && f.ref);   // 여행사 관리번호 — 같은 여행사가 같은 번호로 다시 보낸 것 = 같은 팀(일정·대표자가 바뀐 변경본도 찾는다)
    if (a && rf) for (i = 0; i < list.length; i++) if (norm(list[i].agency) === a && norm(list[i].ref) === rf) return list[i].seq;
    if (a && d && rp) for (i = 0; i < list.length; i++) if (norm(list[i].agency) === a && String(list[i].dep || '') === d && norm(list[i].rep) === rp) return list[i].seq;
    return null;
  }
  //  화면·인쇄에 적는 여행사 이름(Min 2026-12-24 「메리트투어 전체 적지말고 merit 로 · 연계 여행사도 너무 길어」) — 저장값은 그대로 두고 표시만 줄인다.
  //   MERIT = 메리트투어 직접 판매 · MERIT AGT = 메리트와 연계된 여행사(이름 미기재). 그 밖의 여행사는 적힌 그대로.
  function agencyLabel(a) {
    var t = String(a == null ? '' : a).trim(), k = t.replace(/\s+/g, '');
    return k === '메리트연계여행사' ? 'MERIT AGT' : /^(㈜|\(주\))?메리트(투어)?$/.test(k) || /^merit(tour)?$/i.test(k) ? 'MERIT' : t;
  }
  function partnerAgency(o) {
    o = o || {};
    var ex = String(o.explicit == null ? '' : o.explicit).trim(); if (ex) return ex;
    var a = _agencyIn([o.remark, o.remark_local].map(function (x) { return String(x == null ? '' : x); }).join('\n'));
    if (a) return a;
    var pn = String(o.product_name == null ? (o.product == null ? '' : o.product) : o.product_name);
    a = _agencyIn(pn) || _agencyTail(pn); if (a) return a;
    if (AG_MARK.test(pn)) return '여행사(미기재)';
    return '메리트투어';
  }

  // ── 엠클릭 비고 → 수배 자동 채움 · 송영 차량/구간 계획 (Min 2026-11-03) ────────────────
  //  Min: 「수배 파일 업로드 때 엠클릭 비고란에 싱글룸·골프장·호텔명(·여행사)을 기재 → 그걸 기준으로 블록을 잡게.
  //        지금 수배 목록은 너무 많은 걸 적어 넣어야 함」 「송영은 8명이면 한 대, 20명 이상 대형 팀이 아니면 마이크로보다 하이에스 먼저」
  //        「구마모토 공항·호텔·골프장 세 곳이 송영지, 서로 50분 정도라 경유가 있을 수 있음」
  //  순수 함수 — 등록표(호텔·골프장·차량)는 인자로 받고 DB 는 모른다. step1(적재 직후)·partner_ops.html(제안 배지·[비고대로]) 양쪽이 같은 함수를 쓴다.
  var PARTNER_TRAVEL_MIN = 50;          // 공항↔호텔↔골프장 이동 시간(분)
  var PARTNER_BUS_MIN = 20;             // 이 인원부터 큰 차(마이크로버스)를 먼저 쓴다 — 그 아래는 하이에스(정원 9) 먼저
  var PARTNER_POINTS = ['airport', 'hotel', 'course', 'other'];
  //  정규화에서 지우는 글자(공백·문장부호) — _pnorm 과 partnerFindNames 의 자리 지도가 **같은 한 벌**을 쓴다(자리가 어긋나면 날짜·코스 짝이 틀어진다)
  var _PN_DROP = /[\s　·・\-ー_~〜()（）\[\]「」『』'"\.]/, _PN_DROP_G = new RegExp(_PN_DROP.source, 'g');
  function _pnorm(s) { return String(s == null ? '' : s).toLowerCase().replace(_PN_DROP_G, ''); }
  var _PN_STRIP = /(ホテル|호텔|hotel|ゴルフクラブ|カントリークラブ|ゴルフ倶楽部|ゴルフ場|カントリー|골프클럽|골프장|컨트리클럽|컨트리|골프|\bcc\b|\bgc\b)/ig;
  //  등록표 행(name_ja·name_ko·name·aliases 쉼표 구분) → 비고에서 찾을 때 쓰는 정규화 별칭 목록(2자 이상). 「○○호텔」「○○カントリークラブ」는 접미를 뗀 짧은 꼴도 넣는다.
  function partnerAliasList(row) {
    row = row || {}; var raw = [];
    ['name_ja', 'name_ko', 'name'].forEach(function (k) { if (row[k]) raw.push(String(row[k])); });
    String(row.aliases == null ? '' : row.aliases).split(/[,，、\n;]/).forEach(function (a) { if (a.trim()) raw.push(a.trim()); });
    var out = [];
    raw.forEach(function (a) {
      var n = _pnorm(a); if (n.length >= 2 && out.indexOf(n) < 0) out.push(n);
      var s2 = _pnorm(a.replace(_PN_STRIP, ' ')); if (s2.length >= 2 && s2 !== n && out.indexOf(s2) < 0) out.push(s2);
    });
    return out;
  }
  //  비고 안에서 등록표 이름을 전부 찾는다 → [{id,row,pos,len,alias}] (적힌 순서, 겹치면 긴 별칭 우선 — 「미나미아소트라이얼」 안의 「아소트라이얼」은 안 잡힌다).
  //  같은 이름이 두 번 적히면 두 번 잡힌다(골프장 2일 연속 같은 코스). 영문 별칭은 단어 경계(restaurant 안의 tau 같은 오탐 방지).
  //  경계는 **원문에서** 본다 — 정규화한 글에서 보면 「TAU twin」이 「tautwin」, 「Washington Hotel」이 「washingtonhotel」이 되어 이름을 놓친다.
  //   low = 소문자 원문, t = 정규화한 글(= _pnorm(text)), map[i] = t 의 i번째 글자가 low 에서 있던 자리. 돌려주는 pos·len 은 종전대로 t 기준.
  function partnerFindNames(text, rows) {
    var low = String(text == null ? '' : text).toLowerCase(), t = '', map = [], k, c;
    for (k = 0; k < low.length; k++) { c = low.charAt(k); if (!_PN_DROP.test(c)) { t += c; map.push(k); } }
    if (!t) return [];
    var hits = [];
    (rows || []).forEach(function (r) {
      if (!r || r.active === false) return;
      partnerAliasList(r).forEach(function (a) {
        var ascii = /^[a-z0-9]+$/.test(a); var i = t.indexOf(a);
        while (i >= 0) {
          var ok = true;
          if (ascii) { var b = low.charAt(map[i] - 1), e = low.charAt(map[i + a.length - 1] + 1); if (/[a-z]/.test(b) || /[a-z]/.test(e)) ok = false; }   // 원문의 앞뒤 글자가 영문이면 낱말 한가운데(앞의 날짜 「11/11kao」·뒤의 공백 「tau twin」은 허용)
          if (ok) hits.push({ id: r.id, row: r, pos: i, len: a.length, alias: a });
          i = t.indexOf(a, i + 1);
        }
      });
    });
    hits.sort(function (x, y) { return x.pos - y.pos || y.len - x.len; });
    var out = [];
    hits.forEach(function (h) {
      var last = out[out.length - 1];
      if (last && h.pos < last.pos + last.len) { if (h.len > last.len) out[out.length - 1] = h; return; }
      out.push(h);
    });
    return out;
  }
  //  뿌리가 같은 호텔·골프장(「○○호텔」·「○○골프」 — 접미를 뗀 짧은 별칭이 서로 같다): 다른 등록표의 **더 긴** 이름 안에 통째로 든 것은 그 이름의 일부다.
  //   「○○호텔」 안의 「○○」는 골프장이 아니고, 「○○골프」 안의 「○○」는 호텔이 아니다. 길이가 같으면(뿌리만 적은 꼴) 어느 쪽인지 알 수 없어 그대로 둔다.
  function _dropInside(hits, others) {
    if (!hits.length || !others.length) return hits;
    return hits.filter(function (h) { return !others.some(function (o) { return o.len > h.len && o.pos <= h.pos && h.pos + h.len <= o.pos + o.len; }); });
  }
  function _psig(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function _mdToIso(m, d, ref) {
    var y = Number(String(ref || '').slice(0, 4)) || new Date().getFullYear();
    var dt = new Date(y, m - 1, d); if (isNaN(dt) || dt.getMonth() !== m - 1) return '';
    var cand = fmtDate(dt);
    if (ref && cand < ref) { var c2 = fmtDate(new Date(y + 1, m - 1, d)); if (nightsBetween(ref, c2) <= 60) cand = c2; }   // 연말을 넘기는 체류(12/28 입국의 「1/2」)
    return cand;
  }
  //  비고(엠클릭 비고+현지비고) → 수배 제안. text=[비고, 현지비고](같은 글이면 한 번만 읽는다) · ctx={pax, hotels[], courses[], segFrom, segTo, product}
  //   호텔   = 등록표 이름·별칭이 처음 나오는 것(둘 이상이면 hotels 에 전부, 화면이 「확인」). 골프장 이름 안에 든 호텔 짧은 별칭은 세지 않는다(_dropInside — 골프장도 같다)
  //   객실   = singleRequested(싱글룸 N·전원 싱글·이름 나열·홀수 1명) + 트리플(「트리플 N」·「3인 1실」) → 나머지 2명씩 트윈, 남는 1명은 싱글(odd)
  //   골프장 = 적힌 순서대로 날짜별 1라운드. 날짜는 이름 앞의 「11/5」「2일차」「둘째날」(또는 바로 뒤의 M/D)을 읽고, 없으면 이어서 하루씩 —
  //            코스 수가 박수보다 적으면 도착 다음 날부터(4박 3코스 → 2·3·4일차), 같거나 많으면 도착일부터. 추정한 날짜는 explicit=false(화면 「날짜 확인」).
  //   여행사 = partnerAgency(비고 「여행사: ○○」·「○○투어」 → 상품명 「여행사 ○○투어 [2박 3일] …」·「여행사 [3박 4일] … - ○○투어」(ctx.product_name/product))
  //            ※ 서명(sig)에는 상품명 앞쪽 꼴만 넣는다(끝의 「- ○○투어」는 넣지 않음 — 여행사는 등록 때마다 partner_bookings.agency 로 다시 계산되므로 서명이 흔들릴 이유가 없다)
  //   sig    = 비고+인원 서명(partner_ops.auto_sig 에 저장 → 비고가 바뀌면 「비고 변경」)
  //  비고와 현지비고에 **같은 글을 두 번** 적는 입력 습관(Min 2026-11-11 실제 등록분 20건 전부) — 그대로 이어 붙여 읽으면 골프장이 두 번 잡혀 라운드가 두 배가 된다.
  //  → 읽는 글(parse)은 한쪽만(같거나 한쪽이 다른 쪽을 품으면 긴 쪽), 서명(sig)은 종전처럼 이어 붙인 글 그대로(이미 저장된 auto_sig 가 흔들리지 않게).
  //  text 는 [비고, 현지비고] 배열(권장) 또는 이어 붙인 문자열(문자열이면 「앞 절반 = 뒤 절반」일 때만 한쪽을 쓴다).
  function _remarkParts(text) {
    if (Array.isArray(text)) {
      var ps = text.filter(Boolean).map(String), joined = ps.join('\n');
      var qs = ps.filter(function (x) { return x.trim(); });
      if (qs.length === 2) {
        var a = _pnorm(qs[0]), b = _pnorm(qs[1]);
        if (a && b) { if (a.indexOf(b) >= 0) return { sig: joined, parse: qs[0] }; if (b.indexOf(a) >= 0) return { sig: joined, parse: qs[1] }; }
      }
      return { sig: joined, parse: joined };
    }
    var txt = String(text == null ? '' : text);
    for (var i = txt.indexOf('\n'); i >= 0; i = txt.indexOf('\n', i + 1)) {
      var x = _pnorm(txt.slice(0, i)); if (x && x === _pnorm(txt.slice(i + 1))) return { sig: txt, parse: txt.slice(0, i) };
    }
    return { sig: txt, parse: txt };
  }
  function partnerRemarkPlan(text, ctx) {
    ctx = ctx || {}; var rp = _remarkParts(text), txt = rp.parse;
    var pax = Number(ctx.pax) || 0, segFrom = String(ctx.segFrom || '').slice(0, 10), segTo = String(ctx.segTo || '').slice(0, 10);
    //  골프장 날짜를 읽기 전에 **조각 경계**를 표식으로 남긴다(정규화 _pnorm 이 공백·줄바꿈을 지우기 전에) — 날짜는 같은 조각 안의 코스에만 붙는다.
    //   「‡」 = 숙박 기간(「12/1~12/5」「11/4-11/8」 — 코스 날짜가 아니다) · 「|」 = 날짜의 끝(「12/1 4명」이 「12/14명」으로 붙지 않게) ·
    //   「¶」 = 줄바꿈 · 「§」 = 구분자로 쓴 슬래시(앞뒤 한쪽이라도 빈칸 — 날짜의 슬래시는 숫자에 붙어 있다). 이름 찾기에는 영향이 없다.
    //  「희망 골프장: …」 줄은 여행사의 희망 목록일 뿐 날짜별 확정이 아니다 — 골프장 읽기에서 뺀다(수배서 2판 · 목록이 박수보다 길면 체류 밖 날짜까지 잡혔다)
    var txtG = txt.replace(/^[ \t]*(?:희망\s*골프장|希望ゴルフ場)[ \t]*[:：].*$/gm, '').replace(/\d{1,2}\/\d{1,2}[ \t　]*[~〜\-–—][ \t　]*(?:\d{1,2}\/)?\d{1,2}(?![\d\/:])/g, '‡')
      .replace(/(\d{1,2}\/\d{1,2})(?=[\s　·・\-ー_~〜()（）\[\]「」『』'"\.])/g, '$1|')
      .replace(/([\s　·・\-ー_~〜()（）\[\]「」『』'"\.])(\d{1,2}\/\d{1,2})(?!\d)/g, '$1|$2')                 // 날짜의 앞도(「트윈 2 11/5」가 「트윈211/5」로 붙지 않게)
      .replace(/\r?\n/g, '¶').replace(/[ \t　]+\/[ \t　]*|[ \t　]*\/[ \t　]+/g, '§');
    var hh = partnerFindNames(txt, ctx.hotels || []), ch = partnerFindNames(txtG, ctx.courses || []);
    //  두 등록표를 같은 글에서 맞댄다(자리 비교는 같은 정규화 글끼리 — 호텔은 txt, 골프장은 txtG)
    hh = _dropInside(hh, partnerFindNames(txt, ctx.courses || []));
    ch = _dropInside(ch, partnerFindNames(txtG, ctx.hotels || []));
    var hotel = hh.length ? hh[0] : null;
    var hotelIds = []; hh.forEach(function (h) { if (hotelIds.indexOf(h.id) < 0) hotelIds.push(h.id); });
    //  「싱글룸 2」「싱글: 2」처럼 단위 없는 수(Min 비고 양식)를 먼저 본다 — 야마나미 비고용 singleRequested 는 단위 없는 수를 세지 않고 이름 나열로 오독할 수 있다
    var sm = txt.match(/(싱글|シングル|single)\s*(?:룸|room|ルーム)?\s*[:：]?\s*(\d{1,2})(?![\/:\d])/i);
    //  「1인 1실」(싱글이라는 말 없이 적은 꼴, Min 2026-11-11 양식 「워싱턴 (2인 1실)」의 짝) — 「1인 1실 2방」이면 그 수, 수가 없고 「2인 1실」도 없으면 전원
    var so = txt.match(/(?:^|[^\d])1\s*인\s*1\s*실(?:\s*[,:：]?\s*(\d{1,2})\s*(?:방|실|룸|개))?/);
    var solo = !!so && !sm && !SG_WORD.test(txt);
    var sg = (sm && Number(sm[2]) > 0 && Number(sm[2]) <= 30) ? { n: Number(sm[2]), how: 'num' }
      : (solo && so[1] && Number(so[1]) > 0) ? { n: Number(so[1]), how: 'num' }
      : (solo && !/2\s*인\s*1\s*실/.test(txt)) ? { n: pax, how: 'all' } : singleRequested(txt, pax);
    var single = Math.min(pax, Math.max(0, Number(sg.n) || 0));
    var tm = txt.match(/트리플\s*(\d{1,2})|(\d{1,2})\s*트리플|トリプル\s*(\d{1,2})|(\d{1,2})\s*トリプル/);
    var triple = tm ? Number(tm[1] || tm[2] || tm[3] || tm[4]) : (SG_TRIPLE.test(txt) ? 1 : 0);
    if (triple * 3 + single > pax) triple = Math.max(0, Math.floor((pax - single) / 3));
    //  더블(Min 2026-12-10) — 「더블1실」「더블룸 2」「2 더블」「ダブル 1」. 수가 없이 「더블룸·더블베드」만 적으면 1실. 인원을 넘으면 줄인다.
    var dm = txt.match(/더블\s*(?:룸|베드)?\s*(\d{1,2})|(\d{1,2})\s*더블|ダブル\s*(?:ルーム)?\s*(\d{1,2})|(\d{1,2})\s*ダブル|double\s*(?:room)?\s*(\d{1,2})/i);
    var dbl = dm ? Number(dm[1] || dm[2] || dm[3] || dm[4] || dm[5]) : (/더블\s*(룸|베드|침대)|ダブル(ルーム|ベッド)/.test(txt) ? 1 : 0);
    if (dbl * 2 + single + triple * 3 > pax) dbl = Math.max(0, Math.floor((pax - single - triple * 3) / 2));
    var rest = pax - single - triple * 3 - dbl * 2; var twin = Math.max(0, Math.floor(rest / 2)); var odd = rest - twin * 2;
    if (odd === 1) single += 1;
    var t = _pnorm(txtG), nights = (segFrom && segTo) ? nightsBetween(segFrom, segTo) : 0;
    var cur = segFrom ? isoShift(segFrom, (ch.length && nights > 0 && ch.length < nights) ? 1 : 0) : '';
    var golf = [], assumed = 0, days = ['첫', '둘', '셋', '넷', '다섯', '여섯', '일곱'];
    //  날짜 토큰 — M/D(앞에 연도·다른 수가 「/」로 이어져도 뒤의 둘: 「2026/11/5」「26/11/5」「싱글룸2/11/5」) · N일차/N일째/N日目 · 첫날/둘째날 …
    //   코스 날짜로 쓰지 않는 것(ex): 숙박 기간(‡) · 체류(segFrom~segTo) 밖 날짜(접수일·다른 구간) · 「12/5 귀국」처럼 귀국·체크아웃이 붙은 날짜.
    //   ex 토큰도 자리는 남긴다 — 그 너머의 날짜를 코스가 끌어오지 못하게.
    var toks = [], dm, dre = /(?:\d{1,4}\/)?(\d{1,2})\/(\d{1,2})(?!\d)(?!일차|일째|日目|명|인|팀|조|대|홀|名|人|組|台)(?!\/(?!\d{1,2}(?:명|인|팀|조|대|홀|名|人|組|台)))|(\d{1,2})(?:일차|일째|日目)|(첫|둘|셋|넷|다섯|여섯|일곱)째?날|‡/g;
    while ((dm = dre.exec(t))) {
      if (dm[1] && (/\d/.test(t.charAt(dm.index - 1)) || (t.charAt(dm.index - 1) === '/' && /\d/.test(t.charAt(dm.index - 2))))) { dre.lastIndex = dm.index + 1; continue; }   // 더 긴 수·더 긴 「/」 사슬의 한가운데
      var iso = '', ex = dm[0] === '‡';
      if (dm[1]) iso = _mdToIso(Number(dm[1]), Number(dm[2]), segFrom);
      else if (dm[3]) iso = segFrom ? isoShift(segFrom, Number(dm[3]) - 1) : '';
      else if (dm[4]) iso = segFrom ? isoShift(segFrom, days.indexOf(dm[4])) : '';
      if (!ex && (!iso || (segFrom && segTo && (iso < segFrom || iso > segTo)))) ex = true;
      if (!ex && dm[1] && /^\|?(?:귀국|출국|체크아웃|帰国|チェックアウト)/.test(t.slice(dre.lastIndex, dre.lastIndex + 8))) ex = true;
      toks.push({ pos: dm.index, end: dre.lastIndex, iso: iso, ex: ex, used: false });
    }
    //  조각 — ¶·§·쉼표·세미콜론·글머리표, 그리고 날짜 밖의 슬래시에서 끊는다. nl = 그 조각 앞의 경계가 줄바꿈 하나뿐인가(이웃한 줄).
    var segs = [], sa = 0, sprev = '', si, sc, inDate = function (p) { return toks.some(function (d) { return p >= d.pos && p < d.end; }); };
    for (si = 0; si <= t.length; si++) {
      sc = t.charAt(si);
      if (si === t.length || sc === '¶' || sc === '§' || /[,，、;；■●◆※▶•]/.test(sc) || (sc === '/' && !inDate(si))) {
        segs.push({ a: sa, b: si, nl: sprev === '¶' && sa > 0 && t.charAt(sa - 2) !== '¶' });
        sa = si + 1; sprev = sc;
      }
    }
    segs.forEach(function (g) {
      g.cs = ch.filter(function (h) { return h.pos >= g.a && h.pos < g.b; });
      g.ds = toks.filter(function (d) { return d.pos >= g.a && d.pos < g.b; });
      //  날짜만 적힌 조각(요일·시각·오전/오후는 붙어 있어도 된다)
      var live = g.ds.filter(function (d) { return !d.ex; });
      g.dateOnly = !g.cs.length && g.ds.length === 1 && live.length === 1 &&
        /^(?:[월화수목금토일]요일|[월화수목금토일]|[月火水木金土日]曜?日?|오전|오후|am|pm|\d{1,2}:\d{2}|일|日|\|)*$/.test(t.slice(g.a, live[0].pos) + t.slice(live[0].end, g.b));
    });
    //  한 조각 안에서 코스와 날짜를 잇는다. 두 가지 꼴(날짜 → 코스 / 코스 → 날짜)을 모두 해 보고 더 많이 이어지는 쪽을 고른다 —
    //   같으면 글 전체의 꼴(「코스 1 + 날짜 1」 조각들의 다수결), 그래도 같으면 첫 코스에 더 가까운 쪽, 그다음은 조각의 첫 토큰.
    //   사이가 너무 멀거나(24자) 사이에 다른 날짜(ex 포함)가 있으면 잇지 않는다.
    var GAP = 24;
    function pairSeg(g, dateFirst) {
      var out = [], used = [];
      g.cs.forEach(function (h, ci) {
        var lo = ci > 0 ? g.cs[ci - 1].pos + g.cs[ci - 1].len : g.a, hi = ci < g.cs.length - 1 ? g.cs[ci + 1].pos : g.b, end = h.pos + h.len, k, d, pick = null;
        if (dateFirst) {
          for (k = g.ds.length - 1; k >= 0; k--) { d = g.ds[k]; if (d.end <= h.pos && d.pos >= lo) { if (!d.ex && !d.used && used.indexOf(d) < 0 && h.pos - d.end <= GAP) pick = d; break; } }
        } else {
          for (k = 0; k < g.ds.length; k++) { d = g.ds[k]; if (d.pos >= end && d.end <= hi) { if (!d.ex && !d.used && used.indexOf(d) < 0 && d.pos - end <= GAP) pick = d; break; } }
        }
        if (pick) { used.push(pick); out.push({ h: h, d: pick }); }
      });
      return out;
    }
    var vf = 0, vn = 0;
    segs.forEach(function (g) {
      var live = g.ds.filter(function (d) { return !d.ex; });
      if (g.cs.length === 1 && g.ds.length === 1 && live.length === 1) { if (live[0].end <= g.cs[0].pos) vf++; else vn++; }
    });
    var dateOf = {};
    segs.forEach(function (g) {
      if (!g.cs.length || !g.ds.length) return;
      var pf = pairSeg(g, true), pn2 = pairSeg(g, false), useF;
      if (pf.length !== pn2.length) useF = pf.length > pn2.length;
      else if (vf !== vn) useF = vf > vn;
      else {
        var h0 = g.cs[0], gl = Infinity, gr = Infinity;
        g.ds.forEach(function (d) { if (d.ex) return; if (d.end <= h0.pos) gl = Math.min(gl, h0.pos - d.end); else if (d.pos >= h0.pos + h0.len) gr = Math.min(gr, d.pos - h0.pos - h0.len); });
        useF = gl !== gr ? gl < gr : (g.ds[0].pos < h0.pos);
      }
      (useF ? pf : pn2).forEach(function (p) { p.d.used = true; dateOf[p.h.pos] = p.d.iso; });
    });
    //  줄을 나눠 적은 꼴(날짜만 적힌 줄 ↔ 코스만 적힌 줄) — 바로 이웃한 줄끼리만 잇는다(쉼표·슬래시 너머로는 잇지 않는다)
    segs.forEach(function (g, gi) {
      if (!g.cs.length || g.ds.length) return;
      var pv = segs[gi - 1], nx = segs[gi + 1], first = g.cs[0], last = g.cs[g.cs.length - 1];
      var pOk = !!(pv && g.nl && pv.dateOnly && !pv.ds[0].used && first.pos === g.a && dateOf[first.pos] == null);
      var nOk = !!(nx && nx.nl && nx.dateOnly && !nx.ds[0].used && last.pos + last.len === g.b && dateOf[last.pos] == null);
      if (pOk && nOk) { if (vn > vf) pOk = false; else nOk = false; }
      if (pOk) { pv.ds[0].used = true; dateOf[first.pos] = pv.ds[0].iso; }
      else if (nOk) { nx.ds[0].used = true; dateOf[last.pos] = nx.ds[0].iso; }
    });
    ch.forEach(function (h) {
      var date = dateOf[h.pos] || '', explicit = !!date;
      if (!date) { date = cur; if (segTo && date > segTo) date = segTo; assumed++; }
      golf.push({ courseId: h.id, name: h.row.name_ko || h.row.name_ja || h.row.name || '', date: date, explicit: explicit });
      if (date) cur = isoShift(date, 1);
    });
    var pn = ctx.product_name != null ? ctx.product_name : ctx.product;
    var agency = partnerAgency({ remark: txt, product_name: pn });
    var pa = _agencyIn(pn);                       // 상품명에서 읽힌 여행사 — 있을 때만 서명에 넣는다(여행사 없는 상품명은 기존 auto_sig 불변)
    return { hotelId: hotel ? hotel.id : null, hotelName: hotel ? (hotel.row.name_ko || hotel.row.name_ja || hotel.row.name || '') : '', hotels: hotelIds,
      single: single, twin: twin, triple: triple, dbl: dbl, singleHow: sg.how, odd: odd === 1,
      golf: golf, golfAssumed: assumed, agency: agency, agencyExplicit: agency !== '메리트투어' && agency !== '여행사(미기재)',
      empty: !hotel && !golf.length && !SG_WORD.test(txt) && !tm && !solo && !dbl, sig: _psig(_pnorm(rp.sig) + '|' + pax + (pa ? '|' + pa : '')) };
  }
  //  송영 차량 배분 — pax 명을 차량 등록표(capacity·sort)로. 20명 미만=하이에스(정원<20)를 sort 순으로 채우고 모자라면 큰 차, 20명 이상=큰 차(정원 큰 순) 먼저.
  //  → {vehicles:[{vehicleId,name,capacity,pax}], short(못 태운 인원)}. 8명=하이에스 1대 · 12명=2대 · 20명=마이크로버스 1대.
  function partnerVehiclePlan(pax, vehicles) {
    pax = Number(pax) || 0;
    var vs = (vehicles || []).filter(function (v) { return v && v.active !== false && Number(v.capacity) > 0; })
      .slice().sort(function (a, b) { return (Number(a.sort) || 0) - (Number(b.sort) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0); });
    var small = vs.filter(function (v) { return Number(v.capacity) < PARTNER_BUS_MIN; });
    var big = vs.filter(function (v) { return Number(v.capacity) >= PARTNER_BUS_MIN; }).sort(function (a, b) { return Number(b.capacity) - Number(a.capacity); });
    var order = pax >= PARTNER_BUS_MIN ? big.concat(small) : small.concat(big);
    var left = pax, out = [];
    for (var i = 0; i < order.length && left > 0; i++) { var take = Math.min(left, Number(order[i].capacity)); out.push({ vehicleId: order[i].id, name: order[i].name, capacity: Number(order[i].capacity), pax: take }); left -= take; }
    return { vehicles: out, short: left };
  }
  function _hm(v) { var s = String(v == null ? '' : v).trim(); var m = s.match(/(\d{1,2}):(\d{2})/); if (m) return (m[1].length < 2 ? '0' : '') + m[1] + ':' + m[2]; m = s.match(/^(\d{1,2})(\d{2})$/); if (m) return (m[1].length < 2 ? '0' : '') + m[1] + ':' + m[2]; return ''; }
  function _hmAdd(hm, d) { var s = _hm(hm); if (!s) return ''; var t = Number(s.slice(0, 2)) * 60 + Number(s.slice(3)) + d; t = Math.max(0, Math.min(23 * 60 + 59, t)); var h = Math.floor(t / 60), mm = t % 60; return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm; }
  //  구간(leg) ↔ 지점(from/via/to). 옛 행(지점 없음)은 leg 로 해석한다.
  // ── 호텔 제출용 숙박자 명단(宿泊者名簿) — Min 2026-11-04 「호텔 제출용 명단 엑셀: 고객명·영문성·영문이름·성별(M/F)·생년월일·여권번호·여권만료일·발행국가 + 호텔명·제목」 ──
  //  일본 호텔 프런트가 받아 보는 표라 제목·머리글은 일본어, 성별은 M/F, 날짜는 YYYY/MM/DD, 発行国은 코드(KOR). 순수 함수 — 엑셀 쓰기는 페이지(ExcelJS).
  //  team = { seq, rep, pax, from, to(체크아웃), agency } · members = partner_members 행(seq_in_team·is_rep·name_kr·name_en_last/first(없으면 name_en 을 성+이름으로 분리)·gender·birth·passport_no·passport_exp·passport_country)
  //  opts = { hotel(호텔명), rooms:{twin,single,triple}, staff(手配担当), company, today(YYYY-MM-DD) }
  var HL_HEAD = ['No.', '氏名（韓国語）', '姓（ローマ字）', '名（ローマ字）', '性別', '生年月日', '旅券番号', '旅券有効期限', '発行国', '国籍', '備考'];
  var HL_WD = ['日', '月', '火', '水', '木', '金', '土'];
  function partnerGenderMF(v) { v = String(v == null ? '' : v).trim(); if (!v) return ''; if (/^(남|男|m|male)/i.test(v)) return 'M'; if (/^(여|女|f|female)/i.test(v)) return 'F'; return ''; }
  function partnerCountryCode(v) {
    var s = String(v == null ? '' : v).trim(); if (!s) return '';
    if (/^(KOR|KR)$/i.test(s) || /한국|대한민국|韓国|korea/i.test(s)) return 'KOR';
    if (/^(JPN|JP)$/i.test(s) || /일본|日本|japan/i.test(s)) return 'JPN';
    if (/^(USA|US)$/i.test(s) || /미국|米国|united states/i.test(s)) return 'USA';
    if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
    return s;
  }
  function _hlDate(v) { var d = parseFlexDate(v); return d ? d.replace(/-/g, '/') : ''; }
  function _hlDateWd(ds) { var d = parseFlexDate(ds); if (!d) return ''; var dt = parseLocalDate(d); return d.replace(/-/g, '/') + '（' + HL_WD[dt.getDay()] + '）'; }
  function partnerHotelList(team, members, opts) {
    team = team || {}; opts = opts || {}; var list = (members || []).slice();
    list.sort(function (a, b) { return (Number(a.seq_in_team) || 0) - (Number(b.seq_in_team) || 0); });
    //  객실 배정(opts.rooming = {명단 id: 방 키}) 을 주면 「部屋」 열을 넣고 같은 방끼리 붙인다(방 순서 → 명단 순). 안 주면 종전 11열 그대로.
    var rooming = (opts.rooming && typeof opts.rooming === 'object') ? opts.rooming : null, slotIdx = {};
    if (rooming) {
      partnerRoomSlots(opts.rooms).forEach(function (sl, i) { slotIdx[sl.key] = i; });
      var rk = function (m) { var k = rooming[m.id]; return (k && slotIdx[k] != null) ? slotIdx[k] : 9999; };
      list = list.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) { return rk(a.m) - rk(b.m) || a.i - b.i; }).map(function (x) { return x.m; });
    }
    var rows = [], male = 0, female = 0, unknown = 0, noPass = 0, noBirth = 0;
    list.forEach(function (m, i) {
      var last = String(m.name_en_last == null ? '' : m.name_en_last).trim(), first = String(m.name_en_first == null ? '' : m.name_en_first).trim();
      if (!last && !first) { var en = String(m.name_en == null ? '' : m.name_en).trim().split(/\s+/).filter(Boolean); last = en.shift() || ''; first = en.join(' '); }
      var mf = partnerGenderMF(m.gender); if (mf === 'M') male++; else if (mf === 'F') female++; else unknown++;
      var pno = String(m.passport_no == null ? '' : m.passport_no).trim(); if (!pno) noPass++;
      var birth = _hlDate(m.birth); if (!birth) noBirth++;
      var cc = partnerCountryCode(m.passport_country);
      var row = [i + 1, String(m.name_kr == null ? '' : m.name_kr).trim(), last, first, mf, birth, pno, _hlDate(m.passport_exp), cc, cc, m.is_rep ? '代表' : ''];
      if (rooming) { var key = rooming[m.id]; row.splice(1, 0, (key && slotIdx[key] != null) ? partnerRoomLabel(key, 'ja') : ''); }
      rows.push(row);
    });
    var head = HL_HEAD.slice(); if (rooming) head.splice(1, 0, '部屋');
    var from = String(team.from || '').slice(0, 10), to = String(team.to || '').slice(0, 10);
    var n = (from && to) ? Math.max(0, nightsBetween(from, to)) : 0;
    var rooms = opts.rooms || {}; var roomParts = [];
    if (Number(rooms.twin) > 0) roomParts.push('ツイン' + Number(rooms.twin) + '室');
    if (Number(rooms.dbl) > 0) roomParts.push('ダブル' + Number(rooms.dbl) + '室');
    if (Number(rooms.single) > 0) roomParts.push('シングル' + Number(rooms.single) + '室');
    if (Number(rooms.triple) > 0) roomParts.push('トリプル' + Number(rooms.triple) + '室');
    var pax = Number(team.pax) || list.length;
    var meta = [
      ['ホテル名', String(opts.hotel || '')],
      ['宿泊期間', from && to ? ('チェックイン ' + _hlDateWd(from) + ' 〜 チェックアウト ' + _hlDateWd(to) + '　' + n + '泊') : ''],
      ['団体名', (team.rep ? team.rep + ' 様 ご一行' : '') + (team.seq ? '（予約番号 ' + team.seq + '）' : '')],
      ['人数', pax + '名' + (male || female ? '（男' + male + '・女' + female + (unknown ? '・不明' + unknown : '') + '）' : '')],
      ['部屋構成', roomParts.join('・')],
      ['旅行会社', agencyLabel(team.agency)],
      ['手配担当', [opts.company, opts.staff].filter(Boolean).join(' / ')],
      ['提出日', _hlDate(opts.today || fmtDate(new Date()))],
      ['備考', '※ 事前提出用。旅券情報は旅行会社の登録データ（旅券記載どおり）です。']
    ];
    return { title: '宿泊者名簿（団体）', sheet: '宿泊者名簿', meta: meta, head: head, rows: rows,
      counts: { male: male, female: female, unknown: unknown, total: list.length }, missing: { passport: noPass, birth: noBirth },
      file: 'hotel_guest_list_' + (team.seq || 'team') + (from ? '_' + from.replace(/-/g, '') : '') + '.xlsx' };
  }
  // ── 명단에서 객실 배정·골프 조 편성(Min 2026-11-11 「명단에서 객실 배정이나 골프 조 편성도 가능하게」 — 구마모토 시내·트라이얼) ──
  //  방 키 = 종류 글자 + 번호(T1·T2 트윈 / R1 트리플 / S1 싱글). 순서 = 트윈 → 트리플 → 싱글(명단 순으로 채울 때 남는 사람이 싱글).
  //  「지정」(pins)한 사람을 먼저 놓고, 지정하지 않은 사람은 명단 순으로 빈 자리에 넣는다 — 한 사람만 옮겨도 나머지가 알아서 맞춰진다.
  //  정원보다 많이 지정하면 막지 않고 over 로 알려 준다(화면이 빨갛게). 없는 방(객실 수를 줄인 뒤 남은 지정)은 무시.
  var PARTNER_ROOM_TYPES = [['twin', 'T', 2], ['dbl', 'D', 2], ['triple', 'R', 3], ['single', 'S', 1]];   // D = 더블(2명·침대 1개, Min 2026-12-10)
  var PARTNER_ROOM_LABEL = { T: { ja: 'ツイン', ko: '트윈', en: 'Twin ' }, D: { ja: 'ダブル', ko: '더블', en: 'Double ' }, R: { ja: 'トリプル', ko: '트리플', en: 'Triple ' }, S: { ja: 'シングル', ko: '싱글', en: 'Single ' } };
  function partnerRoomSlots(rooms) {
    rooms = rooms || {}; var out = [];
    PARTNER_ROOM_TYPES.forEach(function (t) {
      var n = Math.floor(Number(rooms[t[0]])); if (!(n > 0)) return; if (n > 99) n = 99;
      for (var i = 1; i <= n; i++) out.push({ key: t[1] + i, type: t[0], cap: t[2], no: i });
    });
    return out;
  }
  function partnerRoomLabel(key, lang) {
    var m = /^([TDRS])(\d{1,2})$/.exec(String(key == null ? '' : key)); if (!m) return '';
    var l = PARTNER_ROOM_LABEL[m[1]]; return (l[lang] || l.ja) + m[2];
  }
  function partnerRooming(members, rooms, pins) {
    var slots = partnerRoomSlots(rooms).map(function (sl) { return { key: sl.key, type: sl.type, cap: sl.cap, no: sl.no, ids: [] }; });
    var by = {}; slots.forEach(function (sl) { by[sl.key] = sl; });
    var list = members || [], of = {}, auto = {}, unplaced = [], pinned = 0; pins = (pins && typeof pins === 'object') ? pins : {};
    list.forEach(function (m) { var k = pins[m.id]; if (k && by[k]) { of[m.id] = k; pinned++; } });
    var cnt = {}; slots.forEach(function (sl) { cnt[sl.key] = 0; }); Object.keys(of).forEach(function (id) { cnt[of[id]]++; });
    list.forEach(function (m) {
      if (of[m.id]) return; auto[m.id] = true;
      for (var i = 0; i < slots.length; i++) { if (cnt[slots[i].key] < slots[i].cap) { of[m.id] = slots[i].key; cnt[slots[i].key]++; return; } }
      of[m.id] = ''; unplaced.push(m.id);
    });
    list.forEach(function (m) { if (of[m.id]) by[of[m.id]].ids.push(m.id); });           // 방 안 순서 = 명단 순
    return { slots: slots, of: of, auto: auto, pinned: pinned, unplaced: unplaced, over: slots.filter(function (sl) { return sl.ids.length > sl.cap; }).map(function (sl) { return sl.key; }) };
  }
  //  골프 조 — ids(명단 순, 묶음 팀이면 묶음 전체) 를 size(4)명씩. 조 수 = 올림(인원÷4) 또는 지정한 가장 큰 조 번호. 인원은 고르게(10명 → 4·3·3).
  function partnerGolfGroups(ids, pins, opts) {
    var list = (ids || []).slice(), N = list.length, size = Math.max(1, Number((opts || {}).size) || 4); pins = (pins && typeof pins === 'object') ? pins : {};
    var of = {}, auto = {}, pinned = 0, G = Math.ceil(N / size);
    list.forEach(function (id) { var v = Number(pins[id]); if (v >= 1 && v <= N && Math.floor(v) === v) { of[id] = v; pinned++; if (v > G) G = v; } });
    var groups = []; for (var g = 1; g <= G; g++) groups.push({ no: g, ids: [] });
    var base = G ? Math.floor(N / G) : 0, rem = G ? N % G : 0, cnt = groups.map(function () { return 0; });
    var target = groups.map(function (x, i) { return base + (i < rem ? 1 : 0); });
    Object.keys(of).forEach(function (id) { cnt[of[id] - 1]++; });
    list.forEach(function (id) {
      if (of[id]) return; auto[id] = true; var pick = -1;
      for (var i = 0; i < G; i++) { if (cnt[i] < target[i]) { pick = i; break; } }
      if (pick < 0) { pick = 0; for (var j = 1; j < G; j++) if (cnt[j] < cnt[pick]) pick = j; }     // 지정이 몰려 목표가 다 찼으면 가장 적은 조로
      of[id] = pick + 1; cnt[pick]++;
    });
    list.forEach(function (id) { groups[of[id] - 1].ids.push(id); });                      // 조 안 순서 = 명단 순
    return { n: G, size: size, groups: groups, of: of, auto: auto, pinned: pinned, over: groups.filter(function (x) { return x.ids.length > size; }).map(function (x) { return x.no; }) };
  }
  //  파일(수배서 양식·LGC 시트)에 적은 방·조 → 지정(pins). 표기는 따지지 않는다(A·B / AAA·BBB / 1111·2222) — 같은 값 = 같은 방·같은 조.
  //   rooming = [{n(명단 순번 seq_in_team), room, grp}] · 조 번호 = 값이 처음 나온 순서(1,2,…) · 방 = 그 인원에 맞는 종류(2명 트윈→더블 · 3명 트리플 · 1명 싱글)의 빈 방.
  //   맞는 방이 없으면 그 방 사람들은 지정하지 않는다(자동 배정에 맡긴다). grpOver = 4명을 넘는 조 번호.
  function partnerFormPins(members, rooming, rooms) {
    var out = { room: {}, grp: {}, grpOver: [] }; if (!Array.isArray(rooming) || !rooming.length) return out;
    var byN = {}; rooming.forEach(function (x) { if (x && x.n != null) byN[Number(x.n)] = x; });
    var norm = function (v) { return String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase(); };
    var gNo = {}, gCnt = {}, gN = 0, rKeys = [], rIds = {};
    (members || []).forEach(function (m) {
      var x = byN[Number(m.seq_in_team)]; if (!x) return;
      var g = norm(x.grp); if (g) { if (!gNo[g]) gNo[g] = ++gN; out.grp[m.id] = gNo[g]; gCnt[gNo[g]] = (gCnt[gNo[g]] || 0) + 1; }
      var r = norm(x.room); if (r) { if (!rIds[r]) { rIds[r] = []; rKeys.push(r); } rIds[r].push(m.id); }
    });
    Object.keys(gCnt).forEach(function (k) { if (gCnt[k] > 4) out.grpOver.push(Number(k)); });
    var free = {}; partnerRoomSlots(rooms).forEach(function (sl) { (free[sl.type] = free[sl.type] || []).push(sl.key); });
    var want = { 1: ['single'], 2: ['twin', 'dbl'], 3: ['triple'] };
    rKeys.forEach(function (r) {
      var ids = rIds[r], ts = want[ids.length] || [], key = '';
      for (var i = 0; i < ts.length && !key; i++) if (free[ts[i]] && free[ts[i]].length) key = free[ts[i]].shift();
      if (key) ids.forEach(function (id) { out.room[id] = key; });
    });
    return out;
  }
  //  항공편 변경(원본 → 변경) — 원본(명단의 편명·시각)은 그대로 두고, 현장에서 바뀐 편(fix)을 얹은 명단을 돌려준다.
  //   fix = { in:{flight,time}, out:{flight,time} }  in.time = 현지 도착 · out.time = 현지 출발(HH:MM). 빈 값·읽을 수 없는 시각은 「안 바꿈」.
  //   적용 대상 = 대표자(없으면 첫 사람)와 **같은 편**을 타는 사람(입국·귀국 따로). 다른 편을 타는 사람은 원본 그대로.
  //   changed = 바뀐 결과가 원본과 실제로 다른가(수배서를 다시 올려 원본이 변경값과 같아지면 false). orig/now = 대표자 기준 원본·지금 값.
  function partnerFlightFix(members, fix) {
    var list = members || [], rep = null, i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].is_rep) { rep = list[i]; break; }
    if (!rep) rep = list[0] || null;
    var nf = function (v) { return String(v == null ? '' : v).toUpperCase().replace(/\s+/g, ''); };
    var tm = function (v) { var m = String(v == null ? '' : v).match(/(\d{1,2}):(\d{2})/); if (!m) return ''; var h = Number(m[1]), mi = Number(m[2]); if (h > 23 || mi > 59) return ''; return (h < 10 ? '0' : '') + h + ':' + m[2]; };
    var out = { members: list.map(function (m) { var c = {}; for (var k in m) c[k] = m[k]; return c; }), changed: { in: false, out: false },
      orig: { in: { flight: rep ? nf(rep.dep_flight) : '', time: rep ? tm(rep.loc_arr_time) : '' }, out: { flight: rep ? nf(rep.ret_flight) : '', time: rep ? tm(rep.ret_dep_time) : '' } } };
    out.now = { in: { flight: out.orig.in.flight, time: out.orig.in.time }, out: { flight: out.orig.out.flight, time: out.orig.out.time } };
    if (!rep || !fix || typeof fix !== 'object') return out;
    [['in', 'dep_flight', 'loc_arr_time'], ['out', 'ret_flight', 'ret_dep_time']].forEach(function (d) {
      var f = fix[d[0]]; if (!f || typeof f !== 'object') return;
      var fl = nf(f.flight) || out.orig[d[0]].flight, ti = tm(f.time) || out.orig[d[0]].time;
      if (fl === out.orig[d[0]].flight && ti === out.orig[d[0]].time) return;
      out.changed[d[0]] = true; out.now[d[0]] = { flight: fl, time: ti };
      var base = nf(rep[d[1]]);
      out.members.forEach(function (m, j) { if (nf(list[j][d[1]]) !== base) return; m[d[1]] = fl; m[d[2]] = ti; });
    });
    return out;
  }
  function partnerRouteOf(leg) { return { in: ['airport', 'hotel'], golf_out: ['hotel', 'course'], golf_back: ['course', 'hotel'], out: ['hotel', 'airport'] }[leg] || ['', '']; }
  function partnerLegOf(from, to) { if (from === 'airport') return 'in'; if (to === 'airport') return 'out'; if (from === 'hotel' && to === 'course') return 'golf_out'; if (from === 'course' && to === 'hotel') return 'golf_back'; return 'other'; }
  // ── 현장에서 바꾼 내용 표시(Min 2026-12-22 「호텔·골프장·송영을 바꾸고, 바뀐 건에는 빨간 원」) ──
  //   스냅숏 snap = {hotel, rooms:[트윈,더블,싱글,트리플], golf:[{d 날짜, c 골프장, t 티오프}]}.
  //   chg = {hotel|rooms|golf:{from 처음 값, by, at}, disp:{ch:['날짜|구간'], off:['날짜|구간'], by, at}} — partner_ops.chg(SQL 236).
  //   「바뀜」 = 이미 있던 값이 달라진 것. 빈 칸을 처음 채운 것(호텔 미지정 → 지정, 빈 티오프 → 시각)은 바뀐 것이 아니다. 처음 값으로 돌아오면 표시도 사라진다.
  //   def = 기본 골프장(말레이시아). 줄이 없는 날은 기본 골프장이므로, 기본과 다른 골프장을 적은 날도 바뀐 것이다.
  function _chgRows(a) { return (a || []).map(function (r) { return { d: String(r.d || '').slice(0, 10), c: Number(r.c) || 0, t: _hm(r.t) || '' }; }).filter(function (r) { return r.d; }).sort(function (x, y) { return (x.d + x.t + x.c) < (y.d + y.t + y.c) ? -1 : 1; }); }
  function partnerGolfChange(from, now, def) {
    var F = _chgRows(from), src = now || [], used = {}, gone = [], flags = [], i;
    var N = src.map(function (r) { return _chgRows([r])[0] || { d: '', c: 0, t: '' }; }); def = Number(def) || 0;
    F.forEach(function (f) { var hit = -1, pass;
      for (pass = 0; pass < 2 && hit < 0; pass++) for (i = 0; i < N.length; i++) { if (used[i] || N[i].d !== f.d) continue; if (f.c && N[i].c !== f.c) continue; if (f.t && N[i].t !== f.t) continue; if (!pass && (N[i].c !== f.c || N[i].t !== f.t)) continue; hit = i; break; }
      if (hit >= 0) used[hit] = true; else if (f.c || f.t) gone.push(f); });
    N.forEach(function (n, k) { flags[k] = !used[k] && !!n.d && (gone.some(function (f) { return f.d === n.d; }) || !!(def && n.c && n.c !== def)); });
    return { changed: gone.length > 0 || flags.some(Boolean), gone: gone, rows: flags };
  }
  function _chgClean(c) { for (var k in c) if (c[k]) return c; return null; }
  function _chgCopy(c) { var o = {}; ['hotel', 'rooms', 'golf', 'disp'].forEach(function (k) { if (c && c[k]) o[k] = c[k]; }); return o; }
  function partnerChgNext(chg, before, after, meta) {
    var out = _chgCopy(chg), m = meta || {}, same = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
    var part = function (k, b, a, blank, changed) { if (same(b, a)) return; var from = out[k] ? out[k].from : b; if (!out[k] && blank) return;
      if (changed(from, a)) out[k] = { from: from, by: m.by || '', at: m.at || '' }; else delete out[k]; };
    var rm = function (r) { return [0, 1, 2, 3].map(function (i) { return Number((r || [])[i]) || 0; }); }, b = before || {}, a = after || {};
    part('hotel', Number(b.hotel) || 0, Number(a.hotel) || 0, !(Number(b.hotel) || 0), function (x, y) { return !same(x, y); });
    part('rooms', rm(b.rooms), rm(a.rooms), !rm(b.rooms).some(Boolean), function (x, y) { return !same(x, y); });
    part('golf', _chgRows(b.golf), _chgRows(a.golf), false, function (x, y) { return partnerGolfChange(x, y, m.def).changed; });
    return _chgClean(out);
  }
  //  수배서(원본)가 새 값을 말해서 화면이 따라간 항목은 「현장에서 바꾼 것」이 아니다 — 그 항목의 표시를 지운다. what = {hotel, rooms, golf:[날짜…]}
  function partnerChgRebase(chg, what, now, def) {
    var out = _chgCopy(chg), w = what || {}; if (w.hotel) delete out.hotel; if (w.rooms) delete out.rooms;
    if (out.golf && w.golf && w.golf.length) { var N = _chgRows(now && now.golf), inD = function (r) { return w.golf.indexOf(r.d) >= 0; }, f = _chgRows(out.golf.from).filter(function (r) { return !inD(r); }).concat(N.filter(inD));
      if (partnerGolfChange(f, N, def).changed) out.golf = { from: _chgRows(f), by: out.golf.by, at: out.golf.at }; else delete out.golf; }
    return _chgClean(out);
  }
  //  송영 [저장] 계산 — 화면의 줄(저장 줄 id 있음 / 자동 줄 auto / 새 줄) → 무엇을 저장·삭제하고, 자동 계획 중 무엇을 내지 않을지(off).
  //   저장 줄이 있는 날짜·구간에는 자동 줄이 나오지 않으므로, 같은 날짜·구간의 손대지 않은 자동 줄(차 2대)도 함께 저장한다.
  //   지웠거나 다른 날짜·구간으로 옮긴 자동 줄은 off 에 적어 다시 나오지 않게 한다. rows=[{id,auto,del,dirty,key 원래 날짜|구간,trip_date,leg}]
  function partnerDispDiff(rows, prev) {
    prev = prev || {}; var K = function (r) { return String(r.trip_date || '').slice(0, 10) + '|' + r.leg; }, set = {}, off = {}, ch = {}, save = [], del = [];
    (prev.off || []).forEach(function (k) { off[k] = 1; }); (prev.ch || []).forEach(function (k) { ch[k] = 1; });
    var isNew = function (r) { return !r.id && !r.auto; }, live = (rows || []).filter(function (r) { return !r.del; });
    (rows || []).forEach(function (r) { if (r.del) { if (r.id) del.push(r.id); if (r.id || r.auto) { off[r.key] = 1; ch[r.key] = 1; } return; }
      if (r.dirty || isNew(r)) { save.push(r); set[K(r)] = 1; if (!r.fill) ch[K(r)] = 1; if (r.key && r.key !== K(r)) { off[r.key] = 1; ch[r.key] = 1; } } else if (r.id) set[K(r)] = 1; });
    var touched = save.length > 0 || del.length > 0 || (rows || []).some(function (r) { return r.del && r.auto; });
    if (touched) live.forEach(function (r) { if (r.auto && !r.dirty && (set[r.key] || off[r.key])) { save.push(r); set[r.key] = 1; } });
    return { save: save, del: del, touched: touched, off: Object.keys(off).filter(function (k) { return !set[k]; }).sort(), ch: Object.keys(ch).sort() };
  }

  //  송영 구간 계획 — team={dep(구간 시작),arr(구간 끝=체크아웃),fullDep,fullArr,arrTime(현지 도착),retTime(현지 출발)} · golf=[{play_date,tee_time}]
  //   도착일: 공항→호텔 / 그날 골프면 공항→골프장(도착+50+50+15분 안에 티오프면 호텔 경유) + 골프장→호텔
  //   중간일: 호텔→골프장(티 −60) · 골프장→호텔
  //   귀국일: 호텔→공항(출발편 −120) / 그날 골프면 호텔→골프장 + 골프장→공항(출발편 −120)
  //   시각은 예약 전체의 도착·출발일일 때만(콤보의 중간 구간은 비움). 반환 [{trip_date, leg, from_pt, via_pt, to_pt, depart_time}]
  function partnerLegPlan(team, golf, opts) {
    team = team || {}; opts = opts || {}; var T = Number(opts.travelMin) || PARTNER_TRAVEL_MIN;
    var dep = String(team.dep || '').slice(0, 10), arr = String(team.arr || '').slice(0, 10); if (!dep || !arr || dep > arr) return [];
    var arrTime = (!team.fullDep || String(team.fullDep).slice(0, 10) === dep) ? _hm(team.arrTime) : '';
    var retTime = (!team.fullArr || String(team.fullArr).slice(0, 10) === arr) ? _hm(team.retTime) : '';
    var byDate = {}; (golf || []).forEach(function (g) { var d = String(g.play_date || '').slice(0, 10); if (d && !byDate[d]) byDate[d] = g; });
    var out = [], ds = dep, guard = 0;
    var push = function (d, leg, f, v, to, tm) { out.push({ trip_date: d, leg: leg, from_pt: f, via_pt: v || '', to_pt: to, depart_time: tm || '' }); };
    while (ds <= arr && guard++ < 60) {
      var g = byDate[ds], tee = g ? _hm(String(g.tee_time || '').split(',')[0]) : '';
      if (ds === dep && ds === arr) { if (g) { push(ds, 'in', 'airport', '', 'course', arrTime); push(ds, 'out', 'course', '', 'airport', retTime ? _hmAdd(retTime, -(T + 70)) : ''); } }
      else if (ds === dep) {
        if (g) { var via = (arrTime && tee && _hmAdd(arrTime, 2 * T + 15) <= tee) ? 'hotel' : ''; push(ds, 'in', 'airport', via, 'course', arrTime); push(ds, 'golf_back', 'course', '', 'hotel', ''); }
        else push(ds, 'in', 'airport', '', 'hotel', arrTime);
      } else if (ds === arr) {
        if (g) { push(ds, 'golf_out', 'hotel', '', 'course', tee ? _hmAdd(tee, -(T + 10)) : ''); push(ds, 'out', 'course', '', 'airport', retTime ? _hmAdd(retTime, -(T + 70)) : ''); }
        else push(ds, 'out', 'hotel', '', 'airport', retTime ? _hmAdd(retTime, -(T + 70)) : '');
      } else if (g) { push(ds, 'golf_out', 'hotel', '', 'course', tee ? _hmAdd(tee, -(T + 10)) : ''); push(ds, 'golf_back', 'course', '', 'hotel', ''); }
      ds = isoShift(ds, 1);
    }
    return out;
  }

  // ── 자회사(구마모토 시내·트라이얼) 요금 계산 — 현지 요금표(2026-12 新料金)의 **구조**만 규칙으로(숫자는 DB partner_settings.rates, 저장소엔 없음 §3-2)
  //   밤 요금 구분 partnerNightType: 금·토·일·祝日·祝前日 밤 = 'hi'(休日料金) / 그 외 'wk' — 현지 日別 料金表 365일(2026-11~2027-10)과 전부 일치.
  //   골프 요금 구분 partnerGolfType: 토 'sat' · 일/祝日 'sun' · 그 외(금요일 포함) 'wk'.
  //   1인 요금 = Σ밤 호텔(객실 종류·밤 구분 + 호텔 가산) + Σ라운드 골프(날 구분) + 인솔(밤마다 day — 귀국일 요금은 없다) + 가산(adj).
  //   기본 골프 = 묵는 밤마다 1라운드(도착일 포함·귀국일 제외) — 현지 「3色ゴルフ」(4泊=4R, 3泊=3R) 과 같다.
  function partnerNightType(ds) {
    var d = parseLocalDate(ds); if (isNaN(d)) return 'wk';
    var wd = d.getDay(); if (wd === 5 || wd === 6 || wd === 0) return 'hi';
    if (JP_HOLIDAYS.indexOf(fmtDate(d)) >= 0) return 'hi';
    var nx = new Date(d); nx.setDate(nx.getDate() + 1); if (JP_HOLIDAYS.indexOf(fmtDate(nx)) >= 0) return 'hi';
    return 'wk';
  }
  function partnerGolfType(ds) {
    var d = parseLocalDate(ds); if (isNaN(d)) return 'wk';
    var wd = d.getDay(); if (wd === 6) return 'sat'; if (wd === 0 || JP_HOLIDAYS.indexOf(fmtDate(d)) >= 0) return 'sun'; return 'wk';
  }
  // 요일 4구분(Min 2026-11-25 「평일 휴일로 나누지말고 월~목, 금, 토, 일」) — 요금 칸 mt(월~목)·fri·sat·sun.
  //   호텔 밤 partnerDayType: 祝前日 밤 = 'sat'(토요일 밤과 같은 「다음 날 쉬는 밤」) · 월~목 祝日 밤 = 'sun' · 그 밖은 요일 그대로.
  //     → 'mt' 인 밤 = 옛 partnerNightType 'wk' 인 밤과 정확히 같다(옛 wk → mt, hi → fri·sat·sun 으로 옮기면 금액이 그대로).
  //   골프 partnerGolfDay: 토 = 'sat'(祝日이어도) · 일/祝日 = 'sun' · 그 밖은 요일 그대로(옛 'wk' = mt·fri).
  //   옛 칸(wk·hi)만 있는 줄도 계속 읽는다 — partnerQuote 가 같은 줄 안에서 새 칸 → 옛 칸 순으로 본다.
  function partnerDayType(ds) {
    var d = parseLocalDate(ds); if (isNaN(d)) return 'mt';
    var nx = new Date(d); nx.setDate(nx.getDate() + 1); if (JP_HOLIDAYS.indexOf(fmtDate(nx)) >= 0) return 'sat';
    var wd = d.getDay(); if (wd === 5) return 'fri'; if (wd === 6) return 'sat'; if (wd === 0) return 'sun';
    if (JP_HOLIDAYS.indexOf(fmtDate(d)) >= 0) return 'sun';
    return 'mt';
  }
  function partnerGolfDay(ds) {
    var d = parseLocalDate(ds); if (isNaN(d)) return 'mt';
    var wd = d.getDay(); if (wd === 6) return 'sat';   // 토요일은 祝日이어도 토(옛 partnerGolfType 과 같다)
    if (wd === 0 || JP_HOLIDAYS.indexOf(fmtDate(d)) >= 0) return 'sun';
    return wd === 5 ? 'fri' : 'mt';
  }
  // ── 기간별 요금표(SQL 161 partner_rates) ───────────────────────────────────
  //  row = { id, kind:'hotel'|'golf'|'guide', ref_id(호텔 id / 코스 id / 인솔은 상품 번호 partnerBrandRef · null=공통), label, from_date, to_date(null=상시), prices:{…} }
  //    prices — hotel:{twin:{wk,hi},single:{wk,hi},triple:{wk,hi}} / golf:{wk,sat,sun} / guide:{day(1박당)} — 귀국일 요금(last)은 2026-11-11 Min 「귀국일 요금은 없애줘」로 폐지: 옛 줄에 값이 남아 있어도 읽지 않는다
  //    송영 요금(kind='transfer')은 2026-11-11 Min 결정으로 쓰지 않는다 — 인솔 요금에 포함(「인솔요금으로 두개를 통합」). DB 의 kind 값은 남아 있어도 읽지 않는다.
  //  해석(Min 2026-11-02 「호텔·골프장·송영 각각 · 기간마다 · 2~3월 평일/주말, 그 안에 또 다를 수 있고」):
  //    대상 지정 행 > 공통 행 · 좁은 기간 > 넓은 기간(상시가 가장 넓음) · 같으면 최근 행(id 큰 것) — 칸(키) 단위로 폴백.
  //    → 「2~3월」 넓은 기간 위에 「2/10~2/14」 좁은 기간을 토요일 골프 칸만 적어 두면 그 칸만 바뀐다.
  function partnerRateRows(legacy) {            // 옛 partner_settings.rates(공통 한 벌) → 행 배열(기간 없음·공통)
    var out = []; legacy = legacy || {};
    ['hotel', 'golf', 'guide'].forEach(function (k) { if (legacy[k] && typeof legacy[k] === 'object' && Object.keys(legacy[k]).length) out.push({ id: 0, kind: k, ref_id: null, label: '', from_date: null, to_date: null, prices: legacy[k] }); });
    return out;
  }
  function partnerRateCands(rows, kind, refId, ds) {
    ds = String(ds || '').slice(0, 10); var ref = (refId == null || refId === '') ? null : Number(refId);
    var refOf = function (r) { return (r.ref_id == null || r.ref_id === '') ? null : Number(r.ref_id); };
    var list = (rows || []).filter(function (r) {
      if (!r || r.kind !== kind) return false;
      var rr = refOf(r); if (rr !== null && rr !== ref) return false;
      if (r.from_date && ds < String(r.from_date).slice(0, 10)) return false;
      if (r.to_date && ds > String(r.to_date).slice(0, 10)) return false;
      return true;
    });
    var spanOf = function (r) { var f = r.from_date ? String(r.from_date).slice(0, 10) : '', t = r.to_date ? String(r.to_date).slice(0, 10) : ''; if (f && t) return Math.max(0, nightsBetween(f, t)); if (f || t) return 1e9; return 2e9; };
    list.sort(function (a, b) {
      var ra = refOf(a) === null ? 1 : 0, rb = refOf(b) === null ? 1 : 0; if (ra !== rb) return ra - rb;
      var sa = spanOf(a), sb = spanOf(b); if (sa !== sb) return sa - sb;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
    return list;
  }
  //  path = ['twin','mt'] 한 경로, 또는 [['twin','mt'],['twin','wk']] 여러 경로 — 여러 경로는 **줄 단위**로 본다(앞선 줄의 어느 경로든 값이 있으면 그 줄이 이긴다).
  function partnerPrice(rows, kind, refId, ds, path) {
    var cands = partnerRateCands(rows, kind, refId, ds);
    var paths = (Array.isArray(path) && path.length && Array.isArray(path[0])) ? path : [Array.isArray(path) ? path : String(path || '').split('.').filter(Boolean)];
    for (var i = 0; i < cands.length; i++) {
      for (var k = 0; k < paths.length; k++) {
        var v = cands[i].prices || {}; for (var j = 0; j < paths[k].length && v != null; j++) v = v[paths[k][j]];
        if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
      }
    }
    return null;
  }
  //  o = { from, to(체크아웃), hotelId, brand(상품 — 인솔 요금 줄을 고른다), golf:[{date,courseId}](없으면 golfDates, 그것도 없으면 밤마다 공통 코스),
  //        surcharge(호텔 1인·1박 가산), twin, single, triple(객실 수), pax, adj(1인 가산), singleRate(싱글 1박 수기 요금 — 있으면 표 대신) }
  //  rates = partner_rates 행 배열(기간별) 또는 옛 공통 객체 { hotel:{…}, golf:{…}, guide:{…} }(partnerRateRows 로 변환)
  //  결과 = { ok, complete(요금 빠진 칸 없음), missing:['hotel:YYYY-MM-DD','golf:…','single:…'], nights, rounds, twin/single/triple(1인), golf, guide, persons, pax, total(팀=1인×인원), roomsMatch }
  //  인솔 요금(1인) = 묵는 밤마다 「1박당」(귀국일에 따로 더하는 요금 없음) — 그 상품 줄 > 전 상품 공통 줄(칸 단위 폴백). 송영 비용은 인솔 요금에 들어 있다(따로 더하지 않는다).
  function partnerQuote(o, rates) {
    o = o || {}; var rows = Array.isArray(rates) ? rates : partnerRateRows(rates);
    var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };
    var from = String(o.from || '').slice(0, 10), to = String(o.to || '').slice(0, 10);
    var n = nightsBetween(from, to);
    var empty = { ok: false, complete: false, missing: [], nights: 0, rounds: 0, twin: 0, single: 0, triple: 0, dbl: 0, golf: 0, guide: 0, guideDays: { arr: 0, day: 0, noround: 0, dep: 0 }, short: 0, shortPax: 0, shortUnknown: false, twoPer: 0, twoPersons: 0, twoTotal: 0, fuk: 0, fukLegs: 0, vans: 0, persons: 0, pax: num(o.pax), total: 0, roomsMatch: true };
    if (!(n > 0)) return empty;
    var nights = []; for (var i = 0; i < n; i++) { var d = parseLocalDate(from); d.setDate(d.getDate() + i); nights.push(fmtDate(d)); }
    var golfs = Array.isArray(o.golf) ? o.golf.filter(function (g) { return g && g.date; }).map(function (g) { return { date: String(g.date).slice(0, 10), courseId: g.courseId == null ? null : g.courseId }; })
      : (Array.isArray(o.golfDates) ? o.golfDates.filter(Boolean).map(function (d) { return { date: String(d).slice(0, 10), courseId: null }; }) : nights.map(function (d) { return { date: d, courseId: null }; }));
    var hotelId = (o.hotelId == null || o.hotelId === '') ? null : o.hotelId;
    var tw = num(o.twin), sg = num(o.single), tr = num(o.triple), db = num(o.dbl), pax = num(o.pax);
    var missing = [];
    var hotelOf = function (type) {
      var sum = 0;
      nights.forEach(function (ds) {
        var k = partnerDayType(ds), ko = partnerNightType(ds), base;
        if (type === 'single' && o.singleRate != null && o.singleRate !== '') base = num(o.singleRate);
        else {
          base = partnerPrice(rows, 'hotel', hotelId, ds, [[type, k], [type, ko]]);
          if (base == null && (type === 'triple' || type === 'dbl')) base = partnerPrice(rows, 'hotel', hotelId, ds, [['twin', k], ['twin', ko]]);   // 트리플 요금 없으면 트윈 요금
          if (base == null) { base = 0; if (type === 'twin') missing.push('hotel:' + ds); if (type === 'single' && sg > 0) missing.push('single:' + ds); }
        }
        sum += base + num(o.surcharge);
      });
      return sum;
    };
    var golf = 0; golfs.forEach(function (g) { var p = partnerPrice(rows, 'golf', g.courseId, g.date, [[partnerGolfDay(g.date)], [partnerGolfType(g.date)]]); if (p == null) { p = 0; missing.push('golf:' + g.date); } golf += p; });
    var gref = partnerBrandRef(o.brand);
    //  인솔(Min 2026-11-25 「출·귀국일이나 라운딩 없는 날은 비용이 다를 수 있음」) = 입국일~귀국일 날마다:
    //    첫날 arr · 마지막 날 dep · 그 사이 라운딩 없는 날 noround · 그 밖 day. 빈 칸: arr·noround = 같은 줄의 day(줄 단위) · dep = 없으면 0(종전 「귀국일 요금 없음」).
    //    → day 만 적힌 줄은 종전과 같은 금액(밤마다 1일분).
    var rdays = {}; golfs.forEach(function (g) { rdays[g.date] = 1; });
    var guide = 0, gdays = { arr: 0, day: 0, noround: 0, dep: 0 };
    //  차량 대수(후쿠오카 송영용) = 출발 인원(묶음이면 묶음 전체) ÷ 8 올림
    var vpax = (o.shortPax == null || o.shortPax === '') ? pax : num(o.shortPax);
    var vansOn = function () { return Math.max(1, Math.ceil(vpax / 8)); };
    for (var gi = 0; gi <= n; gi++) {
      var gd = parseLocalDate(from); gd.setDate(gd.getDate() + gi); var gds = fmtDate(gd);
      var gk = gi === 0 ? 'arr' : (gi === n ? 'dep' : (rdays[gds] ? 'day' : 'noround'));
      gdays[gk]++;
      //  라운드 유무로 가르는 상품(현지 회신 2026-12-14 「라운드 있는 날 / 없는 날」) = 「라운딩 없는 날」 값이 적힌 상품.
      //    그 상품은 입국일·귀국일 칸이 비어 있으면: 라운드가 있는 날 = 일반일 값 · 없는 날 = 라운딩 없는 날 값. 칸을 따로 적으면 그 값이 먼저(종전 그대로).
      //    「라운딩 없는 날」 값이 없는 상품은 종전과 같다(입국일 = 일반일 · 귀국일 = 0).
      //    판정·값은 「층」 단위(검수 2026-12-14 2차): 층 = 상품 줄들 또는 공통 줄들. 그날 일반일·라운딩 없는 날 값을 가진 첫 후보 줄의 층을 그 상품의 층으로 삼고,
      //    그 층의 줄들 안에 「라운딩 없는 날」 값이 있으면 갈리는 상품이다. 값도 그 층 안에서 칸마다 찾는다(기간이 좁은 줄에 일반일만 적어도 넓은 줄의 라운딩 없는 날 값이 쓰인다).
      //    공통 줄에만 그 값이 있고 상품 줄에 일반일 값이 있으면 그 상품은 갈리는 상품이 아니다(종전 규칙). 상품 줄에 일반일·라운딩 없는 날이 둘 다 없으면 공통 층을 쓴다.
      var gCands = partnerRateCands(rows, 'guide', gref, gds), gHas = function (v) { return v != null && v !== '' && isFinite(Number(v)); };
      var gRefOf = function (r) { return (r.ref_id == null || r.ref_id === '') ? null : Number(r.ref_id); }, gLv = [];
      for (var gc = 0; gc < gCands.length; gc++) { var gp = gCands[gc].prices || {};
        if (gHas(gp.day) || gHas(gp.noround)) { var gL = gRefOf(gCands[gc]); gLv = gCands.filter(function (r) { return gRefOf(r) === gL; }); break; } }
      var gAt = function (key) { for (var q = 0; q < gLv.length; q++) { var pv = (gLv[q].prices || {})[key]; if (gHas(pv)) return Number(pv); } return null; };
      if (gAt('noround') != null) {
        var gv = gk === 'arr' ? gAt('arr') : (gk === 'dep' ? gAt('dep') : null);
        if (gv == null) gv = rdays[gds] ? gAt('day') : gAt('noround');
        if (gv == null) gv = partnerPrice(rows, 'guide', gref, gds, [[rdays[gds] ? 'day' : 'noround']]);
        guide += num(gv);
      } else {
        var gPath = gk === 'day' ? [['day']] : (gk === 'noround' ? [['noround'], ['day']] : (gk === 'arr' ? [['arr'], ['day']] : [['dep']]));
        guide += num(partnerPrice(rows, 'guide', gref, gds, gPath));
      }
    }
    //  후쿠오카 송영(입국·귀국 각각 fukLegs 0~2): 1대 요금(van_fuk) × 대수 ÷ 인원을 1인 요금에 더한다. 입국 쪽은 도착일, 귀국 쪽은 귀국일의 줄.
    var fukDays = (o.fukIn != null || o.fukOut != null) ? [o.fukIn ? from : '', o.fukOut ? to : ''].filter(Boolean) : [from, to].slice(0, Math.max(0, Math.min(2, Math.floor(num(o.fukLegs)))));
    var fukLegs = fukDays.length, fuk = 0;
    if (vpax > 0) fukDays.forEach(function (ds) { fuk += Math.round(num(partnerPrice(rows, 'guide', gref, ds, [['van_fuk']])) * vansOn(ds) / vpax); });
    var adj = num(o.adj);
    //  가산 두 가지(Min 2026-12-10 — LGC 요금표) — 요금은 인솔 줄의 칸(short3·short2·two_wk·two_hi, 상품 줄 > 공통 줄). 칸이 비면 0 = 종전과 같다.
    //    인원 미달: 출발 인원(shortPax — 묶음이면 묶음 전체, 없으면 pax)이 3명 short3 · 2명 short2 를 **1인·1박마다**. 4명 이상 0. 1명은 규칙이 없어 더하지 않고 shortUnknown 만.
    //    2인 1조: 2명인 조에 든 사람 수(twoSome)만큼, **라운드마다** 평일(금 포함) two_wk · 토·일·공휴일 two_hi. 사람마다 달라 1인 요금에 섞지 않고 팀 합계에 따로 더한다(twoTotal).
    var spx = (o.shortPax == null || o.shortPax === '') ? pax : num(o.shortPax), skey = spx === 3 ? 'short3' : (spx === 2 ? 'short2' : ''), short = 0;
    //    최소 출발 인원(min_pax) 칸이 있으면 그쪽이 먼저(현지 회신 2026-12-14 — 박수별 금액이 「최소 인원분 인솔비를 실제 인원이 나눠 낸 차액」과 같다):
    //      1인 가산 = 인솔 합계 × (최소 인원 − 출발 인원) ÷ 출발 인원, 100 단위 올림. 2명 이상 · 최소 인원 미만일 때만. short3·short2(1박당) 칸은 이때 쓰지 않는다.
    var minPax = Math.floor(num(partnerPrice(rows, 'guide', gref, from, [['min_pax']])));
    if (minPax > 0) { if (spx >= 2 && spx < minPax) short = Math.ceil(guide * (minPax - spx) / spx / 100) * 100; }
    else if (skey) nights.forEach(function (ds) { short += num(partnerPrice(rows, 'guide', gref, ds, [[skey]])); });
    var twoN = Math.max(0, Math.floor(num(o.twoSome))), twoPer = 0;
    if (twoN) golfs.forEach(function (g) { twoPer += num(partnerPrice(rows, 'guide', gref, g.date, [[partnerGolfType(g.date) === 'wk' ? 'two_wk' : 'two_hi']])); });
    var twoTotal = twoPer * twoN;
    var pp = { twin: hotelOf('twin') + golf + guide + adj + short + fuk, single: hotelOf('single') + golf + guide + adj + short + fuk, triple: hotelOf('triple') + golf + guide + adj + short + fuk, dbl: hotelOf('dbl') + golf + guide + adj + short + fuk };
    var persons = tw * 2 + sg + tr * 3 + db * 2;
    return { ok: true, complete: missing.length === 0, missing: missing, nights: n, rounds: golfs.length, twin: pp.twin, single: pp.single, triple: pp.triple, dbl: pp.dbl, golf: golf, guide: guide,
      guideDays: gdays, short: short, shortPax: spx, shortUnknown: spx === 1 && (minPax > 1 || nights.some(function (ds) { return partnerPrice(rows, 'guide', gref, ds, [['short2'], ['short3']]) != null; })), twoPer: twoPer, twoPersons: twoPer ? twoN : 0, twoTotal: twoTotal, fuk: fuk, fukLegs: fuk ? fukLegs : 0, vans: vpax > 0 ? vansOn() : 0,
      persons: persons, pax: pax, total: pp.twin * tw * 2 + pp.single * sg + pp.triple * tr * 3 + pp.dbl * db * 2 + twoTotal, roomsMatch: !pax || persons === pax };
  }

  // ── 재고 1단계(SQL 196, Min 2026-11-26 「재고 관리를 모두 수기 입력 할 순 없으니까」) ───────────
  //  바코드 정규화 = 공백 제거·전각→반각·대문자(서버 inv_code_norm 과 같다). 엑셀 숫자 셀(4901234567894)도 문자열로.
  function _half(s) { return String(s).replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/　/g, ' '); }
  function invCodeNorm(v) {
    if (v == null) return '';
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v)) : '';
    return _half(v).replace(/\s+/g, '').toUpperCase();
  }
  //  숫자 칸 = 0 이상 숫자 문자열('1,200'→'1200', '１２'→'12') · 빈칸 '' · 숫자가 아니면 null(그 줄 오류)
  function invNumText(v) {
    if (v == null) return '';
    if (typeof v === 'number') return isFinite(v) && v >= 0 && v < 1e9 ? String(v) : null;
    var s = _half(v).replace(/[,\s]/g, '');
    if (s === '') return '';
    return (/^[0-9]+(\.[0-9]+)?$/.test(s) && Number(s) < 1e9) ? s : null;   // 서버 inv_import 와 같은 범위(0 이상 10억 미만)
  }
  //  머리글 → 칸(일·한·영). 정규화 = 반각·소문자·공백/괄호 앞뒤 공백 제거
  var INV_HDR = {
    name:         ['品名', '品目名', '品目', '商品名', '품목명', '품목', '상품명', 'name', 'item', 'itemname'],
    name_ja:      ['日本語名', '일본어명', '일본어 이름', 'nameja', 'japanesename'],
    category:     ['区分', '分類', 'カテゴリ', 'カテゴリー', '구분', '분류', 'category'],
    unit:         ['単位', '단위', 'unit'],
    location:     ['保管場所', '場所', '보관위치', '위치', 'location'],
    par:          ['適正在庫', '適正', '적정재고', '적정', 'par', 'parlevel'],
    cost:         ['単価', '仕入単価', '原価', '단가', 'cost', 'unitcost'],
    supplier:     ['仕入先', '取引先', '거래처', 'supplier'],
    barcode:      ['jan', 'janコード', 'バーコード', 'jan(バラ)', 'バーコード(バラ)', '바코드', '바코드(낱개)', '낱개바코드', 'barcode', 'barcode(piece)'],
    case_barcode: ['jan(箱)', '箱jan', '箱バーコード', 'ケースjan', 'バーコード(箱)', '바코드(박스)', '박스바코드', 'casebarcode', 'barcode(case)'],
    case_qty:     ['箱入数', '入数', 'ケース入数', '박스입수', '입수', 'caseqty'],
    qty:          ['初期在庫', '在庫', '在庫数', '現在庫', '재고', '현재고', '초기재고', 'qty', 'stock', 'initialstock']
  };
  function _hnorm(h) { return _half(h == null ? '' : h).toLowerCase().replace(/\s+/g, ''); }
  var INV_HDR_IDX = {}; Object.keys(INV_HDR).forEach(function (k) { INV_HDR[k].forEach(function (a) { INV_HDR_IDX[_hnorm(a)] = k; }); });
  //  aoa = 시트의 줄 배열(SheetJS sheet_to_json header:1) → { headerRow(0부터, 못 찾으면 -1), map:{칸:열}, unknown:[모르는 머리글], rows:[{line(엑셀 줄 번호), …}] }
  //  머리글 줄 = 위에서 10줄 안에 품목명 머리글이 있는 첫 줄. 숫자 칸은 invNumText(숫자가 아니면 null) · 바코드는 invCodeNorm.
  function invImportRows(aoa) {
    aoa = Array.isArray(aoa) ? aoa : [];
    var hr = -1, map = {}, unknown = [];
    for (var r = 0; r < Math.min(aoa.length, 10) && hr < 0; r++) {
      var row = aoa[r] || [], m = {}, u = [];
      for (var c = 0; c < row.length; c++) {
        var raw = row[c]; if (raw == null || String(raw).trim() === '') continue;
        var k = INV_HDR_IDX[_hnorm(raw)];
        if (k && m[k] == null) m[k] = c; else u.push(String(raw).trim());
      }
      if (m.name != null) { hr = r; map = m; unknown = u; }
    }
    var out = [];
    if (hr >= 0) {
      for (var i = hr + 1; i < aoa.length; i++) {
        var line = aoa[i] || [], o = { line: i + 1 }, any = false;
        Object.keys(map).forEach(function (k) {
          var v = line[map[k]];
          if (v == null || String(v).trim() === '') return;
          any = true;
          if (k === 'barcode' || k === 'case_barcode') o[k] = (typeof v === 'number' && !Number.isSafeInteger(v)) ? null : invCodeNorm(v);   // 숫자 셀이 자릿수를 잃었다 → 오류(badCode)
          else if (k === 'par' || k === 'cost' || k === 'case_qty' || k === 'qty') o[k] = invNumText(v);
          else o[k] = String(v).trim();
        });
        if (any) out.push(o);
      }
    }
    return { headerRow: hr, map: map, unknown: unknown, rows: out };
  }
  //  미리보기 판정(서버 inv_import 와 같은 규칙) — items = 그 부서 품목. 결과 = { add, update, errors:[{line, code}], ok:[보낼 줄] }
  //    code: noName(새 품목인데 이름 없음) · badNum(숫자 칸이 숫자 아님·범위 밖) · badCode(숫자 셀 바코드가 자릿수를 잃음) · caseQty(박스 바코드에 입수 없음·0)
  //          · codeConflict(낱개·박스 바코드가 서로 다른 품목) · dupInFile(파일 안 같은 바코드/바코드 없는 같은 이름) · dupName(같은 이름 품목이 여럿)
  //    이름으로 찾기: 줄에 바코드가 있으면 **바코드가 없는 품목만**(같은 이름의 다른 상품을 덮어쓰지 않게 — 서버와 같다)
  function invImportCheck(items, rows) {
    items = items || []; var add = 0, upd = 0, errors = [], ok = [], seenCode = {}, seenName = {}, used = [];   // used = 이 파일의 앞 줄이 이미 잡은 품목(SQL 206 v_seen_ids)
    var byCode = {};
    items.forEach(function (it) { [it.barcode, it.case_barcode].forEach(function (b) { b = invCodeNorm(b); if (b) byCode[b] = it; }); });
    (rows || []).forEach(function (r) {
      var err = '';
      var name = String(r.name || '').trim(), bc = r.barcode || '', cbc = r.case_barcode || '';
      if (r.par === null || r.cost === null || r.qty === null || r.case_qty === null) err = 'badNum';
      else if (r.barcode === null || r.case_barcode === null) err = 'badCode';
      else if (cbc && !(Number(r.case_qty) > 0)) err = 'caseQty';
      else if (bc && cbc && byCode[bc] && byCode[cbc] && byCode[bc] !== byCode[cbc]) err = 'codeConflict';
      else if ((bc && seenCode[bc]) || (cbc && seenCode[cbc]) || (!bc && !cbc && name && seenName[name])) err = 'dupInFile';
      var hit = null;
      if (!err) {
        hit = (bc && byCode[bc]) || (cbc && byCode[cbc]) || null;
        if (!hit && name) {
          var same = items.filter(function (it) { return used.indexOf(it) < 0 && String(it.name_ko || '').trim() === name && ((!bc && !cbc) || (!invCodeNorm(it.barcode) && !invCodeNorm(it.case_barcode))); });
          //  바코드 없는 줄인데 같은 이름이 여럿이면, 바코드 없는 품목이 정확히 하나일 때 그것을 잡는다(같은 이름의 바코드 있는 상품은 다른 상품 — 서버 SQL 209 와 같은 규칙)
          if (same.length > 1 && !bc && !cbc) { var plain = same.filter(function (it) { return !invCodeNorm(it.barcode) && !invCodeNorm(it.case_barcode); }); if (plain.length === 1) same = plain; }
          if (same.length > 1) err = 'dupName'; else if (same.length === 1) hit = same[0];
        }
        if (!err && !hit && !name) err = 'noName';
      }
      if (err) { errors.push({ line: r.line, code: err }); return; }
      if (bc) seenCode[bc] = 1; if (cbc) seenCode[cbc] = 1; if (!bc && !cbc && name) seenName[name] = 1;
      if (hit) { upd++; used.push(hit); } else add++;
      ok.push(r);
    });
    return { add: add, update: upd, errors: errors, ok: ok };
  }
  //  스캔한 코드 → { item, mult(낱개 1 · 박스 = 입수), isCase } · 없으면 null
  function invScanFind(items, code) {
    var c = invCodeNorm(code); if (!c) return null;
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i];
      if (invCodeNorm(it.barcode) === c) return { item: it, mult: 1, isCase: false };
      if (invCodeNorm(it.case_barcode) === c) return { item: it, mult: Number(it.case_qty) > 0 ? Number(it.case_qty) : 1, isCase: true };
    }
    return null;
  }

  // ── 레스토랑·연회장 테이블 자동 배정(SQL 197, Min 2026-11-26 「기본값대로 1단계 진행해」) ─────────────
  //  units  = 그날 석식 단위(묶음) [{key, seqs:[행사번호…], pax(석식 인원), venue('restaurant'|'convention'|'')}]
  //  tables = [{id, code, venue, seats, sort, active(false 면 제외)}]
  //  taken  = {seq: [table_id…]} 오늘 이미 배정된 것(자동·수기 모두 — 그 단위는 건드리지 않고 그 테이블은 쓴 것으로)
  //  prev   = {seq: [table_id…]} 전날 배정 — 연박 팀은 같은 장소·비어 있고·좌석이 모자라지 않으면 그 테이블을 먼저 이어 받는다
  //  unit.venues = 장소 후보(앞에서부터 — 8인 이상은 ['convention', 그날 장소], Min 2026-11-26) · 없으면 [unit.venue]
  //  unit.special = 그날 특식(別注 추가·업그레이드) 팀 · table.prime = 좋은 자리(Min 2026-11-26 「특식 주문팀은 테이블 위치도 조금 좋은 곳으로」)
  //  cur    = {seq: [table_id…]} 그날 지금의 자동 줄 — 그날을 다시 계산할 때 바뀔 이유가 없으면 그 자리를 유지한다(안정)
  //  규칙: ① 이어 받기(인원 큰 순 — 특식 팀은 전날 테이블이 모두 좋은 자리일 때만) ①-2 지금 자동 자리 유지(같은 조건) ② 특식 팀(인원 큰 순) — 장소 후보마다 들어가는 가장 작은 빈 좋은 자리
  //        ③ 나머지(인원 큰 순) — 장소 후보마다: 들어가는 가장 작은 빈 일반 자리 → 좋은 자리 한 테이블 → 빈 테이블 합치기(일반 먼저, 큰 것부터, 같으면 순서 앞)
  //        → 어느 후보에도 못 앉히면 unplaced(noTable). 자동 배정은 남과 한 테이블에 앉히지 않고 정원을 넘기지 않는다(수기는 가능 — 경고만).
  //  결과 = { assign:[{seq, table_id}], unplaced:[{key, reason:'noVenue'|'noTable'}] }
  function dinnerTablePlan(o) {
    o = o || {};
    var tables = (o.tables || []).filter(function (t) { return t && t.active !== false && Number(t.seats) > 0; });
    var taken = o.taken || {}, prev = o.prev || {}, cur = o.cur || {}, used = {}, assign = [], unplaced = [];
    Object.keys(taken).forEach(function (s) { (taken[s] || []).forEach(function (id) { used[id] = 1; }); });
    var units = (o.units || []).filter(function (u) { return !(u.seqs || []).some(function (s) { return (taken[s] || []).length; }); });
    var vOf = function (u) { var v = (u.venues && u.venues.length) ? u.venues : [u.venue]; return v.filter(function (x, i) { return x && v.indexOf(x) === i; }); };
    var byPax = function (a, b) { return (Number(b.pax) || 0) - (Number(a.pax) || 0) || String(a.key).localeCompare(String(b.key)); };
    var tById = {}; tables.forEach(function (t) { tById[t.id] = t; });
    var srt = function (t) { return Number(t.sort) || 0; };
    var bySize = function (a, b) { return Number(a.seats) - Number(b.seats) || srt(a) - srt(b); };
    var done = {};
    var give = function (u, ids) { ids.forEach(function (id) { used[id] = 1; (u.seqs || []).forEach(function (s) { assign.push({ seq: s, table_id: id }); }); }); done[u.key] = 1; };
    var free = function (v) { return tables.filter(function (t) { return t.venue === v && !used[t.id]; }); };
    var single = function (list, pax) { return list.slice().sort(bySize).filter(function (t) { return Number(t.seats) >= pax; })[0]; };
    var keep = function (src) { return function (u) {                                     // 전날(①)·지금(①-2) 테이블을 그대로 받을 수 있으면 받는다
      if (done[u.key]) return;
      var ids = []; (u.seqs || []).forEach(function (s) { (src[s] || []).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); }); });
      if (!ids.length || ids.some(function (id) { var t = tById[id]; return !t || vOf(u).indexOf(t.venue) < 0 || used[id] || t.venue !== tById[ids[0]].venue; })) return;
      if (u.special && ids.some(function (id) { return !tById[id].prime; })) return;          // 특식 팀은 좋은 자리로 옮길 기회를 먼저
      var seats = ids.reduce(function (a, id) { return a + Number(tById[id].seats); }, 0);
      if (seats >= (Number(u.pax) || 0)) give(u, ids);
    }; };
    var live = units.filter(function (u) { return vOf(u).length; }).sort(byPax);
    live.forEach(keep(prev)); live.forEach(keep(cur));
    units.filter(function (u) { return u.special && !done[u.key]; }).sort(byPax).forEach(function (u) {   // ② 특식 팀 → 좋은 자리
      var pax = Number(u.pax) || 0, vs = vOf(u);
      for (var i = 0; i < vs.length; i++) { var t = single(free(vs[i]).filter(function (x) { return x.prime; }), pax); if (t) { give(u, [t.id]); return; } }
    });
    units.slice().sort(byPax).forEach(function (u) {                                       // ③ 나머지
      if (done[u.key]) return;
      var vs = vOf(u);
      if (!vs.length) { unplaced.push({ key: u.key, reason: 'noVenue' }); return; }
      var pax = Number(u.pax) || 0;
      for (var i = 0; i < vs.length; i++) {
        var f = free(vs[i]);
        var one = single(f.filter(function (t) { return !t.prime; }), pax) || single(f.filter(function (t) { return t.prime; }), pax);
        if (one) { give(u, [one.id]); return; }
        var big = f.slice().sort(function (a, b) { return (a.prime ? 1 : 0) - (b.prime ? 1 : 0) || Number(b.seats) - Number(a.seats) || srt(a) - srt(b); });
        var pickIds = [], sum = 0;
        for (var k = 0; k < big.length && sum < pax; k++) { pickIds.push(big[k].id); sum += Number(big[k].seats); }
        if (sum >= pax && pickIds.length) { give(u, pickIds); return; }
      }
      unplaced.push({ key: u.key, reason: 'noTable' });
    });
    return { assign: assign, unplaced: unplaced };
  }
  //  테이블별 사용 인원 — 한 팀이 여러 테이블이면 인원을 테이블 수로 나눠 센다. 결과 = {table_id: {used, seats, over, seqs}}
  function dinnerTableUse(tables, assigns, paxBySeq) {
    var nT = {}, out = {}; (assigns || []).forEach(function (a) { nT[a.seq] = (nT[a.seq] || 0) + 1; });
    (tables || []).forEach(function (t) { out[t.id] = { used: 0, seats: Number(t.seats) || 0, over: false, seqs: [] }; });
    (assigns || []).forEach(function (a) {
      var o = out[a.table_id]; if (!o) return;
      if (o.seqs.indexOf(a.seq) < 0) o.seqs.push(a.seq);
      o.used += (Number((paxBySeq || {})[a.seq]) || 0) / (nT[a.seq] || 1);
    });
    Object.keys(out).forEach(function (k) { out[k].used = Math.round(out[k].used * 10) / 10; out[k].over = out[k].used > out[k].seats; });
    return out;
  }

  // ── 비회원 F풀 코드 재사용 충돌 판정(30일 쿨다운) ──────────────────────────
  //  두 팀 체류가 gapDays(기본 30) 이내면 '충돌'(같은 F코드 금지). 30일+ 지나면 재사용 허용.
  //  이유=① 턴오버 당일(퇴실=입실) 현장 동시존재 ② 한 달 내 같은 코드 재등장 → 네임택·식사 혼동.
  //  한 팀 체류를 arr+gap까지 확장해 겹치면 충돌. 날짜 없으면 안전하게 '충돌'로 간주(전역 유니크).
  function nmCodeConflict(dep1, arr1, dep2, arr2, gapDays) {
    if (!dep1 || !arr1 || !dep2 || !arr2) return true;
    var g = (gapDays == null ? 30 : gapDays) * 86400000;
    var dms = function (x) { var p = String(x).slice(0, 10).split('-'); return Date.UTC(+p[0], (+p[1] || 1) - 1, +p[2] || 1); };
    return dms(dep1) <= dms(arr2) + g && dms(dep2) <= dms(arr1) + g;
  }

  // ── 비회원 F풀 코드 = 알파벳2 + 가나1 (18 × 33 = 594) ─────────────────────
  var NM_PREFIX = ['FA','FB','FF','FG','FH','FJ','FK','FL','FM','FO','FP','FR','FS','FT','FW','FX','FY','FZ'];
  var NM_KANA   = ['あ','ウ','カ','キ','コ','サ','す','セ','た','ち','テ','と','な','ニ','ネ','の','は','ヒ','ふ','ホ','マ','み','ム','め','モ','ヤ','ヨ','ラ','リ','ル','れ','ロ','わ'];
  var NM_POOL   = NM_PREFIX.length * NM_KANA.length;   // 594
  // idx = 가나순서*18 + 알파벳순서
  function nmIdxToCode(idx) {
    idx = ((idx % NM_POOL) + NM_POOL) % NM_POOL;
    return NM_PREFIX[idx % NM_PREFIX.length] + NM_KANA[Math.floor(idx / NM_PREFIX.length) % NM_KANA.length];
  }
  function nmCodeToIdx(code) {
    var p = NM_PREFIX.indexOf(String(code).slice(0, 2));
    var k = NM_KANA.indexOf(String(code).slice(2));
    return (p < 0 || k < 0) ? -1 : (k * NM_PREFIX.length + p);
  }

  // ── F풀 순회 순서 = '흩뿌리기'(Min 2026-08) ────────────────────────────────
  //  ⚠ 이전 방식(커서 +1)은 idx%18 이 알파벳이라 연속 배정이 FAあ·FBあ·FFあ… 처럼
  //    가나가 고정된 채 알파벳만 줄줄이 바뀌어(또는 그 반대) 현장이 헷갈려 했다.
  //  n번째 순회 위치가 알파벳·가나 **양쪽 모두** 매번 바뀌도록 좌표를 각각 서로 다른
  //  서로소 보폭으로 돌린다: 알파벳 +5(mod 18) · 가나 +7(mod 33).
  //  두 좌표의 동시 주기는 lcm(18,33)=198 이므로 198개마다 알파벳을 1칸 밀어(cyc)
  //  서로 겹치지 않는 다음 198개로 넘어간다 → 594개 전체를 정확히 한 번씩 순회(전단사).
  var NM_PAIR = 198, NM_STEP_P = 5, NM_STEP_K = 7;
  function nmSpreadIdx(n) {
    n = ((n % NM_POOL) + NM_POOL) % NM_POOL;
    var cyc = Math.floor(n / NM_PAIR), j = n % NM_PAIR;
    var p = (j * NM_STEP_P + cyc) % NM_PREFIX.length;
    var k = (j * NM_STEP_K) % NM_KANA.length;
    return k * NM_PREFIX.length + p;
  }


  // ── 날짜 표기 (화면 공통) ────────────────────────────────────────────────
  //  Min 2026-08: 같은 시스템이면 날짜 토글도 보는 방식이 같아야 한다 →
  //  모든 화면의 날짜 칩·라벨을 여기 한 곳에서 만든다. 화면 언어를 따라간다.
  var WD_JA = ['日','月','火','水','木','金','土'];
  var WD_KO = ['일','월','화','수','목','금','토'];
  var WD_EN = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  function weekday(date, lang) {
    var d = parseLocalDate(date); if (!d || isNaN(d)) return '';
    var i = d.getDay();
    return lang === 'ko' ? WD_KO[i] : lang === 'en' ? WD_EN[i] : WD_JA[i];
  }
  // 'M/D(수)' — 날짜 토글·라벨 표준 표기
  function mdWd(date, lang) {
    var d = parseLocalDate(date); if (!d || isNaN(d)) return '-';
    return (d.getMonth() + 1) + '/' + d.getDate() + '(' + weekday(date, lang) + ')';
  }
  // 기간 = 'M/D(수)~M/D(금)' · 달 = 2026년 12월 — 화면 표기 기준표(Min 2026-12-31 「표기 통일 진행」)
  function mdWdSpan(a, b, lang) { return mdWd(a, lang) + '~' + mdWd(b, lang); }
  function ymLabel(ym, lang) {
    var m = /^(\d{4})-(\d{2})/.exec(String(ym == null ? '' : ym)); if (!m) return '';
    return lang === 'ko' ? m[1] + '년 ' + Number(m[2]) + '월' : lang === 'en' ? m[1] + '-' + m[2] : m[1] + '年' + Number(m[2]) + '月';
  }
  function isWeekendDay(date) {
    var d = parseLocalDate(date); if (!d || isNaN(d)) return false;
    var w = d.getDay(); return w === 0 || w === 6;
  }

  // ── 라운딩 일정 규칙 (야마나미 골프 · dispatch/카트 공용) ──────────────────
  //  · 입국일 = ICN 팀만 18H(부산편은 도착이 늦어 없음)
  //  · 귀국일 = PUS 팀만 **오전 18H 스루**(Min 2026-10-25 — 9H 폐기. 인천편은 오전 출발이라 라운딩 없음)
  //  · 체류 중 = 전원 18H. 단 간지호텔은 평일이면 九重高原CC, 주말·공휴일은 やまなみCC.
  //    九重高原CC 휴장일(KOGEN_CLOSED)은 평일이어도 やまなみCC.
  var JP_HOLIDAYS = ['2025-01-01','2025-01-13','2025-02-11','2025-02-23','2025-02-24','2025-03-20','2025-04-29','2025-05-03','2025-05-04','2025-05-05','2025-05-06','2025-07-21','2025-08-11','2025-09-15','2025-09-23','2025-10-13','2025-11-03','2025-11-23','2025-11-24','2026-01-01','2026-01-12','2026-02-11','2026-02-23','2026-03-20','2026-04-29','2026-05-03','2026-05-04','2026-05-05','2026-05-06','2026-07-20','2026-08-11','2026-09-21','2026-09-22','2026-09-23','2026-10-12','2026-11-03','2026-11-23','2027-01-01','2027-01-11','2027-02-11','2027-02-23','2027-03-21','2027-03-22','2027-04-29','2027-05-03','2027-05-04','2027-05-05','2027-07-19','2027-08-11','2027-09-20','2027-09-23','2027-10-11','2027-11-03','2027-11-23',
    //  2028 — 春分(3/20)·秋分(9/22)은 예정일(전년 2월 官報 로 확정). 일요일과 겹치는 날이 없어 振替休日 없음. 다음 해 목록은 内閣府 「国民の祝日」 발표를 보고 추가한다(단위테스트가 7월부터 내년 목록을 요구한다).
    '2028-01-01','2028-01-10','2028-02-11','2028-02-23','2028-03-20','2028-04-29','2028-05-03','2028-05-04','2028-05-05','2028-07-17','2028-08-11','2028-09-18','2028-09-22','2028-10-09','2028-11-03','2028-11-23'];
  var JP_HOLIDAY_SET = new Set(JP_HOLIDAYS);
  function isJpHoliday(date) { return JP_HOLIDAY_SET.has(String(date).slice(0, 10)); }
  function isNonWorkday(date) {
    var d = parseLocalDate(date); if (!d || isNaN(d)) return false;
    var w = d.getDay();
    return w === 0 || w === 6 || isJpHoliday(date);
  }
  // ── 九重高原CC 휴장일(라운딩 불가) — 간지호텔 숙박이어도 이날은 やまなみCC ──
  //  Min 2026-11-13 「X 표시는 쿠쥬 고겐 CC 라운딩 불가 일정 · 간지호텔 숙박하면서도 이 날짜에는 야마나미에서 무조건 라운딩」
  //  (2027 阿蘇やまなみブロック日 표의 X — 대회·貸切り 등. 주말·공휴일 X 는 원래 やまなみCC 라 결과가 같다)
  //  해마다 표를 받으면 이 목록에 더한다. 하루만 바꿀 때는 코스 배정표의 「구주고원CC 로 가는 팀」 패널(play_course 수기 지정).
  var KOGEN_CLOSED = ['2027-04-29','2027-05-03','2027-05-04','2027-05-05','2027-05-19',
    '2027-07-19','2027-07-20','2027-07-21','2027-07-22','2027-07-27','2027-07-28','2027-07-29',
    '2027-08-09','2027-08-10','2027-08-11','2027-08-12','2027-08-13',
    '2027-09-20','2027-09-23','2027-10-11','2027-11-03','2027-11-23'];
  var KOGEN_CLOSED_SET = new Set(KOGEN_CLOSED);
  function kogenClosed(date) { return KOGEN_CLOSED_SET.has(String(date).slice(0, 10)); }
  // team={dep,arr,accom} · isPus=귀국편이 부산인지 → [{date,course,holes,note}]
  //  fix(선택) = 그 팀의 골프장 수기 지정(play_course) { 'YYYY-MM-DD': 'やまなみCC' | '九重高原CC' } — 규칙보다 우선(Min 2026-11-20).
  //   규칙과 다른 날만 course 를 바꾸고 fixed=true · ruleCourse(규칙 코스)를 남긴다. note 는 「○○CC手動指定 …」 —
  //   휴장일(규칙이 돌림)의 「九重高原CC休場 …」 과 구분한다. 홀수(+9H) 판정은 그대로, 라운딩이 없는 날에는 행을 만들지 않는다.
  function golfRows(team, isPus, fix) {
    var rows = []; if (!team || !team.dep || !team.arr) return rows;
    var cur = parseLocalDate(team.dep), end = parseLocalDate(team.arr);
    if (!cur || !end || isNaN(cur) || isNaN(end)) return rows;
    for (; cur <= end; cur.setDate(cur.getDate() + 1)) {
      var ds = fmtDate(cur);
      if (ds === team.dep) { if (isPus) continue; rows.push({ date: ds, course: 'やまなみCC', holes: 18, note: '入国日' }); }
      else if (ds === team.arr) { if (!isPus) continue; rows.push({ date: ds, course: 'やまなみCC', holes: 18, note: '帰国日(釜山便)' }); }
      else {
        var nw = isNonWorkday(ds);
        var gz = team.accom === '간지호텔', shut = gz && !nw && kogenClosed(ds);
        var course = (gz && !nw && !shut) ? '九重高原CC' : 'やまなみCC';
        rows.push({ date: ds, course: course, holes: 18, note: nw ? (isJpHoliday(ds) ? '祝日' : '週末') : (shut ? '九重高原CC休場 +9Hサービス対象' : '+9Hサービス対象') });
      }
    }
    if (fix) rows.forEach(function (r) {
      var c = fix[r.date];
      if ((c === 'やまなみCC' || c === '九重高原CC') && c !== r.course) {
        r.ruleCourse = r.course; r.course = c; r.fixed = true;
        r.note = c + '手動指定 ' + String(r.note || '').replace(/^九重高原CC休場 /, '');
      }
    });
    return rows;
  }
  // 그 날짜에 야마나미CC에서 라운딩하는가(= 전기카트 사전신청 가능 조건) · fix = golfRows 와 같은 수기 지정(선택)
  function usesYamanamiCC(team, isPus, date, fix) {
    var r = golfRows(team, isPus, fix).find(function (x) { return x.date === String(date).slice(0, 10); });
    return !!(r && r.course === 'やまなみCC');
  }

  // ── 티오프 슬롯 (코스별 조 편성) ────────────────────────────────────────────
  //  현장 게시판 기준(Min 2026-08): 코스마다 첫 조 6:50, 7분 간격, 마지막 조 8:42 = 17조.
  var TEE_FIRST = '06:50', TEE_STEP = 7, TEE_LAST = '08:42';
  function _hm2min(s) { var m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : NaN; }
  function _min2hm(n) { return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); }
  function teeSlots(first, step, last) {
    var a = _hm2min(first || TEE_FIRST), b = _hm2min(last || TEE_LAST), s = +(step || TEE_STEP);
    if (isNaN(a) || isNaN(b) || !(s > 0)) return [];
    var out = [];
    for (var t = a; t <= b; t += s) out.push(_min2hm(t));
    return out;
  }
  //  팀 인원 → 조 나누기. 4명 정원, 최소 조 수로 균등 분할.
  //   2→[2] · 4→[4] · 5→[3,2] · 6→[3,3] · 7→[4,3] · 8→[4,4] · 9→[3,3,3]
  function splitTeam(pax, cap) {
    var n = Math.max(0, Math.floor(+pax || 0)), c = Math.max(1, Math.floor(+cap || 4));
    if (!n) return [];
    var k = Math.ceil(n / c), base = Math.floor(n / k), rem = n % k, out = [];
    for (var i = 0; i < k; i++) out.push(base + (i < rem ? 1 : 0));
    return out;
  }

  // ── 라운딩 편성(코스 로테이션 + 티오프 배정) ────────────────────────────────
  //  현장 규칙(Min 2026-08):
  //   · 아소·소보·쿠주 **3코스가 같은 시간대에 동시 출발**. 슬롯은 6:50부터 7분 간격, 마지막 8:42(17조).
  //     → 하루 최대 17×3 = 51조.
  //   · 홀수는 golfRows 가 이미 판정한다 — 평일 27홀(18+9 서비스) · 주말/일본 공휴일 18홀 ·
  //     부산편 귀국일 오전 18홀 스루(2026-10-25, 맨 앞 티오프).
  //   · **로테이션** = 같은 팀이 여러 날 라운딩하면 코스를 아소→소보→쿠주로 돌린다.
  //     체류 며칠째인지(dayIdx)로 시작 코스를 정하고, 팀마다 시작점을 어긋나게 해 한 코스에 몰리지 않게 한다.
  var GOLF_COURSES = ['aso', 'sobo', 'kuju'];
  // 일별 코스 로테이션(Min 2026-10-25 「매일 아소→소보→쿠주 순서로 로테이션」 = 팀 단위 「가」).
  //  어제 아소에서 출발한 팀은 오늘 소보, 소보→쿠주, 쿠주→아소. 어제 기록이 없으면 null(화면은 가장 덜 찬 코스).
  // ── 消費税(内税) 공통 (P0 2026-10-27 공통화 · P1 세율 구분 + 단수처리 = 버림, docs/06 정산 보강) ─────────
  //  단가=税込(최종가, Min 2026-06 확정). 세율 rate 는 % 정수(10 / 8 軽減 / 0 非課税·不課税).
  //  · taxIncluded(税込, rate)  = 포함된 소비세 = 税込 × rate ÷ (100+rate) 를 **버림(切り捨て)**(D1, Min 2026-10-27).
  //    음수(환불·조정)는 0 방향 버림(절대값 버림·부호 유지) — SQL tax_included()(158, 정수 나눗셈)와 정수 엔 전수 동일.
  //  · 적격청구서 규칙 = 세액은 **청구서(folio) 단위·세율별로 1회** 단수처리. 행별 세액(charges.tax)은 참고값.
  //    → taxByRate(lines) 가 세율·구분별 税込 합계를 모아 그 합계에 한 번 버림한 세액을 돌려준다. 화면·御請求書·領収書·보고서가 전부 이걸 쓴다.
  //  · tax_class: taxable(課税) / exempt(非課税) / outside(不課税: ゴルフ場利用税·入湯税 등). 0% 는 둘 중 하나.
  var TAX_RATE = 10;
  var TAX_ROUNDING = 'floor';   // D1. 'round' / 'ceil' 로 바꾸려면 SQL tax_included(158)도 함께 바꿔야 한다(두 곳이 한 식).
  var TAX_OPTIONS = [           // 선택지(메뉴 관리·수기 청구). key = class:rate (저장은 두 컬럼 tax_class·tax_rate)
    { key: 'taxable:10', cls: 'taxable', rate: 10 },
    { key: 'taxable:8',  cls: 'taxable', rate: 8  },
    { key: 'exempt:0',   cls: 'exempt',  rate: 0  },
    { key: 'outside:0',  cls: 'outside', rate: 0  }
  ];
  var TAX_LABELS = {            // 짧은 라벨(인쇄물은 ja). 문장은 각 페이지 사전에서.
    ja: { 'taxable:10': '10%', 'taxable:8': '8%(軽減)', 'exempt:0': '非課税', 'outside:0': '不課税', mark8: '※', note8: '※は軽減税率(8%)対象', subject: '対象', taxIn: 'うち消費税' },
    ko: { 'taxable:10': '10%', 'taxable:8': '8%(경감)', 'exempt:0': '비과세', 'outside:0': '불과세', mark8: '※', note8: '※는 경감세율(8%) 대상', subject: '대상', taxIn: '내 소비세' },
    en: { 'taxable:10': '10%', 'taxable:8': '8% (reduced)', 'exempt:0': 'Tax-exempt', 'outside:0': 'Non-taxable', mark8: '※', note8: '※ reduced rate (8%) items', subject: 'subject', taxIn: 'incl. tax' }
  };
  function taxRound(x, mode) {
    mode = mode || TAX_ROUNDING;
    var s = x < 0 ? -1 : 1, a = Math.abs(x);
    var v = mode === 'round' ? Math.round(a) : (mode === 'ceil' ? Math.ceil(a) : Math.floor(a));
    return s * v;
  }
  function taxIncluded(gross, rate, mode) {
    gross = Number(gross || 0); rate = (rate == null) ? TAX_RATE : Number(rate);
    if (!(rate > 0) || !gross) return 0;
    return taxRound(gross * rate / (100 + rate), mode);   // 정수 엔이면 몫이 정수일 때 정확히 정수(IEEE), 아니면 1/(100+rate) 이상 떨어져 오차 없음
  }
  function netOf(gross, rate, mode) { return Number(gross || 0) - taxIncluded(gross, rate, mode); }
  //  세율·구분 → key. 구분이 과세가 아니면 세율은 0 으로 정규화(저장 check 와 같은 규칙).
  function taxKey(rate, cls) {
    cls = (cls === 'exempt' || cls === 'outside') ? cls : 'taxable';
    rate = (rate == null || rate === '') ? TAX_RATE : Number(rate);
    if (cls !== 'taxable') rate = 0;
    else if (rate !== 8 && rate !== 10) rate = (rate === 0 ? 0 : TAX_RATE);
    if (cls === 'taxable' && rate === 0) { cls = 'exempt'; }   // 과세 0% 는 없다 → 非課税로
    return cls + ':' + rate;
  }
  function taxParse(key) {
    var p = String(key || 'taxable:10').split(':');
    var k = taxKey(p[1], p[0]); var q = k.split(':');
    return { key: k, cls: q[0], rate: Number(q[1]) };
  }
  // ── 회원 엑셀 일괄 등록(Min 2026-12-07 「회원 엑셀로 추가할 수 있게 열어줘」) ──
  //  키 = 성명(공백 제거) + 생년 6자리(member_codes.member_key). 같은 키 = 적힌 칸 중 바뀐 것만 변경(빈 칸은 그대로) · 없는 키 = 새 회원. 지우지 않는다.
  //  코드는 비워도 된다(나중에 배정). 등급·구분은 아는 값만 받는다(오타가 새 등급으로 저장되지 않게).
  var MEMBER_HDR = { key: ['그룹내배정된아이디', '배정된아이디', '아이디', '키', 'member_key'], name: ['성명', '이름', '고객명', '회원명', '氏名', 'name'],
    birth: ['생년월일', '생년', '生年月日', 'birth'], code: ['태그코드', '그룹코드', '코드', 'タグ', 'code'], member_class: ['회원권구분', '고객구분', '등급', '회원권', 'class'],
    mem_no: ['회원번호', 'mem_no'], mem_type: ['회원구분', '구분', 'mem_type'], rep_name: ['정회원명', '정회원', '대표', 'rep_name'] };
  var MEMBER_CLASSES = ['다이아몬드', '다이아몬드Ⅱ', '골드', '특별', 'EWRC', 'EWRCⅡ', 'EWRC이용권'];
  function _memHdrKey(v) {
    var t = _half(String(v == null ? '' : v)).replace(/\s+/g, '').toLowerCase(), order = ['key', 'birth', 'member_class', 'mem_no', 'mem_type', 'rep_name', 'code', 'name'], i, j;
    if (!t) return '';
    for (i = 0; i < order.length; i++) for (j = 0; j < MEMBER_HDR[order[i]].length; j++) if (t === MEMBER_HDR[order[i]][j].toLowerCase()) return order[i];
    return '';
  }
  //  생년 → YYMMDD. 날짜 칸(Date) · 8자리(19700101·1970-01-01·1971.3.9) · 6자리 · 숫자 칸에서 앞 0 이 빠진 5자리 이하. 못 읽으면 ''.
  function _memBirth(v) {
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; }, ok = function (m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= 31; };
    //  날짜 칸은 12시간을 더해 읽는다 — SheetJS 0.18.5 는 서울 시간대에서 날짜를 「전날 23:59:08」로 만든다(1899 기준일의 지방시). 그대로 읽으면 생년이 하루 앞당겨져 다른 사람 키가 된다(재검수 2026-12-08).
    if (v instanceof Date) { if (isNaN(v.getTime())) return ''; v = new Date(v.getTime() + 12 * 3600 * 1000); return p2(v.getFullYear() % 100) + p2(v.getMonth() + 1) + p2(v.getDate()); }
    if (typeof v === 'number') { if (!isFinite(v) || v < 0) return ''; v = String(Math.round(v)); if (v.length < 6) v = ('000000' + v).slice(-6); }
    var s = _half(String(v == null ? '' : v)).trim(), m = s.match(/^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/);
    if (m) return ok(+m[2], +m[3]) ? m[1].slice(2) + p2(+m[2]) + p2(+m[3]) : '';
    s = s.replace(/\D/g, '');
    if (s.length === 8) return ok(+s.slice(4, 6), +s.slice(6, 8)) ? s.slice(2) : '';
    if (s.length === 6) return ok(+s.slice(2, 4), +s.slice(4, 6)) ? s : '';
    return '';
  }
  function memberImportPlan(existing, aoa) {
    var out = { headerRow: -1, unknown: [], add: [], update: [], same: 0, errors: [] }, r, c, map = null;
    aoa = aoa || [];
    for (r = 0; r < Math.min(aoa.length, 10) && !map; r++) {
      var m = {}, row = aoa[r] || [];
      for (c = 0; c < row.length; c++) { var k = _memHdrKey(row[c]); if (k && m[k] == null) m[k] = c; }
      if (m.key != null || (m.name != null && m.birth != null)) { map = m; out.headerRow = r; for (c = 0; c < row.length; c++) if (String(row[c] == null ? '' : row[c]).trim() && !_memHdrKey(row[c])) out.unknown.push(String(row[c])); }
    }
    if (!map) return out;
    var byKey = {}; (existing || []).forEach(function (e) { if (e && e.member_key) byKey[e.member_key] = e; });
    var seen = {}, cell = function (row, k) { return map[k] == null ? '' : (row[map[k]] == null ? '' : row[map[k]]); }, txt = function (v) { return _half(String(v == null ? '' : v)).trim(); };
    for (r = out.headerRow + 1; r < aoa.length; r++) {
      var row2 = aoa[r] || [], line = r + 1, err = function (code, val) { out.errors.push({ line: line, code: code, val: val == null ? '' : String(val) }); };
      if (!row2.some(function (v) { return String(v == null ? '' : v).trim() !== ''; })) continue;
      var name = txt(cell(row2, 'name')).replace(/\s+/g, ''), birth = _memBirth(cell(row2, 'birth')), kraw = txt(cell(row2, 'key')).replace(/\s+/g, ''), km = kraw.match(/^(.*?)(\d{6})$/);
      if (km && km[1]) { if (!name) name = km[1]; if (!birth) birth = km[2]; }
      if (!name) { err('noName', kraw); continue; }
      if (!birth) { err('noBirth', name); continue; }
      var key = name + birth;
      if (seen[key]) { err('dupInFile', key); continue; } seen[key] = 1;
      var v = {}, t = txt(cell(row2, 'code')).replace(/\s+/g, '');
      if (t) { t = t.slice(0, 2).toUpperCase() + t.slice(2); if (!/^[A-Z]{2}[ぁ-ゖァ-ヶ]$/.test(t))   /* 영문 2 + 가나 1(히라가나·가타카나 — 실제 코드에 둘 다 있다) */ { err('badCode', t); continue; } v.code = t; }
      t = txt(cell(row2, 'member_class')).replace(/\s+/g, '');
      if (t) { t = t.replace(/(II|ⅱ|2)$/i, 'Ⅱ').replace(/^ewrc/i, 'EWRC'); if (MEMBER_CLASSES.indexOf(t) < 0) { err('badClass', t); continue; } v.member_class = t; }
      t = txt(cell(row2, 'mem_type')).replace(/\s+/g, '');
      if (t) { if (t !== '정회원' && t !== '지정회원') { err('badType', t); continue; } v.mem_type = t; }
      t = txt(cell(row2, 'mem_no')); if (t) v.mem_no = t;
      t = txt(cell(row2, 'rep_name')).replace(/\s+/g, ''); if (t) v.rep_name = t;
      var ex = byKey[key];
      if (ex) {
        var patch = {}, diff = {}, any = false, f;
        for (f in v) { if (String(ex[f] == null ? '' : ex[f]) !== String(v[f])) { patch[f] = v[f]; diff[f] = { from: ex[f] == null ? null : ex[f], to: v[f] }; any = true; } }
        if (any) out.update.push({ member_key: key, line: line, patch: patch, diff: diff }); else out.same++;
      } else {
        out.add.push({ member_key: key, name_kr: name, code: v.code || null, member_class: v.member_class || null, mem_no: v.mem_no || null, mem_type: v.mem_type || null, rep_name: v.rep_name || null, line: line });
      }
    }
    return out;
  }
  // ── 예약 비고의 식사 요청 뽑기(Min 2026-12-06 — 석식 화면이 「비고에 식사 요청이 있는 팀」을 후보로 보여 준다. 자동 등록 아님) ──
  //  비고 여러 칸을 요청 단위(줄바꿈 · ; · 띄어 쓴 /)로 나눠 식사 낱말이 든 것만 돌려준다. 같은 것은 한 번만.
  var MEAL_RE = /알레르기|알러지|アレルギ|allerg|채식|비건|베지|vegan|vegetarian|ベジ|할랄|halal|ハラル|글루텐|gluten|유당|견과|갑각류|특식|特食|特別食|못\s*먹|못\s*드|안\s*먹|안\s*드[심시세]|食べられ|食べれ|NG食|苦手/i;
  function mealHints(texts) {
    var out = [], seen = {};
    (texts || []).forEach(function (t) {
      //  요청을 나누는 것 = 줄바꿈 · 세미콜론 · 앞뒤를 띄운 슬래시(「온천 / 새우 알레르기 / 트윈」). 쉼표·가운뎃점·붙여 쓴 슬래시는 나열(「땅콩, 새우 알레르기」「갑각류/견과류」)이라 자르지 않는다
      //   — 자르면 낱말이 붙지 않은 식재료가 후보에서 빠진다(재검수 2026-12-08).
      String(t == null ? '' : t).split(/[\n\r;；]+|\s+[\/／]\s+/).forEach(function (pc) {
        var v = pc.replace(/\s+/g, ' ').trim();
        if (v && MEAL_RE.test(v) && !seen[v]) { seen[v] = 1; out.push(v); }
      });
    });
    return out;
  }
  // ── 메뉴 엑셀 일괄 등록(Min 2026-12-06 「몇천 개 상품을 모두 수기 등록하는 방식은 싫다」) ──
  //  내려받은 양식(= 지금 목록)을 엑셀에서 고쳐 다시 올린다. 코드가 같은 줄(대소문자 무시) = 변경 · 없는 코드·빈 코드 = 새 줄(빈 코드는 장소 prefix 로 이어서 채번).
  //  규칙: 머리글에 있는 열만 본다 · 기존 줄은 **적힌 칸만** 바꾼다(빈 칸 = 그대로) · 값이 같으면 보내지 않는다 · 지우지 않는다(판매 중지는 「활성」 칸).
  //  opts = { venues:[{key,prefix}], cats:[…], stations:[…], hasTax, venueAlias:{라벨→key}, catAlias:{라벨→값} } — 화면이 자기 목록을 넘긴다.
  var MENU_HDR = { code: ['코드', 'コード', 'code'], name_ja: ['일본어명', '日本語名', 'japanese', 'name_ja', '品名'], name_ko: ['한국어명', '韓国語名', 'korean', 'name_ko'], name_en: ['영어명', '英語名', 'english', 'name_en'],
    venue: ['장소', '場所', '売場', 'venue'], category: ['구분', '区分', 'category'], menu_group: ['대분류', '大分類', 'group', 'menu_group'], sub: ['소분류', '小分類', 'sub'],
    station: ['조리', '調理', 'station'], unit_price: ['단가', '単価', '가격', '価格', 'price', 'unit_price'], tax: ['세율', '税率', 'tax'], sort_order: ['정렬', '並び順', '並び', 'sort', 'sort_order'], barcode: ['바코드', 'バーコード', 'jan', 'barcode'], active: ['활성', '판매', '販売', 'active'] };
  function _menuHdrKey(v) {
    var t = _half(String(v == null ? '' : v)).replace(/\s+/g, '').toLowerCase(), k, i;
    if (!t) return '';
    for (k in MENU_HDR) for (i = 0; i < MENU_HDR[k].length; i++) { var a = MENU_HDR[k][i].toLowerCase(); if (t === a || t.indexOf(a) === 0) return k; }
    return '';
  }
  function menuImportPlan(items, aoa, opts) {
    opts = opts || {}; items = items || []; aoa = aoa || [];
    var out = { headerRow: -1, unknown: [], add: [], update: [], same: 0, errors: [] }, r, c, map = null;
    for (r = 0; r < Math.min(aoa.length, 10) && !map; r++) {
      var m = {}, row = aoa[r] || [];
      for (c = 0; c < row.length; c++) { var k = _menuHdrKey(row[c]); if (k && m[k] == null) m[k] = c; }
      if (m.name_ja != null) { map = m; out.headerRow = r; for (c = 0; c < row.length; c++) if (String(row[c] == null ? '' : row[c]).trim() && !_menuHdrKey(row[c])) out.unknown.push(String(row[c])); }
    }
    if (!map) return out;
    var venues = opts.venues || [], vKeys = venues.map(function (v) { return v.key; }), cats = opts.cats || [], stations = opts.stations || [];
    var byCode = {}; items.forEach(function (it) { if (it.code) byCode[String(it.code).toLowerCase()] = it; });
    var maxNo = {}; venues.forEach(function (v) { var mx = 0; items.forEach(function (it) { var mm = String(it.code || '').match(new RegExp('^' + v.prefix + '(\\d+)$')); if (mm) mx = Math.max(mx, parseInt(mm[1], 10)); }); maxNo[v.key] = mx; });
    //  코드가 빈 기존 품목(장소+일본어명 → 품목들) — 내려받은 파일에는 코드 칸이 빈 줄로 나오므로, 다시 올릴 때 새 품목으로 복제되지 않게 이름으로 찾는다(재검수 2026-12-08)
    var noCode = {}, ncKey = function (v2, n2) { return String(v2 || 'etc') + '|' + String(n2 || '').trim(); };
    items.forEach(function (it) { if (!String(it.code == null ? '' : it.code).trim()) { var k0 = ncKey(it.venue, it.name_ja); (noCode[k0] = noCode[k0] || []).push(it); } });
    var byBar = {}, seenBar = {}; items.forEach(function (it) { var b = invCodeNorm(it.barcode); if (b) byBar[b] = it; });
    var seen = {}, cell = function (row, k) { return map[k] == null ? '' : (row[map[k]] == null ? '' : row[map[k]]); }, txt = function (v) { return String(v).trim(); };
    var lower = function (o) { var q = {}, k2; for (k2 in (o || {})) q[String(k2).toLowerCase()] = o[k2]; return q; }, vAl = lower(opts.venueAlias), cAl = lower(opts.catAlias);
    for (r = out.headerRow + 1; r < aoa.length; r++) {
      var row2 = aoa[r] || [], line = r + 1, err = function (code, val) { out.errors.push({ line: line, code: code, val: val == null ? '' : String(val) }); };
      if (!row2.some(function (v) { return String(v == null ? '' : v).trim() !== ''; })) continue;
      var code = _half(txt(cell(row2, 'code'))), ex = code ? byCode[code.toLowerCase()] : null, v = {}, bad = false, t, n;
      if (code) { if (seen[code.toLowerCase()]) { err('dupCode', code); continue; } seen[code.toLowerCase()] = 1; }
      t = txt(cell(row2, 'name_ja')); if (t) v.name_ja = t; else if (!ex) { err('needJa', txt(cell(row2, 'name_ko')) || code); continue; }
      t = txt(cell(row2, 'name_ko')); if (t) v.name_ko = t;
      t = txt(cell(row2, 'name_en')); if (t && opts.hasEn) v.name_en = t;
      t = txt(cell(row2, 'venue')); if (t) { var vk = vKeys.indexOf(t) >= 0 ? t : vAl[t.toLowerCase()]; if (!vk) { err('badVenue', t); bad = true; } else v.venue = vk; }
      t = txt(cell(row2, 'category')); if (t) { var ck = cats.indexOf(t) >= 0 ? t : cAl[t.toLowerCase()]; if (!ck) { err('badCat', t); bad = true; } else v.category = ck; }
      t = txt(cell(row2, 'menu_group')); if (t) v.menu_group = t;
      t = txt(cell(row2, 'sub')); if (t) v.sub = t;
      t = txt(cell(row2, 'station')).toLowerCase(); if (t) { if (stations.indexOf(t) < 0) { err('badStation', t); bad = true; } else v.station = t; }
      ['unit_price', 'sort_order'].forEach(function (f) { var raw = cell(row2, f); if (txt(raw) === '') return; n = invNumText(raw); if (n == null) { err('badNum', raw); bad = true; } else v[f] = Math.round(Number(n)); });
      t = _half(txt(cell(row2, 'tax'))).replace(/%/g, '').toLowerCase();
      if (t && opts.hasTax !== false) {
        var tk = null;
        if (/^(taxable|exempt|outside):\d+$/.test(t)) tk = taxParse(t);
        else if (t === '10' || t === '8') tk = taxParse('taxable:' + t);
        else if (t === '0' || /비과세|非課税|exempt/.test(t)) tk = taxParse('exempt:0');
        else if (/불과세|対象外|不課税|outside/.test(t)) tk = taxParse('outside:0');
        if (!tk) { err('badTax', t); bad = true; } else { v.tax_rate = tk.rate; v.tax_class = tk.cls; }
      }
      t = _half(txt(cell(row2, 'active'))).toLowerCase();
      if (t) { if (/^(1|y|yes|o|○|true|판매|販売|on)$/.test(t)) v.active = true; else if (/^(0|n|no|x|×|false|중지|停止|off)$/.test(t)) v.active = false; else { err('badActive', t); bad = true; } }
      if (!code && !ex && v.name_ja) { var cand = noCode[ncKey(v.venue || opts.defVenue || 'etc', v.name_ja)] || [];
        if (cand.length > 1) { err('dupNoCode', v.name_ja); continue; }
        if (cand.length === 1) { if (seen['#' + cand[0].id]) { err('dupCode', v.name_ja); continue; } ex = cand[0]; seen['#' + ex.id] = 1; } }
      //  바코드: 빈 칸 = 그대로 · 파일 안 겹침·다른 품목이 쓰는 바코드는 오류(DB 유일 인덱스에 걸리기 전에 줄 번호로 알린다)
      t = invCodeNorm(cell(row2, 'barcode'));
      if (t) { if (seenBar[t] || (byBar[t] && byBar[t] !== ex)) { err('dupBarcode', t); bad = true; } else { v.barcode = t; } }
      if (bad) continue;
      if (v.barcode) seenBar[v.barcode] = 1;
      if (ex) {
        var patch = {}, diff = {}, f2, any = false;
        for (f2 in v) { var a2 = ex[f2] == null ? '' : ex[f2], b2 = v[f2]; if (String(a2) !== String(b2)) { patch[f2] = b2; diff[f2] = { from: ex[f2] == null ? null : ex[f2], to: b2 }; any = true; } }
        if (any) out.update.push({ id: ex.id, code: ex.code, line: line, patch: patch, diff: diff }); else out.same++;
      } else {
        var nv = { code: code || null, name_ja: v.name_ja, name_ko: v.name_ko || null, venue: v.venue || opts.defVenue || 'etc', category: v.category || '기타', unit_price: v.unit_price || 0, sort_order: v.sort_order || 0, active: v.active !== false };
        if (v.menu_group) nv.menu_group = v.menu_group; if (v.sub) nv.sub = v.sub; if (v.barcode) nv.barcode = v.barcode; if (v.name_en) nv.name_en = v.name_en;
        nv.station = v.station || ((nv.venue === 'front' || nv.venue === 'proshop' || nv.venue === 'golf') ? 'none' : (nv.category === '식음' ? 'kitchen' : 'none'));
        if (opts.hasTax !== false) { nv.tax_rate = v.tax_rate == null ? TAX_RATE : v.tax_rate; nv.tax_class = v.tax_class || 'taxable'; }
        if (!nv.code) { var pv = null; venues.forEach(function (x) { if (x.key === nv.venue) pv = x; }); var px = pv ? pv.prefix : 'X', nx;
          do { maxNo[nv.venue] = (maxNo[nv.venue] || 0) + 1; nx = px + maxNo[nv.venue]; } while (byCode[nx.toLowerCase()] || seen[nx.toLowerCase()]);
          nv.code = nx; seen[nx.toLowerCase()] = 1; }
        nv.line = line; out.add.push(nv);
      }
    }
    return out;
  }
  // ── 청구 품목 이름을 손님이 고른 언어로(Min 2026-12-23) ──
  //  청구 줄(charges.description)은 기록한 때의 글자 그대로 둔다 — 손님이 보는 화면에서만 바꿔 보인다(청구서·영수증·정산은 일본어 유지).
  //  menu = [{name_ja,name_ko,name_en}] — 일본어 이름이 **똑같을 때만** 바꾼다(직원이 직접 적은 내용을 엉뚱한 이름으로 바꾸지 않게). 옮긴 이름이 없으면 적힌 그대로.
  var CHARGE_WORDS = {
    '電動カート 事前申請': { ko: '전기카트 사전 신청', en: 'Electric cart, pre-booked' }, 'シングルチャージ': { ko: '싱글차지', en: 'Single room charge' },
    '昼食込みラウンド': { ko: '점심 포함 라운딩', en: 'Round incl. lunch' }, '9ホール追加': { ko: '9홀 추가', en: 'Extra 9 holes' }, '昼食': { ko: '점심', en: 'Lunch' } };
  function _chargeKey(s) { return _half(String(s == null ? '' : s)).replace(/（/g, '(').replace(/）/g, ')').replace(/\s+/g, ' ').trim(); }
  function chargeName(desc, lang, menu) {
    var raw = String(desc == null ? '' : desc).trim(), s = raw, tail = '', m, i;
    if (!raw) return '';
    if ((m = s.match(/\s*\(1\/\d+\)$/))) { tail = ' ' + m[0].trim(); s = s.slice(0, m.index); }
    if ((m = s.match(/（変更差額）$/))) { tail = ({ ko: ' (변경 차액)', en: ' (adjustment)' }[lang] || '（変更差額）') + tail; s = s.slice(0, m.index); }
    if ((m = s.match(/\s*×\s*[0-9.]+$/))) { tail = ' ' + m[0].trim() + tail; s = s.slice(0, m.index); }
    s = s.trim();
    var ja = lang !== 'ko' && lang !== 'en';
    var item = function (t) {
      var k = _chargeKey(t), w = CHARGE_WORDS[k];
      if (ja) return t;
      if (w) return w[lang];
      for (i = 0; i < (menu || []).length; i++) if (menu[i] && menu[i].name_ja && _chargeKey(menu[i].name_ja) === k) return String((lang === 'ko' ? menu[i].name_ko : menu[i].name_en) || '').trim() || t;
      return t;
    };
    var nights = function (n) { return ja ? n + '泊' : lang === 'en' ? n + (Number(n) === 1 ? ' night' : ' nights') : n + '박'; };
    //  석식 추가 주문(dinner_addon) — 「夕食（別注）품목（MM/DD）」. 앞 괄호가 빠진 채 기록된 줄도 읽는다
    if ((m = s.match(/^夕食（?(アップグレード|別注)）([\s\S]*)（(\d\d\/\d\d)）$/))) {
      var up = m[1] === 'アップグレード';
      return (ja ? '夕食（' + m[1] + '）' + m[2] + '（' + m[3] + '）' : (lang === 'en' ? (up ? 'Dinner upgrade: ' : 'Dinner add-on: ') : (up ? '석식 업그레이드: ' : '석식 추가: ')) + item(m[2]) + ' (' + m[3] + ')') + tail;
    }
    if ((m = s.match(/^電動カート 事前申請（(\d\d\/\d\d)）$/))) return (ja ? s : item('電動カート 事前申請') + ' (' + m[1] + ')') + tail;
    if ((m = s.match(/^9ホール追加\s+(\d{4}-\d\d-\d\d)$/))) return item('9ホール追加') + ' ' + m[1] + tail;
    //  방 추가 요금 — 한국어로 기록된다(room.html): 「싱글차지 이름 (숙소 방, N박)」·「별채 온천 사전신청비 (방, N박)」
    if ((m = s.match(/^싱글차지\s*([\s\S]*?)\s*\(([\s\S]+), (\d+)박\)$/))) {
      if (lang === 'ko') return raw;
      var pl = m[2], fac = Object.keys(ACCOM_LABEL).filter(function (f) { return pl === f || pl.indexOf(f + ' ') === 0; }).sort(function (a, b) { return b.length - a.length; })[0];
      if (fac) pl = accomLabel(fac, lang) + pl.slice(fac.length);
      return (ja ? 'シングルチャージ' : CHARGE_WORDS['シングルチャージ'].en) + (m[1] ? ' ' + m[1] : '') + (ja ? '（' + pl + '・' + nights(m[3]) + '）' : ' (' + pl + ', ' + nights(m[3]) + ')') + tail;
    }
    if ((m = s.match(/^별채 온천 사전신청비 \(([\s\S]+), (\d+)박\)$/))) {
      if (lang === 'ko') return raw;
      return (ja ? '別棟温泉 事前申請費（' + m[1] + '・' + nights(m[2]) + '）' : 'Private onsen, pre-booked (' + m[1] + ', ' + nights(m[2]) + ')') + tail;
    }
    if (ja) return raw;
    return item(s) + tail;
  }
  //  한 줄의 税込 금액 — 청구 행(amount+tax+service_charge) / 장바구니 줄(unit_price×qty) / 직접 gross
  function lineGross(l) {
    if (!l) return 0;
    if (l.gross != null) return Number(l.gross) || 0;
    if (l.amount != null || l.tax != null) return (Number(l.amount) || 0) + (Number(l.tax) || 0) + (Number(l.service_charge) || 0);
    return Math.round((Number(l.unit_price) || 0) * (Number(l.qty == null ? 1 : l.qty) || 0));
  }
  function taxBucketOrder(a, b) {
    var o = { taxable: 0, exempt: 1, outside: 2 };
    return (o[a.cls] - o[b.cls]) || (b.rate - a.rate);
  }
  //  청구서 단위 세율별 집계 — lines: 청구 행 또는 장바구니 줄(tax_rate·tax_class 없으면 10%·과세). voided 행은 뺀다.
  //  반환 { buckets:[{key,cls,rate,n,gross,tax,net}], gross, tax, net, n, has8, mixed }
  function taxByRate(lines, mode) {
    var map = {};
    (lines || []).forEach(function (l) {
      if (!l || l.voided) return;
      var t = taxParse(taxKey(l.tax_rate, l.tax_class));
      var b = map[t.key] || (map[t.key] = { key: t.key, cls: t.cls, rate: t.rate, n: 0, gross: 0, tax: 0, net: 0 });
      b.gross += lineGross(l); b.n += 1;
    });
    var buckets = Object.keys(map).map(function (k) { return map[k]; }).sort(taxBucketOrder);
    var out = { buckets: buckets, gross: 0, tax: 0, net: 0, n: 0, has8: false, mixed: buckets.length > 1 };
    buckets.forEach(function (b) {
      b.tax = taxIncluded(b.gross, b.rate, mode); b.net = b.gross - b.tax;
      out.gross += b.gross; out.tax += b.tax; out.net += b.net; out.n += b.n;
      if (b.cls === 'taxable' && b.rate === 8) out.has8 = true;
    });
    return out;
  }
  function taxLabel(x, lang) {
    var k = (typeof x === 'string') ? taxParse(x).key : (x && x.key) || taxKey(x && x.rate, x && x.cls);
    var L = TAX_LABELS[lang] || TAX_LABELS.ja;
    return L[k] || k;
  }

  function nextStartCourse(prev, courses) {
    var cs = courses || GOLF_COURSES; var i = cs.indexOf(String(prev || ''));
    if (i < 0) return null; return cs[(i + 1) % cs.length];
  }
  //  teams: [{ seq, pax, dayIdx }]  (dayIdx = 그 팀의 체류 중 그날이 몇 번째 라운딩일인지, 0부터)
  //  opts : { courses, slots, cap }
  //  반환 : [{ seq, course, tee, slot, pax }]  — 조 단위(팀 하나가 여러 조가 될 수 있다)
  function buildRounding(teams, opts) {
    opts = opts || {};
    var courses = opts.courses || GOLF_COURSES;
    var slots = opts.slots || teeSlots();
    var cap = opts.cap || 4;
    var used = {}, tail = {};                       // course → 앞에서 채울 index / 뒤에서 채울 index
    courses.forEach(function (c) { used[c] = 0; tail[c] = slots.length - 1; });
    function free(c, late) { return late ? (tail[c] >= used[c]) : (used[c] <= tail[c]); }
    function take(c, late) { return late ? tail[c]-- : used[c]++; }
    //  ⚠ 쿠주힐즈 숙박 팀은 **늦은 티오프**로(Min 2026-08).
    //    라운딩이 16:30~17:00에 끝나야 샤워 → 18시 식사 → 송영이 한 번에 이어진다.
    //    슬롯은 이른 것부터 채우므로, late 팀을 뒤로 돌리면 자연히 늦은 조를 받는다.
    var ordered = (teams || []).filter(function (t) { return !t.late; })
      .concat((teams || []).filter(function (t) { return !!t.late; }));
    var out = [];
    ordered.forEach(function (t, ti) {
      var parts = splitTeam(t.pax, cap);
      var start = ((+t.dayIdx || 0) + ti) % courses.length;   // 로테이션 시작 코스
      parts.forEach(function (n, gi) {
        // 시작 코스부터 빈 슬롯이 있는 코스를 찾는다(한 코스가 차면 다음 코스로)
        var picked = null;
        for (var k = 0; k < courses.length; k++) {
          var c = courses[(start + gi + k) % courses.length];
          if (free(c, t.late)) { picked = c; break; }
        }
        if (!picked) { out.push({ seq: t.seq, course: null, tee: null, slot: null, pax: n }); return; }
        var idx = take(picked, t.late);
        out.push({ seq: t.seq, course: picked, tee: slots[idx], slot: idx + 1, pax: n });
      });
    });
    return out;
  }

  // ── 카트 배정 규칙 (카트 관리표) ────────────────────────────────────────────
  //  · 전기(전동)카트 = 유료 사전신청. 현지전달비고(remark_local)에 신청 표기가 있는 팀만.
  //    → 그 팀의 라운딩 일수(golfRows) 전부에 자동 분배.
  //  · 그 외 팀 = 가솔린. 2인 예약팀은 2인승, 3인 이상은 4인승.
  //  카트 1대 정원 = 4명(2인승은 2명).
  //  ⚠ 「전기카드」는 카트→카드 오타다(메리트 비고 실측). 이 도메인에서 달리 해석될 수 없어
  //    **확정(sure)으로 인정**한다(Min 승인 2026-08). 「전기」 한 단어만 온 경우는 여전히
  //    'maybe' → 화면의 「재확인 필요」로 빠진다.
  //  「E카트」의 E 는 낱말 첫머리일 때만 — 「lotte 카드 결제」「THE 카드」처럼 영문 낱말 끝의 E 는 전기카트가 아니다.
  var CART_WORD = '전기\\s*카[트드]|전동\\s*카[트드]|電動\\s*カ[ーー]?ト|EV\\s*카[트드]|EV\\s*カ[ーー]?ト|(?:^|[^A-Za-z])E\\s*카[트드]';
  var CART_ELECTRIC = new RegExp(CART_WORD, 'i');
  //  ── 부정·미확정 문구 ── 전기카트에 「취소·불필요·신청 안 함·대기 …」가 붙으면 확정이 아니다(자동 저장·청구하지 않고 사람이 본다).
  //  틀렸을 때의 손해가 다르다: 취소된 카트를 확정으로 읽으면 청구가 나가고, 신청을 재확인으로 읽으면 사람이 한 번 더 본다 — 애매하면 재확인 쪽.
  //  다만 **다른 항목**(석식·싱글룸·송영 …)의 취소·대기까지 잡으면 평범한 신청이 날마다 손입력이 된다. 그래서 「그 카트의 것」을 이렇게 가른다:
  //   ① 절 = 줄바꿈·쉼표·슬래시(날짜 제외)·세미콜론·탭·글머리표·번호 목록·「 - 」·「+ & | *」에서 끊는다. 숫자 사이의 쉼표·가운뎃점·마침표는 끊지 않는다(「1,2일차」).
  //   ② 같은 절 안(낱말 뒤): **센 낱말**(취소·캔슬·불필요·신청 안 함·대신 가솔린 …)은 절 끝까지 본다 — 사유가 길어도 취소는 취소(「…고객 요청으로 취소」).
  //      **여린 낱말**(대기·없음·불가·미정·제외·문의 …)은 낱말과의 사이에 신청·수량·날짜·재고 말만 있을 때만(「전기카트 2대 대기」 ○ / 「변경 없음」「페어웨이 진입 불가」 ×).
  //      절 안에 다른 항목 이름(석식·싱글·송영·티타임 …)이 나오면 거기서부터는 그 항목 얘기다(「전기카트 2대 석식 취소」).
  //   ③ 괄호: 안에 센 낱말이 있으면 그 카트의 것(「(전체 취소)」「(고객 사정 취소)」) — 앞에 다른 항목 이름이나 단서(「우천 시」)가 있을 때만 건너뛴다. 여린 낱말은 ②와 같다.
  //   ④ 끊긴 자리 **바로 뒤 조각**: 제 주어·목적어가 없는 부정은 앞 항목에 붙는다 — 앞이 신청·수량·날짜 말뿐이고(「1대 취소」「신청 안 함」) 뒤가 비었거나 요청·종결 말일 때
  //      (「취소 부탁드립니다」「취소해 주시면 감사하겠습니다」). 「취소 2명」「대기: 싱글룸」「취소분 나오면 …」처럼 제 목적어가 있으면 다른 얘기다.
  //   ⑤ 낱말 앞: 「취소: 전기카트」「취소 요청: …」「(취소) …」, 취소 머리줄(「■취소」) 아래에 적힌 줄. 앞에 다른 낱말이 있으면(「석식 취소 - 전기카트」) 아니다.
  //   ⑥ 단서·이중 부정(「취소 시 연락」「대기 없이 확정」「취소 불가」「안되면 가솔린」)과 취소 규정·수수료 얘기는 부정이 아니다 — 그 낱말만 건너뛰고 뒤를 계속 본다.
  //   ⑦ 대수가 둘 이상 적혔거나(「2대→1대」「1대 추가 (총 3대)」) 0대면 사람이 본다.
  //  칸이 여럿이면(현지비고·비고) **칸마다 따로** 판정한다 — 다른 칸의 「없음」「미정」이 이 칸의 카트에 붙지 않게.
  var _CART_REQ = '사전\\s*신청|신청|사용|이용|예약|요청|대여|필요|희망|申請|申込み?|申し込み|利用|使用|予約|希望';
  var _CART_CXLW = '취소|캔슬|켄슬|캔설|cancel(?:l?ed)?|\\bCXL\\b|\\bCNX\\b|キャンセル|取消|取り消し';
  var _CART_STRONG = 'キャンセル待ち|취소\\s*대기|' + _CART_CXLW +
    '|(?:' + _CART_REQ + ')\\s*(?:은|는|을|를|이|가|도|は|を|も)?\\s*(?:하지\\s*않|치\\s*않|안\\s*(?:함|합|해|하|할|했)|없[음이습다어]|[xX×✕✖](?![\\dA-Za-z])|しません|しない|せず|なし|無し)' +
    '|(?:하지|치|타지|쓰지|원하지|원치)\\s*않' +
    '|안\\s*(?:함|합|해|하|할|했|씀|쓰|써|쓴|씁|탐|타요|타심|타십|탑니다|탄다)' +
    '|불필요|필요\\s*없|미신청|미사용|미이용|철회|삭제|포기|뺐|빼\\s*(?:주|고|달|줘)|아님|아닙니다' +
    '|不要|使いません|使わない|要りません|いりません|要らない|いらない|中止|辞退|見送り|not\\s+needed|no\\s+need';
  var _CART_WEAK = '없[음이습다어]|불가|대기|보류|미정|미확정|제외|마감|매진|품절|소진|안\\s*[되됨돼]|なし|無し|不可|保留|待ち|待機|ウェイティング|웨이팅|未定|未確定|除く|除外' +
    '|문의|가능\\s*여부|여부\\s*확인|가능한지|가능할지|될지|되는지|추후|검토|고민|検討|確認中';
  var _CART_NEG_G = new RegExp('(' + _CART_STRONG + ')|(' + _CART_WEAK + ')', 'ig');
  //  부정 낱말 뒤가 이러면 단서·이중 부정이다(그 낱말과 함께 건너뛴다)
  var _CART_COND_POST = /^\s*(?:능\s*)?(?:시(?:에는?|엔|는)?(?![가-힣])|時|の場合|した場合|되면|하면|이면|라면|으면|면(?![가-힣])|할\s*경우|일\s*경우|한\s*경우|의\s*경우|가능(?!\s*(?:할까|한가|한지|하나요|할지|할런지|여부|\?|？))|可能(?!か)|可(?![否能])|불가(?!능)|不可|없이|없음|없습니다|아님|아닙니다|풀림|해제|(?:→|->|=>)\s*(?:확정|OK|완료|確定|完了))/i;
  //  부정 낱말 뒤가 이러면 취소 규정·수수료 얘기다(뒤따르는 「없음·발생·안내」까지 건너뛴다)
  var _CART_FEE_POST = /^\s*(?:규정|수수료|위약금|차지|챠지|료(?![가-힣])|料|規定|ポリシー|policy|charge|fee)(?:\s*(?:은|는|이|가|도|は|が|も)?\s*(?:없[음이습다어]|있음|있습니다|발생[가-힣]*|안내|확인|부과[가-힣]*|なし|無し|あり))?/i;
  //  부정 낱말 **앞**이 이러면 단서다(「우천 시 취소」「비 오면 취소」)
  var _CART_COND_PRE = /(?:[가-힣)]\s*시(?:에는?|엔|는)?|時|(?:하|되|오|이|으|라|가|나|보|주|시)면|경우(?:에는?|엔)?|の場合|なら|たら)\s*$/;
  var _CART_NEUTRAL_PRE = /(?:변경|변동|문제|이상|사항|変更|問題|異常|事項)\s*(?:은|는|이|가|도|は|が|も)?\s*$/;                     // 「변경 없음」「특이사항·문의사항 없음」
  var _CART_PAXQ = /\d{1,2}\s?(?:명|인|팀|분|名|人)/;                                                                        // 인원 수 — 「1명 취소」는 사람 얘기다
  var _CART_KEEP_PRE = /(?:환불|변경|교환|양도|연기|返金|変更|払戻)\s*$/;
  //  다른 항목 이름 — 절·괄호 안에서 이것이 나오면 그 뒤의 부정은 그 항목의 것이다
  var _CART_ITEM = /싱글|트윈|투윈|더블|트리플|객실|조식|중식|석식|식사|특식|도시락|캐디|송영|차량|픽업|샌딩|버스|택시|온천|항공|좌석|수하물|호텔|숙박|쿠폰|환불|결제|지불|입금|현금|요금|비용|체크인|체크아웃|티타임|티업|라운딩|골프|シングル|ツイン|ダブル|トリプル|部屋|客室|朝食|昼食|夕食|食事|キャディ|送迎|温泉|航空|ホテル|宿泊|料金|支払|決済|ゴルフ|ラウンド/;
  //  부정 앞에 와도 되는 말(신청·수량·날짜·재고) — 이것뿐이면 그 부정은 카트 얘기다. 한 번에 지워 보고 남는 글자가 없는지 본다(되돌아가기 없는 치환).
  var _CART_OKTOK_G = /[\s\d\/.\-–~:：,·()（）\[\]【】]|사전\s*신청|신청|예약|요청|희망|사용|이용|대여|필요|예정|사전|현재|아직|일단|우선|전체|전부|모두|전원|하지|재고|수량|부족|일차|일째|박째|첫째\s*날|둘째\s*날|셋째\s*날|넷째\s*날|첫\s*날|마지막\s*날|마지막|입국일?|귀국일?|도착일?|출발일?|당일|익일|전일|[월화수목금토일]요일|오전|오후|으로|부터|까지|에는|에서|대|개|台|명|인|名|팀|건|회|만|은|는|이|가|을|를|도|의|에|로|일|날|申請|申込み?|申し込み|利用|使用|予約|希望|初日|最終日|到着日|出発日|当日|日目|日|のみ|は|を|も|が|の|に|まで|から|全て|全部|すべて|在庫/g;
  function _cartOnlyReq(s) { return String(s).replace(_CART_OKTOK_G, '') === ''; }
  var _CART_LEAD = /^[\s■□●○◆◇※▶▷•·ㆍ・★☆◎▪\-–—→:：(\[（【<=>*]+/;
  var _CART_HEAD_TAIL = new RegExp('(?:' + _CART_CXLW + ')\\s*(?:요청|건|사항|항목|내역|목록|리스트|됨|분|된|한|하신|済み?)?\\s*[:：)\\]）】>→\\-–—]*\\s*$', 'i');
  //  낱말 앞의 글이 취소 낱말(+요청·건·사항 …)로 끝나는가 — 그 앞에 다른 항목·인원 수가 있으면(「석식 취소 - 전기카트」「1명 취소 / …」) 아니다
  function _cartHeadNeg(h) {
    var m = _CART_HEAD_TAIL.exec(h); if (!m) return false;
    var pre = h.slice(0, m.index);
    return pre.length <= 12 && !_CART_ITEM.test(pre) && !_CART_PAXQ.test(pre);
  }
  var _CART_X = /(?:^|[\s:：(（]|카[트드]|ト|신청|사용|이용|\d\s*[대台개])\s*[xX×✕✖](?!\s*(?:[\dA-Za-z]|전\s*일|양일|매일|全日|毎日))/;
  var _CART_SWAP = /(?:가솔린|일반\s*카트|乗用|ガソリン)[^\n]{0,8}?(?:변경|変更|교체)/;
  var _CART_SEPC = /[\n\t;；。／|｜+＋&＆*＊■□●○◆◇※▶▷•★☆◎▪]/;
  function _cartNorm(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  }
  //  i 자리에서 시작하는 「끊는 자리」의 길이(없으면 0)
  function _cartSepLen(t, i) {
    var c = t.charAt(i), p = t.charAt(i - 1), n = t.charAt(i + 1), code = t.charCodeAt(i);
    if (_CART_SEPC.test(c)) return 1;
    if (code >= 0x2460 && code <= 0x2473) return 1;                                              // ①~⑳
    if (c === ',' || c === '，' || c === '、' || c === '·' || c === 'ㆍ' || c === '・') return (/\d/.test(p) && /\d/.test(n)) ? 0 : 1;   // 「1,2일차」
    if (c === '/') return (/\d/.test(p) && /\d/.test(n)) ? 0 : 1;                                // 날짜의 슬래시
    if (c === '.') return (!(/\d/.test(p) && /\d/.test(n)) && (n === '' || /\s/.test(n))) ? 1 : 0;
    if ((c === '-' || c === '–' || c === '—') && /\s/.test(p) && /\s/.test(n)) return 1;          // 앞뒤가 빈칸인 줄표
    if (c >= '0' && c <= '9' && (i === 0 || /\s/.test(p))) {                                     // 번호 목록 「2) 」
      var j = i; while (j - i < 2 && /\d/.test(t.charAt(j))) j++;
      if (t.charAt(j) === ')' && (j + 1 >= t.length || /\s/.test(t.charAt(j + 1)))) return j - i + 1;
    }
    return 0;
  }
  function _cartOpen(c) { return c === '(' || c === '（' || c === '[' || c === '【'; }
  function _cartClose(c) { return c === ')' || c === '）' || c === ']' || c === '】'; }
  //  from 부터 한 절을 모은다 — 괄호 안은 따로(parens), 본문(main)에는 빈칸으로. at = 멈춘 자리, len = 그 자리의 끊는 글자 길이(0 = 글의 끝·바깥 괄호의 끝·길이 한도)
  function _cartCollect(t, from, cap) {
    var main = '', parens = [], i = from, c, L, close, k;
    for (; i < t.length && main.length < cap; i++) {
      c = t.charAt(i);
      if (_cartOpen(c)) {
        for (close = i + 1; close < t.length && close - i <= 60; close++) { k = t.charAt(close); if (_cartClose(k) || k === '\n') break; }
        parens.push(t.slice(i + 1, close));
        i = _cartClose(t.charAt(close)) ? close : close - 1; main += ' '; continue;
      }
      if (_cartClose(c)) break;                                                                  // 그 카트가 괄호 안에 적혀 있다 — 괄호가 닫히면 끝
      L = _cartSepLen(t, i);
      if (L) return { main: main, parens: parens, at: i, len: L };
      main += c;
    }
    return { main: main, parens: parens, at: i, len: 0 };
  }
  //  s 에서 「걸리는 부정 낱말」을 차례로 찾는다 — 단서·수수료·환불불가·「1대기준」은 건너뛴다. cb(낱말 정보) 가 true 를 돌려주면 거기서 끝(true).
  function _cartEachNeg(s, cb) {
    var m, w, pre, post, cm, fm;
    _CART_NEG_G.lastIndex = 0;
    while ((m = _CART_NEG_G.exec(s))) {
      w = m[0]; pre = s.slice(0, m.index); post = s.slice(m.index + w.length);
      if ((fm = _CART_FEE_POST.exec(post))) { _CART_NEG_G.lastIndex = m.index + w.length + fm[0].length; continue; }   // 「취소 수수료 없음」
      if ((cm = _CART_COND_POST.exec(post))) { _CART_NEG_G.lastIndex = m.index + w.length + cm[0].length; continue; }   // 「취소 시 연락」「대기 없이」「취소 불가」
      if (_CART_COND_PRE.test(pre)) continue;                                                    // 「우천 시 취소」
      if ((w === '불가' || w === '不可') && _CART_KEEP_PRE.test(pre)) continue;                   // 「환불불가」「변경 불가」
      if (w === '대기' && /\d$/.test(pre)) continue;                                           // 「1대기준」의 대+기
      if (!m[1] && /^없|^なし|^無し/.test(w) && _CART_NEUTRAL_PRE.test(pre)) continue;            // 「변경 없음」「問題なし」
      if (w === '문의' && /^\s?사항/.test(post)) continue;                                        // 「문의사항 없음」
      if (m[1] && /^안/.test(w) && /[가-힣]$/.test(pre) && !/(?:신청|사용|이용|예약|요청|대여|필요|희망|카[트드]|[은는도이가을를])$/.test(pre)) continue;   // 「편안하게」의 안+하
      if (cb({ strong: !!m[1], word: w, idx: m.index, end: m.index + w.length, pre: pre, post: post })) return true;
    }
    return false;
  }
  //  낱말 뒤 같은 절(다른 항목 이름 앞까지)
  function _cartNegTail(tail) {
    var im = _CART_ITEM.exec(tail), s = im ? tail.slice(0, im.index) : tail, sw;
    if (/^\s*(?:에서|은|는|이|가)?\s*(?:대신|말고|아니고)/.test(s)) return true;                   // 「전기카트 대신 가솔린」
    if ((sw = _CART_SWAP.exec(s)) && !_CART_COND_PRE.test(s.slice(0, sw.index)) && !/(?:시|時|면|경우|場合)\s/.test(s.slice(0, sw.index))) return true;   // 「일반카트로 변경」
    if (_cartEachNeg(s, function (n) { return n.strong || _cartOnlyReq(n.pre); })) return true;
    return _CART_X.test(s);
  }
  //  괄호 안 — 쉼표 등으로 나눈 조각마다
  function _cartNegParen(inner) {
    if (/^\s*[xX×✕✖]\s*$/.test(inner)) return true;
    var parts = String(inner).split(/[,，、;；\/／]/), k, hit = false;
    for (k = 0; k < parts.length && !hit; k++) {
      hit = _cartEachNeg(parts[k], function (n) {
        if (_CART_ITEM.test(n.pre)) return false;                                                // 「(석식 1회 취소)」「(싱글룸 대기)」
        return n.strong || _cartOnlyReq(n.pre);
      });
    }
    return hit;
  }
  //  부정 낱말 뒤가 비었거나 요청·종결 말뿐인가(제 목적어가 없다)
  function _cartEndingOnly(post) {
    if (/^(?:분|건)?[\s:：]*\d{1,2}\s?(?:대|台)(?!\s?(?:기|당))/.test(post)) return true;       // 「취소: 1대」「취소분 1대」 — 대수가 붙은 취소는 카트 얘기다
    if (/^(?:자|분|팀|건|수|료|율|표|석|인원|待ち)/.test(post)) return false;                      // 취소자·취소분·취소팀·대기석 = 제 낱말
    if (_CART_ITEM.test(post)) return false;
    var p = post.replace(/^[가-힣]{0,8}/, '');                                                   // 같은 낱말의 꼬리(취소**해**·안 합**니다**)
    return /^[\s)\]）】>.!~。*]*(?:(?:で|を|に)?\s*(?:요청|부탁|바랍|바람|드립|드려|합니다|해\s*주|주세요|주시|처리|완료|예정|입니다|요망|희망|원함|원합|중|お願い|です|でした|します|しました|済み?)[가-힣ぁ-んァ-ヶー一-龥\s.!~。*]*)?$/.test(p);
  }
  //  끊긴 자리 바로 뒤 조각 — 앞이 신청·수량·날짜 말뿐이고 뒤에 제 목적어가 없는 부정
  function _cartNegFrag(s, bare) {
    s = String(s).replace(_CART_LEAD, '');
    return _cartEachNeg(s, function (n) {
      if (!_cartEndingOnly(n.post)) return false;
      if (_cartOnlyReq(n.pre)) return bare || !(/^(?:없|なし|無し)/.test(n.word) && !n.pre.replace(/\s/g, ''));   // 조각이 「없음」뿐이면 다른 항목·다른 물음의 답이다(낱말만 적힌 머리 뒤라면 그 카트의 답)
      return n.strong && !_CART_ITEM.test(n.pre) && !_CART_PAXQ.test(n.pre);                              // 「고객 요청으로 취소」 — 사유가 앞에 붙은 취소(다른 항목·인원 수가 앞에 있으면 아니다)
    });
  }
  //  그 절의 대수들(서로 다른 값) — 「N대당」「N대기준」은 대수가 아니다. 다른 항목이 적힌 괄호의 수는 세지 않는다.
  function _cartQtys(head, tail, parens) {
    var out = [], m, re, im = _CART_ITEM.exec(tail), s = im ? tail.slice(0, im.index) : tail;
    function add(n) { n = Number(n); if (out.indexOf(n) < 0) out.push(n); }
    function scan(x) { re = /(\d{1,2})\s*(?:대(?!\s*(?:기|당))|台|개(?![월동소인]))/g; while ((m = re.exec(x))) add(m[1]); }
    if ((m = /(\d{1,2})\s*(?:대|台)\s*(?:의|은|는|を|の)?\s*$/.exec(head))) add(m[1]);             // 「2대 전기카트」
    scan(s);
    parens.forEach(function (p) { if (!_CART_ITEM.test(p)) scan(p); });
    return out;
  }
  //  글 안의 전기카트 낱말마다 살핀다 → { neg: 그 카트의 부정·미확정이 있다, qty: 처음 읽힌 대수(없으면 null) }
  function _cartScan(text) {
    var t = _cartNorm(text), re = new RegExp(CART_WORD, 'ig'), m, neg = false, qty = null;
    while ((m = re.exec(t))) {
      var ks = m.index, ke = ks + m[0].length;
      var T = _cartCollect(t, ke, 80);
      //  낱말 앞(같은 줄, 마지막 끊는 자리 뒤)
      var ls = t.lastIndexOf('\n', ks - 1) + 1, ls0 = ls; if (ks - ls > 60) ls = ks - 60;
      var q = ls, hs = ls, sepAt = -1, L;
      while (q < ks) { L = _cartSepLen(t, q); if (L) { sepAt = q; q += L; hs = q; } else q++; }
      var head = t.slice(hs, ks), qs = _cartQtys(head, T.main, T.parens);
      if (qs.length > 1 || qs[0] === 0) neg = true;                                               // 「2대→1대」「0대」
      else if (qs.length === 1 && qty == null && qs[0] <= 20) qty = qs[0];
      if (neg) continue;
      if (_cartNegTail(T.main) || T.parens.some(_cartNegParen)) { neg = true; continue; }
      //  끊긴 자리 바로 뒤 조각(글머리표·빈칸은 건너뛰되 줄은 한 번만 넘는다)
      if (T.len) {
        var j = T.at + T.len, nl = t.charAt(T.at) === '\n' ? 1 : 0, c2;
        for (; j < t.length; j++) { c2 = t.charAt(j); if (c2 === '\n') { if (nl) break; nl = 1; continue; } if (!/[\s■□●○◆◇※▶▷•·ㆍ・★☆◎▪\-–—→:：=>*]/.test(c2)) break; }
        if (j < t.length && t.charAt(j) !== '\n') {
          var F = _cartCollect(t, j, 80), bare = !T.parens.length && !T.main.replace(/[\s:：\-–—=>→]/g, '') && !head.replace(_CART_LEAD, '');   // 낱말만 적힌 머리(「전기카트 / 없음」)
          if (F.main.replace(_CART_LEAD, '') ? _cartNegFrag(F.main, bare) : (F.parens.length ? _cartNegFrag(F.parens[0], bare) : false)) { neg = true; continue; }
        }
      }
      //  낱말 앞: 「취소: 전기카트」 · 같은 줄 앞 조각이 취소 머리말(「취소됨 - 전기카트」) · 윗줄이 취소 머리줄(「■취소」)
      var h = head.replace(_CART_LEAD, '');
      if (h) { if (_cartHeadNeg(h)) neg = true; continue; }
      if (sepAt > ls) { if (_cartHeadNeg(t.slice(ls, sepAt).replace(_CART_LEAD, '').trim())) neg = true; continue; }
      if (ls === ls0 && !t.slice(ls0, ks).replace(_CART_LEAD, '')) {
        var e = ls0 - 1, k, line;
        for (k = 0; k < 4 && e > 0; k++) {
          var b = t.lastIndexOf('\n', e - 1) + 1; line = t.slice(b, e).trim();
          if (!line || line.length > 60) break;
          if (_cartHeadNeg(line.replace(_CART_LEAD, ''))) { neg = true; break; }
          if (/^[■□●◆◇※▶★☆◎]/.test(line)) break;                                                // 다른 머리줄
          e = b - 1;
        }
      }
    }
    return { neg: neg, qty: neg ? null : qty };
  }
  function _cartFields(remark) {
    return (Array.isArray(remark) ? remark : [remark]).map(function (v) { return String(v == null ? '' : v); });
  }
  //  비고 표기 판정 3단계(Min 2026-08) — 메리트투어가 현지전달비고에 적어 보내는 문구가
  //  「전기카트 신청」처럼 명확할 때도 있고 「전기」 한 단어만 올 때도 있다.
  //   'sure'  = 전기/전동/EV + 카트 → 그대로 집계(단 그 카트에 「취소·불필요·신청 안 함·대기」 같은 부정·미확정 문구가 붙으면 'maybe')
  //   'maybe' = 전기·電気·EV 는 있는데 '카트'가 없다, 또는 부정 문구가 붙었다 → **재확인 필요**(집계에서 뺀다)
  //   'none'  = 언급 없음
  //  remark 는 글 하나 또는 **칸의 배열**([현지비고, 비고]) — 배열이면 칸마다 따로 판정해 합친다.
  var CART_ELEC_HINT = /전기|전동|電動|電気|\bEV\b/i;
  function cartRemarkKind(remark) {
    var fs = _cartFields(remark), sure = false, hint = false, i, t;
    for (i = 0; i < fs.length; i++) {
      t = fs[i];
      if (!t.trim()) continue;
      if (CART_ELECTRIC.test(t)) { if (_cartScan(t).neg) return 'maybe'; sure = true; }          // 한 칸이라도 그 카트의 부정이면 사람이 본다
      else if (CART_ELEC_HINT.test(t)) hint = true;
    }
    return sure ? 'sure' : (hint ? 'maybe' : 'none');
  }
  function wantsElectricCart(remark) { return cartRemarkKind(remark) === 'sure'; }
  //  pax → {code, qty}. electric=true 면 전기카트, 아니면 가솔린(2인승/4인승).
  //  code 는 cart_types.code 와 동일: 'electric' | 'gas2' | 'gas4'
  //  비고에 적힌 **신청 대수**를 읽는다(있으면 4명당 1대 추정보다 우선).
  //   실측 문구: 「■전기카드 1개 신청 / 2인용으로 사용예정」 · 「전기카트 2대 신청」
  //   전기카트가 적힌 **절** 안의 대수만 본다(「싱글룸 2개 / 전기카트 신청」의 2 는 대수가 아니다). 낱말 앞은 바로 붙은 「N대」만.
  //   대수가 둘 이상 적혔으면(바뀐 대수) 고르지 않는다 — cartRemarkKind 가 재확인으로 보낸다.
  function cartQtyFromRemark(remark) {
    var fs = _cartFields(remark), i, r;
    for (i = 0; i < fs.length; i++) {
      if (!CART_ELECTRIC.test(fs[i])) continue;
      r = _cartScan(fs[i]);
      if (r.qty != null && r.qty > 0) return r.qty;
    }
    return null;
  }

  //  전기카트 요금 무료일(Min 2026-08).
  //   인천출발 팀은 **입국일(첫날) 라운딩**이 무료, 부산출발 팀은 **귀국일(마지막날) 라운딩**이 무료.
  //   golfRows 가 입국일 행은 인천편에만·귀국일 행은 부산편에만 만들므로,
  //   「그날이 입국일이거나 귀국일이면 무료」로 두면 두 규칙을 정확히 덮는다.
  //   → 출·귀국 양쪽 날은 카트 요금을 받지 않는다.
  // ── 비고에서 「싱글룸」 요청 읽기 ────────────────────────────────────────
  //  현장 비고는 자유 문장이라 전부를 기계가 읽을 수는 없다. 실제 예약 71건을 전수로 훑어
  //  **틀리면 손해가 큰 것은 사람에게 넘기고, 확실한 것만** 자동으로 잡도록 갈랐다.
  //   all     = 「전원 싱글」·「N명 싱글」(N=인원) → 팀 전원 1인 1실. 누가 단독인지 물을 필요가 없다.
  //   names   = 이름이 적혀 있고 그 이름이 **그 팀 명단에 있다** → 누가 단독인지 확정.
  //             (이름을 문장에서 뽑는 게 아니라 **명단의 이름이 문장에 있는지** 보므로 오탐이 없다.)
  //   part    = 「3박 싱글」·「8/2-8/5 싱글」처럼 체류 일부만 → 수기.
  //   blocked = 대기·불가·만실·취소가 함께 적혀 있다 → 확정된 요청이 아니다. 자동 금지.
  //   unsure  = 「싱글룸 1개」처럼 개수만 있거나 트윈이 섞였다 → 수기.
  //  ⚠ 싱글룸은 추가요금(대부분 현지지불)이라 잘못 잡으면 방배정만이 아니라 청구가 틀어진다.
  //    애매하면 언제나 사람에게 넘긴다.
  var SG_WORD  = /싱글|single|シングル|1인실|일인실|독방|독실/i;   // 「독실」도 싱글(Min 2026-09: 앞으로 5인 팀은 독실·싱글룸·1인실 등으로 꼭 적는다)
  //  「확정이 아니다」 낱말 — SG_BLOCK(한국어)·SG_BLOCK2(일본어·외래어 표기) 둘 다 **싱글 구역**(_sgBlockText: 싱글이 적힌 절 + 다른 항목 이름이 없는 절)에서만 찾는다.
  //   「전원 싱글룸 / 석식 1회 취소」의 취소는 석식 얘기라 싱글 요청에 영향이 없다(2026-11-21 Min — 2026-08 「글 전체에서 찾는다」를 바꿨다).
  //   「싱글룸 요금 취소」「(입금 대기)」처럼 돈 얘기는 그 싱글의 것으로 본다(_SG_ITEM_X 에 돈 낱말이 없다 — 틀려도 종전 동작인 쪽).
  var SG_BLOCK = /대기|불가|어려울|어렵|만실|취소|보류/;
  var SG_BLOCK2 = /캔슬|켄슬|철회|웨이팅|キャンセル|取消|取り消し|不可|満室|待ち|保留|ウェイティング/;
  var SG_MIX   = /트윈|투윈|ツイン|더블|ダブル|트리플|トリプル/;
  var SG_ALL   = /전원|전부|모두|全員/;
  //  ── 싱글 판정 공용 도우미(29차) ──
  //  전각 숫자는 반각으로 읽는다(「２방」). 탭은 빈칸으로, 길게 이어진 빈칸·빈 줄은 하나로 줄인다(고정폭으로 채운 비고에서 정규식이 멈추지 않게).
  function _sgHalf(s) {
    return String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[ \t　]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n');
  }
  //  수량이 아닌 숫자 — 가격(「1인당」「추가요금 1인 2만원」「5천엔」「15,000엔」), 나눠 쓰는 방식(「각 1실」「1방씩」「1인 1실」). 세기 전에 지운다.
  //   ⚠ 요금 낱말 없이 붙은 「1인 15000엔」「1명 15000엔」의 1 은 지우지 않는다 — 「싱글 1명 15000엔 현지지불」(한 명만 싱글)과 꼴이 같다.
  var _SG_AMT = '(?:\\d[\\d,.]{2,14}\\s?(?:엔|원|円)|\\d[\\d,.]{0,14}\\s?(?:천|만)\\s?(?:엔|원|円)?)';
  //   가격으로 보는 자리 = 요금 낱말 바로 뒤(「추가요금 1인 2만원」) 또는 괄호의 첫머리(「4명 싱글룸 희망 (1인 15000엔 현지지불)」 — 인원을 적은 뒤의 덧말).
  var _SG_FEEAMT = new RegExp('((?:요금|차지|챠지|비용|금액|가격|料金|チャージ|charge)\\s?(?:은|는|이|가|[:：])?\\s?|[(（]\\s?)\\d{1,3}\\s?(?:인|명|名|人)\\s?' + _SG_AMT, 'gi');
  var _SG_NOISE = new RegExp('\\d{1,3}\\s?(?:인|명|名|人)\\s?당(?:\\s?' + _SG_AMT + ')?|' + _SG_AMT +
    '|각자?\\s?1\\s?(?:실|방|개|룸)\\s?씩?|1\\s?(?:실|방|개|룸)\\s?씩|1\\s?인\\s?1\\s?실|1\\s?人\\s?1\\s?室', 'g');
  function _sgClean(s) { return String(s).replace(_SG_FEEAMT, '$1 ').replace(_SG_NOISE, ' ').replace(/ {2,}/g, ' '); }
  //  「싱글룸 없음·사용 안함·사용하지 않음·미사용·X」「싱글차지 없음」「no single」 — 싱글 낱말에 바로 붙은 부정은 요청이 아니다(사이에 「추가요금」 같은 다른 말이 끼면 해당 없음).
  var _SG_NEG = new RegExp('(?:싱글|シングル|single|1인실|일인실|독방|독실)(?:\\s?(?:룸|room|ルーム))?(?:\\s?(?:차지|챠지|charge|チャージ))?(?:\\s?(?:방|객실))?' +
    '(?:\\s?(?:사용|요청|신청|희망|이용|利用|使用|希望))?(?:\\s?(?:은|는|이|가|을|를|도|は|を|も))?\\s?[:：\\-(（]?\\s?' +
    '(?:없음|없습니다|없어요|없이|안\\s?함|안\\s?합니다|안\\s?씀|안\\s?씁니다|안\\s?(?:쓰|쓴|써)[가-힣]*|안\\s?됨|하지\\s?않[가-힣]*|치\\s?않[가-힣]*|불필요|필요\\s?없음?|미사용|미신청|해당\\s?(?:사항\\s?)?없음|아님|아닙니다' +
    '|なし|無し|不要|しない|しません|使いません|使わない|[xX✕✖×](?!\\s?[\\dA-Za-z]))[)）]?|\\bno\\s+(?:single|싱글|シングル)(?:\\s?room)?', 'gi');
  //  요금 얘기 — 「싱글차지 별도」는 수량·이름이 아니다
  var _SG_FEE = /(?:싱글|シングル|single)\s?(?:룸|room|ルーム)?\s?(?:차지|챠지|charge|チャージ)/gi;
  //  아직 정해지지 않았다는 말 — 전원·이름이 적혀 있어도 사람이 본다
  //   「마감·매진·솔드아웃·품절·소진」도 여기 — 방이 없다는 말일 수도, 접수를 끝냈다는 말일 수도 있어 글만으로는 정할 수 없다(설명서·규칙 문서의 「마감 문구는 보류」)
  var SG_ASK = /마감|매진|솔드\s?아웃|품절|소진|sold\s?out|締め?切り?|〆切|売り?切れ?|미정|미확정|未定|未確定|문의|가능\s?여부|여부\s?확인|가능한지|가능할지|가능할까|가능한가|가능\s?[?？]|될지|되는지|되나요|될까|확정\s?아님|확인\s?(?:요청|요망|필요|부탁|바람|바랍|중)|검토|고려|検討|確認中|可否|要確認|問い合わせ|[?？]\s*$/;
  //  부정·미확정을 뜻하는 꼴(낱말 목록에 없는 말투까지) — 싱글 낱말 뒤 같은 절에 있으면 전원·이름으로 확정하지 않는다
  var _SG_DOUBT = /않|못\s?[가-힣]|안\s?(?:함|합|해|하|할|했|씀|쓰|써|쓴|씁|됨|되|돼|정)|아직|아님|아닙|아니[라고면]|없[음이습다어]/;
  //  일부만 싱글이라는 말
  var _SG_PARTQ = /일부(?![터러])|대표자?\s?만|(?:명|인|분|名|人)\s?중(?![식간순앙복급])|[가-힣]\s?만\s?(?:싱글|1인실|일인실|독실|독방|シングル)|제외|빼고|외\s?\d{1,2}\s?(?:명|인|분)/;
  //  다른 항목 이름 — 절 안에서 이것이 나오면 그 뒤의 미정·없음은 그 항목 얘기다(「전원 싱글룸 조식 없음」「(카트 미정)」)
  var _SG_ITEM = /전기|카트|카드|조식|중식|석식|식사|특식|도시락|캐디|송영|차량|픽업|샌딩|온천|항공|air|좌석|골프|라운딩|티타임|환불|쿠폰|결제|입금|잔금|명단|여권|요금|비용|금액|수수료|체크인|체크아웃|朝食|昼食|夕食|送迎|カート|ゴルフ/i;
  //  한 줄을 절로 나눈다 — 쉼표·슬래시·세미콜론·글머리표·뒤가 빈칸인 마침표. 숫자 사이의 쉼표·마침표·슬래시(「15,000엔」「12/1」)는 끊는 자리가 아니다. 괄호 안은 그 절에 딸린 글(parens)로 따로 둔다.
  function _sgClauses(line) {
    var out = [], cur = { main: '', parens: [], sep: '' }, depth = 0, buf = '', i, c, n, p;
    function push(sepCh) { if (cur.main.trim() || cur.parens.length) out.push(cur); cur = { main: '', parens: [], sep: sepCh || '' }; }   // sep = 이 절 앞의 구분자
    for (i = 0; i < line.length; i++) {
      c = line.charAt(i); n = line.charAt(i + 1); p = line.charAt(i - 1);
      if (depth > 0) {
        if (c === ')' || c === '）') { depth--; if (depth === 0) { cur.parens.push(buf); buf = ''; cur.main += ' '; } else buf += c; }
        else { if (c === '(' || c === '（') depth++; buf += c; }
        continue;
      }
      if (c === '(' || c === '（') { depth = 1; buf = ''; continue; }
      if ((c === ',' || c === '.' || c === '/') && /\d/.test(p) && /\d/.test(n)) { cur.main += c; continue; }   // 「15,000엔」「12/1」
      if (/[\/／,，、;；■●◆※▶•·ㆍ。]/.test(c) || (c === '.' && (n === '' || /\s/.test(n)))) { push(c); continue; }
      cur.main += c;
    }
    if (depth > 0 && buf) cur.parens.push(buf);
    push();
    return out;
  }
  //  그 절에서 수량을 세는 글 = 본문 + (수량만 적힌 괄호 · 싱글 낱말이 든 괄호). 「(1인 15000엔 현지지불)」「(석식 3명)」「(2개동)」은 다른 얘기라 뺀다.
  var _SG_BAREQ = /^\s?\d{1,2}\s?(?:명|인|개|방|실|룸|분|室|名|人|部屋)\s?(?:만|씩|사용|이용|요청|희망)?\s?$/;
  function _sgCountText(cl) {
    var s = cl.main;
    cl.parens.forEach(function (p) { if (SG_WORD.test(p) || _SG_BAREQ.test(p)) s += ' ' + p + ' '; });
    return s;
  }
  //  그 절에서 「미정·부정·일부·기간」을 보는 글 = 싱글 낱말 앞(다른 항목 이름이 없을 때만) + 싱글 낱말부터 다른 항목 이름 앞까지 + 다른 항목이 아닌 괄호
  //  흔한 맺음말 — 「특이사항 없음」「변경 없음」「문의사항 없습니다」의 없음·문의는 싱글 얘기가 아니다
  var _SG_NEUTRAL_G = /(?:[가-힣]{0,4}\s?사항|변경|변동|문제|이상)\s?(?:은|는|이|가|도)?\s?없[음이습다어][가-힣]*/g;
  var _SG_PERIOD = /\d+\s?일\s?(?:차|째)?\s?(?:부터|까지)|\d+\s?泊|\d+\s?日\s?(?:から|まで)/;
  function _sgZone(cl) {
    var m = cl.main, sm = SG_WORD.exec(m), s;
    if (sm) {
      var pre = m.slice(0, sm.index), post = m.slice(sm.index), im = _SG_ITEM.exec(post.slice(sm[0].length));
      if (im) post = post.slice(0, sm[0].length + im.index);
      s = (_SG_ITEM.test(pre) ? '' : pre) + post;
    } else s = m;
    cl.parens.forEach(function (p) { if (!_SG_ITEM.test(p)) s += ' ' + p + ' '; });
    if (cl.ext) s += ' ' + cl.ext;                                                               // 쉼표로 이어진 뒤 조각(「…, 가능할까요?」「…, 3일부터」)
    return s.replace(_SG_NEUTRAL_G, ' ');
  }
  var _SG_KNUM = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6 };
  //  「2싱글」처럼 싱글에 바로 붙은 수의 앞 글자 — 날짜(「8/5 싱글룸」)·시각·범위의 숫자는 수량이 아니다.
  //  단 「1-1/4싱글」「1트윈/1싱글」처럼 예약 순번·다른 항목 뒤의 「/」는 구분자라 센다(실제 비고에 흔한 꼴).
  function _sgBareOk(t, at) {
    var p = t.charAt(at - 1);
    if (!p) return true;
    if (/[\d\-.:]/.test(p)) return false;
    if (p === '/') return !/(^|[^\d\-])\d{1,2}$/.test(t.slice(Math.max(0, at - 8), at - 1));
    return true;
  }
  //  「싱글룸 2」「싱글2/트윈1」 — 단위 없이 싱글 뒤에 적은 수. 뒤가 날짜·시각·층이면 수량이 아니다(「싱글룸 12/1 입국」「싱글룸 12층」).
  var _SG_BARE_AFTER = '(?:싱글|シングル|독실|독방)\\s?(?:룸|ルーム|room)?\\s?[:：]?\\s?(\\d{1,2})(?!\\s?[\\/.\\-:~]\\s?\\d)(?!\\s?[월일])(?=\\s|$|[,，、\\/)）])';
  //  절 안의 수량들 → [{n, unit}] . unit=true 는 명·인·분·개·방·실·룸·객실 이 붙은 수(전원 판정의 근거가 된다),
  //  false 는 「2싱글」·「한 명」·「싱글 1」처럼 단위가 없거나 한글로 적은 수, 그리고 일본어 단위(室·名·人·部屋 — 일본어 비고는 부정·기간 표현을 다 알지 못하므로 전원의 근거로 쓰지 않는다). 전원을 막는 데만 쓴다.
  function _sgCounts(text) {
    var s = _sgClean(text).replace(/1인실|일인실/g, ' '), out = [], m, re;
    re = /(\d{1,2})\s?(?:명|인(?![실용승조])|분|개(?![동월소])|방|실|룸|객실)/g;
    while ((m = re.exec(s))) out.push({ n: Number(m[1]), unit: true });
    re = /(\d{1,2})\s?(?:室|部屋|名|人)/g;
    while ((m = re.exec(s))) out.push({ n: Number(m[1]), unit: false });
    re = /(\d{1,2})\s?(?:싱글|シングル)/g;
    while ((m = re.exec(s))) { if (_sgBareOk(s, m.index)) out.push({ n: Number(m[1]), unit: false }); }
    re = /(?:^|[^가-힣])(한|두|세|네|다섯|여섯)\s?(?:명|분|개|방|룸|실|사람)/g;
    while ((m = re.exec(s))) out.push({ n: _SG_KNUM[m[1]], unit: false });
    re = new RegExp(_SG_BARE_AFTER, 'gi');
    while ((m = re.exec(s))) out.push({ n: Number(m[1]), unit: false });
    return out;
  }
  //  명단의 이름을 그 조각에서 찾는다 → 싱글 쪽에 적힌 사람들. block=true 면 그 조각의 이름으로는 확정하지 않는다(제외·빼고·전원·외 N명).
  //   · 「○○○팀」의 이름은 사람이 아니다 · 긴 이름 안의 짧은 이름은 세지 않는다 · 괄호 안은 이름만 적힌 괄호일 때만 본다(「(담당 ○○○)」 제외)
  //   · 조각에 트윈·더블도 적혀 있으면 이름을 가까운 방 종류에 붙인다: 조각이 방 종류로 시작하면 「종류: 이름들」, 아니면 「이름들 종류」.
  function _sgNamesIn(seg, names) {
    var list = (names || []).map(function (n) { return { ref: n, nm: String((n && n.name != null) ? n.name : n).trim() }; })
      .filter(function (x) { return x.nm.length >= 2; }).sort(function (a, b) { return b.nm.length - a.nm.length; });
    if (!list.length) return { hits: [], block: false };
    //  괄호: 이름·구분자·님/씨뿐인 괄호만 남긴다
    var s = String(seg).replace(/[(（]([^()（）]*)[)）]/g, function (all, inner) {
      var rest = inner; list.forEach(function (x) { rest = rest.split(x.nm).join(''); });
      return SG_WORD.test(inner) || !rest.replace(/사용|이용|배정|요청|희망|예정|확정|\d{1,2}\s?(?:명|인|분)|[\s,，、·.\/님씨様]/g, '') ? ' ' + inner + ' ' : ' ';
    });
    var isAll = SG_ALL.test(s), isPart = _SG_PARTQ.test(s), block = isPart || isAll;
    var taken = [], found = [];
    list.forEach(function (x) {
      var i = s.indexOf(x.nm);
      while (i >= 0) {
        var e = i + x.nm.length, over = taken.some(function (r) { return i < r[1] && e > r[0]; });
        if (!over && s.charAt(e) !== '팀') { taken.push([i, e]); found.push({ ref: x.ref, pos: i }); }
        i = s.indexOf(x.nm, e);
      }
    });
    if (!found.length) return { hits: [], block: block };
    //  같은 이름이 명단에 둘 이상이면 누구인지 정할 수 없다 — 이름으로 확정하지 않는다(사람이 본다)
    if (found.some(function (f) { var nm = String((f.ref && f.ref.name != null) ? f.ref.name : f.ref).trim(); return list.filter(function (x) { return x.nm === nm; }).length > 1; })) return { hits: [], block: true };
    var types = [], m, re = /싱글|single|シングル|1인실|일인실|독방|독실|트윈|투윈|ツイン|더블|ダブル|트리플|トリプル/gi;
    while ((m = re.exec(s))) types.push({ pos: m.index, sg: SG_WORD.test(m[0]) });
    var hits = [];
    if (!types.some(function (t) { return !t.sg; })) hits = found;                                // 방 종류가 싱글뿐 — 조각의 이름 전부
    else {
      var lead = s.replace(/^[\s■●◆※▶•·ㆍ\-–:：]+/, ''), typeFirst = /^(?:싱글|single|シングル|1인실|일인실|독방|독실|트윈|투윈|ツイン|더블|ダブル|트리플|トリプル)/i.test(lead);
      found.forEach(function (f) {
        var own = null;
        if (typeFirst) types.forEach(function (t) { if (t.pos < f.pos) own = t; });
        else for (var k = 0; k < types.length; k++) { if (types[k].pos > f.pos) { own = types[k]; break; } }
        if (own && own.sg) hits.push(f);
      });
    }
    var out = [];
    (names || []).forEach(function (n) { if (out.indexOf(n) < 0 && hits.some(function (f) { return f.ref === n; })) out.push(n); });   // 명단 순서(종전과 같다)
    return { hits: out, block: block, all: isAll && !isPart };
  }
  //  한 줄을 싱글 절(싱글 낱말이 든 절 — 쉼표로 딸린 뒤 조각은 cl.ext 로 붙인다)과 나머지 절로 가른다(29차 규칙)
  function _sgSplitLine(l) {
    var sg = [], rest = [], lastSg = null;
    _sgClauses(l).forEach(function (cl) {
      if (SG_WORD.test(cl.main) || cl.parens.some(function (p) { return SG_WORD.test(p); })) { sg.push(cl); lastSg = cl; return; }
      //  쉼표로 이어진 뒤 조각 — 다른 항목·다른 방 종류가 적혀 있지 않으면 앞 싱글 절에 딸린 말이다(「…, 가능할까요?」「…, 3일부터」「싱글룸: A, B 문의」)
      if (lastSg && /[,，、]/.test(cl.sep) && !_SG_ITEM.test(cl.main) && !SG_MIX.test(cl.main)) {
        var fr = cl.main + ' ' + cl.parens.filter(function (p) { return !_SG_ITEM.test(p); }).join(' ');
        //  기간 말고 다른 글이 함께 있으면(「15일까지 회신 부탁」) 그 기간은 체류 얘기가 아니다
        if (_SG_PERIOD.test(fr) && fr.replace(new RegExp(_SG_PERIOD.source, 'g'), '').replace(/[\s~\-〜.만사용이용のみ]/g, '')) fr = fr.replace(new RegExp(_SG_PERIOD.source, 'g'), ' ');
        lastSg.ext = (lastSg.ext || '') + ' ' + fr;
        return;
      }
      lastSg = null;
      rest.push(cl);
    });
    return { sg: sg, rest: rest };
  }
  //  막는 낱말을 볼 때의 「다른 항목」 이름 = _SG_ITEM 에서 돈 낱말(카드·환불·쿠폰·결제·입금·잔금·요금·비용·금액·수수료)을 뺀 것.
  //   「싱글룸 요금 취소」「전원 싱글룸\n추가요금 입금 대기」의 취소·대기는 그 싱글이 확정이 아니라는 말일 수 있다 → 막는 쪽(평소대로 둘씩 = 종전 동작)으로 본다.
  var _SG_ITEM_X = /전기|카트|조식|중식|석식|식사|특식|도시락|캐디|송영|차량|픽업|샌딩|온천|항공|air|좌석|골프|라운딩|티타임|명단|여권|체크인|체크아웃|朝食|昼食|夕食|送迎|カート|ゴルフ/i;
  //  글 한 조각에서 막는 낱말을 볼 부분 — 싱글 낱말이 있으면 그 앞(다른 항목이 없을 때만) + 싱글 낱말부터 다른 항목 이름 앞까지, 없으면 다른 항목 이름이 없을 때만 통째로
  function _sgBlkCut(s) {
    s = String(s || '');
    var sm = SG_WORD.exec(s);
    if (!sm) return _SG_ITEM_X.test(s) ? '' : s;
    var pre = s.slice(0, sm.index), post = s.slice(sm.index), im = _SG_ITEM_X.exec(post.slice(sm[0].length));
    if (im) post = post.slice(0, sm[0].length + im.index);
    return (_SG_ITEM_X.test(pre) ? '' : pre) + post;
  }
  //  괄호 안도 절로 나눠 같은 규칙으로 — 「(카트 대기, 싱글 대기)」의 「싱글 대기」는 본다 · 「(석식 취소)」는 뺀다
  function _sgBlkParen(p) {
    return _sgClauses(String(p || '')).map(function (c) { return _sgBlkCut(c.main) + ' ' + c.parens.map(function (q) { return _sgBlkCut(q); }).join(' '); }).join(' ');
  }
  //  막는 낱말(SG_BLOCK·SG_BLOCK2)을 찾는 글 = 줄마다 ① 싱글 절: _sgBlkCut(본문) + 괄호(_sgBlkParen) + 쉼표로 딸린 덧말 ② 나머지 절: 다른 항목 이름이 없을 때만 본문 + 괄호.
  //   「전원 싱글룸\n※불가능한 점 안내 완료」의 둘째 줄은 싱글 얘기를 이어 적은 덧말일 수 있어 종전대로 본다 · 「석식 1회 취소(환불 불가)」「(카트 대기)」처럼 다른 항목이 적힌 조각은 그 항목 얘기라 뺀다(2026-11-21 Min).
  function _sgBlockText(t) {
    var out = [];
    String(t == null ? '' : t).split('\n').forEach(function (raw) {
      var l = raw.trim();
      if (!l) return;
      var s = _sgSplitLine(l);
      s.sg.forEach(function (cl) { out.push(_sgBlkCut(cl.main) + ' ' + cl.parens.map(function (p) { return _sgBlkParen(p); }).join(' ') + (cl.ext ? ' ' + cl.ext : '')); });
      s.rest.forEach(function (cl) {
        if (_SG_ITEM_X.test(cl.main)) return;
        out.push(cl.main + ' ' + cl.parens.map(function (p) { return _sgBlkParen(p); }).join(' '));
      });
    });
    return out;
  }
  //  → {kind, why?, names?, n?, mixed?}
  //   blocked 의 why: 'none' = 싱글 요청이 없다고 적혔다(「싱글룸 없음」) · 'block' = 싱글 구역에 대기·불가·취소 — 둘 다 평소대로 짝을 짓는다
  //   unsure  의 why: 'ask' = 미정·문의·부정 꼴 · 'partial' = 일부·N명 중·제외 · 'who' = 수량만 있거나 누구인지 모른다
  function singlePlan(text, pax, names) {
    var t = _sgHalf(text), n0 = Number(pax) || 0;
    if (!SG_WORD.test(t)) return null;
    //  「싱글룸 없음·사용 안함」을 뺀 나머지에 싱글 얘기가 없으면 요청이 아니다(대기·취소와 같은 취급 — 평소대로 짝을 짓는다)
    t = t.replace(_SG_NEG, ' ');
    if (!SG_WORD.test(t)) return { kind: 'blocked', why: 'none' };
    //  싱글 얘기가 들어 있는 줄만 본다. 단 현장은 「싱글 룸」 머리줄 아래에 이름만 죽 적기도 하므로
    //  머리줄이 나오면 다른 룸타입 머리줄(트윈룸 등)이 나올 때까지 이어지는 줄도 함께 본다.
    var SG_HEAD = /^(싱글|1인실|일인실|독방|독실|シングル|single)\s?(룸|room|ルーム)?\s?[:：]?$/i;
    var MIX_HEAD = /^(트윈|더블|트리플|ツイン|ダブル|トリプル|twin|double|triple)\s?(룸|room|ルーム)?\s?[:：]?$/i;
    var sgTxt = '', inSg = false, sgCl = [], segs = [], headLines = [];        // sgCl = 싱글 낱말이 든 절들(수량·전원 판정은 여기서만) · segs = 이름을 찾는 조각(「/」·글머리표로 끊은 것)
    t.split('\n').forEach(function (raw) {
      var l = raw.trim();
      if (!l) return;
      if (MIX_HEAD.test(l)) { inSg = false; return; }
      if (SG_HEAD.test(l)) { inSg = true; return; }
      if (inSg || SG_WORD.test(l)) sgTxt += l + ' ';
      if (SG_WORD.test(l)) {
        _sgSplitLine(l).sg.forEach(function (cl) { sgCl.push(cl); });
        var parts = l.split(/[\/／■●◆※▶•]/), pi;
        for (pi = 0; pi < parts.length; pi++) {
          if (!SG_WORD.test(parts[pi])) continue;
          //  「싱글룸 사용자 / 이름들」 — 머리말뿐인 조각은 다음 조각(이름 목록)과 잇는다
          if (pi + 1 < parts.length && /^\s?(?:싱글|1인실|일인실|독방|독실|シングル|single)\s?(?:룸|room|ルーム)?\s?(?:사용자|사용|자|使用者)?\s?[:：]?\s?$/i.test(parts[pi]) && !SG_WORD.test(parts[pi + 1])) { segs.push(parts[pi] + ' ' + parts[pi + 1]); pi++; }
          else segs.push(parts[pi]);
        }
      } else if (inSg) headLines.push(l);
    });
    sgTxt = sgTxt.trim();
    var zones = sgCl.map(_sgZone), blk = _sgBlockText(t);
    //  「싱글룸 2방 대기」「전원 싱글룸 (대기)」「전원 싱글룸\n※불가능한 점 안내」 — 싱글 구역에서만(「전원 싱글룸 / 석식 1회 취소」는 아니다 — 2026-11-21 Min). 종전처럼 체류 일부·미정 판정보다 먼저.
    if (blk.some(function (z) { return SG_BLOCK.test(z); })) return { kind: 'blocked', why: 'block' };
    if (/\d+\s?박/.test(sgTxt) || /\d+\s?\/\s?\d+\s?[-~〜]\s?\d+\s?\/\s?\d+/.test(sgTxt)) return { kind: 'part' };              // 「2박만」「11/3~11/5」 = 체류 일부만 싱글
    if (zones.some(function (z) { return /\d+\s?일\s?(?:차|째)?\s?(?:부터|까지)|\d+\s?泊|\d+\s?日\s?(?:から|まで)/.test(z); })) return { kind: 'part' };   // 「3일부터」「2泊」 — 싱글 절 안에서만(다른 절의 「잔금 15일까지」는 아니다)
    var mixed = SG_MIX.test(t);
    if (blk.some(function (z) { return SG_BLOCK2.test(z); })) return { kind: 'blocked', why: 'block' };                      // 「싱글룸 4개 캔슬」「シングル4室 キャンセル」
    //  「미정·문의·가능 여부 확인 요청」·부정 꼴 — 싱글 절(다른 항목이 아닌 괄호 포함)에 붙어 있으면 이름·전원이 적혀 있어도 사람이 본다
    if (zones.some(function (z, i) { var sm = SG_WORD.exec(z); return SG_ASK.test(z) || (sm && _SG_DOUBT.test(z.slice(sm.index))); })) return { kind: 'unsure', why: 'ask', mixed: mixed };
    // 명단 대조 — 후보(그 팀 사람)를 싱글이 적힌 조각에서 찾는다
    var hit = [], nameBlock = false, allNames = 0;
    segs.forEach(function (sg) { var r = _sgNamesIn(sg, names); if (r.block) { if (r.hits.length) { nameBlock = true; if (r.all) allNames = Math.max(allNames, r.hits.length); } return; } r.hits.forEach(function (n) { if (hit.indexOf(n) < 0) hit.push(n); }); });
    headLines.forEach(function (l) { _sgNamesIn(l, names).hits.forEach(function (n) { if (hit.indexOf(n) < 0) hit.push(n); }); });
    if (hit.length) return { kind: 'names', names: hit, mixed: mixed };
    var n = n0, partial = nameBlock && zones.some(function (z) { return _SG_PARTQ.test(z); });
    //  「전원 싱글룸: A, B」(4명 팀) — 전원이라면서 같은 조각에 적힌 이름 수가 인원과 다르다. 누구까지인지 사람이 본다.
    if (allNames > 0 && n > 0 && allNames !== n) return { kind: 'unsure', why: 'who', mixed: mixed };
    if (!mixed && n > 0) {
      //  싱글이 적힌 **절** 안의 수량이 모두 팀 인원과 같을 때만 전원이다 — 「4명 중 1명 싱글」「8명 싱글 2방」「4명 싱글 1룸」을
      //  전원으로 읽으면 팀 전체가 1인 1실로 배정된다. 하나라도 다르거나 「일부·대표자만·N명 중」이 붙으면 사람에게 넘긴다.
      //  같은 줄의 다른 항목(「/ 전기카트 1개」「, 골프 3인」)·가격(「1인 15000엔」)·「1인실」「1인 1실」의 숫자는 수량이 아니다.
      var cnts = [], allWord = false;
      sgCl.forEach(function (cl, i) {
        var ct = _sgCountText(cl);
        cnts = cnts.concat(_sgCounts(ct));
        if (_SG_PARTQ.test(ct) || _SG_PARTQ.test(zones[i])) partial = true;
        if (SG_ALL.test(ct)) allWord = true;
      });
      //  「전원」이 적혀 있으면 인원보다 **큰** 수는 여러 예약을 묶은 팀 전체 인원이다(「팀:A+B / 4명 전원싱글룸」, 이 예약은 3명) — 작은 수만 모순으로 본다.
      if (!partial && allWord && cnts.every(function (c) { return c.n >= n; })) return { kind: 'all', n: n };                     // 「전원 싱글」
      if (!partial && cnts.length && cnts.every(function (c) { return c.n === n; }) && cnts.some(function (c) { return c.unit; })) return { kind: 'all', n: n };   // 「4명 싱글룸희망」·「싱글룸 4개」
    } else if (zones.some(function (z) { return _SG_PARTQ.test(z); })) partial = true;
    return { kind: 'unsure', why: partial ? 'partial' : 'who', mixed: mixed };
  }

  //  「싱글 4방」 — 방 수만 뽑는다. 누가 쓸지는 현장에서 정해도 **몇 방인지는 계약된 수량**이라
  //  그것만은 미리 알 수 있다(Min 2026-08). pax 와 같은지는 따지지 않는다(singlePlan 과 다른 점).
  //   「싱글룸 4개」·「싱글 4실」·「싱글 4방」·「シングル4室」·「싱글룸 4명」 → 4
  //  ⚠ 「대기·불가·보류」가 섞여 있어도 **수량은 낸다**(Min 2026-08) — 확정이 아니어도
  //    몇 방이 필요한 요청인지는 알아야 준비가 된다. 확정 여부는 singleTentative() 로 따로.
  var _SG_MIXW = '(?:트윈|투윈|더블|트리플|ツイン|ダブル|トリプル)';
  function singleCount(text) {
    var t = _sgHalf(text);
    if (!SG_WORD.test(t)) return 0;
    t = t.replace(_SG_NEG, ' ');                       // 「싱글 없음」은 수요가 아니다(다른 줄에 요청이 있으면 그 수)
    if (!SG_WORD.test(t)) return 0;
    var so = t.match(/1\s?인\s?1\s?실\s?[,:：]?\s?(\d{1,2})\s?(?:방|실|룸|개)/);   // 「1인 1실 2방 (싱글차지 지불 완료)」 — 그 방 수가 곧 싱글 수
    t = _sgClean(t);                                   // 가격(「1인 5000엔」)·「1인 1실」·「각 1실」의 숫자는 수량이 아니다
    t = t.replace(/[(（]\s?(\d{1,2}\s?(?:명|인|개|방|실|룸|분|室|名|人|部屋)\s?(?:만|씩|사용|이용|요청|희망)?)\s?[)）]/g, ' $1 ');   // 「싱글룸(2개)」「싱글(2명)」 — 수량만 적힌 괄호는 풀어서 읽는다
    var best = 0, m, n;
    if (so && Number(so[1]) > 0 && Number(so[1]) <= 30) best = Number(so[1]);
    //  싱글이라는 말과 숫자가 **가까이**(6자 안, 같은 절 — 쉼표·슬래시·괄호를 넘지 않는다) 있을 때만 센다. 사이에 트윈이 끼었거나(「싱글, 트윈 2방」)
    //  그 수가 조사를 사이에 두고 트윈으로 이어지면(「싱글 3명은 트윈으로」) 세지 않는다. 싱글에 바로 붙은 수는 뒤에 트윈이 와도 싱글의 수다(「싱글 1방 트윈 2방」).
    var re = /(싱글|1인실|일인실|독방|독실|シングル|single)([^0-9\n,，、\/／;；()（）]{0,6})(\d{1,2})\s?(개|방|실|룸|객실|명|인|분|室|部屋|名|人)(?!\s?실)/gi;
    while ((m = re.exec(t))) {
      if (SG_MIX.test(m[2])) continue;
      if (new RegExp('^\\s?(?:은|는|이|가)\\s?' + _SG_MIXW).test(t.slice(re.lastIndex, re.lastIndex + 8))) continue;
      n = Number(m[3]); if (n > 0 && n <= 30 && n > best) best = n;
    }
    var rek = /(?:싱글|1인실|일인실|독방|독실)\s?(?:룸)?[^0-9\n가-힣]{0,4}(한|두|세|네|다섯|여섯)\s?(?:개|방|실|룸|명|분)/g;      // 「싱글룸 한개」·「싱글 두개」
    while ((m = rek.exec(t))) { n = _SG_KNUM[m[1]]; if (n > best) best = n; }
    if (best) return best;
    //  숫자가 앞에 오는 표기 — 「4방 싱글」·「4名 シングル」·「2방(싱글)」·「2명, 싱글룸 사용」
    //   · 숫자 **바로 앞**이 트윈·더블·트리플이면 그 방의 수다(「트윈 2방 싱글룸 희망」) — 단 그 트윈이 제 수를 따로 갖고 있으면 센다(「2명 트윈 2명 싱글」).
    //   · 구분자 너머의 요금 얘기는 세지 않는다(「성인 2명, 싱글차지 별도」). 사이에 트윈이 끼어도 세지 않는다(「2방 트윈, 싱글 희망」).
    var re2 = /(\d{1,2})\s?(개|방|실|룸|객실|명|인|분|室|部屋|名|人)(?!\s?실)([^0-9\n]{0,6}?)(싱글|1인실|일인실|독방|독실|シングル|single)(\s?(?:룸|room|ルーム)?\s?(?:차지|챠지|charge|チャージ))?/gi;
    while ((m = re2.exec(t))) {
      if (SG_MIX.test(m[3])) continue;
      if (m[5] && /[\/／,，、()（）]/.test(m[3])) continue;
      var before = t.slice(t.lastIndexOf('\n', m.index) + 1, m.index);
      if (m[5] && SG_MIX.test(before)) continue;                                        // 「성인 4명 트윈 2방 싱글차지 별도」 — 요금 얘기 앞의 수는 트윈 것일 수 있다(0 이면 화면이 비고 확인을 시킨다)
      var mb = before.match(new RegExp(_SG_MIXW + '\\s?(?:룸|ルーム)?\\s?[:：]?\\s?$'));
      if (mb && !/\d{1,2}\s?(?:개|방|실|룸|객실|명|인|室|部屋|名|人)\s?(?:은|는|이|가)?\s?$/.test(before.slice(0, mb.index))) continue;
      n = Number(m[1]); if (n > 0 && n <= 30 && n > best) best = n;
    }
    var rek2 = /(?:^|[^가-힣])(한|두|세|네|다섯|여섯)\s?(?:개|방|실|룸|명|분)[^0-9\n]{0,6}?(?:싱글|1인실|일인실|독방|독실)/g;                  // 「4명 중 한 명 싱글」
    while ((m = rek2.exec(t))) { n = _SG_KNUM[m[1]]; if (n > best) best = n; }
    if (best) return best;
    //  「2싱글 + 1트윈」·「1싱글 사용」·「1-1/4싱글」·「2트윈 1싱글」 — 숫자가 싱글에 바로 붙은 꼴(날짜 「8/5 싱글룸」의 5, 「트윈1 싱글1」의 앞 1 은 아니다)
    var MIX_END = new RegExp(_SG_MIXW + '\\s?(?:룸|ルーム)?\\s?[:：]?\\s?$');
    var re3 = /(\d{1,2})(\s?)(?:싱글|シングル)/g, bf;
    while ((m = re3.exec(t))) {
      bf = t.slice(0, m.index);
      if (!_sgBareOk(t, m.index) || (MIX_END.test(bf) && !(m[2] === '' && /\s$/.test(bf)))) continue;
      n = Number(m[1]); if (n > 0 && n <= 30 && n > best) best = n;
    }
    if (best) return best;
    //  「싱글1」·「싱글룸 2」 — 단위 없이 싱글 바로 뒤에 적은 수(뒤가 빈칸·구분자·끝일 때만 — 「싱글룸 12층」「싱글룸 12/1 입국」의 12 는 아니다)
    var re4 = new RegExp(_SG_BARE_AFTER, 'gi');
    while ((m = re4.exec(t))) { n = Number(m[1]); if (n > 0 && n <= 30 && n > best) best = n; }
    return best;
  }
  //  「싱글룸 현지에서 배정예정」 — 수량은 정해졌고 **누가 쓸지만** 현장에서 정하는 경우.
  //  자동배정이 손대면 안 되고, 당일 아침에 사람이 채워야 한다.
  //  아직 확정이 아닌 요청 — 그 낱말을 그대로 돌려준다(화면에 이유를 보여주려고).
  function singleTentative(text) {
    var t = String(text == null ? '' : text);
    if (!SG_WORD.test(t)) return '';
    //  singlePlan 과 같은 싱글 구역에서만 — 「싱글룸 4개 / 석식 1회 취소」는 확정 전 요청이 아니다(2026-11-21 Min)
    var a = _sgBlockText(_sgHalf(t)), m, i;
    for (i = 0; i < a.length; i++) { m = a[i].match(SG_BLOCK); if (m) return m[0]; }
    return '';
  }
  var SG_ONSITE = /(현지|현장)\s*(에서)?\s*(배정|지정|결정)|(배정|지정|결정)\s*예정|現地\s*で\s*(割|決)/;
  function singleOnsite(text) {
    var t = String(text == null ? '' : text);
    return SG_WORD.test(t) && SG_ONSITE.test(t);
  }
  //  「싱글 신청 수」 — 객실 여유 현황 「싱글 신청」 줄용. singleCount(숫자 표기)로 못 읽는 비고까지 센다(Min 2026-09).
  //   실측(9~11월 75팀): 숫자 표기 36팀뿐, 「전원 싱글룸」 24팀·이름 나열 5팀·그 외 10팀은 0으로 빠져 있었다.
  //   ① 숫자   「싱글 4방」·「2인 싱글룸」·「2싱글」·「싱글룸 1룸」 → 그 수
  //   ② 전원   「전원 싱글룸」·「○○○팀 전원 싱글룸」 → 팀 인원(pax). 방배정 판정(singlePlan)이 전원이면 적힌 다른 수보다 인원이 먼저다(두 화면이 같은 수를 말하게).
  //   ③ 이름   「싱글룸: 김OO, 이OO」·「싱글자: 김OO」·「김OO, 이OO님 싱글룸 사용」·「싱글룸 김OO」·
  //            「싱글 룸」 머리줄 아래 한 줄에 한 명씩 → 이름 수(2~4자 한글, 흔한 낱말(요청·사용…)은 제외)
  //   ④ 못 읽음 싱글 말은 있는데 수량이 없음(「싱글룸 :」·「싱글룸 요청」) → n=0, how='none' (화면은 「?」 비고 확인)
  //   ⑤ 홀수   싱글·트리플 언급이 없는데 인원이 홀수(5명 팀 등) → 남는 한 명 = 싱글 1방(how='odd', Min 2026-09).
  //            실측 9~11월 홀수 팀 58팀 중 29팀은 비고가 없어 싱글 수요에서 빠져 있었다. 트리플 언급이 있으면 세지 않는다.
  //            「싱글 없음」이라고 적힌 홀수 팀도 같다 — 방배정이 남는 한 명을 싱글 객실에 넣기 때문이다.
  //  → {n, how:'num'|'all'|'names'|'none'|'odd'|''}  ('' = 싱글 수요 없음)
  //  ⚠ 어림 규칙이다 — 툴팁에 팀별 수를 같이 내어 사람이 대조할 수 있게 한다.
  var SG_STOP = /(요청|사용|희망|배정|신청|확인|현지|비용|추가|가능|불가|대기|보류|필요|예정|변경|지불|결제|안내|부탁|드립|입니|사전|좌석|호텔|리조트|트윈|더블|골프|숙박|쿠폰|카트|팀장|회원|객실|위탁|블럭|블록|전원|전부|모두|별도|개별|발권|진행|후|및)/;
  //  낱말 **전체**가 이것일 때만 이름이 아니다 — 부분 일치로 두면 「차지○」 같은 이름이 빠진다.
  var SG_STOPW = /^(?:차지|싱글차지|요금|금액|없음|있음|아님|포함|불포함|상품|성인|소아|유아|부부|가족|일행|본인|인원|총원|남자|여자|남성|여성|조식|중식|석식|입국|귀국|체크인|입금완료|취소|캔슬|켄슬|철회|웨이팅|만실|마감|미정|미확정|문의|확정|완료|검토|불필요)$/;   // 끝의 열넷 = 상태를 말하는 낱말(「싱글룸 취소」의 취소는 사람이 아니다)
  var SG_HEAD2 = /^(싱글|1인실|일인실|독방|독실|シングル|single)\s?(룸|room|ルーム)?\s?(사용자|자)?\s?[:：]?$/i;
  var MIX_HEAD2 = /^(트윈|더블|트리플|ツイン|ダブル|トリプル|twin|double|triple)\s?(룸|room|ルーム)?\s?[:：]?$/i;
  function _sgNames(seg) {
    var s = String(seg || '').replace(/\([^)]*\)/g, ' ').replace(/（[^）]*）/g, ' ');
    var out = 0;
    s.split(/[,，、·\/\s]+/).forEach(function (tok) {
      tok = tok.replace(/(님|씨|様)$/, '');
      if (/^[가-힣]{2,4}$/.test(tok) && !SG_STOP.test(tok) && !SG_STOPW.test(tok) && !/팀$/.test(tok)) out++;
    });
    return out;
  }
  //  트리플은 현장이 비고에 꼭 적는다(Min): 「트리플」·「3인 1실」·「3인실」·「3명 1실」·「3人1室」
  var SG_TRIPLE = /트리플|トリプル|triple|3\s*(인|명|人)\s*(1\s*)?(실|室|룸|방)/i;
  function singleRequested(text, pax) {
    var t = _sgHalf(text), px = Number(pax) || 0;
    var oddOne = (px > 0 && px % 2 === 1 && !SG_TRIPLE.test(t)) ? { n: 1, how: 'odd' } : null;
    if (!SG_WORD.test(t)) return oddOne || { n: 0, how: '' };
    t = t.replace(_SG_NEG, ' ');
    if (!SG_WORD.test(t)) return oddOne || { n: 0, how: '' };                          // 「싱글 없음」 = 싱글 얘기가 없는 것과 같다(홀수 팀의 남는 한 명만)
    var n = singleCount(t);                                                            // 「싱글 4방」·「2싱글」·「싱글룸 1룸」
    var pl = px > 0 ? singlePlan(t, px, []) : null, isAll = !!(pl && pl.kind === 'all');
    if (n > 0 && !(isAll && n !== px)) return { n: n, how: 'num' };
    if (isAll) return { n: px, how: 'all' };                                           // 방배정이 전원으로 읽는 글 — 다른 절의 수(「(석식 3명)」)가 아니라 인원
    if (/(전원|전부|모두|全員)\s?[가-힣]{0,3}\s?(싱글|シングル|1인실|일인실|독방|독실)/.test(t) || /(싱글|シングル)[^\n]{0,6}(전원|전부|모두|全員)/.test(t)) {
      return px > 0 ? { n: px, how: 'all' } : { n: 0, how: 'none' };
    }
    var best = 0, inSg = false, block = 0, feeOnly = true;
    t.split('\n').forEach(function (raw) {
      var line = raw.trim();
      if (inSg) {                                   // 「싱글 룸」 머리줄 아래 이름 줄들
        var c0 = line ? _sgNames(line) : 0;
        if (!line || MIX_HEAD2.test(line) || !c0) { inSg = false; if (block > best) best = block; block = 0; }
        else { block += c0; return; }
      }
      if (SG_HEAD2.test(line)) { inSg = true; block = 0; feeOnly = false; return; }
      if (!SG_WORD.test(line)) return;
      if (!SG_WORD.test(line.replace(_SG_FEE, ' '))) {                                 // 「싱글차지 별도」뿐인 줄 — 요금 얘기다
        //  같은 조각(마지막 「/」 뒤) 앞쪽에 이름이 적혀 있으면 그 사람들의 싱글이다(「홍길동, 가나다 싱글차지 현지지불」). 앞 조각의 호텔 이름 등은 세지 않는다.
        _SG_FEE.lastIndex = 0; var fm = _SG_FEE.exec(line); _SG_FEE.lastIndex = 0;
        var head = fm ? line.slice(0, fm.index) : ''; head = head.slice(Math.max(head.lastIndexOf('/'), head.lastIndexOf('／')) + 1);
        var cf = _sgNames(head);
        if (cf > 0) { feeOnly = false; if (cf > best) best = cf; }
        return;
      }
      feeOnly = false;
      var i = line.search(SG_WORD);
      var after = line.slice(i).replace(/^(싱글|シングル|1인실|일인실|독방|독실|single)\s?(룸|room|ルーム)?\s?(사용자|자|使用者)?\s?[:：\/]?\s?/i, '');
      var c = Math.max(_sgNames(after), _sgNames(line.slice(0, i)));
      if (c > best) best = c;
    });
    if (block > best) best = block;
    if (best > 0) return { n: best, how: 'names' };
    //  요금 얘기(「싱글차지 현지결제」)뿐이고 수량이 없다 — 홀수 팀이면 남는 한 명의 싱글(홀수 규칙), 짝수 팀이면 「?」(비고 확인)
    if (feeOnly && oddOne) return oddOne;
    if (px === 1) return { n: 1, how: 'odd' };                                         // 혼자 온 손님 — 비고를 어떻게 적었든 방 하나
    return { n: 0, how: 'none' };
  }

  function cartFreeDay(team, date) {
    var d = String(date == null ? '' : date).slice(0, 10);
    if (!team || !d) return false;
    return d === String(team.dep || '').slice(0, 10) || d === String(team.arr || '').slice(0, 10);
  }

  function cartPlan(pax, electric) {
    var p = Math.max(0, Math.floor(+pax || 0));
    if (!p) return null;
    if (electric) return { code: 'electric', qty: Math.max(1, Math.ceil(p / 4)) };
    if (p <= 2) return { code: 'gas2', qty: 1 };
    return { code: 'gas4', qty: Math.ceil(p / 4) };
  }

  //  보유 카트 번호 목록 문자열 → 번호 배열.
  //   "1-36" · "1,2,5-9" · "E1-E10" (접두 문자 유지) 를 모두 받는다. 중복 제거·입력 순서 유지.
  function parseCartNos(text) {
    var out = [], seen = {};
    String(text == null ? '' : text).split(/[,\s、･·]+/).forEach(function (tok) {
      tok = tok.trim(); if (!tok) return;
      var m = tok.match(/^([^\d]*)(\d+)\s*[-~〜]\s*([^\d]*)(\d+)$/);
      if (m && (!m[3] || m[3] === m[1])) {
        var pre = m[1], a = +m[2], b = +m[4], w = m[2].length;
        var step = a <= b ? 1 : -1;
        for (var i = a; step > 0 ? i <= b : i >= b; i += step) {
          var s = pre + (m[2][0] === '0' ? String(i).padStart(w, '0') : String(i));
          if (!seen[s]) { seen[s] = 1; out.push(s); }
        }
        return;
      }
      if (!seen[tok]) { seen[tok] = 1; out.push(tok); }
    });
    return out;
  }
  //  번호 풀에서 순서대로 꺼내 배분. need=[{key, qty}] → {key: [번호…]}
  //  풀이 모자라면 그만큼만 준다(부족분은 빈칸 = 현장 조정).
  function allocCartNos(pool, need) {
    var list = Array.isArray(pool) ? pool.slice() : parseCartNos(pool);
    var out = {}, i = 0;
    (need || []).forEach(function (n) {
      var q = Math.max(0, Math.floor(+n.qty || 0)), got = [];
      for (var k = 0; k < q && i < list.length; k++, i++) got.push(list[i]);
      out[n.key] = got;
    });
    return out;
  }

  // ── 출발지 공항 판정 (釜山 PUS / 仁川 ICN) ──────────────────────────────────
  //  여러 페이지가 제각각(김해 누락·항공편 미고려)이던 것을 단일화.
  //   · 항공편 코드 우선: ZE(에어부산)→PUS / TW(티웨이)→ICN
  //   · 없으면 출발지 문자열: 부산·김해·PUS·BUS·PNS = PUS, 그 외 ICN
  function originPort(origin, flight) {
    var f = String(flight == null ? '' : flight).toUpperCase().replace(/\s/g, '');
    if (f.indexOf('ZE') === 0) return 'PUS';
    if (f.indexOf('TW') === 0) return 'ICN';
    var o = String(origin == null ? '' : origin), u = o.toUpperCase();
    if (o.indexOf('부산') >= 0 || o.indexOf('김해') >= 0 || u === 'PUS' || u === 'BUS' || u === 'PNS') return 'PUS';
    return 'ICN';
  }
  function isPus(origin, flight) { return originPort(origin, flight) === 'PUS'; }

  // ── 청소 효율 박수→층 배정 규칙 (야마나미 호텔동, 실제 층 zone 3~12) ─────
  //  같은 층 = 같은 박수(퇴실일)로 맞춰 청소를 한 번에.
  //   · 3·4박 → 9·6·3층 / 7박 → 11·10·7·4층 (지정층 고정)
  //   · 그 외 박수 → 12 → 8 → 5층 순서. 「한 층에는 한 가지 박수만」 규칙은 없앴다(Min 2026-11-20) —
  //     같은 실행 안에서는 적용되지 않았고, 점유를 읽는 범위(보는 달)에 따라 결과가 달라졌다.
  var FLOOR_FIXED = { 3: [9, 6, 3], 4: [9, 6, 3], 7: [11, 10, 7, 4] };
  var FLOOR_FLEX = [12, 8, 5];
  // nights 팀이 먼저 쓰는 층(우선순위 순). 그 층에 지금 어떤 박수가 들어 있는지는 보지 않는다.
  function allowedFloors(nights) {
    if (FLOOR_FIXED[nights]) return FLOOR_FIXED[nights].slice();
    return FLOOR_FLEX.slice();
  }

  // ── 조기 퇴실(개인 actual_dep) 식수 차감 ────────────────────────────────
  //  그 끼니에 이미 떠난 인원 수. 朝(b)=퇴실일 아침은 포함(actual_dep<date) /
  //  昼·夕(l·d)=퇴실일 아침에 떠남(actual_dep<=date). 날짜는 'YYYY-MM-DD' 사전식 비교.
  function mealGoneCount(actualDeps, date, meal) {
    if (!actualDeps || !actualDeps.length) return 0;
    return actualDeps.filter(function (ad) {
      return meal === 'b' ? (ad < date) : (ad <= date);
    }).length;
  }

  // ── 요일별 기본 석식(야마나미 레스토랑) — 夕食オーダー(dinner.html)·안내 모니터(signage.html) 공용 ──
  //  getDay: 0=日 … 6=土. 메뉴가 바뀌면 여기 한 곳만 고친다.
  var BASE_DINNER = ['海鮮鍋', '日本産豚バラ焼', 'メウンタン(辛魚鍋)', '牛プルコギコース', '海鮮スンドゥブチゲ', '日本産豚バラ焼', '黒豚しゃぶしゃぶ'];   // 月·金 「国産」→「日本産」(Min 2026-10-26 — 한국 손님에게 「국산」은 뜻이 뒤집힌다)
  // 같은 표의 한국어(손님 화면 — Min 2026-10-26 「석식 메뉴 한국어도 같이, 한국어를 크게」). 인쇄물(주방 제출)은 일본어 그대로.
  var BASE_DINNER_KO = ['해물전골', '일본산 삼겹살 구이', '매운탕', '소불고기 코스', '해물 순두부찌개', '일본산 삼겹살 구이', '흑돼지 샤브샤브'];
  function baseDinner(date) {
    var d = parseLocalDate(date);
    if (!d || isNaN(d)) return '';
    return BASE_DINNER[d.getDay()] || '';
  }
  function baseDinnerKo(date) {
    var d = parseLocalDate(date);
    if (!d || isNaN(d)) return '';
    return BASE_DINNER_KO[d.getDay()] || '';
  }

  // ── 접근 권한 트리(세부 영역) — admin.html·페이지 가드·랜딩 게이트·SQL area_tree(138) 의 단일 진실원 ──
  //  부모 = 기존 DB 영역 키(RLS 정책이 쓰는 그룹) · 자식 = 카드(화면) 단위 키.
  //  판정: 자식 키를 가지면 그 화면만, 부모 키를 가지면 그 그룹 전 화면. 자식 하나라도 가지면 DB 쓰기는 그룹(부모) 수준으로 열린다
  //  (RLS 정책은 그룹 키로 검사하므로 — 세부 구분은 화면·카드 단위, DB 보호는 그룹 단위. ⚠ 돈이 걸린 RPC 는 자식 키를 직접 검사한다).
  var AREA_TREE = {
    print:   ['nametag', 'keyslip', 'aircover', 'dispatch', 'dinner', 'qrcards', 'transfer', 'notice'],
    //  안내 모니터(signage)는 트리 밖 단일 키(SQL 150, Min 2026-10-26): 카드가 「안내 모니터 관리」 1장뿐이라 자식이 없다(board 와 같음).
    //  140 의 sign_lobby·sign_course·sign_dinner·sign_office 4자식은 폐지(계정은 부모 signage 로 승계). 모니터별 화면은 signage_monitors 표.
    front:   ['frontdesk', 'outings', 'inv_front'],   // outings=신청제 행사(SQL 247)
    room:    ['room_assign', 'occupancy', 'staychart', 'roomstats', 'inv_room'],   // staychart=월간 숙박 현황표(SQL 153, Min 2026-10-27: 권한 관리 자기 체크표)
    hk:      ['housekeeping', 'inv_hk'],
    golf:    ['course', 'cart', 'inv_golf'],
    kitchen: ['kds', 'kds_front', 'inv_fnb'],
    pos:     ['pos_front', 'pos_golf', 'pos_restaurant', 'pos_customer'],
    settle:  ['settle_onsite', 'settle_joint', 'settle_merit', 'settle_report'],   // settle_joint=통합 정산(SQL 247) · settle_report=정산 보고서(일보·주보·월보·연보 + 일 마감, SQL 156, Min 2026-10-27)
    stats:   ['stats_mgmt', 'staycal'],
    shizu:   ['shizu_sheet', 'inv_shizu'],
    ganji:   ['ganji_sheet'],   // 간지호텔 예약표(SQL 226, Min 2026-12-15 「간지호텔에도 담당자 · 방배정까지」) — 시즈노야도와 따로: 한쪽 권한으로 다른 숙소 방은 못 쓴다
    partner: ['partner_kumamoto', 'partner_trial'],   // 자회사 상품(SQL 159, Min 2026-10-30): 상품별로 담당자를 따로 지정 — 카드·페이지 노출 + partner_* 표 RLS 읽기
    malaysia: ['partner_malaysia'],   // 말레이시아 상품(SQL 233, Min 2026-12-22) — partner 와 부모가 다르다: 서로의 호텔·요금 설정을 보거나 고치지 못한다
    //  상품마다 메뉴별 체크(SQL 247, Min 2026-12-24 「합치지말고 다 나눠줘」). 키는 partner_ 로 시작해야 한다 — DB 가 「별도 상품만 보는 계정」을 그 머리로 가른다
    partner_kumamoto: ['partner_kumamoto_ops', 'partner_kumamoto_chart'],
    partner_trial: ['partner_trial_ops', 'partner_trial_chart'],
    partner_malaysia: ['partner_malaysia_import', 'partner_malaysia_ops', 'partner_malaysia_chart'],
    proshop: ['inv_proshop'],   // 골프샵(SQL 194, Min 2026-11-26 「골프샵은 골프 코스 관리 등과는 완전 별개」): golf 묶음과 따로 — 골프샵 재고
    sales:   ['sales_fnb', 'sales_front', 'sales_golf', 'sales_proshop']   // sales_proshop = 골프샵 매출(SQL 195, Min 2026-11-26) · 부서별 매출(SQL 192, Min 2026-11-25 「부서장이 보게 · 별도 체크」): 부서장에게만 따로 체크 — dept_sales RPC 가 자식 키를 직접 본다(정산·관리자는 전 부서)
  };
  var AREA_PARENT = {};
  Object.keys(AREA_TREE).forEach(function (p) { AREA_TREE[p].forEach(function (c) { AREA_PARENT[c] = p; }); });
  //  보유 키 목록 → 부모(그룹 전체)면 자식 전부, 자식이면 부모도 포함한 실효 키 목록
  //   (메뉴 → 상품 → 묶음 두 단계까지. 위로 올라간 뒤 다시 내려오지 않아 형제 메뉴로는 번지지 않는다 — DB area_expand(247) 와 같은 규칙)
  function areaKids(k, out) { (AREA_TREE[k] || []).forEach(function (c) { out[c] = 1; areaKids(c, out); }); return out; }
  function areaExpand(keys) {
    var out = {}; (keys || []).forEach(function (k) { if (k) { out[k] = 1; areaKids(k, out); for (var p = AREA_PARENT[k]; p; p = AREA_PARENT[p]) out[p] = 1; } });
    return Object.keys(out);
  }
  function isHouseStaff(acc) {
    if (!acc) return false;
    if (acc.role === 'admin' || acc.role === 'manager') return true;
    return (acc.areas || []).concat(acc.read_areas || []).some(function (a) { return a && a !== 'partner' && a !== 'malaysia' && String(a).indexOf('partner_') !== 0; });
  }
  //  acc={role,areas,read_areas} · keys=[…](하나라도 맞으면 통과) → 'write' | 'read' | null
  function areaAllowed(acc, keys) {
    if (!acc) return null;
    if (acc.role === 'admin') return 'write';
    var ks = Array.isArray(keys) ? keys : String(keys || '').split(/[\s,]+/).filter(Boolean);
    if (!ks.length) return null;
    //  'house' = 야마나미 직원이면 누구나(따로 체크하지 않는 화면 — 예약 현황, Min 2026-12-30). DB 의 is_house_staff() 와 같은 판정: 별도 상품 권한만 있는 계정은 아니다.
    if (ks.indexOf('house') >= 0 && isHouseStaff(acc)) return 'write';
    var w = areaExpand(acc.areas || []);
    if (ks.some(function (k) { return w.indexOf(k) >= 0; })) return 'write';
    var r = areaExpand((acc.areas || []).concat(acc.read_areas || []));
    if (ks.some(function (k) { return r.indexOf(k) >= 0; })) return 'read';
    return null;
  }

  // ── 식수 규칙 (朝/昼/夕, 숙소 그룹별) ───────────────────────────────────────
  //  /app/ 와 dinner.html 에 중복됐던 핵심 규칙의 단일 진실원.
  //  OFFSITE(간지·시즈)=요일 규칙(인천편 입국일 중식만 요일 무관 — 2026-11-21) / 그 외(야마나미·쿠주)=체류 규칙.
  var MEAL_OFFSITE = ['간지호텔', '시즈노야도 료칸'];
  var MEAL_OFFSITE_SET = new Set(MEAL_OFFSITE);
  function mealOffsite(accom) { return MEAL_OFFSITE_SET.has(accom); }
  // team={accom,dep,arr,isPus(귀국 PUS 여부)}, date='YYYY-MM-DD'
  //  → {breakfast:bool, lunchKind:''|'arr'|'cont', dinner:bool}. (pax·제외·조기퇴실·업그레이드는 호출부)
  //  fixCourse(선택) = 그날 그 팀의 골프장 수기 지정(play_course). 간지호텔 체류 중간 평일의 중식만 바뀐다(Min 2026-11-20):
  //   やまなみCC 로 옮긴 날 = 야마나미 라운딩 중식(휴장일과 같다) · 九重高原CC 로 되돌린 휴장일 = 중식 없음.
  function mealPlan(team, date, fixCourse) {
    var accom = team.accom, dep = team.dep, arr = team.arr, isPus = !!team.isPus;
    var wd = parseLocalDate(date).getDay();
    var isWTS = (wd === 3 || wd === 4 || wd === 0);   // 수·목·일
    var isSatSun = (wd === 6 || wd === 0);            // 토·일
    var off = MEAL_OFFSITE_SET.has(accom);
    var isIn = (dep === date), isOut = (arr === date), isMid = (dep < date && arr > date);
    var breakfast = off ? (isOut && isWTS) : (dep < date && arr >= date);
    var lunchKind = '';
    if (!off) {
      if (isMid) lunchKind = 'cont';
      else if (isIn && !isPus) lunchKind = 'arr';
      else if (isOut && isPus) lunchKind = 'cont';
    } else {
      // 인천편 입국일 = 요일과 무관하게 중식 arr — 첫날은 모든 팀이 야마나미CC 라운딩·카츠카레(Min 2026-11-21 「그렇게 수정해」, 이전엔 수·목·일만)
      if (isIn && !isPus) lunchKind = 'arr';
      else if (isIn && isSatSun && accom === '간지호텔') lunchKind = 'arr';   // 간지 토·일 입국(부산편 포함) — 종전 규칙 그대로
      else if (isOut && isWTS && isPus) lunchKind = 'cont';
      // 九重高原CC 휴장일(평일)은 간지 팀도 야마나미CC 라운딩 → 야마나미 라운딩 중식과 동일(Min 2026-11-17)
      else if (isMid && accom === '간지호텔' && !isNonWorkday(date) && ((fixCourse === 'やまなみCC' || fixCourse === '九重高原CC') ? fixCourse === 'やまなみCC' : kogenClosed(date))) lunchKind = 'cont';
    }
    var dinner = (dep <= date && arr > date);
    return { breakfast: breakfast, lunchKind: lunchKind, dinner: dinner };
  }

  // ── 한글 이름 → 가타카나 요미카타(후리가나) ── 표준 한일 음역 규칙(베스트에포트, 약 85~90%).
  //   초성 자음행 + 중성 모음 합성 + 종성 받침. 비한글 문자는 그대로 통과.
  var _KANA_ROW = {
    k:['カ','キ','ク','ケ','コ'], n:['ナ','ニ','ヌ','ネ','ノ'], t:['タ','ティ','トゥ','テ','ト'],   // 디·티=ティ, 두·투=トゥ(チ·ツ 는 다른 소리)
    r:['ラ','リ','ル','レ','ロ'], m:['マ','ミ','ム','メ','モ'], p:['パ','ピ','プ','ペ','ポ'],
    s:['サ','シ','ス','セ','ソ'], '':['ア','イ','ウ','エ','オ'],
    j:['ジャ','ジ','ジュ','ジェ','ジョ'], ch:['チャ','チ','チュ','チェ','チョ'], h:['ハ','ヒ','フ','ヘ','ホ']
  };
  var _CHO_ROW = ['k','k','n','t','t','r','m','p','p','s','s','','j','j','ch','k','t','p','h'];
  // 중성 21: [타입(0평/1y/2w), 서브] · 평=모음인덱스(0a1i2u3e4o) · y/w=서브문자
  var _JUNG = [[0,0],[0,3],[1,'a'],[1,'e'],[0,4],[0,3],[1,'o'],[1,'e'],[0,4],[2,'a'],[2,'e'],[2,'e'],[1,'o'],[0,2],[2,'o'],[2,'e'],[2,'i'],[1,'u'],[0,2],[0,1],[0,1]];
  var _Y = {a:'ャ',u:'ュ',o:'ョ',e:'ェ'}, _YV = {a:'ヤ',u:'ユ',o:'ヨ',e:'イェ'};
  var _W = {a:'ァ',i:'ィ',u:'ゥ',e:'ェ',o:'ォ'}, _WV = {a:'ワ',i:'ウィ',u:'ウ',e:'ウェ',o:'ウォ'};
  var _JONG = ['','ク','ク','ク','ン','ン','ン','ッ','ル','ク','ム','ル','ル','ル','ル','ル','ム','プ','プ','ッ','ッ','ン','ッ','ッ','ク','ッ','プ','ッ'];
  function hangulToKana(str) {
    if (!str) return '';
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i) - 0xAC00;
      if (c < 0 || c >= 11172) { out += str.charAt(i); continue; }
      var cho = Math.floor(c / 588), jung = Math.floor((c % 588) / 28), jong = c % 28;
      var row = _CHO_ROW[cho], base = _KANA_ROW[row], jv = _JUNG[jung], syl;
      if (jv[0] === 0) syl = base[jv[1]];
      else if (jv[0] === 1) syl = (row === '') ? _YV[jv[1]] : (row === 't' ? 'テ' : base[1]) + _Y[jv[1]];   // 튜·듀 = テュ(ティュ 아님)
      else syl = (row === '') ? _WV[jv[1]] : ((row === 'j' || row === 'ch') && jv[1] === 'e') ? base[3] : base[2] + _W[jv[1]];   // 최·죄·쵀 = チェ·ジェ(チュェ 아님)
      out += syl + _JONG[jong];
    }
    return out;
  }
  //  명단에서 대표 줄 고르기 — 예약의 대표고객(rep_name)과 이름(띄어쓰기 무시)이 같은 줄 가운데 첫 줄, 없으면 첫 줄(0).
  //  데이터 등록(명단·묶음 대표·자회사 명단)·통보 명단이 같은 규칙을 쓴다. rows = [{name_kr}] 또는 이름 문자열 배열.
  function repIndex(rows, repName) {
    var rn = String(repName == null ? '' : repName).replace(/\s+/g, '');
    if (!rn || !rows || !rows.length) return 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], nm = (r && typeof r === 'object') ? (r.name_kr != null ? r.name_kr : r.name) : r;
      if (String(nm == null ? '' : nm).replace(/\s+/g, '') === rn) return i;
    }
    return 0;
  }
  //  묶음 이름(print_overrides.team_group)의 표시 — 「태그#대표행사번호」의 끝 #번호는 다른 시기의 같은 코드와 겹치지 않게 하는 키라 화면에는 보이지 않는다.
  function teamGroupLabel(g) { return String(g == null ? '' : g).replace(/#\d+$/, ''); }
  // 한글 성명을 성/명으로 분리(복성 포함). {sur, given} 의 가타카나 반환.
  var _COMPOUND_SUR = ['황보','남궁','선우','독고','제갈','사공','서문','동방','어금','망절'];
  function nameYomi(nameKr) {
    var s = String(nameKr || '').trim();
    if (!s) return { sur: '', given: '' };
    var surLen = 1;
    for (var i = 0; i < _COMPOUND_SUR.length; i++) { if (s.indexOf(_COMPOUND_SUR[i]) === 0) { surLen = 2; break; } }
    return { sur: hangulToKana(s.slice(0, surLen)), given: hangulToKana(s.slice(surLen)) };
  }

  // ── 영문 로마자 → 가타카나 요미카타 ── 한글 발음이 아니라 **여권 영문 철자대로** 후리가나를 단다.
  //   (예: 남궁병욱 NAMGUNG BYONG UK → ナムグン・ビョン・ウク. 한글기반 ピョン이 아니라 영문 유성음 b→ビョン)
  //   유성 자음행(g/b/d/j) 사용이 핵심. 음절경계는 토큰(공백) 단위로 보존해 변환.
  var _EN_ROW = {
    k:['カ','キ','ク','ケ','コ'], g:['ガ','ギ','グ','ゲ','ゴ'],
    n:['ナ','ニ','ヌ','ネ','ノ'], d:['ダ','ディ','ドゥ','デ','ド'], t:['タ','ティ','トゥ','テ','ト'],
    r:['ラ','リ','ル','レ','ロ'], l:['ラ','リ','ル','レ','ロ'], m:['マ','ミ','ム','メ','モ'],
    b:['バ','ビ','ブ','ベ','ボ'], p:['パ','ピ','プ','ペ','ポ'], s:['サ','シ','ス','セ','ソ'],
    h:['ハ','ヒ','フ','ヘ','ホ'], j:['ジャ','ジ','ジュ','ジェ','ジョ'],
    ch:['チャ','チ','チュ','チェ','チョ'], sh:['シャ','シ','シュ','シェ','ショ'],
    f:['ファ','フィ','フ','フェ','フォ'], z:['ザ','ジ','ズ','ゼ','ゾ'],
    '':['ア','イ','ウ','エ','オ']
  };
  var _EN_CODA = { ng:'ン', n:'ン', m:'ム', k:'ク', g:'グ', l:'ル', r:'ル', p:'プ', b:'ブ', t:'ト', s:'ス', ch:'チ', h:'' };
  // 모음/이중모음 (긴 것부터). [철자, 활음(''/y/w), 핵모음idx(0a·1i·2u·3e·4o)]
  var _VOW = [
    ['woo','',2],   // WOO = 우(ウ) — 없으면 wo(ウォ)+o(オ)로 쪼개져 ウォオ 가 된다
    ['yeo','y',4],['yae','y',3],['weo','w',4],['wae','w',3],['you','y',4],['yoo','y',2],
    ['eo','',4],['eu','',2],['ae','',3],['oe','w',3],['ui','w',1],['oo','',2],['ou','',4],['ee','',1],['uu','',2],
    ['ya','y',0],['yu','y',2],['ye','y',3],['yo','y',4],['yi','y',1],
    ['wa','w',0],['wo','w',4],['wi','w',1],['we','w',3],
    ['a','',0],['e','',3],['i','',1],['o','',4],['u','',2],
    ['y','y',1],['w','w',2]
  ];
  // 흔한 성씨의 관용 표기(영문 철자대로면 어색해지는 것만 소수 보정)
  var _SUR_EN = { park:'パク', lee:'イ', rhee:'イ', yi:'イ', oh:'オ', woo:'ウ', ahn:'アン',
                  noh:'ノ', roh:'ノ', choi:'チェ', suh:'ソ', yoo:'ユ' };
  function _romajiTok(tok) {
    var s = String(tok || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!s) return '';
    var DBL = { kk:'k', gg:'g', tt:'t', dd:'d', pp:'p', bb:'b', ss:'s', jj:'j', ll:'l' };
    function isNuc(c) { return !!c && 'aeiouyw'.indexOf(c) >= 0; }
    function matchVowel(p) {
      for (var k = 0; k < _VOW.length; k++) { var v = _VOW[k]; if (s.substr(p, v[0].length) === v[0]) return { glide:v[1], idx:v[2], next:p + v[0].length }; }
      return null;
    }
    function compose(onset, glide, idx) {
      var base = _EN_ROW[onset] || _EN_ROW[''];
      if (glide === 'y') { var yc = ({0:'a',1:'i',2:'u',3:'e',4:'o'})[idx], ys = _Y[yc] || ''; return onset === '' ? (_YV[yc] || base[idx]) : (((ys && onset === 't') ? 'テ' : (ys && onset === 'd') ? 'デ' : base[1]) + ys); }
      if (glide === 'w') { var wc = ({0:'a',1:'i',2:'u',3:'e',4:'o'})[idx]; return onset === '' ? (_WV[wc] || base[idx]) : (base[2] + (_W[wc] || '')); }
      return base[idx];
    }
    var i = 0, out = '', N = s.length;
    while (i < N) {
      var c = s.charAt(i), two = s.substr(i, 2);
      var isCons = (_EN_ROW[two] && two !== '') || DBL[two] || ('kgndtrlmbpshjfczv'.indexOf(c) >= 0);
      if (isCons) {
        var onsetKey, adv;
        if (_EN_ROW[two] && two !== '') { onsetKey = two; adv = 2; }
        else if (DBL[two]) { onsetKey = DBL[two]; adv = 2; }
        else { onsetKey = (c === 'c' ? 'k' : c === 'v' ? 'b' : c); adv = 1; }
        var after = i + adv;
        var wooNext = s.substr(after, 3) === 'woo';   // 「GILWOO·MINWOO」 — 자음 + woo 는 w 활음 음절이 아니라 앞 음절의 받침 + 우(ウ)
        //  「JINWON·GILWON·SAMWON」 — 받침 n·l·m 뒤의 w 도 다음 음절(원·완)의 첫소리다(놔·눠·뤄·뭐 는 이름에 없다). 첫소리 kw·gw·hw(권·관·황)는 그대로.
        var codaW = adv === 1 && i > 0 && (c === 'n' || c === 'l' || c === 'm') && s.charAt(after) === 'w';
        if (after < N && isNuc(s.charAt(after)) && !wooNext && !codaW) {
          var v = matchVowel(after);
          if (v) { var ok = (_EN_ROW[onsetKey] !== undefined) ? onsetKey : ''; out += compose(ok, v.glide, v.idx); i = v.next; continue; }
        }
        if (c === 'n' && s.charAt(i + 1) === 'g' && (!isNuc(s.charAt(i + 2)) || s.substr(i + 2, 3) === 'woo' || (s.charAt(i + 2) === 'w' && s.charAt(i - 1) !== 'i'))) { out += 'ン'; i += 2; continue; }   // 종성 ng(「DONGWOOK·DONGWON」의 ng 도 — 단 「MINGWAN」(민관)처럼 i 뒤는 n + gw)
        out += (_EN_CODA[onsetKey] !== undefined ? _EN_CODA[onsetKey] : (_EN_CODA[c] || '')); i += adv; continue;
      }
      if (isNuc(c)) { var v2 = matchVowel(i); if (v2) { out += compose('', v2.glide, v2.idx); i = v2.next; continue; } }
      i++;
    }
    return out;
  }
  function romajiToKana(str) {
    return String(str || '').trim().split(/\s+/).map(_romajiTok).join('');
  }
  // 팀 대표 태그 표시용 — 개인 순번 숫자만 제거하고 숙소 분류 문자(Y/K/G/S 등)는 유지.
  //   "DAあ-1Y" → "DAあ-Y" · "GFな-12K" → "GFな-K" · 접미 없는 코드(FAあ)는 그대로.
  //   ※레스토랑 명표·항공커버처럼 대표만 나오는 출력에서 "-1" 이 무의미해 숫자만 뺀다.
  function tagStripSeq(tag) {
    return String(tag == null ? '' : tag).replace(/-(\d+)([A-Za-z]*)$/, function (m, n, s) { return s ? '-' + s : ''; });
  }

  // ════ 통합 정산(메리트 ↔ 사이젠, Min 2026-12-24) — ops/hub/settle_joint.html ════
  //   지상비(b2bFees 와 같은 식) + 추가 비용(싱글·카트·가산/차감·손으로 넣은 줄)을 한 팀 한 줄로 만들고, 누가 내는지와 확인할 것을 가른다.
  //   원화 = 출발월 두 달 전 1일 하나은행 「현찰 살 때」 최초 회차(예: 6월 출발 → 4월 1일). 환율은 100엔당 원.
  //  그 환율을 실제로 가져올 날 = 기준일이 은행 휴무일(토·일·신정·삼일절·근로자의날)이면 직전 영업일(Min 2026-12-24 「직전 영업일 환율」).
  //   설·추석 연휴가 월말·월초에 걸리는 해는 사람이 화면에서 적용일을 고친다.
  function fxApplyDate(dep) {
    var b = fxBaseDate(dep); if (!b) return ''; var d = new Date(b + 'T00:00:00Z');
    var off = function () { var w = d.getUTCDay(); return w === 0 || w === 6 || /-(01-01|03-01|05-01)$/.test(d.toISOString().slice(0, 10)); };
    while (off()) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10);
  }
  function fxBaseDate(dep) {
    var m = /^(\d{4})-(\d{2})/.exec(String(dep == null ? '' : dep)); if (!m) return '';
    var n = +m[1] * 12 + (+m[2] - 1) - 2; return Math.floor(n / 12) + '-' + ('0' + (n % 12 + 1)).slice(-2) + '-01';
  }
  function yenToWon(yen, rate) { return (rate == null || !(+rate > 0)) ? null : Math.round((+yen || 0) * +rate / 100); }
  // 비고에서 「누가 내는가」 — 그 항목 낱말이 든 줄(줄바꿈·「 / 」로 나눔)만 본다. 'merit' 메리트가 받아 송금 · 'onsite' 손님이 현지 지불 · '' 표기 없음
  function payerFromRemark(remark, re) {
    var out = ''; String(remark == null ? '' : remark).split(/\r?\n|\s\/\s/).forEach(function (l) {
      if (out || !re.test(l)) return;
      if (/메리트\s*(?:에서\s*)?(?:지불|결제|청구|입금)|한국\s*(?:에서\s*)?(?:지불|결제|입금)|선납|(?:지불|입금|결제)\s*완료/.test(l)) out = 'merit';
      else if (/현지\s*(?:에서\s*)?(?:지불|결제|정산)/.test(l)) out = 'onsite';
    }); return out;
  }
  var JS_SINGLE_RE = /싱글|1인실|독실|독방|single/i, JS_CART_RE = /카트|전동|전기/;
  //  t = {dep,arr,nights,pax(청구 인원),listN,bookPax,accom,room_type,remark(현지비고),product}
  //  c = {prices:{숙소:1인 1박 싱글 단가}, cartFee, cart:[{date,qty}], solo:혼자 쓰는 방 수(배정이 끝난 팀만, 아니면 null), prepaid:선납 싱글 금액, extras:[settle_extras], saved:{single|cart: 사람이 정한 값}, manual:[손으로 넣은 줄], fx}
  // 정산에서 빼는 줄 — 60박을 넘으면 손님이 아니라 객실만 잡아 둔 것이다(2027-03 의 299박 1건, Min 2026-12-24 「정산에서 빼」). B2B 정산·통합 정산이 같이 쓴다. 뺀 줄은 화면에 행사번호로 적는다.
  function settleSkip(nights) { return +nights > 60; }
  // 홀수 인원인데 룸타입에 싱글이 없는 예약(2027~) — 트윈만으로는 1명이 남는다. 프로그램이 바꾸지 않고 메리트가 엠클릭 룸타입을 고친다(Min 2026-12-24).
  //   별장(「4인」「8인」)은 한 채를 함께 쓰므로 보지 않는다. 비고에 싱글이 적혀 있으면 그 요청을 따른다.
  function oddNoSingle(t) {
    var p = +t.pax || 0, s = String(t.room_type || ''); return !(t.mates && t.mates.ok) && roomTypeOn(t.dep) && p % 2 === 1 && !/싱글|single|シングル/i.test(s) && !/\d\s*인|person|트리플|triple/i.test(s) && !JS_SINGLE_RE.test(String(t.remark || ''));
  }
  // 팀 지정으로 묶인 팀은 합쳐서 본다 — 1인 팀도 다른 팀과 합쳐 짝수면 트윈이 맞다(Min 2026-12-24).
  //   list=[{event_seq,group,dep,arr,accom,pax,room_type,remark}] → {event_seq:{ok,pax}} (묶인 팀만). 일정이 달라도 되게 밤마다 센다.
  //   ok = 그 팀이 묵는 모든 밤에 묶음 인원이 짝수이거나 그 밤에 싱글로 잡힌 팀이 함께 있다. 남는 1명은 묶음에서 한 팀만 알린다(나머지는 ok).
  function groupMates(list) {
    var by = {}, out = {}, day = function (s) { return Math.round(Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 864e5); };
    (list || []).forEach(function (t) { if (t.group && t.dep && t.arr) { var k = t.group + '|' + (t.accom || ''); (by[k] = by[k] || []).push({ s: t.event_seq, p: +t.pax || 0, a: day(t.dep), b: day(t.arr), sg: /싱글|single|シングル/i.test(String(t.room_type || '')) || JS_SINGLE_RE.test(String(t.remark || '')) }); } });
    Object.keys(by).forEach(function (k) { var l = by[k]; if (l.length < 2) return; var bad = {};
      l.forEach(function (t) { bad[t.s] = []; var mx = 0; for (var n = t.a; n < t.b; n++) { var on = l.filter(function (x) { return x.a <= n && n < x.b; }), sum = on.reduce(function (z, x) { return z + x.p; }, 0); mx = Math.max(mx, sum); if (sum % 2 && !on.some(function (x) { return x.sg; })) bad[t.s].push(n); } out[t.s] = { ok: !bad[t.s].length, pax: mx }; });
      l.filter(function (t) { return !out[t.s].ok && t.p % 2; }).forEach(function (t) { if (l.some(function (x) { return x.p % 2 && !x.sg && x.s > t.s && bad[x.s].some(function (n) { return bad[t.s].indexOf(n) >= 0; }); })) out[t.s].ok = true; });
    });
    return out;
  }
  // 묶음에서 혼자 남은 사람끼리 짝짓기 — list=[{id,dep,arr,key}](key 가 같은 사람끼리) → [{host,mates:[…]}]
  //   한 사람이 묵는 모든 밤을 다른 사람들이 빈틈없이 채울 때만 짝을 짓는다(일정이 다르면 앞뒤로 두 사람이 이어서 채워도 된다). 하룻밤이라도 혼자면 짝짓지 않는다.
  function pairSolos(list) {
    var left = (list || []).slice().sort(function (a, b) { var la = Date.parse(a.arr) - Date.parse(a.dep), lb = Date.parse(b.arr) - Date.parse(b.dep); return lb - la || (a.dep < b.dep ? -1 : a.dep > b.dep ? 1 : 0); }), out = [];
    var fill = function (from, to, pool) { if (from === to) return []; for (var i = 0; i < pool.length; i++) { var x = pool[i]; if (x.dep !== from || x.arr > to) continue; var r = fill(x.arr, to, pool.filter(function (y) { return y !== x; })); if (r) return [x].concat(r); } return null; };
    while (left.length) { var h = left.shift(), m = fill(h.dep, h.arr, left.filter(function (x) { return x.key === h.key; })); if (m && m.length) { out.push({ host: h, mates: m }); left = left.filter(function (x) { return m.indexOf(x) < 0; }); } }
    return out;
  }
  function jointSettle(t, c) {
    c = c || {}; var issues = [], items = [], add = function (k) { if (issues.indexOf(k) < 0) issues.push(k); };
    var f = b2bFees(t.pax, t.nights, t.accom, t.dep, t.room_type, { remark: t.remark, product: t.product }), sv = c.saved || {};
    //  지상비(숙박)·송영비 — 자동 계산이 기본이고, 특이사항이 있는 팀은 사람이 고친 값(saved.lodge·transport)이 먼저다(Min 2026-12-24 「분리해서 기재해놓고 특이사항 발생 때는 그 부분을 수정」).
    //   고친 뒤 예약이 바뀌어 자동 계산값이 달라지면 baseStale — 옛 수정값이 조용히 남지 않게 한다.
    var fix = function (kind, qty, unit, auto) { var s = sv[kind], it = { kind: kind, qty: qty, unit: unit, amount: auto, auto: auto, payer: 'merit', note: '', saved: false }; if (!s) return it;
      it.saved = true; it.note = s.note || ''; if ((s.waived || s.qty != null || s.unit_price != null) && s.auto_amount != null && +s.auto_amount !== auto) add('baseStale'); if (s.waived) { it.waived = true; it.amount = 0; return it; }
      if (s.qty != null) it.qty = +s.qty; if (s.unit_price != null) it.unit = +s.unit_price; if (s.qty != null || s.unit_price != null) it.amount = Math.round((it.qty || 0) * (it.unit || 0)); return it; };
    var lod = fix('lodge', f.segs ? 1 : (t.pax || 0) * (t.nights || 0), f.segs ? f.lodge : f.rate || 0, f.lodge), trn = fix('transport', t.pax || 0, t.pax ? f.transport / t.pax : 0, f.transport), base = lod.amount + trn.amount;
    if (!(f.rate > 0) && !f.segs && !(lod.saved && (lod.amount > 0 || lod.waived))) add('rate'); if (!(t.nights > 0) || settleSkip(t.nights)) add('nights');
    if (f.check && !lod.saved) add('seg'); if (t.listN > 0 && t.bookPax > 0 && t.listN > t.bookPax) add('pax');
    var ex = c.extras || [], exSingle = ex.some(function (x) { return x.etype === '싱글차지' && x.is_add !== false; });
    var put = function (it, s) {   // 사람이 정한 값(saved)이 자동 값보다 먼저
      if (s) { it.saved = true; if (s.waived) { it.waived = true; it.amount = 0; items.push(it); return it; }
        if (s.qty != null) it.qty = +s.qty; if (s.unit_price != null) { it.unit = +s.unit_price; it.noPrice = false; } if (s.qty != null || s.unit_price != null) it.amount = Math.round((it.qty || 0) * (it.unit || 0)); if (s.payer) it.payer = s.payer; if (s.note) it.note = s.note; }
      if (it.noPrice) add('price'); if (!it.payer) add('payer'); items.push(it); return it;
    };
    // ① 싱글
    var rt = roomTypeSingles(t.room_type, t.pax, t.dep), rk = JS_SINGLE_RE.test(String(t.remark || '')) ? singlePlan(t.remark, t.pax, []) : null;
    var mk = /(?:싱글|1인실|독실)\s*(?:룸|객실)?\s*[:：]?\s*(\d{1,2})(?!\s*박)/.exec(String(t.remark || '')), need = 0, found = '';
    if (rt) { need = rt.kind === 'mixed' && mk ? +mk[1] : rt.n; found = 'type'; } else if (rk && rk.kind !== 'blocked') { need = mk ? +mk[1] : (rk.kind === 'all' ? t.pax : 0); found = 'remark'; }
    need = Math.min(need, t.pax || 0); var solo = c.solo == null ? null : +c.solo, fixed = !!(sv.single && (sv.single.qty != null || sv.single.waived));   // 사람이 수량을 정했거나 받지 않기로 한 팀만 수 확인에서 뺀다(내는 곳만 정한 것은 수를 확인한 것이 아니다)
    if (!exSingle || sv.single) {
      //  「싱글,트윈」은 3명(싱글1·트윈1)·4명(싱글2·트윈1)이면 답이 하나다. 5명부터는 몇 실인지 적혀 있어야 안다 — 안 적혔으면 방배정을 따르고, 방배정도 없거나 말이 안 되면 알린다.
      var many = rt && rt.kind !== 'all' && !mk && t.pax !== 3 && t.pax !== 4, odd = !found && oddNoSingle(t) && solo !== 0;
      if (many && !fixed) { if (solo > 0 && solo < t.pax && solo % 2 === t.pax % 2) need = solo; else add('singleMix'); }
      else if (found && solo != null && need !== solo && !fixed) add('singleCount');
      if (odd && !fixed) add('oddSingle');
      if (!found && solo > 0) { if (!fixed && !(odd && solo === 1)) add('singleExtra'); need = solo; found = 'room'; }
      if (found || sv.single) {
        var price = (c.prices || {})[t.accom], it = { kind: 'single', people: need, found: found, qty: need * (t.nights || 0), unit: price == null ? null : +price, noPrice: price == null, payer: payerFromRemark(t.remark, JS_SINGLE_RE) };
        if (!it.payer && found !== 'room') { it.payer = 'merit'; it.assumed = true; }   // 지불 표기가 없는 싱글 = 메리트 송금(Min 2026-12-24). 방 배정에서만 드러난 1인 1실은 받을지부터 정해야 하므로 비워 둔다
        it.amount = Math.round(it.qty * (it.unit || 0));
        if (c.prepaid > 0 && !(sv.single && (sv.single.qty != null || sv.single.unit_price != null))) { it.amount = Math.round(c.prepaid); it.payer = 'merit'; it.noPrice = false; it.prepaid = true; it.unit = null; }
        put(it, sv.single);
      }
    }
    // ② 전기카트 — 신청 표(cart_bookings)의 대수. 입국일·귀국일은 무료
    var cd = (c.cart || []).filter(function (x) { return +x.qty > 0; }), kind = cartRemarkKind(t.remark);
    if (!cd.length && !sv.cart) { if (kind === 'sure') add('cartNone'); }
    if (kind === 'maybe' && !cd.length && !sv.cart) add('cartCheck');
    if (cd.length || sv.cart) { var q = cd.reduce(function (n, x) { return n + (cartFreeDay({ dep: t.dep, arr: t.arr }, x.date) ? 0 : +x.qty); }, 0);
      put({ kind: 'cart', qty: q, unit: c.cartFee == null ? null : +c.cartFee, noPrice: c.cartFee == null, amount: Math.round(q * (+c.cartFee || 0)), payer: payerFromRemark(t.remark, JS_CART_RE) || 'onsite' }, sv.cart); }
    // ③ B2B 정산에 적은 가산/차감(그대로) ④ 손으로 넣은 줄
    var exSum = 0; ex.forEach(function (x) { var a = (x.is_add === false ? -1 : 1) * (+x.amount || 0); exSum += a; items.push({ kind: 'extra', id: x.id, label: x.etype, note: x.note || '', qty: 1, unit: a, amount: a, payer: 'merit' }); });
    (c.manual || []).forEach(function (x) { items.push({ kind: 'manual', id: x.id, label: x.label || '', note: x.note || '', qty: 1, unit: +x.amount || 0, amount: +x.amount || 0, payer: x.payer || '' }); if (!x.payer) add('payer'); });
    var sum = function (p) { return items.reduce(function (n, x) { return n + (!x.waived && (x.payer || '') === p ? x.amount : 0); }, 0); };
    var r = { rate: f.rate, segs: f.segs, full: f.full, lodge: lod.amount, transport: trn.amount, base: base, baseItems: [lod, trn], items: items, issues: issues, extra: sum('merit'), merit: base + sum('merit'), onsite: sum('onsite'), open: sum(''), b2b: f.lodge + f.transport + exSum };   // b2b = B2B 정산 화면의 금액(고친 값은 그 화면에 없다)
    r.won = yenToWon(r.merit, c.fx);
    r.sig = [t.pax, t.nights, lod.amount, trn.amount, items.map(function (x) { return x.kind + (x.label || '') + ':' + (x.waived ? 'x' : x.amount + (x.payer || '?')); }).join(','), r.merit, r.onsite, r.open, c.fx || ''].join('|');
    return r;
  }
  // 혼자 쓰는 사람 수 — rs=[{id,member_id,inventory_id,check_in,check_out}](한 팀의 배정). 전원 배정이 끝나지 않았으면 null(아직 모른다)
  //   byRoom = {객실: 배정들}을 주면 다른 팀과 함께 쓰는 방도 함께 쓰는 것으로 센다(묶인 팀끼리 트윈을 나눠 쓴다)
  function soloCount(rs, pax, byRoom) {
    var who = {}, alone = {}; (rs || []).forEach(function (x) { who[x.member_id] = 1; }); if (!(pax > 0) || Object.keys(who).length < pax) return null;
    rs.forEach(function (x) { if (!((byRoom && byRoom[x.inventory_id]) || rs).some(function (y) { return y.id !== x.id && y.inventory_id === x.inventory_id && y.check_in < x.check_out && x.check_in < y.check_out; })) alone[x.member_id] = 1; });
    return Object.keys(alone).length;
  }
  // 담당자가 고칠 것(금액 없이) — 특이 예약 감시의 「싱글·카트 확인」. 통합 정산과 같은 계산에서 고칠 수 있는 것만 골라낸다.
  //   sig = 확인함 도장에 남기는 값. 룸타입·인원·방 배정·카트·비고 가운데 하나라도 바뀌면 달라져서 다시 목록에 나온다(비고 원문은 저장하지 않는다).
  var FIELD_ISSUES = ['oddSingle', 'singleCount', 'singleExtra', 'singleMix', 'cartNone', 'cartCheck', 'pax', 'seg'];
  //   고칠 곳 — merit = 엠클릭(메리트), site = 이 시스템(방배정·전기카트)
  var FIELD_BY = { oddSingle: 'merit', singleMix: 'merit', cartCheck: 'merit', pax: 'merit', seg: 'merit', singleCount: 'site', singleExtra: 'site', cartNone: 'site' };
  function fieldCheck(t, c) {
    var j = jointSettle(t, { cart: c.cart, solo: c.solo, cartFee: 0, prices: {} }), is = FIELD_ISSUES.filter(function (k) { return j.issues.indexOf(k) >= 0; });
    var sg = j.items.filter(function (x) { return x.kind === 'single'; })[0], raw = [is.join(','), t.pax, t.mates ? t.mates.pax : '', t.listN, t.room_type || '', c.solo == null ? '' : c.solo, (c.cart || []).map(function (x) { return x.date + 'x' + x.qty; }).sort().join(','), t.remark || ''].join('|'), h = 5381;
    for (var i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
    return { issues: is, single: sg && sg.found !== 'room' ? sg.people : 0, solo: c.solo == null ? null : +c.solo, sig: h.toString(36) + raw.length.toString(36) };
  }
  // 확인 상태 — 양쪽 도장(sig)이 지금 계산과 같으면 done. 하나라도 옛 계산이면 changed(확인한 뒤 바뀜)
  function jointState(ck, sig) {
    var m = ck && ck.merit_sig, z = ck && ck.saizen_sig; if (!m && !z) return 'none'; if ((m && m !== sig) || (z && z !== sig)) return 'changed'; return m && z ? 'done' : m ? 'merit' : 'saizen';
  }

  // ── 비고의 팀 표기로 짝 예약 찾기 — teamPartners(예약들, 대표 생년을 주는 함수, {loose}) → (예약) => {hits:[예약], doubt:[이름]} ──
  //   비고에는 이름만 있으므로 동명이인·다른 방문을 걸러야 한다(2027년에 같은 이름의 대표가 여럿이다).
  //   · 자기 이름은 찾지 않는다. · 일정이 겹치는 예약이 먼저. 겹치지 않고 이틀 안으로 붙기만 했으면 그쪽 비고에도 이 팀이 적혀 있을 때만(loose=true 면 안 적혀 있어도).
  //   · 같은 때에 같은 이름의 다른 사람(생년이 다름)이 둘 이상이면 이 팀을 적은 쪽만. 그래도 가릴 수 없으면 묶지 않고 doubt 로 돌려준다.
  function teamPartners(list, birthOf, o) {
    var byRep = {}, byNo = {}, mk = {}, nm = function (b) { return String(b.rep_name || '').trim(); };
    (list || []).forEach(function (b) { mk[b.event_seq] = teamMarks(b.remark_local); if (nm(b)) (byRep[nm(b)] = byRep[nm(b)] || []).push(b); if (b.event_no) byNo[String(b.event_no).trim()] = b; });
    var gap = function (a, b) { return stayGap(a.dep_date, a.arr_date, b.dep_date, b.arr_date); };
    return function (b) {
      var m = mk[b.event_seq] || teamMarks(b.remark_local), out = [], doubt = [];
      var add = function (x) { if (x.event_seq !== b.event_seq && out.indexOf(x) < 0) out.push(x); };
      if (m.nos.length) { m.nos.forEach(function (n) { var x = byNo[n], g = x && gap(b, x); if (x && g != null && g <= TEAM_NEAR) add(x); }); return { hits: out, doubt: doubt }; }
      m.names.forEach(function (n) {
        if (n === nm(b)) return;
        var mutual = function (x) { var k = mk[x.event_seq]; return k.names.indexOf(nm(b)) >= 0 || (b.event_no && k.nos.indexOf(String(b.event_no).trim()) >= 0); };
        var c = (byRep[n] || []).filter(function (x) { var g = gap(b, x); return x.event_seq !== b.event_seq && g != null && g <= TEAM_NEAR; });
        var pool = c.filter(function (x) { return gap(b, x) < 0; }); if (!pool.length) pool = (o && o.loose) ? c : c.filter(mutual);
        var people = function (l) { var s = {}; l.forEach(function (x) { var y = birthOf(x); if (y) s[y] = 1; }); return Object.keys(s).length; };
        if (people(pool) > 1) { var t = pool.filter(mutual); if (t.length && people(t) <= 1) pool = t; else { doubt.push(n); return; } }
        pool.forEach(add);
      });
      return { hits: out, doubt: doubt };
    };
  }

  // ── 취소 뒤 묶음 정리 — rows=[{event_seq,team_group,team_group_rep,team_group_seq,arr}](묶음이 있는 줄 전부), today ──
  //   solo = 짝이 없어진 한 팀(표시를 지운다) · norep = 두 팀 이상 남았는데 대표가 없어진 묶음(seqs[0] 을 새 대표로). 이미 귀국한 팀은 건드리지 않는다.
  function groupTidy(rows, today) {
    var by = {}, out = { solo: [], norep: [] };
    (rows || []).forEach(function (r) { if (r.team_group) (by[r.team_group] = by[r.team_group] || []).push(r); });
    Object.keys(by).forEach(function (g) {
      var l = by[g]; if (l.some(function (r) { return !r.arr || String(r.arr).slice(0, 10) < today; })) return;
      if (l.length === 1) { out.solo.push(l[0].event_seq); return; }
      if (!l.some(function (r) { return r.team_group_rep; })) out.norep.push({ group: g, seqs: l.slice().sort(function (a, b) { return (a.team_group_seq == null ? 999 : a.team_group_seq) - (b.team_group_seq == null ? 999 : b.team_group_seq) || a.event_seq - b.event_seq; }).map(function (r) { return r.event_seq; }) });
    });
    return out;
  }

  // ── 팀 지정(手配書 묶음)된 팀의 방을 한 층으로 모으기 ──
  //   자동배정이 끝난 결과에서 **자리만 맞바꾼다** — 방 등급은 그대로, 방을 잃는 사람 없음, 수기·확정(fixed) 배정은 움직이지 않는다.
  //   ① 목표 층의 같은 등급 빈 방으로 옮기고 ② 없으면 그 방의 팀(묶음이 아닌 팀)을 다른 방으로 옮긴 뒤 들어간다.
  //   비켜 주는 팀은 자기 박수에 맞는 층(floors)에 있었으면 그 층들 안에서만 옮기고, 한 층에 있던 팀은 계속 한 층이다.
  //   o.rooms=[{id,floor}] · o.units=[{key,seq,grp,room,ci,co,floors:[맞는 층],fixed}] · o.typeOf(room,unit) · o.closed(roomId,ci,co)
  //   돌려주는 값 = { moves:{unit key: 새 방 id}, groups:n(층이 줄어든 묶음 수) }. 같은 입력이면 늘 같은 결과.
  function gatherTeamFloors(o) {
    var R = {}, U = {}, at = {}, byRoom = {}, bySeq = {}, G = {}, floorsAll = [];
    o.rooms.forEach(function (r) { if (r.floor > 0) { R[r.id] = r; if (floorsAll.indexOf(r.floor) < 0) floorsAll.push(r.floor); } });
    floorsAll.sort(function (a, b) { return b - a; });
    var list = o.units.filter(function (u) { return R[u.room]; });
    var cross = function (a, b) { return a.ci < b.co && b.ci < a.co; };
    list.forEach(function (u) { U[u.key] = u; at[u.key] = u.room; (byRoom[u.room] = byRoom[u.room] || []).push(u.key); (bySeq[u.seq] = bySeq[u.seq] || []).push(u.key); if (u.grp) (G[u.grp] = G[u.grp] || []).push(u); });
    // 같은 묶음이라도 이틀 넘게 떨어진 예약(같은 대표의 다른 방문)은 따로 본다
    Object.keys(G).forEach(function (g) { var l = G[g].slice().sort(function (a, b) { return a.ci < b.ci ? -1 : a.ci > b.ci ? 1 : a.seq - b.seq; }), end = null, n = 0; delete G[g];
      l.forEach(function (u) { if (end !== null && stayGap(l[0].ci, end, u.ci, u.co) > TEAM_NEAR) n++; if (end === null || u.co > end) end = u.co; (G[g + '#' + n] = G[g + '#' + n] || []).push(u); }); });
    var need = function (u) { return o.typeOf(R[u.room], u); }, T = {}; list.forEach(function (u) { T[u.key] = need(u); });
    var hit = function (rid, u, skip) { return (byRoom[rid] || []).filter(function (k) { return k !== u.key && !(skip && skip[k]) && cross(U[k], u); }); };
    var log = null;
    var put = function (k, rid) { var from = at[k]; if (from === rid) return; if (log) log.push([k, from]); byRoom[from].splice(byRoom[from].indexOf(k), 1); (byRoom[rid] = byRoom[rid] || []).push(k); at[k] = rid; };
    var back = function (n) { var L = log; log = null; while (L.length > n) { var e = L.pop(); put(e[0], e[1]); } log = L; };
    var roomsOf = function (f, u) { return o.rooms.filter(function (r) { return r.floor === f && o.typeOf(r, u) === T[u.key] && !o.closed(r.id, u.ci, u.co); }); };
    var floorAt = function (k) { return R[at[k]].floor; };
    var uniq = function (a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); };
    //  방 하나를 비우려면 그 방의 팀을 옮기고, 그 팀이 갈 방도 차 있으면 거기 팀을 또 옮긴다(DEPTH 단계까지). 하나라도 안 되면 전부 되돌린다.
    var DEPTH = o.depth || 3, steps = 0, lock = {};
    var liftable = function (k) { return !U[k].fixed && !U[k].grp && !lock[k]; };
    // 층 f 의 같은 등급 방에 u 를 넣는다. 옮긴 묶음 밖의 방 수, 못 넣으면 -1
    var placeOn = function (u, f, d) {
      var rs = roomsOf(f, u).filter(function (r) { return r.id !== at[u.key]; }), i, free = rs.filter(function (r) { return !hit(r.id, u).length; })[0];
      if (free) { put(u.key, free.id); lock[u.key] = 1; return 0; }
      if (d <= 0) return -1;
      var opt = rs.map(function (r) { return { r: r, b: hit(r.id, u) }; }).filter(function (x) { return x.b.length <= 3 && x.b.every(liftable); })
        .sort(function (a, b) { return a.b.length - b.b.length || Math.max.apply(null, b.b.map(function (k) { return U[k].seq; })) - Math.max.apply(null, a.b.map(function (k) { return U[k].seq; })); });   // 비켜 주는 방이 적은 쪽, 같으면 나중에 예약한 팀부터
      for (i = 0; i < opt.length; i++) {
        if (++steps > 4000) return -1;
        var n = log.length, was = Object.assign({}, lock), m = 0, ok = true;
        put(u.key, opt[i].r.id); lock[u.key] = 1;
        for (var j = 0; j < opt[i].b.length && ok; j++) { if (lock[opt[i].b[j]]) continue; var c = giveWay(opt[i].b[j], f, d - 1); if (c < 0) ok = false; else m += c; }
        if (ok) return m;
        back(n); lock = was;
      }
      return -1;
    };
    // 비켜 주는 방 k — 같은 팀이 한 층에 있던 팀이면 팀째로, 이미 갈라져 있던 팀이면 그 방만(갈라진 층 수가 늘지 않게) 옮긴다
    var giveWay = function (k, f, d) {
      var mates = bySeq[U[k].seq], here = mates.filter(function (x) { return floorAt(x) === f; }), others = uniq(mates.filter(function (x) { return floorAt(x) !== f; }).map(floorAt));
      var solo = here.length === 1, set = solo ? here : (others.length ? null : here), rule = U[k].floors || [], from = rule.indexOf(f) >= 0;
      if (!set) set = [k];
      if (!set.every(liftable)) return -1;
      var cand = (set.length === 1 && !solo) ? others.concat([f]) : uniq(others.concat(rule, from ? [] : floorsAll));
      if (from) cand = cand.filter(function (x) { return rule.indexOf(x) >= 0; });
      if (set.length === 1 && cand.indexOf(f) < 0) cand = [f].concat(cand);   // 같은 층의 다른 방이면 가장 좋다
      for (var q = 0; q < 2; q++) for (var i = 0; i < cand.length; i++) {   // 빈 방만으로 되는 층을 먼저, 그다음 또 비켜 달라고 한다
        if (q && d <= 0) break; if (set.length > 1 && cand[i] === f) continue;
        var n = log.length, was = Object.assign({}, lock), m = 0, ok = set.every(function (x) { var c = placeOn(U[x], cand[i], q ? d : 0); if (c < 0) return false; m += 1 + c; return true; });
        if (ok) return m; back(n); lock = was;
      }
      return -1;
    };
    var moveTo = function (u, f) { lock = {}; us0.forEach(function (x) { lock[x.key] = 1; }); steps = 0; return placeOn(u, f, DEPTH); }, us0 = [];
    var fixedN = 0;
    Object.keys(G).sort(function (a, b) { return Math.min.apply(null, G[a].map(function (u) { return u.seq; })) - Math.min.apply(null, G[b].map(function (u) { return u.seq; })); }).forEach(function (g) {
      var us = us0 = G[g], spread = function () { return uniq(us.map(function (u) { return floorAt(u.key); })).length; }, now = spread(); if (now < 2) return;
      var pin = uniq(us.filter(function (u) { return u.fixed; }).map(function (u) { return floorAt(u.key); }));
      var rule = uniq([].concat.apply([], us.map(function (u) { return u.floors || []; }))), cur = uniq(us.map(function (u) { return floorAt(u.key); }));
      var cand = pin.length ? pin : uniq(rule.concat(cur)), best = null;
      var attempt = function (f) { var moved = 0; us.forEach(function (u) { if (u.fixed || floorAt(u.key) === f) return; var r = moveTo(u, f); if (r > 0) moved += r; }); return moved; };
      cand.forEach(function (f, i) { log = []; var m = attempt(f), n = spread(), off = us.filter(function (u) { return (u.floors || []).length && u.floors.indexOf(floorAt(u.key)) < 0; }).length; back(0);
        if (n < now && (!best || n < best.n || (n === best.n && (off < best.off || (off === best.off && m < best.m))))) best = { f: f, n: n, off: off, m: m }; });
      if (best) { log = []; attempt(best.f); fixedN++; }
      log = null;
    });
    var moves = {}; list.forEach(function (u) { if (at[u.key] !== u.room) moves[u.key] = at[u.key]; });
    return { moves: moves, groups: fixedN };
  }

  // ── 출발 임박 취소 — 취소 이력(change_log entity='cancel_log')에서 취소한 날 기준 14일 안에 출발하고 아직 출발하지 않은 것만 ──
  //   같은 행사는 한 줄로 모은다(개인 취소 여러 명 = 인원 합, 팀 취소가 있으면 팀 취소). at = 가장 최근 취소 시각.
  var NEAR_CANCEL_DAYS = 14;
  function _jstDay(ts) { return new Date(+new Date(ts) + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  function _dayDiff(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function nearCancels(rows, today) {
    var by = {};
    (rows || []).forEach(function (r) {
      var c = r.changes || {}, dep = String(c.dep || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(dep) || !c.no || dep < today) return;
      var d = _dayDiff(_jstDay(r.changed_at), dep); if (d < 0 || d > NEAR_CANCEL_DAYS) return;
      var e = by[c.no] || (by[c.no] = { no: c.no, dep: dep, arr: String(c.arr || '').slice(0, 10), rep: c.rep || '', kind: 'person', pax: 0, names: [], rooms: [], at: '' });
      if (String(r.changed_at) > e.at) e.at = String(r.changed_at);
      if (c.kind === 'team') { if (e.kind !== 'team') { e.names = []; } e.kind = 'team'; e.pax = +c.pax || 0; if (c.rep) e.rep = c.rep; (c.rooms || []).forEach(function (x) { if (x.room) e.rooms.push(x.room); }); }
      else { if (e.kind !== 'team') { e.pax++; if (c.name) e.names.push(c.name); } if (c.room) e.rooms.push(c.room); }
    });
    return Object.keys(by).map(function (k) { var e = by[k]; e.rooms = e.rooms.filter(function (x, i) { return e.rooms.indexOf(x) === i; }).sort(); return e; })
      .sort(function (a, b) { return a.dep < b.dep ? -1 : a.dep > b.dep ? 1 : a.no < b.no ? -1 : 1; });
  }

  // ── 명단이 덜 찬 팀 — 예약 인원보다 들어온 이름이 적은, 오늘 이후 출발 팀(출발 빠른 순). 여행사 블럭·0명 예약은 뺀다 ──
  function rosterGaps(bookings, pax, today) {
    var n = {}; (pax || []).forEach(function (p) { if (String(p.name_kr || '').trim()) n[p.event_seq] = (n[p.event_seq] || 0) + 1; });
    return (bookings || []).filter(function (b) { return b.dep_date && String(b.dep_date).slice(0, 10) >= today && (+b.pax || 0) > 0 && !/블럭|블록|ブロック/.test(String(b.product_name || '')); })
      .map(function (b) { var h = n[b.event_seq] || 0; return { b: b, have: h, miss: (+b.pax || 0) - h, d: _dayDiff(today, String(b.dep_date).slice(0, 10)) }; })
      .filter(function (x) { return x.miss > 0; })
      .sort(function (a, b) { return a.d - b.d || b.miss - a.miss || a.b.event_seq - b.b.event_seq; });
  }

  // ── 엠클릭 「비고」에만 있고 「현지비고」에는 없는 현장 내용 ──
  //   비고는 「항공 묶음 번호 / 메모 / 메모」 꼴이다. 항공 묶음 번호·개별 항공·사전 좌석·결제·확인 메모는 메리트 내부 내용이라 돌려주지 않는다.
  //   cat = team 팀 · room 방 · cart 카트 · golf 골프 · meal 식사 · move 이동. 현지비고에 같은 종류가 이미 있으면 뺀다(팀은 이름이 모두 있어야).
  var RF_CATS = [['cart', /카트|전동카|전기카/], ['meal', /알레르기|알러지|식사|석식|조식|중식|채식|못\s?드|생일|케이크/], ['room', /싱글|1인실|독실|독방|트윈|더블|트리플|온돌|침대|별관|별채|별장|본관|\d+\s?층|[고저]층|옆방|같은\s?층|방\s?배정|룸\s?배정|객실|소보|아소\s?별장|돔하우스/],
    ['golf', /티오프|티업|같은\s?조|조\s?편성|앞뒤|라운딩|라운드|코스\s?변경|캐디|여성\s?티|시니어/], ['move', /픽업|샌딩|송영|차량|공항|따로\s?(?:도착|출발|이동)|후발|먼저\s?(?:도착|출발|귀국)|렌트|개별\s?이동/]];
  function remarkForField(remark, local) {
    var loc = String(local == null ? '' : local), out = [], nrm = function (x) { return String(x).replace(/[^0-9A-Za-z가-힣]/g, ''); }, lt = teamMarks(loc), ln = nrm(loc);
    String(remark == null ? '' : remark).split(/\r?\n|\/(?!\s*\d)/).forEach(function (part) {
      var t = part.trim(); if (!t || (ln && nrm(t) && ln.indexOf(nrm(t)) >= 0)) return;
      var tm = teamMarks(t);
      if (tm.names.length || tm.nos.length || tm.label) { if (!(tm.names.length ? tm.names.every(function (n) { return lt.names.indexOf(n) >= 0; }) : tm.nos.every(function (n) { return loc.indexOf(n) >= 0; }) && (tm.nos.length || lt.label))) out.push({ cat: 'team', text: t }); return; }
      for (var i = 0; i < RF_CATS.length; i++) if (RF_CATS[i][1].test(t)) { if (!RF_CATS[i][1].test(loc)) out.push({ cat: RF_CATS[i][0], text: t }); return; }
    });
    return out;
  }

  // ── 두 예약 사이의 날수 — 앞 예약 퇴실부터 뒤 예약 입실까지(0 = 퇴실일에 이어짐, 음수 = 겹침). 날짜가 없으면 null ──
  var TEAM_NEAR = 2;   // 이 날수까지 떨어진 두 예약만 같은 일정의 팀으로 본다(호텔 수~수 · 독채 목~목처럼 하루 이틀 어긋나는 것까지)
  function stayGap(dep1, arr1, dep2, arr2) {
    var d = function (x) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(x || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null; };
    var a1 = d(dep1), b1 = d(arr1), a2 = d(dep2), b2 = d(arr2);
    if (a1 == null || b1 == null || a2 == null || b2 == null) return null;
    return Math.max(a1, a2) - (a1 <= a2 ? b1 : b2);
  }

  // ── 현지비고의 팀 표기 읽기 — 「팀:A,B」「팀 A+B」「A, B 팀」「A팀+B팀」「270415-51 A 팀」 ──
  //   돌려주는 이름은 「이름처럼 생긴 말」일 뿐이다 — 쓰는 쪽이 같은 때의 대표자 이름과 대조해서만 묶는다.
  //   팀장·한팀·두팀·「팀에 블럭」처럼 팀이 다른 뜻인 줄은 읽지 않는다.
  var TM_SEP = /[,，、·・\/+＋&.\s_]+/;
  var TM_CUT = /\s*\/\s*(?=[^\/]*(?:신청|요청|희망|카트|사용|배정))/;   // 「A,B / 전동카트 신청」 — 뒤쪽 요청은 이름이 아니다
  function tmNames(txt, all) {   // all=true: 한 마디라도 이름이 아니면 버린다 · false: 이름이 아닌 말이 나오는 데까지만
    var out = [], ws = String(txt || '').split(TM_CUT)[0].replace(/[(（][^)）]*[)）]?/g, ' ').split(TM_SEP).filter(function (x) { return x && x !== '팀' && x !== '님'; });
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i].replace(/(님|씨)?팀?$/, '');
      if (!/^[가-힣]{2,4}$/.test(w)) { if (all) return []; break; }
      if (out.indexOf(w) < 0) out.push(w);
    }
    return out;
  }
  function teamMarks(remark) {
    var none = { names: [], nos: [], label: null }, s = String(remark == null ? '' : remark);
    if (s.indexOf('팀') < 0) return none;
    var ls = s.split(/\r?\n/), i, m, nm;
    for (i = 0; i < ls.length; i++) {   // ① 팀: … · 팀( … )
      m = ls[i].match(/팀\s*([:：(（])\s*(.+)/); if (!m) continue;
      var rest = (m[1] === '(' || m[1] === '（') ? m[2].split(/[)）]/)[0] : m[2];
      nm = tmNames(rest, false);
      var raw = rest.split(/[)）\/]/)[0].trim();
      if (nm.length || raw) return { names: nm, nos: [], label: nm.length ? nm.join(', ') : raw };
    }
    for (i = 0; i < ls.length; i++) {
      var l = ls[i].trim(); if (l.indexOf('팀') < 0) continue;
      m = l.match(/^팀\s+(.+)$/);        // ② 줄이 「팀 이름, 이름」
      if (m) { nm = tmNames(m[1], false); if (nm.length >= 2) return { names: nm, nos: [], label: nm.join(', ') }; }
      m = l.match(/^#?(\d{6}-\d+)\s*(.*?)팀(?:\s*입니다)?\s*\.?$/);   // ③ 행사번호 + 이름 + 팀
      if (m) { nm = tmNames(m[2], true); return { names: nm, nos: [m[1]], label: nm.join(', ') || m[1] }; }
      if (/팀\s*(?:입니다)?\s*\.?$/.test(l)) {   // ④ 줄이 「이름, 이름 팀」
        nm = tmNames(l.replace(/\s*(?:입니다)?\s*\.?$/, ''), true); if (nm.length >= 2) return { names: nm, nos: [], label: nm.join(', ') };
      }
    }
    return none;
  }

  // ── 운영팀 묶음 태그(대표코드 기준) ──────────────────────────────────
  //  base = 대표팀 tagStripSeq (예 "DRな-Y"). 묶은 팀은 대표코드를 공유하고 번호만 다르게.
  //   · 팀단위(手配書·夕食·航空カバー): 시설문자 '뒤' 번호  base+"1" → "DRな-Y1"
  //   · 개인(네임택): 시설문자 '앞' 번호(기존 개인태그 형식)  "DRな-Y" → "DRな-2Y"
  //  n=0/undefined 이면 번호 없이 base 그대로(묶이지 않은 단독 팀).
  function teamTagN(base, n) {
    base = String(base == null ? '' : base);
    return n ? base + String(n) : base;
  }
  function personTagN(base, n) {
    base = String(base == null ? '' : base);
    if (!n) return base;
    var m = base.match(/^(.*-)([A-Za-z])$/);   // ...-Y → 시설문자 앞에 번호 삽입
    return m ? m[1] + n + m[2] : base + '-' + n;
  }
  // 묶음 이름(team_group)이 대표팀 태그코드라, 같은 코드를 쓰는 '다른 시기의 묶음'과
  //  한 덩어리로 합쳐질 수 있다(F풀 코드 재사용·회원코드 재등장). 합쳐지면 순번이
  //  1,1,2,2,3,3 → 재부여 1..6 이 되어 한쪽이 Y2/Y4/Y6 로 밀린다(실제 발생).
  //  → 입국일 간격으로 실제 묶음을 갈라낸다. 한 묶음은 같은 여정이라 며칠 안에 모인다.
  //  members=[{event_seq, dep, …}] → 날짜순 클러스터 배열(원본 객체 유지).
  function groupClusters(members, gapDays) {
    var gap = (gapDays == null ? 45 : gapDays) * 86400000;
    var list = (members || []).slice().sort(function (a, b) {
      var ad = String(a.dep || ''), bd = String(b.dep || '');
      if (ad !== bd) return ad < bd ? -1 : 1;
      return String(a.event_seq || a.seq) < String(b.event_seq || b.seq) ? -1 : 1;
    });
    var out = [], cur = [];
    list.forEach(function (m) {
      if (!cur.length) { cur.push(m); return; }
      var prev = parseLocalDate(cur[cur.length - 1].dep), now = parseLocalDate(m.dep);
      if (!isNaN(prev) && !isNaN(now) && (now - prev) > gap) { out.push(cur); cur = [m]; }
      else cur.push(m);
    });
    if (cur.length) out.push(cur);
    return out;
  }
  // 대표(rep)가 2개 이상이면 = 서로 다른 묶음이 한 이름으로 합쳐진 것(확정 신호).
  //  각 팀을 '가장 가까운 대표'에게 붙여 정확히 갈라낸다(같은 달에 겹쳐도 동작).
  function splitByReps(members) {
    var list = (members || []).slice();
    var reps = list.filter(function (m) { return !!m.rep; });
    if (reps.length < 2) return [list];
    var buckets = reps.map(function (r) { return { rep: r, items: [] }; });
    list.forEach(function (m) {
      if (m.rep) { buckets.find(function (b) { return b.rep === m; }).items.push(m); return; }
      var best = 0, bd = Infinity;
      buckets.forEach(function (b, i) {
        var a = parseLocalDate(m.dep), c = parseLocalDate(b.rep.dep);
        var d = (isNaN(a) || isNaN(c)) ? Infinity : Math.abs(a - c);
        if (d < bd) { bd = d; best = i; }
      });
      buckets[best].items.push(m);
    });
    return buckets.map(function (b) { return b.items; }).filter(function (x) { return x.length; });
  }
  // 그 팀이 속한 클러스터만 돌려준다(없으면 전체).
  function clusterOf(members, seq, gapDays) {
    var s = String(seq);
    // ① 대표가 둘 이상이면 대표 기준으로 먼저 가른다(확정) ② 그다음 날짜 간격으로 한 번 더
    var cs = [];
    splitByReps(members).forEach(function (part) {
      groupClusters(part, gapDays).forEach(function (c) { cs.push(c); });
    });
    for (var i = 0; i < cs.length; i++) {
      for (var j = 0; j < cs[i].length; j++) {
        if (String(cs[i][j].event_seq != null ? cs[i][j].event_seq : cs[i][j].seq) === s) return cs[i];
      }
    }
    return members || [];
  }

  // 그룹 내 팀 정렬: 대표 먼저, 그다음 (출발일 dep, event_seq) 오름차순. 팀번호=인덱스+1.
  //   teams=[{event_seq, dep}], repSeq=대표 event_seq. 원본 불변(새 배열 반환).
  function orderGroup(teams, repSeq) {
    var rs = String(repSeq == null ? '' : repSeq);
    return teams.slice().sort(function (a, b) {
      var ar = (String(a.event_seq) === rs) ? 0 : 1, br = (String(b.event_seq) === rs) ? 0 : 1;
      if (ar !== br) return ar - br;
      var ad = String(a.dep || ''), bd = String(b.dep || '');
      if (ad !== bd) return ad < bd ? -1 : 1;
      return String(a.event_seq) < String(b.event_seq) ? -1 : 1;
    });
  }

  // ── 공항 코드(IATA) ── 차량 배차표·인쇄물은 「인천 → 구마모토」 대신 **ICN-KMJ** 로 짧게 쓴다.
  //   엠클릭은 한글 지명으로 내려온다(인천·김해·청주 / 구마모토·후쿠오카).
  var AIRPORT = {
    '인천': 'ICN', '서울': 'ICN', '김해': 'PUS', '부산': 'PUS', '청주': 'CJJ', '대구': 'TAE', '제주': 'CJU',
    '구마모토': 'KMJ', '후쿠오카': 'FUK', '나리타': 'NRT', '하네다': 'HND', '오사카': 'KIX', '간사이': 'KIX'
  };
  function airportCode(name) {
    var s = String(name == null ? '' : name).trim();
    if (!s) return '';
    if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();   // 이미 코드면 그대로
    return AIRPORT[s] || s;                                 // 모르는 지명은 원문 유지
  }
  // ── 인쇄물 표기 단일 진실원 (Min 2026-08) ─────────────────────────────────
  //  같은 팀을 세 인쇄물(네임택·航空カバー·차량 배차표)에서 보는데 공항 이름이 서로 달랐다
  //  (ICN / ソウル / 仁川空港). 매핑을 여기 한 곳에 두고 **형식만 골라 쓴다**.
  //   'code' = ICN·PUS (네임택 — 손님 가방에 다는 것, 국제 표준 코드)
  //   'city' = ソウル·釜山 (航空カバー — 현장 손글씨와 같은 표기)
  //   'full' = 仁川空港·金海空港 (차량 배차표 — 기사·미팅 담당이 실제로 가는 곳)
  var AIRPORT_JA = {
    ICN: { city: 'ソウル', full: '仁川空港' }, GMP: { city: 'ソウル', full: '金浦空港' },
    PUS: { city: '釜山',   full: '金海空港' }, CJU: { city: '済州',   full: '済州空港' },
    TAE: { city: '大邱',   full: '大邱空港' }, CJJ: { city: '清州',   full: '清州空港' },
    KMJ: { city: '熊本',   full: '熊本空港' }, FUK: { city: '福岡',   full: '福岡空港' },
    NGS: { city: '長崎',   full: '長崎空港' }, OIT: { city: '大分',   full: '大分空港' },
    KOJ: { city: '鹿児島', full: '鹿児島空港' }
  };
  function airportLabel(v, style) {
    var c = airportCode(v); if (!c) return '';
    if (style === 'code' || !style) return c;
    var e = AIRPORT_JA[c]; if (!e) return c;
    return e[style] || c;
  }
  //  숙소 구분색 — 태그코드 끝 글자(Y·K·G·S) 기준. 세 인쇄물이 같은 색을 써야
  //  담당자가 종이를 바꿔 봐도 같은 숙소로 읽힌다.
  var ACCOM_COLOR = { Y: '#000000', K: '#5B21B6', G: '#065F46', S: '#92400E' };
  var ACCOM_COLOR_FALLBACK = '#1A2540';
  function accomPrefix(accom) {
    var a = String(accom || '');
    if (a.indexOf('쿠주') >= 0) return 'K';
    if (a.indexOf('간지') >= 0 || a.indexOf('ガーン') >= 0) return 'G';
    if (a.indexOf('시즈') >= 0) return 'S';
    return a ? 'Y' : '';
  }
  //  숙소명 또는 접두문자(Y/K/G/S) 어느 쪽을 줘도 같은 색을 돌려준다.
  function accomColor(v) {
    var k = String(v || '').trim();
    if (ACCOM_COLOR[k]) return ACCOM_COLOR[k];
    return ACCOM_COLOR[accomPrefix(k)] || ACCOM_COLOR_FALLBACK;
  }

  // 구간 표기 — 「ICN-KMJ」. 한쪽이 비면 있는 쪽만.
  function routeCode(from, to) {
    var a = airportCode(from), b = airportCode(to);
    return (a && b) ? (a + '-' + b) : (a || b || '');
  }

  // 영문 성명 → {sur, given} 가타카나(성=첫 토큰·관용보정, 명=나머지 토큰 각각 변환 후 결합)
  function nameYomiEn(nameEn) {
    var s = String(nameEn || '').trim();
    if (!s) return { sur: '', given: '' };
    var parts = s.split(/\s+/);
    var surTok = parts[0].toLowerCase().replace(/[^a-z]/g, '');
    var sur = _SUR_EN[surTok] || _romajiTok(parts[0]);
    var given = parts.slice(1).map(_romajiTok).join('');
    return { sur: sur, given: given };
  }

  // ── 弥生会計 取込用 仕訳(Min 2026-12-01 「일본 관리 담당들은 야요이 카이케를 사용」) ──
  //  settle_report 월보 → 仕訳日記帳 1행 분개(識別フラグ 2000 · 25열 A〜Y · 머리글 없음).
  //  매출 = 売掛金 / 売上高(税込経理 · 세율별 税区分 · 소비세 = 보고서와 같은 값 — 다시 계산하지 않는다),
  //  입금 = 現金·카드·기타 / 売掛金(対象外). 음수는 차대를 바꿔 양수로 쓴다.
  //  세율이 둘 이상인 달은 날짜별 세율 나눔(d.by_rate)이 있으면 날마다, 없으면 달 끝 날짜로 세율별 1줄(경고).
  //  계정·세구분 문자열은 회사의 弥生 설정에 맞춰야 한다 — 기본값은 弥生 표준 이름, 경리와 시험 가져오기로 확인한다.
  var YAYOI_DEFAULTS = {
    ar: '売掛金', arSub: '', sales: '売上高', salesSub: '',
    cash: '現金', cashSub: '', card: '未収入金', cardSub: '', other: '普通預金', otherSub: '',
    tax10: '課税売上込10%', tax8: '課税売上込軽減8%', taxEx: '非課売上', taxOut: '対象外',
    memo: '現場'
  };
  function _yN(v) { var n = Number(v); return isFinite(n) ? Math.round(n) : 0; }
  function _yDate(ds) { return String(ds || '').slice(0, 10).replace(/-/g, '/'); }
  function yayoiTaxKubun(cls, rate, cfg) {
    cfg = cfg || YAYOI_DEFAULTS;
    var c = cls || 'taxable', r = Number(rate);
    if (c === 'taxable') { if (r === 10) return cfg.tax10; if (r === 8) return cfg.tax8; return ''; }
    if (c === 'exempt') return cfg.taxEx;
    return cfg.taxOut;
  }
  function _yRow(date, dAcct, dSub, dTax, dAmt, dTaxAmt, cAcct, cSub, cTax, cAmt, cTaxAmt, memo) {
    return ['2000', '', '', date, dAcct, dSub, '', dTax, dAmt, dTaxAmt, cAcct, cSub, '', cTax, cAmt, cTaxAmt, memo, '', '', '0', '', '', '0', '0', 'no'];
  }
  function yayoiJournal(rep, opt) {
    var cfg = {}, k;
    for (k in YAYOI_DEFAULTS) cfg[k] = YAYOI_DEFAULTS[k];
    if (opt) for (k in opt) if (Object.prototype.hasOwnProperty.call(YAYOI_DEFAULTS, k) && opt[k] != null) cfg[k] = String(opt[k]).trim();
    rep = rep || {};
    var days = rep.days || [], groups = (rep.by_rate || []).filter(function (b) { return _yN(b.gross) !== 0 || _yN(b.tax) !== 0; });
    var perDay = days.some(function (d) { return Array.isArray(d.by_rate); });
    var mode = (perDay || groups.length <= 1) ? 'daily' : 'monthly';
    var rows = [], warn = [], chk = { gross: 0, tax: 0, pay: 0 }, badRate = {};
    function sale(ds, cls, rate, g, t, memoTail) {
      g = _yN(g); t = _yN(t); if (!g && !t) return;
      var kb = yayoiTaxKubun(cls, rate, cfg);
      if (!kb) { badRate[cls + ' ' + rate] = 1; kb = cfg.tax10; }
      var rl = (cls || 'taxable') === 'taxable' ? (Number(rate) + '%') : (cls === 'exempt' ? '非課税' : '対象外');
      var memo = cfg.memo + '売上 ' + rl + ' ' + memoTail;
      chk.gross += g; chk.tax += t;
      if (g >= 0) rows.push(_yRow(_yDate(ds), cfg.ar, cfg.arSub, cfg.taxOut, g, 0, cfg.sales, cfg.salesSub, kb, g, t, memo));
      else rows.push(_yRow(_yDate(ds), cfg.sales, cfg.salesSub, kb, -g, -t, cfg.ar, cfg.arSub, cfg.taxOut, -g, 0, memo));
    }
    function pay(ds, acct, sub, label, a) {
      a = _yN(a); if (!a) return;
      chk.pay += a;
      var memo = cfg.memo + '入金 ' + label + ' ' + _yDate(ds);
      if (a > 0) rows.push(_yRow(_yDate(ds), acct, sub, cfg.taxOut, a, 0, cfg.ar, cfg.arSub, cfg.taxOut, a, 0, memo));
      else rows.push(_yRow(_yDate(ds), cfg.ar, cfg.arSub, cfg.taxOut, -a, 0, acct, sub, cfg.taxOut, -a, 0, memo));
    }
    var g0 = groups[0] || { cls: 'taxable', rate: 10 };
    if (mode === 'daily') {
      days.forEach(function (d) {
        if (Array.isArray(d.by_rate)) d.by_rate.forEach(function (b) { sale(d.d, b.cls, b.rate, b.gross, b.tax, _yDate(d.d)); });
        else sale(d.d, g0.cls, g0.rate, d.gross, d.tax, _yDate(d.d));
        var c = _yN(d.cash), cd = _yN(d.card), o = _yN(d.pay) - c - cd;
        pay(d.d, cfg.cash, cfg.cashSub, '現金', c);
        pay(d.d, cfg.card, cfg.cardSub, 'カード', cd);
        pay(d.d, cfg.other, cfg.otherSub, 'その他', o);
      });
    } else {
      var to = (rep.range && rep.range.to) || (days.length ? days[days.length - 1].d : '');
      var ym = String(to).slice(0, 7);
      groups.forEach(function (b) { sale(to, b.cls, b.rate, b.gross, b.tax, ym.slice(0, 4) + '年' + Number(ym.slice(5, 7)) + '月分'); });
      days.forEach(function (d) {
        var c = _yN(d.cash), cd = _yN(d.card), o = _yN(d.pay) - c - cd;
        pay(d.d, cfg.cash, cfg.cashSub, '現金', c);
        pay(d.d, cfg.card, cfg.cardSub, 'カード', cd);
        pay(d.d, cfg.other, cfg.otherSub, 'その他', o);
      });
      warn.push('monthly');
    }
    Object.keys(badRate).forEach(function (x) { warn.push('rate:' + x); });
    return { rows: rows, mode: mode, check: chk, warn: warn, cfg: cfg };
  }
  function yayoiCsv(rows) {
    return (rows || []).map(function (r) {
      return r.map(function (v) {
        var s = v == null ? '' : String(v);
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n') + ((rows && rows.length) ? '\r\n' : '');
  }
  // Shift_JIS(Windows-31J) 바이트 — 브라우저·Node 의 TextDecoder('shift_jis') 로 역표를 한 번 만든다(새 라이브러리 없이).
  var _sjisMap = null;
  function _sjisBuild() {
    var m = {}, dec = new TextDecoder('shift_jis'), a, b, ch;
    for (a = 0xA1; a <= 0xDF; a++) { ch = dec.decode(Uint8Array.of(a)); if (ch.length === 1 && ch !== '�') m[ch] = [a]; }
    for (a = 0x81; a <= 0xFC; a++) {
      if (a > 0x9F && a < 0xE0) continue;
      for (b = 0x40; b <= 0xFC; b++) {
        if (b === 0x7F) continue;
        ch = dec.decode(Uint8Array.of(a, b));
        if (ch.length === 1 && ch !== '�' && !m[ch]) m[ch] = [a, b];
      }
    }
    //  복호 표에는 전각꼴(～ －)만 나온다 — 일본어 입력기(Mac·스마트폰)가 넣는 다른 코드의 같은 글자도 같은 바이트로 보낸다(재검수 2026-12-06 — ? 로 나가 과목 이름이 어긋났다)
    var alias = { '\u301C': '\uFF5E', '\u2212': '\uFF0D', '\u2016': '\u2225', '\u00A2': '\uFFE0', '\u00A3': '\uFFE1', '\u00AC': '\uFFE2', '\u2014': '\u2015' }, k;
    for (k in alias) if (!m[k] && m[alias[k]]) m[k] = m[alias[k]];
    return m;
  }
  function sjisEncode(str) {
    if (!_sjisMap) _sjisMap = _sjisBuild();
    var out = [], bad = [], s = String(str || ''), i, ch, cp, e;
    for (i = 0; i < s.length; i++) {
      cp = s.codePointAt(i); ch = String.fromCodePoint(cp); if (cp > 0xFFFF) i++;
      if (cp < 0x80) { out.push(cp); continue; }
      e = _sjisMap[ch];
      if (e) { out.push(e[0]); if (e.length > 1) out.push(e[1]); }
      else { out.push(0x3F); if (bad.indexOf(ch) < 0) bad.push(ch); }
    }
    return { bytes: Uint8Array.from(out), bad: bad };
  }

  return {
    looksMember: looksMember,
    YAYOI_DEFAULTS: YAYOI_DEFAULTS,
    yayoiTaxKubun: yayoiTaxKubun,
    yayoiJournal: yayoiJournal,
    yayoiCsv: yayoiCsv,
    sjisEncode: sjisEncode,
    isMember: isMember,
    ACCOM_LABEL: ACCOM_LABEL,
    accomLabel: accomLabel,
    roomTypeLabel: roomTypeLabel,
    zoneLabel: zoneLabel,
    roomNoLabel: roomNoLabel,
    gradeLabel: gradeLabel,
    fmtDate: fmtDate,
    parseFlexDate: parseFlexDate, SHEET_FIX_MS: SHEET_FIX_MS,
    parseLocalDate: parseLocalDate,
    overlaps: overlaps,
    nightsBetween: nightsBetween,
    accomRate: accomRate,
    b2bFullRemit: b2bFullRemit,
    b2bSegments: b2bSegments,
    b2bFees: b2bFees,
    accomFromProduct: accomFromProduct,
    isLocalBooking: isLocalBooking,
    saleTypeFromProduct: saleTypeFromProduct,
    roomTypeSingles: roomTypeSingles, roomTypeAnnex: roomTypeAnnex, ROOMTYPE_ANNEX_RE: ROOMTYPE_ANNEX_RE, ROOMTYPE_FROM: ROOMTYPE_FROM, roomTypeOn: roomTypeOn, compactRequest: compactRequest, compactSplit: compactSplit,
    PARTNER_BRANDS: PARTNER_BRANDS,
    partnerGrp: partnerGrp,
    partnerImportRows: partnerImportRows, partnerPlanRows: partnerPlanRows, partnerImportProducts: partnerImportProducts,
    partnerBrand: partnerBrand,
    partnerBrandDef: partnerBrandDef, partnerBrandRef: partnerBrandRef,
    partnerFormParse: partnerFormParse, partnerLgcParse: partnerLgcParse, partnerLgcIsSheet: partnerLgcIsSheet, partnerFormMatch: partnerFormMatch,
    partnerLabel: partnerLabel,
    agencyLabel: agencyLabel,
    partnerSegment: partnerSegment,
    partnerAgency: partnerAgency,
    lgcNo: lgcNo, partnerLgcNorm: partnerLgcNorm,
    partnerNightType: partnerNightType, partnerGolfType: partnerGolfType, partnerDayType: partnerDayType, partnerGolfDay: partnerGolfDay, dinnerTablePlan: dinnerTablePlan, dinnerTableUse: dinnerTableUse, invCodeNorm: invCodeNorm, invNumText: invNumText, menuImportPlan: menuImportPlan, mealHints: mealHints, memberImportPlan: memberImportPlan, MEMBER_CLASSES: MEMBER_CLASSES, invImportRows: invImportRows, invImportCheck: invImportCheck, invScanFind: invScanFind, partnerQuote: partnerQuote,
    partnerRateRows: partnerRateRows, partnerRateCands: partnerRateCands, partnerPrice: partnerPrice,
    PARTNER_TRAVEL_MIN: PARTNER_TRAVEL_MIN, PARTNER_BUS_MIN: PARTNER_BUS_MIN, PARTNER_POINTS: PARTNER_POINTS,
    partnerAliasList: partnerAliasList, partnerFindNames: partnerFindNames, partnerRemarkPlan: partnerRemarkPlan,
    partnerVehiclePlan: partnerVehiclePlan, partnerLegPlan: partnerLegPlan, partnerGolfChange: partnerGolfChange, partnerChgNext: partnerChgNext, partnerChgRebase: partnerChgRebase, partnerDispDiff: partnerDispDiff, partnerRouteOf: partnerRouteOf, partnerLegOf: partnerLegOf,
    partnerHotelList: partnerHotelList, partnerGenderMF: partnerGenderMF, partnerCountryCode: partnerCountryCode,
    partnerRoomSlots: partnerRoomSlots, partnerRoomLabel: partnerRoomLabel, partnerRooming: partnerRooming, partnerGolfGroups: partnerGolfGroups, partnerFormPins: partnerFormPins, partnerFlightFix: partnerFlightFix,
    nmCodeConflict: nmCodeConflict,
    weekday: weekday,
    mdWdSpan: mdWdSpan,
    ymLabel: ymLabel,
    mdWd: mdWd,
    isWeekendDay: isWeekendDay,
    JP_HOLIDAYS: JP_HOLIDAYS,
    isJpHoliday: isJpHoliday,
    isNonWorkday: isNonWorkday,
    golfRows: golfRows, KOGEN_CLOSED: KOGEN_CLOSED, kogenClosed: kogenClosed,
    usesYamanamiCC: usesYamanamiCC,
    PLACE_ITEMS: PLACE_ITEMS,
    OFFSITE_PLACES: OFFSITE_PLACES,
    roomPlaceKeys: roomPlaceKeys,
    placeInScope: placeInScope,
    TEE_FIRST: TEE_FIRST,
    TEE_STEP: TEE_STEP,
    TEE_LAST: TEE_LAST,
    teeSlots: teeSlots,
    splitTeam: splitTeam,
    wantsElectricCart: wantsElectricCart,
    cartRemarkKind: cartRemarkKind,
    GOLF_COURSES: GOLF_COURSES,
    nextStartCourse: nextStartCourse,
    TAX_RATE: TAX_RATE,
    TAX_ROUNDING: TAX_ROUNDING,
    TAX_OPTIONS: TAX_OPTIONS,
    TAX_LABELS: TAX_LABELS,
    taxRound: taxRound,
    taxIncluded: taxIncluded,
    netOf: netOf,
    taxKey: taxKey,
    taxParse: taxParse,
    lineGross: lineGross,
    taxByRate: taxByRate, chargeName: chargeName,
    taxLabel: taxLabel,
    buildRounding: buildRounding,
    cartFreeDay: cartFreeDay,
    singlePlan: singlePlan,
    singleCount: singleCount,
    singleTentative: singleTentative,
    singleOnsite: singleOnsite,
    singleRequested: singleRequested,
    cartPlan: cartPlan,
    cartQtyFromRemark: cartQtyFromRemark,
    parseCartNos: parseCartNos,
    allocCartNos: allocCartNos,
    NM_PREFIX: NM_PREFIX,
    NM_KANA: NM_KANA,
    NM_POOL: NM_POOL,
    nmIdxToCode: nmIdxToCode,
    nmCodeToIdx: nmCodeToIdx,
    nmSpreadIdx: nmSpreadIdx,
    originPort: originPort,
    isPus: isPus,
    FLOOR_FIXED: FLOOR_FIXED,
    FLOOR_FLEX: FLOOR_FLEX,
    allowedFloors: allowedFloors,
    mealGoneCount: mealGoneCount,
    BASE_DINNER: BASE_DINNER,
    baseDinner: baseDinner,
    BASE_DINNER_KO: BASE_DINNER_KO,
    baseDinnerKo: baseDinnerKo,
    AREA_TREE: AREA_TREE,
    areaKids: areaKids,
    AREA_PARENT: AREA_PARENT,
    areaExpand: areaExpand,
    areaAllowed: areaAllowed,
    MEAL_OFFSITE: MEAL_OFFSITE,
    mealOffsite: mealOffsite,
    mealPlan: mealPlan,
    hangulToKana: hangulToKana, repIndex: repIndex, teamGroupLabel: teamGroupLabel,
    nameYomi: nameYomi,
    romajiToKana: romajiToKana,
    nameYomiEn: nameYomiEn,
    AIRPORT: AIRPORT,
    airportCode: airportCode,
    routeCode: routeCode,
    AIRPORT_JA: AIRPORT_JA,
    airportLabel: airportLabel,
    ACCOM_COLOR: ACCOM_COLOR,
    accomPrefix: accomPrefix,
    accomColor: accomColor,
    tagStripSeq: tagStripSeq,
    teamTagN: teamTagN,
    personTagN: personTagN,
    orderGroup: orderGroup,
    teamMarks: teamMarks,
    settleSkip: settleSkip,
    soloCount: soloCount,
    fieldCheck: fieldCheck,
    FIELD_ISSUES: FIELD_ISSUES,
    FIELD_BY: FIELD_BY,
    oddNoSingle: oddNoSingle,
    groupMates: groupMates,
    pairSolos: pairSolos,
    fxBaseDate: fxBaseDate,
    fxApplyDate: fxApplyDate,
    yenToWon: yenToWon,
    payerFromRemark: payerFromRemark,
    jointSettle: jointSettle,
    jointState: jointState,
    teamPartners: teamPartners,
    groupTidy: groupTidy,
    nearCancels: nearCancels,
    NEAR_CANCEL_DAYS: NEAR_CANCEL_DAYS,
    rosterGaps: rosterGaps,
    remarkForField: remarkForField,
    gatherTeamFloors: gatherTeamFloors,
    stayGap: stayGap,
    TEAM_NEAR: TEAM_NEAR,
    groupClusters: groupClusters,
    splitByReps: splitByReps,
    clusterOf: clusterOf,
    isHouseStaff: isHouseStaff,
    BK_PORTS: BK_PORTS,
    BK_NIGHTS: BK_NIGHTS,
    BK_FACS: BK_FACS,
    bookingRow: bookingRow,
    bookingStats: bookingStats,
    pdfFromJpegs: pdfFromJpegs
  };
});
