// 예약 비고의 식사 요청 뽑기(Min 2026-12-06 — 비고를 눈으로 읽고 석식 화면에 다시 타이핑하지 않게). 자동 등록이 아니라 후보 제시용.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');

test('mealHints — 식사 낱말이 든 조각만 뽑는다(구분자: 줄바꿈 / , · ;)', () => {
  assert.deepEqual(C.mealHints(['온천 요청 / 홍길동 새우 알레르기 / 트윈 2']), ['홍길동 새우 알레르기']);
  assert.deepEqual(C.mealHints(['채식 1명, 별관 희망', '']), ['채식 1명']);
  assert.deepEqual(C.mealHints(['エビアレルギー1名\n送迎 9:00']), ['エビアレルギー1名']);
  assert.deepEqual(C.mealHints(['돼지고기 못 먹음 · 회 안 드심 ; 컴팩트']), ['돼지고기 못 먹음', '회 안 드심']);
  assert.deepEqual(C.mealHints(['Vegan x2; halal']), ['Vegan x2', 'halal']);
});
test('mealHints — 식사와 무관한 비고·빈 값은 빈 목록, 여러 칸의 같은 문장은 한 번만', () => {
  assert.deepEqual(C.mealHints(['컴팩트 트윈 / 온천 / 조인 희망']), []);
  assert.deepEqual(C.mealHints([null, undefined, '']), []);
  assert.deepEqual(C.mealHints(['특식 요청(생일)', '특식 요청(생일)']), ['특식 요청(생일)']);
  //  「못 먹」이 아닌 「못」(못 옴·못 침)은 걸리지 않는다
  assert.deepEqual(C.mealHints(['2일차 라운딩 못 침 / 1명 못 옴']), []);
});
