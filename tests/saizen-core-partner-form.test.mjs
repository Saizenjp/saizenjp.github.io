// 통합 수배서(엑셀 양식 SZFORM:1) → 수배 원장 등록값 (Min 2026-12-09 「수배 화면에서 이 파일 올리면 등록되는 기능」)
//  표본의 이름·여행사는 지어낸 것이다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');

const XL = (iso) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000);   // 엑셀 날짜 일련번호
const T = (h, m) => (h * 60 + m) / 1440;
function base() {
  return {
    N1: 'SZFORM:1', B5: '가나다투어', F5: '홍담당', I5: '02-000-0000', L5: '신규',
    B6: XL('2027-03-07'), F6: XL('2027-03-10'), B7: '구마모토 시내 호텔 + 골프',
    B11: 'TW287', C11: 'ICN 인천', D11: 'KMJ 구마모토', E11: T(7, 55), G11: T(9, 25),
    B12: 'TW288', C12: 'KMJ 구마모토', D12: 'ICN 인천', E12: T(10, 25), G12: T(12, 5),
    B14: '워싱턴 호텔', H14: 1, J14: 0, F15: '금연실',
    B18: 1290000, D18: '원(KRW)', H18: 150000,
    C24: '○', D24: '그린힐', F24: 18, G24: T(11, 0),
    C25: '○', D25: '현지 지정(3색 골프)', F25: 18,
    C26: '○', D26: '구마모토 츄오', H26: '그랜드 챔피언', J26: T(8, 48),
    C27: '–',
    B35: '홍길동', C35: 'HONG GILDONG', E35: 'M', F35: XL('1970-01-15'), G35: 'M12345678', H35: XL('2031-05-01'), I35: 'KOR', J35: 1, K35: 'A',
    B36: '김가나', C36: 'KIM GA NA', E36: 'F', F36: '1971.02.03',
    B37: '이다라', C37: 'LEE DARA', E37: 'm', F37: XL('1972-03-04'),
    A61: '9시대 티오프 희망',
  };
}

test('partnerFormParse — 기본: 날짜·항공·객실·명단을 읽고 자동값을 다시 계산한다', () => {
  const r = C.partnerFormParse(base());
  assert.equal(r.ok, true); assert.deepEqual(r.errors, []);
  assert.equal(r.action, 'new'); assert.equal(r.brand, 'kumamoto'); assert.equal(r.agency, '가나다투어');
  assert.equal(r.dep, '2027-03-07'); assert.equal(r.arr, '2027-03-10'); assert.equal(r.nights, 3);
  assert.equal(r.pax, 3); assert.equal(r.rep, '홍길동');
  assert.deepEqual([r.twin, r.single, r.triple], [1, 1, 0]);            // 3명 − 싱글 1 → 트윈 1
  assert.equal(r.fin.flight, 'TW287'); assert.equal(r.fin.arr_time, '09:25'); assert.equal(r.fout.dep_time, '10:25');
  assert.equal(r.origin, '인천'); assert.equal(r.airline, 'TW');
  assert.equal(r.members.length, 3);
  assert.deepEqual([r.members[0].name_en_last, r.members[0].name_en_first], ['HONG', 'GILDONG']);
  assert.deepEqual([r.members[1].name_en_last, r.members[1].name_en_first], ['KIM', 'GA NA']);
  assert.equal(r.members[0].birth, '1970-01-15'); assert.equal(r.members[1].birth, '1971-02-03');
  assert.equal(r.members[2].gender, 'M'); assert.equal(r.members[0].passport_exp, '2031-05-01');
  assert.equal(r.members[0].is_rep, true); assert.equal(r.members[1].is_rep, false);
  assert.equal(r.price.unit, 1290000); assert.equal(r.price.total, 1290000 * 3 + 150000);
});

test('partnerFormParse — 골프: 확정 칸이 희망 칸보다 먼저, 「현지 지정」은 코스 없음', () => {
  const r = C.partnerFormParse(base());
  assert.deepEqual(r.golf.map(g => [g.date, g.course, g.tee]), [['2027-03-07', '그린힐', '11:00'], ['2027-03-08', '', ''], ['2027-03-09', '그랜드 챔피언', '08:48']]);
  assert.match(r.remark, /여행사: 가나다투어/); assert.match(r.remark, /워싱턴 호텔/); assert.match(r.remark, /싱글룸 1/);
  assert.match(r.remark, /골프장: 3\/7 그린힐, 3\/9 그랜드 챔피언/);
  assert.match(r.remark, /9시대 티오프 희망/);
});

test('partnerFormParse — 구분·예약번호·트라이얼 상품', () => {
  const c = base(); c.L5 = '변경'; c.L6 = 'LGC0075'; c.B7 = '아소 트라이얼 리조트 + 골프'; c.B15 = '호텔 타우';
  const r = C.partnerFormParse(c);
  assert.equal(r.action, 'change'); assert.equal(r.ext_no, 'LGC0075'); assert.equal(r.brand, 'trial');
  assert.match(r.remark, /^LGC0075 \/ /); assert.match(r.remark, /호텔 타우/); assert.doesNotMatch(r.remark, /워싱턴/);   // 확정 호텔이 먼저
  c.L5 = '취소'; assert.equal(C.partnerFormParse(c).action, 'cancel');
});

test('partnerFormParse — 꼭 있어야 하는 값이 없으면 오류, 덜 중요한 것은 경고', () => {
  assert.deepEqual(C.partnerFormParse({ B5: 'x' }).errors, ['notForm']);
  let c = base(); delete c.B5; assert.ok(C.partnerFormParse(c).errors.includes('noAgency'));
  c = base(); c.F6 = XL('2027-03-07'); assert.ok(C.partnerFormParse(c).errors.includes('badDates'));
  c = base(); Object.keys(c).filter(k => /^[A-L]3[5-7]$/.test(k)).forEach(k => delete c[k]); assert.ok(C.partnerFormParse(c).errors.includes('noMembers'));
  c = base(); delete c.B11; delete c.C36; c.E37 = '남';
  const r = C.partnerFormParse(c); assert.equal(r.ok, true);
  assert.ok(r.warns.includes('noFlightIn')); assert.ok(r.warns.includes('memberGaps'));
  assert.equal(r.members[2].gender, 'M');                                                      // 남 → M
  c = base(); c.H14 = 0; c.J14 = 2; assert.ok(C.partnerFormParse(c).warns.includes('roomMismatch'));   // 트리플 2 = 6명 > 3명
});

test('partnerFormParse — 「동급 호텔」은 호텔 이름으로 적지 않는다 · 동반 표기 없는 싱글 0', () => {
  const c = base(); c.B14 = '동급 호텔(현지 지정)'; c.H14 = 0; delete c.B37; delete c.C37; delete c.E37; delete c.F37;
  const r = C.partnerFormParse(c);
  assert.doesNotMatch(r.remark, /동급/); assert.doesNotMatch(r.remark, /싱글룸/);
  assert.deepEqual([r.twin, r.single], [1, 0]);
});

test('partnerFormMatch — 같은 팀 찾기: 예약번호 → 여행사+도착일+대표자', () => {
  const ex = [
    { seq: 900000001, source: 'form', ext_no: 'LGC0075', agency: '가나다투어', dep: '2027-03-07', rep: '홍길동' },
    { seq: 900000002, source: 'form', ext_no: '', agency: '가나다투어', dep: '2027-03-14', rep: '박마바' },
    { seq: 30020000, source: 'mclick', ext_no: '', agency: '가나다투어', dep: '2027-03-21', rep: '최사아' },
  ];
  assert.equal(C.partnerFormMatch({ ext_no: 'lgc0075', agency: 'x', dep: '2027-04-01', rep: 'y' }, ex), 900000001);
  assert.equal(C.partnerFormMatch({ ext_no: '', agency: '가나다 투어', dep: '2027-03-14', rep: '박마바' }, ex), 900000002);
  assert.equal(C.partnerFormMatch({ ext_no: '', agency: '가나다투어', dep: '2027-03-21', rep: '최사아' }, ex), null);   // 엠클릭 팀은 건드리지 않는다
  assert.equal(C.partnerFormMatch({ ext_no: '', agency: '가나다투어', dep: '2027-05-01', rep: '홍길동' }, ex), null);
});

test('partnerFormParse — 더블 칸(L15): 트윈 = (인원 − 싱글 − 트리플×3 − 더블×2)÷2 · 비고에 「더블 N실」 · 칸이 없는 옛 양식은 0', () => {
  const cells = { N1: 'SZFORM:1', B5: '가나다투어', B6: '2027-03-07', F6: '2027-03-10', B11: 'TW287', B12: 'TW288', L15: 1 };
  ['홍길동', '김가나', '이다라', '박마바'].forEach((n, i) => { const r = 35 + i; cells['B' + r] = n; cells['C' + r] = 'A B'; cells['E' + r] = 'M'; cells['F' + r] = '1970-01-0' + (i + 1); });
  const f = C.partnerFormParse(cells);
  assert.equal(f.dbl, 1); assert.equal(f.twin, 1); assert.equal(f.single, 0); assert.ok(f.remark.includes('더블 1실'));
  const g = C.partnerFormParse(Object.assign({}, cells, { L15: undefined }));
  assert.equal(g.dbl, 0); assert.equal(g.twin, 2);
});
