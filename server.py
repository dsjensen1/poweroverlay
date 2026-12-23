"""
PowerOverlay – grafikprogram til OBS (PowerLigaen playoff-statistik)

Starter en lokal server og åbner kontrolpanelet i sit eget programvindue.
  * Kontrolpanel: eget vindue (kan også dokkes i OBS via /control)
  * Overlay:      OBS Browser Source -> http://localhost:8787/overlay (1920x1080)

Kun Python-standardbiblioteket er påkrævet. pywebview bruges til programvinduet,
hvis det er installeret; ellers åbnes Microsoft Edge i app-tilstand (uden faner/adresselinje).
"""

import base64
import hashlib
import json
import mimetypes
import os
import queue
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP_NAME = "PowerOverlay"
VERSION = "3.26.1"
WINDOW_TITLE = "PowerOverlay – Munk & Dani"

# --------------------------------------------------------------------------- stier

FROZEN = getattr(sys, "frozen", False)


def resource_dir():
    if FROZEN:
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))


def app_dir():
    """Mappe til config.json og data/.

    * Installeret program: %LOCALAPPDATA%\\PowerOverlay (overlever opdateringer og geninstallation)
    * "portable.txt" ved siden af exe'en: brug exe-mappen
    * Kørt som kildekode: mappen med server.py
    """
    if FROZEN:
        exe_dir = os.path.dirname(sys.executable)
        if os.path.exists(os.path.join(exe_dir, "portable.txt")) or sys.platform != "win32":
            return exe_dir
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "PowerOverlay")
    return os.path.dirname(os.path.abspath(__file__))


def migrate_old_data(target):
    """Første gang det installerede program starter: hent indstillinger, rundown og billeder
    fra en tidligere udgave (exe-filen der lå fx i Overførsler eller på skrivebordet)."""
    if not FROZEN or os.path.exists(os.path.join(target, "config.json")):
        return None
    import glob
    import shutil as _sh
    home = os.path.expanduser("~")
    roots = [os.path.dirname(sys.executable)] + [os.path.join(home, d) for d in
             ("Downloads", "Overførsler", "Desktop", "Skrivebord", "Documents", "Dokumenter", "OneDrive")] + [home]
    found = []
    for r in roots:
        for pat in ("config.json", "*/config.json", "*/*/config.json"):
            for cfg in glob.glob(os.path.join(r, pat)):
                folder = os.path.dirname(cfg)
                if os.path.normcase(folder) == os.path.normcase(target):
                    continue
                if os.path.exists(os.path.join(folder, "data", "rundown.json")) or \
                        os.path.exists(os.path.join(folder, "PowerOverlay.exe")):
                    found.append(folder)
    if not found:
        return None
    src = max(set(found), key=lambda f: os.path.getmtime(os.path.join(f, "config.json")))
    os.makedirs(target, exist_ok=True)
    _sh.copy2(os.path.join(src, "config.json"), os.path.join(target, "config.json"))
    if os.path.isdir(os.path.join(src, "data")):
        _sh.copytree(os.path.join(src, "data"), os.path.join(target, "data"), dirs_exist_ok=True,
                     ignore=_sh.ignore_patterns("cache", "webview", "app-profile", "*.log"))
    return src


sys.path.insert(0, resource_dir())
import hotkeys  # noqa: E402
import updater  # noqa: E402

WEB_DIR = os.path.join(resource_dir(), "web")
IMG_DIR = os.path.join(WEB_DIR, "img")
DATA_DIR = os.path.join(app_dir(), "data")
PHOTO_DIR = os.path.join(DATA_DIR, "photos")
ITEM_PHOTO_DIR = os.path.join(DATA_DIR, "item_photos")   # billeder der kun gælder én grafik
SPONSOR_DIR = os.path.join(DATA_DIR, "sponsors")          # sponsorlogoer
LOGO_DIR = os.path.join(DATA_DIR, "logos")
BRAND_DIR = os.path.join(DATA_DIR, "brand")
CACHE_DIR = os.path.join(DATA_DIR, "cache")
PSPHOTO_DIR = os.path.join(DATA_DIR, "ps_photos")
RUNDOWN_FILE = os.path.join(DATA_DIR, "rundown.json")
CONFIG_FILE = os.path.join(app_dir(), "config.json")
LOG_FILE = os.path.join(DATA_DIR, "powerOverlay.log")

MIGRATED_FROM = None
try:
    MIGRATED_FROM = migrate_old_data(app_dir())
except Exception as _e:  # noqa: BLE001
    MIGRATED_FROM = f"fejl: {_e}"

for d in (DATA_DIR, PHOTO_DIR, ITEM_PHOTO_DIR, SPONSOR_DIR, LOGO_DIR, BRAND_DIR, CACHE_DIR, PSPHOTO_DIR):
    os.makedirs(d, exist_ok=True)

# Uden konsol (exe bygget med --windowed) findes stdout ikke – log til fil i stedet.
if sys.stdout is None or sys.stderr is None or "--log" in sys.argv:
    _log = open(LOG_FILE, "a", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = _log

DEFAULT_CONFIG = {
    "host": "127.0.0.1",
    "port": 8787,
    "season": 33,
    "apiKey": "",
    "minMaps": 2,
    "leagueMinMaps": 3,
    "defaultSource": "playoff",
    "socialIconsWhite": False,
    "monitorAutoOpen": True,
    "updateRepo": "",
    "updateToken": "",
    "cacheSeconds": 60,
    "refreshMinutes": 20,
    "accentColor": "#ff6a2b",
    "mvpColor": "#f5c542",
    "eventTitle": "POWER Ligaen Playoff",
    "showLogo": True,
    "defaultScale": 1.0,
    "hotkeys": {"next": "F9", "prev": "", "take": "", "out": "F10"},
}

INTERNAL_BASE = "https://api.powerstats.dk/PowerStats/api"
PUBLIC_BASE = "https://api.powerstats.dk/PowerStats/api/public/v1"
LOGO_HOSTS = {"img.dust2.org", "api.powerstats.dk", "powerstats.dk"}
PLAYER_PIC_URL = "https://img.dust2.org/powerfiles/ligaen/getPlayerPicture.php?id={id}&width=800"
ASSETS = {"show-logo", "powerstats-logo", "preview-bg", "trophy",
          # egne ikoner til sociale medier på værts-scenen (valgfrit – ellers vises platformens navn)
          "icon-x", "icon-instagram", "icon-twitch", "icon-facebook", "icon-tiktok"}
MOCK = "--mock" in sys.argv


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                user = json.load(f)
            hk = {**cfg["hotkeys"], **(user.get("hotkeys") or {})}
            cfg.update(user)
            cfg["hotkeys"] = hk
        except Exception as e:  # noqa: BLE001
            print(f"[config] Kunne ikke læse config.json: {e}")
    save_config(cfg)
    if os.environ.get("POWERSTATS_API_KEY"):
        cfg["apiKey"] = os.environ["POWERSTATS_API_KEY"]
    return cfg


def save_config(cfg):
    with open(CONFIG_FILE, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)


CONFIG = load_config()
if not CONFIG.get("updateRepo"):
    CONFIG["updateRepo"] = "dsjensen1/poweroverlay"   # standard-repo for opdateringer

# --------------------------------------------------------------------------- upstream + cache

_cache = {}
_cache_lock = threading.Lock()


def http_get(url, headers=None, timeout=15):
    extra = {}
    # API-nøglen (gemt lokalt i config.json) sendes med til PowerStats' API
    if CONFIG.get("apiKey") and url.startswith("https://api.powerstats.dk/"):
        extra["X-API-Key"] = CONFIG["apiKey"]
    req = urllib.request.Request(url, headers={
        "User-Agent": f"{APP_NAME}/{VERSION} (OBS overlay)",
        "Accept": "application/json, */*",
        **extra, **(headers or {}),
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read()


def safe_name(s):
    return re.sub(r"[^a-zA-Z0-9_.-]", "_", s)


def cached_json(key, url, headers=None, force=False):
    """JSON med hukommelses-cache og diskkopi som nødplan, hvis nettet svigter."""
    now = time.time()
    with _cache_lock:
        hit = _cache.get(key)
    if hit and not force and now - hit[0] < CONFIG.get("cacheSeconds", 60):
        return hit[1], hit[0], "cache"
    disk = os.path.join(CACHE_DIR, safe_name(key) + ".json")
    if MOCK:
        with open(os.path.join(resource_dir(), "mock", safe_name(key) + ".json"), "r", encoding="utf-8") as f:
            data = json.load(f)
        with _cache_lock:
            _cache[key] = (now, data)
        return data, now, "mock"
    try:
        _, _, body = http_get(url, headers)
        data = json.loads(body.decode("utf-8"))
        with _cache_lock:
            _cache[key] = (now, data)
        with open(disk, "w", encoding="utf-8") as f:
            json.dump({"fetched": now, "data": data}, f, ensure_ascii=False)
        return data, now, "live"
    except Exception as e:  # noqa: BLE001
        print(f"[data] Fejl ved hentning af {url}: {e}")
        if hit:
            return hit[1], hit[0], "stale"
        if os.path.exists(disk):
            with open(disk, "r", encoding="utf-8") as f:
                saved = json.load(f)
            return saved["data"], saved["fetched"], "disk"
        raise


# --------------------------------------------------------------------------- ligadata

from concurrent.futures import ThreadPoolExecutor  # noqa: E402

_league_lock = threading.Lock()
_league_cache = {}


def fetch_standings(season, force=False):
    data, ts, src = cached_json(f"standings_{season}",
                                f"{INTERNAL_BASE}/Match/getAllDivisionStandings?season={season}&majorDivision=",
                                force=force)
    rows = data.get("ligaen", []) if isinstance(data, dict) else []
    out = []
    for r in rows:
        t = r.get("team") or {}
        out.append({
            "rank": r.get("rank"), "wins": r.get("wins"), "losses": r.get("losses"), "points": r.get("points"),
            "gamesPlayed": r.get("gamesPlayed"), "roundDifference": r.get("roundDifference"),
            "remaining": r.get("remaining"), "rankChange": r.get("rankChange"),
            "team": {"name": t.get("teamName"), "teamId": t.get("teamId"), "logo": t.get("teamLogo")},
        })
    out.sort(key=lambda x: (x["rank"] is None, x["rank"]))
    return out, ts, src


def _league_row(stat, team):
    """Ligastatistik -> samme felter som playoff-data, så grafikken kan bruge begge."""
    acc = stat.get("account") or {}
    return {
        "steamId": str(stat.get("steamID") or acc.get("steamID")),
        "name": acc.get("playerName") or stat.get("playerName") or "?",
        "age": str(acc.get("age") or "").strip(),
        "team": team,
        "maps": stat.get("gamesPlayed") or 0,
        "rounds": stat.get("roundsPlayed") or 0,
        "rating": stat.get("rating30") if stat.get("rating30") is not None else stat.get("rating21"),
        "kills": stat.get("kills") or 0, "deaths": stat.get("deaths") or 0, "assists": stat.get("assists") or 0,
        "hsKills": stat.get("hsKills") or 0, "adr": stat.get("adr"), "kast": stat.get("kast"),
        "swing": stat.get("swingPct"),
        "openingKills": stat.get("fk") or 0, "openingDeaths": stat.get("firstDeaths") or 0,
        "clutchesWon": stat.get("clutchWins") or 0, "clutchesAttempted": stat.get("clutchAttempts") or 0,
        "awpKills": stat.get("awpKills") or 0, "pistolKills": stat.get("pistolKills") or 0,
        "tradedDeaths": stat.get("tradedDeaths") or 0,
        # procenter og util er gennemsnit pr. map – præcis som fanerne på powerstats.dk viser dem
        "hsPct": stat.get("hs"), "openingPct": stat.get("openingDuelWinPercentage"),
        "utilPerMap": stat.get("utilityDamage"),
    }


def fetch_league_players(season, force=False):
    """
    Alle spillere på POWER Ligaens hold (stilling -> holdside -> trup), og for hver spiller
    stats fra både Ligaen (scope=ligaen) og Ligaen Playoffs (scope=Playoff:ligaen) – præcis som
    fanerne på spillerens side på powerstats.dk. Spillere uden kampe i et scope springes over.
    """
    key = f"league_{season}_players"
    ttl = max(300, CONFIG.get("cacheSeconds", 60) * 5)
    now = time.time()
    with _league_lock:
        hit = _league_cache.get(key)
        if hit and not force and now - hit[0] < ttl:
            return hit[1], hit[0], "cache"
    if MOCK:
        with open(os.path.join(resource_dir(), "mock", key + ".json"), "r", encoding="utf-8") as f:
            rows = json.load(f)
        po_file = os.path.join(resource_dir(), "mock", f"league_{season}_playoffscope.json")
        po_rows = json.load(open(po_file, encoding="utf-8")) if os.path.exists(po_file) else []
        data = {"league": rows, "playoff": po_rows}
        with _league_lock:
            _league_cache[key] = (now, data)
        return data, now, "mock"
    disk = os.path.join(CACHE_DIR, key + ".json")
    try:
        standings, _, _ = fetch_standings(season, force)

        def roster(st):
            t = st["team"]
            try:
                data, _, _ = cached_json(f"roster_{season}_{t['teamId']}",
                                         f"{INTERNAL_BASE}/PlayerStat/getPlayersByTeamId?teamid={t['teamId']}&season={season}",
                                         force=force)
            except Exception as e:  # noqa: BLE001
                print(f"[liga] Trup for {t.get('name')} kunne ikke hentes: {e}")
                return []
            return [(str(p.get("steamID") or (p.get("account") or {}).get("steamID")), t) for p in data or []]

        with ThreadPoolExecutor(8) as ex:
            pairs = [x for lst in ex.map(roster, standings) for x in lst]
        # samme spiller kan stå på to trupper (transfer) – hent kun én gang
        seen, uniq = set(), []
        for sid, team in pairs:
            if sid and sid != "None" and sid not in seen:
                seen.add(sid)
                uniq.append((sid, team))

        def scope_stats(sid, scope):
            url = (f"{INTERNAL_BASE}/PlayerStat/getPlayerBySeasonAndSteamId?steamId={sid}&season={season}"
                   f"&scope={urllib.parse.quote(scope)}")
            try:
                data, _, _ = cached_json(f"stat_{season}_{safe_name(scope)}_{sid}", url, force=force)
                return data if data and data.get("gamesPlayed") else None
            except urllib.error.HTTPError as e:
                if e.code != 404:   # 404 = ingen kampe i det scope
                    print(f"[liga] {sid} {scope}: HTTP {e.code}")
                return None
            except Exception as e:  # noqa: BLE001
                print(f"[liga] {sid} {scope}: {e}")
                return None

        def maps_list(sid, scope):
            """Rating pr. map (til Form og stabilitet) – samme liste som grafen på spillerens side."""
            url = (f"{INTERNAL_BASE}/Match/player/withStats?steamId={sid}&season={season}&limit=500"
                   f"&scope={urllib.parse.quote(scope)}")
            try:
                data, _, _ = cached_json(f"maps_{season}_{safe_name(scope)}_{sid}", url, force=force)
            except Exception:  # noqa: BLE001
                return []
            out = []
            for m in data or []:
                if m.get("rating30") is None:
                    continue
                in1 = sid in [str(x) for x in (m.get("team1playerids") or [])]
                won = bool(m.get("team1won")) if in1 else not bool(m.get("team1won"))
                opp = (m.get("team2") if in1 else m.get("team1")) or {}
                own_s, opp_s = (m.get("team1score"), m.get("team2score")) if in1 else (m.get("team2score"), m.get("team1score"))
                out.append({"r": round(m["rating30"], 4), "w": won, "map": m.get("mapName"), "t": m.get("match_time"),
                            "opp": opp.get("teamName"), "s": f"{own_s}-{opp_s}" if own_s is not None else ""})
            out.sort(key=lambda x: x.get("t") or "")
            return out

        def one(pair):
            sid, team = pair
            lg = scope_stats(sid, "ligaen")
            po = scope_stats(sid, "Playoff:ligaen")
            lr = _league_row(lg, team) if lg else None
            pr = _league_row(po, team) if po else None
            if lr:
                lr["form"] = maps_list(sid, "ligaen")
            if pr:
                pr["form"] = maps_list(sid, "Playoff:ligaen")
            return (lr, pr)

        with ThreadPoolExecutor(10) as ex:
            results = list(ex.map(one, uniq))
        data = {"league": [r[0] for r in results if r[0]], "playoff": [r[1] for r in results if r[1]]}
        if not data["league"]:
            raise RuntimeError("Ingen ligadata modtaget")
        print(f"[liga] {len(standings)} hold, {len(uniq)} spillere i trupperne, "
              f"{len(data['league'])} med ligakampe, {len(data['playoff'])} med playoffkampe")
        with _league_lock:
            _league_cache[key] = (now, data)
        with open(disk, "w", encoding="utf-8") as f:
            json.dump({"fetched": now, "data": data}, f, ensure_ascii=False)
        return data, now, "live"
    except Exception as e:  # noqa: BLE001
        print(f"[liga] Fejl: {e}")
        if hit:
            return hit[1], hit[0], "stale"
        if os.path.exists(disk):
            with open(disk, "r", encoding="utf-8") as f:
                saved = json.load(f)
            if isinstance(saved.get("data"), dict):
                return saved["data"], saved["fetched"], "disk"
        raise


# --------------------------------------------------------------------------- PowerStats-spillerbilleder

_placeholder = {"hashes": None}
_psphoto_lock = threading.Lock()


# --------------------------------------------------------------------------- én serie (bo3) fra slutspillet

STAGE_NAMES = {"winners": "Winners", "losers": "Losers", "grandFinal": "Grand final"}


def _series_row(r, g, team):
    t1 = (g.get("team1") or {}).get("teamName")
    mine, theirs = (g.get("team1score"), g.get("team2score")) if team == t1 else (g.get("team2score"), g.get("team1score"))
    n = lambda k: float(r.get(k) or 0)  # noqa: E731
    return {
        "map": str(g.get("mapName") or "").replace("de_", "").capitalize(),
        "score": f"{mine}-{theirs}", "won": (mine or 0) > (theirs or 0),
        "rounds": int(n("roundsPlayed")), "kills": int(n("kills")), "deaths": int(n("deaths")), "assists": int(n("assists")),
        "adr": n("adr"), "kast": n("kast"), "rating": n("rating30"), "swing": n("swingPct"), "hsPct": n("hs"),
        "openingKills": int(n("fk")), "openingDeaths": int(n("firstDeaths")),
        "multiKills": int(n("threeKillRounds") + n("fourKillRounds") + n("fiveKillRounds")),
        "clutchesWon": int(sum(n(f"clutch1v{i}Wins") for i in range(1, 6))),
    }


def _series_total(maps):
    R = sum(m["rounds"] for m in maps) or 1
    K = sum(m["kills"] for m in maps) or 1
    w = lambda k: sum(m[k] * m["rounds"] for m in maps) / R  # noqa: E731 – som PowerStats: vægtet med runder
    s = lambda k: sum(m[k] for m in maps)  # noqa: E731
    return {"maps": len(maps), "rounds": R, "kills": s("kills"), "deaths": s("deaths"), "assists": s("assists"),
            "adr": w("adr"), "kast": w("kast"), "rating": w("rating"), "swing": w("swing"),
            "hsPct": sum(m["hsPct"] * m["kills"] for m in maps) / K,
            "openingKills": s("openingKills"), "openingDeaths": s("openingDeaths"),
            "multiKills": s("multiKills"), "clutchesWon": s("clutchesWon")}


def fetch_series_list(season, force=False):
    data, _, _ = cached_json(f"playoff_{season}_overview", f"{INTERNAL_BASE}/Playoff/{season}/overview", force=force)
    out = []
    for sec in (data.get("bracket") or {}).get("sections") or []:
        for r in sec.get("rounds") or []:
            for m in r.get("matches") or []:
                if not m.get("matchId") or not m.get("isComplete", True):
                    continue
                stage = STAGE_NAMES.get(sec.get("key"), sec.get("key") or "")
                stage = stage if sec.get("key") == "grandFinal" else f"{stage} runde {r.get('roundNumber')}"
                t1, t2 = (m.get("team1") or {}).get("name"), (m.get("team2") or {}).get("name")
                out.append({"id": m["matchId"], "stage": stage, "team1": t1, "team2": t2,
                            "score1": m.get("score1"), "score2": m.get("score2"),
                            "label": f"{stage}: {t1} {m.get('score1')}-{m.get('score2')} {t2}"})
    return out


def fetch_series(match_id, force=False):
    games, _, _ = cached_json(f"match_{match_id}", f"{INTERNAL_BASE}/Match/{match_id}", force=force)
    games = [g for g in games or [] if g.get("gameid")]
    if not games:
        raise ValueError("Serien blev ikke fundet")
    with ThreadPoolExecutor(max_workers=4) as ex:
        rows = list(ex.map(lambda g: cached_json(f"playermatch_{g['gameid']}", f"{INTERNAL_BASE}/PlayerMatch/{g['gameid']}", force=force)[0], games))
    t1, t2 = (games[0].get("team1") or {}).get("teamName"), (games[0].get("team2") or {}).get("teamName")
    players, w1, w2, maps = {}, 0, 0, []
    for g, rs in zip(games, rows):
        a, b = g.get("team1score") or 0, g.get("team2score") or 0
        # holdene kan bytte plads mellem maps – tæl sejre ud fra holdnavn
        g1 = (g.get("team1") or {}).get("teamName")
        if (a > b) == (g1 == t1):
            w1 += 1
        else:
            w2 += 1
        maps.append({"map": str(g.get("mapName") or "").replace("de_", "").capitalize(),
                     "s1": a if g1 == t1 else b, "s2": b if g1 == t1 else a})
        for r in rs or []:
            sid = str(r.get("steamId") or "")
            team = (r.get("team") or {}).get("teamName") or ""
            if not sid:
                continue
            P = players.setdefault(sid, {"steamId": sid, "name": (r.get("account") or {}).get("playerName") or r.get("playerName") or sid,
                                         "team": team, "maps": []})
            P["maps"].append(_series_row(r, g, team))
    for P in players.values():
        P["total"] = _series_total(P["maps"])
    return {"matchId": match_id, "team1": t1, "team2": t2, "score1": w1, "score2": w2, "maps": maps,
            "date": games[0].get("match_time"),
            "players": sorted(players.values(), key=lambda p: -p["total"]["rating"])}


# --------------------------------------------------------------------------- automatisk opdatering

AUTO = {"last": 0.0, "next": 0.0, "ok": None, "error": "", "running": False}


def refresh_all_data():
    """Henter alle PowerStats-data på ny (spillere, ligaen, stilling, slutspil og serier)."""
    if AUTO["running"]:
        return
    AUTO["running"] = True
    try:
        season = int(CONFIG["season"])
        cached_json(f"playoff_{season}_players", f"{INTERNAL_BASE}/Playoff/{season}/players", force=True)
        cached_json(f"playoff_{season}_overview", f"{INTERNAL_BASE}/Playoff/{season}/overview", force=True)
        fetch_league_players(season, force=True)
        fetch_standings(season, force=True)
        for s_ in fetch_series_list(season):
            try:
                fetch_series(s_["id"], force=True)
            except Exception:  # noqa: BLE001
                pass
        AUTO.update(last=time.time(), ok=True, error="")
        print("[data] Automatisk opdatering gennemført")
    except Exception as e:  # noqa: BLE001
        AUTO.update(ok=False, error=str(e))
        print(f"[data] Automatisk opdatering fejlede: {e}")
    finally:
        AUTO["running"] = False
        BUS.broadcast("data", auto_status())


def auto_status():
    return {"last": AUTO["last"], "next": AUTO["next"], "ok": AUTO["ok"], "error": AUTO["error"],
            "minutes": int(CONFIG.get("refreshMinutes") or 0)}


def auto_refresh_loop():
    while True:
        mins = int(CONFIG.get("refreshMinutes") or 0)
        if mins <= 0 or MOCK:
            AUTO["next"] = 0
            time.sleep(30)
            continue
        if not AUTO["next"]:
            AUTO["next"] = time.time() + mins * 60
        if time.time() >= AUTO["next"]:
            refresh_all_data()
            AUTO["next"] = time.time() + int(CONFIG.get("refreshMinutes") or 20) * 60
            BUS.broadcast("data", auto_status())
        time.sleep(15)


def placeholder_hashes():
    """Billedet dust2 sender for spillere uden foto – så vi kan springe det over."""
    if _placeholder["hashes"] is None:
        hs = set()
        for fake in ("0", "76561190000000000"):
            try:
                _, _, data = http_get(PLAYER_PIC_URL.format(id=fake), timeout=10)
                hs.add(hashlib.sha1(data).hexdigest())
            except Exception:  # noqa: BLE001
                pass
        _placeholder["hashes"] = hs
    return _placeholder["hashes"]


def ps_photo(steam_id, force=False):
    """Returnerer sti til cachet PowerStats-foto, eller None hvis spilleren ikke har et."""
    none_marker = os.path.join(PSPHOTO_DIR, steam_id + ".none")
    if not force:
        hit = find_file(PSPHOTO_DIR, steam_id)
        if hit:
            return hit
        if os.path.exists(none_marker) and time.time() - os.path.getmtime(none_marker) < 86400:
            return None
    if MOCK:
        return find_file(os.path.join(resource_dir(), "mock", "photos"), steam_id)
    try:
        _, ctype, data = http_get(PLAYER_PIC_URL.format(id=steam_id), timeout=15)
    except Exception:  # noqa: BLE001
        return None
    if len(data) < 500 or not ctype.startswith("image/") or hashlib.sha1(data).hexdigest() in placeholder_hashes():
        open(none_marker, "w").close()
        return None
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif"}.get(ctype.split(";")[0], "png")
    path = os.path.join(PSPHOTO_DIR, f"{steam_id}.{ext}")
    with open(path, "wb") as f:
        f.write(data)
    return path


def prefetch_photos(ids):
    def run():
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(ps_photo, ids))
    threading.Thread(target=run, daemon=True).start()


def list_ps_photos():
    out = {}
    folder = os.path.join(resource_dir(), "mock", "photos") if MOCK else PSPHOTO_DIR
    for name in os.listdir(folder):
        sid, _, ext = name.rpartition(".")
        if ext != "none" and SAFE_ID.match(sid):
            out[sid] = int(os.path.getmtime(os.path.join(folder, name)))
    return out


# --------------------------------------------------------------------------- event-bus (SSE)

class Client:
    def __init__(self, role, cid, primary):
        self.q = queue.Queue()
        self.role, self.id, self.primary = role, cid, primary
        self.since = time.time()


class Bus:
    def __init__(self):
        self.clients = []
        self.lock = threading.Lock()
        self.state = {"seq": 0, "action": "hide", "graphic": None, "cueId": None, "ts": time.time(), "segment": None}
        self.ever_had_control = False
        self.last_control_seen = time.time()

    def subscribe(self, role, cid, primary):
        c = Client(role, cid, primary)
        with self.lock:
            self.clients.append(c)
            if role == "control":
                self.ever_had_control = True
        return c

    def unsubscribe(self, c):
        with self.lock:
            if c in self.clients:
                self.clients.remove(c)
            if c.role == "control":
                self.last_control_seen = time.time()

    def controls(self):
        with self.lock:
            return [c for c in self.clients if c.role == "control"]

    def _send(self, clients, event, data):
        payload = f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
        for c in clients:
            c.q.put(payload)

    def publish(self, action, graphic=None, cue_id=None, segment=...):
        """segment: scenens timer ({id, title, planSec, startedAt}). Udeladt = behold den nuværende."""
        with self.lock:
            seg = self.state.get("segment") if segment is ... else segment
            if seg and not seg.get("startedAt"):
                seg = {**seg, "startedAt": time.time()}
            self.state = {"seq": self.state["seq"] + 1, "action": action, "graphic": graphic,
                          "cueId": cue_id, "ts": time.time(), "segment": seg, "now": time.time()}
            clients = list(self.clients)
        self._send(clients, "state", self.state)
        return self.state

    def broadcast(self, event, data, except_id=None):
        with self.lock:
            clients = [c for c in self.clients if except_id is None or c.id != except_id]
        self._send(clients, event, data)

    def command(self, action):
        """Sender en hotkey-kommando til ét kontrolpanel (programvinduet foretrækkes)."""
        ctrls = self.controls()
        if not ctrls:
            if action.get("cmd") == "out":
                self.publish("hide")
            else:
                print(f"[hotkeys] Intet kontrolpanel åbent – '{action.get('cmd')}' ignoreret")
            return
        target = next((c for c in ctrls if c.primary), None) or sorted(ctrls, key=lambda c: c.since)[0]
        self._send([target], "cmd", action)


BUS = Bus()

# --------------------------------------------------------------------------- rundown

_rundown_lock = threading.Lock()


def read_rundown():
    if not os.path.exists(RUNDOWN_FILE):
        return {"items": []}
    try:
        with open(RUNDOWN_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return {"items": []}


def write_rundown(data):
    with _rundown_lock:
        tmp = RUNDOWN_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        os.replace(tmp, RUNDOWN_FILE)


# --------------------------------------------------------------------------- hotkeys

HOTKEYS = hotkeys.HotkeyManager(lambda action: BUS.command(action))


def refresh_hotkeys():
    binds = []
    for name in ("next", "prev", "take", "out"):
        combo = (CONFIG.get("hotkeys") or {}).get(name)
        if combo:
            binds.append((combo, {"cmd": name}))
    for it in read_rundown().get("items", []):
        if it.get("hotkey"):
            binds.append((it["hotkey"], {"cmd": "toggle", "cueId": it.get("id")}))
    HOTKEYS.set_bindings(binds)


# --------------------------------------------------------------------------- billeder / assets

SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
IMG_EXT = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg"}


def find_file(folder, stem):
    for ext in ("png", "jpg", "webp", "gif", "svg"):
        p = os.path.join(folder, f"{stem}.{ext}")
        if os.path.exists(p):
            return p
    return None


def asset_path(name):
    p = find_file(BRAND_DIR, name) or find_file(IMG_DIR, name)
    if not p and name.startswith("icon-"):  # medfølgende ikoner (leveret af brugeren) som standard
        p = find_file(os.path.join(IMG_DIR, "social"), name[5:])
    return p


def asset_versions():
    out = {}
    for n in ASSETS:
        p = asset_path(n)
        out[n] = int(os.path.getmtime(p)) if p else None
    return out


def list_photos():
    out = {}
    for name in os.listdir(PHOTO_DIR):
        sid = name.rpartition(".")[0]
        if SAFE_ID.match(sid):
            out[sid] = int(os.path.getmtime(os.path.join(PHOTO_DIR, name)))
    return out


def decode_image(data_url):
    m = re.match(r"^data:(image/[a-z+]+);base64,(.+)$", data_url or "", re.S)
    if not m or m.group(1) not in IMG_EXT:
        raise ValueError("Kun PNG, JPG, WEBP, GIF eller SVG")
    return IMG_EXT[m.group(1)], base64.b64decode(m.group(2))


def public_config():
    safe = {k: v for k, v in CONFIG.items() if k not in ("apiKey", "updateToken")}
    safe.update(hasApiKey=bool(CONFIG.get("apiKey")), hasUpdateToken=bool(CONFIG.get("updateToken")), frozen=FROZEN, mock=MOCK, version=VERSION,
                assets=asset_versions(), hotkeyStatus=HOTKEYS.status)
    return safe


# --------------------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = f"{APP_NAME}/{VERSION}"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if "/events" in self.path or self.path.startswith(("/static", "/logo", "/asset", "/photos")):
            return
        sys.stderr.write("[http] " + fmt % args + "\n")

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_bytes(self, data, ctype, cache=False):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "max-age=86400" if cache else "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def send_file(self, path, cache=False):
        if not path or not os.path.isfile(path):
            return self.send_error(404)
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if path.endswith(".js"):
            ctype = "application/javascript"
        if ctype.startswith("text/") or ctype == "application/javascript":
            ctype += "; charset=utf-8"
        with open(path, "rb") as f:
            self.send_bytes(f.read(), ctype, cache)

    def read_json(self, limit=20 * 1024 * 1024):
        length = int(self.headers.get("Content-Length") or 0)
        if length > limit:
            raise ValueError("For stor forespørgsel")
        raw = self.rfile.read(length) if length else b""
        return json.loads(raw.decode("utf-8")) if raw else {}

    # ---------------------------------------------------------------- GET
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        path, qs = u.path, urllib.parse.parse_qs(u.query)
        try:
            if path in ("/", "/control"):
                return self.send_file(os.path.join(WEB_DIR, "control.html"))
            if path in ("/overlay", "/monitor"):
                return self.send_file(os.path.join(WEB_DIR, "overlay.html"))
            if path.startswith("/static/"):
                rel = os.path.normpath(path[len("/static/"):]).lstrip("\\/")
                if rel.startswith(".."):
                    return self.send_error(403)
                return self.send_file(os.path.join(WEB_DIR, rel))
            if path == "/events":
                return self.sse(qs)
            if path == "/api/state":
                return self.send_json(BUS.state)
            if path == "/api/update/check":
                return self.send_json(updater.check(CONFIG.get("updateRepo"), CONFIG.get("updateToken"), VERSION))
            if path == "/api/update/status":
                return self.send_json(UPDATE_STATE)
            if path == "/api/cmd":
                # Fjernstyring, f.eks. fra Stream Deck: /api/cmd?cmd=next|prev|take|out  eller  ?cue=<nr>
                cmd = qs.get("cmd", [""])[0]
                cue = qs.get("cue", [""])[0]
                if cue.isdigit():
                    items = read_rundown().get("items", [])
                    n = int(cue) - 1
                    if 0 <= n < len(items):
                        BUS.command({"cmd": "toggle", "cueId": items[n].get("id")})
                        return self.send_json({"ok": True})
                    return self.send_json({"error": "Ukendt cue"}, 404)
                if cmd in ("next", "prev", "take", "out"):
                    BUS.command({"cmd": cmd})
                    return self.send_json({"ok": True})
                return self.send_json({"error": "Ukendt kommando"}, 400)
            if path == "/api/config":
                return self.send_json(public_config())
            if path == "/api/data/status":
                return self.send_json(auto_status())
            if path == "/api/data/refresh":
                threading.Thread(target=refresh_all_data, daemon=True).start()
                return self.send_json({"ok": True})
            if path == "/api/playoff/players":
                season = int(qs.get("season", [CONFIG["season"]])[0])
                data, ts, src = cached_json(f"playoff_{season}_players",
                                            f"{INTERNAL_BASE}/Playoff/{season}/players", force="refresh" in qs)
                prefetch_photos([str(p.get("steamId")) for p in data or []])
                return self.send_json({"season": season, "fetched": ts, "source": src, "players": data})
            if path == "/api/series/list":
                return self.send_json({"series": fetch_series_list(int(CONFIG["season"]), force="refresh" in qs)})
            if path == "/api/series":
                mid = qs.get("id", [""])[0]
                if not SAFE_ID.match(mid):
                    return self.send_json({"error": "Ugyldigt id"}, 400)
                try:
                    return self.send_json(fetch_series(mid, force="refresh" in qs))
                except Exception as e:  # noqa: BLE001
                    return self.send_json({"error": str(e)}, 502)
            if path == "/api/playoff/overview":
                season = int(qs.get("season", [CONFIG["season"]])[0])
                data, ts, src = cached_json(f"playoff_{season}_overview",
                                            f"{INTERNAL_BASE}/Playoff/{season}/overview", force="refresh" in qs)
                slim = {k: data.get(k) for k in ("title", "season", "champion", "totals", "records", "found")}
                slim["series"] = [{k: s_.get(k) for k in ("stage", "score1", "score2", "team1", "team2", "winnerId", "complete")}
                                  for s_ in (data.get("series") or [])]
                br = data.get("bracket") or {}
                tm = lambda t: {"name": t.get("name"), "teamId": t.get("teamId"), "logo": t.get("logo")} if t else None  # noqa: E731
                slim["bracket"] = {
                    "format": br.get("format"),
                    "sections": [{"key": sec.get("key"), "rounds": [{"n": r.get("roundNumber"), "matches": [
                        {"team1": tm(m.get("team1")), "team2": tm(m.get("team2")), "score1": m.get("score1"),
                         "score2": m.get("score2"), "winnerId": m.get("winnerId"), "done": m.get("isComplete")}
                        for m in r.get("matches") or []]} for r in sec.get("rounds") or []]}
                        for sec in br.get("sections") or []],
                }
                return self.send_json({"fetched": ts, "source": src, "overview": slim})
            if path == "/api/league/players":
                season = int(qs.get("season", [CONFIG["season"]])[0])
                data, ts, src = fetch_league_players(season, force="refresh" in qs)
                prefetch_photos([r["steamId"] for r in data["league"]])
                return self.send_json({"season": season, "fetched": ts, "source": src,
                                       "players": data["league"], "playoffScope": data["playoff"]})
            if path == "/api/standings":
                season = int(qs.get("season", [CONFIG["season"]])[0])
                rows, ts, src = fetch_standings(season, force="refresh" in qs)
                return self.send_json({"season": season, "fetched": ts, "source": src, "standings": rows})
            if path == "/api/psphotos":
                return self.send_json(list_ps_photos())
            if path.startswith("/psphoto/"):
                sid = path[len("/psphoto/"):]
                return self.send_file(ps_photo(sid) if SAFE_ID.match(sid) else None, cache=True)
            if path.startswith("/api/public/"):
                return self.public_proxy(path[len("/api/public"):], u.query)
            if path == "/api/rundown":
                return self.send_json(read_rundown())
            if path == "/api/photos":
                return self.send_json(list_photos())
            if path.startswith("/sponsorlogo/"):
                sid = path[len("/sponsorlogo/"):]
                return self.send_file(find_file(SPONSOR_DIR, sid) if SAFE_ID.match(sid) else None)
            if path.startswith("/itemphoto/"):
                parts = path[len("/itemphoto/"):].split("/")
                if len(parts) == 2 and all(SAFE_ID.match(x) for x in parts):
                    return self.send_file(find_file(ITEM_PHOTO_DIR, f"{parts[0]}__{parts[1]}"))
                return self.send_error(404)
            if path.startswith("/photos/"):
                sid = path[len("/photos/"):]
                return self.send_file(find_file(PHOTO_DIR, sid) if SAFE_ID.match(sid) else None)
            if path.startswith("/asset/"):
                name = path[len("/asset/"):]
                return self.send_file(asset_path(name) if name in ASSETS else None)
            if path == "/logo":
                return self.logo_proxy(qs.get("u", [""])[0])
            return self.send_error(404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:  # noqa: BLE001
            print(f"[fejl] {path}: {e}")
            try:
                self.send_json({"error": str(e)}, 502)
            except Exception:  # noqa: BLE001
                pass

    # ---------------------------------------------------------------- POST
    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        client = self.headers.get("X-Client")
        try:
            body = self.read_json()
            if path == "/api/monitor/open":
                return self.send_json({"ok": True, "how": open_monitor()})
            if path == "/api/show":
                if "segment" in body:
                    return self.send_json(BUS.publish("show", body.get("graphic"), body.get("cueId"), body.get("segment")))
                return self.send_json(BUS.publish("show", body.get("graphic"), body.get("cueId")))
            if path == "/api/segment":
                st = BUS.state
                return self.send_json(BUS.publish(st["action"], st["graphic"], st["cueId"], body.get("segment")))
            if path == "/api/update/install":
                if UPDATE_STATE.get("running"):
                    return self.send_json({"error": "Opdatering er allerede i gang"}, 409)
                info = updater.check(CONFIG.get("updateRepo"), CONFIG.get("updateToken"), VERSION)
                if not info.get("ok") or not info.get("available"):
                    return self.send_json({"error": info.get("error") or "Ingen ny version"}, 400)
                threading.Thread(target=run_update, args=(info,), daemon=True).start()
                return self.send_json({"ok": True, "latest": info["latest"]})
            if path == "/api/update/manual":
                # åbn release-siden i browseren, så installationsprogrammet kan hentes manuelt
                url = UPDATE_STATE.get("url") or f"https://github.com/{CONFIG.get('updateRepo')}/releases/latest"
                webbrowser.open(url)
                return self.send_json({"ok": True, "url": url})
            if path == "/api/refresh":
                # opdatér indholdet af den grafik der er LIVE (fx nyt billede) uden at animere den ind igen
                with BUS.lock:
                    if BUS.state.get("action") == "show" and BUS.state.get("cueId") == body.get("cueId"):
                        BUS.state["graphic"] = body.get("graphic")
                BUS.broadcast("refresh", {"cueId": body.get("cueId"), "graphic": body.get("graphic")})
                return self.send_json({"ok": True})
            if path == "/api/hide":
                return self.send_json(BUS.publish("hide"))
            if path == "/api/place":
                # flyt den grafik der er live (fra layout-editoren) uden ny animation
                BUS.broadcast("place", {"cueId": body.get("cueId"), "layout": body.get("layout"), "style": body.get("style")})
                return self.send_json({"ok": True})
            if path == "/api/rundown":
                if not isinstance(body.get("items"), list):
                    return self.send_json({"error": "items mangler"}, 400)
                write_rundown({"items": body["items"], "saved": time.time()})
                refresh_hotkeys()
                BUS.broadcast("rundown", {"by": client}, except_id=client)
                return self.send_json({"ok": True, "hotkeyStatus": HOTKEYS.status})
            if path == "/api/sponsorlogo":
                sid = str(body.get("id", ""))
                if not SAFE_ID.match(sid):
                    return self.send_json({"error": "Ugyldigt id"}, 400)
                old = find_file(SPONSOR_DIR, sid)
                if old:
                    os.remove(old)
                if body.get("delete"):
                    return self.send_json({"ok": True})
                ext, raw = decode_image(body.get("dataUrl"))
                with open(os.path.join(SPONSOR_DIR, f"{sid}.{ext}"), "wb") as f:
                    f.write(raw)
                return self.send_json({"ok": True, "v": int(time.time())})
            if path == "/api/itemphoto":
                item_id, sid = str(body.get("itemId", "")), str(body.get("steamId", ""))
                if not (SAFE_ID.match(item_id) and SAFE_ID.match(sid)):
                    return self.send_json({"error": "Ugyldigt id"}, 400)
                stem = f"{item_id}__{sid}"
                old = find_file(ITEM_PHOTO_DIR, stem)
                if old:
                    os.remove(old)
                if body.get("delete"):
                    return self.send_json({"ok": True})
                ext, raw = decode_image(body.get("dataUrl"))
                with open(os.path.join(ITEM_PHOTO_DIR, f"{stem}.{ext}"), "wb") as f:
                    f.write(raw)
                return self.send_json({"ok": True, "v": int(time.time())})
            if path == "/api/photo":
                sid = str(body.get("steamId", ""))
                if not SAFE_ID.match(sid):
                    return self.send_json({"error": "Ugyldigt id"}, 400)
                old = find_file(PHOTO_DIR, sid)
                if old:
                    os.remove(old)
                if body.get("delete"):
                    return self.send_json({"ok": True})
                ext, raw = decode_image(body.get("dataUrl"))
                with open(os.path.join(PHOTO_DIR, f"{sid}.{ext}"), "wb") as f:
                    f.write(raw)
                return self.send_json({"ok": True, "v": int(time.time())})
            if path == "/api/asset":
                name = body.get("name")
                if name not in ASSETS:
                    return self.send_json({"error": "Ukendt asset"}, 400)
                old = find_file(BRAND_DIR, name)
                if old:
                    os.remove(old)
                if not body.get("delete"):
                    ext, raw = decode_image(body.get("dataUrl"))
                    with open(os.path.join(BRAND_DIR, f"{name}.{ext}"), "wb") as f:
                        f.write(raw)
                BUS.broadcast("config", {})
                return self.send_json({"ok": True, "assets": asset_versions()})
            if path == "/api/config":
                if "season" in body:
                    try:
                        body["season"] = max(1, int(body["season"]))
                        AUTO["next"] = 0
                    except (TypeError, ValueError):
                        body.pop("season")
                for k in ("minMaps", "leagueMinMaps", "defaultSource", "accentColor", "mvpColor", "eventTitle", "season", "cacheSeconds",
                          "showLogo", "defaultScale", "socialIconsWhite", "monitorAutoOpen", "refreshMinutes"):
                    if k in body:
                        CONFIG[k] = body[k]
                if "refreshMinutes" in body:
                    AUTO["next"] = 0
                if isinstance(body.get("hotkeys"), dict):
                    CONFIG["hotkeys"] = {k: str(body["hotkeys"].get(k) or "") for k in ("next", "prev", "take", "out")}
                if body.get("apiKey"):
                    CONFIG["apiKey"] = str(body["apiKey"]).strip()
                if "updateRepo" in body:
                    CONFIG["updateRepo"] = str(body["updateRepo"] or "").strip().strip("/")
                if body.get("updateToken"):
                    CONFIG["updateToken"] = str(body["updateToken"]).strip()
                save_config(CONFIG)
                refresh_hotkeys()
                BUS.broadcast("config", {})
                return self.send_json({"ok": True, "hotkeyStatus": HOTKEYS.status})
            return self.send_error(404)
        except Exception as e:  # noqa: BLE001
            print(f"[fejl] {path}: {e}")
            return self.send_json({"error": str(e)}, 500)

    # ---------------------------------------------------------------- SSE
    def sse(self, qs):
        role = qs.get("role", ["overlay"])[0]
        cid = qs.get("id", [""])[0] or None
        primary = qs.get("primary", ["0"])[0] == "1"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        c = BUS.subscribe(role, cid, primary)
        try:
            self.wfile.write(f"event: state\ndata: {json.dumps({**BUS.state, 'now': time.time()}, ensure_ascii=False)}\n\n".encode())
            self.wfile.flush()
            while True:
                try:
                    msg = c.q.get(timeout=15)
                    self.wfile.write(msg.encode())
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            BUS.unsubscribe(c)
            self.close_connection = True

    # ---------------------------------------------------------------- proxies
    def public_proxy(self, sub, query):
        key = CONFIG.get("apiKey")
        if not key:
            return self.send_json({"error": "Ingen API-nøgle gemt"}, 400)
        if not re.match(r"^/[A-Za-z0-9/_-]+$", sub):
            return self.send_json({"error": "Ugyldig sti"}, 400)
        url = PUBLIC_BASE + sub + (("?" + query) if query else "")
        try:
            data, ts, src = cached_json("public_" + hashlib.sha1(url.encode()).hexdigest()[:16], url,
                                        headers={"X-API-Key": key}, force="refresh=1" in (query or ""))
            return self.send_json({"fetched": ts, "source": src, "data": data})
        except urllib.error.HTTPError as e:
            return self.send_json({"error": f"PowerStats svarede {e.code}"}, e.code)

    def logo_proxy(self, url):
        p = urllib.parse.urlparse(url)
        if p.scheme != "https" or p.hostname not in LOGO_HOSTS:
            return self.send_error(400)
        name = hashlib.sha1(url.encode()).hexdigest()
        cached = [f for f in os.listdir(LOGO_DIR) if f.startswith(name)]
        if cached:
            return self.send_file(os.path.join(LOGO_DIR, cached[0]), cache=True)
        if MOCK:  # testlogo: skjold med initialer
            q = urllib.parse.parse_qs(p.query).get("id", ["?"])[0]
            hue = int(hashlib.md5(q.encode()).hexdigest()[:2], 16) * 360 // 256
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 4 92 18v32c0 24-18 40-42 46C26 90 8 74 8 50V18z" '
                   f'fill="hsl({hue},70%,45%)" stroke="#fff" stroke-width="4"/><text x="50" y="62" font-size="30" font-family="Arial" '
                   f'font-weight="900" fill="#fff" text-anchor="middle">{q[:3].upper()}</text></svg>').encode()
            return self.send_bytes(svg, "image/svg+xml")
        try:
            _, ctype, data = http_get(url)
        except Exception:  # noqa: BLE001
            return self.send_error(502)
        ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
               "image/svg+xml": ".svg", "image/gif": ".gif"}.get(ctype.split(";")[0].strip(), ".png")
        with open(os.path.join(LOGO_DIR, name + ext), "wb") as f:
            f.write(data)
        return self.send_file(os.path.join(LOGO_DIR, name + ext), cache=True)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = sys.platform != "win32"  # på Windows ville det tillade to servere på samme port


# --------------------------------------------------------------------------- opdatering

UPDATE_STATE = {"running": False, "done": 0, "total": 0, "error": None, "phase": ""}
EDGE_PROC = {"p": None}
WINDOWS = {"webview": False, "base": "", "monitor_opened": 0.0}


def open_monitor():
    """Åbner værtsskærmen (alle grafikker i fuld skærm) i et nyt vindue."""
    if any(c.role == "monitor" for c in list(BUS.clients)):
        return "already"
    if time.time() - WINDOWS["monitor_opened"] < 6:  # vinduet er ved at starte
        return "already"
    WINDOWS["monitor_opened"] = time.time()
    url = (WINDOWS["base"] or f"http://localhost:{CONFIG['port']}") + "/monitor"
    if WINDOWS["webview"]:
        try:
            import webview
            webview.create_window("PowerOverlay – Værtsskærm", url, width=1280, height=760,
                                  background_color="#000000")
            return "webview"
        except Exception as e:  # noqa: BLE001
            print(f"[værtsskærm] pywebview fejlede ({e}) – prøver Edge")
    edge = find_edge()
    if edge:
        subprocess.Popen([edge, f"--app={url}", "--new-window", f"--user-data-dir={os.path.join(DATA_DIR, 'monitor-profile')}",
                          "--no-first-run", "--no-default-browser-check", "--window-size=1280,760"])
        return "edge"
    webbrowser.open(url)
    return "browser"


def run_update(info):
    UPDATE_STATE.update(running=True, done=0, total=info.get("size") or 0, error=None, phase="Henter")
    BUS.broadcast("update", dict(UPDATE_STATE))
    last = [0.0]

    def prog(done, total):
        UPDATE_STATE.update(done=done, total=total or UPDATE_STATE["total"])
        if time.time() - last[0] > 0.3:
            last[0] = time.time()
            BUS.broadcast("update", dict(UPDATE_STATE))
    try:
        if "setup" in (info.get("assetName") or "").lower():
            updater.install_setup(CONFIG.get("updateRepo"), CONFIG.get("updateToken"), info["assetId"], info["latest"], prog)
        else:
            updater.install(CONFIG.get("updateRepo"), CONFIG.get("updateToken"), info["assetId"], prog)
        UPDATE_STATE.update(phase="Genstarter")
        print(f"[opdatering] Installerer {info.get('assetName')}")
        BUS.broadcast("update", dict(UPDATE_STATE))
        print(f"[opdatering] Version {info['latest']} hentet – genstarter")
        time.sleep(1.2)
        if EDGE_PROC["p"]:
            try:
                EDGE_PROC["p"].terminate()
            except Exception:  # noqa: BLE001
                pass
        os._exit(0)
    except Exception as e:  # noqa: BLE001
        import traceback
        print(f"[opdatering] Fejl: {e}\n{traceback.format_exc()}")
        UPDATE_STATE.update(running=False, error=str(e), phase="Fejl", url=info.get("url"))
        BUS.broadcast("update", dict(UPDATE_STATE))


# --------------------------------------------------------------------------- programvindue

def find_edge():
    cands = [
        os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), r"Microsoft\Edge\Application\msedge.exe"),
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), r"Microsoft\Edge\Application\msedge.exe"),
        os.path.join(os.environ.get("LocalAppData", ""), r"Microsoft\Edge\Application\msedge.exe"),
    ]
    for c in cands:
        if c and os.path.exists(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome") or shutil.which("google-chrome")


def open_window(url):
    """Åbner kontrolpanelet som et selvstændigt vindue. Blokerer til vinduet lukkes."""
    if "--browser" not in sys.argv:
        try:
            import webview  # pywebview
            win = webview.create_window(WINDOW_TITLE, url + "?primary=1", width=1440, height=900,
                                        min_size=(900, 600), background_color="#0e1117")
            WINDOWS["webview"] = True
            webview.start(private_mode=False, storage_path=os.path.join(DATA_DIR, "webview"))
            return True
        except ImportError:
            print("[vindue] pywebview ikke installeret – prøver Edge app-tilstand")
        except Exception as e:  # noqa: BLE001
            print(f"[vindue] pywebview fejlede ({e}) – prøver Edge app-tilstand")

        edge = find_edge()
        if edge:
            profile = os.path.join(DATA_DIR, "app-profile")
            proc = subprocess.Popen([edge, f"--app={url}?primary=1", f"--user-data-dir={profile}",
                                     "--no-first-run", "--no-default-browser-check", "--window-size=1440,900"])
            EDGE_PROC["p"] = proc
            t0 = time.time()
            proc.wait()
            # Lukker Edge med det samme, har den afleveret vinduet til en anden proces:
            # så kører vi videre, så længe panelet er forbundet.
            if time.time() - t0 < 8:
                wait_for_controls_to_close()
            return True

    webbrowser.open(url)
    wait_for_controls_to_close()
    return True


def wait_for_controls_to_close(grace=12):
    """Kører videre så længe mindst ét kontrolpanel er forbundet."""
    start = time.time()
    while True:
        time.sleep(1)
        if BUS.controls():
            continue
        if not BUS.ever_had_control and time.time() - start < 60:
            continue
        if time.time() - BUS.last_control_seen > grace:
            return


def port_in_use(host, port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex((host if host != "0.0.0.0" else "127.0.0.1", port)) == 0


def main():
    host, port = CONFIG["host"], int(CONFIG["port"])
    base = f"http://{'localhost' if host in ('127.0.0.1', '0.0.0.0') else host}:{port}"
    headless = "--no-window" in sys.argv or "--no-browser" in sys.argv

    if port_in_use(host, port):
        print(f"[start] Port {port} er allerede i brug – PowerOverlay kører sikkert allerede. Åbner vinduet.")
        if not headless:
            open_window(base + "/control")
        return

    WINDOWS["base"] = base
    threading.Thread(target=auto_refresh_loop, daemon=True).start()
    srv = Server((host, port), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    refresh_hotkeys()

    print("=" * 66)
    print(f"  {APP_NAME} {VERSION}{'  [TESTDATA]' if MOCK else ''}")
    print(f"  OBS Browser Source (3840x2160 anbefales): {base}/overlay")
    print(f"  Kontrolpanel som OBS-dock:      {base}/control")
    print(f"  Data-mappe: {DATA_DIR}")
    if MIGRATED_FROM:
        print(f"  Data hentet fra tidligere udgave: {MIGRATED_FROM}")
    print(f"  Hotkeys: {HOTKEYS.status}")
    print("=" * 66)

    try:
        if headless:
            while True:
                time.sleep(3600)
        else:
            open_window(base + "/control")
    except KeyboardInterrupt:
        pass
    finally:
        srv.shutdown()


if __name__ == "__main__":
    main()
