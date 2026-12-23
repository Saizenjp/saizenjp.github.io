// 청구 품목 이름을 손님이 고른 언어로(Min 2026-12-23 「언어에 맞춰 품목 이름도 바뀌게 해줘」) — SZCore.chargeName
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');
const M = [{ name_ja: '生ビール(中)', name_ko: '생맥주(중)', name_en: 'Draft beer (medium)' }, { name_ja: '刺身(船盛・鯛姿造り)', name_ko: '회 모둠(도미)', name_en: 'Assorted sashimi' }, { name_ja: '緑茶', name_ko: null }];
const n = (d, l) => C.chargeName(d, l, M);

test('chargeName — 메뉴 품목: 수량·나눠 내기 표기는 그대로 두고 이름만 바꾼다', () => {
  assert.equal(n('生ビール(中)', 'ko'), '생맥주(중)');
  assert.equal(n('生ビール(中) ×3', 'ko'), '생맥주(중) ×3');
  assert.equal(n('生ビール(中) ×3 (1/4)', 'en'), 'Draft beer (medium) ×3 (1/4)');
  assert.equal(n('生ビール（中） ×2', 'ko'), '생맥주(중) ×2');           // 전각 괄호
  assert.equal(n('生ビール(中) ×3', 'ja'), '生ビール(中) ×3');
});
test('chargeName — 옮긴 이름이 없거나 직원이 직접 적은 내용은 적힌 그대로', () => {
  assert.equal(n('緑茶 ×2', 'ko'), '緑茶 ×2');
  assert.equal(n('緑茶', 'en'), '緑茶');
  assert.equal(n('버스 대절', 'ja'), '버스 대절');
  assert.equal(n('生ビール(中) 특별', 'ko'), '生ビール(中) 특별');
  assert.equal(C.chargeName(null, 'ko', M), ''); assert.equal(C.chargeName('生ビール(中)', 'ko'), '生ビール(中)');
});
test('chargeName — 카트 사전 신청 · 변경 차액', () => {
  assert.equal(n('電動カート 事前申請（10/20）', 'ko'), '전기카트 사전 신청 (10/20)');
  assert.equal(n('電動カート 事前申請（10/20）', 'en'), 'Electric cart, pre-booked (10/20)');
  assert.equal(n('電動カート 事前申請（10/20）', 'ja'), '電動カート 事前申請（10/20）');
  assert.equal(n('電動カート 事前申請（10/20）（変更差額）', 'ko'), '전기카트 사전 신청 (10/20) (변경 차액)');
});
test('chargeName — 석식 추가 주문: 안의 품목도 바꾼다', () => {
  assert.equal(n('夕食別注）刺身(船盛・鯛姿造り)（11/02）', 'ko'), '석식 추가: 회 모둠(도미) (11/02)');
  assert.equal(n('夕食（アップグレード）すき焼き（11/02）', 'en'), 'Dinner upgrade: すき焼き (11/02)');
  assert.equal(n('夕食別注）刺身(船盛・鯛姿造り)（11/02）', 'ja'), '夕食（別注）刺身(船盛・鯛姿造り)（11/02）');
});
test('chargeName — 싱글차지 · 별채 온천(한국어로 저장된 줄)', () => {
  assert.equal(n('싱글차지 홍길동 (간지호텔 101, 2박)', 'ko'), '싱글차지 홍길동 (간지호텔 101, 2박)');
  assert.equal(n('싱글차지 홍길동 (간지호텔 101, 2박)', 'ja'), 'シングルチャージ 홍길동（ガンジーホテル 101・2泊）');
  assert.equal(n('싱글차지 (간지호텔 101, 1박)', 'en'), 'Single room charge (The Guernsey Hotel 101, 1 night)');
  assert.equal(n('싱글차지 (시즈노야도 료칸 吉祥, 2박)', 'ja'), 'シングルチャージ（志津の宿 吉祥・2泊）');
  assert.equal(n('シングルチャージ', 'ko'), '싱글차지');
  assert.equal(n('별채 온천 사전신청비 (吉祥, 2박)', 'ja'), '別棟温泉 事前申請費（吉祥・2泊）');
  assert.equal(n('별채 온천 사전신청비 (吉祥, 2박)', 'en'), 'Private onsen, pre-booked (吉祥, 2 nights)');
});
test('chargeName — 라운딩 추가·점심', () => {
  assert.equal(n('9ホール追加 2026-11-02', 'ko'), '9홀 추가 2026-11-02');
  assert.equal(n('9ホール追加 ×2', 'en'), 'Extra 9 holes ×2');
  assert.equal(n('昼食込みラウンド', 'ko'), '점심 포함 라운딩');
  assert.equal(n('昼食 ×4', 'ko'), '점심 ×4');
});
