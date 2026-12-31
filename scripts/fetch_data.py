#!/usr/bin/env python3
"""מושך סדרות סגירה יומיות מ-Yahoo Finance (חינמי) וכותב data/<symbol>.json.
רץ ב-GitHub Actions (יומי + ידני) או מקומית: python3 scripts/fetch_data.py
הערה: מניות ת"א מגיעות ב-ILA (אגורות) — מומרות לש"ח (ILS) בחלוקה ב-100.
"""
import json, os, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")

def fetch(symbol):
    q = urllib.parse.quote(symbol, safe="")
    p2 = int(time.time()); p1 = p2 - 15 * 365 * 86400  # 15 שנה יומי (range=max מחזיר חודשי)
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{q}?period1={p1}&period2={p2}&interval=1d"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    res = d["chart"]["result"][0]
    meta = res["meta"]
    ts = res.get("timestamp") or []
    closes = res["indicators"]["quote"][0].get("close") or []
    adj = (res["indicators"].get("adjclose") or [{}])[0].get("adjclose")
    series = adj if adj and any(v is not None for v in adj) else closes
    currency = meta.get("currency") or "USD"
    factor = 0.01 if currency == "ILA" else 1.0
    if currency == "ILA":
        currency = "ILS"
    points, last = [], None
    for t, v in zip(ts, series):
        if v is None:
            continue
        date = datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m-%d")
        val = round(v * factor, 4)
        if points and points[-1][0] == date:
            points[-1][1] = val
        else:
            points.append([date, val])
        last = val
    return {
        "symbol": symbol,
        "name": meta.get("longName") or meta.get("shortName") or symbol,
        "currency": currency,
        "exchange": meta.get("exchangeName"),
        "updated": datetime.now(timezone.utc).isoformat(),
        "last": last,
        "points": points,
    }

def safe_name(symbol):
    return symbol.replace("^", "_").replace("=", "_").replace("/", "_") + ".json"

def main():
    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(ROOT, "symbols.json"), encoding="utf-8") as f:
        symbols = json.load(f)["symbols"]
    index, ok, fail = [], 0, 0
    for entry in symbols:
        sym = entry["symbol"]
        if entry.get("manual"):
            # סדרה ידנית (למשל קרן נאמנות בלי טיקר Yahoo) — שומרים את הקובץ הקיים באינדקס
            try:
                with open(os.path.join(DATA, safe_name(sym)), encoding="utf-8") as f:
                    data = json.load(f)
                index.append({"symbol": sym, "file": safe_name(sym), "name": data["name"],
                              "currency": data["currency"], "exchange": entry.get("exchange"),
                              "type": entry.get("type", "stock"), "last": data["last"],
                              "points": len(data["points"]),
                              "from": data["points"][0][0] if data["points"] else None,
                              "to": data["points"][-1][0] if data["points"] else None})
                print(f"MANUAL {sym}: {len(data['points'])} points, last={data['last']}")
                ok += 1
            except Exception as e:
                print(f"FAIL manual {sym}: {e}", file=sys.stderr)
                fail += 1
            continue
        try:
            data = fetch(sym)
            data.update({k: entry[k] for k in ("exchange", "type") if k in entry})
            if entry.get("name"):
                data["name"] = entry["name"]
            with open(os.path.join(DATA, safe_name(sym)), "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            index.append({"symbol": sym, "file": safe_name(sym), "name": data["name"],
                          "currency": data["currency"], "exchange": entry.get("exchange"),
                          "type": entry.get("type", "stock"), "last": data["last"],
                          "points": len(data["points"]),
                          "from": data["points"][0][0] if data["points"] else None,
                          "to": data["points"][-1][0] if data["points"] else None})
            print(f"OK {sym}: {len(data['points'])} points, last={data['last']} {data['currency']}")
            ok += 1
        except Exception as e:
            print(f"FAIL {sym}: {e}", file=sys.stderr)
            fail += 1
        time.sleep(0.4)
    with open(os.path.join(DATA, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"updated": datetime.now(timezone.utc).isoformat(), "symbols": index},
                  f, ensure_ascii=False, indent=1)
    print(f"Done: {ok} ok, {fail} failed")
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
