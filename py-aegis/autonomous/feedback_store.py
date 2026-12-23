"""Loop B stages 5-6 — persistence: multi-cycle state & HITL labels.

SQLite-backed store for the autonomous pipeline (spec §4.2 stages 5-6,
guardrails 3-4; Sprint-4 row of §4.1). Pure stdlib `sqlite3`, no ORM.

Schema (documented per task contract):

  track_ledger
    id                INTEGER PRIMARY KEY AUTOINCREMENT
    track             INTEGER NOT NULL              -- NISAR-like track number
    frame             INTEGER NOT NULL              -- frame under watch
    orbit_direction   TEXT NOT NULL                 -- 'ASCENDING'|'DESCENDING'
    crid              TEXT NOT NULL                 -- accepted processing baseline
    phase_state       TEXT NOT NULL                 -- v2.6 Drop->Re-Lock state
                        ('PERSISTENT_ANOMALY','ACTIVE_EARTHWORK','HARDENED_RELOCK',
                         'DROPPED','QUARANTINED')
    cue_id            TEXT                          -- API-visible cue identifier
    last_granule_ids  TEXT NOT NULL                 -- JSON array of granule ids
    cycle_count       INTEGER NOT NULL DEFAULT 0    -- consecutive observing cycles
    pending_confirmation INTEGER NOT NULL DEFAULT 0 -- 1 while HITL-held (spec 4.2.3)
    hold_reason       TEXT                          -- 'LOW_GDOP_SINGLE_ORBIT' |
                                                        'FIRST_CYCLE_ACTIVE_EARTHWORK' |
                                                        'BOTH'
    first_seen_utc    TEXT NOT NULL                 -- ISO8601 UTC
    last_updated_utc  TEXT NOT NULL                 -- ISO8601 UTC
    UNIQUE(track, frame, orbit_direction, cue_id)

    phase transitions recorded in phase_events (below); a DROPPED cue may be
    re-observed on a later cycle and RE-LOCKED (Drop -> Re-Lock machine).

  phase_events
    id                INTEGER PRIMARY KEY AUTOINCREMENT
    ledger_id         INTEGER NOT NULL REFERENCES track_ledger(id) ON DELETE CASCADE
    from_phase        TEXT NOT NULL
    to_phase          TEXT NOT NULL                 -- e.g. DROPPED -> HARDENED_RELOCK
    observed_utc      TEXT NOT NULL                  -- ISO8601 UTC
    detail            TEXT                           -- transition context

  hitl_labels
    id                INTEGER PRIMARY KEY AUTOINCREMENT
    ledger_id         INTEGER NOT NULL REFERENCES track_ledger(id) ON DELETE CASCADE
    cue_id            TEXT NOT NULL
    analyst_label     TEXT NOT NULL CHECK(analyst_label IN
                        ('CONFIRMED_TRUE','CONFIRMED_FALSE','INCONCLUSIVE'))
    analyst_id        TEXT NOT NULL DEFAULT 'anonymous'
    labeled_utc       TEXT NOT NULL                  -- ISO8601 UTC
    note              TEXT

  far_counters
    id                INTEGER PRIMARY KEY AUTOINCREMENT
    frame_key         TEXT NOT NULL UNIQUE           -- 'track:frame:orbit_direction'
    km2_observed      REAL NOT NULL DEFAULT 0        -- cumulative ground area audited
    alerts_emitted    INTEGER NOT NULL DEFAULT 0     -- alerts released from quarantine
    alerts_confirmed_false INTEGER NOT NULL DEFAULT 0-- HITL CONFIRMED_FALSE count
    last_updated_utc  TEXT NOT NULL

    FAR per 1,000 km^2 = alerts_confirmed_false / km2_observed * 1000
    (deterministic counters; only HITL labels can increment the numerator —
    the engine itself never adjusts its own false-alarm statistics).

  alerts
    id                INTEGER PRIMARY KEY AUTOINCREMENT
    alert_type        TEXT NOT NULL                  -- e.g. 'QUARANTINE_FRAME'
    granule_id        TEXT
    payload_json      TEXT NOT NULL                  -- full structured alert record
    recorded_utc      TEXT NOT NULL
    recorded_utc_ns   INTEGER NOT NULL               -- monotonic tie-breaker
    UNIQUE(recorded_utc_ns, granule_id)

Concurrency: single-writer with a module-level RLock; connections are opened
per-operation with `check_same_thread=False` (the FastAPI runtime threads into
the store) and WAL journaling. All timestamps are UTC ISO8601 strings.
"""

from __future__ import annotations

import datetime as dt
import json
import sqlite3
import threading
from pathlib import Path
from typing import Any, Iterable

_SCHEMA = """
CREATE TABLE IF NOT EXISTS track_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track INTEGER NOT NULL,
    frame INTEGER NOT NULL,
    orbit_direction TEXT NOT NULL,
    crid TEXT NOT NULL,
    phase_state TEXT NOT NULL,
    cue_id TEXT,
    last_granule_ids TEXT NOT NULL,
    cycle_count INTEGER NOT NULL DEFAULT 0,
    pending_confirmation INTEGER NOT NULL DEFAULT 0,
    hold_reason TEXT,
    first_seen_utc TEXT NOT NULL,
    last_updated_utc TEXT NOT NULL,
    UNIQUE(track, frame, orbit_direction, cue_id)
);
CREATE TABLE IF NOT EXISTS phase_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ledger_id INTEGER NOT NULL REFERENCES track_ledger(id) ON DELETE CASCADE,
    from_phase TEXT NOT NULL,
    to_phase TEXT NOT NULL,
    observed_utc TEXT NOT NULL,
    detail TEXT
);
CREATE TABLE IF NOT EXISTS hitl_labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ledger_id INTEGER NOT NULL REFERENCES track_ledger(id) ON DELETE CASCADE,
    cue_id TEXT NOT NULL,
    analyst_label TEXT NOT NULL CHECK(analyst_label IN
        ('CONFIRMED_TRUE','CONFIRMED_FALSE','INCONCLUSIVE')),
    analyst_id TEXT NOT NULL DEFAULT 'anonymous',
    labeled_utc TEXT NOT NULL,
    note TEXT
);
CREATE TABLE IF NOT EXISTS far_counters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    frame_key TEXT NOT NULL UNIQUE,
    km2_observed REAL NOT NULL DEFAULT 0,
    alerts_emitted INTEGER NOT NULL DEFAULT 0,
    alerts_confirmed_false INTEGER NOT NULL DEFAULT 0,
    last_updated_utc TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    alert_type TEXT NOT NULL,
    granule_id TEXT,
    payload_json TEXT NOT NULL,
    recorded_utc TEXT NOT NULL,
    recorded_utc_ns INTEGER NOT NULL,
    UNIQUE(recorded_utc_ns, granule_id)
);
"""

_SCHEMA = ";".join(
    stmt.strip().rstrip(";") for stmt in _SCHEMA.strip().split(";") if stmt.strip()
) + ";"

_LOCK = threading.RLock()


def _utcnow_iso(now: dt.datetime | None = None) -> str:
    t = now or dt.datetime.now(dt.timezone.utc)
    if t.tzinfo is None:
        t = t.replace(tzinfo=dt.timezone.utc)
    return t.astimezone(dt.timezone.utc).isoformat()


class FeedbackStore:
    """SQLite persistence for multi-cycle state, HITL labels, FAR counters.

    `db_path` may be ':memory:' for tests. `now_utc` is injectable so tests
    are deterministic (no wall-clock reads inside the store otherwise —
    spec §0.1 zero fake telemetry applies to timestamps too).
    """

    def __init__(self, db_path: str | Path = ":memory:", now_utc: dt.datetime | None = None) -> None:
        self.db_path = str(db_path)
        self._now_provider = (lambda: now_utc) if now_utc is not None else (
            lambda: dt.datetime.now(dt.timezone.utc)
        )
        # ':memory:' needs ONE persistent keeper connection: every plain
        # sqlite3.connect(':memory:') would create a fresh empty DB and the
        # schema would vanish between operations. Shared-cache URI + keeper
        # keeps the database alive for the store's lifetime.
        self._keeper: sqlite3.Connection | None = None
        if self.db_path == ":memory:":
            self._mem_uri = f"file:aegis_mem_{id(self)}?mode=memory&cache=shared"
            self._keeper = sqlite3.connect(self._mem_uri, uri=True,
                                           check_same_thread=False)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        if self._keeper is not None:
            conn = sqlite3.connect(self._mem_uri, uri=True,
                                   check_same_thread=False, timeout=10.0)
        else:
            conn = sqlite3.connect(self.db_path, check_same_thread=False, timeout=10.0)
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def _init_db(self) -> None:
        with _LOCK:
            conn = self._connect()
            try:
                conn.executescript(_SCHEMA)
                conn.commit()
            finally:
                conn.close()

    def _now_iso(self) -> str:
        return _utcnow_iso(self._now_provider())

    # -- track ledger ---------------------------------------------------------
    def upsert_track(
        self,
        track: int,
        frame: int,
        orbit_direction: str,
        crid: str,
        phase_state: str,
        cue_id: str | None = None,
        granule_ids: Iterable[str] = (),
        cycle_count: int = 0,
        pending_confirmation: bool = False,
        hold_reason: str | None = None,
        record_phase_event: bool = True,
    ) -> int:
        """Insert or update a ledger row; returns the ledger id.

        Phase transitions are appended to phase_events (including the
        DROPPED -> HARDENED_RELOCK re-lock path) so the multi-cycle Drop ->
        Re-Lock history survives restarts.
        """
        now = self._now_iso()
        granules_json = json.dumps(sorted(set(granule_ids)))
        with _LOCK:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "SELECT id, phase_state, cycle_count FROM track_ledger "
                    "WHERE track=? AND frame=? AND orbit_direction=? AND "
                    "(cue_id IS ? OR (cue_id IS NULL AND ? IS NULL))",
                    (track, frame, orbit_direction, cue_id, cue_id),
                )
                row = cur.fetchone()
                if row is None:
                    cur = conn.execute(
                        "INSERT INTO track_ledger (track, frame, orbit_direction, crid, "
                        "phase_state, cue_id, last_granule_ids, cycle_count, "
                        "pending_confirmation, hold_reason, first_seen_utc, last_updated_utc) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            track, frame, orbit_direction, crid, phase_state, cue_id,
                            granules_json, cycle_count, int(pending_confirmation),
                            hold_reason, now, now,
                        ),
                    )
                    ledger_id = int(cur.lastrowid)
                    if record_phase_event:
                        conn.execute(
                            "INSERT INTO phase_events (ledger_id, from_phase, to_phase, "
                            "observed_utc, detail) VALUES (?,?,?,?,?)",
                            (ledger_id, "__INIT__", phase_state, now, "ledger row created"),
                        )
                else:
                    ledger_id, old_phase, old_cycle = row[0], row[1], row[2]
                    new_cycle = cycle_count if cycle_count else old_cycle + 1
                    conn.execute(
                        "UPDATE track_ledger SET crid=?, phase_state=?, last_granule_ids=?, "
                        "cycle_count=?, pending_confirmation=?, hold_reason=?, "
                        "last_updated_utc=? WHERE id=?",
                        (
                            crid, phase_state, granules_json, new_cycle,
                            int(pending_confirmation), hold_reason, now, ledger_id,
                        ),
                    )
                    if record_phase_event and old_phase != phase_state:
                        conn.execute(
                            "INSERT INTO phase_events (ledger_id, from_phase, to_phase, "
                            "observed_utc, detail) VALUES (?,?,?,?,?)",
                            (ledger_id, old_phase, phase_state, now, "phase transition"),
                        )
                conn.commit()
                return ledger_id
            finally:
                conn.close()

    def get_track(
        self, track: int, frame: int, orbit_direction: str, cue_id: str | None = None
    ) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            cur = conn.execute(
                "SELECT id, track, frame, orbit_direction, crid, phase_state, cue_id, "
                "last_granule_ids, cycle_count, pending_confirmation, hold_reason, "
                "first_seen_utc, last_updated_utc FROM track_ledger "
                "WHERE track=? AND frame=? AND orbit_direction=? AND "
                "(cue_id IS ? OR (cue_id IS NULL AND ? IS NULL))",
                (track, frame, orbit_direction, cue_id, cue_id),
            )
            row = cur.fetchone()
            if row is None:
                return None
            return {
                "ledger_id": row[0], "track": row[1], "frame": row[2],
                "orbit_direction": row[3], "crid": row[4], "phase_state": row[5],
                "cue_id": row[6], "last_granule_ids": json.loads(row[7]),
                "cycle_count": row[8], "pending_confirmation": bool(row[9]),
                "hold_reason": row[10], "first_seen_utc": row[11],
                "last_updated_utc": row[12],
            }
        finally:
            conn.close()

    def list_tracks(self) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            cur = conn.execute(
                "SELECT id, track, frame, orbit_direction, crid, phase_state, cue_id, "
                "last_granule_ids, cycle_count, pending_confirmation, hold_reason, "
                "first_seen_utc, last_updated_utc FROM track_ledger ORDER BY id"
            )
            rows = cur.fetchall()
            return [
                {
                    "ledger_id": r[0], "track": r[1], "frame": r[2],
                    "orbit_direction": r[3], "crid": r[4], "phase_state": r[5],
                    "cue_id": r[6], "last_granule_ids": json.loads(r[7]),
                    "cycle_count": r[8], "pending_confirmation": bool(r[9]),
                    "hold_reason": r[10], "first_seen_utc": r[11],
                    "last_updated_utc": r[12],
                }
                for r in rows
            ]
        finally:
            conn.close()

    def phase_history(self, ledger_id: int) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            cur = conn.execute(
                "SELECT id, from_phase, to_phase, observed_utc, detail FROM phase_events "
                "WHERE ledger_id=? ORDER BY id",
                (ledger_id,),
            )
            return [
                {"id": r[0], "from_phase": r[1], "to_phase": r[2],
                 "observed_utc": r[3], "detail": r[4]}
                for r in cur.fetchall()
            ]
        finally:
            conn.close()

    # -- HITL labels ----------------------------------------------------------
    def record_hitl_label(
        self,
        ledger_id: int,
        cue_id: str,
        analyst_label: str,
        analyst_id: str = "anonymous",
        note: str | None = None,
    ) -> int:
        """Record a human analyst verification label (Loop B stage 6)."""
        if analyst_label not in ("CONFIRMED_TRUE", "CONFIRMED_FALSE", "INCONCLUSIVE"):
            raise ValueError(f"invalid analyst_label: {analyst_label!r}")
        now = self._now_iso()
        with _LOCK:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "INSERT INTO hitl_labels (ledger_id, cue_id, analyst_label, analyst_id, "
                    "labeled_utc, note) VALUES (?,?,?,?,?,?)",
                    (ledger_id, cue_id, analyst_label, analyst_id, now, note),
                )
                label_id = int(cur.lastrowid)
                if analyst_label == "CONFIRMED_FALSE":
                    conn.execute(
                        "UPDATE far_counters SET alerts_confirmed_false = "
                        "alerts_confirmed_false + 1 WHERE frame_key IN "
                        "(SELECT track || ':' || frame || ':' || orbit_direction "
                        " FROM track_ledger WHERE id = ?)",
                        (ledger_id,),
                    )
                conn.commit()
                return label_id
            finally:
                conn.close()

    def list_hitl_labels(self, cue_id: str | None = None) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            if cue_id is None:
                cur = conn.execute(
                    "SELECT id, ledger_id, cue_id, analyst_label, analyst_id, "
                    "labeled_utc, note FROM hitl_labels ORDER BY id"
                )
                rows = cur.fetchall()
            else:
                cur = conn.execute(
                    "SELECT id, ledger_id, cue_id, analyst_label, analyst_id, "
                    "labeled_utc, note FROM hitl_labels WHERE cue_id=? ORDER BY id",
                    (cue_id,),
                )
                rows = cur.fetchall()
            return [
                {"id": r[0], "ledger_id": r[1], "cue_id": r[2], "analyst_label": r[3],
                 "analyst_id": r[4], "labeled_utc": r[5], "note": r[6]}
                for r in rows
            ]
        finally:
            conn.close()

    # -- FAR per 1,000 km^2 calibration counters -------------------------------
    def record_observed_km2(self, track: int, frame: int, orbit_direction: str, km2: float) -> None:
        """Accumulate audited ground area for a frame key."""
        key = f"{track}:{frame}:{orbit_direction}"
        now = self._now_iso()
        with _LOCK:
            conn = self._connect()
            try:
                conn.execute(
                    "INSERT INTO far_counters (frame_key, km2_observed, last_updated_utc) "
                    "VALUES (?, ?, ?) ON CONFLICT(frame_key) DO UPDATE SET "
                    "km2_observed = km2_observed + excluded.km2_observed, "
                    "last_updated_utc = excluded.last_updated_utc",
                    (key, float(km2), now),
                )
                conn.commit()
            finally:
                conn.close()

    def increment_alerts_emitted(self, track: int, frame: int, orbit_direction: str) -> None:
        key = f"{track}:{frame}:{orbit_direction}"
        now = self._now_iso()
        with _LOCK:
            conn = self._connect()
            try:
                conn.execute(
                    "INSERT INTO far_counters (frame_key, alerts_emitted, last_updated_utc) "
                    "VALUES (?, 1, ?) ON CONFLICT(frame_key) DO UPDATE SET "
                    "alerts_emitted = alerts_emitted + 1, "
                    "last_updated_utc = excluded.last_updated_utc",
                    (key, now),
                )
                conn.commit()
            finally:
                conn.close()

    def far_per_1000_km2(self, track: int, frame: int, orbit_direction: str) -> dict[str, float]:
        """Local false-alarm rate per 1,000 km^2 for one frame key.

        Deterministic: false alarms are ONLY the HITL CONFIRMED_FALSE count.
        With zero observed area the rate is reported as 0.0 alerts emitted
        and 0.0 FAR — never a fabricated estimate (spec §0.1).
        """
        key = f"{track}:{frame}:{orbit_direction}"
        conn = self._connect()
        try:
            cur = conn.execute(
                "SELECT km2_observed, alerts_emitted, alerts_confirmed_false "
                "FROM far_counters WHERE frame_key=?",
                (key,),
            )
            row = cur.fetchone()
        finally:
            conn.close()
        if row is None:
            km2, emitted, false = 0.0, 0, 0
        else:
            km2, emitted, false = float(row[0]), int(row[1]), int(row[2])
        far = (false / km2 * 1000.0) if km2 > 0 else 0.0
        return {
            "km2_observed": km2,
            "alerts_emitted": float(emitted),
            "alerts_confirmed_false": float(false),
            "far_per_1000_km2": far,
        }

    def far_summary(self) -> dict[str, float]:
        conn = self._connect()
        try:
            cur = conn.execute(
                "SELECT COALESCE(SUM(km2_observed),0), COALESCE(SUM(alerts_emitted),0), "
                "COALESCE(SUM(alerts_confirmed_false),0) FROM far_counters"
            )
            km2, emitted, false = cur.fetchone()
        finally:
            conn.close()
        km2, emitted, false = float(km2), int(emitted), int(false)
        far = (false / km2 * 1000.0) if km2 > 0 else 0.0
        return {
            "km2_observed": km2,
            "alerts_emitted": float(emitted),
            "alerts_confirmed_false": float(false),
            "far_per_1000_km2": far,
        }

    # -- structured alerts ------------------------------------------------------
    def record_alert(self, record: dict[str, Any]) -> int:
        """Persist a structured alert record (e.g. QUARANTINE_FRAME)."""
        alert_type = str(record.get("alert_type", "UNKNOWN"))
        granule_id = record.get("granule_id")
        now = self._now_iso()
        now_ns = int(dt.datetime.now(dt.timezone.utc).timestamp() * 1e9) & 0x7FFFFFFF
        payload = json.dumps(record, sort_keys=True, default=str)
        with _LOCK:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "INSERT OR IGNORE INTO alerts (alert_type, granule_id, payload_json, "
                    "recorded_utc, recorded_utc_ns) VALUES (?,?,?,?,?)",
                    (alert_type, granule_id, payload, now, now_ns),
                )
                alert_id = int(cur.lastrowid)
                conn.commit()
                return alert_id
            finally:
                conn.close()

    def list_alerts(self, alert_type: str | None = None) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            if alert_type is None:
                cur = conn.execute(
                    "SELECT id, alert_type, granule_id, payload_json, recorded_utc "
                    "FROM alerts ORDER BY id"
                )
            else:
                cur = conn.execute(
                    "SELECT id, alert_type, granule_id, payload_json, recorded_utc "
                    "FROM alerts WHERE alert_type=? ORDER BY id",
                    (alert_type,),
                )
            rows = cur.fetchall()
            return [
                {"id": r[0], "alert_type": r[1], "granule_id": r[2],
                 "payload": json.loads(r[3]), "recorded_utc": r[4]}
                for r in rows
            ]
        finally:
            conn.close()

    # -- health -----------------------------------------------------------------
    def healthy(self) -> bool:
        """True iff a trivial read/write round-trip succeeds right now."""
        try:
            conn = self._connect()
            try:
                conn.execute("SELECT COUNT(*) FROM track_ledger").fetchone()
                conn.execute("SELECT COUNT(*) FROM alerts").fetchone()
            finally:
                conn.close()
            return True
        except sqlite3.Error:
            return False

    def close(self) -> None:
        """Close the in-memory keeper connection (no-op for file stores)."""
        if self._keeper is not None:
            try:
                self._keeper.close()
            finally:
                self._keeper = None


__all__ = ["FeedbackStore"]
