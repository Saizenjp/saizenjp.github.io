// 현지비고의 팀 표기 읽기 — 실제 비고에서 쓰는 꼴(이름은 지어낸 것). 여기서 읽은 이름은 같은 달 대표자와 대조한 뒤에만 묶인다.
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const SZCore = createRequire(import.meta.url)('../ops/assets/saizen-core.js');
const T = r => SZCore.teamMarks(r), N = r => T(r).names;

test('팀 글자가 없으면 비어 있다', () => {
  for (const r of ['', null, '전동카트 신청', '홍길동, 김가나']) assert.deepEqual(T(r), { names: [], nos: [], label: null });
});
test('「팀:」 뒤의 이름 — 구분 글자가 무엇이든', () => {
  for (const r of ['팀:홍길동,김가나', '팀: 홍길동, 김가나', '팀 : 홍길동+김가나', '팀:홍길동/김가나', '팀: 홍길동.김가나', '팀: 홍길동 김가나', '팀(홍길동·김가나)', '팀：홍길동、김가나'])
    assert.deepEqual(N(r), ['홍길동', '김가나'], r);
  assert.deepEqual(N('팀: 홍길동+김가나+이다라'), ['홍길동', '김가나', '이다라']);
});
test('콜론 없이 「팀 이름, 이름」 · 「이름, 이름 팀」', () => {
  for (const r of ['팀 홍길동,김가나', '팀 홍길동, 김가나,', '홍길동, 김가나 팀', '홍길동님 + 김가나님 팀', '홍길동팀+김가나팀', '홍길동(김해) + 김가나(인천) 팀', '전동카트 신청\n팀 홍길동, 김가나'])
    assert.deepEqual(N(r), ['홍길동', '김가나'], r);
});
test('이름 줄 뒤의 다른 말은 이름으로 읽지 않는다', () => {
  assert.deepEqual(N('팀:홍길동,김가나 / 전동카트 신청'), ['홍길동', '김가나']);
  assert.deepEqual(N('팀: 홍길동,김가나\n박마바님 카트 1대'), ['홍길동', '김가나']);
  assert.deepEqual(N('팀 홍길동/ 김가나,이다라_7박씩 로테이션'), ['홍길동', '김가나', '이다라']);
  assert.deepEqual(N('팀: 홍길동+김가나 (이다라가 팀장)'), ['홍길동', '김가나']);
});
test('행사번호로 적은 팀', () => {
  assert.deepEqual(T('270415-51 홍길동 팀'), { names: ['홍길동'], nos: ['270415-51'], label: '홍길동' });
  assert.deepEqual(T('270415-51 홍길동님 팀입니다.\n명단은 나중에').nos, ['270415-51']);
});
test('팀이 다른 뜻이면 읽지 않는다', () => {
  for (const r of ['총 19명 한팀입니다.', '두팀 이상 떨어지지 않게 티오프 요청', '전원 싱글룸(신팀장님 확인)', '소보 5동 요청(김팀장님 확인)', '20270527-7 홍길동팀에 블럭 사용', '16명 팀 이름은 "KG14 홍길동" 로 부탁드립니다.', '팀장 홍길동', '25일 홍길동 팀'])
    assert.deepEqual(T(r), { names: [], nos: [], label: null }, r);
});
test('표시용 이름표 — 이름을 읽었으면 쉼표로, 못 읽었으면 「팀:」 뒤 첫 줄 그대로', () => {
  assert.equal(T('팀:홍길동+김가나').label, '홍길동, 김가나');
  assert.equal(T('팀: KG14회\n카트 신청').label, 'KG14회');
});
test('두 예약 사이의 날수', () => {
  const g = SZCore.stayGap;
  assert.equal(g('2027-05-05', '2027-05-12', '2027-05-06', '2027-05-13'), -6);
  assert.equal(g('2027-05-06', '2027-05-13', '2027-05-05', '2027-05-12'), -6);   // 순서를 바꿔도 같다
  assert.equal(g('2027-05-05', '2027-05-12', '2027-05-12', '2027-05-19'), 0);
  assert.equal(g('2027-06-02', '2027-06-09', '2027-06-17', '2027-06-20'), 8);
  assert.equal(g('2027-05-05', '2027-05-12', '', null), null);
});
