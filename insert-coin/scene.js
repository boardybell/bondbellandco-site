(() => {
  const stage = document.getElementById('stage');
  const art = document.getElementById('art');
  const canvas = document.getElementById('scene');
  const meter = document.getElementById('meter');
  const creditLabel = document.getElementById('credit');
  const coins = [...document.querySelectorAll('.tray .coin')];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const TAU = Math.PI * 2;
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (current, target, dt, k) => current + (target - current) * (1 - Math.exp(-dt * k));

  let ctx;
  let display;
  try {
    ctx = canvas.getContext('2d');
    display = meter.getContext('2d');
  } catch (_) {
    // The cabinet art and the native credit readout are already in the page.
  }

  let active = Boolean(ctx && display);
  let frame = 0;
  let last = 0;
  let elapsed = 0;
  let dirty = true;
  let geometry;
  let ratio = 1;
  let meterWidth = 0;
  let meterHeight = 0;
  let effects;
  let pendingSpill = false;
  let meterDirty = true;
  let meterTime = 0;
  let nextIgnition = 0;
  let overflowLight = 0;
  let tintGuests = [];

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const credits = { current: 0, target: 0 };
  const power = { current: 0, target: 0 };
  const flare = { current: 0, target: 0, hold: 0 };
  const gold = { current: 0, target: 0, hold: 0 };
  const drags = new Map();
  let vip = false;

  const glow = {};
  const dust = Array.from({ length: 32 }, (_, i) => ({
    x: (i * .618034 + .09) % 1,
    y: (i * .453979 + .22) % 1,
    depth: .4 + (i * .381966 % 1),
    phase: i * 2.399963
  }));

  const patterns = [
    '1111110', '0110000', '1101101', '1111001', '0110011',
    '1011011', '1011111', '1110000', '1111111', '1111011'
  ];
  const digitLevels = [];
  const tubes = Array.from({ length: 10 }, () => ({ level: 0, ignition: null }));
  const tubeSize = { w: 39, h: 17 };
  const tubeTextures = {};
  const previousTints = new WeakMap();

  function makeGlow(rgb) {
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = 96;
    const layer = stamp.getContext('2d');
    const falloff = layer.createRadialGradient(48, 48, 0, 48, 48, 48);
    falloff.addColorStop(0, 'rgba(' + rgb + ',1)');
    falloff.addColorStop(.17, 'rgba(' + rgb + ',.72)');
    falloff.addColorStop(.46, 'rgba(' + rgb + ',.26)');
    falloff.addColorStop(1, 'rgba(' + rgb + ',0)');
    layer.fillStyle = falloff;
    layer.fillRect(0, 0, 96, 96);
    return stamp;
  }

  function stamp(to, color, x, y, rx, ry, strength) {
    if (strength < .004) return;
    to.globalAlpha = clamp(strength);
    to.drawImage(glow[color], x - rx, y - ry, rx * 2, ry * 2);
    to.globalAlpha = 1;
  }

  function resize(surface, context, w, h) {
    const wide = Math.max(1, Math.round(w * ratio));
    const high = Math.max(1, Math.round(h * ratio));
    if (surface.width !== wide) surface.width = wide;
    if (surface.height !== high) surface.height = high;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function measure() {
    dirty = false;
    ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const stageRect = stage.getBoundingClientRect();
    geometry = {
      w, h,
      scale: art.offsetWidth / 1942,
      origin: { x: art.offsetLeft, y: art.offsetTop },
      slot: {}, flap: {},
      floor: 0
    };
    tintGuests = coins.map(coin => {
      const rect = coin.getBoundingClientRect();
      return { coin, x: rect.left - stageRect.left + rect.width / 2, y: rect.top - stageRect.top + rect.height / 2 };
    });
    meterWidth = meter.clientWidth;
    meterHeight = meter.clientHeight;
    resize(canvas, ctx, w, h);
    resize(meter, display, meterWidth, meterHeight);
    meterDirty = true;
  }

  function placeCabinet(g) {
    const dx = pointer.x * Math.min(13, g.w * .024);
    const dy = pointer.y * 9;
    const tilt = pointer.x * .012;
    if (!motion.matches) {
      art.style.transform = 'translate3d(' + dx.toFixed(2) + 'px,' + dy.toFixed(2) + 'px,0) rotate(' + tilt.toFixed(5) + 'rad)';
    }
    const x = g.origin.x + dx;
    const y = g.origin.y + dy;
    const scale = g.scale;
    const sin = Math.sin(tilt);
    const cos = Math.cos(tilt);
    Object.assign(g.slot, { x, y, w: 38 * scale, h: 177 * scale, tilt });
    Object.assign(g.flap, {
      x: x + (-9 * cos - 150 * sin) * scale,
      y: y + (-9 * sin + 150 * cos) * scale,
      w: 176 * scale, h: 79 * scale
    });
    g.floor = Math.min(g.h * .94, g.flap.y + 211 * scale);
  }

  function roundBox(to, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    to.beginPath();
    to.moveTo(x + radius, y);
    to.arcTo(x + w, y, x + w, y + h, radius);
    to.arcTo(x + w, y + h, x, y + h, radius);
    to.arcTo(x, y + h, x, y, radius);
    to.arcTo(x, y, x + w, y, radius);
    to.closePath();
  }

  function drawRoom(g) {
    const { w, h, floor, slot, flap, scale } = g;
    const drift = elapsed * .39;
    const hum = .92 + Math.sin(drift * 3.5) * .08;
    const heat = flare.current;
    const jackpot = gold.current;
    const left = Math.max(12, Math.min(w * .075, 104)) - pointer.x * 6;
    const right = w - left - pointer.x * 7;

    ctx.globalCompositeOperation = 'lighter';
    stamp(ctx, 'pink', left, h * .44, w * .34, h * .65, (.16 + power.current * .12) * hum);
    stamp(ctx, 'cyan', right, h * .54, w * .28, h * .61, (.16 + power.current * .1) * hum);
    stamp(ctx, 'rose', left * 2.4, floor, w * .39, 56 + scale * 76, .20 + power.current * .10);
    stamp(ctx, 'blue', right, floor + 20, w * .26, 57 + scale * 87, .20 + power.current * .10);
    stamp(ctx, 'amber', slot.x, floor + 8, Math.min(w * .39, 230), 40 + scale * 76, .11 + heat * .34);
    stamp(ctx, 'amber', flap.x, flap.y, w * .58, h * .53, jackpot * .52);
    stamp(ctx, 'gold', flap.x, flap.y, w * .29, h * .31, jackpot * .73);
    stamp(ctx, 'gold', flap.x - 20, floor, w * .47, h * .17, jackpot * .45);

    for (const drag of drags.values()) {
      stamp(ctx, 'rose', drag.x, drag.y, 84 + drag.size, 75 + drag.size, drag.level * .37);
      stamp(ctx, drag.hotLevel > .4 ? 'gold' : 'blue', drag.x, drag.y, 52 + drag.size, 39 + drag.size, drag.level * .26);
      stamp(ctx, 'pink', mix(drag.x, slot.x, .11), Math.max(floor, drag.y + 24), 61 + drag.size, 20 + drag.size * .27, drag.level * .4);
      stamp(ctx, 'cyan', mix(drag.x, right, .1), floor + 16, 55 + drag.size, 13 + drag.size * .2, drag.level * .17);
    }

    const perspective = w * .5 + pointer.x * 26;
    const reflection = ctx.createLinearGradient(0, floor - 42, 0, h);
    reflection.addColorStop(0, 'rgba(255,75,155,0)');
    reflection.addColorStop(.29, 'rgba(250,70,151,.10)');
    reflection.addColorStop(.64, 'rgba(98,225,255,.11)');
    reflection.addColorStop(1, 'rgba(119,110,255,.02)');
    ctx.strokeStyle = reflection;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -11; i <= 11; i++) {
      ctx.moveTo(perspective + i * w * .014, floor - 42);
      ctx.lineTo(perspective + i * w * .083, h);
    }
    for (let i = 1; i <= 8; i++) {
      const y = mix(floor - 42, h, (i / 8) ** 1.8);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    const side = ctx.createLinearGradient(0, h * .07, 0, h * .96);
    side.addColorStop(0, 'rgba(255,55,160,0)');
    side.addColorStop(.32, 'rgba(255,61,164,.37)');
    side.addColorStop(.76, 'rgba(255,126,197,.66)');
    side.addColorStop(1, 'rgba(255,36,129,0)');
    ctx.strokeStyle = side;
    ctx.lineWidth = Math.max(1, w * .0016);
    ctx.beginPath();
    ctx.moveTo(left + w * .062, h * .06);
    ctx.bezierCurveTo(left + w * .059, h * .26, left - w * .015, h * .36, left - w * .017, h * .62);
    ctx.quadraticCurveTo(left - w * .023, h * .79, left - w * .047, h * .97);
    ctx.stroke();

    const rightEdge = ctx.createLinearGradient(0, h * .12, 0, h * .94);
    rightEdge.addColorStop(0, 'rgba(51,231,255,0)');
    rightEdge.addColorStop(.49, 'rgba(83,240,255,.41)');
    rightEdge.addColorStop(.78, 'rgba(46,190,255,.29)');
    rightEdge.addColorStop(1, 'rgba(18,170,255,0)');
    ctx.strokeStyle = rightEdge;
    ctx.beginPath();
    ctx.moveTo(right + w * .018, h * .09);
    ctx.bezierCurveTo(right - w * .034, h * .35, right + w * .012, h * .68, right - w * .038, h * .95);
    ctx.stroke();

    for (let i = 0; i < dust.length; i++) {
      const mote = dust[i];
      const x = mote.x * w + Math.sin(drift + mote.phase) * mote.depth * 19 - pointer.x * mote.depth * 10;
      const y = mote.y * h + Math.cos(drift * .77 + mote.phase) * 16 - pointer.y * mote.depth * 7;
      ctx.globalAlpha = (.11 + .13 * Math.sin(mote.phase + drift) ** 2 + jackpot * .23) * mote.depth;
      ctx.fillStyle = jackpot > .5 ? '#fbb869' : i % 3 ? '#83ceda' : '#f987c5';
      ctx.fillRect(x, y, mote.depth * 1.7, mote.depth * 1.7);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawThroat(g) {
    const { slot, flap, scale } = g;
    const heat = flare.current;
    const jackpot = gold.current;
    const hum = .91 + Math.sin(elapsed * 4) * .09;
    let armed = 0;
    let attention = 0;
    for (const drag of drags.values()) {
      armed = Math.max(armed, drag.level);
      attention = Math.max(attention, drag.level * drag.hotLevel);
    }
    const emission = clamp(.2 + heat * .68 + attention * .37 + power.current * .22);
    ctx.globalCompositeOperation = 'lighter';
    stamp(ctx, 'amber', slot.x, slot.y + slot.h * .31, (79 + heat * 84) * scale, (122 + heat * 64) * scale, emission * hum);
    stamp(ctx, 'rose', slot.x - 31 * scale, slot.y + slot.h * .03, 85 * scale, 126 * scale, (.11 + heat * .12) * hum);
    stamp(ctx, 'gold', slot.x, slot.y + slot.h * .46, (48 + heat * 50) * scale, (45 + heat * 45) * scale, emission * .85);
    stamp(ctx, 'amber', flap.x, flap.y, 95 * scale, 68 * scale, .19 + heat * .48 + jackpot * .24);
    ctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.translate(slot.x, slot.y);
    ctx.rotate(slot.tilt);
    const w = slot.w;
    const h = slot.h;
    const rail = ctx.createLinearGradient(-w * .65, -h * .18, w * .65, h * .24);
    rail.addColorStop(0, '#8c251c');
    rail.addColorStop(.22, '#de4d27');
    rail.addColorStop(.53, '#ffb45d');
    rail.addColorStop(.73, '#ffdda0');
    rail.addColorStop(1, '#fff2ae');
    roundBox(ctx, -w * .47, -h * .49, w * .94, h * .98, w * .48);
    ctx.fillStyle = '#17070b';
    ctx.fill();
    ctx.lineWidth = Math.max(1, 2.2 * scale);
    ctx.strokeStyle = rail;
    ctx.globalAlpha = .69 + heat * .25;
    ctx.stroke();
    ctx.globalAlpha = 1;

    const inside = ctx.createLinearGradient(-w * .34, 0, w * .34, 0);
    inside.addColorStop(0, '#ce341a');
    inside.addColorStop(.22, '#4b100d');
    inside.addColorStop(.43, '#0a0508');
    inside.addColorStop(.82, '#080507');
    inside.addColorStop(1, '#862612');
    roundBox(ctx, -w * .34, -h * .456, w * .68, h * .912, w * .28);
    ctx.fillStyle = inside;
    ctx.fill();
    ctx.clip();

    const tunnel = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    tunnel.addColorStop(0, 'rgba(255,74,30,.13)');
    tunnel.addColorStop(.24, 'rgba(33,0,11,0)');
    tunnel.addColorStop(.68, 'rgba(210,22,4,0)');
    tunnel.addColorStop(1, 'rgba(255,179,63,.85)');
    ctx.globalAlpha = .46 + heat * .54;
    ctx.fillStyle = tunnel;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    stamp(ctx, 'gold', 0, h * .47, w * .66, h * .24, .31 + heat * .69);
    ctx.restore();

    ctx.globalCompositeOperation = 'lighter';
    stamp(ctx, 'gold', slot.x, slot.y + slot.h * .48, (36 + heat * 75) * scale, (28 + heat * 39) * scale, emission * .89);
    if (heat > .04) {
      ctx.strokeStyle = 'rgba(255,232,169,' + heat * .55 + ')';
      ctx.lineWidth = Math.max(1, scale * 1.4);
      ctx.beginPath();
      ctx.moveTo(slot.x - (11 + 58 * heat) * scale, slot.y + slot.h * .48);
      ctx.lineTo(slot.x + (10 + 57 * heat) * scale, slot.y + slot.h * .48);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';

    if (armed > .015) {
      const reach = (31 - 6 * attention) * scale;
      const prong = (7 + 4 * attention) * scale;
      const y = slot.y - slot.h * .08;
      ctx.globalAlpha = armed * (.57 + attention * .43);
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.5, 2.3 * scale);
      ctx.strokeStyle = '#fff0cd';
      ctx.beginPath();
      for (const side of [-1, 1]) {
        const x = slot.x + side * reach;
        ctx.moveTo(x + side * prong, y - prong);
        ctx.lineTo(x, y);
        ctx.lineTo(x + side * prong, y + prong);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  function segment(to, x1, y1, x2, y2, width) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const nx = dx / len * width * .5;
    const ny = dy / len * width * .5;
    to.beginPath();
    to.moveTo(x1, y1);
    to.lineTo(x1 + nx - ny, y1 + ny + nx);
    to.lineTo(x2 - nx - ny, y2 - ny + nx);
    to.lineTo(x2, y2);
    to.lineTo(x2 - nx + ny, y2 - ny - nx);
    to.lineTo(x1 + nx + ny, y1 + ny - nx);
    to.closePath();
    to.fill();
  }

  function digitsFor(amount) {
    return String(amount).padStart(2, '0');
  }

  function overflowFor(amount) {
    const extra = Math.max(0, amount - tubes.length);
    return extra / (extra + 24);
  }

  function makeTubeTexture({ top, shoulder, core, base, edge, shine }) {
    const { w, h } = tubeSize;
    const resolution = 4;
    const texture = document.createElement('canvas');
    texture.width = w * resolution;
    texture.height = h * resolution;
    const to = texture.getContext('2d');
    to.scale(resolution, resolution);

    const glass = to.createLinearGradient(0, 1, 0, h - 1);
    glass.addColorStop(0, top);
    glass.addColorStop(.2, shoulder);
    glass.addColorStop(.47, core);
    glass.addColorStop(.66, shoulder);
    glass.addColorStop(1, base);
    roundBox(to, 1, 1, w - 2, h - 2, 7);
    to.fillStyle = glass;
    to.fill();
    to.lineWidth = .8;
    to.strokeStyle = edge;
    to.stroke();

    roundBox(to, 7, 3.2, w - 14, 1.5, .75);
    to.fillStyle = shine;
    to.fill();

    const metal = to.createLinearGradient(0, 0, 0, h);
    metal.addColorStop(0, '#554454');
    metal.addColorStop(.19, '#9993a3');
    metal.addColorStop(.32, '#b9acb6');
    metal.addColorStop(.51, '#494350');
    metal.addColorStop(.84, '#241d2b');
    metal.addColorStop(1, '#755967');
    for (const x of [.5, w - 7]) {
      roundBox(to, x, .5, 6.5, h - 1, 2);
      to.fillStyle = metal;
      to.fill();
      to.strokeStyle = '#1b121b';
      to.stroke();
      to.fillStyle = '#edc5b880';
      to.fillRect(x + (x < 1 ? 4.8 : 1), 2.2, .75, h - 4.4);
    }
    return texture;
  }

  function updateTube(tube, on, dt, still) {
    if (still) {
      tube.level = Number(on);
      tube.ignition = on ? -Infinity : null;
      return;
    }
    if (on && tube.ignition === null) {
      tube.ignition = Math.max(meterTime, nextIgnition);
      nextIgnition = tube.ignition + .027;
    }
    let target = Number(on);
    if (on && meterTime < tube.ignition + .12) {
      const age = meterTime - tube.ignition;
      if (age < 0) target = 0;
      else target = age < .052 ? .86 : .22;
      meterDirty = true;
    }
    tube.level = Math.abs(tube.level - target) < .002 ? target : ease(tube.level, target, dt, 68);
    meterDirty ||= tube.level !== target;
  }

  function drawTubes(amount, dt, still) {
    const left = 18;
    const width = meterWidth - left * 2;
    if (width <= 0) return;
    const top = meterHeight - 30;
    const period = width / tubes.length;
    const textureWidth = Math.min(tubeSize.w, period * .84);
    const centerY = top + 12.5;
    const textureY = centerY - tubeSize.h / 2;

    if (still) nextIgnition = meterTime;
    else meterTime += dt;
    const target = overflowFor(amount);
    overflowLight = still || Math.abs(overflowLight - target) < .0001 ? target : ease(overflowLight, target, dt, 18);
    meterDirty ||= overflowLight !== target;

    const recess = display.createLinearGradient(0, top, 0, top + 25);
    recess.addColorStop(0, '#0a070d');
    recess.addColorStop(.55, '#130b15');
    recess.addColorStop(1, '#1a101a');
    roundBox(display, left - 4, top + .5, width + 8, 24, 5);
    display.fillStyle = recess;
    display.fill();
    display.lineWidth = 1;
    display.strokeStyle = '#513747';
    display.stroke();

    display.globalCompositeOperation = 'lighter';
    for (let i = 0; i < tubes.length; i++) {
      const tube = tubes[i];
      updateTube(tube, i < amount, dt, still);
      const x = left + (i + .5) * period;
      stamp(display, 'amber', x, centerY, textureWidth * (.56 + overflowLight * .36),
        10 + overflowLight * 6, tube.level * (.63 + overflowLight * .35));
    }
    display.globalCompositeOperation = 'source-over';
    for (let i = 0; i < tubes.length; i++) {
      const x = left + (i + .5) * period - textureWidth / 2;
      const level = tubes[i].level;
      display.globalAlpha = 1;
      display.drawImage(tubeTextures.glass, x, textureY, textureWidth, tubeSize.h);
      if (level === 0) continue;
      display.globalAlpha = level;
      display.drawImage(tubeTextures.amber, x, textureY, textureWidth, tubeSize.h);
      if (overflowLight === 0) continue;
      display.globalAlpha = level * overflowLight;
      display.drawImage(tubeTextures.hot, x, textureY, textureWidth, tubeSize.h);
    }
    display.globalAlpha = 1;
  }

  function drawMeter(dt, still) {
    const w = meterWidth;
    const h = meterHeight;
    const amount = Math.round(credits.current);
    const value = digitsFor(amount);
    const countMoving = Math.abs(credits.current - credits.target) > .0001;
    if (creditLabel.textContent !== value) creditLabel.textContent = value;
    if (!meterDirty && !countMoving && !still) return;
    meterDirty = false;
    display.clearRect(0, 0, w, h);
    const labelSpace = Math.min(104, w * .27);
    const gap = value.length > 8 ? 2 : 5;
    const digitW = Math.min(h * .245, (w - labelSpace - 17) / value.length - gap);
    const digitH = Math.min(h * .47, digitW * 2.02);
    const bevel = Math.max(.7, digitW * .13);
    const right = w - 18;
    const top = (h - 28 - digitH) * .5 + 2;
    display.globalCompositeOperation = 'lighter';
    stamp(display, 'amber', right - value.length * (digitW + gap) * .5, top + digitH * .48, Math.min(w * .4, 60 + value.length * 11), digitH * 1.18, .12 + power.current * .21);
    display.globalCompositeOperation = 'source-over';

    for (let i = 0; i < value.length; i++) {
      const code = patterns[Number(value[value.length - i - 1])];
      const levels = digitLevels[i] || (digitLevels[i] = new Float32Array(7));
      const x = right - digitW - i * (digitW + gap);
      const x0 = x + bevel * .54;
      const x1 = x + digitW - bevel * .54;
      const y0 = top + bevel * .53;
      const y1 = top + digitH * .5;
      const y2 = top + digitH - bevel * .53;
      const j = bevel * .71;
      const lines = [
        [x0 + j, y0, x1 - j, y0],
        [x1, y0 + j, x1, y1 - j],
        [x1, y1 + j, x1, y2 - j],
        [x0 + j, y2, x1 - j, y2],
        [x0, y1 + j, x0, y2 - j],
        [x0, y0 + j, x0, y1 - j],
        [x0 + j, y1, x1 - j, y1]
      ];
      for (let k = 0; k < lines.length; k++) {
        const target = Number(code[k]);
        const level = still ? target : ease(levels[k], target, dt, 32);
        levels[k] = level;
        meterDirty ||= Math.abs(level - target) > .004;
        display.fillStyle = '#432129';
        segment(display, ...lines[k], bevel);
        if (level > .01) {
          display.globalAlpha = level;
          display.fillStyle = '#ff8f40';
          segment(display, ...lines[k], bevel * 1.7);
          display.fillStyle = '#ffe5a6';
          segment(display, ...lines[k], bevel * .83);
          display.globalAlpha = 1;
        }
      }
    }

    drawTubes(amount, dt, still);
  }

  function tint(coin, x, y, g, charged) {
    const horizontal = clamp(x / g.w);
    const close = Math.exp(-Math.hypot(x - g.slot.x, y - g.slot.y) / (g.w * .21));
    const pink = clamp(.13 + .47 * (1 - horizontal) ** 2 + charged * .22).toFixed(2);
    const cyan = clamp(.15 + .48 * horizontal ** 2 + charged * .11).toFixed(2);
    const amber = clamp(.07 + close * (.14 + flare.current * .48) + gold.current * .46).toFixed(2);
    const point = Math.round(clamp(55 + (g.slot.x - x) / Math.max(1, g.w) * 81, 13, 87));
    const signature = [pink, cyan, amber, point].join();
    if (previousTints.get(coin) === signature) return;
    previousTints.set(coin, signature);
    coin.style.setProperty('--coin-pink', pink);
    coin.style.setProperty('--coin-cyan', cyan);
    coin.style.setProperty('--coin-gold', amber);
    coin.style.setProperty('--coin-light-x', point + '%');
  }

  function draw(dt, still) {
    ctx.clearRect(0, 0, geometry.w, geometry.h);
    drawRoom(geometry);
    drawThroat(geometry);
    if (effects && !still) effects.draw(geometry);
    for (const guest of tintGuests) {
      if (!guest.coin.hidden) tint(guest.coin, guest.x, guest.y, geometry, 0);
    }
    for (const drag of drags.values()) {
      if (drag.ghost) tint(drag.ghost, drag.x, drag.y, geometry, drag.level);
    }
    drawMeter(dt, still);
  }

  function pulse(signal, strength, duration) {
    signal.target = Math.max(signal.target, strength);
    signal.hold = Math.max(signal.hold, duration);
  }

  function update(dt) {
    elapsed += dt;
    pointer.x = ease(pointer.x, pointer.tx, dt, 6.5);
    pointer.y = ease(pointer.y, pointer.ty, dt, 6.5);
    credits.current = ease(credits.current, credits.target, dt, vip ? 5.1 : 9);
    power.current = ease(power.current, power.target, dt, 3.6);
    flare.hold -= dt;
    if (flare.hold <= 0) flare.target = 0;
    gold.hold -= dt;
    if (gold.hold <= 0) gold.target = vip ? .26 : 0;
    flare.current = ease(flare.current, flare.target, dt, flare.target > flare.current ? 30 : 5);
    gold.current = ease(gold.current, gold.target, dt, gold.target > gold.current ? 9 : 1.6);
    for (const [coin, drag] of drags) {
      drag.x = ease(drag.x, drag.tx, dt, 21);
      drag.y = ease(drag.y, drag.ty, dt, 21);
      drag.level = ease(drag.level, drag.target, dt, drag.target ? 15 : 10);
      drag.hotLevel = ease(drag.hotLevel, drag.hot, dt, 11);
      if (!drag.target && drag.level < .008) drags.delete(coin);
    }
  }

  function paint(time) {
    frame = 0;
    if (!active || document.hidden || motion.matches) return;
    if (dirty || ratio !== Math.min(2, window.devicePixelRatio || 1)) measure();
    const dt = last ? clamp((time - last) / 1000, 0, .08) : 1 / 60;
    last = time;
    update(dt);
    placeCabinet(geometry);
    if (effects) effects.update(dt, geometry);
    draw(dt, false);
    schedule();
  }

  function schedule() {
    if (active && !document.hidden && !motion.matches && !frame) frame = requestAnimationFrame(paint);
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }

  function still() {
    if (!active || document.hidden) return;
    if (dirty) measure();
    pointer.x = pointer.y = 0;
    credits.current = credits.target;
    power.current = power.target;
    flare.current = 0;
    gold.current = vip ? .36 : 0;
    art.style.removeProperty('transform');
    placeCabinet(geometry);
    draw(0, true);
  }

  function redraw() {
    dirty = true;
    if (motion.matches) still();
    else schedule();
  }

  function resetMotion() {
    if (!active) return;
    if (motion.matches) {
      stop();
      drags.clear();
      if (effects) effects.clear();
      pendingSpill = false;
      still();
    } else {
      elapsed = 0;
      schedule();
    }
  }

  function useArt() {
    active = false;
    stop();
    if (effects) effects.clear();
    drags.clear();
    art.style.removeProperty('transform');
    stage.removeAttribute('data-graphics');
    creditLabel.textContent = digitsFor(credits.target);
  }

  function localRect(rect) {
    const bounds = stage.getBoundingClientRect();
    return { x: rect.left - bounds.left, y: rect.top - bounds.top, w: rect.width, h: rect.height };
  }

  function playsEffects() {
    return active && effects && !motion.matches && !document.hidden;
  }

  window.CoinScene = {
    fly(coin, rect) {
      if (!playsEffects()) return false;
      effects.insert(localRect(rect));
      return true;
    },
    drag(coin, rect, hot, ghost) {
      if (!active || motion.matches) return;
      const box = localRect(rect);
      const x = box.x + box.w * .5;
      const y = box.y + box.h * .5;
      const light = drags.get(coin) || { x, y, level: 0, hotLevel: 0 };
      Object.assign(light, { tx: x, ty: y, size: box.w * .48, ghost, target: 1, hot: Number(hot) });
      drags.set(coin, light);
    },
    release(coin, rejected, rect, homeRect, done) {
      const light = drags.get(coin);
      if (light) {
        light.target = 0;
        light.hot = 0;
        light.ghost = null;
      }
      if (!rejected || !playsEffects()) return false;
      effects.reject(localRect(rect), localRect(homeRect), done, coin);
      return true;
    },
    interruptReturn(coin) {
      if (effects) effects.interruptReturn(coin);
    },
    credit(next, isVip, jackpot, hasCoin) {
      credits.target = next;
      vip = isVip;
      power.target = 1 - Math.exp(-next * .28);
      stage.style.setProperty('--lit-tubes', Math.min(next, tubes.length));
      stage.style.setProperty('--tube-overflow', overflowFor(next));
      if (!active) return false;
      if (motion.matches) {
        creditLabel.textContent = digitsFor(next);
        still();
      } else {
        pulse(flare, hasCoin ? .9 : .44, .17);
        if (jackpot) {
          pulse(gold, 1, 1.3);
          if (playsEffects()) effects.spill();
          else if (!effects && !document.hidden) pendingSpill = true;
        }
      }
      return true;
    }
  };

  if (!active) return;

  const palette = {
    pink: '245,25,119', rose: '241,55,105', cyan: '20,208,224',
    blue: '52,107,246', amber: '255,113,25', gold: '255,192,70'
  };
  for (const [name, rgb] of Object.entries(palette)) glow[name] = makeGlow(rgb);
  tubeTextures.glass = makeTubeTexture({
    top: '#1a0f1c', shoulder: '#443144', core: '#302133', base: '#170f1b', edge: '#735165', shine: '#b392a585'
  });
  tubeTextures.amber = makeTubeTexture({
    top: '#92392c', shoulder: '#ff943f', core: '#ffe8a4', base: '#993a26', edge: '#ff9e50', shine: '#fff5da'
  });
  tubeTextures.hot = makeTubeTexture({
    top: '#ff943d', shoulder: '#ffd47e', core: '#fffdeb', base: '#fa8134', edge: '#ffe1a0', shine: '#fff'
  });

  const sprite = new Image();
  sprite.onload = () => {
    if (!active) return;
    if (!window.createCoinEffects) { useArt(); return; }
    effects = window.createCoinEffects({ ctx, sprite, onImpact(kind) {
      pulse(flare, kind === 'accept' ? 1 : .40, kind === 'accept' ? .21 : .10);
    } });
    if (pendingSpill && playsEffects()) effects.spill();
    pendingSpill = false;
  };
  sprite.onerror = useArt;

  for (const surface of [canvas, meter]) {
    surface.addEventListener('webglcontextlost', useArt);
    surface.addEventListener('contextlost', useArt);
  }

  stage.addEventListener('pointermove', event => {
    if (!active || motion.matches || event.pointerType === 'touch') return;
    const rect = stage.getBoundingClientRect();
    pointer.tx = clamp((event.clientX - rect.left) / rect.width * 2 - 1, -1, 1);
    pointer.ty = clamp((event.clientY - rect.top) / rect.height * 2 - 1, -1, 1);
  }, { passive: true });
  stage.addEventListener('pointerleave', () => { pointer.tx = pointer.ty = 0; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop();
      if (effects) effects.clear();
      drags.clear();
      pendingSpill = false;
    } else {
      redraw();
    }
  });
  motion.addEventListener('change', resetMotion);
  window.addEventListener('resize', redraw);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(redraw);
    observer.observe(stage);
    observer.observe(meter.parentElement);
  }

  stage.dataset.graphics = 'painted';
  still();
  schedule();
  sprite.src = 'coin-sprite.svg';
})();
