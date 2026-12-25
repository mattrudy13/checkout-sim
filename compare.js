/*
 * Compare mode: two stores with the same shoppers and different setups, running side by side.
 * Changing either setup starts both over at 8 AM on day 1 with the same shoppers, so every
 * comparison covers the same stretch of the same day.
 */
(function () {
  'use strict';

  var Sim = window.CheckoutSim;
  var C = Sim.CONFIG;
  var fmt = window.CheckoutStoreView.fmt;
  var SIDES = ['a', 'b'];
  var ROWS = {
    avg: { label: 'Avg wait · last hour', show: fmt, gap: fmt },
    worst: { label: 'Worst wait today', show: fmt, gap: fmt },
    cost: { label: 'Staff cost', show: function (v) { return '$' + v + '/hr'; }, gap: function (v) { return '$' + v; } },
    mood: { label: 'Mood today', show: function (v) { return Math.round(v) + '%'; }, gap: function (v) { return Math.round(v) + ' pts'; } },
    walkouts: { label: 'Walkouts today', show: String, gap: String }
  };

  function el(id) { return document.getElementById(id); }

  // saved: { load, save } for settings remembered on this device.
  function create(saved) {
    var pair = null, setups = null, busyness = saved.load('busyness', 1);
    var seed = (Date.now() % 2147483647) || 1;   // kept for the whole visit: see the note at the top
    var sides = {}, cells = {};

    SIDES.forEach(function (k) {
      sides[k] = { root: document.querySelector('.cmp-side[data-side=' + k + ']'), view: null, dayReport: null };
    });
    Object.keys(ROWS).forEach(function (key) {
      var tr = el('cmpRows').insertRow();
      var th = document.createElement('th');
      th.scope = 'row';
      th.textContent = ROWS[key].label;
      tr.appendChild(th);
      cells[key] = [tr.insertCell(), tr.insertCell(), tr.insertCell()];
    });

    // Entering compare mode. The first time, A is the store you were just watching and B is the
    // same store with the other kind of line; after that, both setups are remembered.
    function start(current) {
      if (pair) return;
      var a = { lineStyle: current.lineStyle, registers: current.registers, express: current.express, self: current.self };
      var b = Object.assign({}, a, { lineStyle: a.lineStyle === 'own' ? 'shared' : 'own' });
      setups = saved.load('compare', null) || { a: a, b: b };
      SIDES.forEach(function (k) {
        var floor = sides[k].root.querySelector('.cmp-floor');
        sides[k].view = window.CheckoutStoreView.create(floor, floor.querySelector('canvas'), function (e) { newDay(k, e); });
      });
      restart();
    }

    function restart() {
      pair = Sim.createPair({ seed: seed, busyness: busyness, a: setups.a, b: setups.b });
      SIDES.forEach(function (k) { sides[k].view.setSim(pair[k]); });
      syncSetups();
      updateBoard();
    }

    function change(k, key, value) {
      if (setups[k][key] === value) return;
      setups[k][key] = value;
      saved.save('compare', setups);
      restart();
      toast('Both stores restarted at 8 AM', 2500);
    }

    function setBusyness(value) {
      busyness = value;
      if (pair) Sim.setPairBusyness(pair, value);
    }

    // ---------- setup controls ----------
    function describe(s) {
      return [s.lineStyle === 'own' ? 'Own lines' : 'Shared line', s.registers + (s.registers === 1 ? ' register' : ' registers')]
        .concat(s.express ? 'Express' : [], s.self ? 'Self' : []).join(' · ');
    }
    function syncSetups() {
      SIDES.forEach(function (k) {
        var root = sides[k].root, s = setups[k];
        root.querySelectorAll('[data-set]').forEach(function (b) {
          var on = s[b.dataset.set] === b.dataset.value;
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', on);
        });
        root.querySelectorAll('[data-toggle]').forEach(function (b) { b.setAttribute('aria-pressed', s[b.dataset.toggle]); });
        root.querySelector('[data-regs]').textContent = s.registers;
        root.querySelector('[data-step="-1"]').disabled = s.registers <= 1;
        root.querySelector('[data-step="1"]').disabled = s.registers >= C.maxRegisters;
        root.querySelector('[data-says]').textContent = describe(s);
      });
    }
    SIDES.forEach(function (k) {
      var root = sides[k].root;
      root.querySelectorAll('[data-set]').forEach(function (b) {
        b.addEventListener('click', function () { change(k, b.dataset.set, b.dataset.value); });
      });
      root.querySelectorAll('[data-toggle]').forEach(function (b) {
        b.addEventListener('click', function () { change(k, b.dataset.toggle, !setups[k][b.dataset.toggle]); });
      });
      root.querySelectorAll('[data-step]').forEach(function (b) {
        b.addEventListener('click', function () {
          change(k, 'registers', Math.max(1, Math.min(C.maxRegisters, setups[k].registers + Number(b.dataset.step))));
        });
      });
    });

    // ---------- score ----------
    function updateBoard() {
      var score = Sim.score(pair);
      score.rows.forEach(function (r) {
        var how = ROWS[r.key], c = cells[r.key], won = r.better === 'a' || r.better === 'b';
        c[0].textContent = how.show(r.a);
        c[1].textContent = how.show(r.b);
        c[2].textContent = won ? r.better.toUpperCase() + ' by ' + how.gap(r.gap) : r.better === 'even' ? 'About even' : 'Too early';
        c[0].className = r.better === 'a' ? 'is-a' : '';
        c[1].className = r.better === 'b' ? 'is-b' : '';
        c[2].className = won ? 'is-' + r.better : '';
        var quick = el('cmpBar').querySelector('[data-key=' + r.key + ']');
        if (quick) {
          quick.innerHTML = SIDES.map(function (k) {
            return '<span class="' + (r.better === k ? 'is-' + k : '') + '"><small class="is-' + k + '">' + k.toUpperCase() + '</small>' +
              how.show(r[k]).replace('/hr', '/h') + '</span>';
          }).join('');
        }
      });
      el('takeaway').textContent = score.takeaway;
      drawChart();
    }

    function drawChart() {
      var hours = C.arrivals.length - 1, top = 300;   // at least 5 minutes tall, so calm days look calm
      var means = SIDES.map(function (k) {
        return pair[k].stats.hourly.slice(0, hours).map(function (h) {
          var v = h.n ? h.sum / h.n : null;
          if (v) top = Math.max(top, v);
          return v;
        });
      });
      means.forEach(function (m, i) {
        var points = [];
        m.forEach(function (v, h) {
          if (v !== null) points.push((h / (hours - 1) * 340).toFixed(1) + ',' + (89 - v / top * 85).toFixed(1));
        });
        el('cmpChart').querySelector('.line-' + SIDES[i]).setAttribute('points', points.join(' '));
      });
    }

    // ---------- messages ----------
    var toastTimer = 0;
    function toast(message, ms) {
      el('cmpToast').textContent = message;
      el('cmpToast').hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { el('cmpToast').hidden = true; }, ms);
    }
    // Both stores report the end of the day in the same step; show one message for the two.
    function newDay(k, e) {
      sides[k].dayReport = e.last;
      if (!sides.a.dayReport || !sides.b.dayReport) return;
      toast('Day ' + e.day + ' · yesterday: ' + SIDES.map(function (s) {
        var d = sides[s].dayReport;
        sides[s].dayReport = null;
        return s.toUpperCase() + ' avg wait ' + fmt(d.avgWait) + ', ' + d.walkouts + ' walkouts';
      }).join(' · '), 6000);
    }

    return {
      start: start,
      setBusyness: setBusyness,
      updateBoard: updateBoard,
      clockSim: function () { return pair.a; },
      step: function (storeSeconds, realSeconds, speed) {
        Sim.stepPair(pair, storeSeconds);
        SIDES.forEach(function (k) { sides[k].view.update(realSeconds, speed); });
      },
      draw: function () { SIDES.forEach(function (k) { sides[k].view.draw(); }); },
      pair: function () { return pair; }
    };
  }

  window.CheckoutCompare = { create: create };
})();
