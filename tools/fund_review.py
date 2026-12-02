"""Preserve per-fund close quotes and published daily flow estimates by trade date."""
import json
import math
import re
import sys
from pathlib import Path

DATE = re.compile(r"[0-9]{8}")
CODE = re.compile(r"[0-9]{6}")
BLOCK = re.compile(r'<script type="application/json" id="snapshot">(.*?)</script>', re.S)


def finite(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def join(*archives):
    days = {}
    for archive in archives:
        for date, rows in (archive or {}).items():
            if not DATE.fullmatch(date):
                raise ValueError("Invalid review trade date")
            day = days.setdefault(date, {})
            for code, sources in rows.items():
                if not CODE.fullmatch(code):
                    raise ValueError("Invalid review fund code")
                row = day.setdefault(code, {})
                if "reported" in sources:
                    row["reported"] = sources["reported"]
                if "share" in sources:
                    row["share"] = sources["share"]
                close = sources.get("close")
                if close and ("close" not in row or close[0] >= row["close"][0]):
                    row["close"] = close
    return days


def published(detail):
    day = detail.get("date", "")
    if not DATE.fullmatch(day):
        return {}
    result = {}
    for item in detail["items"]:
        pair = [item.get("active_buy_yi"), item.get("active_sell_yi")]
        if all(finite(value) for value in pair):
            result[item["code"]] = {"reported": pair}
    return {day: result}


def closing(flow, core):
    day, result = flow.get("date", ""), {}
    if not DATE.fullmatch(day):
        return {}
    for item in flow.get("items", []):
        stamp, code = str(item.get("ts", "")), item["code"]
        if (code not in core or item.get("date") != day or not re.fullmatch(day + r"[0-9]{6}", stamp)
                or not "150000" <= stamp[8:] <= "235959"):
            continue
        fields = [item.get(k) for k in ("amount_yi", "outer_lots", "inner_lots")]
        if all(finite(value) for value in fields) and fields[1] + fields[2] > 0:
            result[code] = {"close": [stamp, *fields]}
    return {day: result} if result else {}


def with_disclosures(archive, data):
    """Keep the original signed share change and closing price after disclosure."""
    funds = data.get("funds") or {k.split("/", 1)[1]: v for k, v in data.items() if k.startswith("funds/")}
    core = {f["code"] for f in data["dashboard"]["etfs"] if f["group"] == "core"}
    for code, fund in funds.items():
        if code not in core:
            continue
        for point in fund.get("points", []):
            day = point.get("date")
            delta, price = point.get("delta_yi"), point.get("rep_price")
            if (day in archive and type(delta) in (int, float) and math.isfinite(delta)
                    and finite(price) and price > 0):
                archive[day].setdefault(code, {})["share"] = [delta, price]
    return archive


def observed(data):
    core = {row["code"] for row in data["dashboard"]["etfs"] if row["group"] == "core"}
    details = [published(value) for key, value in data.items() if re.fullmatch(r"flow-detail-[0-9]{8}", key)]
    return with_disclosures(join(data.get("fund-review", {}), *details, closing(data["live-flow"], core)), data)


def unpack(html):
    match = BLOCK.search(html)
    if match is None:
        raise ValueError("Missing embedded snapshot")
    return match, json.loads(match[1])


def preserve(site, prior, refreshed):
    html = site.read_text(encoding="utf-8")
    match, current = unpack(html)
    _, previous = unpack(prior.read_text(encoding="utf-8"))

    def dates(data):
        return data["dashboard"]["trade_date"], data["flow-overview"]["as_of_date"]

    current_dates, previous_dates = dates(current), dates(previous)
    regresses = any(a < b for a, b in zip(current_dates, previous_dates))
    if regresses and refreshed:
        raise ValueError(f"History regressed from {previous_dates} to {current_dates}")
    keep_previous = regresses or (current_dates == previous_dates and
                                  current["dashboard"]["generated_at"] < previous["dashboard"]["generated_at"])
    if keep_previous:
        retained = {**current, **previous, "methods": current["methods"]}
        retained["fund-review"] = join(observed(current), observed(previous))
    else:
        retained = current
        retained["fund-review"] = join(observed(previous), observed(current))
    with_disclosures(retained["fund-review"], retained)
    payload = json.dumps(retained, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    tmp = site.with_suffix(".html.tmp")
    tmp.write_text(html[:match.start(1)] + payload.replace("<", "\\u003c") + html[match.end(1):], encoding="utf-8")
    tmp.replace(site)
    print(f"Publishing quote/share dates {dates(retained)}, archived flow dates {len(retained['fund-review'])}")


if __name__ == "__main__":
    preserve(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3] == "true")
