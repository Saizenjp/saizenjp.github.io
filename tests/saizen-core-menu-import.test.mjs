// 메뉴 엑셀 일괄 등록(Min 2026-12-06 「몇천 개 상품을 모두 수기 등록하는 방식은 싫다」) — 판정은 순수 함수 SZCore.menuImportPlan
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');
const O = { venues: [{ key: 'front', prefix: 'FT' }, { key: 'restaurant', prefix: 'FR' }, { key: 'proshop', prefix: 'GS' }, { key: 'etc', prefix: 'ET' }],
  cats: ['라운딩', '식음', '숙박', '골프샵', '기타'], stations: ['kitchen', 'bar', 'none'], hasTax: true,
  venueAlias: { 'レストラン': 'restaurant', '골프샵': 'proshop' }, catAlias: { '料飲': '식음' } };
const ITEMS = [{ id: 1, code: 'FR1', name_ja: 'ビール', name_ko: '맥주', venue: 'restaurant', category: '식음', station: 'bar', unit_price: 800, tax_rate: 10, tax_class: 'taxable', sort_order: 1, active: true },
  { id: 2, code: 'GS3', name_ja: 'ボール', name_ko: '공', venue: 'proshop', category: '골프샵', station: 'none', unit_price: 500, tax_rate: 10, tax_class: 'taxable', sort_order: 0, active: true }];
const H = ['코드', '일본어명', '한국어명', '장소', '구분', '단가', '세율', '활성'];

test('menuImportPlan — 코드가 같은 줄은 바뀐 칸만 변경, 같으면 same, 빈 칸은 그대로', () => {
  const p = C.menuImportPlan(ITEMS, [['안내문 한 줄'], H, ['fr1', 'ビール', '', '', '', '900', '', ''], ['GS3', 'ボール', '공', 'proshop', '골프샵', 500, 10, 1]], O);
  assert.equal(p.errors.length, 0);
  assert.equal(p.same, 1);
  assert.equal(p.update.length, 1);
  assert.deepEqual(p.update[0].patch, { unit_price: 900 });
  assert.equal(p.update[0].id, 1);
  assert.deepEqual(p.update[0].diff.unit_price, { from: 800, to: 900 });
});

test('menuImportPlan — 새 줄: 코드가 비면 장소 prefix 로 이어서 채번, 기본값(구분·station·세율)', () => {
  const p = C.menuImportPlan(ITEMS, [H, ['', 'グローブ', '장갑', '골프샵', '골프샵', '2,500', '', ''], ['', 'ティー', '티', 'proshop', '', '３００', '8', 'N'], ['', 'カレー', '', 'レストラン', '料飲', 1200, '', '']], O);
  assert.equal(p.errors.length, 0);
  assert.deepEqual(p.add.map(r => r.code), ['GS4', 'GS5', 'FR2']);
  assert.equal(p.add[0].unit_price, 2500);
  assert.equal(p.add[0].station, 'none');
  assert.deepEqual([p.add[1].unit_price, p.add[1].tax_rate, p.add[1].tax_class, p.add[1].active, p.add[1].category], [300, 8, 'taxable', false, '기타']);
  assert.deepEqual([p.add[2].venue, p.add[2].category, p.add[2].station], ['restaurant', '식음', 'kitchen']);
});

test('menuImportPlan — 오류: 일본어명 없음 · 파일 안 코드 중복 · 숫자 아님 · 모르는 장소·구분·세율', () => {
  const p = C.menuImportPlan(ITEMS, [H, ['', '', '이름없음', '', '', 100, '', ''], ['X1', 'a', '', '', '', 1, '', ''], ['x1', 'b', '', '', '', 1, '', ''],
    ['', 'c', '', '', '', '천원', '', ''], ['', 'd', '', '달나라', '', 1, '', ''], ['', 'e', '', '', '모름', 1, '', ''], ['', 'f', '', '', '', 1, '7', '']], O);
  assert.deepEqual(p.errors.map(e => e.code), ['needJa', 'dupCode', 'badNum', 'badVenue', 'badCat', 'badTax']);
  assert.deepEqual(p.errors.map(e => e.line), [2, 4, 5, 6, 7, 8]);
});

test('menuImportPlan — 머리글에 일본어명 열이 없으면 headerRow -1', () => {
  assert.equal(C.menuImportPlan(ITEMS, [['a', 'b'], [1, 2]], O).headerRow, -1);
});

test('menuImportPlan — 세율 열이 없는 DB(hasTax=false)는 세율을 내지 않는다', () => {
  const p = C.menuImportPlan([], [H, ['', 'x', '', '', '', 100, 8, '']], Object.assign({}, O, { hasTax: false }));
  assert.equal('tax_rate' in p.add[0], false);
});

test('menuImportPlan — 바코드 열: 새 줄·변경에 싣고, 파일 안 겹침·다른 품목의 바코드는 오류(SQL 206 유일 인덱스)', () => {
  const items = ITEMS.concat([{ id: 3, code: 'GS4', name_ja: 'ティー', venue: 'proshop', category: '골프샵', station: 'none', unit_price: 300, tax_rate: 10, tax_class: 'taxable', sort_order: 0, active: true, barcode: '4900000000024' }]);
  const HB = ['코드', '일본어명', '장소', '단가', '바코드'];
  const p = C.menuImportPlan(items, [HB,
    ['GS3', 'ボール', 'proshop', 500, 4900000000017],          // 기존 줄에 바코드 붙임(숫자 셀)
    ['', 'グローブ', 'proshop', 1800, '4900000000031'],        // 새 줄 + 바코드
    ['GS4', 'ティー', 'proshop', 300, ''],                      // 빈 칸 = 그대로(바코드 지우지 않는다)
    ['', 'キャップ', 'proshop', 2500, '4900000000031'],        // 파일 안 겹침
    ['', 'マーカー', 'proshop', 400, '4900000000024']], O);    // 다른 품목(GS4)의 바코드
  assert.deepEqual(p.update.map(u => [u.code, u.patch]), [['GS3', { barcode: '4900000000017' }]]);
  assert.deepEqual(p.add.map(a => [a.name_ja, a.barcode]), [['グローブ', '4900000000031']]);
  assert.equal(p.same, 1);
  assert.deepEqual(p.errors.map(e => [e.line, e.code]), [[5, 'dupBarcode'], [6, 'dupBarcode']]);
});

test('menuImportPlan — 코드가 빈 기존 품목은 (장소+일본어명)으로 찾아 변경·same 으로(내려받은 파일을 다시 올려도 복제되지 않는다 — 재검수 2026-12-08)', () => {
  const items = ITEMS.concat([{ id: 9, code: null, name_ja: '水', name_ko: '물', venue: 'etc', category: '기타', station: 'none', unit_price: 100, tax_rate: 10, tax_class: 'taxable', sort_order: 0, active: true, barcode: '4900000000048' },
    { id: 10, code: '', name_ja: 'お茶', venue: 'etc', category: '기타', station: 'none', unit_price: 150, tax_rate: 10, tax_class: 'taxable', sort_order: 0, active: true },
    { id: 11, code: null, name_ja: 'お茶', venue: 'etc', category: '기타', station: 'none', unit_price: 150, tax_rate: 10, tax_class: 'taxable', sort_order: 0, active: true }]);
  const HB = ['코드', '일본어명', '장소', '단가', '바코드'];
  const p = C.menuImportPlan(items, [HB,
    ['', '水', 'etc', 120, '4900000000048'],     // 코드 없는 기존 품목 = 단가만 변경(바코드도 자기 것이라 오류 아님)
    ['', 'お茶', 'etc', 150, ''],                 // 코드 없는 같은 이름이 둘 = 어느 것인지 모른다 → 오류
    ['', '新しい品', 'etc', 300, '']], O);        // 정말 새 품목
  assert.deepEqual(p.update.map(u => [u.id, u.patch]), [[9, { unit_price: 120 }]]);
  assert.deepEqual(p.add.map(a => a.name_ja), ['新しい品']);
  assert.deepEqual(p.errors.map(e => [e.line, e.code]), [[3, 'dupNoCode']]);
});
