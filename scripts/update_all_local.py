#!/usr/bin/env python3
"""Update alle apps waarvan de bron automatisch op te halen is, lokaal (zonder GitHub Actions).

Gebruik (vanuit analyses/):
    python3 scripts/update_all_local.py --list                 # overzicht per app
    python3 scripts/update_all_local.py --check                # enkel kijken of de bron nieuwer is
    python3 scripts/update_all_local.py                        # alle automatische apps, enkel bij nieuwe bron
    python3 scripts/update_all_local.py --force                # ook als de bron niet gewijzigd lijkt
    python3 scripts/update_all_local.py --only nbb-rente vacatures
    python3 scripts/update_all_local.py --skip fin-indicatoren

Per app wordt public/data voor en na vergeleken, zodat je ziet wat echt veranderde.
Er wordt niets gecommit, gepusht of gebouwd. Niet opgenomen: gemeentelijke-investeringen
en bouwprojecten-gemeenten (handmatig aangeleverd), portal (geen data).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

ANALYSES = Path(__file__).resolve().parents[1]
APPS = ANALYSES / "apps"
STATE_FILE = ANALYSES / ".cache" / "local-update-state.json"
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
)

STATBEL = "https://statbel.fgov.be/sites/default/files/files"


@dataclass
class Step:
    script: str  # pad relatief aan apps/<slug>/ of analyses/ (begint met "scripts/")
    args: list[str] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)
    optional: bool = False  # mislukking blokkeert de app niet


@dataclass
class App:
    slug: str
    steps: list[Step]
    probe_urls: list[str] = field(default_factory=list)  # HEAD-controle op ETag/Last-Modified
    publication_page: str | None = None  # Statbel-pagina voor update_publication_date
    refresh_files: list[tuple[str, str]] = field(default_factory=list)  # (url, pad t.o.v. app) vooraf vernieuwen
    note: str = ""


AUTO: list[App] = [
    App(
        "nbb-rente",
        [Step("scripts/process_data.py"), Step("scripts/build_real_value.py")],
        note="NBB-rentes + Planbureau-prognose; CPI-bouw gebruikt lokaal Statbel-bestand",
    ),
    App(
        "prijsherziening-index-i-2021",
        [
            Step("scripts/process_prijsherziening.py"),
            Step("scripts/process_s_s_waarden.py", optional=True),
            Step("scripts/build_cpi_monthly.py"),
        ],
        note="FOD Economie; draai na nbb-rente zodat de CPI-reeksen gelijk blijven",
    ),
    App(
        "fin-indicatoren",
        [
            Step("scripts/process_data.py"),
            Step("scripts/update_eurostat.py"),
            Step("scripts/verify_data.py", ["nbb", "eurostat"], optional=True),
        ],
        note="NBB-dataviewer + Eurostat SBS",
    ),
    App(
        "faillissementen",
        [Step("scripts/process_faillissementen.py")],
        probe_urls=[f"{STATBEL}/opendata/BRI_Nace/TF_BANKRUPTCIES.zip"],
        publication_page="https://statbel.fgov.be/nl/themas/ondernemingen/faillissementen/maandelijkse-faillissementen",
        note="Statbel; URL wordt via resolve_statbel_bankruptcies_url.py bepaald",
    ),
    App(
        "starters-stoppers",
        [
            Step("scripts/process_monthly_data.py"),
            Step("scripts/process_arrondissement_flows.py"),
            Step("scripts/process_enterprise_data.py"),
            Step("scripts/process_migration_data.py"),
            Step("scripts/process_bankruptcy_data.py"),
        ],
        probe_urls=[f"{STATBEL}/opendata/TF_VAT_SURVIVAL/TF_VAT_SURVIVALS.zip"],
        publication_page="https://statbel.fgov.be/nl/themas/ondernemingen/btw-plichtige-ondernemingen/maandevolutie-van-de-btw-plichtige-ondernemingen",
        note="Statbel + BeStat",
    ),
    App(
        "vastgoed-verkopen",
        [Step("scripts/process_data.py")],
        probe_urls=[f"{STATBEL}/opendata/immo/vastgoed_2010_9999.xlsx"],
        publication_page="https://statbel.fgov.be/nl/themas/bouwen-wonen/vastgoedprijzen",
        note="Statbel",
    ),
    App(
        "vergunningen-goedkeuringen",
        [Step("scripts/process_data.py", env={"INPUT_URL": f"{STATBEL}/opendata/Building%20permits/TF_BUILDING_PERMITS.zip"})],
        probe_urls=[f"{STATBEL}/opendata/Building%20permits/TF_BUILDING_PERMITS.zip"],
        publication_page="https://statbel.fgov.be/nl/themas/bouwen-wonen/bouwvergunningen",
        note="Statbel",
    ),
    App(
        "bouwondernemers",
        [Step("scripts/process_data.py")],
        note="Statbel; probeert zelf het volgende jaar te downloaden",
    ),
    App(
        "huishoudensgroei",
        [Step("scripts/process_data.py")],
        probe_urls=["https://assets.vlaanderen.be/raw/upload/v1716295326/aantal_huishoudens_naar_huishoudgrootte_zwfmvn.csv"],
        refresh_files=[
            (
                "https://assets.vlaanderen.be/raw/upload/v1716295326/aantal_huishoudens_naar_huishoudgrootte_zwfmvn.csv",
                "data/huishoudens.csv",
            )
        ],
        note="Statistiek Vlaanderen; URL bevat een versienummer, een nieuwe prognose heeft een nieuwe URL",
    ),
    App(
        "inschrijvingen-onderwijs",
        [Step("scripts/process_pinc_hoger_onderwijs.py")],
        note="PinC-API; vereist PINC_API_KEY (of --env-file)",
    ),
]

# Niet automatisch: reden per app (voor --list en het eindoverzicht).
MANUAL = {
    "vacatures": "Excel-export uit VDAB Arvastat (arvastat.vdab.be) moet handmatig in data/ geplaatst worden",
    "vergunningen-aanvragen": "CSV-export uit Omgevingsloket-rapportering moet handmatig in data/ geplaatst worden",
    "arbeiders-bedienden": "RSZ-Excelbestanden (localunit-val-nl-*.xlsx) handmatig aangeleverd",
    "bedrijventerreinen-vlaanderen": "bezettingsgraad.csv en Excel handmatig aangeleverd",
    "epc-labelverdeling": "epc_labelverdeling.csv handmatig aangeleverd",
    "silc-energie-2023": "Eenmalige SILC-module 2023, geen nieuwe data verwacht",
    "sociaal-wonen": "KTP/MJP-bestanden van de VMSW handmatig aangeleverd (privacyregel: LT enkel geaggregeerd)",
    "betaalbaar-arr": "Eigen consolidatie van lokale bestanden, geen externe bron",
    "gip-projecten": "Bron zijn PDF's van het GIP; handmatig vervangen",
    "energiekaart-premies": "PowerBI-export via Playwright (scripts/download-data.mjs), breekt vaak; draai handmatig indien nodig",
    "energieprijzen": "Enkel brondata-map, geen script",
}
EXCLUDED = {
    "gemeentelijke-investeringen": "handmatig aangeleverd",
    "bouwprojecten-gemeenten": "handmatig aangeleverd",
    "portal": "geen data",
}
# Nieuwere bronbestanden die we wel zien maar niet zelf doorvoeren (inhoudelijke keuze).
WATCH = {
    "gebouwenpark": [
        (
            "building_stock_open_data_2026.zip",
            f"{STATBEL}/opendata/Buildstock/building_stock_open_data_2026.zip",
            "script en content verwijzen naar 2025 (stats_2025.json); overstap naar 2026 is een bewuste keuze",
        )
    ],
}


# --------------------------------------------------------------------------- helpers
def load_state() -> dict:
    if STATE_FILE.exists():
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    return {}


def save_state(state: dict) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def head(url: str) -> dict:
    request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=30) as response:
        return {
            "etag": response.headers.get("ETag"),
            "last_modified": response.headers.get("Last-Modified"),
            "length": response.headers.get("Content-Length"),
            "type": response.headers.get("Content-Type", ""),
        }


def probe(app: App, state: dict) -> tuple[str, dict]:
    """Geeft (status, nieuwe_meta): 'changed' | 'unchanged' | 'unknown' | 'error: ...'."""
    if not app.probe_urls:
        return "unknown", {}
    new: dict[str, dict] = {}
    try:
        for url in app.probe_urls:
            meta = head(url)
            if "html" in meta["type"].lower():
                return "error: bron geeft HTML terug (geblokkeerd of verplaatst)", {}
            new[url] = meta
    except Exception as exc:  # noqa: BLE001
        return f"error: {exc}", {}
    old = state.get(app.slug, {}).get("probe", {})
    same = all(
        old.get(u, {}).get("etag") == m["etag"] and old.get(u, {}).get("last_modified") == m["last_modified"]
        for u, m in new.items()
    )
    return ("unchanged" if same else "changed"), new


def snapshot(directory: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    if directory.exists():
        for path in sorted(directory.rglob("*")):
            if path.is_file():
                result[str(path.relative_to(directory))] = hashlib.md5(path.read_bytes()).hexdigest()
    return result


def refresh_file(url: str, target: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=180) as response:
        content = response.read()
    if len(content) < 1000 or content.lstrip()[:1] == b"<":
        raise RuntimeError(f"Onverwachte inhoud van {url}")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)


def run(cmd: list[str], env: dict[str, str], log) -> int:
    log.write(f"\n$ {' '.join(cmd)}\n")
    log.flush()
    process = subprocess.run(cmd, cwd=ANALYSES, env={**os.environ, **env}, stdout=log, stderr=subprocess.STDOUT)
    return process.returncode


def script_path(app: App, step: Step) -> Path:
    return APPS / app.slug / step.script


def resolve_bankruptcy_env(app: App) -> dict[str, str]:
    """Zelfde URL-resolutie als de workflows voor faillissementen en starters-stoppers."""
    meta = APPS / "faillissementen" / "data" / ".remote_metadata.json"
    result = subprocess.run(
        [sys.executable, str(ANALYSES / "scripts" / "resolve_statbel_bankruptcies_url.py"), "--meta-file", str(meta)],
        capture_output=True,
        text=True,
        cwd=ANALYSES,
    )
    url = result.stdout.strip().splitlines()[-1] if result.returncode == 0 and result.stdout.strip() else ""
    return {"INPUT_URL": url} if url else {}


def update_app(app: App, state: dict, force: bool, check_only: bool, extra_args: dict, log_dir: Path) -> dict:
    started = time.time()
    status, new_meta = probe(app, state)
    report = {"slug": app.slug, "probe": status, "result": "", "changed": [], "seconds": 0.0}

    if check_only:
        report["result"] = {"unknown": "geen probe mogelijk (script beslist zelf)"}.get(status, status)
        return report
    if status == "unchanged" and not force:
        report["result"] = "overgeslagen (bron ongewijzigd, gebruik --force)"
        return report
    if status.startswith("error") and not force:
        report["result"] = f"overgeslagen ({status}); --force probeert toch"
        return report

    log_path = log_dir / f"{app.slug}.log"
    before = snapshot(APPS / app.slug / "public" / "data")
    with log_path.open("w", encoding="utf-8") as log:
        extra_env: dict[str, str] = {}
        if app.slug in {"faillissementen", "starters-stoppers"}:
            extra_env = resolve_bankruptcy_env(app)
            log.write(f"resolved bankruptcies env: {extra_env}\n")
        try:
            for url, relative in app.refresh_files:
                if status == "changed" or force or not (APPS / app.slug / relative).exists():
                    refresh_file(url, APPS / app.slug / relative)
                    log.write(f"refreshed {relative}\n")
        except Exception as exc:  # noqa: BLE001
            report["result"] = f"mislukt bij vernieuwen bronbestand: {exc}"
            return report

        failed = ""
        for step in app.steps:
            path = script_path(app, step)
            cmd = [sys.executable, str(path), *step.args, *extra_args.get(app.slug, [])]
            # INPUT_URL (faillissementen) enkel voor de faillissementsstap, zoals in de workflows
            use_env = extra_env if app.slug == "faillissementen" or "bankruptcy" in step.script else {}
            code = run(cmd, {**step.env, **use_env}, log)
            if code != 0:
                if step.optional:
                    log.write(f"(optionele stap {step.script} mislukte: exit {code})\n")
                    report.setdefault("warnings", []).append(step.script)
                else:
                    failed = f"{step.script} (exit {code})"
                    break
        if not failed:
            run([sys.executable, "scripts/update_analysis_data_status.py", app.slug], {}, log)
            if app.publication_page:
                run([sys.executable, "scripts/update_publication_date.py", app.slug, app.publication_page], {}, log)

    after = snapshot(APPS / app.slug / "public" / "data")
    report["changed"] = sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))
    report["seconds"] = round(time.time() - started, 1)
    if failed:
        report["result"] = f"MISLUKT in {failed}, zie {log_path.relative_to(ANALYSES)}"
    else:
        report["result"] = "bijgewerkt" if report["changed"] else "uitgevoerd, geen verschillen in public/data"
        state[app.slug] = {"probe": new_meta, "last_run": datetime.now().isoformat(timespec="seconds")}
    return report


def print_list() -> None:
    print("AUTOMATISCH (draait standaard):")
    for app in AUTO:
        print(f"  {app.slug:32} {app.note}")
    print("\nHANDMATIG (geen automatische bron):")
    for slug, reason in MANUAL.items():
        print(f"  {slug:32} {reason}")
    print("\nBUITEN SCOPE:")
    for slug, reason in EXCLUDED.items():
        print(f"  {slug:32} {reason}")
    print("\nOPGEVOLGD (enkel melding):")
    for slug, items in WATCH.items():
        for name, _url, why in items:
            print(f"  {slug:32} {name}: {why}")


def watch_report() -> list[str]:
    lines = []
    for slug, items in WATCH.items():
        for name, url, why in items:
            try:
                meta = head(url)
                if "html" in meta["type"].lower():
                    continue
                lines.append(f"{slug}: {name} beschikbaar (Last-Modified {meta['last_modified']}). {why}")
            except Exception:  # noqa: BLE001
                continue
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--list", action="store_true", help="toon alle apps en hun status")
    parser.add_argument("--check", action="store_true", help="enkel de bronnen controleren, niets uitvoeren")
    parser.add_argument("--force", action="store_true", help="ook uitvoeren als de bron ongewijzigd lijkt")
    parser.add_argument("--only", nargs="+", metavar="SLUG")
    parser.add_argument("--skip", nargs="+", metavar="SLUG", default=[])
    parser.add_argument("--pinc-env-file", help="bestand met PINC API key voor inschrijvingen-onderwijs")
    args = parser.parse_args()

    if args.list:
        print_list()
        return 0

    unknown = [s for s in (args.only or []) + args.skip if s not in {a.slug for a in AUTO}]
    if unknown:
        print(f"Onbekend of niet automatisch: {', '.join(unknown)} (zie --list)")
        return 2

    apps = [a for a in AUTO if (not args.only or a.slug in args.only) and a.slug not in args.skip]
    # Zonder API key heeft inschrijvingen-onderwijs geen zin
    extra_args: dict[str, list[str]] = {}
    if args.pinc_env_file:
        extra_args["inschrijvingen-onderwijs"] = ["--env-file", args.pinc_env_file]
    elif not os.environ.get("PINC_API_KEY"):
        apps = [a for a in apps if a.slug != "inschrijvingen-onderwijs" or args.only]

    log_dir = ANALYSES / ".cache" / "local-update-logs" / datetime.now().strftime("%Y%m%d-%H%M%S")
    log_dir.mkdir(parents=True, exist_ok=True)
    state = load_state()

    reports = []
    for app in apps:
        print(f"→ {app.slug} ...", flush=True)
        report = update_app(app, state, args.force, args.check, extra_args, log_dir)
        reports.append(report)
        print(f"   {report['result']}", flush=True)
        if not args.check:
            save_state(state)

    print("\n=== Overzicht ===")
    for r in reports:
        extra = f" [{len(r['changed'])} bestanden gewijzigd]" if r["changed"] else ""
        warn = f" (waarschuwing: {', '.join(r['warnings'])})" if r.get("warnings") else ""
        print(f"{r['slug']:32} {r['result']}{extra}{warn}")
    for line in watch_report():
        print(f"\nOpgelet: {line}")
    manual = [s for s in MANUAL]
    print(f"\nHandmatig bij te werken: {', '.join(manual)}")
    if not args.check:
        print(f"Logs: {log_dir.relative_to(ANALYSES)}")
        print("Niet gebouwd of gecommit: draai daarna je gewone build/deploy.")
    return 1 if any(r["result"].startswith("MISLUKT") for r in reports) else 0


if __name__ == "__main__":
    sys.exit(main())
