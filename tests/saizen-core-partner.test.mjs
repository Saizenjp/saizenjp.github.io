// 자회사 상품(구마모토 시내호텔·트라이얼 리조트) — 상품명 → brand · 숙박 구간(SQL 159, Min 2026-10-30)
//  별도 원장 partner_bookings 에 들어갈 팀의 판정과 콤보 상품의 구간 산출을 고정한다. 야마나미 판정(accomFromProduct)은 불변.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');

test('partnerBrand — 구마모토 시내(한/일/영) · 트라이얼(가정 표기) · 그 외는 빈값, 야마나미 판정은 그대로', () => {
  assert.equal(C.partnerBrand('[5박 6일] 구마모토 시내호텔 3박 + 야마나미리조트 2박'), 'kumamoto');   // 실제 상품명(2026-10)
  assert.equal(C.partnerBrand('구마모토시내 호텔 2박'), 'kumamoto');
  assert.equal(C.partnerBrand('熊本市内ホテル 3泊'), 'kumamoto');
  assert.equal(C.partnerBrand('[7박 8일] 트라이얼 리조트 7박'), 'trial');
  assert.equal(C.partnerBrand('トライアルリゾート 4泊'), 'trial');
  assert.equal(C.partnerBrand('Trial Resort 3 nights'), 'trial');
  assert.equal(C.partnerBrand('야마나미CC 골프 투어 "장기숙박형 별장전용"'), '');
  assert.equal(C.partnerBrand('[7박 8일] 야마나미리조트 7박'), '');
  assert.equal(C.partnerBrand('구마모토 공항 송영'), '');          // 「시내」가 없으면 자회사 상품이 아니다(공항 지명 오탐 방지)
  assert.equal(C.partnerBrand(''), ''); assert.equal(C.partnerBrand(null), '');
  // 콤보는 양쪽 원장: 자회사 brand 와 야마나미 숙소가 둘 다 참
  const combo = '[5박 6일] 구마모토 시내호텔 3박 + 야마나미리조트 2박';
  assert.equal(C.accomFromProduct(combo), '야마나미리조트');
  assert.equal(C.accomFromProduct('[7박 8일] 트라이얼 리조트 7박'), '');   // 단독 상품은 bookings 에 안 들어간다(종전과 같음)
  assert.deepEqual(C.PARTNER_BRANDS.map(b => b.key), ['kumamoto', 'trial', 'malaysia']);
  assert.equal(C.partnerLabel('kumamoto', 'ko'), '구마모토 시내 상품');
  assert.equal(C.partnerLabel('trial', 'ja'), 'トライアルリゾート商品');
  assert.equal(C.partnerLabel('kumamoto', 'en', true), 'Kumamoto city');
  assert.equal(C.partnerLabel('bogus', 'ko'), 'bogus');
});

test('partnerSegment — 콤보는 상품명 「N박」과 순서로 자회사 구간을 자른다(앞/뒤/가운데), 단독은 전체 기간', () => {
  // 실제 상품명: 구마모토 3박이 앞 → 입국일부터 3박, 그 뒤 야마나미 2박
  assert.deepEqual(C.partnerSegment('[5박 6일] 구마모토 시내호텔 3박 + 야마나미리조트 2박', '2026-10-01', '2026-10-06'),
    { from: '2026-10-01', to: '2026-10-04', nights: 3, sure: true, pos: 'first' });
  // 뒤에 오면 귀국일에서 거꾸로
  assert.deepEqual(C.partnerSegment('[7박 8일] 야마나미리조트 4박 + 구마모토 시내호텔 3박', '2026-10-01', '2026-10-08'),
    { from: '2026-10-05', to: '2026-10-08', nights: 3, sure: true, pos: 'last' });
  // 가운데(3구간)
  assert.deepEqual(C.partnerSegment('야마나미리조트 2박 + 트라이얼 리조트 3박 + 간지호텔 2박', '2026-11-01', '2026-11-08'),
    { from: '2026-11-03', to: '2026-11-06', nights: 3, sure: true, pos: 'mid' });
  // 단독 상품 = 예약 기간 전체
  assert.deepEqual(C.partnerSegment('[7박 8일] 트라이얼 리조트 7박', '2026-10-01', '2026-10-08'),
    { from: '2026-10-01', to: '2026-10-08', nights: 7, sure: true, pos: 'all' });
  // 월 경계도 날짜 문자열 연산(시간대 영향 없음)
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 2박 + 야마나미리조트 3박', '2026-10-30', '2026-11-04'),
    { from: '2026-10-30', to: '2026-11-01', nights: 2, sure: true, pos: 'first' });
});

test('partnerSegment — 못 읽으면 전체 기간 + sure=false(화면 「確認」): 박수 없음·합 불일치·날짜 없음·brand 구간 없음', () => {
  const full = (f, t, n) => ({ from: f, to: t, nights: n, sure: false, pos: 'all' });
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 + 야마나미리조트 2박 + 간지호텔', '2026-10-01', '2026-10-06'), full('2026-10-01', '2026-10-06', 5));   // 박수 없는 숙박 구간이 둘 → 못 채움
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 3박 + 야마나미리조트 2박', '2026-10-01', '2026-10-08'), full('2026-10-01', '2026-10-08', 7));   // 3+2 ≠ 7
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 3박 + 야마나미리조트 2박', '', '2026-10-06'), full('', '2026-10-06', 0));                     // 날짜 없음
  assert.deepEqual(C.partnerSegment('야마나미리조트 3박 + 간지호텔 2박', '2026-10-01', '2026-10-06', 'kumamoto'), full('2026-10-01', '2026-10-06', 5)); // brand 구간 없음
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 3박 + 야마나미리조트 2박', '2026-10-01', '2026-10-06', 'bogus'), full('2026-10-01', '2026-10-06', 5));
});

test('partnerSegment — 비숙박 구간(3색 골프 등)은 무시: 실제 상품명 「구마모토 시내 호텔 + 3색 골프」는 단독 숙박 = 전체 기간 sure(2026-11 적재 8팀 「確認」 오탐 수정)', () => {
  // 2026-11 실제 적재 상품명(머리 [N박 N일] · 「여행사」 접두 · 뒤 (TW/KE))
  assert.deepEqual(C.partnerSegment('[4박 5일] 구마모토 시내 호텔 + 3색 골프', '2026-11-02', '2026-11-06'),
    { from: '2026-11-02', to: '2026-11-06', nights: 4, sure: true, pos: 'all' });
  assert.deepEqual(C.partnerSegment('여행사 [2박 3일] 구마모토 시내 호텔 + 3색 골프 (TW/KE)', '2026-11-27', '2026-11-29'),
    { from: '2026-11-27', to: '2026-11-29', nights: 2, sure: true, pos: 'all' });
  assert.deepEqual(C.partnerSegment('여행사 [3박 4일] 구마모토 시내 호텔 + 3색 골프', '2026-12-03', '2026-12-06'),
    { from: '2026-12-03', to: '2026-12-06', nights: 3, sure: true, pos: 'all' });
  // 골프 구간이 끼어도 숙박 구간 둘이면 콤보 — 박수 없는 숙박 구간 하나는 예약 박수에서 뺀 나머지로 채운다
  assert.deepEqual(C.partnerSegment('[5박 6일] 구마모토 시내 호텔 + 3색 골프 + 야마나미리조트 2박', '2026-10-01', '2026-10-06'),
    { from: '2026-10-01', to: '2026-10-04', nights: 3, sure: true, pos: 'first' });
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 + 야마나미리조트 2박', '2026-10-01', '2026-10-06'),
    { from: '2026-10-01', to: '2026-10-04', nights: 3, sure: true, pos: 'first' });
  // 나머지가 0 이하면 못 채운다(전체 기간 + 確認)
  assert.deepEqual(C.partnerSegment('구마모토 시내호텔 + 야마나미리조트 5박', '2026-10-01', '2026-10-06'),
    { from: '2026-10-01', to: '2026-10-06', nights: 5, sure: false, pos: 'all' });
  // 트라이얼도 같은 규칙(가정 표기)
  assert.deepEqual(C.partnerSegment('[3박 4일] 트라이얼 리조트 + 골프 2라운드', '2026-11-10', '2026-11-13'),
    { from: '2026-11-10', to: '2026-11-13', nights: 3, sure: true, pos: 'all' });
});

test('partnerAgency — 여행사(판매처): 명시 열 → 비고 「여행사: ○○」/「여행사 ○○투어」/「[○○투어]」 → 상품명 「여행사」 접두 → 메리트투어(Min 2026-11-02)', () => {
  assert.equal(C.partnerAgency({ explicit: 'SOM투어', remark: '여행사: 다른곳' }), 'SOM투어');          // 명시 열이 최우선
  assert.equal(C.partnerAgency({ remark: '여행사: SOM투어 / 3명 트윈1 싱글1' }), 'SOM투어');
  assert.equal(C.partnerAgency({ remark: '여행사：타이세이투어' }), '타이세이투어');                  // 전각 콜론
  assert.equal(C.partnerAgency({ remark_local: '싱글 1 · 여행사 우속투어 10명' }), '우속투어');
  assert.equal(C.partnerAgency({ remark: '[한성투어] 늦은 도착' }), '한성투어');
  assert.equal(C.partnerAgency({ product_name: '여행사 [2박 3일] 구마모토 시내 호텔 + 3색 골프 (TW/KE)' }), '여행사(미기재)');   // 실제 상품명
  assert.equal(C.partnerAgency({ product_name: '[4박 5일] 구마모토 시내 호텔 + 3색 골프', remark: '트윈 2' }), '메리트투어');
  assert.equal(C.partnerAgency({}), '메리트투어'); assert.equal(C.partnerAgency(null), '메리트투어');
  assert.equal(C.partnerAgency({ remark: '여행사: 한성투어 (10명)' }), '한성투어');                     // 괄호 앞에서 끊는다
  assert.equal(C.partnerAgency({ remark: '여행사: 한성투어 늦은 도착' }), '한성투어');                   // 접미(투어)가 붙은 토큰까지만
  assert.equal(C.partnerAgency({ remark: '여행사(마스투어) 결제대행' }), '마스투어');
});

test('partnerHotelList — 호텔 제출용 宿泊者名簿(Min 2026-11-04): 일본어 머리·M/F·YYYY/MM/DD·発行国 코드·대표·순서·누락 수', () => {
  const members = [
    { seq_in_team: 2, name_kr: '이영희', name_en_last: 'LEE', name_en_first: 'YOUNG HEE', gender: '여', birth: '1975-03-09', passport_no: 'M12345678', passport_exp: '2030-01-02', passport_country: '대한민국', is_rep: false },
    { seq_in_team: 1, name_kr: '김대표', name_en: 'KIM DAE PYO', gender: '남', birth: new Date(1970, 0, 5), passport_no: 'M87654321', passport_exp: '2031-12-31', passport_country: 'KOR', is_rep: true },
    { seq_in_team: 3, name_kr: '박무기', name_en: 'PARK', gender: '', birth: null, passport_no: null, passport_exp: null, passport_country: null, is_rep: false },
  ];
  const r = C.partnerHotelList({ seq: 30012500, rep: '김대표', pax: 3, from: '2026-12-03', to: '2026-12-06', agency: '우속투어' }, members,
    { hotel: 'ワシントンホテル', rooms: { twin: 1, single: 1 }, staff: 'カイヤ', today: '2026-11-04' });
  assert.equal(r.title, '宿泊者名簿（団体）'); assert.equal(r.sheet, '宿泊者名簿'); assert.equal(r.file, 'hotel_guest_list_30012500_20261203.xlsx');
  assert.deepEqual(r.head.slice(0, 5), ['No.', '氏名（韓国語）', '姓（ローマ字）', '名（ローマ字）', '性別']);
  assert.deepEqual(r.rows[0], [1, '김대표', 'KIM', 'DAE PYO', 'M', '1970/01/05', 'M87654321', '2031/12/31', 'KOR', 'KOR', '代表']);   // seq_in_team 순 · name_en 분리 · Date 생년
  assert.deepEqual(r.rows[1], [2, '이영희', 'LEE', 'YOUNG HEE', 'F', '1975/03/09', 'M12345678', '2030/01/02', 'KOR', 'KOR', '']);        // 대한민국 → KOR
  assert.deepEqual(r.rows[2], [3, '박무기', 'PARK', '', '', '', '', '', '', '', '']);                                                     // 정보 없는 사람은 빈 칸(만들지 않는다)
  assert.deepEqual(r.counts, { male: 1, female: 1, unknown: 1, total: 3 }); assert.deepEqual(r.missing, { passport: 1, birth: 1 });
  const meta = Object.fromEntries(r.meta);
  assert.equal(meta['ホテル名'], 'ワシントンホテル'); assert.equal(meta['宿泊期間'], 'チェックイン 2026/12/03（木） 〜 チェックアウト 2026/12/06（日）　3泊');
  assert.equal(meta['団体名'], '김대표 様 ご一行（予約番号 30012500）'); assert.equal(meta['人数'], '3名（男1・女1・不明1）'); assert.equal(meta['部屋構成'], 'ツイン1室・シングル1室');
  assert.equal(meta['旅行会社'], '우속투어'); assert.equal(meta['手配担当'], 'カイヤ'); assert.equal(meta['提出日'], '2026/11/04');
  assert.equal(C.partnerGenderMF('男性'), 'M'); assert.equal(C.partnerGenderMF('Female'), 'F'); assert.equal(C.partnerGenderMF('?'), '');
  assert.equal(C.partnerCountryCode('한국'), 'KOR'); assert.equal(C.partnerCountryCode('jpn'), 'JPN'); assert.equal(C.partnerCountryCode('Republic of Korea'), 'KOR'); assert.equal(C.partnerCountryCode('Deutschland'), 'Deutschland');
});

test('partnerAgency — 상품명에도 여행사·여행사명(Min 2026-11-04): 비고가 먼저 · 「여행사」만이면 미기재 · 「○○투어」만 있는 상품명은 안 본다', () => {
  assert.equal(C.partnerAgency({ product_name: '여행사 우속투어 [2박 3일] 구마모토 시내 호텔 + 3색 골프 (TW/KE)' }), '우속투어');
  assert.equal(C.partnerAgency({ product_name: '여행사: SOM 트래블 [3박 4일] 구마모토 시내 호텔 + 3색 골프' }), 'SOM 트래블');
  assert.equal(C.partnerAgency({ product_name: '여행사(한성투어) [4박 5일] 구마모토 시내 호텔 + 3색 골프' }), '한성투어');
  assert.equal(C.partnerAgency({ product_name: '[2박 3일] 구마모토 시내 호텔 + 3색 골프 (여행사: 타이세이투어)' }), '타이세이투어');
  assert.equal(C.partnerAgency({ product_name: '한성여행사 [2박 3일] 구마모토 시내 호텔 + 3색 골프' }), '한성여행사');
  assert.equal(C.partnerAgency({ product: '여행사 SOM투어 [2박 3일] 트라이얼 리조트 골프' }), 'SOM투어');                        // product 키도 받는다(staychart)
  assert.equal(C.partnerAgency({ product_name: '여행사 우속투어 [2박 3일] 구마모토 시내 호텔', remark: '여행사: 마스투어 / 결제대행' }), '마스투어');   // 비고(그 예약 고유)가 상품명보다 먼저
  assert.equal(C.partnerAgency({ product_name: '여행사 [2박 3일] 구마모토 시내 호텔 + 3색 골프 (TW/KE)', remark: '트윈 2' }), '여행사(미기재)');
  // 실제 2026·2027 상품명 — 「투어」가 들어가도 여행사가 아니다(오판 0)
  ['시즈노야도 료칸 골프 투어 4박 5일', '간지호텔 2색 골프 투어 3박 4일', '간지호텔 2색+시즈노야도 료칸 골프 투어  14박 15일', '미야자키 2색 골프투어 5박 6일',
   '벳푸 아키바 리조트 3색 골프투어 4박 5일', '시로사토CC 골프 투어 6박 7일', '미야자키 국제공항CC 골프 투어 5박 6일',
   '[14박 15일] 간지호텔 골프 투어+야마나미CC 골프 투어', '[7박 8일] 야마나미CC 골프 투어 "장기 숙박형 별장전용"', '[4박 5일] 야마나미CC 골프 투어 돔하우스',
   '[4박 5일] 구마모토 시내 호텔 + 3색 골프', '쿠쥬 프라이빗 타운 야마나미CC 7박 8일', '[호텔트윈] - 아소야마나미리조트호텔&골프클럽3박4일 (테스트상품)']
    .forEach(n => assert.equal(C.partnerAgency({ product_name: n }), '메리트투어', n));
  // partnerRemarkPlan 도 상품명을 본다(수배 목록 「비고대로」·step1 자동 채움) — 상품명 여행사는 서명에 들어가고, 없으면 서명 불변
  const base = { pax: 3, segFrom: '2026-11-09', segTo: '2026-11-12' };
  const p1 = C.partnerRemarkPlan('워싱턴호텔 / 싱글룸 1', Object.assign({ product: '여행사 우속투어 [3박 4일] 구마모토 시내 호텔 + 3색 골프' }, base));
  assert.equal(p1.agency, '우속투어'); assert.equal(p1.agencyExplicit, true);
  assert.notEqual(p1.sig, C.partnerRemarkPlan('워싱턴호텔 / 싱글룸 1', base).sig);
  const p2 = C.partnerRemarkPlan('워싱턴호텔 / 싱글룸 1', Object.assign({ product: '[3박 4일] 구마모토 시내 호텔 + 3색 골프' }, base));
  assert.equal(p2.agency, '메리트투어'); assert.equal(p2.agencyExplicit, false); assert.equal(p2.sig, C.partnerRemarkPlan('워싱턴호텔 / 싱글룸 1', base).sig);
  assert.equal(C.partnerRemarkPlan('여행사: 마스투어 / 워싱턴호텔', Object.assign({ product: '여행사 우속투어 [3박 4일] 구마모토' }, base)).agency, '마스투어');
});

test('partnerNightType/partnerGolfType — 밤 요금 구분(금·토·일·祝日·祝前日=hi) · 골프 구분(토 sat · 일/祝日 sun · 금 wk) = 현지 日別 料金表 규칙', () => {
  assert.equal(C.partnerNightType('2026-11-02'), 'hi');   // 월요일이지만 文化の日 전날
  assert.equal(C.partnerNightType('2026-11-03'), 'hi');   // 祝日
  assert.equal(C.partnerNightType('2026-11-04'), 'wk');
  assert.equal(C.partnerNightType('2026-11-06'), 'hi');   // 금
  assert.equal(C.partnerNightType('2026-11-08'), 'hi');   // 일
  assert.equal(C.partnerNightType('2026-11-09'), 'wk');
  assert.equal(C.partnerNightType('2026-12-31'), 'hi');   // 元日 전날
  assert.equal(C.partnerNightType(''), 'wk');
  assert.equal(C.partnerGolfType('2026-11-06'), 'wk');    // 금요일 골프는 평일 요금
  assert.equal(C.partnerGolfType('2026-11-07'), 'sat');
  assert.equal(C.partnerGolfType('2026-11-08'), 'sun');
  assert.equal(C.partnerGolfType('2026-11-03'), 'sun');   // 祝日 = 일요일 요금
});

test('partnerQuote — 1인 요금 = 밤×호텔(구분·가산) + 라운드×골프(구분) + 인솔(밤마다 day — 귀국일 요금 없음, Min 2026-11-11) + 가산 · 팀 합계·객실 인원 일치(가상 요금)', () => {
  const R = { hotel: { twin: { wk: 100, hi: 200 }, single: { wk: 150, hi: 300 } }, golf: { wk: 10, sat: 20, sun: 30 }, guide: { day: 5, last: 2 } };   // last(옛 귀국일 요금)가 남아 있어도 읽지 않는다
  // 월~금 4박(전부 평일 밤), 골프 기본 = 밤마다 4R, 트윈 2실 + 싱글 1 = 5명
  const q = C.partnerQuote({ from: '2026-11-09', to: '2026-11-13', twin: 2, single: 1, pax: 5 }, R);
  assert.equal(q.nights, 4); assert.equal(q.rounds, 4);
  assert.equal(q.guide, 20); assert.equal(q.twin, 400 + 40 + 20); assert.equal(q.single, 600 + 40 + 20); assert.equal(q.triple, q.twin);   // 트리플 요금 없으면 트윈 요금
  assert.equal(q.total, 460 * 4 + 660); assert.equal(q.roomsMatch, true);
  // 금~월 3박(전부 休日 밤) — 골프 금 wk·토 sat·일 sun, 호텔 가산 +1/밤, 1인 가산 +3
  const q2 = C.partnerQuote({ from: '2026-11-13', to: '2026-11-16', twin: 1, pax: 2, surcharge: 1, adj: 3 }, R);
  assert.equal(q2.twin, (200 + 1) * 3 + (10 + 20 + 30) + 5 * 3 + 3);
  // 골프 날짜를 따로 주면 그 수만(귀국일 라운드 추가 등) · 싱글 수기 요금은 표 대신 · 객실 인원 불일치 표시
  const q3 = C.partnerQuote({ from: '2026-11-09', to: '2026-11-12', golfDates: ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'], single: 2, pax: 3, singleRate: 120 }, R);
  assert.equal(q3.rounds, 4); assert.equal(q3.single, 120 * 3 + 40 + 15); assert.equal(q3.roomsMatch, false);
  assert.equal(C.partnerQuote({ from: '2026-11-09', to: '2026-11-09' }, R).ok, false);
  assert.equal(C.partnerQuote({ from: '2026-11-09', to: '2026-11-10', twin: 1 }, {}).total, 0);   // 요금 미등록 = 0(화면이 「요금표 미등록」 안내)
});

test('partnerPrice/partnerRateCands — 기간별 요금표: 대상 지정>공통 · 좁은 기간>넓은 기간 · 칸 단위 폴백 · 상시 행', () => {
  const rows = [
    { id: 1, kind: 'hotel', ref_id: null, from_date: null, to_date: null, prices: { twin: { wk: 100, hi: 200 }, single: { wk: 150, hi: 300 } } },          // 상시 공통
    { id: 2, kind: 'hotel', ref_id: 7, from_date: '2027-02-01', to_date: '2027-03-31', prices: { twin: { wk: 110 } } },                                  // 호텔 7 · 2~3월 트윈 평일만
    { id: 3, kind: 'hotel', ref_id: 7, from_date: '2027-02-10', to_date: '2027-02-14', prices: { twin: { wk: 999 } } },                                  // 그 안의 좁은 기간
    { id: 4, kind: 'golf', ref_id: null, from_date: null, to_date: null, prices: { wk: 10, sat: 20, sun: 30 } },
    { id: 5, kind: 'golf', ref_id: 3, from_date: '2027-02-01', to_date: '2027-03-31', prices: { sat: 25 } },                                              // 코스 3 · 토요일만 다름
    { id: 6, kind: 'transfer', ref_id: null, from_date: null, to_date: null, prices: { day: 40 } },
    { id: 7, kind: 'guide', ref_id: null, from_date: null, to_date: null, prices: { day: 5, last: 2 } }];
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-02-03', ['twin', 'wk']), 110);     // 2~3월 호텔 7
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-02-11', ['twin', 'wk']), 999);     // 좁은 기간 우선
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-02-11', ['twin', 'hi']), 200);     // 좁은 기간에 없는 칸 → 2~3월 행에도 없음 → 공통 상시
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-04-01', ['twin', 'wk']), 100);     // 기간 밖 → 공통
  assert.equal(C.partnerPrice(rows, 'hotel', 8, '2027-02-11', ['twin', 'wk']), 100);     // 다른 호텔 → 공통
  assert.equal(C.partnerPrice(rows, 'golf', 3, '2027-02-06', ['sat']), 25);              // 코스 3 토요일
  assert.equal(C.partnerPrice(rows, 'golf', 3, '2027-02-05', ['wk']), 10);               // 코스 3 평일 → 공통
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-02-11', ['triple', 'wk']), null);  // 없는 칸 = null(호출 쪽이 트윈으로 폴백)
  assert.deepEqual(C.partnerRateCands(rows, 'hotel', 7, '2027-02-11').map(r => r.id), [3, 2, 1]);
  // 옛 공통 객체 → 행 변환
  const legacy = C.partnerRateRows({ hotel: { twin: { wk: 1 } }, golf: { wk: 2 }, guide: { day: 3 }, transfer: { day: 9 } });
  assert.deepEqual(legacy.map(r => r.kind), ['hotel', 'golf', 'guide']);          // 송영 요금은 읽지 않는다(2026-11-11 인솔 요금으로 통합)
  assert.deepEqual(C.partnerRateRows({}), []);
});
test('partnerQuote v2 — 행 배열: 호텔별·코스별·좁은 기간 반영, 송영 요금 없음(인솔에 통합)·빠진 칸(missing)·complete', () => {
  const rows = [
    { id: 1, kind: 'hotel', ref_id: null, prices: { twin: { wk: 100, hi: 200 }, single: { wk: 150, hi: 300 } } },
    { id: 2, kind: 'hotel', ref_id: 7, from_date: '2026-11-09', to_date: '2026-11-10', prices: { twin: { wk: 130 } } },     // 호텔 7 · 11/9·10 밤만 트윈 130
    { id: 3, kind: 'golf', ref_id: null, prices: { wk: 10, sat: 20, sun: 30 } },
    { id: 4, kind: 'golf', ref_id: 3, prices: { wk: 12 } },
    { id: 5, kind: 'transfer', ref_id: null, prices: { day: 40 } },
    { id: 6, kind: 'transfer', ref_id: 2, prices: { day: 70 } },
    { id: 7, kind: 'guide', ref_id: null, prices: { day: 5, last: 2 } }];
  // 월~금 4박(평일), 호텔 7, 골프 11/9 코스 3(12)·11/10 코스 1(10, 코스 행 없음→공통)·11/11 공통(10)·11/12 공통(10). 송영 요금 줄·배차를 줘도 견적에 들어가지 않는다
  const q = C.partnerQuote({ from: '2026-11-09', to: '2026-11-13', hotelId: 7, twin: 2, pax: 4,
    golf: [{ date: '2026-11-09', courseId: 3 }, { date: '2026-11-10', courseId: 1 }, { date: '2026-11-11' }, { date: '2026-11-12' }],
    transfer: [{ date: '2026-11-09', vehicleId: 2 }, { date: '2026-11-13', vehicleId: 1 }] }, rows);
  assert.equal(q.twin, (130 + 130 + 100 + 100) + (12 + 10 + 10 + 10) + 5 * 4);
  assert.equal(q.transfer, undefined); assert.equal(q.transferDays, undefined);
  assert.equal(q.total, q.twin * 4); assert.equal(q.complete, true); assert.deepEqual(q.missing, []);
  // 호텔 요금이 전혀 없는 날이 있으면 missing + complete=false(합계는 0 으로 계산) · 싱글은 객실이 있을 때만 missing
  const q2 = C.partnerQuote({ from: '2026-11-09', to: '2026-11-11', hotelId: 9, twin: 1, single: 1, pax: 3 },
    [{ id: 1, kind: 'hotel', ref_id: null, from_date: '2026-11-10', to_date: '2026-11-10', prices: { twin: { wk: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { wk: 10 } }]);
  assert.equal(q2.complete, false);
  assert.deepEqual(q2.missing, ['hotel:2026-11-09', 'single:2026-11-09', 'single:2026-11-10']);
  // 옛 객체를 그대로 줘도 같은 결과(기존 호출 호환)
  const legacy = { hotel: { twin: { wk: 100, hi: 200 }, single: { wk: 150, hi: 300 } }, golf: { wk: 10, sat: 20, sun: 30 }, guide: { day: 5, last: 2 } };
  const a = C.partnerQuote({ from: '2026-11-09', to: '2026-11-13', twin: 2, single: 1, pax: 5, transfer: [{ date: '2026-11-09', vehicleId: 1 }] }, legacy);
  const b = C.partnerQuote({ from: '2026-11-09', to: '2026-11-13', twin: 2, single: 1, pax: 5 }, C.partnerRateRows(legacy));
  assert.equal(a.total, b.total); assert.equal(a.complete, true);
});
test('인솔 요금 = 상품별(Min 2026-11-11 「시내투어와 트라이얼이 다르다 · 1박당 비용 · 상품도 정하게」) — ref_id 가 상품 번호, 없으면 공통', () => {
  assert.equal(C.partnerBrandRef('kumamoto'), 1); assert.equal(C.partnerBrandRef('trial'), 2); assert.equal(C.partnerBrandRef('x'), null); assert.equal(C.partnerBrandRef(''), null);
  assert.deepEqual(C.PARTNER_BRANDS.map(b => b.ref), [1, 2, 3]);                              // 번호는 DB(partner_rates.ref_id)에 저장되므로 바꾸지 않는다
  const base = [{ id: 1, kind: 'hotel', ref_id: null, prices: { twin: { wk: 100, hi: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { wk: 10, sat: 10, sun: 10 } }];
  const guide = [
    { id: 3, kind: 'guide', ref_id: null, prices: { day: 5, last: 2 } },                   // 전 상품 공통
    { id: 4, kind: 'guide', ref_id: 2, prices: { day: 9 } },                               // 트라이얼
    { id: 5, kind: 'guide', ref_id: 2, from_date: '2026-11-11', to_date: '2026-11-11', prices: { day: 20 } }];   // 트라이얼 · 11/11 밤만
  const o = { from: '2026-11-09', to: '2026-11-13', twin: 2, pax: 4 };                     // 4박
  const g = (brand, rows) => C.partnerQuote(Object.assign({ brand }, o), base.concat(rows)).guide;
  assert.equal(g('kumamoto', guide), 5 * 4);                                               // 시내 줄이 없으면 공통 · 귀국일 요금(last)은 더하지 않는다
  assert.equal(g('trial', guide), 9 + 9 + 20 + 9);                                         // 트라이얼 줄 · 좁은 기간 우선
  assert.equal(g(undefined, guide), 5 * 4);                                                // 상품을 안 주면 공통만
  const only = [{ id: 6, kind: 'guide', ref_id: 1, prices: { day: 7, last: 3 } }, { id: 7, kind: 'guide', ref_id: 2, prices: { day: 9 } }];
  assert.equal(g('kumamoto', only), 7 * 4); assert.equal(g('trial', only), 9 * 4);         // 공통 줄이 없으면 그 상품 줄만
  assert.equal(g(undefined, only), 0);                                                     // 다른 상품 줄은 섞이지 않는다
  const q = C.partnerQuote(Object.assign({ brand: 'trial' }, o), base.concat(only));
  assert.equal(q.twin, 100 * 4 + 10 * 4 + 36); assert.equal(q.total, q.twin * 4); assert.equal(q.complete, true);
});

// ── 비고 자동 채움 · 송영 차량/구간 (Min 2026-11-03) ──
const HOTELS = [
  { id: 1, name_ja: 'ワシントンホテル', name_ko: '워싱턴 호텔', aliases: '워싱턴,워싱톤,ワシントン,washington' },
  { id: 2, name_ja: 'ホテルタウ', name_ko: '호텔 타우', aliases: '타우,タウ,tau' },
  { id: 3, name_ja: 'アマネクホテル', name_ko: '아마넥 호텔', aliases: '아마넥' }];
const COURSES = [
  { id: 1, name_ja: 'グランドチャンピオンゴルフクラブ', name_ko: '그랜드 챔피언', aliases: '그랜드챔피언,그랜드,그챔' },
  { id: 2, name_ja: '熊本中央カントリークラブ', name_ko: '구마모토 츄오', aliases: '추오,츄오,중앙' },
  { id: 3, name_ja: '阿蘇グリーンヒルカントリークラブ', name_ko: '그린힐', aliases: '아소그린힐' },
  { id: 4, name_ja: 'KAOゴルフ倶楽部', name_ko: 'KAO CC', aliases: 'KAO,카오' },
  { id: 5, name_ja: '阿蘇トライアル', name_ko: '아소 트라이얼', aliases: '아소트라이얼' },
  { id: 6, name_ja: '南阿蘇トライアル', name_ko: '미나미아소 트라이얼', aliases: '미나미아소트라이얼,미나미아소' }];
test('partnerFindNames — 적힌 순서·긴 별칭 우선(미나미아소 안의 아소트라이얼 제외)·같은 코스 2회·영문 단어 경계', () => {
  const hits = C.partnerFindNames('골프장: 추오, 미나미아소트라이얼, KAO, 추오', COURSES).map(h => h.id);
  assert.deepEqual(hits, [2, 6, 4, 2]);
  assert.deepEqual(C.partnerFindNames('restaurant 예약', HOTELS), []);                 // tau 오탐 없음
  assert.deepEqual(C.partnerFindNames('TAU 호텔', HOTELS).map(h => h.id), [2]);
  assert.deepEqual(C.partnerFindNames('그랜드 챔피언 / 그린힐', COURSES).map(h => h.id), [1, 3]);
});
test('partnerRemarkPlan — 호텔·싱글·트리플·골프장 날짜(추정/명시)·여행사·서명', () => {
  const p = C.partnerRemarkPlan('여행사: 한성투어 / 워싱턴호텔 / 싱글룸 2 / 골프장 그랜드챔피언, 추오, 미나미아소트라이얼', { pax: 5, hotels: HOTELS, courses: COURSES, segFrom: '2026-11-09', segTo: '2026-11-13' });
  assert.equal(p.hotelId, 1); assert.equal(p.agency, '한성투어'); assert.equal(p.agencyExplicit, true);
  assert.equal(p.single, 3); assert.equal(p.twin, 1); assert.equal(p.triple, 0); assert.equal(p.odd, true);   // 싱글 2 + 남는 1명도 싱글
  assert.deepEqual(p.golf.map(g => [g.courseId, g.date, g.explicit]), [[1, '2026-11-10', false], [2, '2026-11-11', false], [6, '2026-11-12', false]]);   // 4박 3코스 → 2·3·4일차
  assert.equal(p.golfAssumed, 3); assert.equal(p.empty, false); assert.ok(p.sig);
  const q = C.partnerRemarkPlan('11/9 그랜드챔피언 11/10 추오 11/11 KAO 11/12 그린힐 / 아마넥 / 전원 싱글', { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-11-09', segTo: '2026-11-13' });
  assert.equal(q.hotelId, 3); assert.equal(q.single, 4); assert.equal(q.twin, 0);
  assert.deepEqual(q.golf.map(g => [g.courseId, g.date, g.explicit]), [[1, '2026-11-09', true], [2, '2026-11-10', true], [4, '2026-11-11', true], [3, '2026-11-12', true]]);
  const r = C.partnerRemarkPlan('트리플 1 / 워싱턴 / 2일차 추오 / 둘째날 그린힐', { pax: 5, hotels: HOTELS, courses: COURSES, segFrom: '2026-12-28', segTo: '2026-12-31' });
  assert.equal(r.triple, 1); assert.equal(r.twin, 1); assert.equal(r.single, 0);
  assert.deepEqual(r.golf.map(g => g.date), ['2026-12-29', '2026-12-29']);
  const y = C.partnerRemarkPlan('1/2 추오', { pax: 2, hotels: HOTELS, courses: COURSES, segFrom: '2026-12-28', segTo: '2027-01-03' });
  assert.equal(y.golf[0].date, '2027-01-02');                                                                  // 연말 넘김
  const e = C.partnerRemarkPlan('', { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-11-09', segTo: '2026-11-13' });
  assert.equal(e.hotelId, null); assert.deepEqual(e.golf, []); assert.equal(e.twin, 2); assert.equal(e.single, 0); assert.equal(e.empty, true);
  assert.equal(C.partnerRemarkPlan('싱글 1', { pax: 3 }).sig !== C.partnerRemarkPlan('싱글 2', { pax: 3 }).sig, true);
});
test('partnerVehiclePlan — 8명=하이에스 1대 · 12명=2대 · 19명=3대 · 20명=마이크로버스 · 30명=마이크로+하이에스', () => {
  const V = [{ id: 1, name: 'H1', capacity: 9, sort: 1 }, { id: 2, name: 'H2', capacity: 9, sort: 2 }, { id: 3, name: 'H3', capacity: 9, sort: 3 }, { id: 4, name: 'Micro', capacity: 25, sort: 4 }];
  const ids = n => C.partnerVehiclePlan(n, V).vehicles.map(v => v.vehicleId + ':' + v.pax);
  assert.deepEqual(ids(8), ['1:8']); assert.deepEqual(ids(12), ['1:9', '2:3']); assert.deepEqual(ids(19), ['1:9', '2:9', '3:1']);
  assert.deepEqual(ids(20), ['4:20']); assert.deepEqual(ids(30), ['4:25', '1:5']);
  assert.equal(C.partnerVehiclePlan(60, V).short, 60 - 52);
  assert.deepEqual(C.partnerVehiclePlan(5, [{ id: 9, capacity: 9, active: false }]).vehicles, []);
});
test('partnerLegPlan — 도착일 골프(호텔 경유/직행)·중간일·귀국일 골프→공항·구간↔지점', () => {
  const team = { dep: '2026-11-09', arr: '2026-11-13', fullDep: '2026-11-09', fullArr: '2026-11-13', arrTime: '09:25', retTime: '10:30' };
  const legs = C.partnerLegPlan(team, [{ play_date: '2026-11-09', tee_time: '12:00' }, { play_date: '2026-11-10', tee_time: '09:00' }, { play_date: '2026-11-13', tee_time: '07:30' }]);
  assert.deepEqual(legs.map(l => [l.trip_date.slice(5), l.leg, l.from_pt, l.via_pt, l.to_pt, l.depart_time]), [
    ['11-09', 'in', 'airport', 'hotel', 'course', '09:25'], ['11-09', 'golf_back', 'course', '', 'hotel', ''],
    ['11-10', 'golf_out', 'hotel', '', 'course', '08:00'], ['11-10', 'golf_back', 'course', '', 'hotel', ''],
    ['11-13', 'golf_out', 'hotel', '', 'course', '06:30'], ['11-13', 'out', 'course', '', 'airport', '08:30']]);
  const direct = C.partnerLegPlan(team, [{ play_date: '2026-11-09', tee_time: '10:30' }]);
  assert.equal(direct[0].via_pt, '');                                                                          // 09:25+115분 > 10:30 → 직행
  const plain = C.partnerLegPlan(team, []);
  assert.deepEqual(plain.map(l => [l.leg, l.from_pt, l.to_pt, l.depart_time]), [['in', 'airport', 'hotel', '09:25'], ['out', 'hotel', 'airport', '08:30']]);
  const combo = C.partnerLegPlan({ dep: '2026-11-11', arr: '2026-11-13', fullDep: '2026-11-09', fullArr: '2026-11-13', arrTime: '09:25', retTime: '10:30' }, []);
  assert.equal(combo[0].depart_time, '');                                                                      // 콤보 중간 구간 시작일 = 공항 도착 아님
  assert.deepEqual(C.partnerRouteOf('golf_out'), ['hotel', 'course']); assert.equal(C.partnerLegOf('course', 'airport'), 'out'); assert.equal(C.partnerLegOf('hotel', 'hotel'), 'other');
});

test('partnerBrand — 2027-07 예약리스트 상품명(구마모토 시내·트라이얼 없음)은 전부 빈값, 야마나미 신상품도 자회사 아님', () => {
  for (const n of ['호텔 숙박 야마나미CC 7박 8일', '쿠쥬 프라이빗 타운 야마나미CC 7박 8일', '돔스테이 야마나미CC 4박 5일', '소보 테라스 야마나미CC 4박 5일',
    '아소 프레스티지 야마나미CC 4박 5일', '히노키 스테이 야마나미CC 4박 5일', '온천호텔 숙박 스가다이라CC 7박 8일', '호텔 숙박 포틴힐즈CC 7박 8일', '벳푸 아키바 리조트 2색 골프투어 3박 4일'])
    assert.equal(C.partnerBrand(n), '', n);
});

test('partnerAgency·partnerRemarkPlan — 실제 엠클릭 입력 양식(Min 2026-11-11): 상품명 끝 「 - ○○투어」 · 비고 「LGC번호 / 호텔(트윈, N방)」', () => {
  const P = '여행사 [3박 4일] 구마모토 시내 호텔 + 3색 골프';
  assert.equal(C.partnerAgency({ product_name: P + ' - 우석투어' }), '우석투어');
  assert.equal(C.partnerAgency({ product_name: '여행사 [2박 3일] 구마모토 시내 호텔 + 2색 골프 - 오너스투어' }), '오너스투어');
  assert.equal(C.partnerAgency({ product: P + ' - SOM투어' }), 'SOM투어');
  assert.equal(C.partnerAgency({ product_name: P + ' - 우석투어 (KE)' }), '우석투어');                 // 끝의 괄호는 떼고 본다
  assert.equal(C.partnerAgency({ product_name: P + ' – SOM 트래블' }), 'SOM 트래블');                   // en dash · 두 낱말
  assert.equal(C.partnerAgency({ product_name: P + ' - 트라이얼투어즈' }), '트라이얼투어즈');
  assert.equal(C.partnerAgency({ product_name: P + ' - 우석투어', remark: 'LGC0001 / 타우(트윈, 2방)', remark_local: 'LGC0001 / 타우(트윈, 2방)' }), '우석투어');
  assert.equal(C.partnerAgency({ product_name: P + ' - 우석투어', remark: '여행사: 마스투어' }), '마스투어');   // 비고(그 예약 고유)가 먼저
  assert.equal(C.partnerAgency({ product_name: P, remark: '항공 별도 / 여행사: 메리트투어' }), '메리트투어');   // 여행사 상품을 자사 손님이 쓴 경우
  // 여행사로 보지 않는 꼬리 — 「여행사」 표시만 남아 미기재
  [P, P + ' (TW/KE)', P + ' - 대한항공', P + ' - 골프 투어', P + ' - 투어', P + ' - KE', P + ' - 조식 포함 투어']
    .forEach(n => assert.equal(C.partnerAgency({ product_name: n }), '여행사(미기재)', n));
  // 「여행사」 표시가 없는 상품명은 끝에 ○○투어가 있어도 종전대로 메리트투어
  assert.equal(C.partnerAgency({ product_name: '[3박 4일] 구마모토 시내 호텔 + 3색 골프 - 가을투어' }), '메리트투어');
  assert.equal(C.partnerAgency({ product_name: '[호텔트윈] - 아소야마나미리조트호텔&골프클럽3박4일 (테스트상품)' }), '메리트투어');

  const H2 = HOTELS.concat([{ id: 6, name_ko: '토요코인', name_ja: '東横INN', aliases: '토요코인,토요코,東横,toyoko' }]);
  const plan = (txt, pax, prod) => C.partnerRemarkPlan([txt, txt].join('\n'), { pax, hotels: H2, courses: COURSES, segFrom: '2026-12-01', segTo: '2026-12-04', product: prod || (P + ' - 우석투어') });
  const rooms = p => `T${p.twin} S${p.single} Tr${p.triple}`;
  let p = plan('LGC0001 / 타우(트윈, 2방)', 4);
  assert.equal(p.hotelName, '호텔 타우'); assert.equal(rooms(p), 'T2 S0 Tr0'); assert.equal(p.golf.length, 0);
  assert.equal(p.agency, '우석투어'); assert.equal(p.agencyExplicit, true); assert.equal(p.empty, false);
  assert.equal(rooms(plan('LGC0001 / 워싱턴(트윈, 4방)', 8)), 'T4 S0 Tr0');
  p = plan('예약번호없어 / 토요코인(트윈,4방)', 8); assert.equal(p.hotelName, '토요코인'); assert.equal(rooms(p), 'T4 S0 Tr0');
  assert.equal(rooms(plan('LGC0001 / 워싱턴(싱글4방) / KE', 4)), 'T0 S4 Tr0');
  assert.equal(rooms(plan('LGC0001 / 워싱턴(싱글, 4방)', 4)), 'T0 S4 Tr0');                       // 쉼표를 넣은 꼴도 같다
  assert.equal(rooms(plan('LGC0001 / 워싱턴(트윈 3방, 싱글 2방)', 8)), 'T3 S2 Tr0');
  assert.equal(rooms(plan('LGC0001 / 워싱턴(트리플 1방, 트윈 1방)', 5)), 'T1 S0 Tr1');
  assert.equal(rooms(plan('LGC0001 / 워싱턴 (2인 1실)', 2)), 'T1 S0 Tr0');
  assert.equal(rooms(plan('LGC0001 / 워싱턴 (1인 1실)', 2)), 'T0 S2 Tr0');                         // 「싱글」이라는 말 없이 적은 1인 1실 = 전원 싱글
  assert.equal(rooms(plan('LGC0001 / 워싱턴 (2인 1실 2방, 1인 1실 1방)', 5)), 'T2 S1 Tr0');
  p = plan('LGC0001 / 아마넥(트윈, 2방), 후쿠오카INOUT', 4); assert.equal(p.hotelName, '아마넥 호텔'); assert.equal(rooms(p), 'T2 S0 Tr0');
  p = plan('LGC0001 / 타우(트윈 2방) /티웨이IN,대한OUT', 4); assert.equal(p.hotelName, '호텔 타우'); assert.equal(rooms(p), 'T2 S0 Tr0');
  // 비고와 현지비고에 같은 글을 두 번 적어도(Min 입력 습관) 골프장은 한 번만 — 이어 붙인 문자열·[비고, 현지비고] 배열 둘 다
  const G = 'LGC0001 / 타우(트윈, 2방) / 골프장: 그랜드챔피언, 추오, 그린힐';
  p = plan(G, 4); assert.deepEqual(p.golf.map(g => g.courseId), [1, 2, 3]); assert.deepEqual(p.golf.map(g => g.date), ['2026-12-01', '2026-12-02', '2026-12-03']);
  const ctxA = { pax: 4, hotels: H2, courses: COURSES, segFrom: '2026-12-01', segTo: '2026-12-04', product: P + ' - 우석투어' };
  const arr = C.partnerRemarkPlan([G, G], ctxA);
  assert.deepEqual(arr.golf.map(g => g.courseId), [1, 2, 3]); assert.equal(arr.sig, p.sig);                 // 서명은 종전(이어 붙인 글) 그대로
  assert.deepEqual(C.partnerRemarkPlan([G, 'LGC0001 / 타우(트윈, 2방)'], ctxA).golf.map(g => g.courseId), [1, 2, 3]);      // 한쪽이 다른 쪽을 품으면 긴 쪽
  assert.deepEqual(C.partnerRemarkPlan(['LGC0001 / 타우(트윈, 2방)', G], ctxA).golf.map(g => g.courseId), [1, 2, 3]);
  assert.deepEqual(C.partnerRemarkPlan(['골프장: 그랜드챔피언, 추오', '타우 / 3일차 그린힐'], ctxA).golf.map(g => g.courseId), [1, 2, 3]);   // 서로 다른 글은 둘 다 읽는다
  assert.equal(C.partnerRemarkPlan([null, '전원 싱글룸 사용'], { pax: 4 }).sig, C.partnerRemarkPlan('전원 싱글룸 사용', { pax: 4 }).sig);   // 한쪽만 있는 팀의 서명 불변
  assert.deepEqual(C.partnerRemarkPlan('골프장:\n추오\n추오\n그린힐', ctxA).golf.map(g => g.courseId), [2, 2, 3]);       // 같은 코스 이틀 연속(줄 단위 중복 제거는 하지 않는다)
  // 서명은 상품명 끝 여행사로 흔들리지 않는다(등록 때마다 partner_bookings.agency 로 다시 계산)
  assert.equal(plan('LGC0001 / 타우(트윈, 2방)', 4).sig, plan('LGC0001 / 타우(트윈, 2방)', 4, P).sig);
  // 「항공 별도」만 있는 비고는 제안할 것이 없다
  assert.equal(plan('항공 별도', 4, P).empty, true); assert.equal(plan('항공 별도', 4, P).agency, '여행사(미기재)');
});

// ── 명단에서 객실 배정·골프 조 편성(Min 2026-11-11 「명단에서 객실 배정이나 골프 조 편성도 가능하게」 — 구마모토 시내·트라이얼) ──
test('partnerRoomSlots·partnerRooming — 지정한 사람 먼저, 나머지는 명단 순으로 빈 자리에(트윈 → 트리플 → 싱글)', () => {
  const slots = C.partnerRoomSlots({ twin: 2, single: 1, triple: 0 });
  assert.deepEqual(slots.map(s => s.key), ['T1', 'T2', 'S1']);
  assert.deepEqual(slots.map(s => s.cap), [2, 2, 1]);
  assert.deepEqual(C.partnerRoomSlots({ twin: 1, triple: 1, single: 1 }).map(s => s.key + ':' + s.type + ':' + s.cap), ['T1:twin:2', 'R1:triple:3', 'S1:single:1']);
  assert.deepEqual(C.partnerRoomSlots(null), []); assert.deepEqual(C.partnerRoomSlots({ twin: -1, single: 'x' }), []);
  const ms = [11, 12, 13, 14, 15].map(id => ({ id }));
  let r = C.partnerRooming(ms, { twin: 2, single: 1 }, null);
  assert.deepEqual(r.of, { 11: 'T1', 12: 'T1', 13: 'T2', 14: 'T2', 15: 'S1' });
  assert.equal(Object.keys(r.auto).length, 5); assert.deepEqual(r.over, []); assert.deepEqual(r.unplaced, []); assert.equal(r.pinned, 0);
  assert.deepEqual(r.slots.map(s => s.ids), [[11, 12], [13, 14], [15]]);
  // 13번을 T1 로 지정 → 자동이던 12번이 T2 로 밀린다(방 안 순서는 명단 순)
  r = C.partnerRooming(ms, { twin: 2, single: 1 }, { 13: 'T1' });
  assert.deepEqual(r.of, { 11: 'T1', 12: 'T2', 13: 'T1', 14: 'T2', 15: 'S1' });
  assert.deepEqual(Object.keys(r.auto).map(Number).sort((a, b) => a - b), [11, 12, 14, 15]); assert.equal(r.pinned, 1);
  assert.deepEqual(r.slots.map(s => s.ids), [[11, 13], [12, 14], [15]]);
  // 싱글 지정
  r = C.partnerRooming(ms, { twin: 2, single: 1 }, { 11: 'S1' });
  assert.equal(r.of[11], 'S1'); assert.equal(r.of[15], 'T2'); assert.deepEqual(r.unplaced, []);
  // 정원보다 많이 지정 → over 표시(막지 않는다), 나머지는 남는 방에
  r = C.partnerRooming(ms, { twin: 2, single: 1 }, { 11: 'T1', 12: 'T1', 13: 'T1' });
  assert.deepEqual(r.over, ['T1']); assert.deepEqual(r.unplaced, []); assert.equal(r.of[14], 'T2'); assert.equal(r.of[15], 'T2');
  // 객실 수를 줄인 뒤 남은 옛 지정(없는 방)은 무시하고 자동으로
  r = C.partnerRooming(ms, { twin: 2, single: 1 }, { 11: 'T9', 12: 'X', 99: 'T1' });
  assert.equal(r.of[11], 'T1'); assert.ok(r.auto[11]); assert.equal(r.pinned, 0); assert.equal(r.of[99], undefined);
  // 객실이 모자라면 못 들어간 사람(unplaced)
  r = C.partnerRooming(ms, { twin: 1, single: 0 }, null);
  assert.deepEqual(r.unplaced, [13, 14, 15]); assert.equal(r.of[13], '');
  // 라벨(화면 언어별 · 호텔 제출 명단은 일본어)
  assert.equal(C.partnerRoomLabel('T2', 'ja'), 'ツイン2'); assert.equal(C.partnerRoomLabel('T2', 'ko'), '트윈2'); assert.equal(C.partnerRoomLabel('T2', 'en'), 'Twin 2');
  assert.equal(C.partnerRoomLabel('S1', 'ja'), 'シングル1'); assert.equal(C.partnerRoomLabel('R1', 'ja'), 'トリプル1'); assert.equal(C.partnerRoomLabel('R1', 'ko'), '트리플1');
  assert.equal(C.partnerRoomLabel('', 'ja'), ''); assert.equal(C.partnerRoomLabel('Z9', 'ja'), '');
});

test('partnerGolfGroups — 4명 1조 · 인원을 고르게 · 지정한 사람 먼저 · 조 안 순서는 명단 순', () => {
  const ids = n => Array.from({ length: n }, (_, i) => i + 1);
  const sizes = (n, pins) => C.partnerGolfGroups(ids(n), pins).groups.map(g => g.ids.length);
  assert.deepEqual(sizes(0), []); assert.deepEqual(sizes(1), [1]); assert.deepEqual(sizes(4), [4]); assert.deepEqual(sizes(5), [3, 2]);
  assert.deepEqual(sizes(6), [3, 3]); assert.deepEqual(sizes(7), [4, 3]); assert.deepEqual(sizes(8), [4, 4]); assert.deepEqual(sizes(9), [3, 3, 3]); assert.deepEqual(sizes(10), [4, 3, 3]);
  let g = C.partnerGolfGroups(ids(8), null);
  assert.equal(g.n, 2); assert.deepEqual(g.groups.map(x => x.ids), [[1, 2, 3, 4], [5, 6, 7, 8]]); assert.equal(g.of[5], 2); assert.equal(Object.keys(g.auto).length, 8); assert.equal(g.pinned, 0);
  // 5번을 1조로 지정 → 4번이 2조로
  g = C.partnerGolfGroups(ids(8), { 5: 1 });
  assert.deepEqual(g.groups.map(x => x.ids), [[1, 2, 3, 5], [4, 6, 7, 8]]); assert.ok(!g.auto[5]); assert.ok(g.auto[4]); assert.equal(g.pinned, 1);
  // 새 조를 만든다(8번을 3조로) → 3·3·2
  g = C.partnerGolfGroups(ids(8), { 8: 3 });
  assert.equal(g.n, 3); assert.deepEqual(g.groups.map(x => x.ids), [[1, 2, 3], [4, 5, 6], [7, 8]]);
  // 한 조에 5명 지정 → over(막지 않는다)
  g = C.partnerGolfGroups(ids(8), { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 });
  assert.deepEqual(g.over, [1]); assert.deepEqual(g.groups.map(x => x.ids), [[1, 2, 3, 4, 5], [6, 7, 8]]);
  // 잘못된 지정(0·글자·인원보다 큰 수·명단에 없는 사람)은 무시
  g = C.partnerGolfGroups(ids(4), { 1: 0, 2: 'x', 3: 99, 77: 1 });
  assert.equal(g.n, 1); assert.equal(g.pinned, 0); assert.equal(g.of[77], undefined);
  // 문자열 숫자 지정도 받는다(jsonb 에서 돌아온 값)
  g = C.partnerGolfGroups(ids(6), { 6: '1' });
  assert.deepEqual(g.groups.map(x => x.ids), [[1, 2, 6], [3, 4, 5]]);
});

test('partnerHotelList — 객실 배정(rooming)을 주면 「部屋」 열이 생기고 같은 방끼리 붙는다 · 안 주면 종전 11열 그대로', () => {
  const members = [
    { id: 1, seq_in_team: 1, name_kr: '김대표', name_en: 'KIM DAE PYO', gender: '남', is_rep: true },
    { id: 2, seq_in_team: 2, name_kr: '이영희', name_en: 'LEE YOUNG HEE', gender: '여' },
    { id: 3, seq_in_team: 3, name_kr: '박무기', name_en: 'PARK MU GI', gender: '남' },
  ];
  const team = { seq: 30012500, rep: '김대표', pax: 3, from: '2026-12-03', to: '2026-12-06' };
  const plain = C.partnerHotelList(team, members, { hotel: 'H', rooms: { twin: 1, single: 1 } });
  assert.equal(plain.head.length, 11); assert.equal(plain.head[1], '氏名（韓国語）'); assert.equal(plain.rows[1][1], '이영희');
  const r = C.partnerHotelList(team, members, { hotel: 'H', rooms: { twin: 1, single: 1 }, rooming: { 1: 'T1', 2: 'S1', 3: 'T1' } });
  assert.equal(r.head.length, 12); assert.deepEqual(r.head.slice(0, 3), ['No.', '部屋', '氏名（韓国語）']);
  assert.deepEqual(r.rows.map(x => [x[0], x[1], x[2]]), [[1, 'ツイン1', '김대표'], [2, 'ツイン1', '박무기'], [3, 'シングル1', '이영희']]);   // 방 순서(트윈 → 싱글) → 명단 순, No. 는 다시 매긴다
  assert.equal(r.rows[0][11], '代表');
  const part = C.partnerHotelList(team, members, { hotel: 'H', rooms: { twin: 1, single: 1 }, rooming: { 1: 'T1' } });   // 방이 없는 사람은 빈 칸으로 맨 뒤
  assert.deepEqual(part.rows.map(x => [x[1], x[2]]), [['ツイン1', '김대표'], ['', '이영희'], ['', '박무기']]);
});

// 검수 D14-4 — 「코스 날짜」를 줄바꿈·괄호·공백으로 나열해도 각 코스가 자기 뒤의 날짜를 받는다(앞 코스의 날짜를 다시 쓰지 않는다)
test('partnerRemarkPlan — 이름 뒤 날짜 나열(줄바꿈·괄호·공백)', () => {
  const ctx = { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-12-01', segTo: '2026-12-04' };
  const d = t => C.partnerRemarkPlan(t, ctx).golf.map(g => g.date.slice(5) + (g.explicit ? '' : '?'));
  assert.deepEqual(d('그랜드챔피언 12/1\n추오 12/2\nKAO 12/3'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('그랜드챔피언(12/1) 추오(12/2) KAO(12/3)'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('그랜드챔피언 12/2 추오 12/3'), ['12-02', '12-03']);
  assert.deepEqual(d('12/1 그랜드챔피언 12/2 추오 12/3 KAO'), ['12-01', '12-02', '12-03']);   // 날짜가 앞인 꼴은 그대로
  assert.deepEqual(d('12/1 그랜드챔피언, 12/2 추오'), ['12-01', '12-02']);
});

// 29차 반박 검토(DATE-1·4) — 날짜를 앞에 쓰는 꼴에서 날짜와 이름 사이에 낱말(오후·도착·요일·시각)이 끼어도 자기 날짜를 받는다 ·
//  날짜 뒤에 숫자(인원·티타임)가 이어져도 일(日)에 붙여 읽지 않는다 · 체류 밖 날짜는 쓰지 않는다
test('partnerRemarkPlan — 날짜가 앞/뒤 어느 쪽이든 자기 날짜 · 사이에 낀 낱말·뒤따르는 숫자', () => {
  const ctx = { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-12-01', segTo: '2026-12-05' };
  const d = t => C.partnerRemarkPlan(t, ctx).golf.map(g => g.date.slice(5) + (g.explicit ? '' : '?'));
  assert.deepEqual(d('12/1 오후 그랜드챔피언\n12/2 추오\n12/3 그린힐\n12/4 KAO'), ['12-01', '12-02', '12-03', '12-04']);
  assert.deepEqual(d('12/1 도착 그랜드챔피언 12/2 추오 12/3 KAO'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('첫날 그랜드챔피언 12/2 추오 12/3 KAO'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('12/1(월) 그랜드챔피언 12/2 추오 12/3 KAO'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('12/1 13:00 그랜드챔피언\n12/2 추오\n12/3 KAO'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('12/1 골프장 그랜드챔피언\n12/2 추오\n12/3 KAO'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('12/1 그랜드챔피언 2일차 추오 12/3 KAO'), ['12-01', '12-02', '12-03']);
  // 이름 뒤 날짜(D14-4) 는 그대로
  assert.deepEqual(d('그랜드챔피언 12/1\n추오 12/2\nKAO 12/3'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('그랜드챔피언(12/1) 추오(12/2) KAO(12/3)'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('그랜드챔피언: 12/2, 추오: 12/3'), ['12-02', '12-03']);
  // DATE-4 — 날짜 뒤의 인원·티타임
  assert.deepEqual(d('그랜드챔피언 12/1 4명\n추오 12/2 4명'), ['12-01', '12-02']);
  assert.deepEqual(d('그랜드챔피언 12/1 08:30\n추오 12/2 09:00'), ['12-01', '12-02']);
  assert.deepEqual(d('12/1 4명 그랜드챔피언\n12/2 4명 추오'), ['12-01', '12-02']);
  // 체류(12/1~12/5) 밖 날짜는 그 코스의 날짜로 쓰지 않는다(접수일·다른 구간의 날짜)
  assert.deepEqual(d('11/25 접수. 그랜드챔피언 12/2, 추오 12/3'), ['12-02', '12-03']);
  assert.deepEqual(d('11/25 그랜드챔피언, 추오'), ['12-02?', '12-03?']);                       // 5박 2코스 → 2·3일차 추정
  // 날짜 없는 코스는 앞 코스 다음 날로 잇는다
  assert.deepEqual(d('12/2 그랜드챔피언, 추오, KAO'), ['12-02', '12-03?', '12-04?']);
  // 쉼표·줄바꿈으로 끊은 조각 안의 「코스 1개 + 날짜 1개」 짝이 글의 꼴을 정한다 — 첫 코스 앞에 입국일이 적혀 있어도 「코스 → 날짜」 글이면 그렇게 읽는다
  assert.deepEqual(d('12/1 입국 그랜드챔피언 12/2, 추오 12/3, KAO'), ['12-02', '12-03', '12-04?']);
  assert.deepEqual(d('12/1 입국\n그랜드챔피언 12/2\n추오 12/3'), ['12-02', '12-03']);
  assert.deepEqual(d('12/1 그랜드챔피언, 12/2 추오, 12/3 KAO'), ['12-01', '12-02', '12-03']);
  assert.deepEqual(d('입국 12/1, 그랜드챔피언 12/2, 추오 12/3'), ['12-02', '12-03']);
});

// 29차 2차 반박 검토(PARTNER-1~4) — 날짜는 **같은 조각**(줄·쉼표·구분 슬래시로 끊은 것) 안의 코스에만 붙는다.
//  설명서가 권하는 「 / 」 구분 양식에서 앞 항목의 숫자(「싱글룸 2 / 11/5 …」)·숙박 기간(「12/1~12/5」)·입국일이 코스 날짜로 붙지 않아야 한다.
test('partnerRemarkPlan — 구분 슬래시 양식: 앞 항목의 숫자·숙박 기간·입국일은 코스 날짜가 아니다', () => {
  const mk = (from, to) => { const ctx = { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: from, segTo: to }; return t => C.partnerRemarkPlan(t, ctx).golf.map(g => g.date.slice(5) + (g.explicit ? '' : '?')); };
  let d = mk('2026-11-04', '2026-11-08');
  // PARTNER-1 — 「숫자 / M/D 코스」
  assert.deepEqual(d('워싱턴 / 싱글룸 2 / 11/5 그랜드챔피언 / 11/6 추오 / 11/7 그린힐'), ['11-05', '11-06', '11-07']);
  assert.deepEqual(d('워싱턴 트윈 2 / 11/5 그랜드챔피언 / 11/6 추오'), ['11-05', '11-06']);
  assert.deepEqual(d('여행사: 가나투어 / 워싱턴 / 싱글룸 2 / 11/5 그랜드챔피언 / 11/6 추오 / 11/7 그린힐'), ['11-05', '11-06', '11-07']);
  assert.deepEqual(d('워싱턴 / 싱글룸 / 11/5 그랜드챔피언 / 11/6 추오'), ['11-05', '11-06']);
  assert.deepEqual(d('4명 / 11/5 그랜드챔피언 / 11/6 추오'), ['11-05', '11-06']);
  assert.deepEqual(d('싱글룸2/11/5그랜드챔피언/11/6추오'), ['11-05', '11-06']);                       // 붙여 쓴 꼴 — 수가 셋 이어지면 뒤의 둘이 날짜
  assert.deepEqual(d('26/11/5 그랜드챔피언, 26/11/6 추오'), ['11-05', '11-06']);                     // 두 자리 연도
  assert.deepEqual(d('2026/11/5 그랜드챔피언, 2026/11/6 추오'), ['11-05', '11-06']);
  // PARTNER-2 — 숙박 기간·입국일·귀국일
  assert.deepEqual(d('11/4 입국 / 그랜드챔피언 11/5 / 추오 11/6 / 11/8 귀국'), ['11-05', '11-06']);
  assert.deepEqual(d('워싱턴 11/4~11/8 / 그랜드챔피언 11/5 / 추오 11/6'), ['11-05', '11-06']);
  assert.deepEqual(d('워싱턴 11/4-11/8 트윈 2 / 그랜드챔피언 11/5 / 추오 11/6'), ['11-05', '11-06']);
  assert.deepEqual(d('워싱턴 11/4~11/8 트윈 2\n골프장: 그랜드챔피언, 추오, 그린힐'), ['11-05?', '11-06?', '11-07?']);
  // PARTNER-3 — 「코스 / M/D 코스」: 앞 코스가 뒤 코스의 날짜를 가져가지 않는다
  assert.deepEqual(d('워싱턴 / 그랜드챔피언 / 11/6 추오 / 11/7 그린힐'), ['11-05?', '11-06', '11-07']);
  assert.deepEqual(d('골프장: 그랜드챔피언 / 11/6 추오 / 11/7 그린힐'), ['11-05?', '11-06', '11-07']);
  assert.deepEqual(d('워싱턴 / 싱글룸 2 / 그랜드챔피언 / 11/6 추오 / 11/7 그린힐'), ['11-05?', '11-06', '11-07']);
  // PARTNER-4 — 차수를 이름 뒤에 적은 꼴
  assert.deepEqual(d('그랜드챔피언 2일차, 추오 3일차'), ['11-05', '11-06']);
  assert.deepEqual(d('그랜드챔피언 2일차 / 추오 3일차 / KAO 4일차'), ['11-05', '11-06', '11-07']);
  assert.deepEqual(d('2일차 그랜드챔피언 / 3일차 추오'), ['11-05', '11-06']);

  d = mk('2026-12-01', '2026-12-05');
  assert.deepEqual(d('워싱턴 12/1~12/5\n골프장: 그랜드챔피언, 추오, KAO'), ['12-02?', '12-03?', '12-04?']);
  assert.deepEqual(d('워싱턴 (12/1~12/5) / 골프장: 그랜드챔피언, 추오, KAO'), ['12-02?', '12-03?', '12-04?']);
  assert.deepEqual(d('12/1 입국\n골프장: 그랜드챔피언, 추오, 그린힐'), ['12-02?', '12-03?', '12-04?']);
  assert.deepEqual(d('12/1 입국 12/5 귀국 / 그랜드챔피언, 추오, KAO'), ['12-02?', '12-03?', '12-04?']);
  assert.deepEqual(d('12/1 입국 12/5 귀국 그랜드챔피언 추오 KAO'), ['12-02?', '12-03?', '12-04?']);   // 구분자가 없어도 귀국일은 코스 날짜가 아니다
  assert.deepEqual(d('골프 12/2, 12/3, 12/4\n코스: 그랜드챔피언, 추오, KAO'), ['12-02?', '12-03?', '12-04?']);
  assert.deepEqual(d('12/1 입국 / 그랜드챔피언 12/2 / 추오 12/3 / 12/5 귀국'), ['12-02', '12-03']);
  assert.deepEqual(d('워싱턴 12/1~12/5 / 그랜드챔피언 12/2 / 추오 12/3'), ['12-02', '12-03']);
  assert.deepEqual(d('워싱턴 / 싱글룸 2 / 12/2 그랜드챔피언 / 12/3 추오'), ['12-02', '12-03']);
  assert.deepEqual(d('워싱턴 트윈 2 / 12/2 그랜드챔피언 / 12/3 추오 / 12/4 KAO'), ['12-02', '12-03', '12-04']);
  assert.deepEqual(d('워싱턴 / 그랜드챔피언 / 12/3 추오 / 12/4 KAO'), ['12-02?', '12-03', '12-04']);
  // 날짜만 적힌 줄 + 코스만 적힌 줄(줄을 나눠 적은 꼴) — 바로 이웃한 줄끼리만 잇는다
  assert.deepEqual(d('12/2\n그랜드챔피언\n12/3\n추오'), ['12-02', '12-03']);
  assert.deepEqual(d('그랜드챔피언\n12/2\n추오\n12/3'), ['12-02', '12-03']);
  assert.deepEqual(d('12/2(수)\n그랜드챔피언\n12/3(목)\n추오'), ['12-02', '12-03']);
  // 한 줄에 날짜 하나·코스 하나면 사이에 말이 끼어도 그 코스의 날짜
  assert.deepEqual(d('12/2 오전 08:30 티오프 그랜드챔피언\n12/3 추오'), ['12-02', '12-03']);

  d = mk('2026-12-30', '2027-01-03');
  assert.deepEqual(d('워싱턴 싱글 1 / 1/2 추오'), ['01-02']);
  assert.deepEqual(d('워싱턴 트윈 1 / 12/31 그랜드챔피언 / 1/2 추오'), ['12-31', '01-02']);
});

test('partnerRemarkPlan — 날짜 앞뒤의 다른 수: 「트윈 2 11/5 코스」·「코스 11/5/4명」·「싱글룸2/2일차 코스」', () => {
  const ctx = { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-11-04', segTo: '2026-11-08' };
  const d = t => C.partnerRemarkPlan(t, ctx).golf.map(g => g.date.slice(5) + (g.explicit ? '' : '?'));
  assert.deepEqual(d('워싱턴 트윈 2 11/5 그랜드챔피언 / 11/6 추오'), ['11-05', '11-06']);          // 빈칸으로 띄운 앞 수는 날짜에 붙지 않는다
  assert.deepEqual(d('워싱턴 / 싱글룸 2 11/5 그랜드챔피언, 11/6 추오'), ['11-05', '11-06']);
  assert.deepEqual(d('그랜드챔피언 11/5/4명/추오 11/6/4명'), ['11-05', '11-06']);                   // 날짜 뒤 「/N명」은 인원
  assert.deepEqual(d('워싱턴/싱글룸2/2일차 그랜드챔피언 3일차 추오'), ['11-05', '11-06']);          // 「2/2일차」의 2/2 는 날짜가 아니다
  assert.deepEqual(d('싱글룸2/11/5그랜드챔피언/11/6추오'), ['11-05', '11-06']);                     // 종전대로
  assert.deepEqual(d('2026/11/5 그랜드챔피언, 2026/11/6 추오'), ['11-05', '11-06']);
});

test('partnerRemarkPlan — 뿌리가 같은 호텔·골프장 이름(「○○호텔」·「○○골프」): 다른 등록표의 더 긴 이름 안에 든 짧은 별칭은 세지 않는다', () => {
  //  접미(호텔·골프)를 뗀 짧은 별칭이 서로 같다 — 「가나다호텔」 안의 「가나다」를 골프장으로, 「가나다골프」 안의 「가나다」를 호텔로 읽으면 안 된다
  const HS = [{ id: 1, name_ko: '가나다호텔' }, { id: 2, name_ko: '라마바호텔' }], CS2 = [{ id: 7, name_ko: '가나다골프' }];
  const ctx = { pax: 4, hotels: HS, courses: CS2, segFrom: '2026-11-16', segTo: '2026-11-19' };
  const g = p => p.golf.map(x => x.date.slice(5) + '@' + x.courseId + (x.explicit ? '' : '?'));
  const a = C.partnerRemarkPlan('가나다호텔 / 11/17 골프장: 가나다골프', ctx);            // 라운드는 뒤의 한 번뿐(호텔 이름은 코스가 아니다)
  assert.equal(a.hotelId, 1); assert.deepEqual(a.hotels, [1]); assert.deepEqual(g(a), ['11-17@7']); assert.equal(a.golfAssumed, 0);
  const b = C.partnerRemarkPlan('골프장: 가나다골프, 가나다골프', ctx);                   // 호텔을 적지 않은 비고 — 골프장 이름으로 호텔이 채워지지 않는다
  assert.equal(b.hotelId, null); assert.deepEqual(b.hotels, []); assert.equal(b.golf.length, 2);
  const c = C.partnerRemarkPlan('라마바호텔 / 골프장: 가나다골프', ctx);                  // 다른 호텔을 적은 비고 — 호텔이 둘로 읽히지 않는다
  assert.equal(c.hotelId, 2); assert.deepEqual(c.hotels, [2]); assert.equal(c.golf.length, 1);
  const d = C.partnerRemarkPlan('가나다호텔 / 골프장: 가나다', ctx);                      // 뿌리만 적은 이름은 어느 쪽인지 알 수 없다 — 종전대로(호텔은 처음 나온 것, 코스 1회)
  assert.equal(d.hotelId, 1); assert.deepEqual(d.hotels, [1]); assert.equal(d.golf.length, 1);
  //  겹치지 않는 이름(실제 등록표 꼴)은 그대로
  const e = C.partnerRemarkPlan('워싱턴 / 11/17 그랜드챔피언 / 11/18 추오', { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-11-16', segTo: '2026-11-19' });
  assert.equal(e.hotels.length, 1); assert.deepEqual(e.golf.map(x => x.date.slice(5)), ['11-17', '11-18']);
});

test('partnerFindNames — 영문 별칭의 글자 경계는 원문에서 본다: 공백·줄바꿈·문장부호 너머의 영문은 다른 낱말이다', () => {
  //  정규화(공백·문장부호 제거)한 글에서 경계를 보면 「TAU twin」이 「tautwin」이 되어 호텔을 놓친다
  const ids = (t, rows) => C.partnerFindNames(t, rows).map(h => h.id);
  assert.deepEqual(ids('TAU twin 2', HOTELS), [2]);
  assert.deepEqual(ids('Washington Hotel', HOTELS), [1]);
  assert.deepEqual(ids('KAO\nTAU', HOTELS), [2]); assert.deepEqual(ids('KAO\nTAU', COURSES), [4]);
  assert.deepEqual(ids('hotel: tau / golf: kao cc, KAO', COURSES), [4, 4]);
  assert.deepEqual(ids('restaurant 예약', HOTELS), []);                      // 낱말 한가운데는 여전히 아니다
  assert.deepEqual(ids('taurus / kaolin', HOTELS.concat(COURSES)), []);
  assert.deepEqual(ids('11/11KAO', COURSES), [4]);                          // 숫자·날짜에 붙은 것은 종전대로
  const en = [{ id: 9, name_ko: '가나다', aliases: 'aso trial' }, { id: 8, name_ko: '라마바', aliases: 'minami aso' }];
  assert.deepEqual(ids('Minami Aso Trial', en), [8]);                       // 겹치면 앞의 긴 이름
  //  플랜에서도 — 영문으로 적은 호텔·골프장
  const p = C.partnerRemarkPlan('Washington Hotel twin 2 / 11/5 KAO CC', { pax: 4, hotels: HOTELS, courses: COURSES, segFrom: '2026-11-04', segTo: '2026-11-08' });
  assert.equal(p.hotelId, 1); assert.deepEqual(p.golf.map(g => g.date.slice(5) + '@' + g.courseId + (g.explicit ? '' : '?')), ['11-05@4']);
});

// LGC 예약번호(Min 2026-11-25 「LGC 에서 받은 예약은 LGC 예약번호도 우리 번호 옆에」) — 엠클릭 이관 때 비고 앞에 「LGC0001 / …」 로 적었다.
test('lgcNo — 비고(현지 비고 먼저)에서 LGC 번호를 읽는다 · 없거나 「예약번호없어」면 빈값', () => {
  assert.equal(C.lgcNo('LGC0046 / 타우(트윈, 2방)'), 'LGC0046');
  assert.equal(C.lgcNo('lgc 0112/워싱턴(싱글4방) / KE'), 'LGC0112');          // 소문자·띄어쓰기·붙여 쓴 / 도 같은 번호
  assert.equal(C.lgcNo('LGC-0085 워싱턴 (2인 1실)'), 'LGC0085');
  assert.equal(C.lgcNo('예약번호없어 / 토요코인(트윈,4방)'), '');
  assert.equal(C.lgcNo('', 'LGC0099 / 아마넥'), 'LGC0099');                 // 현지 비고가 비면 비고에서
  assert.equal(C.lgcNo('LGC0100 / 타우', 'LGC0001 / 다른 글'), 'LGC0100');    // 둘 다 있으면 현지 비고가 먼저
  assert.equal(C.lgcNo('호텔 LGC 블록 확인'), '');                           // 숫자 없는 LGC 는 번호가 아니다
  assert.equal(C.lgcNo(null, undefined), '');
});

// ── 요금 요일 4구분 · 인솔 날 구분(Min 2026-11-25 「평일 휴일로 나누지말고 월~목, 금, 토, 일」「인솔요금은 출·귀국일이나 라운딩 없는 날은 비용이 다를 수 있음」) ──
test('partnerDayType — 호텔 밤 = 월~목 mt · 금 fri · 토 sat · 일 sun, 祝前日 밤 = 토 · 월~목 祝日 밤 = 일', () => {
  assert.equal(C.partnerDayType('2026-11-04'), 'mt');     // 수
  assert.equal(C.partnerDayType('2026-11-05'), 'mt');     // 목
  assert.equal(C.partnerDayType('2026-11-06'), 'fri');
  assert.equal(C.partnerDayType('2026-11-07'), 'sat');
  assert.equal(C.partnerDayType('2026-11-08'), 'sun');
  assert.equal(C.partnerDayType('2026-11-09'), 'mt');     // 월
  assert.equal(C.partnerDayType('2026-11-02'), 'sat');    // 월요일 · 文化の日 전날(祝前日)
  assert.equal(C.partnerDayType('2026-11-03'), 'sun');    // 화요일 祝日(다음 날은 평일)
  assert.equal(C.partnerDayType('2026-12-31'), 'sat');    // 목요일 · 元日 전날
  assert.equal(C.partnerDayType('2027-01-01'), 'fri');    // 금요일 祝日 — 금은 금(다음 날 토는 祝日 아님)
  assert.equal(C.partnerDayType(''), 'mt');
  // 4구분이 옛 2구분(wk/hi)과 어긋나지 않는다: mt ⇔ wk (옛 값을 fri·sat·sun = hi 로 옮기면 금액이 같다)
  for (let d = new Date(2025, 0, 1); d < new Date(2029, 0, 1); d.setDate(d.getDate() + 1)) {
    const ds = C.fmtDate(d); assert.equal(C.partnerDayType(ds) === 'mt', C.partnerNightType(ds) === 'wk', ds);
  }
});
test('partnerGolfDay — 골프 = 월~목 mt · 금 fri · 토 sat · 일/祝日 sun (옛 wk = mt·fri)', () => {
  assert.equal(C.partnerGolfDay('2026-11-05'), 'mt');
  assert.equal(C.partnerGolfDay('2026-11-06'), 'fri');
  assert.equal(C.partnerGolfDay('2026-11-07'), 'sat');
  assert.equal(C.partnerGolfDay('2026-11-08'), 'sun');
  assert.equal(C.partnerGolfDay('2026-11-03'), 'sun');    // 祝日
  assert.equal(C.partnerGolfDay('2026-11-02'), 'mt');     // 祝前日이라도 골프는 그날 기준
  assert.equal(C.partnerGolfDay('2028-04-29'), 'sat');    // 토요일 祝日 = 토(옛 규칙과 같다)
  for (let d = new Date(2025, 0, 1); d < new Date(2029, 0, 1); d.setDate(d.getDate() + 1)) {
    const ds = C.fmtDate(d), n = C.partnerGolfDay(ds), o = C.partnerGolfType(ds);
    assert.equal(o === 'wk' ? (n === 'mt' || n === 'fri') : n === o, true, ds);
  }
});
test('partnerPrice — 경로 여러 개(새 칸 → 옛 칸) 는 줄 단위로: 좁은 줄의 옛 칸이 넓은 줄의 새 칸보다 앞선다', () => {
  const rows = [
    { id: 1, kind: 'hotel', ref_id: 7, from_date: null, to_date: null, prices: { twin: { mt: 100 } } },
    { id: 2, kind: 'hotel', ref_id: 7, from_date: '2027-02-01', to_date: '2027-02-28', prices: { twin: { wk: 150 } } }];
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-02-03', [['twin', 'mt'], ['twin', 'wk']]), 150);
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-03-03', [['twin', 'mt'], ['twin', 'wk']]), 100);
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-03-03', ['twin', 'mt']), 100);   // 한 경로(종전 꼴)도 그대로
  assert.equal(C.partnerPrice(rows, 'hotel', 7, '2027-03-03', [['twin', 'sat'], ['twin', 'hi']]), null);
});
test('partnerQuote — 요일 4구분 요금(호텔·골프) · 옛 wk/hi 칸도 계속 읽는다', () => {
  const rows = [
    { id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, fri: 150, sat: 200, sun: 120 }, single: { mt: 160, fri: 210, sat: 260, sun: 180 } } },
    { id: 2, kind: 'golf', ref_id: 3, prices: { mt: 10, fri: 11, sat: 20, sun: 30 } },
    { id: 3, kind: 'guide', ref_id: null, prices: { day: 5 } }];
  // 월 11/9 ~ 월 11/16 = 7박(월화수목 금 토 일), 골프 코스 3 밤마다
  const golf = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'].map(date => ({ date, courseId: 3 }));
  const q = C.partnerQuote({ from: '2026-11-09', to: '2026-11-16', hotelId: 7, twin: 1, single: 1, pax: 3, golf }, rows);
  assert.equal(q.golf, 10 * 4 + 11 + 20 + 30);
  assert.equal(q.twin, (100 * 4 + 150 + 200 + 120) + q.golf + 5 * 7);
  assert.equal(q.single, (160 * 4 + 210 + 260 + 180) + q.golf + 5 * 7);
  assert.equal(q.complete, true);
  // 옛 칸만 있는 줄 = 종전 금액(mt ← wk · fri/sat/sun ← hi · 골프 mt/fri ← wk)
  const old = [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { wk: 100, hi: 200 } } }, { id: 2, kind: 'golf', ref_id: 3, prices: { wk: 10, sat: 20, sun: 30 } }];
  const q2 = C.partnerQuote({ from: '2026-11-09', to: '2026-11-16', hotelId: 7, twin: 1, pax: 2, golf }, old);
  assert.equal(q2.twin, (100 * 4 + 200 * 3) + (10 * 5 + 20 + 30)); assert.equal(q2.complete, true);
  // 금 칸이 빈 새 줄 → 그 줄의 옛 칸도 없으면 빠진 칸(missing)
  const q3 = C.partnerQuote({ from: '2026-11-13', to: '2026-11-14', hotelId: 7, twin: 1, pax: 2, golf: [] }, [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, sat: 200 } } }]);
  assert.deepEqual(q3.missing, ['hotel:2026-11-13']);
});
test('partnerQuote — 인솔 = 날마다: 입국일 arr · 귀국일 dep · 라운딩 없는 날 noround · 그 밖 day (빈 칸: arr·noround = day, dep = 0)', () => {
  const base = [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, fri: 100, sat: 100, sun: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { mt: 10, fri: 10, sat: 10, sun: 10 } }];
  // 11/9(입국)~11/13(귀국) 4박, 라운딩 11/9·11/10·11/12 → 11/11 은 라운딩 없는 날
  const o = { from: '2026-11-09', to: '2026-11-13', hotelId: 7, twin: 1, pax: 2, golf: [{ date: '2026-11-09' }, { date: '2026-11-10' }, { date: '2026-11-12' }] };
  const all = C.partnerQuote(o, base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 5, arr: 7, noround: 3, dep: 2 } }]));
  assert.equal(all.guide, 7 + 5 + 3 + 5 + 2);
  assert.deepEqual(all.guideDays, { arr: 1, day: 2, noround: 1, dep: 1 });
  assert.equal(all.twin, 400 + 30 + all.guide);
  const dayOnly = C.partnerQuote(o, base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 5 } }]));
  assert.equal(dayOnly.guide, 5 * 4);                     // 종전과 같다(밤마다 1일분 · 귀국일 0)
  // 상품 줄의 빈 칸 → 그 줄의 day(같은 줄 안에서 먼저), 그 줄에 day 도 없으면 공통 줄
  const brand = C.partnerQuote(Object.assign({ brand: 'trial' }, o), base.concat([
    { id: 3, kind: 'guide', ref_id: null, prices: { day: 5, arr: 7, dep: 2 } },
    { id: 4, kind: 'guide', ref_id: 2, prices: { day: 9 } }]));
  assert.equal(brand.guide, 9 + 9 + 9 + 9 + 2);           // 귀국일은 트라이얼 줄에 dep 이 없어 공통 줄의 dep
  // 1박: 입국일 + 귀국일
  const one = C.partnerQuote({ from: '2026-11-09', to: '2026-11-10', hotelId: 7, twin: 1, pax: 2 }, base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 5, arr: 7, dep: 2 } }]));
  assert.equal(one.guide, 7 + 2); assert.deepEqual(one.guideDays, { arr: 1, day: 0, noround: 0, dep: 1 });
  // 골프 날짜를 따로 주지 않으면(밤마다 1라운드) 라운딩 없는 날은 없다
  const dflt = C.partnerQuote({ from: '2026-11-09', to: '2026-11-13', hotelId: 7, twin: 1, pax: 2 }, base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 5, noround: 1 } }]));
  assert.equal(dflt.guide, 5 * 4 + 1); assert.equal(dflt.guideDays.noround, 0);   // 2026-12-14: 「라운딩 없는 날」 값이 있으면 귀국일(라운드 없음)도 그 값 — 귀국일 칸이 비어 있을 때
});

test('partnerQuote — 인솔: 「라운딩 없는 날」 값이 있는 상품은 라운드 유무로 가른다(현지 회신 2026-12-14 — 가상 요금)', () => {
  const base = [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, fri: 100, sat: 100, sun: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { mt: 10, fri: 10, sat: 10, sun: 10 } }];
  const G = [{ id: 3, kind: 'guide', ref_id: null, prices: { day: 40, noround: 20 } }];
  const q = (from, to, golf, pax) => C.partnerQuote(Object.assign({ from, to, hotelId: 7, twin: 1, pax: pax || 4 }, golf ? { golfDates: golf } : {}), base.concat(G));
  // 기본 일정(묵는 날마다 라운드, 귀국일은 없음): 2박 = 40+40+20 · 3박 · 4박
  assert.equal(q('2026-11-09', '2026-11-11').guide, 100);
  assert.equal(q('2026-11-09', '2026-11-12').guide, 140);
  assert.equal(q('2026-11-09', '2026-11-13').guide, 180);
  // 입국일에 라운드가 없으면 그날은 「라운딩 없는 날」 값
  assert.equal(q('2026-11-09', '2026-11-11', ['2026-11-10']).guide, 20 + 40 + 20);
  // 귀국일에 라운드가 있으면 그날은 일반일 값
  assert.equal(q('2026-11-09', '2026-11-11', ['2026-11-09', '2026-11-10', '2026-11-11']).guide, 40 + 40 + 40);
  // 입국일·귀국일 칸을 따로 적으면 그 값이 먼저다(종전 규칙 그대로)
  const ex = C.partnerQuote({ from: '2026-11-09', to: '2026-11-11', hotelId: 7, twin: 1, pax: 4, golfDates: ['2026-11-10', '2026-11-11'] }, base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 40, noround: 20, arr: 7, dep: 2 } }]));
  assert.equal(ex.guide, 7 + 40 + 2);
  // 「라운딩 없는 날」 값이 없는 상품은 종전과 같다: 입국일 = 일반일, 귀국일 = 0(라운드가 있어도)
  const old = C.partnerQuote({ from: '2026-11-09', to: '2026-11-11', hotelId: 7, twin: 1, pax: 4, golfDates: ['2026-11-10', '2026-11-11'] }, base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 30 } }]));
  assert.equal(old.guide, 30 + 30 + 0);
});

test('partnerQuote — 인원 미달: 최소 출발 인원(min_pax) 칸이 있으면 「그 인원분 인솔비를 실제 인원이 나눠 냄」(100 단위 올림) — 가상 요금', () => {
  const base = [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, fri: 100, sat: 100, sun: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { mt: 10, fri: 10, sat: 10, sun: 10 } }];
  const G = [{ id: 3, kind: 'guide', ref_id: null, prices: { day: 700, noround: 300, min_pax: 4, short3: 9, short2: 9 } }];   // min_pax 가 있으면 short3·short2(1박당) 칸은 쓰지 않는다
  const s = (to, pax) => C.partnerQuote({ from: '2026-11-09', to, hotelId: 7, twin: 1, pax }, base.concat(G));
  // 인솔 합계: 2박 700+700+300 = 1700 · 3박 2400 · 4박 3100. 3명 = 합계÷3 올림 · 2명 = 합계 그대로
  assert.equal(s('2026-11-11', 3).short, 600); assert.equal(s('2026-11-12', 3).short, 800); assert.equal(s('2026-11-13', 3).short, 1100);
  assert.equal(s('2026-11-11', 2).short, 1700); assert.equal(s('2026-11-12', 2).short, 2400); assert.equal(s('2026-11-13', 2).short, 3100);
  assert.equal(s('2026-11-11', 4).short, 0); assert.equal(s('2026-11-11', 6).short, 0);
  const q = s('2026-11-11', 3); assert.equal(q.twin, 200 + 20 + 1700 + 600);   // 1인 요금에 들어간다
  const one = s('2026-11-11', 1); assert.equal(one.short, 0); assert.equal(one.shortUnknown, true);   // 1명 = 건별 견적
  // 묶음이면 묶음 전체 인원(shortPax)으로
  assert.equal(C.partnerQuote({ from: '2026-11-09', to: '2026-11-11', hotelId: 7, twin: 1, pax: 2, shortPax: 4 }, base.concat(G)).short, 0);
});

test('partnerQuote — 인솔: 라운드 유무 판정은 줄 단위 — 공통 줄에만 「라운딩 없는 날」 값이 있으면 상품 줄의 상품은 종전 규칙(검수 2026-12-14)', () => {
  const base = [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, fri: 100, sat: 100, sun: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { mt: 10, fri: 10, sat: 10, sun: 10 } }];
  const rows = base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 40, noround: 20 } }, { id: 4, kind: 'guide', ref_id: 2, prices: { day: 50 } }]);
  const o = { from: '2026-11-09', to: '2026-11-12', hotelId: 7, twin: 1, pax: 4, golfDates: ['2026-11-09', '2026-11-11'] };
  assert.equal(C.partnerQuote(Object.assign({ brand: 'trial' }, o), rows).guide, 50 + 50 + 50 + 0);    // 상품 줄: 라운드 없는 날 = 그 줄의 일반일 · 귀국일 0
  assert.equal(C.partnerQuote(Object.assign({ brand: 'kumamoto' }, o), rows).guide, 40 + 20 + 40 + 20);   // 공통 줄을 쓰는 상품: 라운드 유무로
});

test('partnerQuote — 인솔: 기간이 좁은 줄에 일반일만 적어도 같은 층의 「라운딩 없는 날」 값이 쓰인다 · 일반일 값이 없는 상품 줄은 공통 층(검수 2026-12-14 2차)', () => {
  const base = [{ id: 1, kind: 'hotel', ref_id: 7, prices: { twin: { mt: 100, fri: 100, sat: 100, sun: 100 } } }, { id: 2, kind: 'golf', ref_id: null, prices: { mt: 10, fri: 10, sat: 10, sun: 10 } }];
  const rows = base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 40, noround: 20 } },
    { id: 4, kind: 'guide', ref_id: null, from_date: '2026-11-10', to_date: '2026-11-12', prices: { day: 60 } }]);
  const q = (to, golf) => C.partnerQuote(Object.assign({ from: '2026-11-09', to, hotelId: 7, twin: 1, pax: 4 }, golf ? { golfDates: golf } : {}), rows).guide;
  assert.equal(q('2026-11-12'), 40 + 60 + 60 + 20);          // 귀국일이 좁은 기간 안이어도 귀국일분이 붙는다
  assert.equal(q('2026-11-13'), 40 + 60 + 60 + 60 + 20);
  assert.equal(q('2026-11-13', ['2026-11-09', '2026-11-10', '2026-11-12']), 40 + 60 + 20 + 60 + 20);   // 좁은 기간 안의 쉬는 날 = 라운딩 없는 날 값
  // 상품 줄에 일반일·라운딩 없는 날이 없으면(다른 칸만 적은 줄) 공통 층으로 판정·계산한다
  const rows2 = base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 40, noround: 20 } }, { id: 4, kind: 'guide', ref_id: 2, prices: { van_fuk: 100 } }]);
  assert.equal(C.partnerQuote({ brand: 'trial', from: '2026-11-09', to: '2026-11-11', hotelId: 7, twin: 1, pax: 4, golfDates: ['2026-11-10'] }, rows2).guide, 20 + 40 + 20);
});

test('partnerQuote — 인원 미달 가산(3명·2명, 1인·1박) · 2인 1조 할증(2명 조만, 라운드마다 평일/토·일·공휴일) — 가상 요금', () => {
  const R = [
    { id: 1, kind: 'hotel', ref_id: null, prices: { twin: { mt: 10, fri: 10, sat: 10, sun: 10 }, single: { mt: 20, fri: 20, sat: 20, sun: 20 } } },
    { id: 2, kind: 'golf', ref_id: null, prices: { mt: 5, fri: 5, sat: 5, sun: 5 } },
    { id: 3, kind: 'guide', ref_id: null, prices: { day: 1, short3: 30, short2: 50, two_wk: 7, two_hi: 9 } },
  ];
  // 2027-02-05(금)~02-08(월) 3박 · 라운드 금·토·일
  const G = ['2027-02-05', '2027-02-06', '2027-02-07'];
  const base = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 2, pax: 4, golfDates: G }, R);
  assert.equal(base.short, 0); assert.equal(base.twoTotal, 0);
  assert.equal(base.twin, 30 + 15 + 3); assert.equal(base.total, 48 * 4);
  // 3명 = 1인·1박 30 → 1인 +90
  const q3 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 1, single: 1, pax: 3, golfDates: G }, R);
  assert.equal(q3.short, 90); assert.equal(q3.shortPax, 3); assert.equal(q3.twin, 48 + 90); assert.equal(q3.twoTotal, 0);
  // 2명 = 미달 1인·1박 50 + 2인 1조(금 7 · 토 9 · 일 9 = 1인 25 × 2명)
  const q2 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 1, pax: 2, golfDates: G, twoSome: 2 }, R);
  assert.equal(q2.short, 150); assert.equal(q2.twoPer, 25); assert.equal(q2.twoPersons, 2); assert.equal(q2.twoTotal, 50);
  assert.equal(q2.twin, 48 + 150); assert.equal(q2.total, (48 + 150) * 2 + 50);
  // 묶음 전체 인원(shortPax)이 4명 이상이면 미달 아님 · 5명을 3·2 로 두면 2명분만 할증
  const q5 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 1, pax: 2, shortPax: 6, golfDates: G, twoSome: 0 }, R);
  assert.equal(q5.short, 0); assert.equal(q5.total, 48 * 2);
  const q32 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 2, single: 1, pax: 5, golfDates: G, twoSome: 2 }, R);
  assert.equal(q32.short, 0); assert.equal(q32.twoTotal, 50);
  // 1명 = 규칙 없음 → 가산하지 않고 표시만
  const q1 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', single: 1, pax: 1, golfDates: G }, R);
  assert.equal(q1.short, 0); assert.equal(q1.shortUnknown, true);
  // 요금 칸이 없으면 종전과 같다
  const old = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 1, pax: 2, golfDates: G, twoSome: 2 }, R.map(r => r.kind === 'guide' ? { ...r, prices: { day: 1 } } : r));
  assert.equal(old.short, 0); assert.equal(old.twoTotal, 0); assert.equal(old.total, 48 * 2);
});

test('partnerQuote — 후쿠오카 송영(1대 요금 × 대수 ÷ 인원, 입국·귀국 각각 · 9명부터 2대) — 가상 요금', () => {
  const base = [
    { id: 1, kind: 'hotel', ref_id: null, prices: { twin: { mt: 10, fri: 10, sat: 10, sun: 10 } } },
    { id: 2, kind: 'golf', ref_id: null, prices: { mt: 5, fri: 5, sat: 5, sun: 5 } },
  ];
  const G = ['2027-02-05', '2027-02-06', '2027-02-07'];
  const R = base.concat([{ id: 3, kind: 'guide', ref_id: null, prices: { day: 4, dep: 2, van_fuk: 100 } }]);
  const q0 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 2, pax: 4, golfDates: G }, R);
  assert.equal(q0.fuk, 0); assert.equal(q0.twin, 30 + 15 + 14);
  // 4명 · 입국만 후쿠오카 = 100/4 = 25 · 입·귀국 둘 다 = 50
  const q1 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 2, pax: 4, golfDates: G, fukLegs: 1 }, R);
  assert.equal(q1.fuk, 25); assert.equal(q1.vans, 1); assert.equal(q1.twin, 59 + 25);
  const q2 = C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 2, pax: 4, golfDates: G, fukLegs: 2 }, R);
  assert.equal(q2.fuk, 50);
  // 10명 = 2대 → 100×2/10 = 20 · 나누어떨어지지 않으면 원 단위 반올림(3명 = 33)
  assert.equal(C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 5, pax: 10, golfDates: G, fukLegs: 1 }, R).fuk, 20);
  assert.equal(C.partnerQuote({ from: '2027-02-05', to: '2027-02-08', twin: 1, single: 1, pax: 3, golfDates: G, fukLegs: 1 }, R).fuk, 33);
});

test('더블 객실(Min 2026-12-10) — 방 목록·배정(D 키, 2명) · 비고 읽기(「더블1실, 트윈1실」) · 견적(더블 칸, 비면 트윈 요금) · 호텔 명단 표기', () => {
  // 방 목록: 트윈 → 더블 → 트리플 → 싱글
  assert.deepEqual(C.partnerRoomSlots({ twin: 1, dbl: 1, single: 1 }).map(s => s.key + ':' + s.cap), ['T1:2', 'D1:2', 'S1:1']);
  assert.equal(C.partnerRoomLabel('D1', 'ko'), '더블1'); assert.equal(C.partnerRoomLabel('D2', 'ja'), 'ダブル2');
  const ms = [1, 2, 3, 4, 5].map(id => ({ id }));
  const R = C.partnerRooming(ms, { twin: 1, dbl: 1, single: 1 }, {});
  assert.deepEqual([R.of[1], R.of[2], R.of[3], R.of[4], R.of[5]], ['T1', 'T1', 'D1', 'D1', 'S1']); assert.equal(R.unplaced.length, 0);
  // 비고 읽기
  const ctx = { pax: 4, hotels: [], courses: [], segFrom: '2026-12-26', segTo: '2026-12-29' };
  const p = C.partnerRemarkPlan('GC0110 / 타우(더블1실, 트윈1실) / 한옥', ctx);
  assert.equal(p.dbl, 1); assert.equal(p.twin, 1); assert.equal(p.single, 0); assert.equal(p.empty, false);
  const p2 = C.partnerRemarkPlan('더블룸 2', ctx); assert.equal(p2.dbl, 2); assert.equal(p2.twin, 0);
  const p3 = C.partnerRemarkPlan('ダブル 1 / シングル 1', Object.assign({}, ctx, { pax: 3 })); assert.equal(p3.dbl, 1);
  const p0 = C.partnerRemarkPlan('워싱턴 / 싱글룸 1', ctx); assert.equal(p0.dbl, 0);
  // 인원보다 많이 적으면 줄인다
  assert.equal(C.partnerRemarkPlan('더블 5실', ctx).dbl, 2);
  // 견적: 더블 칸이 없으면 트윈 요금, 있으면 그 요금
  const base = [{ id: 2, kind: 'golf', ref_id: null, prices: { mt: 5, fri: 5, sat: 5, sun: 5 } }, { id: 3, kind: 'guide', ref_id: null, prices: { day: 1 } }];
  const H1 = base.concat([{ id: 1, kind: 'hotel', ref_id: null, prices: { twin: { mt: 10, fri: 10, sat: 10, sun: 10 } } }]);
  const q1 = C.partnerQuote({ from: '2027-02-01', to: '2027-02-03', twin: 1, dbl: 1, pax: 4 }, H1);
  assert.equal(q1.dbl, q1.twin); assert.equal(q1.persons, 4); assert.equal(q1.roomsMatch, true); assert.equal(q1.total, q1.twin * 4);
  const H2 = base.concat([{ id: 1, kind: 'hotel', ref_id: null, prices: { twin: { mt: 10, fri: 10, sat: 10, sun: 10 }, dbl: { mt: 8, fri: 8, sat: 8, sun: 8 } } }]);
  const q2 = C.partnerQuote({ from: '2027-02-01', to: '2027-02-03', twin: 1, dbl: 1, pax: 4 }, H2);
  assert.equal(q2.twin - q2.dbl, 4); assert.equal(q2.total, q2.twin * 2 + q2.dbl * 2);
  // 더블이 없으면 종전과 같다
  const q0 = C.partnerQuote({ from: '2027-02-01', to: '2027-02-03', twin: 2, pax: 4 }, H2); assert.equal(q0.total, q0.twin * 4);
  // 호텔 제출 명단의 객실 줄
  const hl = C.partnerHotelList({ seq: 1, rep: '홍길동', pax: 4, from: '2027-02-01', to: '2027-02-03' }, [], { hotel: 'H', rooms: { twin: 1, dbl: 1 } });
  assert.ok(JSON.stringify(hl).includes('ダブル1室'));
});

// ── 항공편 변경(원본 → 변경) — Min 2026-12-12 「편명은 현장에서 변경될 수 있다 … 원장은 이거였으나 수정됐다」
test('partnerFlightFix — 변경이 있으면 변경값, 없으면 원본 · 대표자와 같은 편을 타는 사람에게만 · 원본과 같아지면 변경 아님', () => {
  const ms = [
    { id: 1, is_rep: true, dep_flight: 'TW287', loc_arr_time: '09:25', ret_flight: 'TW288', ret_dep_time: '10:25' },
    { id: 2, dep_flight: 'TW287', loc_arr_time: '09:25', ret_flight: 'TW288', ret_dep_time: '10:25' },
    { id: 3, dep_flight: 'TW287', loc_arr_time: '09:25', ret_flight: 'KE2156', ret_dep_time: '19:30' },   // 귀국편이 다른 사람
  ];
  let r = C.partnerFlightFix(ms, null);
  assert.deepEqual(r.changed, { in: false, out: false }); assert.equal(r.members[0].dep_flight, 'TW287'); assert.deepEqual(r.orig.in, { flight: 'TW287', time: '09:25' });
  r = C.partnerFlightFix(ms, { in: { flight: 'ke2155', time: '18:20' }, out: { time: '11:00' } });
  assert.deepEqual(r.changed, { in: true, out: true });
  assert.deepEqual(r.members.map(m => [m.dep_flight, m.loc_arr_time]), [['KE2155', '18:20'], ['KE2155', '18:20'], ['KE2155', '18:20']]);
  assert.deepEqual(r.members.map(m => [m.ret_flight, m.ret_dep_time]), [['TW288', '11:00'], ['TW288', '11:00'], ['KE2156', '19:30']]);   // 다른 편을 타는 사람은 그대로
  assert.deepEqual(r.now.in, { flight: 'KE2155', time: '18:20' }); assert.deepEqual(r.orig.out, { flight: 'TW288', time: '10:25' });
  assert.equal(ms[0].dep_flight, 'TW287');                                              // 원본은 건드리지 않는다
  r = C.partnerFlightFix(ms, { in: { flight: 'TW 287', time: '9:25' } });               // 원본과 같은 값 = 변경 아님
  assert.deepEqual(r.changed, { in: false, out: false });
  r = C.partnerFlightFix(ms, { in: { time: '25:99' }, out: {} });                       // 읽을 수 없는 시각은 무시
  assert.deepEqual(r.changed, { in: false, out: false });
  assert.deepEqual(C.partnerFlightFix([], { in: { flight: 'KE1' } }).members, []);
});

test('말레이시아 상품 — 나라·대표 도시 이름으로 잡고, 묶음(grp)은 구마모토 쪽과 다르다', () => {
  for (const n of ['[3박 5일] 말레이시아 코타키나발루 골프', '코타 키나발루 골프 4박 5일', '쿠알라룸푸르 골프', '조호바루 3색 골프', '조호르바루 골프', '페낭 골프', 'マレーシア ゴルフ 4泊', 'Malaysia golf']) assert.equal(C.partnerBrand(n), 'malaysia', n);
  for (const n of ['[4박 5일] 구마모토 시내 호텔 + 3색 골프', '[7박 8일] 트라이얼 리조트 7박', '[7박 8일] 야마나미리조트 7박']) assert.notEqual(C.partnerBrand(n), 'malaysia', n);
  assert.equal(C.partnerGrp('malaysia'), 'my'); assert.equal(C.partnerGrp('kumamoto'), 'jp'); assert.equal(C.partnerGrp('trial'), 'jp'); assert.equal(C.partnerGrp(''), 'jp');
  assert.equal(C.partnerLabel('malaysia', 'ko'), '말레이시아 상품');
});
test('말레이시아 「3박 5일」(밤 비행기 귀국) = 상품명 박수까지만 숙박, 구마모토 쪽 판정은 그대로', () => {
  assert.deepEqual(C.partnerSegment('[3박 5일] 코타키나발루 골프', '2027-03-01', '2027-03-05', 'malaysia'), { from: '2027-03-01', to: '2027-03-04', nights: 3, sure: true, pos: 'all' });
  assert.deepEqual(C.partnerSegment('[4박 5일] 코타키나발루 골프', '2027-03-01', '2027-03-05', 'malaysia'), { from: '2027-03-01', to: '2027-03-05', nights: 4, sure: true, pos: 'all' });
  assert.equal(C.partnerSegment('코타키나발루 골프', '2027-03-01', '2027-03-05', 'malaysia').nights, 4);
  assert.equal(C.partnerSegment('[3박 5일] 구마모토 시내 호텔', '2027-03-01', '2027-03-05', 'kumamoto').nights, 4);
});

test('말레이시아 등록 — 상품 목록(자동·등록된 상품·고를 수 없는 상품)과 행 만들기', () => {
  const row = (seq, st, pn, d, a, n) => ({ eventSeq: seq, '구분': st, '행사번호': 'T-' + seq, '상품명': pn, '출발일자': d, '도착일자': a, '예약': 2, '대표고객': n, '기간': '3박 5일', '비고': '내부용', '현지비고': '다라호텔' });
  const res = [row(1, '확정', '[3박 5일] 말레이시아 골프', '2027-03-02', '2027-03-06', '홍길동'), row(2, '확정', '동남아 특가 A', '2027-03-02', '2027-03-06', '김가나'), row(3, '확정', '동남아 특가 B', '2027-03-02', '2027-03-06', '이다라'),
    row(4, '취소', '[3박 5일] 말레이시아 골프', '2027-03-02', '2027-03-06', '박마바'), row(5, '확정', '[3박 4일] 야마나미리조트 3박', '2027-03-02', '2027-03-05', '최사아'), row(6, '확정', '구마모토 시내 호텔', '2027-03-02', '2027-03-05', '정자차')];
  const ps = C.partnerImportProducts(res, new Set([2]), 'malaysia');
  assert.deepEqual(ps.map(p => [p.name, p.teams, p.auto, p.known]), [['[3박 5일] 말레이시아 골프', 1, true, false], ['동남아 특가 A', 1, false, true], ['동남아 특가 B', 1, false, false]]);
  const on = new Set(['[3박 5일] 말레이시아 골프', '동남아 특가 A']);
  const ilh = [{ pkgPsgrSeq: 11, eventSeq: 1, No: 2, '고객명': '홍길동' }, { pkgPsgrSeq: 10, eventSeq: 1, No: 1, '고객명': '김가나' }, { pkgPsgrSeq: 50, eventSeq: 5, No: 1, '고객명': '최사아' }];
  const r = C.partnerImportRows(res, ilh, { brandOf: x => on.has(x['상품명']) ? 'malaysia' : '', now: 'T' });
  assert.deepEqual(r.bookings.map(b => [b.event_seq, b.brand, b.seg_to, b.seg_nights, b.seg_sure, b.remark, b.remark_local]), [[1, 'malaysia', '2027-03-05', 3, true, null, '다라호텔'], [2, 'malaysia', '2027-03-05', 3, true, null, '다라호텔']]);
  assert.deepEqual(r.members.map(m => [m.id, m.event_seq, m.seq_in_team, m.is_rep]), [[10, 1, 1, false], [11, 1, 2, true]]);   // 야마나미 팀 명단은 들어오지 않는다
});
test('비고 자동 채움 행 — 같은 묶음의 호텔만 견준다', () => {
  const h = [{ id: 1, name_ko: '다라호텔', name_ja: 'ダラ', grp: 'jp' }, { id: 9, name_ko: '다라호텔', name_ja: 'ダラ', grp: 'my' }], b = br => ({ event_seq: 1, brand: br, pax: 2, remark_local: '다라호텔 / 1룸', seg_from: '2027-03-02', seg_to: '2027-03-05', product_name: 'x' });
  assert.equal(C.partnerPlanRows([b('malaysia')], h, [])[0].hotel_id, 9); assert.equal(C.partnerPlanRows([b('kumamoto')], h, [])[0].hotel_id, 1);
});

test('말레이시아 실제 상품명(2026-12-22) — 닐라이스프링스CC 는 항공사와 상관없이 말레이시아, 박수는 상품명대로', () => {
  for (const n of ['[7박 9일] 닐라이스프링스CC 골프 투어 - 바틱항공', '여행사 [13박 15일] 닐라이스프링스CC 골프 투어 - 대한항공', '[12박 14일] 닐라이스프링스CC 골프 투어']) assert.equal(C.partnerBrand(n), 'malaysia', n);
  assert.deepEqual(C.partnerSegment('[7박 9일] 닐라이스프링스CC 골프 투어 - 대한항공', '2027-01-05', '2027-01-13', 'malaysia'), { from: '2027-01-05', to: '2027-01-12', nights: 7, sure: true, pos: 'all' });
  assert.equal(C.partnerSegment('[10박 11일] 닐라이스프링스CC 골프 투어 - 말레이시아항공', '2027-01-05', '2027-01-15', 'malaysia').nights, 10);
});

test('말레이시아 — 비고에 호텔이 없으면 맨 위(기본) 호텔, 비고에 있으면 그 호텔 · 구마모토는 비워 둔다', () => {
  const h = [{ id: 9, name_ko: '가나호텔', name_ja: 'ガナ', grp: 'my' }, { id: 10, name_ko: '다라호텔', name_ja: 'ダラ', grp: 'my' }, { id: 1, name_ko: '마바호텔', name_ja: 'マバ', grp: 'jp' }], b = (br, r) => ({ event_seq: 1, brand: br, pax: 2, remark_local: r, seg_from: '2027-03-02', seg_to: '2027-03-05', product_name: 'x' });
  assert.equal(C.partnerPlanRows([b('malaysia', '')], h, [])[0].hotel_id, 9); assert.equal(C.partnerPlanRows([b('malaysia', '다라호텔 / 1룸')], h, [])[0].hotel_id, 10);
  assert.equal(C.partnerPlanRows([b('kumamoto', '')], h, [])[0].hotel_id, null);
});

test('말레이시아 상품명의 「여행사」 = 메리트 연계 여행사, 이름이 있으면 그 이름 · 구마모토는 미기재 그대로', () => {
  const r = (pn, br) => C.partnerImportRows([{ eventSeq: 1, '구분': '확정', '상품명': pn, '출발일자': '2027-01-05', '도착일자': '2027-01-11', '예약': 2, '대표고객': '홍길동' }], [], { brandOf: () => br }).bookings[0].agency;
  assert.equal(r('여행사 [4박 6일] 닐라이스프링스CC 골프 투어 - 대한항공', 'malaysia'), '메리트 연계 여행사');
  assert.equal(r('여행사[4박 6일] 닐라이스프링스CC 골프 투어 - 말레이시아항공', 'malaysia'), '메리트 연계 여행사');
  assert.equal(r('[4박 6일] 닐라이스프링스CC 골프 투어 - 대한항공', 'malaysia'), '메리트투어');
  assert.notEqual(r('여행사 가나다투어 [4박 6일] 닐라이스프링스CC 골프 투어', 'malaysia'), '메리트 연계 여행사');
  assert.equal(r('여행사 [4박 6일] 구마모토 시내 호텔', 'kumamoto'), '여행사(미기재)');
});

test('partnerChgNext — 있던 값이 바뀌면 처음 값을 남기고, 처음 값으로 돌아오면 지운다 · 빈 칸을 채운 것은 변경 아님', () => {
  const S = (hotel, rooms, golf) => ({ hotel, rooms, golf }), m = { by: '가', at: 't1' };
  assert.equal(C.partnerChgNext(null, S(0, [0, 0, 0, 0], []), S(3, [2, 0, 0, 0], [{ d: '2027-03-03', c: 1, t: '' }]), m), null);        // 첫 배정
  let c = C.partnerChgNext(null, S(3, [2, 0, 0, 0], []), S(4, [2, 0, 0, 0], []), m);
  assert.deepEqual(c, { hotel: { from: 3, by: '가', at: 't1' } });
  c = C.partnerChgNext(c, S(4, [2, 0, 0, 0], []), S(5, [1, 0, 2, 0], []), { by: '나', at: 't2' });
  assert.equal(c.hotel.from, 3); assert.equal(c.hotel.by, '나'); assert.deepEqual(c.rooms.from, [2, 0, 0, 0]);                        // 처음 값이 남는다
  c = C.partnerChgNext(c, S(5, [1, 0, 2, 0], []), S(3, [2, 0, 0, 0], []), m); assert.equal(c, null);                                  // 되돌림
  const g = [{ d: '2027-03-03', c: 1, t: '07:50' }, { d: '2027-03-04', c: 2, t: '' }];
  assert.equal(C.partnerChgNext(null, S(3, [], g), S(3, [], [g[0], { d: '2027-03-04', c: 2, t: '08:00' }]), m), null);                // 빈 티오프 채움
  assert.equal(C.partnerChgNext(null, S(3, [], g), S(3, [], [...g, { d: '2027-03-05', c: 2, t: '' }]), m), null);                     // 새 날 추가
  c = C.partnerChgNext(null, S(3, [], g), S(3, [], [{ d: '2027-03-03', c: 1, t: '08:10' }, g[1]]), m); assert.ok(c.golf);             // 티오프 변경
  c = C.partnerChgNext(null, S(3, [], g), S(3, [], [g[0]]), m); assert.ok(c.golf);                                                    // 날 삭제
});

test('partnerGolfChange — 줄마다 표시 · 기본 골프장이 있으면 다른 골프장을 적은 날도 변경', () => {
  const g = [{ d: '2027-03-03', c: 1, t: '' }, { d: '2027-03-04', c: 2, t: '' }];
  const r = C.partnerGolfChange(g, [{ d: '2027-03-03', c: 9, t: '' }, { d: '2027-03-04', c: 2, t: '09:00' }]);
  assert.deepEqual(r.rows, [true, false]); assert.equal(r.gone.length, 1);
  assert.deepEqual(C.partnerGolfChange([], [{ d: '2027-03-03', c: 5, t: '' }], 7).rows, [true]);
  assert.equal(C.partnerGolfChange([], [{ d: '2027-03-03', c: 7, t: '08:00' }], 7).changed, false);
  assert.equal(C.partnerGolfChange([], [{ d: '2027-03-03', c: 5, t: '' }]).changed, false);
  // 같은 날 두 줄(티오프 없음 1 · 있음 1) — 순서가 달라도 서로 잘못 짝지어지지 않는다
  assert.equal(C.partnerGolfChange([{ d: 'x', c: 1, t: '' }, { d: 'x', c: 1, t: '08:00' }], [{ d: 'x', c: 1, t: '08:00' }, { d: 'x', c: 1, t: '' }]).changed, false);
});

test('partnerChgRebase — 수배서가 새 값을 말한 항목은 표시를 지운다(다른 날의 골프 변경은 남는다)', () => {
  const chg = { hotel: { from: 3 }, rooms: { from: [1, 0, 0, 0] }, golf: { from: [{ d: '2027-03-03', c: 1, t: '' }, { d: '2027-03-04', c: 2, t: '' }], by: '가', at: 't' }, disp: { ch: ['a|in'], off: [] } };
  const now = { golf: [{ d: '2027-03-03', c: 9, t: '' }, { d: '2027-03-04', c: 8, t: '' }] };
  const r = C.partnerChgRebase(chg, { hotel: true, golf: ['2027-03-03'] }, now);
  assert.equal(r.hotel, undefined); assert.ok(r.rooms); assert.ok(r.disp); assert.deepEqual(C.partnerGolfChange(r.golf.from, now.golf).rows, [false, true]);
  assert.equal(C.partnerChgRebase({ golf: chg.golf }, { golf: ['2027-03-03', '2027-03-04'] }, now), null);
  assert.equal(C.partnerChgRebase(null, { hotel: true }, now), null);
});

test('partnerDispDiff — 고친 줄만 저장, 같은 구간의 다른 차도 함께, 지운 자동 줄은 다시 나오지 않게', () => {
  const A = (key, o) => Object.assign({ auto: true, key, trip_date: key.split('|')[0], leg: key.split('|')[1] }, o), D = '2027-03-03';
  let r = C.partnerDispDiff([A(D + '|in'), A(D + '|golf_back')]); assert.equal(r.touched, false); assert.equal(r.save.length, 0);
  r = C.partnerDispDiff([A(D + '|in', { dirty: true }), A(D + '|in'), A(D + '|golf_back')]);
  assert.equal(r.save.length, 2); assert.deepEqual(r.ch, [D + '|in']); assert.deepEqual(r.off, []);                    // 차 2대 중 1대만 고침
  r = C.partnerDispDiff([A(D + '|in', { del: true }), A(D + '|in')]); assert.equal(r.save.length, 1); assert.deepEqual(r.off, []);   // 2대 중 1대 삭제
  r = C.partnerDispDiff([A(D + '|in', { del: true })]); assert.deepEqual(r.off, [D + '|in']); assert.equal(r.touched, true);
  r = C.partnerDispDiff([A(D + '|in', { dirty: true, leg: 'other' })]); assert.deepEqual(r.off, [D + '|in']); assert.equal(r.save.length, 1);   // 구간 바꿈
  r = C.partnerDispDiff([{ id: 5, key: D + '|in', trip_date: D, leg: 'in', del: true }]); assert.deepEqual(r.del, [5]); assert.deepEqual(r.off, [D + '|in']);
  r = C.partnerDispDiff([{ trip_date: D, leg: 'in' }], { off: [D + '|in'], ch: [D + '|in'] }); assert.deepEqual(r.off, []); assert.equal(r.save.length, 1);   // 지운 구간을 새로 추가
  r = C.partnerDispDiff([A(D + '|golf_back', { dirty: true, fill: true })]); assert.deepEqual(r.ch, []); assert.equal(r.save.length, 1);   // 빈 시각을 채운 것은 변경 아님
});

test('agencyLabel — 화면에 적는 여행사 이름: 메리트투어 → MERIT, 메리트 연계 여행사 → MERIT AGT, 그 밖은 그대로', () => {
  for (const a of ['메리트투어', '메리트 투어', ' 메리트 ', 'Merit Tour', '(주)메리트투어']) assert.equal(C.agencyLabel(a), 'MERIT', a);
  assert.equal(C.agencyLabel('메리트 연계 여행사'), 'MERIT AGT');
  for (const a of ['가나다투어', 'ABC TOUR', '여행사(미기재)', '메리트항공여행', 'MERITZ TOUR']) assert.equal(C.agencyLabel(a), a);
  assert.equal(C.agencyLabel(null), ''); assert.equal(C.agencyLabel(''), '');
});
