/**
 * Mountain aerial tramway route & reusable platform sprite definitions for GyroCable.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  /**
   * Reusable platform sprite & physical handling presets.
   */
  const PLATFORM_PRESETS = {
    'ridge-runner': {
      id: 'ridge-runner',
      modelName: 'MK I BALANCE SHUTTLE',
      width: 54,
      height: 34,
      armLength: 46,
      mass: 1.0,
      gyroAuthority: 1.0,
      windExposure: 0.90,
      hullColor: '#1e3247',
      roofColor: '#cbd5e1',
      trimColor: '#93d5ff',
      glassColor: '#38bdf8',
      deckColor: '#0f172a',
      finColor: '#3b82f6'
    },
    'timber-cruiser': {
      id: 'timber-cruiser',
      modelName: 'MK II GRAVITY CARRIER',
      width: 58,
      height: 35,
      armLength: 48,
      mass: 1.04,
      gyroAuthority: 1.02,
      windExposure: 0.98,
      hullColor: '#1b2d45',
      roofColor: '#d8e3f0',
      trimColor: '#7dd3fc',
      glassColor: '#60a5fa',
      deckColor: '#0d1522',
      finColor: '#58b4e8'
    },
    'glacier-pod': {
      id: 'glacier-pod',
      modelName: 'MK III WIND POD',
      width: 60,
      height: 36,
      armLength: 52,
      mass: 1.06,
      gyroAuthority: 1.04,
      windExposure: 1.14,
      hullColor: '#152a3b',
      roofColor: '#e2eef8',
      trimColor: '#67e8f9',
      glassColor: '#22d3ee',
      deckColor: '#0b1420',
      finColor: '#06b6d4'
    },
    'crest-hauler': {
      id: 'crest-hauler',
      modelName: 'MK IV SYNC HAULER',
      width: 64,
      height: 37,
      armLength: 50,
      mass: 1.12,
      gyroAuthority: 1.08,
      windExposure: 1.18,
      hullColor: '#222b38',
      roofColor: '#cbd5e1',
      trimColor: '#fbbf24',
      glassColor: '#38bdf8',
      deckColor: '#0f1622',
      finColor: '#f59e0b'
    },
    'tempest-gyro': {
      id: 'tempest-gyro',
      modelName: 'MK V SUMMIT GYRO',
      width: 66,
      height: 38,
      armLength: 52,
      mass: 1.15,
      gyroAuthority: 0.82,
      windExposure: 1.22,
      hullColor: '#161f2e',
      roofColor: '#d1dce8',
      trimColor: '#7dd3fc',
      glassColor: '#38bdf8',
      deckColor: '#090f18',
      finColor: '#f87171'
    }
  };

  const LEVELS = [
    {
      id: 'beginner-balance',
      number: 1,
      name: 'Beginner Balance',
      elevation: '1,840 M',
      difficulty: 'LEVEL 1 • EASY',
      duration: 30,
      wind: 0.22,
      turbulence: 0.09,
      towers: [0.28, 0.72],
      sag: 0.032,
      platform: PLATFORM_PRESETS['ridge-runner'],
      gusts: [
        { at: 0.34, width: 0.05, strength: 0.48 },
        { at: 0.74, width: 0.05, strength: -0.52 }
      ],
      jolts: [
        { at: 0.52, impulse: 0.30, label: 'ICE SHEDDING JOLT' }
      ],
      subtitle: 'Learn cable-sheave gyro steering on a calm alpine climb.',
      weather: 'CALM AIR • 1,840 M',
      color: '#7dd3fc',
      palette: {
        skyTop: '#0d1929',
        skyMid: '#1f3b5c',
        skyHorizon: '#6389ad',
        celestial: 'rgba(226, 240, 255, 0.88)',
        celestialGlow: 'rgba(125, 211, 252, 0.30)',
        mountainFar: '#466482',
        mountainMid: '#2b435c',
        mountainNear: '#1a2b3d',
        slope: '#121e2b',
        pineDark: '#10202e',
        pineLight: '#172d40',
        snowCap: 'rgba(224, 242, 254, 0.38)'
      }
    },
    {
      id: 'gravity-rotation',
      number: 2,
      name: 'Gravity Rotation',
      elevation: '2,410 M',
      difficulty: 'LEVEL 2 • MODERATE',
      duration: 38,
      wind: 0.46,
      windVariable: true,
      turbulence: 0.15,
      towers: [0.18, 0.36, 0.56, 0.74, 0.89],
      sag: 0.036,
      swaySpeedScale: 1.55,
      swayAmpScale: 1.35,
      multiPlatform: true,
      rapidReposition: true,
      gravitySchedule: [
        { at: 0.27, step: 1 },
        { at: 0.54, step: 3 },
        { at: 0.79, step: 0 }
      ],
      platform: PLATFORM_PRESETS['timber-cruiser'],
      gusts: [
        { at: 0.21, width: 0.048, strength: -0.72 },
        { at: 0.45, width: 0.05, strength: 0.82 },
        { at: 0.69, width: 0.05, strength: -0.84 },
        { at: 0.86, width: 0.045, strength: 0.72 }
      ],
      jolts: [
        { at: 0.15, impulse: 0.38, label: 'NODE ENTRY JOLT' },
        { at: 0.33, impulse: -0.46, label: 'PENDULUM SWING JOLT' },
        { at: 0.48, impulse: 0.48, label: 'REPOSITIONING SHOCK' },
        { at: 0.65, impulse: -0.50, label: 'SHEAVE TORQUE JOLT' },
        { at: 0.84, impulse: 0.42, label: 'APPROACH CABLE SNAP' }
      ],
      subtitle: 'Multiple nodes, rapid cable sway, and scheduled gravity shifts.',
      weather: 'VARIABLE SHEAR • 2,410 M',
      color: '#93c5fd',
      palette: {
        skyTop: '#0e1726',
        skyMid: '#213854',
        skyHorizon: '#5b7c9e',
        celestial: 'rgba(219, 234, 254, 0.86)',
        celestialGlow: 'rgba(147, 197, 253, 0.26)',
        mountainFar: '#49637d',
        mountainMid: '#2d4257',
        mountainNear: '#1b2b3b',
        slope: '#131f2c',
        pineDark: '#0f1d29',
        pineLight: '#15293a',
        snowCap: 'rgba(219, 234, 254, 0.36)'
      }
    },
    {
      id: 'windy-mountain-pass',
      number: 3,
      name: 'Windy Mountain Pass',
      theme: 'Windy Mountain Pass',
      elevation: '2,890 M',
      difficulty: 'LEVEL 3 • CHALLENGING',
      duration: 42,
      wind: 0.62,
      windVariable: true,
      windProgressive: true,
      windRandomized: true,
      unpredictableWind: true,
      windCoupledSway: true,
      gustLookahead: 0.068,
      turbulence: 0.20,
      towers: [0.20, 0.52, 0.81],
      sag: 0.044,
      multiPlatform: true,
      platform: PLATFORM_PRESETS['glacier-pod'],
      gusts: [
        { at: 0.17, width: 0.044, strength: 0.68, label: 'WEST PASS GALE' },
        { at: 0.36, width: 0.046, strength: -0.78, label: 'EAST RIDGE SQUALL' },
        { at: 0.56, width: 0.048, strength: 0.88, label: 'CANYON CROSS-GUST' },
        { at: 0.74, width: 0.046, strength: -0.96, label: 'NORTH SHEAR BLAST' },
        { at: 0.89, width: 0.044, strength: 1.00, label: 'SUMMIT PASS GUST' }
      ],
      jolts: [
        { at: 0.29, impulse: 0.42, label: 'PASS TURBULENCE SNAP' },
        { at: 0.67, impulse: -0.45, label: 'GALE CABLE JOLT' }
      ],
      subtitle: 'Progressive mountain pass winds. Predict shifts & earn strong-wind bonus.',
      weather: 'PROGRESSIVE GALES • 2,890 M',
      color: '#67e8f9',
      palette: {
        skyTop: '#0a1626',
        skyMid: '#1d415e',
        skyHorizon: '#6392b3',
        celestial: 'rgba(224, 247, 255, 0.9)',
        celestialGlow: 'rgba(103, 232, 249, 0.32)',
        mountainFar: '#466c8a',
        mountainMid: '#2a4a66',
        mountainNear: '#172e42',
        slope: '#10202e',
        pineDark: '#0c1b26',
        pineLight: '#132738',
        snowCap: 'rgba(232, 248, 255, 0.50)'
      }
    },
    {
      id: 'multi-platform-sync',
      number: 4,
      name: 'Triple Cable Junction',
      theme: 'Triple Cable Junction',
      elevation: '3,260 M',
      difficulty: 'LEVEL 4 • HARD',
      duration: 46,
      wind: 0.56,
      windVariable: true,
      turbulence: 0.16,
      towers: [0.22, 0.52, 0.81],
      sag: 0.036,
      triplePlatform: true,
      multiPlatform: true,
      syncToleranceDeg: 32,
      gyroSteerDrainRate: 0.12,
      gyroDrainRate: 0.32,
      gyroRechargeRate: 0.18,
      platform: PLATFORM_PRESETS['crest-hauler'],
      platformsConfig: [
        {
          id: 'A',
          label: 'Platform A',
          keyHint: '1',
          presetId: 'crest-hauler',
          cableOffsetY: -0.115,
          towers: [0.20, 0.50, 0.80],
          sag: 0.032,
          swayFreq: 1.0,
          swayAmp: 0.95,
          progressOffset: 0.02,
          jolts: [
            { at: 0.22, impulse: -0.44, label: 'A: UPPER SHEAVE JOLT' },
            { at: 0.54, impulse: 0.48, label: 'A: JUNCTION RESONANCE' },
            { at: 0.81, impulse: -0.46, label: 'A: NORTH WIND SNAP' }
          ]
        },
        {
          id: 'B',
          label: 'Platform B',
          keyHint: '2',
          presetId: 'glacier-pod',
          cableOffsetY: -0.045,
          towers: [0.27, 0.56, 0.84],
          sag: 0.041,
          swayFreq: 1.38,
          swayAmp: 1.25,
          progressOffset: 0.06,
          jolts: [
            { at: 0.31, impulse: 0.46, label: 'B: CENTER SPAN KICK' },
            { at: 0.62, impulse: -0.50, label: 'B: CROSS-LINE SHOCK' },
            { at: 0.87, impulse: 0.44, label: 'B: TERMINAL JOLT' }
          ]
        },
        {
          id: 'C',
          label: 'Platform C',
          keyHint: '3',
          presetId: 'timber-cruiser',
          cableOffsetY: 0.025,
          towers: [0.15, 0.44, 0.74],
          sag: 0.048,
          swayFreq: 0.82,
          swayAmp: 1.45,
          progressOffset: -0.03,
          jolts: [
            { at: 0.17, impulse: 0.42, label: 'C: LOWER CABLE SNAP' },
            { at: 0.45, impulse: -0.49, label: 'C: VALLEY UPDRAFT JOLT' },
            { at: 0.72, impulse: 0.47, label: 'C: JUNCTION COUNTER-JOLT' }
          ]
        }
      ],
      gusts: [
        { at: 0.19, width: 0.045, strength: 0.68, label: 'JUNCTION CROSSWIND' },
        { at: 0.40, width: 0.045, strength: -0.74, label: 'MID-SPAN SHEAR' },
        { at: 0.63, width: 0.048, strength: 0.78, label: 'TRIPLE SPAN GALE' },
        { at: 0.83, width: 0.045, strength: -0.76, label: 'SUMMIT APPROACH GUST' }
      ],
      jolts: [
        { at: 0.22, impulse: -0.44, label: 'A: UPPER SHEAVE JOLT' },
        { at: 0.45, impulse: -0.49, label: 'C: VALLEY UPDRAFT JOLT' },
        { at: 0.62, impulse: -0.50, label: 'B: CROSS-LINE SHOCK' }
      ],
      subtitle: 'Switch between Platforms A (1), B (2), and C (3) to keep all three synchronized.',
      weather: 'TRIPLE CABLE JUNCTION • 3,260 M',
      color: '#fbbf24',
      palette: {
        skyTop: '#111827',
        skyMid: '#2a3b54',
        skyHorizon: '#64748b',
        celestial: 'rgba(254, 226, 179, 0.88)',
        celestialGlow: 'rgba(251, 191, 36, 0.24)',
        mountainFar: '#4b5b70',
        mountainMid: '#313d4f',
        mountainNear: '#1e2836',
        slope: '#141c27',
        pineDark: '#101822',
        pineLight: '#172230',
        snowCap: 'rgba(226, 232, 240, 0.34)'
      }
    },
    {
      id: 'ultimate-mountain',
      number: 5,
      name: 'Summit Storm',
      theme: 'Extreme Mountain Summit',
      elevation: '4,480 M',
      difficulty: 'FINAL • SUMMIT STORM',
      duration: 46,
      timeLimit: 62,
      finalExam: true,
      summitStorm: true,
      stormStages: [
        {
          stage: 1,
          start: 0.00,
          end: 0.34,
          warnAt: 0.00,
          label: 'CROSSWINDS & JOLTS',
          warning: '⚠ STAGE 1: STRONG CROSSWINDS & MODERATE JOLTS'
        },
        {
          stage: 2,
          start: 0.34,
          end: 0.68,
          warnAt: 0.27,
          label: 'GRAVITY & MULTI-PLATFORM',
          warning: '⚠ STAGE 2 INCOMING: GRAVITY SHIFTS & PLATFORMS B/C ACTIVE!'
        },
        {
          stage: 3,
          start: 0.68,
          end: 1.00,
          warnAt: 0.61,
          label: 'GUSTS, SWAY & LIMITED GYRO',
          warning: '⚠ STAGE 3 INCOMING: COMBINED GUSTS, HEAVY SWAY & LOW GYRO!'
        }
      ],
      wind: 0.64,
      windVariable: true,
      windProgressive: true,
      windRandomized: true,
      unpredictableWind: true,
      windCoupledSway: true,
      complexSway: true,
      gustLookahead: 0.068,
      turbulence: 0.21,
      towers: [0.18, 0.38, 0.58, 0.78, 0.90],
      sag: 0.036,
      swaySpeedScale: 1.32,
      swayAmpScale: 1.28,
      triplePlatform: true,
      multiPlatform: true,
      rapidReposition: true,
      syncToleranceDeg: 34,
      gravityShiftActions: 5,
      minGravityShifts: 2,
      gyroSteerDrainRate: 0.11,
      gyroDrainRate: 0.34,
      gyroRechargeRate: 0.17,
      platform: PLATFORM_PRESETS['tempest-gyro'],
      platformsConfig: [
        {
          id: 'A',
          label: 'Platform A',
          keyHint: '1',
          presetId: 'tempest-gyro',
          cableOffsetY: -0.115,
          towers: [0.16, 0.36, 0.56, 0.76, 0.89],
          sag: 0.033,
          swayFreq: 1.25,
          swayAmp: 1.05,
          progressOffset: 0.01,
          jolts: [
            { at: 0.14, impulse: 0.38, label: 'A: RIDGE ENTRY JOLT' },
            { at: 0.25, impulse: -0.42, label: 'A: MODERATE CROSS-JOLT' },
            { at: 0.52, impulse: -0.48, label: 'A: SHEAVE TORQUE SNAP' },
            { at: 0.80, impulse: 0.46, label: 'A: SUMMIT SQUALL IMPACT' }
          ]
        },
        {
          id: 'B',
          label: 'Platform B',
          keyHint: '2',
          presetId: 'crest-hauler',
          cableOffsetY: -0.045,
          towers: [0.22, 0.44, 0.66, 0.85],
          sag: 0.041,
          swayFreq: 1.62,
          swayAmp: 1.32,
          progressOffset: 0.06,
          jolts: [
            { at: 0.43, impulse: -0.46, label: 'B: GRAVITY RELEASE JOLT' },
            { at: 0.61, impulse: 0.48, label: 'B: HARMONIC CABLE JOLT' },
            { at: 0.86, impulse: -0.45, label: 'B: STORM GATE KICK' }
          ]
        },
        {
          id: 'C',
          label: 'Platform C',
          keyHint: '3',
          presetId: 'glacier-pod',
          cableOffsetY: 0.025,
          towers: [0.14, 0.34, 0.54, 0.72, 0.88],
          sag: 0.047,
          swayFreq: 0.94,
          swayAmp: 1.44,
          progressOffset: -0.04,
          jolts: [
            { at: 0.40, impulse: 0.42, label: 'C: JUNCTION UNCLAMP JOLT' },
            { at: 0.59, impulse: -0.47, label: 'C: UPDRAFT SHEAR SNAP' },
            { at: 0.74, impulse: 0.49, label: 'C: STORM SPAN RESONANCE' }
          ]
        }
      ],
      gusts: [
        { at: 0.19, width: 0.044, strength: -0.68, label: 'STAGE 1 CROSS-GALE' },
        { at: 0.48, width: 0.046, strength: 0.80, label: 'STAGE 2 GRAVITY SQUALL' },
        { at: 0.74, width: 0.048, strength: -0.92, label: 'SUMMIT STORM BLAST' },
        { at: 0.89, width: 0.046, strength: 0.96, label: 'APEX STORM VORTEX' }
      ],
      jolts: [
        { at: 0.14, impulse: 0.38, label: 'A: RIDGE ENTRY JOLT' },
        { at: 0.43, impulse: -0.46, label: 'B: GRAVITY RELEASE JOLT' },
        { at: 0.74, impulse: 0.49, label: 'C: STORM SPAN RESONANCE' }
      ],
      subtitle: '3-stage Summit Storm: crosswinds/jolts, gravity + 3 platforms, gusts/sway/energy.',
      weather: 'SUMMIT STORM • 4,480 M',
      color: '#f87171',
      palette: {
        skyTop: '#09111c',
        skyMid: '#182c42',
        skyHorizon: '#3c546e',
        celestial: 'rgba(203, 224, 247, 0.76)',
        celestialGlow: 'rgba(96, 165, 250, 0.20)',
        mountainFar: '#394c61',
        mountainMid: '#243242',
        mountainNear: '#15202d',
        slope: '#0e1620',
        pineDark: '#0b121b',
        pineLight: '#111c29',
        snowCap: 'rgba(203, 224, 247, 0.4)'
      }
    }
  ];

  function getLevel(id) {
    return LEVELS.find((level) => level.id === id) || LEVELS[0];
  }

  function getNextLevel(id) {
    const index = LEVELS.findIndex((level) => level.id === id);
    if (index === -1 || index + 1 >= LEVELS.length) return null;
    return LEVELS[index + 1];
  }

  function getPlatformPreset(idOrLevel) {
    if (typeof idOrLevel === 'string') {
      return PLATFORM_PRESETS[idOrLevel] || PLATFORM_PRESETS['ridge-runner'];
    }
    return (idOrLevel && idOrLevel.platform) || PLATFORM_PRESETS['ridge-runner'];
  }

  GyroCable.Levels = { LEVELS, PLATFORM_PRESETS, getLevel, getNextLevel, getPlatformPreset };
})(window);
