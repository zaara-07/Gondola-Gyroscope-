/**
 * Pilot Console, HUD telemetry, overlays, and persistent route records.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  const STORAGE_KEY = 'gyrocable.records.v1';
  const byId = (id) => document.getElementById(id);

  function loadRecords() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveRecords(records) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  function formatTime(seconds) {
    const total = Math.floor(seconds);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function createUI({ onStart, onNextLevel, onPause, onRestart, onLevelChange, onSoundToggle }) {
    const { LEVELS } = GyroCable.Levels;
    const {
      GAME_STATES,
      PHYSICS_CONSTANTS,
      calculateStars,
      getAverageStability,
      getStability,
      getWindSpeed
    } = GyroCable.Physics;

    const overlay = byId('game-overlay');
    const startButton = byId('start-button');
    const nextLevelButton = byId('next-level-button');
    const pauseButton = byId('pause-button');
    const restartButton = byId('restart-button');
    const levelSelect = byId('level-select');
    const soundButton = byId('sound-toggle');
    const records = loadRecords();

    function populateRouteOptions() {
      const previous = levelSelect.value || LEVELS[0].id;
      levelSelect.textContent = '';
      LEVELS.forEach((level) => {
        const option = document.createElement('option');
        const rec = records[level.id];
        const starsText = rec && rec.stars ? ' ★'.repeat(rec.stars) : '';
        option.value = level.id;
        option.textContent = `${level.name}${starsText}`;
        levelSelect.append(option);
      });
      levelSelect.value = previous;
    }

    populateRouteOptions();

    startButton.addEventListener('click', onStart);
    nextLevelButton.addEventListener('click', onNextLevel);
    pauseButton.addEventListener('click', onPause);
    restartButton.addEventListener('click', onRestart);
    levelSelect.addEventListener('change', () => onLevelChange(levelSelect.value));

    soundButton.addEventListener('click', () => {
      const currentlyEnabled = soundButton.getAttribute('aria-pressed') === 'true';
      const nextEnabled = !currentlyEnabled;
      soundButton.setAttribute('aria-pressed', String(nextEnabled));
      soundButton.setAttribute('aria-label', nextEnabled ? 'Turn sound off' : 'Turn sound on');
      soundButton.textContent = nextEnabled ? '♫' : '✕';
      onSoundToggle(nextEnabled);
    });

    function updateRouteBestLabel(levelId) {
      const rec = records[levelId];
      const el = byId('route-best');
      if (!rec) {
        el.textContent = 'NO RUN RECORDED';
        return;
      }
      el.textContent = `BEST: ${rec.score} PTS • ${rec.avgStability}% AVG • ${'★'.repeat(rec.stars)}`;
    }

    return {
      get selectedLevel() {
        return levelSelect.value || LEVELS[0].id;
      },

      isOverlayVisible() {
        return !overlay.classList.contains('is-hidden');
      },

      setLevel(level) {
        levelSelect.value = level.id;
        byId('level-name').textContent = level.name.toUpperCase();
        byId('difficulty-badge').textContent = level.difficulty;
        byId('difficulty-badge').style.color = level.color;
        byId('weather-label').textContent = level.weather;
        byId('weather-icon').textContent = level.wind > 0.55 ? '≋' : '◌';
        byId('weather-label').style.color = level.color;
        updateRouteBestLabel(level.id);
      },

      recordRunResult(sim) {
        if (sim.state !== GAME_STATES.WON) return null;
        const stars = calculateStars(sim);
        const avgStability = getAverageStability(sim);
        const prev = records[sim.level.id];
        const next = {
          score: Math.max((prev && prev.score) || 0, sim.score),
          avgStability: Math.max((prev && prev.avgStability) || 0, avgStability),
          stars: Math.max((prev && prev.stars) || 0, stars)
        };
        records[sim.level.id] = next;
        saveRecords(records);
        populateRouteOptions();
        levelSelect.value = sim.level.id;
        updateRouteBestLabel(sim.level.id);
        return next;
      },

      setOverlay({ visible, eyebrow, title, copy, button, stats = null, showNextLevel = false }) {
        overlay.classList.toggle('is-hidden', !visible);
        byId('overlay-eyebrow').textContent = eyebrow;
        byId('overlay-title').innerHTML = title;
        byId('overlay-copy').textContent = copy;
        startButton.querySelector('span:first-child').textContent = button;
        nextLevelButton.hidden = !showNextLevel;

        const statsEl = byId('overlay-stats');
        if (stats) {
          statsEl.hidden = false;
          const starsRow = byId('overlay-stars');
          starsRow.textContent = '';
          for (let i = 1; i <= 3; i++) {
            const img = document.createElement('img');
            img.src = 'assets/summit-star.svg';
            img.alt = i <= stats.stars ? 'Earned star' : 'Empty star';
            if (i > stats.stars) img.classList.add('star-dim');
            starsRow.append(img);
          }
          byId('stat-stability').textContent = `${stats.avgStability}%`;
          byId('stat-tilt').textContent = `${stats.peakTilt.toFixed(1)}°`;
          byId('stat-score').textContent = String(stats.score);
          byId('stat-best').textContent = String(stats.bestScore);
        } else {
          statsEl.hidden = true;
        }
      },

      setPaused(paused) {
        byId('pause-banner').hidden = !paused;
        pauseButton.innerHTML = paused ? 'Resume <kbd>P</kbd>' : 'Pause <kbd>P</kbd>';
      },

      update(sim, input = { steer: 0, gyro: false }) {
        const stability = getStability(sim);
        const maxTilt = PHYSICS_CONSTANTS.MAX_TILT;
        const maxWind = PHYSICS_CONSTANTS.MAX_WIND_SPEED;
        const angleDeg = (sim.angle * 180) / Math.PI;
        const needlePosition = 50 + Math.max(-48, Math.min(48, (sim.angle / maxTilt) * 48));

        byId('progress-value').textContent = `${Math.round(sim.progress * 100)}%`;
        byId('progress-fill').style.width = `${sim.progress * 100}%`;
        byId('hud-stability-value').textContent = `${stability}%`;
        byId('hud-stability-value').style.color = stability > 72 ? 'var(--mint)' : stability > 40 ? 'var(--orange)' : 'var(--danger)';
        byId('score-value').textContent = String(sim.score);
        byId('timer-value').textContent = formatTime(sim.elapsed);

        byId('tilt-value').textContent = `${Math.abs(angleDeg).toFixed(1)}°`;
        byId('tilt-direction').textContent = Math.abs(angleDeg) < 1 ? '—' : angleDeg < 0 ? '↶' : '↷';
        const tiltRing = byId('tilt-ring');
        tiltRing.style.transform = `rotate(${Math.max(-45, Math.min(45, angleDeg))}deg)`;
        tiltRing.style.borderColor = stability < 40 ? 'rgba(255, 139, 121, .55)' : 'rgba(131, 225, 192, .26)';
        tiltRing.style.color = stability < 40 ? 'var(--danger)' : 'var(--mint)';

        byId('meter-needle').style.left = `${needlePosition}%`;
        byId('stability-meter').setAttribute('aria-valuenow', String(stability));
        byId('stability-percent').textContent = `${stability}%`;
        byId('stability-word').textContent = stability > 72 ? 'OPTIMAL' : stability > 40 ? 'CORRECTING' : 'CRITICAL';
        byId('stability-word').style.color = stability > 72 ? 'var(--mint)' : stability > 40 ? 'var(--orange)' : 'var(--danger)';

        // Cable-sheave gyroscope RPM & charge meter
        const gyroPct = Math.round(sim.gyroCharge * 100);
        const rpmFormatted = Math.round(sim.gyroRpm).toLocaleString();
        byId('gyro-percent').textContent = `${gyroPct}%`;
        byId('gyro-fill').style.width = `${gyroPct}%`;
        byId('gyro-fill').style.background = sim.gyroActive ? '#b2ffdf' : gyroPct < 20 ? 'var(--orange)' : 'var(--mint)';
        byId('gyro-state').textContent = `${rpmFormatted} RPM`;
        byId('gyro-state').style.color = sim.gyroActive ? '#b2ffdf' : gyroPct < 15 ? 'var(--orange)' : 'var(--mint)';

        // Crosswind & cable sway readout
        const windSpeed = getWindSpeed(sim);
        byId('wind-fill').style.width = `${(windSpeed / maxWind) * 100}%`;
        byId('wind-value').textContent = String(windSpeed);
        byId('wind-direction').textContent = windSpeed < 2 ? '—' : sim.windDirection < 0 ? '← LEFT' : 'RIGHT →';
        byId('wind-vane').style.transform = `rotate(${windSpeed < 2 ? 0 : sim.windDirection < 0 ? -90 : 90}deg)`;

        const swayCm = Math.abs(sim.cableSway * 1000).toFixed(1);
        byId('sway-value').textContent = `${swayCm} cm`;

        const gustActive = Math.abs(sim.gustForce) > 0.16;
        if (sim.activeJolt) {
          byId('wind-caption').textContent = `${sim.activeJolt.label}! Stabilize platform tilt.`;
        } else if (gustActive) {
          byId('wind-caption').textContent = `CROSSWIND GUST ${sim.gustForce < 0 ? 'LEFT' : 'RIGHT'}! Counter-steer ${sim.gustForce < 0 ? 'RIGHT →' : '← LEFT'}.`;
        } else {
          byId('wind-caption').textContent = sim.level.subtitle;
        }

        // Unified Hazard Alert (External Jolts + Crosswind Gusts)
        const gustAlert = byId('gust-alert');
        if (sim.state === GAME_STATES.PLAYING && sim.activeJolt) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-jolt');
          gustAlert.classList.remove('is-active');
          byId('gust-alert-text').textContent = `JOLT: ${sim.activeJolt.label}`;
        } else if (sim.state === GAME_STATES.PLAYING && gustActive) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-jolt');
          gustAlert.classList.add('is-active');
          byId('gust-alert-text').textContent = `CROSSWIND GUST ${sim.gustForce < 0 ? '←' : '→'}`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.upcomingJolt) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-active', 'is-jolt');
          byId('gust-alert-text').textContent = `JOLT AHEAD: ${sim.upcomingJolt.label}`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.upcomingGust) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-active', 'is-jolt');
          const dir = sim.upcomingGust.direction < 0 ? '← LEFT' : 'RIGHT →';
          byId('gust-alert-text').textContent = `GUST AHEAD (${dir})`;
        } else {
          gustAlert.hidden = true;
        }

        // Live key highlight feedback
        const keyLeft = byId('key-left');
        const keyRight = byId('key-right');
        const keyGyro = byId('key-gyro');
        if (keyLeft) keyLeft.classList.toggle('is-pressed', input.steer < 0);
        if (keyRight) keyRight.classList.toggle('is-pressed', input.steer > 0);
        if (keyGyro) keyGyro.classList.toggle('is-pressed', Boolean(input.gyro));

        const status = byId('flight-status');
        const active = sim.state === GAME_STATES.PLAYING;
        status.classList.toggle('is-active', active);
        status.classList.toggle('is-danger', (stability < 40 && active) || sim.state === GAME_STATES.LOST);
        status.querySelector('i').style.background = stability < 40 && active ? 'var(--orange)' : '';

        const statusLabel = {
          [GAME_STATES.READY]: 'READY',
          [GAME_STATES.PLAYING]: stability < 40 ? 'CAUTION' : 'ACTIVE',
          [GAME_STATES.PAUSED]: 'PAUSED',
          [GAME_STATES.WON]: 'SUMMIT WON',
          [GAME_STATES.LOST]: 'CAPSIZED'
        }[sim.state] || 'READY';
        status.lastChild.textContent = ` ${statusLabel}`;
      },

      getBestScore(levelId) {
        return (records[levelId] && records[levelId].score) || 0;
      }
    };
  }

  GyroCable.UI = { createUI };
})(window);
