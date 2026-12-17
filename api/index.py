from __future__ import annotations

from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
import json
import os
import sys
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse
import uuid

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PYTHON_DIR = os.path.join(ROOT_DIR, "python")
if PYTHON_DIR not in sys.path:
    sys.path.insert(0, PYTHON_DIR)

import scanner  # noqa: E402

JOURNAL_FILE = os.path.join("/tmp", "nse_scanner_journal.json")
VALID_SLOTS = {"09:15", "10:15", "11:15", "12:15", "13:15", "14:15", "15:15"}


def _read_journal() -> List[Dict[str, Any]]:
    try:
        if not os.path.exists(JOURNAL_FILE):
            return []
        with open(JOURNAL_FILE, "r", encoding="utf-8") as f:
            parsed = json.load(f)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def _write_journal(entries: List[Dict[str, Any]]) -> None:
    try:
        os.makedirs(os.path.dirname(JOURNAL_FILE), exist_ok=True)
        with open(JOURNAL_FILE, "w", encoding="utf-8") as f:
            json.dump(entries, f, indent=2)
    except Exception:
        pass


def _extract_route(raw_path: str) -> Tuple[str, Dict[str, List[str]]]:
    parsed = urlparse(raw_path or "/")
    query = parse_qs(parsed.query, keep_blank_values=True)
    vpath_vals = query.pop("__vpath", None)
    if vpath_vals and vpath_vals[0]:
        sub = vpath_vals[0].lstrip("/")
        route = "/api" if not sub else f"/api/{sub}"
    else:
        route = parsed.path or "/"
    if len(route) > 1 and route.endswith("/"):
        route = route[:-1]
    return route, query


class handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Dict[str, Any]:
        length_str = self.headers.get("Content-Length", "0")
        try:
            length = int(length_str)
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8", errors="replace").strip()
        if not raw:
            return {}
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        route, query = _extract_route(self.path)
        try:
            if route == "/api/health":
                self._send_json(200, {"ok": True, "engine": "python/scanner.py", "runtime": "vercel"})
                return

            if route == "/api/sectors":
                force = (query.get("force", [""])[0]).lower() == "true"
                market_info = scanner.get_market_status(use_cache=not force)
                data = {
                    "sectorSummary": scanner.fetch_sector_rankings("latest", use_cache=not force),
                    **market_info,
                }
                self._send_json(200, data)
                return

            if route == "/api/index-divergence":
                force = (query.get("force", [""])[0]).lower() == "true"
                live_poll = (query.get("livePoll", [""])[0]).lower() == "true"
                data = scanner.fetch_index_divergence(use_cache=not force, live_poll=live_poll)
                self._send_json(200, data)
                return

            if route.startswith("/api/intraday/"):
                raw_symbol = unquote(route[len("/api/intraday/") :]).strip().upper()
                if not raw_symbol:
                    self._send_json(400, {"error": "Symbol is required"})
                    return
                mode = "bearish" if query.get("mode", ["bullish"])[0] == "bearish" else "bullish"
                raw_slot = (query.get("signalSlot", ["09:15"])[0] or "09:15").strip()
                signal_slot = raw_slot if raw_slot in VALID_SLOTS else "09:15"
                force = (query.get("force", [""])[0]).lower() == "true"
                live_poll = (query.get("livePoll", [""])[0]).lower() == "true"
                result = scanner.evaluate_hourly_vwap_pivot(
                    raw_symbol,
                    mode=mode,
                    use_cache=not force,
                    live_poll=live_poll,
                    signal_slot=signal_slot,
                )
                self._send_json(200, result)
                return

            if route == "/api/journal":
                self._send_json(200, {"entries": _read_journal(), "ephemeral": True})
                return

            if route == "/api/python-files":
                files = []
                for name in ("scanner.py", "streamlit_app.py", "requirements.txt"):
                    full_path = os.path.join(PYTHON_DIR, name)
                    content = ""
                    if os.path.exists(full_path):
                        with open(full_path, "r", encoding="utf-8") as f:
                            content = f.read()
                    files.append({"name": name, "path": f"python/{name}", "content": content})
                self._send_json(200, {"files": files})
                return

            self._send_json(404, {"error": f"Route not found: {route}"})
        except Exception as err:
            self._send_json(500, {"error": str(err) or "Internal server error"})

    def do_POST(self) -> None:  # noqa: N802
        route, _ = _extract_route(self.path)
        try:
            body = self._read_json_body()

            if route == "/api/scan":
                self._send_json(200, scanner.run_scan(body))
                return

            if route == "/api/backtest":
                self._send_json(200, scanner.run_backtest(body))
                return

            if route == "/api/entry-alerts":
                self._send_json(200, scanner.run_entry_alerts(body))
                return

            if route == "/api/swing-scan":
                self._send_json(200, scanner.run_swing_scan(body))
                return

            if route == "/api/bearish-futures":
                self._send_json(200, scanner.run_bearish_futures_scan(body))
                return

            if route == "/api/journal/live-prices":
                self._send_json(200, scanner.run_journal_live_prices(body))
                return

            if route == "/api/journal":
                symbol = str(body.get("symbol") or "").strip().upper().replace(".NS", "")
                option_contract = str(body.get("optionContract") or "").strip().upper()
                if not symbol or not option_contract:
                    self._send_json(400, {"error": "Stock symbol and option contract are required."})
                    return
                try:
                    entry_price = float(body.get("optionEntry"))
                except (TypeError, ValueError):
                    entry_price = 0.0
                if entry_price <= 0:
                    self._send_json(400, {"error": "Valid option entry price is required."})
                    return
                try:
                    qty = max(1, int(float(body.get("qty") or 1)))
                except (TypeError, ValueError):
                    qty = 1

                raw_exit = body.get("optionExit")
                option_exit: Optional[float] = (
                    float(raw_exit) if raw_exit not in (None, "") else None
                )
                status = "CLOSED" if (body.get("status") == "CLOSED" or option_exit is not None) else "OPEN"

                def _opt_float(val: Any) -> Optional[float]:
                    if val in (None, ""):
                        return None
                    return float(val)

                record = {
                    "id": str(uuid.uuid4()),
                    "createdAt": datetime.now(timezone.utc).isoformat(),
                    "tradeDate": str(body.get("tradeDate") or datetime.now(timezone.utc).strftime("%Y-%m-%d")),
                    "entryTime": str(body.get("entryTime") or "10:15"),
                    "symbol": symbol,
                    "optionContract": option_contract,
                    "optionType": "PE" if body.get("optionType") == "PE" else "CE",
                    "bias": "bearish" if body.get("bias") == "bearish" else "bullish",
                    "spotEntry": _opt_float(body.get("spotEntry")),
                    "vwapRef": _opt_float(body.get("vwapRef")),
                    "pivotRef": str(body.get("pivotRef") or ""),
                    "optionEntry": entry_price,
                    "optionFirstLowSl": _opt_float(body.get("optionFirstLowSl")),
                    "optionTarget": _opt_float(body.get("optionTarget")),
                    "optionExit": option_exit,
                    "qty": qty,
                    "status": status,
                    "exitReason": str(body.get("exitReason") or ""),
                    "notes": str(body.get("notes") or ""),
                }
                entries = [record] + _read_journal()
                _write_journal(entries)
                self._send_json(201, {"entry": record, "entries": entries, "ephemeral": True})
                return

            self._send_json(404, {"error": f"Route not found: {route}"})
        except Exception as err:
            self._send_json(500, {"error": str(err) or "Internal server error"})

    def do_PUT(self) -> None:  # noqa: N802
        route, _ = _extract_route(self.path)
        try:
            if not route.startswith("/api/journal/"):
                self._send_json(404, {"error": f"Route not found: {route}"})
                return
            entry_id = unquote(route[len("/api/journal/") :]).strip()
            body = self._read_json_body()
            entries = _read_journal()
            idx = next((i for i, item in enumerate(entries) if item.get("id") == entry_id), -1)
            if idx == -1:
                self._send_json(404, {"error": "Journal entry not found", "ephemeral": True})
                return

            existing = dict(entries[idx])
            if "optionExit" in body:
                raw_exit = body.get("optionExit")
                next_exit: Optional[float] = None if raw_exit in (None, "") else float(raw_exit)
            else:
                next_exit = existing.get("optionExit")

            req_status = body.get("status")
            next_status = (
                req_status
                if req_status in ("OPEN", "CLOSED")
                else ("CLOSED" if next_exit is not None else existing.get("status", "OPEN"))
            )
            existing["optionExit"] = next_exit
            existing["status"] = next_status
            if "exitReason" in body:
                existing["exitReason"] = str(body.get("exitReason") or "")
            if "notes" in body:
                existing["notes"] = str(body.get("notes") or "")
            entries[idx] = existing
            _write_journal(entries)
            self._send_json(200, {"entry": existing, "entries": entries, "ephemeral": True})
        except Exception as err:
            self._send_json(500, {"error": str(err) or "Failed to update trade"})

    def do_DELETE(self) -> None:  # noqa: N802
        route, _ = _extract_route(self.path)
        try:
            if not route.startswith("/api/journal/"):
                self._send_json(404, {"error": f"Route not found: {route}"})
                return
            entry_id = unquote(route[len("/api/journal/") :]).strip()
            entries = [item for item in _read_journal() if item.get("id") != entry_id]
            _write_journal(entries)
            self._send_json(200, {"entries": entries, "ephemeral": True})
        except Exception as err:
            self._send_json(500, {"error": str(err) or "Failed to delete trade"})
