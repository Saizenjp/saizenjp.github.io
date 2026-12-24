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
// 비고의 이름으로 짝 예약 찾기 — 이름만 같은 다른 사람(동명이인)과 다른 방문을 묶지 않는다
const BK = (event_seq, rep_name, dep_date, arr_date, remark_local, birth) => ({ event_seq, event_no: 'n' + event_seq, rep_name, dep_date, arr_date, remark_local, birth });
const P = (l, o) => { const f = SZCore.teamPartners(l, b => b.birth || '', o); return l.map(b => { const r = f(b); return [r.hits.map(x => x.event_seq), r.doubt]; }); };
test('짝 찾기 — 겹치는 예약을 찾고, 떨어진 날짜의 동명이인은 찾지 않는다', () => {
  const l = [BK(1, '홍길동', '2027-06-02', '2027-06-09', '팀: 홍길동, 김가나', '560101'), BK(2, '김가나', '2027-06-02', '2027-06-09', '팀: 홍길동, 김가나', '600101'), BK(3, '홍길동', '2027-06-17', '2027-06-20', '', '720101')];
  assert.deepEqual(P(l), [[[2], []], [[1], []], [[], []]]);
});
test('자기 이름은 찾지 않는다 — 바로 앞 일정의 동명이인과 묶이던 것', () => {
  const l = [BK(1, '홍길동', '2027-04-14', '2027-04-21', '', '570101'), BK(2, '홍길동', '2027-04-22', '2027-04-29', '팀 : 홍길동, 김가나', '500101'), BK(3, '김가나', '2027-04-22', '2027-04-29', '', '520101')];
  assert.deepEqual(P(l), [[[], []], [[3], []], [[], []]]);
});
test('겹치지 않고 붙어 있기만 하면 서로 적었을 때만', () => {
  const l = [BK(1, '홍길동', '2027-05-01', '2027-05-08', '팀: 김가나'), BK(2, '김가나', '2027-05-08', '2027-05-15', '')];
  assert.deepEqual(P(l)[0], [[], []]); assert.deepEqual(P(l, { loose: true })[0], [[2], []]);
  l[1].remark_local = '팀: 홍길동'; assert.deepEqual(P(l)[0], [[2], []]);
});
test('같은 때에 같은 이름이 둘 — 생년이 다르면 서로 적은 쪽, 가릴 수 없으면 묶지 않고 알린다', () => {
  const l = [BK(1, '홍길동', '2027-05-01', '2027-05-08', '팀: 김가나'), BK(2, '김가나', '2027-05-01', '2027-05-08', '', '600101'), BK(3, '김가나', '2027-05-02', '2027-05-09', '', '700101')];
  assert.deepEqual(P(l)[0], [[], ['김가나']]);
  l[2].remark_local = '팀: 홍길동'; assert.deepEqual(P(l)[0], [[3], []]);
  l[2].remark_local = ''; l[2].birth = '600101'; assert.deepEqual(P(l)[0], [[2, 3], []]);   // 같은 사람이 잡은 두 팀
});
test('행사번호로 적으면 그 예약만', () => {
  const l = [BK(1, '홍길동', '2027-05-01', '2027-05-08', '270501-9 김가나 팀'), BK(9, '김가나', '2027-05-01', '2027-05-08', ''), BK(3, '김가나', '2027-05-01', '2027-05-08', '')]; l[1].event_no = '270501-9';
  assert.deepEqual(P(l)[0], [[9], []]);
});
test('취소 뒤 묶음 정리 — 혼자 남은 팀, 대표가 없어진 묶음', () => {
  const R = (event_seq, team_group, rep, n, arr) => ({ event_seq, team_group, team_group_rep: rep, team_group_seq: n, arr });
  const r = SZCore.groupTidy([R(1, 'A#9', false, 2, '2027-06-09'), R(2, 'B#2', true, 1, '2027-06-09'), R(3, 'B#2', false, 2, '2027-06-09'), R(5, 'C#4', false, 3, '2027-06-09'), R(6, 'C#4', false, 2, '2027-06-09'),
    R(7, 'D#7', true, 1, '2026-06-09'), R(8, 'E#8', true, 1, '2027-01-02'), R(9, 'E#8', false, 2, '2026-12-01'), R(10, '', false, null, '2027-06-09')], '2026-12-24');
  assert.deepEqual(r, { solo: [1], norep: [{ group: 'C#4', seqs: [6, 5] }] });   // 지난 예약(D)은 그대로, 지난 짝이 있는 묶음(E)은 혼자가 아니다
});
