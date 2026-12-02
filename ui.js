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
      calculateStars,
      getAverageStability,
      getMaxTilt,
      getMaxWindSpeed,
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
        el.textContent = 'NO FLIGHT RECORDED';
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

      recordFlightResult(flight) {
        if (flight.status !== 'complete') return null;
        const stars = calculateStars(flight);
        const avgStability = getAverageStability(flight);
        const prev = records[flight.level.id];
        const next = {
          score: Math.max((prev && prev.score) || 0, flight.score),
          avgStability: Math.max((prev && prev.avgStability) || 0, avgStability),
          stars: Math.max((prev && prev.stars) || 0, stars)
        };
        records[flight.level.id] = next;
        saveRecords(records);
        populateRouteOptions();
        levelSelect.value = flight.level.id;
        updateRouteBestLabel(flight.level.id);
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

      update(flight, input = { steer: 0, gyro: false }) {
        const stability = getStability(flight);
        const maxTilt = getMaxTilt();
        const maxWind = getMaxWindSpeed();
        const angleDeg = (flight.angle * 180) / Math.PI;
        const needlePosition = 50 + Math.max(-48, Math.min(48, (flight.angle / maxTilt) * 48));

        byId('progress-value').textContent = `${Math.round(flight.progress * 100)}%`;
        byId('progress-fill').style.width = `${flight.progress * 100}%`;
        byId('score-value').textContent = String(flight.score);
        byId('timer-value').textContent = formatTime(flight.elapsed);

        byId('tilt-value').textContent = `${Math.abs(angleDeg).toFixed(1)}°`;
        byId('tilt-direction').textContent = Math.abs(angleDeg) < 1 ? '—' : angleDeg < 0 ? '↶' : '↷';
        const tiltRing = byId('tilt-ring');
        tiltRing.style.transform = `rotate(${Math.max(-45, Math.min(45, angleDeg))}deg)`;
        tiltRing.style.borderColor = stability < 40 ? 'rgba(255, 139, 121, .55)' : 'rgba(131, 225, 192, .26)';
        tiltRing.style.color = stability < 40 ? 'var(--danger)' : 'var(--mint)';

        byId('meter-needle').style.left = `${needlePosition}%`;
        byId('stability-meter').setAttribute('aria-valuenow', String(stability));
        byId('stability-word').textContent = stability > 72 ? 'OPTIMAL' : stability > 40 ? 'CORRECTING' : 'CRITICAL';
        byId('stability-word').style.color = stability > 72 ? 'var(--mint)' : stability > 40 ? 'var(--orange)' : 'var(--danger)';

        // Gyro flywheel meter
        const gyroPct = Math.round(flight.gyroCharge * 100);
        byId('gyro-percent').textContent = `${gyroPct}%`;
        byId('gyro-fill').style.width = `${gyroPct}%`;
        byId('gyro-fill').style.background = flight.gyroActive ? '#b2ffdf' : gyroPct < 20 ? 'var(--orange)' : 'var(--mint)';
        byId('gyro-state').textContent = flight.gyroActive ? 'ENGAGED' : gyroPct < 15 ? 'RECHARGING' : 'READY';
        byId('gyro-state').style.color = flight.gyroActive ? '#b2ffdf' : gyroPct < 15 ? 'var(--orange)' : 'var(--mint)';

        // Wind readout
        const windSpeed = getWindSpeed(flight);
        byId('wind-fill').style.width = `${(windSpeed / maxWind) * 100}%`;
        byId('wind-value').textContent = String(windSpeed);
        byId('wind-direction').textContent = windSpeed < 2 ? '—' : flight.gustDirection < 0 ? '← LEFT' : 'RIGHT →';
        byId('wind-vane').style.transform = `rotate(${windSpeed < 2 ? 0 : flight.gustDirection < 0 ? -90 : 90}deg)`;

        const gustActive = Math.abs(flight.gust) > 0.16;
        byId('wind-caption').textContent = gustActive
          ? `GUST ${flight.gust < 0 ? 'LEFT' : 'RIGHT'}! Counter-steer ${flight.gust < 0 ? 'RIGHT →' : '← LEFT'}.`
          : flight.level.subtitle;

        // Incoming/active gust HUD alert
        const gustAlert = byId('gust-alert');
        if (flight.status === 'flying' && gustActive) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-active');
          byId('gust-alert-text').textContent = `GUST ACTIVE ${flight.gust < 0 ? '←' : '→'}`;
        } else if (flight.status === 'flying' && flight.upcomingGust) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-active');
          const dir = flight.upcomingGust.direction < 0 ? '← LEFT' : 'RIGHT →';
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
        const active = flight.status === 'flying';
        status.classList.toggle('is-active', active);
        status.classList.toggle('is-danger', stability < 40 && active);
        status.querySelector('i').style.background = stability < 40 && active ? 'var(--orange)' : '';
        status.lastChild.textContent = ` ${
          flight.status === 'flying'
            ? stability < 40
              ? 'CAUTION'
              : 'IN FLIGHT'
            : flight.status === 'complete' || (flight.status === 'result' && flight.progress >= 1)
              ? 'COMPLETE'
              : flight.status === 'crashed' || flight.status === 'result'
                ? 'OFF BALANCE'
                : 'STANDBY'
        }`;
      },

      getBestScore(levelId) {
        return (records[levelId] && records[levelId].score) || 0;
      }
    };
  }

  GyroCable.UI = { createUI };
})(window);
