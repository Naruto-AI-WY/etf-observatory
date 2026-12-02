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

CHINA = timezone(timedelta(hours=8))
QUOTE_KEYS = ("live-turnover", "live-flow", "dashboard")


def now():
    return datetime.now(CHINA)


def market_hours(when):
    hhmm = when.strftime("%H%M")
    return when.weekday() < 5 and ("0915" <= hhmm <= "1130" or "1300" <= hhmm <= "1505")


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


def history_jobs():
    return [(t, f"{HISTORY}/day/query?code={t}", ["data"]) for t in MONITOR]


def history_ready(data, date):
    for ticker in MONITOR:
        history = data.get(ticker, {}).get("data", {}).get(ticker, {}).get("data", [])
        # Today's row anchors the prior sessions to the new trading day.
        # Recently listed funds may have fewer than four complete prior days.
        if not any(day.get("date") == date for day in history):
            return False
    return True


def quote_stale(timestamp, checking):
    try:
        quoted = datetime.strptime(timestamp, "%Y%m%d%H%M%S").replace(tzinfo=CHINA)
    except (TypeError, ValueError):
        return True
    if market_hours(checking):
        return (checking - quoted).total_seconds() > 300
    expected = checking.date()
    if checking.time().hour < 9 or checking.strftime("%H%M") < "0915":
        expected -= timedelta(days=1)
    while expected.weekday() > 4:
        expected -= timedelta(days=1)
    return quoted.date() < expected


class QuoteCache:
    def __init__(self):
        self.values = read_snapshot()
        self.lock = Lock()
        self.refreshing = False
        self.revision = 0
        self.attempted_at = None
        self.fetched_at = None
        self.error = ""
        self.failures = 0
        self.next_check = 0.0
        self.last_minutes = 0.0

    def snapshot(self, include_quotes):
        with self.lock:
            if not self.refreshing and monotonic() >= self.next_check:
                self.refreshing = True
                self.attempted_at = now().isoformat(timespec="seconds")
                Thread(target=self.refresh, daemon=True).start()
            when = now()
            quoted = self.values["live-flow"].get("time", "")
            minutes = self.values["minutes"].get("sh000001", {}).get("data", {}).get("sh000001", {}).get("data", {})
            minute_rows = minutes.get("data", [])
            state = "snapshot" if not self.fetched_at else ("cached" if self.error else "live")
            status = {
                "state": state,
                "revision": self.revision,
                "refreshing": self.refreshing,
                "stale": state != "live" or quote_stale(quoted, when),
                "trade_date": self.values["live-flow"]["date"],
                "quote_time": quoted,
                "turnover_time": self.values["live-turnover"].get("time"),
                "minute_date": minutes.get("date"),
                "minute_time": minute_rows[-1].split()[0] if minute_rows else None,
                "market_hours": market_hours(when),
                "checked_at": self.attempted_at,
                "fetched_at": self.fetched_at,
                "next_poll_seconds": 2 if self.refreshing else max(1, int(self.next_check - monotonic()) + 1),
                "error": self.error or None,
            }
            return {**self.values, "_meta": status} if include_quotes else status

    def refresh(self):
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
                if not isinstance(date, str) or not re.fullmatch(r"\d{8}", date) or turn["date"] != date or updated["dashboard"]["trade_date"] != date:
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
                get_minutes = change_day or set(tickers) != set(previous["minutes"]) or monotonic() - last_minute_fetch >= 55 or not self.fetched_at
                if get_minutes:
                    updated["minutes"] = dict(executor.map(read_resource, minute_jobs(tickers)))
                    for ticker, response in updated["minutes"].items():
                        series = response["data"][ticker]["data"]
                        if series.get("date") != date or not series.get("data"):
                            raise ValueError(f"{ticker} 分时交易日尚未对齐")
                else:
                    updated["minutes"] = previous["minutes"]
                if history_ready(previous["days"], date):
                    updated["days"] = previous["days"]
                else:
                    updated["days"] = dict(executor.map(read_resource, history_jobs()))
                    if not history_ready(updated["days"], date):
                        raise ValueError("历史基线尚未切换到当前交易日")

            with self.lock:
                self.values = updated
                self.revision += 1
                self.fetched_at = now().isoformat(timespec="seconds")
                self.error = ""
                self.failures = 0
                if get_minutes:
                    self.last_minutes = monotonic()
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


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        try:
            if path in ("/live/status", "/live/quotes"):
                result = self.server.quotes.snapshot(path == "/live/quotes")
                content = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
                self.send_body(content, "application/json; charset=utf-8")
            elif path in ("/", "/index.html"):
                self.send_body((ROOT / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
            else:
                self.send_error(404)
        except (ConnectionResetError, BrokenPipeError):
            pass
        except OSError as exc:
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
        print(f"http://127.0.0.1:{server.server_port}/#etf-turnover  （Ctrl+C 停止）", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
