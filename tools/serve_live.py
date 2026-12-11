"""Local-only ETF quote service.  Run: python tools/serve_live.py [--port 8765]."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from time import monotonic
from urllib.parse import urlsplit
import gzip
import json
import re

from refresh_snapshots import DATA, HISTORY, MONITOR, QUOTE, ROOT, SYMBOL, api, read_resource
from reference_snapshot import collect as collect_reference
from community import CommunityMixin

CHINA = timezone(timedelta(hours=8))
QUOTE_KEYS = ("live-turnover", "live-flow", "dashboard")
# SSE notice of December 22, 2025. Weekend make-up workdays stay closed.
CLOSED_2026 = (("0101", "0103"), ("0215", "0223"), ("0404", "0406"),
               ("0501", "0505"), ("0619", "0621"), ("0925", "0927"), ("1001", "1007"))


def now():
    return datetime.now(CHINA)


def session_phase(when):
    when = when.astimezone(CHINA) if when.tzinfo else when
    if when.weekday() >= 5:
        return "weekend"
    if when.year == 2026 and any(start <= when.strftime("%m%d") <= end for start, end in CLOSED_2026):
        return "holiday"
    minute = when.hour * 60 + when.minute
    for boundary, phase in ((555, "premarket"), (565, "auction"), (570, "opening_gap"),
                            (690, "morning"), (780, "lunch"), (900, "afternoon"),
                            (906, "closing_buffer")):
        if minute < boundary:
            return phase
    return "afterhours"


def market_hours(when):
    return session_phase(when) in {"auction", "morning", "afternoon", "closing_buffer"}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def read_snapshot():
    data = {name: read_json(DATA / (name + ".json")) for name in QUOTE_KEYS}
    for name in ("minutes", "days"):
        data[name] = {p.stem: read_json(p) for p in (DATA / name).glob("*.json")}
        if not data[name]:
            raise ValueError(f"缺少 {name} 快照")
    return data


def ticker_set(turn):
    tickers = set(MONITOR) | {"sh000001"} | {r["tcode"] for r in turn["items"]}
    if not all(SYMBOL.fullmatch(t) for t in tickers):
        raise ValueError("成交接口的代码格式异常")
    return sorted(tickers)


def minute_jobs(tickers):
    return [(t, f"{QUOTE}/minute/query?code={t}", ["data"]) for t in tickers]


def history_jobs(etfs):
    return [(t, f"{HISTORY}/day/query?code={t}", ["data"]) for t in etfs]


def history_ready(data, date, etfs):
    for ticker in etfs:
        history = data.get(ticker, {}).get("data", {}).get(ticker, {}).get("data", [])
        # Today's row anchors the prior sessions to the new trading day.
        # Recently listed funds may have fewer than four complete prior days.
        if not any(day.get("date") == date for day in history):
            return False
    return True


def quote_freshness(timestamp, checking):
    checking = checking.astimezone(CHINA) if checking.tzinfo else checking
    try:
        quoted = datetime.strptime(timestamp, "%Y%m%d%H%M%S").replace(tzinfo=CHINA)
    except (TypeError, ValueError):
        return "awaiting"
    phase = session_phase(checking)
    if phase in {"premarket", "weekend", "holiday"}:
        return "last_session"
    if quoted.date() != checking.date():
        return "last_session" if phase == "afterhours" else "awaiting"
    elapsed = checking.hour * 3600 + checking.minute * 60 + checking.second
    stamp = quoted.hour * 3600 + quoted.minute * 60 + quoted.second
    start = {"auction": 555, "morning": 570, "afternoon": 780}.get(phase)
    if start is not None and stamp < start * 60 and elapsed < start * 60 + 300:
        return "awaiting"
    end = {"opening_gap": 565, "lunch": 690, "closing_buffer": 900, "afterhours": 900}.get(phase)
    expected = elapsed if end is None else end * 60
    return "stale" if expected - stamp > 300 else "current"


def coverage(values):
    flow, funds = values["live-flow"], values["dashboard"]["etfs"]
    date = flow["date"]
    quotes = {r["code"] for r in flow["items"] if r.get("date") == date and str(r.get("ts") or "").startswith(date)}
    missing_quotes = [{"code": f["code"], "name": f["name"]} for f in funds if f["code"] not in quotes]
    names = {f["tcode"]: f["name"] for f in funds}
    names["sh000001"] = "上证指数"
    tickers = ticker_set(values["live-turnover"])
    cutoffs, missing = [], []
    for ticker in tickers:
        record = values["minutes"].get(ticker, {}).get("data", {}).get(ticker, {}).get("data", {})
        if record.get("date") == date:
            for row in reversed(record.get("data", [])):
                fields = row.split()
                if fields and ("0930" <= fields[0] <= "1130" or "1300" <= fields[0] <= "1500"):
                    cutoffs.append(fields[0])
                    break
            else:
                missing.append(ticker)
        else:
            missing.append(ticker)
    return {
        "quote_coverage": len(funds) - len(missing_quotes), "quote_total": len(funds), "quote_missing": missing_quotes,
        "minute_date": date if cutoffs else None, "minute_time": min(cutoffs, default=None),
        "minute_coverage": len(cutoffs), "minute_total": len(tickers),
        "minute_missing": [{"code": t[2:], "name": names.get(t, t)} for t in missing],
    }


class QuoteCache:
    def __init__(self):
        self.values = read_snapshot()
        self.coverage = coverage(self.values)
        self.lock = Lock()
        self.refreshing = False
        self.revision = 0
        self.attempted_at = None
        self.fetched_at = None
        self.error = ""
        self.failures = 0
        self.next_check = 0.0
        self.last_minutes = 0.0
        self.attempted_session = None
        self.minute_session = None

    def snapshot(self, include_quotes):
        with self.lock:
            when = now()
            phase = session_phase(when)
            session = (when.date(), phase)
            if not self.refreshing and (self.attempted_session != session or monotonic() >= self.next_check):
                self.refreshing = True
                self.attempted_at = when.isoformat(timespec="seconds")
                self.attempted_session = session
                Thread(target=self.refresh, args=(session,), daemon=True).start()
            quoted = self.values["live-flow"].get("time", "")
            freshness = quote_freshness(quoted, when)
            state = "snapshot" if not self.fetched_at else ("cached" if self.error else "live")
            status = {
                "state": state,
                "revision": self.revision,
                "refreshing": self.refreshing,
                "stale": state != "live" or freshness in {"stale", "awaiting"},
                "session_phase": phase,
                "quote_freshness": freshness,
                "trade_date": self.values["live-flow"]["date"],
                "quote_time": quoted,
                "turnover_time": self.values["live-turnover"].get("time"),
                **self.coverage,
                "market_hours": market_hours(when),
                "checked_at": self.attempted_at,
                "fetched_at": self.fetched_at,
                "next_poll_seconds": 2 if self.refreshing else max(1, int(self.next_check - monotonic()) + 1),
                "error": self.error or None,
            }
            return {**self.values, "_meta": status} if include_quotes else status

    def refresh(self, session):
        try:
            with self.lock:
                previous = self.values
                last_minute_fetch = self.last_minutes
            jobs = [
                ("live-turnover", api("live-turnover"), ["date", "items", "aggregate"]),
                ("live-flow", api("live-flow"), ["date", "items", "time"]),
                ("dashboard", api("dashboard"), ["trade_date", "etfs", "summary"]),
            ]
            with ThreadPoolExecutor(max_workers=6) as executor:
                updated = dict(executor.map(read_resource, jobs))
                date = updated["live-flow"]["date"]
                flow_stamp = updated["live-flow"]["time"]
                turn = updated["live-turnover"]
                disclosed = updated["dashboard"]["trade_date"]
                if (not isinstance(date, str) or not re.fullmatch(r"\d{8}", date) or turn["date"] != date
                        or not re.fullmatch(r"\d{8}", disclosed) or disclosed > date):
                    raise ValueError("各行情源交易日尚未对齐")
                if not isinstance(flow_stamp, str) or not re.fullmatch(date + r"\d{6}", flow_stamp):
                    raise ValueError("报价时间无效")
                if flow_stamp < previous["live-flow"]["time"]:
                    raise ValueError("行情时间早于已有数据")
                if (date, turn["time"]) < (previous["live-turnover"]["date"], previous["live-turnover"]["time"]):
                    raise ValueError("成交曲线时刻早于已有数据")
                if not turn["aggregate"].get("today") or not turn["aggregate"].get("previous"):
                    raise ValueError("两日累计成交数据不完整")

                names = {r["code"]: r["name"] for r in updated["dashboard"]["etfs"]}
                for row in updated["live-flow"]["items"]:
                    if "\ufffd" in row.get("name", ""):
                        row["name"] = names[row["code"]]

                tickers = ticker_set(turn)
                change_day = date != previous["live-flow"]["date"]
                get_minutes = self.minute_session != session or change_day or set(tickers) != set(previous["minutes"]) or monotonic() - last_minute_fetch >= 55 or not self.fetched_at
                if get_minutes:
                    updated["minutes"] = dict(executor.map(read_resource, minute_jobs(tickers)))
                    for ticker, response in updated["minutes"].items():
                        series = response["data"][ticker]["data"]
                        if series.get("date") != date or not series.get("data"):
                            raise ValueError(f"{ticker} 分时交易日尚未对齐")
                else:
                    updated["minutes"] = previous["minutes"]
                etfs = [ticker for ticker in tickers if ticker != "sh000001"]
                if history_ready(previous["days"], date, etfs):
                    updated["days"] = previous["days"]
                else:
                    updated["days"] = dict(executor.map(read_resource, history_jobs(etfs)))
                    if not history_ready(updated["days"], date, etfs):
                        raise ValueError("历史基线尚未切换到当前交易日")

            stats = coverage(updated)
            with self.lock:
                self.values = updated
                self.coverage = stats
                self.revision += 1
                self.fetched_at = now().isoformat(timespec="seconds")
                self.error = ""
                self.failures = 0
                if get_minutes:
                    self.last_minutes = monotonic()
                    self.minute_session = session
        except Exception as exc:
            with self.lock:
                self.error = str(exc) or type(exc).__name__
                self.failures += 1
        finally:
            with self.lock:
                if self.failures:
                    delay = min(300, 5 * 2 ** min(self.failures - 1, 6))
                else:
                    delay = 20 if market_hours(now()) else 300
                self.next_check = monotonic() + delay
                self.refreshing = False


class Handler(CommunityMixin, BaseHTTPRequestHandler):
    def do_GET(self):
        if self.community_get():
            return
        path = urlsplit(self.path).path
        try:
            if path in ("/live/status", "/live/quotes"):
                result = self.server.quotes.snapshot(path == "/live/quotes")
                content = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
                self.send_body(content, "application/json; charset=utf-8")
            elif path == "/live/reference-home":
                with self.server.reference_lock:
                    if monotonic() >= self.server.reference_expiry:
                        self.server.reference_batch = collect_reference()
                        self.server.reference_expiry = monotonic() + (20 if market_hours(now()) else 300)
                    content = json.dumps(self.server.reference_batch, ensure_ascii=False, allow_nan=False).encode("utf-8")
                self.send_body(content, "application/json; charset=utf-8")
            elif path in ("/", "/index.html"):
                self.send_body((ROOT / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif path == "/apple-touch-icon.png":
                self.send_body((ROOT / "src" / "assets" / "apple-touch-icon.png").read_bytes(), "image/png")
            elif path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
            else:
                self.send_error(404)
        except (ConnectionResetError, BrokenPipeError):
            pass
        except (OSError, RuntimeError, ValueError, KeyError) as exc:
            self.send_error(503, "File unavailable")
            self.log_error("%s", exc)

    def send_body(self, body, content_type):
        accepts_gzip = any(part.strip().split(";", 1)[0] == "gzip" for part in self.headers.get("Accept-Encoding", "").split(","))
        zipped = len(body) > 4096 and accepts_gzip
        if zipped:
            body = gzip.compress(body, compresslevel=2)
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Accept-Encoding")
        if zipped:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(body)


def main():
    parser = ArgumentParser(description="在本机查看 ETF 行情，浏览器首次访问后自动联网更新。")
    parser.add_argument("--port", type=int, default=8765, help="本机端口，默认 8765")
    args = parser.parse_args()
    cache = QuoteCache()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.quotes = cache
        server.reference_lock = Lock()
        server.reference_expiry = 0
        print(f"http://127.0.0.1:{server.server_port}/  （Ctrl+C 停止）", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
