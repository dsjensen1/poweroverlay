"""
Opdatering af PowerOverlay fra et (privat) GitHub-repo via GitHub Releases.

* check()   – spørger GitHub om seneste release og sammenligner med den kørende version
* install() – henter den nye exe, skriver et lille hjælpescript der udskifter filen
              når programmet er lukket, og genstarter programmet

Adgangsnøglen er en "fine-grained personal access token" med KUN læseadgang (Contents: Read)
til det ene repo. Den gemmes i config.json på pc'en – aldrig i koden.
"""

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

API = "https://api.github.com"


def _version_tuple(v):
    v = (v or "").strip().lstrip("vV")
    parts = []
    for p in v.split("."):
        num = "".join(ch for ch in p if ch.isdigit())
        parts.append(int(num) if num else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def is_newer(latest, current):
    return _version_tuple(latest) > _version_tuple(current)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _gh(url, token, accept="application/vnd.github+json", timeout=20):
    req = urllib.request.Request(url, headers={
        "Accept": accept,
        "User-Agent": "PowerOverlay-updater",
        "X-GitHub-Api-Version": "2022-11-28",
        **({"Authorization": f"Bearer {token}"} if token else {}),
    })
    return req


def check(repo, token, current_version):
    """Returnerer dict med status. Kaster ikke – fejl beskrives i 'error'."""
    if not repo:
        return {"ok": False, "error": "Intet repo sat (Indstillinger → Opdateringer)"}
    try:
        with urllib.request.urlopen(_gh(f"{API}/repos/{repo}/releases/latest", token), timeout=20) as r:
            rel = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        msg = {401: "Adgangsnøglen er ugyldig eller udløbet",
               403: "Adgangsnøglen har ikke adgang til repo'et",
               404: "Repo eller release blev ikke fundet (er nøglen sat, og findes der en release?)"}.get(e.code, f"GitHub svarede {e.code}")
        return {"ok": False, "error": msg}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"Kunne ikke kontakte GitHub: {e}"}
    tag = rel.get("tag_name") or ""
    assets = [a for a in rel.get("assets", []) if a.get("name", "").lower().endswith(".exe")]
    # installationsprogrammet foretrækkes – det er den sikre måde at opdatere på
    asset = next((a for a in assets if "setup" in a["name"].lower()), None) or (assets[0] if assets else None)
    return {
        "ok": True,
        "current": current_version,
        "latest": tag.lstrip("vV"),
        "available": bool(asset) and is_newer(tag, current_version),
        "notes": (rel.get("body") or "").strip()[:2000],
        "published": rel.get("published_at"),
        "assetId": asset.get("id") if asset else None,
        "url": rel.get("html_url"),
        "assetName": asset.get("name") if asset else None,
        "size": asset.get("size") if asset else None,
    }


def download_asset(repo, token, asset_id, dest, progress=None):
    """Hent release-filen. GitHub sender en redirect til en signeret URL – den hentes UDEN nøglen."""
    opener = urllib.request.build_opener(_NoRedirect)
    req = _gh(f"{API}/repos/{repo}/releases/assets/{asset_id}", token, accept="application/octet-stream")
    try:
        resp = opener.open(req, timeout=30)
        url = None
    except urllib.error.HTTPError as e:
        if e.code in (301, 302, 303, 307, 308):
            url = e.headers.get("Location")
            resp = None
        else:
            raise
    if url:
        resp = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "PowerOverlay-updater"}), timeout=60)
    total = int(resp.headers.get("Content-Length") or 0)
    done = 0
    with resp, open(dest, "wb") as f:
        while True:
            chunk = resp.read(1 << 16)
            if not chunk:
                break
            f.write(chunk)
            done += len(chunk)
            if progress:
                progress(done, total)
    if total and done != total:
        raise IOError("Download blev afbrudt")
    if os.path.getsize(dest) < 1_000_000:
        raise IOError("Den hentede fil er for lille til at være programmet")


def install_setup(repo, token, asset_id, version, progress=None):
    """Henter PowerOverlay-Setup.exe og kører det stille. Installationen lukker programmet,
    lægger den nye version ind og starter programmet igen."""
    if sys.platform != "win32":
        raise RuntimeError("Opdatering virker kun på Windows")
    folder = os.path.join(tempfile.gettempdir(), "PowerOverlay-update")
    os.makedirs(folder, exist_ok=True)
    # ryd gamle forsøg (filer der stadig er låst, springes bare over)
    for name in os.listdir(folder):
        try:
            os.remove(os.path.join(folder, name))
        except OSError:
            pass
    # nyt filnavn hver gang – en tidligere fil kan være låst af Windows Defender eller en kørende installation
    setup = os.path.join(folder, f"PowerOverlay-Setup-{version}-{int(time.time())}.exe")
    download_asset(repo, token, asset_id, setup, progress)

    args = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-"]
    last = None
    # Windows Defender scanner ofte en ny exe i et par sekunder – prøv igen et stykke tid
    for attempt in range(12):
        time.sleep(1.5 if attempt == 0 else 2)
        try:
            subprocess.Popen([setup] + args, creationflags=0x00000200, close_fds=True, cwd=folder,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except OSError as e:
            last = e
    try:
        os.startfile(setup, "open", " ".join(args), folder)   # sidste udvej via Windows-skallen
        return True
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(f"Installationsprogrammet kunne ikke startes ({last or e}). Filen ligger her: {setup}")


def install(repo, token, asset_id, progress=None):
    """
    Henter ny exe ved siden af den nuværende og starter et hjælpescript, der venter på at
    programmet lukker, udskifter filen og starter den nye version. Kun når vi kører som exe.
    """
    if not getattr(sys, "frozen", False) or sys.platform != "win32":
        raise RuntimeError("Automatisk opdatering virker kun i den byggede PowerOverlay.exe på Windows")
    exe = sys.executable
    folder = os.path.dirname(exe)
    new = os.path.join(folder, "PowerOverlay.new.exe")
    download_asset(repo, token, asset_id, new, progress)

    pid = os.getpid()
    bat = os.path.join(tempfile.gettempdir(), f"poweroverlay_update_{int(time.time())}.bat")
    with open(bat, "w", encoding="utf-8") as f:
        f.write(f"""@echo off
chcp 65001 >nul
rem Venter til PowerOverlay (PID {pid}) er lukket
:wait
tasklist /FI "PID eq {pid}" 2>nul | find "{pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)
set tries=0
:move
move /Y "{new}" "{exe}" >nul 2>&1 && goto started
set /a tries+=1
if %tries% GEQ 15 goto started
timeout /t 1 /nobreak >nul
goto move
:started
start "" "{exe}"
del "%~f0"
""")
    flags = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    subprocess.Popen(["cmd", "/c", bat], creationflags=flags, close_fds=True,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return True
