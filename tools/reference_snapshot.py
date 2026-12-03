"""Publish a timestamped sample of the public numbers used by the reference home."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from refresh_snapshots import api, QUOTE, SYMBOL, read_resource


def collect(with_minutes=False):
    requests = [
        ("dashboard", api("dashboard"), ["trade_date", "summary", "latest_share_coverage"]),
        ("flow", api("live-flow"), ["date", "time", "items", "amount_yi", "buy_yi", "sell_yi", "net_yi"]),
        ("volume", api("market-volume"), ["date", "time", "predicted_yi"]),
        ("turnover", api("live-turnover"), ["date", "time", "aggregate", "items", "default_codes"]),
    ]
    with ThreadPoolExecutor(max_workers=4) as executor:
        batch = dict(executor.map(read_resource, requests))
    board, flow = batch["dashboard"], batch["flow"]
    core = {row["code"] for row in board["etfs"] if row["group"] == "core"}
    if not core or len(core) != flow["core_count"] or not flow["time"].startswith(flow["date"]):
        raise ValueError("参考批次的基金范围或报价时间不完整")
    if with_minutes:
        tickers = {row["tcode"] for row in board["etfs"] if row["code"] in core} | {"sh000001"}
        if not all(SYMBOL.fullmatch(ticker) for ticker in tickers):
            raise ValueError("参考池分时代码无效")
        jobs = [(t, f"{QUOTE}/minute/query?code={t}", ["data"]) for t in sorted(tickers)]
        with ThreadPoolExecutor(max_workers=4) as executor:
            batch["minutes"] = {t: r for t, r in executor.map(read_resource, jobs)
                                if r["data"].get(t, {}).get("data", {}).get("date") == flow["date"]}
    batch["dashboard"] = {k: board.get(k) for k in ("trade_date", "summary", "latest_share_coverage", "latest_run", "generated_at", "prev_share_date")}
    batch["fetchedAt"] = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    return batch


if __name__ == "__main__":
    target = Path(sys.argv[1])
    if "--fallback-url" in sys.argv:
        fallback = json.loads(target.read_text(encoding="utf-8"))
        url = sys.argv[sys.argv.index("--fallback-url") + 1]
        try:
            with urlopen(Request(url, headers={"User-Agent": "ETF-Observatory/1.0"}), timeout=25) as resp:
                prior = json.load(resp)
            if prior.get("turnover") and prior["flow"]["time"] >= fallback["flow"]["time"]:
                fallback = prior
        except (OSError, ValueError, KeyError) as exc:
            if not isinstance(exc, HTTPError) or exc.code != 404:
                print(f"Previous reference sample unavailable: {exc}", file=sys.stderr)
        try:
            fresh = collect()
            batch = fresh if fresh["flow"]["time"] >= fallback["flow"]["time"] else fallback
        except (OSError, RuntimeError, ValueError, KeyError) as exc:
            print(f"Reference unavailable. Retaining the dated sample: {exc}", file=sys.stderr)
            batch = fallback
    else:
        batch = collect(with_minutes="--with-minutes" in sys.argv[2:])
    tmp = target.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(batch, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    tmp.replace(target)
    print(f"Reference quote {batch['flow']['time']}, {batch['flow']['core_count']} core ETFs")
