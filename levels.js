/**
 * Mountain aerial tramway route & reusable platform sprite definitions for GyroCable.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

  /**
   * Reusable platform sprite & physical handling presets.
   * Each level references one of these presets (and may override fields).
   */
  const PLATFORM_PRESETS = {
    'ridge-runner': {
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
    },
    'timber-cruiser': {
      id: 'timber-cruiser',
      modelName: 'MK II TIMBER CRUISER',
      width: 58,
      height: 35,
      armLength: 48,
      mass: 1.04,
      gyroAuthority: 1.02,
      hullColor: '#1b2d45',
      roofColor: '#d8e3f0',
      trimColor: '#7dd3fc',
      glassColor: '#60a5fa',
      deckColor: '#0d1522',
      finColor: '#58b4e8'
    },
    'glacier-pod': {
      id: 'glacier-pod',
      modelName: 'MK III GLACIER POD',
      width: 60,
      height: 36,
      armLength: 52,
      mass: 1.08,
      gyroAuthority: 1.05,
      hullColor: '#152a3b',
      roofColor: '#e2eef8',
      trimColor: '#67e8f9',
      glassColor: '#22d3ee',
      deckColor: '#0b1420',
      finColor: '#06b6d4'
    },
    'crest-hauler': {
      id: 'crest-hauler',
      modelName: 'MK IV CREST HAULER',
      width: 64,
      height: 37,
      armLength: 50,
      mass: 1.12,
      gyroAuthority: 1.08,
      hullColor: '#222b38',
      roofColor: '#cbd5e1',
      trimColor: '#fbbf24',
      glassColor: '#38bdf8',
      deckColor: '#0f1622',
      finColor: '#f59e0b'
    },
    'tempest-gyro': {
      id: 'tempest-gyro',
      modelName: 'MK V TEMPEST GYRO',
      width: 66,
      height: 38,
      armLength: 52,
      mass: 1.15,
      gyroAuthority: 1.12,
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
      id: 'first-ridge',
      name: 'The First Ridge',
      elevation: '1,840 M',
      difficulty: 'EASY',
      duration: 32,
      wind: 0.24,
      turbulence: 0.1,
      towers: [0.28, 0.72],
      sag: 0.032,
      platform: PLATFORM_PRESETS['ridge-runner'],
      gusts: [
        { at: 0.34, width: 0.05, strength: 0.52 },
        { at: 0.74, width: 0.05, strength: -0.56 }
      ],
      jolts: [
        { at: 0.52, impulse: 0.34, label: 'ICE SHEDDING JOLT' }
      ],
      subtitle: 'Gentle dawn ascent. Balance crosswinds and mild cable jolts.',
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
      id: 'pine-pass',
      name: 'Pine Pass',
      elevation: '2,410 M',
      difficulty: 'MODERATE',
      duration: 38,
      wind: 0.42,
      turbulence: 0.14,
      towers: [0.24, 0.56, 0.82],
      sag: 0.036,
      platform: PLATFORM_PRESETS['timber-cruiser'],
      gusts: [
        { at: 0.21, width: 0.048, strength: -0.74 },
        { at: 0.5, width: 0.05, strength: 0.84 },
        { at: 0.79, width: 0.048, strength: -0.8 }
      ],
      jolts: [
        { at: 0.38, impulse: -0.46, label: 'CABLE SPLICE JOLT' },
        { at: 0.68, impulse: 0.48, label: 'RIDGE WAKE SHOCK' }
      ],
      subtitle: 'Timberline crosswinds and splice jolts test sheave control.',
      weather: 'CROSSWINDS • 2,410 M',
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
      id: 'glacier-gorge',
      name: 'Glacier Gorge',
      elevation: '2,890 M',
      difficulty: 'CHALLENGING',
      duration: 42,
      wind: 0.54,
      turbulence: 0.17,
      towers: [0.19, 0.78],
      sag: 0.045,
      platform: PLATFORM_PRESETS['glacier-pod'],
      gusts: [
        { at: 0.18, width: 0.045, strength: 0.85 },
        { at: 0.41, width: 0.05, strength: -0.92 },
        { at: 0.61, width: 0.05, strength: 0.96 },
        { at: 0.84, width: 0.045, strength: -0.88 }
      ],
      jolts: [
        { at: 0.31, impulse: 0.54, label: 'GLACIAL ICE IMPACT' },
        { at: 0.52, impulse: -0.58, label: 'SPAN HARMONIC SNAP' },
        { at: 0.71, impulse: 0.52, label: 'UPDRAFT SHEAR JOLT' }
      ],
      subtitle: 'Deep long-span cable sway over icy gorge updrafts.',
      weather: 'UPDRAFTS • 2,890 M',
      color: '#67e8f9',
      palette: {
        skyTop: '#0b1624',
        skyMid: '#1a3b57',
        skyHorizon: '#5683a3',
        celestial: 'rgba(224, 247, 255, 0.9)',
        celestialGlow: 'rgba(103, 232, 249, 0.28)',
        mountainFar: '#456a85',
        mountainMid: '#294861',
        mountainNear: '#172d40',
        slope: '#101f2d',
        pineDark: '#0d1b26',
        pineLight: '#132636',
        snowCap: 'rgba(232, 248, 255, 0.48)'
      }
    },
    {
      id: 'eagles-crest',
      name: "Eagle's Crest",
      elevation: '3,260 M',
      difficulty: 'HARD',
      duration: 45,
      wind: 0.66,
      turbulence: 0.2,
      towers: [0.22, 0.52, 0.81],
      sag: 0.038,
      platform: PLATFORM_PRESETS['crest-hauler'],
      gusts: [
        { at: 0.16, width: 0.045, strength: 0.94 },
        { at: 0.36, width: 0.045, strength: -1.04 },
        { at: 0.58, width: 0.048, strength: 1.02 },
        { at: 0.76, width: 0.045, strength: -1.08 },
        { at: 0.9, width: 0.042, strength: 0.86 }
      ],
      jolts: [
        { at: 0.27, impulse: -0.62, label: 'ROCKFALL VIBRATION' },
        { at: 0.46, impulse: 0.64, label: 'SHEAVE SHOCKWAVE' },
        { at: 0.67, impulse: -0.66, label: 'CABLE WHIP JOLT' }
      ],
      subtitle: 'Sharp ridge shear and heavy cable shocks. Spin up Gyro on impact.',
      weather: 'GUSTY • 3,260 M',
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
      id: 'tempest-summit',
      name: 'Tempest Summit',
      elevation: '4,120 M',
      difficulty: 'EXTREME',
      duration: 48,
      wind: 0.78,
      turbulence: 0.24,
      towers: [0.2, 0.48, 0.76],
      sag: 0.042,
      platform: PLATFORM_PRESETS['tempest-gyro'],
      gusts: [
        { at: 0.14, width: 0.045, strength: -1.05 },
        { at: 0.29, width: 0.045, strength: 1.12 },
        { at: 0.47, width: 0.048, strength: -1.16 },
        { at: 0.65, width: 0.048, strength: 1.15 },
        { at: 0.81, width: 0.045, strength: -1.18 },
        { at: 0.92, width: 0.04, strength: 0.95 }
      ],
      jolts: [
        { at: 0.23, impulse: 0.68, label: 'SQUALL IMPACT JOLT' },
        { at: 0.39, impulse: -0.72, label: 'ICE SLAB SHOCK' },
        { at: 0.56, impulse: 0.74, label: 'CABLE RESONANCE SNAP' },
        { at: 0.73, impulse: -0.7, label: 'SUMMIT SHEAR JOLT' }
      ],
      subtitle: 'Extreme alpine squall. Master cable-sheave gyro timing to survive.',
      weather: 'SQUALL • 4,120 M',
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
