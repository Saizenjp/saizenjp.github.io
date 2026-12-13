// 설명서 수정일(SO_HELP_DATE) — 설명서가 있는 화면마다 날짜가 있고, 꼴이 YYYY-MM-DD 인지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../ops/assets/saizen-ops.js', import.meta.url), 'utf8');
const lines = src.split('\n');
const a = lines.findIndex(l => l.startsWith('  var SO_HELP = {')), b = lines.findIndex((l, i) => i > a && l.startsWith('  };'));
const keys = lines.slice(a + 1, b).map(l => (l.match(/^\s*'([^']+)':\s*'/) || [])[1]).filter(Boolean);
const dm = src.match(/var SO_HELP_DATE = \{([^\n]*)\};/);
const dates = Object.fromEntries([...(dm ? dm[1] : '').matchAll(/'([^']+)':\s*'([^']*)'/g)].map(m => [m[1], m[2]]));
test('설명서 수정일: 설명서가 있는 화면은 모두 날짜가 있다', () => {
  assert.ok(keys.length > 20, '설명서 항목을 읽지 못했다');
  assert.deepEqual(keys.filter(k => !dates[k]), []);
});
test('설명서 수정일: 날짜 꼴은 YYYY-MM-DD 이고, 설명서가 없는 화면의 날짜는 없다', () => {
  assert.deepEqual(Object.keys(dates).filter(k => !/^\d{4}-\d{2}-\d{2}$/.test(dates[k])), []);
  assert.deepEqual(Object.keys(dates).filter(k => !keys.includes(k)), []);
});
