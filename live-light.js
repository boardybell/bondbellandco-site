(() => {
  'use strict';

  const canvas = document.getElementById('live-light');
  const caption = document.getElementById('live-light-caption');
  if (!canvas || new URLSearchParams(location.search).get('light') === 'off') return;
  const hero = canvas.parentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis', hour: 'numeric', minute: '2-digit', hour12: true
  });
  const degrees = Math.PI / 180;

  function officeSky(ms) {
    if (!Number.isFinite(ms)) return null;

    const turn = 2 * Math.PI;
    const wrap = angle => ((angle % turn) + turn) % turn;
    const { sin, cos, sqrt, atan2, hypot } = Math;
    const orbit = (mean, eccentricity) => {
      let anomaly = mean + eccentricity * sin(mean);
      for (let i = 0; i < 2; i++) {
        anomaly -= (anomaly - eccentricity * sin(anomaly) - mean) / (1 - eccentricity * cos(anomaly));
      }
      return [cos(anomaly) - eccentricity, sqrt(1 - eccentricity ** 2) * sin(anomaly)];
    };

    // Schlyter's low-precision orbital elements and lunar perturbations.
    const d = ms / 86400000 - 10956;
    const sunPerihelion = wrap((282.9404 + 0.0000470935 * d) * degrees);
    const sunMean = wrap((356.0470 + 0.9856002585 * d) * degrees);
    const [sunX, sunY] = orbit(sunMean, 0.016709 - 0.000000001151 * d);
    const sunLongitude = atan2(sunY, sunX) + sunPerihelion;
    const sunDistance = 23454.79 * hypot(sunX, sunY);

    const node = wrap((125.1228 - 0.0529538083 * d) * degrees);
    const perigee = wrap((318.0634 + 0.1643573223 * d) * degrees);
    const m = wrap((115.3654 + 13.0649929509 * d) * degrees);
    const inclination = 5.1454 * degrees;
    const [moonX, moonY] = orbit(m, 0.0549);
    const argument = atan2(moonY, moonX) + perigee;
    const s = sunMean;
    const e = node + perigee + m - sunPerihelion - sunMean;
    const f = perigee + m;
    const moonLongitude = node + atan2(sin(argument) * cos(inclination), cos(argument))
      + degrees * (-1.274 * sin(m - 2 * e) + 0.658 * sin(2 * e) - 0.186 * sin(s)
        - 0.059 * sin(2 * m - 2 * e) - 0.057 * sin(m - 2 * e + s)
        + 0.053 * sin(m + 2 * e) + 0.046 * sin(2 * e - s) + 0.041 * sin(m - s)
        - 0.035 * sin(e) - 0.031 * sin(m + s) - 0.015 * sin(2 * f - 2 * e)
        + 0.011 * sin(m - 4 * e));
    const moonLatitude = Math.asin(sin(argument) * sin(inclination))
      + degrees * (-0.173 * sin(f - 2 * e) - 0.055 * sin(m - f - 2 * e)
        - 0.046 * sin(m + f - 2 * e) + 0.033 * sin(f + 2 * e) + 0.017 * sin(2 * m + f));
    const moonDistance = 60.2666 * hypot(moonX, moonY) - 0.58 * cos(m - 2 * e) - 0.46 * cos(2 * e);

    // Rotate to east, north and up using the observer's local sidereal angle.
    const latitude = 41.0793 * degrees;
    const j2000 = d - 1.5;
    const centuries = j2000 / 36525;
    const sidereal = wrap((280.46061837 + 360.98564736629 * j2000
      + 0.000387933 * centuries ** 2 - centuries ** 3 / 38710000 - 85.1394) * degrees);
    const obliquity = (23.4393 - 0.0000003563 * d) * degrees;
    const local = (longitude, eclipticLatitude, distance) => {
      const x = distance * cos(eclipticLatitude) * cos(longitude);
      const eclipticY = distance * cos(eclipticLatitude) * sin(longitude);
      const eclipticZ = distance * sin(eclipticLatitude);
      const y = eclipticY * cos(obliquity) - eclipticZ * sin(obliquity);
      const z = eclipticY * sin(obliquity) + eclipticZ * cos(obliquity);
      const meridian = x * cos(sidereal) + y * sin(sidereal);
      return [
        -x * sin(sidereal) + y * cos(sidereal),
        -meridian * sin(latitude) + z * cos(latitude),
        meridian * cos(latitude) + z * sin(latitude)
      ];
    };

    // Subtract the observer on the reference ellipsoid for lunar parallax.
    const flattening = 0.99664719;
    const reducedLatitude = atan2(flattening * sin(latitude), cos(latitude));
    const observerX = cos(reducedLatitude);
    const observerZ = flattening * sin(reducedLatitude);
    const observer = [
      0,
      observerZ * cos(latitude) - observerX * sin(latitude),
      observerX * cos(latitude) + observerZ * sin(latitude)
    ];
    const sunPosition = local(sunLongitude, 0, sunDistance);
    const moonPosition = local(moonLongitude, moonLatitude, moonDistance);
    return {
      sun: unit(sunPosition.map((v, i) => v - observer[i])),
      moon: unit(moonPosition.map((v, i) => v - observer[i])),
      moonLight: unit(sunPosition.map((v, i) => v - moonPosition[i]))
    };
  }

  function unit(vector) {
    const length = Math.hypot(...vector);
    return vector.map(value => value / (length || 1));
  }

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }

  function skyAngles(sky, previous) {
    return Object.fromEntries(Object.entries(sky).map(([body, [east, north, up]]) => {
      const azimuth = Math.atan2(east, north);
      const altitude = Math.atan2(up, Math.hypot(east, north));
      if (!previous) return [body, [azimuth, altitude]];
      // Keep bearings continuous across north and during large clock changes.
      const old = previous[body][0];
      const difference = azimuth - old;
      return [body, [old + Math.atan2(Math.sin(difference), Math.cos(difference)), altitude]];
    }));
  }

  function direction([azimuth, altitude]) {
    const horizontal = Math.cos(altitude);
    return [Math.sin(azimuth) * horizontal, Math.cos(azimuth) * horizontal, Math.sin(altitude)];
  }

  function illuminatedFraction(moon, moonLight) {
    const cosine = moon.reduce((sum, value, i) => sum + value * moonLight[i], 0);
    return (1 - clamp(cosine, -1, 1)) / 2;
  }

  function description(sun, moon, phase) {
    const sunHeight = Math.asin(sun[2]) / degrees;
    const moonHeight = Math.asin(moon[2]) / degrees;
    const east = sun[0] > 0;
    if (sunHeight > 18) return 'The sun is high.';
    if (sunHeight > -0.833) return east ? 'The sun is low in the east.' : 'The sun is low in the west.';
    if (sunHeight > -10) return east ? 'Dawn light is gathering.' : 'The last light is fading.';
    if (moonHeight > 0 && phase > 0.9) return 'A nearly full moon is up.';
    if (moonHeight > 0 && phase > 0.57) return 'The moon is more than half lit.';
    if (moonHeight > 0 && phase > 0.43) return 'A half moon is up.';
    if (moonHeight > 0 && phase > 0.025) return 'A crescent moon is up.';
    return 'Night has settled.';
  }

  const vertex = `
    attribute vec2 aPosition;
    void main() {
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;

  const fragment = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    uniform sampler2D uArt;
    uniform vec2 uView;
    uniform vec2 uCover;
    uniform vec2 uTexel;
    uniform vec2 uPointer;
    uniform vec3 uSun;
    uniform vec3 uMoon;
    uniform float uPhase;
    uniform float uDrift;

    const vec3 navy = vec3(0.086, 0.157, 0.271);
    const vec3 gold = vec3(1.0, 0.72, 0.45);
    const vec3 daylight = vec3(1.0, 0.99, 0.96);
    const vec3 moonlight = vec3(0.49, 0.70, 1.0);
    const float corniceSlope = 1.075;
    const float corniceOffset = 0.205;

    float luma(vec3 tone) {
      return dot(tone, vec3(0.2126, 0.7152, 0.0722));
    }

    float band(float distanceToCenter, float width) {
      float t = distanceToCenter / width;
      return exp(-t * t);
    }

    // Orient the image with east on the right and up toward the top.
    vec3 facadeLight(vec3 local) {
      return normalize(vec3(local.x, -0.77 * local.z + 0.43 * local.y,
        0.32 + 0.48 * max(local.z, 0.0) - 0.28 * local.y));
    }

    void main() {
      vec2 p = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uView;

      // The wall moves slightly closer to the pointer than the columns do.
      vec2 cover = (p - 0.5) * uCover * 0.986 + 0.5;
      float seam = cover.y - (0.91 * cover.x - 0.08);
      float masonry = smoothstep(-0.095, 0.10, seam);
      vec2 uv = cover - uPointer * uCover * mix(0.35, 1.0, masonry);
      vec3 art = texture2D(uArt, uv).rgb;
      float grain = luma(art);
      float lip = uv.y - corniceSlope * uv.x + corniceOffset;

      // Centered texture differences pick up the carved detail. Give the lip
      // a shallow rounded profile aligned to the same source coordinates.
      vec2 dx = vec2(uTexel.x, 0.0);
      vec2 dy = vec2(0.0, uTexel.y);
      vec2 gradient = vec2(
        luma(texture2D(uArt, uv + dx).rgb) - luma(texture2D(uArt, uv - dx).rgb),
        luma(texture2D(uArt, uv + dy).rgb) - luma(texture2D(uArt, uv - dy).rgb)
      );
      float bevel = 0.40 * (lip / 0.012) * band(lip, 0.012);
      vec2 slope = -3.5 * gradient / (grain + 0.11) + bevel * vec2(-0.73, 0.68);
      vec3 normal = normalize(vec3(slope, 1.0));

      float sunHeight = uSun.z;
      float day = smoothstep(-0.16, 0.25, sunHeight);
      float night = 1.0 - smoothstep(-0.28, -0.07, sunHeight);
      float twilight = (1.0 - day) * (1.0 - night);
      float sunStrength = smoothstep(-0.03, 0.041, sunHeight)
        * mix(0.79, 1.0, smoothstep(0.0, 0.32, sunHeight));
      float lowSun = 1.0 - smoothstep(0.045, 0.34, sunHeight);
      vec3 sunTint = mix(daylight, gold, lowSun);
      vec3 limestone = mix(art, vec3(grain) * vec3(1.02, 1.0, 0.96), 0.80);
      float patina = smoothstep(0.04, 0.29, grain);
      vec3 stone = mix(art * 0.86, limestone * 0.97, day);
      stone += navy * (0.13 * night + 0.24 * twilight) * patina;

      vec3 sunRay = facadeLight(uSun);
      float sunRelief = dot(normal, sunRay) - sunRay.z;
      float east = uSun.x / max(length(uSun.xy), 0.001);
      float sweep = 1.0 + 0.92 * east * dot(uv - 0.5, vec2(0.9, -0.34));
      float raking = max(0.10, 0.59 + 0.36 * sunRay.z + 1.60 * sunRelief);
      stone += sunTint * limestone * (sunStrength * sweep * raking);

      // The highlight stays on the stone lip through cover cropping and parallax.
      float first = max((0.5 - 0.36 * uCover.y + corniceOffset) / corniceSlope,
        0.5 - 0.39 * uCover.x);
      float last = min((0.5 + 0.26 * uCover.y + corniceOffset) / corniceSlope,
        0.5 + 0.39 * uCover.x);
      float travel = uv.x - mix(first, last, 0.5 + 0.5 * east);
      float glint = band(lip, 0.0045) * band(travel, 0.10 * uCover.x + 0.022);
      float sheen = band(lip, 0.019) * band(travel, 0.16 * uCover.x + 0.030);
      stone += sunTint * (sunStrength * patina * (0.133 * glint + 0.043 * sheen));

      float moonHeight = max(uMoon.z, 0.0);
      float moonStrength = night * uPhase * sqrt(moonHeight) * smoothstep(0.0, 0.12, moonHeight);
      vec3 moonRay = facadeLight(uMoon);
      float moonRelief = dot(normal, moonRay) - moonRay.z;
      stone += moonlight * limestone * (moonStrength * max(0.10, 0.94 + 0.90 * moonRelief));

      // The floodlight washes up from below and grazes the underside of the stone.
      float wash = smoothstep(0.18, 0.93, uv.y) * (0.63 + 0.37 * band(uv.x - 0.62, 0.34));
      float uplight = max(0.12, 0.69 + dot(normal, vec3(0.08, 0.88, 0.47)) - 0.47);
      stone += gold * (night * wash * uplight * (0.044 + 0.39 * grain));

      float haze = 0.5 + 0.5 * sin(4.0 * uv.x - 4.7 * uv.y + uDrift + 0.4 * sin(5.0 * uv.y - uDrift));
      stone += mix(navy, sunTint * 0.19, sunStrength)
        * (0.015 + 0.027 * haze) * (0.55 + 0.45 * twilight);
      gl_FragColor = vec4(clamp(stone, 0.0, 1.0), 1.0);
    }
  `;

  let gl;
  let uniforms;
  let frame = 0;
  let lastFrame = null;
  let sampledAt = 0;
  let shownMinute = null;
  let current;
  let target;
  let opacity = 0;
  let drift = 0;
  let stopped = false;
  const pointer = [0, 0];
  const pointerTarget = [0, 0];
  const art = new Image();

  function fallback() {
    stopped = true;
    cancelFrame();
    canvas.hidden = true;
    if (caption) caption.hidden = true;
  }

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function initialize() {
    if (stopped || !hero.dataset.liveLightImage) return;
    try {
      gl = canvas.getContext('webgl', {
        alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power'
      });
      if (!gl) return;

      const program = gl.createProgram();
      const vertexShader = compile(gl.VERTEX_SHADER, vertex);
      const fragmentShader = compile(gl.FRAGMENT_SHADER, fragment);
      gl.attachShader(program, vertexShader);
      gl.attachShader(program, fragmentShader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);

      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const location = gl.getAttribLocation(program, 'aPosition');
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);

      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
      if (gl.getError() !== gl.NO_ERROR) return fallback();

      uniforms = Object.fromEntries(
        ['Art', 'View', 'Cover', 'Texel', 'Pointer', 'Sun', 'Moon', 'Phase', 'Drift']
          .map(name => [name, gl.getUniformLocation(program, 'u' + name)])
      );
      gl.uniform1i(uniforms.Art, 0);
      gl.uniform2f(uniforms.Texel, 2 / art.naturalWidth, 2 / art.naturalHeight);

      const now = Date.now();
      const initialSky = officeSky(now);
      if (!initialSky) return fallback();
      target = skyAngles(initialSky);
      current = skyAngles(initialSky);
      sampledAt = performance.now();
      opacity = reduced.matches ? 1 : 0;
      canvas.style.opacity = opacity;
      canvas.hidden = false;
      if (caption) caption.hidden = false;
      if (!hero.clientWidth || !hero.clientHeight) return fallback();
      draw(now);
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) return fallback();
      attachEvents(now);
      schedule();
    } catch {
      fallback();
    }
  }

  function draw(now) {
    const width = hero.clientWidth;
    const height = hero.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2600000 / (width * height)));
    const renderWidth = Math.max(1, Math.floor(width * ratio));
    const renderHeight = Math.max(1, Math.floor(height * ratio));
    if (canvas.width !== renderWidth || canvas.height !== renderHeight) {
      canvas.width = renderWidth;
      canvas.height = renderHeight;
    }
    gl.viewport(0, 0, renderWidth, renderHeight);
    gl.uniform2f(uniforms.View, renderWidth, renderHeight);
    const aspect = (width / height) / (art.naturalWidth / art.naturalHeight);
    gl.uniform2f(uniforms.Cover, Math.min(1, aspect), Math.min(1, 1 / aspect));

    const sun = direction(current.sun);
    const moon = direction(current.moon);
    const phase = illuminatedFraction(moon, direction(current.moonLight));
    const minute = Math.floor(now / 60000);
    if (minute !== shownMinute) {
      shownMinute = minute;
      const time = clock.format(now).toLowerCase().replace(/\s+/g, ' ');
      if (caption) caption.textContent = 'Fort Wayne, ' + time + '. ' + description(sun, moon, phase);
    }

    gl.uniform2f(uniforms.Pointer, pointer[0] * 4.6 / width, pointer[1] * 3.6 / height);
    gl.uniform3f(uniforms.Sun, ...sun);
    gl.uniform3f(uniforms.Moon, ...moon);
    gl.uniform1f(uniforms.Phase, phase);
    gl.uniform1f(uniforms.Drift, drift);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function ease(values, goals, weight) {
    for (let i = 0; i < values.length; i++) values[i] += (goals[i] - values[i]) * weight;
  }

  function tick(stamp) {
    frame = 0;
    if (stopped || document.hidden || reduced.matches) return;
    const dt = lastFrame === null ? 0 : clamp((stamp - lastFrame) / 1000, 0, 0.10);
    lastFrame = stamp;
    const now = Date.now();
    if (stamp - sampledAt >= 1000 || stamp < sampledAt) {
      const updated = officeSky(now);
      if (updated) target = skyAngles(updated, current);
      sampledAt = stamp;
    }
    const skyWeight = 1 - Math.exp(-dt / 42);
    ease(current.sun, target.sun, skyWeight);
    ease(current.moon, target.moon, skyWeight);
    ease(current.moonLight, target.moonLight, skyWeight);
    ease(pointer, pointerTarget, 1 - Math.exp(-dt * 4.7));
    drift = (drift + dt / 41) % (2 * Math.PI);
    if (opacity < 1) {
      opacity += (1 - opacity) * (1 - Math.exp(-dt * 2.0));
      if (opacity > 0.997) opacity = 1;
      canvas.style.opacity = opacity;
    }
    draw(now);
    schedule();
  }

  function schedule() {
    if (!frame && !stopped && !document.hidden && !reduced.matches) frame = requestAnimationFrame(tick);
  }

  function cancelFrame() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = null;
  }

  function onPointer(event) {
    if (event.pointerType === 'touch' || reduced.matches) return;
    const box = hero.getBoundingClientRect();
    if (!box.width || !box.height) return;
    pointerTarget[0] = clamp((event.clientX - box.left) / box.width * 2 - 1, -1, 1);
    pointerTarget[1] = clamp((event.clientY - box.top) / box.height * 2 - 1, -1, 1);
  }

  function attachEvents(stillTime) {
    const centerPointer = () => { pointerTarget[0] = pointerTarget[1] = 0; };
    hero.addEventListener('pointermove', onPointer, { passive: true });
    hero.addEventListener('pointerleave', centerPointer);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelFrame();
        centerPointer();
      } else if (reduced.matches && !stopped) {
        draw(stillTime);
      } else {
        sampledAt = -Infinity;
        schedule();
      }
    });
    reduced.addEventListener('change', () => {
      if (stopped) return;
      if (reduced.matches) {
        cancelFrame();
        centerPointer();
        pointer[0] = pointer[1] = 0;
        drift = 0;
        canvas.style.opacity = opacity = 1;
        stillTime = Date.now();
        shownMinute = null;
        draw(stillTime);
      } else {
        sampledAt = -Infinity;
        schedule();
      }
    });
    addEventListener('resize', () => {
      if (!stopped && reduced.matches && !document.hidden) draw(stillTime);
    });
  }

  canvas.addEventListener('webglcontextlost', fallback, { once: true });
  art.addEventListener('load', initialize, { once: true });
  art.addEventListener('error', fallback, { once: true });
  if (hero.dataset.liveLightImage) art.src = hero.dataset.liveLightImage;
})();
