"""SQLite persistence layer for signal decision logs, safety alerts, and benchmark runs."""

from __future__ import annotations

import json
import os
import sqlite3
from typing import Dict, List


class TelemetryDatabase:
    """Thread-safe SQLite logger for explainable signal decisions and benchmarks."""

    def __init__(self, db_path: str = "/tmp/nirvaha_telemetry.db") -> None:
        self.db_path = db_path
        os.makedirs(os.path.dirname(db_path) or ".", exist_ok=True)
        self.conn = sqlite3.connect(db_path, check_same_thread=False)
        self._init_schema()

    def _init_schema(self) -> None:
        cur = self.conn.cursor()
        cur.executescript(
            """
            CREATE TABLE IF NOT EXISTS signal_decisions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT NOT NULL,
                sim_timestamp REAL NOT NULL,
                intersection_id TEXT NOT NULL,
                prev_phase TEXT NOT NULL,
                selected_phase TEXT NOT NULL,
                trigger_type TEXT NOT NULL,
                pressures_json TEXT NOT NULL,
                reason TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS safety_alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT NOT NULL,
                sim_timestamp REAL NOT NULL,
                intersection_id TEXT NOT NULL,
                link_id TEXT NOT NULL,
                severity TEXT NOT NULL,
                category TEXT NOT NULL,
                classification TEXT NOT NULL,
                ttc_seconds REAL,
                message TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS benchmark_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                scenario_id TEXT NOT NULL,
                duration_s REAL NOT NULL,
                seed INTEGER NOT NULL,
                fixed_metrics_json TEXT NOT NULL,
                nirvaha_metrics_json TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            """
        )
        self.conn.commit()

    def log_decisions(self, run_id: str, decisions: List[Dict]) -> None:
        if not decisions:
            return
        cur = self.conn.cursor()
        cur.executemany(
            """
            INSERT INTO signal_decisions
            (run_id, sim_timestamp, intersection_id, prev_phase, selected_phase, trigger_type, pressures_json, reason)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    run_id,
                    d["timestamp"],
                    d["intersection_id"],
                    d["prev_phase"],
                    d["selected_phase"],
                    d["trigger_type"],
                    json.dumps(d["pressure_scores"]),
                    d["reason"],
                )
                for d in decisions
            ],
        )
        self.conn.commit()

    def log_alerts(self, run_id: str, alerts: List[Dict]) -> None:
        if not alerts:
            return
        cur = self.conn.cursor()
        cur.executemany(
            """
            INSERT INTO safety_alerts
            (run_id, sim_timestamp, intersection_id, link_id, severity, category, classification, ttc_seconds, message)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    run_id,
                    a["timestamp"],
                    a["intersection_id"],
                    a["link_id"],
                    a["severity"],
                    a["category"],
                    a["classification"],
                    a["ttc_seconds"],
                    a["message"],
                )
                for a in alerts
            ],
        )
        self.conn.commit()

    def log_benchmark(
        self, scenario_id: str, duration_s: float, seed: int, fixed_m: Dict, nirvaha_m: Dict
    ) -> None:
        cur = self.conn.cursor()
        cur.execute(
            """
            INSERT INTO benchmark_runs (scenario_id, duration_s, seed, fixed_metrics_json, nirvaha_metrics_json)
            VALUES (?, ?, ?, ?, ?)
            """,
            (scenario_id, duration_s, seed, json.dumps(fixed_m), json.dumps(nirvaha_m)),
        )
        self.conn.commit()

    def get_summary_counts(self) -> Dict[str, int]:
        cur = self.conn.cursor()
        dec_cnt = cur.execute("SELECT COUNT(*) FROM signal_decisions").fetchone()[0]
        alt_cnt = cur.execute("SELECT COUNT(*) FROM safety_alerts").fetchone()[0]
        bench_cnt = cur.execute("SELECT COUNT(*) FROM benchmark_runs").fetchone()[0]
        return {
            "decisions_logged": dec_cnt,
            "alerts_logged": alt_cnt,
            "benchmarks_logged": bench_cnt,
        }
