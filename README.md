# NIRVĀHA — Global Urban Mobility Orchestration & Road Safety Platform

NIRVĀHA is a research-oriented urban mobility platform combining a deterministic multi-intersection traffic simulator, explainable signal optimization, emergency corridor coordination, a Three.js digital twin, configurable regional road networks, modular perception adapters, scientific benchmarking, and public road-safety education.

> **Scope and safety:** NIRVĀHA is a simulation and research prototype. Its deterministic safety constraints are intended to make experiments explainable; they do not constitute traffic-authority certification. A map import does not make the system ready to control physical signals. Real-world use requires local engineering validation, calibrated sensors, hardware-in-the-loop testing, cybersecurity review, operational procedures, and approval from the responsible road authority.

## Capability overview

- **Geographic configuration:** seven regional presets, left-hand/right-hand traffic, single-junction, corridor and 2×2 grid topologies, configurable lane counts and GeoJSON topology import.
- **Traffic simulation:** deterministic vehicle dynamics, multiple vehicle classes, lane-aware movement, signal phases, pedestrian movements, weather scenarios and signal-fault scenarios.
- **Signal optimization:** fixed-time, adaptive Max-Pressure/fair-waiting/spillback-aware control, and a V2I predictive comparison mode. Signal transitions remain subject to explicit conflict and clearance constraints.
- **Emergency response:** shortest-path corridor planning and staged signal preemption for ambulance, fire and police vehicles, including queue-blocker clearance.
- **3D digital twin:** Three.js city/intersection scene, 12 procedural vehicle and vulnerable-road-user classes, animated pedestrians, camera presets, weather effects and a 2D engineering-plan view.
- **Perception and privacy:** classical computer-vision pipeline plus optional local/cloud REST adapters, deterministic fallback, plate-redaction controls and anonymized track identifiers. Camera-derived results must be distinguished from simulated telemetry.
- **Road-safety awareness:** audience perspectives for the public, students, researchers, planners and operators, including stopping-distance and blind-spot learning scenarios.
- **Benchmarking:** seeded comparisons across fixed-time, adaptive and V2I predictive controllers, with metrics and CSV export.

## Repository map

```text
nirvaha/
  benchmark.py       Reproducible controller comparison and CSV export
  bridge.py          JSON-lines process bridge for the TypeScript server
  database.py        SQLite telemetry and decision persistence
  emergency.py       Emergency routing and safe signal preemption
  geo.py             Regional presets and GeoJSON topology parsing
  models.py          Domain models and enums
  network.py         Road network and movement geometry
  optimizer.py       Deterministic signal optimization
  perception.py      Perception provider adapters and fallback
  safety.py          Movement conflicts and signal safety constraints
  simulation.py      Vehicle and intersection simulation
  vision.py          Classical computer-vision analysis
  web.py             Standalone Python API
src/
  components/        React dashboard, 2D network and 3D digital twin
  three/             Procedural vehicle models
tests/
  test_nirvaha.py    Python unit and integration tests
scenarios/           Reproducible example scenarios
screenshots/         Captured application views
```

## Requirements

- Node.js 22 recommended (Node 20.19+ may work with the installed Vite version).
- Python 3.11 or newer.
- npm.
- Optional Python packages are listed in `requirements.txt`; the deterministic core is designed to run on the Python standard library.

## Run locally

### Windows PowerShell

```powershell
npm install
npm run dev
```

The server uses the Windows Python launcher (`py -3`) by default. If Python is installed at a custom path, set `PYTHON_BIN` to that executable before starting:

```powershell
$env:PYTHON_BIN = "C:\Path\To\python.exe"
npm run dev
```

### Linux / macOS

```bash
npm install
npm run dev
```

The server uses `python3` by default. Set `PYTHON_BIN` to override the interpreter.

The control center listens on port 3000 by default. Set `PORT` to use a hosting platform's assigned port. The backend health endpoint is `/api/health`; it checks that the Python worker can answer a state request.

## Tests and production build

### Python suite

Windows:

```powershell
py -3 -m unittest discover -s tests -v
```

Linux / macOS:

```bash
python3 -m unittest discover -s tests -v
```

### Frontend type-check and build

```bash
npm run lint
npm run build
```

### Run the built application

```bash
npm run build
npm start
```

Set `NODE_ENV=production` in the deployment environment so Express serves the generated `dist/` assets. The `start` script uses the installed `tsx` runtime to execute the TypeScript server consistently across supported Node versions.

## Container deployment

The Express process launches and supervises a persistent Python worker over standard input/output. Deploy this full-stack process to a container platform that can run Node.js and Python together in one long-lived container. A static-only host or a serverless function environment that does not support this persistent child-process architecture cannot run the application unchanged.

Build and run with Docker:

```bash
docker build -t nirvaha .
docker run --rm -p 3000:8080 -e PORT=8080 nirvaha
```

The container listens on the `PORT` environment variable (8080 by default on common container platforms).

## Screenshots

| Elevated 3D city | Top-down intersection |
|---|---|
| ![Elevated 3D city](screenshots/01_elevated_3d_city.png) | ![Top-down intersection](screenshots/02_topdown_intersection.png) |

| Vehicle classes | Emergency corridor |
|---|---|
| ![Vehicle classes](screenshots/03_vehicle_classes_intersection.png) | ![Emergency corridor](screenshots/04_emergency_corridor.png) |

| Regional configuration | Road-safety awareness lab |
|---|---|
| ![Regional configuration](screenshots/05_regional_configuration.png) | ![Awareness lab](screenshots/06_awareness_lab.png) |

## Engineering principles

1. Perception and forecasting are advisory inputs; they must not bypass deterministic signal-safety interlocks.
2. Simulation outputs, map-derived topology and live sensor observations must be labeled distinctly.
3. Benchmarks must use equivalent seeded demand and disclose their assumptions.
4. Missing or invalid external perception providers must fall back safely and visibly.
5. No real-world performance, accuracy or safety certification should be claimed without independently reproducible evidence.

## License

No open-source license has been declared yet. Until a license is added, the repository remains subject to the default copyright rules; public visibility does not automatically grant permission to reuse the code.
