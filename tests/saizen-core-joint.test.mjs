// 통합 정산 — 지상비 + 추가 비용 + 내는 곳 + 환율 · 확인할 것. 금액은 시험용으로 지어낸 값이다.
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../ops/assets/saizen-core.js');
const T = o => ({ event_seq: 1, dep: '2027-06-02', arr: '2027-06-09', nights: 7, pax: 4, accom: '야마나미리조트', room_type: '트윈', remark: '', product: '호텔 숙박 야마나미CC 7박 8일', ...o });
const J = (t, c) => C.jointSettle(T(t), { prices: { '야마나미리조트': 1000 }, cartFee: 500, ...c });
test('환율 적용 달 = 출발월 두 달 전 1일', () => {
  assert.equal(C.fxBaseDate('2027-06-15'), '2027-04-01'); assert.equal(C.fxBaseDate('2027-01'), '2026-11-01'); assert.equal(C.fxBaseDate('2027-02-28'), '2026-12-01'); assert.equal(C.fxBaseDate(''), '');
  assert.equal(C.yenToWon(10000, 912.34), 91234); assert.equal(C.yenToWon(333, 912.34), 3038); assert.equal(C.yenToWon(100, null), null);
});
test('지상비만 있는 팀 — B2B 정산과 같은 식', () => {
  const r = J({}), f = C.b2bFees(4, 7, '야마나미리조트', '2027-06-02', '트윈', {});
  assert.deepEqual([r.lodge, r.transport, r.merit, r.onsite, r.open, r.items.length, r.issues], [f.lodge, f.transport, f.total, 0, 0, 0, []]);
});
test('싱글 — 룸타입에서 인원, 단가 없음을 알린다', () => {
  const r = J({ room_type: '싱글' }); assert.deepEqual([r.items[0].people, r.items[0].qty, r.items[0].amount, r.items[0].payer, r.issues], [4, 28, 28000, 'merit', []]); assert.equal(r.open, 0); assert.equal(r.extra, 28000); assert.equal(r.items[0].assumed, true);   // 지불 표기가 없으면 메리트 송금
  assert.deepEqual(J({ room_type: '싱글' }, { prices: {} }).issues, ['price']);
  assert.equal(J({ room_type: '싱글,트윈' }).items[0].people, 2); assert.equal(J({ room_type: '싱글,트윈', pax: 3 }).items[0].people, 1); assert.equal(J({ room_type: '싱글,트윈', pax: 6, remark: '싱글룸 4개' }).items[0].people, 4);
});
test('내는 곳은 그 항목이 적힌 줄에서만 읽는다', () => {
  assert.equal(J({ room_type: '싱글', remark: '전원 싱글룸(메리트지불)' }).items[0].payer, 'merit');
  assert.equal(J({ room_type: '싱글', remark: '전원 싱글룸 현지 지불' }).items[0].payer, 'onsite');
  assert.equal(J({ room_type: '싱글', remark: '전기카트 신청 (현지지불)' }).items[0].payer, 'merit');   // 카트의 「현지지불」을 싱글에 쓰지 않는다
  assert.equal(J({ room_type: '싱글', remark: '전원 싱글룸(메리트지불)' }).merit, J({}).merit + 28000);
});
test('실제 방 배정과 다르면 알린다', () => {
  assert.ok(J({ room_type: '싱글,트윈' }, { solo: 1 }).issues.includes('singleCount')); assert.ok(!J({ room_type: '싱글,트윈' }, { solo: 2 }).issues.includes('singleCount'));
  const r = J({ pax: 3 }, { solo: 1 }); assert.deepEqual([r.items[0].people, r.items[0].found, r.issues], [1, 'room', ['oddSingle', 'payer']]); assert.equal(r.extra, 0);   // 방 배정에서만 드러난 것은 정할 때까지 합계에 넣지 않는다
  assert.equal(J({ pax: 1, nights: 3, arr: '2027-06-05' }, { solo: 1 }).items.length, 1);
});
test('카트 — 신청 대수대로, 입국·귀국일 무료, 기본은 현지 지불', () => {
  const r = J({ remark: '전기카트 신청' }, { cart: [{ date: '2027-06-02', qty: 1 }, { date: '2027-06-03', qty: 1 }, { date: '2027-06-04', qty: 2 }] });
  assert.deepEqual([r.items[0].qty, r.items[0].amount, r.items[0].payer, r.onsite, r.issues], [3, 1500, 'onsite', 1500, []]);
  assert.deepEqual(J({ remark: '전기카트 신청' }).issues, ['cartNone']); assert.deepEqual(J({ remark: '전기 요청' }).issues, ['cartCheck']);
  assert.equal(J({ remark: '전기카트 신청 메리트지불' }, { cart: [{ date: '2027-06-03', qty: 1 }] }).items[0].payer, 'merit');
});
test('사람이 정한 값이 먼저 — 받지 않음·수량·단가·내는 곳', () => {
  const s = { single: { payer: 'merit', qty: 7, unit_price: 900 } }; const r = J({ room_type: '싱글' }, { saved: s });
  assert.deepEqual([r.items[0].amount, r.items[0].payer, r.issues], [6300, 'merit', []]);
  const w = J({ room_type: '싱글' }, { saved: { single: { waived: true } } }); assert.deepEqual([w.merit, w.onsite, w.open, w.issues], [J({}).merit, 0, 0, []]);
});
test('B2B 정산의 가산/차감과 손으로 넣은 줄', () => {
  const r = J({ room_type: '싱글' }, { extras: [{ etype: '싱글차지', is_add: true, amount: 28000 }, { etype: '기타', is_add: false, amount: 1000 }], manual: [{ id: 'm', label: '룸업', amount: 3000, payer: 'onsite' }] });
  assert.deepEqual(r.items.map(x => [x.kind, x.amount, x.payer]), [['extra', 28000, 'merit'], ['extra', -1000, 'merit'], ['manual', 3000, 'onsite']]);   // 싱글을 두 번 세지 않는다
  assert.equal(r.merit, J({}).merit + 27000); assert.equal(r.b2b, J({}).merit + 27000);
});
test('방배정이 메리트 선납으로 적은 싱글차지', () => { const r = J({ room_type: '싱글' }, { prepaid: 26000 }); assert.deepEqual([r.items[0].amount, r.items[0].payer, r.issues], [26000, 'merit', []]); });
test('인원·단가·복합 상품 확인', () => {
  assert.ok(J({ listN: 5, bookPax: 4, pax: 5 }).issues.includes('pax')); assert.ok(J({ accom: '모르는곳' }).issues.includes('rate')); assert.ok(J({ product: '야마나미 + 시즈노야도' }).issues.includes('seg'));
});
test('확인 도장 — 금액·인원·환율이 바뀌면 달라진다', () => {
  const a = J({}).sig; assert.equal(a, J({}).sig); assert.notEqual(a, J({ pax: 5 }).sig); assert.notEqual(a, J({}, { fx: 900 }).sig); assert.equal(a, J({ remark: '메모만 바뀜' }).sig);
  const ck = (o) => C.jointState(o, a);
  assert.equal(ck(null), 'none'); assert.equal(ck({ merit_sig: a }), 'merit'); assert.equal(ck({ saizen_sig: a }), 'saizen'); assert.equal(ck({ merit_sig: a, saizen_sig: a }), 'done'); assert.equal(ck({ merit_sig: 'x', saizen_sig: a }), 'changed');
});

test('내는 곳만 정한 것은 싱글 수를 확인한 것이 아니다', () => {
  const t = { event_seq: 9, dep: '2027-04-10', arr: '2027-04-13', nights: 3, pax: 4, listN: 4, bookPax: 4, accom: '야마나미리조트', room_type: '트윈', remark: '', product: '' };
  const c = { prices: { 야마나미리조트: 1000 }, cart: [], solo: 2, extras: [] };
  const a = C.jointSettle(t, { ...c, saved: { single: { payer: 'merit' } } });
  assert.equal(a.extra, 6000); assert.ok(a.issues.includes('singleExtra'));   // 금액은 그대로 잡히고, 확인할 것도 남는다
  const b = C.jointSettle(t, { ...c, saved: { single: { payer: 'merit', qty: 3 } } });
  assert.equal(b.extra, 3000); assert.ok(!b.issues.includes('singleExtra'));
  const w = C.jointSettle(t, { ...c, saved: { single: { waived: true } } });
  assert.equal(w.extra, 0); assert.deepEqual(w.issues, []);
});

test('박수가 비정상으로 긴 줄은 확인할 것으로 모인다', () => {
  assert.ok(J({ nights: 299 }).issues.includes('nights')); assert.ok(!J({ nights: 28 }).issues.includes('nights'));
});

test('기준일이 은행 휴무일이면 직전 영업일 환율', () => {
  const w = { '2027-01': '2026-10-30', '2027-02': '2026-12-01', '2027-03': '2026-12-31', '2027-05': '2027-02-26', '2027-06': '2027-04-01', '2027-07': '2027-04-30', '2027-10': '2027-07-30' };
  Object.keys(w).forEach(k => assert.equal(C.fxApplyDate(k), w[k], k)); assert.equal(C.fxApplyDate(''), '');
});

test('60박을 넘는 줄은 정산에서 뺀다', () => { assert.deepEqual([299, 61, 60, 28, 0, null].map(C.settleSkip), [true, true, false, false, false, false]); });

test('혼자 쓰는 사람 수 — 전원 배정이 끝났을 때만', () => {
  const r = (id, m, v, a = '2027-06-02', b = '2027-06-05') => ({ id, member_id: m, inventory_id: v, check_in: a, check_out: b });
  assert.equal(C.soloCount([r(1, 'a', 'x'), r(2, 'b', 'x'), r(3, 'c', 'y')], 3), 1); assert.equal(C.soloCount([r(1, 'a', 'x')], 2), null); assert.equal(C.soloCount([], 0), null);
  assert.equal(C.soloCount([r(1, 'a', 'x'), r(2, 'b', 'x', '2027-06-05', '2027-06-08')], 2), 2);   // 같은 방이라도 날짜가 겹치지 않으면 따로 쓴 것
});
test('담당자가 고칠 것 — 금액 없는 항목만, 내용이 바뀌면 도장이 달라진다', () => {
  const f = (t, c) => C.fieldCheck(T({ listN: 4, bookPax: 4, ...t }), { cart: [], solo: null, ...c });
  assert.deepEqual(f({ room_type: '싱글' }).issues, []);   // 단가·내는 곳은 여기서 보지 않는다
  assert.deepEqual(f({ room_type: '싱글,트윈' }).issues, []);   // 4명 = 싱글2·트윈1 로 답이 하나
  const e = (o, c) => f({ pax: 8, listN: 8, bookPax: 8, room_type: '싱글,트윈', ...o }, c).issues;
  assert.deepEqual(e({}), ['singleMix']); assert.deepEqual(e({ remark: '싱글 2' }), []); assert.deepEqual(e({}, { solo: 4 }), []); assert.deepEqual(e({}, { solo: 0 }), ['singleMix']);
  assert.deepEqual(f({ room_type: '싱글,트윈' }, { solo: 2 }).issues, []); assert.deepEqual(f({ room_type: '싱글,트윈' }, { solo: 0 }).issues, ['singleCount']);
  assert.deepEqual(f({}, { solo: 1 }).issues, ['singleExtra']); assert.deepEqual(f({ remark: '전기카트 신청' }).issues, ['cartNone']);
  const a = f({}, { solo: 1 }).sig; assert.equal(a, f({}, { solo: 1 }).sig); assert.notEqual(a, f({ remark: '메모' }, { solo: 1 }).sig); assert.notEqual(a, f({}, { solo: 2 }).sig); assert.ok(a.length <= 40);
});

test('지상비·송영비를 고친 팀 — 고친 값이 먼저, 예약이 바뀌면 알린다', () => {
  const a = J({}); assert.equal(a.lodge + a.transport, a.base); assert.deepEqual(a.baseItems.map(x => x.amount), [a.lodge, a.transport]);
  const s = { transport: { qty: 3, auto_amount: a.transport }, lodge: { unit_price: 100, auto_amount: a.lodge, note: '사유' } };
  const b = J({}, { saved: s }); assert.equal(b.transport, a.transport / 4 * 3); assert.equal(b.lodge, 28 * 100); assert.equal(b.merit, b.lodge + b.transport); assert.equal(b.b2b, a.base); assert.deepEqual(b.issues, []); assert.notEqual(a.sig, b.sig);
  assert.deepEqual(J({ pax: 6 }, { saved: s }).issues, ['baseStale']);
  assert.equal(J({}, { saved: { transport: { waived: true, auto_amount: a.transport } } }).merit, a.lodge);
  assert.deepEqual(J({}, { saved: { transport: { qty: null, auto_amount: a.transport } } }).transport, a.transport);   // 칸을 비우면 자동 계산
});

test('홀수 인원인데 룸타입에 싱글이 없으면 메리트가 고칠 것으로', () => {
  const o = (x, c) => C.fieldCheck(T({ pax: 3, listN: 3, bookPax: 3, ...x }), { cart: [], solo: null, ...c }).issues;
  assert.deepEqual(o({}), ['oddSingle']); assert.deepEqual(o({}, { solo: 1 }), ['oddSingle']); assert.deepEqual(o({}, { solo: 3 }), ['oddSingle', 'singleExtra']);
  assert.deepEqual(o({}, { solo: 0 }), []);   // 셋이 한 방(트리플)
  assert.deepEqual(o({ room_type: '싱글,트윈' }), []); assert.deepEqual(o({ room_type: '8인(8PERSON)' }), []); assert.deepEqual(o({ dep: '2026-12-30', arr: '2027-01-02' }), []);
  assert.deepEqual(o({ pax: 1, listN: 1, bookPax: 1, room_type: '' }), ['oddSingle']); assert.equal(C.FIELD_BY.oddSingle, 'merit');
  assert.equal(J({ pax: 3 }, { solo: 1 }).extra, 0);   // 룸타입이 고쳐지기 전에는 합계에 넣지 않는다
});

test('팀 지정된 팀은 합쳐서 홀짝을 본다 — 밤마다', () => {
  const g = (event_seq, pax, dep, arr, o = {}) => ({ event_seq, group: 'G1', dep, arr, accom: 'A', pax, room_type: '트윈', remark: '', ...o });
  const a = C.groupMates([g(1, 1, '2027-04-01', '2027-04-08'), g(2, 3, '2027-04-01', '2027-04-04'), g(3, 1, '2027-04-04', '2027-04-08')]);
  assert.deepEqual([a[1].ok, a[2].ok, a[3].ok], [true, true, true]);   // 앞뒤로 이어서 짝이 맞는다
  const b = C.groupMates([g(1, 1, '2027-04-01', '2027-04-08'), g(2, 2, '2027-04-01', '2027-04-08')]); assert.deepEqual([b[1].ok, b[1].pax], [false, 3]);   // 합쳐 3명
  const c = C.groupMates([g(1, 1, '2027-04-01', '2027-04-08'), g(2, 1, '2027-04-01', '2027-04-08'), g(3, 1, '2027-04-01', '2027-04-08')]); assert.deepEqual([c[1].ok, c[2].ok, c[3].ok], [true, true, false]);   // 세 명 중 한 팀만 알린다
  assert.equal(C.groupMates([g(1, 1, '2027-04-01', '2027-04-08'), g(2, 2, '2027-04-01', '2027-04-08', { room_type: '싱글,트윈' })])[1].ok, true);   // 이미 싱글로 잡힌 팀이 있다
  assert.deepEqual(C.groupMates([g(1, 1, '2027-04-01', '2027-04-08')]), {});
  const t = T({ pax: 1, listN: 1, bookPax: 1 }); assert.equal(C.oddNoSingle(t), true); assert.equal(C.oddNoSingle({ ...t, mates: { ok: true, pax: 2 } }), false);
});
test('묶음에서 남은 사람끼리 짝짓기 — 모든 밤이 채워질 때만', () => {
  const s = (id, dep, arr, key = 'k') => ({ id, dep, arr, key }), r = l => C.pairSolos(l).map(x => [x.host.id, ...x.mates.map(m => m.id)]);
  assert.deepEqual(r([s('b', '2027-04-01', '2027-04-04'), s('a', '2027-04-01', '2027-04-08'), s('c', '2027-04-04', '2027-04-08')]), [['a', 'b', 'c']]);
  assert.deepEqual(r([s('a', '2027-04-01', '2027-04-08'), s('b', '2027-04-01', '2027-04-04')]), []); assert.deepEqual(r([s('a', '2027-04-01', '2027-04-04'), s('b', '2027-04-01', '2027-04-04', 'x')]), []);
  assert.deepEqual(r([s('a', '2027-04-01', '2027-04-04'), s('b', '2027-04-01', '2027-04-04'), s('c', '2027-04-01', '2027-04-04')]), [['a', 'b']]);
});
test('다른 팀과 함께 쓰는 방은 싱글이 아니다', () => {
  const x = { id: 1, member_id: 'a', inventory_id: 'r', check_in: '2027-04-01', check_out: '2027-04-04' }, y = { ...x, id: 2, member_id: 'b' };
  assert.equal(C.soloCount([x], 1), 1); assert.equal(C.soloCount([x], 1, { r: [x, y] }), 0);
});
