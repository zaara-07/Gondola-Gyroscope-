/**
 * Main game loop, consistent state-machine controller, Home Screen backdrop renderer,
 * procedural audio engine, and 2D side-view mountain aerial tramway Canvas renderer.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});
  const { getLevel, getNextLevel, getPlatformPreset } = GyroCable.Levels;
  const {
    GAME_STATES,
    calculateScoreBreakdown,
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

  const homeCanvas = document.getElementById('home-canvas');
  const homeCtx = homeCanvas.getContext('2d');
  const canvas = document.getElementById('game-canvas');
  const context = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const sound = createSoundEngine();
  let userSettings = { sound: true, shake: true, gravityGuide: true };

  const homeRenderer = createHomeBackdropRenderer(homeCanvas, homeCtx, { reducedMotion });
  const renderer = createSceneRenderer(canvas, context, {
    reducedMotion,
    getSettings: () => userSettings
  });

  let sim = createSimulation(getLevel('beginner-balance'), GAME_STATES.HOME);
  let endStateHandled = false;
  let overlayDelayTimer = null;
  let lastFrame = 0;
  let pausedRendered = false;

  function clearOverlayTimer() {
    if (overlayDelayTimer) {
      clearTimeout(overlayDelayTimer);
      overlayDelayTimer = null;
    }
  }

  const ui = createUI({
    onPlayFromHome: playFromHome,
    onGoHome: goHome,
    onStart: startRun,
    onNextLevel: goToNextLevel,
    onPause: togglePause,
    onRestart: restartRun,
    onLevelChange: changeLevel,
    onSoundToggle: (enabled) => sound.setEnabled(enabled),
    onUiClick: () => sound.playUiClick(),
    onSettingsChange: (next) => {
      userSettings = next;
    }
  });
  userSettings = ui.getSettings();

  const controls = createControls({
    isGameplayActive: () => sim.state === GAME_STATES.PLAYING,
    onEscape: () => ui.closeModal(),
    onPause: togglePause,
    onRestart: restartRun,
    onMuteToggle: () => ui.toggleSound(),
    onFullscreenToggle: () => ui.toggleFullscreen(),
    onSelectPlatform: (idx) => {
      if (sim.triplePlatform && sim.state === GAME_STATES.PLAYING) {
        sound.playPlatformSwitch(idx);
      }
    },
    onOverlayAction: () => {
      if (!ui.isOverlayVisible()) return false;
      startRun();
      return true;
    }
  });

  function playFromHome(levelId) {
    const requested = getLevel(levelId || ui.selectedLevel);
    const target = ui.isLevelUnlocked(requested.id) ? requested : getLevel('beginner-balance');
    ui.setScreen(false);
    ui.setLevel(target);
    launchFreshRun(target.id);
    resizeAllCanvases();
    requestAnimationFrame(() => resizeAllCanvases());
  }

  function goHome() {
    clearOverlayTimer();
    sound.silenceAmbient();
    sim = createSimulation(getLevel(ui.selectedLevel), GAME_STATES.HOME);
    endStateHandled = false;
    ui.setPaused(false);
    ui.setScreen(true);
    ui.setLevel(sim.level);
    resizeAllCanvases();
  }

  function launchFreshRun(levelId = ui.selectedLevel) {
    clearOverlayTimer();
    const requested = getLevel(levelId);
    const target = ui.isLevelUnlocked(requested.id) ? requested : getLevel('beginner-balance');
    const seq = controls.getInput().actionSeq || 0;
    controls.clearInputs();
    controls.setSelectedPlatform(0);
    sim = createSimulation(target, GAME_STATES.READY, seq);
    transitionState(sim, GAME_STATES.PLAYING);
    endStateHandled = false;
    pausedRendered = false;
    renderer.resetParticles();
    ui.setPaused(false);
    ui.setLevel(sim.level);
    ui.setOverlay({ visible: false, eyebrow: '', title: '', copy: '', button: 'Launch tramway' });
    sound.unlock();
    sound.playStart();
  }

  function startRun() {
    if (sim.state === GAME_STATES.HOME) {
      playFromHome(ui.selectedLevel);
      return;
    }
    if (sim.state === GAME_STATES.PAUSED) {
      transitionState(sim, GAME_STATES.PLAYING);
      ui.setPaused(false);
      return;
    }
    launchFreshRun();
  }

  function restartRun() {
    if (sim.state === GAME_STATES.HOME || sim.state === GAME_STATES.READY) return;
    launchFreshRun();
  }

  function goToNextLevel() {
    const next = getNextLevel(sim.level.id);
    if (!next || !ui.isLevelUnlocked(next.id)) return;
    ui.setLevel(next);
    launchFreshRun(next.id);
  }

  function changeLevel(id) {
    clearOverlayTimer();
    const requested = getLevel(id);
    const target = ui.isLevelUnlocked(requested.id) ? requested : getLevel('beginner-balance');
    const wasHome = sim.state === GAME_STATES.HOME;
    const seq = controls.getInput().actionSeq || 0;
    controls.setSelectedPlatform(0);
    sim = createSimulation(target, wasHome ? GAME_STATES.HOME : GAME_STATES.READY, seq);
    endStateHandled = false;
    renderer.resetParticles();
    ui.setPaused(false);
    ui.setLevel(sim.level);
    ui.update(sim, controls.getInput());
    if (!wasHome) {
      ui.setOverlay({
        visible: true,
        eyebrow: `${sim.level.difficulty} • ${sim.level.elevation}`,
        title: 'Stabilize the<br><span>tramway.</span>',
        copy: sim.level.subtitle,
        button: 'Launch tramway'
      });
    }
  }

  function togglePause() {
    if (sim.state === GAME_STATES.HOME || ui.isModalOpen()) return;
    if (sim.state === GAME_STATES.PLAYING) {
      controls.clearInputs();
      transitionState(sim, GAME_STATES.PAUSED);
      pausedRendered = false;
      ui.setPaused(true);
      sound.silenceAmbient();
    } else if (sim.state === GAME_STATES.PAUSED) {
      transitionState(sim, GAME_STATES.PLAYING);
      pausedRendered = false;
      lastFrame = 0;
      ui.setPaused(false);
    }
  }

  function handleEndState() {
    if (endStateHandled) return;
    endStateHandled = true;
    controls.clearInputs();
    sound.silenceAmbient();

    const avgStability = getAverageStability(sim);
    const peakTilt = (sim.maxTilt * 180) / Math.PI;

    if (sim.state === GAME_STATES.WON) {
      const result = ui.recordRunResult(sim);
      const record = result && result.record;
      const newlyUnlocked = result && result.newlyUnlocked;
      const stars = calculateStars(sim);
      const nextLevel = getNextLevel(sim.level.id);
      const unlockText = newlyUnlocked
        ? `LEVEL ${newlyUnlocked.number} UNLOCKED: ${newlyUnlocked.name.toUpperCase()}`
        : '';

      renderer.spawnCelebration();
      sound.playVictory();

      const showVictoryCard = () => {
        if (sim.state !== GAME_STATES.WON) return;
        const windBonusNote = sim.windBonusPoints > 0 && !sim.triplePlatform
          ? ` Strong-wind stability earned +${Math.round(sim.windBonusPoints)} bonus pts.`
          : '';
        ui.setOverlay({
          visible: true,
          eyebrow: sim.level.finalExam
            ? `FINAL EXAM PASSED • ${stars} ${stars === 1 ? 'STAR' : 'STARS'}`
            : `LEVEL ${sim.level.number} COMPLETE • ${stars} ${stars === 1 ? 'STAR' : 'STARS'}`,
          title: sim.level.finalExam ? 'Summit<br><span>mastered.</span>' : 'Destination<br><span>reached.</span>',
          copy: sim.level.finalExam
            ? `Conquered ${sim.level.name} in ${formatTime(sim.elapsed)} (${Math.ceil(sim.timeRemaining || 0)}s left) with ${avgStability}% stability, ${sim.syncPct}% sync & ${sim.gravityShiftCount} gravity shifts!`
            : sim.triplePlatform
              ? `Safely docked all 3 platforms (A, B, C) at ${sim.level.name} in ${formatTime(sim.elapsed)} (${avgStability}% avg stability, ${sim.syncPct}% sync).`
              : `Safely docked at ${sim.level.name} station in ${formatTime(sim.elapsed)} with ${avgStability}% average stability.${windBonusNote}`,
          button: 'Retry',
          showNextLevel: Boolean(nextLevel && ui.isLevelUnlocked(nextLevel.id)),
          unlockText,
          stats: {
            stars,
            elapsed: sim.elapsed,
            avgStability,
            peakTilt,
            score: sim.score,
            bestScore: (record && record.score) || sim.score,
            breakdown: sim.scoreBreakdown || calculateScoreBreakdown(sim),
            runAchievements: (result && result.runAchievements) || [],
            newlyEarnedAchievements: (result && result.newlyEarnedAchievements) || []
          }
        });
      };

      if (reducedMotion) {
        showVictoryCard();
      } else {
        overlayDelayTimer = setTimeout(showVictoryCard, 650);
      }
    } else if (sim.state === GAME_STATES.LOST) {
      sound.playCrash();
      ui.setOverlay({
        visible: true,
        isFailure: true,
        failureTag: sim.loseCategory || 'STABILITY FAILURE',
        eyebrow: `LEVEL ${sim.level.number} • MISSION FAILED`,
        title: sim.loseCategory === 'TIME EXPIRED' ? 'Time<br><span>expired.</span>' : 'Stabilization<br><span>failed.</span>',
        copy: `${sim.loseReason || 'Tilt exceeded safe limits.'} Reached ${Math.round(sim.progress * 100)}% of ${sim.level.name}.`,
        button: 'Retry',
        showLevelSelect: true,
        stats: {
          stars: 0,
          elapsed: sim.elapsed,
          avgStability,
          peakTilt,
          score: sim.score,
          bestScore: ui.getBestScore(sim.level.id),
          breakdown: sim.scoreBreakdown || calculateScoreBreakdown(sim),
          runAchievements: [],
          newlyEarnedAchievements: []
        }
      });
    }
  }

  function sizeCanvasToDisplay(target, ctx) {
    const bounds = target.getBoundingClientRect();
    const w = bounds.width || target.clientWidth;
    const h = bounds.height || target.clientHeight;
    if (!w || !h) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const expW = Math.max(1, Math.round(w * dpr));
    const expH = Math.max(1, Math.round(h * dpr));
    if (target.width !== expW || target.height !== expH) {
      target.width = expW;
      target.height = expH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h, dpr };
  }

  function resizeAllCanvases() {
    pausedRendered = false;
    if (sim.state === GAME_STATES.HOME) {
      sizeCanvasToDisplay(homeCanvas, homeCtx);
      homeRenderer.draw(lastFrame / 1000 || 0, 0);
    } else {
      sizeCanvasToDisplay(canvas, context);
      renderer.draw(sim, lastFrame / 1000 || 0, 0);
    }
  }

  function frame(timestamp) {
    const dt = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.05) : 0;
    lastFrame = timestamp;
    const timeSec = timestamp / 1000;

    if (sim.state === GAME_STATES.HOME) {
      homeRenderer.draw(timeSec, dt);
      requestAnimationFrame(frame);
      return;
    }

    const input = controls.getInput();

    if (sim.state === GAME_STATES.PLAYING) {
      const prevTowers = sim.crossedTowers.size;
      const prevJolts = sim.triggeredJolts.size;
      const prevGravityShifts = sim.gravityShiftCount || 0;
      const hadGravityWarning = Boolean(sim.upcomingGravityShift);
      const hadGustWarning = Boolean(sim.upcomingGust);
      const hadStormWarning = Boolean(sim.upcomingStormStage);
      const prevStormStage = sim.stormStage || 0;
      const hadGyroActive = Boolean(sim.gyroActive);

      stepSimulation(sim, input, dt);

      if (!hadGyroActive && sim.gyroActive) {
        sound.playGyroActivate();
      }
      if ((sim.gravityShiftCount || 0) > prevGravityShifts) {
        sound.playGravityShift();
      } else if (
        (!hadGravityWarning && sim.upcomingGravityShift) ||
        (!hadGustWarning && sim.upcomingGust) ||
        (!hadStormWarning && sim.upcomingStormStage)
      ) {
        sound.playGravityWarning();
      } else if ((sim.stormStage || 0) > prevStormStage) {
        sound.playGravityShift();
      } else if (sim.triggeredJolts.size > prevJolts) {
        sound.playJolt();
      } else if (sim.crossedTowers.size > prevTowers) {
        sound.playPylonClick();
      }
      sound.updateAmbient(sim, timeSec);
    }

    if (sim.state === GAME_STATES.PAUSED) {
      if (!pausedRendered) {
        pausedRendered = true;
        renderer.draw(sim, timeSec, 0, null);
        ui.update(sim, input);
      }
      requestAnimationFrame(frame);
      return;
    }
    pausedRendered = false;

    const renderDt = dt;
    renderer.draw(sim, timeSec, renderDt, controls.getPointerState());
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

  /**
   * Reusable 2D Tramway Platform Sprite Renderer.
   * Renders the cable-sheave mechanism, suspension cable, gyroscope indicator,
   * platform body, rotation animation, and on-board stability indicator for any
   * level preset or background gondola.
   */
  function drawTramwayPlatformSprite(ctx, {
    pivotX,
    pivotY,
    slopeAngle,
    tilt,
    spec,
    scale = 1,
    sheaveSpin = 0,
    gyroSpin = 0,
    gimbalTilt = 0,
    steerInput = 0,
    gyroActive = false,
    stability = 100,
    suspensionLoad = 1,
    showWarningBeacon = false,
    showGravityLine = false,
    gravityAngle = 0,
    gravityShiftFlash = false,
    joltProgress = null,
    time = 0,
    noMotion = false
  }) {
    const armLength = spec.armLength * scale;
    const deckW = spec.width * scale;
    const deckH = spec.height * scale;

    const platformX = pivotX + Math.sin(tilt) * armLength;
    const platformY = pivotY + Math.cos(tilt) * armLength;
    const stabilityColor = stability > 72 ? '#7dd3fc' : stability > 40 ? '#fbbf24' : '#f87171';

    ctx.save();

    // 0. Live Gravity-Direction Vector Arrow & Rotation Animation
    if (showGravityLine) {
      const vecLen = armLength + deckH * 0.96;
      ctx.save();
      ctx.translate(pivotX, pivotY);

      if (gravityShiftFlash && !noMotion) {
        const ringR = 22 * scale + Math.sin(time * 12) * 3;
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 1.6 * scale;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, gravityAngle - 1.1, gravityAngle + 0.4);
        ctx.stroke();
      }

      ctx.rotate(gravityAngle);
      ctx.strokeStyle = gravityShiftFlash ? 'rgba(125, 211, 252, 0.95)' : 'rgba(147, 197, 253, 0.54)';
      ctx.lineWidth = gravityShiftFlash ? 2.2 : 1.3;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, 6 * scale);
      ctx.lineTo(0, vecLen);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = gravityShiftFlash ? '#e0f2fe' : 'rgba(147, 197, 253, 0.88)';
      ctx.beginPath();
      ctx.moveTo(0, vecLen + 5);
      ctx.lineTo(-4, vecLen - 2);
      ctx.lineTo(4, vecLen - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // External jolt shockwave ring at the sheave hub
    if (joltProgress !== null && !noMotion) {
      const shockRadius = (11 + joltProgress * 30) * scale;
      ctx.strokeStyle = `rgba(248, 113, 113, ${(1 - joltProgress) * 0.88})`;
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, shockRadius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 1. Suspension Arm & Dual Hanger Struts (high-contrast metallic arm connecting cable bogie to gondola yoke)
    const yokeX = platformX - Math.sin(tilt) * (deckH * 0.52);
    const yokeY = platformY - Math.cos(tilt) * (deckH * 0.52);
    const perpX = Math.cos(tilt);
    const perpY = -Math.sin(tilt);
    const cableAlpha = Math.min(1, 0.78 + (suspensionLoad - 0.8) * 0.35);

    ctx.save();
    ctx.lineCap = 'round';
    // Dark outline shadow for the main suspension arm
    ctx.strokeStyle = 'rgba(9, 17, 27, 0.92)';
    ctx.lineWidth = Math.max(4.5, 6.2 * scale);
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY + 6 * scale);
    ctx.lineTo(yokeX, yokeY);
    ctx.stroke();

    // Twin braided steel lateral hanger struts
    ctx.strokeStyle = `rgba(226, 232, 240, ${cableAlpha})`;
    ctx.lineWidth = Math.max(1.5, 2.0 * scale);
    ctx.beginPath();
    ctx.moveTo(pivotX - 5 * scale, pivotY + 6 * scale);
    ctx.lineTo(yokeX - perpX * 7.5 * scale, yokeY - perpY * 7.5 * scale);
    ctx.moveTo(pivotX + 5 * scale, pivotY + 6 * scale);
    ctx.lineTo(yokeX + perpX * 7.5 * scale, yokeY + perpY * 7.5 * scale);
    ctx.stroke();

    // Bright steel primary suspension arm & amber hydraulic core
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = Math.max(2.6, 3.4 * scale);
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY + 6 * scale);
    ctx.lineTo(yokeX, yokeY);
    ctx.stroke();

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(1.1, 1.4 * scale);
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY + 9 * scale);
    ctx.lineTo(yokeX, yokeY - Math.cos(tilt) * 2 * scale);
    ctx.stroke();

    // Suspension roof yoke pivot bolt
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#09111b';
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.arc(yokeX, yokeY, 3.0 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 2. Cable-Sheave Mechanism & Mounted Gyroscope Indicator
    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(slopeAngle);

    // Carrier bogie beam
    drawRoundedRect(ctx, -17 * scale, -6 * scale, 34 * scale, 5 * scale, 2 * scale);
    ctx.fillStyle = '#dbeafe';
    ctx.fill();

    // 4 spinning grooved cable-sheave pulleys
    [-12, -4.5, 4.5, 12].forEach((wx) => {
      ctx.save();
      ctx.translate(wx * scale, -1.2 * scale);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = spec.trimColor;
      ctx.lineWidth = Math.max(0.9, 1.2 * scale);
      ctx.beginPath();
      ctx.arc(0, 0, 3.1 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(sheaveSpin);
      ctx.beginPath();
      ctx.moveTo(-2.2 * scale, 0);
      ctx.lineTo(2.2 * scale, 0);
      ctx.stroke();
      ctx.restore();
    });

    // Cable-Sheave Gyroscope Gimbal & Spinning Rotor
    const gyroR = 8.4 * scale;
    ctx.save();
    ctx.translate(0, 4.5 * scale);
    ctx.rotate(gimbalTilt);
    ctx.fillStyle = gyroActive ? 'rgba(125, 211, 252, 0.30)' : 'rgba(15, 23, 42, 0.95)';
    ctx.strokeStyle = gyroActive ? '#e0f2fe' : spec.trimColor;
    ctx.lineWidth = (gyroActive ? 2.2 : 1.5) * scale;
    ctx.beginPath();
    ctx.arc(0, 0, gyroR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gimbal precession axis ticks
    ctx.beginPath();
    ctx.moveTo(-gyroR - 2 * scale, 0);
    ctx.lineTo(-gyroR + 1.5 * scale, 0);
    ctx.moveTo(gyroR - 1.5 * scale, 0);
    ctx.lineTo(gyroR + 2 * scale, 0);
    ctx.stroke();

    ctx.rotate(gyroSpin);
    ctx.strokeStyle = gyroActive ? '#ffffff' : '#7dd3fc';
    ctx.lineWidth = Math.max(1, 1.6 * scale);
    ctx.beginPath();
    ctx.moveTo(-gyroR * 0.72, 0);
    ctx.lineTo(gyroR * 0.72, 0);
    ctx.moveTo(0, -gyroR * 0.72);
    ctx.lineTo(0, gyroR * 0.72);
    ctx.stroke();
    ctx.restore();

    // Gyroscope Direction & Power Torque Arc around Sheave Hub
    if (Math.abs(steerInput) > 0.04) {
      const power = Math.min(1, Math.abs(steerInput));
      const dir = Math.sign(steerInput);
      const arcRadius = (gyroR + 5.5) * 1;
      const startAngle = -Math.PI * 0.5;
      const sweep = dir * power * Math.PI * 0.85;
      const endAngle = startAngle + sweep;

      ctx.save();
      ctx.translate(0, 4.5 * scale);
      ctx.strokeStyle = gyroActive ? '#ffffff' : '#7dd3fc';
      ctx.lineWidth = Math.max(1.4, 2.2 * scale);
      ctx.beginPath();
      ctx.arc(0, 0, arcRadius, startAngle, endAngle, dir < 0);
      ctx.stroke();

      // Directional arrowhead at arc tip
      const tipX = Math.cos(endAngle) * arcRadius;
      const tipY = Math.sin(endAngle) * arcRadius;
      const tangent = endAngle + dir * (Math.PI * 0.5);
      ctx.fillStyle = gyroActive ? '#ffffff' : '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(tipX + Math.cos(tangent) * 3.5 * scale, tipY + Math.sin(tangent) * 3.5 * scale);
      ctx.lineTo(tipX + Math.cos(tangent + 2.4) * 3.5 * scale, tipY + Math.sin(tangent + 2.4) * 3.5 * scale);
      ctx.lineTo(tipX + Math.cos(tangent - 2.4) * 3.5 * scale, tipY + Math.sin(tangent - 2.4) * 3.5 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // 3. Platform Body (rotated realistically by tilt angle)
    ctx.translate(platformX, platformY);
    ctx.rotate(tilt);

    // Active gyroscope kinetic stabilization aura
    if (gyroActive) {
      const pulse = noMotion ? 1 : 0.85 + Math.sin(time * 18) * 0.15;
      ctx.strokeStyle = `rgba(125, 211, 252, ${0.52 * pulse})`;
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.ellipse(0, 0, deckW * 0.82, deckH * 0.96, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Upper suspension yoke & canopy roof
    drawRoundedRect(ctx, -deckW * 0.45, -deckH * 0.56, deckW * 0.9, deckH * 0.17, 3 * scale);
    ctx.fillStyle = spec.roofColor;
    ctx.fill();
    ctx.strokeStyle = '#09111b';
    ctx.lineWidth = Math.max(1.2, 1.8 * scale);
    ctx.stroke();

    // Main observation cabin body with crisp dark silhouette contrast over blue mountains
    drawRoundedRect(ctx, -deckW * 0.47, -deckH * 0.4, deckW * 0.94, deckH * 0.64, 5 * scale);
    ctx.strokeStyle = '#09111b';
    ctx.lineWidth = Math.max(2.2, 3.4 * scale);
    ctx.stroke();
    ctx.fillStyle = spec.hullColor;
    ctx.fill();
    ctx.strokeStyle = spec.trimColor;
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.stroke();

    // Panoramic tinted glass with warm interior glow & specular streak
    drawRoundedRect(ctx, -deckW * 0.35, -deckH * 0.29, deckW * 0.7, deckH * 0.36, 3 * scale);
    ctx.fillStyle = spec.glassColor;
    ctx.fill();
    ctx.fillStyle = 'rgba(254, 243, 199, 0.35)';
    ctx.fillRect(-deckW * 0.31, -deckH * 0.23, deckW * 0.62, deckH * 0.24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(-deckW * 0.29, -deckH * 0.24, deckW * 0.24, deckH * 0.08);

    // Under-deck aerodynamic stabilizer fins
    ctx.fillStyle = spec.finColor;
    ctx.beginPath();
    ctx.moveTo(-deckW * 0.46, deckH * 0.44);
    ctx.lineTo(-deckW * 0.34, deckH * 0.62);
    ctx.lineTo(-deckW * 0.24, deckH * 0.44);
    ctx.moveTo(deckW * 0.46, deckH * 0.44);
    ctx.lineTo(deckW * 0.34, deckH * 0.62);
    ctx.lineTo(deckW * 0.24, deckH * 0.44);
    ctx.fill();

    // Heavy lower stabilization platform deck
    drawRoundedRect(ctx, -deckW * 0.64, deckH * 0.2, deckW * 1.28, deckH * 0.24, 3 * scale);
    ctx.fillStyle = spec.deckColor;
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(0.9, 1.2 * scale);
    ctx.stroke();

    // Deck safety guardrails
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(0.9, 1.2 * scale);
    ctx.beginPath();
    ctx.moveTo(-deckW * 0.58, deckH * 0.2);
    ctx.lineTo(-deckW * 0.58, deckH * 0.04);
    ctx.lineTo(-deckW * 0.47, deckH * 0.04);
    ctx.moveTo(deckW * 0.58, deckH * 0.2);
    ctx.lineTo(deckW * 0.58, deckH * 0.04);
    ctx.lineTo(deckW * 0.47, deckH * 0.04);
    ctx.stroke();

    // 4. On-Board Gyroscope Rotor Indicator Dial (center fascia)
    if (scale >= 0.7) {
      ctx.save();
      ctx.translate(0, deckH * 0.12);
      ctx.fillStyle = '#09111b';
      ctx.strokeStyle = gyroActive ? '#e0f2fe' : spec.trimColor;
      ctx.lineWidth = 1.1 * scale;
      ctx.beginPath();
      ctx.arc(0, 0, 4.4 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(gyroSpin);
      ctx.beginPath();
      ctx.moveTo(-3 * scale, 0);
      ctx.lineTo(3 * scale, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 5. On-Board Stability Indicator (horizon LED bar + tilt arc)
    const barMaxW = deckW * 0.88;
    const barFillW = barMaxW * Math.max(0.12, stability / 100);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(-barMaxW / 2, deckH * 0.29, barMaxW, 3 * scale);
    ctx.fillStyle = stabilityColor;
    ctx.fillRect(-barFillW / 2, deckH * 0.29, barFillW, 3 * scale);

    // Roof stability alert strobe when critical
    if (showWarningBeacon && stability < 45) {
      const blink = noMotion || Math.sin(time * 14) > 0;
      if (blink) {
        ctx.fillStyle = '#f87171';
        ctx.beginPath();
        ctx.arc(0, -deckH * 0.63, 3.2 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------------ */
  /* Original Procedural Web Audio Sound Engine (Zero external assets)        */
  /* ------------------------------------------------------------------------ */
  function createSoundEngine() {
    let enabled = true;
    let audioCtx = null;
    let ambienceFilter = null;
    let ambienceGain = null;
    let ambienceOsc = null;
    let ambienceDroneGain = null;
    let windGain = null;
    let windFilter = null;
    let cableOsc = null;
    let cableFilter = null;
    let cableGain = null;
    let servoOsc = null;
    let servoGain = null;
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
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        // Softly shaped noise yields warmer alpine air & richer wind texture
        lastOut = (lastOut + 0.06 * white) / 1.06;
        data[i] = white * 0.55 + lastOut * 1.4;
      }

      // 1. Background mountain ambience bed (lowpass alpine air + harmonic drone)
      const ambNoise = audioCtx.createBufferSource();
      ambNoise.buffer = noiseBuffer;
      ambNoise.loop = true;
      ambienceFilter = audioCtx.createBiquadFilter();
      ambienceFilter.type = 'lowpass';
      ambienceFilter.frequency.value = 145;
      ambienceGain = audioCtx.createGain();
      ambienceGain.gain.value = 0;
      ambNoise.connect(ambienceFilter);
      ambienceFilter.connect(ambienceGain);
      ambienceGain.connect(audioCtx.destination);
      ambNoise.start();

      ambienceOsc = audioCtx.createOscillator();
      ambienceOsc.type = 'sine';
      ambienceOsc.frequency.value = 110;
      ambienceDroneGain = audioCtx.createGain();
      ambienceDroneGain.gain.value = 0;
      ambienceOsc.connect(ambienceDroneGain);
      ambienceDroneGain.connect(audioCtx.destination);
      ambienceOsc.start();

      // 2. Dynamic crosswind & gust noise channel
      const windNoise = audioCtx.createBufferSource();
      windNoise.buffer = noiseBuffer;
      windNoise.loop = true;
      windFilter = audioCtx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 1.6;
      windGain = audioCtx.createGain();
      windGain.gain.value = 0;
      windNoise.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(audioCtx.destination);
      windNoise.start();

      // 3. Cable haulage movement hum (proportional to cableSpeed & cableSway)
      cableOsc = audioCtx.createOscillator();
      cableOsc.type = 'triangle';
      cableOsc.frequency.value = 84;
      cableFilter = audioCtx.createBiquadFilter();
      cableFilter.type = 'bandpass';
      cableFilter.frequency.value = 220;
      cableFilter.Q.value = 1.2;
      cableGain = audioCtx.createGain();
      cableGain.gain.value = 0;
      cableOsc.connect(cableFilter);
      cableFilter.connect(cableGain);
      cableGain.connect(audioCtx.destination);
      cableOsc.start();

      // 4. Platform suspension & gimbal servo movement channel
      servoOsc = audioCtx.createOscillator();
      servoOsc.type = 'sine';
      servoOsc.frequency.value = 148;
      servoGain = audioCtx.createGain();
      servoGain.gain.value = 0;
      servoOsc.connect(servoGain);
      servoGain.connect(audioCtx.destination);
      servoOsc.start();

      // 5. Cable-sheave gyroscope rotor channel
      gyroOsc = audioCtx.createOscillator();
      gyroOsc.type = 'triangle';
      gyroOsc.frequency.value = 118;
      gyroGain = audioCtx.createGain();
      gyroGain.gain.value = 0;
      gyroOsc.connect(gyroGain);
      gyroGain.connect(audioCtx.destination);
      gyroOsc.start();
    }

    function playTone(frequency, duration, type = 'sine', volume = 0.04, delay = 0, endFreq = null) {
      const ctx = ensureContext();
      if (!ctx) return;
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, start);
      if (endFreq != null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    function silenceAmbient() {
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      if (ambienceGain) ambienceGain.gain.setTargetAtTime(0, now, 0.12);
      if (ambienceDroneGain) ambienceDroneGain.gain.setTargetAtTime(0, now, 0.12);
      if (windGain) windGain.gain.setTargetAtTime(0, now, 0.08);
      if (cableGain) cableGain.gain.setTargetAtTime(0, now, 0.08);
      if (servoGain) servoGain.gain.setTargetAtTime(0, now, 0.06);
      if (gyroGain) gyroGain.gain.setTargetAtTime(0, now, 0.06);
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
      playUiClick() {
        playTone(560, 0.045, 'triangle', 0.024, 0, 740);
      },
      playStart() {
        playTone(440, 0.11, 'sine', 0.04, 0);
        playTone(587.33, 0.15, 'sine', 0.036, 0.07);
      },
      playGyroActivate() {
        playTone(230, 0.16, 'triangle', 0.036, 0, 560);
        playTone(460, 0.14, 'sine', 0.024, 0.04, 780);
      },
      playPlatformSwitch(idx = 0) {
        const notes = [330, 392, 466.16];
        playTone(notes[idx % notes.length], 0.07, 'sine', 0.03, 0, notes[idx % notes.length] * 1.12);
      },
      playPylonClick() {
        playTone(215, 0.055, 'triangle', 0.028);
      },
      playJolt() {
        playTone(135, 0.14, 'sawtooth', 0.048, 0);
        playTone(88, 0.18, 'triangle', 0.05, 0.02);
      },
      playGravityShift() {
        playTone(310, 0.12, 'sine', 0.045, 0);
        playTone(465, 0.16, 'triangle', 0.04, 0.06);
      },
      playGravityWarning() {
        playTone(520, 0.08, 'sine', 0.03, 0);
        playTone(520, 0.08, 'sine', 0.03, 0.11);
      },
      playVictory() {
        playTone(523.25, 0.16, 'sine', 0.045, 0);
        playTone(659.25, 0.16, 'sine', 0.045, 0.09);
        playTone(783.99, 0.18, 'sine', 0.048, 0.18);
        playTone(1046.5, 0.30, 'triangle', 0.042, 0.28);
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

        // Background mountain ambience & calm valley resonance
        if (ambienceGain && ambienceDroneGain) {
          ambienceGain.gain.setTargetAtTime(0.015 + windNorm * 0.012, now, 0.18);
          ambienceDroneGain.gain.setTargetAtTime(0.0045, now, 0.2);
          if (ambienceOsc) ambienceOsc.frequency.setTargetAtTime(108 + Math.sin(timeSec * 0.4) * 4, now, 0.25);
        }

        // Dynamic wind & gust audio
        windFilter.frequency.setTargetAtTime(240 + windNorm * 720, now, 0.12);
        windGain.gain.setTargetAtTime(0.008 + windNorm * 0.050, now, 0.12);

        // Cable haulage movement & harmonic sway hum
        if (cableOsc && cableGain) {
          const swayMag = Math.min(1, Math.abs(currentSim.cableSwayVelocity || 0) * 18);
          const moveSpeed = Math.min(1.5, (currentSim.cableSpeed || 0.02) * 35);
          cableOsc.frequency.setTargetAtTime(74 + moveSpeed * 28 + swayMag * 32, now, 0.09);
          cableGain.gain.setTargetAtTime(0.005 + moveSpeed * 0.004 + swayMag * 0.012, now, 0.09);
        }

        // Platform rotational movement & gimbal suspension hum
        if (servoOsc && servoGain) {
          const rotMag = Math.min(1, Math.abs(currentSim.angularVelocity || 0) * 0.75 + Math.abs(currentSim.smoothedSteer || 0) * 0.45);
          servoOsc.frequency.setTargetAtTime(135 + rotMag * 95, now, 0.07);
          servoGain.gain.setTargetAtTime(rotMag > 0.05 ? 0.003 + rotMag * 0.011 : 0.001, now, 0.07);
        }

        // Gyroscope rotor turbine hum
        gyroOsc.frequency.setTargetAtTime(95 + (currentSim.gyroRpm / 9400) * 115, now, 0.08);
        gyroGain.gain.setTargetAtTime(currentSim.gyroActive ? 0.025 : 0.004, now, 0.06);

        const minStab = currentSim.triplePlatform && currentSim.platforms && currentSim.platforms.length === 3
          ? Math.min(...currentSim.platforms.filter((p) => !p.clamped).map((p) => p.stabilityPct))
          : getStability(currentSim);
        const unstableTimer = currentSim.unstableTimer || 0;

        if (minStab < 38 || unstableTimer > 0.6) {
          const urgency = Math.min(1, Math.max((38 - minStab) / 28, unstableTimer / 4.5));
          const warnInterval = 0.78 - urgency * 0.44;
          if (timeSec - lastWarnAt > warnInterval) {
            lastWarnAt = timeSec;
            playTone(660 + urgency * 280, 0.08, urgency > 0.65 ? 'sawtooth' : 'sine', 0.024 + urgency * 0.014);
          }
        } else if (currentSim.gyroCharge <= 0.20 && timeSec - lastWarnAt > 1.25) {
          lastWarnAt = timeSec;
          playTone(390, 0.06, 'triangle', 0.022);
        }
      }
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Animated Home Screen Mountain, Cloud & Dual Cable Car Renderer           */
  /* ------------------------------------------------------------------------ */
  function createHomeBackdropRenderer(targetCanvas, ctx, { reducedMotion: noMotion }) {
    const clouds = [
      { x: 0.14, y: 0.18, w: 170, h: 24, speed: 0.011, alpha: 0.09 },
      { x: 0.48, y: 0.12, w: 220, h: 28, speed: 0.008, alpha: 0.07 },
      { x: 0.78, y: 0.25, w: 155, h: 20, speed: 0.014, alpha: 0.10 },
      { x: 0.32, y: 0.32, w: 190, h: 22, speed: 0.009, alpha: 0.06 },
      { x: 0.92, y: 0.16, w: 140, h: 18, speed: 0.012, alpha: 0.08 }
    ];

    const stars = Array.from({ length: 34 }, (_, i) => ({
      x: ((i * 73 + 19) % 100) / 100,
      y: ((i * 37 + 11) % 44) / 100,
      r: 0.8 + (i % 3) * 0.5,
      phase: i * 0.9
    }));

    function drawRidge(w, h, peaks, baseY, color, snowColor) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      peaks.forEach((ratio, idx) => {
        const x = (idx / (peaks.length - 1)) * w;
        const y = baseY - ratio * h;
        ctx.lineTo(x, y);
      });
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

      if (snowColor) {
        ctx.fillStyle = snowColor;
        for (let i = 1; i < peaks.length - 1; i += 2) {
          const px = (i / (peaks.length - 1)) * w;
          const py = baseY - peaks[i] * h;
          const capH = Math.max(14, peaks[i] * h * 0.19);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - capH * 1.15, py + capH);
          ctx.lineTo(px - capH * 0.25, py + capH * 0.72);
          ctx.lineTo(px + capH * 0.25, py + capH * 0.92);
          ctx.lineTo(px + capH * 1.15, py + capH);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    function drawCableLineAndCar(w, h, time, cfg) {
      const pointAt = (t) => {
        const x = w * (cfg.x0 + (cfg.x1 - cfg.x0) * t);
        const sag = Math.sin(t * Math.PI) * cfg.sag * h;
        const y = h * (cfg.y0 + (cfg.y1 - cfg.y0) * t) + sag;
        return { x, y };
      };

      // Support pylons
      cfg.towers.forEach((towerT) => {
        const pt = pointAt(towerT);
        ctx.strokeStyle = cfg.towerColor;
        ctx.lineWidth = cfg.scale * 3.2;
        ctx.beginPath();
        ctx.moveTo(pt.x - 4 * cfg.scale, pt.y + 2);
        ctx.lineTo(pt.x - 11 * cfg.scale, h);
        ctx.moveTo(pt.x + 4 * cfg.scale, pt.y + 2);
        ctx.lineTo(pt.x + 11 * cfg.scale, h);
        ctx.stroke();

        ctx.fillStyle = cfg.cableColor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y + 1, 3.6 * cfg.scale, 0, Math.PI * 2);
        ctx.fill();
      });

      // Cable
      ctx.strokeStyle = cfg.cableColor;
      ctx.lineWidth = 1.8 * cfg.scale;
      ctx.beginPath();
      for (let i = 0; i <= 50; i++) {
        const p = pointAt(i / 50);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();

      // Animated Cable Car using reusable TramwayPlatform sprite
      const rawT = noMotion ? cfg.initialT : ((time * cfg.speed + cfg.phase) % 1);
      const t = cfg.reverse ? 1 - rawT : rawT;
      const pt = pointAt(t);
      const pAhead = pointAt(Math.min(1, t + 0.006));
      const pBehind = pointAt(Math.max(0, t - 0.006));
      const slope = Math.atan2(pAhead.y - pBehind.y, pAhead.x - pBehind.x);
      const sway = noMotion ? 0 : Math.sin(time * 2.1 + cfg.phase * 6) * 0.07;

      drawTramwayPlatformSprite(ctx, {
        pivotX: pt.x,
        pivotY: pt.y,
        slopeAngle: slope,
        tilt: sway,
        spec: getPlatformPreset(cfg.presetId),
        scale: cfg.scale,
        sheaveSpin: rawT * 48 * (cfg.reverse ? -1 : 1),
        gyroSpin: time * 10,
        gimbalTilt: -sway * 0.6,
        gyroActive: cfg.scale >= 0.9,
        stability: 95,
        time,
        noMotion
      });
    }

    return {
      draw(time, dt) {
        const sized = sizeCanvasToDisplay(targetCanvas, ctx);
        if (!sized) return;
        const { w, h } = sized;

        // Sky gradient (blue + dark slate)
        const sky = ctx.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#09111b');
        sky.addColorStop(0.52, '#172b42');
        sky.addColorStop(1, '#3b5978');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);

        // High-altitude stars
        stars.forEach((st) => {
          const twinkle = noMotion ? 0.5 : 0.35 + 0.35 * Math.sin(time * 1.8 + st.phase);
          ctx.fillStyle = `rgba(219, 234, 254, ${twinkle})`;
          ctx.beginPath();
          ctx.arc(st.x * w, st.y * h, st.r, 0, Math.PI * 2);
          ctx.fill();
        });

        // Alpine moon / glacier glow
        const moonX = w * 0.78;
        const moonY = h * 0.22;
        const glow = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, Math.min(w, h) * 0.24);
        glow.addColorStop(0, 'rgba(125, 211, 252, 0.34)');
        glow.addColorStop(1, 'rgba(125, 211, 252, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(moonX, moonY, Math.min(w, h) * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(224, 242, 254, 0.88)';
        ctx.beginPath();
        ctx.arc(moonX, moonY, Math.max(16, w * 0.018), 0, Math.PI * 2);
        ctx.fill();

        // Far mountain ridge
        drawRidge(w, h, [0.12, 0.34, 0.18, 0.44, 0.24, 0.38, 0.16], h * 0.64, '#2d445c', 'rgba(219, 234, 254, 0.30)');

        // Drifting clouds (behind mid peaks)
        clouds.forEach((c) => {
          if (!noMotion && dt > 0) {
            c.x = (c.x + c.speed * dt) % 1.28;
          }
          const cx = (c.x - 0.14) * w;
          const cy = c.y * h;
          ctx.fillStyle = `rgba(219, 234, 254, ${c.alpha})`;
          ctx.beginPath();
          ctx.ellipse(cx, cy, c.w * 0.5, c.h * 0.55, 0, 0, Math.PI * 2);
          ctx.ellipse(cx - c.w * 0.25, cy + 5, c.w * 0.3, c.h * 0.42, 0, 0, Math.PI * 2);
          ctx.ellipse(cx + c.w * 0.26, cy + 4, c.w * 0.34, c.h * 0.45, 0, 0, Math.PI * 2);
          ctx.fill();
        });

        // Mid mountain ridge + mid-ground cable car
        drawRidge(w, h, [0.22, 0.49, 0.26, 0.56, 0.31, 0.46, 0.2], h * 0.78, '#1e2f42', 'rgba(219, 234, 254, 0.24)');

        drawCableLineAndCar(w, h, time, {
          x0: 0.36,
          y0: 0.62,
          x1: 1.02,
          y1: 0.36,
          sag: 0.032,
          towers: [0.46, 0.85],
          speed: 0.042,
          phase: 0.2,
          reverse: true,
          initialT: 0.55,
          scale: 0.68,
          presetId: 'glacier-pod',
          cableColor: 'rgba(148, 190, 232, 0.45)',
          towerColor: 'rgba(20, 32, 46, 0.78)'
        });

        // Near dark-grey alpine ridge + foreground hero cable car
        drawRidge(w, h, [0.16, 0.38, 0.21, 0.45, 0.22, 0.32, 0.14], h * 0.94, '#111b27', 'rgba(186, 230, 253, 0.14)');

        drawCableLineAndCar(w, h, time, {
          x0: 0.25,
          y0: 0.82,
          x1: 0.98,
          y1: 0.28,
          sag: 0.038,
          towers: [0.35, 0.78],
          speed: 0.055,
          phase: 0.15,
          reverse: false,
          initialT: 0.48,
          scale: 0.98,
          presetId: 'crest-hauler',
          cableColor: 'rgba(203, 224, 247, 0.78)',
          towerColor: 'rgba(15, 23, 34, 0.92)'
        });
      }
    };
  }

  /* ------------------------------------------------------------------------ */
  /* 2D Arcade Mountain Aerial Tramway Environment & Parallax Renderer        */
  /* ------------------------------------------------------------------------ */
  function createSceneRenderer(targetCanvas, ctx, { reducedMotion: noMotion, getSettings }) {
    const motes = Array.from({ length: 42 }, (_, i) => ({
      x: ((i * 97) % 100) / 100,
      y: ((i * 53) % 88) / 100,
      size: 1 + (i % 3) * 0.65,
      speed: 0.03 + (i % 5) * 0.015
    }));

    const highClouds = Array.from({ length: 4 }, (_, i) => ({
      x: i * 0.28,
      y: 0.09 + (i % 2) * 0.07,
      width: 140 + (i % 3) * 45,
      speed: 0.005 + (i % 2) * 0.003
    }));

    const valleyClouds = Array.from({ length: 5 }, (_, i) => ({
      x: i * 0.24,
      y: 0.24 + (i % 3) * 0.085,
      width: 115 + (i % 3) * 42,
      speed: 0.01 + (i % 2) * 0.005
    }));

    let celebrationParticles = [];

    function cablePoint(w, h, progress, currentSim, slot = null) {
      const level = currentSim.level;
      const towers = slot ? slot.towers : level.towers;
      const sag = slot ? slot.sag : level.sag;
      const sway = slot ? slot.cableSway : currentSim.cableSway;
      const yShift = slot ? (slot.cableOffsetY || 0) * h : 0;
      const x = w * (0.10 + 0.80 * progress);
      const startY = Math.min(h * 0.64, h - 110);
      const endY = Math.max(112, h * 0.28);
      const linearY = startY + (endY - startY) * progress + yShift;
      const swayOffset = getCableOffset(progress, towers, sag, sway) * h;
      const clampedY = Math.max(66, Math.min(h - 68, linearY + swayOffset));
      return { x, y: clampedY };
    }

    function cableSlopeAngle(w, h, progress, currentSim, slot = null) {
      const eps = 0.004;
      const p0 = cablePoint(w, h, Math.max(0, progress - eps), currentSim, slot);
      const p1 = cablePoint(w, h, Math.min(1, progress + eps), currentSim, slot);
      return Math.atan2(p1.y - p0.y, p1.x - p0.x);
    }

    function terrainY(w, h, x) {
      const t = x / w;
      if (t < 0.16) return h * (0.89 - (t / 0.16) * 0.09);
      if (t < 0.36) return h * (0.80 + ((t - 0.16) / 0.2) * 0.06);
      if (t < 0.6) return h * (0.86 - ((t - 0.36) / 0.24) * 0.10);
      if (t < 0.82) return h * (0.76 + ((t - 0.6) / 0.22) * 0.05);
      return h * (0.81 - ((t - 0.82) / 0.18) * 0.08);
    }

    function drawSky(w, h, palette, progress, levelNum = 1) {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, palette.skyTop);
      sky.addColorStop(0.54, palette.skyMid);
      sky.addColorStop(1, palette.skyHorizon);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Subtle high-altitude alpine stars on dusk/storm mountain passes
      if (levelNum >= 3) {
        ctx.fillStyle = 'rgba(226, 240, 255, 0.36)';
        for (let i = 0; i < 18; i++) {
          const sx = ((i * 137 + 29) % 100) / 100 * w;
          const sy = ((i * 53 + 11) % 36) / 100 * h;
          const r = i % 3 === 0 ? 1.2 : 0.8;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle sky celestial parallax
      const sunX = w * (0.79 - progress * 0.03);
      const sunY = h * (0.20 + progress * 0.02);
      const radius = Math.min(w, h) * 0.21;
      const glow = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, radius);
      glow.addColorStop(0, palette.celestialGlow);
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.celestial;
      ctx.beginPath();
      ctx.arc(sunX, sunY, Math.max(15, w * 0.019), 0, Math.PI * 2);
      ctx.fill();
    }

    function drawCloudLayer(w, h, dt, windForce, cloudList, parallaxX, alpha, rimAlpha) {
      const driftDir = Math.sign(windForce) || 1;
      const driftSpeed = 1 + Math.abs(windForce) * 2.2;
      ctx.save();
      ctx.translate(parallaxX, 0);
      cloudList.forEach((cloud) => {
        if (!noMotion && dt > 0) {
          cloud.x = (cloud.x + dt * cloud.speed * driftDir * driftSpeed + 1.4) % 1.4;
        }
        const cx = (cloud.x - 0.2) * w;
        const cy = cloud.y * h;
        const cw = cloud.width;

        // Cloud body
        ctx.fillStyle = `rgba(219, 234, 254, ${alpha})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy, cw * 0.5, 14, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - cw * 0.24, cy + 4, cw * 0.31, 10, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + cw * 0.26, cy + 3, cw * 0.33, 11, 0, 0, Math.PI * 2);
        ctx.fill();

        // Top sunlit arcade highlight
        ctx.fillStyle = `rgba(240, 249, 255, ${rimAlpha})`;
        ctx.beginPath();
        ctx.ellipse(cx + 4, cy - 5, cw * 0.34, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    function drawMountainLayer(w, h, peaks, baseY, color, shadeColor, snowColor, parallaxX, parallaxY) {
      const spanStart = -0.25 * w;
      const spanWidth = w * 1.5;

      ctx.save();
      ctx.translate(parallaxX, parallaxY);

      // Base mountain silhouette
      ctx.beginPath();
      ctx.moveTo(spanStart, h + 60);
      peaks.forEach((ratio, index) => {
        const x = spanStart + (index / (peaks.length - 1)) * spanWidth;
        const y = baseY - ratio * h;
        ctx.lineTo(x, y);
      });
      ctx.lineTo(spanStart + spanWidth, h + 60);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();

      // Faceted rock shadow + multi-layered snow-covered peaks
      for (let i = 1; i < peaks.length - 1; i += 2) {
        const px = spanStart + (i / (peaks.length - 1)) * spanWidth;
        const py = baseY - peaks[i] * h;
        const leftX = spanStart + ((i - 1) / (peaks.length - 1)) * spanWidth;
        const leftY = baseY - peaks[i - 1] * h;

        // Shaded left rock facet for 2D arcade depth
        ctx.fillStyle = shadeColor;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(leftX, leftY);
        ctx.lineTo(px, baseY + 25);
        ctx.closePath();
        ctx.fill();

        // Snow cap with sunlit & shaded sides
        const capH = Math.max(15, peaks[i] * h * 0.24);
        ctx.fillStyle = snowColor;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - capH * 1.25, py + capH);
        ctx.lineTo(px - capH * 0.4, py + capH * 0.72);
        ctx.lineTo(px, py + capH * 0.98);
        ctx.lineTo(px + capH * 0.45, py + capH * 0.76);
        ctx.lineTo(px + capH * 1.25, py + capH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    function drawValleyMist(w, h, yRatio, alpha) {
      const y = h * yRatio;
      const grad = ctx.createLinearGradient(0, y - 40, 0, y + 60);
      grad.addColorStop(0, 'rgba(186, 230, 253, 0)');
      grad.addColorStop(0.5, `rgba(186, 230, 253, ${alpha})`);
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y - 40, w, 100);
    }

    function drawBackgroundGondolas(w, h, time, windForce, parallaxX, parallaxY) {
      ctx.save();
      ctx.translate(parallaxX, parallaxY);

      const x0 = -0.1 * w;
      const y0 = h * 0.56;
      const x1 = w * 1.15;
      const y1 = h * 0.34;
      const sag = h * 0.028;

      const bgPoint = (t) => ({
        x: x0 + (x1 - x0) * t,
        y: y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag
      });

      // Distant ridge support pylons
      [0.28, 0.72].forEach((at) => {
        const pt = bgPoint(at);
        ctx.strokeStyle = 'rgba(20, 32, 48, 0.65)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(pt.x - 3, pt.y + 2);
        ctx.lineTo(pt.x - 9, h);
        ctx.moveTo(pt.x + 3, pt.y + 2);
        ctx.lineTo(pt.x + 9, h);
        ctx.stroke();
      });

      // Parallel aerial cable
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.32)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const p = bgPoint(i / 48);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();

      // Two opposing moving background gondolas reusing platform presets
      [
        { phase: 0.15, reverse: false, presetId: 'ridge-runner' },
        { phase: 0.65, reverse: true, presetId: 'timber-cruiser' }
      ].forEach((g) => {
        const rawT = noMotion ? g.phase : (time * 0.032 + g.phase) % 1;
        const t = g.reverse ? 1 - rawT : rawT;
        const pt = bgPoint(t);
        const pAhead = bgPoint(Math.min(1, t + 0.01));
        const pBehind = bgPoint(Math.max(0, t - 0.01));
        const slope = Math.atan2(pAhead.y - pBehind.y, pAhead.x - pBehind.x);
        const sway = noMotion ? 0 : windForce * 0.06 + Math.sin(time * 2.3 + g.phase * 8) * 0.04;

        drawTramwayPlatformSprite(ctx, {
          pivotX: pt.x,
          pivotY: pt.y,
          slopeAngle: slope,
          tilt: sway,
          spec: getPlatformPreset(g.presetId),
          scale: 0.44,
          sheaveSpin: rawT * 36 * (g.reverse ? -1 : 1),
          gyroSpin: time * 8,
          stability: 92,
          time,
          noMotion
        });
      });

      ctx.restore();
    }

    function drawSlopeAndPines(w, h, palette, windForce, time, progress) {
      const steps = 32;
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

      // Snow rim along foreground ridge
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * w;
        const y = terrainY(w, h, x);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(219, 234, 254, 0.24)';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Multi-tiered swaying alpine pines
      const count = Math.ceil(w / 30);
      const sway = noMotion ? 0 : windForce * 4.2 + Math.sin(time * 2.2) * 1.1;
      for (let i = 0; i < count; i++) {
        const x = (i / count) * w + 8 - progress * 8;
        if (x < -20 || x > w + 20) continue;
        const y = terrainY(w, h, Math.max(0, Math.min(w, x))) + 12 + ((i * 19) % 24);
        const size = 10 + ((i * 11) % 16);
        const color = i % 2 === 0 ? palette.pineDark : palette.pineLight;

        ctx.fillStyle = '#272a34';
        ctx.fillRect(x - 1.2, y - 3, 2.4, size * 0.28);

        // Two-tier conifer silhouette
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x + sway * 0.55, y - size * 1.05);
        ctx.lineTo(x - size * 0.58, y);
        ctx.lineTo(x + size * 0.58, y);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(x + sway, y - size * 1.65);
        ctx.lineTo(x - size * 0.42, y - size * 0.62);
        ctx.lineTo(x + size * 0.42, y - size * 0.62);
        ctx.closePath();
        ctx.fill();

        // Subtle snow dusting on upper bough tip
        ctx.fillStyle = 'rgba(224, 242, 254, 0.22)';
        ctx.beginPath();
        ctx.moveTo(x + sway, y - size * 1.65);
        ctx.lineTo(x - size * 0.16 + sway * 0.5, y - size * 1.22);
        ctx.lineTo(x + size * 0.16 + sway * 0.5, y - size * 1.22);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawStationsAndCable(w, h, currentSim, time) {
      const level = currentSim.level;
      const start = cablePoint(w, h, 0, currentSim);
      const end = cablePoint(w, h, 1, currentSim);
      const wheelSpin = currentSim.progress * 45;

      // Detailed Cable Support Towers
      (level.towers || [0.25, 0.75]).forEach((at, idx) => {
        const top = currentSim.triplePlatform && currentSim.platforms && currentSim.platforms[0]
          ? cablePoint(w, h, at, currentSim, currentSim.platforms[0])
          : cablePoint(w, h, at, currentSim);
        const groundY = Math.max(top.y + 46, terrainY(w, h, top.x) + 10);

        // Concrete footing pier
        ctx.fillStyle = '#1e2b3a';
        ctx.fillRect(top.x - 16, groundY - 8, 32, 12);

        // Tapered steel legs with dark contrast border so towers pop cleanly over blue peaks
        ctx.strokeStyle = 'rgba(8, 14, 24, 0.88)';
        ctx.lineWidth = 5.4;
        ctx.beginPath();
        ctx.moveTo(top.x - 5, top.y + 3);
        ctx.lineTo(top.x - 13, groundY - 6);
        ctx.moveTo(top.x + 5, top.y + 3);
        ctx.lineTo(top.x + 13, groundY - 6);
        ctx.stroke();

        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(top.x - 5, top.y + 3);
        ctx.lineTo(top.x - 13, groundY - 6);
        ctx.moveTo(top.x + 5, top.y + 3);
        ctx.lineTo(top.x + 13, groundY - 6);
        ctx.stroke();

        // Lattice cross-braces
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(226, 240, 255, 0.52)';
        for (let r = 0; r < 5; r++) {
          const t0 = r / 5;
          const t1 = (r + 1) / 5;
          const y0 = top.y + 8 + t0 * (groundY - top.y - 14);
          const y1 = top.y + 8 + t1 * (groundY - top.y - 14);
          const w0 = 5 + t0 * 8;
          const w1 = 5 + t1 * 8;
          ctx.beginPath();
          ctx.moveTo(top.x - w0, y0);
          ctx.lineTo(top.x + w1, y1);
          ctx.moveTo(top.x + w0, y0);
          ctx.lineTo(top.x - w1, y1);
          ctx.stroke();
        }

        // Maintenance catwalk platform
        ctx.fillStyle = '#2b3e54';
        ctx.fillRect(top.x - 14, top.y + 9, 28, 3);

        // Saddle crossbar + twin rotating sheave wheels
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(top.x - 15, top.y + 2);
        ctx.lineTo(top.x + 15, top.y + 2);
        ctx.stroke();

        [-7, 7].forEach((wx) => {
          ctx.save();
          ctx.translate(top.x + wx, top.y + 1);
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.rotate(wheelSpin);
          ctx.beginPath();
          ctx.moveTo(-3, 0);
          ctx.lineTo(3, 0);
          ctx.stroke();
          ctx.restore();
        });

        // Aviation warning beacon & multi-node badge on pylon top
        const beaconOn = noMotion || Math.sin(time * 4 + idx * 2) > 0.2;
        if (beaconOn) {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(top.x, top.y - 4, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        if ((level.towers || []).length >= 4) {
          ctx.font = '600 8px "DM Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = currentSim.crossedTowers.has(idx) ? '#7dd3fc' : 'rgba(203, 224, 247, 0.65)';
          ctx.fillText(`N${idx + 1}`, top.x, top.y + 22);
        }
      });

      // Base Departure Station (progress = 0)
      {
        const deckY = start.y + 44;
        const groundY = Math.max(deckY + 26, terrainY(w, h, start.x) + 12);
        ctx.fillStyle = '#152233';
        ctx.fillRect(start.x - 32, deckY, 64, groundY - deckY);
        ctx.fillStyle = '#25384f';
        ctx.fillRect(start.x - 36, deckY - 6, 72, 8);
        // Terminal awning & gantry
        ctx.fillStyle = '#1d2e42';
        ctx.fillRect(start.x - 28, start.y - 12, 34, deckY - start.y + 7);
        ctx.fillStyle = '#334c69';
        ctx.beginPath();
        ctx.moveTo(start.x - 34, start.y - 12);
        ctx.lineTo(start.x - 10, start.y - 24);
        ctx.lineTo(start.x + 14, start.y - 12);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(start.x - 20, start.y - 3, 14, 7);
      }

      // Summit Destination Station (progress = 1)
      {
        const deckY = end.y + 44;
        const groundY = Math.max(deckY + 30, terrainY(w, h, end.x) + 14);
        const approaching = currentSim.progress > 0.85 || currentSim.state === GAME_STATES.WON;

        // Cliffside foundation pier
        ctx.fillStyle = '#142131';
        ctx.fillRect(end.x - 30, deckY, 68, groundY - deckY);
        ctx.fillStyle = '#283d56';
        ctx.fillRect(end.x - 38, deckY - 6, 78, 8);

        // Alpine Summit Chalet Terminal Building
        ctx.fillStyle = '#1b2c40';
        ctx.fillRect(end.x - 6, end.y - 14, 42, deckY - end.y + 9);

        // Snow-topped pitched chalet roof
        ctx.fillStyle = '#334e6b';
        ctx.beginPath();
        ctx.moveTo(end.x - 14, end.y - 14);
        ctx.lineTo(end.x + 16, end.y - 30);
        ctx.lineTo(end.x + 42, end.y - 14);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(224, 242, 254, 0.8)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(end.x - 14, end.y - 14);
        ctx.lineTo(end.x + 16, end.y - 30);
        ctx.lineTo(end.x + 42, end.y - 14);
        ctx.stroke();

        // Warm lit summit observation windows
        ctx.fillStyle = approaching ? '#bae6fd' : '#7dd3fc';
        ctx.fillRect(end.x + 4, end.y - 6, 11, 9);
        ctx.fillRect(end.x + 19, end.y - 6, 11, 9);

        // Cable bullwheel anchor housing
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(end.x, end.y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Docking bay guidance lamps
        for (let l = 0; l < 3; l++) {
          const lx = end.x - 28 + l * 10;
          const ly = deckY - 2;
          ctx.fillStyle = currentSim.state === GAME_STATES.WON
            ? '#7dd3fc'
            : approaching
              ? '#38bdf8'
              : '#fbbf24';
          ctx.beginPath();
          ctx.arc(lx, ly, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Summit windsock / pennant streaming with crosswind force
        const windDir = Math.sign(currentSim.crosswindForce) || 1;
        const windLen = 12 + Math.min(12, currentSim.windSpeed * 0.16);
        const wave = noMotion ? 0 : Math.sin(time * 6 + currentSim.crosswindForce * 2) * 3;
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(end.x + 16, end.y - 30);
        ctx.lineTo(end.x + 16, end.y - 48);
        ctx.stroke();

        ctx.fillStyle = currentSim.state === GAME_STATES.WON ? '#7dd3fc' : '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(end.x + 16, end.y - 47);
        ctx.lineTo(end.x + 16 + windLen * windDir, end.y - 43 + wave);
        ctx.lineTo(end.x + 16, end.y - 38);
        ctx.closePath();
        ctx.fill();

        // Success Docking Animation at Summit Station on WON (beacon rings + summit rays)
        if (currentSim.state === GAME_STATES.WON) {
          const ringPhase = noMotion ? 0.5 : (time * 1.35) % 1;
          for (let r = 0; r < 3; r++) {
            const p = (ringPhase + r * 0.33) % 1;
            ctx.strokeStyle = r % 2 === 0
              ? `rgba(125, 211, 252, ${(1 - p) * 0.78})`
              : `rgba(52, 211, 153, ${(1 - p) * 0.65})`;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(end.x, end.y, 12 + p * 54, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.font = '700 10px "DM Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#a7f3d0';
          ctx.fillText('DOCKED • SAFE', end.x - 10, end.y - 56);
        }
      }

      // Primary track cable(s) + secondary haulage cables
      const segments = 72;
      if (currentSim.triplePlatform && currentSim.platforms && currentSim.platforms.length === 3) {
        // Vertical junction truss ties at departure & summit anchors
        [0, 1].forEach((anchorP) => {
          const topP = cablePoint(w, h, anchorP, currentSim, currentSim.platforms[0]);
          const botP = cablePoint(w, h, anchorP, currentSim, currentSim.platforms[2]);
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(topP.x, topP.y);
          ctx.lineTo(botP.x, botP.y);
          ctx.stroke();
        });

        currentSim.platforms.forEach((slot, idx) => {
          const isSel = idx === currentSim.activePlatformIndex;
          ctx.beginPath();
          for (let i = 0; i <= segments; i++) {
            const p = cablePoint(w, h, i / segments, currentSim, slot);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.lineWidth = isSel ? 5.0 : 3.6;
          ctx.strokeStyle = 'rgba(8, 14, 24, 0.78)';
          ctx.stroke();
          ctx.lineWidth = isSel ? 2.8 : 1.9;
          ctx.strokeStyle = isSel ? '#f8fafc' : 'rgba(186, 230, 253, 0.72)';
          ctx.stroke();

          ctx.lineWidth = 1.2;
          ctx.strokeStyle = isSel ? 'rgba(125, 211, 252, 0.72)' : 'rgba(148, 190, 232, 0.44)';
          ctx.beginPath();
          for (let i = 0; i <= segments; i++) {
            const p = cablePoint(w, h, i / segments, currentSim, slot);
            if (i === 0) ctx.moveTo(p.x, p.y + 4.2);
            else ctx.lineTo(p.x, p.y + 4.2);
          }
          ctx.stroke();
        });
      } else {
        // High-contrast mountain track cable (dark shadow edge + bright silver-white cable)
        ctx.beginPath();
        for (let i = 0; i <= segments; i++) {
          const p = cablePoint(w, h, i / segments, currentSim);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.lineWidth = 5.2;
        ctx.strokeStyle = 'rgba(8, 14, 24, 0.82)';
        ctx.stroke();
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = '#f8fafc';
        ctx.stroke();

        // Secondary haulage cable
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#93c5fd';
        ctx.beginPath();
        for (let i = 0; i <= segments; i++) {
          const p = cablePoint(w, h, i / segments, currentSim);
          if (i === 0) ctx.moveTo(p.x, p.y + 4.5);
          else ctx.lineTo(p.x, p.y + 4.5);
        }
        ctx.stroke();
      }
    }

    function drawHazards(w, h, currentSim, time) {
      (currentSim.routeGusts || currentSim.level.gusts || []).forEach((gust) => {
        const point = cablePoint(w, h, gust.at, currentSim);
        const dir = Math.sign(gust.strength) || 1;
        const dist = Math.abs(currentSim.progress - gust.at);
        const isNear = dist < 0.11;
        const pulse = noMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.5);

        const grad = ctx.createRadialGradient(point.x, point.y - 10, 4, point.x, point.y - 10, 40);
        grad.addColorStop(0, `rgba(251, 191, 36, ${isNear ? 0.26 : 0.12})`);
        grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(point.x, point.y - 10, 40, 0, Math.PI * 2);
        ctx.fill();

        const markerY = point.y - 28;
        ctx.fillStyle = isNear ? 'rgba(253, 224, 138, 0.96)' : 'rgba(251, 191, 36, 0.8)';
        ctx.beginPath();
        ctx.arc(point.x, markerY, isNear ? 3.2 + pulse * 1.4 : 2.5, 0, Math.PI * 2);
        ctx.fill();

        // Swirling wind ribbons
        ctx.strokeStyle = `rgba(251, 191, 36, ${isNear ? 0.85 : 0.45})`;
        ctx.lineWidth = 1.5;
        for (let k = -1; k <= 1; k += 2) {
          const yOff = markerY + k * 7;
          const shift = noMotion ? 0 : (time * 26 * dir) % 11;
          ctx.beginPath();
          ctx.moveTo(point.x - 8 * dir + shift * 0.4, yOff);
          ctx.lineTo(point.x + 7 * dir + shift * 0.4, yOff);
          ctx.lineTo(point.x + 3 * dir + shift * 0.4, yOff - 2.6);
          ctx.stroke();
        }
      });

      if (currentSim.triplePlatform && currentSim.platforms && currentSim.platforms.length === 3) {
        currentSim.platforms.forEach((slot) => {
          (slot.jolts || []).forEach((jolt, idx) => {
            const triggered = slot.triggeredJolts.has(idx);
            const point = cablePoint(w, h, jolt.at, currentSim, slot);
            const dist = jolt.at - slot.progress;
            const isUpcoming = !triggered && dist > 0 && dist < 0.12;
            const y = point.y - 12;

            ctx.save();
            ctx.translate(point.x, y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = triggered
              ? 'rgba(248, 113, 113, 0.2)'
              : isUpcoming
                ? 'rgba(248, 113, 113, 0.98)'
                : 'rgba(248, 113, 113, 0.68)';
            const size = isUpcoming ? 6 : 4.2;
            ctx.fillRect(-size / 2, -size / 2, size, size);
            ctx.restore();

            if (!triggered) {
              ctx.font = '700 7.5px "DM Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillStyle = isUpcoming ? '#fecaca' : 'rgba(252, 165, 165, 0.72)';
              ctx.fillText(slot.id, point.x, y - 7);
            }
          });
        });
      } else {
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
            ? 'rgba(248, 113, 113, 0.22)'
            : isUpcoming
              ? 'rgba(248, 113, 113, 0.98)'
              : 'rgba(248, 113, 113, 0.68)';
          const size = isUpcoming ? 6 : 4.4;
          ctx.fillRect(-size / 2, -size / 2, size, size);
          ctx.restore();
        });
      }

      // Scheduled Gravity Rotation Nodes along route
      (currentSim.level.gravitySchedule || []).forEach((evt, idx) => {
        const triggered = currentSim.triggeredGravitySchedule.has(idx);
        const point = cablePoint(w, h, evt.at, currentSim);
        const dist = evt.at - currentSim.progress;
        const isWarning = !triggered && dist > 0 && dist <= 0.08;
        const y = point.y - 24;

        ctx.save();
        ctx.fillStyle = triggered
          ? 'rgba(125, 211, 252, 0.2)'
          : isWarning
            ? 'rgba(251, 191, 36, 0.92)'
            : 'rgba(125, 211, 252, 0.55)';
        ctx.strokeStyle = isWarning ? '#fef3c7' : '#bae6fd';
        ctx.lineWidth = isWarning ? 1.8 : 1;
        ctx.beginPath();
        ctx.arc(point.x, y, isWarning ? 8 : 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.font = '700 8px "DM Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#09111b';
        ctx.fillText('G', point.x, y + 0.5);
        ctx.restore();
      });

      // Summit Storm stage transition gates along route (Stage 2 at 34%, Stage 3 at 68%)
      if (currentSim.level.summitStorm && Array.isArray(currentSim.level.stormStages)) {
        currentSim.level.stormStages.slice(1).forEach((st) => {
          const topP = currentSim.platforms && currentSim.platforms[0]
            ? cablePoint(w, h, st.start, currentSim, currentSim.platforms[0])
            : cablePoint(w, h, st.start, currentSim);
          const botP = currentSim.platforms && currentSim.platforms[2]
            ? cablePoint(w, h, st.start, currentSim, currentSim.platforms[2])
            : topP;
          const reached = currentSim.progress >= st.start;
          const warning = !reached && currentSim.progress >= st.warnAt;
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = reached
            ? 'rgba(125, 211, 252, 0.25)'
            : warning
              ? 'rgba(251, 191, 36, 0.85)'
              : 'rgba(148, 190, 232, 0.42)';
          ctx.lineWidth = warning ? 1.8 : 1.1;
          ctx.beginPath();
          ctx.moveTo(topP.x, topP.y - 18);
          ctx.lineTo(botP.x, botP.y + 18);
          ctx.stroke();

          ctx.font = '700 8px "DM Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = reached ? 'rgba(148, 190, 232, 0.45)' : warning ? '#fde68a' : '#bae6fd';
          ctx.fillText(`STG ${st.stage}`, topP.x, topP.y - 24);
          ctx.restore();
        });
      }
    }

    function drawWindAndParticles(w, h, currentSim, dt, time) {
      const dir = Math.sign(currentSim.crosswindForce) || 1;
      const windSpeed = currentSim.windSpeed || 0;
      const gustStrength = Math.abs(currentSim.gustForce || 0);
      const isStrongWind = windSpeed >= 24 || gustStrength > 0.06;
      const speedScale = 1 + Math.abs(currentSim.crosswindForce) * 5.2;

      ctx.save();
      motes.forEach((m, idx) => {
        if (!noMotion && dt > 0) {
          m.x = (m.x + dt * m.speed * dir * speedScale + 1) % 1;
          m.y = (m.y + dt * (0.015 + windSpeed * 0.00075) + 1) % 0.9;
        }
        const px = m.x * w;
        const py = m.y * h;
        const streakLen = Math.min(48, 6 + windSpeed * 0.56);
        const shearY = isStrongWind ? Math.sin(time * 3 + idx) * 2.4 : -1.5;

        if ((idx % 3 === 0 && windSpeed > 7) || (idx % 2 === 0 && isStrongWind)) {
          const alpha = Math.min(0.46, 0.1 + windSpeed / 200 + (gustStrength > 0.06 ? 0.08 : 0));
          ctx.strokeStyle = gustStrength > 0.08
            ? `rgba(253, 230, 138, ${alpha})`
            : `rgba(219, 234, 254, ${alpha})`;
          ctx.lineWidth = isStrongWind ? 1.45 : 1.15;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + streakLen * dir, py + shearY);
          ctx.stroke();
        } else {
          ctx.fillStyle = isStrongWind ? 'rgba(226, 240, 254, 0.34)' : 'rgba(226, 240, 254, 0.22)';
          ctx.beginPath();
          ctx.arc(px, py, isStrongWind ? m.size * 1.15 : m.size, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // Swirling mountain wind eddies and strong-wind mastery aura around tramway
      if (isStrongWind || currentSim.windMasteryActive) {
        const carPoint = cablePoint(w, h, currentSim.progress, currentSim);
        if (isStrongWind) {
          const eddyAlpha = Math.min(0.44, 0.14 + windSpeed / 190 + gustStrength * 0.65);
          ctx.strokeStyle = gustStrength > 0.06
            ? `rgba(251, 191, 36, ${eddyAlpha})`
            : `rgba(147, 197, 253, ${eddyAlpha})`;
          ctx.lineWidth = 1.4;
          for (let e = 0; e < 3; e++) {
            const phase = noMotion ? e * 2.1 : time * (2.6 + e * 0.5) + e * 2.1;
            const cx = carPoint.x + Math.sin(phase) * (34 + e * 14) * dir;
            const cy = carPoint.y - 12 + Math.cos(phase * 1.3) * (16 + e * 6);
            const r = 10 + e * 5;
            ctx.beginPath();
            ctx.arc(cx, cy, r, phase, phase + Math.PI * 1.15);
            ctx.stroke();
          }
        }
        if (currentSim.windMasteryActive && currentSim.state === GAME_STATES.PLAYING) {
          const halo = ctx.createRadialGradient(carPoint.x, carPoint.y + 8, 8, carPoint.x, carPoint.y + 8, 44);
          halo.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
          halo.addColorStop(1, 'rgba(52, 211, 153, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(carPoint.x, carPoint.y + 8, 44, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (celebrationParticles.length) {
        for (let i = celebrationParticles.length - 1; i >= 0; i--) {
          const p = celebrationParticles[i];
          if (!noMotion && dt > 0) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 0.28 * dt;
            p.vx *= Math.max(0, 1 - dt * 0.45);
            p.life -= dt;
          }
          if (p.life <= 0) {
            celebrationParticles.splice(i, 1);
            continue;
          }
          const alpha = Math.max(0, p.life / p.maxLife);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = alpha;
          const sz = p.size || 4;
          ctx.beginPath();
          ctx.arc(p.x * w, p.y * h, sz * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    function drawTramway(w, h, currentSim, time) {
      const settings = getSettings();
      const scale = Math.max(0.85, Math.min(1.12, Math.min(w / 760, h / 500)));

      if (currentSim.triplePlatform && currentSim.platforms && currentSim.platforms.length === 3) {
        const points = currentSim.platforms.map((slot) => cablePoint(w, h, slot.progress, currentSim, slot));
        const syncColor = (currentSim.syncPct ?? 100) >= 70
          ? 'rgba(52, 211, 153, 0.45)'
          : (currentSim.syncPct ?? 100) >= 40
            ? 'rgba(251, 191, 36, 0.55)'
            : 'rgba(248, 113, 113, 0.65)';

        // Interconnected junction synchronization linkage lines (A - B - C)
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = syncColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y + 18);
        ctx.lineTo(points[1].x, points[1].y + 18);
        ctx.lineTo(points[2].x, points[2].y + 18);
        ctx.stroke();
        ctx.restore();

        // Draw unselected platforms first, then active platform on top
        const order = [0, 1, 2].sort((a, b) => (a === currentSim.activePlatformIndex ? 1 : b === currentSim.activePlatformIndex ? -1 : a - b));
        order.forEach((idx) => {
          const slot = currentSim.platforms[idx];
          const isSel = idx === currentSim.activePlatformIndex;
          const cable = points[idx];
          const slopeAngle = cableSlopeAngle(w, h, slot.progress, currentSim, slot);
          const stab = slot.stabilityPct;
          const microSway = currentSim.state === GAME_STATES.PLAYING && !noMotion ? Math.sin(time * 2.1 + idx) * 0.004 : 0;

          ctx.save();
          if (!isSel) ctx.globalAlpha = 0.88;
          drawTramwayPlatformSprite(ctx, {
            pivotX: cable.x,
            pivotY: cable.y + 1,
            slopeAngle,
            tilt: slot.angle + microSway,
            spec: slot.platform.spec,
            scale: scale * (isSel ? 0.84 : 0.75),
            sheaveSpin: slot.platform.sheaveSpin,
            gyroSpin: currentSim.gyroSpin,
            gimbalTilt: slot.platform.gimbalTilt,
            steerInput: slot.smoothedSteer || 0,
            gyroActive: isSel && currentSim.gyroActive,
            stability: stab,
            suspensionLoad: slot.platform.suspensionLoad,
            showWarningBeacon: currentSim.state === GAME_STATES.PLAYING,
            showGravityLine: isSel && settings.gravityGuide,
            gravityAngle: currentSim.gravityVisualAngle || 0,
            gravityShiftFlash: currentSim.gravityShiftBannerTimer > 0,
            joltProgress: slot.activeJolt ? Math.max(0, 1 - slot.activeJolt.timer / 1.35) : null,
            time,
            noMotion
          });

          // Platform key/ID sky badge & active selection ring
          const badgeY = cable.y - (isSel ? 22 : 18);
          if (isSel) {
            const lowEnergy = currentSim.state === GAME_STATES.PLAYING && currentSim.gyroCharge <= 0.28;
            const criticalEnergy = currentSim.gyroCharge <= 0.15;
            const ringFlash = noMotion || Math.sin(time * 10) > -0.2;
            ctx.strokeStyle = lowEnergy && ringFlash
              ? (criticalEnergy ? '#f87171' : '#fbbf24')
              : currentSim.gyroActive ? '#e0f2fe' : '#38bdf8';
            ctx.lineWidth = lowEnergy ? 2.0 : 1.6;
            ctx.beginPath();
            ctx.arc(cable.x, cable.y + 16, 26 * scale, 0, Math.PI * 2);
            ctx.stroke();

            if (lowEnergy && ringFlash) {
              ctx.font = '700 7.5px "DM Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillStyle = criticalEnergy ? '#fecaca' : '#fde68a';
              ctx.fillText(
                currentSim.gyroCharge <= 0.03 ? 'GYRO DEPLETED' : `LOW ENERGY ${Math.round(currentSim.gyroCharge * 100)}%`,
                cable.x,
                cable.y + 44 * scale
              );
            }
          }
          ctx.fillStyle = isSel
            ? 'rgba(14, 116, 144, 0.92)'
            : stab < 45
              ? 'rgba(153, 27, 27, 0.9)'
              : 'rgba(15, 23, 42, 0.84)';
          ctx.strokeStyle = isSel ? '#7dd3fc' : stab < 45 ? '#f87171' : 'rgba(148, 190, 232, 0.45)';
          ctx.lineWidth = 1;
          drawRoundedRect(ctx, cable.x - 20, badgeY - 9, 40, 15, 4);
          ctx.fill();
          ctx.stroke();

          ctx.font = '700 8.5px "DM Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = slot.clamped ? '#94a3b8' : '#f8fafc';
          ctx.fillText(slot.clamped ? `${slot.keyHint}:${slot.id} LOCK` : `${slot.keyHint}:${slot.id} ${stab}%`, cable.x, badgeY - 1.2);

          if (!slot.clamped && currentSim.state === GAME_STATES.PLAYING && ((slot.unstableTimer || 0) > 0.35 || stab < 38)) {
            const rem = Math.max(0, 4.5 - (slot.unstableTimer || 0));
            const pulse = noMotion || Math.sin(time * 12) > -0.15;
            if (pulse) {
              ctx.font = '700 7.5px "DM Mono", monospace';
              ctx.fillStyle = rem < 1.8 || stab <= 15 ? '#fca5a5' : '#fde68a';
              ctx.fillText(`⚠ ${rem.toFixed(1)}s`, cable.x, badgeY - 14);
            }
          }
          ctx.restore();
        });
        return;
      }

      // Companion tramway platform (experiences different wind forces via its own windExposure)
      if (currentSim.level.multiPlatform) {
        const syncP = 1 - currentSim.progress;
        const syncCable = cablePoint(w, h, syncP, currentSim);
        const syncSlope = cableSlopeAngle(w, h, syncP, currentSim);
        const companionSpec = getPlatformPreset(
          currentSim.level.id === 'windy-mountain-pass' ? 'ridge-runner' : 'timber-cruiser'
        );
        const playerSpec = currentSim.platform ? currentSim.platform.spec : getPlatformPreset(currentSim.level);
        const windDiffRatio = (companionSpec.windExposure ?? 1) / (playerSpec.windExposure ?? 1);
        const companionTilt = (currentSim.crosswindForce * 0.24 * windDiffRatio) + currentSim.angle * 0.45;
        ctx.save();
        ctx.globalAlpha = 0.84;
        drawTramwayPlatformSprite(ctx, {
          pivotX: syncCable.x,
          pivotY: syncCable.y + 4.5,
          slopeAngle: syncSlope,
          tilt: companionTilt,
          spec: companionSpec,
          scale: scale * 0.76,
          sheaveSpin: -currentSim.progress * 52,
          gyroSpin: currentSim.gyroSpin,
          gimbalTilt: -(currentSim.smoothedSteer || 0) * 0.25,
          gyroActive: currentSim.gyroActive,
          stability: getStability(currentSim),
          time,
          noMotion
        });
        ctx.restore();
      }

      const cable = cablePoint(w, h, currentSim.progress, currentSim);
      const slopeAngle = cableSlopeAngle(w, h, currentSim.progress, currentSim);
      const stability = getStability(currentSim);
      const microSway = currentSim.state === GAME_STATES.PLAYING && !noMotion ? Math.sin(time * 2.1) * 0.006 : 0;
      const tilt = currentSim.angle + microSway;
      const platform = currentSim.platform;
      const spec = platform ? platform.spec : getPlatformPreset(currentSim.level);

      drawTramwayPlatformSprite(ctx, {
        pivotX: cable.x,
        pivotY: cable.y + 1,
        slopeAngle,
        tilt,
        spec,
        scale,
        sheaveSpin: platform ? platform.sheaveSpin : currentSim.progress * 60,
        gyroSpin: currentSim.gyroSpin,
        gimbalTilt: platform ? platform.gimbalTilt : 0,
        steerInput: currentSim.smoothedSteer || 0,
        gyroActive: currentSim.gyroActive,
        stability,
        suspensionLoad: platform ? platform.suspensionLoad : 1,
        showWarningBeacon: currentSim.state === GAME_STATES.PLAYING,
        showGravityLine: settings.gravityGuide,
        gravityAngle: currentSim.gravityVisualAngle || 0,
        gravityShiftFlash: currentSim.gravityShiftBannerTimer > 0,
        joltProgress: currentSim.activeJolt ? Math.max(0, 1 - currentSim.activeJolt.timer / 1.35) : null,
        time,
        noMotion
      });

      if (currentSim.state === GAME_STATES.PLAYING && ((currentSim.unstableTimer || 0) > 0.35 || stability < 38)) {
        const rem = Math.max(0, 4.5 - (currentSim.unstableTimer || 0));
        const flash = noMotion || Math.sin(time * 12) > -0.15;
        if (flash) {
          ctx.save();
          ctx.strokeStyle = rem < 1.8 || stability <= 15 ? 'rgba(248, 113, 113, 0.92)' : 'rgba(251, 191, 36, 0.85)';
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.arc(cable.x, cable.y + 20, 34 * scale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.font = '700 8px "DM Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = rem < 1.8 || stability <= 15 ? '#fecaca' : '#fde68a';
          ctx.fillText(`⚠ UNSTABLE ${rem.toFixed(1)}s`, cable.x, cable.y - 24);
          ctx.restore();
        }
      }

      if (currentSim.state === GAME_STATES.PLAYING && currentSim.gyroCharge <= 0.28) {
        const criticalEnergy = currentSim.gyroCharge <= 0.15;
        const flash = noMotion || Math.sin(time * 10) > -0.2;
        if (flash) {
          ctx.save();
          ctx.strokeStyle = criticalEnergy ? 'rgba(248, 113, 113, 0.85)' : 'rgba(251, 191, 36, 0.82)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cable.x, cable.y + 20, 30 * scale, 0, Math.PI * 2);
          ctx.stroke();
          ctx.font = '700 8px "DM Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = criticalEnergy ? '#fecaca' : '#fde68a';
          ctx.fillText(
            currentSim.gyroCharge <= 0.03 ? '⚡ GYRO DEPLETED' : `⚡ LOW ENERGY ${Math.round(currentSim.gyroCharge * 100)}%`,
            cable.x,
            cable.y + 52 * scale
          );
          ctx.restore();
        }
      }
    }

    function drawPointerControlReticle(pointer) {
      if (!pointer) return;
      const powerPct = Math.round(Math.abs(pointer.steer) * 100);
      const dirLabel = pointer.steer < 0 ? '↺ CCW' : pointer.steer > 0 ? '↻ CW' : 'GYRO';
      const color = pointer.boost ? '#e0f2fe' : '#7dd3fc';

      ctx.save();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(pointer.anchorX, pointer.anchorY, 20, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pointer.anchorX, pointer.anchorY);
      ctx.lineTo(pointer.currentX, pointer.anchorY);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pointer.currentX, pointer.anchorY, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 10px "DM Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8f1f8';
      ctx.fillText(
        `${dirLabel} ${powerPct}%${pointer.boost ? ' • BOOST' : ''}`,
        pointer.anchorX,
        pointer.anchorY - 27
      );
      ctx.restore();
    }

    return {
      resetParticles() {
        celebrationParticles = [];
      },
      spawnCelebration() {
        if (noMotion) return;
        const colors = ['#7dd3fc', '#fbbf24', '#34d399', '#e8f1f8', '#38bdf8'];
        for (let i = 0; i < 48; i++) {
          const angle = (i / 48) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
          const speed = 0.08 + Math.random() * 0.26;
          celebrationParticles.push({
            x: 0.90,
            y: 0.34,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 0.18,
            size: 3 + (i % 3) * 1.4,
            life: 1.9,
            maxLife: 1.9,
            color: colors[i % colors.length]
          });
        }
      },
      draw(currentSim, time, dt, pointerState = null) {
        const sized = sizeCanvasToDisplay(targetCanvas, ctx);
        if (!sized) return;
        const { w, h } = sized;

        const settings = getSettings();
        const palette = currentSim.level.palette;
        const stability = getStability(currentSim);
        const p = currentSim.progress;

        ctx.save();
        if (
          settings.shake &&
          !noMotion &&
          currentSim.state === GAME_STATES.PLAYING &&
          (stability < 32 || currentSim.activeJolt)
        ) {
          const intensity = currentSim.activeJolt ? 2.4 : 1.7;
          ctx.translate((Math.random() - 0.5) * intensity, (Math.random() - 0.5) * intensity);
        }

        // Layer 0: Sky & celestial body
        drawSky(w, h, palette, p, currentSim.level.number);
        drawCloudLayer(w, h, dt, currentSim.crosswindForce, highClouds, -p * 10, 0.05, 0.06);

        // Layer 1: Distant snow-covered alpine range (slowest mountain parallax)
        drawMountainLayer(
          w,
          h,
          [0.12, 0.28, 0.15, 0.35, 0.2, 0.33, 0.16, 0.29, 0.13],
          h * 0.57,
          palette.mountainFar,
          'rgba(10, 18, 30, 0.16)',
          palette.snowCap,
          -p * 18,
          p * 5
        );

        // Layer 2: Mid-range jagged snow peaks + background moving gondolas
        drawMountainLayer(
          w,
          h,
          [0.2, 0.45, 0.22, 0.52, 0.28, 0.46, 0.21, 0.41, 0.19],
          h * 0.71,
          palette.mountainMid,
          'rgba(10, 18, 30, 0.2)',
          palette.snowCap,
          -p * 34,
          p * 10
        );
        drawBackgroundGondolas(w, h, time, currentSim.crosswindForce, -p * 38, p * 11);

        // Layer 3: Valley mist & drifting clouds
        drawValleyMist(w, h, 0.56, 0.07);
        drawCloudLayer(w, h, dt, currentSim.crosswindForce, valleyClouds, -p * 42, 0.09, 0.12);

        // Layer 4: Near mountain silhouettes
        drawMountainLayer(
          w,
          h,
          [0.14, 0.56, 0.28, 0.62, 0.22, 0.54, 0.3, 0.48, 0.25],
          h * 0.81,
          palette.mountainNear,
          'rgba(8, 14, 24, 0.25)',
          palette.snowCap,
          -p * 54,
          p * 15
        );

        // Layer 5: Foreground terrain, swaying pines, stations, towers, cables & stabilization tramway
        drawSlopeAndPines(w, h, palette, currentSim.crosswindForce, time, p);
        drawStationsAndCable(w, h, currentSim, time);
        drawHazards(w, h, currentSim, time);
        drawWindAndParticles(w, h, currentSim, dt, time);
        drawTramway(w, h, currentSim, time);
        if (currentSim.state === GAME_STATES.PLAYING) {
          drawPointerControlReticle(pointerState);
        }

        if (currentSim.state === GAME_STATES.LOST || (currentSim.state === GAME_STATES.PLAYING && stability < 28)) {
          ctx.fillStyle = `rgba(248, 113, 113, ${currentSim.state === GAME_STATES.LOST ? 0.15 : 0.05})`;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.restore();
      }
    };
  }

  ui.setScreen(true);
  ui.setLevel(sim.level);
  ui.update(sim, controls.getInput());
  window.addEventListener('resize', resizeAllCanvases);
  if (typeof ResizeObserver !== 'undefined') {
    const stageEl = document.getElementById('game-stage');
    const homeEl = document.getElementById('home-screen');
    const ro = new ResizeObserver(() => resizeAllCanvases());
    if (stageEl) ro.observe(stageEl);
    if (homeEl) ro.observe(homeEl);
  }
  document.addEventListener('fullscreenchange', resizeAllCanvases);
  document.addEventListener('webkitfullscreenchange', resizeAllCanvases);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && sim.state === GAME_STATES.PLAYING) {
      togglePause();
    } else if (!document.hidden) {
      lastFrame = 0;
    }
  });
  resizeAllCanvases();
  requestAnimationFrame(frame);
})(window);
