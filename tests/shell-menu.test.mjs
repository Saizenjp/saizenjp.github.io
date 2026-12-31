// 왼쪽 메뉴(saizen-ops.js 의 SO_MENU)와 홈의 전체 메뉴(ops/index.html)가 같은 목록인지 — 묶음·순서·주소·권한 키·이름 키.
//  화면을 하나 늘릴 때 한쪽만 고치면 여기서 걸린다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const src = readFileSync(new URL('../ops/assets/saizen-ops.js', import.meta.url), 'utf8');
const home = readFileSync(new URL('../ops/index.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const m = src.match(/  var SO_MENU = (\[\n[\s\S]*?\n  \]);/);
const MENU = m ? Function('return ' + m[1])() : [];
const menusPart = home.slice(home.indexOf('id="menus"'));
const groups = menusPart.split(/<div class="group[^"]*"/).slice(1).map(g => {
  const h = g.match(/<h3[\s\S]*?<\/h3>/)[0];
  const keys = [...h.matchAll(/<(span|h3)([^>]*)data-i18n="([^"]+)"/g)].filter(x => !/ytag|optag|desc/.test(x[2])).map(x => x[3]);
  const cards = [...g.matchAll(/<a class="card"[^>]*>[\s\S]*?<\/a>/g)].map(c => {
    const a = c[0].slice(0, c[0].indexOf('>') + 1), t = c[0].match(/<h4[\s\S]*?<\/h4>/)[0].match(/data-i18n="([^"]+)"/);
    return [a.match(/href="([^"]+)"/)[1].replace(/&amp;/g, '&'), (a.match(/data-area="([^"]*)"/) || [, ''])[1], t[1]];
  });
  return [keys[0], cards];
});
test('왼쪽 메뉴: 홈의 전체 메뉴와 묶음·순서·주소·권한 키·이름이 같다', () => {
  assert.ok(MENU.length > 10 && groups.length > 10, '목록을 읽지 못했다');
  assert.deepEqual(MENU.map(g => [g[0], g[2]]), groups);
});
test('왼쪽 메뉴: 가리키는 화면 파일이 있고, 이름은 세 언어에 다 있다', () => {
  for (const g of MENU) for (const x of g[2]) assert.ok(existsSync(new URL('../ops/' + x[0].split('?')[0], import.meta.url)), x[0]);
  for (const k of MENU.flatMap(g => [g[0], ...g[2].map(x => x[2])])) assert.ok((src.match(new RegExp('[\\s,{]' + k + ':', 'g')) || []).length >= 3, k);
});
