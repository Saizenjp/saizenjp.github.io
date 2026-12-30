// 예약 현황(booking_status.html) — 구분 규칙 · 집계(다른 방법으로 한 번 더 센 값과 대조) · 직원 공용 권한 · PDF 묶기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../ops/assets/saizen-core.js');
const B = (product_name, dep_date, arr_date, pax, origin = '인천', airline = 'TW') => ({ product_name, dep_date, arr_date, pax, origin, airline });
test('예약 한 건의 구분: 숙소 · 호텔/별장 · 출발지 · 박수', () => {
  const k = (...a) => { const r = C.bookingRow(B(...a)); return [r.fac, r.place, r.port, r.nk, r.nights].join('|'); };
  assert.equal(k('호텔 숙박 야마나미CC 3박 4일', '2027-03-04', '2027-03-07', 4), '야마나미리조트|호텔|ICN|n3|3');
  assert.equal(k('[7박 8일] 야마나미CC 골프 투어 관내별장 숙박', '2026-11-04', '2026-11-11', 4, '김해', 'ZE'), '야마나미리조트|호텔|PUS|n7|7');
  assert.equal(k('돔스테이 야마나미CC 4박 5일', '2027-03-07', '2027-03-11', 2), '야마나미리조트|돔하우스|ICN|n4|4');
  assert.equal(k('소보 테라스 야마나미CC 3박 4일', '2027-03-04', '2027-03-07', 4), '야마나미리조트|소보5동|ICN|n3|3');
  assert.equal(k('히노키 스테이 야마나미CC 3박 4일', '2027-03-04', '2027-03-07', 4), '야마나미리조트|소보별장|ICN|n3|3');
  assert.equal(k('아소 프레스티지 야마나미CC 3박 4일', '2027-03-04', '2027-03-07', 8), '야마나미리조트|아소별장|ICN|n3|3');
  assert.equal(k('쿠쥬 프라이빗 타운 야마나미CC 14박 15일', '2027-03-04', '2027-03-18', 2), '쿠주힐즈|쿠주힐즈|ICN|n8|14');
  assert.equal(k('시즈노야도 현지예약', '2027-03-06', '2027-03-07', 2, null, null), '시즈노야도 료칸|시즈노야도|LOCAL|n2|1');
  assert.equal(k('간지호텔 18색 골프 투어 5박 6일', '2027-03-04', '2027-03-09', 4, null, null), '간지호텔|간지호텔|NONE|n6|5');
  assert.equal(k('간지호텔 18색 골프 투어 5박 6일', '2027-03-04', '2027-03-09', 4, '', 'ZE'), '간지호텔|간지호텔|PUS|n6|5');
  assert.equal(k('호텔 숙박 야마나미CC 3박 4일', '2027-03-04', '2027-03-07', 4, '청주', 'RF'), '야마나미리조트|호텔|CJJ|n3|3');
  assert.equal(k('호텔 숙박 야마나미CC 3박 4일', '2027-03-04', '2027-03-07', 4, '구마모토', 'KE'), '야마나미리조트|호텔|ICN|n3|3');   // 도착지가 잘못 적힌 것
});
test('집계: 날마다 원자료를 처음부터 훑어 센 값과 같다(일·월·년, 숙소·출발지로 거를 때도)', () => {
  let s = 7; const rnd = n => (s = (s * 1103515245 + 12345) % 2147483648) % n, iso = d => new Date(d).toISOString().slice(0, 10), D0 = Date.UTC(2026, 10, 20), DAY = 86400000;
  const P = ['호텔 숙박 야마나미CC', '돔스테이 야마나미CC', '간지호텔 18색', '시즈노야도 료칸 골프', '쿠쥬 프라이빗 타운 야마나미CC'], O = ['인천', '김해', '청주', ''];
  const rows = Array.from({ length: 400 }, () => { const d = D0 + rnd(90) * DAY; return C.bookingRow(B(P[rnd(5)], iso(d), iso(d + (1 + rnd(14)) * DAY), 1 + rnd(12), O[rnd(4)], '')); });
  for (const f of [{}, { facs: ['간지호텔', '쿠주힐즈'] }, { ports: ['PUS'] }, { facs: ['야마나미리조트'], ports: ['ICN', 'NONE'] }])
    for (const [unit, from, to, cut] of [['day', '2026-12-01', '2026-12-31', 10], ['month', '2026-01-01', '2026-12-31', 7], ['year', '2026-01-01', '2027-12-31', 4]]) {
      const R = C.bookingStats(rows, { unit, from, to, ...f }), use = rows.filter(r => (!f.facs || f.facs.includes(r.fac)) && (!f.ports || f.ports.includes(r.port))), sum = (l, g) => l.reduce((n, x) => n + g(x), 0);
      assert.equal(R.buckets.length, unit === 'day' ? 31 : unit === 'month' ? 12 : 2);
      for (const b of [...R.buckets, R.tot]) {
        const days = []; for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) if (iso(t).startsWith(b.key)) days.push(iso(t));
        const inn = use.filter(r => days.includes(r.dep)), out = use.filter(r => days.includes(r.arr)), stay = (l) => sum(days, d => sum(l.filter(r => r.dep <= d && d < r.arr), r => r.pax));
        assert.deepEqual([b.inT, b.inP, b.outT, b.outP, b.stay], [inn.length, sum(inn, r => r.pax), out.length, sum(out, r => r.pax), stay(use)], unit + b.key);
        for (const g of ['fac', 'place', 'port', 'nk']) {
          for (const [k, c] of Object.entries(b.d[g])) assert.deepEqual([c.t, c.p, c.s], [inn.filter(r => r[g] === k).length, sum(inn.filter(r => r[g] === k), r => r.pax), stay(use.filter(r => r[g] === k))], g + k);
          assert.equal(sum(Object.values(b.d[g]), c => c.s), b.stay);   // 나눈 칸을 더하면 전체
        }
      }
    }
});
test('예약 현황은 야마나미 직원이면 누구나, 별도 상품 계정·권한 없는 계정은 아니다', () => {
  const st = (areas, read_areas = [], role = 'staff') => ({ role, areas, read_areas });
  for (const a of [st(['kds']), st(['board']), st([], ['occupancy']), st([], [], 'manager'), st([], [], 'admin'), st(['partner_trial', 'course'])]) assert.equal(C.areaAllowed(a, ['house']), 'write');
  for (const a of [st([]), st(['partner']), st(['partner_kumamoto_ops']), st(['malaysia', 'partner_malaysia']), null]) assert.equal(C.areaAllowed(a, ['house']), null);
  assert.equal(C.areaAllowed(st(['kds']), ['occupancy']), null);   // 다른 화면은 그대로
  const rd = f => readFileSync(new URL('../ops/' + f, import.meta.url), 'utf8');
  assert.match(rd('index.html'), /href="hub\/booking_status\.html" data-area="house"/); assert.match(rd('hub/booking_status.html'), /\n<body data-so-area="house">/);
  assert.doesNotMatch(rd('hub/booking_status.html'), /rep_name|sales_amount|passengers/);   // 누구나 보는 화면 — 이름·금액은 읽지 않는다
});
test('PDF: 쪽 수 · 각 객체의 위치표가 실제 위치와 같다', () => {
  const u = C.pdfFromJpegs([{ bytes: new Uint8Array([255, 216, 1, 2]), w: 1588, h: 2246 }, { bytes: new Uint8Array([255, 216, 3]), w: 1588, h: 2246 }]), s = Buffer.from(u).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4') && s.endsWith('%%EOF\n')); assert.match(s, /\/Count 2 /);
  const x = +s.match(/startxref\n(\d+)/)[1]; assert.equal(s.slice(x, x + 4), 'xref');
  s.slice(x).match(/\d{10} 00000 n/g).forEach((l, i) => assert.ok(s.startsWith((i + 1) + ' 0 obj', +l.slice(0, 10)), 'obj ' + (i + 1)));
});
