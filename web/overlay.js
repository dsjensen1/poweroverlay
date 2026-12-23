/* Overlay: lytter efter TAKE/OUT fra serveren og animerer grafikkerne ind og ud. */
(function () {
  const params = new URLSearchParams(location.search);
  const stage = document.getElementById("stage");
  const EASE_IN = "cubic-bezier(.16, 1, .3, 1)";      // blød ankomst
  const EASE_WIPE = "cubic-bezier(.77, 0, .18, 1)";   // skarp wipe
  const EASE_OUT = "cubic-bezier(.7, 0, .84, 0)";

  const PREVIEW = params.get("preview") === "1";
  if (PREVIEW) document.body.classList.add("preview");
  // Værtsskærm (/monitor): alle grafikker vises i fuld skærm på mørk baggrund + statuslinje med "næste"
  const MONITOR = location.pathname === "/monitor";
  const FULL_H = MONITOR ? 1016 : 1080; // plads til statuslinjen nederst på værtsskærmen
  if (MONITOR) {
    document.documentElement.classList.add("monitor");
    document.title = "PowerOverlay – Værtsskærm";
    const bar = document.createElement("div");
    bar.id = "monBar";
    bar.innerHTML = `<span class="mb-state"><i></i><b>KLAR</b></span><span class="mb-title"></span><span class="mb-next"></span><span class="mb-seg"><span class="ms-prog"><i></i></span><b class="ms-time"></b></span><span class="mb-clock"></span>`;
    const warnEl = document.createElement("div");
    warnEl.id = "monWarn"; document.body.appendChild(warnEl);
    document.body.appendChild(bar);
    const idle = document.createElement("div");
    const outTag = document.createElement("div");
    outTag.id = "monOut"; outTag.textContent = "OUT – ikke på stream";
    document.body.appendChild(outTag);
    idle.id = "monIdle"; idle.innerHTML = "Ingen grafik på skærmen<small>Dobbeltklik for fuld skærm · træk vinduet over på værternes skærm</small>";
    document.addEventListener("dblclick", () => {
      if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {});
    });
    document.body.appendChild(idle);
    setInterval(() => { bar.querySelector(".mb-clock").textContent = new Date().toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }); renderSeg(); }, 500);
  }
  let seg = null, clockOff = 0;
  const fmt = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function renderSeg() {
    const box = document.querySelector("#monBar .mb-seg"), w = document.getElementById("monWarn");
    if (!seg) { box.style.display = "none"; w.className = ""; document.body.classList.remove("time-over"); return; }
    box.style.display = "";
    const el = (Date.now() + clockOff) / 1000 - seg.startedAt, plan = Number(seg.planSec) || 0;
    const over = plan && el > plan, warn = plan && !over && plan - el <= 30;
    box.className = "mb-seg" + (over ? " over" : warn ? " warn" : "");
    box.querySelector(".ms-time").textContent = plan ? fmt(el) + " / " + fmt(plan) : fmt(el);
    box.querySelector(".ms-prog").style.display = plan ? "" : "none";
    box.querySelector(".ms-prog i").style.width = plan ? Math.min(100, el / plan * 100) + "%" : "0";
    if (over) { w.className = "on over"; w.innerHTML = `TIDEN ER GÅET <b>+${fmt(el - plan)}</b><small>${esc(seg.title || "")}</small>`; }
    else if (warn) { w.className = "on warn"; w.innerHTML = `${fmt(plan - el)} TILBAGE<small>${esc(seg.title || "")}</small>`; }
    else w.className = "";
    document.body.classList.toggle("time-over", !!over);
  }
  let parked = null, lastTitle = "", lastNext = "";
  function setParked(on) {
    if (!MONITOR) return;
    document.body.classList.toggle("parked", on);
    const bar = document.getElementById("monBar");
    if (on) { bar.querySelector(".mb-state b").textContent = "OUT · KUN HER"; bar.querySelector(".mb-title").textContent = parked?._title || ""; }
    document.getElementById("monIdle").style.display = on || current ? "none" : "";
  }
  function monitorStatus(state) {
    if (!MONITOR) return;
    if (state.now) clockOff = state.now * 1000 - Date.now();
    seg = state.segment || null; renderSeg();
    if (state.action === "show" && state.graphic) lastTitle = state.graphic.title || "";
    const on = state.action === "show" && state.graphic;
    const bar = document.getElementById("monBar");
    bar.classList.toggle("on", !!on);
    bar.querySelector(".mb-title").textContent = on ? (state.graphic.title || "") : "";
    if (state.action === "show" && state.graphic) lastNext = state.graphic.nextTitle || "";
    const nx = state.next || (state.graphic ? state.graphic.nextTitle : lastNext);
    bar.querySelector(".mb-next").innerHTML = nx ? `NÆSTE <b>${esc(nx)}</b>` : "";
    document.getElementById("monIdle").style.display = on || parked ? "none" : "";
    bar.querySelector(".mb-state b").textContent = on ? "ON AIR" : parked ? "OUT · KUN HER" : "KLAR";
  }

  // Supersampling: sæt Browser Source til fx 3840x2160 – så tegnes alt i dobbelt opløsning.
  function fitZoom() {
    if (PREVIEW) return;
    const z = Math.max(0.1, Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    document.documentElement.style.zoom = z;
    if (MONITOR) { // centrér 16:9-billedet i vinduet
      document.body.style.marginLeft = Math.max(0, (window.innerWidth / z - 1920) / 2) + "px";
      document.body.style.marginTop = Math.max(0, (window.innerHeight / z - 1080) / 2) + "px";
    }
  }
  fitZoom();
  window.addEventListener("resize", fitZoom);
  let config = { assets: {} };
  let current = null;       // DOM-element der er på skærmen
  let currentCue = null;
  let chain = Promise.resolve();
  let lastSeq = -1;

  // ------------------------------------------------------------ helpers
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const initials = (name) => esc((name || "?").replace(/[^A-Za-zÆØÅæøå0-9 ]/g, "").split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase());

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }

  function logoImg(p, cls) {
    const src = p.logoSrc, name = p.team || p.name;
    if (!src) return `<div class="initials ${cls}">${initials(name)}</div>`;
    return `<img class="${cls}" src="${esc(src)}" alt="" onerror="this.outerHTML='<div class=&quot;initials ${cls}&quot;>${initials(name)}</div>'">`;
  }
  const teamLogo = (t, cls) => logoImg({ logoSrc: t.logoSrc, team: t.name }, cls);

  /** Rundt ansigtsbillede: viser øverste 50 % af fotoet (ansigtet). */
  function face(p, cls = "") {
    if (!p.photo) return "";
    return `<div class="face ${cls}"><img src="${esc(p.photo)}" alt="" onerror="this.parentNode.remove()"></div>`;
  }

  const asset = (n) => `/asset/${n}?v=${(config.assets || {})[n] || 0}`;

  const footer = (g) => `
    <div class="foot">
      ${g && g.sourceNote ? `<span class="src-note">Kilde: ${esc(g.sourceNote)}</span><span class="foot-sep"></span>` : ""}
      <span>Data fra</span>
      <div class="ps-brand">
        <img class="ps-icon" src="/static/img/powerstats-icon.png" alt="">
        <img class="ps-word" src="/static/img/powerstats-wordmark.png" alt="PowerStats.dk">
      </div>
    </div>`;

  const showLogo = () => (config.showLogo !== false && (config.assets || {})["show-logo"])
    ? `<img class="show-logo a-logo" src="${asset("show-logo")}" alt="">` : "";

  const header = (g) => `
    <div class="head ${showLogo() ? "with-logo" : ""}">
      ${showLogo()}
      <span class="mask"><span class="kicker a-head">${esc(g.kicker)}</span></span>
      <span class="mask"><span class="title a-head">${esc(g.title)}</span></span>
      ${g.subtitle ? `<span class="mask"><span class="subtitle a-head">${esc(g.subtitle)}</span></span>` : ""}
    </div>`;

  const panel = (g, body, extra = "") => `<div class="panel ${extra}"><div class="accent-bar"></div>${header(g)}${body}${footer(g)}</div>`;

  // ------------------------------------------------------------ layouts
  function renderList(g) {
    const cols = g.columns || [];
    const rows = g.rows.map((r) => `
      <div class="row a-row">
        <div class="rank">${r.rank}</div>
        <div class="avatar">${logoImg(r.player, "logo-only")}</div>
        <div class="who"><div class="name">${esc(r.player.name)}</div><div class="team">${esc(r.player.team)}</div></div>
        ${cols.map((c) => `<div class="col"><div class="v">${esc(PS.columnValue(r.player, c))}</div><div class="l">${esc(c)}</div></div>`).join("")}
        ${"<div></div>".repeat(Math.max(0, 3 - cols.length))}
        <div class="value"><div class="v count">${esc(r.value)}</div><div class="l">${esc(g.metricShort || "")}</div></div>
      </div>`).join("");
    return panel(g, `<div class="rows">${rows}</div>`);
  }

  function renderDelta(g) {
    const max = Math.max(1.6, ...g.rows.map((r) => Math.max(r.pPlayoff || 0, r.pRegular || 0)));
    const w = (v) => Math.max(0.02, Math.min(1, (v || 0) / max));
    const cards = g.rows.map((r) => `
      <div class="dcard a-row">
        <div class="rk">#${r.rank}</div>
        <div class="pics">${logoImg(r.player, "tlogo")}${face(r.player, "big")}</div>
        <div class="name">${esc(r.player.name)}</div><div class="team">${esc(r.player.team)}</div>
        <div class="delta count">${esc(r.value)}</div>
        <div class="bars">
          <div class="bar"><span>Grundspil</span><div class="track"><div class="fill a-fill" style="transform:scaleX(${w(r.pRegular)})"></div></div><span class="num">${esc(r.regular)}</span></div>
          <div class="bar po"><span>Playoff</span><div class="track"><div class="fill a-fill" style="transform:scaleX(${w(r.pPlayoff)})"></div></div><span class="num">${esc(r.playoff)}</span></div>
        </div>
      </div>`).join("");
    return panel(g, `<div class="dcards n${g.rows.length}">${cards}</div>`);
  }

  function renderCard(g) {
    const p = g.player;
    const ribbon = g.tone === "mvp" ? (g.champion ? "MVP · Mester" : "MVP") : "Fokus";
    const c = g.compare;
    const max = c ? Math.max(1.6, c.playoff, c.regular) : 1;
    const cmp = c ? `
      <div class="compare a-row">
        <div class="bars">
          <div class="bar"><span>Grundspil</span><div class="track"><div class="fill a-fill" style="transform:scaleX(${c.regular / max})"></div></div><span class="num">${esc(c.regularText)}</span></div>
          <div class="bar po"><span>Playoff</span><div class="track"><div class="fill a-fill" style="transform:scaleX(${c.playoff / max})"></div></div><span class="num">${esc(c.playoffText)}</span></div>
        </div>
        <div class="delta ${c.delta >= 0 ? "up" : "down"}"><span class="count">${esc(c.deltaText)}</span><small>MOD GRUNDSPIL</small></div>
      </div>` : "";
    const heroLogo = p.logoSrc ? `<img class="hero-logo a-herologo" src="${esc(p.logoSrc)}" alt="" onerror="this.remove()">` : "";
    const heroPhoto = p.photo
      ? `<img class="hero-photo a-hero" src="${esc(p.photo)}" alt="" onerror="this.remove()" onload="window.__heroPos && window.__heroPos(this)">`
      : "";
    return `
      <div class="panel ${p.photo ? "has-photo" : "no-photo"}">
        <div class="hero">
          <div class="hero-glow"></div>
          ${heroLogo}
          ${heroPhoto}
          <div class="shade"></div>
          <div class="ribbon a-ribbon">${esc(ribbon)}</div>
        </div>
        <div class="accent-bar" style="left:520px"></div>
        ${header(g)}
        <div class="card-body">
          <span class="mask"><span class="pname a-head">${esc(p.name)}</span></span>
          <div class="pteam a-row">${p.logoSrc ? `<img src="${esc(p.logoSrc)}" alt="" onerror="this.remove()">` : ""}<span>${esc(p.team)}</span>${g.age && /^\d{1,2}$/.test(g.age) ? `<span class="age">${esc(g.age)} år</span>` : ""}<span class="rk">${esc(g.rankText || "")}</span></div>
          ${(g.sections || []).map((sec) => `
            <div class="sec sec-${sec.key}">
              <div class="sec-head a-row"><b>${esc(sec.title)}</b><span>${esc(sec.sub)}</span></div>
              <div class="tiles ${sec.three ? "three" : ""} ${sec.tiles.length !== 6 && !sec.three ? "fewer" : ""}" style="--tn:${sec.tiles.length}">${sec.tiles.map((t) => `<div class="tile a-row ${t.big ? "big" : ""} ${t.tone ? "t-" + t.tone : ""}"><div class="l">${esc(t.label)}</div><div class="v count">${esc(t.value)}</div></div>`).join("")}
                ${sec.bars ? `<div class="mini a-row">${miniBars(sec.bars)}</div>` : ""}</div>
              ${sec.note ? `<div class="secnote a-row">${esc(sec.note)}</div>` : ""}
            </div>`).join("")}
          ${cmp}
        </div>
        ${footer()}
      </div>`;
  }

  function renderCompare(g) {
    const n = g.columns.length;
    const heads = g.columns.map((c, i) => `
      <div class="ch a-row">
        <div class="pics">${logoImg(c.player, "tlogo")}${face(c.player, "big")}</div>
        <div class="name">${esc(c.player.name)}</div><div class="team">${esc(c.player.team)}</div>
      </div>${g.versus && i === 0 ? `<div class="vs a-logo">VS</div>` : ""}`).join("");
    const rows = g.rows.map((r) => `
      <div class="crow a-row">
        <div class="cl">${esc(r.label)}</div>
        ${r.cells.map((c, i) => `${g.versus && i === 1 ? "<div></div>" : ""}<div class="cv ${c.best ? "best" : ""}">${g.both
          ? `<span class="lg">${esc(c.a)}</span><span class="arr ${c.up === true ? "up" : c.up === false ? "down" : ""}">${c.up === true ? "▲" : c.up === false ? "▼" : "→"}</span><span class="po count">${esc(c.b)}</span>`
          : `<span class="count">${esc(c.v)}</span>`}</div>`).join("")}
      </div>`).join("");
    const tmpl = g.versus ? "200px 1fr 90px 1fr" : `200px repeat(${n}, 1fr)`;
    const legend = g.both ? `<div class="legend a-row"><span class="lg">Ligaen</span> → <span class="po">Playoff</span></div>` : "";
    return panel(g, `<div class="cmp n${n} ${g.both ? "both" : ""}" style="--cols:${tmpl}">
      <div class="chead"><div></div>${heads}</div>${rows}${legend}</div>`);
  }

  function renderTeams(g) {
    const n = g.teams.length;
    const cards = g.teams.map((t) => `
      <div class="tcard a-row">
        <div class="thead">
          ${teamLogo(t, "tl")}
          <div><div class="tname">${esc(t.name)}${t.champion ? ' <span class="crown">MESTER</span>' : ""}</div>
            ${t.standing ? `<div class="tst">#${t.standing.rank} i ligaen · ${esc(t.standing.record)} · ${t.standing.points} point</div>` : ""}</div>
        </div>
        <div class="tavg"><div><b class="count">${esc(t.avgRating)}</b><span>GNS. RATING</span></div><div><b class="count">${esc(t.avgAdr)}</b><span>GNS. ADR</span></div></div>
        <div class="troster">${t.roster.map((r) => `
          <div class="tr">${face(r.player, "sm") || `<div class="face sm none"></div>`}<span class="tn">${esc(r.player.name)}</span><span class="tv">${esc(r.value)}</span></div>`).join("")}
        </div>
      </div>`).join("");
    return panel(g, `<div class="tgrid n${n}"><div class="tmetric">${esc(g.metricShort)}</div>${cards}</div>`);
  }

  // Animeret pokal (tegnet som SVG): lysstribe glider over sølvet, glimt blinker, og den vipper let.
  // Har brugeren uploadet sit eget pokalbillede under Indstillinger, bruges det i stedet.
  const TROPHY_SVG = `<svg viewBox="0 0 100 150" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="trS" x1="0" x2="1"><stop offset="0" stop-color="#6d7380"/><stop offset=".18" stop-color="#f4f6fa"/><stop offset=".32" stop-color="#9aa1ad"/><stop offset=".55" stop-color="#e2e6ec"/><stop offset=".72" stop-color="#7b818d"/><stop offset=".88" stop-color="#cfd4db"/><stop offset="1" stop-color="#555b66"/></linearGradient>
      <linearGradient id="trD" x1="0" x2="1"><stop offset="0" stop-color="#4a4f59"/><stop offset=".3" stop-color="#c9ced6"/><stop offset=".6" stop-color="#7d838f"/><stop offset="1" stop-color="#3f444d"/></linearGradient>
      <linearGradient id="trL" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <clipPath id="trC"><path d="M30 38 Q50 22 70 38 L80 38 L78 44 Q74 70 63 87 Q57 95 54 100 L46 100 Q43 95 37 87 Q26 70 22 44 L20 38Z"/><circle cx="50" cy="12" r="9"/><path d="M46 100h8v5l5 10h3v3h2l3 6H33l3-6h2v-3h3l5-10z"/></clipPath>
    </defs>
    <g fill="none" stroke="url(#trD)" stroke-width="3.2" stroke-linecap="round">
      <path d="M25 46 C10 44 6 30 12 22 C16 17 23 19 22 25 C21 29 16 28 17 25"/><path d="M26 58 C14 62 10 74 22 80 L30 82"/>
      <path d="M75 46 C90 44 94 30 88 22 C84 17 77 19 78 25 C79 29 84 28 83 25"/><path d="M74 58 C86 62 90 74 78 80 L70 82"/>
    </g>
    <circle cx="50" cy="12" r="9" fill="url(#trS)" stroke="#8a909b" stroke-width="1.2"/>
    <circle cx="50" cy="12" r="5.5" fill="#3a3f48"/><circle cx="50" cy="12" r="5.5" fill="none" stroke="#dfe3ea" stroke-width=".8" stroke-dasharray="1.5 1.2"/>
    <rect x="48" y="20" width="4" height="7" fill="url(#trS)"/>
    <path d="M30 38 Q50 22 70 38 Z" fill="url(#trS)"/><ellipse cx="50" cy="30" rx="5" ry="2" fill="#dfe3ea"/>
    <path d="M20 38h60l-2 6H22z" fill="url(#trS)"/>
    <path d="M22 44 L78 44 Q74 70 63 87 Q57 95 54 100 L46 100 Q43 95 37 87 Q26 70 22 44Z" fill="url(#trS)"/>
    <g stroke="#5d636e" stroke-width=".9" opacity=".8"><path d="M23 49h54M24 53h52M25 57h50M35 84h30M37 88h26"/></g>
    <rect x="46" y="100" width="8" height="5" fill="url(#trD)"/><path d="M47 105h6l5 10H42z" fill="url(#trS)"/>
    <rect x="38" y="115" width="24" height="3" rx="1" fill="url(#trD)"/><path d="M36 118h28l3 6H33z" fill="url(#trS)"/>
    <rect x="38" y="124" width="24" height="16" fill="#2b2f36"/><rect x="41" y="128" width="18" height="7" fill="#8f949c" opacity=".6"/>
    <g clip-path="url(#trC)"><rect class="tr-band" x="-30" y="-10" width="24" height="170" fill="url(#trL)"/></g>
    <g fill="#fff"><path class="tr-tw t1" d="M14 6l1.6 4.4L20 12l-4.4 1.6L14 18l-1.6-4.4L8 12l4.4-1.6z"/>
      <path class="tr-tw t2" d="M86 50l1.4 3.6L91 55l-3.6 1.4L86 60l-1.4-3.6L81 55l3.6-1.4z"/>
      <path class="tr-tw t3" d="M30 92l1.2 3L34 96l-2.8 1.2L30 100l-1.2-2.8L26 96l2.8-1z"/></g>
  </svg>`;
  const trophy = () => (config.assets || {}).trophy
    ? `<span class="trophy custom" aria-hidden="true"><img src="${asset("trophy")}" alt=""></span>`
    : `<span class="trophy" aria-hidden="true">${TROPHY_SVG}</span>`;

  function renderPrediction(g) {
    const team = (t) => t ? `${logoImg({ logoSrc: t.logoSrc, team: t.name }, "pl")}<span class="pn">${esc(t.name)}</span>` : "<span class=\"pn\">–</span>";
    const badge = (r) => r.diff == null ? "<div class=\"pd\"></div>"
      : r.diff === 0 ? `<div class="pd eq">▶0</div>`
      : `<div class="pd ${r.diff > 0 ? "up" : "down"}">${r.diff > 0 ? "▲" : "▼"}${Math.abs(r.diff)}</div>`;
    const rows = g.rows.map((r) => `
      <div class="prow a-row ${r.exact ? "exact" : ""}">
        <div class="pr">${r.place}</div>
        <div class="pc pred">${team(r.pred)}</div>
        <div class="pc act">${team(r.actual)}${g.trophy && r.place === 1 && r.actual ? trophy() : ""}</div>
        ${badge(r)}
      </div>`).join("");
    return panel(g, `<div class="ptable">
      <div class="phead"><div>#</div><div>Spået af holdene</div><div>Faktisk stilling</div><div>Forskel</div></div>${rows}</div>`, "layout-prediction");
  }

  function renderTable(g) {
    const rows = g.rows.map((r, i) => `
      <div class="srow a-row ${r.hl ? "hl" : ""} ${i === g.cut - 1 ? "cut" : ""}">
        <div class="sr">${r.rank}</div>${logoImg({ logoSrc: r.logoSrc, team: r.name }, "sl")}
        <div class="sn">${esc(r.name)}</div><div class="sc">${r.played ?? ""}</div><div class="sc">${r.wins}</div>
        <div class="sc">${esc(r.rd)}</div><div class="sp">${r.points}</div>
      </div>`).join("");
    return panel(g, `<div class="stable"><div class="shead"><div>#</div><div></div><div>HOLD</div><div>KAMPE</div><div>VUNDET</div><div>RD</div><div>POINT</div></div>${rows}</div>`);
  }

  function renderBracket(g) {
    const match = (m, key, champ) => `
      <div class="mt a-row" data-k="${key}">
        ${[1, 2].map((n) => {
          const t = m["t" + n], win = m.w === n, lose = m.w && m.w !== n;
          return `<div class="tm ${win ? "win" : ""} ${lose ? "lose" : ""} ${champ && win ? "champ" : ""}">
            ${logoImg({ logoSrc: t.logoSrc, team: t.name }, "bl")}<span>${esc(t.name)}</span><b>${esc(m["s" + n])}</b></div>`;
        }).join("")}
      </div>`;
    const col = (r, prefix, ri, champ) => `
      <div class="rnd">
        <div class="rh">${esc(r.name)}</div>
        <div class="rm">${r.matches.map((m, i) => match(m, `${prefix}-${ri}-${i}`, champ)).join("")}</div>
      </div>`;
    const cols = Math.max(g.winners.length, g.losers.length);
    const top = g.winners.map((r, i) => col(r, "w", i)).join("") + "<div></div>".repeat(cols - g.winners.length)
      + (g.final ? col(g.final, "f", 0, true) : "");
    const bottom = g.losers.map((r, i) => col(r, "l", i)).join("") + "<div></div>".repeat(cols - g.losers.length + (g.final ? 1 : 0));
    return panel(g, `<div class="brk" data-w="${g.winners.length}" data-l="${g.losers.length}">
      <svg class="brk-lines"></svg>
      <div class="brk-grid" style="--cols:${cols + (g.final ? 1 : 0)}">${top}${bottom}</div>
    </div>`);
  }

  /** Tegner linjerne mellem kampene i bracketen (efter grafikken er sat ind). */
  function drawBracket(el) {
    const brk = el.querySelector(".brk");
    if (!brk) return;
    const svg = brk.querySelector(".brk-lines");
    const br = brk.getBoundingClientRect();
    const k = brk.offsetWidth / (br.width || 1);
    const pt = (node, side) => {
      const r = node.getBoundingClientRect();
      return { x: ((side === "r" ? r.right : r.left) - br.left) * k, y: ((r.top + r.bottom) / 2 - br.top) * k };
    };
    const q = (key) => brk.querySelector(`[data-k="${key}"]`);
    const lines = [];
    const link = (a, b) => {
      if (!a || !b) return;
      const p1 = pt(a, "r"), p2 = pt(b, "l"), mx = (p1.x + p2.x) / 2;
      lines.push(`<path d="M${p1.x},${p1.y} H${mx} V${p2.y} H${p2.x}"/>`);
    };
    const W = Number(brk.dataset.w), L = Number(brk.dataset.l);
    const count = (pre, r) => brk.querySelectorAll(`[data-k^="${pre}-${r}-"]`).length;
    for (let r = 0; r < W - 1; r++) for (let i = 0; i < count("w", r); i++) link(q(`w-${r}-${i}`), q(`w-${r + 1}-${count("w", r + 1) < count("w", r) ? i >> 1 : i}`));
    for (let r = 0; r < L - 1; r++) for (let i = 0; i < count("l", r); i++) link(q(`l-${r}-${i}`), q(`l-${r + 1}-${count("l", r + 1) < count("l", r) ? i >> 1 : i}`));
    link(q(`w-${W - 1}-0`), q("f-0-0"));
    link(q(`l-${L - 1}-0`), q("f-0-0"));
    svg.setAttribute("width", brk.offsetWidth); svg.setAttribute("height", brk.offsetHeight);
    svg.innerHTML = lines.join("");
  }

  function renderPodium(g) {
    const order = g.places.length === 3 ? [g.places[1], g.places[0], g.places[2]] : g.places;
    const steps = order.map((p) => `
      <div class="pod p${p.place} a-row">
        <div class="pod-logo">${logoImg({ logoSrc: p.logoSrc, team: p.name }, "pl")}</div>
        <div class="pod-name">${esc(p.name)}</div>
        <div class="pod-step"><span>${p.place}</span><small>${["", "Mester", "2. plads", "3. plads"][p.place]}</small></div>
      </div>`).join("");
    return panel(g, `<div class="podium">${steps}</div>`);
  }

  /** Små søjler (rating pr. map) op/ned fra 1.00 – til MVP/spillerkortet */
  function miniBars(maps) {
    const max = Math.max(2, ...maps.map((m) => m.r));
    const pos = (v) => (1 - v / max) * 100, base = pos(1);
    return `<div class="mb-base" style="top:${base}%"></div>` + maps.map((m) => {
      const top = Math.min(pos(m.r), base), h = Math.max(Math.abs(pos(m.r) - base), 1);
      return `<div class="mb"><i class="${m.r >= 1 ? "up" : "down"}" style="top:${top}%;height:${h}%"></i></div>`;
    }).join("");
  }

  function renderForm(g) {
    const p = g.player;
    const tone = (v) => (v == null ? "" : v >= 1 ? "up" : "down");
    const max = Math.max(2, ...g.maps.map((m) => m.r));
    const pos = (v) => (1 - v / max) * 100;          // % fra toppen
    const base = pos(1);
    const bars = g.maps.map((m) => {
      const top = Math.min(pos(m.r), base), h = Math.abs(pos(m.r) - base);
      return `<div class="fc a-row" title="${esc(m.opp || "")}">
        <div class="fb ${m.r >= 1 ? "up" : "down"}" style="top:${top}%;height:${Math.max(h, 0.6)}%"></div>
        <i class="fd ${m.w ? "w" : "l"}"></i><span>${esc(m.map)}</span></div>`;
    }).join("");
    const ticks = [0, 0.5, 1, 1.5, 2].filter((t) => t <= max).map((t) => `<div class="ft ${t === 1 ? "one" : ""}" style="top:${pos(t)}%"><span>${t.toFixed(2)}</span></div>`).join("");
    return panel(g, `
      <div class="form">
        <div class="fhead a-row">
          <div class="pics">${logoImg(p, "tlogo")}${face(p, "big")}</div>
          <div><div class="fname">${esc(p.name)}</div><div class="fteam">${esc(p.team)}</div></div>
        </div>
        <div class="fdays">${g.days.map((d, i) => `<div class="fday a-row ${i === 1 ? "mid" : ""}"><span>${esc(d.label)}</span><b class="count ${tone(d.value)}">${esc(d.text)}</b></div>`).join("")}</div>
        ${g.maps.length ? `<div class="fchart a-row"><div class="fgrid">${ticks}</div><div class="fcols" style="--n:${g.maps.length}">${bars}</div>
          <div class="flegend"><i class="fd w"></i>Vundet <i class="fd l"></i>Tabt <em>Grøn = over 1.00 · rød = under</em></div></div>` : ""}
        ${g.note ? `<div class="fnote a-row">${esc(g.note)}</div>` : ""}
      </div>`);
  }

  /** Værter: én boks pr. vært – samme størrelse, samme vandrette linje, hver kan flyttes sideværts. */
  /** Sponsorbar: gør logoerne mindre, til de alle kan være i baren. */
  function fitSponsors(el) {
    const box = el.querySelector(".sp-logos"); if (!box) return;
    const items = [...box.querySelectorAll(".sp-item")];
    box.classList.remove("squeeze");
    items.forEach((it) => { it.style.removeProperty("height"); it.style.removeProperty("padding"); });
    let h = 84;
    for (let i = 0; i < 40 && box.scrollWidth > box.clientWidth + 1 && h > 30; i++) {
      h -= 3;
      items.forEach((it) => { it.style.height = h + "px"; it.style.padding = `${Math.round(h * 0.12)}px ${Math.round(h * 0.19)}px`; });
    }
    if (box.scrollWidth > box.clientWidth + 1) box.classList.add("squeeze"); // allersidste udvej
  }

  function renderSponsors(g) {
    const logos = g.sponsors.filter((s) => s.logo).map((s) => `
      <div class="sp-item a-row ${g.whiteTiles ? "white" : ""}"><img src="${s.logo}" alt=""></div>`).join("");
    return `<div class="panel sp-bar"><div class="accent-bar"></div>
      <div class="sp-label a-head"><span class="sp-k">${esc(g.kicker)}</span><span class="sp-t">${esc(g.title)}</span></div>
      <div class="sp-logos">${logos}</div></div>`;
  }

  function renderHosts(g) {
    const icon = (s) => (config.assets || {})["icon-" + s.key]
      ? `<img class="si-img" src="${asset("icon-" + s.key)}" alt="${esc(s.label)}">`
      : `<span class="si-txt">${esc(s.label)}</span>`;
    return `<div class="hosts-row ${config.socialIconsWhite ? "icons-white" : ""}">${g.hosts.map((h, i) => `
      <div class="hbox panel a-row" data-i="${i}">
        <div class="accent-bar"></div>
        ${h.role ? `<div class="hb-role mask"><span class="a-head">${esc(h.role)}</span></div>` : ""}
        <div class="hb-name">${h.first ? `<span>${esc(h.first)}</span>` : ""}${h.nick ? `<b>“${esc(h.nick)}”</b>` : ""}${h.last ? `<span>${esc(h.last)}</span>` : ""}</div>
        ${h.socials.length ? `<div class="hb-soc">${h.socials.map((s) => `<div class="soc">${icon(s)}<span class="sh">${esc(s.handle)}</span></div>`).join("")}</div>` : ""}
      </div>`).join("")}</div>`;
  }

  /** Placerer værts-boksene: fælles bredde og højde, hver på sin egen x-position. */
  function layoutHosts(el, l) {
    const row = el.querySelector(".hosts-row");
    if (!row) return;
    const boxes = [...row.querySelectorAll(".hbox")];
    let W = Number(l.w) || 600; const n = boxes.length;
    boxes.forEach((b) => { b.style.width = W + "px"; b.style.height = "auto"; });
    // større tekst: gør boksene bredere, så navnet aldrig bliver klippet
    const need = Math.max(...boxes.map((b) => b.scrollWidth > b.clientWidth + 1 ? b.scrollWidth + 32 : 0));
    if (need > W) { W = Math.ceil(need); boxes.forEach((b) => (b.style.width = W + "px")); }
    const H = Math.max(...boxes.map((b) => b.offsetHeight));
    boxes.forEach((b) => (b.style.height = H + "px"));
    row.style.height = H + "px";
    const gap = Math.min(W + 40, 1800 / n);
    boxes.forEach((b, i) => {
      const x = (l.hx && l.hx[i] != null) ? l.hx[i] : 960 + (i - (n - 1) / 2) * gap;
      b.style.left = Math.round(x - W / 2) + "px";
    });
  }

  function renderLower(g) {
    const p = g.player;
    return `
      <div class="panel lower">
        <div class="accent-bar"></div>
        <div class="lt-pics a-hero">${logoImg(p, "tlogo")}${face(p, "big")}</div>
        <div class="lt-who">
          <span class="mask"><span class="kicker a-head">${esc(g.kicker)}</span></span>
          <span class="mask"><span class="lt-name a-head">${esc(p.name)}</span></span>
          <span class="mask"><span class="lt-team a-head">${esc(p.team)}</span></span>
        </div>
        <div class="lt-stats">${g.stats.map((s) => `<div class="a-row"><b class="count">${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join("")}</div>
        <div class="lt-ps"><img src="/static/img/powerstats-icon.png" alt=""><span>PowerStats.dk</span></div>
      </div>`;
  }

  function renderTopic(g) {
    return `
      <div class="panel topic">
        <div class="accent-bar"></div>
        ${showLogo().replace("show-logo", "topic-logo")}
        <div class="topic-text">
          <span class="mask"><span class="kicker a-head">${esc(g.kicker)}</span></span>
          <span class="mask"><span class="topic-title a-head">${esc(g.title)}</span></span>
          ${g.subtitle ? `<span class="mask"><span class="subtitle a-head">${esc(g.subtitle)}</span></span>` : ""}
        </div>
      </div>`;
  }

  function hexRgb(h) { return hexToRgb(h); }

  /** Udseende pr. grafik (fra layout-editoren). */
  function applyStyle(el, st) {
    const s = MONITOR ? { ...(st || {}), fullscreen: true, fullBg: "dark" } : (st || {});
    const set = (k, v) => (v === undefined || v === null || v === "" ? el.style.removeProperty(k) : el.style.setProperty(k, v));
    set("--panel-a", s.opacity != null ? String(s.opacity / 100) : null);
    set("--ts", s.textScale ? String(s.textScale / 100) : null);
    set("--rad", s.radius != null ? s.radius + "px" : null);
    set("--photo-y", s.photoY ? String(s.photoY) : null);
    set("--photo-z", s.photoZoom ? String(s.photoZoom / 100) : null);
    const hp = el.querySelector(".hero-photo");
    if (hp) requestAnimationFrame(() => heroPos(hp));
    if (s.accent) { set("--accent", s.accent); set("--accent-rgb", hexRgb(s.accent)); set("--tone", s.accent); }
    else { set("--accent", null); set("--accent-rgb", null); set("--tone", null); }
    el.classList.toggle("hide-logo", !!s.hideLogo);
    el.classList.toggle("hide-sub", !!s.hideSubtitle);
    el._full = !!s.fullscreen;
    el.classList.toggle("fullscreen", el._full);
    el.classList.remove("fs-dark", "fs-blur", "fs-none");
    if (el._full) el.classList.add("fs-" + (s.fullBg || "dark"));
    if (el._full && !el.querySelector(":scope > .fs-back")) {
      const b = document.createElement("div"); b.className = "fs-back"; el.prepend(b);
    }
    el._fs = Number(s.fontScale) / 100 || 1;
    if (el.isConnected) fontScale(el, el._fs);
  }

  /** Gør tekst mindre, hvis den stikker ud over sit panel. Returnerer true hvis noget blev ændret. */
  function fitText(el) {
    let changed = false;
    for (let round = 0; round < 25; round++) {
      let any = false;
      for (const p of el.querySelectorAll(".panel")) {
        const pr = p.getBoundingClientRect(), z = 1;
        const nodes = [...p.querySelectorAll("*")].filter((n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()));
        for (const n of nodes) {
          const r = n.getBoundingClientRect();
          const over = r.right > pr.right - 8 * z || n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow !== "visible";
          if (!over) continue;
          const fs = parseFloat(getComputedStyle(n).fontSize);
          if (fs > 10) { n.style.fontSize = (fs * 0.94).toFixed(2) + "px"; any = changed = true; }
        }
      }
      if (!any) break;
    }
    return changed;
  }

  /** Skalerer al tekst i grafikken (kun elementer med egen tekst, så bokse/billeder ikke ændres). */
  function fontScale(el, f) {
    const nodes = [...el.querySelectorAll("*")].filter((n) =>
      [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()));
    nodes.forEach((n) => { n.style.removeProperty("font-size"); n.style.removeProperty("white-space"); });
    if (f === 1) return;
    const px = nodes.map((n) => parseFloat(getComputedStyle(n).fontSize));
    nodes.forEach((n, i) => {
      if (!px[i]) return;
      n.style.fontSize = (px[i] * f).toFixed(2) + "px";
      if (f > 1 && n.textContent.trim().length <= 14) n.style.whiteSpace = "nowrap"; // tal som "129-94" må ikke knække
    });
  }

  /** Placerer grafikken på hele pixels (skarp tekst). layout: {x, y, scale, rot, w} */
  function place(el, layout, style) {
    if (style !== undefined) applyStyle(el, style);
    else if (el._fs && el._fs !== 1 && !el._fsDone) fontScale(el, el._fs);
    el._fsDone = true;
    const l = { ...(layout || {}) };
    if (el._full) delete l.hx; // fuld skærm: værterne fordeles jævnt
    if (el.querySelector(".hosts-row")) { layoutHosts(el, l); l.x = 960; }
    let sc = Number(l.scale) || Number(config.defaultScale) || 1;
    let rot = Number(l.rot) || 0;
    if (el._full) {
      // Fuld skærm: gør grafikken bredere/smallere, til den har skærmens format (16:9),
      // og skalér den så den fylder hele 1920×1080 og står centreret.
      el.style.transform = ""; l.x = 960; l.y = 540; rot = 0;
      const hosts = !!el.querySelector(".hosts-row");
      const R = 1920 / FULL_H; // skærmens format
      const panels = [...el.querySelectorAll(".panel")];
      panels.forEach((p) => p.style.removeProperty("min-height"));
      if (!hosts) {
        el.classList.add("custom-w");
        // Find en bredde, hvor alt indhold kan være i 16:9: start ved den naturlige bredde og gør
        // grafikken kun bredere (aldrig smallere), til højden passer – så konvergerer det altid.
        const fit = () => {
          let pw = Math.max(600, el.offsetWidth);
          el.style.setProperty("--pw", pw + "px");
          for (let i = 0; i < 12; i++) {
            const want = Math.ceil(el.offsetHeight * R);
            if (want <= pw + 1) break;
            pw = want; el.style.setProperty("--pw", pw + "px");
          }
          return pw;
        };
        fit();
        if (fitText(el)) fit(); // meget lange ord gøres mindre, så de kan være
        // fyld op i højden, så formatet passer præcist til skærmen
        const missing = Math.round(el.offsetWidth / R) - el.offsetHeight;
        if (missing > 0 && panels.length) {
          const big = panels.reduce((a, b) => (b.offsetHeight > a.offsetHeight ? b : a));
          big.style.minHeight = big.offsetHeight + missing + "px";
        }
      }
      l.y = FULL_H / 2;
      // "cover": fyld hele billedet uden kanter (højst få pixels beskæres)
      // Fyld hele billedet, men aldrig så meget at indhold skæres væk: passer formatet (næsten) præcist,
      // fyldes kanterne helt ud (højst få pixels); ellers skaleres så alt indhold er synligt.
      const sx = 1920 / el.offsetWidth, sy = FULL_H / el.offsetHeight;
      sc = Math.max(sx, sy) / Math.min(sx, sy) < 1.008 ? Math.max(sx, sy) * 1.002 : Math.min(sx, sy);
      if (hosts) {
        const bx = [...el.querySelectorAll(".hbox")];
        const L = Math.min(...bx.map((b) => b.offsetLeft)), R = Math.max(...bx.map((b) => b.offsetLeft + b.offsetWidth));
        const Hh = Math.max(...bx.map((b) => b.offsetHeight));
        sc = Math.min(1800 / (R - L), (FULL_H - 180) / Hh);
      }
    }
    if (el._full) { /* bredden er sat af fuld skærm */ }
    else if (l.w && !el.querySelector(".hosts-row")) { el.style.setProperty("--pw", l.w + "px"); el.classList.add("custom-w"); }
    else { el.style.removeProperty("--pw"); el.classList.remove("custom-w"); }
    if (!el._full) el.querySelectorAll(".panel").forEach((p) => p.style.removeProperty("min-height"));
    fitSponsors(el);
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.round((l.x ?? 960) - w / 2) + "px";
    el.style.top = Math.round((l.y ?? 540) - h / 2) + "px";
    el.style.transform = sc === 1 && !rot ? "" : `scale(${sc})${rot ? ` rotate(${rot}deg)` : ""}`;
    drawBracket(el);
    const hp = el.querySelector(".hero-photo");
    if (hp) heroPos(hp);
  }

  /**
   * Placerer spillerbilledet i MVP/spillerfokus-kortet uden at beskære det.
   * Standard: billedets bund flugter med kortets bund – eller, hvis billedet er højere end kortet,
   * starter det fra toppen (så ansigtet er med). "Op/ned" flytter derfra, så resten af kroppen kommer frem.
   */
  function heroPos(img) {
    if (!img || !img.naturalWidth) return;
    const hero = img.parentNode;
    const gfx = img.closest(".gfx");
    const y = parseFloat(getComputedStyle(gfx).getPropertyValue("--photo-y")) || 0;
    const h = img.offsetHeight, H = hero.clientHeight;
    const base = h <= H ? H - h : 0;
    img.style.top = Math.round(base - y) + "px";
  }
  window.__heroPos = heroPos;

  const RENDER = { sponsors: renderSponsors, hosts: renderHosts, form: renderForm, bracket: renderBracket, podium: renderPodium, prediction: renderPrediction, list: renderList, delta: renderDelta, card: renderCard, compare: renderCompare, teams: renderTeams, table: renderTable, lower: renderLower, topic: renderTopic };

  function build(g) {
    const el = document.createElement("div");
    const n = (g.layout === "compare" ? g.columns : g.teams || g.rows || []).length;
    el.className = `gfx layout-${g.layout} tone-${g.tone || "focus"} n${n}`;
    el.innerHTML = (RENDER[g.layout] || renderCard)(g);
    applyStyle(el, g.style);
    return el;
  }

  // ------------------------------------------------------------ animation
  // fill "backwards": når animationen er færdig, slippes laget, så Chrome tegner teksten skarpt igen
  const anim = (el, frames, opts) => el.animate(frames, { fill: "backwards", ...opts }).finished.catch(() => {});
  const animOut = (el, frames, opts) => el.animate(frames, { fill: "both", ...opts }).finished.catch(() => {});

  function countUp(el, delay) {
    const text = el.textContent;
    const m = /^([^\d]*)(\d+(?:\.\d+)?)(.*)$/.exec(text);
    if (!m) return;
    const [, pre, num, post] = m;
    const target = parseFloat(num);
    const dec = (num.split(".")[1] || "").length;
    const dur = 900;
    const start = performance.now() + delay;
    el.textContent = pre + (0).toFixed(dec) + post;
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - start) / dur));
      const e = 1 - Math.pow(1 - k, 4);
      el.textContent = pre + (target * e).toFixed(dec) + post;
      if (k < 1) requestAnimationFrame(step);
      else el.textContent = text;
    };
    requestAnimationFrame(step);
  }

  async function animateIn(el) {
    const jobs = [];
    // én wipe pr. panel (værts-scenen har en boks pr. vært, der kommer ind efter hinanden)
    el.querySelectorAll(".panel").forEach((panel, i) => {
      jobs.push(anim(panel, [
        { clipPath: "inset(0 100% 0 0)", opacity: 1 },
        { clipPath: "inset(0 0% 0 0)", opacity: 1 },
      ], { duration: 750, delay: i * 140, easing: EASE_WIPE }));
      const bar = panel.querySelector(":scope > .accent-bar") || (i === 0 ? el.querySelector(".accent-bar") : null);
      if (bar) jobs.push(anim(bar, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 500, delay: 150 + i * 140, easing: EASE_IN }));
    });
    el.querySelectorAll(".a-hero").forEach((h) => jobs.push(anim(h, [
      { transform: "scale(1.15)", opacity: 0 }, { transform: "scale(1)", opacity: 1 },
    ], { duration: 1100, delay: 250, easing: EASE_IN })));
    el.querySelectorAll(".a-herologo").forEach((h) => jobs.push(anim(h, [
      { transform: "translate(-50%, -50%) scale(.7) rotate(-6deg)", opacity: 0 }, { transform: "translate(-50%, -50%) scale(1) rotate(0)", opacity: 1 },
    ], { duration: 1100, delay: 150, easing: EASE_IN })));
    el.querySelectorAll(".a-logo").forEach((l) => jobs.push(anim(l, [
      { transform: "scale(.6) rotate(-8deg)", opacity: 0 }, { transform: "scale(1) rotate(0)", opacity: 1 },
    ], { duration: 700, delay: 450, easing: "cubic-bezier(.34, 1.56, .64, 1)" })));
    el.querySelectorAll(".a-ribbon").forEach((r) => jobs.push(anim(r, [
      { transform: "translateX(-105%)" }, { transform: "translateX(0)" },
    ], { duration: 600, delay: 700, easing: EASE_IN })));
    el.querySelectorAll(".a-head").forEach((h, i) => jobs.push(anim(h, [
      { transform: "translateY(110%)" }, { transform: "translateY(0)" },
    ], { duration: 650, delay: 300 + i * 90, easing: EASE_IN })));
    const rows = el.querySelectorAll(".a-row");
    rows.forEach((r, i) => jobs.push(anim(r, [
      { transform: "translateX(-60px)", opacity: 0 }, { transform: "translateX(0)", opacity: 1 },
    ], { duration: 700, delay: 520 + i * 85, easing: EASE_IN })));
    el.querySelectorAll(".a-fill").forEach((f, i) => {
      const to = f.style.transform;
      jobs.push(anim(f, [{ transform: "scaleX(0)" }, { transform: to }], { duration: 1000, delay: 800 + i * 70, easing: EASE_IN }));
    });
    el.querySelectorAll(".count").forEach((c, i) => countUp(c, 600 + i * 85));
    await Promise.all(jobs);
  }

  async function animateOut(el) {
    el.classList.add("fs-leaving");
    const rows = [...el.querySelectorAll(".a-row")].reverse();
    const jobs = rows.map((r, i) => animOut(r, [
      { transform: "translateX(0)", opacity: 1 }, { transform: "translateX(40px)", opacity: 0 },
    ], { duration: 280, delay: i * 30, easing: EASE_OUT }));
    el.querySelectorAll(".a-head").forEach((h) => jobs.push(animOut(h, [
      { transform: "translateY(0)" }, { transform: "translateY(-110%)" },
    ], { duration: 300, delay: 80, easing: EASE_OUT })));
    const delay = Math.min(300, rows.length * 30) + 120;
    el.querySelectorAll(".panel").forEach((panel, i) => jobs.push(animOut(panel, [
      { clipPath: "inset(0 0 0 0%)" }, { clipPath: "inset(0 0 0 100%)" },
    ], { duration: 520, delay: delay + i * 60, easing: EASE_WIPE })));
    await Promise.all(jobs);
    el.remove();
  }

  // ------------------------------------------------------------ state
  function preload(el) {
    const imgs = [...el.querySelectorAll("img")];
    return Promise.race([
      Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.addEventListener("error", r); })))),
      new Promise((r) => setTimeout(r, 1200)),
    ]);
  }

  function handle(state) {
    monitorStatus(state);
    if (state.seq === lastSeq) return;
    lastSeq = state.seq;
    chain = chain.then(async () => {
      if (current) {
        const old = current; current = null; currentCue = null;
        // Værtsskærmen: ved OUT bliver grafikken stående (tydeligt markeret), så værterne kan blive ved med at tale om den
        if (MONITOR && state.action !== "show") { old.classList.add("is-out"); parked = old; parked._title = lastTitle; setParked(true); }
        else await animateOut(old);
      }
      if (parked && state.action === "show") { parked.remove(); parked = null; setParked(false); }
      if (state.action === "show" && state.graphic) {
        const el = build(state.graphic);
        currentCue = state.cueId || null;
        el.style.visibility = "hidden";
        stage.appendChild(el);
        place(el, state.graphic.layout_pos);
        await preload(el);
        place(el, state.graphic.layout_pos);
        el.style.visibility = "";
        current = el;
        await animateIn(el);
      }
    }).catch((e) => console.error(e));
  }

  async function loadConfig() {
    try {
      config = await (await fetch("/api/config")).json();
      const root = document.documentElement.style;
      if (config.accentColor) { root.setProperty("--accent", config.accentColor); const rgb = hexToRgb(config.accentColor); if (rgb) root.setProperty("--accent-rgb", rgb); }
      if (config.mvpColor) { root.setProperty("--mvp", config.mvpColor); const rgb = hexToRgb(config.mvpColor); if (rgb) root.setProperty("--mvp-rgb", rgb); }
    } catch (e) { /* server genstarter */ }
  }

  async function init() {
    await loadConfig();
    if (params.get("preview") === "1") return; // kontrolpanelets preview styres direkte
    const connect = () => {
      const es = new EventSource("/events?role=" + (MONITOR ? "monitor" : "overlay"));
      es.addEventListener("state", (ev) => handle(JSON.parse(ev.data)));
      es.addEventListener("config", () => loadConfig());
      es.addEventListener("refresh", (ev) => {
        const d = JSON.parse(ev.data);
        if (current && d.cueId && d.cueId === currentCue && d.graphic) swapContent(d.graphic);
      });
      es.addEventListener("place", (ev) => {
        const d = JSON.parse(ev.data);
        if (current && d.cueId && d.cueId === currentCue) glide(current, d.layout, d.style);
      });
      es.onerror = () => { es.close(); setTimeout(connect, 2000); };
    };
    connect();
  }

  /** Skifter indholdet i den viste grafik uden ind-animation (fx nyt spillerbillede). */
  async function swapContent(g) {
    const el = build(g);
    el.style.visibility = "hidden";
    stage.appendChild(el);
    place(el, g.layout_pos);
    await preload(el);
    place(el, g.layout_pos);
    if (!current) { el.remove(); return; }
    el.style.visibility = "";
    current.replaceWith(el);
    current = el;
  }
  window.__swap = (g) => { if (current) swapContent(g); };

  function glide(el, layout, style) {
    el.style.transition = "left .35s cubic-bezier(.16,1,.3,1), top .35s cubic-bezier(.16,1,.3,1), transform .35s cubic-bezier(.16,1,.3,1)";
    place(el, layout, style);
    setTimeout(() => (el.style.transition = ""), 400);
  }

  // Bruges af kontrolpanelets preview/layout-editor
  let previewSeq = 0;
  window.__show = (g, cueId) => handle({ seq: "p" + (++previewSeq), action: "show", graphic: g, cueId });
  window.__hide = () => handle({ seq: "p" + (++previewSeq), action: "hide" });
  window.__place = (layout, style) => { if (current) place(current, layout, style); };
  window.__bounds = () => {
    if (!current) return null;
    const r = current.getBoundingClientRect();
    const hosts = [...current.querySelectorAll(".hbox")].map((b) => { const q = b.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
    return { x: r.left, y: r.top, w: r.width, h: r.height, ow: current.offsetWidth, oh: current.offsetHeight, hosts };
  };
  window.__reloadConfig = loadConfig;
  init();
})();
