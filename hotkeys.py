"""
Globale hotkeys på Windows (virker også når OBS eller spillet har fokus).
Bruger RegisterHotKey via ctypes – ingen ekstra pakker.
"""

import sys
import threading

MODS = {"CTRL": 0x0002, "CONTROL": 0x0002, "ALT": 0x0001, "SHIFT": 0x0004, "WIN": 0x0008}
MOD_NOREPEAT = 0x4000
WM_HOTKEY = 0x0312
WM_APP_RELOAD = 0x8000 + 1

VK = {
    "SPACE": 0x20, "ENTER": 0x0D, "TAB": 0x09, "ESC": 0x1B, "BACKSPACE": 0x08,
    "PAGEUP": 0x21, "PAGEDOWN": 0x22, "END": 0x23, "HOME": 0x24,
    "LEFT": 0x25, "UP": 0x26, "RIGHT": 0x27, "DOWN": 0x28,
    "INSERT": 0x2D, "DELETE": 0x2E, "PAUSE": 0x13, "SCROLLLOCK": 0x91,
    "NUMADD": 0x6B, "NUMSUB": 0x6D, "NUMMUL": 0x6A, "NUMDIV": 0x6F, "NUMDECIMAL": 0x6E,
}
VK.update({f"F{i}": 0x70 + i - 1 for i in range(1, 25)})
VK.update({f"NUM{i}": 0x60 + i for i in range(10)})
VK.update({chr(c): c for c in range(ord("A"), ord("Z") + 1)})
VK.update({str(i): ord(str(i)) for i in range(10)})


def parse(combo):
    """'Ctrl+Shift+F5' -> (mods, vk). Returnerer None hvis ugyldig."""
    if not combo or not isinstance(combo, str):
        return None
    parts = [p.strip().upper() for p in combo.split("+") if p.strip()]
    if not parts:
        return None
    mods, key = 0, None
    for p in parts:
        if p in MODS:
            mods |= MODS[p]
        elif p in VK and key is None:
            key = VK[p]
        else:
            return None
    if key is None:
        return None
    return mods, key


class HotkeyManager:
    """Kører sin egen tråd med Windows-beskedløkke. on_fire(action_dict) kaldes ved tryk."""

    def __init__(self, on_fire):
        self.on_fire = on_fire
        self.supported = sys.platform == "win32"
        self.bindings = []          # [(combo, action)]
        self.status = {"supported": self.supported, "registered": [], "failed": []}
        self._ids = {}
        self._tid = None
        self._ready = threading.Event()
        if self.supported:
            threading.Thread(target=self._run, name="hotkeys", daemon=True).start()
            self._ready.wait(3)

    def set_bindings(self, bindings):
        self.bindings = [(c, a) for c, a in bindings if c]
        if not self.supported:
            self.status = {"supported": False, "registered": [], "failed": [c for c, _ in self.bindings]}
            return
        if self._tid:
            import ctypes
            ctypes.windll.user32.PostThreadMessageW(self._tid, WM_APP_RELOAD, 0, 0)

    # ---------------------------------------------------------------- intern
    def _register_all(self):
        import ctypes
        user32 = ctypes.windll.user32
        for hid in list(self._ids):
            user32.UnregisterHotKey(None, hid)
        self._ids.clear()
        registered, failed, seen = [], [], set()
        next_id = 1
        for combo, action in self.bindings:
            parsed = parse(combo)
            if not parsed:
                failed.append({"combo": combo, "reason": "ugyldig"})
                continue
            if parsed in seen:
                failed.append({"combo": combo, "reason": "bruges to gange"})
                continue
            seen.add(parsed)
            mods, vk = parsed
            if user32.RegisterHotKey(None, next_id, mods | MOD_NOREPEAT, vk):
                self._ids[next_id] = action
                registered.append(combo)
            else:
                failed.append({"combo": combo, "reason": "optaget af et andet program"})
            next_id += 1
        self.status = {"supported": True, "registered": registered, "failed": failed}
        if failed:
            print(f"[hotkeys] Kunne ikke registrere: {failed}")

    def _run(self):
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        self._tid = ctypes.windll.kernel32.GetCurrentThreadId()
        msg = wintypes.MSG()
        # sørg for at tråden har en beskedkø før PostThreadMessage bruges
        user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)
        self._ready.set()
        self._register_all()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == WM_HOTKEY:
                action = self._ids.get(int(msg.wParam))
                if action:
                    try:
                        self.on_fire(action)
                    except Exception as e:  # noqa: BLE001
                        print(f"[hotkeys] Fejl: {e}")
            elif msg.message == WM_APP_RELOAD:
                self._register_all()
