/**
 * Main game loop, procedural audio engine, and HTML5 Canvas scene renderer.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});
  const { getLevel, getNextLevel } = GyroCable.Levels;
  const {
    calculateStars,
    createFlight,
    getAverageStability,
    getCableSagOffset,
    getStability,
    updateFlight
  } = GyroCable.Physics;
  const { createControls } = GyroCable.Controls;
  const { createUI } = GyroCable.UI;

  const canvas = document.getElementById('game-canvas');
  const context = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const sound = createSoundEngine();
  const renderer = createSceneRenderer(canvas, context, { reducedMotion });

  let flight = createFlight(getLevel('first-ridge'));
  let paused = false;
  let lastFrame = 0;

  const ui = createUI({
    onStart: startFlight,
    onNextLevel: goToNextLevel,
    onPause: togglePause,
    onRestart: restartFlight,
    onLevelChange: changeLevel,
    onSoundToggle: (enabled) => sound.setEnabled(enabled)
  });

  const controls = createControls({
    onPause: togglePause,
    onRestart: restartFlight,
    onOverlayAction: () => {
      if (!ui.isOverlayVisible()) return false;
      startFlight();
      return true;
    }
  });

  function startFlight() {
    if (flight.status === 'flying' && paused) {
      paused = false;
      ui.setPaused(false);
      return;
    }
    flight = createFlight(getLevel(ui.selectedLevel));
    flight.status = 'flying';
    paused = false;
    renderer.resetParticles();
    ui.setPaused(false);
    ui.setLevel(flight.level);
    ui.setOverlay({ visible: false, eyebrow: '', title: '', copy: '', button: 'Start the ride' });
    sound.unlock();
    sound.playStart();
  }

  function restartFlight() {
    if (flight.status === 'ready') return;
    startFlight();
  }

  function goToNextLevel() {
    const next = getNextLevel(flight.level.id);
    if (!next) return;
    ui.setLevel(next);
    startFlight();
  }

  function changeLevel(id) {
    flight = createFlight(getLevel(id));
    paused = false;
    renderer.resetParticles();
    ui.setPaused(false);
    ui.setLevel(flight.level);
    ui.update(flight, controls.getInput());
    ui.setOverlay({
      visible: true,
      eyebrow: `${flight.level.difficulty} • ${flight.level.elevation}`,
      title: 'Find your<br><span>balance.</span>',
      copy: flight.level.subtitle,
      button: 'Start the ride'
    });
  }

  function togglePause() {
    if (flight.status !== 'flying') return;
    paused = !paused;
    ui.setPaused(paused);
    if (paused) sound.silenceAmbient();
  }

  function finishFlight() {
    sound.silenceAmbient();
    const avgStability = getAverageStability(flight);
    const peakTilt = (flight.maxTilt * 180) / Math.PI;

    if (flight.status === 'complete') {
      const record = ui.recordFlightResult(flight);
      const stars = calculateStars(flight);
      const nextLevel = getNextLevel(flight.level.id);
      renderer.spawnCelebration();
      sound.playVictory();
      ui.setOverlay({
        visible: true,
        eyebrow: `ROUTE COMPLETE • ${stars} ${stars === 1 ? 'STAR' : 'STARS'}`,
        title: 'You made<br><span>the summit.</span>',
        copy: `Smooth crossing over ${flight.level.name} in ${formatTime(flight.elapsed)}.`,
        button: 'Fly again',
        showNextLevel: Boolean(nextLevel),
        stats: {
          stars,
          avgStability,
          peakTilt,
          score: flight.score,
          bestScore: (record && record.score) || flight.score
        }
      });
    } else if (flight.status === 'crashed') {
      sound.playCrash();
      ui.setOverlay({
        visible: true,
        eyebrow: 'CABIN SWAY LIMIT EXCEEDED',
        title: 'The wind<br><span>won this round.</span>',
        copy: `You reached ${Math.round(flight.progress * 100)}% of ${flight.level.name}. Counter-steer earlier or hold Space for Gyro dampening.`,
        button: 'Try again',
        stats: {
          stars: 0,
          avgStability,
          peakTilt,
          score: flight.score,
          bestScore: ui.getBestScore(flight.level.id)
        }
      });
    }
  }

  function resizeCanvas() {
    const bounds = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(bounds.width * dpr));
    canvas.height = Math.max(1, Math.round(bounds.height * dpr));
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderer.draw(flight, 0, 0);
  }

  function frame(timestamp) {
    const dt = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.05) : 0;
    lastFrame = timestamp;
    const input = controls.getInput();

    if (!paused) {
      const prevCrossedCount = flight.crossedTowers.size;
      updateFlight(flight, input, dt);
      if (flight.crossedTowers.size > prevCrossedCount) {
        sound.playPylonClick();
      }
      sound.updateAmbient(flight, timestamp / 1000);
    }

    renderer.draw(flight, timestamp / 1000, paused ? 0 : dt);
    ui.update(flight, input);

    if (flight.status === 'complete' || flight.status === 'crashed') {
      finishFlight();
      flight.status = 'result';
    }
    requestAnimationFrame(frame);
  }

  function formatTime(seconds) {
    const total = Math.floor(seconds);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function drawRoundedRect(ctx, x, y, width, height, radius) {
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, radius);
      return;
    }
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  /* ------------------------------------------------------------------------ */
  /* Procedural Web Audio Sound Engine                                        */
  /* ------------------------------------------------------------------------ */
  function createSoundEngine() {
    let enabled = true;
    let audioCtx = null;
    let windGain = null;
    let windFilter = null;
    let gyroGain = null;
    let lastWarnAt = 0;

    function ensureContext() {
      if (!enabled) return null;
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
        setupAmbientNodes();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }

    function setupAmbientNodes() {
      const bufferSize = audioCtx.sampleRate * 2;
      const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      windFilter = audioCtx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 1.6;

      windGain = audioCtx.createGain();
      windGain.gain.value = 0;

      noise.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(audioCtx.destination);
      noise.start();

      const osc = audioCtx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 132;
      gyroGain = audioCtx.createGain();
      gyroGain.gain.value = 0;
      osc.connect(gyroGain);
      gyroGain.connect(audioCtx.destination);
      osc.start();
    }

    function playTone(frequency, duration, type = 'sine', volume = 0.04, delay = 0) {
      const ctx = ensureContext();
      if (!ctx) return;
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    function silenceAmbient() {
      if (!audioCtx || !windGain || !gyroGain) return;
      const now = audioCtx.currentTime;
      windGain.gain.setTargetAtTime(0, now, 0.08);
      gyroGain.gain.setTargetAtTime(0, now, 0.06);
    }

    return {
      unlock() {
        ensureContext();
      },
      setEnabled(next) {
        enabled = next;
        if (!enabled) {
          silenceAmbient();
        } else {
          ensureContext();
        }
      },
      silenceAmbient,
      playStart() {
        playTone(440, 0.1, 'sine', 0.04, 0);
        playTone(587.33, 0.14, 'sine', 0.035, 0.07);
      },
      playPylonClick() {
        playTone(210, 0.06, 'triangle', 0.03);
      },
      playVictory() {
        playTone(523.25, 0.16, 'sine', 0.045, 0);
        playTone(659.25, 0.16, 'sine', 0.045, 0.09);
        playTone(783.99, 0.24, 'sine', 0.05, 0.18);
      },
      playCrash() {
        playTone(170, 0.22, 'sawtooth', 0.045, 0);
        playTone(115, 0.3, 'triangle', 0.05, 0.08);
      },
      updateAmbient(currentFlight, timeSec) {
        if (!enabled || !audioCtx || !windGain || !gyroGain) return;
        if (currentFlight.status !== 'flying') {
          silenceAmbient();
          return;
        }
        const now = audioCtx.currentTime;
        const windNorm = Math.min(1, currentFlight.wind / 78);
        windFilter.frequency.setTargetAtTime(240 + windNorm * 680, now, 0.12);
        windGain.gain.setTargetAtTime(0.008 + windNorm * 0.045, now, 0.12);
        gyroGain.gain.setTargetAtTime(currentFlight.gyroActive ? 0.025 : 0, now, 0.05);

        if (getStability(currentFlight) < 34 && timeSec - lastWarnAt > 0.75) {
          lastWarnAt = timeSec;
          playTone(740, 0.07, 'sine', 0.025);
        }
      }
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Modular HTML5 Canvas Scene Renderer                                      */
  /* ------------------------------------------------------------------------ */
  function createSceneRenderer(targetCanvas, ctx, { reducedMotion: noMotion }) {
    const motes = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 97) % 100) / 100,
      y: ((i * 53) % 85) / 100,
      size: 1 + (i % 3) * 0.6,
      speed: 0.03 + (i % 5) * 0.014
    }));

    const clouds = Array.from({ length: 5 }, (_, i) => ({
      x: i * 0.24,
      y: 0.14 + (i % 3) * 0.09,
      width: 110 + (i % 3) * 45,
      speed: 0.007 + (i % 2) * 0.004
    }));

    let celebrationParticles = [];

    function cablePoint(w, h, progress, level) {
      const x = w * (0.08 + 0.84 * progress);
      const linearY = h * (0.74 - 0.4 * progress);
      const sagOffset = getCableSagOffset(progress, level.towers, level.sag) * h;
      return { x, y: linearY + sagOffset };
    }

    function cableSlopeAngle(w, h, progress, level) {
      const eps = 0.004;
      const p0 = cablePoint(w, h, Math.max(0, progress - eps), level);
      const p1 = cablePoint(w, h, Math.min(1, progress + eps), level);
      return Math.atan2(p1.y - p0.y, p1.x - p0.x);
    }

    function terrainY(w, h, x) {
      const t = x / w;
      if (t < 0.16) return h * (0.85 - (t / 0.16) * 0.14);
      if (t < 0.36) return h * (0.71 + ((t - 0.16) / 0.2) * 0.08);
      if (t < 0.6) return h * (0.79 - ((t - 0.36) / 0.24) * 0.17);
      if (t < 0.82) return h * (0.62 + ((t - 0.6) / 0.22) * 0.08);
      return h * (0.7 - ((t - 0.82) / 0.18) * 0.17);
    }

    function drawSky(w, h, palette) {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, palette.skyTop);
      sky.addColorStop(0.55, palette.skyMid);
      sky.addColorStop(1, palette.skyHorizon);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      const sunX = w * 0.78;
      const sunY = h * 0.21;
      const radius = Math.min(w, h) * 0.19;
      const glow = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, radius);
      glow.addColorStop(0, palette.celestialGlow);
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.celestial;
      ctx.beginPath();
      ctx.arc(sunX, sunY, Math.max(15, w * 0.018), 0, Math.PI * 2);
      ctx.fill();
    }

    function drawClouds(w, h, dt, windForce) {
      const driftDir = Math.sign(windForce) || 1;
      const driftSpeed = 1 + Math.abs(windForce) * 2.2;
      ctx.save();
      ctx.fillStyle = 'rgba(235, 246, 244, 0.07)';
      clouds.forEach((cloud) => {
        if (!noMotion && dt > 0) {
          cloud.x = (cloud.x + dt * cloud.speed * driftDir * driftSpeed + 1.3) % 1.3;
        }
        const cx = (cloud.x - 0.15) * w;
        const cy = cloud.y * h;
        ctx.beginPath();
        ctx.ellipse(cx, cy, cloud.width * 0.5, 14, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - cloud.width * 0.22, cy + 4, cloud.width * 0.3, 10, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + cloud.width * 0.24, cy + 3, cloud.width * 0.32, 11, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    function drawMountainLayer(w, h, peaks, baseY, color, snowColor, parallaxX) {
      ctx.save();
      ctx.translate(parallaxX, 0);
      ctx.beginPath();
      ctx.moveTo(-40, h);
      peaks.forEach((ratio, index) => {
        const x = -40 + (index / (peaks.length - 1)) * (w + 80);
        const y = baseY - ratio * h;
        ctx.lineTo(x, y);
      });
      ctx.lineTo(w + 40, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

      ctx.fillStyle = snowColor;
      for (let i = 1; i < peaks.length - 1; i += 2) {
        const px = -40 + (i / (peaks.length - 1)) * (w + 80);
        const py = baseY - peaks[i] * h;
        const capH = Math.max(12, peaks[i] * h * 0.18);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - capH * 1.15, py + capH);
        ctx.lineTo(px - capH * 0.25, py + capH * 0.72);
        ctx.lineTo(px + capH * 0.25, py + capH * 0.92);
        ctx.lineTo(px + capH * 1.15, py + capH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    function drawSlopeAndPines(w, h, palette, windForce, time) {
      const steps = 28;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * w;
        ctx.lineTo(x, terrainY(w, h, x));
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = palette.slope;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * w;
        const y = terrainY(w, h, x);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(221, 232, 215, 0.16)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const count = Math.ceil(w / 34);
      const sway = noMotion ? 0 : windForce * 3.5 + Math.sin(time * 2.2) * 0.9;
      for (let i = 0; i < count; i++) {
        const x = (i / count) * w + 10;
        const y = terrainY(w, h, x) + 12 + ((i * 19) % 24);
        const size = 9 + ((i * 11) % 16);
        const color = i % 2 === 0 ? palette.pineDark : palette.pineLight;
        ctx.fillStyle = '#3c362c';
        ctx.fillRect(x - 1, y - 3, 2, size * 0.25);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x + sway, y - size * 1.55);
        ctx.lineTo(x - size * 0.52, y);
        ctx.lineTo(x + size * 0.52, y);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawStationsAndCable(w, h, currentFlight, time) {
      const level = currentFlight.level;
      const start = cablePoint(w, h, 0, level);
      const end = cablePoint(w, h, 1, level);

      (level.towers ?? [0.23, 0.78]).forEach((at) => {
        const top = cablePoint(w, h, at, level);
        const groundY = Math.max(top.y + 42, terrainY(w, h, top.x) + 10);

        ctx.strokeStyle = 'rgba(24, 44, 48, 0.88)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(top.x - 4, top.y + 3);
        ctx.lineTo(top.x - 12, groundY);
        ctx.moveTo(top.x + 4, top.y + 3);
        ctx.lineTo(top.x + 12, groundY);
        ctx.stroke();

        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(182, 212, 210, 0.22)';
        const rungs = 4;
        for (let r = 0; r < rungs; r++) {
          const t0 = r / rungs;
          const t1 = (r + 1) / rungs;
          const y0 = top.y + 6 + t0 * (groundY - top.y - 6);
          const y1 = top.y + 6 + t1 * (groundY - top.y - 6);
          const w0 = 4 + t0 * 8;
          const w1 = 4 + t1 * 8;
          ctx.beginPath();
          ctx.moveTo(top.x - w0, y0);
          ctx.lineTo(top.x + w1, y1);
          ctx.moveTo(top.x + w0, y0);
          ctx.lineTo(top.x - w1, y1);
          ctx.stroke();
        }

        ctx.strokeStyle = '#cfe2dc';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(top.x - 13, top.y + 1);
        ctx.lineTo(top.x + 13, top.y + 1);
        ctx.stroke();

        ctx.fillStyle = '#182f35';
        ctx.strokeStyle = '#9ac6be';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(top.x, top.y + 1, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      [
        { pt: start, isSummit: false },
        { pt: end, isSummit: true }
      ].forEach(({ pt, isSummit }) => {
        const deckY = pt.y + 42;
        const groundY = Math.max(deckY + 24, terrainY(w, h, pt.x) + 12);

        ctx.fillStyle = '#193239';
        ctx.fillRect(pt.x - 24, deckY, 48, groundY - deckY);
        ctx.fillStyle = '#2b4d55';
        ctx.fillRect(pt.x - 28, deckY - 5, 56, 7);

        ctx.strokeStyle = '#89b4b0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x, deckY - 5);
        ctx.stroke();

        if (isSummit) {
          const wave = noMotion ? 0 : Math.sin(time * 5 + currentFlight.windForce * 2) * 3;
          ctx.fillStyle = currentFlight.progress >= 0.99 ? '#83e1c0' : '#ffbf78';
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y - 26);
          ctx.lineTo(pt.x + 16, pt.y - 21 + wave);
          ctx.lineTo(pt.x, pt.y - 15);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#d8eae4';
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(pt.x, pt.y - 27);
          ctx.stroke();
        }
      });

      const segments = 64;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(231, 238, 228, 0.8)';
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const p = cablePoint(w, h, i / segments, level);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();

      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(14, 30, 34, 0.72)';
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const p = cablePoint(w, h, i / segments, level);
        if (i === 0) ctx.moveTo(p.x, p.y + 3);
        else ctx.lineTo(p.x, p.y + 3);
      }
      ctx.stroke();
    }

    function drawGustZones(w, h, currentFlight, time) {
      currentFlight.level.gusts.forEach((gust) => {
        const point = cablePoint(w, h, gust.at, currentFlight.level);
        const dir = Math.sign(gust.strength) || 1;
        const dist = Math.abs(currentFlight.progress - gust.at);
        const isNear = dist < 0.11;
        const pulse = noMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.5);

        const grad = ctx.createRadialGradient(point.x, point.y - 10, 4, point.x, point.y - 10, 36);
        grad.addColorStop(0, `rgba(255, 191, 120, ${isNear ? 0.24 : 0.11})`);
        grad.addColorStop(1, 'rgba(255, 191, 120, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(point.x, point.y - 10, 36, 0, Math.PI * 2);
        ctx.fill();

        const markerY = point.y - 26;
        ctx.fillStyle = isNear ? 'rgba(255, 209, 148, 0.95)' : 'rgba(255, 191, 120, 0.75)';
        ctx.beginPath();
        ctx.arc(point.x, markerY, isNear ? 3 + pulse * 1.4 : 2.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 205, 145, ${isNear ? 0.75 : 0.4})`;
        ctx.lineWidth = 1.4;
        for (let k = -1; k <= 1; k += 2) {
          const yOff = markerY + k * 7;
          const shift = noMotion ? 0 : (time * 24 * dir) % 10;
          ctx.beginPath();
          ctx.moveTo(point.x - 7 * dir + shift * 0.4, yOff);
          ctx.lineTo(point.x + 6 * dir + shift * 0.4, yOff);
          ctx.lineTo(point.x + 2 * dir + shift * 0.4, yOff - 2.5);
          ctx.stroke();
        }
      });
    }

    function drawWindAndParticles(w, h, currentFlight, dt) {
      const dir = Math.sign(currentFlight.windForce) || 1;
      const speedScale = 1 + Math.abs(currentFlight.windForce) * 4.5;

      ctx.save();
      motes.forEach((m, idx) => {
        if (!noMotion && dt > 0) {
          m.x = (m.x + dt * m.speed * dir * speedScale + 1) % 1;
          m.y = (m.y + dt * 0.012 + 1) % 0.9;
        }
        const px = m.x * w;
        const py = m.y * h;
        const streakLen = Math.min(34, 4 + currentFlight.wind * 0.42);

        if (idx % 3 === 0 && currentFlight.wind > 8) {
          ctx.strokeStyle = `rgba(222, 242, 234, ${0.08 + currentFlight.wind / 320})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + streakLen * dir, py - 1.5);
          ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(244, 248, 238, 0.18)';
          ctx.beginPath();
          ctx.arc(px, py, m.size, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      if (celebrationParticles.length) {
        for (let i = celebrationParticles.length - 1; i >= 0; i--) {
          const p = celebrationParticles[i];
          if (!noMotion && dt > 0) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 120 * dt;
            p.life -= dt;
          }
          if (p.life <= 0) {
            celebrationParticles.splice(i, 1);
            continue;
          }
          ctx.fillStyle = p.color;
          ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
          ctx.fillRect(p.x * w, p.y * h, 4, 4);
        }
      }
      ctx.restore();
    }

    function drawCabin(w, h, currentFlight, time) {
      const cable = cablePoint(w, h, currentFlight.progress, currentFlight.level);
      const slopeAngle = cableSlopeAngle(w, h, currentFlight.progress, currentFlight.level);
      const angle = currentFlight.angle;
      const stability = getStability(currentFlight);
      const microSway = currentFlight.status === 'flying' && !noMotion ? Math.sin(time * 2.1) * 0.008 : 0;
      const totalTilt = angle + microSway;

      const length = Math.max(36, Math.min(50, h * 0.078));
      const cabinW = Math.max(38, Math.min(52, w * 0.068));
      const cabinH = cabinW * 0.72;

      const pivotX = cable.x;
      const pivotY = cable.y + 1;
      const cabinX = pivotX + Math.sin(totalTilt) * length;
      const cabinY = pivotY + Math.cos(totalTilt) * length;

      ctx.save();

      ctx.save();
      ctx.translate(pivotX, pivotY);
      ctx.rotate(slopeAngle);
      ctx.fillStyle = '#dae2d5';
      ctx.fillRect(-10, -4, 20, 4);
      ctx.fillStyle = '#1b3136';
      [-6, 6].forEach((wx) => {
        ctx.beginPath();
        ctx.arc(wx, -1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      ctx.strokeStyle = '#334d50';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY + 2);
      ctx.lineTo(cabinX, cabinY - cabinH * 0.42);
      ctx.stroke();

      ctx.translate(cabinX, cabinY);
      ctx.rotate(totalTilt);

      if (currentFlight.gyroActive) {
        const pulse = noMotion ? 1 : 0.85 + Math.sin(time * 18) * 0.15;
        ctx.strokeStyle = `rgba(131, 225, 192, ${0.42 * pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, cabinW * 0.78, cabinH * 0.88, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(8, 20, 24, 0.25)';
      ctx.beginPath();
      ctx.ellipse(0, cabinH * 0.78, cabinW * 0.62, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      drawRoundedRect(ctx, -cabinW / 2, -cabinH / 2, cabinW, cabinH, 6);
      ctx.fillStyle = '#b7decf';
      ctx.fill();
      ctx.strokeStyle = '#eaf5e4';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      drawRoundedRect(ctx, -cabinW * 0.36, -cabinH * 0.31, cabinW * 0.72, cabinH * 0.44, 3);
      ctx.fillStyle = '#2f5456';
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 226, 173, 0.28)';
      ctx.fillRect(-cabinW * 0.28, -cabinH * 0.22, cabinW * 0.56, cabinH * 0.26);
      ctx.fillStyle = 'rgba(224, 242, 223, 0.65)';
      ctx.fillRect(-cabinW * 0.3, -cabinH * 0.24, cabinW * 0.22, cabinH * 0.08);

      ctx.fillStyle = '#e8b779';
      ctx.fillRect(-cabinW * 0.29, cabinH * 0.29, cabinW * 0.58, 2.2);

      ctx.save();
      ctx.translate(0, cabinH * 0.5);
      ctx.rotate(currentFlight.gyroSpin);
      ctx.strokeStyle = currentFlight.gyroActive ? '#83e1c0' : 'rgba(131, 225, 192, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 1.4);
      ctx.stroke();
      ctx.restore();

      if (currentFlight.status === 'flying' && stability < 45) {
        const blink = noMotion || Math.sin(time * 14) > 0;
        if (blink) {
          ctx.fillStyle = '#ff7d6b';
          ctx.beginPath();
          ctx.arc(0, -cabinH / 2 - 3, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    return {
      resetParticles() {
        celebrationParticles = [];
      },
      spawnCelebration() {
        if (noMotion) return;
        const colors = ['#83e1c0', '#ffbf78', '#eaf3f5', '#9dc8df'];
        for (let i = 0; i < 28; i++) {
          const angle = (i / 28) * Math.PI * 2;
          const speed = 0.08 + Math.random() * 0.2;
          celebrationParticles.push({
            x: 0.92,
            y: 0.34,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 0.14,
            life: 1.4,
            maxLife: 1.4,
            color: colors[i % colors.length]
          });
        }
      },
      draw(currentFlight, time, dt) {
        const w = targetCanvas.clientWidth;
        const h = targetCanvas.clientHeight;
        if (!w || !h) return;

        const palette = currentFlight.level.palette;
        const stability = getStability(currentFlight);

        ctx.save();
        if (!noMotion && currentFlight.status === 'flying' && (stability < 32 || currentFlight.towerBump > 0.2)) {
          const intensity = stability < 32 ? 1.8 : currentFlight.towerBump * 2;
          ctx.translate((Math.random() - 0.5) * intensity, (Math.random() - 0.5) * intensity);
        }

        drawSky(w, h, palette);
        drawClouds(w, h, dt, currentFlight.windForce);

        const p = currentFlight.progress;
        drawMountainLayer(
          w,
          h,
          [0.09, 0.25, 0.13, 0.32, 0.18, 0.29, 0.11],
          h * 0.56,
          palette.mountainFar,
          palette.snowCap,
          -p * 12
        );
        drawMountainLayer(
          w,
          h,
          [0.22, 0.43, 0.2, 0.5, 0.27, 0.41, 0.18],
          h * 0.7,
          palette.mountainMid,
          palette.snowCap,
          -p * 24
        );
        drawMountainLayer(
          w,
          h,
          [0.14, 0.55, 0.28, 0.62, 0.19, 0.54, 0.31],
          h * 0.79,
          palette.mountainNear,
          palette.snowCap,
          -p * 36
        );

        drawSlopeAndPines(w, h, palette, currentFlight.windForce, time);
        drawStationsAndCable(w, h, currentFlight, time);
        drawGustZones(w, h, currentFlight, time);
        drawWindAndParticles(w, h, currentFlight, dt);
        drawCabin(w, h, currentFlight, time);

        if (currentFlight.status === 'crashed' || (currentFlight.status === 'flying' && stability < 28)) {
          ctx.fillStyle = `rgba(255, 108, 91, ${currentFlight.status === 'crashed' ? 0.14 : 0.05})`;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.restore();
      }
    };
  }

  ui.setLevel(flight.level);
  ui.update(flight, controls.getInput());
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  requestAnimationFrame(frame);
})(window);
