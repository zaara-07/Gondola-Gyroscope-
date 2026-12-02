/**
 * Cable car pendulum, wind, and gyroscopic stabilization physics.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  const MAX_TILT = 0.82; // radians (~47 degrees)
  const MAX_WIND_SPEED = 78; // km/h display scale
  const GUST_WARNING_RANGE = 0.11; // route progress lookahead for incoming gust alerts

  function createFlight(level) {
    return {
      progress: 0,
      angle: 0,
      angularVelocity: 0,
      elapsed: 0,
      wind: 0,
      windForce: 0,
      gust: 0,
      gustDirection: 1,
      upcomingGust: null,
      gyroCharge: 1,
      gyroActive: false,
      gyroSpin: 0,
      score: 0,
      stabilitySum: 0,
      sampleCount: 0,
      maxTilt: 0,
      crossedTowers: new Set(),
      towerBump: 0,
      status: 'ready',
      level
    };
  }

  function updateFlight(flight, input, deltaTime) {
    if (flight.status !== 'flying') return;

    const dt = Math.min(Math.max(deltaTime, 0), 0.04);
    if (dt === 0) return;

    const steer = typeof input === 'number' ? input : (input && input.steer) || 0;
    const wantGyro = typeof input === 'object' && Boolean(input && input.gyro);

    flight.elapsed += dt;
    flight.progress = Math.min(1, flight.elapsed / flight.level.duration);

    // Base oscillating valley wind + multi-frequency turbulence
    const routeWind = Math.sin(flight.elapsed * 0.72) * flight.level.wind * 0.36;
    const turbScale = flight.level.turbulence ?? flight.level.wind * 0.25;
    const turbulence =
      (Math.sin(flight.elapsed * 2.15) * 0.65 + Math.cos(flight.elapsed * 3.7) * 0.35) *
      turbScale *
      0.55;

    // Evaluate active gust zone
    const activeGust = flight.level.gusts.find((zone) => {
      const halfWidth = zone.width ?? 0.045;
      return Math.abs(flight.progress - zone.at) < halfWidth;
    });

    let gustForce = 0;
    if (activeGust) {
      const halfWidth = activeGust.width ?? 0.045;
      const norm = Math.abs(flight.progress - activeGust.at) / halfWidth;
      const envelope = Math.cos(norm * Math.PI * 0.5);
      gustForce = activeGust.strength * Math.max(0, envelope);
    }

    // Look ahead for upcoming gust telegraphing
    const nextGust = flight.level.gusts.find((zone) => {
      const dist = zone.at - flight.progress;
      return dist > 0 && dist <= GUST_WARNING_RANGE;
    });
    flight.upcomingGust = nextGust
      ? {
          distance: nextGust.at - flight.progress,
          strength: Math.abs(nextGust.strength),
          direction: Math.sign(nextGust.strength) || 1
        }
      : null;

    // Subtle pylon crossing pulse when trolley rolls over a tower pulley
    let towerTorque = 0;
    const towers = flight.level.towers ?? [0.23, 0.78];
    for (let i = 0; i < towers.length; i++) {
      const towerAt = towers[i];
      if (!flight.crossedTowers.has(i) && flight.progress >= towerAt) {
        flight.crossedTowers.add(i);
        flight.towerBump = 1;
        towerTorque = (i % 2 === 0 ? 1 : -1) * 0.22;
      }
    }
    flight.towerBump = Math.max(0, flight.towerBump - dt * 2.8);

    const windForce = routeWind + gustForce + turbulence;
    flight.windForce = windForce;
    flight.gust = gustForce;
    flight.gustDirection = Math.sign(windForce) || 1;
    flight.wind = Math.min(1, Math.abs(windForce) / 1.35) * MAX_WIND_SPEED;

    // Gyro flywheel stabilization
    flight.gyroActive = wantGyro && flight.gyroCharge > 0.03;
    if (flight.gyroActive) {
      flight.gyroCharge = Math.max(0, flight.gyroCharge - dt * 0.44);
      flight.gyroSpin += dt * 24;
    } else {
      const stabilityBonus = getStability(flight) > 78 ? 0.09 : 0;
      flight.gyroCharge = Math.min(1, flight.gyroCharge + dt * (0.14 + stabilityBonus));
      flight.gyroSpin += dt * (4 + Math.abs(flight.angularVelocity) * 6);
    }

    const restoringForce = 1.05 * Math.sin(flight.angle);
    const controlForce = steer * 3.45;
    const damping = flight.gyroActive ? 4.35 : 1.58;
    const gyroCentering = flight.gyroActive ? 1.9 * Math.sin(flight.angle) : 0;

    const netTorque =
      windForce +
      controlForce +
      towerTorque -
      restoringForce -
      gyroCentering -
      flight.angularVelocity * damping;

    flight.angularVelocity += netTorque * dt;
    flight.angle += flight.angularVelocity * dt;

    // Telemetry and score accumulation
    const stability = getStability(flight);
    flight.stabilitySum += stability;
    flight.sampleCount += 1;
    flight.maxTilt = Math.max(flight.maxTilt, Math.abs(flight.angle));

    const gustBonus = Math.abs(gustForce) > 0.25 ? 1.8 : 1;
    const stabilityMultiplier = stability > 75 ? 1.5 : stability > 45 ? 1 : 0.4;
    flight.score += Math.round(dt * 100 * stabilityMultiplier * gustBonus);

    if (Math.abs(flight.angle) > MAX_TILT) {
      flight.status = 'crashed';
    } else if (flight.progress >= 1) {
      flight.status = 'complete';
    }
  }

  function getStability(flight) {
    return Math.max(0, Math.round((1 - Math.abs(flight.angle) / MAX_TILT) * 100));
  }

  function getAverageStability(flight) {
    if (!flight.sampleCount) return 100;
    return Math.round(flight.stabilitySum / flight.sampleCount);
  }

  function getWindSpeed(flight) {
    return Math.round(flight.wind);
  }

  function getMaxTilt() {
    return MAX_TILT;
  }

  function getMaxWindSpeed() {
    return MAX_WIND_SPEED;
  }

  function calculateStars(flight) {
    if (flight.status !== 'complete' && flight.status !== 'result') return 0;
    const avg = getAverageStability(flight);
    if (avg >= 82) return 3;
    if (avg >= 62) return 2;
    return 1;
  }

  function getCableSagOffset(progress, towers = [0.23, 0.78], sag = 0.035) {
    const anchors = [0, ...towers, 1];
    for (let i = 0; i < anchors.length - 1; i++) {
      const start = anchors[i];
      const end = anchors[i + 1];
      if (progress >= start && progress <= end) {
        const span = Math.max(0.001, end - start);
        const t = (progress - start) / span;
        return Math.sin(t * Math.PI) * sag * (span / 0.5);
      }
    }
    return 0;
  }

  GyroCable.Physics = {
    createFlight,
    updateFlight,
    getStability,
    getAverageStability,
    getWindSpeed,
    getMaxTilt,
    getMaxWindSpeed,
    calculateStars,
    getCableSagOffset
  };
})(window);
