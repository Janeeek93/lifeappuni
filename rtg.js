/* ============================================================
   ROAD TO GLORY 2027 — silnik (bez DOM, testowalny w node)
   Dane: localStorage 'lifeos_rtg_v1'. Stare dane (moduł Progres 2026)
   zostają nietknięte w 'lifeos_trainings_month_v1' i 'lifeos_body_metrics_v1'.
   Tydzień = pon–nd. Daty jako teksty 'YYYY-MM-DD' (bez stref czasowych).
   ============================================================ */
(function (root) {
  'use strict';

  var KEY = 'lifeos_rtg_v1';
  var LEGACY_KEY = 'lifeos_trainings_month_v1';
  var BODY_KEY = 'lifeos_body_metrics_v1';
  var GOALS = ['gym', 'run', 'read'];          // cele, które liczą się do zaliczenia tygodnia
  var ALL = ['gym', 'run', 'kcal', 'read'];    // + dieta: tylko informacyjnie (średnie tygodnia), bez wpływu na zaliczenie

  function defaults() {
    return {
      v: 1,
      season: { name: 'Road to Glory 2027', start: '2026-11-23', weeks: 57 },
      goals: {
        gymPerWeek: 3, gymMinMinutes: 20,
        runKmPerWeek: 5,
        pagesPerWeek: 100,
        kcalMin: 2100, kcalMax: 2400, proteinMin: 140, kcalDaysPerWeek: 6, kcalConfirmed: true,
        stepsTarget: 8000, sleepTarget: 7
      },
      workouts: [],   // {id,date,kind:'gym'|'run'|'other',min,km,avgHr,maxHr,kcal,src}
      days: {},       // 'YYYY-MM-DD': {kcal,protein,carbs,fat,pages,steps,sleepH,rhr,hrv}
      body: [],       // {date,weight,bf,lean,waist}
      books: [],      // {id,title,author,pages,status:'reading'|'done'|'queued',started,finished,startPage,cover,tags[],rating(1-5),note,series}
      reading: [],    // {date,bookId,page} — punkt kontrolny: na jakiej stronie skończyłem dzień
      offWeeks: {},   // 'YYYY-MM-DD'(poniedziałek): 'powód'
      updatedAt: 0
    };
  }

  /* ---------- daty ---------- */
  function p2(n) { return n < 10 ? '0' + n : '' + n; }
  function dstr(d) { return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
  function dparse(s) { var a = String(s).slice(0, 10).split('-'); return new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])); }
  function addDays(s, n) { var d = dparse(s); d.setUTCDate(d.getUTCDate() + n); return dstr(d); }
  function diffDays(a, b) { return Math.round((dparse(a) - dparse(b)) / 864e5); }
  function mondayOf(s) { return addDays(s, -((dparse(s).getUTCDay() + 6) % 7)); }
  function todayStr() {
    if (root.__RTG_TODAY__) return root.__RTG_TODAY__;
    var n = new Date();
    return n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate());
  }
  function monthOfWeek(mon) { return addDays(mon, 3).slice(0, 7); } // czwartek rozstrzyga (jak ISO)
  function num(x) { var n = typeof x === 'number' ? x : parseFloat(String(x == null ? '' : x).replace(',', '.')); return isFinite(n) ? n : null; }
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function r1(x) { return Math.round(x * 10) / 10; }

  /* ---------- zapis ---------- */
  function normalize(st) {
    var d = defaults();
    st = st && typeof st === 'object' ? st : {};
    var out = {
      v: 1,
      season: Object.assign({}, d.season, st.season || {}),
      goals: Object.assign({}, d.goals, st.goals || {}),
      workouts: Array.isArray(st.workouts) ? st.workouts.filter(function (w) { return w && w.date; }) : [],
      days: st.days && typeof st.days === 'object' && !Array.isArray(st.days) ? st.days : {},
      body: Array.isArray(st.body) ? st.body.filter(function (b) { return b && b.date; }) : [],
      books: Array.isArray(st.books) ? st.books.filter(function (b) { return b && b.id && b.title; }).map(function (b) {
        b.tags = Array.isArray(b.tags) ? b.tags.map(function (t) { return String(t).trim().toLowerCase(); }).filter(Boolean) : [];
        var r = num(b.rating); b.rating = r >= 1 && r <= 5 ? Math.round(r * 2) / 2 : null;
        return b;
      }) : [],
      reading: Array.isArray(st.reading) ? st.reading.filter(function (r) { return r && r.date && r.bookId && num(r.page) != null; }) : [],
      offWeeks: st.offWeeks && typeof st.offWeeks === 'object' ? st.offWeeks : {},
      updatedAt: st.updatedAt || 0
    };
    out.workouts.forEach(function (w) {
      if (!w.id) w.id = wid(w);
      if (w.kind !== 'gym' && w.kind !== 'run') w.kind = 'other';
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(out.season.start))) out.season.start = d.season.start;
    out.season.start = mondayOf(out.season.start);
    if (!(out.season.weeks > 0)) out.season.weeks = d.season.weeks;
    // migracja: poprzedni domyślny start (4.01.2027, 52 tyg.) -> start 23.11.2026
    if (out.season.start === '2027-01-04' && out.season.weeks === 52) { out.season.start = d.season.start; out.season.weeks = d.season.weeks; }
    return out;
  }
  function wid(w) { return 'w_' + w.date + '_' + (w.kind || 'x') + '_' + (w.start || w.min || w.km || '0'); }
  function load() {
    try { return normalize(JSON.parse(root.localStorage.getItem(KEY) || 'null')); }
    catch (e) { return normalize(null); }
  }
  function save(st) {
    st.updatedAt = Date.now();
    try { root.localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* pełny dysk / tryb prywatny */ }
    return st;
  }


  /* ---------- czytanie: biblioteczka + punkty kontrolne ---------- */
  // Strony dnia = (strona na koniec dnia) − (strona na koniec poprzedniego punktu kontrolnego tej książki).
  // Przed pierwszym punktem książka ma startPage (domyślnie 0). Przerwa między punktami trafia do dnia kolejnego punktu.
  function bookById(st, id) { return st.books.filter(function (b) { return b.id === id; })[0] || null; }
  function bookChecks(st, id) {
    return st.reading.filter(function (r) { return r.bookId === id; }).sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  }
  function readPagesByDay(st) {
    var map = {};
    st.books.forEach(function (b) {
      var prev = num(b.startPage) || 0;
      bookChecks(st, b.id).forEach(function (r) {
        var pg = num(r.page), d = pg - prev;
        if (d > 0) map[r.date] = (map[r.date] || 0) + d;
        prev = pg;
      });
    });
    return map;
  }
  function pageOn(st, id, date) { // strona na koniec dnia (ostatni punkt ≤ date)
    var b = bookById(st, id), pg = b ? (num(b.startPage) || 0) : 0;
    bookChecks(st, id).forEach(function (r) { if (r.date <= date) pg = num(r.page); });
    return pg;
  }
  function setPage(st, id, date, page) {
    var b = bookById(st, id); if (!b) return false;
    var i = st.reading.findIndex(function (r) { return r.bookId === id && r.date === date; });
    if (i >= 0) st.reading[i].page = page; else st.reading.push({ date: date, bookId: id, page: page });
    if (!b.started || date < b.started) b.started = date;
    if (num(b.pages) > 0 && page >= num(b.pages)) { b.status = 'done'; if (!b.finished || date > b.finished) b.finished = date; }
    else if (b.status === 'done' && num(b.pages) > 0 && page < num(b.pages)) { b.status = 'reading'; b.finished = null; }
    else if (b.status === 'queued') b.status = 'reading';
    return true;
  }
  function library(st, today) {
    today = today || todayStr();
    var mon = mondayOf(today), by = readPagesByDay(st);
    return st.books.map(function (b) {
      var tot = num(b.pages) || 0, pg = b.status === 'done' && tot ? tot : pageOn(st, b.id, today), week = 0;
      var prev = num(b.startPage) || 0, wk = 0;
      bookChecks(st, b.id).forEach(function (r) { var p = num(r.page), d = p - prev; if (d > 0 && r.date >= mon && r.date <= addDays(mon, 6)) wk += d; prev = p; });
      return Object.assign({}, b, { page: pg, total: tot, pct: tot ? Math.min(100, Math.round(100 * pg / tot)) : null, left: tot ? Math.max(0, tot - pg) : null, weekPages: wk });
    });
  }


  /* ---------- statystyki czytania ---------- */
  function readingStats(st, today) {
    today = today || todayStr();
    var by = readPagesByDay(st), tot = 0, firstD = null;
    Object.keys(by).forEach(function (d) { tot += by[d]; if (!firstD || d < firstD) firstD = d; });
    var done = st.books.filter(function (b) { return b.status === 'done'; });
    var rated = st.books.filter(function (b) { return b.rating != null; });
    var tags = {};
    st.books.forEach(function (b) {
      if (b.status === 'queued') return;
      (b.tags || []).forEach(function (t) {
        var o = tags[t] || (tags[t] = { tag: t, n: 0, done: 0, pages: 0, rs: [], titles: [] });
        o.n++; if (b.status === 'done') o.done++;
        o.pages += num(b.pages) || 0; if (b.rating != null) o.rs.push(b.rating); o.titles.push(b.title);
      });
    });
    var list = Object.keys(tags).map(function (k) {
      var o = tags[k]; o.avg = o.rs.length ? r1(sum(o.rs) / o.rs.length) : null; return o;
    }).sort(function (a, b) { return b.n - a.n || (b.avg || 0) - (a.avg || 0); });
    var days = firstD ? Math.max(1, diffDays(today, firstD) + 1) : 0;
    var spans = done.filter(function (b) { return b.started && b.finished; }).map(function (b) { return Math.max(1, diffDays(b.finished, b.started) + 1); });
    var best = rated.slice().sort(function (a, b) { return b.rating - a.rating; })[0] || null;
    var ratedTags = list.filter(function (t) { return t.rs.length; }).sort(function (a, b) { return b.avg - a.avg || b.rs.length - a.rs.length; });
    return {
      pagesTotal: st.books.reduce(function (a, b) { return a + (b.status === 'done' ? (num(b.pages) || 0) : (b.status === 'reading' ? pageOn(st, b.id, today) : 0)); }, 0), perDay: days ? Math.round(tot / days) : null, booksDone: done.length, booksReading: st.books.filter(function (b) { return b.status === 'reading'; }).length,
      booksQueued: st.books.filter(function (b) { return b.status === 'queued'; }).length,
      avgRating: rated.length ? r1(sum(rated.map(function (b) { return b.rating; })) / rated.length) : null, nRated: rated.length,
      avgDays: spans.length ? Math.round(sum(spans) / spans.length) : null,
      tags: list, topTag: ratedTags[0] || null, best: best
    };
  }

  /* ---------- tydzień ---------- */
  function dayRow(st, ds, today, rpd) {
    var g = st.goals, dd = st.days[ds] || {};
    rpd = rpd || readPagesByDay(st);
    var gyms = 0, gymMin = 0, km = 0, other = 0;
    st.workouts.forEach(function (w) {
      if (w.date !== ds) return;
      if (w.kind === 'gym') { if (!(num(w.min) > 0) || num(w.min) >= g.gymMinMinutes) { gyms++; gymMin += num(w.min) || 0; } }
      else if (w.kind === 'run') km += num(w.km) || 0;
      else other++;
    });
    var kc = num(dd.kcal), ks;
    var pr = num(dd.protein);
    if (kc > 0) {
      ks = kc > g.kcalMax ? 'over' : (kc < g.kcalMin ? 'under' : 'ok');
      // białko: brak wpisu nie blokuje dnia (dane mogą przyjść bez makro), wpisane za niskie — blokuje
      if (ks === 'ok' && g.proteinMin > 0 && pr != null && pr > 0 && pr < g.proteinMin) ks = 'lowp';
    }
    else ks = ds >= today ? 'open' : 'unknown';
    return {
      date: ds, today: ds === today, future: ds > today,
      gym: gyms, gymMin: gymMin, km: r1(km), other: other,
      kcal: kc > 0 ? Math.round(kc) : null, kcalState: ks,
      protein: num(dd.protein), pages: (rpd[ds] || 0) + (num(dd.pages) || 0), pagesLog: rpd[ds] || 0,
      steps: num(dd.steps), sleepH: num(dd.sleepH), rhr: num(dd.rhr), hrv: num(dd.hrv)
    };
  }

  function lvlCount(done, target, phase, elapsed, left, capByDays) {
    if (target <= 0) return 'hit';
    if (done >= target - 1e-9) return 'hit';
    if (phase === 'past') return done / target >= 0.6 ? 'part' : 'miss';
    if (phase === 'future') return 'future';
    if (capByDays && (target - done) > left) return 'lost';
    return done >= target * elapsed / 7 - 1e-9 ? 'ok' : 'behind';
  }

  function weekData(st, mon, today) {
    today = today || todayStr();
    var g = st.goals, sun = addDays(mon, 6), days = [], i;
    var phase = sun < today ? 'past' : (mon > today ? 'future' : 'current');
    var elapsed = phase === 'past' ? 7 : (phase === 'future' ? 0 : diffDays(today, mon));
    var left = 7 - elapsed;
    var rpd = readPagesByDay(st);
    for (i = 0; i < 7; i++) days.push(dayRow(st, addDays(mon, i), today, rpd));
    var gymN = sum(days.map(function (d) { return d.gym; }));
    var runKm = r1(sum(days.map(function (d) { return d.km; })));
    var pages = sum(days.map(function (d) { return d.pages; }));
    var kOk = days.filter(function (d) { return d.kcalState === 'ok'; }).length;
    var kBad = days.filter(function (d) { return d.kcalState === 'over' || d.kcalState === 'under' || d.kcalState === 'lowp' || (phase === 'past' && d.kcalState === 'unknown'); }).length;
    var kPending = days.filter(function (d) { return d.kcalState === 'open' || (phase === 'current' && d.kcalState === 'unknown'); }).length;
    var kT = Math.min(7, g.kcalDaysPerWeek);
    // dieta informacyjnie: średnie dzienne z dni z danymi, bez wpływu na wynik tygodnia
    var kd = days.filter(function (d) { return d.kcal > 0; }), pd = days.filter(function (d) { return d.protein > 0 && d.kcal > 0; });
    var avgK = kd.length ? sum(kd.map(function (d) { return d.kcal; })) / kd.length : null;
    var avgP = pd.length ? sum(pd.map(function (d) { return d.protein; })) / pd.length : null;
    var kTarget = (g.kcalMin + g.kcalMax) / 2;
    var kLvl;
    if (phase === 'future' || avgK == null) kLvl = 'future';
    else {
      var inRange = avgK >= g.kcalMin && avgK <= g.kcalMax, pOk = avgP == null || avgP >= g.proteinMin;
      var near = avgK >= g.kcalMin * 0.9 && avgK <= g.kcalMax * 1.1;
      kLvl = inRange && pOk ? 'hit' : (near ? 'part' : 'miss');
    }

    var w = {
      mon: mon, sun: sun, phase: phase, elapsed: elapsed, left: left, days: days,
      off: Object.prototype.hasOwnProperty.call(st.offWeeks, mon), offReason: st.offWeeks[mon] || '',
      gym: { done: gymN, target: g.gymPerWeek, lvl: lvlCount(gymN, g.gymPerWeek, phase, elapsed, left, true) },
      run: { done: runKm, target: g.runKmPerWeek, lvl: lvlCount(runKm, g.runKmPerWeek, phase, elapsed, left, false) },
      read: { done: pages, target: g.pagesPerWeek, lvl: lvlCount(pages, g.pagesPerWeek, phase, elapsed, left, false) },
      kcal: { done: kOk, target: kT, bad: kBad, pending: kPending, lvl: kLvl, info: true,
              avg: avgK == null ? null : Math.round(avgK), avgProtein: avgP == null ? null : Math.round(avgP), n: kd.length, nProt: pd.length,
              kTarget: Math.round(kTarget), kMin: g.kcalMin, kMax: g.kcalMax, pTarget: g.proteinMin }
    };
    // nadwyżka jednego celu pokrywa braki innego (jak w starym module); dieta nie liczy się do wyniku
    var ratios = GOALS.map(function (k) {
      var o = w[k];
      return o.target > 0 ? o.done / o.target : 1;
    });
    var avg = sum(ratios) / ratios.length;
    w.score = Math.round(100 * avg);
    w.closed = phase !== 'future' && w.score >= 100; // zaokrąglenie do pełnych % jak w starym module
    w.strict = GOALS.every(function (k) { return w[k].lvl === 'hit'; });
    return w;
  }

  /* ---------- sezon ---------- */
  function firstDataDate(st) {
    var ds = [];
    st.workouts.forEach(function (w) { ds.push(w.date); });
    Object.keys(st.days).forEach(function (d) { var x = st.days[d] || {}; if (x.kcal || x.pages) ds.push(d); });
    st.reading.forEach(function (r) { ds.push(r.date); });
    ds.sort();
    return ds[0] || null;
  }
  function lastDataDate(st) {
    var ds = [];
    st.workouts.forEach(function (w) { ds.push(w.date); });
    Object.keys(st.days).forEach(function (d) { var x = st.days[d]; if (x && (x.kcal || x.pages)) ds.push(d); });
    st.reading.forEach(function (r) { ds.push(r.date); });
    ds.sort();
    return ds.length ? ds[ds.length - 1] : null;
  }
  function freshness(st, today) {
    today = today || todayStr();
    var last = { gym: null, run: null, kcal: null, read: null, body: null };
    st.workouts.forEach(function (w) { if (w.kind === 'gym' || w.kind === 'run') { var k = w.kind; if (!last[k] || w.date > last[k]) last[k] = w.date; } });
    Object.keys(st.days).forEach(function (d) {
      var x = st.days[d] || {};
      if (num(x.kcal) > 0 && (!last.kcal || d > last.kcal)) last.kcal = d;
      if (num(x.pages) > 0 && (!last.read || d > last.read)) last.read = d;
    });
    var rpd = readPagesByDay(st);
    Object.keys(rpd).forEach(function (d) { if (!last.read || d > last.read) last.read = d; });
    bodyAll(st).forEach(function (b) { if (b.weight != null && (!last.body || b.date > last.body)) last.body = b.date; });
    var out = {};
    Object.keys(last).forEach(function (k) { out[k] = { date: last[k], ago: last[k] ? Math.max(0, diffDays(today, last[k])) : null }; });
    return out;
  }

  function roadWeeks(st, today) {
    today = today || todayStr();
    var sMon = st.season.start, n = st.season.weeks, list = [], i;
    var first = firstDataDate(st);
    var warmFrom = first ? mondayOf(first) : null;
    var curMon = mondayOf(today);
    // rozgrzewka: tygodnie przed startem sezonu, od pierwszych danych (lub bieżący, jeśli sezon jeszcze nie ruszył)
    var wStart = warmFrom && warmFrom < sMon ? warmFrom : (curMon < sMon ? curMon : null);
    var cap = addDays(sMon, -56); if (wStart && wStart < cap) wStart = cap;
    if (wStart) for (var m = wStart, k = 0; m < sMon && k < 80; m = addDays(m, 7), k++) list.push({ idx: -diffDays(sMon, m) / 7, mon: m, warm: true });
    for (i = 0; i < n; i++) list.push({ idx: i + 1, mon: addDays(sMon, 7 * i), warm: false });
    return list.map(function (x) { var w = weekData(st, x.mon, today); w.idx = x.idx; w.warm = x.warm; return w; });
  }

  function rate(weeks, key) {
    var c = weeks.filter(function (w) { return w.phase === 'past' && !w.off; });
    if (!c.length) return { hits: 0, n: 0, pct: null };
    var hits = c.filter(function (w) { return key === 'all' ? w.closed : w[key].lvl === 'hit'; }).length;
    return { hits: hits, n: c.length, pct: Math.round(100 * hits / c.length) };
  }

  function summary(st, today) {
    today = today || todayStr();
    var weeks = roadWeeks(st, today);
    var cur = weekData(st, mondayOf(today), today);
    var curRoad = weeks.filter(function (w) { return w.mon === cur.mon; })[0];
    cur.idx = curRoad ? curRoad.idx : null; cur.warm = curRoad ? curRoad.warm : true;
    // tygodnie "po sezonie"/przed sezonem poza rozgrzewką też mogą być bieżące
    var pastAll = weeks.filter(function (w) { return w.phase === 'past' && !w.off; });
    var seasonPast = pastAll.filter(function (w) { return !w.warm; });
    var seasonStarted = today >= st.season.start;
    var daysToStart = Math.max(0, diffDays(st.season.start, today));

    function lastN(n) { return pastAll.slice(-n); }
    var rates = {};
    ALL.concat(['all']).forEach(function (k) {
      rates[k] = { w4: rate(lastN(4), k), w12: rate(lastN(12), k), season: rate(seasonPast, k) };
    });

    // serie zamkniętych tygodni (tygodnie wolne nie przerywają)
    var seq = weeks.filter(function (w) { return (w.phase === 'past' || (w.phase === 'current' && w.closed)) && !w.off; });
    var streak = 0, best = 0, run = 0;
    seq.forEach(function (w) { if (w.closed) { run++; if (run > best) best = run; } else run = 0; });
    for (var i = seq.length - 1; i >= 0 && seq[i].closed; i--) streak++;

    // miesiące
    var months = {};
    weeks.forEach(function (w) {
      if (w.phase === 'future' || w.off) return;
      if (w.phase === 'current' && !w.closed) return;
      var m = monthOfWeek(w.mon);
      var o = months[m] || (months[m] = { ym: m, weeks: 0, closed: 0, gym: 0, run: 0, kcal: 0, read: 0, gymSum: 0, kmSum: 0, pagesSum: 0 });
      o.weeks++; if (w.closed) o.closed++;
      ALL.forEach(function (k) { if (w[k].lvl === 'hit') o[k]++; });
      o.gymSum += w.gym.done; o.kmSum += w.run.done; o.pagesSum += w.read.done;
    });
    var monthList = Object.keys(months).sort().map(function (k) { return months[k]; });

    return {
      today: today, cur: cur, weeks: weeks, rates: rates, streak: streak, bestStreak: best,
      seasonStarted: seasonStarted, daysToStart: daysToStart,
      seasonClosed: seasonPast.filter(function (w) { return w.closed; }).length,
      seasonDone: seasonPast.length,
      curSeasonWeek: cur.warm ? null : cur.idx,
      months: monthList, fresh: freshness(st, today), todo: todoList(st, cur), close: closure(st, cur)
    };
  }


  /* ---------- ile brakuje do zamknięcia tygodnia ---------- */
  // Tydzień jest zamknięty, gdy średnia z 3 celów (siłownia, bieg, czytanie) po zaokrągleniu ≥ 100%; dieta jest tylko informacją.
  // Brak M wyrażamy w „pełnych celach" i przeliczamy na samą jedną aktywność: km, strony lub treningi.
  function closure(st, w) {
    var g = st.goals;
    if (w.phase === 'future' || w.off) return null;
    var ratios = GOALS.map(function (k) { var o = w[k]; return o.target > 0 ? o.done / o.target : 1; });
    var M = Math.max(0, GOALS.length * 0.995 - sum(ratios));
    var closed = M <= 1e-9;
    return {
      closed: closed, missing: M, pct: Math.round(M / GOALS.length * 100),
      km: closed ? 0 : r1(M * g.runKmPerWeek),
      pages: closed ? 0 : Math.ceil(M * g.pagesPerWeek - 1e-9),
      gym: closed ? 0 : Math.ceil(M * g.gymPerWeek - 1e-9),
      perDayPages: closed || w.left <= 0 ? 0 : Math.ceil(M * g.pagesPerWeek / w.left),
      left: w.left
    };
  }

  /* ---------- lista "do zrobienia" ---------- */
  function plural(n, a, b, c) { var m10 = n % 10, m100 = n % 100; if (n === 1) return a; if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return b; return c; }
  function fmt(n, d) { return Number(n).toLocaleString('pl-PL', { maximumFractionDigits: d == null ? 1 : d }); }
  function todoList(st, w) {
    var out = [];
    if (w.phase !== 'current' || w.closed) return out;
    var left = w.left, ds = left + ' ' + plural(left, 'dzień', 'dni', 'dni');
    var g = w.gym;
    if (g.lvl !== 'hit') {
      var need = g.target - g.done;
      out.push({ key: 'gym', lvl: g.lvl, title: 'Siłownia: jeszcze ' + need + ' ' + plural(need, 'trening', 'treningi', 'treningów'),
        sub: g.lvl === 'lost' ? 'nie zmieścisz już w tym tygodniu — zostaje ' + ds : 'zostaje ' + ds + (need >= left ? ' — trenuj codziennie' : (need === left - 1 ? ' — jeden dzień luzu' : '')) });
    }
    var r = w.run;
    if (r.lvl !== 'hit') {
      var rk = Math.max(0, r1(r.target - r.done));
      out.push({ key: 'run', lvl: r.lvl, title: 'Bieg: jeszcze ' + fmt(rk) + ' km',
        sub: 'zostaje ' + ds + (left > 0 ? ' — np. jedno bieganie ' + fmt(rk) + ' km albo ' + (rk > 3 ? '2 × ' + fmt(r1(rk / 2)) : '2 × ' + fmt(r1(rk / 2))) + ' km' : '') });
    }
    var rd = w.read;
    if (rd.lvl !== 'hit') {
      var pg = Math.max(0, Math.round(rd.target - rd.done));
      out.push({ key: 'read', lvl: rd.lvl, title: 'Czytanie: jeszcze ' + pg + ' ' + plural(pg, 'strona', 'strony', 'stron'),
        sub: 'to ' + Math.ceil(pg / Math.max(1, left)) + ' str./dzień przez ' + ds });
    }
    return out;
  }

  /* ---------- dane z poprzedniego roku (stary moduł) ---------- */
  function legacyStats(legacy, lg, today) {
    today = today || todayStr();
    // legacy: {activities:{date:[{type,completed,loggedValue,plannedValue}]}, vacations:{date:true}}
    lg = lg || { gym: 3, run: 5, read: 100 };
    if (!legacy || !legacy.activities) return null;
    var acts = legacy.activities, vac = legacy.vacations || {};
    var byWeek = {}, first = null, last = null;
    Object.keys(acts).forEach(function (d) {
      (acts[d] || []).forEach(function (a) {
        if (!a || !a.completed) return;
        var mon = mondayOf(d);
        var o = byWeek[mon] || (byWeek[mon] = { gym: 0, run: 0, read: 0 });
        if (a.type === 'gym') o.gym += 1;
        else {
          var v = num(a.loggedValue); if (!(v > 0)) v = num(a.plannedValue) || 0;
          if (a.type === 'running') o.run += v; else if (a.type === 'reading') o.read += v;
        }
        if (!first || d < first) first = d;
        if (!last || d > last) last = d;
      });
    });
    if (!first) return null;
    var res = {};
    var lastMon = addDays(mondayOf(today), -7); if (mondayOf(last) > lastMon) lastMon = mondayOf(last);
    for (var m = mondayOf(first); m <= lastMon; m = addDays(m, 7)) {
      var vdays = 0; for (var i = 0; i < 7; i++) if (vac[addDays(m, i)]) vdays++;
      if (vdays >= 4) continue;
      var y = addDays(m, 3).slice(0, 4);
      var o = byWeek[m] || { gym: 0, run: 0, read: 0 };
      var r = res[y] || (res[y] = { year: y, weeks: 0, closed: 0, gym: 0, run: 0, read: 0, gymSum: 0, kmSum: 0, pagesSum: 0 });
      r.weeks++;
      var hg = o.gym >= lg.gym, hr = o.run >= lg.run, hp = o.read >= lg.read;
      if (hg) r.gym++; if (hr) r.run++; if (hp) r.read++;
      if (Math.round(100 * (o.gym / lg.gym + o.run / lg.run + o.read / lg.read) / 3) >= 100) r.closed++;
      r.gymSum += o.gym; r.kmSum += o.run; r.pagesSum += o.read;
    }
    return Object.keys(res).sort().map(function (k) { return res[k]; });
  }

  /* ---------- ciało ---------- */
  function bodySeries(st) { return st.body.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }); }


  /* ---------- ciało: nowe pomiary + archiwum 2026 (rtg ma pierwszeństwo) ---------- */
  function bodyAll(st) {
    var map = {};
    try {
      (JSON.parse(root.localStorage.getItem(BODY_KEY) || '[]') || []).forEach(function (x) {
        if (x && x.date) map[x.date] = { date: x.date, weight: num(x.weight), bf: num(x.bf), lean: null, waist: null, arch: true };
      });
    } catch (e) { }
    st.body.forEach(function (b) { map[b.date] = Object.assign({}, map[b.date] || {}, b, { arch: false }); });
    return Object.keys(map).sort().map(function (k) {
      var b = map[k];
      if (b.lean == null && b.weight != null && b.bf != null) { b.lean = Math.round(b.weight * (1 - b.bf / 100) * 100) / 100; b.leanCalc = true; }
      b.fat = b.weight != null && b.bf != null ? Math.round(b.weight * b.bf) / 100 : null;
      return b;
    });
  }
  function weeklyBody(arr) {
    var m = {};
    arr.forEach(function (b) {
      var mon = mondayOf(b.date), o = m[mon] || (m[mon] = { mon: mon, n: 0, w: [], f: [], l: [] });
      o.n++; if (b.weight != null) o.w.push(b.weight); if (b.bf != null) o.f.push(b.bf); if (b.lean != null) o.l.push(b.lean); if (b.fat != null) (o.k || (o.k = [])).push(b.fat);
    });
    var avg = function (a) { return a.length ? sum(a) / a.length : null; };
    return Object.keys(m).sort().map(function (k) { var o = m[k]; return { mon: o.mon, n: o.n, weight: avg(o.w), bf: avg(o.f), lean: avg(o.l), fat: avg(o.k || []) }; });
  }


  /* ---------- skład ciała: ostatnie 28 dni vs poprzednie 28 (średnie z pomiarów) ---------- */
  function composition(st, today) {
    today = today || todayStr();
    var all = bodyAll(st).filter(function (b) { return b.weight != null && b.fat != null && b.lean != null; });
    function win(from, to) {
      var v = all.filter(function (b) { return b.date >= from && b.date <= to; });
      if (v.length < 3) return null;
      var m = function (k) { return sum(v.map(function (b) { return b[k]; })) / v.length; };
      return { n: v.length, weight: m('weight'), fat: m('fat'), lean: m('lean'), bf: m('bf') };
    }
    var A = win(addDays(today, -27), today), B = win(addDays(today, -55), addDays(today, -28));
    if (!A || !B) return { ok: false, A: A, B: B, reason: !A ? 'mało pomiarów z ostatnich 4 tygodni (potrzeba min. 3 z wagą i BF)' : 'mało pomiarów z poprzednich 4 tygodni' };
    var d = { weight: A.weight - B.weight, fat: A.fat - B.fat, lean: A.lean - B.lean, bf: A.bf - B.bf }, lvl, title, text;
    var TH = 0.3; // poniżej ok. 0,3 kg zmiana mieści się w szumie wagi bioimpedancyjnej
    if (d.lean <= -0.5 && d.weight < 0) { lvl = 'bad'; title = 'Chudniesz także z mięśni'; text = 'Masa beztłuszczowa ' + fmt(d.lean, 1) + ' kg przy spadku wagi ' + fmt(d.weight, 1) + ' kg. Zwolnij deficyt (+150–200 kcal), pilnuj białka i progresji ciężarów.'; }
    else if (d.fat <= -TH && d.lean >= -TH) { lvl = 'good'; title = 'Rekompozycja działa'; text = 'Tłuszcz ' + fmt(d.fat, 1) + ' kg, masa beztłuszczowa ' + (Math.abs(d.lean) < TH ? 'stabilna (' + (d.lean > 0 ? '+' : '') + fmt(d.lean, 1) + ' kg, w granicach szumu pomiaru)' : '+' + fmt(d.lean, 1) + ' kg') + ' — tego układu szukamy.'; }
    else if (Math.abs(d.fat) < TH && d.lean >= TH) { lvl = 'good'; title = 'Masa beztłuszczowa rośnie przy stałym tłuszczu'; text = '+' + fmt(d.lean, 1) + ' kg bez przyrostu tłuszczu.'; }
    else if (d.fat >= TH && d.lean >= TH) { lvl = 'info'; title = 'Przyrost: tłuszcz i masa beztłuszczowa'; text = 'Tłuszcz +' + fmt(d.fat, 1) + ' kg, beztłuszczowa +' + fmt(d.lean, 1) + ' kg — to nadwyżka, nie rekompozycja.'; }
    else if (d.fat >= TH && d.lean < TH) { lvl = 'warn'; title = 'Tłuszcz rośnie'; text = 'Tłuszcz +' + fmt(d.fat, 1) + ' kg przy stałej masie beztłuszczowej — sprawdź kalorie i kroki.'; }
    else { lvl = 'info'; title = 'Bez wyraźnej zmiany składu'; text = 'Zmiany poniżej ok. 0,3 kg mieszczą się w szumie pomiaru.'; }
    return { ok: true, A: A, B: B, d: d, lvl: lvl, title: title, text: text };
  }

  /* ---------- zdrowie: kroki, sen, tętno, HRV, trend wagi -> wnioski ---------- */
  function avgField(st, from, to, f) {
    var v = [];
    for (var d = from; d <= to; d = addDays(d, 1)) { var x = num((st.days[d] || {})[f]); if (x != null && x > 0) v.push(x); }
    return { n: v.length, avg: v.length ? sum(v) / v.length : null };
  }
  function slopePerWeek(pts) { // pts: [{date, v}] -> kg/tydz. (regresja liniowa)
    if (pts.length < 3) return null;
    var t0 = pts[0].date, xs = pts.map(function (p) { return diffDays(p.date, t0); }), ys = pts.map(function (p) { return p.v; });
    var mx = sum(xs) / xs.length, my = sum(ys) / ys.length, nu = 0, de = 0;
    for (var i = 0; i < xs.length; i++) { nu += (xs[i] - mx) * (ys[i] - my); de += (xs[i] - mx) * (xs[i] - mx); }
    return de > 0 ? 7 * nu / de : null;
  }
  function health(st, today) {
    today = today || todayStr();
    var g = st.goals, a7 = addDays(today, -6), b1 = addDays(today, -7), b0 = addDays(today, -34);
    var F = ['steps', 'sleepH', 'rhr', 'hrv', 'kcal', 'protein'], cur = {}, base = {};
    F.forEach(function (f) { cur[f] = avgField(st, a7, today, f); base[f] = avgField(st, b0, b1, f); });
    var out = [], add = function (lvl, title, text) { out.push({ lvl: lvl, title: title, text: text }); };
    // pokrycie danych
    if (cur.steps.n < 5) add('info', 'Mało danych o krokach', 'Tylko ' + cur.steps.n + ' z 7 dni — telefon/zegarek nie zapisuje kroków albo eksport jest stary.');
    if (cur.sleepH.n === 0) add('info', 'Brak danych o śnie', 'Sen mierzy tylko zegarek noszony w nocy. Bez niego nie ocenię regeneracji.');
    // kroki
    if (cur.steps.n >= 3) {
      var s7 = Math.round(cur.steps.avg);
      if (s7 < g.stepsTarget * 0.75) add('warn', 'Mało ruchu: ' + fmt(s7, 0) + ' kroków dziennie', 'Cel ' + fmt(g.stepsTarget, 0) + '. Trening trwa kilkadziesiąt minut, resztę dnia spalanie zależy od chodzenia — dodatkowe 20–30 min spaceru to ok. 150–250 kcal dziennie bez wpływu na regenerację.');
      else if (s7 >= g.stepsTarget) add('good', 'Kroki OK: ' + fmt(s7, 0) + ' dziennie', 'Ponad cel ' + fmt(g.stepsTarget, 0) + '.');
      else add('info', 'Kroki: ' + fmt(s7, 0) + ' dziennie', 'Do celu ' + fmt(g.stepsTarget, 0) + ' brakuje ' + fmt(g.stepsTarget - s7, 0) + '.');
    }
    // sen
    if (cur.sleepH.n >= 3) {
      var h = cur.sleepH.avg;
      if (h < 6.5) add('bad', 'Za mało snu: ' + fmt(h) + ' h', 'Poniżej 6,5 h rośnie apetyt, spada siła i regeneracja, a deficyt kaloryczny częściej zjada mięśnie zamiast tłuszczu. To największa dźwignia w tym planie.');
      else if (h < g.sleepTarget) add('warn', 'Sen krótszy niż cel: ' + fmt(h) + ' h', 'Cel ' + fmt(g.sleepTarget) + ' h. Stałe godziny zasypiania pomagają bardziej niż jedna długa noc w weekend.');
      else add('good', 'Sen OK: ' + fmt(h) + ' h', 'Średnia z ' + cur.sleepH.n + ' nocy.');
    }
    // przemęczenie / infekcja
    if (cur.rhr.n >= 3 && base.rhr.n >= 10) {
      var dr = cur.rhr.avg - base.rhr.avg, dh = (cur.hrv.n >= 3 && base.hrv.n >= 10) ? (cur.hrv.avg / base.hrv.avg - 1) * 100 : null;
      if (dr >= 4 && dh != null && dh <= -15) add('bad', 'Sygnał przemęczenia lub infekcji', 'Tętno spoczynkowe +' + fmt(dr, 0) + ' bpm, HRV ' + fmt(dh, 0) + '% względem ostatnich 4 tygodni. Lżejszy tydzień, sen, nawodnienie; jeśli utrzymuje się ponad 2 tygodnie albo są objawy — warto do lekarza.');
      else if (dr >= 4 || (dh != null && dh <= -20)) add('warn', 'Regeneracja pogorszona', (dr >= 4 ? 'Tętno spoczynkowe +' + fmt(dr, 0) + ' bpm. ' : '') + (dh != null && dh <= -20 ? 'HRV ' + fmt(dh, 0) + '%. ' : '') + 'Obserwuj kolejne dni; unikaj podwójnych dni ciężkiego treningu.');
      else add('good', 'Tętno i HRV w normie', 'Tętno spoczynkowe ' + fmt(cur.rhr.avg, 0) + ' bpm' + (cur.hrv.n >= 3 ? ', HRV ' + fmt(cur.hrv.avg, 0) + ' ms' : '') + ' — bez odchylenia od ostatnich 4 tygodni.');
    }
    // odżywianie
    if (cur.kcal.n < 5) { if (cur.kcal.n > 0 || base.kcal.n > 0) add('info', 'Liczenie kalorii: ' + cur.kcal.n + ' z 7 dni', 'Wnioski o diecie mają sens od ok. 5 z 7 dni zapisanych.'); }
    else {
      var kc = cur.kcal.avg;
      add(kc > g.kcalMax ? 'warn' : (kc < g.kcalMin ? 'warn' : 'good'), 'Średnio ' + fmt(kc, 0) + ' kcal', 'Widełki ' + g.kcalMin + '–' + g.kcalMax + '.' + (cur.protein.n >= 3 ? ' Białko średnio ' + fmt(cur.protein.avg, 0) + ' g (min ' + g.proteinMin + ').' : ''));
    }
    // trend wagi
    var all = bodyAll(st), pts = all.filter(function (b) { return b.weight != null && b.date >= addDays(today, -28) && b.date <= today; }).map(function (b) { return { date: b.date, v: b.weight }; });
    var lastB = all.length ? all[all.length - 1] : null, trend = null;
    if (pts.length >= 3) {
      trend = slopePerWeek(pts);
      if (trend < -0.6) add('warn', 'Waga spada szybko: ' + fmt(trend, 2) + ' kg/tydz.', 'Przy rekompozycji celuj w −0,2…−0,5. Dołóż ok. 150 kcal i pilnuj białka, żeby nie tracić mięśni.');
      else if (trend < -0.1) add('good', 'Tempo spadku wagi dobre: ' + fmt(trend, 2) + ' kg/tydz.', 'Mieści się w zakresie bezpiecznym dla mięśni.');
      else if (trend <= 0.15) add('info', 'Waga stoi (' + fmt(trend, 2) + ' kg/tydz.)', 'W rekompozycji to może być dobrze, jeśli talia/BF spadają. Jeśli nie — obetnij ok. 150–200 kcal albo dołóż kroków.');
      else add('warn', 'Waga rośnie: +' + fmt(trend, 2) + ' kg/tydz.', 'Sprawdź kalorie i weekendy; przy deficycie to nie powinno się dziać.');
    } else if (!lastB || diffDays(today, lastB.date) > 21) {
      add('warn', 'Za mało pomiarów wagi', lastB ? 'Ostatni: ' + lastB.date + '. Ważenie 2–3 razy w tygodniu rano po toalecie wystarczy do trendu.' : 'Brak pomiarów.');
    }
    var cp = composition(st, today);
    if (cp.ok) out.push({ lvl: cp.lvl, title: 'Skład ciała: ' + cp.title, text: cp.text });
    return { cur: cur, base: base, insights: out, trend: trend, comp: cp };
  }

  /* ---------- scalanie paczki od Claude ---------- */
  function merge(st, patch) {
    patch = patch && patch.rtg ? patch.rtg : patch;
    var rep = { workouts: 0, days: 0, body: 0, replaced: 0 };
    if (!patch || typeof patch !== 'object') return rep;
    var have = {};
    st.workouts.forEach(function (w) { have[w.id] = w; });
    (patch.workouts || []).forEach(function (w) {
      if (!w || !w.date) return;
      var n = Object.assign({}, w);
      if (n.kind !== 'gym' && n.kind !== 'run') n.kind = 'other';
      if (!n.id) n.id = wid(n);
      if (!have[n.id] && n.src && n.src !== 'ręcznie') {
        // wzbogacenie: zastąp jeden ręczny wpis z tego dnia i rodzaju danymi z zegarka
        var mi = st.workouts.findIndex(function (x) { return x.date === n.date && x.kind === n.kind && (!x.src || x.src === 'ręcznie'); });
        if (mi >= 0) { delete have[st.workouts[mi].id]; st.workouts.splice(mi, 1); rep.replaced = (rep.replaced || 0) + 1; }
      }
      if (have[n.id]) { Object.assign(have[n.id], n); }
      else { st.workouts.push(n); have[n.id] = n; }
      rep.workouts++;
    });
    Object.keys(patch.days || {}).forEach(function (d) {
      var v = patch.days[d]; if (!v) return;
      st.days[d] = Object.assign({}, st.days[d] || {}, v); rep.days++;
    });
    (patch.body || []).forEach(function (b) {
      if (!b || !b.date) return;
      var i = st.body.findIndex(function (x) { return x.date === b.date; });
      if (i >= 0) st.body[i] = Object.assign(st.body[i], b); else st.body.push(Object.assign({}, b));
      rep.body++;
    });
    (patch.books || []).forEach(function (b) {
      if (!b || !b.id || !b.title) return;
      var i = st.books.findIndex(function (x) { return x.id === b.id; });
      if (i >= 0) Object.assign(st.books[i], b); else st.books.push(Object.assign({ status: 'reading' }, b));
      rep.books = (rep.books || 0) + 1;
    });
    (patch.reading || []).forEach(function (r) {
      if (!r || !r.date || !r.bookId || num(r.page) == null) return;
      var i = st.reading.findIndex(function (x) { return x.bookId === r.bookId && x.date === r.date; });
      if (i >= 0) st.reading[i].page = num(r.page); else st.reading.push({ date: r.date, bookId: r.bookId, page: num(r.page) });
      rep.reading = (rep.reading || 0) + 1;
    });
    if (patch.goals) Object.assign(st.goals, patch.goals);
    if (patch.offWeeks) Object.assign(st.offWeeks, patch.offWeeks);
    if (patch.season) { Object.assign(st.season, patch.season); st.season.start = mondayOf(st.season.start); }
    return rep;
  }

  var API = {
    KEY: KEY, LEGACY_KEY: LEGACY_KEY, BODY_KEY: BODY_KEY, GOALS: GOALS,
    defaults: defaults, normalize: normalize, load: load, save: save, merge: merge,
    library: library, readingStats: readingStats, setPage: setPage, pageOn: pageOn, bookById: bookById, bookChecks: bookChecks, closure: closure,
    today: todayStr, addDays: addDays, diffDays: diffDays, mondayOf: mondayOf, monthOfWeek: monthOfWeek,
    weekData: weekData, roadWeeks: roadWeeks, summary: summary, freshness: freshness,
    lastDataDate: lastDataDate, legacyStats: legacyStats, bodySeries: bodySeries, bodyAll: bodyAll, weeklyBody: weeklyBody, health: health, composition: composition, avgField: avgField,
    fmt: fmt, plural: plural, num: num
  };
  root.RTG = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
