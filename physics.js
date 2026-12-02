/**
 * Mountain aerial tramway simulation physics and centralized game-state machine.
 * Models tramway movement along a swaying catenary cable, platform rotation/tilt,
 * downward gravity torque, crosswind forces, external jolts, and cable-sheave
 * gyroscope stabilization.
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

  const PHYSICS_CONSTANTS = Object.freeze({
    GRAVITY: 9.81,           // m/s^2 downward gravity
    ARM_LENGTH: 4.8,         // effective hanger arm length (m)
    MAX_TILT: 0.80,          // radians (~45.8 deg) capsize limit
    MAX_WIND_SPEED: 82,      // km/h crosswind display scale
    GUST_LOOKAHEAD: 0.11,    // route progress lookahead for crosswind warnings
    JOLT_LOOKAHEAD: 0.10,    // route progress lookahead for external jolt warnings
    BASE_GYRO_RPM: 2600,     // idle cable-sheave gyroscope RPM
    BOOST_GYRO_RPM: 9400     // high-RPM stabilization mode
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

  /**
   * Creates a fresh simulation state object for the selected mountain route.
   * @param {object} level
   * @param {string} [initialState]
   */
  function createSimulation(level, initialState = GAME_STATES.HOME) {
    return {
      state: initialState,
      level,
      platform: createPlatformEntity(level),
      progress: 0,
      cableSpeed: 1 / level.duration,
      elapsed: 0,

      // Platform rotation & tilt (radians from downward gravity vertical)
      angle: 0,
      angularVelocity: 0,
      maxTilt: 0,

      // Gravity vector (unit direction [0, 1] downward) & torque telemetry
      gravityDirection: { x: 0, y: 1 },
      gravityTorque: 0,

      // Cable-sheave gyroscope state
      gyroCharge: 1,
      gyroActive: false,
      gyroRpm: PHYSICS_CONSTANTS.BASE_GYRO_RPM,
      gyroSpin: 0,
      gyroTorque: 0,

      // Crosswind forces & gusts
      windSpeed: 0,
      crosswindForce: 0,
      gustForce: 0,
      windDirection: 1,
      upcomingGust: null,

      // Dynamic cable sway (harmonic oscillation along current span)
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
      stabilityPct: 100,
      stabilitySum: 0,
      sampleCount: 0,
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
   * Advances tramway movement, cable sway, external jolts, crosswinds,
   * gravity torque, and cable-sheave gyroscope stabilization by deltaTime.
   * @param {object} sim
   * @param {{ steer: number, gyro: boolean } | number} input
   * @param {number} deltaTime
   */
  function stepSimulation(sim, input, deltaTime) {
    if (sim.state !== GAME_STATES.PLAYING) return;

    const dt = Math.min(Math.max(deltaTime, 0), 0.04);
    if (dt === 0) return;

    const steer = typeof input === 'number' ? input : (input && input.steer) || 0;
    const wantGyro = typeof input === 'object' && Boolean(input && input.gyro);

    // 1. Tramway movement along the cable
    const speedFactor = sim.gyroActive ? 0.96 : 1; // slight drag when high-RPM brake engages
    sim.elapsed += dt;
    sim.cableSpeed = (1 / sim.level.duration) * speedFactor;
    sim.progress = Math.min(1, sim.progress + sim.cableSpeed * dt);

    // 2. Crosswind forces (ambient alpine crosswind + turbulence + gust zones)
    const ambientCrosswind = Math.sin(sim.elapsed * 0.72) * sim.level.wind * 0.36;
    const turbScale = sim.level.turbulence ?? sim.level.wind * 0.25;
    const turbulence =
      (Math.sin(sim.elapsed * 2.15) * 0.65 + Math.cos(sim.elapsed * 3.7) * 0.35) *
      turbScale *
      0.55;

    const activeGust = (sim.level.gusts || []).find((zone) => {
      const halfWidth = zone.width ?? 0.048;
      return Math.abs(sim.progress - zone.at) < halfWidth;
    });

    let gustForce = 0;
    if (activeGust) {
      const halfWidth = activeGust.width ?? 0.048;
      const norm = Math.abs(sim.progress - activeGust.at) / halfWidth;
      gustForce = activeGust.strength * Math.max(0, Math.cos(norm * Math.PI * 0.5));
    }

    const nextGust = (sim.level.gusts || []).find((zone) => {
      const dist = zone.at - sim.progress;
      return dist > 0 && dist <= PHYSICS_CONSTANTS.GUST_LOOKAHEAD;
    });
    sim.upcomingGust = nextGust
      ? {
          distance: nextGust.at - sim.progress,
          strength: Math.abs(nextGust.strength),
          direction: Math.sign(nextGust.strength) || 1
        }
      : null;

    const rawWindForce = ambientCrosswind + gustForce + turbulence;
    // Lateral wind pushes suspended platform proportional to cos(angle)
    const crosswindTorque = rawWindForce * Math.max(0.35, Math.cos(sim.angle));
    sim.crosswindForce = rawWindForce;
    sim.gustForce = gustForce;
    sim.windDirection = Math.sign(rawWindForce) || 1;
    sim.windSpeed = Math.min(1, Math.abs(rawWindForce) / 1.35) * PHYSICS_CONSTANTS.MAX_WIND_SPEED;

    // 3. External jolts (route hazards + support pylon joint shocks)
    let joltImpulse = 0;
    const jolts = sim.level.jolts || [];
    for (let i = 0; i < jolts.length; i++) {
      const jolt = jolts[i];
      if (!sim.triggeredJolts.has(i) && sim.progress >= jolt.at) {
        sim.triggeredJolts.add(i);
        joltImpulse += jolt.impulse;
        sim.cableSwayVelocity += Math.abs(jolt.impulse) * 0.085;
        sim.activeJolt = {
          label: jolt.label || 'EXTERNAL JOLT',
          impulse: jolt.impulse,
          timer: 1.35
        };
      }
    }

    const nextJolt = jolts.find((jolt, idx) => {
      if (sim.triggeredJolts.has(idx)) return false;
      const dist = jolt.at - sim.progress;
      return dist > 0 && dist <= PHYSICS_CONSTANTS.JOLT_LOOKAHEAD;
    });
    sim.upcomingJolt = nextJolt
      ? {
          label: nextJolt.label || 'JOLT AHEAD',
          distance: nextJolt.at - sim.progress,
          direction: Math.sign(nextJolt.impulse) || 1
        }
      : null;

    // Support pylon sheave joint micro-jolt
    const towers = sim.level.towers || [0.25, 0.75];
    for (let i = 0; i < towers.length; i++) {
      if (!sim.crossedTowers.has(i) && sim.progress >= towers[i]) {
        sim.crossedTowers.add(i);
        const pylonKick = (i % 2 === 0 ? 1 : -1) * 0.19;
        joltImpulse += pylonKick;
        sim.cableSwayVelocity += 0.028;
        if (!sim.activeJolt) {
          sim.activeJolt = { label: 'PYLON SHEAVE JOINT', impulse: pylonKick, timer: 0.75 };
        }
      }
    }

    if (sim.activeJolt) {
      sim.activeJolt.timer -= dt;
      if (sim.activeJolt.timer <= 0) sim.activeJolt = null;
    }

    // 4. Dynamic cable sway (spring-damper driven by crosswind gusts and tramway span position)
    const spanWave = getSpanFactor(sim.progress, towers);
    const swayExcitation = (Math.abs(gustForce) * 0.05 + Math.abs(rawWindForce) * 0.015) * spanWave;
    const swaySpring = -22.0 * sim.cableSway;
    const swayDamper = -2.8 * sim.cableSwayVelocity;
    sim.cableSwayVelocity += (swaySpring + swayDamper + swayExcitation * Math.sin(sim.elapsed * 4.4)) * dt;
    sim.cableSway += sim.cableSwayVelocity * dt;
    // Cable sway injects lateral/vertical coupling torque into the hanging platform
    sim.swayTorque = sim.cableSwayVelocity * 2.15;

    // 5. Gravity direction & pendulum restoring torque (downward g = 9.81 m/s^2)
    // Gravity pulls the hanging platform toward vertical (angle = 0)
    const armScale = (sim.platform ? sim.platform.spec.armLength : 48) / 48;
    const mass = sim.platform ? sim.platform.spec.mass : 1;
    const gyroAuthority = sim.platform ? sim.platform.spec.gyroAuthority : 1;
    const gravityTorque = -(PHYSICS_CONSTANTS.GRAVITY / (PHYSICS_CONSTANTS.ARM_LENGTH * armScale)) * 0.56 * Math.sin(sim.angle);
    sim.gravityTorque = gravityTorque;

    // 6. Cable-sheave gyroscope stabilization
    sim.gyroActive = wantGyro && sim.gyroCharge > 0.03;
    const targetRpm = sim.gyroActive ? PHYSICS_CONSTANTS.BOOST_GYRO_RPM : PHYSICS_CONSTANTS.BASE_GYRO_RPM;
    sim.gyroRpm += (targetRpm - sim.gyroRpm) * Math.min(1, dt * 8);

    if (sim.gyroActive) {
      sim.gyroCharge = Math.max(0, sim.gyroCharge - dt * 0.42);
    } else {
      const bonusRecharge = sim.stabilityPct > 78 ? 0.09 : 0;
      sim.gyroCharge = Math.min(1, sim.gyroCharge + dt * (0.15 + bonusRecharge));
    }
    sim.gyroSpin += dt * (sim.gyroRpm / 220);

    // Gyroscope control torque (manual gimbal steering) + active flywheel dampening
    const controlTorque = steer * 3.55 * gyroAuthority;
    const gyroDamping = (sim.gyroActive ? 4.45 : 1.56) * gyroAuthority;
    const gyroAlignmentTorque = sim.gyroActive ? -1.95 * gyroAuthority * Math.sin(sim.angle) : 0;
    sim.gyroTorque = controlTorque + gyroAlignmentTorque - sim.angularVelocity * gyroDamping;

    // 7. Integrate platform angular velocity & tilt angle using platform rotational inertia (mass)
    const netAcceleration = (crosswindTorque + sim.swayTorque + gravityTorque + sim.gyroTorque) / mass;
    sim.angularVelocity += netAcceleration * dt + joltImpulse / mass;
    sim.angle += sim.angularVelocity * dt;

    // Update platform sprite animation telemetry (sheave rotation, gimbal precession, cable tension)
    if (sim.platform) {
      sim.platform.sheaveSpin += sim.cableSpeed * dt * 62;
      sim.platform.steerInput = steer;
      const targetGimbal = steer * 0.34 - sim.angularVelocity * 0.14;
      sim.platform.gimbalTilt += (targetGimbal - sim.platform.gimbalTilt) * Math.min(1, dt * 12);
      sim.platform.suspensionLoad = Math.max(0.75, Math.cos(sim.angle) + Math.abs(sim.angularVelocity) * 0.18);
    }

    // 8. Update stability percentage & score
    sim.stabilityPct = getStability(sim);
    sim.stabilitySum += sim.stabilityPct;
    sim.sampleCount += 1;
    sim.maxTilt = Math.max(sim.maxTilt, Math.abs(sim.angle));

    const gustBonus = Math.abs(gustForce) > 0.22 ? 1.8 : 1;
    const stabilityMult = sim.stabilityPct > 75 ? 1.5 : sim.stabilityPct > 45 ? 1 : 0.4;
    sim.score += Math.round(dt * 100 * stabilityMult * gustBonus);

    // 9. Win & Lose conditions
    if (Math.abs(sim.angle) >= PHYSICS_CONSTANTS.MAX_TILT) {
      sim.stabilityPct = 0;
      sim.loseReason = sim.activeJolt
        ? `Platform capsized after ${sim.activeJolt.label.toLowerCase()}.`
        : 'Platform tilt exceeded safe cable-sheave limit.';
      transitionState(sim, GAME_STATES.LOST);
    } else if (sim.progress >= 1) {
      transitionState(sim, GAME_STATES.WON);
    }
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
    PHYSICS_CONSTANTS,
    createPlatformEntity,
    createSimulation,
    transitionState,
    stepSimulation,
    getStability,
    getAverageStability,
    getWindSpeed,
    calculateStars,
    getCableOffset
  };
})(window);
