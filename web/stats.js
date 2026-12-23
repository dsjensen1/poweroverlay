/* Fælles statistik-logik for kontrolpanel og overlay. */
(function (global) {
  const pct = (a, b) => (b > 0 ? (a / b) * 100 : null);
  const num = (v) => (v === undefined || v === null || Number.isNaN(v) ? null : v);

  /** Percentil med lineær interpolation – samme metode som "Form og stabilitet" på powerstats.dk. */
  function quantile(values, p) {
    const a = values.slice().sort((x, y) => x - y), n = a.length;
    if (!n) return null;
    const h = (n - 1) * p, lo = Math.floor(h), hi = Math.min(lo + 1, n - 1);
    return a[lo] + (a[hi] - a[lo]) * (h - lo);
  }
  function formStats(form) {
    const r = (form || []).map((m) => m.r).filter((v) => v != null);
    if (!r.length) return {};
    const bad = quantile(r, 0.25), normal = quantile(r, 0.5), good = quantile(r, 0.75);
    const o1 = r.filter((v) => v > 1).length, o13 = r.filter((v) => v > 1.3).length;
    return { formMaps: r.length, formBad: bad, formNormal: normal, formGood: good, formSpread: good - bad,
      over1: o1, over13: o13, over1Pct: (o1 / r.length) * 100, over13Pct: (o13 / r.length) * 100 };
  }

  /** Normaliserer en spiller (playoff- eller liga-data) til et fladt objekt. */
  function normalize(p, source) {
    const team = p.team || {};
    const openings = (p.openingKills || 0) + (p.openingDeaths || 0);
    const hasMulti = p.threeK !== undefined && p.threeK !== null;
    return {
      source: source || "playoff",
      steamId: String(p.steamId),
      name: p.name,
      age: p.age ? String(p.age) : "",
      team: team.name || "",
      teamId: team.teamId || "",
      logo: team.logo || "",
      maps: p.maps || 0,
      rounds: p.rounds || 0,
      rating: num(p.rating),
      regularRating: num(p.regularRating),
      regularMaps: p.regularMaps || 0,
      ratingDelta: p.regularMaps > 0 && p.regularRating != null && p.rating != null ? p.rating - p.regularRating : null,
      kills: p.kills || 0,
      deaths: p.deaths || 0,
      assists: p.assists || 0,
      kd: p.deaths > 0 ? p.kills / p.deaths : p.kills || 0,
      kdDiff: (p.kills || 0) - (p.deaths || 0),
      adr: num(p.adr),
      regularAdr: num(p.regularAdr),
      kast: num(p.kast),
      hsPct: p.hsPct != null ? p.hsPct : pct(p.hsKills || 0, p.kills || 0),
      swing: num(p.swing),
      openingKills: p.openingKills || 0,
      openingDeaths: p.openingDeaths || 0,
      openingPct: p.openingPct != null ? p.openingPct : pct(p.openingKills || 0, openings),
      multiKills: hasMulti ? (p.threeK || 0) + (p.fourK || 0) + (p.aces || 0) : null,
      threeK: hasMulti ? p.threeK || 0 : null,
      fourK: hasMulti ? p.fourK || 0 : null,
      aces: hasMulti ? p.aces || 0 : null,
      clutchesWon: p.clutchesWon || 0,
      clutchesAttempted: p.clutchesAttempted || 0,
      utilPerMap: p.utilPerMap != null ? p.utilPerMap : p.maps ? (p.utilityDamage || 0) / p.maps : null,
      awpKills: p.awpKills || 0,
      killsPerMap: p.maps ? (p.kills || 0) / p.maps : null,
      form: p.form || null,
      ...formStats(p.form),
    };
  }

  /** Statistikker man kan vælge. lower: true = lavest er bedst. */
  const METRICS = {
    rating:        { label: "Rating 3.0", short: "RATING", fmt: "dec2" },
    kd:            { label: "K/D", short: "K/D", fmt: "dec2" },
    kdLine:        { label: "Kills-deaths", short: "K-D", fmt: "kd", sortKey: "kdDiff" },
    adr:           { label: "ADR (skade pr. runde)", short: "ADR", fmt: "dec1" },
    kast:          { label: "KAST %", short: "KAST", fmt: "pct1" },
    hsPct:         { label: "Headshot %", short: "HS%", fmt: "pct0" },
    swing:         { label: "Round Swing %", short: "SWING", fmt: "swing" },
    openingPct:    { label: "Åbningsdueller vundet %", short: "ÅBNING %", fmt: "pct0" },
    openingKills:  { label: "Åbningskills", short: "ÅBN. KILLS", fmt: "int" },
    clutchesWon:   { label: "Clutches vundet", short: "CLUTCH", fmt: "int" },
    kills:         { label: "Kills", short: "KILLS", fmt: "int" },
    deaths:        { label: "Deaths", short: "DEATHS", fmt: "int", lower: true },
    kdDiff:        { label: "K-D differens", short: "+/-", fmt: "signedInt" },
    killsPerMap:   { label: "Kills pr. map", short: "K/MAP", fmt: "dec1" },
    maps:          { label: "Maps spillet", short: "MAPS", fmt: "int" },
    multiKills:    { label: "Multi-kills (3+ kills, kun playoff)", short: "MULTI", fmt: "int" },
    aces:          { label: "Aces (kun playoff)", short: "ACES", fmt: "int" },
    utilPerMap:    { label: "Utility-skade pr. map", short: "UTIL DMG", fmt: "dec1" },
    awpKills:      { label: "AWP-kills", short: "AWP", fmt: "int" },
    ratingDelta:   { label: "Playoff mod grundspil (rating)", short: "+/-", fmt: "delta", playoffOnly: true },
    formBad:       { label: "Dårlig dag (form)", short: "DÅRLIG DAG", fmt: "dec2" },
    formNormal:    { label: "Normal dag (form)", short: "NORMAL DAG", fmt: "dec2" },
    formGood:      { label: "God dag (form)", short: "GOD DAG", fmt: "dec2" },
  };

  const SOCIALS = [
    { key: "x", label: "X" },
    { key: "instagram", label: "Instagram" },
    { key: "twitch", label: "Twitch" },
    { key: "facebook", label: "Facebook" },
    { key: "tiktok", label: "TikTok" },
  ];

  const SOURCES = { playoff: "Ligaen Playoffs", league: "Ligaen (grundspil)", season: "Ligaen + Playoffs", both: "Ligaen → Playoffs" };

  /**
   * Ligaen + Playoffs = POWER Ligaens grundspil + Ligaen Playoffs (sæson 33). Andre kampe tæller aldrig.
   * Tællende stats lægges sammen; rating/ADR/swing vægtes efter runder og KAST efter maps
   * (verificeret mod powerstats.dk's egne totaler).
   */
  function combineRaw(playoffRaw, leagueRaw) {
    const byId = new Map();
    (leagueRaw || []).forEach((p) => byId.set(String(p.steamId), { l: p }));
    (playoffRaw || []).forEach((p) => { const e = byId.get(String(p.steamId)) || {}; e.p = p; byId.set(String(p.steamId), e); });
    const sum = (a, b, k) => (a[k] || 0) + (b[k] || 0);
    const weighted = (a, b, k, wk) => {
      const wa = a[k] != null ? a[wk] || 0 : 0, wb = b[k] != null ? b[wk] || 0 : 0;
      return wa + wb ? ((a[k] || 0) * wa + (b[k] || 0) * wb) / (wa + wb) : null;
    };
    return [...byId.values()].map(({ l, p }) => {
      if (!l) return { ...p };
      if (!p) return { ...l };
      const out = { ...l, team: l.team || p.team };
      for (const k of ["maps", "rounds", "kills", "deaths", "assists", "hsKills", "openingKills", "openingDeaths",
        "clutchesWon", "clutchesAttempted", "awpKills"]) out[k] = sum(l, p, k);
      // Samme metode som powerstats.dk (kontrolleret mod deres totaler):
      // rating/ADR/swing vægtes efter runder; KAST, HS%, åbningsduel-% og util efter maps.
      for (const k of ["rating", "adr", "swing"]) out[k] = weighted(l, p, k, "rounds");
      for (const k of ["kast", "hsPct", "openingPct", "utilPerMap"]) out[k] = weighted(l, p, k, "maps");
      delete out.threeK; delete out.fourK; delete out.aces;
      out.form = (l.form || []).concat(p.form || []).sort((x, y) => String(x.t).localeCompare(String(y.t)));
      out.regularRating = l.rating; out.regularMaps = l.maps;
      return out;
    });
  }


  function fmt(v, kind, p) {
    if (kind === "kd" && p) return `${p.kills}-${p.deaths}`;
    if (v == null || Number.isNaN(v)) return "–";
    switch (kind) {
      case "dec2": return v.toFixed(2);
      case "dec1": return v.toFixed(1);
      case "pct0": return Math.round(v) + "%";
      case "pct1": return v.toFixed(1) + "%";
      case "swing": return (v > 0 ? "+" : "") + v.toFixed(2) + "%";
      case "delta": return (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v).toFixed(2);
      case "signedInt": return (v > 0 ? "+" : "") + Math.round(v);
      default: return String(Math.round(v));
    }
  }
  const metricVal = (p, key) => (p ? p[(METRICS[key] && METRICS[key].sortKey) || key] : null);
  const metricText = (p, key) => (p ? fmt(p[key], (METRICS[key] || {}).fmt || "dec2", p) : "–");

  const eligible = (players, minMaps) => players.filter((p) => p.maps >= (minMaps || 1));
  const by = (key, dir) => (a, b) => {
    const av = a[key], bv = b[key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return dir === "asc" ? av - bv : bv - av;
  };

  function autoMvp(players, championName, minMaps) {
    const pool = eligible(players, minMaps);
    const champs = championName ? pool.filter((p) => p.team === championName) : [];
    return (champs.length ? champs : pool).slice().sort(by("rating", "desc"))[0] || null;
  }

  function logoSrc(url) { return url ? "/logo?u=" + encodeURIComponent(url) : ""; }

  /** Holdinfo (logo + stilling) ud fra navn. */
  function teamInfo(name, ctx) {
    const st = (ctx.standings || []).find((s) => s.team && s.team.name === name);
    const anyP = (ctx.league || []).concat(ctx.players || []).find((p) => p.team === name);
    const logo = (st && st.team.logo) || (anyP && anyP.logo) || "";
    return { name, logo, logoSrc: logoSrc(logo), standing: st || null };
  }

  // Holdnavne matches løst (store/små bogstaver, mellemrum, "Esport"), så "State" finder "STATE" i stillingen
  const normTeam = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9æøå]/g, "").replace(/esports?$/, "");
  function teamFuzzy(name, ctx) {
    const n = normTeam(name);
    const hit = allTeams(ctx).find((t) => normTeam(t) === n)
      || allTeams(ctx).find((t) => n && (normTeam(t).startsWith(n) || n.startsWith(normTeam(t))));
    return teamInfo(hit || name, ctx);
  }

  // Dust2.dk, 7. sep. 2026 (mad0): "Sådan forudsiger holdene grundspillet i POWER Ligaen".
  // Snittet af holdenes egne placeringer (hvert hold rangerede de 7 andre).
  const PREDICTION_DEFAULT = ["STATE", "MASONIC", "ECSTATIC", "XI Esport", "STRUGGLETONY", "Linx Legacy", "EAC EXTRA", "MASQ"];
  const PREDICTION_SOURCE = "Dust2.dk · mad0 · 7. sep. 2026 · \u201cSådan forudsiger holdene grundspillet i POWER Ligaen\u201d";

  function allTeams(ctx) {
    const names = new Set();
    (ctx.standings || []).forEach((s) => s.team && names.add(s.team.name));
    (ctx.players || []).forEach((p) => names.add(p.team));
    (ctx.league || []).forEach((p) => names.add(p.team));
    return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b, "da"));
  }

  function poolFor(source, ctx) {
    if (source === "league") return ctx.league || [];
    if (source === "season") return ctx.seasonPlayers && ctx.seasonPlayers.length ? ctx.seasonPlayers : ctx.players || [];
    return ctx.players || [];
  }
  function minMapsFor(source, item, ctx) {
    if (item.minMaps) return item.minMaps;
    return source === "league" || source === "season" ? ctx.leagueMinMaps || 3 : ctx.minMaps || 2;
  }
  function findPlayer(id, source, ctx) {
    const list = poolFor(source, ctx);
    return list.find((p) => p.steamId === id) || null;
  }
  /** Alle spillere vi kender (til vælgere), med begge kilder flettet. */
  function allPlayers(ctx) {
    const map = new Map();
    (ctx.league || []).forEach((p) => map.set(p.steamId, { steamId: p.steamId, name: p.name, team: p.team, league: p }));
    (ctx.players || []).forEach((p) => {
      const e = map.get(p.steamId) || { steamId: p.steamId, name: p.name, team: p.team };
      e.playoff = p; map.set(p.steamId, e);
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "da"));
  }

  const kickerFor = (ctx, source) => {
    const s = source === "league" ? "POWER Ligaen · Grundspil" : source === "season" ? "POWER Ligaen · Ligaen + Playoffs" : source === "both" ? `${ctx.eventTitle || "POWER Ligaen"} · Liga + playoff` : ctx.eventTitle || "Playoff";
    return `${s} · Sæson ${ctx.season}`;
  };

  /**
   * Oversætter et rundown-element til en færdig grafik.
   * ctx: { players, league, standings, overview, minMaps, leagueMinMaps, season, eventTitle }
   */
  function buildGraphic(item, ctx) {
    const source = item.source || "playoff";
    const minMaps = minMapsFor(source === "both" ? "playoff" : source, item, ctx);
    const champion = ctx.overview && ctx.overview.champion ? ctx.overview.champion.name : null;
    const row = (p, i, value, extra) => ({ rank: i + 1, player: p, value, ...extra });

    switch (item.type) {
      case "top5":
      case "bottom5": {
        const top = item.type === "top5";
        const pool = eligible(poolFor(source, ctx), minMaps);
        const list = pool.slice().sort(by("rating", top ? "desc" : "asc")).slice(0, item.count || 5);
        return {
          layout: "list", tone: top ? "good" : "bad", kicker: kickerFor(ctx, source),
          title: item.title || (top ? "Bedst ratede spillere" : "Lavest ratede spillere"),
          subtitle: item.subtitle || `Rating 3.0 · ${{ league: "grundspillet", season: "Ligaen + Playoffs" }[source] || "kun playoff-maps"}`, metricShort: "RATING",
          rows: list.map((p, i) => row(p, i, fmt(p.rating, "dec2"))),
          columns: ["K-D", "ADR", "KAST"], photos: false,
        };
      }
      case "dropped3":
      case "stepped3": {
        const up = item.type === "stepped3";
        const pool = eligible(ctx.players || [], minMaps);
        const list = pool.filter((p) => p.ratingDelta != null)
          .sort(by("ratingDelta", up ? "desc" : "asc")).slice(0, item.count || 3);
        return {
          layout: "delta", tone: up ? "good" : "bad", kicker: kickerFor(ctx, "playoff"),
          title: item.title || (up ? "Steppede op i playoffen" : "Største fald i playoffen"),
          subtitle: item.subtitle || "Rating 3.0 · playoff mod grundspil",
          rows: list.map((p, i) => row(p, i, fmt(p.ratingDelta, "delta"), {
            playoff: fmt(p.rating, "dec2"), regular: fmt(p.regularRating, "dec2"),
            pPlayoff: p.rating, pRegular: p.regularRating,
          })),
        };
      }
      case "series":
      case "mvp":
      case "player": {
        const mvp = item.type === "mvp";
        const sd = item.type === "series" ? item.seriesData : null;
        if (item.type === "series" && !(sd && sd.player)) return null;
        // sektioner på kortet: playoff, grundspil og/eller Ligaen + Playoffs
        const anyVs = item.vsPlayoff || item.vsNonPlayoff || item.vsTop || item.vsBottom;
        let secs = Array.isArray(item.sections) && (item.sections.length || sd || anyVs) ? item.sections.slice() : ["playoff", "league"];
        const id = item.steamId || (sd && sd.player.steamId) || null;
        let p = null;
        if (id) p = findPlayer(id, secs[0], ctx) || findPlayer(id, "playoff", ctx) || findPlayer(id, "league", ctx);
        if (!p && sd) p = { steamId: sd.player.steamId, name: sd.player.name, team: sd.player.team };
        if (!p && mvp) {
          const asrc = item.autoBy || "season";
          p = autoMvp(poolFor(asrc, ctx), champion, minMapsFor(asrc, item, ctx));
        }
        if (!p) return null;
        const data = { playoff: findPlayer(p.steamId, "playoff", ctx), league: findPlayer(p.steamId, "league", ctx), season: findPlayer(p.steamId, "season", ctx) };
        secs = secs.filter((k) => data[k]);
        if (!secs.length && !sd && !anyVs) secs = ["playoff", "league", "season"].filter((k) => data[k]).slice(0, 1);
        // placeringen i headeren kan vælges uafhængigt af sektionerne
        const first = item.rankBy && !["auto", "none"].includes(item.rankBy) ? item.rankBy : secs[0] || "league";
        const pool = eligible(poolFor(first, ctx), minMapsFor(first, item, ctx));
        const rank = pool.slice().sort(by("rating", "desc")).findIndex((x) => x.steamId === p.steamId) + 1;
        const TITLES = { playoff: "Playoff stats", league: "Grundspil stats", season: "Ligaen + Playoffs stats" };
        const formSrc = item.formSource || "playoff";
        const fd = item.showForm ? findPlayer(p.steamId, formSrc, ctx) : null;
        const formSec = fd && fd.formMaps ? [{
          key: "form", title: "Form og stabilitet",
          sub: `${{ playoff: "Ligaen Playoffs", league: "Ligaen (grundspil)", season: "Ligaen + Playoffs" }[formSrc]} · ${fd.formMaps} maps`,
          three: true,
          note: item.formNote === false ? "" : "25 % dårligste maps ligger under dårlig dag · 25 % bedste over god dag · midterste 50 % = normal dag",
          tiles: [
            { label: "DÅRLIG DAG", value: fmt(fd.formBad, "dec2"), tone: fd.formBad < 1 ? "bad" : "good" },
            { label: "NORMAL DAG", value: fmt(fd.formNormal, "dec2"), tone: fd.formNormal < 1 ? "bad" : "good" },
            { label: "GOD DAG", value: fmt(fd.formGood, "dec2"), tone: fd.formGood < 1 ? "bad" : "good" },
          ],
          bars: item.formBars ? (fd.form || []).map((m) => ({ r: m.r, w: m.w })) : null,
        }] : [];
        const tiles6 = (d, big) => [
          { label: "RATING 3.0", value: fmt(d.rating, "dec2"), big },
          { label: "K-D", value: `${d.kills}-${d.deaths}` },
          { label: "ADR", value: fmt(d.adr, "dec1") },
          { label: "KAST", value: fmt(d.kast, "pct1") },
          { label: "HS%", value: fmt(d.hsPct, "pct0") },
          { label: "SWING", value: fmt(d.swing, "swing") },
        ];
        const seriesSecs = [];
        if (sd) {
          const t = sd.player.total, opp = sd.player.team === sd.team1 ? sd.team2 : sd.team1;
          const mine = sd.player.team === sd.team1 ? `${sd.score1}-${sd.score2}` : `${sd.score2}-${sd.score1}`;
          seriesSecs.push({ key: "series", title: `Serien mod ${opp}`,
            sub: `${mine} i maps · ${sd.player.maps.map((m) => `${m.map} ${m.score}`).join(" · ")} · ${t.multiKills} multi-kills · ${t.clutchesWon} clutches`,
            tiles: tiles6(t, true) });
          if (item.showMaps) sd.player.maps.forEach((m) => seriesSecs.push({ key: "map", title: `${m.map} ${m.score}`,
            sub: `${m.won ? "Vundet" : "Tabt"} · åbninger ${m.openingKills}-${m.openingDeaths} · ${m.multiKills} multi-kills`, tiles: tiles6(m, false) }));
        }
        const sections = seriesSecs.concat(secs.map((k, i) => {
          const d = data[k];
          return {
            key: k, title: TITLES[k],
            sub: `${d.maps} maps · åbninger ${d.openingKills}-${d.openingDeaths} · ${d.clutchesWon} clutches${d.multiKills != null ? ` · ${d.multiKills} multi-kills` : ""}`,
            tiles: [
              { label: "RATING 3.0", value: fmt(d.rating, "dec2"), big: !sd && i === 0 },
              { label: "K-D", value: `${d.kills}-${d.deaths}` },
              { label: "ADR", value: fmt(d.adr, "dec1") },
              { label: "KAST", value: fmt(d.kast, "pct1") },
              { label: "HS%", value: fmt(d.hsPct, "pct0") },
              { label: "SWING", value: fmt(d.swing, "swing") },
            ],
          };
        }));
        sections.push(...formSec);
        // præstation mod stærke modstandere (ud fra rating pr. map og hvem modstanderen var)
        // kun Ligaen-grundspillet (Powerligaen) – aldrig playoffs eller andre divisioner
        const oppSrc = "league";
        const od = (item.vsPlayoff || item.vsTop || item.vsNonPlayoff || item.vsBottom) ? findPlayer(p.steamId, oppSrc, ctx) : null;
        if (od && od.form && od.form.length) {
          const wr = new Map((ctx.standings || []).map((s) => [s.team && s.team.name, (s.wins || 0) / Math.max(1, (s.wins || 0) + (s.losses || 0))]));
          const poTeams = new Set();
          const br = ctx.overview && ctx.overview.bracket;
          (br && br.sections || []).forEach((sc) => (sc.rounds || []).forEach((r) => (r.matches || []).forEach((m) => {
            if (m.team1) poTeams.add(m.team1.name); if (m.team2) poTeams.add(m.team2.name); })));
          if (!poTeams.size) (ctx.standings || []).filter((s) => s.rank <= 4).forEach((s) => poTeams.add(s.team.name));
          const leagueTeams = new Set((ctx.standings || []).map((s) => s.team && s.team.name).filter(Boolean));
          const list = (f) => [...leagueTeams].filter((t) => t !== p.team && f(t)).join(", ");
          const avg = (a) => a.reduce((x, m) => x + m.r, 0) / a.length;
          const srcName = "Ligaen grundspil";
          const mk = (title, test, who) => {
            const vs = od.form.filter((m) => m.opp && m.opp !== p.team && test(m.opp)), rest = od.form.filter((m) => !(m.opp && test(m.opp)));
            if (!vs.length) return null;
            const w = vs.filter((m) => m.w).length, r = avg(vs), r2 = rest.length ? avg(rest) : null;
            return { key: "opp", title, sub: `Sæson ${ctx.season} · grundspil · ${vs.length} maps`, tiles: [
              { label: "RATING", value: fmt(r, "dec2"), tone: r < 1 ? "bad" : "good" },
              { label: "MAPS VUNDET", value: `${w}-${vs.length - w}` },
              { label: "MOD RESTEN", value: r2 == null ? "–" : fmt(r2, "dec2") },
              { label: "FORSKEL", value: r2 == null ? "–" : fmt(r - r2, "delta"), tone: r2 == null ? "" : r - r2 < 0 ? "bad" : "good" },
              { label: "BEDSTE MAP", value: fmt(Math.max(...vs.map((m) => m.r)), "dec2") },
              { label: "DÅRLIGSTE MAP", value: fmt(Math.min(...vs.map((m) => m.r)), "dec2") },
            ] };
          };
          const isPo = (t) => poTeams.has(t), isTop = (t) => (wr.get(t) ?? 0) >= 0.5;
          const add = (on, title, f) => { if (!on) return; const s_ = mk(title, (t) => leagueTeams.has(t) && f(t), list(f)); if (s_) sections.push(s_); };
          add(item.vsPlayoff, "Mod playoff-hold", isPo);
          add(item.vsNonPlayoff, "Mod hold uden for playoffs", (t) => !isPo(t));
          add(item.vsTop, "Mod hold med min. 50 % sejre", isTop);
          add(item.vsBottom, "Mod hold under 50 % sejre", (t) => !isTop(t));
        }
        // bokse, der er valgt fra i grafikken, fjernes (et afsnit uden bokse forsvinder helt)
        if (Array.isArray(item.hideTiles) && item.hideTiles.length) {
          const hide = new Set(item.hideTiles);
          for (let i = sections.length - 1; i >= 0; i--) {
            if (!sections[i].tiles) continue;
            sections[i].tiles = sections[i].tiles.filter((t) => !hide.has(t.label));
            if (!sections[i].tiles.length) sections.splice(i, 1);
          }
        }
        const pp = data.playoff, lp = data.league;
        // alder fra spillerens PowerStats-profil (kun hvis den står der)
        const age = item.showAge === false ? "" : ((lp && lp.age) || (pp && pp.age) || (data.season && data.season.age) || p.age || "");
        const cmpOk = item.showCompare && pp && lp && pp.rating != null && lp.rating != null;
        const srcWord = { playoff: "Ligaen Playoffs", league: "Grundspillet", season: "Ligaen + Playoffs" }[first];
        return {
          layout: "card", tone: mvp ? "mvp" : "focus", kicker: sd ? `${ctx.eventTitle || "POWER Ligaen"} · ${sd.stage || "Slutspil"}` : `${ctx.eventTitle || "POWER Ligaen"} · Sæson ${ctx.season}`,
          title: item.title || (sd ? `${p.name} mod ${p.team === sd.team1 ? sd.team2 : sd.team1}` : mvp ? "Turneringens MVP" : "Spillerfokus"),
          subtitle: item.subtitle || "",
          player: p, age,
          rankText: item.rankBy === "none" ? "" : sd ? (sd.rank ? `#${sd.rank} af ${sd.count} på rating i serien` : "")
            : rank > 0 ? `#${rank} af ${pool.length} på rating · ${srcWord}` : "",
          champion: mvp && champion && p.team === champion,
          sections,
          compare: !cmpOk ? null : {
            playoff: pp.rating, regular: lp.rating,
            playoffText: fmt(pp.rating, "dec2"), regularText: fmt(lp.rating, "dec2"),
            deltaText: fmt(pp.rating - lp.rating, "delta"), delta: pp.rating - lp.rating,
          },
        };
      }
      case "custom": {
        const key = METRICS[item.metric] ? item.metric : "rating";
        const m = METRICS[key];
        const src = m.playoffOnly ? "playoff" : ["league", "season"].includes(source) ? source : "playoff";
        let list = eligible(poolFor(src, ctx), minMapsFor(src, item, ctx));
        const teams = item.teams && item.teams.length ? item.teams : item.team ? [item.team] : [];
        if (teams.length) list = list.filter((p) => teams.includes(p.team));
        const sk = m.sortKey || key;
        const dir = item.dir === "asc" ? "asc" : m.lower ? "asc" : "desc";
        list = list.filter((p) => p[sk] != null).sort(by(sk, dir))
          .slice(0, Math.max(1, Math.min(10, item.count || 5)));
        if (key === "ratingDelta") {
          return {
            layout: "delta", tone: item.dir === "asc" ? "bad" : "good", kicker: kickerFor(ctx, "playoff"),
            title: item.title || m.label, subtitle: item.subtitle || "Playoff mod grundspil",
            rows: list.map((p, i) => row(p, i, fmt(p.ratingDelta, "delta"), {
              playoff: fmt(p.rating, "dec2"), regular: fmt(p.regularRating, "dec2"),
              pPlayoff: p.rating, pRegular: p.regularRating,
            })),
          };
        }
        return {
          layout: "list", tone: item.dir === "asc" ? "bad" : "good", kicker: kickerFor(ctx, src),
          title: item.title || m.label,
          subtitle: item.subtitle || `${teams.length ? teams.join(" · ") + " · " : ""}${{ league: "Grundspillet", season: "Ligaen + Playoffs" }[src] || "Kun playoff-maps"}`,
          metricShort: m.short,
          rows: list.map((p, i) => row(p, i, metricText(p, key))),
          columns: key === "rating" ? ["K-D", "ADR", "KAST"] : ["RATING", "K-D", "ADR"], photos: false,
        };
      }
      case "compare": {
        const ids = (item.players || []).slice(0, 5);
        const stats = (item.stats && item.stats.length ? item.stats : ["rating", "kdLine", "adr", "kast", "hsPct", "openingPct"]).slice(0, 8);
        const both = source === "both";
        const cols = ids.map((id) => {
          const pl = findPlayer(id, "playoff", ctx), ll = findPlayer(id, "league", ctx);
          const sl = findPlayer(id, "season", ctx);
          const main = source === "league" ? ll : source === "season" ? sl : pl || ll;
          return main ? { player: main, playoff: pl, league: ll, season: sl } : null;
        }).filter(Boolean);
        if (!cols.length) return null;
        const rows = stats.filter((k) => METRICS[k]).map((k) => {
          const m = METRICS[k];
          const cells = cols.map((c) => {
            if (both) {
              const a = c.league, b = c.playoff;
              const va = metricVal(a, k), vb = metricVal(b, k);
              const d = va != null && vb != null && k !== "kdLine" ? vb - va : null;
              return { a: metricText(a, k), b: metricText(b, k), up: d == null ? null : (m.lower ? d < 0 : d > 0), sort: vb };
            }
            const p = source === "league" ? c.league : source === "season" ? c.season : c.playoff;
            return { v: metricText(p, k), sort: metricVal(p, k) };
          });
          // marker bedste værdi i rækken
          const vals = cells.map((c) => c.sort).filter((v) => v != null);
          if (cols.length > 1 && vals.length > 1) {
            const best = m.lower ? Math.min(...vals) : Math.max(...vals);
            if (vals.filter((v) => v === best).length === 1) cells.forEach((c) => (c.best = c.sort === best));
          }
          return { label: m.short, cells };
        });
        const versus = cols.length === 2;
        return {
          layout: "compare", tone: "focus", kicker: kickerFor(ctx, source),
          title: item.title || (versus ? `${cols[0].player.name} vs ${cols[1].player.name}` : cols.length === 1 ? cols[0].player.name : "Spillersammenligning"),
          subtitle: item.subtitle || (both ? "Ligaen (grundspil) → playoff" : SOURCES[source]),
          both, versus,
          columns: cols.map((c) => ({ player: c.player })),
          rows,
        };
      }
      case "team": {
        const names = (item.teams || []).slice(0, 4);
        if (!names.length) return null;
        const src = ["league", "season"].includes(source) ? source : "playoff";
        const key = METRICS[item.metric] ? item.metric : "rating";
        const m = METRICS[key];
        const teams = names.map((n) => {
          const info = teamInfo(n, ctx);
          let roster = poolFor(src, ctx).filter((p) => p.team === n);
          if (!roster.length && src === "playoff") roster = poolFor("league", ctx).filter((p) => p.team === n);
          roster = roster.slice().sort(by(m.sortKey || key, m.lower ? "asc" : "desc")).slice(0, item.count || 5);
          const avg = (k) => {
            const xs = roster.map((p) => p[k]).filter((v) => v != null);
            return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
          };
          const s = info.standing;
          return {
            name: n, logoSrc: info.logoSrc,
            standing: s ? { rank: s.rank, record: `${s.wins}-${s.losses}`, points: s.points, rd: s.roundDifference } : null,
            avgRating: fmt(avg("rating"), "dec2"), avgAdr: fmt(avg("adr"), "dec1"),
            champion: champion === n,
            roster: roster.map((p) => ({ player: p, value: metricText(p, key) })),
          };
        });
        return {
          layout: "teams", tone: "focus", kicker: kickerFor(ctx, src),
          title: item.title || (teams.length === 2 ? `${teams[0].name} vs ${teams[1].name}` : teams.length === 1 ? teams[0].name : "Hold i fokus"),
          subtitle: item.subtitle || `${m.label} · ${{ league: "grundspillet", season: "Ligaen + Playoffs" }[src] || "playoff"}`,
          metricShort: m.short, teams,
        };
      }
      case "standings": {
        const rows = (ctx.standings || []).map((s) => ({
          rank: s.rank, name: s.team.name, logoSrc: logoSrc(s.team.logo),
          played: s.gamesPlayed, wins: s.wins, losses: s.losses, points: s.points,
          rd: s.roundDifference > 0 ? "+" + s.roundDifference : String(s.roundDifference ?? ""),
          hl: (item.teams || []).includes(s.team.name),
        }));
        if (!rows.length) return null;
        return {
          layout: "table", tone: "focus", kicker: `POWER Ligaen · Sæson ${ctx.season}`,
          title: item.title || "POWER Ligaen", subtitle: item.subtitle || "Stillingen · hele grundspillet",
          rows, cut: item.cut || 4,
        };
      }
      case "lower": {
        const src = ["league", "season"].includes(source) ? source : "playoff";
        const p = item.steamId ? findPlayer(item.steamId, src, ctx) || findPlayer(item.steamId, src === "league" ? "playoff" : "league", ctx) : null;
        if (!p) return null;
        const stats = (item.stats && item.stats.length ? item.stats : ["rating", "kdLine", "adr"]).slice(0, 4);
        return {
          layout: "lower", tone: "focus", player: p,
          kicker: item.title || ({ league: "Grundspillet", season: "Ligaen + Playoffs" }[p.source] || "Playoff") + ` · Sæson ${ctx.season}`,
          stats: stats.filter((k) => METRICS[k]).map((k) => ({ label: METRICS[k].short, value: metricText(p, k) })),
        };
      }
      case "form": {
        const src = ["league", "season"].includes(source) ? source : "playoff";
        const p = item.steamId ? findPlayer(item.steamId, src, ctx) : null;
        if (!p || !p.form || !p.form.length) return null;
        const last = Number(item.lastN) > 0 ? p.form.slice(-Number(item.lastN)) : p.form;
        const fs = formStats(last);
        const srcWord = { playoff: "Ligaen Playoffs", league: "Ligaen (grundspil)", season: "Ligaen + Playoffs" }[src];
        return {
          layout: "form", tone: "focus", kicker: `${srcWord} · Sæson ${ctx.season}`,
          title: item.title || "Form og stabilitet",
          subtitle: item.subtitle || `${srcWord} · ${Number(item.lastN) > 0 ? `seneste ${last.length}` : last.length} maps`,
          note: item.formNote === false ? "" : "De 25 % dårligste maps ligger under dårlig dag, de 25 % bedste over god dag – de midterste 50 % er en normal dag.",
          player: p,
          days: [
            { label: "Dårlig dag", value: fs.formBad, text: fmt(fs.formBad, "dec2") },
            { label: "Normal dag", value: fs.formNormal, text: fmt(fs.formNormal, "dec2") },
            { label: "God dag", value: fs.formGood, text: fmt(fs.formGood, "dec2") },
          ],
          maps: !item.formBars ? [] : last.map((m) => ({ r: m.r, w: m.w, map: (m.map || "").replace(/^de_/, "").slice(0, 3), opp: m.opp })),
        };
      }
      case "sponsors": {
        const sp = (item.sponsors || []).filter((s) => s && s.v).slice(0, 12);
        if (!sp.length) return null;
        return {
          layout: "sponsors", tone: "focus", noData: true,
          kicker: item.kicker || "Munk & Dani", title: item.title || "Tak til vores sponsorer",
          subtitle: item.subtitle || "", whiteTiles: item.whiteTiles !== false,
          sponsors: sp.map((s) => ({ name: s.name || "", text: s.text || "", logo: s.v ? `/sponsorlogo/${s.id}?v=${s.v}` : "" })),
        };
      }
      case "hosts": {
        const hosts = (item.hosts || []).filter((h) => h && (h.first || h.nick || h.last)).slice(0, 4);
        if (!hosts.length) return null;
        return {
          layout: "hosts", tone: "focus", noData: true,
          hosts: hosts.map((h) => ({
            role: h.role || "", first: h.first || "", nick: h.nick || "", last: h.last || "",
            socials: SOCIALS.filter((s) => h[s.key]).map((s) => ({ key: s.key, label: s.label, handle: h[s.key] })),
          })),
        };
      }
      case "bracket": {
        const br = ctx.overview && ctx.overview.bracket;
        if (!br || !br.sections || !br.sections.length) return null;
        const team = (t) => (t ? { name: t.name, logoSrc: logoSrc(t.logo), id: t.teamId } : { name: "TBD", logoSrc: "", id: null });
        const sec = (k) => (br.sections.find((x) => x.key === k) || { rounds: [] }).rounds;
        const conv = (r) => r.matches.map((m) => ({
          t1: team(m.team1), t2: team(m.team2), s1: m.score1 ?? "", s2: m.score2 ?? "",
          w: m.winnerId && m.team1 && m.winnerId === m.team1.teamId ? 1 : m.winnerId && m.team2 && m.winnerId === m.team2.teamId ? 2 : 0,
        }));
        const wb = sec("winners"), lb = sec("losers"), gf = sec("grandFinal");
        return {
          layout: "bracket", tone: "focus", kicker: `${ctx.eventTitle || "POWER Ligaen"} · Sæson ${ctx.season}`,
          title: item.title || "POWER Ligaen Slutspil", subtitle: item.subtitle || "",
          winners: wb.map((r, i) => ({ name: `WB Runde ${i + 1}`, matches: conv(r) })),
          losers: lb.map((r, i) => ({ name: `LB Runde ${i + 1}`, matches: conv(r) })),
          final: gf.length ? { name: "Grand Final", matches: conv(gf[gf.length - 1]) } : null,
          champion,
        };
      }
      case "podium": {
        const auto = podiumFromBracket(ctx);
        const names = [0, 1, 2].map((i) => (item.podium && item.podium[i]) || auto[i]).filter(Boolean);
        if (!names.length) return null;
        return {
          layout: "podium", tone: "mvp", kicker: `${ctx.eventTitle || "POWER Ligaen"} · Sæson ${ctx.season}`,
          title: item.title || "Podiet", subtitle: item.subtitle || "",
          places: names.map((n, i) => ({ place: i + 1, ...teamInfo(n, ctx) })),
        };
      }
      case "prediction": {
        const pred = (item.predicted && item.predicted.length ? item.predicted : PREDICTION_DEFAULT).filter(Boolean);
        const actual = item.actualLive || !(item.actual && item.actual.length)
          ? (ctx.standings || []).slice().sort((a, b) => a.rank - b.rank).map((s) => s.team.name)
          : item.actual.filter(Boolean);
        const n = Math.max(pred.length, actual.length);
        if (!n) return null;
        const pT = pred.map((x) => teamFuzzy(x, ctx)), aT = actual.map((x) => teamFuzzy(x, ctx));
        const rows = Array.from({ length: n }, (_, i) => {
          const a = aT[i], p = pT[i];
          const was = a ? pT.findIndex((t) => normTeam(t.name) === normTeam(a.name)) : -1;
          const diff = was < 0 ? null : was - i; // positiv = bedre end spået
          return { place: i + 1, pred: p || null, actual: a || null, diff, exact: diff === 0 };
        });
        return {
          layout: "prediction", tone: "focus", kicker: item.kicker || `POWER Ligaen · Sæson ${ctx.season} · Grundspil`,
          title: item.title || "Power Rankings", subtitle: item.subtitle || "Holdenes forudsigelse mod den faktiske stilling",
          rows, sourceNote: item.sourceNote || PREDICTION_SOURCE, trophy: item.showTrophy !== false,
        };
      }
      case "topic": {
        return {
          layout: "topic", tone: "focus", kicker: item.kicker || "Næste emne",
          title: item.title || "Emne", subtitle: item.subtitle || "", noData: true,
        };
      }
      default:
        return null;
    }
  }

  /** 1., 2. og 3. plads ud fra bracketen: finalevinder, finaletaber, taber af sidste LB-kamp. */
  function podiumFromBracket(ctx) {
    const br = ctx.overview && ctx.overview.bracket;
    if (!br || !br.sections) return [];
    const rounds = (k) => (br.sections.find((x) => x.key === k) || { rounds: [] }).rounds;
    const res = (m) => {
      if (!m || !m.winnerId || !m.team1 || !m.team2) return null;
      const w = m.winnerId === m.team1.teamId ? m.team1 : m.team2;
      return { w: w.name, l: (w === m.team1 ? m.team2 : m.team1).name };
    };
    const gf = rounds("grandFinal"), lb = rounds("losers");
    const fin = gf.length ? res(gf[gf.length - 1].matches[0]) : null;
    const lbf = lb.length ? res(lb[lb.length - 1].matches[0]) : null;
    return [fin && fin.w, fin && fin.l, lbf && lbf.l].filter(Boolean);
  }

  function columnValue(p, col) {
    switch (col) {
      case "K-D": return `${p.kills}-${p.deaths}`;
      case "ADR": return fmt(p.adr, "dec1");
      case "KAST": return fmt(p.kast, "pct0");
      case "RATING": return fmt(p.rating, "dec2");
      default: return "";
    }
  }

  const TYPE_LABELS = {
    top5: "Top 5 rating",
    bottom5: "Bund 5 rating",
    dropped3: "3 største fald",
    stepped3: "3 steppede op",
    mvp: "MVP",
    player: "Spillerfokus",
    custom: "Rangliste",
    compare: "Spillere",
    team: "Hold i fokus",
    standings: "Ligatabel",
    lower: "Lower third",
    topic: "Emne-kort",
    bracket: "Bracket",
    form: "Form og stabilitet",
    hosts: "Værter",
    sponsors: "Sponsorer",
    series: "Spiller i en serie",
    podium: "Podie",
    prediction: "Power Rankings",
  };

  global.PS = { SOCIALS, quantile, formStats, podiumFromBracket, combineRaw, normalize, METRICS, SOURCES, fmt, buildGraphic, columnValue, logoSrc, autoMvp, TYPE_LABELS, PREDICTION_DEFAULT, PREDICTION_SOURCE, allTeams, allPlayers, teamInfo };
})(window);
