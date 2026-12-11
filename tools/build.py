"""Build the self-contained dashboard using only the Python standard library."""
import json
import base64
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
DATA = ROOT / "data"
out = ROOT / "index.html"


def read_json(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))


def combined(filenames):
    return "\n\n".join((SRC / name).read_text(encoding="utf-8") for name in filenames)


def build():
    snapshot = {f.stem: read_json(f) for f in sorted(DATA.glob("*.json"))}
    for directory in ("minutes", "days", "funds"):
        snapshot[directory] = {
            f.stem: read_json(f) for f in sorted((DATA / directory).glob("*.json"))
        }
    snapshot["methods"] = read_json(SRC / "methods.json")
    payload = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    html = (SRC / "index.html").read_text(encoding="utf-8")
    def image_uri(match):
        name = match.group(1)
        subtype = name.rsplit(".", 1)[1]
        data = base64.b64encode((SRC / "assets" / name).read_bytes()).decode("ascii")
        return f"data:image/{subtype};base64,{data}"
    html = re.sub(r"\{\{asset:([\w.-]+)\}\}", image_uri, html)
    html = html.replace("/* STYLES */", combined(["style.css", "minutes.css", "reference-margin.css", "reference-home.css", "community.css"]))
    html = html.replace("/* CODE */", combined(["strategy.js", "minutes.js", "charts.js", "extras.js", "public-feed.js", "session-banner.js",
                                               "turnover-analysis.js", "fund-review.js", "reference-home-data.js",
                                               "reference-home.js", "reference-margin.js", "reference-gold.js", "liquidity.js", "distributions.js",
                                               "reference-bias.js", "reference-futures.js", "reference-share-detail.js",
                                               "reference-group.js", "reference-details.js", "daily-shares.js", "community.js", "page-nav.js", "app.js"]))
    html = html.replace("/* DATA */", payload.replace("<", "\\u003c"))
    tmp = out.with_suffix(".html.tmp")
    tmp.write_text(html, encoding="utf-8")
    tmp.replace(out)
    print(f"Built {out.name} ({out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()
