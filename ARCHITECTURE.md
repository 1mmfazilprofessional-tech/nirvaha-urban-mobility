# System Architecture — NIRVĀHA

## Overview

NIRVĀHA separates deterministic transportation physics, signal optimization, and perception processing (Python 3.11) from 3D spatial visualization and engineering analytics (React 19, Three.js, TypeScript, Tailwind CSS), connected through an Express REST API (`server.ts`) backed by a persistent JSON-lines Python IPC worker (`python3 -u -m nirvaha.bridge`).

```
Browser Platform (React 19 + Three.js + Canvas 2D + SVG)
  ├── City3DViewport (Procedural 12-Class 3D Vehicles, Weather, Cantilever Gantries)
  ├── NetworkCanvas (2D Engineering Plan, LHT/RHT, 1–3 Lanes)
  ├── TwinConfiguratorPanel (Regional Presets, Topology, GeoJSON Import)
  ├── AwarenessLabView (5 Perspectives, Stopping Physics, Blind-Spot Lab)
  ├── SafetyVisionView (Perception Adapter Config, Privacy Governance, Faults)
  └── BenchmarkView (3-Way Comparison, CSV Export, Mathematical Formulation)
        │  REST (/api/state, /api/configure, /api/import-geojson, /api/weather,
        │        /api/fault, /api/perception/provider, /api/compare, /api/compare/csv)
        ▼
Express Server (server.ts, Port 3000)
        │  stdio JSON-lines IPC (python3 -u -m nirvaha.bridge)
        ▼
Python 3.11 Core Engine (nirvaha/)
  ├── geo.py          — 7 Regional Profiles, LHT/RHT, 1x1/1x3/2x2 Topologies, GeoJSON Parser
  ├── models.py       — 14 Vehicle Classes, Weather Physics, Signals, Safety & Telemetry Models
  ├── network.py      — Dynamic Directed Road Network + LHT/RHT Geometry + Dijkstra Router
  ├── safety.py       — Conflict Matrix, Timing Interlocks, TTC, Weather/Fault/Stop-Line Monitor
  ├── optimizer.py    — Fixed-Time (A), NIRVĀHA Adaptive (B), V2I Predictive (C)
  ├── emergency.py    — Multi-Node Emergency Preemption (Ambulance, Fire Engine, Police)
  ├── perception.py   — Modular PerceptionPipelineManager (classical_cv / REST + Fallback)
  ├── vision.py       — Pure-Python Classical CV (Bg Sub + Dilation + BFS Contours + Optical Flow)
  ├── simulation.py   — 0.25s IDM Kinematics, Cyclists, Pedestrians, Incidents & 8 Scenarios
  ├── benchmark.py    — Identical-Seed 3-Way Evaluator + CSV Exporter
  └── database.py     — SQLite Persistence for Decisions, Alerts, and Benchmarks
```

## Dynamic Topologies & Traffic Rules (`geo.py`, `network.py`)

- **Topologies:** `GRID_2X2` (4 interconnected junctions `I1`–`I4`), `CORRIDOR_1X3` (3-junction arterial corridor), and `SINGLE_1X1` (isolated 4-way junction).
- **Directional Geometry:** Supports `RHT` and `LHT` across `1` to `3` lanes per direction:
  - Right-side (`RHT`): outer curb lane serves `STRAIGHT` + `RIGHT`; inner median lane serves `LEFT` + `STRAIGHT` bypass.
  - Left-side (`LHT`): outer curb lane serves `STRAIGHT` + `LEFT`; inner median lane serves `RIGHT` + `STRAIGHT` bypass; 2D/3D approach offsets and right/left signal heads mirror automatically.
- **Deployment Separation:** Every snapshot carries `deployment_context`:
  - `SIMULATED_ENVIRONMENT` — synthetic regional parameterizations.
  - `MAP_BASED_ENVIRONMENT` — road geometry imported from user GeoJSON (`parse_geojson_to_topology`).
  - `REAL_WORLD_CONNECTED_DEPLOYMENT` — reserved exclusively for verified field controller integrations.

## Safety-First State Machine (`safety.py`)

1. **Active Green:** `phase_elapsed >= MIN_GREEN_S` (`8.0s` standard, `4.0s` emergency preemption, `6.0s` pedestrian scramble).
2. **Mandatory Yellow Clearance:** `YELLOW_CLEARANCE_S = 3.0s`.
3. **Mandatory All-Red Box-Clearance:** `ALL_RED_CLEARANCE_S = 2.0s` **AND** `vehicles_in_box == 0`.
4. **Degraded Signal Fault Mode:** `signal_fault_flash` places a node into caution yellow flash without bypassing vehicle box separation or safety monitoring.
