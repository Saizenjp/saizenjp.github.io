// 세부 권한 트리(AREA_TREE) — 판정 규칙과 SQL(138) seed 일치 검사
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');

test('areaExpand: 부모 → 자식 전부, 자식 → 부모 포함', () => {
  const p = C.areaExpand(['print']);
  for (const c of C.AREA_TREE.print) assert.ok(p.includes(c), c);
  const ch = C.areaExpand(['dinner']);
  assert.deepEqual(ch.sort(), ['dinner', 'print']);
  assert.deepEqual(C.areaExpand([]), []);
  assert.deepEqual(C.areaExpand(['board']), ['board']);   // 트리 밖 키는 그대로
});

test('areaAllowed: 자식 키만 → 그 화면만 · 부모 키 → 그룹 전체 · 보기 → read', () => {
  const only = { role: 'staff', areas: ['dinner'], read_areas: [] };
  assert.equal(C.areaAllowed(only, ['dinner']), 'write');
  assert.equal(C.areaAllowed(only, ['nametag']), null);
  assert.equal(C.areaAllowed(only, ['print']), 'write');     // 그룹 키를 선언한 옛 페이지도 통과(DB 는 그룹 수준)
  const grp = { role: 'staff', areas: ['print'], read_areas: [] };
  assert.equal(C.areaAllowed(grp, ['nametag']), 'write');
  assert.equal(C.areaAllowed(grp, ['frontdesk']), null);
  const rd = { role: 'manager', areas: [], read_areas: ['staycal'] };
  assert.equal(C.areaAllowed(rd, ['stats_mgmt', 'staycal']), 'read');
  assert.equal(C.areaAllowed(rd, ['stats_mgmt']), null);
  assert.equal(C.areaAllowed({ role: 'admin', areas: [], read_areas: [] }, ['anything']), 'write');
  assert.equal(C.areaAllowed(null, ['dinner']), null);
  // 안내 모니터(signage)는 트리 밖 단일 키(150): print 만으론 모니터 관리 카드가 안 보이고, signage 키면 보인다. 옛 자식 키는 더 이상 아무것도 열지 않는다
  assert.equal(C.areaAllowed(grp, ['signage']), null);
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['signage'], read_areas: [] }, ['signage']), 'write');
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['sign_lobby'], read_areas: [] }, ['signage']), null);
  assert.deepEqual(C.areaExpand(['signage']), ['signage']);
  assert.equal(C.AREA_TREE.signage, undefined);
  assert.equal(C.areaAllowed(only, 'dinner nametag'), 'write');   // 문자열(공백 구분)도 받는다
});

test('체류 캘린더(staycal)만 있으면 경영통계(stats_mgmt)는 못 연다', () => {
  const cal = { role: 'staff', areas: ['staycal'], read_areas: [] };
  assert.equal(C.areaAllowed(cal, ['staycal']), 'write');
  assert.equal(C.areaAllowed(cal, ['stats_mgmt']), null);
  // 부모 stats 를 가진 사람은 둘 다
  const st = { role: 'staff', areas: ['stats'], read_areas: [] };
  assert.equal(C.areaAllowed(st, ['stats_mgmt']), 'write');
  assert.equal(C.areaAllowed(st, ['staycal']), 'write');
});

test('SQL seed(최신 area_tree 재시드 = 195) 와 AREA_TREE 가 같다', () => {
  const sql = readFileSync(new URL('../ops/hub/sql/195_sales_proshop.sql', import.meta.url), 'utf8');
  const blk = sql.slice(sql.indexOf('insert into public.area_tree'), sql.indexOf('on conflict (child)'));
  const seed = {};
  for (const m of blk.matchAll(/\('([a-z_]+)','([a-z_]+)'\)/g)) seed[m[1]] = m[2];
  //  226: ganji_sheet → ganji (재시드가 아니라 한 줄 추가)
  const sql226 = readFileSync(new URL('../ops/hub/sql/226_lodge_ganji.sql', import.meta.url), 'utf8');
  const blk226 = sql226.slice(sql226.indexOf('insert into public.area_tree'), sql226.indexOf('on conflict (child)'));
  for (const m of blk226.matchAll(/\('([a-z_]+)','([a-z_]+)'\)/g)) seed[m[1]] = m[2];
  //  233: partner_malaysia → malaysia (한 줄 추가)
  const sql233 = readFileSync(new URL('../ops/hub/sql/233_partner_malaysia.sql', import.meta.url), 'utf8');
  const blk233 = sql233.slice(sql233.indexOf('insert into public.area_tree'), sql233.indexOf('on conflict (child)'));
  for (const m of blk233.matchAll(/\('([a-z_]+)','([a-z_]+)'\)/g)) seed[m[1]] = m[2];
  //  247: 상품마다 메뉴별 키 7개 · 신청제 행사 · 통합 정산
  const sql247 = readFileSync(new URL('../ops/hub/sql/247_area_split.sql', import.meta.url), 'utf8');
  const blk247 = sql247.slice(sql247.indexOf('insert into public.area_tree'), sql247.indexOf('on conflict (child)'));
  for (const m of blk247.matchAll(/\('([a-z_]+)','([a-z_]+)'\)/g)) seed[m[1]] = m[2];
  const mine = {};
  Object.keys(C.AREA_TREE).forEach(p => C.AREA_TREE[p].forEach(c => { mine[c] = p; }));
  assert.deepEqual(seed, mine);
  assert.equal(Object.keys(mine).length, 52);   // 226: ganji_sheet(간지호텔 예약표) · 233: partner_malaysia(말레이시아 상품)
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['ganji_sheet'], read_areas: [] }, ['shizu_sheet']), null);   // 간지 권한으로 시즈 예약표는 못 연다
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['shizu'], read_areas: [] }, ['ganji_sheet']), null);   // 195: sales_proshop(골프샵 매출)   // 159: partner_kumamoto·partner_trial(자회사 상품) · 192: sales_fnb·sales_front·sales_golf(부서별 매출) · 194: inv_proshop(골프샵 재고)
  // 골프샵은 골프 묶음과 별개(Min 2026-11-26): golf 권한으로는 골프샵 재고를 못 열고, proshop 권한으로는 코스·카트를 못 연다
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['golf'], read_areas: [] }, ['inv_proshop']), null);
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['proshop'], read_areas: [] }, ['inv_proshop']), 'write');
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['inv_proshop'], read_areas: [] }, ['course', 'cart', 'inv_golf']), null);
  assert.deepEqual(C.AREA_TREE.sales, ['sales_fnb', 'sales_front', 'sales_golf', 'sales_proshop']);
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['sales_proshop'], read_areas: [] }, ['sales_golf']), null);   // 골프샵 매출 ≠ 골프 매출
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['proshop'], read_areas: [] }, ['sales_proshop']), null);   // 골프샵 재고 권한으로는 매출을 못 본다
  // 부서별 매출: 그 부서 매출만 · 부모 sales → 세 부서 · 부서 화면 권한(golf·pos)만으로는 못 본다
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['sales_golf'], read_areas: [] }, ['sales_golf']), 'write');
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['sales_golf'], read_areas: [] }, ['sales_fnb']), null);
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['golf', 'pos'], read_areas: [] }, ['sales_golf']), null);
  assert.equal(C.areaAllowed({ role: 'manager', areas: [], read_areas: ['sales'] }, ['sales_front']), 'read');
  assert.deepEqual(C.AREA_TREE.partner, ['partner_kumamoto', 'partner_trial']);
  assert.deepEqual(C.AREA_TREE.malaysia, ['partner_malaysia']);
  //  233: 구마모토 담당자는 말레이시아를, 말레이시아 담당자는 구마모토를 보지 못한다(부모가 다르다)
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['partner'], read_areas: [] }, ['partner_malaysia']), null);
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['partner_malaysia'], read_areas: [] }, ['partner_kumamoto', 'partner_trial']), null);
  assert.equal(C.areaAllowed({ role: 'staff', areas: ['partner_malaysia'], read_areas: [] }, ['partner_malaysia']), 'write');
  // 자회사 계정: 상품 하나만 → 그 카드만 · 부모 partner → 둘 다 · 다른 그룹 카드는 못 연다
  const ku = { role: 'staff', areas: ['partner_kumamoto'], read_areas: [] };
  assert.equal(C.areaAllowed(ku, ['partner_kumamoto']), 'write');
  assert.equal(C.areaAllowed(ku, ['partner_trial']), null);
  assert.equal(C.areaAllowed(ku, ['staychart']), null);
  assert.equal(C.areaAllowed({ role: 'staff', areas: [], read_areas: ['partner'] }, ['partner_trial']), 'read');
});

test('메뉴별로 나눈 권한(SQL 247): 한 메뉴만 받으면 그 메뉴만 · 상품·묶음 권한은 전부 · DB 가 보는 상품 키까지 올라간다', () => {
  const st = (areas, read_areas = []) => ({ role: 'staff', areas, read_areas });
  const my = ['partner_malaysia_import', 'partner_malaysia_ops', 'partner_malaysia_chart'];
  for (const k of my) for (const o of my) assert.equal(C.areaAllowed(st([k]), [o]), k === o ? 'write' : null, k + '→' + o);
  //  지금 계정에 저장된 모양(묶음 · 상품)은 전과 같이 모두 열린다
  for (const own of [['malaysia', 'partner_malaysia'], ['partner_malaysia'], ['malaysia']]) for (const o of my) assert.equal(C.areaAllowed(st(own), [o]), 'write', own + '→' + o);
  assert.equal(C.areaAllowed(st([], ['malaysia']), ['partner_malaysia_chart']), 'read');
  for (const o of ['partner_kumamoto_ops', 'partner_kumamoto_chart', 'partner_trial_ops', 'partner_trial_chart']) { assert.equal(C.areaAllowed(st(['partner']), [o]), 'write'); assert.equal(C.areaAllowed(st(['malaysia']), [o]), null); }
  assert.equal(C.areaAllowed(st(['partner_kumamoto']), ['partner_trial_ops', 'partner_trial_chart']), null);
  //  DB 정책이 보는 상품·묶음 키까지 — 형제 메뉴로는 번지지 않는다
  assert.deepEqual(C.areaExpand(['partner_malaysia_ops']).sort(), ['malaysia', 'partner_malaysia', 'partner_malaysia_ops']);
  assert.equal(C.areaAllowed(st(['frontdesk']), ['outings']), null); assert.equal(C.areaAllowed(st(['front']), ['outings']), 'write');
  assert.equal(C.areaAllowed(st(['settle_merit']), ['settle_joint']), null); assert.equal(C.areaAllowed(st(['settle']), ['settle_joint']), 'write');
  assert.equal(C.areaAllowed(st(['step1']), ['roster_gap']), null); assert.equal(C.areaAllowed(st(['roster_gap']), ['step1']), null);   // 명단 미입력 팀만 받은 사람이 데이터 등록을 열지 못한다
});

test('화면과 홈 카드가 같은 권한 키를 쓴다(나눈 메뉴)', () => {
  const rd = f => readFileSync(new URL('../ops/' + f, import.meta.url), 'utf8'), home = rd('index.html');
  const card = h => (home.match(new RegExp('href="hub/' + h.replace(/[?.]/g, '\\$&') + '" data-area="([^"]+)"')) || [])[1];
  for (const [f, k] of [['roster_gap.html', 'roster_gap'], ['outings.html', 'outings'], ['settle_joint.html', 'settle_joint'], ['settle_merit.html', 'settle_merit'], ['malaysia_import.html', 'partner_malaysia_import']]) {
    assert.equal(card(f), k); assert.ok(rd('hub/' + f).includes('\n<body data-so-area="' + k + '">'), f);
  }
  assert.equal(card('partner_ops.html'), 'partner_kumamoto_ops partner_trial_ops'); assert.equal(card('partner_ops.html?brand=malaysia'), 'partner_malaysia_ops');
  for (const b of ['kumamoto', 'trial', 'malaysia']) assert.equal(card('staychart.html?brand=' + b), 'partner_' + b + '_chart');
});

test('메뉴 이름은 한 곳(MENU 표)에서만 온다 — 홈 카드 = 권한 관리 = 화면 위 이름', () => {
  const rd = f => readFileSync(new URL('../ops/' + f, import.meta.url), 'utf8'), js = rd('assets/saizen-ops.js'), home = rd('index.html'), adm = rd('hub/admin.html');
  const blk = js.slice(js.indexOf('var MENU = {'), js.indexOf('};', js.indexOf('var MENU = {'))), menu = {};
  for (const m of blk.matchAll(/(\w+):'(ix_\w+)'/g)) menu[m[1]] = m[2];
  assert.ok(Object.keys(menu).length > 50);
  for (const [k, ix] of Object.entries(menu)) { assert.equal((js.match(new RegExp('(?<!\\w)' + ix + '\\s*:', 'g')) || []).length, 3, ix + ' 3개 국어'); assert.ok(!new RegExp("(?<!\\w)a_" + k + ":'").test(adm) || k === 'sales', '권한 관리에 따로 적은 이름: ' + k); }
  const used = new Set(Object.values(menu));
  for (const m of home.matchAll(/<a class="card[^"]*" href="hub\/(?!signage)[^"]*".*?<h4[^>]*>|<a class="card[^"]*" href="hub\/(?!signage)[^"]*"[\s\S]*?data-i18n="(ix_\w+)"[^>]*><\/h4>/g)) if (m[1]) assert.ok(used.has(m[1]), '홈 카드 ' + m[1]);
  for (const f of ['room.html', 'cart.html', 'settle_merit.html', 'partner_ops.html', 'staychart.html']) assert.match(rd('hub/' + f), /<span class="step"[^>]* data-page-name><\/span>/, f);
});
