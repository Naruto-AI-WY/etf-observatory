"""Maintain compact, dated facts from the reference site's public share-detail endpoint."""
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import argparse
import json
import math
import os
import re
import time


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SOURCE = "https://dog.etftrack.cc.cd"
FIELDS = ["code", "delta_yi", "buy_amount_yi", "sell_amount_yi", "active_buy_yi",
          "active_sell_yi", "volume_yi", "amount_yi"]


def compact(day, payload):
    rows = payload["items"]
    codes = [str(item.get("code", "")) for item in rows]
    if payload.get("date") != day or not codes or len(set(codes)) != len(codes):
        raise ValueError("无效明细日期或重复基金")
    if not all(re.fullmatch(r"\d{6}", code) for code in codes):
        raise ValueError("无效基金代码")
    values = [[item["code"], *(item.get(k) for k in FIELDS[1:])] for item in rows]
    if any(v is not None and (not isinstance(v, (float, int)) or not math.isfinite(v))
           for row in values for v in row[1:]):
        raise ValueError("明细数值无效")
    return {"core_count": payload["core_count"], "basket_count": payload["basket_count"],
            "fallback_count": payload.get("fallback_count", 0), "rows": values}


def fetch(day):
    url = f"{SOURCE}/api/flow-detail?date={day}&v=3&_fresh={int(time.time())//300}"
    request = Request(url, headers={"User-Agent": "ETF-Observatory/1.0", "Referer": SOURCE + "/",
                                    "Accept": "application/json"})
    with urlopen(request, timeout=12) as response:
        if response.headers.get("X-Data-Stale") == "1":
            raise ValueError("数据源降级")
        return compact(day, json.load(response))


def update(pool, file, recent, checkpoint=None):
    archive = json.loads(file.read_text("utf-8")) if file.exists() else {"fields": FIELDS, "dates": {}}
    if archive.get("fields") != FIELDS or not isinstance(archive.get("dates"), dict):
        raise ValueError("明细归档格式不匹配")
    dates = archive["dates"]
    requested = {r["date"] for r in pool if re.fullmatch(r"\d{8}", r.get("date", "")) and r.get("delta_yi") is not None}
    for payload in recent:
        if payload.get("date") in requested and payload.get("items"):
            dates[payload["date"]] = compact(payload["date"], payload)
    missing = iter(sorted(requested - dates.keys(), reverse=True))
    processed = 0
    with ThreadPoolExecutor(max_workers=3) as executor:
        pending = {}
        limited = False
        while True:
            while not limited and len(pending) < 3:
                day = next(missing, None)
                if day is None:
                    break
                pending[executor.submit(fetch, day)] = day
                time.sleep(0.25)
            if not pending:
                break
            done, _ = wait(pending, return_when=FIRST_COMPLETED)
            for future in done:
                day = pending.pop(future)
                try:
                    dates[day] = future.result()
                except HTTPError as exc:
                    limited = limited or exc.code == 429
                    print(f"{day} 明细暂缺，HTTP {exc.code}", flush=True)
                except (OSError, ValueError, KeyError, TypeError) as exc:
                    print(f"{day} 明细暂缺，{exc}", flush=True)
                processed += 1
                if checkpoint and processed % 30 == 0:
                    checkpoint(archive)
                    print(f"已保存 {len(requested & dates.keys())}/{len(requested)} 个交易日", flush=True)
    archive["dates"] = dict(sorted(dates.items()))
    return archive


def save(file, data):
    with NamedTemporaryFile("w", encoding="utf-8", delete=False, dir=file.parent) as fp:
        json.dump(data, fp, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    os.replace(fp.name, file)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--restore", metavar="URL", help="Merge the previously published date archive before the next update.")
    args = parser.parse_args()
    output = DATA / "share-detail-history.json"
    if args.restore:
        try:
            with urlopen(Request(args.restore, headers={"User-Agent": "ETF-Observatory/1.0"}), timeout=45) as response:
                previous = json.load(response)
        except HTTPError as exc:
            if exc.code == 404:
                return
            raise
        current = json.loads(output.read_text("utf-8")) if output.exists() else {"fields": FIELDS, "dates": {}}
        if previous.get("fields") != FIELDS or not isinstance(previous.get("dates"), dict):
            raise ValueError("已发布明细归档格式不匹配")
        for day, entry in previous["dates"].items():
            if day not in current["dates"] or entry["core_count"] >= current["dates"][day]["core_count"]:
                current["dates"][day] = entry
        save(output, current)
        print(f"已恢复 {len(current['dates'])} 天份额明细。")
        return
    pool = json.loads((DATA / "dashboard.json").read_text("utf-8"))["history"]["pool"]
    recent = [json.loads(file.read_text("utf-8")) for file in DATA.glob("flow-detail-*.json")]
    archive = update(pool, output, recent, lambda data: save(output, data))
    save(output, archive)
    print(f"已保存 {len(archive['dates'])} 天明细。")


if __name__ == "__main__":
    main()
