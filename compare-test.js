// Checks compare mode's rules: two stores, same shoppers, different setups, and a fair score.
// Run with:  node compare-test.js
var Sim = require('./sim.js');
var failures = 0;

function check(name, fn) {
  var problem;
  try { problem = fn(); } catch (e) { problem = e.message; }
  console.log((problem ? 'FAIL  ' : 'pass  ') + name + (problem ? ': ' + problem : ''));
  if (problem) failures++;
}

// Very different stores: B is short-staffed, so it closes up much later than A every night.
var ROOMY = { registers: 5, express: true, self: true, lineStyle: 'own' };
var TIGHT = { registers: 1, express: false, self: false, lineStyle: 'shared' };

// Runs a pair until the given day starts, noting every shopper each store saw.
function run(pair, untilDay, each) {
  var seen = { a: {}, b: {} }, guard = 0;
  while (pair.a.day < untilDay && guard++ < 200000) {
    Sim.stepPair(pair, 1.4);              // what the page asks for each frame at 1x, 60 fps
    ['a', 'b'].forEach(function (k) {
      pair[k].shoppers.forEach(function (p) {
        if (!seen[k][p.id]) seen[k][p.id] = [p.items, p.enterT, p.shopEnd, p.patience, p.likesSelf, p.noise].join();
      });
    });
    if (each) each(pair);
    pair.a.events.length = pair.b.events.length = 0;
  }
  return seen;
}

check('each store gets its own setup', function () {
  var pair = Sim.createPair({ seed: 5, a: ROOMY, b: TIGHT });
  if (pair.a.settings.registers !== 5 || pair.b.settings.registers !== 1) return 'registers not kept';
  if (pair.b.settings.express || pair.b.settings.self) return 'B should have no express or self';
  if (pair.b.settings.lineStyle !== 'shared') return 'B should have one shared line';
});

check('both stores get the same shoppers at the same moments, three days running', function () {
  var seen = run(Sim.createPair({ seed: 5, a: ROOMY, b: TIGHT }), 4);
  var ids = Object.keys(seen.a);
  if (ids.length < 3000) return 'only ' + ids.length + ' shoppers';
  if (ids.length !== Object.keys(seen.b).length) return ids.length + ' vs ' + Object.keys(seen.b).length + ' shoppers';
  var diff = ids.filter(function (id) { return seen.a[id] !== seen.b[id]; });
  if (diff.length) return diff.length + ' shoppers differ, first #' + diff[0];
});

check('the two clocks never drift apart', function () {
  var drift = 0;
  run(Sim.createPair({ seed: 8, a: ROOMY, b: TIGHT }), 3, function (p) {
    if (p.a.t !== p.b.t || p.a.day !== p.b.day) drift++;
  });
  if (drift) return drift + ' steps out of sync';
});

check('changing how busy it is mid-day changes both stores alike', function () {
  var pair = Sim.createPair({ seed: 9, a: ROOMY, b: TIGHT }), flipped = false;
  var seen = run(pair, 2, function (p) {
    if (!flipped && p.a.t > 12 * 3600) { flipped = true; Sim.setPairBusyness(p, 1.4); }
  });
  if (pair.a.settings.busyness !== 1.4 || pair.b.settings.busyness !== 1.4) return 'busyness not set on both';
  var diff = Object.keys(seen.a).filter(function (id) { return seen.a[id] !== seen.b[id]; });
  if (diff.length) return diff.length + ' shoppers differ';
});

check('the same setup in both stores gives the same day', function () {
  var pair = Sim.createPair({ seed: 3, a: ROOMY, b: ROOMY }), days = [];
  run(pair, 2, function (p) {
    p.a.events.concat(p.b.events).forEach(function (e) { if (e.type === 'newDay') days.push(JSON.stringify(e.last)); });
  });
  if (days.length !== 2) return days.length + ' day reports, wanted 2';
  if (days[0] !== days[1]) return days.join(' vs ');
});

check('a single store still starts its own next day', function () {
  var sim = Sim.create({ seed: 2 }), guard = 0;
  while (sim.day < 2 && guard++ < 40000) { Sim.step(sim, 5); sim.events.length = 0; }
  if (sim.day !== 2) return 'stuck on day ' + sim.day;
});

// ---- The score table ----
// Builds a pair with hand-set numbers, so each scoring rule is checked on its own.
function scored(a, b) {
  var pair = Sim.createPair({ seed: 1, a: a.setup || ROOMY, b: b.setup || ROOMY });
  [[pair.a, a], [pair.b, b]].forEach(function (x) {
    var sim = x[0], want = x[1], n = want.n === undefined ? 50 : want.n;
    sim.t = 17 * 3600;
    for (var i = 0; i < n; i++) sim.stats.waits.push({ t: sim.t - 60, w: want.avg || 0 });
    sim.stats.worst = want.worst || 0;
    sim.stats.walkouts = want.walkouts || 0;
    sim.stats.moodN = n;
    sim.stats.moodSum = n * (want.mood === undefined ? 100 : want.mood);
  });
  return pair;
}
function row(pair, key) {
  return Sim.score(pair).rows.filter(function (r) { return r.key === key; })[0];
}
function expectRow(pair, key, better, gap) {
  var r = row(pair, key);
  if (!r) return 'no ' + key + ' row';
  if (r.better !== better) return key + ': better is ' + r.better + ', wanted ' + better;
  if (gap !== undefined && Math.abs(r.gap - gap) > 0.001) return key + ': gap ' + r.gap + ', wanted ' + gap;
}

check('the lower wait, cost and walkouts win, and the higher mood', function () {
  var p = scored({ avg: 60, worst: 600, walkouts: 9, mood: 95 },
    { avg: 120, worst: 300, walkouts: 2, mood: 70, setup: TIGHT });
  return expectRow(p, 'avg', 'a', 60) || expectRow(p, 'worst', 'b', 300) || expectRow(p, 'walkouts', 'b', 7) ||
    expectRow(p, 'mood', 'a', 25) || expectRow(p, 'cost', 'b', 112);
});

check('small gaps count as about even', function () {
  var p = scored({ avg: 60, worst: 300, mood: 90 }, { avg: 64, worst: 310, mood: 91 });
  return expectRow(p, 'avg', 'even') || expectRow(p, 'worst', 'even') || expectRow(p, 'mood', 'even') ||
    expectRow(p, 'cost', 'even') || expectRow(p, 'walkouts', 'even');
});

check('waits and mood have no winner until both stores have served 20 people', function () {
  var p = scored({ avg: 10, worst: 20, n: 25 }, { avg: 200, worst: 400, mood: 50, n: 19 });
  return expectRow(p, 'avg', 'early') || expectRow(p, 'worst', 'early') || expectRow(p, 'mood', 'early');
});

function expectSays(pair, want) {
  var got = Sim.score(pair).takeaway;
  if (got !== want) return '"' + got + '", wanted "' + want + '"';
}

check('takeaway: cheaper and faster', function () {
  return expectSays(scored({ worst: 580 }, { worst: 365, setup: { registers: 4 } }),
    'B is $16/hr cheaper and its worst wait is 3½ min shorter');
});
check('takeaway: cheaper but slower', function () {
  return expectSays(scored({ worst: 420, setup: { registers: 4 } }, { worst: 300 }),
    'A is $16/hr cheaper, but its worst wait is 2 min longer');
});
check('takeaway: cheaper, waits about the same', function () {
  return expectSays(scored({ worst: 300, setup: { registers: 4 } }, { worst: 305 }),
    'A is $16/hr cheaper with about the same worst wait');
});
check('takeaway: same cost', function () {
  return expectSays(scored({ worst: 300 }, { worst: 240, setup: { registers: 5, lineStyle: 'shared' } }),
    'Same staff cost, and B\'s worst wait is 1 min shorter');
});
check('takeaway: many more walkouts matter more than the worst wait', function () {
  return expectSays(scored({ worst: 600, walkouts: 3 }, { worst: 500, walkouts: 40, setup: { registers: 4 } }),
    'B is $16/hr cheaper, but 37 more people walked out');
});
check('takeaway: identical setups and early mornings say so', function () {
  return expectSays(scored({ worst: 300 }, { worst: 300 }), 'Both stores have the same setup') ||
    expectSays(scored({ n: 3 }, { n: 3, setup: TIGHT }), 'Too early to call: lines build toward lunch');
});

console.log(failures ? failures + ' failed' : 'all passed');
process.exitCode = failures ? 1 : 0;
