"""Refresh the local ETF snapshot from resources used by the reference page.

Python 3.9+, standard library only. Run from any directory. All network reads
and cross-source checks finish before an existing JSON file is replaced.
"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from email.utils import parsedate_to_datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import gzip
import json
import os
import re
import shutil
import sys
import time

from fund_review import join, observed, published, with_disclosures
from share_detail_history import update as update_share_history

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SITE = "https://dog.etftrack.cc.cd"
QUOTE = "https://ifzq.gtimg.cn/appstock/app"
HISTORY = "https://web.ifzq.gtimg.cn/appstock/app"
GOLD = "https://xaus.com/api/v1"
MONITOR = (
    "sh588000", "sz159915", "sz159919", "sh510500", "sh510300", "sh512100",
    "sh563220", "sz159949", "sz159353", "sh510330", "sz159977", "sh510050",
)
INDEXES = ("sz399006", "sh000688", "sh000300", "sh000016", "sh000905", "sh000852", "sh000510")
DATE = re.compile(r"\d{8}")
SYMBOL = re.compile(r"(sh|sz)\d{6}")
reference_lock = Lock()
next_reference_request = 0.0


def wait_for_reference():
    global next_reference_request
    while True:
        with reference_lock:
            now = time.monotonic()
            delay = next_reference_request - now
            if delay <= 0:
                next_reference_request = now + 1.25
                return
        time.sleep(delay)


def reference_cooldown(header):
    global next_reference_request
    try:
        seconds = int(header)
    except (TypeError, ValueError):
        try:
            seconds = parsedate_to_datetime(header).timestamp() - time.time()
        except (TypeError, ValueError, OverflowError):
            seconds = 60
    with reference_lock:
        next_reference_request = max(next_reference_request, time.monotonic() + max(1, seconds))


def api(endpoint, **params):
    return f"{SITE}/api/{endpoint}" + ("?" + urlencode(params) if params else "")


def read_resource(job):
    name, url, fields = job
    headers = {"User-Agent": "ETF-Tracker-Local/1.0", "Accept-Encoding": "gzip"}
    reference = url.startswith(SITE + "/api/")
    for attempt in range(2):
        if reference:
            wait_for_reference()
        try:
            with urlopen(Request(url, headers=headers), timeout=20) as response:
                content = response.read()
                if response.headers.get("Content-Encoding", "").lower() == "gzip":
                    content = gzip.decompress(content)
                if response.headers.get("X-Data-Stale") == "1":
                    raise ValueError("行情源返回缓存降级标记")
            obj = json.loads(content.decode("utf-8-sig"))
            if not isinstance(obj, dict) or obj.get("error") or obj.get("code", 0) != 0:
                raise ValueError("行情源返回错误对象")
            if any(obj.get(k) is None or obj[k] == [] or obj[k] == {} for k in fields):
                raise ValueError("缺少所需数据 " + ", ".join(fields))
            return name, obj
        except (OSError, ValueError) as exc:
            if reference and isinstance(exc, HTTPError) and exc.code == 429:
                reference_cooldown(exc.headers.get("Retry-After"))
            if attempt:
                raise RuntimeError(f"{name} 读取失败（{exc}）") from exc
            time.sleep(0.5)


def base_resources():
    jobs = [
        ("dashboard", api("dashboard"), ["trade_date", "etfs", "history", "summary"]),
        ("live-turnover", api("live-turnover"), ["date", "items", "aggregate", "default_codes"]),
        ("live-flow", api("live-flow"), ["date", "items", "amount_yi"]),
        ("flow-overview", api("flow-overview"), ["as_of_date", "etfs", "metrics"]),
        ("market-volume", api("market-volume"), ["date", "points", "markets"]),
        ("market-history", api("market-history"), ["bias", "margin", "exchanges"]),
        ("margin-liquidity", api("margin-liquidity"), ["margin"]),
        ("recovery-preview", api("recovery-preview"), ["pool", "pool_holdings", "groups", "sessions"]),
        ("tips-rate", api("tips-rate"), ["points"]),
        ("shanghai-index", api("shanghai-index"), ["rows"]),
        ("futures-20", api("futures-position-rank", days=20), ["as_of", "index", "bond"]),
        ("shares-创业板指", api("index-shares", group="创业板指"), ["groups", "group", "etfs", "points"]),
    ]
    for days in (20, 60, 120, 240):
        jobs.append((f"pool-stats-{days}", api("pool-stats", days=days), ["rows"]))
    for period in ("this", "924"):
        jobs.append((f"pnl-{period}", api("national-team-pnl", round=period), ["points", "latest"]))
    for code in INDEXES:
        jobs.append((f"index-{code}", api("index-quote", code=code), ["symbol", "rows"]))
    for label, route, fields in [
        ("spot", "spot?currency=CNY&unit=gram&compact=1", ["spot_usd_oz", "updated_at"]),
        ("intraday", "intraday?symbol=xau&hours=24", ["points"]),
        ("day", "chart?symbol=xau&range=2y&interval=1d", ["points"]),
        ("month", "chart?symbol=xau&range=10y&interval=1mo", ["points"]),
    ]:
        jobs.append((f"gold-{label}", f"{GOLD}/{route}", fields))
    return jobs


def shares_job(group, code=None):
    if not re.fullmatch(r"[\u3400-\u9fffA-Za-z0-9]{1,40}", group):
        raise ValueError("基金分组名称无效")
    if code is None:
        return "shares-" + group, api("index-shares", group=group), ["group", "etfs", "points"]
    if not re.fullmatch(r"\d{6}", code):
        raise ValueError("基金代码无效")
    return "funds/" + code, api("index-shares", group=group, codes=code), ["selected_codes", "points", "rep_code"]


def disclosure_pair(stats, known, coverage=None):
    rows = sorted(stats["rows"], key=lambda r: r["date"], reverse=True)
    coverage = coverage or stats.get("coverage") or {}

    def eligible(row):
        return (row["coverage_count"] == row["basket_count"] > 0 and not row.get("fallback_count")
                and all(isinstance(row.get(k), (float, int)) for k in ("buy_amount_yi", "sell_amount_yi"))
                and (coverage.get("date") != row["date"] or
                     (coverage.get("covered") == coverage.get("basket") and not coverage.get("fallback"))))

    def detail(day):
        if known["date"] == day:
            return known
        return read_resource((day, api("flow-detail", date=day, v=3), ["date", "items"]))[1]

    for i, row in enumerate(rows):
        if not eligible(row):
            continue
        try:
            current = detail(row["date"])
        except (RuntimeError, OSError, ValueError) as exc:
            print(f"跳过未取得明细的披露日 {row['date']}：{exc}", file=sys.stderr)
            continue
        if (current["date"] != row["date"] or current["core_count"] != current["basket_count"]
                or len(current["items"]) != current["basket_count"] or current.get("fallback_count")
                or any(item.get("delta_yi") is None for item in current["items"])
                or any(current.get(side+"_amount_coverage") != current.get(side+"_count") for side in ("buy","sell"))):
            continue
        prior = rows[i+1] if i+1 < len(rows) else None
        try:
            previous = detail(prior["date"]) if prior and eligible(prior) else None
        except (RuntimeError, OSError, ValueError) as exc:
            print(f"上交易日明细暂不可用：{exc}", file=sys.stderr)
            previous = None
        return {"current": current, "previous": previous if previous and previous["date"] == prior["date"] else None,
                "latest_date": rows[0]["date"]}
    return {"current": None, "previous": None, "latest_date": rows[0]["date"] if rows else None}


def collect():
    with ThreadPoolExecutor(max_workers=4) as executor:
        records = dict(executor.map(read_resource, base_resources()))
        turn = records["live-turnover"]
        current = records["live-flow"]["date"]
        disclosed = records["dashboard"]["trade_date"]
        if (not DATE.fullmatch(current) or not DATE.fullmatch(disclosed) or disclosed > current
                or turn["date"] != current):
            raise ValueError("实时成交与主动买卖的交易日期不一致，或披露快照日期超前")
        if len(turn["items"]) == 0 or not turn["aggregate"].get("today") or not turn["aggregate"].get("previous"):
            raise ValueError("两日累计成交曲线不完整")
        etfs = sorted(set(MONITOR) | {r["tcode"] for r in turn["items"]})
        tickers = [*etfs, "sh000001"]
        if any(not SYMBOL.fullmatch(t) for t in tickers):
            raise ValueError("分时行情标的代码无效")
        jobs = []
        for ticker in tickers:
            jobs.append((f"minutes/{ticker}", f"{QUOTE}/minute/query?code={ticker}", ["data"]))
        for ticker in etfs:
            jobs.append((f"days/{ticker}", f"{HISTORY}/day/query?code={ticker}", ["data"]))
        groups = [r["index_name"] for r in records["shares-创业板指"]["groups"]]
        jobs.extend(shares_job(g) for g in groups if g != "创业板指")
        last = records["flow-overview"]["as_of_date"]
        if not DATE.fullmatch(last):
            raise ValueError("份额数据日期无效")
        jobs.append((f"flow-detail-{last}", api("flow-detail", date=last, v=3), ["date", "items"]))
        records.update(executor.map(read_resource, jobs))
        records["flow-comparison"] = disclosure_pair(records["pool-stats-20"], records["flow-detail-"+last],
                                                     records["dashboard"].get("latest_share_coverage"))
        fund_requests = [shares_job(g, f["code"]) for g in groups for f in records["shares-" + g]["etfs"]]
        records.update(executor.map(read_resource, fund_requests))

    names = {r["code"]: r["name"] for r in records["dashboard"]["etfs"]}
    for row in records["live-flow"]["items"]:
        if "\ufffd" in (row.get("name") or ""):
            row["name"] = names[row["code"]]
    for ticker in tickers:
        entry = records["minutes/" + ticker]["data"][ticker]
        if entry["data"]["date"] != current or not entry["data"].get("data"):
            raise ValueError(f"{ticker} 的分时数据缺失或日期不匹配")
    for ticker in etfs:
        history = records["days/" + ticker]["data"][ticker]["data"]
        if not any(r["date"] < current and r["data"] for r in history):
            raise ValueError(f"{ticker} 缺少往日分钟历史")
    for key, _, _ in fund_requests:
        code = key.split("/")[1]
        if records[key].get("rep_code") != code or records[key].get("selected_codes") != [code]:
            raise ValueError(f"{code} 的代表基金与份额标的不一致")
    if (DATA / "dashboard.json").exists():
        previous = json.loads((DATA / "dashboard.json").read_text(encoding="utf-8")).get("trade_date", "")
        if previous > current:
            raise ValueError("行情源的交易日早于已有快照")
    archive_path = DATA / "fund-review.json"
    archive = json.loads(archive_path.read_text(encoding="utf-8")) if archive_path.exists() else {}
    archive = join(archive, observed(records))
    # Revisit recent dated disclosures to catch missed closes and partial uploads.
    # A missing optional backfill should not suppress a fresh, verified daily snapshot.
    core = {f["code"] for f in records["dashboard"]["etfs"] if f["group"] == "core"}
    recent = records["flow-overview"].get("recent_dates", [])
    missing = [day for day in recent if DATE.fullmatch(day) and day != last and
               not all("reported" in archive.get(day, {}).get(code, {}) for code in core)]
    def backfill(day):
        try:
            _, detail = read_resource((day, api("flow-detail", date=day, v=3), ["date", "items"]))
            if detail["date"] != day:
                raise ValueError("返回交易日不符")
            return published(detail)
        except (RuntimeError, ValueError, KeyError, TypeError) as exc:
            print(f"逐只主动买卖历史 {day} 暂未补齐：{exc}", file=sys.stderr)
            return {}
    with ThreadPoolExecutor(max_workers=3) as executor:
        records["fund-review"] = with_disclosures(join(archive, *executor.map(backfill, missing)), records)
    records["share-detail-history"] = update_share_history(
        records["dashboard"]["history"]["pool"], DATA / "share-detail-history.json",
        [records[f"flow-detail-{last}"]],
    )
    return records


@contextmanager
def exclusive_refresh():
    # The OS releases the lock if the process is interrupted.
    DATA.mkdir(parents=True, exist_ok=True)
    with (DATA / ".refresh.lock").open("a+b") as lock:
        lock.seek(0)
        if os.name == "nt":
            import msvcrt
            if lock.read(1) == b"":
                lock.write(b"0")
                lock.flush()
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def save(records):
    # Existing snapshots remain readable until each replacement is complete.
    with TemporaryDirectory(dir=ROOT, prefix=".etf-refresh-") as temp:
        stage = Path(temp)
        for name, obj in records.items():
            path = stage / "new" / (name + ".json")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")

        replaced = []
        try:
            for name in records:
                relative = Path(name + ".json")
                target = DATA / relative
                backup = stage / "old" / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.exists():
                    backup.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(target, backup)
                os.replace(stage / "new" / relative, target)
                replaced.append((target, backup))
        except BaseException:
            for target, backup in reversed(replaced):
                if backup.exists():
                    os.replace(backup, target)
                else:
                    target.unlink()
            raise


def main():
    try:
        with exclusive_refresh():
            print("正在读取公开行情、份额历史与指数…", flush=True)
            records = collect()
            save(records)
        print(f"已写入 {len(records)} 个行情文件，行情交易日 {records['live-flow']['date']}。")
        return 0
    except (OSError, RuntimeError, ValueError, KeyError, TypeError) as exc:
        print(f"刷新未完成，保留已有行情。{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
