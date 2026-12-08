// 회원 엑셀 일괄 등록(Min 2026-12-07 「회원 엑셀로 추가할 수 있게 열어줘」) — 판정은 순수 함수 SZCore.memberImportPlan. 표본 이름은 지어낸 것.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');
const EX = [{ member_key: '홍길동700101', code: 'DAあ', name_kr: '홍길동', member_class: '다이아몬드', mem_no: 'M001', mem_type: '정회원', rep_name: null }];
const H = ['성명', '생년월일', '코드', '회원권구분', '회원번호', '구분', '정회원명'];

test('memberImportPlan — 새 회원은 추가, 같은 키는 적힌 칸 중 바뀐 것만 변경, 같으면 same', () => {
  const p = C.memberImportPlan(EX, [H,
    ['김가나', '1980-05-17', 'gbい', '골드', 'M002', '정회원', ''],          // 새로(코드는 대문자로)
    ['홍길동', 19700101, 'DAあ', '다이아몬드Ⅱ', '', '', ''],                 // 등급만 변경(빈 칸은 그대로)
    ['홍 길동', '700101', '', '', '', '', '']]);                             // 같은 사람(이름 공백 무시) — 바뀐 것 없음 → 파일 안 겹침
  assert.equal(p.headerRow, 0);
  assert.deepEqual(p.add.map(a => [a.member_key, a.code, a.name_kr, a.member_class, a.mem_no, a.mem_type]), [['김가나800517', 'GBい', '김가나', '골드', 'M002', '정회원']]);
  assert.deepEqual(p.update.map(u => [u.member_key, u.patch]), [['홍길동700101', { member_class: '다이아몬드Ⅱ' }]]);
  assert.deepEqual(p.errors.map(e => [e.line, e.code]), [[4, 'dupInFile']]);
});

test('memberImportPlan — 생년 형식(8자리·6자리·날짜 글자·엑셀 날짜값)과 키 열', () => {
  const p = C.memberImportPlan([], [['이름', '생년', '태그코드'],
    ['이다라', '650412', ''], ['박마바', '1971.3.9', ''], ['최사아', new Date(1971, 2, 7), ''],   // 날짜 칸(화면이 cellDates 로 읽는다)
    ['한거너', 50101, ''],                                                                        // 숫자 칸에서 앞 0 이 빠진 050101
    ['', '', '']]);
  assert.deepEqual(p.add.map(a => a.member_key), ['이다라650412', '박마바710309', '최사아710307', '한거너050101']);
  assert.deepEqual(p.add.map(a => a.code), [null, null, null, null]);                      // 코드 없이도 등록(나중에 배정)
  const q = C.memberImportPlan([], [['그룹 내 배정된 아이디', '코드', '고객 구분'], ['정자차 880229', 'EAう', 'EWRC2']]);
  assert.deepEqual(q.add.map(a => [a.member_key, a.name_kr, a.member_class]), [['정자차880229', '정자차', 'EWRCⅡ']]);
});

test('memberImportPlan — 오류: 이름 없음·생년 없음·코드 꼴·모르는 등급·모르는 구분, 머리글 없음', () => {
  const p = C.memberImportPlan(EX, [H,
    ['', '700101', '', '', '', '', ''],
    ['강카타', '', '', '', '', '', ''],
    ['강카타', '990101', 'ABCD', '', '', '', ''],
    ['윤파하', '990102', '', '플래티넘', '', '', ''],
    ['윤파하', '990103', '', '', '', '준회원', '']]);
  assert.deepEqual(p.errors.map(e => [e.line, e.code]), [[2, 'noName'], [3, 'noBirth'], [4, 'badCode'], [5, 'badClass'], [6, 'badType']]);
  assert.equal(p.add.length, 0);
  assert.equal(C.memberImportPlan([], [['a', 'b'], ['1', '2']]).headerRow, -1);
  //  코드의 셋째 글자는 히라가나·가타카나 모두(실제 코드에 둘 다 있다)
  assert.deepEqual(C.memberImportPlan([], [['성명', '생년', '코드'], ['홍길동', '700101', 'rsロ']]).add.map(x => x.code), ['RSロ']);
});

test('memberImportPlan — 엠클릭 「회원엑셀저장」 머리글 그대로(고객명·생년월일·회원구분·회원권구분·회원번호), 필요 없는 열은 무시', () => {
  const H2 = ['고객번호', '고객아이디', '고객명', '고객분류', '고객등급', '웹회원여부', '영문성', '영문이름', '생년월일', '고객성별', '회원구분', '회원권구분', '회원번호', '등록일자'];
  const p = C.memberImportPlan(EX, [H2,
    ['1001', 'web01', '김가나', '개인', '회원권', 'Y', 'KIM', 'GANA', '1980-05-17', '남', '정회원', 'EWRCⅡ', 'M010', '2026-12-01'],
    ['1002', '', '홍길동', '개인', '회원권', 'N', 'HONG', 'GILDONG', '19700101', '남', '정회원', '다이아몬드', 'M001', '2020-01-01']]);
  assert.deepEqual(p.add.map(a => [a.member_key, a.member_class, a.mem_type, a.mem_no, a.code]), [['김가나800517', 'EWRCⅡ', '정회원', 'M010', null]]);
  assert.equal(p.same, 1); assert.deepEqual(p.errors, []);
  assert.ok(p.unknown.includes('고객아이디') && p.unknown.includes('고객등급'));   // 아이디·등급 열을 키·회원권구분으로 잘못 읽지 않는다
});

test('memberImportPlan — 날짜 칸이 「전날 23:59:08」로 읽혀도 그 날짜로(SheetJS 가 서울 시간대에서 만드는 값 — 재검수 2026-12-08)', () => {
  const d = new Date(1970, 0, 14, 23, 59, 8);   // 엑셀의 1970-01-15 를 서울 시간대 PC 에서 cellDates 로 읽은 값
  assert.deepEqual(C.memberImportPlan([], [['성명', '생년월일'], ['홍길동', d]]).add.map(a => a.member_key), ['홍길동700115']);
  assert.deepEqual(C.memberImportPlan([], [['성명', '생년월일'], ['김가나', new Date(1980, 4, 17)]]).add.map(a => a.member_key), ['김가나800517']);   // 정각 자정은 그대로
});
