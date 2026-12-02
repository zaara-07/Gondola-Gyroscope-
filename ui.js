/**
 * Home Screen, Modal Panels, Pilot Console, HUD telemetry, and persistent settings/records.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  const RECORDS_KEY = 'gyrocable.records.v1';
  const UNLOCKED_KEY = 'gyrocable.unlocked.v1';
  const ACHIEVEMENTS_KEY = 'gyrocable.achievements.v1';
  const SETTINGS_KEY = 'gyrocable.settings.v1';
  const byId = (id) => document.getElementById(id);

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  function formatTime(seconds) {
    const total = Math.floor(seconds);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function createUI({
    onPlayFromHome,
    onGoHome,
    onStart,
    onNextLevel,
    onPause,
    onRestart,
    onLevelChange,
    onSoundToggle,
    onUiClick,
    onSettingsChange
  }) {
    const { LEVELS, getLevel, getNextLevel } = GyroCable.Levels;
    const {
      GAME_STATES,
      PHYSICS_CONSTANTS,
      ACHIEVEMENT_CATALOG,
      calculateStars,
      evaluateRunAchievements,
      getAverageStability,
      getStability,
      getWindSpeed
    } = GyroCable.Physics;

    const homeScreen = byId('home-screen');
    const gameDeck = byId('game-deck');
    const homeButton = byId('home-button');
    const brandHome = byId('brand-home');

    const overlay = byId('game-overlay');
    const startButton = byId('start-button');
    const nextLevelButton = byId('next-level-button');
    const levelSelectButton = byId('level-select-button');
    const pauseButton = byId('pause-button');
    const restartButton = byId('restart-button');
    const levelSelect = byId('level-select');
    const soundButton = byId('sound-toggle');
    const fullscreenButton = byId('fullscreen-button');
    const homeSoundButton = byId('home-sound-button');

    const modalBackdrop = byId('modal-backdrop');
    const modalMap = {
      levels: byId('modal-levels'),
      howto: byId('modal-howto'),
      settings: byId('modal-settings')
    };
    const settingSound = byId('setting-sound');
    const settingShake = byId('setting-shake');
    const settingGravity = byId('setting-gravity');
    const resetRecordsBtn = byId('setting-reset-records');

    let records = loadJson(RECORDS_KEY, {});
    if (!records || typeof records !== 'object' || Array.isArray(records)) records = {};
    const rawUnlocked = loadJson(UNLOCKED_KEY, [LEVELS[0].id]);
    const unlockedIds = new Set(Array.isArray(rawUnlocked) ? rawUnlocked : [LEVELS[0].id]);
    const rawAchievements = loadJson(ACHIEVEMENTS_KEY, []);
    const achievementIds = new Set(Array.isArray(rawAchievements) ? rawAchievements : []);

    function normalizeUnlocked() {
      unlockedIds.add(LEVELS[0].id);
      for (let i = 1; i < LEVELS.length; i++) {
        if (records[LEVELS[i - 1].id]) {
          unlockedIds.add(LEVELS[i].id);
        }
      }
      saveJson(UNLOCKED_KEY, Array.from(unlockedIds));
    }
    normalizeUnlocked();

    function isLevelUnlocked(levelId) {
      return unlockedIds.has(levelId);
    }

    const settings = Object.assign(
      { sound: true, shake: true, gravityGuide: true },
      loadJson(SETTINGS_KEY, {})
    );

    let activeModal = null;

    function syncSoundControls() {
      const on = Boolean(settings.sound);
      soundButton.setAttribute('aria-pressed', String(on));
      soundButton.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
      soundButton.textContent = on ? '♫' : '✕';

      homeSoundButton.setAttribute('aria-pressed', String(on));
      byId('home-sound-label').textContent = on ? 'SOUND: ON' : 'SOUND: OFF';

      settingSound.checked = on;
    }

    function applySettings() {
      settingShake.checked = Boolean(settings.shake);
      settingGravity.checked = Boolean(settings.gravityGuide);
      syncSoundControls();
      saveJson(SETTINGS_KEY, settings);
      onSoundToggle(Boolean(settings.sound));
      onSettingsChange({ ...settings });
    }

    function openModal(name) {
      activeModal = name;
      modalBackdrop.hidden = false;
      Object.entries(modalMap).forEach(([key, el]) => {
        el.hidden = key !== name;
      });
      if (name === 'levels') renderLevelCards();
    }

    function closeModal() {
      if (!activeModal) return false;
      activeModal = null;
      modalBackdrop.hidden = true;
      Object.values(modalMap).forEach((el) => {
        el.hidden = true;
      });
      return true;
    }

    function populateRouteOptions() {
      const previous = levelSelect.value || LEVELS[0].id;
      levelSelect.textContent = '';
      LEVELS.forEach((level) => {
        const option = document.createElement('option');
        const unlocked = isLevelUnlocked(level.id);
        const rec = records[level.id];
        const starsText = rec && rec.stars ? ' ★'.repeat(rec.stars) : '';
        option.value = level.id;
        option.disabled = !unlocked;
        option.textContent = unlocked
          ? `${level.number}. ${level.name}${starsText}`
          : `${level.number}. ${level.name} [LOCKED]`;
        levelSelect.append(option);
      });
      levelSelect.value = isLevelUnlocked(previous) ? previous : LEVELS[0].id;
    }

    function renderLevelCards() {
      const container = byId('level-cards');
      container.textContent = '';
      const currentId = levelSelect.value || LEVELS[0].id;

      LEVELS.forEach((level, idx) => {
        const unlocked = isLevelUnlocked(level.id);
        const rec = records[level.id];
        const card = document.createElement('button');
        card.type = 'button';
        card.disabled = !unlocked;
        card.className = `level-card${level.id === currentId && unlocked ? ' is-selected' : ''}${unlocked ? '' : ' is-locked'}`;

        const left = document.createElement('div');
        const titleRow = document.createElement('div');
        titleRow.className = 'level-card-title';

        const title = document.createElement('strong');
        title.textContent = `Level ${level.number}: ${level.name}`;

        const statePill = document.createElement('span');
        statePill.className = `level-state-pill ${!unlocked ? 'is-locked' : rec ? 'is-cleared' : 'is-unlocked'}`;
        statePill.textContent = !unlocked ? 'LOCKED' : rec ? 'COMPLETED' : 'UNLOCKED';

        titleRow.append(title, statePill);

        const meta = document.createElement('div');
        meta.className = 'level-card-meta';
        const focusTag = level.skillFocus ? `${level.skillFocus} • ` : '';
        if (unlocked) {
          const joltCount = (level.jolts && level.jolts.length) || 0;
          const gustCount = (level.gusts && level.gusts.length) || 0;
          meta.textContent = `${focusTag}${level.elevation} • ${gustCount} GUSTS • ${joltCount} JOLTS`;
        } else {
          const prevLevel = LEVELS[idx - 1];
          meta.textContent = `Complete Level ${prevLevel.number} to unlock • ${level.skillFocus || level.difficulty}`;
        }

        left.append(titleRow, meta);

        const right = document.createElement('div');
        right.className = 'level-card-right';

        if (unlocked) {
          const starsRow = document.createElement('div');
          starsRow.className = 'level-card-stars';
          const earned = (rec && rec.stars) || 0;
          for (let i = 1; i <= 3; i++) {
            const img = document.createElement('img');
            img.src = 'assets/summit-star.svg';
            img.alt = '';
            if (i > earned) img.classList.add('star-dim');
            starsRow.append(img);
          }

          const score = document.createElement('span');
          score.className = 'level-card-score';
          score.textContent = rec ? `${rec.score} PTS • ${rec.avgStability}%` : 'READY TO FLY';

          right.append(starsRow, score);
        } else {
          const lockIcon = document.createElement('span');
          lockIcon.className = 'level-lock-badge';
          lockIcon.textContent = 'LOCKED';
          right.append(lockIcon);
        }

        card.append(left, right);

        if (unlocked) {
          card.addEventListener('click', () => {
            closeModal();
            onPlayFromHome(level.id);
          });
        }

        container.append(card);
      });
    }

    function updateRouteBestLabel(levelId) {
      const rec = records[levelId];
      const el = byId('route-best');
      if (!rec) {
        el.textContent = 'NO RUN RECORDED';
        return;
      }
      el.textContent = `BEST: ${rec.score} PTS • ${rec.avgStability}% AVG • ${'★'.repeat(rec.stars)}`;
    }

    function updateHomeQueuedRoute(level) {
      const unlockedCount = LEVELS.filter((l) => isLevelUnlocked(l.id)).length;
      const totalStars = LEVELS.reduce((sum, l) => sum + ((records[l.id] && records[l.id].stars) || 0), 0);
      byId('home-selected-route').textContent = `Level ${level.number}: ${level.name} (${level.elevation})`;
      byId('home-route-badge').textContent = `${unlockedCount}/${LEVELS.length} UNLOCKED`;
      const careerBadge = byId('home-career-badge');
      if (careerBadge) {
        careerBadge.textContent = `${totalStars}/${LEVELS.length * 3} ★ • ${achievementIds.size}/${ACHIEVEMENT_CATALOG.length} ACH`;
      }
    }

    // Wire Home Screen & Modal Events
    byId('home-play-button').addEventListener('click', () => onPlayFromHome(levelSelect.value || LEVELS[0].id));
    byId('home-levels-button').addEventListener('click', () => openModal('levels'));
    byId('home-howto-button').addEventListener('click', () => openModal('howto'));
    byId('home-settings-button').addEventListener('click', () => openModal('settings'));

    brandHome.addEventListener('click', (event) => {
      event.preventDefault();
      closeModal();
      onGoHome();
    });
    homeButton.addEventListener('click', () => {
      closeModal();
      onGoHome();
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', closeModal);
    });
    modalBackdrop.addEventListener('click', (event) => {
      if (event.target === modalBackdrop) closeModal();
    });

    // Tactile interaction sound on all buttons, selects, and toggles
    document.addEventListener('pointerdown', (event) => {
      const target = event.target && event.target.closest
        ? event.target.closest('button, select, input[type="checkbox"], a.brand')
        : null;
      if (target && !target.disabled && onUiClick) {
        onUiClick();
      }
    });

    // Fullscreen toggle (Desktop, Laptop & Android Chrome support)
    const fsSupported = Boolean(
      document.fullscreenEnabled ||
      document.webkitFullscreenEnabled ||
      document.documentElement.requestFullscreen ||
      document.documentElement.webkitRequestFullscreen
    );
    const syncFullscreenUi = () => {
      if (!fullscreenButton) return;
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      fullscreenButton.setAttribute('aria-pressed', String(isFs));
      fullscreenButton.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
      fullscreenButton.textContent = isFs ? '⤢' : '⛶';
    };
    const toggleFullscreen = () => {
      if (!fsSupported) return;
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isFs) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) Promise.resolve(exit.call(document)).catch(() => {});
      } else {
        const root = document.documentElement;
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        if (req) Promise.resolve(req.call(root)).catch(() => {});
      }
    };
    if (fullscreenButton) {
      fullscreenButton.hidden = !fsSupported;
      fullscreenButton.addEventListener('click', toggleFullscreen);
      document.addEventListener('fullscreenchange', syncFullscreenUi);
      document.addEventListener('webkitfullscreenchange', syncFullscreenUi);
      syncFullscreenUi();
    }

    // Sound & Settings listeners
    const toggleSound = () => {
      settings.sound = !settings.sound;
      applySettings();
    };
    soundButton.addEventListener('click', toggleSound);
    homeSoundButton.addEventListener('click', toggleSound);
    settingSound.addEventListener('change', () => {
      settings.sound = settingSound.checked;
      applySettings();
    });
    settingShake.addEventListener('change', () => {
      settings.shake = settingShake.checked;
      applySettings();
    });
    settingGravity.addEventListener('change', () => {
      settings.gravityGuide = settingGravity.checked;
      applySettings();
    });
    resetRecordsBtn.addEventListener('click', () => {
      records = {};
      unlockedIds.clear();
      unlockedIds.add(LEVELS[0].id);
      achievementIds.clear();
      saveJson(RECORDS_KEY, records);
      saveJson(UNLOCKED_KEY, [LEVELS[0].id]);
      saveJson(ACHIEVEMENTS_KEY, []);
      populateRouteOptions();
      const firstLevel = getLevel(LEVELS[0].id);
      levelSelect.value = firstLevel.id;
      updateRouteBestLabel(firstLevel.id);
      updateHomeQueuedRoute(firstLevel);
      if (activeModal === 'levels') renderLevelCards();
      onLevelChange(firstLevel.id);
      resetRecordsBtn.textContent = 'Cleared';
      setTimeout(() => {
        resetRecordsBtn.textContent = 'Reset';
      }, 1200);
    });

    // Deck Controls
    startButton.addEventListener('click', onStart);
    nextLevelButton.addEventListener('click', onNextLevel);
    if (levelSelectButton) levelSelectButton.addEventListener('click', () => openModal('levels'));
    pauseButton.addEventListener('click', onPause);
    restartButton.addEventListener('click', onRestart);
    levelSelect.addEventListener('change', () => onLevelChange(levelSelect.value));

    populateRouteOptions();
    applySettings();

    return {
      get selectedLevel() {
        return levelSelect.value || LEVELS[0].id;
      },

      getSettings() {
        return { ...settings };
      },

      closeModal,

      toggleSound,

      toggleFullscreen,

      isModalOpen() {
        return Boolean(activeModal);
      },

      isOverlayVisible() {
        return !homeScreen.hidden ? false : !overlay.classList.contains('is-hidden');
      },

      setScreen(isHome) {
        homeScreen.hidden = !isHome;
        gameDeck.hidden = isHome;
        homeButton.hidden = isHome;
      },

      isLevelUnlocked,

      setLevel(level) {
        levelSelect.value = level.id;
        byId('level-name').textContent = `LVL ${level.number}: ${level.name.toUpperCase()}`;
        byId('difficulty-badge').textContent = level.difficulty;
        byId('difficulty-badge').style.color = level.color;
        byId('weather-label').textContent = level.weather;
        byId('weather-icon').textContent = level.wind > 0.55 ? '≋' : '◌';
        byId('weather-label').style.color = level.color;
        updateRouteBestLabel(level.id);
        updateHomeQueuedRoute(level);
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
        saveJson(RECORDS_KEY, records);

        const runEarned = evaluateRunAchievements(sim);
        const newlyEarnedIds = [];
        runEarned.forEach((ach) => {
          if (!achievementIds.has(ach.id)) {
            achievementIds.add(ach.id);
            newlyEarnedIds.push(ach.id);
          }
        });
        if (newlyEarnedIds.length > 0) {
          saveJson(ACHIEVEMENTS_KEY, Array.from(achievementIds));
        }

        const nextLevel = getNextLevel(sim.level.id);
        let newlyUnlocked = null;
        if (nextLevel && !isLevelUnlocked(nextLevel.id)) {
          unlockedIds.add(nextLevel.id);
          saveJson(UNLOCKED_KEY, Array.from(unlockedIds));
          newlyUnlocked = nextLevel;
        }

        populateRouteOptions();
        levelSelect.value = sim.level.id;
        updateRouteBestLabel(sim.level.id);
        updateHomeQueuedRoute(sim.level);
        return {
          record: next,
          newlyUnlocked,
          runAchievements: runEarned.map((a) => a.id),
          newlyEarnedAchievements: newlyEarnedIds
        };
      },

      setOverlay({
        visible,
        eyebrow,
        title,
        copy,
        button,
        stats = null,
        showNextLevel = false,
        showLevelSelect = false,
        isFailure = false,
        failureTag = '',
        unlockText = ''
      }) {
        overlay.classList.toggle('is-hidden', !visible);
        overlay.classList.toggle('is-failure', Boolean(isFailure));
        byId('overlay-eyebrow').textContent = eyebrow;
        byId('overlay-title').innerHTML = title;
        byId('overlay-copy').textContent = copy;
        startButton.querySelector('span:first-child').textContent = button;
        startButton.className = showNextLevel ? 'secondary-action-button' : 'primary-button';
        nextLevelButton.hidden = !showNextLevel;
        if (levelSelectButton) levelSelectButton.hidden = !showLevelSelect;

        const failureBadge = byId('failure-reason-badge');
        if (failureBadge) {
          failureBadge.hidden = !isFailure || !failureTag;
          if (failureTag) failureBadge.textContent = failureTag;
        }

        const unlockBanner = byId('unlock-banner');
        if (unlockBanner) {
          unlockBanner.hidden = !unlockText;
          if (unlockText) unlockBanner.textContent = unlockText;
        }

        const statsEl = byId('overlay-stats');
        if (stats) {
          statsEl.hidden = false;
          const starsRow = byId('overlay-stars');
          starsRow.textContent = '';
          for (let i = 1; i <= 3; i++) {
            const img = document.createElement('img');
            img.src = 'assets/summit-star.svg';
            img.alt = i <= stats.stars ? 'Earned star' : 'Empty star';
            img.classList.add(i <= stats.stars ? 'is-earned' : 'star-dim');
            starsRow.append(img);
          }
          const starsLabel = byId('stars-label');
          if (starsLabel) {
            starsLabel.textContent = `${stats.stars} / 3 STARS`;
            starsLabel.style.color = stats.stars > 0 ? 'var(--amber)' : 'var(--muted)';
          }
          byId('stat-time').textContent = formatTime(stats.elapsed || 0);
          byId('stat-stability').textContent = `${stats.avgStability}%`;
          byId('stat-tilt').textContent = `${stats.peakTilt.toFixed(1)}°`;
          byId('stat-score').textContent = String(stats.score);
          byId('stat-best').textContent = String(stats.bestScore);

          const breakdownBox = byId('score-breakdown');
          if (breakdownBox) {
            const bd = stats.breakdown;
            breakdownBox.hidden = !bd;
            if (bd) {
              byId('sb-stability').textContent = `+${bd.avgStabilityScore}`;
              byId('sb-time').textContent = `+${bd.timeBonus}`;
              byId('sb-energy').textContent = `+${bd.energyBonus} (${bd.energyEfficiencyPct}%)`;
              byId('sb-stabilize').textContent = `+${bd.stabilizationScore}`;
              byId('sb-safety').textContent = `+${bd.safetyBonus} (${bd.remainingSafetyPct}%)`;
            }
          }

          const achBox = byId('achievements-box');
          const achList = byId('achievements-list');
          const achCount = byId('achievements-count');
          if (achBox && achList && achCount) {
            achBox.hidden = false;
            const runSet = new Set(stats.runAchievements || []);
            const newSet = new Set(stats.newlyEarnedAchievements || []);
            achList.textContent = '';
            ACHIEVEMENT_CATALOG.forEach((ach) => {
              const unlocked = achievementIds.has(ach.id) || runSet.has(ach.id);
              const earnedRun = runSet.has(ach.id);
              const isNew = newSet.has(ach.id);
              const badge = document.createElement('span');
              badge.className = `ach-badge${unlocked ? ' is-unlocked' : ''}${earnedRun ? ' is-earned-run' : ''}${isNew ? ' is-new' : ''}`;
              badge.title = ach.hint;
              badge.textContent = `${earnedRun ? '★' : unlocked ? '✓' : '○'} ${ach.name}${isNew ? ' (NEW)' : ''}`;
              achList.append(badge);
            });
            achCount.textContent = `${achievementIds.size} / ${ACHIEVEMENT_CATALOG.length} UNLOCKED`;
          }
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

        const stabilityColor = stability > 72 ? 'var(--blue-bright)' : stability > 40 ? 'var(--amber)' : 'var(--danger)';
        const gyroPct = Math.round(sim.gyroCharge * 100);
        const energyState = sim.gyroEnergyState || 'NOMINAL';
        const isEnergyDepleted = energyState === 'DEPLETED' || gyroPct <= 3;
        const isEnergyCritical = !isEnergyDepleted && (energyState === 'CRITICAL' || gyroPct <= 15);
        const isEnergyLow = !isEnergyDepleted && !isEnergyCritical && (energyState === 'LOW' || gyroPct <= 28);
        const isEnergyWarning = isEnergyDepleted || isEnergyCritical || isEnergyLow;
        const gyroColor = isEnergyDepleted || isEnergyCritical
          ? 'var(--danger)'
          : isEnergyLow
            ? 'var(--amber)'
            : sim.gyroActive
              ? '#e0f2fe'
              : energyState === 'RECHARGING'
                ? '#34d399'
                : 'var(--blue-bright)';
        const windSpeed = getWindSpeed(sim);
        const swaySigned = Math.max(-1, Math.min(1, sim.cableSway * 160));
        const swayCm = Math.abs(sim.cableSway * 1000).toFixed(1);
        const gustActive = Math.abs(sim.gustForce) > 0.16;

        // Top Stage HUD Cards (real-time)
        byId('progress-value').textContent = `${Math.round(sim.progress * 100)}%`;
        byId('progress-fill').style.width = `${sim.progress * 100}%`;

        byId('hud-stability-value').textContent = `${stability}%`;
        byId('hud-stability-value').style.color = stabilityColor;
        byId('hud-stability-fill').style.width = `${stability}%`;
        byId('hud-stability-fill').style.background = stabilityColor;

        const minReqStability = sim.triplePlatform && sim.platforms && sim.platforms.length === 3
          ? Math.min(...sim.platforms.filter((p) => !p.clamped).map((p) => p.stabilityPct))
          : stability;
        const unstableTimer = sim.unstableTimer || 0;
        const maxUnstable = PHYSICS_CONSTANTS.MAX_UNSTABLE_DURATION || 4.5;
        const unstableRemain = Math.max(0, maxUnstable - unstableTimer);
        const isCriticalStab = minReqStability <= (PHYSICS_CONSTANTS.CRITICAL_STABILITY || 10) + 8 || unstableRemain <= 1.6;
        const isUnstableWarn = minReqStability < (PHYSICS_CONSTANTS.UNSTABLE_THRESHOLD || 38) || unstableTimer > 0.35;

        const gameStage = byId('game-stage');
        if (gameStage) {
          gameStage.classList.toggle('is-danger', sim.state === GAME_STATES.PLAYING && (isUnstableWarn || isCriticalStab));
        }
        const stabCard = byId('hud-stability-card');
        const unstableWarnEl = byId('hud-unstable-warn');
        if (stabCard) {
          stabCard.classList.toggle('is-unstable-warn', sim.state === GAME_STATES.PLAYING && isUnstableWarn && !isCriticalStab);
          stabCard.classList.toggle('is-critical', sim.state === GAME_STATES.PLAYING && isCriticalStab);
        }
        if (unstableWarnEl) {
          const showWarn = sim.state === GAME_STATES.PLAYING && isUnstableWarn;
          unstableWarnEl.hidden = !showWarn;
          if (showWarn) {
            const pTag = sim.unstablePlatformId ? ` ${sim.unstablePlatformId}` : '';
            unstableWarnEl.textContent = isCriticalStab && unstableRemain > 1.6
              ? `CRITICAL${pTag} ${minReqStability}%`
              : `UNSTABLE${pTag} ${unstableRemain.toFixed(1)}s`;
          }
        }

        byId('hud-gyro-value').textContent = `${gyroPct}%`;
        byId('hud-gyro-value').style.color = gyroColor;
        byId('hud-gyro-fill').style.width = `${gyroPct}%`;
        byId('hud-gyro-fill').style.background = gyroColor;
        const gyroCard = byId('hud-gyro-card');
        gyroCard.classList.toggle('is-boosting', Boolean(sim.gyroActive));
        gyroCard.classList.toggle('is-low', isEnergyLow);
        gyroCard.classList.toggle('is-critical', isEnergyCritical || isEnergyDepleted);
        gyroCard.classList.toggle('is-recharging', energyState === 'RECHARGING');
        const gyroWarnEl = byId('hud-gyro-warn');
        if (gyroWarnEl) {
          gyroWarnEl.hidden = !isEnergyWarning;
          if (isEnergyDepleted) gyroWarnEl.textContent = 'DEPLETED • 35% PWR';
          else if (isEnergyCritical) gyroWarnEl.textContent = 'CRITICAL ENERGY';
          else if (isEnergyLow) gyroWarnEl.textContent = 'LOW ENERGY';
        }

        byId('hud-tilt-value').textContent = `${Math.abs(angleDeg).toFixed(1)}°`;
        byId('hud-tilt-value').style.color = stabilityColor;
        byId('hud-tilt-bubble').style.left = `${needlePosition}%`;
        byId('hud-tilt-bubble').style.background = stabilityColor;

        const windRatio = Math.min(1, windSpeed / maxWind);
        const windColor = windRatio > 0.68 ? 'var(--danger)' : windRatio > 0.38 ? 'var(--amber)' : 'var(--blue-bright)';
        byId('hud-wind-value').textContent = `${windSpeed}`;
        const windArrow = byId('hud-wind-arrow');
        windArrow.style.transform = `rotate(${windSpeed < 2 ? 0 : sim.windDirection < 0 ? 180 : 0}deg)`;
        windArrow.style.opacity = windSpeed < 2 ? '0.35' : '1';
        windArrow.style.color = windColor;
        const hudWindFill = byId('hud-wind-fill');
        if (hudWindFill) {
          hudWindFill.style.width = `${windRatio * 100}%`;
          hudWindFill.style.background = windColor;
        }
        byId('hud-wind-card')?.classList.toggle('is-gusting', gustActive);

        const forecast = sim.windForecast || { direction: sim.windDirection || 1, speed: windSpeed, trend: 'STEADY' };
        const fArrow = forecast.speed < 2 ? '•' : forecast.direction < 0 ? '←' : '→';
        const fSpeed = Math.round(forecast.speed);
        const fShortTrend = {
          GUST: 'GUST',
          REVERSING: 'REV',
          SURGING: 'SURGE',
          EASING: 'EASE',
          STEADY: 'NEXT'
        }[forecast.trend] || 'NEXT';
        const hudForecastEl = byId('hud-wind-forecast');
        if (hudForecastEl) {
          hudForecastEl.textContent = `${fShortTrend} ${fArrow} ${fSpeed}`;
          hudForecastEl.classList.toggle('is-gust', forecast.trend === 'GUST');
          hudForecastEl.classList.toggle('is-warning', forecast.trend === 'REVERSING' || forecast.trend === 'SURGING');
        }

        byId('hud-sway-value').textContent = `${swayCm}cm`;
        byId('hud-sway-dot').style.left = `${50 + swaySigned * 42}%`;

        // Visual Gravity-Direction Indicator & 5-action shift pips
        const gravCard = byId('hud-gravity-card');
        const gravArrow = byId('hud-gravity-arrow');
        const gravVal = byId('hud-gravity-value');
        const actionPipsEl = byId('hud-action-pips');
        const shiftInterval = sim.level.gravityShiftActions || 0;
        const gravDeg = sim.gravityDegrees || 0;
        const gravLabel = sim.gravityLabel || 'DOWN';

        if (gravArrow && gravVal && gravCard) {
          gravArrow.style.transform = `rotate(${(sim.gravityShiftCount || 0) * 90}deg)`;
          gravVal.textContent = `${gravDeg}°`;
          gravCard.classList.toggle('is-shifted', sim.gravityShiftBannerTimer > 0);
          gravCard.classList.toggle('is-warning', Boolean(sim.upcomingGravityShift) && sim.gravityShiftBannerTimer <= 0);
        }
        if (actionPipsEl) {
          actionPipsEl.hidden = shiftInterval === 0;
          if (shiftInterval > 0) {
            const filled = sim.playerActions % shiftInterval;
            const pips = actionPipsEl.children;
            for (let i = 0; i < pips.length; i++) {
              pips[i].classList.toggle('is-filled', i < filled);
            }
          }
        }

        const gravSymbols = { DOWN: '↓', LEFT: '←', UP: '↑', RIGHT: '→' };
        const gravSymbol = gravSymbols[gravLabel] || '↓';
        const gravTag = byId('gravity-tag');
        if (gravTag) {
          gravTag.textContent = shiftInterval > 0
            ? `g ${gravSymbol} ${gravLabel} (${gravDeg}°) • ${sim.actionsUntilShift}/${shiftInterval}`
            : `g 9.81 m/s² ${gravSymbol}`;
        }

        byId('score-value').textContent = String(sim.score);
        const windBonus = Math.round(sim.windBonusPoints || 0);
        const bonusActive = Boolean(sim.windMasteryActive);
        byId('hud-score-card')?.classList.toggle('is-wind-bonus', bonusActive);
        const windBonusEl = byId('hud-wind-bonus');
        if (windBonusEl) {
          windBonusEl.hidden = !bonusActive && windBonus <= 0;
          windBonusEl.textContent = bonusActive ? `+${windBonus} WIND ✦` : `+${windBonus} WIND`;
        }
        const timerCard = byId('hud-timer-card');
        const timerLabel = byId('hud-timer-label');
        const isTimed = Boolean(sim.level.timeLimit);
        const timeShown = isTimed ? Math.ceil(sim.timeRemaining ?? sim.level.timeLimit) : sim.elapsed;
        if (timerLabel) timerLabel.textContent = isTimed ? 'TIME LEFT' : 'TIME';
        byId('timer-value').textContent = formatTime(Math.max(0, timeShown));
        if (timerCard) {
          timerCard.classList.toggle('is-warning', isTimed && timeShown <= 15 && timeShown > 8);
          timerCard.classList.toggle('is-critical', isTimed && timeShown <= 8);
        }

        // Triple Cable Junction HUD & All-Three Platform Stability Indicators
        const tripleBar = byId('triple-platform-bar');
        const panelPlatSwitch = byId('panel-platform-switch');
        const isTriple = Boolean(sim.triplePlatform && sim.platforms && sim.platforms.length === 3);
        if (tripleBar) tripleBar.hidden = !isTriple;
        if (panelPlatSwitch) panelPlatSwitch.hidden = !isTriple;

        let dangerPlatform = null;
        let activeJoltPlatform = null;
        if (isTriple) {
          for (let i = 0; i < 3; i++) {
            const p = sim.platforms[i];
            const isSel = i === sim.activePlatformIndex;
            const pStab = p.stabilityPct;
            const pDeg = Math.abs((p.angle * 180) / Math.PI);
            const pColor = pStab > 72 ? 'var(--blue-bright)' : pStab > 40 ? 'var(--amber)' : 'var(--danger)';

            if (pStab < 45 && (!dangerPlatform || pStab < dangerPlatform.stabilityPct)) {
              dangerPlatform = p;
            }
            if (p.activeJolt && !isSel && !activeJoltPlatform) {
              activeJoltPlatform = p;
            }

            const card = byId(`plat-btn-${i}`);
            const stabEl = byId(`plat-stab-${i}`);
            const fillEl = byId(`plat-fill-${i}`);
            const tiltEl = byId(`plat-tilt-${i}`);
            if (card && stabEl && fillEl && tiltEl) {
              card.classList.toggle('is-selected', isSel);
              card.classList.toggle('is-clamped', Boolean(p.clamped));
              card.classList.toggle('is-danger', !p.clamped && pStab < 40);
              card.classList.toggle('is-warning', !p.clamped && pStab >= 40 && (pStab < 65 || Boolean(p.activeJolt)));
              stabEl.textContent = p.clamped ? 'LOCK' : `${pStab}%`;
              stabEl.style.color = p.clamped ? '#94a3b8' : pColor;
              fillEl.style.width = `${pStab}%`;
              fillEl.style.background = p.clamped ? '#475569' : pColor;
              tiltEl.textContent = p.clamped ? 'STG 2' : `${pDeg.toFixed(1)}°`;
            }

            const pill = byId(`panel-plat-${i}`);
            const pillStab = byId(`panel-plat-stab-${i}`);
            const pillFill = byId(`panel-plat-fill-${i}`);
            if (pill && pillStab) {
              pill.classList.toggle('is-selected', isSel);
              pill.classList.toggle('is-danger', pStab < 40);
              pillStab.textContent = `${pStab}%`;
              pillStab.style.color = pColor;
              if (pillFill) {
                pillFill.style.width = `${pStab}%`;
                pillFill.style.background = pColor;
              }
            }
          }

          const syncVal = byId('triple-sync-value');
          const syncFill = byId('triple-sync-fill');
          const syncCard = byId('triple-sync-card');
          const syncPct = sim.syncPct ?? 100;
          const syncColor = syncPct >= 70 ? '#34d399' : syncPct >= 40 ? 'var(--amber)' : 'var(--danger)';
          if (syncVal && syncFill && syncCard) {
            syncVal.textContent = `${syncPct}%`;
            syncVal.style.color = syncColor;
            syncFill.style.width = `${syncPct}%`;
            syncFill.style.background = syncColor;
            syncCard.classList.toggle('is-warning', syncPct < 45);
            syncCard.classList.toggle('is-synced', Boolean(sim.syncBonusActive));
          }
        }

        const examBox = byId('exam-objectives');
        const showObjectives = Boolean(sim.level.finalExam || (sim.objectives && sim.objectives.length > 0));
        if (examBox) {
          examBox.hidden = !showObjectives;
          if (showObjectives) {
            const objs = sim.objectives && sim.objectives.length
              ? sim.objectives
              : [
                  { label: 'STABILIZE A/B/C', done: true, value: '100% MIN' },
                  { label: '90° SHIFTS', done: false, value: `0/${sim.level.minGravityShifts || 2}` },
                  { label: 'SYNC & CLOCK', done: true, value: '100%' }
                ];
            for (let i = 0; i < 3; i++) {
              const chip = byId(`obj-chip-${i}`);
              const obj = objs[i];
              if (chip && obj) {
                chip.classList.toggle('is-done', Boolean(obj.done));
                chip.classList.toggle('is-warn', !obj.done && sim.state === GAME_STATES.PLAYING);
                const mark = obj.done ? '✓' : '•';
                const nextText = `${mark} ${obj.label}: ${obj.value}`;
                if (chip.dataset.cache !== nextText) {
                  chip.dataset.cache = nextText;
                  const iconEl = chip.firstElementChild;
                  if (iconEl && iconEl.nextSibling) {
                    iconEl.textContent = mark;
                    iconEl.nextSibling.nodeValue = ` ${obj.label}: ${obj.value}`;
                  } else {
                    chip.textContent = nextText;
                  }
                }
              }
            }
          }
        }

        const stormHud = byId('storm-stage-hud');
        const isStorm = Boolean(sim.level.summitStorm && sim.stormStage > 0);
        if (stormHud) {
          stormHud.hidden = !isStorm;
          if (isStorm) {
            const st = sim.stormStage;
            const stPct = Math.round((sim.stormStageProgress || 0) * 100);
            const hasWarn = Boolean(sim.upcomingStormStage);
            stormHud.classList.toggle('is-warning', hasWarn);
            stormHud.classList.toggle('is-stage-2', st === 2 && !hasWarn);
            stormHud.classList.toggle('is-stage-3', st === 3 && !hasWarn);
            const stTitle = byId('storm-stage-title');
            const stPctEl = byId('storm-stage-pct');
            const stNameEl = byId('storm-stage-name');
            if (stTitle) stTitle.textContent = `STAGE ${st}/3`;
            if (stPctEl) stPctEl.textContent = `${stPct}%`;
            if (stNameEl) stNameEl.textContent = sim.stormStageLabel || `STAGE ${st}`;
            for (let s = 1; s <= 3; s++) {
              const segEl = byId(`storm-seg-${s}`);
              if (segEl) {
                const wPct = s < st ? 100 : s === st ? stPct : 0;
                segEl.style.width = `${wPct}%`;
                segEl.style.background = s === 3 ? 'var(--danger)' : s === 2 ? 'var(--blue-bright)' : '#38bdf8';
              }
            }
          }
        }

        // Dynamic Current Objective HUD readout
        let objectiveText = `Reach ${sim.level.name} Summit (${Math.round(sim.progress * 100)}%)`;
        if (sim.state === GAME_STATES.READY) {
          objectiveText = `Launch & stabilize platform to ${sim.level.name} Summit`;
        } else if (sim.state === GAME_STATES.WON) {
          objectiveText = `Summit reached! Avg stability ${getAverageStability(sim)}%`;
        } else if (sim.state === GAME_STATES.LOST) {
          objectiveText = sim.loseCategory ? `${sim.loseCategory} — Retry or choose level` : 'Stabilization failed — retry route';
        } else if (sim.state === GAME_STATES.PAUSED) {
          objectiveText = 'Simulation paused — press P to resume';
        } else if (sim.gravityShiftBannerTimer > 0) {
          objectiveText = `Gravity shifted (${gravLabel} ${gravDeg}°) — stabilize platforms!`;
        } else if (sim.upcomingStormStage) {
          objectiveText = sim.upcomingStormStage.warning;
        } else if (sim.upcomingGravityShift) {
          objectiveText = `⚠ WARNING: Gravity shifting to ${sim.upcomingGravityShift.label} (${sim.upcomingGravityShift.degrees}°)`;
        } else if (sim.activeJolt) {
          objectiveText = `Absorb ${sim.activeJolt.label.toLowerCase()} & center tilt`;
        } else if (gustActive) {
          objectiveText = `Counter ${sim.gustForce < 0 ? 'left' : 'right'} crosswind gust`;
        } else if (shiftInterval > 0 && sim.actionsUntilShift <= 2) {
          objectiveText = `${gravLabel} gravity (${gravDeg}°) • Shift in ${sim.actionsUntilShift} action${sim.actionsUntilShift === 1 ? '' : 's'}`;
        } else if (sim.upcomingJolt) {
          objectiveText = `Brace for ${sim.upcomingJolt.label.toLowerCase()} (Space)`;
        } else if (sim.upcomingGust) {
          const dir = sim.upcomingGust.direction < 0 ? 'LEFT ←' : 'RIGHT →';
          objectiveText = `⚠ GUST WARNING: ${sim.upcomingGust.label} (${dir})`;
        } else if (isEnergyDepleted || isEnergyCritical) {
          objectiveText = `⚡ GYRO ENERGY ${isEnergyDepleted ? 'DEPLETED' : 'CRITICAL'} (${gyroPct}%) — ease steering to recharge`;
        } else if (isTimed && timeShown <= 10) {
          objectiveText = `⏱ HURRY: ${timeShown}s left — stabilize & dock at Summit!`;
        } else if (sim.progress > 0.85) {
          objectiveText = isTriple
            ? `Dock all 3 synced (Sync ${sim.syncPct}%) at Summit`
            : 'Final approach — hold level for Summit Docking';
        } else if (isTriple && dangerPlatform && dangerPlatform !== sim.platforms[sim.activePlatformIndex]) {
          objectiveText = `Press ${dangerPlatform.keyHint} — stabilize Platform ${dangerPlatform.id} (${dangerPlatform.stabilityPct}%)!`;
        } else if (isTriple && activeJoltPlatform) {
          objectiveText = `Press ${activeJoltPlatform.keyHint} — Platform ${activeJoltPlatform.id} hit by jolt!`;
        } else if (isTriple && (sim.syncPct ?? 100) < 45) {
          objectiveText = `Sync warning (${sim.syncPct}%) — align Platforms A/B/C (1/2/3)`;
        } else if (stability < 45) {
          objectiveText = isTriple
            ? `Stabilize Platform ${sim.platforms[sim.activePlatformIndex].id} toward level`
            : 'Recover platform balance toward stable center';
        } else if (isTriple) {
          const activeP = sim.platforms[sim.activePlatformIndex];
          objectiveText = `Controlling ${activeP.label} [${activeP.keyHint}] • Sync ${sim.syncPct}%`;
        } else if (shiftInterval > 0) {
          objectiveText = `Adapt to ${gravLabel} (${gravDeg}°) gravity • ${sim.actionsUntilShift} acts to shift`;
        }
        byId('hud-objective').textContent = objectiveText;

        // Pilot Console Gauges
        byId('tilt-value').textContent = `${Math.abs(angleDeg).toFixed(1)}°`;
        byId('tilt-direction').textContent = Math.abs(angleDeg) < 1 ? '—' : angleDeg < 0 ? '↶' : '↷';
        const tiltRing = byId('tilt-ring');
        tiltRing.style.transform = `rotate(${Math.max(-45, Math.min(45, angleDeg))}deg)`;
        tiltRing.style.borderColor = stability < 40 ? 'rgba(248, 113, 113, .6)' : 'rgba(125, 211, 252, .3)';
        tiltRing.style.color = stability < 40 ? 'var(--danger)' : 'var(--blue-bright)';

        byId('meter-needle').style.left = `${needlePosition}%`;
        byId('stability-meter').setAttribute('aria-valuenow', String(stability));
        byId('stability-percent').textContent = `${stability}%`;
        byId('stability-word').textContent = stability > 72 ? 'OPTIMAL' : stability > 40 ? 'CORRECTING' : 'CRITICAL';
        byId('stability-word').style.color = stabilityColor;

        const rpmFormatted = Math.round(sim.gyroRpm).toLocaleString();
        byId('gyro-percent').textContent = `${gyroPct}%`;
        byId('gyro-fill').style.width = `${gyroPct}%`;
        byId('gyro-fill').style.background = gyroColor;
        const gyroBlockEl = document.querySelector('.gyro-block');
        if (gyroBlockEl) {
          gyroBlockEl.classList.toggle('is-low', isEnergyLow);
          gyroBlockEl.classList.toggle('is-critical', isEnergyCritical || isEnergyDepleted);
        }
        if (isEnergyDepleted) {
          byId('gyro-state').textContent = 'DEPLETED • 35% PWR';
        } else if (isEnergyCritical || isEnergyLow) {
          byId('gyro-state').textContent = `LOW ENERGY • ${rpmFormatted} RPM`;
        } else if (energyState === 'RECHARGING') {
          byId('gyro-state').textContent = `RECHARGING + • ${rpmFormatted} RPM`;
        } else {
          byId('gyro-state').textContent = `${rpmFormatted} RPM`;
        }
        byId('gyro-state').style.color = gyroColor;

        // Gyroscope Direction & Power visual gauge + interactive dial
        const steerVal = sim.state === GAME_STATES.PLAYING ? sim.smoothedSteer : input.steer;
        const steerPowerPct = Math.round(Math.abs(steerVal) * 100);
        const leftFill = byId('gyro-power-left');
        const rightFill = byId('gyro-power-right');
        const vectorLabel = byId('gyro-vector-label');
        const gyroDial = byId('gyro-dial');
        const dialNeedle = byId('gyro-dial-needle');

        if (leftFill && rightFill) {
          leftFill.style.width = steerVal < 0 ? `${steerPowerPct}%` : '0%';
          rightFill.style.width = steerVal > 0 ? `${steerPowerPct}%` : '0%';
          const barColor = sim.gyroActive ? '#e0f2fe' : 'var(--blue-bright)';
          leftFill.style.background = barColor;
          rightFill.style.background = barColor;
        }
        if (vectorLabel) {
          const boostTag = sim.gyroActive ? ' • BOOST' : '';
          if (Math.abs(steerVal) < 0.04) {
            vectorLabel.textContent = sim.gyroActive ? 'CENTERING • BOOST' : 'NEUTRAL • 0%';
            vectorLabel.style.color = sim.gyroActive ? '#bae6fd' : 'var(--muted)';
          } else if (steerVal < 0) {
            vectorLabel.textContent = `↺ CCW • ${steerPowerPct}%${boostTag}`;
            vectorLabel.style.color = '#7dd3fc';
          } else {
            vectorLabel.textContent = `↻ CW • ${steerPowerPct}%${boostTag}`;
            vectorLabel.style.color = '#7dd3fc';
          }
        }
        if (gyroDial && dialNeedle) {
          gyroDial.classList.toggle('is-boost', Boolean(sim.gyroActive));
          gyroDial.setAttribute('aria-valuenow', String(Math.round(steerVal * 100)));
          dialNeedle.style.transform = `rotate(${steerVal * 72}deg)`;
          dialNeedle.style.background = sim.gyroActive ? '#ffffff' : 'var(--blue-bright)';
        }

        byId('wind-fill').style.width = `${(windSpeed / maxWind) * 100}%`;
        byId('wind-value').textContent = String(windSpeed);
        byId('wind-direction').textContent = windSpeed < 2 ? '—' : sim.windDirection < 0 ? '← LEFT' : 'RIGHT →';
        byId('wind-vane').style.transform = `rotate(${windSpeed < 2 ? 0 : sim.windDirection < 0 ? -90 : 90}deg)`;

        byId('sway-value').textContent = `${swayCm} cm`;
        const panelForecastEl = byId('wind-forecast');
        if (panelForecastEl) {
          panelForecastEl.textContent = `${forecast.trend} ${fArrow} ${fSpeed} km/h`;
          panelForecastEl.classList.toggle('is-gust', forecast.trend === 'GUST');
          panelForecastEl.classList.toggle('is-warning', forecast.trend === 'REVERSING' || forecast.trend === 'SURGING');
        }

        if (sim.activeJolt) {
          byId('wind-caption').textContent = `${sim.activeJolt.label}! Stabilize platform tilt.`;
        } else if (bonusActive) {
          byId('wind-caption').textContent = `STRONG-WIND MASTERY! +110 pts/s & boosted gyro recharge.`;
        } else if (isTriple) {
          const activeP = sim.platforms[sim.activePlatformIndex];
          byId('wind-caption').textContent = `Controlling ${activeP.label} (Key ${activeP.keyHint}) • Shared Gyro • Sync ${sim.syncPct}%`;
        } else if (gustActive) {
          byId('wind-caption').textContent = `CROSSWIND GUST ${sim.gustForce < 0 ? 'LEFT' : 'RIGHT'}! Counter-steer ${sim.gustForce < 0 ? 'RIGHT →' : '← LEFT'}.`;
        } else {
          byId('wind-caption').textContent = sim.level.subtitle;
        }

        const gustAlert = byId('gust-alert');
        if (sim.state === GAME_STATES.PLAYING && isCriticalStab) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-jolt');
          gustAlert.classList.remove('is-active', 'is-gravity', 'is-warning');
          const pTag = sim.unstablePlatformId ? ` PLATFORM ${sim.unstablePlatformId}` : '';
          byId('gust-alert-text').textContent = unstableTimer > 0.4
            ? `⚠ DANGER${pTag}: STABILIZE IN ${unstableRemain.toFixed(1)}s!`
            : `⚠ CRITICAL STABILITY${pTag} (${minReqStability}%) — COUNTER-STEER!`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.upcomingStormStage && sim.upcomingStormStage.stage > 1) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-warning');
          gustAlert.classList.remove('is-active', 'is-jolt', 'is-gravity');
          byId('gust-alert-text').textContent = sim.upcomingStormStage.warning;
        } else if (sim.state === GAME_STATES.PLAYING && sim.stormBannerTimer > 0 && sim.level.summitStorm) {
          gustAlert.hidden = false;
          gustAlert.classList.add(sim.stormStage === 3 ? 'is-jolt' : 'is-gravity');
          gustAlert.classList.remove('is-active', 'is-warning');
          byId('gust-alert-text').textContent = `SUMMIT STORM • STAGE ${sim.stormStage}/3: ${sim.stormStageLabel}`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.gravityShiftBannerTimer > 0) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-gravity');
          gustAlert.classList.remove('is-active', 'is-jolt', 'is-warning');
          byId('gust-alert-text').textContent = `GRAVITY ROTATED → ${gravLabel} (${gravDeg}°)`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.upcomingGravityShift) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-warning');
          gustAlert.classList.remove('is-active', 'is-jolt', 'is-gravity');
          byId('gust-alert-text').textContent = sim.upcomingGravityShift.byAction
            ? `⚠ WARNING: NEXT ACTION SHIFTS GRAVITY → ${sim.upcomingGravityShift.label}`
            : `⚠ GRAVITY WARNING: SHIFTING TO ${sim.upcomingGravityShift.label} (${sim.upcomingGravityShift.degrees}°)`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.activeJolt) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-jolt');
          gustAlert.classList.remove('is-active', 'is-gravity', 'is-warning');
          byId('gust-alert-text').textContent = `JOLT: ${sim.activeJolt.label}`;
        } else if (sim.state === GAME_STATES.PLAYING && gustActive) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-jolt', 'is-gravity', 'is-warning');
          gustAlert.classList.add('is-active');
          const gLabel = sim.activeGustLabel ? `${sim.activeGustLabel} ` : 'CROSSWIND GUST ';
          byId('gust-alert-text').textContent = `${gLabel}${sim.gustForce < 0 ? '← LEFT' : 'RIGHT →'}`;
        } else if (sim.state === GAME_STATES.PLAYING && (isEnergyDepleted || isEnergyCritical)) {
          gustAlert.hidden = false;
          gustAlert.classList.add('is-jolt');
          gustAlert.classList.remove('is-active', 'is-gravity', 'is-warning');
          byId('gust-alert-text').textContent = isEnergyDepleted
            ? '⚡ GYRO DEPLETED — RELEASE CONTROLS TO RECHARGE'
            : `⚡ CRITICAL GYRO ENERGY (${gyroPct}%)`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.upcomingJolt) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-active', 'is-jolt', 'is-gravity', 'is-warning');
          byId('gust-alert-text').textContent = `JOLT AHEAD: ${sim.upcomingJolt.label}`;
        } else if (sim.state === GAME_STATES.PLAYING && sim.upcomingGust) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-active', 'is-jolt', 'is-gravity');
          gustAlert.classList.add('is-warning');
          const dir = sim.upcomingGust.direction < 0 ? '← LEFT' : 'RIGHT →';
          const uLabel = sim.upcomingGust.label || 'STRONG GUST';
          byId('gust-alert-text').textContent = `⚠ GUST WARNING: ${uLabel} (${dir})`;
        } else if (sim.state === GAME_STATES.PLAYING && isEnergyLow) {
          gustAlert.hidden = false;
          gustAlert.classList.remove('is-active', 'is-jolt', 'is-gravity');
          gustAlert.classList.add('is-warning');
          byId('gust-alert-text').textContent = `⚡ LOW GYRO ENERGY (${gyroPct}%) — CONSERVE BOOST`;
        } else {
          gustAlert.hidden = true;
        }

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
        status.querySelector('i').style.background = stability < 40 && active ? 'var(--amber)' : '';

        const statusLabel = {
          [GAME_STATES.HOME]: 'STANDBY',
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
