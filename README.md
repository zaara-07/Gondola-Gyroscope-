# GYROCABLE — Mountain Stabilization Challenge

A 2D side-view HTML5 Canvas physics game where you pilot high-altitude aerial tramways across swaying mountain spans using a cable-sheave gyroscope.

## How to Run

No build step, bundler, or backend server is required.

### Option 1: Open Directly in a Browser
1. Navigate to the project folder.
2. Double-click `index.html` (or open `index.html` in Chrome, Edge, Firefox, Safari, or Android Chrome).

### Option 2: Run via a Local Static Server (Optional)
Using any static HTTP server from the project root:

```bash
# Node.js
npx serve .

# Python 3
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

---

## Controls

| Action | Keyboard | Mouse | Mobile / Touch |
| :--- | :--- | :--- | :--- |
| Rotate Gyroscope CCW / CW | `←` / `→` or `A` / `D` | Drag left/right on Canvas or Gyro Dial | `↺` / `↻` Touch buttons or Canvas drag |
| High-RPM Stabilization Boost | `Space` | Right-click drag or `Shift` + Drag | `BOOST` Touch button |
| Switch Platform (Levels 4 & 5) | `1` (A), `2` (B), `3` (C) | Click Platform A / B / C HUD cards | Tap Platform A / B / C cards |
| Pause / Resume | `P` or `Esc` | **Pause** button | **Pause** button |
| Restart Route | `R` | **Restart** button | **Restart** button |
| Mute / Unmute Audio | `M` | `♫` Topbar / Sound Settings | `♫` Topbar / Home Sound pill |
| Toggle Fullscreen | `F` | `⛶` Topbar Fullscreen button | `⛶` Topbar Fullscreen button |

---

## Five Playable Levels

Level 1 starts unlocked; completing a route unlocks the next level cleanly and saves your best score, star rating, and achievements in `localStorage`.

1. **Level 1 — Beginner Balance** (`1,840 M`)
   - *Skill*: Tutorial & basic gyroscope stabilization.
   - Mild crosswinds, light cable sway, and generous energy recovery.
2. **Level 2 — Gravity Rotation** (`2,410 M`)
   - *Skill*: Gravity direction changes & multiple tramway nodes.
   - Scheduled 90° clockwise gravity shifts across 5 support nodes with rapid repositioning and pre-shift warnings.
3. **Level 3 — Windy Mountain Pass** (`2,890 M`)
   - *Skill*: Wind prediction & crosswind resistance.
   - Progressive randomized crosswind patterns, 1.8s wind forecast indicator (`NEXT`), short pre-gust warnings, wind-coupled cable sway, and strong-wind stability bonus rewards.
4. **Level 4 — Triple Cable Junction** (`3,260 M`)
   - *Skill*: Multi-platform switching (`1` / `2` / `3`), synchronization & limited gyroscope energy.
   - Stabilize interconnected Platforms **A**, **B**, and **C** simultaneously across distinct swaying cables while managing shared gyro energy and heeding low-energy warnings.
5. **Level 5 — Summit Storm** (`4,480 M`)
   - *Skill*: Final 3-stage environmental exam combining all mechanics under a `64s` route timer:
     - **Stage 1**: Strong crosswinds & moderate jolts (Platform A active; B/C clamped).
     - **Stage 2**: 90° clockwise gravity shifts every 5 stabilization actions + Platforms B & C release.
     - **Stage 3**: Combined storm wind gusts, heavy complex cable sway, and strict limited gyroscope energy.

---

## Scoring, Stars, Failures & Achievements

- **Score Calculation (5 Factors)**:
  - **Average Platform Stability** across the route
  - **Completion Time** bonus relative to route target
  - **Energy Efficiency** (average + remaining gyroscope charge)
  - **Successful Stabilization** (gusts, jolts, strong-wind mastery & junction sync)
  - **Remaining Platform Safety** margin at summit docking
- **Star Rating**: 1 to 3 stars based on safe completion & average stability (`>= 62%` for 2★, `>= 82%` for 3★).
- **Failure Conditions**: Exceeding maximum safe tilt (`~45.8°`), holding critical stability (`<= 10%`), remaining unstable (`< 38%`) past `4.5s`, timer expiration, or failing required docking/synchronization/gravity-shift objectives.
- **Achievements**:
  - **Perfect Balance**: Finish a route with `>= 90%` average stability.
  - **Wind Master**: Master high crosswinds (Level 3 or 5) with `>= 75%` average stability.
  - **Gravity Expert**: Complete `2+` gravity shifts with `>= 75%` average stability.
  - **Triple Stabilizer**: Dock all 3 platforms `>= 55%` stability and `>= 60%` sync.
  - **Summit Champion**: Complete the 3-stage Summit Storm challenge.

---

## Project Architecture

```text
├── index.html   # Entry point, HUD, Pilot Console, Main Menu & Modals
├── style.css    # Dark-slate & glacier-blue theme + Desktop/Laptop/Mobile responsive rules
├── levels.js    # Platform presets & 5 progressive level configurations
├── physics.js   # Fixed-substep (120Hz) rotational dynamics, wind, gravity, energy, scoring & achievements
├── controls.js  # Unified Keyboard, Mouse drag, Gyro Dial, Fullscreen & Multi-touch controls
├── ui.js        # Real-time HUD, Level Selection, Settings, Results/Failure screens & localStorage state
├── game.js      # Main loop, Canvas parallax renderer & procedural Web Audio synthesizer
└── assets/      # Original SVG icons (logo, gyro mark, summit star, wind vane)
```
