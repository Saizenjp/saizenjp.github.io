// 팀 지정된 팀의 방을 한 층으로 — 방 등급·정원·수기/확정 배정을 바꾸지 않고 자리만 맞바꾼다.
import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const SZCore = createRequire(import.meta.url)('../ops/assets/saizen-core.js');
const RM = []; [11, 10, 7, 4].forEach(f => { ['D', 'D', 'T', 'T'].forEach((t, i) => RM.push({ id: f + t + (i % 2 + 1), floor: f, t })); });
const U = (key, seq, grp, room, ci, co, o = {}) => ({ key, seq, grp, room, ci: '2027-05-' + ci, co: '2027-05-' + co, floors: [11, 10, 7, 4], ...o });
const run = (units, o = {}) => SZCore.gatherTeamFloors({ rooms: RM, units, typeOf: r => r.t, closed: () => false, ...o });
const at = (units, r) => { const m = {}; units.forEach(u => { m[u.key] = r.moves[u.key] || u.room; }); return m; };
const fl = id => RM.find(x => x.id === id).floor;
function legal(units, r) {   // 겹치는 기간에 한 방 두 팀 없음 · 등급 유지 · 고정된 방은 그대로
  const a = at(units, r);
  units.forEach((u, i) => {
    assert.equal(RM.find(x => x.id === a[u.key]).t, RM.find(x => x.id === u.room).t);
    if (u.fixed) assert.equal(a[u.key], u.room);
    units.slice(i + 1).forEach(v => { if (a[u.key] === a[v.key]) assert.ok(u.co <= v.ci || v.co <= u.ci, u.key + ' ' + v.key); });
  });
  return a;
}
test('빈 방이 있으면 한 층으로 모은다', () => {
  const u = [U('a', 1, 'G', '11D1', '05', '12'), U('b', 2, 'G', '10D1', '05', '12')];
  const a = legal(u, run(u)); assert.equal(fl(a.a), fl(a.b));
});
test('자리가 차 있으면 묶음이 아닌 팀을 통째로 다른 층으로 옮긴다 — 그 팀도 한 층을 지킨다', () => {
  const u = [U('a', 1, 'G', '11D1', '05', '12'), U('x1', 3, null, '11D2', '05', '12'), U('b', 2, 'G', '10D1', '05', '12'), U('y', 4, null, '10D2', '05', '12'),
    U('z1', 5, null, '7D1', '05', '12'), U('z2', 5, null, '7D2', '05', '12')];
  const a = legal(u, run(u)); assert.equal(fl(a.a), fl(a.b)); assert.equal(fl(a.z1), fl(a.z2));
});
test('모두 차서 옮길 곳이 없으면 그대로 둔다', () => {
  const u = []; RM.filter(r => r.t === 'D').forEach((r, i) => u.push(U('u' + i, i + 1, (i === 0 || i === 7) ? 'G' : null, r.id, '05', '12', { fixed: i !== 0 && i !== 7 })));
  assert.deepEqual(run(u).moves, {});
});
test('수기·확정 배정이 있으면 그 층으로 모으고, 그 방은 움직이지 않는다', () => {
  const u = [U('a', 1, 'G', '4D1', '05', '12', { fixed: true }), U('b', 2, 'G', '11D1', '05', '12'), U('c', 3, 'G', '10T1', '05', '12')];
  const a = legal(u, run(u)); assert.deepEqual([fl(a.a), fl(a.b), fl(a.c)], [4, 4, 4]);
});
test('일정이 하루 어긋난 묶음도 모은다 · 앞뒤로 이어 쓰는 방과 겹치지 않는다', () => {
  const u = [U('a', 1, 'G', '11D1', '05', '12'), U('b', 2, 'G', '10D1', '06', '13'), U('n', 9, null, '11D2', '12', '19'), U('m', 8, null, '11D1', '12', '19')];
  const a = legal(u, run(u)); assert.equal(fl(a.a), fl(a.b));
});
test('닫힌 방에는 넣지 않는다 · 다른 묶음은 밀어내지 않는다', () => {
  const u = [U('a', 1, 'G', '11D1', '05', '12'), U('b', 2, 'G', '10D1', '05', '12'), U('h1', 3, 'H', '11D2', '05', '12'), U('h2', 4, 'H', '11T1', '05', '12')];
  const r = run(u, { closed: id => id === '10D2' }); const a = legal(u, r);
  assert.equal(fl(a.a), fl(a.b)); assert.equal(fl(a.h1), fl(a.h2)); assert.ok(!Object.values(a).includes('10D2'));
});
test('같은 묶음이라도 날짜가 떨어진 방문은 억지로 모으지 않는다', () => {
  const u = [U('a', 1, 'G', '11D1', '01', '04'), U('b', 2, 'G', '10D1', '20', '23')];
  assert.deepEqual(run(u).moves, {});
});
test('묶음이 없거나 이미 한 층이면 아무것도 바꾸지 않는다', () => {
  const u = [U('a', 1, 'G', '7D1', '05', '12'), U('b', 2, 'G', '7T1', '05', '12'), U('c', 3, null, '4D1', '05', '12')];
  assert.deepEqual(run(u).moves, {});
});
test('무작위 200판 — 규칙을 어기지 않고, 층 수가 늘어나는 묶음이 없다', () => {
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 200; k++) {
    const u = [], used = {}; let s = 0;
    for (let i = 0; i < 26; i++) {
      const c = 1 + rnd(12), l = 3 + rnd(5), ci = String(c).padStart(2, '0'), co = String(c + l).padStart(2, '0'), r = RM[rnd(RM.length)];
      if ((used[r.id] || []).some(x => x[0] < co && ci < x[1])) continue; (used[r.id] = used[r.id] || []).push([ci, co]);
      s++; u.push(U('k' + i, s, rnd(3) ? null : 'G' + rnd(4), r.id, ci, co, { fixed: rnd(5) === 0 }));
    }
    const res = run(u), a = legal(u, res);
    ['G0', 'G1', 'G2', 'G3'].forEach(g => { const m = u.filter(x => x.grp === g); const n = f => new Set(m.map(f)).size; assert.ok(n(x => fl(a[x.key])) <= n(x => fl(x.room))); });
  }
});
