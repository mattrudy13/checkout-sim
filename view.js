/*
 * Runs the page: the one-store view, the shared header (clock, speed, pause) and the controls.
 * The rules live in sim.js, the drawing in store-view.js and compare mode in compare.js.
 */
(function () {
  'use strict';

  var Sim = window.CheckoutSim;
  var C = Sim.CONFIG;
  var fmt = window.CheckoutStoreView.fmt;
  var GAME_RATE = (C.close - C.open) / C.dayRealSeconds;   // store seconds per real second at 1x
  var el = function (id) { return document.getElementById(id); };

  // ---------- settings (remembered on this device) ----------
  function load(key, fallback) {
    try {
      var v = localStorage.getItem('checkout.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem('checkout.' + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  var sim = Sim.create({
    seed: (Date.now() % 2147483647) || 1,
    registers: load('registers', 4),
    express: load('express', true),
    self: load('self', true),
    lineStyle: load('lineStyle', 'own'),
    busyness: load('busyness', 1)
  });
  var speed = load('speed', 1);
  var paused = false;

  var store = window.CheckoutStoreView.create(el('floor'), el('store'), newDayToast);
  store.setSim(sim);

  // Compare mode shares the header and the Shoppers setting; everything else is its own.
  var compare = window.CheckoutCompare.create({ load: load, save: save });
  var comparing = false;   // set by showMode, below

  // ---------- scoreboard ----------
  var chartEl = el('chart');
  var bars = C.arrivals.slice(0, -1).map(function () {
    var b = document.createElement('span');
    chartEl.appendChild(b);
    return b;
  });

  function clockParts(t) {
    var mins = Math.floor(t / 60), h = Math.floor(mins / 60) % 24, m = mins % 60;
    var ap = h >= 12 ? 'PM' : 'AM', h12 = h % 12 || 12;
    return { time: h12 + ':' + (m < 10 ? '0' : '') + m, ap: ap, h: h };
  }
  function period(t, h) {
    if (t >= C.close) return 'Closing up';
    if (h < 11) return 'Morning';
    if (h < 14) return 'Lunch';
    if (h < 16) return 'Afternoon';
    if (h < 19) return 'After-work rush';
    return 'Evening';
  }

  function updateBoard() {
    var shown = comparing ? compare.clockSim() : sim, c = clockParts(shown.t);
    el('clock').innerHTML = c.time + ' <span>' + c.ap + '</span>';
    el('sub').textContent = (comparing ? 'Same shoppers in both stores · ' : '') + 'Day ' + shown.day + ' · ' + period(shown.t, c.h);
    if (comparing) { compare.updateBoard(); return; }
    var st = sim.stats;
    var avg = fmt(Sim.avgWaitLastHour(sim));
    var mood = Math.round(st.moodN ? st.moodSum / st.moodN : 100) + '%';
    var cost = Sim.costPerHour(sim);
    el('sAvg').textContent = avg; el('bAvg').textContent = avg;
    el('sWorst').textContent = fmt(st.worst);
    el('sCost').textContent = '$' + cost + '/hr'; el('bCost').textContent = '$' + cost + '/h';
    el('sMood').textContent = mood; el('bMood').textContent = mood;
    el('sWalk').textContent = st.walkouts;
    el('sIn').textContent = sim.shoppers.length;
    var top = 300;
    st.hourly.forEach(function (x) { if (x.n) top = Math.max(top, x.sum / x.n); });
    var nowH = Math.floor((sim.t - C.open) / 3600);
    bars.forEach(function (b, i) {
      var x = st.hourly[i], v = x && x.n ? x.sum / x.n : 0;
      b.style.height = Math.max(2, v / top * 60) + 'px';
      b.className = i === nowH ? 'now' : '';
    });
  }

  var toastEl = el('toast'), toastTimer = 0;
  function newDayToast(e) {
    var d = e.last;
    toastEl.textContent = 'Day ' + e.day + ' · yesterday: ' + d.served.toLocaleString() + ' served, avg wait ' +
      fmt(d.avgWait) + ', ' + d.walkouts + ' walkouts';
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 5000);
  }

  // ---------- controls ----------
  function syncControls() {
    var s = sim.settings;
    document.querySelectorAll('[data-line]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.line === s.lineStyle);
      b.setAttribute('aria-pressed', b.dataset.line === s.lineStyle);
    });
    document.querySelectorAll('[data-busy]').forEach(function (b) {
      var on = Number(b.dataset.busy) === s.busyness;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
    document.querySelectorAll('[data-speed]').forEach(function (b) {
      var on = Number(b.dataset.speed) === speed;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
    el('speedCycle').textContent = speed + '×';
    el('regCount').textContent = s.registers;
    el('regMinus').disabled = s.registers <= 1;
    el('regPlus').disabled = s.registers >= C.maxRegisters;
    el('express').checked = s.express;
    el('self').checked = s.self;
    el('pause').textContent = paused ? 'Play' : 'Pause';
    document.querySelectorAll('.pause-icon').forEach(function (b) {
      b.setAttribute('aria-label', paused ? 'Play' : 'Pause');
      b.innerHTML = paused
        ? '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor"/></svg>';
    });
  }

  function setting(key, value) {
    Sim.set(sim, key, value);
    if (key === 'busyness') compare.setBusyness(value);
    save(key, value);
    syncControls();
  }
  function setSpeed(v) { speed = v; save('speed', v); syncControls(); }
  function togglePause() { paused = !paused; syncControls(); }

  document.querySelectorAll('[data-line]').forEach(function (b) {
    b.addEventListener('click', function () { setting('lineStyle', b.dataset.line); });
  });
  document.querySelectorAll('[data-busy]').forEach(function (b) {
    b.addEventListener('click', function () { setting('busyness', Number(b.dataset.busy)); });
  });
  document.querySelectorAll('[data-speed]').forEach(function (b) {
    b.addEventListener('click', function () { setSpeed(Number(b.dataset.speed)); });
  });
  el('speedCycle').addEventListener('click', function () { setSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1); });
  el('regMinus').addEventListener('click', function () { setting('registers', Math.max(1, sim.settings.registers - 1)); });
  el('regPlus').addEventListener('click', function () { setting('registers', Math.min(C.maxRegisters, sim.settings.registers + 1)); });
  el('express').addEventListener('change', function (e) { setting('express', e.target.checked); });
  el('self').addEventListener('change', function (e) { setting('self', e.target.checked); });
  el('pause').addEventListener('click', togglePause);
  document.querySelectorAll('.pause-icon').forEach(function (b) { b.addEventListener('click', togglePause); });

  // Phone pull-up sheets: a button with data-sheet="id" opens that panel.
  var scrim = el('scrim'), openPanel = null, opener = null;
  function closeSheet() {
    if (!openPanel) return;
    openPanel.classList.remove('open');
    opener.setAttribute('aria-expanded', false);
    scrim.hidden = true;
    opener.focus();
    openPanel = null;
  }
  document.querySelectorAll('[data-sheet]').forEach(function (b) {
    b.addEventListener('click', function () {
      openPanel = el(b.dataset.sheet); opener = b;
      openPanel.classList.add('open');
      b.setAttribute('aria-expanded', true);
      scrim.hidden = false;
      openPanel.querySelector('.close').focus();
    });
  });
  document.querySelectorAll('.close').forEach(function (b) { b.addEventListener('click', closeSheet); });
  scrim.addEventListener('click', closeSheet);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSheet();
    var tag = (e.target.tagName || '').toLowerCase();
    if (e.code === 'Space' && tag !== 'button' && tag !== 'input' && tag !== 'summary') { e.preventDefault(); togglePause(); }
  });

  // ---------- one store or two ----------
  // The mode lives in the address (#compare), so the phone's back button leaves compare mode.
  function showMode() {
    var on = comparing = location.hash === '#compare';
    closeSheet();
    document.body.classList.toggle('comparing', on);
    el('main').hidden = on;
    el('oneBar').hidden = on;
    el('compare').hidden = !on;
    if (on) compare.start(sim.settings);
    updateBoard();
  }
  document.querySelectorAll('.cmp-open').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = 'compare'; });
  });
  document.querySelectorAll('.cmp-exit').forEach(function (b) {
    b.addEventListener('click', function () { history.pushState(null, '', location.pathname + location.search); showMode(); });
  });
  window.addEventListener('hashchange', showMode);
  window.addEventListener('popstate', showMode);

  // ---------- main loop ----------
  // Only the mode on screen runs; the other one waits where it was.
  var last = performance.now(), boardAt = 0;
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (comparing) {
      if (!paused) compare.step(dt * GAME_RATE * speed, dt, speed);
      compare.draw();
    } else {
      if (!paused) {
        Sim.step(sim, dt * GAME_RATE * speed);
        store.update(dt, speed);
      }
      store.draw();
    }
    if (now - boardAt > 250) { updateBoard(); boardAt = now; }
    requestAnimationFrame(frame);
  }

  syncControls();
  showMode();
  requestAnimationFrame(frame);

  // For poking at it from the console.
  window.checkout = { sim: sim, sprites: store.sprites, compare: compare };
})();
