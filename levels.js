/**
 * Mountain aerial tramway route definitions for GyroCable.
 * Each route configures crosswinds, gust zones, external jolts, pylons, and palette.
 */
(function (global) {
  const GyroCable = (global.GyroCable = global.GyroCable || {});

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
      gusts: [
        { at: 0.34, width: 0.05, strength: 0.52 },
        { at: 0.74, width: 0.05, strength: -0.56 }
      ],
      jolts: [
        { at: 0.52, impulse: 0.34, label: 'ICE SHEDDING JOLT' }
      ],
      subtitle: 'Gentle dawn ascent. Balance crosswinds and mild cable jolts.',
      weather: 'CALM AIR • 1,840 M',
      color: '#83e1c0',
      palette: {
        skyTop: '#13313d',
        skyMid: '#376168',
        skyHorizon: '#8ca599',
        celestial: 'rgba(255, 232, 188, 0.85)',
        celestialGlow: 'rgba(255, 222, 169, 0.32)',
        mountainFar: '#638489',
        mountainMid: '#40666c',
        mountainNear: '#274c54',
        slope: '#1d3c41',
        pineDark: '#16383a',
        pineLight: '#1c4646',
        snowCap: 'rgba(229, 241, 234, 0.28)'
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
      color: '#9dc8df',
      palette: {
        skyTop: '#152d40',
        skyMid: '#355c72',
        skyHorizon: '#84a5b0',
        celestial: 'rgba(227, 244, 255, 0.85)',
        celestialGlow: 'rgba(176, 220, 245, 0.28)',
        mountainFar: '#5d7c90',
        mountainMid: '#3b5c70',
        mountainNear: '#254354',
        slope: '#193542',
        pineDark: '#13313a',
        pineLight: '#193f48',
        snowCap: 'rgba(226, 242, 252, 0.35)'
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
      color: '#9be7d8',
      palette: {
        skyTop: '#0f2838',
        skyMid: '#265368',
        skyHorizon: '#789fa8',
        celestial: 'rgba(235, 250, 255, 0.9)',
        celestialGlow: 'rgba(155, 231, 216, 0.28)',
        mountainFar: '#5a7e8c',
        mountainMid: '#355a6a',
        mountainNear: '#20404e',
        slope: '#16313d',
        pineDark: '#112c34',
        pineLight: '#163941',
        snowCap: 'rgba(232, 248, 255, 0.45)'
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
      color: '#ffbf78',
      palette: {
        skyTop: '#1f233a',
        skyMid: '#564b61',
        skyHorizon: '#b98773',
        celestial: 'rgba(255, 206, 148, 0.9)',
        celestialGlow: 'rgba(255, 168, 108, 0.34)',
        mountainFar: '#706578',
        mountainMid: '#4b475a',
        mountainNear: '#2d3544',
        slope: '#202b36',
        pineDark: '#17282e',
        pineLight: '#1f3439',
        snowCap: 'rgba(255, 224, 200, 0.3)'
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
      color: '#ff8b79',
      palette: {
        skyTop: '#0b1626',
        skyMid: '#1f374d',
        skyHorizon: '#566d7e',
        celestial: 'rgba(218, 232, 255, 0.78)',
        celestialGlow: 'rgba(138, 178, 224, 0.22)',
        mountainFar: '#465d71',
        mountainMid: '#2b4052',
        mountainNear: '#192b3a',
        slope: '#12212d',
        pineDark: '#0e1d26',
        pineLight: '#142731',
        snowCap: 'rgba(212, 230, 248, 0.42)'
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

  GyroCable.Levels = { LEVELS, getLevel, getNextLevel };
})(window);
