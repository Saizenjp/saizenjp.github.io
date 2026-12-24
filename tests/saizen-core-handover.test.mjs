// 출발 임박 취소 · 명단 덜 찬 팀 · 비고에만 있는 현장 내용 — 이름은 지어낸 것.
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../ops/assets/saizen-core.js');
const L = (id, at, ch) => ({ id, changed_at: at, changes: ch });
test('출발 임박 취소 — 14일 안쪽·아직 출발 전만, 같은 행사의 개인 취소는 한 줄로', () => {
  const r = C.nearCancels([
    L(1, '2027-05-01T03:00:00Z', { kind: 'person', no: '270510-1', dep: '2027-05-10', arr: '2027-05-13', rep: '홍길동', name: '김가나', room: '1101', had_room: true }),
    L(2, '2027-05-01T03:00:00Z', { kind: 'person', no: '270510-1', dep: '2027-05-10', arr: '2027-05-13', rep: '홍길동', name: '이다라' }),
    L(3, '2027-05-02T03:00:00Z', { kind: 'team', no: '270512-2', dep: '2027-05-12', arr: '2027-05-15', rep: '박마바', pax: 4, rooms: [{ room: '901' }, { room: '901' }, { room: '902' }] }),
    L(4, '2027-05-01T03:00:00Z', { kind: 'team', no: '270701-1', dep: '2027-07-01', pax: 4 }),      // 멀다
    L(5, '2027-04-20T03:00:00Z', { kind: 'team', no: '270501-1', dep: '2027-05-01', pax: 4 }),      // 이미 출발
    L(6, '2027-05-02T03:00:00Z', { kind: 'team', no: 'x', dep: null }), L(7, '2027-05-02T03:00:00Z', null)], '2027-05-03');
  assert.deepEqual(r.map(x => [x.no, x.kind, x.pax, x.rooms, x.at]), [['270510-1', 'person', 2, ['1101'], '2027-05-01T03:00:00Z'], ['270512-2', 'team', 4, ['901', '902'], '2027-05-02T03:00:00Z']]);
});
test('개인 취소 뒤 팀이 통째로 취소되면 팀 취소 하나로', () => {
  const r = C.nearCancels([L(1, '2027-05-01T03:00:00Z', { kind: 'person', no: 'a', dep: '2027-05-10', name: '김가나' }), L(2, '2027-05-02T03:00:00Z', { kind: 'team', no: 'a', dep: '2027-05-10', pax: 3 })], '2027-05-03');
  assert.deepEqual(r.map(x => [x.kind, x.pax]), [['team', 3]]);
});
test('명단 덜 찬 팀 — 예약 인원보다 이름이 적으면', () => {
  const r = C.rosterGaps([{ event_seq: 1, dep_date: '2027-05-10', pax: 4 }, { event_seq: 2, dep_date: '2027-05-05', pax: 4 }, { event_seq: 3, dep_date: '2027-05-06', pax: 2 }, { event_seq: 4, dep_date: '2027-05-07', pax: 0 }, { event_seq: 5, dep_date: '2027-05-01', pax: 4 }, { event_seq: 6, dep_date: '2027-06-01', pax: 4, product_name: '바로여행 블럭' }],
    [{ event_seq: 1, name_kr: '홍길동' }, { event_seq: 1, name_kr: ' ' }, { event_seq: 3, name_kr: '김가나' }, { event_seq: 3, name_kr: '이다라' }], '2027-05-03');
  assert.deepEqual(r.map(x => [x.b.event_seq, x.have, x.miss, x.d]), [[2, 0, 4, 2], [1, 1, 3, 7]]);
});
test('비고에만 있는 현장 내용 — 항공 묶음 번호·항공사 일은 남기고 현장 일만', () => {
  const F = (r, l) => C.remarkForField(r, l).map(x => [x.cat, x.text]);
  assert.deepEqual(F('PUS1-3', ''), []); assert.deepEqual(F('1-4/전원 AIR별도/현영완료0819', ''), []); assert.deepEqual(F('2-5 / 전원 사전좌석 / 신팀장 확인', ''), []);
  assert.deepEqual(F('PUS1-2/팀: 홍길동,김가나', ''), [['team', '팀: 홍길동,김가나']]);
  assert.deepEqual(F('PUS1-5/■별관2개, 전원사전좌석', ''), [['room', '■별관2개, 전원사전좌석']]);
  assert.deepEqual(F('1-3/전기카트 신청\n전원 싱글룸/새우 알레르기/같은 조 희망/김해공항 픽업', '').map(x => x[0]), ['cart', 'room', 'meal', 'golf', 'move']);
  assert.deepEqual(F('1-3/ 팀 홍길동, 김가나', '팀:홍길동+김가나'), []);              // 현지비고에 이미 같은 팀
  assert.deepEqual(F('1-3/전기카트 신청', '전기카트 신청 (현지지불)입니다.'), []);
  assert.deepEqual(F('1-3/전동카트 신청', '팀:홍길동,김가나').map(x => x[0]), ['cart']);
});
