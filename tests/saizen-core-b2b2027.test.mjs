// 2027 B2B 단가 — 시즈노야도·쿠쥬 프라이빗 타운은 지상비 전액 송금(Min 2026-12-01)
//  입국일 2027-01-01 이후만: 시즈노야도 본관 17,000 · 별채 19,000(엠클릭 룸타입 「별채」) · 쿠주(쿠쥬 프라이빗 타운) 15,000.
//  송영비는 1인 6,000 그대로(전액). 2026 입국과 다른 숙소(야마나미·간지)는 종전 단가.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');
const D27 = '2027-01-01', D26 = '2026-12-31';

test('accomRate — 2026 입국·날짜 없음은 종전 단가', () => {
  assert.equal(C.accomRate('시즈노야도 료칸', D26, '별채(개인온천O)'), 16000);
  assert.equal(C.accomRate('쿠주힐즈', D26), 14000);
  assert.equal(C.accomRate('시즈노야도 료칸'), 16000);
  assert.equal(C.accomRate('쿠주힐즈'), 14000);
});

test('accomRate — 2027 입국: 시즈 본관 17,000 · 별채 19,000 · 쿠주 15,000', () => {
  assert.equal(C.accomRate('시즈노야도 료칸', D27, ''), 17000);
  assert.equal(C.accomRate('시즈노야도 료칸', D27, '본관'), 17000);
  assert.equal(C.accomRate('시즈노야도 료칸', D27, '별채(개인온천O)'), 19000);
  assert.equal(C.accomRate('시즈노야도 료칸', '2027-05-10T00:00:00', '別棟'), 19000);
  assert.equal(C.accomRate('쿠주힐즈', D27), 15000);
});

test('accomRate — 2027 입국이라도 야마나미·간지는 종전', () => {
  assert.equal(C.accomRate('야마나미리조트', D27, '별채'), 14000);
  assert.equal(C.accomRate('간지호텔', D27), 16000);
  assert.equal(C.accomRate('', D27), 0);
});

test('b2bFullRemit — 2027 입국의 시즈·쿠주만 「전액 송금」', () => {
  assert.equal(C.b2bFullRemit('시즈노야도 료칸', D27), true);
  assert.equal(C.b2bFullRemit('쿠주힐즈', D27), true);
  assert.equal(C.b2bFullRemit('시즈노야도 료칸', D26), false);
  assert.equal(C.b2bFullRemit('야마나미리조트', D27), false);
  assert.equal(C.b2bFullRemit('간지호텔', D27), false);
});

const pick = f => ({ rate: f.rate, lodge: f.lodge, transport: f.transport, total: f.total });
test('b2bFees — 2027 단가로 숙박비, 송영비는 6,000 그대로', () => {
  assert.deepEqual(pick(C.b2bFees(2, 3, '시즈노야도 료칸', D27, '별채')), { rate: 19000, lodge: 114000, transport: 12000, total: 126000 });
  assert.deepEqual(pick(C.b2bFees(2, 3, '쿠주힐즈', D27)), { rate: 15000, lodge: 90000, transport: 12000, total: 102000 });
  assert.deepEqual(pick(C.b2bFees(2, 3, '쿠주힐즈')), { rate: 14000, lodge: 84000, transport: 12000, total: 96000 });
});

// 결정(Min 2026-12-01): ① 시즈노야도 룸타입에 별채·본관이 같이 있으면 절반씩 = 1인 평균 18,000
//  ② 복합 상품은 엠클릭 「현지 비고」에 「야마나미 10박, 시즈노야도 3박, 야마나미 15박」처럼 적는다 — 박수 합이 체류 박수와 같을 때만 그 나눔으로 계산
test('accomRate — 2027 시즈노야도 별채·본관 혼합은 18,000(절반씩), 2026 은 종전', () => {
  assert.equal(C.accomRate('시즈노야도 료칸', D27, '별채(개인온천O),본관(개인온천X)'), 18000);
  assert.equal(C.accomRate('시즈노야도 료칸', D27, '별채(개인온천O),트윈'), 19000);
  assert.equal(C.accomRate('시즈노야도 료칸', D26, '별채(개인온천O),본관(개인온천X)'), 16000);
});

test('b2bSegments — 현지 비고의 「시설 N박」을 차례대로', () => {
  assert.deepEqual(C.b2bSegments('팀: 홍길동+김가나 / 야마나미 10박, 시즈노야도 3박, 야마나미 15박'), [
    { accom: '야마나미리조트', nights: 10 }, { accom: '시즈노야도 료칸', nights: 3 }, { accom: '야마나미리조트', nights: 15 }]);
  assert.deepEqual(C.b2bSegments('쿠쥬 프라이빗 타운 5박 + 야마나미 2박'), [{ accom: '쿠주힐즈', nights: 5 }, { accom: '야마나미리조트', nights: 2 }]);
  assert.deepEqual(C.b2bSegments('간지 3泊、やまなみ 1泊'), [{ accom: '간지호텔', nights: 3 }, { accom: '야마나미리조트', nights: 1 }]);
  assert.deepEqual(C.b2bSegments('팀: 홍길동+김가나'), []);
  assert.deepEqual(C.b2bSegments(null), []);
});

const COMBO = '호텔 숙박+시즈노야도+호텔 숙박 야마나미CC 28박 29일';
test('b2bFees — 비고 나눔이 체류 박수와 맞으면 시설별 단가로', () => {
  const f = C.b2bFees(2, 28, '시즈노야도 료칸', '2027-07-28', '별채(개인온천O),트윈', { remark: '야마나미 10박, 시즈노야도 3박, 야마나미 15박', product: COMBO });
  assert.equal(f.lodge, 2 * (25 * 14000 + 3 * 19000));
  assert.equal(f.total, f.lodge + 12000);
  assert.equal(f.rate, 0);
  assert.equal(f.check, '');
  assert.equal(f.segs.length, 3);
  assert.equal(f.full, true);
});

test('b2bFees — 나눔 합이 다르면 팀 단가로 두고 「합 다름」, 복합 상품인데 나눔이 없으면 「복합」', () => {
  const a = C.b2bFees(2, 28, '시즈노야도 료칸', '2027-07-28', '별채', { remark: '야마나미 10박, 시즈노야도 3박', product: COMBO });
  assert.deepEqual([a.lodge, a.check, a.segs], [2 * 28 * 19000, 'segSum', null]);
  const b = C.b2bFees(2, 28, '시즈노야도 료칸', '2027-07-28', '별채', { remark: '팀: 홍길동', product: COMBO });
  assert.deepEqual([b.lodge, b.check], [2 * 28 * 19000, 'combo']);
  const c = C.b2bFees(4, 4, '야마나미리조트', D27, '트윈', { remark: '', product: '야마나미 골프 투어 4박 5일' });
  assert.deepEqual([c.lodge, c.check, c.full], [4 * 4 * 14000, '', false]);
});

test('b2bFees — 2026 입국은 비고 나눔·복합 표시 없이 종전 그대로', () => {
  const f = C.b2bFees(2, 28, '시즈노야도 료칸', D26, '별채', { remark: '야마나미 25박, 시즈노야도 3박', product: COMBO });
  assert.deepEqual([f.lodge, f.check, f.segs], [2 * 28 * 16000, '', null]);
});
