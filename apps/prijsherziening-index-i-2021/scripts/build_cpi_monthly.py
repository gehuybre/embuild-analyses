"""Build the monthly consumer price index (Statbel, base 2025=100) used to compare inflation with the price revision.

Same source and chaining as apps/nbb-rente/scripts/build_real_value.py: months after the last Statbel month come from
the latest Federaal Planbureau forecast, chained month on month from the last Statbel actual. Months that are only
forecast carry "forecast": true. Re-run together with the nbb-rente script when a newer CPI file or forecast exists.
"""

import json
from pathlib import Path

import pandas as pd

APP = Path(__file__).resolve().parents[1]
NBB = APP.parent / "nbb-rente"
CPI_FILE = APP.parents[1] / "data/gemeentelijke-investeringen/versions/2026-09/raw/CPI All base years.txt"
FORECASTS = NBB / "public/data/inflation_forecasts.json"
OUTPUT = APP / "public/data/cpi_monthly.json"
BASE_YEAR = 2025
FIRST_PERIOD = "2020-01"


def main():
    frame = pd.read_csv(CPI_FILE, sep="|", dtype=str, encoding="utf-8-sig")
    frame = frame[frame.NM_BASE_YR == str(BASE_YEAR)]
    actual = {f"{int(r.NM_YR)}-{int(r.NM_MTH):02d}": float(r.MS_CPI_IDX) for r in frame.itertuples()}
    last_actual = max(actual)
    latest = max(json.loads(FORECASTS.read_text(encoding="utf-8")), key=lambda item: item["forecastSortValue"])
    assert latest["cpiIndexLabel"] == f"Index ({BASE_YEAR}=100)", latest["cpiIndexLabel"]
    forecast = {p["period"]: p["cpiIndex"] for p in latest["monthlyPoints"]}
    assert last_actual in forecast, "forecast must overlap the last actual month"
    series = dict(actual)
    period = last_actual
    while period < max(forecast):
        year, month = int(period[:4]), int(period[5:])
        nxt = f"{year + (month == 12)}-{1 if month == 12 else month + 1:02d}"
        series[nxt] = series[period] * forecast[nxt] / forecast[period]
        period = nxt
    points = [{"period": p, "value": round(v, 4), "forecast": p not in actual}
              for p, v in sorted(series.items()) if p >= FIRST_PERIOD]
    OUTPUT.write_text(json.dumps({
        "source": "Statbel - consumptieprijsindex",
        "sourceUrl": "https://statbel.fgov.be/nl/themas/consumptieprijzen/consumptieprijsindex",
        "baseYear": BASE_YEAR,
        "lastActualMonth": last_actual,
        "forecastLabel": latest["forecastLabel"],
        "points": points,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(points)} months, last Statbel month {last_actual}, forecast to {max(forecast)}")


if __name__ == "__main__":
    main()
