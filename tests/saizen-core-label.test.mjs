import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const SZ = createRequire(import.meta.url)('../ops/assets/saizen-core.js');

// 화면 표기 기준표(Min 2026-12-31 「표기 통일 진행」) — 날짜 12/30(수) · 기간 12/30(수)~1/1(금) · 달 2026년 12월
test('mdWd·mdWdSpan — 앞자리 0·빈칸 없이, 요일은 화면 언어', () => {
  assert.equal(SZ.mdWd('2027-01-01', 'ko'), '1/1(금)');
  assert.equal(SZ.mdWdSpan('2026-12-30', '2027-01-01', 'ko'), '12/30(수)~1/1(금)');
  assert.equal(SZ.mdWdSpan('2026-12-30', '2027-01-01', 'ja'), '12/30(水)~1/1(金)');
});
test('ymLabel — 달 이름, 모르는 값은 빈칸', () => {
  assert.equal(SZ.ymLabel('2026-12', 'ko'), '2026년 12월');
  assert.equal(SZ.ymLabel('2027-01', 'ja'), '2027年1月');
  assert.equal(SZ.ymLabel('2027-01', 'en'), '2027-01');
  assert.equal(SZ.ymLabel('', 'ko'), ''); assert.equal(SZ.ymLabel(null, 'ko'), '');
});
