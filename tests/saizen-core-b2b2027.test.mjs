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

test('b2bFees — 2027 단가로 숙박비, 송영비는 6,000 그대로', () => {
  assert.deepEqual(C.b2bFees(2, 3, '시즈노야도 료칸', D27, '별채'), { rate: 19000, lodge: 114000, transport: 12000, total: 126000 });
  assert.deepEqual(C.b2bFees(2, 3, '쿠주힐즈', D27), { rate: 15000, lodge: 90000, transport: 12000, total: 102000 });
  assert.deepEqual(C.b2bFees(2, 3, '쿠주힐즈'), { rate: 14000, lodge: 84000, transport: 12000, total: 96000 });
});
