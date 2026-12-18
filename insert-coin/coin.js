/* Shared coin-slot behaviour for the insert-coin design options.
 * Needs: #plate (drop zone), #slot (fly target), #credit, #start, #hint, #live, .coin buttons.
 * Optional: #door (gets .armed while dragging, .paid once credited), .sound toggle, #fade.
 * Sound is synthesised in the browser (WebAudio): no files, no requests.
 * window.COIN_THEME may set { clink:[...], start:[...] } frequencies to retune per design. */
(function () {
  var ARCADE = 'https://boardybell.com/arcade/';
  var $ = function (id) { return document.getElementById(id); };
  var door = $('door') || document.body, plate = $('plate'), slot = $('slot'), creditEl = $('credit'), start = $('start');
  var hint = $('hint'), live = $('live'), fade = $('fade'), soundBtn = document.querySelector('.sound');
  var T = window.COIN_THEME || {};
  var scene = window.CoinScene, flightDuration = 520;
  var credits = 0, leaving = false, soundOn = true, ac = null, vip = false, roll = null;
  var flights = 0, pendingCredits = 0, artCopies = 0;
  var ALL = [].slice.call(document.querySelectorAll('.coin')); // original order: the middle one is ALL[1]
  var motion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  var fallbackAnimations = new Set();

  function reduceMotion() { return motion && motion.matches; }
  function availableCoin() { return ALL.find(function (coin) { return !coin.classList.contains('spent'); }); }

  function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {} } return ac; }
  function tone(freq, t0, dur, type, vol) {
    var a = audio(); if (!a || !soundOn) return;
    var o = a.createOscillator(), g = a.createGain(), t = a.currentTime + t0;
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol || 0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function clink() { tone(2400, 0, 0.06, 'triangle', 0.12); tone(1800, 0.05, 0.08, 'triangle', 0.08); tone(140, 0.16, 0.12, 'sine', 0.25); }
  function credit() { (T.credit || [988, 1319]).forEach(function (f, i) { tone(f, 0.22 + i * 0.08, i ? 0.22 : 0.08, T.wave); }); }
  function jingle() { (T.start || [523, 659, 784, 1047]).forEach(function (f, i) { tone(f, i * 0.09, 0.14, T.wave); }); }
  function setSound(on) { soundOn = on; if (soundBtn) { soundBtn.setAttribute('aria-pressed', String(on)); soundBtn.textContent = on ? 'Sound on' : 'Sound off'; } }
  try { soundOn = localStorage.getItem('bbc.arcade.mute') !== '1'; } catch (_) {}
  setSound(soundOn);
  if (soundBtn) soundBtn.addEventListener('click', function () { setSound(!soundOn); try { localStorage.setItem('bbc.arcade.mute', soundOn ? '0' : '1'); } catch (_) {} });
  if (soundBtn) soundBtn.hidden = false;

  function retrigger(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function addCredit(coin, hadFocus) {
    if (coin) { coin.classList.add('spent'); coin.hidden = true; }
    if (credits === 0 && coin && ALL.length === 3 && coin === ALL[1] && T.jackpot) { jackpot(); return; }
    clink(); credit(); retrigger(plate, 'clunk');
    credits++;
    if (roll !== null) { clearInterval(roll); roll = null; }
    if (!scene || !scene.credit(credits, vip, false, Boolean(coin))) {
      creditEl.textContent = String(credits).padStart(creditEl.dataset.pad || 1, '0');
      retrigger(creditEl, 'bump');
    }
    door.classList.add('paid'); start.classList.add('ready'); start.disabled = false;
    if (hint) hint.textContent = credits === 1 ? (hint.dataset.one || 'Credit accepted. Press start.') : credits + ' credits. Press start.';
    if (live) live.textContent = 'Credit ' + credits + '. Press start.';
    var next = availableCoin();
    function advanceFocus() {
      if (document.activeElement === coin || document.activeElement === document.body) (next || start).focus();
    }
    if (next && hadFocus) advanceFocus();
    if (!next) setTimeout(advanceFocus, 300);
  }
  // Easter egg: the middle coin first pays out. Coins pour from the return flap, credits roll to 99,
  // and Start becomes VIP start, which opens the arcade with its VIP lounge unlocked.
  function jackpot() {
    vip = true; credits = 99; clink();
    [523, 659, 784, 1047, 1319, 1568, 2093].forEach(function (f, i) { tone(f, 0.15 + i * 0.07, 0.16, 'square', 0.07); });
    for (var k = 0; k < 26; k++) tone(2600 + Math.random() * 900, 0.7 + k * 0.045, 0.03, 'triangle', 0.05);
    document.body.classList.add('jackpot'); door.classList.add('paid');
    var h1 = document.querySelector('h1'); if (h1) h1.textContent = 'Jackpot';
    if (hint) hint.textContent = 'VIP access granted'; if (live) live.textContent = 'Jackpot. 99 credits. VIP access granted. Press VIP start.';
    if (!scene || !scene.credit(credits, vip, true, true)) {
      if (reduceMotion()) {
        creditEl.textContent = String(credits);
      } else {
        var n = 0;
        roll = setInterval(function () {
          n = Math.min(99, n + 3);
          creditEl.textContent = String(n).padStart(2, '0');
          if (n >= 99) { clearInterval(roll); roll = null; retrigger(creditEl, 'bump'); }
        }, 40);
        spill();
      }
    }
    start.textContent = 'VIP start'; start.classList.add('ready', 'vip'); start.disabled = false;
    setTimeout(function () { start.focus(); }, 600);
  }
  function animateFallback(el, frames, options, done) {
    var animation = el.animate(frames, options);
    fallbackAnimations.add(animation);
    animation.onfinish = function () { fallbackAnimations.delete(animation); done(); };
  }
  function isolateArtwork(container) {
    var suffix = '-coin-copy-' + ++artCopies;
    container.querySelectorAll('svg [id]').forEach(function (node) { node.id += suffix; });
    container.querySelectorAll('svg *').forEach(function (node) {
      Array.from(node.attributes).forEach(function (attribute) {
        if (attribute.localName === 'href' && attribute.value.startsWith('#')) attribute.value += suffix;
        else if (attribute.value.includes('url(#')) attribute.value = attribute.value.replace(/url\(#([^)]+)\)/g, 'url(#$1' + suffix + ')');
      });
    });
  }
  function spill() {
    var flap = document.querySelector('.mech .ret'); if (!flap || !document.body.animate) return;
    var f = flap.getBoundingClientRect(), H = window.innerHeight, src = (ALL[0].querySelector('svg') || {}).outerHTML || '';
    for (var i = 0; i < 34; i++) (function (i) {
      setTimeout(function () {
        if (reduceMotion()) return;
        var c = document.createElement('div'); c.className = 'spill'; c.innerHTML = src;
        isolateArtwork(c);
        var size = 34 + Math.random() * 22; c.style.width = c.style.height = size + 'px';
        c.style.left = (f.left + f.width / 2 - size / 2) + 'px'; c.style.top = (f.top + f.height / 2 - size / 2) + 'px';
        document.body.appendChild(c);
        var vx = (Math.random() - .5) * 520, up = 160 + Math.random() * 260, fall = H - f.top + 80, spin = (Math.random() - .5) * 1080;
        animateFallback(c, [
          { transform: 'translate(0,0) rotate(0deg) rotateY(0deg)' },
          { transform: 'translate(' + vx * .45 + 'px,' + -up + 'px) rotate(' + spin * .4 + 'deg) rotateY(300deg)', offset: .35 },
          { transform: 'translate(' + vx + 'px,' + fall + 'px) rotate(' + spin + 'deg) rotateY(900deg)' }
        ], { duration: 1500 + Math.random() * 700, easing: 'cubic-bezier(.3,.1,.6,1)', fill: 'forwards' }, function () { c.remove(); });
      }, i * 45);
    })(i);
  }
  function overPlate(rect) {
    var p = plate.getBoundingClientRect();
    var x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    return x > p.left - 30 && x < p.right + 30 && y > p.top - 30 && y < p.bottom + 30;
  }
  function dragRect(e, drag) {
    return { left: e.clientX - drag.ox, top: e.clientY - drag.oy, width: drag.w, height: drag.h };
  }
  function ghostCoin(coin, rect) {
    var ghost = coin.cloneNode(true);
    isolateArtwork(ghost);
    ghost.classList.remove('spent', 'returning');
    ghost.classList.add('dragging');
    ghost.tabIndex = -1;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = rect.width + 'px'; ghost.style.height = rect.height + 'px';
    ghost.style.left = rect.left + 'px'; ghost.style.top = rect.top + 'px';
    document.body.appendChild(ghost);
    return ghost;
  }
  function finishFlight(coin, hadFocus) {
    flights--;
    addCredit(coin, hadFocus);
    if (flights) return;
    // Extra key credits wait for coins already on their way to the slot.
    while (pendingCredits) { pendingCredits--; addCredit(null); }
  }
  function interruptReturn(coin) {
    if (!coin.classList.contains('returning')) return;
    if (scene) scene.interruptReturn(coin);
    coin.classList.remove('returning');
  }
  function flyIn(coin, fromRect) {
    var hadFocus = document.activeElement === coin;
    interruptReturn(coin);
    if (reduceMotion()) { addCredit(coin, hadFocus); return; }
    var r = fromRect || coin.getBoundingClientRect();
    if (scene && scene.fly(coin, r)) {
      coin.classList.add('spent');
      flights++;
      setTimeout(function () { finishFlight(coin, hadFocus); }, flightDuration);
      return;
    }
    if (!coin.animate) { addCredit(coin, hadFocus); return; }
    var s = slot.getBoundingClientRect(), ghost = ghostCoin(coin, r);
    coin.classList.add('spent');
    flights++;
    var dx = s.left + s.width / 2 - (r.left + r.width / 2), dy = s.top + s.height / 2 - (r.top + r.height / 2);
    var turn = slot.offsetWidth > slot.offsetHeight ? 'rotateX' : 'rotateY'; // horizontal slots flip the coin the other way
    animateFallback(ghost, [
      { transform: 'translate(0,0) ' + turn + '(0deg) scale(1)' },
      { transform: 'translate(' + dx + 'px,' + (dy - 40) + 'px) ' + turn + '(80deg) scale(.95)', offset: 0.7 },
      { transform: 'translate(' + dx + 'px,' + (dy + 10) + 'px) ' + turn + '(90deg) scale(.85)', opacity: 0 }
    ], { duration: flightDuration, easing: 'cubic-bezier(.4,0,.2,1)' }, function () { ghost.remove(); finishFlight(coin, hadFocus); });
  }
  document.querySelectorAll('.coin').forEach(function (coin) {
    var d = null;
    coin.addEventListener('pointerdown', function (e) {
      if (d || coin.classList.contains('spent')) return;
      interruptReturn(coin); audio();
      var r = coin.getBoundingClientRect();
      d = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, w: r.width, h: r.height, moved: false, ghost: null };
      coin.setPointerCapture(e.pointerId); e.preventDefault();
    });
    coin.addEventListener('pointermove', function (e) {
      if (!d || e.pointerId !== d.id) return;
      if (!d.moved && coin.classList.contains('spent')) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      var rect = dragRect(e, d);
      if (!d.moved) {
        d.moved = true; d.ghost = ghostCoin(coin, rect);
        coin.classList.add('spent'); door.classList.add('armed');
      } else {
        d.ghost.style.left = rect.left + 'px'; d.ghost.style.top = rect.top + 'px';
      }
      var hot = overPlate(rect);
      door.classList.toggle('hot', hot);
      if (scene) scene.drag(coin, rect, hot, d.ghost);
    });
    function end(e) {
      if (!d || e.pointerId !== d.id) return;
      var k = d; d = null; door.classList.remove('armed', 'hot');
      if (!k.moved) { if (e.type === 'pointerup' && !coin.classList.contains('spent')) flyIn(coin); return; }
      var g = dragRect(e, k); k.ghost.remove();
      var dropped = e.type === 'pointerup';
      var accepted = dropped && overPlate(g);
      var rejected = dropped && !accepted;
      if (rejected) coin.classList.add('returning');
      function restore() { coin.classList.remove('returning'); }
      var returning = scene && scene.release(coin, rejected, g, rejected ? coin.getBoundingClientRect() : null, restore);
      if (accepted) { flyIn(coin, g); return; }
      coin.classList.remove('spent');
      if (!returning) restore();
    }
    coin.addEventListener('pointerup', end); coin.addEventListener('pointercancel', end);
    coin.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && !coin.classList.contains('spent')) { e.preventDefault(); flyIn(coin); } });
    coin.addEventListener('click', function (e) { if (e.detail === 0 && !coin.classList.contains('spent')) flyIn(coin); });
  });
  function go() {
    if (!credits || leaving) return; leaving = true; jingle();
    if (vip && hint) hint.dataset.go = 'Right this way.';
    if (hint) hint.textContent = hint.dataset.go || 'Player 1. Good luck.'; if (live) live.textContent = 'Starting.';
    if (fade) fade.classList.add('on');
    setTimeout(function () { location.href = ARCADE + (vip ? '?vip=1' : ''); }, reduceMotion() ? 150 : 700);
  }
  start.addEventListener('click', go);
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.key === '5') {
      var c = availableCoin();
      if (c) flyIn(c);
      else if (flights) pendingCredits++;
      else addCredit(null);
    }
    else if (e.key === '1') go();
  });
  if (motion && motion.addEventListener) motion.addEventListener('change', function () {
    if (!reduceMotion()) return;
    fallbackAnimations.forEach(function (animation) { animation.finish(); });
    if (roll === null) return;
    clearInterval(roll); roll = null;
    creditEl.textContent = String(credits).padStart(creditEl.dataset.pad || 1, '0');
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
})();
