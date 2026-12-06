// 弥生会計 取込用 仕訳 CSV(Min 2026-12-01 「일본 관리 담당들은 야요이 카이케를 사용」)
//  정산 보고서 월보(settle_report RPC) → 仕訳日記帳 1행 분개(識別フラグ 2000 · 25열 A〜Y).
//  매출 = 売掛金 / 売上高(세율별 税区分 · 税込経理 · 소비세 = 보고서와 같은 값), 입금 = 現金·카드·기타 / 売掛金(対象外).
//  계정·세구분 문자열은 경리와 시험 가져오기로 맞춘다 — 설정으로 바꿀 수 있다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../ops/assets/saizen-core.js');

const REP1 = {
  range: { from: '2026-12-01', to: '2026-12-31' },
  days: [
    { d: '2026-12-01', gross: 11000, tax: 1000, pay: 5500, cash: 5500, card: 0 },
    { d: '2026-12-02', gross: 0, tax: 0, pay: 0, cash: 0, card: 0 },
    { d: '2026-12-03', gross: 2200, tax: 200, pay: 8200, cash: 1000, card: 7200 },
  ],
  by_rate: [{ cls: 'taxable', rate: 10, gross: 13200, tax: 1200 }],
};

test('yayoiJournal — 한 세율 달은 날마다 매출 1줄 + 입금 수단별 1줄', () => {
  const j = C.yayoiJournal(REP1);
  assert.equal(j.mode, 'daily');
  assert.equal(j.rows.length, 5);   // 매출 2(0원 날 제외) + 입금 3(12/1 현금 · 12/3 현금·카드)
  const s = j.rows[0];
  assert.equal(s.length, 25);
  assert.deepEqual(s.slice(0, 17), ['2000', '', '', '2026/12/01', '売掛金', '', '', '対象外', 11000, 0, '売上高', '', '', '課税売上込10%', 11000, 1000, '現場売上 10% 2026/12/01']);
  assert.deepEqual(s.slice(17), ['', '', '0', '', '', '0', '0', 'no']);
  const card = j.rows.find(r => r[4] === '未収入金');
  assert.deepEqual([card[3], card[8], card[10], card[13], card[15]], ['2026/12/03', 7200, '売掛金', '対象外', 0]);
  assert.deepEqual(j.check, { gross: 13200, tax: 1200, pay: 13700 });
  assert.deepEqual(j.warn, []);
});

test('yayoiJournal — 세율이 둘 이상이고 날짜별 나눔이 없으면 달 끝 날짜로 세율별 1줄(경고)', () => {
  const rep = Object.assign({}, REP1, { by_rate: [
    { cls: 'taxable', rate: 10, gross: 11000, tax: 1000 },
    { cls: 'taxable', rate: 8, gross: 2160, tax: 160 },
    { cls: 'exempt', rate: 0, gross: 40, tax: 0 },
  ] });
  const j = C.yayoiJournal(rep);
  assert.equal(j.mode, 'monthly');
  const sales = j.rows.filter(r => r[10] === '売上高');
  assert.deepEqual(sales.map(r => [r[3], r[13], r[14], r[15]]), [
    ['2026/12/31', '課税売上込10%', 11000, 1000],
    ['2026/12/31', '課税売上込軽減8%', 2160, 160],
    ['2026/12/31', '非課売上', 40, 0],
  ]);
  assert.equal(j.check.gross, 13200);
  assert.equal(j.warn.length, 1);
});

test('yayoiJournal — 날짜별 세율(d.by_rate)이 있으면 그것으로 날마다', () => {
  const rep = { range: REP1.range, by_rate: [], days: [
    { d: '2026-12-05', gross: 13160, tax: 1160, pay: 0, cash: 0, card: 0, by_rate: [
      { cls: 'taxable', rate: 10, gross: 11000, tax: 1000 }, { cls: 'taxable', rate: 8, gross: 2160, tax: 160 }] },
  ] };
  const j = C.yayoiJournal(rep);
  assert.equal(j.mode, 'daily');
  assert.deepEqual(j.rows.map(r => [r[3], r[13], r[14]]), [['2026/12/05', '課税売上込10%', 11000], ['2026/12/05', '課税売上込軽減8%', 2160]]);
});

test('yayoiJournal — 음수(취소 초과·환불)는 차대를 바꿔 양수로', () => {
  const rep = { range: REP1.range, by_rate: [{ cls: 'taxable', rate: 10, gross: -1100, tax: -100 }], days: [
    { d: '2026-12-09', gross: -1100, tax: -100, pay: -500, cash: -500, card: 0 }] };
  const j = C.yayoiJournal(rep);
  assert.deepEqual([j.rows[0][4], j.rows[0][7], j.rows[0][8], j.rows[0][9], j.rows[0][10], j.rows[0][13]], ['売上高', '課税売上込10%', 1100, 100, '売掛金', '対象外']);
  assert.deepEqual([j.rows[1][4], j.rows[1][10], j.rows[1][14]], ['売掛金', '現金', 500]);
  assert.deepEqual(j.check, { gross: -1100, tax: -100, pay: -500 });
});

test('yayoiJournal — 기타 입금(합계−현금−카드)과 설정 덮어쓰기', () => {
  const rep = { range: REP1.range, by_rate: [], days: [{ d: '2026-12-10', gross: 0, tax: 0, pay: 3000, cash: 1000, card: 0 }] };
  const j = C.yayoiJournal(rep, { cash: '小口現金', cashSub: 'フロント', other: '普通預金', memo: 'SZ' });
  assert.deepEqual(j.rows.map(r => [r[4], r[5], r[8], r[16]]), [['小口現金', 'フロント', 1000, 'SZ入金 現金 2026/12/10'], ['普通預金', '', 2000, 'SZ入金 その他 2026/12/10']]);
});

test('yayoiCsv — 필요할 때만 따옴표, CRLF, 머리글 없음', () => {
  const s = C.yayoiCsv([['2000', 'a,b', 'x"y', 5], ['2000', '', 'z', 0]]);
  assert.equal(s, '2000,"a,b","x""y",5\r\n2000,,z,0\r\n');
});

test('sjisEncode — 일본어·숫자를 Shift_JIS 바이트로, 못 바꾸는 글자는 ? 와 목록', () => {
  const a = C.sjisEncode('売上A1');
  assert.deepEqual(Array.from(a.bytes), [0x94, 0x84, 0x8F, 0xE3, 0x41, 0x31]);
  assert.deepEqual(a.bad, []);
  const b = C.sjisEncode('現金한');
  assert.equal(b.bytes[b.bytes.length - 1], 0x3F);
  assert.deepEqual(b.bad, ['한']);
});

test('sjisEncode — 입력기에 따라 달리 들어오는 물결표·빼기표도 같은 바이트로(〜 U+301C · − U+2212)', () => {
  const a = C.sjisEncode('〜−');
  assert.deepEqual(Array.from(a.bytes), [0x81, 0x60, 0x81, 0x7C]);
  assert.deepEqual(a.bad, []);
});
