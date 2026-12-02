/**
 * Main game loop, consistent state-machine controller, procedural audio engine,
 * and 2D side-view mountain aerial tramway Canvas renderer.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});
  const { getLevel, getNextLevel } = GyroCable.Levels;
  const {
    GAME_STATES,
    calculateStars,
    createSimulation,
    getAverageStability,
    getCableOffset,
    getStability,
    stepSimulation,
    transitionState
  } = GyroCable.Physics;
  const { createControls } = GyroCable.Controls;
  const { createUI } = GyroCable.UI;

  const canvas = document.getElementById('game-canvas');
  const context = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const sound = createSoundEngine();
  const renderer = createSceneRenderer(canvas, context, { reducedMotion });

  let sim = createSimulation(getLevel('first-ridge'));
  let endStateHandled = false;
  let lastFrame = 0;

  const ui = createUI({
    onStart: startRun,
    onNextLevel: goToNextLevel,
    onPause: togglePause,
    onRestart: restartRun,
    onLevelChange: changeLevel,
    onSoundToggle: (enabled) => sound.setEnabled(enabled)
  });

  const controls = createControls({
    onPause: togglePause,
    onRestart: restartRun,
    onOverlayAction: () => {
      if (!ui.isOverlayVisible()) return false;
      startRun();
      return true;
    }
  });

  function launchFreshRun() {
    sim = createSimulation(getLevel(ui.selectedLevel));
    transitionState(sim, GAME_STATES.PLAYING);
    endStateHandled = false;
    renderer.resetParticles();
    ui.setPaused(false);
    ui.setLevel(sim.level);
    ui.setOverlay({ visible: false, eyebrow: '', title: '', copy: '', button: 'Launch tramway' });
    sound.unlock();
    sound.playStart();
  }

  function startRun() {
    if (sim.state === GAME_STATES.PAUSED) {
      transitionState(sim, GAME_STATES.PLAYING);
      ui.setPaused(false);
      return;
    }
    launchFreshRun();
  }

  function restartRun() {
    if (sim.state === GAME_STATES.READY) return;
    launchFreshRun();
  }

  function goToNextLevel() {
    const next = getNextLevel(sim.level.id);
    if (!next) return;
    ui.setLevel(next);
    startRun();
  }

  function changeLevel(id) {
    sim = createSimulation(getLevel(id));
    endStateHandled = false;
    renderer.resetParticles();
    ui.setPaused(false);
    ui.setLevel(sim.level);
    ui.update(sim, controls.getInput());
    ui.setOverlay({
      visible: true,
      eyebrow: `${sim.level.difficulty} • ${sim.level.elevation}`,
      title: 'Stabilize the<br><span>tramway.</span>',
      copy: sim.level.subtitle,
      button: 'Launch tramway'
    });
  }

  function togglePause() {
    if (sim.state === GAME_STATES.PLAYING) {
      transitionState(sim, GAME_STATES.PAUSED);
      ui.setPaused(true);
      sound.silenceAmbient();
    } else if (sim.state === GAME_STATES.PAUSED) {
      transitionState(sim, GAME_STATES.PLAYING);
      ui.setPaused(false);
    }
  }

  function handleEndState() {
    if (endStateHandled) return;
    endStateHandled = true;
    sound.silenceAmbient();

    const avgStability = getAverageStability(sim);
    const peakTilt = (sim.maxTilt * 180) / Math.PI;

    if (sim.state === GAME_STATES.WON) {
      const record = ui.recordRunResult(sim);
      const stars = calculateStars(sim);
      const nextLevel = getNextLevel(sim.level.id);
      renderer.spawnCelebration();
      sound.playVictory();
      ui.setOverlay({
        visible: true,
        eyebrow: `SUMMIT REACHED • ${stars} ${stars === 1 ? 'STAR' : 'STARS'}`,
        title: 'Tramway<br><span>stabilized.</span>',
        copy: `You safely docked at ${sim.level.name} summit in ${formatTime(sim.elapsed)} with ${avgStability}% average stability.`,
        button: 'Ride again',
        showNextLevel: Boolean(nextLevel),
        stats: {
          stars,
          avgStability,
          peakTilt,
          score: sim.score,
          bestScore: (record && record.score) || sim.score
        }
      });
    } else if (sim.state === GAME_STATES.LOST) {
      sound.playCrash();
      ui.setOverlay({
        visible: true,
        eyebrow: 'PLATFORM STABILITY LOST',
        title: 'Tramway<br><span>capsized.</span>',
        copy: `${sim.loseReason || 'Tilt exceeded safe limits.'} Reached ${Math.round(sim.progress * 100)}% of ${sim.level.name}.`,
        button: 'Retry route',
        stats: {
          stars: 0,
          avgStability,
          peakTilt,
          score: sim.score,
          bestScore: ui.getBestScore(sim.level.id)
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
    renderer.draw(sim, 0, 0);
  }

  function frame(timestamp) {
    const dt = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.05) : 0;
    lastFrame = timestamp;
    const input = controls.getInput();

    if (sim.state === GAME_STATES.PLAYING) {
      const prevTowers = sim.crossedTowers.size;
      const prevJolts = sim.triggeredJolts.size;

      stepSimulation(sim, input, dt);

      if (sim.triggeredJolts.size > prevJolts) {
        sound.playJolt();
      } else if (sim.crossedTowers.size > prevTowers) {
        sound.playPylonClick();
      }
      sound.updateAmbient(sim, timestamp / 1000);
    }

    const renderDt = sim.state === GAME_STATES.PAUSED ? 0 : dt;
    renderer.draw(sim, timestamp / 1000, renderDt);
    ui.update(sim, input);

    if (sim.state === GAME_STATES.WON || sim.state === GAME_STATES.LOST) {
      handleEndState();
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
    let gyroOsc = null;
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

      gyroOsc = audioCtx.createOscillator();
      gyroOsc.type = 'triangle';
      gyroOsc.frequency.value = 118;
      gyroGain = audioCtx.createGain();
      gyroGain.gain.value = 0;
      gyroOsc.connect(gyroGain);
      gyroGain.connect(audioCtx.destination);
      gyroOsc.start();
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
        if (!enabled) silenceAmbient();
        else ensureContext();
      },
      silenceAmbient,
      playStart() {
        playTone(440, 0.1, 'sine', 0.04, 0);
        playTone(587.33, 0.14, 'sine', 0.035, 0.07);
      },
      playPylonClick() {
        playTone(215, 0.05, 'triangle', 0.028);
      },
      playJolt() {
        playTone(135, 0.14, 'sawtooth', 0.048, 0);
        playTone(88, 0.18, 'triangle', 0.05, 0.02);
      },
      playVictory() {
        playTone(523.25, 0.16, 'sine', 0.045, 0);
        playTone(659.25, 0.16, 'sine', 0.045, 0.09);
        playTone(783.99, 0.24, 'sine', 0.05, 0.18);
      },
      playCrash() {
        playTone(170, 0.22, 'sawtooth', 0.045, 0);
        playTone(110, 0.32, 'triangle', 0.05, 0.08);
      },
      updateAmbient(currentSim, timeSec) {
        if (!enabled || !audioCtx || !windGain || !gyroGain) return;
        if (currentSim.state !== GAME_STATES.PLAYING) {
          silenceAmbient();
          return;
        }
        const now = audioCtx.currentTime;
        const windNorm = Math.min(1, currentSim.windSpeed / 82);
        windFilter.frequency.setTargetAtTime(240 + windNorm * 680, now, 0.12);
        windGain.gain.setTargetAtTime(0.008 + windNorm * 0.045, now, 0.12);

        gyroOsc.frequency.setTargetAtTime(95 + (currentSim.gyroRpm / 9400) * 110, now, 0.08);
        gyroGain.gain.setTargetAtTime(currentSim.gyroActive ? 0.024 : 0.004, now, 0.06);

        if (getStability(currentSim) < 34 && timeSec - lastWarnAt > 0.75) {
          lastWarnAt = timeSec;
          playTone(740, 0.07, 'sine', 0.025);
        }
      }
    };
  }

  /* ------------------------------------------------------------------------ */
  /* 2D Side-View Mountain Aerial Tramway Canvas Renderer                     */
  /* ------------------------------------------------------------------------ */
  function createSceneRenderer(targetCanvas, ctx, { reducedMotion: noMotion }) {
    const motes = Array.from({ length: 30 }, (_, i) => ({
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

    function cablePoint(w, h, progress, currentSim) {
      const level = currentSim.level;
      const x = w * (0.08 + 0.84 * progress);
      const linearY = h * (0.74 - 0.4 * progress);
      const swayOffset = getCableOffset(progress, level.towers, level.sag, currentSim.cableSway) * h;
      return { x, y: linearY + swayOffset };
    }

    function cableSlopeAngle(w, h, progress, currentSim) {
      const eps = 0.004;
      const p0 = cablePoint(w, h, Math.max(0, progress - eps), currentSim);
      const p1 = cablePoint(w, h, Math.min(1, progress + eps), currentSim);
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

    function drawStationsAndCable(w, h, currentSim, time) {
      const level = currentSim.level;
      const start = cablePoint(w, h, 0, currentSim);
      const end = cablePoint(w, h, 1, currentSim);

      (level.towers || [0.25, 0.75]).forEach((at) => {
        const top = cablePoint(w, h, at, currentSim);
        const groundY = Math.max(top.y + 44, terrainY(w, h, top.x) + 10);

        ctx.strokeStyle = 'rgba(24, 44, 48, 0.9)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(top.x - 4, top.y + 3);
        ctx.lineTo(top.x - 12, groundY);
        ctx.moveTo(top.x + 4, top.y + 3);
        ctx.lineTo(top.x + 12, groundY);
        ctx.stroke();

        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(182, 212, 210, 0.22)';
        for (let r = 0; r < 4; r++) {
          const t0 = r / 4;
          const t1 = (r + 1) / 4;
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

      // Base & Summit tramway terminals
      [
        { pt: start, isSummit: false },
        { pt: end, isSummit: true }
      ].forEach(({ pt, isSummit }) => {
        const deckY = pt.y + 44;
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
          const wave = noMotion ? 0 : Math.sin(time * 5 + currentSim.crosswindForce * 2) * 3;
          ctx.fillStyle = currentSim.state === GAME_STATES.WON ? '#83e1c0' : '#ffbf78';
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

      // Primary track cable (reflects catenary sag + live harmonic cable sway)
      const segments = 68;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(231, 238, 228, 0.85)';
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const p = cablePoint(w, h, i / segments, currentSim);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();

      // Secondary haul cable
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(14, 30, 34, 0.72)';
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const p = cablePoint(w, h, i / segments, currentSim);
        if (i === 0) ctx.moveTo(p.x, p.y + 4);
        else ctx.lineTo(p.x, p.y + 4);
      }
      ctx.stroke();
    }

    function drawHazards(w, h, currentSim, time) {
      // Crosswind Gust Zones
      (currentSim.level.gusts || []).forEach((gust) => {
        const point = cablePoint(w, h, gust.at, currentSim);
        const dir = Math.sign(gust.strength) || 1;
        const dist = Math.abs(currentSim.progress - gust.at);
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

        ctx.strokeStyle = `rgba(255, 205, 145, ${isNear ? 0.78 : 0.42})`;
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

      // External Jolt Markers (diamond warning markers along cable)
      (currentSim.level.jolts || []).forEach((jolt, idx) => {
        const triggered = currentSim.triggeredJolts.has(idx);
        const point = cablePoint(w, h, jolt.at, currentSim);
        const dist = jolt.at - currentSim.progress;
        const isUpcoming = !triggered && dist > 0 && dist < 0.12;
        const y = point.y - 14;

        ctx.save();
        ctx.translate(point.x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = triggered
          ? 'rgba(255, 139, 121, 0.22)'
          : isUpcoming
            ? 'rgba(255, 122, 102, 0.95)'
            : 'rgba(255, 139, 121, 0.65)';
        const size = isUpcoming ? 5.5 : 4.2;
        ctx.fillRect(-size / 2, -size / 2, size, size);
        ctx.restore();
      });
    }

    function drawWindAndParticles(w, h, currentSim, dt) {
      const dir = Math.sign(currentSim.crosswindForce) || 1;
      const speedScale = 1 + Math.abs(currentSim.crosswindForce) * 4.5;

      ctx.save();
      motes.forEach((m, idx) => {
        if (!noMotion && dt > 0) {
          m.x = (m.x + dt * m.speed * dir * speedScale + 1) % 1;
          m.y = (m.y + dt * 0.012 + 1) % 0.9;
        }
        const px = m.x * w;
        const py = m.y * h;
        const streakLen = Math.min(36, 4 + currentSim.windSpeed * 0.42);

        if (idx % 3 === 0 && currentSim.windSpeed > 8) {
          ctx.strokeStyle = `rgba(222, 242, 234, ${0.09 + currentSim.windSpeed / 300})`;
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

    function drawTramway(w, h, currentSim, time) {
      const cable = cablePoint(w, h, currentSim.progress, currentSim);
      const slopeAngle = cableSlopeAngle(w, h, currentSim.progress, currentSim);
      const stability = getStability(currentSim);
      const microSway = currentSim.state === GAME_STATES.PLAYING && !noMotion ? Math.sin(time * 2.1) * 0.006 : 0;
      const tilt = currentSim.angle + microSway;

      const armLength = Math.max(38, Math.min(52, h * 0.082));
      const deckW = Math.max(44, Math.min(58, w * 0.075));
      const deckH = deckW * 0.64;

      const pivotX = cable.x;
      const pivotY = cable.y + 1;
      const platformX = pivotX + Math.sin(tilt) * armLength;
      const platformY = pivotY + Math.cos(tilt) * armLength;

      ctx.save();

      // 1. Downward Gravity Direction reference plumb-line (g ↓)
      ctx.save();
      ctx.strokeStyle = 'rgba(157, 200, 223, 0.42)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY + 6);
      ctx.lineTo(pivotX, pivotY + armLength + deckH * 0.92);
      ctx.stroke();
      ctx.setLineDash([]);
      const arrowY = pivotY + armLength + deckH * 0.92;
      ctx.fillStyle = 'rgba(157, 200, 223, 0.72)';
      ctx.beginPath();
      ctx.moveTo(pivotX, arrowY + 4);
      ctx.lineTo(pivotX - 3.5, arrowY - 2);
      ctx.lineTo(pivotX + 3.5, arrowY - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 2. External jolt shockwave ring at the cable-sheave
      if (currentSim.activeJolt && !noMotion) {
        const t = Math.max(0, 1 - currentSim.activeJolt.timer / 1.35);
        const shockRadius = 10 + t * 28;
        ctx.strokeStyle = `rgba(255, 139, 121, ${(1 - t) * 0.85})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pivotX, pivotY, shockRadius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3. Cable-Sheave Carriage & Mounted Gyroscope Assembly
      ctx.save();
      ctx.translate(pivotX, pivotY);
      ctx.rotate(slopeAngle);
      ctx.fillStyle = '#dce5d8';
      ctx.fillRect(-13, -5, 26, 4.5);

      // Twin grooved cable sheaves (pulleys)
      [-8, 8].forEach((wx) => {
        ctx.fillStyle = '#182d33';
        ctx.strokeStyle = '#9ec6bf';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(wx, -1, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      // Cable-sheave gyroscope gimbal & spinning rotor at center hub
      const gyroRadius = 7.5;
      ctx.fillStyle = currentSim.gyroActive ? 'rgba(131, 225, 192, 0.25)' : 'rgba(16, 35, 42, 0.92)';
      ctx.strokeStyle = currentSim.gyroActive ? '#a4f8d8' : '#83e1c0';
      ctx.lineWidth = currentSim.gyroActive ? 2 : 1.4;
      ctx.beginPath();
      ctx.arc(0, 3, gyroRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(0, 3);
      ctx.rotate(currentSim.gyroSpin);
      ctx.strokeStyle = currentSim.gyroActive ? '#e9fff5' : '#83e1c0';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-gyroRadius + 2, 0);
      ctx.lineTo(gyroRadius - 2, 0);
      ctx.moveTo(0, -gyroRadius + 2);
      ctx.lineTo(0, gyroRadius - 2);
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      // 4. Suspension Hanger Strut connecting sheave gyroscope to tramway platform
      ctx.strokeStyle = '#3c585c';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY + 6);
      ctx.lineTo(platformX, platformY - deckH * 0.48);
      ctx.stroke();

      // 5. Side-View Tilting Tramway Platform
      ctx.translate(platformX, platformY);
      ctx.rotate(tilt);

      // Gyroscope stabilization aura around platform when boosted
      if (currentSim.gyroActive) {
        const pulse = noMotion ? 1 : 0.85 + Math.sin(time * 18) * 0.15;
        ctx.strokeStyle = `rgba(131, 225, 192, ${0.42 * pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, deckW * 0.74, deckH * 0.86, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Platform canopy roof
      drawRoundedRect(ctx, -deckW * 0.44, -deckH * 0.52, deckW * 0.88, deckH * 0.16, 3);
      ctx.fillStyle = '#d3e5db';
      ctx.fill();

      // Side-view cabin / platform body
      drawRoundedRect(ctx, -deckW / 2, -deckH * 0.36, deckW, deckH * 0.7, 5);
      ctx.fillStyle = '#b4ddcc';
      ctx.fill();
      ctx.strokeStyle = '#eaf5e4';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Panoramic observation windows
      drawRoundedRect(ctx, -deckW * 0.37, -deckH * 0.25, deckW * 0.74, deckH * 0.38, 3);
      ctx.fillStyle = '#2d5254';
      ctx.fill();

      // Warm cabin interior & passenger handrail detail
      ctx.fillStyle = 'rgba(255, 226, 173, 0.26)';
      ctx.fillRect(-deckW * 0.3, -deckH * 0.18, deckW * 0.6, deckH * 0.22);
      ctx.fillStyle = 'rgba(224, 242, 223, 0.65)';
      ctx.fillRect(-deckW * 0.31, -deckH * 0.2, deckW * 0.2, deckH * 0.06);

      // Heavy platform base deck & trim
      drawRoundedRect(ctx, -deckW * 0.54, deckH * 0.28, deckW * 1.08, deckH * 0.2, 3);
      ctx.fillStyle = '#244147';
      ctx.fill();
      ctx.fillStyle = '#e8b779';
      ctx.fillRect(-deckW * 0.35, deckH * 0.33, deckW * 0.7, 2.2);

      // Roof warning beacon when platform stability is critical (< 45%)
      if (currentSim.state === GAME_STATES.PLAYING && stability < 45) {
        const blink = noMotion || Math.sin(time * 14) > 0;
        if (blink) {
          ctx.fillStyle = '#ff7d6b';
          ctx.beginPath();
          ctx.arc(0, -deckH * 0.58, 3, 0, Math.PI * 2);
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
      draw(currentSim, time, dt) {
        const w = targetCanvas.clientWidth;
        const h = targetCanvas.clientHeight;
        if (!w || !h) return;

        const palette = currentSim.level.palette;
        const stability = getStability(currentSim);

        ctx.save();
        if (!noMotion && currentSim.state === GAME_STATES.PLAYING && (stability < 32 || currentSim.activeJolt)) {
          const intensity = currentSim.activeJolt ? 2.4 : 1.7;
          ctx.translate((Math.random() - 0.5) * intensity, (Math.random() - 0.5) * intensity);
        }

        drawSky(w, h, palette);
        drawClouds(w, h, dt, currentSim.crosswindForce);

        const p = currentSim.progress;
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

        drawSlopeAndPines(w, h, palette, currentSim.crosswindForce, time);
        drawStationsAndCable(w, h, currentSim, time);
        drawHazards(w, h, currentSim, time);
        drawWindAndParticles(w, h, currentSim, dt);
        drawTramway(w, h, currentSim, time);

        if (currentSim.state === GAME_STATES.LOST || (currentSim.state === GAME_STATES.PLAYING && stability < 28)) {
          ctx.fillStyle = `rgba(255, 108, 91, ${currentSim.state === GAME_STATES.LOST ? 0.15 : 0.05})`;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.restore();
      }
    };
  }

  ui.setLevel(sim.level);
  ui.update(sim, controls.getInput());
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  requestAnimationFrame(frame);
})(window);
