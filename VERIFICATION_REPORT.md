# Verification Report — NIRVĀHA

## 1. Root Cause & Fix Summary (Emergency Corridor Deadlock)

Independent verification identified a deadlock where an emergency vehicle traversing `I3_to_I4` (or `I2_to_I4` / `EXT_W_to_I1`) behind an incompatible-turn leader became stationary until test completion:

1. **Preemption Deadlock Against Blocking Leaders (`nirvaha/emergency.py`):** When an emergency vehicle (`STRAIGHT`) sat behind an incompatible leader (`LEFT`/`cross_turn`, or vice-versa) on the same lane, preemption locked the intersection into the emergency vehicle's target phase, keeping the blocking leader on `RED` indefinitely. Added `_effective_phase_with_lane_clear` so the front-most incompatible leader is discharged first through standard yellow + all-red box-clear safety transitions before switching to the emergency vehicle's target phase.
2. **Intersection Exit Lane Placement (`nirvaha/simulation.py`):** Added `_choose_target_lane` so straight-through vehicles exiting an intersection onto 2-lane links avoid shared median left-turn lanes occupied by cross-turn vehicles.
3. **Cyclist & Emergency Spawn Lane Discipline (`nirvaha/simulation.py`):** Prevented cross-turning cyclists from spawning in curb lane `0` and prevented straight emergency spawns from jumping into cross-turn-occupied lanes.
4. **Cooperative Lane Changes & Monotonic Stop-Line Clamping (`nirvaha/simulation.py`):** Added `_apply_cooperative_lane_changes` (collision-checked against live vehicle positions) and fixed a rare LHT stop-line regression where vehicles past `stop_line_pos` slid backward into followers on signal change.

## 2. Automated Verification Matrix

| Check | Command / Tool | Outcome | Scope & Notes |
| :--- | :--- | :---: | :--- |
| Python Unit & Integration Suite | `python3 -m unittest discover -s tests -v` | **PASS (13/13)** | Includes regression tests for `AMBULANCE`, `FIRE_ENGINE`, `POLICE`, `I3_to_I4`, congestion, blocking leaders, and all safety invariants (`8.37s`). |
| Multi-Seed Emergency Stress Sweep | Inline Python stress run (308 runs) | **PASS (308/308)** | 272 RHT runs (`seed=1..40`, all 3 classes, adaptive/V2I, forced `I3_to_I4`, congested scenarios) + 36 LHT & 1-lane runs (`0` overlaps, `0` deadlocks). |
| TypeScript Static Typecheck | `npm run lint` (`tsc --noEmit`) | **PASS (0 errors)** | Verified strict typing across all Three.js, React, and Express modules. |
| Production Frontend Bundle | `npm run build` (`vite build`) | **PASS** | Compiled full React 19 + Three.js production bundle cleanly. |
| Live Browser & WebGL Inspection | Headless Chromium (`SwiftShader` WebGL) | **PASS (0 errors)** | Verified `919x558` live `<canvas>`, `0` console errors, `0` page errors, `Download ZIP` download trigger, and inspected 6 screenshots. |
| ZIP Archive Extract-and-Run | Python `zipfile` + extracted `unittest` | **PASS** | `testzip() == None`; extracted archive passed all `13/13` Python tests. |

## 3. Captured Visual Verification Screenshots (`screenshots/`)

1. `screenshots/01_elevated_3d_city.png` — Elevated 3D city view (`GRID_2X2`, `RHT`, 2 lanes, buildings, trees, signal gantries, KPI strip).
2. `screenshots/02_topdown_intersection.png` — Top-down view of the 4-intersection road network and lane markings.
3. `screenshots/03_vehicle_classes_intersection.png` — Street-level Follow Vehicle camera showing Fire Engine with lightbars, Heavy Truck tractor-trailer, Autonomous Vehicle with LiDAR dome, EV, City Bus, and Passenger Cars.
4. `screenshots/04_emergency_corridor.png` — Active emergency corridor route overlay (`EM045: I1 -> I2 -> I4`) and `PEDESTRIAN_ALL` scramble phase.
5. `screenshots/05_regional_configuration.png` — Global Geography, Traffic Rules & GeoJSON Configurator drawer.
6. `screenshots/06_awareness_lab.png` — Road Safety Intelligence & Public Awareness Lab (`General Public` view, interactive Stopping Distance simulator, Heavy Vehicle Blind Zones SVG).

## 4. Known Environment Limitations

- **Optional Python Acceleration Bindings:** Container runtime executes on Python 3.11.2 standard library; `numpy`, `networkx`, `flask`, `opencv-python-headless`, and `pygame` in `requirements.txt` are optional external enhancements.
- **Software WebGL in Container:** Browser screenshots were rendered via SwiftShader software WebGL (`chrome-headless-shell`), where the viewport automatically applies its software-WebGL profile (anti-alias/shadow reduction) for responsiveness.
