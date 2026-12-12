// 통합 수배서(엑셀 양식 SZFORM:3) · LGC 정리 시트 → 수배 원장 등록값
//  (Min 2026-12-09 「수배 화면에서 이 파일 올리면 등록되는 기능」 · 2026-12-11 양식 2판 → 3판(LGC 시트에 없는 칸 삭제) + 「LGC 시트 그대로 올리는 기능」)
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
    N1: 'SZFORM:3', A1: '수 배 서   手配書   BOOKING REQUEST', B5: '가나다투어', F5: '홍담당', I5: '신규',
    B6: XL('2027-03-07'), F6: XL('2027-03-10'), B7: '구마모토 시내 호텔 + 골프',
    B10: 'TW287', D10: 'ICN 인천', F10: 'KMJ 구마모토', H10: T(7, 50), J10: T(9, 25),
    B11: 'TW288', D11: 'KMJ 구마모토', F11: 'ICN 인천', H11: T(10, 25), J11: T(12, 5),
    B13: '워싱턴 호텔', H13: 1, J13: 0, L13: 0,
    C16: '○', D16: '그린힐', C17: '○', C18: '○', D18: '현지 지정(3색 골프)', C19: '–',
    B26: '홍길동', C26: 'HONG/GILDONG', E26: 'M', F26: XL('1970-01-15'), G26: 'M12345678', H26: XL('2031-05-01'), I26: 1, K26: 'A',
    B27: '김가나', C27: 'KIM GA NA', E27: '여', F27: '1971.02.03',
    B28: '이다라', C28: 'LEE DARA', E28: 'm', F28: XL('1972-03-04'),
    A51: '좋은 골프장으로 부탁드립니다',
  };
}

test('partnerFormParse(3판) — 날짜·항공·객실·명단을 읽고 자동값을 다시 계산한다', () => {
  const r = C.partnerFormParse(base());
  assert.equal(r.ok, true); assert.deepEqual(r.errors, []); assert.equal(r.src, 'form');
  assert.equal(r.action, 'new'); assert.equal(r.brand, 'kumamoto'); assert.equal(r.agency, '가나다투어');
  assert.equal(r.dep, '2027-03-07'); assert.equal(r.arr, '2027-03-10'); assert.equal(r.nights, 3);
  assert.equal(r.pax, 3); assert.equal(r.rep, '홍길동');
  assert.deepEqual([r.twin, r.single, r.dbl, r.triple], [1, 1, 0, 0]);            // 3명 − 싱글 1 → 트윈 1
  assert.equal(r.fin.flight, 'TW287'); assert.equal(r.fin.arr_time, '09:25'); assert.equal(r.fout.dep_time, '10:25');
  assert.equal(r.origin, '인천'); assert.equal(r.airline, 'TW');
  assert.deepEqual([r.members[0].name_en_last, r.members[0].name_en_first], ['HONG', 'GILDONG']);   // 「HONG/GILDONG」 꼴도 받는다
  assert.equal(r.members[1].gender, 'F'); assert.equal(r.members[1].birth, '1971-02-03'); assert.equal(r.members[2].gender, 'M');
  assert.equal(r.members[0].passport_no, 'M12345678'); assert.equal(r.members[0].room, '1'); assert.equal(r.members[0].grp, 'A');
  assert.equal(r.request, '좋은 골프장으로 부탁드립니다'); assert.ok(r.remark.includes('좋은 골프장으로 부탁드립니다'));
});

test('partnerFormParse(3판) — 골프: 날짜별로 정한 골프장만 「골프장:」으로 적는다(현지 지정·빈칸은 라운딩만)', () => {
  const r = C.partnerFormParse(base());
  assert.deepEqual(r.golf.map(g => [g.date, g.course]), [['2027-03-07', '그린힐'], ['2027-03-08', ''], ['2027-03-09', '']]);   // 귀국일 – 은 빠진다
  assert.ok(r.remark.split('\n')[0].includes('골프장: 3/7 그린힐')); assert.ok(r.remark.includes('싱글룸 1'));
  const courses = [{ id: 1, name_ja: 'A', name_ko: '그린힐', aliases: '그린힐', active: true }, { id: 2, name_ja: 'B', name_ko: '구마모토 츄오', aliases: '츄오', active: true }];
  const p = C.partnerRemarkPlan([null, r.remark], { pax: 3, hotels: [], courses, segFrom: r.dep, segTo: r.arr });
  assert.deepEqual(p.golf.map(g => [g.date, g.courseId]), [['2027-03-07', 1]]);
});

test('partnerFormParse(3판) — 더블·트리플 · 구분(변경/취소) · 오류와 주의', () => {
  const c = base(); c.H13 = 0; c.J13 = 1; delete c.B28; delete c.C28; c.B28 = '이다라'; c.C28 = 'LEE DARA'; c.E28 = 'M'; c.F28 = XL('1972-03-04'); c.B29 = '박마바'; c.C29 = 'PARK MABA'; c.E29 = 'F'; c.F29 = XL('1973-01-01');
  const r = C.partnerFormParse(c);
  assert.deepEqual([r.pax, r.twin, r.single, r.dbl], [4, 1, 0, 1]); assert.ok(r.remark.includes('더블 1실'));
  assert.equal(C.partnerFormParse(Object.assign(base(), { I5: '취소' })).action, 'cancel');
  assert.equal(C.partnerFormParse(Object.assign(base(), { I5: '変更' })).action, 'change');
  assert.deepEqual(C.partnerFormParse(Object.assign(base(), { B5: '' })).errors, ['noAgency']);
  assert.ok(C.partnerFormParse(Object.assign(base(), { F6: XL('2027-03-07') })).errors.includes('badDates'));
  const g = base(); delete g.E27; assert.ok(C.partnerFormParse(g).warns.includes('memberGaps'));
  const nf = base(); delete nf.B10; assert.ok(C.partnerFormParse(nf).warns.includes('noFlightIn'));
  assert.ok(C.partnerFormParse(Object.assign(base(), { H13: 9, L13: 5 })).warns.includes('roomMismatch'));
});

test('partnerFormParse(3판) — 트윈 칸: 적은 수가 인원과 맞으면 그대로, 안 맞으면 알리고 인원으로 계산, 비우면 계산', () => {
  let r = C.partnerFormParse(Object.assign(base(), { F13: 1 }));                    // 3명 = 트윈 1 + 싱글 1
  assert.deepEqual([r.twin, r.single], [1, 1]); assert.ok(!r.warns.includes('roomMismatch'));
  r = C.partnerFormParse(Object.assign(base(), { F13: 3 }));                        // 3명인데 트윈 3
  assert.deepEqual([r.twin, r.single], [1, 1]); assert.ok(r.warns.includes('roomMismatch'));
  r = C.partnerFormParse(Object.assign(base(), { F13: 0 }));                        // 0 은 「안 적음」과 같다(양식 기본값)
  assert.deepEqual([r.twin, r.single], [1, 1]); assert.ok(!r.warns.includes('roomMismatch'));
  r = C.partnerFormParse(Object.assign(base(), { F13: 1, H13: 0 }));                // 트윈 1뿐인데 3명 — 남는 1명
  assert.deepEqual([r.twin, r.single], [1, 1]); assert.ok(r.warns.includes('roomMismatch'));
});

test('partnerFormParse(3판) — 대표자 칸: 명단에 있는 이름이면 그 사람을 맨 앞(대표)으로, 없으면 알리고 첫 줄이 대표, 비우면 첫 줄', () => {
  let r = C.partnerFormParse(Object.assign(base(), { F7: '이 다라' }));
  assert.equal(r.rep, '이다라'); assert.deepEqual(r.members.map(m => m.name_kr), ['이다라', '홍길동', '김가나']);
  assert.deepEqual(r.members.map(m => [m.seq_in_team, m.is_rep]), [[1, true], [2, false], [3, false]]); assert.ok(!r.warns.includes('repNotInList'));
  r = C.partnerFormParse(Object.assign(base(), { F7: '박마바' }));
  assert.equal(r.rep, '홍길동'); assert.ok(r.warns.includes('repNotInList')); assert.equal(r.members[0].name_kr, '홍길동');
  r = C.partnerFormParse(Object.assign(base(), { F7: '홍길동' }));
  assert.equal(r.rep, '홍길동'); assert.ok(!r.warns.includes('repNotInList'));
  assert.equal(C.partnerFormParse(base()).rep, '홍길동');
});

test('partnerFormParse(3판) — 인원 칸: 명단 수와 다르면 알리고 명단 기준, 같거나 비우면 조용히', () => {
  let r = C.partnerFormParse(Object.assign(base(), { I7: 4 }));
  assert.equal(r.pax, 3); assert.ok(r.warns.includes('paxMismatch'));
  assert.ok(!C.partnerFormParse(Object.assign(base(), { I7: 3 })).warns.includes('paxMismatch'));
  assert.ok(!C.partnerFormParse(Object.assign(base(), { I7: '3명' })).warns.includes('paxMismatch'));
  assert.ok(!C.partnerFormParse(base()).warns.includes('paxMismatch'));
});

test('partnerFormParse(3판) — 골프 줄의 첫 티업 시각(J 칸): 날짜별로 읽고, 비우면 빈 값, 비고의 「티오프(라운드 순)」에도 들어간다', () => {
  const r = C.partnerFormParse(Object.assign(base(), { J16: T(11, 4), J18: '9:38' }));
  assert.deepEqual(r.golf.map(g => [g.date, g.tee]), [['2027-03-07', '11:04'], ['2027-03-08', ''], ['2027-03-09', '09:38']]);
  assert.ok(r.remark.includes('티오프(라운드 순): 11:04 · – · 09:38'));
  assert.deepEqual(C.partnerFormParse(base()).golf.map(g => g.tee), ['', '', '']);
  const c = base(); c.C19 = ''; c.J19 = T(8, 15);                                  /* 라운딩 칸이 비어도 시각을 적은 날은 라운딩으로 본다 */
  assert.equal(C.partnerFormParse(c).golf.length, 4);
});

test('partnerFormParse — 이 양식이 아닌 파일 · 옛 1·2판 파일은 읽지 않는다', () => {
  assert.deepEqual(C.partnerFormParse({ A1: '견적서' }).errors, ['notForm']);
  assert.deepEqual(C.partnerFormParse({ N1: 'SZFORM:1', A1: '수 배 서   手配書   BOOKING REQUEST', B5: '가나다투어' }).errors, ['notForm']);
  assert.deepEqual(C.partnerFormParse({ N1: 'SZFORM:2', A1: '수 배 서   手配書   BOOKING REQUEST', B5: '가나다투어' }).errors, ['notForm']);
  assert.deepEqual(C.partnerFormParse(null).errors, ['notForm']);
});

test('partnerLgcNorm · 양식의 여행사 관리번호 칸(L5): LGC 번호는 양식에서 읽지 않는다(등록할 때 시스템이 붙인다)', () => {
  assert.equal(C.partnerLgcNorm('lgc 142'), 'LGC0142'); assert.equal(C.partnerLgcNorm(86), 'LGC0086'); assert.equal(C.partnerLgcNorm('LGC-0099'), 'LGC0099');
  assert.equal(C.partnerLgcNorm('LGC12345'), 'LGC12345'); assert.equal(C.partnerLgcNorm(''), ''); assert.equal(C.partnerLgcNorm('미정'), ''); assert.equal(C.partnerLgcNorm(null), '');
  let r = C.partnerFormParse(base()); assert.equal(r.ext_no, ''); assert.equal(r.agencyRef, '');
  r = C.partnerFormParse(Object.assign(base(), { L5: ' GN-2703-01 ' })); assert.equal(r.agencyRef, 'GN-2703-01'); assert.equal(r.ext_no, '');
  r = C.partnerFormParse(Object.assign(base(), { L5: 142 })); assert.equal(r.agencyRef, '142'); assert.equal(r.ext_no, ''); assert.ok(!r.remark.includes('LGC'));
});

// ── LGC 정리 시트
function lgc() {
  return {
    A1: 'LGC0999', A4: '発注先 : ', B4: 'ガナダツアー', E4: '担当者 : ', A5: '代表者 : ', D5: '人数 : ', E5: 3, G5: '旅行期間 : ', I5: '26.12.30(水)-27.01.02(土)', M5: '地役 : ', N5: '구마모토', S5: 'ガナダ', T5: '가나다투어',
    A8: '出国', B8: 'tw287', D8: T(7, 50), D9: T(9, 25), G8: '帰国', H8: 'TW288', J8: T(10, 25), J9: T(12, 5), N9: 'ICN', P9: 'KMJ', Q9: 'KMJ', R9: 'ICN',
    A11: 'メモ', A12: 'LGC0998と相乗り', A14: '送迎：',
    A15: '12月30日(水) 熊本空港(09:25) → 南阿蘇トライアル(10:53) → アマネクホテル',
    A16: '12月31日(木)  アマネクホテル → グランドチャンピオン(09:12) → アマネクホテル',
    A17: '1月1日(金)  アマネクホテル ※正月 → 中央カントリー（09:59）',
    A18: '1月2日(土)  アマネクホテル → 熊本空港(10:25)',
    A22: '・ツイン 1部屋、シングル１部屋',
    A24: '番号', B24: '名前', C24: '苗字（英語）', E24: '名（英語）', H24: '性別',
    A25: 1, B25: '홍길동', C25: 'HONG', E25: 'GIL DONG', H25: 'M', I25: 1, K25: 'A',
    A26: 2, B26: '김가나', C26: 'KIM', E26: 'GANA', H26: 'F', I26: 1,
    A27: 3, C27: 'lee', E27: 'dara', H27: 'M', I27: 'SGL',
  };
}
test('partnerLgcParse — 예약번호·기간(해 넘김)·항공·날짜별 골프장·티오프·호텔·객실·명단', () => {
  assert.equal(C.partnerLgcIsSheet(lgc()), true); assert.equal(C.partnerLgcIsSheet(base()), false);
  const r = C.partnerLgcParse(lgc(), 'x.xlsx');
  assert.equal(r.ok, true); assert.deepEqual(r.errors, []); assert.deepEqual(r.warns, []); assert.equal(r.src, 'lgc');
  assert.equal(r.ext_no, 'LGC0999'); assert.equal(r.agency, '가나다투어'); assert.equal(r.brand, 'kumamoto');
  assert.equal(r.dep, '2026-12-30'); assert.equal(r.arr, '2027-01-02'); assert.equal(r.nights, 3);
  assert.equal(r.fin.flight, 'TW287'); assert.equal(r.fin.arr_time, '09:25'); assert.equal(r.fout.dep_time, '10:25'); assert.equal(r.origin, '인천'); assert.equal(r.airline, 'TW');
  assert.deepEqual(r.golf.map(g => [g.date, g.course, g.tee]), [['2026-12-30', '南阿蘇トライアル', '10:53'], ['2026-12-31', 'グランドチャンピオン', '09:12'], ['2027-01-01', '中央カントリー', '09:59']]);
  assert.equal(r.hotel, 'アマネクホテル');
  assert.deepEqual([r.pax, r.twin, r.single, r.dbl, r.triple], [3, 1, 1, 0, 0]);
  assert.deepEqual(r.members.map(m => m.name_en), ['HONG GIL DONG', 'KIM GANA', 'LEE DARA']); assert.equal(r.rep, '홍길동'); assert.equal(r.members[2].room, 'SGL');
  assert.ok(r.remark.startsWith('LGC0999 / 여행사: 가나다투어 / アマネクホテル / 싱글룸 1 / 골프장: 12/30 南阿蘇トライアル, 12/31 グランドチャンピオン, 1/1 中央カントリー'));
  assert.ok(r.remark.includes('티오프(라운드 순): 10:53 · 09:12 · 09:59')); assert.ok(r.remark.includes('LGC0998と相乗り'));
});
test('partnerLgcParse — 예약번호는 파일 이름에서도 · 인원 칸과 명단이 다르면 알림 · 시트가 아니면 오류', () => {
  const c = lgc(); c.A1 = '予約'; c.E5 = '４';
  const r = C.partnerLgcParse(c, 'ガナダ_12_30-01_02_3泊4日_4名.LGC0777.홍길동.xlsx');
  assert.equal(r.ext_no, 'LGC0777'); assert.ok(r.warns.includes('paxMismatch'));
  assert.ok(C.partnerLgcParse(Object.assign(lgc(), { A1: '予約' }), 'a.xlsx').warns.includes('lgcNoNumber'));
  assert.deepEqual(C.partnerLgcParse({ A1: 'x' }, 'a.xlsx').errors, ['notForm']);
  // 다시 올리면 같은 예약번호의 팀을 찾는다
  assert.equal(C.partnerFormMatch({ ext_no: 'LGC0999', agency: '가나다투어', dep: '2026-12-30', rep: '홍길동' }, [{ seq: 5, source: 'form', ext_no: 'lgc0999', agency: 'x', dep: '2026-12-01', rep: 'y' }]), 5);
});

// ── 파일에 적은 방·조 → 객실·조 지정 (Min 2026-12-11 「엑셀에 AAA,BBB 또는 1111,2222 로 조 구분을 해놓으면 시스템이 판단 가능하지?」)
test('partnerFormPins — 같은 값을 적은 사람끼리 한 조·한 방: 조 번호는 처음 나온 순서, 방은 인원에 맞는 종류의 빈 방', () => {
  const ms = [11, 12, 13, 14, 15].map((id, i) => ({ id, seq_in_team: i + 1 }));
  const rm = (rooms, grps) => rooms.map((r, i) => ({ n: i + 1, room: r, grp: grps[i] }));
  let p = C.partnerFormPins(ms, rm(['1', '1', '2', '2', '3'], ['AAA', 'AAA', 'BBB', 'BBB', 'BBB']), { twin: 2, single: 1 });
  assert.deepEqual(p.room, { 11: 'T1', 12: 'T1', 13: 'T2', 14: 'T2', 15: 'S1' });
  assert.deepEqual(p.grp, { 11: 1, 12: 1, 13: 2, 14: 2, 15: 2 }); assert.deepEqual(p.grpOver, []);
  p = C.partnerFormPins(ms, rm(['가', '나', '가', '나', ''], [2222, 1111, 2222, 1111, '']), { twin: 1, dbl: 1, single: 1 });   // 떨어져 앉아도 같은 값이면 같은 방 · 트윈이 모자라면 더블
  assert.deepEqual(p.room, { 11: 'T1', 13: 'T1', 12: 'D1', 14: 'D1' }); assert.deepEqual(p.grp, { 11: 1, 13: 1, 12: 2, 14: 2 });
  p = C.partnerFormPins(ms, rm(['1', '1', '1', '2', '2'], ['A', 'A', 'A', 'A', 'A']), { twin: 2, single: 1 });   // 3명 방인데 트리플이 없다 → 그 방은 지정하지 않음(자동) · 5명 한 조 = 넘침
  assert.deepEqual(p.room, { 14: 'T1', 15: 'T1' }); assert.deepEqual(p.grpOver, [1]);
  assert.deepEqual(C.partnerFormPins(ms, null, { twin: 3 }), { room: {}, grp: {}, grpOver: [] });
  assert.deepEqual(C.partnerFormPins(ms, rm(['', '', '', '', ''], ['', '', '', '', '']), { twin: 3 }), { room: {}, grp: {}, grpOver: [] });
});

test('partnerFormMatch — 여행사 관리번호(같은 여행사 + 같은 번호)로도 같은 팀을 찾는다 · 도착일·대표자가 바뀌어도', () => {
  const ex = [{ seq: 11, source: 'form', ext_no: 'LGC0150', agency: '가나다투어', dep: '2027-03-07', rep: '홍길동', ref: 'GN-01' },
              { seq: 12, source: 'form', ext_no: 'LGC0151', agency: '라마바여행사', dep: '2027-03-07', rep: '홍길동', ref: 'GN-01' }];
  assert.equal(C.partnerFormMatch({ agency: '가나다 투어', dep: '2027-03-09', rep: '김가나', ref: 'gn-01' }, ex), 11);   // 일정·대표자가 바뀐 변경본
  assert.equal(C.partnerFormMatch({ agency: '가나다투어', dep: '2027-03-09', rep: '김가나', ref: '' }, ex), null);        // 번호가 없으면 전처럼(여행사+도착일+대표자)
  assert.equal(C.partnerFormMatch({ agency: '가나다투어', dep: '2027-03-07', rep: '홍길동' }, ex), 11);
  assert.equal(C.partnerFormMatch({ agency: '다른여행사', dep: '2027-03-09', rep: '김가나', ref: 'GN-01' }, ex), null);   // 다른 여행사의 같은 번호는 다른 팀
});
