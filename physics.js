/**
 * 2D Aerial Tramway Physics & Centralized Game-State Machine.
 * Implements fixed-substep rotational dynamics:
 *   - Angular velocity & angular acceleration
 *   - Platform tilt (angle from vertical)
 *   - Gravity restoring torque (downward g)
 *   - Crosswind force & gusts
 *   - External force (shock impulses & pylon joint disturbances)
 *   - Cable oscillation (damped harmonic span sway coupled to platform)
 *   - Viscous damping & smooth bearing friction
 *   - Cable-sheave gyroscope counter-torque (manual steer + high-RPM boost)
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  const GAME_STATES = Object.freeze({
    HOME: 'home',
    READY: 'ready',
    PLAYING: 'playing',
    PAUSED: 'paused',
    WON: 'won',
    LOST: 'lost'
  });

  const VALID_TRANSITIONS = Object.freeze({
    [GAME_STATES.HOME]: new Set([GAME_STATES.PLAYING, GAME_STATES.READY, GAME_STATES.HOME]),
    [GAME_STATES.READY]: new Set([GAME_STATES.PLAYING, GAME_STATES.READY, GAME_STATES.HOME]),
    [GAME_STATES.PLAYING]: new Set([GAME_STATES.PAUSED, GAME_STATES.WON, GAME_STATES.LOST, GAME_STATES.READY, GAME_STATES.PLAYING, GAME_STATES.HOME]),
    [GAME_STATES.PAUSED]: new Set([GAME_STATES.PLAYING, GAME_STATES.READY, GAME_STATES.HOME]),
    [GAME_STATES.WON]: new Set([GAME_STATES.PLAYING, GAME_STATES.READY, GAME_STATES.HOME]),
    [GAME_STATES.LOST]: new Set([GAME_STATES.PLAYING, GAME_STATES.READY, GAME_STATES.HOME])
  });

  /**
   * Adjustable physics tuning constants.
   * Keep values balanced so stabilization feels responsive without jitter or spikes.
   */
  const PHYSICS_CONSTANTS = Object.freeze({
    FIXED_DT: 1 / 120,           // fixed physics substep (s) for frame-rate independence
    MAX_FRAME_DT: 0.04,          // clamp frame delta to avoid tab-switch jumps
    GRAVITY: 9.81,               // downward gravitational acceleration (m/s^2)
    ARM_LENGTH: 4.8,             // effective suspension pendulum arm (m)
    GRAVITY_SCALE: 0.56,         // rotational gravity torque scaling
    MAX_TILT: 0.80,              // capsize threshold (radians, ~45.8 deg)
    CRITICAL_STABILITY: 10,      // critical stability % threshold
    CRITICAL_STABILITY_HOLD: 0.35, // continuous grace period below critical stability (avoids unfair spike losses)
    UNSTABLE_THRESHOLD: 38,      // stability % below which instability timer accumulates
    MAX_UNSTABLE_DURATION: 4.5,  // max continuous unstable seconds before failure
    SAFE_DOCK_MIN_STABILITY: 25, // minimum stability (%) required to dock safely at station
    MAX_ANGULAR_VELOCITY: 2.5,   // safety cap preventing erratic spin spikes (rad/s)

    // Damping & bearing friction
    DAMPING_COEFF: 1.78,         // viscous rotational air/hydraulic damping
    FRICTION_COEFF: 0.16,        // smooth cable-sheave pivot friction

    // Gyroscope stabilization & counter-torque
    GYRO_STEER_TORQUE: 2.95,     // manual counter-steer torque authority
    GYRO_STEER_RAMP: 11.5,       // input smoothing rate (1/s) to prevent twitchiness
    GYRO_CORRECTIVE_GAIN: 0.55,  // extra stabilization boost when steering toward balance
    GYRO_PASSIVE_RESTORE: 0.36,  // baseline spinning-sheave gyro centering torque
    GYRO_BOOST_RESTORE: 1.85,    // high-RPM active proportional centering gain
    GYRO_BOOST_DAMPING: 2.75,    // extra rotational damping during high-RPM gyro boost
    BASE_GYRO_RPM: 2600,         // idle cable-sheave gyroscope RPM
    BOOST_GYRO_RPM: 9400,        // boosted gyroscope RPM

    // Cable oscillation (spring-damper harmonic sway)
    CABLE_SWAY_STIFFNESS: 20.0,
    CABLE_SWAY_DAMPING: 3.1,
    CABLE_SWAY_COUPLING: 1.85,

    // Wind & HUD lookahead scales
    MAX_WIND_SPEED: 82,
    GUST_LOOKAHEAD: 0.11,
    JOLT_LOOKAHEAD: 0.10
  });

  /**
   * Creates a reusable tramway platform instance from a level's platform preset.
   * @param {object} level
   */
  function createPlatformEntity(level) {
    const fallback = {
      id: 'ridge-runner',
      modelName: 'MK I DAWN SHUTTLE',
      width: 54,
      height: 34,
      armLength: 46,
      mass: 1.0,
      gyroAuthority: 1.0,
      windExposure: 1.0,
      hullColor: '#1e3247',
      roofColor: '#cbd5e1',
      trimColor: '#93d5ff',
      glassColor: '#38bdf8',
      deckColor: '#0f172a',
      finColor: '#3b82f6'
    };
    const spec = Object.assign({}, fallback, level && level.platform ? level.platform : {});
    return {
      spec,
      sheaveSpin: 0,
      gimbalTilt: 0,
      suspensionLoad: 1,
      steerInput: 0
    };
  }

  const GRAVITY_DIRECTIONS = Object.freeze([
    { step: 0, label: 'DOWN', degrees: 0, x: 0, y: 1 },
    { step: 1, label: 'LEFT', degrees: 90, x: -1, y: 0 },
    { step: 2, label: 'UP', degrees: 180, x: 0, y: -1 },
    { step: 3, label: 'RIGHT', degrees: 270, x: 1, y: 0 }
  ]);

  const GUST_NAMES = [
    'WEST PASS GALE',
    'EAST RIDGE SQUALL',
    'CANYON CROSS-GUST',
    'NORTH SHEAR BLAST',
    'SUMMIT PASS GUST'
  ];

  function buildRouteGusts(level) {
    const base = level && level.gusts ? level.gusts : [];
    if (!level || !level.windRandomized) return base;
    if (level.summitStorm) {
      // Preserve staged Summit Storm gust pacing while randomizing sign cleanly
      return base.map((g, i) => {
        const dir = i === 0 ? (Math.random() < 0.5 ? -1 : 1) : (i % 2 === 0 ? -1 : 1) * (Math.random() < 0.7 ? 1 : -1);
        const mag = Math.abs(g.strength);
        return {
          at: clamp(g.at + (Math.random() - 0.5) * 0.025, 0.12, 0.93),
          width: g.width || 0.045,
          strength: (dir || 1) * mag,
          label: g.label || GUST_NAMES[i % GUST_NAMES.length]
        };
      });
    }
    const slots = [0.17, 0.36, 0.55, 0.73, 0.89];
    let dir = Math.random() < 0.5 ? 1 : -1;
    return slots.map((slotAt, i) => {
      // Alternate primary sign with occasional variation while ramping strength progressively
      if (i > 0 && Math.random() < 0.8) dir = -dir;
      const jitter = (Math.random() - 0.5) * 0.03;
      const progressiveStrength = 0.66 + i * 0.085; // 0.66 -> 1.00 (always bounded below gyro torque)
      return {
        at: clamp(slotAt + jitter, 0.12, 0.93),
        width: 0.045,
        strength: dir * progressiveStrength,
        label: GUST_NAMES[i % GUST_NAMES.length]
      };
    });
  }

  function buildTriplePlatforms(level) {
    if (!level || !level.triplePlatform || !Array.isArray(level.platformsConfig)) return [];
    const getPreset = GyroCable.Levels && GyroCable.Levels.getPlatformPreset;
    return level.platformsConfig.map((cfg) => {
      const preset = getPreset ? getPreset(cfg.presetId || level.platform) : level.platform;
      return {
        id: cfg.id,
        label: cfg.label || `Platform ${cfg.id}`,
        keyHint: cfg.keyHint || '',
        cableOffsetY: cfg.cableOffsetY || 0,
        towers: cfg.towers || level.towers || [0.22, 0.52, 0.81],
        sag: cfg.sag ?? level.sag ?? 0.036,
        swayFreq: cfg.swayFreq ?? 1,
        swayAmp: cfg.swayAmp ?? 1,
        progressOffset: cfg.progressOffset || 0,
        jolts: cfg.jolts || [],
        platform: createPlatformEntity({ platform: preset }),
        progress: clamp(cfg.progressOffset || 0, 0, 0.9),
        angle: 0,
        angularVelocity: 0,
        angularAcceleration: 0,
        platformMomentum: 0,
        maxTilt: 0,
        smoothedSteer: 0,
        stabilityPct: 100,
        unstableTimer: 0,
        criticalTimer: 0,
        cableSway: 0,
        cableSwayVelocity: 0,
        swayTorque: 0,
        externalForce: 0,
        externalPulseTimer: 0,
        triggeredJolts: new Set(),
        crossedTowers: new Set(),
        activeJolt: null,
        upcomingJolt: null,
        gyroTorque: 0,
        gravityTorque: 0,
        dampingTorque: 0,
        frictionTorque: 0
      };
    });
  }

  /**
   * Creates a fresh simulation state object for the selected mountain route.
   * @param {object} level
   * @param {string} [initialState]
   * @param {number} [initialActionSeq]
   */
  function createSimulation(level, initialState = GAME_STATES.HOME, initialActionSeq = 0) {
    const shiftInterval = (level && level.gravityShiftActions) || 0;
    const platforms = buildTriplePlatforms(level);
    const triplePlatform = platforms.length === 3;
    return {
      state: initialState,
      level,
      triplePlatform,
      platforms,
      activePlatformIndex: 0,
      syncPct: 100,
      syncSpreadDeg: 0,
      syncBonusActive: false,
      syncBonusPoints: 0,
      tripleAvgStability: 100,
      routeGusts: buildRouteGusts(level),
      platform: triplePlatform ? platforms[0].platform : createPlatformEntity(level),
      progress: 0,
      cableSpeed: 1 / level.duration,
      repositionFactor: 1,
      elapsed: 0,
      timeRemaining: level && level.timeLimit ? level.timeLimit : null,
      objectives: [],
      stormStage: level && level.summitStorm ? 1 : 0,
      stormStageLabel: level && level.summitStorm && level.stormStages ? level.stormStages[0].label : '',
      stormStageProgress: 0,
      upcomingStormStage: level && level.summitStorm && level.stormStages
        ? { stage: 1, label: level.stormStages[0].label, warning: level.stormStages[0].warning }
        : null,
      stormBannerTimer: level && level.summitStorm ? 2.1 : 0,

      // Platform rotation, tilt & momentum kinematics
      angle: 0,
      angularVelocity: 0,
      angularAcceleration: 0,
      platformMomentum: 0,
      maxTilt: 0,
      smoothedSteer: 0,

      // Gravity direction state (rotates 90 deg CW on scheduled or action-based shifts)
      gravityStep: 0,
      gravityShiftCount: 0,
      gravityVisualAngle: 0,
      gravityDirection: { x: 0, y: 1 },
      gravityLabel: 'DOWN',
      gravityDegrees: 0,
      gravityTorque: 0,
      gravityShiftBannerTimer: 0,
      triggeredGravitySchedule: new Set(),
      upcomingGravityShift: null, // { label, degrees, distance, byAction }
      playerActions: 0,
      actionsUntilShift: shiftInterval,
      lastActionSeq: initialActionSeq,

      // Cable-sheave gyroscope stabilization
      gyroCharge: 1,
      gyroActive: false,
      gyroSteerConsuming: false,
      gyroAuthorityScale: 1,
      gyroEnergyState: 'NOMINAL',
      gyroRpm: PHYSICS_CONSTANTS.BASE_GYRO_RPM,
      gyroSpin: 0,
      gyroTorque: 0,

      // Damping & friction telemetry
      dampingTorque: 0,
      frictionTorque: 0,

      // Crosswind, prediction & external force telemetry
      windSeedA: Math.random() * Math.PI * 2,
      windSeedB: Math.random() * Math.PI * 2,
      windSpeed: 0,
      crosswindForce: 0,
      gustForce: 0,
      activeGustLabel: '',
      windDirection: 1,
      upcomingGust: null,
      windForecast: { direction: 1, speed: 0, trend: 'STEADY' },
      windMasteryActive: false,
      windBonusPoints: 0,
      externalForce: 0,
      externalPulseTimer: 0,

      // Dynamic cable oscillation (harmonic sway along current span)
      cableSway: 0,
      cableSwayVelocity: 0,
      swayTorque: 0,

      // External jolts & pylon joints
      triggeredJolts: new Set(),
      crossedTowers: new Set(),
      activeJolt: null,        // { label, impulse, timer }
      upcomingJolt: null,      // { label, distance, direction }

      // Scoring & stability telemetry
      score: 0,
      scoreExact: 0,
      scoreBreakdown: null,
      stabilityPct: 100,
      unstableTimer: 0,
      criticalTimer: 0,
      unstablePlatformId: '',
      stabilitySum: 0,
      energySum: 0,
      stabilizedSamples: 0,
      sampleCount: 0,
      loseCategory: '',
      loseReason: null
    };
  }

  /**
   * Transitions the simulation cleanly through allowed GAME_STATES.
   * @param {object} sim
   * @param {string} nextState
   * @returns {boolean}
   */
  function transitionState(sim, nextState) {
    const allowed = VALID_TRANSITIONS[sim.state];
    if (!allowed || !allowed.has(nextState)) return false;
    sim.state = nextState;
    return true;
  }

  /**
   * Advances simulation using fixed substeps so angular dynamics remain stable
   * across all frame rates.
   * @param {object} sim
   * @param {{ steer: number, gyro: boolean } | number} input
   * @param {number} deltaTime
   */
  function stepSimulation(sim, input, deltaTime) {
    if (sim.state !== GAME_STATES.PLAYING) return;

    const frameDt = Math.min(Math.max(deltaTime, 0), PHYSICS_CONSTANTS.MAX_FRAME_DT);
    if (frameDt === 0) return;

    const rawSteer = clamp(typeof input === 'number' ? input : (input && input.steer) || 0, -1, 1);
    const wantGyro = typeof input === 'object' && Boolean(input && input.gyro);
    if (sim.triplePlatform && typeof input === 'object' && typeof input.selectedPlatform === 'number') {
      sim.activePlatformIndex = clamp(input.selectedPlatform, 0, sim.platforms.length - 1);
    }

    // Count discrete valid player actions (NOT animation frames) for 90 deg CW gravity shifts
    const shiftInterval = sim.level.gravityShiftActions || 0;
    const allowActionGravityShift = !sim.level.summitStorm || sim.stormStage >= 2;
    if (typeof input === 'object' && typeof input.actionSeq === 'number') {
      if (input.actionSeq > sim.lastActionSeq) {
        const deltaActions = input.actionSeq - sim.lastActionSeq;
        sim.lastActionSeq = input.actionSeq;
        if (allowActionGravityShift) {
          for (let a = 0; a < deltaActions; a++) {
            sim.playerActions += 1;
            if (shiftInterval > 0 && sim.playerActions % shiftInterval === 0) {
              sim.gravityShiftCount += 1;
              sim.gravityStep = sim.gravityShiftCount % 4;
              const nextDir = GRAVITY_DIRECTIONS[sim.gravityStep];
              sim.gravityDirection = { x: nextDir.x, y: nextDir.y };
              sim.gravityLabel = nextDir.label;
              sim.gravityDegrees = nextDir.degrees;
              sim.gravityShiftBannerTimer = 1.65;
              sim.cableSwayVelocity += 0.032;
            }
          }
          if (shiftInterval > 0) {
            const rem = sim.playerActions % shiftInterval;
            sim.actionsUntilShift = rem === 0 ? shiftInterval : shiftInterval - rem;
          }
        }
      }
    }

    if (sim.gravityShiftBannerTimer > 0) {
      sim.gravityShiftBannerTimer = Math.max(0, sim.gravityShiftBannerTimer - frameDt);
    }
    if (sim.stormBannerTimer > 0) {
      sim.stormBannerTimer = Math.max(0, sim.stormBannerTimer - frameDt);
    }

    // Summit Storm 3-stage progression & short pre-stage warnings
    if (sim.level.summitStorm && Array.isArray(sim.level.stormStages)) {
      const stages = sim.level.stormStages;
      let activeStageObj = stages[0];
      for (let s = 0; s < stages.length; s++) {
        if (sim.progress >= stages[s].start) activeStageObj = stages[s];
      }
      if (activeStageObj.stage !== sim.stormStage) {
        sim.stormStage = activeStageObj.stage;
        sim.stormStageLabel = activeStageObj.label;
        sim.stormBannerTimer = 2.4;
        // Stage 2 immediately introduces a 90 deg CW gravity shift and unclamps Platforms B & C
        if (sim.stormStage === 2) {
          sim.gravityShiftCount += 1;
          sim.gravityStep = sim.gravityShiftCount % 4;
          const nextDir = GRAVITY_DIRECTIONS[sim.gravityStep];
          sim.gravityDirection = { x: nextDir.x, y: nextDir.y };
          sim.gravityLabel = nextDir.label;
          sim.gravityDegrees = nextDir.degrees;
          sim.gravityShiftBannerTimer = 1.8;
          sim.cableSwayVelocity += 0.035;
        }
      } else {
        sim.stormStageLabel = activeStageObj.label;
      }
      const span = Math.max(0.01, activeStageObj.end - activeStageObj.start);
      sim.stormStageProgress = clamp((sim.progress - activeStageObj.start) / span, 0, 1);

      const nextStageObj = stages.find((st) => st.stage === sim.stormStage + 1);
      if (sim.stormStage === 1 && sim.elapsed < 2.6) {
        sim.upcomingStormStage = {
          stage: 1,
          label: activeStageObj.label,
          warning: activeStageObj.warning
        };
      } else if (nextStageObj && sim.progress >= nextStageObj.warnAt && sim.progress < nextStageObj.start) {
        sim.upcomingStormStage = {
          stage: nextStageObj.stage,
          label: nextStageObj.label,
          warning: nextStageObj.warning
        };
      } else {
        sim.upcomingStormStage = null;
      }
    }

    // Scheduled major gravity rotations along route (e.g. Level 2: Gravity Rotation)
    const schedule = sim.level.gravitySchedule || [];
    for (let i = 0; i < schedule.length; i++) {
      const evt = schedule[i];
      if (!sim.triggeredGravitySchedule.has(i) && sim.progress >= evt.at) {
        sim.triggeredGravitySchedule.add(i);
        const targetStep = ((evt.step % 4) + 4) % 4;
        const cwDelta = (targetStep - sim.gravityStep + 4) % 4 || 4;
        sim.gravityShiftCount += cwDelta;
        sim.gravityStep = targetStep;
        const nextDir = GRAVITY_DIRECTIONS[sim.gravityStep];
        sim.gravityDirection = { x: nextDir.x, y: nextDir.y };
        sim.gravityLabel = nextDir.label;
        sim.gravityDegrees = nextDir.degrees;
        sim.gravityShiftBannerTimer = 1.75;
        sim.cableSwayVelocity += 0.036;
      }
    }

    // Difficulty warning lookahead before major gravity changes (scheduled or next-action)
    const nextScheduled = schedule.find((evt, idx) => {
      if (sim.triggeredGravitySchedule.has(idx)) return false;
      const dist = evt.at - sim.progress;
      return dist > 0 && dist <= 0.08;
    });
    if (nextScheduled) {
      const targetDir = GRAVITY_DIRECTIONS[((nextScheduled.step % 4) + 4) % 4];
      sim.upcomingGravityShift = {
        label: targetDir.label,
        degrees: targetDir.degrees,
        distance: nextScheduled.at - sim.progress,
        byAction: false
      };
    } else if (shiftInterval > 0 && allowActionGravityShift && sim.actionsUntilShift === 1) {
      const nextStep = (sim.gravityStep + 1) % 4;
      const targetDir = GRAVITY_DIRECTIONS[nextStep];
      sim.upcomingGravityShift = {
        label: targetDir.label,
        degrees: targetDir.degrees,
        distance: 0,
        byAction: true
      };
    } else {
      sim.upcomingGravityShift = null;
    }

    // Smooth visual rotation of the gravity arrow toward current gravity orientation
    const targetVisualAngle = sim.gravityShiftCount * (Math.PI * 0.5);
    sim.gravityVisualAngle += (targetVisualAngle - sim.gravityVisualAngle) * Math.min(1, frameDt * 9);

    const subSteps = Math.max(1, Math.ceil(frameDt / PHYSICS_CONSTANTS.FIXED_DT));
    const dt = frameDt / subSteps;

    for (let step = 0; step < subSteps; step++) {
      if (sim.state !== GAME_STATES.PLAYING) break;
      integrateSubstep(sim, rawSteer, wantGyro, dt);
    }
  }

  function evaluateAmbientWind(sim, elapsed, progress) {
    const progressiveRamp = sim.level.windProgressive ? (0.42 + 0.76 * progress) : 1;
    const windStrengthWave = sim.level.windVariable
      ? 0.40 + 0.85 * (0.5 + 0.5 * Math.sin(elapsed * 0.42 + sim.windSeedA))
      : 1;
    const windDirWave = sim.level.unpredictableWind
      ? Math.sin(elapsed * 0.64 + sim.windSeedA) * 0.58 +
        Math.cos(elapsed * 1.19 + sim.windSeedB) * 0.42
      : Math.sin(elapsed * 0.72);
    const ambient = windDirWave * sim.level.wind * 0.40 * windStrengthWave * progressiveRamp;
    const turbScale = (sim.level.turbulence ?? sim.level.wind * 0.24) * windStrengthWave * progressiveRamp;
    const turbulence =
      (Math.sin(elapsed * 2.1 + sim.windSeedB) * 0.65 + Math.cos(elapsed * 3.6 + sim.windSeedA) * 0.35) *
      turbScale *
      0.5;
    return ambient + turbulence;
  }

  function integratePlatformUnit(unit, sim, windCtx, targetSteer, unitGyroActive, dt, extraCouplingTorque = 0, isSelected = true) {
    const C = PHYSICS_CONSTANTS;
    const isTripleSlot = unit !== sim;
    const jolts = unit.jolts || sim.level.jolts || [];
    const towers = unit.towers || sim.level.towers || [0.25, 0.75];

    // External jolts
    for (let i = 0; i < jolts.length; i++) {
      const jolt = jolts[i];
      if (!unit.triggeredJolts.has(i) && unit.progress >= jolt.at) {
        unit.triggeredJolts.add(i);
        if (isTripleSlot) sim.triggeredJolts.add(`${unit.id}-${i}`);
        unit.externalForce = jolt.impulse / 0.14;
        unit.externalPulseTimer = 0.14;
        unit.cableSwayVelocity += Math.abs(jolt.impulse) * 0.075;
        unit.activeJolt = {
          label: jolt.label || 'EXTERNAL JOLT',
          impulse: jolt.impulse,
          timer: 1.35
        };
      }
    }

    const nextJolt = jolts.find((jolt, idx) => {
      if (unit.triggeredJolts.has(idx)) return false;
      const dist = jolt.at - unit.progress;
      return dist > 0 && dist <= C.JOLT_LOOKAHEAD;
    });
    unit.upcomingJolt = nextJolt
      ? {
          label: nextJolt.label || 'JOLT AHEAD',
          distance: nextJolt.at - unit.progress,
          direction: Math.sign(nextJolt.impulse) || 1
        }
      : null;

    // Pylon sheave joints
    for (let i = 0; i < towers.length; i++) {
      if (!unit.crossedTowers.has(i) && unit.progress >= towers[i]) {
        unit.crossedTowers.add(i);
        if (isTripleSlot) sim.crossedTowers.add(`${unit.id}-${i}`);
        const pylonKick = (i % 2 === 0 ? 1 : -1) * (isTripleSlot ? 0.14 : 0.17);
        unit.externalForce += pylonKick / 0.12;
        unit.externalPulseTimer = Math.max(unit.externalPulseTimer, 0.12);
        unit.cableSwayVelocity += 0.025;
        if (!unit.activeJolt) {
          unit.activeJolt = {
            label: isTripleSlot ? `${unit.id}: PYLON SHEAVE` : 'PYLON SHEAVE JOINT',
            impulse: pylonKick,
            timer: 0.75
          };
        }
      }
    }

    if (unit.externalPulseTimer > 0) {
      unit.externalPulseTimer -= dt;
      if (unit.externalPulseTimer <= 0) {
        unit.externalPulseTimer = 0;
        unit.externalForce = 0;
      }
    }
    if (unit.activeJolt) {
      unit.activeJolt.timer -= dt;
      if (unit.activeJolt.timer <= 0) unit.activeJolt = null;
    }

    // Cable oscillation (per-platform independent sway frequency & amplitude)
    const stageSwayMult = sim.level.summitStorm
      ? (sim.stormStage === 1 ? 0.85 : sim.stormStage === 2 ? 1.15 : 1.55)
      : 1;
    const swaySpeed = (unit.swayFreq ?? 1) * (sim.level.swaySpeedScale ?? 1);
    const swayAmp = (unit.swayAmp ?? 1) * (sim.level.swayAmpScale ?? 1) * stageSwayMult;
    const windIntensityRatio = Math.min(1.4, sim.windSpeed / C.MAX_WIND_SPEED);
    const windCoupling = sim.level.windCoupledSway ? (0.45 + 1.45 * windIntensityRatio) : 1;
    const spanWave = getSpanFactor(unit.progress, towers);
    const swayExcitation =
      (Math.abs(windCtx.gustForce) * 0.045 + Math.abs(windCtx.rawWindForce) * 0.017) *
      spanWave *
      swayAmp *
      windCoupling;
    const swaySpring = -(C.CABLE_SWAY_STIFFNESS * swaySpeed * swaySpeed) * unit.cableSway;
    const swayDamper = -(C.CABLE_SWAY_DAMPING * swaySpeed) * unit.cableSwayVelocity;
    const swayWave = sim.level.complexSway
      ? Math.sin(sim.elapsed * 4.2 * swaySpeed) * 0.74 + Math.cos(sim.elapsed * 7.3 * swaySpeed + unit.progress * 5.2) * 0.46
      : Math.sin(sim.elapsed * 4.2 * swaySpeed);
    unit.cableSwayVelocity += (swaySpring + swayDamper + swayExcitation * swayWave) * dt;
    unit.cableSway += unit.cableSwayVelocity * dt;
    unit.swayTorque = unit.cableSwayVelocity * C.CABLE_SWAY_COUPLING;

    // Wind torque scaled by platform's windExposure
    const windExposure = unit.platform ? (unit.platform.spec.windExposure ?? 1) : 1;
    const windTorque = windCtx.rawWindForce * windExposure * Math.max(0.35, Math.cos(unit.angle));

    // Gravity torque (follows current 90-deg shifted gravity vector g = (gx, gy))
    const armScale = (unit.platform ? unit.platform.spec.armLength : 48) / 48;
    const mass = unit.platform ? unit.platform.spec.mass : 1;
    const gyroAuthority = unit.platform ? unit.platform.spec.gyroAuthority : 1;
    const g = sim.gravityDirection;
    const hasShift = isTripleSlot && ((sim.level.gravityShiftActions || 0) > 0 || (sim.level.gravitySchedule || []).length > 0);
    const shiftTorqueScale = hasShift && g.y !== 1 ? (isSelected ? 0.56 : 0.24) : 1;
    unit.gravityTorque =
      (C.GRAVITY / (C.ARM_LENGTH * armScale)) *
      C.GRAVITY_SCALE *
      shiftTorqueScale *
      (-g.y * Math.sin(unit.angle) + g.x * Math.cos(unit.angle));

    // Damping & bearing friction
    unit.dampingTorque = -C.DAMPING_COEFF * unit.angularVelocity;
    unit.frictionTorque = -C.FRICTION_COEFF * Math.tanh(unit.angularVelocity / 0.12);

    // Gyroscope counter-torque
    unit.smoothedSteer += (targetSteer - unit.smoothedSteer) * Math.min(1, dt * C.GYRO_STEER_RAMP);
    const isCorrectiveSteer = unit.smoothedSteer * unit.angle < -0.01;
    const correctiveAssist = isCorrectiveSteer
      ? -Math.sign(unit.angle) * Math.abs(unit.smoothedSteer) * C.GYRO_CORRECTIVE_GAIN * gyroAuthority
      : 0;

    const authorityScale = sim.gyroAuthorityScale ?? 1;
    const manualGyroTorque = (unit.smoothedSteer * C.GYRO_STEER_TORQUE * gyroAuthority + correctiveAssist) * authorityScale;
    const passiveGyroRestore = -C.GYRO_PASSIVE_RESTORE * gyroAuthority * Math.sin(unit.angle) * (0.45 + 0.55 * authorityScale);
    const boostGyroTorque = unitGyroActive
      ? (-C.GYRO_BOOST_RESTORE * Math.sin(unit.angle) - C.GYRO_BOOST_DAMPING * unit.angularVelocity) * gyroAuthority
      : 0;
    unit.gyroTorque = manualGyroTorque + passiveGyroRestore + boostGyroTorque;

    // Angular acceleration, angular velocity & platform tilt integration
    const totalTorque =
      windTorque +
      unit.externalForce +
      unit.swayTorque +
      unit.gravityTorque +
      unit.dampingTorque +
      unit.frictionTorque +
      unit.gyroTorque +
      extraCouplingTorque;

    unit.angularAcceleration = totalTorque / mass;
    unit.angularVelocity = clamp(
      unit.angularVelocity + unit.angularAcceleration * dt,
      -C.MAX_ANGULAR_VELOCITY,
      C.MAX_ANGULAR_VELOCITY
    );
    unit.platformMomentum = mass * unit.angularVelocity;
    unit.angle += unit.angularVelocity * dt;
    unit.maxTilt = Math.max(unit.maxTilt, Math.abs(unit.angle));
    unit.stabilityPct = getStability(unit);

    // Fair critical-threshold & sustained-instability timers (with recovery cooldown)
    if (unit.stabilityPct <= C.CRITICAL_STABILITY) {
      unit.criticalTimer = (unit.criticalTimer || 0) + dt;
    } else {
      unit.criticalTimer = Math.max(0, (unit.criticalTimer || 0) - dt * 2.5);
    }
    if (unit.stabilityPct < C.UNSTABLE_THRESHOLD) {
      unit.unstableTimer = (unit.unstableTimer || 0) + dt;
    } else if (unit.stabilityPct >= C.UNSTABLE_THRESHOLD + 4) {
      unit.unstableTimer = Math.max(0, (unit.unstableTimer || 0) - dt * 1.6);
    }

    // Update reusable platform sprite kinematics
    if (unit.platform) {
      unit.platform.sheaveSpin += sim.cableSpeed * dt * 62;
      unit.platform.steerInput = unit.smoothedSteer;
      const targetGimbal = unit.smoothedSteer * 0.34 - unit.angularVelocity * 0.14;
      unit.platform.gimbalTilt += (targetGimbal - unit.platform.gimbalTilt) * Math.min(1, dt * 12);
      unit.platform.suspensionLoad = Math.max(0.75, Math.cos(unit.angle) + Math.abs(unit.angularVelocity) * 0.16);
    }
  }

  function integrateSubstep(sim, rawSteer, wantGyro, dt) {
    const C = PHYSICS_CONSTANTS;

    // 1. Tramway movement along the cable (with rapid repositioning surges on advanced routes)
    const speedFactor = sim.gyroActive ? 0.96 : 1;
    const rapidMod = sim.level.rapidReposition
      ? 1 + 0.36 * Math.sin(sim.progress * Math.PI * 6)
      : 1;
    sim.repositionFactor = rapidMod;
    sim.elapsed += dt;
    if (sim.level.timeLimit) {
      sim.timeRemaining = Math.max(0, sim.level.timeLimit - sim.elapsed);
    }
    sim.cableSpeed = (1 / sim.level.duration) * speedFactor * rapidMod;
    sim.progress = Math.min(1, sim.progress + sim.cableSpeed * dt);

    // 2. Wind force (progressive intensity + randomized patterns + short-warning gusts)
    const gusts = sim.routeGusts || sim.level.gusts || [];
    const activeGust = gusts.find((zone) => {
      const halfWidth = zone.width ?? 0.048;
      return Math.abs(sim.progress - zone.at) < halfWidth;
    });

    let gustForce = 0;
    if (activeGust) {
      const halfWidth = activeGust.width ?? 0.048;
      const norm = Math.abs(sim.progress - activeGust.at) / halfWidth;
      gustForce = activeGust.strength * Math.max(0, Math.cos(norm * Math.PI * 0.5));
      sim.activeGustLabel = activeGust.label || 'STRONG GUST';
    } else {
      sim.activeGustLabel = '';
    }

    const lookahead = sim.level.gustLookahead ?? C.GUST_LOOKAHEAD;
    const nextGust = gusts.find((zone) => {
      const dist = zone.at - sim.progress;
      return dist > 0 && dist <= lookahead;
    });
    sim.upcomingGust = nextGust
      ? {
          distance: nextGust.at - sim.progress,
          strength: Math.abs(nextGust.strength),
          direction: Math.sign(nextGust.strength) || 1,
          label: nextGust.label || 'STRONG GUST'
        }
      : null;

    const rawWindForce = evaluateAmbientWind(sim, sim.elapsed, sim.progress) + gustForce;
    sim.crosswindForce = rawWindForce;
    sim.gustForce = gustForce;
    sim.windDirection = Math.sign(rawWindForce) || 1;
    sim.windSpeed = Math.min(1, Math.abs(rawWindForce) / 1.35) * C.MAX_WIND_SPEED;

    // Wind Prediction Indicator (1.8s forecast + upcoming gust lookahead)
    const forecastAmbient = evaluateAmbientWind(
      sim,
      sim.elapsed + 1.8,
      Math.min(1, sim.progress + 1.8 / sim.level.duration)
    );
    const forecastGust = sim.upcomingGust ? sim.upcomingGust.direction * sim.upcomingGust.strength * 0.65 : 0;
    const forecastTotal = forecastAmbient + forecastGust;
    const forecastSpeed = Math.round(Math.min(1, Math.abs(forecastTotal) / 1.35) * C.MAX_WIND_SPEED);
    const forecastDir = Math.sign(forecastTotal) || sim.windDirection;
    let forecastTrend = 'STEADY';
    if (sim.upcomingGust) forecastTrend = 'GUST';
    else if (forecastDir !== sim.windDirection && forecastSpeed > 10) forecastTrend = 'REVERSING';
    else if (forecastSpeed > sim.windSpeed + 7) forecastTrend = 'SURGING';
    else if (forecastSpeed + 7 < sim.windSpeed) forecastTrend = 'EASING';
    sim.windForecast = {
      direction: forecastDir,
      speed: forecastSpeed,
      trend: forecastTrend
    };

    // 3. Limited Gyroscope Energy Pool (stabilization consumes energy; boost adds extra drain; idle regenerates)
    const steerEffort = Math.abs(rawSteer);
    const isSteering = steerEffort >= 0.05;
    let steerDrainRate = sim.level.gyroSteerDrainRate ?? 0.13;
    let boostDrainRate = sim.level.gyroDrainRate ?? 0.34;
    let rechargeRate = sim.level.gyroRechargeRate ?? 0.17;
    if (sim.level.summitStorm) {
      if (sim.stormStage === 1) {
        steerDrainRate = 0.06;
        boostDrainRate = 0.22;
        rechargeRate = 0.24;
      } else if (sim.stormStage === 2) {
        steerDrainRate = 0.10;
        boostDrainRate = 0.32;
        rechargeRate = 0.18;
      } else {
        // Stage 3: Strict limited gyroscope energy management under storm gusts
        steerDrainRate = 0.14;
        boostDrainRate = 0.42;
        rechargeRate = 0.13;
      }
    }
    sim.gyroActive = wantGyro && sim.gyroCharge > 0.03;
    sim.gyroSteerConsuming = isSteering && sim.gyroCharge > 0.01;

    const targetRpm = sim.gyroActive ? C.BOOST_GYRO_RPM : C.BASE_GYRO_RPM;
    sim.gyroRpm += (targetRpm - sim.gyroRpm) * Math.min(1, dt * 8);

    const refStability = sim.triplePlatform ? sim.tripleAvgStability : sim.stabilityPct;
    if (sim.gyroActive || isSteering) {
      const totalDrain = (isSteering ? steerEffort * steerDrainRate : 0) + (sim.gyroActive ? boostDrainRate : 0);
      sim.gyroCharge = Math.max(0, sim.gyroCharge - dt * totalDrain);
    } else {
      const bonusRecharge = refStability > 78 ? 0.06 : 0;
      sim.gyroCharge = Math.min(1, sim.gyroCharge + dt * (rechargeRate + bonusRecharge));
    }

    sim.gyroAuthorityScale = sim.gyroCharge <= 0.02 ? 0.35 : sim.gyroCharge <= 0.14 ? 0.82 : 1;
    if (sim.gyroCharge <= 0.03) sim.gyroEnergyState = 'DEPLETED';
    else if (sim.gyroCharge <= 0.15) sim.gyroEnergyState = 'CRITICAL';
    else if (sim.gyroCharge <= 0.28) sim.gyroEnergyState = 'LOW';
    else if (sim.gyroActive) sim.gyroEnergyState = 'BOOST';
    else if (!isSteering && sim.gyroCharge < 0.995) sim.gyroEnergyState = 'RECHARGING';
    else sim.gyroEnergyState = 'NOMINAL';

    sim.gyroSpin += dt * (sim.gyroRpm / 220);

    const windCtx = { rawWindForce, gustForce };

    if (sim.triplePlatform && sim.platforms.length === 3) {
      // Interconnected triple-cable junction physics (A, B, C)
      // In Summit Storm Stage 1, Platforms B & C hold in standby clamp until Stage 2 unclamps them!
      const stormStage1Clamp = Boolean(sim.level.summitStorm && sim.stormStage < 2);
      const avgAngle = stormStage1Clamp
        ? sim.platforms[0].angle
        : (sim.platforms[0].angle + sim.platforms[1].angle + sim.platforms[2].angle) / 3;
      for (let i = 0; i < sim.platforms.length; i++) {
        const slot = sim.platforms[i];
        slot.progress = clamp(sim.progress + (slot.progressOffset || 0) * (1 - sim.progress), 0, 1);
        slot.clamped = stormStage1Clamp && i > 0;
        if (slot.clamped) {
          slot.angle *= Math.max(0, 1 - dt * 10);
          slot.angularVelocity = 0;
          slot.angularAcceleration = 0;
          slot.platformMomentum = 0;
          slot.smoothedSteer = 0;
          slot.cableSway *= Math.max(0, 1 - dt * 8);
          slot.cableSwayVelocity = 0;
          slot.stabilityPct = 100;
          slot.unstableTimer = 0;
          slot.criticalTimer = 0;
          slot.activeJolt = null;
          slot.upcomingJolt = null;
          if (slot.platform) slot.platform.sheaveSpin += sim.cableSpeed * dt * 62;
          continue;
        }
        const isSelected = i === sim.activePlatformIndex;
        const couplingTorque = (avgAngle - slot.angle) * 0.14;
        integratePlatformUnit(
          slot,
          sim,
          windCtx,
          isSelected ? rawSteer : 0,
          isSelected && sim.gyroActive,
          dt,
          couplingTorque,
          isSelected
        );
      }

      // Mirror active platform telemetry onto top-level sim for gauges & audio
      const activeSlot = sim.platforms[sim.activePlatformIndex];
      sim.platform = activeSlot.platform;
      sim.angle = activeSlot.angle;
      sim.angularVelocity = activeSlot.angularVelocity;
      sim.angularAcceleration = activeSlot.angularAcceleration;
      sim.platformMomentum = activeSlot.platformMomentum;
      sim.smoothedSteer = activeSlot.smoothedSteer;
      sim.cableSway = activeSlot.cableSway;
      sim.cableSwayVelocity = activeSlot.cableSwayVelocity;
      sim.swayTorque = activeSlot.swayTorque;
      sim.gyroTorque = activeSlot.gyroTorque;
      sim.gravityTorque = activeSlot.gravityTorque;
      sim.dampingTorque = activeSlot.dampingTorque;
      sim.frictionTorque = activeSlot.frictionTorque;
      sim.activeJolt = activeSlot.activeJolt;
      sim.upcomingJolt = activeSlot.upcomingJolt;
      sim.maxTilt = Math.max(sim.platforms[0].maxTilt, sim.platforms[1].maxTilt, sim.platforms[2].maxTilt);
      sim.stabilityPct = activeSlot.stabilityPct;

      let worstTimerUnit = sim.platforms[0];
      for (let i = 1; i < sim.platforms.length; i++) {
        if ((sim.platforms[i].unstableTimer || 0) > (worstTimerUnit.unstableTimer || 0)) {
          worstTimerUnit = sim.platforms[i];
        }
      }
      sim.unstableTimer = worstTimerUnit.unstableTimer || 0;
      sim.criticalTimer = Math.max(
        sim.platforms[0].criticalTimer || 0,
        sim.platforms[1].criticalTimer || 0,
        sim.platforms[2].criticalTimer || 0
      );
      sim.unstablePlatformId = sim.unstableTimer > 0.2 ? worstTimerUnit.id : '';

      // Synchronization & stability telemetry across active (unclamped) platforms
      const activeSlots = sim.platforms.filter((p) => !p.clamped);
      const evalSlots = activeSlots.length ? activeSlots : sim.platforms;
      const angles = evalSlots.map((p) => p.angle);
      const spreadDeg = angles.length > 1
        ? ((Math.max(...angles) - Math.min(...angles)) * 180) / Math.PI
        : 0;
      const tolDeg = sim.level.syncToleranceDeg || 32;
      sim.syncSpreadDeg = spreadDeg;
      sim.syncPct = clamp(Math.round((1 - spreadDeg / tolDeg) * 100), 0, 100);
      sim.tripleAvgStability = Math.round(
        evalSlots.reduce((sum, p) => sum + p.stabilityPct, 0) / evalSlots.length
      );

      sim.stabilitySum += sim.tripleAvgStability;
      sim.energySum += sim.gyroCharge;
      if (sim.tripleAvgStability >= 65) sim.stabilizedSamples += 1;
      sim.sampleCount += 1;

      const strongWind = sim.windSpeed >= 34;
      sim.windMasteryActive = strongWind && sim.tripleAvgStability >= 75;
      sim.syncBonusActive = sim.syncPct >= 75 && sim.tripleAvgStability >= 70;
      if (sim.windMasteryActive) {
        sim.gyroCharge = Math.min(1, sim.gyroCharge + dt * 0.08);
        sim.windBonusPoints += dt * 110;
      }
      if (sim.syncBonusActive) {
        sim.syncBonusPoints += dt * 90;
      }

      const gustBonus = Math.abs(gustForce) > 0.22 ? 1.8 : 1;
      const stabilityMult = sim.tripleAvgStability > 75 ? 1.6 : sim.tripleAvgStability > 45 ? 1.05 : 0.4;
      const syncMult = sim.syncBonusActive ? 1.35 : 1;
      sim.scoreExact += dt * 100 * stabilityMult * gustBonus * syncMult + (sim.windMasteryActive ? dt * 110 : 0);
      sim.score = Math.round(sim.scoreExact);

      // Track multiple stabilization objectives (Final Exam / timed multi-platform routes)
      let lowest = sim.platforms[0];
      for (let i = 1; i < sim.platforms.length; i++) {
        if (sim.platforms[i].stabilityPct < lowest.stabilityPct) lowest = sim.platforms[i];
      }
      if (sim.level.finalExam || sim.level.timeLimit) {
        const reqShifts = sim.level.minGravityShifts || 2;
        sim.objectives = [
          {
            id: 'stabilize',
            label: 'STABILIZE A/B/C',
            done: lowest.stabilityPct >= 40,
            value: `${lowest.stabilityPct}% MIN`
          },
          {
            id: 'gravity',
            label: '90° SHIFTS',
            done: sim.gravityShiftCount >= reqShifts,
            value: `${Math.min(sim.gravityShiftCount, reqShifts)}/${reqShifts}`
          },
          {
            id: 'sync-time',
            label: 'SYNC & CLOCK',
            done: sim.syncPct >= 40 && (sim.timeRemaining == null || sim.timeRemaining > 0),
            value: `${sim.syncPct}%`
          }
        ];
      }

      // Win & Lose checks across ALL required platforms + critical/sustained instability + objectives
      if (evaluateOutcome(sim, sim.platforms, activeSlot)) return;
      return;
    }

    // Single-platform simulation path (Levels 1, 2, 3)
    integratePlatformUnit(sim, sim, windCtx, rawSteer, sim.gyroActive, dt, 0);

    // 9. Stability percentage, strong-wind mastery rewards & scoring
    sim.stabilitySum += sim.stabilityPct;
    sim.energySum += sim.gyroCharge;
    if (sim.stabilityPct >= 65) sim.stabilizedSamples += 1;
    sim.sampleCount += 1;

    const strongWind = sim.windSpeed >= 34;
    sim.windMasteryActive = strongWind && sim.stabilityPct >= 75;
    if (sim.windMasteryActive) {
      sim.gyroCharge = Math.min(1, sim.gyroCharge + dt * 0.08);
      sim.windBonusPoints += dt * 110;
    }

    const gustBonus = Math.abs(gustForce) > 0.22 ? 1.8 : 1;
    const stabilityMult = sim.windMasteryActive ? 2.4 : sim.stabilityPct > 75 ? 1.5 : sim.stabilityPct > 45 ? 1 : 0.4;
    sim.scoreExact += dt * 100 * stabilityMult * gustBonus + (sim.windMasteryActive ? dt * 110 : 0);
    sim.score = Math.round(sim.scoreExact);

    // 10. Win & Lose conditions (max tilt, critical stability, sustained instability, arrival objective)
    evaluateOutcome(sim, [sim], sim);
  }

  function evaluateOutcome(sim, units, activeUnit) {
    const C = PHYSICS_CONSTANTS;
    const isMulti = units.length > 1;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.clamped) continue;
      const prefix = isMulti && u.id ? `Platform ${u.id} ` : 'Platform ';

      if (Math.abs(u.angle) >= C.MAX_TILT) {
        u.stabilityPct = 0;
        if (u === activeUnit) sim.stabilityPct = 0;
        sim.loseCategory = 'MAX TILT EXCEEDED';
        sim.loseReason = u.activeJolt
          ? `${prefix}exceeded maximum safe tilt (${((C.MAX_TILT * 180) / Math.PI).toFixed(0)}°) after ${u.activeJolt.label.toLowerCase()}.`
          : `${prefix}exceeded the maximum safe tilt angle.`;
        transitionState(sim, GAME_STATES.LOST);
        sim.scoreBreakdown = calculateScoreBreakdown(sim);
        sim.score = sim.scoreBreakdown.total;
        return true;
      }

      if ((u.criticalTimer || 0) >= C.CRITICAL_STABILITY_HOLD) {
        sim.loseCategory = 'CRITICAL STABILITY';
        sim.loseReason = `${prefix}reached critical stability (≤ ${C.CRITICAL_STABILITY}%) without recovery.`;
        transitionState(sim, GAME_STATES.LOST);
        sim.scoreBreakdown = calculateScoreBreakdown(sim);
        sim.score = sim.scoreBreakdown.total;
        return true;
      }

      if ((u.unstableTimer || 0) >= C.MAX_UNSTABLE_DURATION) {
        sim.loseCategory = 'UNSTABLE TOO LONG';
        sim.loseReason = `${prefix}remained unstable (< ${C.UNSTABLE_THRESHOLD}% stability) for ${C.MAX_UNSTABLE_DURATION.toFixed(1)}s.`;
        transitionState(sim, GAME_STATES.LOST);
        sim.scoreBreakdown = calculateScoreBreakdown(sim);
        sim.score = sim.scoreBreakdown.total;
        return true;
      }
    }

    if (sim.level.timeLimit && sim.timeRemaining <= 0 && sim.progress < 1) {
      sim.loseCategory = 'TIME EXPIRED';
      sim.loseReason = `Route timer (${sim.level.timeLimit}s) expired before reaching the summit station.`;
      transitionState(sim, GAME_STATES.LOST);
      sim.scoreBreakdown = calculateScoreBreakdown(sim);
      sim.score = sim.scoreBreakdown.total;
      return true;
    }

    if (sim.progress >= 1) {
      let lowest = units[0];
      for (let i = 1; i < units.length; i++) {
        if (!units[i].clamped && units[i].stabilityPct < lowest.stabilityPct) lowest = units[i];
      }
      if (lowest.stabilityPct < C.SAFE_DOCK_MIN_STABILITY) {
        const prefix = isMulti && lowest.id ? `Platform ${lowest.id}` : 'Platform';
        sim.loseCategory = 'OBJECTIVE FAILED';
        sim.loseReason = `${prefix} failed stabilization objective at arrival (${lowest.stabilityPct}% < ${C.SAFE_DOCK_MIN_STABILITY}% required).`;
        transitionState(sim, GAME_STATES.LOST);
        sim.scoreBreakdown = calculateScoreBreakdown(sim);
        sim.score = sim.scoreBreakdown.total;
        return true;
      }
      if (isMulti && sim.syncPct < 30) {
        sim.loseCategory = 'OBJECTIVE FAILED';
        sim.loseReason = `Junction synchronization objective failed at docking (${sim.syncPct}% sync, ${sim.syncSpreadDeg.toFixed(1)}° spread).`;
        transitionState(sim, GAME_STATES.LOST);
        sim.scoreBreakdown = calculateScoreBreakdown(sim);
        sim.score = sim.scoreBreakdown.total;
        return true;
      }
      if ((sim.level.minGravityShifts || 0) > 0 && sim.gravityShiftCount < sim.level.minGravityShifts) {
        sim.loseCategory = 'OBJECTIVE FAILED';
        sim.loseReason = `Gravity-shift stabilization objective incomplete (${sim.gravityShiftCount}/${sim.level.minGravityShifts} shifts).`;
        transitionState(sim, GAME_STATES.LOST);
        sim.scoreBreakdown = calculateScoreBreakdown(sim);
        sim.score = sim.scoreBreakdown.total;
        return true;
      }
      transitionState(sim, GAME_STATES.WON);
      sim.scoreBreakdown = calculateScoreBreakdown(sim);
      sim.score = sim.scoreBreakdown.total;
      return true;
    }

    return false;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function getSpanFactor(progress, towers) {
    const anchors = [0, ...towers, 1];
    for (let i = 0; i < anchors.length - 1; i++) {
      if (progress >= anchors[i] && progress <= anchors[i + 1]) {
        const span = Math.max(0.001, anchors[i + 1] - anchors[i]);
        const t = (progress - anchors[i]) / span;
        return Math.sin(t * Math.PI);
      }
    }
    return 0;
  }

  function getStability(sim) {
    return Math.max(0, Math.round((1 - Math.abs(sim.angle) / PHYSICS_CONSTANTS.MAX_TILT) * 100));
  }

  function getAverageStability(sim) {
    if (!sim.sampleCount) return 100;
    return Math.round(sim.stabilitySum / sim.sampleCount);
  }

  function getWindSpeed(sim) {
    return Math.round(sim.windSpeed);
  }

  const ACHIEVEMENT_CATALOG = Object.freeze([
    { id: 'perfect-balance', name: 'Perfect Balance', hint: 'Finish a route with ≥ 90% avg stability' },
    { id: 'wind-master', name: 'Wind Master', hint: 'Master high crosswinds (Level 3 or 5) with ≥ 75% stability' },
    { id: 'gravity-expert', name: 'Gravity Expert', hint: 'Complete 2+ gravity shifts with ≥ 75% avg stability' },
    { id: 'triple-stabilizer', name: 'Triple Stabilizer', hint: 'Dock all 3 platforms ≥ 55% & sync ≥ 60%' },
    { id: 'summit-champion', name: 'Summit Champion', hint: 'Conquer the 3-stage Summit Storm challenge' }
  ]);

  function getRemainingSafetyPct(sim) {
    if (sim.state === GAME_STATES.LOST) return 0;
    if (sim.triplePlatform && sim.platforms && sim.platforms.length === 3) {
      const active = sim.platforms.filter((p) => !p.clamped);
      return active.length ? Math.min(...active.map((p) => p.stabilityPct)) : sim.stabilityPct;
    }
    return sim.stabilityPct;
  }

  function calculateScoreBreakdown(sim) {
    const won = sim.state === GAME_STATES.WON;
    const avgStability = getAverageStability(sim);
    const parTime = sim.level.timeLimit ? sim.level.timeLimit : sim.level.duration * 1.15;
    const avgEnergy = sim.sampleCount ? sim.energySum / sim.sampleCount : sim.gyroCharge;
    const energyEfficiencyPct = Math.round(clamp((avgEnergy * 0.6 + sim.gyroCharge * 0.4) * 100, 0, 100));
    const stabilizedRatio = sim.sampleCount ? sim.stabilizedSamples / sim.sampleCount : 1;
    const remainingSafetyPct = getRemainingSafetyPct(sim);

    const avgStabilityScore = Math.round(avgStability * (won ? 24 : 10 * sim.progress));
    const timeFactor = won ? clamp((parTime - sim.elapsed) / parTime + 0.35, 0.25, 1.0) : 0;
    const timeBonus = Math.round(timeFactor * 1200);
    const energyBonus = Math.round(energyEfficiencyPct * 12 * (won ? 1 : 0.45 * sim.progress));
    const stabilizationScore = Math.round(sim.scoreExact * (0.7 + 0.3 * stabilizedRatio));
    const safetyBonus = won ? Math.round(remainingSafetyPct * 14) : 0;
    const total = avgStabilityScore + timeBonus + energyBonus + stabilizationScore + safetyBonus;

    return {
      avgStabilityScore,
      timeBonus,
      energyEfficiencyPct,
      energyBonus,
      stabilizationScore,
      remainingSafetyPct,
      safetyBonus,
      total
    };
  }

  function evaluateRunAchievements(sim) {
    if (sim.state !== GAME_STATES.WON) return [];
    const avg = getAverageStability(sim);
    const safety = getRemainingSafetyPct(sim);
    const earnedIds = new Set();

    if (avg >= 90 || (avg >= 86 && safety >= 80)) {
      earnedIds.add('perfect-balance');
    }
    if ((sim.level.wind >= 0.55 || sim.windBonusPoints >= 200) && avg >= 75) {
      earnedIds.add('wind-master');
    }
    const hasGravity = (sim.level.gravityShiftActions || 0) > 0 || (sim.level.gravitySchedule && sim.level.gravitySchedule.length > 0);
    if (hasGravity && sim.gravityShiftCount >= 2 && avg >= 75) {
      earnedIds.add('gravity-expert');
    }
    if (sim.triplePlatform && safety >= 55 && (sim.syncPct ?? 0) >= 60) {
      earnedIds.add('triple-stabilizer');
    }
    if (sim.level.finalExam || sim.level.summitStorm || sim.level.id === 'ultimate-mountain') {
      earnedIds.add('summit-champion');
    }

    return ACHIEVEMENT_CATALOG.filter((item) => earnedIds.has(item.id));
  }

  function calculateStars(sim) {
    if (sim.state !== GAME_STATES.WON) return 0;
    const avg = getAverageStability(sim);
    if (avg >= 82) return 3;
    if (avg >= 62) return 2;
    return 1;
  }

  /**
   * Computes vertical cable offset (catenary sag + dynamic cable sway) at progress p.
   */
  function getCableOffset(progress, towers = [0.25, 0.75], sag = 0.035, cableSway = 0) {
    const anchors = [0, ...towers, 1];
    for (let i = 0; i < anchors.length - 1; i++) {
      const start = anchors[i];
      const end = anchors[i + 1];
      if (progress >= start && progress <= end) {
        const span = Math.max(0.001, end - start);
        const t = (progress - start) / span;
        const wave = Math.sin(t * Math.PI);
        return wave * (sag * (span / 0.5) + cableSway);
      }
    }
    return 0;
  }

  GyroCable.Physics = {
    GAME_STATES,
    GRAVITY_DIRECTIONS,
    PHYSICS_CONSTANTS,
    ACHIEVEMENT_CATALOG,
    createPlatformEntity,
    createSimulation,
    transitionState,
    stepSimulation,
    getStability,
    getAverageStability,
    getWindSpeed,
    calculateScoreBreakdown,
    evaluateRunAchievements,
    calculateStars,
    getCableOffset
  };
})(window);
