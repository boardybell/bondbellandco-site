(function () {
  'use strict';

  const TAU = 2 * Math.PI;
  const ENTRY = 0.35;
  const CONTACT = 0.23;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const fraction = (t, start, end) => clamp((t - start) / (end - start), 0, 1);
  const smooth = t => t * t * (3 - 2 * t);
  const approach = (current, target, dt, k) => current + (target - current) * (1 - Math.exp(-dt * k));

  function center(rect) {
    const size = Math.max(1, rect.w, rect.h);
    return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, size, yaw: Math.acos(clamp(rect.w / size, 0, 1)) };
  }

  function bezier(a, b, c, d, t) {
    const q = 1 - t;
    return a * q ** 3 + 3 * b * q ** 2 * t + 3 * c * q * t ** 2 + d * t ** 3;
  }

  function slotPose(coin, slot) {
    const { source, age } = coin;
    const throatY = slot.y - slot.h * 0.15;
    const throatSize = Math.min(source.size * 0.88, slot.h * 0.75);
    if (age >= ENTRY) {
      const depth = fraction(age, ENTRY, 0.53);
      return {
        x: slot.x + slot.w * depth * 0.08,
        y: throatY + slot.h * depth * depth * 0.52,
        size: mix(throatSize, slot.w * 0.32, depth),
        yaw: Math.PI * (1.5 + depth * 0.8),
        angle: depth * 0.15
      };
    }

    const t = fraction(age, 0, ENTRY);
    const span = Math.hypot(source.x - slot.x, source.y - throatY);
    const reach = clamp(span * 0.24, 26, 87);
    const side = source.x <= slot.x ? -1 : 1;
    return {
      x: bezier(source.x, source.x - side * reach, slot.x + side * reach, slot.x, t),
      y: bezier(source.y, source.y - reach, throatY - reach * 0.6, throatY, t),
      size: mix(source.size, throatSize, smooth(t)),
      yaw: mix(source.yaw, Math.PI * 1.5, t),
      angle: -side * Math.sin(Math.PI * t) * 0.24
    };
  }

  function bezelPoint(coin, scene) {
    const { source } = coin;
    const { slot, flap } = scene;
    const halfWidth = flap.w * 0.72;
    const halfHeight = Math.max(slot.h * 0.74, (flap.y - slot.y) * 0.84);
    const middleY = slot.y + slot.h * 0.13;
    const relativeX = (source.x - slot.x) / halfWidth;
    const relativeY = (source.y - middleY) / halfHeight;
    if (Math.abs(relativeX) > Math.abs(relativeY)) {
      return {
        x: slot.x + Math.sign(relativeX) * (halfWidth + source.size * 0.31),
        y: clamp(source.y, middleY - halfHeight, middleY + halfHeight)
      };
    }
    return {
      x: clamp(source.x, slot.x - halfWidth, slot.x + halfWidth),
      y: middleY + (Math.sign(relativeY) || 1) * (halfHeight + source.size * 0.31)
    };
  }

  function returnPose(coin, scene) {
    const { source, home, age } = coin;
    const contact = bezelPoint(coin, scene);
    const direction = contact.x < home.x ? 1 : -1;
    if (age < CONTACT) {
      const t = fraction(age, 0, CONTACT);
      return {
        x: mix(source.x, contact.x, t * t),
        y: mix(source.y, contact.y, t * t) - 17 * Math.sin(Math.PI * t),
        size: source.size,
        yaw: mix(source.yaw, 0.72, t),
        angle: direction * t * 0.4
      };
    }

    const t = fraction(age, CONTACT, 0.81);
    const travel = 1 - (1 - t) ** 2;
    const lift = Math.abs(Math.sin(Math.PI * 2.4 * t)) * (1 - t) ** 1.7;
    return {
      x: mix(contact.x, home.x, travel),
      y: mix(contact.y, home.y, travel) - lift * Math.min(94, scene.h * 0.12),
      size: mix(source.size, home.size, travel),
      yaw: 0.72 * (1 - travel),
      angle: direction * mix(0.4, TAU, travel)
    };
  }

  function launch(coin, scene) {
    const { flap, w, h } = scene;
    const fan = Math.min(760, Math.max(440, w * 0.64));
    const gravity = 860 + Math.random() * 220;
    const lift = 310 + Math.random() * Math.min(h * 0.72, 560);
    const bias = clamp((w * 0.5 - flap.x) * 0.57, -250, 250);
    coin.x = flap.x + (Math.random() - 0.5) * flap.w * 0.48;
    coin.y = flap.y + flap.h * 0.09;
    coin.vx = bias + (Math.random() - 0.5) * fan;
    coin.vy = -lift;
    coin.gravity = gravity;
    coin.size = (0.68 + Math.random() * 0.94) * clamp(flap.w * 0.43, 31, 58);
    coin.angle = (Math.random() - 0.5) * 1.9;
    coin.rotation = (Math.random() - 0.5) * 11;
    coin.yaw = Math.random() * TAU;
    coin.spin = (3 + Math.random() * 12) * (Math.random() < 0.5 ? -1 : 1);
    coin.depth = (Math.random() - 0.32) * 0.34;
    const fall = Math.max(coin.size, h - coin.y + coin.size);
    coin.life = Math.min(2.75, (lift + Math.sqrt(lift * lift + 2 * gravity * fall)) / gravity);
  }

  function spillPose(coin, t) {
    return {
      x: coin.x + coin.vx * t,
      y: coin.y + coin.vy * t + coin.gravity * t * t / 2,
      size: coin.size * (1 + coin.depth * t),
      angle: coin.angle + coin.rotation * t,
      yaw: coin.yaw + coin.spin * t
    };
  }

  window.createCoinEffects = function ({ ctx, sprite, onImpact }) {
    let flights = [];
    let returns = [];
    let shower = [];
    let sparks = [];
    let face;
    let rim;

    function cacheTextures() {
      face = document.createElement('canvas');
      const textureSize = 256;
      face.width = face.height = textureSize;
      const faceCtx = face.getContext('2d');
      if (faceCtx) faceCtx.drawImage(sprite, 0, 0, textureSize, textureSize);
      else face = sprite;

      rim = document.createElement('canvas');
      rim.width = 32;
      rim.height = 128;
      const edge = rim.getContext('2d');
      if (!edge) {
        rim = null;
        return;
      }
      const metal = edge.createLinearGradient(0, 0, 0, rim.height);
      metal.addColorStop(0, '#fbd9b9');
      metal.addColorStop(0.18, '#fdf6ed');
      metal.addColorStop(0.39, '#a9bbc7');
      metal.addColorStop(0.62, '#493b56');
      metal.addColorStop(0.83, '#9ebecf');
      metal.addColorStop(1, '#ebbf97');
      edge.fillStyle = metal;
      edge.fillRect(0, 0, rim.width, rim.height);
      for (let y = 3; y < rim.height; y += 4) {
        edge.fillStyle = '#2b203599';
        edge.fillRect(0, y, rim.width, 1);
        edge.fillStyle = '#fff3cf77';
        edge.fillRect(0, y + 1, rim.width, 1);
      }
    }

    function paintCoin(pose, opacity, light, material) {
      if (opacity < 0.012) return;
      const { x, y, size, angle, yaw } = pose;
      const side = Math.sin(yaw);
      const faceWidth = Math.max(0.6, size * Math.abs(Math.cos(yaw)));
      const edgeWidth = size * 0.106 * side;
      const radius = size * 0.48;
      const centerX = edgeWidth / 2;
      if (!face) cacheTextures();
      ctx.save();
      ctx.globalAlpha = Math.min(1, opacity);
      ctx.translate(x, y);
      ctx.rotate(angle);

      if (material && Math.abs(edgeWidth) > 0.8) {
        const back = faceWidth * 0.48 + Math.abs(edgeWidth);
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, 0, back, radius, 0, 0, TAU);
        ctx.clip();
        if (rim) ctx.drawImage(rim, -back, -radius, back * 2, radius * 2);
        else {
          ctx.fillStyle = '#aebac8';
          ctx.fillRect(-back, -radius, back * 2, radius * 2);
        }
        ctx.restore();
      }

      ctx.drawImage(face, centerX - faceWidth / 2, -size / 2, faceWidth, size);
      if (material && light > 0.04) {
        const glintRadius = Math.max(0.25, faceWidth * 0.472);
        ctx.globalAlpha = Math.min(1, opacity) * light * (0.34 + 0.66 * Math.abs(side));
        ctx.lineWidth = Math.max(0.6, size / 72);
        ctx.strokeStyle = '#ffe6a2';
        ctx.beginPath();
        ctx.ellipse(centerX, 0, glintRadius, radius * 0.98, 0, 3.55, 5.35);
        ctx.stroke();
        ctx.strokeStyle = '#83e9ff';
        ctx.beginPath();
        ctx.ellipse(centerX, 0, glintRadius, radius * 0.98, 0, 0.62, 1.76);
        ctx.stroke();
      }
      ctx.restore();
    }

    function burst(x, y, count, gold, power) {
      const palette = gold ? ['#ffe8a5', '#ffdb68', '#ffac40'] : ['#fff1bc', '#ffad55', '#ff5575'];
      for (let i = 0; i < count && sparks.length < 132; i++) {
        const angle = Math.random() * TAU;
        const speed = (75 + Math.random() * 245) * power;
        sparks.push({
          x, y, age: 0, opacity: 0,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed * 0.7 - 40 * power,
          gravity: 365 + Math.random() * 380,
          life: 0.26 + Math.random() * 0.69,
          width: 0.65 + Math.random() * 1.32,
          color: palette[i % palette.length]
        });
      }
    }

    function drawSparks() {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const spark of sparks) {
        const { x, y, age, vx, vy, gravity } = spark;
        const trailing = Math.max(0, age - 0.031);
        ctx.globalAlpha = spark.opacity * 0.85;
        ctx.strokeStyle = spark.color;
        ctx.lineWidth = spark.width;
        ctx.beginPath();
        ctx.moveTo(x + vx * trailing, y + vy * trailing + gravity * trailing ** 2 / 2);
        ctx.lineTo(x + vx * age, y + vy * age + gravity * age ** 2 / 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    function update(dt, geometry) {
      for (const flight of flights) {
        flight.age += dt;
        flight.opacity = approach(flight.opacity, flight.age < 0.43 ? 1 : 0, dt, flight.age < 0.43 ? 35 : 48);
        if (!flight.hit && flight.age >= ENTRY) {
          flight.hit = true;
          const { slot } = geometry;
          onImpact('accept', slot.x, slot.y);
          burst(slot.x, slot.y + slot.h * 0.29, 29, false, 0.95);
        }
      }
      flights = flights.filter(flight => flight.age < 0.56);

      returns = returns.filter(coin => {
        coin.age += dt;
        coin.opacity = approach(coin.opacity, coin.age < 0.77 ? 1 : 0, dt, 48);
        if (!coin.hit && coin.age >= CONTACT) {
          coin.hit = true;
          const contact = bezelPoint(coin, geometry);
          onImpact('reject', contact.x, contact.y);
          burst(contact.x, contact.y, 9, false, 0.53);
        }
        if (coin.age < 0.86) return true;
        coin.done();
        return false;
      });

      shower = shower.filter(coin => {
        coin.age += dt;
        if (coin.age < 0) return true;
        if (coin.life === undefined) {
          launch(coin, geometry);
          if (coin.index % 4 === 0) burst(coin.x, coin.y, coin.index === 0 ? 22 : 5, true, 1.07);
        }
        coin.opacity = approach(coin.opacity, coin.age < coin.life - 0.25 ? 1 : 0, dt, 23);
        return coin.age < coin.life;
      });

      for (const spark of sparks) {
        spark.age += dt;
        spark.opacity = approach(spark.opacity, spark.age < spark.life - 0.16 ? 1 : 0, dt, 33);
      }
      sparks = sparks.filter(spark => spark.age < spark.life);
    }

    function draw(geometry) {
      const { w, h, slot } = geometry;
      drawSparks();
      for (const flight of flights) {
        ctx.save();
        if (flight.age >= ENTRY) {
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(slot.x - slot.w * 0.43, slot.y - slot.h * 0.49, slot.w * 0.86, slot.h * 0.98, slot.w * 0.41);
          } else {
            ctx.ellipse(slot.x, slot.y, slot.w * 0.43, slot.h * 0.49, 0, 0, TAU);
          }
          ctx.clip();
        }
        const pose = slotPose(flight, slot);
        paintCoin(pose, flight.opacity, 0.85, true);
        ctx.restore();
      }

      for (const coin of returns) paintCoin(returnPose(coin, geometry), coin.opacity, 0.56, true);

      for (const coin of shower) {
        if (coin.life === undefined) continue;
        const now = spillPose(coin, coin.age);
        if (now.x < -100 || now.x > w + 100 || now.y < -100 || now.y > h + 100) continue;
        const speed = Math.hypot(coin.vx, coin.vy + coin.gravity * coin.age);
        const exposure = Math.min(0.037, 0.012 + speed / 28000);
        // Average earlier poses along the same ballistic path to simulate a short shutter exposure.
        for (let sample = 3; sample > 0; sample--) {
          const time = coin.age - exposure * sample / 3;
          if (time > 0) paintCoin(spillPose(coin, time), coin.opacity * (0.24 - sample * 0.05), 0, false);
        }
        paintCoin(now, coin.opacity * 0.92, 1, true);
      }
    }

    return {
      insert(rect) {
        if (flights.length < 5) flights.push({ source: center(rect), age: 0, opacity: 0, hit: false });
      },
      reject(rect, homeRect, done, key) {
        if (returns.length >= 5) {
          done();
          return;
        }
        returns.push({ source: center(rect), home: center(homeRect), age: 0, opacity: 0, hit: false, done, key });
      },
      interruptReturn(key) {
        const index = returns.findIndex(coin => coin.key === key);
        if (index < 0) return;
        const [coin] = returns.splice(index, 1);
        coin.done();
      },
      spill() {
        if (shower.length) return;
        shower = Array.from({ length: 34 }, (_, index) => ({ index, age: -index * 0.034, opacity: 0 }));
      },
      clear() {
        const pending = returns;
        flights = [];
        returns = [];
        shower = [];
        sparks = [];
        for (const coin of pending) coin.done();
      },
      update,
      draw
    };
  };
})();
