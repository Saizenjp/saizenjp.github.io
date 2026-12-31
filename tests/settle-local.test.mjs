// 메리트에 청구하는 두 화면(B2B 정산 · 통합 정산)은 현지예약 팀을 합계에서 뺀다(Min 2026-12-31).
//  화면 스크립트는 단위테스트가 부를 수 없어, 빼는 문장이 남아 있는지만 본다. 실제 계산 대조는 docs/work-log.md 2026-12-31.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const page = (f) => readFileSync(new URL('../ops/hub/' + f, import.meta.url), 'utf8');

test('B2B 정산: 현지예약은 ROWS(합계·표·인쇄·엑셀)에서 빠지고 LOCAL 에만 남는다', () => {
  const s = page('settle_merit.html');
  assert.match(s, /local:SZCore\.isLocalBooking\(b\.product_name\)/);
  assert.match(s, /LOCAL=ROWS\.filter\(r=>r\.local\);[^\n]*ROWS=ROWS\.filter\(r=>!r\.local\)/);
});
test('통합 정산: 현지예약은 ROWS(합계·확인·엑셀)에서 빠지고 LOCAL 에만 남는다', () => {
  const s = page('settle_joint.html');
  assert.match(s, /LOCAL=ROWS\.filter\(r=>SZCore\.isLocalBooking\(r\.t\.product\)\)[^\n]*ROWS=ROWS\.filter\(r=>!LOCAL\.includes\(r\)\)/);
});
