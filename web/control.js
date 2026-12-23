/* Kontrolpanel: rundown/queue, TAKE/NÆSTE/OUT, layout-editor, hotkeys, billeder og indstillinger. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const CLIENT_ID = uid();
  const PRIMARY = new URLSearchParams(location.search).get("primary") === "1";

  const S = {
    config: {}, players: [], league: [], seasonPlayers: [], standings: [], overview: null, photos: {}, psPhotos: {}, items: [],
    formPlayers: [], formStats: [], formTeams: [], formHosts: [], formSponsors: [], seriesList: null, seriesCache: {},
    selected: 0, liveCueId: null, editingId: null,
  };

  // ============================================================ util
  // Grundspillets slutstilling, sæson 33 (kan rettes i formularen)
  const ACTUAL_DEFAULT = ["STATE", "EAC EXTRA", "XI Esport", "MASONIC", "Linx Legacy", "ECSTATIC", "STRUGGLETONY", "MASQ"];
  function toast(msg, err) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (err ? " err" : "");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.className = "toast"), 2600);
  }

  async function api(path, body) {
    const r = await fetch(path, body === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json", "X-Client": CLIENT_ID }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  const readFile = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  let fileCb = null;
  function pickFile(cb) { fileCb = cb; $("#fileInput").value = ""; $("#fileInput").click(); }
  $("#fileInput").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f || !fileCb) return;
    if (f.size > 15 * 1024 * 1024) return toast("Filen er for stor (maks 15 MB)", true);
    try { await fileCb(await readFile(f)); } catch (err) { toast(err.message, true); }
  });

  const frame = () => $("#preview").contentWindow;
  const assetUrl = (n) => `/asset/${n}?v=${(S.config.assets || {})[n] || 0}`;

  // ============================================================ grafik
  const ctx = () => ({
    players: S.players, league: S.league, seasonPlayers: S.seasonPlayers, standings: S.standings, overview: S.overview,
    minMaps: Number(S.config.minMaps) || 2, leagueMinMaps: Number(S.config.leagueMinMaps) || 3,
    season: S.config.season, eventTitle: S.config.eventTitle,
  });

  function photoOf(id) {
    if (S.photos[id]) return `/photos/${id}?v=${S.photos[id]}`;
    if (S.psPhotos[id]) return `/psphoto/${id}?v=${S.psPhotos[id]}`;
    return "";
  }
  /** item: billeder der kun gælder denne grafik (item.photos = { steamId: version }) vinder over alt andet. */
  function enrich(p, item) {
    const ov = item && item.photos && item.photos[p.steamId];
    const photo = ov ? `/itemphoto/${item.id}/${p.steamId}?v=${ov}` : photoOf(p.steamId);
    return { ...p, logoSrc: PS.logoSrc(p.logo), photo };
  }

  const defaultLayout = (item) => ({ x: 960, y: item && item.type === "lower" ? 930 : item && item.type === "sponsors" ? 960 : item && item.type === "hosts" ? 880 : 540, scale: Number(S.config.defaultScale) || 1 });
  const isHosts = (it) => it && it.type === "hosts";
  const layoutOf = (item) => ({ ...defaultLayout(item), ...(item.layout || {}) });

  function resolve(item) {
    const g = PS.buildGraphic(item, ctx());
    if (!g) return null;
    if (g.rows) g.rows = g.rows.map((r) => (r.player ? { ...r, player: enrich(r.player, item) } : r));
    if (g.player) g.player = enrich(g.player, item);
    if (g.columns && g.layout === "compare") g.columns = g.columns.map((c) => ({ ...c, player: enrich(c.player, item) }));
    if (g.teams) g.teams = g.teams.map((t) => ({ ...t, roster: t.roster.map((r) => ({ ...r, player: enrich(r.player, item) })) }));
    g.layout_pos = layoutOf(item);
    if (item.style) g.style = item.style;
    return g;
  }

  const nameOf = (id) => { const p = PS.allPlayers(ctx()).find((x) => x.steamId === id); return p ? p.name : "?"; };
  function describe(item) {
    const label = PS.TYPE_LABELS[item.type] || item.type;
    const src = item.source && item.source !== "playoff" ? ` · ${PS.SOURCES[item.source]}` : "";
    const pl = item.steamId ? PS.allPlayers(ctx()).find((p) => p.steamId === item.steamId) : null;
    let sub = "";
    const secTxt = (it) => (it.sections && it.sections.length ? it.sections : ["playoff", "league"])
      .map((k) => ({ playoff: "Playoff", league: "Grundspil", season: "Liga+Playoff" }[k])).join(" + ") + (it.showForm ? " + Form" : "") + (it.vsPlayoff || it.vsNonPlayoff || it.vsTop || it.vsBottom ? " + mod hold" : "");
    if (item.type === "lower") sub = (pl ? `${pl.name} · ${pl.team}` : "Vælg spiller") + src;
    else if (item.type === "form") sub = (pl ? `${pl.name} · ${pl.team}` : "Vælg spiller") + ` · ${PS.SOURCES[item.source || "playoff"]}${item.lastN ? ` · seneste ${item.lastN}` : ""}`;
    else if (item.type === "series") sub = item.seriesData ? `${item.seriesData.player.name} · ${item.seriesData.label}` + (item.sections && item.sections.length ? " + " + secTxt(item) : "") : "Vælg serie";
    else if (item.type === "player") sub = (pl ? `${pl.name} · ${pl.team}` : "Vælg spiller") + " · " + secTxt(item);
    else if (item.type === "mvp") {
      const g = S.players.length ? resolve(item) : null;
      const who = g && g.player ? `${item.steamId ? "" : "Auto: "}${g.player.name} (${g.player.team})` : "";
      sub = who + " · " + secTxt(item) + (item.rankBy && item.rankBy !== "auto" ? ` · placering: ${{ playoff: "playoff", league: "grundspil", season: "liga+playoff", none: "skjult" }[item.rankBy]}` : "");
    } else if (item.type === "custom") {
      const m = PS.METRICS[item.metric];
      sub = `${m ? m.label : item.metric} · ${item.count || 5}${(item.teams || []).length ? " · " + item.teams.join(", ") : ""}${src}`;
    } else if (item.type === "compare") sub = (item.players || []).map(nameOf).join(" vs ") + src;
    else if (item.type === "team") sub = (item.teams || []).join(" · ") + src;
    else if (item.type === "standings") sub = (item.teams || []).length ? "Fremhæver " + item.teams.join(", ") : "Hele tabellen";
    else if (item.type === "topic") sub = item.subtitle || "";
    else if (item.type === "prediction") {
      sub = "Spået: " + (item.predicted || PS.PREDICTION_DEFAULT).slice(0, 3).join(", ") + " …";
    }
    else if (item.type === "podium") {
      const auto = PS.podiumFromBracket(ctx());
      sub = [0, 1, 2].map((i) => `${i + 1}. ${(item.podium && item.podium[i]) || auto[i] || "?"}`).join("  ");
    } else if (item.type === "bracket") sub = "Hele slutspillet fra PowerStats";
    else if (item.type === "hosts") sub = (item.hosts || []).map((h) => h.nick || h.first || h.last).join(" · ");
    else {
      const g = S.players.length ? resolve(item) : null;
      sub = (g && g.rows ? g.rows.map((r) => r.player.name).join(", ") : "") + src;
    }
    if (item.autoOut) sub += ` · auto-OUT ${item.autoOut}s`;
    if (item.planSec) sub += ` · ⏱ ${fmtDur(item.planSec)}`;
    const title = item.title || (S.players.length ? resolve(item)?.title : null) || label;
    return { label, title, sub };
  }

  // ============================================================ rundown
  function renderRundown() {
    const ol = $("#rundown");
    if (!S.items.length) { ol.innerHTML = `<li class="hint">Rundown er tom. Tilføj grafik nedenfor.</li>`; return; }
    ol.innerHTML = S.items.map((it, i) => {
      const d = describe(it);
      const ok = S.players.length === 0 || !!resolve(it);
      const live = it.id === S.liveCueId;
      return `
      <li class="cue ${i === S.selected ? "selected" : ""} ${live ? "live" : ""} ${S.segment && S.segment.id === it.id && !live ? "peek-flow" : ""} ${ok ? "" : "invalid"}" data-i="${i}" draggable="true">
        <div class="grip" title="Træk for at ændre rækkefølge">⋮⋮</div>
        <div class="n">${i + 1}</div>
        <div>
          <div class="t"><span class="chip type">${esc(live ? "LIVE" : d.label)}</span>${esc(d.title)}
            ${it.hotkey ? `<span class="chip hk">${esc(it.hotkey)}</span>` : ""}${it.locked ? `<span class="chip lk">🔒</span>` : ""}</div>
          <div class="s">${esc(ok ? d.sub : "Ingen data til denne grafik")}${S.segment && S.segment.id === it.id && !live ? ` <span class="flow-note">· aktuel scene – NÆSTE fortsætter herfra</span>` : ""}</div>
        </div>
        <div class="acts">
          <button data-act="toggle" class="tgl ${live ? "on" : ""}" title="${live ? "Luk grafikken" : "Vis grafikken med det samme – rundown-rækkefølgen og NÆSTE påvirkes ikke"}">${live ? "■" : "▶"}</button>
          <button data-act="up" title="Flyt op">↑</button>
          <button data-act="down" title="Flyt ned">↓</button>
          <button data-act="pic" title="Skift spillerbillede kun i denne grafik">🖼</button>
          <button data-act="dup" title="Duplikér">⧉</button>
          <button data-act="edit" title="Redigér">✎</button>
          <button data-act="del" title="Slet">✕</button>
        </div>
      </li>`;
    }).join("");
  }

  let saveT = null;
  function saveRundown(delay = 0) {
    clearTimeout(saveT);
    return new Promise((res) => {
      saveT = setTimeout(async () => {
        try {
          const r = await api("/api/rundown", { items: S.items });
          if (r.hotkeyStatus) showHotkeyStatus(r.hotkeyStatus);
        } catch (e) { toast("Kunne ikke gemme rundown: " + e.message, true); }
        res();
      }, delay);
    });
  }

  function move(from, to) {
    if (from === to || from < 0 || to < 0 || from >= S.items.length || to > S.items.length) return;
    const selId = S.items[S.selected]?.id;
    const [it] = S.items.splice(from, 1);
    S.items.splice(to > from ? to - 1 : to, 0, it);
    S.selected = Math.max(0, S.items.findIndex((x) => x.id === selId));
    saveRundown(); renderRundown();
  }

  function select(i, preview = true) {
    if (!S.items.length) { refreshEditor(); return; }
    S.selected = clamp(i, 0, S.items.length - 1);
    renderRundown();
    $(`.cue[data-i="${S.selected}"]`)?.scrollIntoView({ block: "nearest" });
    if (preview) showPreview(S.items[S.selected]);
    refreshEditor(true);
  }

  function showPreview(item) {
    const f = frame();
    if (!f || !f.__show) return;
    const g = item ? resolve(item) : null;
    if (g) f.__show(g, item.id); else f.__hide();
  }

  /** Hvor rundown-flowet er nået til: den scene, timeren kører for (delt mellem alle kontrolpaneler via serveren). */
  const flowIndex = () => (S.segment ? S.items.findIndex((x) => x.id === S.segment.id) : -1);
  const titleOf = (it) => { if (!it) return ""; try { return it.title || resolve(it)?.title || ""; } catch (e) { return it.title || ""; } };

  async function take(i = S.selected, peek = false) {
    const item = S.items[i];
    if (!item) return;
    const g = resolve(item);
    if (!g) return toast("Ingen data til denne grafik", true);
    if (take._busy) return; // dobbelttryk må ikke springe to scener frem
    take._busy = true;
    try {
      const fi = flowIndex();
      // ▶ på den scene, der står som næste i flowet, er det samme som NÆSTE: flowet går videre
      if (peek && (fi < 0 || i === fi + 1 || i === fi)) peek = false;
      const pos = peek ? fi : i;
      const nextTitle = titleOf(S.items[pos + 1]);
      const body = { graphic: { ...g, nextTitle }, cueId: item.id };
      // scenens timer starter forfra, når flowet går videre til en ny scene (ikke ved åbn/luk udenom)
      if (!peek && (!S.segment || S.segment.id !== item.id)) {
        body.segment = { id: item.id, title: item.title || g.title || "", planSec: Number(item.planSec) || 0,
          showStart: S.segment?.showStart || Date.now() / 1000 + (S.clockOff || 0) / 1000 };
      }
      const st = await api("/api/show", body);
      if (st && "segment" in st) S.segment = st.segment || null;
      S.liveCueId = item.id;
      renderRundown(); renderSegBar();
      clearTimeout(take._auto);
      if (Number(item.autoOut) > 0) {
        take._auto = setTimeout(() => { if (S.liveCueId === item.id) out(); }, Number(item.autoOut) * 1000);
      }
    } catch (e) { toast("TAKE fejlede: " + e.message, true); }
    finally { setTimeout(() => (take._busy = false), 350); }
  }

  async function step(dir) {
    if (!S.items.length || take._busy) return;
    // NÆSTE/FORRIGE går altid ud fra flowet (den aktuelle scene) – ikke fra det, der er klikket på i rundown,
    // og ikke fra en grafik, der er åbnet udenom. Uden scene i gang starter den ved den valgte grafik.
    const fi = flowIndex();
    const i = fi < 0 ? (dir > 0 ? S.selected : S.selected - 1) : fi + dir;
    if (i < 0) return toast("Første element i rundown");
    if (i >= S.items.length) return toast("Sidste element i rundown");
    select(i);
    await take(i);
  }

  async function out() {
    try { await api("/api/hide", {}); S.liveCueId = null; renderRundown(); }
    catch (e) { toast("OUT fejlede: " + e.message, true); }
  }

  /** Åbn/luk én bestemt grafik uden at flytte rundown-flowet (bruges af ▶/■-knappen og grafikkens hotkey). */
  async function toggleCue(cueId) {
    const i = S.items.findIndex((x) => x.id === cueId);
    if (i < 0) return;
    if (S.liveCueId === cueId) return out();
    await take(i, true);
  }

  // klik / dobbeltklik / knapper i rundown
  $("#rundown").addEventListener("click", (e) => {
    const li = e.target.closest(".cue");
    if (!li) return;
    const i = Number(li.dataset.i);
    const act = e.target.closest("button")?.dataset.act;
    if (act === "toggle") return toggleCue(S.items[i].id);
    if (act === "up") return move(i, i - 1);
    if (act === "down") return move(i, i + 2);
    if (act === "dup") {
      const copy = JSON.parse(JSON.stringify(S.items[i]));
      copy.id = uid(); delete copy.hotkey; delete copy.photos;
      S.items.splice(i + 1, 0, copy); S.selected = i + 1;
      saveRundown(); renderRundown(); return;
    }
    if (act === "del") {
      if (!confirmDelete(i)) return;
      S.items.splice(i, 1); S.selected = clamp(S.selected, 0, S.items.length - 1);
      saveRundown(); renderRundown(); refreshEditor(); return;
    }
    if (act === "edit") return editItem(i);
    if (act === "pic") {
      select(i);
      const box = $("#photoBox");
      if (box.hidden) return toast("Denne grafik har ingen spillerbilleder");
      box.open = true;
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      box.classList.remove("flash"); void box.offsetWidth; box.classList.add("flash");
      return;
    }
    select(i);
  });
  function confirmDelete(i) {
    const li = $(`.cue[data-i="${i}"] [data-act=del]`);
    if (li && li.dataset.armed === "1") return true;
    if (li) { li.dataset.armed = "1"; li.textContent = "Slet?"; setTimeout(() => { if (li.isConnected) { li.dataset.armed = ""; li.textContent = "✕"; } }, 2500); }
    return false;
  }
  $("#rundown").addEventListener("dblclick", (e) => {
    const li = e.target.closest(".cue");
    if (li && !e.target.closest("button")) take(Number(li.dataset.i));
  });

  // træk-og-slip rækkefølge
  let dragFrom = null;
  $("#rundown").addEventListener("dragstart", (e) => {
    const li = e.target.closest(".cue"); if (!li) return;
    dragFrom = Number(li.dataset.i);
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(dragFrom));
  });
  $("#rundown").addEventListener("dragover", (e) => {
    const li = e.target.closest(".cue"); if (!li || dragFrom === null) return;
    e.preventDefault();
    $$(".cue").forEach((c) => c.classList.remove("drop-before", "drop-after"));
    const r = li.getBoundingClientRect();
    li.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  });
  $("#rundown").addEventListener("drop", (e) => {
    const li = e.target.closest(".cue"); if (!li || dragFrom === null) return;
    e.preventDefault();
    const i = Number(li.dataset.i);
    const after = li.classList.contains("drop-after");
    move(dragFrom, after ? i + 1 : i);
    dragFrom = null;
  });
  $("#rundown").addEventListener("dragend", () => {
    dragFrom = null;
    $$(".cue").forEach((c) => c.classList.remove("dragging", "drop-before", "drop-after"));
  });

  $("#btnTake").onclick = () => take();
  $("#btnNext").onclick = () => step(1);
  $("#btnPrev").onclick = () => step(-1);
  $("#btnOut").onclick = () => out();

  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea")) return;
    if (e.key === "Enter") { e.preventDefault(); take(); }
    else if (e.key === " ") { e.preventDefault(); step(1); }
    else if (e.key === "Escape") { e.preventDefault(); out(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); select(S.selected + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); select(S.selected - 1); }
  });

  // ============================================================ layout-editor
  const wrap = $("#previewWrap"), box = $("#box"), layer = $("#layer");
  let ps = 1;                 // preview-skala (px i panelet pr. px i 1920x1080)
  let lastBounds = null;
  let drag = null;

  function fitPreview() {
    const w = wrap.clientWidth;
    if (!w) return;
    ps = w / 1920;
    $("#preview").style.transform = `scale(${ps})`;
  }
  new ResizeObserver(fitPreview).observe(wrap);

  const curItem = () => S.items[S.selected];

  function refreshEditor(force) {
    const it = curItem();
    const lt = $("#ltools");
    lt.classList.toggle("disabled", !it || !!it.locked);
    lt.classList.toggle("fs-mode", !!(it && it.style && it.style.fullscreen));
    lt.title = it && it.style && it.style.fullscreen ? "Grafikken er sat til fuld skærm – slå det fra under 'Tilpas udseende' for at placere den frit" : "";
    const l = it ? layoutOf(it) : defaultLayout();
    const ae = document.activeElement;
    if (force || ae !== $("#lx")) $("#lx").value = Math.round(l.x);
    if (force || ae !== $("#ly")) $("#ly").value = Math.round(l.y);
    const pct = Math.round(l.scale * 100);
    $("#lsr").value = pct;
    if (force || ae !== $("#ls")) $("#ls").value = pct;
    if (force || ae !== $("#lr")) $("#lr").value = l.rot || 0;
    if (force || ae !== $("#lw")) $("#lw").value = l.w || "";
    const st = (it && it.style) || {};
    $("#sOpacity").value = st.opacity ?? 96; $("#oOpacity").textContent = ($("#sOpacity").value) + "%";
    $("#sText").value = st.textScale ?? 100; $("#oText").textContent = $("#sText").value + "%";
    $("#sFont").value = st.fontScale ?? 100; $("#oFont").textContent = $("#sFont").value + "%";
    $("#sRadius").value = st.radius ?? 0; $("#oRadius").textContent = $("#sRadius").value + "px";
    $("#sAccentOn").checked = !!st.accent; $("#sAccent").value = st.accent || S.config.accentColor || "#ff6a2b";
    $("#sHideLogo").checked = !!st.hideLogo; $("#sHideSub").checked = !!st.hideSubtitle;
    $("#sFull").checked = !!st.fullscreen; $("#sFullBg").value = st.fullBg || "dark"; $("#sFullBg").disabled = !st.fullscreen;
    renderItemPhotos(it);
    syncPhotoPos(it);
    const lock = $("#bLock");
    lock.classList.toggle("on", !!it?.locked);
    lock.textContent = it?.locked ? "🔒 Låst" : "🔓 Lås";
    const allLocked = S.items.length && S.items.every((x) => x.locked);
    $("#bLockAll").textContent = allLocked ? "Lås alle op" : "Lås alle";
  }

  // tegner markeringsboksen omkring grafikken i preview
  function drawHostBoxes(it, b) {
    const wrapEl = $("#hostBoxes");
    const list = it && isHosts(it) && b && b.hosts ? b.hosts : [];
    while (wrapEl.children.length > list.length) wrapEl.lastChild.remove();
    while (wrapEl.children.length < list.length) {
      const d = document.createElement("div");
      d.className = "hostbox"; d.dataset.i = wrapEl.children.length;
      d.title = "Træk for at flytte værten sideværts";
      wrapEl.appendChild(d);
    }
    list.forEach((h, i) => {
      const d = wrapEl.children[i];
      // lidt indrykket, så hjørne- og sidehåndtagene på den store boks stadig kan nås
      d.style.left = h.x * ps + 8 + "px"; d.style.top = h.y * ps + 8 + "px";
      d.style.width = Math.max(10, h.w * ps - 16) + "px"; d.style.height = Math.max(10, h.h * ps - 16) + "px";
      d.classList.toggle("locked", !!it.locked);
    });
    $("#hostTools").hidden = !isHosts(it);
  }

  function tickBox() {
    const f = frame();
    let b = f && f.__bounds ? f.__bounds() : null;
    const it = curItem();
    if (b && it && isHosts(it) && b.hosts && b.hosts.length) {
      // omkreds af alle værts-bokse (selve rækken er 1920 bred)
      const x1 = Math.min(...b.hosts.map((h) => h.x)), x2 = Math.max(...b.hosts.map((h) => h.x + h.w));
      b = { ...b, x: x1, w: x2 - x1 };
    }
    drawHostBoxes(it, b);
    if (b && it) {
      lastBounds = b;
      box.style.left = b.x * ps + "px";
      box.style.top = b.y * ps + "px";
      box.style.width = b.w * ps + "px";
      box.style.height = b.h * ps + "px";
      box.classList.add("show");
      box.classList.toggle("locked", !!it.locked);
      const l = layoutOf(it);
      $("#boxTag").textContent = `${S.selected + 1}. ${describe(it).title} · ${Math.round(l.scale * 100)}%${it.locked ? " · LÅST" : ""}`;
    } else box.classList.remove("show");
    requestAnimationFrame(tickBox);
  }

  let liveT = null;
  function applyLayout(layout, { save = true, pushLive = true } = {}) {
    const it = curItem();
    if (!it || it.locked) return;
    it.layout = {
      x: Math.round(clamp(layout.x, 0, 1920)),
      y: Math.round(clamp(layout.y, 0, 1080)),
      scale: Math.round(clamp(layout.scale, 0.3, 1.6) * 100) / 100,
    };
    if (layout.rot) it.layout.rot = Math.round(clamp(layout.rot, -45, 45) * 10) / 10;
    if (isHosts(it)) {
      it.layout.x = 960;                                     // værterne står altid på samme vandrette linje
      if (layout.w) it.layout.w = Math.round(clamp(layout.w, 280, 900));
      if (Array.isArray(layout.hx)) it.layout.hx = layout.hx.map((v) => Math.round(clamp(v, 0, 1920)));
    } else if (layout.w) it.layout.w = Math.round(clamp(layout.w, 400, 1900));
    frame()?.__place?.(it.layout, it.style || {});
    refreshEditor();
    if (save) saveRundown(400);
    if (pushLive && it.id === S.liveCueId) {
      clearTimeout(liveT);
      liveT = setTimeout(() => api("/api/place", { cueId: it.id, layout: it.layout, style: it.style || {} }).catch(() => {}), 120);
    }
  }

  const SNAP = 14;
  function snap(x, y) {
    $("#guideV").classList.remove("on"); $("#guideH").classList.remove("on");
    if (!$("#optSnap").checked) return [x, y];
    if (Math.abs(x - 960) < SNAP) { x = 960; $("#guideV").classList.add("on"); }
    if (Math.abs(y - 540) < SNAP) { y = 540; $("#guideH").classList.add("on"); }
    if (lastBounds) {
      const hw = lastBounds.w / 2, hh = lastBounds.h / 2;
      if (Math.abs(x - hw - 96) < SNAP) x = 96 + hw;
      if (Math.abs(x + hw - 1824) < SNAP) x = 1824 - hw;
      if (Math.abs(y - hh - 54) < SNAP) y = 54 + hh;
      if (Math.abs(y + hh - 1026) < SNAP) y = 1026 - hh;
    }
    return [x, y];
  }

  box.addEventListener("pointerdown", (e) => {
    const it = curItem(); if (!it) return;
    if (it.locked) return toast("Grafikken er låst – klik på 🔒 for at låse op");
    const l = layoutOf(it);
    const h = e.target.closest(".h")?.dataset.h || null;
    const wr = wrap.getBoundingClientRect();
    const st0 = it.style || {};
    drag = {
      mode: photoMode && !h ? "photo" : !h ? "move" : (h === "e" || h === "w") ? "width" : "scale", h,
      py: st0.photoY || 0, pz: st0.photoZoom || 100,
      mx: e.clientX, my: e.clientY, l: { ...l },
      cx: wr.left + l.x * ps, cy: wr.top + l.y * ps,   // grafikkens centrum på skærmen
      w0: l.w || (isHosts(it) ? 600 : lastBounds ? lastBounds.ow : 1200),
    };
    drag.d0 = Math.max(10, Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy));
    box.setPointerCapture(e.pointerId);
    box.classList.add("dragging");
    e.preventDefault();
  });
  box.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const L = { ...drag.l };
    if (drag.mode === "photo") {
      // op i preview = billedet op (viser mere af kroppen)
      const dy = (e.clientY - drag.my) / ps / (drag.l.scale || 1);
      setPhotoPos(drag.py - dy, drag.pz);
      return;
    }
    if (drag.mode === "move" && isHosts(curItem())) {
      let y = L.y + (e.clientY - drag.my) / ps;
      [, y] = snap(960, y);
      L.y = y;
    } else if (drag.mode === "move") {
      let x = L.x + (e.clientX - drag.mx) / ps;
      let y = L.y + (e.clientY - drag.my) / ps;
      [x, y] = snap(x, y);
      L.x = x; L.y = y;
    } else if (drag.mode === "scale") {
      const d = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy);
      L.scale = drag.l.scale * (d / drag.d0);
    } else {
      const dx = (e.clientX - drag.mx) / ps;                 // i 1920-koordinater
      const sign = drag.h === "e" ? 1 : -1;
      if (isHosts(curItem())) {
        L.w = clamp(drag.w0 + (sign * dx) / drag.l.scale, 280, 900);
      } else {
        L.w = clamp(drag.w0 + (sign * dx) / drag.l.scale, 400, 1900);
        L.x = drag.l.x + ((L.w - drag.w0) * drag.l.scale * sign) / 2;
      }
    }
    applyLayout(L, { save: false, pushLive: false });
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    box.classList.remove("dragging");
    $("#guideV").classList.remove("on"); $("#guideH").classList.remove("on");
    const it = curItem();
    if (it) applyLayout(layoutOf(it));
  };
  box.addEventListener("pointerup", endDrag);
  box.addEventListener("pointercancel", endDrag);
  box.addEventListener("wheel", (e) => {
    const it = curItem(); if (!it || it.locked) return;
    e.preventDefault();
    if (photoMode) {
      const st = it.style || {};
      return setPhotoPos(st.photoY || 0, (st.photoZoom || 100) + (e.deltaY < 0 ? 3 : -3));
    }
    const l = layoutOf(it);
    applyLayout({ ...l, scale: l.scale + (e.deltaY < 0 ? 0.02 : -0.02) });
  }, { passive: false });

  $("#lx").addEventListener("input", (e) => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), x: Number(e.target.value) || 0 }); });
  $("#ly").addEventListener("input", (e) => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), y: Number(e.target.value) || 0 }); });
  $("#lsr").addEventListener("input", (e) => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), scale: Number(e.target.value) / 100 }); });
  $("#lr").addEventListener("input", (e) => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), rot: Number(e.target.value) || 0 }); });
  $("#lw").addEventListener("change", (e) => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), w: Number(e.target.value) || 0 }); });
  $("#ls").addEventListener("change", (e) => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), scale: (Number(e.target.value) || 100) / 100 }); });

  $("#bCenter").onclick = () => { const it = curItem(); if (it) applyLayout({ ...layoutOf(it), x: 960, y: 540 }); };
  $("#bReset").onclick = () => {
    const it = curItem(); if (!it || it.locked) return;
    delete it.layout;
    frame()?.__place?.(layoutOf(it), it.style || {});
    refreshEditor(); saveRundown();
    if (it.id === S.liveCueId) api("/api/place", { cueId: it.id, layout: layoutOf(it), style: it.style || {} }).catch(() => {});
  };
  $("#bApplyType").onclick = () => {
    const it = curItem(); if (!it) return;
    const l = layoutOf(it);
    let n = 0;
    S.items.forEach((x) => { if (x !== it && x.type === it.type && !x.locked) { x.layout = { ...l }; n++; } });
    saveRundown();
    toast(n ? `Layout kopieret til ${n} andre "${PS.TYPE_LABELS[it.type]}"` : "Ingen andre (ulåste) af samme type");
  };
  $("#bReplay").onclick = () => showPreview(curItem());
  $("#bLock").onclick = () => {
    const it = curItem(); if (!it) return;
    it.locked = !it.locked;
    refreshEditor(); renderRundown(); saveRundown();
  };
  $("#bLockAll").onclick = () => {
    const lock = !S.items.every((x) => x.locked);
    S.items.forEach((x) => (x.locked = lock));
    refreshEditor(); renderRundown(); saveRundown();
    toast(lock ? "Alle grafikker er låst" : "Alle grafikker er låst op");
  };
  // ---------- udseende pr. grafik
  function readStyle() {
    const st = {};
    const op = Number($("#sOpacity").value), tx = Number($("#sText").value), rd = Number($("#sRadius").value);
    if (op !== 96) st.opacity = op;
    if (tx !== 100) st.textScale = tx;
    const fs = Number($("#sFont").value); if (fs !== 100) st.fontScale = fs;
    if (rd) st.radius = rd;
    if ($("#sAccentOn").checked) st.accent = $("#sAccent").value;
    if ($("#sHideLogo").checked) st.hideLogo = true;
    if ($("#sHideSub").checked) st.hideSubtitle = true;
    if ($("#sFull").checked) { st.fullscreen = true; if ($("#sFullBg").value !== "dark") st.fullBg = $("#sFullBg").value; }
    const cur = (curItem() && curItem().style) || {};
    if (cur.photoY) st.photoY = cur.photoY;
    if (cur.photoZoom) st.photoZoom = cur.photoZoom;
    return st;
  }
  function applyStyle(st) {
    const it = curItem(); if (!it) return;
    if (it.locked) { refreshEditor(true); return toast("Grafikken er låst 🔒 – lås den op for at ændre udseendet", true); }
    if (Object.keys(st).length) it.style = st; else delete it.style;
    frame()?.__place?.(layoutOf(it), it.style || {});
    refreshEditor();
    saveRundown(400);
    if (it.id === S.liveCueId) {
      clearTimeout(liveT);
      liveT = setTimeout(() => api("/api/place", { cueId: it.id, layout: layoutOf(it), style: it.style || {} }).catch(() => {}), 150);
    }
  }
  ["#sOpacity", "#sFont", "#sText", "#sRadius", "#sAccent"].forEach((id) => $(id).addEventListener("input", () => {
    if (id === "#sAccent") $("#sAccentOn").checked = true;
    applyStyle(readStyle());
  }));
  ["#sAccentOn", "#sHideLogo", "#sHideSub", "#sFull", "#sFullBg"].forEach((id) => $(id).addEventListener("change", () => applyStyle(readStyle())));
  $("#bStyleReset").onclick = () => applyStyle({});
  $("#bStyleAll").onclick = () => {
    const it = curItem(); if (!it) return;
    let n = 0;
    S.items.forEach((x) => {
      if (x === it || x.locked) return;
      // fuld skærm og billedplacering følger ikke med – de er specifikke for den enkelte grafik
      const keep = { fullscreen: x.style?.fullscreen, fullBg: x.style?.fullBg, photoY: x.style?.photoY, photoZoom: x.style?.photoZoom };
      const st = { ...(it.style || {}) }; delete st.fullscreen; delete st.fullBg; delete st.photoY; delete st.photoZoom;
      Object.entries(keep).forEach(([k, v]) => { if (v != null) st[k] = v; });
      if (Object.keys(st).length) x.style = st; else delete x.style; n++;
    });
    saveRundown();
    toast(`Udseende kopieret til ${n} grafikker`);
  };

  // ---------- billeder kun for denne grafik
  function playersIn(g) {
    if (!g) return [];
    const list = [];
    if (g.player) list.push(g.player);
    (g.rows || []).forEach((r) => r.player && list.push(r.player));
    if (g.layout === "compare") (g.columns || []).forEach((c) => list.push(c.player));
    (g.teams || []).forEach((t) => t.roster.forEach((r) => list.push(r.player)));
    const seen = new Set();
    return list.filter((p) => p && !seen.has(p.steamId) && seen.add(p.steamId));
  }
  let photosKey = "";
  function renderItemPhotos(it, force) {
    const box = $("#itemPhotos");
    const g = it ? resolve(it) : null;
    const ps = playersIn(g);
    const key = (it ? it.id + JSON.stringify(it.photos || {}) : "") + ps.map((p) => p.steamId).join();
    if (!force && key === photosKey) return;
    photosKey = key;
    $("#photoBox").hidden = !ps.length;
    box.innerHTML = ps.map((p) => {
      const own = it.photos && it.photos[p.steamId];
      return `<div class="ip" data-id="${esc(p.steamId)}">
        <div class="ipf">${p.photo ? `<img src="${esc(p.photo)}">` : `<span>Intet</span>`}</div>
        <div class="ipn"><b>${esc(p.name)}</b>${own ? `<em>Kun i denne grafik</em>` : ""}</div>
        <button class="ghost" data-act="set">${own ? "Skift" : "Brug andet billede"}</button>
        ${own ? `<button class="ghost" data-act="clear" title="Brug standardbilledet igen">✕</button>` : ""}
      </div>`;
    }).join("");
  }
  $("#itemPhotos").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const it = curItem(); if (!it) return;
    const sid = b.closest(".ip").dataset.id;
    const after = async () => {
      await saveRundown(); renderItemPhotos(it, true); renderRundown();
      const g = resolve(it);
      frame()?.__swap?.(g);                              // preview: skift uden ny animation
      if (it.id === S.liveCueId) await api("/api/refresh", { cueId: it.id, graphic: g });  // OBS: skift med det samme
    };
    if (b.dataset.act === "set") pickFile(async (dataUrl) => {
      const r = await api("/api/itemphoto", { itemId: it.id, steamId: sid, dataUrl });
      it.photos = { ...(it.photos || {}), [sid]: r.v };
      await after(); toast("Billedet gælder kun denne grafik");
    });
    if (b.dataset.act === "clear") (async () => {
      await api("/api/itemphoto", { itemId: it.id, steamId: sid, delete: true });
      delete it.photos[sid]; if (!Object.keys(it.photos).length) delete it.photos;
      await after(); toast("Standardbilledet bruges igen");
    })();
  });

  // ---------- billedets placering (MVP / spillerfokus)
  let photoMode = false;
  function setPhotoPos(y, z) {
    const it = curItem(); if (!it || it.locked) return;
    const st = { ...(it.style || {}) };
    y = Math.round(clamp(y, -1200, 1200)); z = Math.round(clamp(z, 40, 250));
    if (y) st.photoY = y; else delete st.photoY;
    if (z !== 100) st.photoZoom = z; else delete st.photoZoom;
    applyStyle(st);
  }
  function syncPhotoPos(it) {
    const isCard = it && ["mvp", "player", "series"].includes(it.type);
    $("#photoPos").hidden = !isCard;
    if (!isCard && photoMode) togglePhotoMode(false);
    const st = (it && it.style) || {};
    $("#pY").value = st.photoY || 0; $("#oY").textContent = (st.photoY || 0) + "px";
    $("#pZ").value = st.photoZoom || 100; $("#oZ").textContent = (st.photoZoom || 100) + "%";
  }
  function togglePhotoMode(on) {
    photoMode = on;
    $("#bPhotoDrag").classList.toggle("on", on);
    box.classList.toggle("photo-mode", on);
    if (on) toast("Træk op/ned i preview for at flytte billedet · scroll for størrelse");
  }
  $("#pY").addEventListener("input", () => setPhotoPos(Number($("#pY").value), Number($("#pZ").value)));
  $("#pZ").addEventListener("input", () => setPhotoPos(Number($("#pY").value), Number($("#pZ").value)));
  $("#bPhotoDrag").onclick = () => togglePhotoMode(!photoMode);
  $("#bPhotoReset").onclick = () => setPhotoPos(0, 100);

  // ---------- værter: flyt hver boks sideværts
  let hdrag = null;
  $("#hostBoxes").addEventListener("pointerdown", (e) => {
    const d = e.target.closest(".hostbox"); if (!d) return;
    const it = curItem(); if (!it) return;
    if (it.locked) return toast("Grafikken er låst – klik på 🔒 for at låse op");
    const l = layoutOf(it);
    const hb = (frame()?.__bounds?.() || {}).hosts || [];
    // nuværende midtpunkter i rækkens egne koordinater (rækken er skaleret om x = 960)
    const hx = hb.map((h) => 960 + (h.x + h.w / 2 - 960) / (l.scale || 1));
    hdrag = { i: Number(d.dataset.i), mx: e.clientX, hx, l };
    d.setPointerCapture(e.pointerId);
    e.preventDefault(); e.stopPropagation();
  });
  $("#hostBoxes").addEventListener("pointermove", (e) => {
    if (!hdrag) return;
    const hx = hdrag.hx.slice();
    let x = hdrag.hx[hdrag.i] + (e.clientX - hdrag.mx) / ps / (hdrag.l.scale || 1);
    $("#guideV").classList.remove("on");
    if ($("#optSnap").checked && Math.abs(x - 960) < SNAP) { x = 960; $("#guideV").classList.add("on"); }
    hx[hdrag.i] = x;
    applyLayout({ ...hdrag.l, hx }, { save: false, pushLive: false });
  });
  const endH = () => {
    if (!hdrag) return;
    hdrag = null; $("#guideV").classList.remove("on");
    const it = curItem(); if (it) applyLayout(layoutOf(it));
  };
  $("#hostBoxes").addEventListener("pointerup", endH);
  $("#hostBoxes").addEventListener("pointercancel", endH);
  $("#bHostsEven").onclick = () => {
    const it = curItem(); if (!it || it.locked) return;
    const l = layoutOf(it); delete l.hx;
    if (it.layout) delete it.layout.hx;
    applyLayout(l);
  };

  $("#optGuides").addEventListener("change", (e) => layer.classList.toggle("noguides", !e.target.checked));

  function applyPreviewBg() {
    const has = !!(S.config.assets || {})["preview-bg"];
    $("#previewBg").style.backgroundImage = has ? `url("${assetUrl("preview-bg")}")` : "";
    $("#bBgClear").hidden = !has;
  }
  $("#bBg").onclick = () => pickFile(async (dataUrl) => {
    const r = await api("/api/asset", { name: "preview-bg", dataUrl });
    S.config.assets = r.assets; applyPreviewBg(); toast("Preview-baggrund sat");
  });
  $("#bBgClear").onclick = async () => {
    const r = await api("/api/asset", { name: "preview-bg", delete: true });
    S.config.assets = r.assets; applyPreviewBg();
  };

  // ============================================================ hotkey-felter
  const CODE_MAP = {
    Space: "Space", Enter: "Enter", NumpadEnter: "Enter", Tab: "Tab", Escape: "Esc",
    PageUp: "PageUp", PageDown: "PageDown", Home: "Home", End: "End", Insert: "Insert", Delete: "Delete",
    ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Pause: "Pause", ScrollLock: "ScrollLock",
    NumpadAdd: "NumAdd", NumpadSubtract: "NumSub", NumpadMultiply: "NumMul", NumpadDivide: "NumDiv", NumpadDecimal: "NumDecimal",
  };
  function keyName(code) {
    if (/^F\d{1,2}$/.test(code)) return code;
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad\d$/.test(code)) return "Num" + code.slice(6);
    return CODE_MAP[code] || null;
  }
  document.addEventListener("keydown", (e) => {
    const inp = e.target.closest && e.target.closest("input.hk");
    if (!inp) return;
    e.preventDefault(); e.stopPropagation();
    if (e.code === "Backspace" || e.code === "Delete") { inp.value = ""; inp.dispatchEvent(new Event("change")); return; }
    const k = keyName(e.code);
    if (!k) return; // ren modifier-tast
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win"].filter(Boolean);
    const combo = [...mods, k].join("+");
    if (!mods.length && /^([A-Z0-9]|Space|Enter|Tab|Up|Down|Left|Right)$/.test(k)) {
      toast(`"${combo}" blokerer den tast i alle programmer – brug helst F-taster, numpad eller Ctrl/Alt+tast`, true);
    }
    inp.value = combo;
    inp.dispatchEvent(new Event("change"));
    inp.blur();
  }, true);

  function usedHotkeys(exceptItemId, exceptField) {
    const used = {};
    const hk = S.config.hotkeys || {};
    for (const k of ["next", "prev", "take", "out"]) if (hk[k] && k !== exceptField) used[hk[k].toUpperCase()] = `"${k}"`;
    S.items.forEach((x, i) => { if (x.hotkey && x.id !== exceptItemId) used[x.hotkey.toUpperCase()] = `element ${i + 1}`; });
    return used;
  }

  function showHotkeyStatus(st) {
    const el = $("#hkStatus");
    if (!st) return;
    if (!st.supported) { el.textContent = "(kun på Windows)"; el.className = "hint err"; return; }
    if (st.failed && st.failed.length) {
      el.textContent = "Kunne ikke registrere: " + st.failed.map((f) => `${f.combo || f} (${f.reason || "?"})`).join(", ");
      el.className = "hint err";
    } else { el.textContent = st.registered.length ? `✓ ${st.registered.length} aktive` : ""; el.className = "hint"; }
  }
  function updateKbds() {
    const hk = S.config.hotkeys || {};
    $("#kTake").textContent = hk.take || ""; $("#kNext").textContent = hk.next || ""; $("#kOut").textContent = hk.out || "";
    $("#btnPrev").title = "Forrige" + (hk.prev ? ` (${hk.prev})` : "");
  }

  // ============================================================ tilføj / redigér
  const form = $("#addForm");
  const F = form.elements;
  const TEAM_LABEL = { custom: "Kun disse hold (valgfrit – tom = alle)", team: "Vælg 1–4 hold", standings: "Fremhæv hold (valgfrit)" };

  function syncFormType() {
    const t = F.type.value;
    form.dataset.type = t;
    $$("[data-for]", form).forEach((el) => el.classList.toggle("off", !el.dataset.for.split(" ").includes(t)));
    $("#teamLabel").textContent = TEAM_LABEL[t] || "Hold";
    if (t === "hosts" && !S.formHosts.length) S.formHosts = [{}, {}];
    if (t === "hosts") renderHostRows();
    if (t === "sponsors") renderSponsorRows();
    if (t === "series") loadSeriesList();
    if (t === "prediction" && !F.predList.value.trim()) F.predList.value = PS.PREDICTION_DEFAULT.join("\n");
    if (t === "prediction" && !F.actualList.value.trim()) F.actualList.value = ACTUAL_DEFAULT.join("\n");
    $("#statHint").textContent = t === "lower" ? "(vælg op til 4)" : "(vælg op til 8)";
    const opt = $("#fPlayer").options[0];
    if (opt) opt.textContent = t === "mvp" ? "(Auto – bedste spiller på mesterholdet)" : "– vælg spiller –";
    renderStatChecks(); renderTeamChecks();
  }
  F.type.addEventListener("change", () => {
    if (!S.editingId) F.source.value = S.config.defaultSource || "playoff";
    if (!S.editingId) F.sourceC.value = S.config.defaultSource || "playoff";
    syncFormType();
  });
  F.hotkey.addEventListener("change", () => {
    const v = F.hotkey.value; if (!v) return;
    const clash = usedHotkeys(S.editingId)[v.toUpperCase()];
    if (clash) { toast(`${v} bruges allerede af ${clash}`, true); F.hotkey.value = ""; }
  });

  function playerOptions() {
    return PS.allPlayers(ctx()).map((p) => {
      const tag = p.playoff && p.league ? "" : p.playoff ? " · kun playoff" : " · kun liga";
      return `<option value="${esc(p.steamId)}">${esc(p.name)} – ${esc(p.team)}${tag}</option>`;
    }).join("");
  }

  function fillSelects() {
    $("#fPlayer").innerHTML = `<option value="">–</option>` + playerOptions();
    $("#fAddPlayer").innerHTML = `<option value="">– vælg spiller –</option>` + playerOptions();
    const auto = PS.podiumFromBracket(ctx());
    $$(".podsel").forEach((sel, i) => {
      sel.innerHTML = `<option value="">Auto${auto[i] ? ` (${esc(auto[i])})` : ""}</option>` +
        PS.allTeams(ctx()).map((t) => `<option>${esc(t)}</option>`).join("");
    });
    $("#fMetric").innerHTML = Object.entries(PS.METRICS).map(([k, m]) => `<option value="${k}">${esc(m.label)}</option>`).join("");
    syncFormType();
  }

  function renderChips() {
    $("#playerChips").innerHTML = S.formPlayers.map((id, i) => {
      const p = PS.allPlayers(ctx()).find((x) => x.steamId === id);
      return `<span>${esc(p ? p.name : id)} <em>${esc(p ? p.team : "")}</em><button type="button" data-i="${i}" title="Fjern">✕</button></span>`;
    }).join("") || `<span class="hint" style="border:0;background:none">Ingen spillere valgt</span>`;
  }
  $("#bAddPlayer").onclick = () => {
    const id = $("#fAddPlayer").value;
    if (!id) return;
    if (S.formPlayers.includes(id)) return toast("Spilleren er allerede valgt");
    if (S.formPlayers.length >= 5) return toast("Maks 5 spillere", true);
    S.formPlayers.push(id); renderChips();
  };
  $("#fAddPlayer").addEventListener("change", () => $("#bAddPlayer").click());
  $("#playerChips").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    S.formPlayers.splice(Number(b.dataset.i), 1); renderChips();
  });

  function renderStatChecks() {
    const t = F.type.value;
    const max = t === "lower" ? 4 : 8;
    $("#statChecks").innerHTML = Object.entries(PS.METRICS).filter(([k]) => k !== "ratingDelta").map(([k, m]) => {
      const on = S.formStats.includes(k);
      const dis = !on && S.formStats.length >= max;
      return `<label class="${dis ? "dis" : ""}"><input type="checkbox" value="${k}" ${on ? "checked" : ""} ${dis ? "disabled" : ""}> ${esc(m.label)}</label>`;
    }).join("");
  }
  $("#statChecks").addEventListener("change", (e) => {
    const k = e.target.value;
    if (e.target.checked) S.formStats.push(k); else S.formStats = S.formStats.filter((x) => x !== k);
    renderStatChecks();
  });

  function renderTeamChecks() {
    const t = F.type.value;
    const teams = PS.allTeams(ctx());
    const max = t === "team" ? 4 : 99;
    $("#teamChecks").innerHTML = teams.map((n) => {
      const on = S.formTeams.includes(n);
      const dis = !on && S.formTeams.length >= max;
      return `<label class="${dis ? "dis" : ""}"><input type="checkbox" value="${esc(n)}" ${on ? "checked" : ""} ${dis ? "disabled" : ""}> ${esc(n)}</label>`;
    }).join("") || `<span class="hint">Ingen hold indlæst</span>`;
  }
  $("#teamChecks").addEventListener("change", (e) => {
    const n = e.target.value;
    if (e.target.checked) S.formTeams.push(n); else S.formTeams = S.formTeams.filter((x) => x !== n);
    renderTeamChecks();
  });

  // ---------- værter i formularen
  const HOST_FIELDS = [["role", "Rolle (valgfri)", "Vært"], ["first", "Fornavn", "Daniel"], ["nick", "Nickname (vises med fed)", "Dani"], ["last", "Efternavn", "Jensen"]];
  function renderHostRows() {
    $("#hostRows").innerHTML = S.formHosts.map((h, i) => `
      <div class="host-row" data-i="${i}">
        <div class="hr-head"><b>Vært ${i + 1}</b><button type="button" class="link" data-del="${i}">Fjern</button></div>
        <div class="grid2">${HOST_FIELDS.map(([k, l, ph]) => `<label>${l}<input type="text" data-k="${k}" value="${esc(h[k] || "")}" placeholder="${ph}"></label>`).join("")}</div>
        <div class="grid2">${PS.SOCIALS.map((s) => `<label>${s.label}<input type="text" data-k="${s.key}" value="${esc(h[s.key] || "")}" placeholder="@brugernavn"></label>`).join("")}</div>
      </div>`).join("") || `<p class="hint">Ingen værter endnu.</p>`;
    $("#bAddHost").disabled = S.formHosts.length >= 4;
  }
  $("#hostRows").addEventListener("input", (e) => {
    const inp = e.target.closest("input[data-k]"); if (!inp) return;
    S.formHosts[Number(inp.closest(".host-row").dataset.i)][inp.dataset.k] = inp.value;
  });
  $("#hostRows").addEventListener("click", (e) => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    S.formHosts.splice(Number(b.dataset.del), 1); renderHostRows();
  });
  $("#bAddHost").onclick = () => { if (S.formHosts.length < 4) { S.formHosts.push({}); renderHostRows(); } };

  // ---------- sponsorer i formularen (kun billeder)
  function renderSponsorRows() {
    S.formSponsors = S.formSponsors.filter((s) => s.v);
    $("#sponsorRows").innerHTML = S.formSponsors.map((s, i) => `
      <div class="sp-thumb" data-i="${i}">
        <img src="/sponsorlogo/${s.id}?v=${s.v}" alt="">
        <div class="sp-acts">
          <button type="button" data-mv="-1" title="Flyt til venstre" ${i ? "" : "disabled"}>←</button>
          <button type="button" data-mv="1" title="Flyt til højre" ${i < S.formSponsors.length - 1 ? "" : "disabled"}>→</button>
          <button type="button" data-del="${i}" title="Fjern">✕</button>
        </div>
      </div>`).join("") || `<p class="hint">Ingen logoer endnu.</p>`;
    $("#bAddSponsor").disabled = S.formSponsors.length >= 12;
  }
  $("#sponsorRows").addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const i = Number(b.closest(".sp-thumb").dataset.i);
    if (b.dataset.del != null) { const s = S.formSponsors[i]; S.formSponsors.splice(i, 1); renderSponsorRows(); api("/api/sponsorlogo", { id: s.id, delete: true }).catch(() => {}); return; }
    const j = i + Number(b.dataset.mv); [S.formSponsors[i], S.formSponsors[j]] = [S.formSponsors[j], S.formSponsors[i]]; renderSponsorRows();
  });
  $("#bAddSponsor").onclick = () => { $("#sponsorInput").value = ""; $("#sponsorInput").click(); };
  $("#sponsorInput").addEventListener("change", async (e) => {
    for (const f of [...e.target.files].slice(0, 12 - S.formSponsors.length)) {
      const s = { id: uid() };
      try { const r = await api("/api/sponsorlogo", { id: s.id, dataUrl: await readFile(f) }); s.v = r.v; S.formSponsors.push(s); }
      catch (err) { toast(f.name + ": " + err.message, true); }
    }
    renderSponsorRows();
  });

  // ---------- serie (bo3) fra slutspillet
  async function loadSeriesList() {
    if (!S.seriesList) {
      try { S.seriesList = (await api("/api/series/list")).series || []; }
      catch (e) { S.seriesList = null; F.seriesId.innerHTML = `<option value="">Kunne ikke hente serier</option>`; return; }
    }
    const cur = F.seriesId.value;
    F.seriesId.innerHTML = `<option value="">– vælg serie –</option>` + S.seriesList.map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join("");
    if (cur) F.seriesId.value = cur;
  }
  async function loadSeries(id, pick) {
    const sel = F.seriesPlayer;
    if (!id) { sel.innerHTML = `<option value="">– vælg serie først –</option>`; return; }
    sel.innerHTML = `<option value="">Henter…</option>`;
    try {
      const sd = S.seriesCache[id] || (S.seriesCache[id] = await api("/api/series?id=" + encodeURIComponent(id)));
      const grp = (team) => `<optgroup label="${esc(team)}">` + sd.players.filter((p) => p.team === team)
        .map((p) => `<option value="${esc(p.steamId)}">${esc(p.name)} · ${PS.fmt ? PS.fmt(p.total.rating, "dec2") : p.total.rating.toFixed(2)} rating</option>`).join("") + "</optgroup>";
      sel.innerHTML = `<option value="">– vælg spiller –</option>` + grp(sd.team1) + grp(sd.team2);
      if (pick) sel.value = pick;
    } catch (e) { sel.innerHTML = `<option value="">Kunne ikke hente serien</option>`; toast("Serien kunne ikke hentes: " + e.message, true); }
  }
  F.seriesId.addEventListener("change", () => loadSeries(F.seriesId.value));

  // ---------- vælg bokse til og fra (spillerkort)
  const TILE_LABELS = ["RATING 3.0", "K-D", "ADR", "KAST", "HS%", "SWING", "DÅRLIG DAG", "NORMAL DAG", "GOD DAG",
    "RATING", "MAPS VUNDET", "MOD RESTEN", "FORSKEL", "BEDSTE MAP", "DÅRLIGSTE MAP"];
  const TILE_NAMES = { "RATING": "Rating (mod hold)" };
  function renderTileChecks(hidden) {
    const h = new Set(hidden || []);
    $("#tileChecks").innerHTML = TILE_LABELS.map((l) =>
      `<label><input type="checkbox" value="${esc(l)}" ${h.has(l) ? "" : "checked"}> ${esc(TILE_NAMES[l] || l.charAt(0) + l.slice(1).toLowerCase())}</label>`).join("");
  }
  renderTileChecks([]);

  function readForm() {
    const old = S.editingId ? S.items.find((x) => x.id === S.editingId) : null;
    const t = F.type.value;
    const it = { id: S.editingId || uid(), type: t };
    if (old && old.layout) it.layout = old.layout;
    if (old && old.locked) it.locked = true;
    // udseende (fuld skærm, tekststørrelse …) og grafik-specifikke billeder må ikke forsvinde, når grafikken redigeres
    if (old && old.style) it.style = { ...old.style };
    if (old && old.photos) it.photos = { ...old.photos };
    if (F.fullscreen.checked) { it.style = { ...(it.style || {}), fullscreen: true }; }
    else if (it.style) { delete it.style.fullscreen; delete it.style.fullBg; if (!Object.keys(it.style).length) delete it.style; }
    const title = F.title.value.trim(), sub = F.subtitle.value.trim();
    if (title) it.title = title;
    if (sub) it.subtitle = sub;
    if (F.hotkey.value) it.hotkey = F.hotkey.value;
    if (Number(F.autoOut.value) > 0) it.autoOut = Number(F.autoOut.value);
    const pt = parseDur(F.planTime.value);
    if (pt === null) return { error: "Planlagt tid skal skrives som minutter (3) eller mm:ss (2:30)" };
    if (pt > 0) it.planSec = pt;
    if (["top5", "bottom5", "custom", "team", "player", "lower", "form"].includes(t) && F.source.value !== "playoff") it.source = F.source.value;
    if (t === "form") {
      if (!F.steamId.value) return { error: "Vælg en spiller" };
      if (Number(F.lastN.value) > 0) it.lastN = Number(F.lastN.value);
    }
    if (t === "series") {
      const sd = S.seriesCache[F.seriesId.value];
      const pl = sd && sd.players.find((p) => p.steamId === F.seriesPlayer.value);
      if (!pl) return { error: "Vælg en serie og en spiller" };
      const meta = (S.seriesList || []).find((x) => x.id === F.seriesId.value) || {};
      it.matchId = sd.matchId; it.steamId = pl.steamId;
      it.seriesData = { stage: meta.stage || "", label: meta.label || `${sd.team1} ${sd.score1}-${sd.score2} ${sd.team2}`,
        team1: sd.team1, team2: sd.team2, score1: sd.score1, score2: sd.score2,
        rank: sd.players.indexOf(pl) + 1, count: sd.players.length,
        player: { steamId: pl.steamId, name: pl.name, team: pl.team, total: pl.total, maps: pl.maps } };
      if (F.showMaps.checked) it.showMaps = true;
    }
    if (t === "mvp" || t === "player" || t === "series") {
      delete it.source;
      it.sections = [F.secPlayoff.checked && "playoff", F.secLeague.checked && "league", F.secSeason.checked && "season"].filter(Boolean);
      if (!it.sections.length && t !== "series" && !["vsPlayoff", "vsNonPlayoff", "vsTop", "vsBottom"].some((k) => F[k].checked)) return { error: "Vælg mindst én sektion" };
      if (F.showCompare.checked) it.showCompare = true;
      if (!F.showAge.checked) it.showAge = false;
      ["vsPlayoff", "vsNonPlayoff", "vsTop", "vsBottom"].forEach((k) => { if (F[k].checked) it[k] = true; });
      const hide = [...document.querySelectorAll("#tileChecks input")].filter((x) => !x.checked).map((x) => x.value);
      if (hide.length) it.hideTiles = hide;
      if (F.showForm.checked) { it.showForm = true; it.formSource = F.formSource.value; }
      if (F.rankBy.value !== "auto") it.rankBy = F.rankBy.value;
    }
    if (["mvp", "player", "form", "series"].includes(t)) {
      if (F.formBars.checked) it.formBars = true;
      if (!F.formNote.checked) it.formNote = false;
    }
    if (t === "sponsors") {
      const sp = S.formSponsors.filter((s) => s.v).map((s) => ({ id: s.id, v: s.v }));
      if (!sp.length) return { error: "Upload mindst ét sponsorlogo" };
      it.sponsors = sp;
      if (!F.whiteTiles.checked) it.whiteTiles = false;
    }
    if (t === "hosts") {
      const clean = S.formHosts.map((h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, String(v || "").trim()]).filter(([, v]) => v)))
        .filter((h) => h.first || h.nick || h.last);
      if (!clean.length) return { error: "Skriv navn på mindst én vært" };
      it.hosts = clean;
    }
    if (t === "prediction") {
      const lines = (v) => v.split(/\n/).map((x) => x.replace(/^\s*\d+[.)]?\s*/, "").trim()).filter(Boolean);
      it.predicted = lines(F.predList.value);
      it.actual = lines(F.actualList.value);
      if (F.actualLive.checked) it.actualLive = true;
      if (!F.showTrophy.checked) it.showTrophy = false;
      if (F.sourceNote.value.trim()) it.sourceNote = F.sourceNote.value.trim();
      if (!it.predicted.length) return { error: "Skriv mindst ét hold i den spåede liste" };
    }
    if (t === "podium") {
      const pod = [F.pod1.value, F.pod2.value, F.pod3.value];
      if (pod.some(Boolean)) it.podium = pod;
    }
    if (t === "compare" && F.sourceC.value !== "playoff") it.source = F.sourceC.value;
    if (["mvp", "player", "lower", "form"].includes(t)) {
      if (F.steamId.value) it.steamId = F.steamId.value;
      else if (t !== "mvp") return { error: "Vælg en spiller" };
    }
    if (t === "compare") {
      if (!S.formPlayers.length) return { error: "Vælg mindst én spiller" };
      it.players = S.formPlayers.slice();
    }
    if ((t === "compare" || t === "lower") && S.formStats.length) it.stats = S.formStats.slice();
    if (["custom", "team", "standings"].includes(t) && S.formTeams.length) it.teams = S.formTeams.slice();
    if (t === "team" && !S.formTeams.length) return { error: "Vælg mindst ét hold" };
    if (t === "custom" || t === "team") {
      it.metric = F.metric.value;
      it.count = clamp(Number(F.count.value) || 5, 1, 10);
    }
    if (t === "custom") it.dir = F.dir.value;
    if ((t === "topic" || t === "sponsors") && F.kicker.value.trim()) it.kicker = F.kicker.value.trim();
    return it;
  }

  function resetForm() {
    S.editingId = null;
    form.reset();
    S.formPlayers = []; S.formStats = []; S.formTeams = [];
    S.formHosts = [{}, {}]; renderHostRows();
    S.formSponsors = []; renderSponsorRows(); renderTileChecks([]);
    renderChips(); syncFormType();
    $("#btnSaveItem").textContent = "Tilføj til rundown";
    $("#addSummary").textContent = "+ Tilføj grafik";
    $("#btnCancelEdit").hidden = true;
  }

  function editItem(i) {
    const it = S.items[i];
    resetForm();
    S.editingId = it.id;
    F.type.value = it.type;
    F.source.value = it.source && it.source !== "both" ? it.source : it.type === "mvp" ? "season" : "playoff";
    const secs = it.sections && it.sections.length ? it.sections : ["playoff", "league"];
    F.secPlayoff.checked = secs.includes("playoff"); F.secLeague.checked = secs.includes("league"); F.secSeason.checked = secs.includes("season");
    F.showCompare.checked = !!it.showCompare;
    F.showAge.checked = it.showAge !== false;
    ["vsPlayoff", "vsNonPlayoff", "vsTop", "vsBottom"].forEach((k) => (F[k].checked = !!it[k]));
    renderTileChecks(it.hideTiles || []);
    F.rankBy.value = it.rankBy || "auto";
    F.showForm.checked = !!it.showForm; F.formSource.value = it.formSource || "playoff";
    F.lastN.value = String(it.lastN || 0);
    F.showMaps.checked = !!it.showMaps;
    if (it.type === "series") {
      if (!(it.sections && it.sections.length)) { F.secPlayoff.checked = F.secLeague.checked = F.secSeason.checked = false; }
      loadSeriesList().then(() => { F.seriesId.value = it.matchId || ""; return loadSeries(it.matchId, it.steamId); });
    }
    F.formBars.checked = !!it.formBars; F.formNote.checked = it.formNote !== false;
    F.predList.value = (it.predicted || PS.PREDICTION_DEFAULT).join("\n");
    F.actualList.value = (it.actual || ACTUAL_DEFAULT).join("\n");
    F.actualLive.checked = !!it.actualLive;
    F.showTrophy.checked = it.showTrophy !== false;
    F.sourceNote.value = it.sourceNote || "";
    F.pod1.value = (it.podium || [])[0] || ""; F.pod2.value = (it.podium || [])[1] || ""; F.pod3.value = (it.podium || [])[2] || "";
    F.sourceC.value = it.source || "playoff";
    F.steamId.value = it.steamId || "";
    F.title.value = it.title || "";
    F.subtitle.value = it.subtitle || "";
    F.hotkey.value = it.hotkey || "";
    F.autoOut.value = it.autoOut || "";
    F.planTime.value = it.planSec ? fmtDur(it.planSec) : "";
    F.fullscreen.checked = !!(it.style && it.style.fullscreen);
    F.kicker.value = it.kicker || "";
    if (it.metric) F.metric.value = it.metric;
    F.dir.value = it.dir || "desc";
    F.count.value = it.count || 5;
    S.formPlayers = (it.players || []).slice();
    S.formStats = (it.stats || []).slice();
    S.formTeams = (it.teams || (it.team ? [it.team] : [])).slice();
    S.formHosts = (it.hosts || []).map((h) => ({ ...h })); renderHostRows();
    S.formSponsors = (it.sponsors || []).map((s) => ({ ...s })); renderSponsorRows();
    F.whiteTiles.checked = it.whiteTiles !== false;
    renderChips(); syncFormType();
    $("#btnSaveItem").textContent = "Gem ændringer";
    $("#addSummary").textContent = `✎ Redigér element ${i + 1}`;
    $("#btnCancelEdit").hidden = false;
    $("#addBox").open = true;
    $("#addBox").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  $("#btnCancelEdit").onclick = resetForm;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const it = readForm();
    if (it.error) return toast(it.error, true);
    if (!resolve(it)) return toast("Ingen data til denne grafik – tjek valgene", true);
    const idx = S.items.findIndex((x) => x.id === it.id);
    if (idx >= 0) { S.items[idx] = it; S.selected = idx; } else { S.items.push(it); S.selected = S.items.length - 1; }
    const wasEdit = idx >= 0;
    resetForm();
    await saveRundown();
    select(S.selected);
    toast(wasEdit ? "Opdateret" : "Tilføjet til rundown");
  });
  $("#btnPreviewNew").onclick = () => {
    const it = readForm();
    if (it.error) return toast(it.error, true);
    if (!resolve(it)) return toast("Ingen data til denne grafik", true);
    showPreview(it);
  };

  // ============================================================ spillere & billeder
  function renderPlayers() {
    const q = ($("#playerSearch").value || "").toLowerCase();
    const list = PS.allPlayers(ctx()).sort((a, b) => a.team.localeCompare(b.team, "da") || a.name.localeCompare(b.name, "da"))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q));
    $("#playerList").innerHTML = list.map((x) => {
      const base = x.playoff || x.league;
      const e = enrich(base);
      const own = !!S.photos[x.steamId], ps = !!S.psPhotos[x.steamId];
      const badge = own ? `<span class="src own">Eget foto</span>` : ps ? `<span class="src ps">PowerStats-foto</span>` : `<span class="src">Intet foto</span>`;
      const stats = [x.playoff ? `PO ${x.playoff.rating?.toFixed(2)}` : "", x.league ? `Liga ${x.league.rating?.toFixed(2)}` : ""].filter(Boolean).join(" · ");
      return `<li data-id="${esc(x.steamId)}">
        ${e.photo ? `<img class="ph" src="${esc(e.photo)}" style="object-position:50% 0">` : `<img class="ph" src="${esc(e.logoSrc)}" style="object-fit:contain;padding:6px" onerror="this.style.visibility='hidden'">`}
        <div><div class="nm">${esc(x.name)} ${badge}</div><div class="sm">${e.logoSrc ? `<img src="${esc(e.logoSrc)}" onerror="this.remove()">` : ""}${esc(x.team)} · ${esc(stats)}</div></div>
        <div class="btns">
          <button class="ghost" data-act="upload">${own ? "Skift" : "Eget"} billede</button>
          ${own ? `<button class="ghost" data-act="remove" title="Fjern eget billede">✕</button>` : ""}
          <button class="ghost" data-act="focus" title="Tilføj spillerfokus til rundown">+ Fokus</button>
          <button class="ghost" data-act="lower" title="Tilføj lower third til rundown">+ Lower</button>
        </div>
      </li>`;
    }).join("") || `<li class="hint">Ingen spillere fundet.</li>`;
  }
  $("#playerSearch").addEventListener("input", renderPlayers);
  $("#playerList").addEventListener("click", async (e) => {
    const btn = e.target.closest("button"); if (!btn) return;
    const id = btn.closest("li").dataset.id;
    if (btn.dataset.act === "upload") pickFile(async (dataUrl) => {
      const j = await api("/api/photo", { steamId: id, dataUrl });
      S.photos[id] = j.v; renderPlayers(); showPreview(curItem()); toast("Billede gemt");
    });
    if (btn.dataset.act === "remove") {
      await api("/api/photo", { steamId: id, delete: true });
      delete S.photos[id]; renderPlayers(); showPreview(curItem()); toast("Billede fjernet");
    }
    if (btn.dataset.act === "focus" || btn.dataset.act === "lower") {
      const inPlayoff = S.players.some((p) => p.steamId === id);
      const it = { id: uid(), type: btn.dataset.act === "focus" ? "player" : "lower", steamId: id };
      if (!inPlayoff) it.source = "league";
      S.items.push(it);
      await saveRundown(); select(S.items.length - 1);
      toast("Tilføjet til rundown");
    }
  });

  // ============================================================ indstillinger
  function fillSettings() {
    const f = $("#settingsForm"), c = S.config, hk = c.hotkeys || {};
    f.eventTitle.value = c.eventTitle || "";
    f.minMaps.value = c.minMaps || 2;
    f.leagueMinMaps.value = c.leagueMinMaps || 3;
    f.defaultSource.value = c.defaultSource || "playoff";
    f.defaultScale.value = Math.round((Number(c.defaultScale) || 1) * 100);
    f.accentColor.value = c.accentColor || "#ff6a2b";
    f.mvpColor.value = c.mvpColor || "#f5c542";
    f.showLogo.checked = c.showLogo !== false;
    f.hk_next.value = hk.next || ""; f.hk_prev.value = hk.prev || ""; f.hk_take.value = hk.take || ""; f.hk_out.value = hk.out || "";
    f.updateRepo.value = c.updateRepo || "";
    f.updateToken.placeholder = c.hasUpdateToken ? "Gemt – skriv ny for at skifte" : "Ikke sat";
    $("#verText").textContent = `Du kører version ${c.version}${c.frozen ? "" : " (kildekode)"}`;
    $("#verChip").textContent = "v" + c.version;
    $("#verChip").title = `Du kører PowerOverlay ${c.version}`;
    f.refreshMinutes.value = c.refreshMinutes ?? 20;
    f.apiKey.placeholder = c.hasApiKey ? "Gemt – skriv ny for at skifte" : "Ikke sat (playoff-tal virker uden)";
    $("#thShow").src = assetUrl("show-logo");
    $("#thTrophy").src = (c.assets || {}).trophy ? assetUrl("trophy") : "/static/img/trophy-preview.svg";
    $("#brandLogo").src = assetUrl("show-logo");
    $("#socialIcons").innerHTML = PS.SOCIALS.map((s) => {
      const has = (c.assets || {})["icon-" + s.key];
      return `<div class="logo-card"><div class="thumb">${has ? `<img src="${assetUrl("icon-" + s.key)}" alt="">` : `<span class="hint">${esc(s.label)}</span>`}</div>
        <div><b>${esc(s.label)}</b><button type="button" class="link" data-icon="${s.key}">${has ? "Skift" : "Upload"} ikon…</button>
        ${has ? `<button type="button" class="link" data-icon-del="${s.key}" title="Brug det medfølgende ikon igen">Nulstil</button>` : ""}</div></div>`;
    }).join("");
    f.socialIconsWhite.checked = !!c.socialIconsWhite;
    f.monitorAutoOpen.checked = c.monitorAutoOpen !== false;
    $("#urlMonitor").textContent = location.origin + "/monitor";
    $("#urlOverlay").textContent = location.origin + "/overlay";
    $("#urlControl").textContent = location.origin + "/control";
    showHotkeyStatus(c.hotkeyStatus);
    updateKbds();
    applyPreviewBg();
  }
  ["hk_next", "hk_prev", "hk_take", "hk_out"].forEach((n) => {
    $("#settingsForm")[n].addEventListener("change", (e) => {
      const v = e.target.value; if (!v) return;
      const clash = usedHotkeys(null, n.slice(3))[v.toUpperCase()];
      const others = ["hk_next", "hk_prev", "hk_take", "hk_out"].filter((x) => x !== n).map((x) => $("#settingsForm")[x].value.toUpperCase());
      if (clash || others.includes(v.toUpperCase())) { toast(`${v} er allerede i brug`, true); e.target.value = ""; }
    });
  });
  $("#settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = {
      eventTitle: f.eventTitle.value, minMaps: Number(f.minMaps.value) || 2, leagueMinMaps: Number(f.leagueMinMaps.value) || 3, defaultSource: f.defaultSource.value,
      defaultScale: clamp((Number(f.defaultScale.value) || 100) / 100, 0.3, 1.6),
      accentColor: f.accentColor.value, mvpColor: f.mvpColor.value, showLogo: f.showLogo.checked, socialIconsWhite: f.socialIconsWhite.checked, monitorAutoOpen: f.monitorAutoOpen.checked,
      hotkeys: { next: f.hk_next.value, prev: f.hk_prev.value, take: f.hk_take.value, out: f.hk_out.value },
    };
    if (f.apiKey.value.trim()) body.apiKey = f.apiKey.value.trim();
    body.refreshMinutes = Math.max(0, Number(f.refreshMinutes.value) || 0);
    body.updateRepo = f.updateRepo.value.trim();
    if (f.updateToken.value.trim()) body.updateToken = f.updateToken.value.trim();
    try {
      const r = await api("/api/config", body);
      f.apiKey.value = ""; f.updateToken.value = "";
      await reloadConfig();
      showHotkeyStatus(r.hotkeyStatus);
      toast("Indstillinger gemt");
      if (S.config.updateRepo && S.config.hasUpdateToken) checkUpdate(true);
    } catch (err) { toast(err.message, true); }
  });
  $$("[data-asset]").forEach((b) => (b.onclick = () => pickFile(async (dataUrl) => {
    const r = await api("/api/asset", { name: b.dataset.asset, dataUrl });
    S.config.assets = r.assets; fillSettings();
    await frame()?.__reloadConfig?.(); showPreview(curItem());
    toast("Billede opdateret");
  })));
  $("#bTrophyReset").onclick = async () => {
    const r = await api("/api/asset", { name: "trophy", delete: true });
    S.config.assets = r.assets; fillSettings(); await frame()?.__reloadConfig?.(); showPreview(curItem());
    toast("Den tegnede pokal bruges igen");
  };

  // upload flere ikoner på én gang – filnavnet afgør platformen (fx "instagram.png", "x-logo.svg", "TikTok_Icon.png")
  const ICON_MATCH = [["tiktok", /tik\s*-?_?tok/i], ["instagram", /insta/i], ["twitch", /twitch/i], ["facebook", /facebook|\bfb\b|meta/i], ["x", /(^|[^a-z])x([^a-z]|$)|twitter/i]];
  $("#bIconsBulk").onclick = () => { $("#iconsInput").value = ""; $("#iconsInput").click(); };
  $("#iconsInput").addEventListener("change", async (e) => {
    const done = [], skipped = [];
    for (const f of e.target.files) {
      const hit = ICON_MATCH.find(([, re]) => re.test(f.name.replace(/\.[a-z0-9]+$/i, "")));
      if (!hit) { skipped.push(f.name); continue; }
      const r = await api("/api/asset", { name: "icon-" + hit[0], dataUrl: await readFile(f) });
      S.config.assets = r.assets; done.push(hit[0]);
    }
    fillSettings(); await frame()?.__reloadConfig?.(); showPreview(curItem());
    toast(`${done.length} ikon(er) gemt${skipped.length ? ` · kunne ikke genkende: ${skipped.join(", ")}` : ""}`, !!skipped.length && !done.length);
  });
  $("#socialIcons").addEventListener("click", async (e) => {
    const up = e.target.closest("[data-icon]"), del = e.target.closest("[data-icon-del]");
    if (up) pickFile(async (dataUrl) => {
      const r = await api("/api/asset", { name: "icon-" + up.dataset.icon, dataUrl });
      S.config.assets = r.assets; fillSettings(); await frame()?.__reloadConfig?.(); showPreview(curItem()); toast("Ikon gemt");
    });
    if (del) {
      const r = await api("/api/asset", { name: "icon-" + del.dataset.iconDel, delete: true });
      S.config.assets = r.assets; fillSettings(); await frame()?.__reloadConfig?.(); showPreview(curItem());
    }
  });

  async function reloadConfig() {
    S.config = await api("/api/config");
    fillSettings(); fillSeasons(); renderRundown(); refreshEditor();
    await frame()?.__reloadConfig?.();
    showPreview(curItem());
  }

  // ============================================================ opdateringer
  let updInfo = null;
  async function checkUpdate(manual) {
    if (!S.config.updateRepo || !S.config.hasUpdateToken) {
      updInfo = { ok: false, setup: true, error: "Opdateringer er ikke sat op endnu: indsæt adgangsnøglen under Indstillinger → Opdateringer og tryk Gem" };
      $("#updStatus").textContent = updInfo.error;
      $("#verChip").title = updInfo.error;
      return;
    }
    if (manual) $("#updStatus").textContent = "Tjekker…";
    try {
      updInfo = await api("/api/update/check");
    } catch (e) { updInfo = { ok: false, error: e.message }; }
    if (!updInfo.ok) {
      $("#updStatus").textContent = updInfo.error;
      $("#updBanner").hidden = true;
      $("#verChip").title = "Kunne ikke tjekke for opdateringer: " + updInfo.error;
      return;
    }
    $("#updStatus").classList.remove("err");
    $("#verChip").classList.toggle("new", !!updInfo.available);
    if (updInfo.available) {
      $("#verChip").title = `Du kører ${updInfo.current} – version ${updInfo.latest} er klar`;
      if (!updArmed) { $("#updText").textContent = `Ny version ${updInfo.latest} klar`; $("#btnUpdate").textContent = "Opdatér nu"; }
      $("#updBanner").hidden = false;
      $("#updStatus").textContent = `Version ${updInfo.latest} er klar (du har ${updInfo.current}).`;
    } else {
      $("#updBanner").hidden = true;
      $("#updStatus").textContent = `Du har den nyeste version (${updInfo.current}).`;
    }
  }
  $("#btnCheckUpdate").onclick = () => checkUpdate(true);
  function showUpdateSettings() {
    $('.tabs button[data-tab="settings"]').click();
    const f = $("#settingsForm").updateRepo;
    f.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!f.value) f.value = "dsjensen1/poweroverlay";
    $("#updStatus").classList.add("err");
  }
  $("#verChip").style.cursor = "pointer";
  $("#verChip").onclick = () => { $('.tabs button[data-tab="settings"]').click(); $("#verText").scrollIntoView({ behavior: "smooth", block: "center" }); };
  // Bekræftelse inde i appen (browser-dialoger som confirm() vises ikke i programvinduet)
  let updArmed = null;
  $("#btnUpdate").onclick = async () => {
    const btn = $("#btnUpdate");
    if (!updInfo || !updInfo.available) {
      await checkUpdate(true);
      if (!updInfo || !updInfo.ok) { showUpdateSettings(); return toast(updInfo ? updInfo.error : "Kunne ikke tjekke for opdateringer", true); }
      if (!updInfo.available) { $("#updBanner").hidden = true; return toast(`Du har allerede den nyeste version (${updInfo.current})`); }
    }
    if (!S.config.frozen) return toast("Opdatering virker kun i PowerOverlay.exe – ikke når programmet køres som kildekode", true);
    if (!updArmed) {
      btn.classList.add("confirm");
      btn.textContent = "Klik igen for at opdatere";
      $("#updText").textContent = S.liveCueId
        ? `Version ${updInfo.latest} · grafikken ON AIR forsvinder kort under genstarten`
        : `Version ${updInfo.latest} · programmet genstarter af sig selv`;
      updArmed = setTimeout(() => {
        updArmed = null; btn.classList.remove("confirm"); btn.textContent = "Opdatér nu";
        $("#updText").textContent = `Ny version ${updInfo.latest} klar`;
      }, 6000);
      return;
    }
    clearTimeout(updArmed); updArmed = null;
    btn.classList.remove("confirm"); btn.hidden = true;
    $("#updText").textContent = "Starter opdatering…";
    $("#updBanner").classList.add("busy");
    try { await api("/api/update/install", {}); }
    catch (e) {
      btn.hidden = false; btn.textContent = "Prøv igen"; $("#updBanner").classList.remove("busy");
      $("#updText").textContent = "Opdatering fejlede: " + e.message;
      toast("Opdatering fejlede: " + e.message, true);
    }
  };
  $("#btnUpdateManual").onclick = () => api("/api/update/manual", {}).then(() => toast("Release-siden er åbnet i din browser – hent PowerOverlay-Setup.exe og kør den")).catch((e) => toast(e.message, true));
  function onUpdate(st) {
    const b = $("#updBanner");
    b.hidden = false;
    b.classList.toggle("busy", !!st.running);
    $("#btnUpdate").hidden = !!st.running;
    $("#btnUpdateManual").hidden = !st.error;
    if (st.error) {
      $("#updText").textContent = "Opdatering fejlede: " + st.error;
      $("#btnUpdate").hidden = false; $("#btnUpdate").textContent = "Prøv igen"; $("#btnUpdate").classList.remove("confirm");
      return;
    }
    const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
    $("#updText").textContent = st.phase === "Genstarter" ? "Genstarter med ny version…" : `Henter opdatering… ${pct}%`;
  }

  // ============================================================ data
  async function loadPsPhotos() {
    try { S.psPhotos = await api("/api/psphotos"); } catch (e) { /* ignorer */ }
  }

  async function loadData(force) {
    const q = force ? "?refresh=1" : "";
    try {
      const [pl, ov, lg, st] = await Promise.all([
        api("/api/playoff/players" + q),
        api("/api/playoff/overview" + q).catch(() => null),
        api("/api/league/players" + q).catch((e) => { toast("Ligadata kunne ikke hentes: " + e.message, true); return null; }),
        api("/api/standings" + q).catch(() => null),
      ]);
      // Playoff = fanen "Playoff · Ligaen" på spillersiden (samme tal som powerstats.dk viser).
      // Multi-kills og grundspilsrating flettes ind fra playoff-siden.
      const endpoint = new Map(pl.players.map((p) => [String(p.steamId), p]));
      const scopeRows = (lg && lg.playoffScope) || [];
      const poRaw = scopeRows.map((r) => {
        const e = endpoint.get(String(r.steamId));
        return e ? { ...r, team: r.team || e.team, threeK: e.threeK, fourK: e.fourK, aces: e.aces,
          regularRating: e.regularRating, regularMaps: e.regularMaps, regularAdr: e.regularAdr } : r;
      });
      const known = new Set(poRaw.map((p) => String(p.steamId)));
      pl.players.forEach((p) => { if (!known.has(String(p.steamId))) poRaw.push(p); });
      S.players = poRaw.map((p) => PS.normalize(p, "playoff"));
      S.overview = ov ? ov.overview : null;
      S.league = lg ? lg.players.map((p) => PS.normalize(p, "league")) : [];
      S.seasonPlayers = PS.combineRaw(poRaw, lg ? lg.players : []).map((p) => PS.normalize(p, "season"));
      S.standings = st ? st.standings : [];
      await loadPsPhotos();
      const when = new Date(pl.fetched * 1000).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
      const src = { live: "live", cache: "cache", stale: "gammel cache – net nede", disk: "gemt kopi – net nede", mock: "TESTDATA" }[pl.source] || pl.source;
      const txt = `Sæson ${pl.season} · ${S.league.length} spillere i Ligaen · ${S.players.length} i Ligaen Playoffs · ${when} (${src})`;
      $("#dataInfo").textContent = txt; $("#dataInfo2").textContent = txt;
      if (force) toast("Data opdateret");
      // spillerbilleder hentes i baggrunden – opdatér listen når de er klar
      setTimeout(async () => { await loadPsPhotos(); renderPlayers(); renderRundown(); }, 6000);
    } catch (e) {
      $("#dataInfo").textContent = "Kunne ikke hente data";
      $("#dataInfo2").textContent = "Fejl: " + e.message;
      toast("Kunne ikke hente data fra PowerStats", true);
    }
  }
  $("#btnRefresh").onclick = async () => { await loadData(true); fillSelects(); renderRundown(); renderPlayers(); showPreview(curItem()); };

  // ============================================================ tabs, live-status, kommandoer
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => {
    $$(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    $$(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
  }));

  function onState(st) {
    if (st.now) S.clockOff = st.now * 1000 - Date.now();
    S.segment = st.segment || null;
    renderSegBar();
    const on = st.action === "show" && st.graphic;
    S.liveCueId = on ? st.cueId : null;
    const el = $("#onair");
    el.className = "onair " + (on ? "on" : "off");
    el.querySelector("span").textContent = on ? "ON AIR · " + (st.graphic.title || "") : "KLAR";
    renderRundown();
  }

  async function reloadRundown() {
    const selId = curItem()?.id;
    const rd = await api("/api/rundown");
    S.items = rd.items || [];
    const i = S.items.findIndex((x) => x.id === selId);
    S.selected = i >= 0 ? i : clamp(S.selected, 0, Math.max(0, S.items.length - 1));
    renderRundown(); refreshEditor();
  }

  function onCommand(c) {
    if (c.cmd === "next") step(1);
    else if (c.cmd === "prev") step(-1);
    else if (c.cmd === "take") take();
    else if (c.cmd === "out") out();
    else if (c.cmd === "toggle") toggleCue(c.cueId);
  }

  function connect() {
    const es = new EventSource(`/events?role=control&id=${CLIENT_ID}&primary=${PRIMARY ? 1 : 0}`);
    es.addEventListener("state", (ev) => onState(JSON.parse(ev.data)));
    es.addEventListener("cmd", (ev) => onCommand(JSON.parse(ev.data)));
    es.addEventListener("rundown", () => reloadRundown());
    es.addEventListener("config", () => reloadConfig());
    es.addEventListener("update", (ev) => onUpdate(JSON.parse(ev.data)));
    es.addEventListener("data", (ev) => onAutoData(JSON.parse(ev.data)));
    es.onerror = () => { es.close(); setTimeout(connect, 2000); };
  }

  const DEFAULT_RUNDOWN = () => [
    { id: uid(), type: "top5" },
    { id: uid(), type: "bottom5" },
    { id: uid(), type: "dropped3" },
    { id: uid(), type: "stepped3" },
    { id: uid(), type: "mvp" },
  ];

  async function init() {
    S.config = await api("/api/config");
    const [rd, photos] = await Promise.all([api("/api/rundown"), api("/api/photos")]);
    S.photos = photos;
    S.items = rd.items && rd.items.length ? rd.items : DEFAULT_RUNDOWN();
    if (!rd.items || !rd.items.length) saveRundown();
    await loadData(false);
    fillSelects(); fillSettings(); syncFormType();
    renderRundown(); renderPlayers(); fitPreview(); refreshEditor();
    connect();
    requestAnimationFrame(tickBox);
    setTimeout(() => checkUpdate(false), 3000);
    setInterval(() => checkUpdate(false), 60 * 60 * 1000);
    const go = () => select(S.selected);
    if (frame() && frame().__show) go(); else $("#preview").addEventListener("load", () => setTimeout(go, 200), { once: true });
  }
  init().catch((e) => toast("Opstart fejlede: " + e.message, true));
  // ---------- værtsskærm
  const openMonitor = async (quiet) => {
    try {
      const r = await api("/api/monitor/open", {});
      if (!quiet) toast(r.how === "already" ? "Værtsskærmen er allerede åben" : "Værtsskærmen åbnes – træk den over på værternes skærm");
    } catch (e) { if (!quiet) toast("Kunne ikke åbne værtsskærmen: " + e.message, true); }
  };
  $("#btnMonitor").onclick = () => openMonitor(false);
  if (PRIMARY) setTimeout(() => { if (S.config && S.config.monitorAutoOpen !== false) openMonitor(true); }, 1500);
  // ---------- scenetimer
  function parseDur(v) {
    v = String(v || "").trim(); if (!v) return 0;
    let m;
    if ((m = v.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2]);
    if ((m = v.replace(",", ".").match(/^\d+(\.\d+)?$/))) return Math.round(Number(v.replace(",", ".")) * 60);
    return null;
  }
  function fmtDur(s) { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); }
  function renderSegBar() {
    const bar = $("#segBar"); if (!bar) return;
    const sg = S.segment;
    const planTotal = S.items.reduce((a, x) => a + (Number(x.planSec) || 0), 0);
    if (!sg) {
      bar.className = "segbar idle";
      bar.querySelector(".sg-title").textContent = "Ingen scene i gang – timeren starter ved næste TAKE";
      bar.querySelector(".sg-time").textContent = "–";
      bar.querySelector(".sg-prog i").style.width = "0";
      bar.querySelector(".sg-show").textContent = planTotal ? "Planlagt show: " + fmtDur(planTotal) : "";
      return;
    }
    const now = (Date.now() + (S.clockOff || 0)) / 1000;
    const el = now - sg.startedAt, plan = Number(sg.planSec) || 0;
    const over = plan && el > plan, warn = plan && !over && plan - el <= 30;
    bar.className = "segbar" + (over ? " over" : warn ? " warn" : "");
    bar.querySelector(".sg-title").textContent = sg.title || "";
    bar.querySelector(".sg-time").textContent = plan ? `${fmtDur(el)} / ${fmtDur(plan)}${over ? "  (+" + fmtDur(el - plan) + ")" : ""}` : fmtDur(el);
    bar.querySelector(".sg-prog i").style.width = plan ? Math.min(100, el / plan * 100) + "%" : "0";
    bar.querySelector(".sg-show").textContent = "Show " + fmtDur(now - (sg.showStart || sg.startedAt)) + (planTotal ? " / " + fmtDur(planTotal) : "");
  }
  setInterval(renderSegBar, 500);
  $("#bSegReset").onclick = () => { if (S.segment) api("/api/segment", { segment: { ...S.segment, startedAt: 0 } }); };
  $("#bSegStop").onclick = () => api("/api/segment", { segment: null });
  // ---------- automatisk dataopdatering (serveren henter nye data fra PowerStats hvert N. minut)
  let autoLast = 0;
  const hhmm = (t) => new Date(t * 1000).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  function renderAutoInfo(st) {
    const el = $("#autoInfo"); if (!el || !st) return;
    if (!st.minutes) { el.textContent = "Automatisk opdatering er slået fra."; return; }
    el.textContent = (st.last ? `Sidst opdateret ${hhmm(st.last)}` : "Ikke opdateret automatisk endnu")
      + (st.next ? ` · næste gang ca. ${hhmm(st.next)}` : "") + (st.ok === false ? ` · FEJL: ${st.error}` : "");
  }
  async function onAutoData(st) {
    renderAutoInfo(st);
    if (!st.last || st.last === autoLast) return;
    autoLast = st.last;
    if (st.ok === false) return toast("Automatisk opdatering fejlede – bruger seneste data", true);
    // nye tal hentes ind i programmet; en grafik der er live, ændres ikke midt i – næste TAKE bruger de nye tal
    await loadData(false); fillSelects(); renderRundown(); renderPlayers(); showPreview(curItem());
    toast("Nye data fra PowerStats hentet " + hhmm(st.last));
  }
  api("/api/data/status").then((st) => { autoLast = st.last; renderAutoInfo(st); }).catch(() => {});
  setInterval(() => api("/api/data/status").then(renderAutoInfo).catch(() => {}), 60000);
  // ---------- vælg sæson
  function fillSeasons() {
    const cur = Number(S.config.season) || 33, top = Math.max(cur, 33);
    $("#seasonSel").innerHTML = Array.from({ length: top - 19 }, (_, i) => top - i)
      .map((n) => `<option value="${n}" ${n === cur ? "selected" : ""}>${n}</option>`).join("");
  }
  $("#seasonSel").addEventListener("change", async (e) => {
    const n = Number(e.target.value);
    try {
      await api("/api/config", { season: n });
      S.config.season = n; S.seriesList = null; S.seriesCache = {};
      toast(`Skifter til sæson ${n} – henter data…`);
      await loadData(true); fillSelects(); renderRundown(); renderPlayers(); showPreview(curItem());
      if (!S.players.length && !S.league.length) toast(`PowerStats har ingen Ligaen-data for sæson ${n}`, true);
    } catch (err) { toast("Kunne ikke skifte sæson: " + err.message, true); }
  });
  setTimeout(fillSeasons, 800);
  // ---------- genvej til API-nøgle
  $("#btnApi").onclick = () => {
    $(".tabs button[data-tab=settings]").click();
    setTimeout(() => { $("#apiBox").scrollIntoView({ behavior: "smooth", block: "start" }); $("#settingsForm").apiKey.focus(); }, 50);
  };
  function markApi() { $("#btnApi").classList.toggle("warn", !(S.config && S.config.hasApiKey)); $("#btnApi").textContent = S.config && S.config.hasApiKey ? "🔑 API ✓" : "🔑 Tilføj API-nøgle"; }
  setTimeout(markApi, 900); setInterval(markApi, 5000);
  $("#bRefreshNow").onclick = async () => {
    try { await api("/api/data/refresh"); toast("Henter nye data fra PowerStats…"); } catch (e) { toast("Fejl: " + e.message, true); }
  };
})();
