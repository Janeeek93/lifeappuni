/* ============================================================
   KARTY PIŁKARSKIE — kolekcja, breaki, odsprzedaż
   Dane lokalne: lifeos_cards_v1 (localStorage)

   Model danych trzyma jedną zasadę: wycena karty NIE jest polem
   karty, tylko wpisem w historii wycen. Dzięki temu wartość
   kolekcji da się odtworzyć na dowolny dzień wstecz, a wykresy
   liczą się z tego samego źródła co tabele.
   ============================================================ */

const CARDS_KEY = 'lifeos_cards_v1';

const DEFAULT_SETTINGS = {
  fx: { EUR: 4.30, USD: 3.95, GBP: 5.05 },
  fxUpdated: null,
  alloc: 'value',          // podział kosztu boxa: value | equal | none
  bulkOffset: 'yes',       // czy bulk pomniejsza bazę kosztową pulli
  valDays: 30,             // po ilu dniach wycena jest nieaktualna
  agingDays: 180,          // martwy stock
  listingDays: 60,         // stare ogłoszenie
  sealedDays: 90,          // sealed czekający na decyzję
  targetMargin: 30,        // docelowy ROI na czysto (%)
  ryczalt: 3,              // stawka ryczałtu od sprzedaży towarów (%) — liczona od przychodu bez VAT
  leadTime: 14,            // dni od zamówienia do dostawy — do alertu „pora domówić”
  slowDays: 45,            // po ilu dniach sealed to „leżak”
  cardChannel: 'Vinted',   // domyślny kanał sprzedaży kart
  recStock: 'market',      // pasek odzysku: towar po wycenie (market) czy po cenie zakupu (cost)
  concAlert: 25,
  budgetSync: 'off',       // księgowanie w module Budżet (domyślnie karty żyją tylko tutaj)
  budgetIncome: 'on',      // sprzedaże jako przychody
  budgetCategoryId: '',    // kategoria wydatków zmiennych
  budgetSyncedAt: null,
  /* VAT — czynny podatnik od `from`. Wyłączone = moduł liczy jak dotąd (brutto). */
  vat: {
    enabled: 'off',
    from: '2026-11-01',
    rate: 23,
    period: 'M',           // M — JPK_V7M, Q — JPK_V7K
    defaultDoc: 'fv',      // dokument zakupu podstawiany w nowych boxach i kartach
    carryIn: 0,            // nadwyżka VAT naliczonego z okresu sprzed modułu
    extra: [],             // pozycje JPK spoza kart (np. usługi w tej samej JDG): { id, date, label, side: out|in, base, vat }
    opening: null,         // zatwierdzona korekta remanentowa { lockedAt, total, count }
    paid: {},              // zapłacone okresy: { '2026-10': '2026-11-20' }
    plan: {}               // planowane ceny brutto sealed wg nazwy produktu
  },
  channels: [
    { name: 'Vinted', fee: 0 },
    { name: 'eBay', fee: 11 },
    { name: 'Cardmarket', fee: 5 },
    { name: 'Allegro', fee: 9 },
    { name: 'Empik', fee: 0 },
    { name: 'OLX', fee: 0 },
    { name: 'Facebook / grupy', fee: 0 },
    { name: 'Whatnot', fee: 8 },
    { name: 'Giełda / konwent', fee: 0 },
    { name: 'Prywatnie', fee: 0 }
  ]
};

const SUGGEST = {
  brands: ['Topps', 'Panini', 'Futera', 'Leaf', 'Merlin', 'Upper Deck'],
  products: [
    'Topps Chrome UCL', 'Topps Finest UCL', 'Topps Merlin Chrome', 'Topps Stadium Club',
    'Topps Museum Collection', 'Topps Inception', 'Panini Prizm World Cup', 'Panini Prizm Premier League',
    'Panini Select', 'Panini Mosaic', 'Panini Donruss', 'Panini Obsidian', 'Panini Immaculate',
    'Panini Flawless', 'Panini Revolution', 'Topps Match Attax'
  ],
  parallels: [
    'Base', 'Refractor', 'X-Fractor', 'Prizm Silver', 'Mojo', 'Speckle', 'Aqua', 'Sepia',
    'Green', 'Purple', 'Blue /150', 'Orange /25', 'Gold /50', 'Red /5', 'Black /1', 'SuperFractor 1/1'
  ],
  seasons: ['2021/22', '2022/23', '2023/24', '2024/25', '2025/26', '2026/27'],
  valSources: ['eBay sold 30d', 'eBay sold 90d', 'Cardmarket trend', '130point', 'Vinted', 'Market Movers', 'Własna ocena'],
  buyChannels: ['Vinted', 'eBay', 'Cardmarket', 'Allegro', 'OLX', 'Facebook / grupy', 'Whatnot', 'Giełda / konwent', 'Kartenhaus DE', 'MagicMadhouse UK', 'Sklep PL']
};

/** Nazwa kanału własnej strony w ustawieniach i w state.listings. */
const SITE_CH = 'refractor.cards';

/** Przewoźnicy z Apaczki: cena brutto za paczkę (VAT z faktury odliczamy jak przy wysyłce kanału). */
const DEFAULT_CARRIERS = [
  { id: 'inpost', name: 'InPost Paczkomat', price: 15.23 },
  { id: 'orlen', name: 'Orlen Paczka', price: 11.82 }
];

const EMPTY_STATE = {
  version: 1,
  settings: null,
  cards: [],
  boxes: [],
  valuations: [],
  gradings: [],
  expenses: [],
  watchlist: [],
  shops: [],               // baza sklepów: { id, name, cc, url, cur, st: b2b|fv|import|none|unknown, ct?: 'wait' (napisane, czekam), ctVia?: mail|form, ctDate?, note, alias[] }
  dwDone: {},              // dni sprzedaży wprowadzone do ING jako dowód wewnętrzny: { '2026-11-12': true }
  listings: {},            // gdzie towar jest wystawiony: { 'Nazwa produktu' | 'card:<id>': { Vinted: 'on' | 'skip' } }
  deals: [],               // zapisane oferty zakupu: { id, url, name, price, cur, ship, vat: net|fv|none, shopId, sell, note, added }
  site: {}                 // własna strona (refractor.cards): { slugs: { 'Nazwa produktu': 'slug-na-stronie' }, synced: { 'Nazwa produktu': cena ostatnio wysłana na stronę } }; cena docelowa siedzi w listings[nazwa]['refractor.cards']
};

let state = null;
let settings = null;
let charts = {};
let activeTab = 'overview';
let eqRange = '365';
let colFilters = { q: '', status: 'active', player: '', product: '', type: '', origin: '' };
let colSort = { key: 'value', dir: 'desc' };
let saleFilters = { channel: '', period: 'all', kind: '' };
let editing = { card: null, box: null, expense: null, watch: null, grading: null, sellTarget: null, listTarget: null, returnTarget: null };

/* ============================================================
   Narzędzia
   ============================================================ */
function el(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function uid(p) { return p + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
function today() { return new Date().toISOString().slice(0, 10); }

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v === null || v === undefined || v === '') return 0;
  const raw = String(v).replace(/[\s ]/g, '');
  const normalized = (raw.includes(',') && raw.includes('.'))
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw.replace(',', '.');
  const n = Number(normalized.replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}
function numOrNull(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = num(v);
  return Number.isFinite(n) ? n : null;
}

function fmtPLN(v, sign = false) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  v = Number(v);
  const s = Math.abs(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '−' : (sign && v > 0 ? '+' : '')) + s + ' zł';
}
function fmtPLN0(v, sign = false) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  v = Number(v);
  const s = Math.round(Math.abs(v)).toLocaleString('pl-PL');
  return (v < 0 ? '−' : (sign && v > 0 ? '+' : '')) + s + ' zł';
}
function fmtPct(v, sign = true, dp = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  v = Number(v);
  return (sign && v > 0 ? '+' : (v < 0 ? '−' : '')) + Math.abs(v).toFixed(dp) + '%';
}
function fmtNum(v, dp = 0) {
  if (!Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString('pl-PL', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
function posClass(v) { return v > 0 ? 'pos' : v < 0 ? 'neg' : ''; }

function plural(n, one, few, many) {
  n = Math.abs(Math.round(n));
  const t = n % 10, h = n % 100;
  if (n === 1) return one;
  if (t >= 2 && t <= 4 && (h < 12 || h > 14)) return few;
  return many;
}
function nCards(n) { return `${n} ${plural(n, 'karta', 'karty', 'kart')}`; }
function nDays(n) { return `${n} ${plural(n, 'dzień', 'dni', 'dni')}`; }
function nBoxes(n) { return `${n} ${plural(n, 'box', 'boxy', 'boxów')}`; }

function daysBetween(a, b) {
  if (!a || !b) return null;
  const d1 = new Date(a + 'T00:00:00'), d2 = new Date(b + 'T00:00:00');
  if (isNaN(d1) || isNaN(d2)) return null;
  return Math.round((d2 - d1) / 86400000);
}
function daysSince(d) { return d ? daysBetween(d, today()) : null; }
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
const MONTHS_PL = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
function monthLabel(ym) {
  const [y, m] = ym.split('-');
  return `${MONTHS_PL[Number(m) - 1]} ${y.slice(2)}`;
}
function fmtDate(d) {
  if (!d) return '—';
  const [y, m, day] = d.split('-');
  return `${day}.${m}.${y.slice(2)}`;
}
function groupBy(arr, fn) {
  const map = new Map();
  for (const x of arr) {
    const k = fn(x);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  return map;
}
function sum(arr, fn) { return arr.reduce((a, x) => a + (fn ? fn(x) : x), 0); }

function toast(msg, kind = '') {
  const wrap = el('toasts');
  if (!wrap) return;
  const t = document.createElement('div');
  t.className = 'tc-toast ' + kind;
  t.textContent = msg;
  wrap.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

/* ============================================================
   Stan
   ============================================================ */
function loadState() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(CARDS_KEY) || 'null'); } catch { raw = null; }
  state = Object.assign(structuredClone(EMPTY_STATE), raw || {});
  for (const k of ['cards', 'boxes', 'valuations', 'gradings', 'expenses', 'watchlist']) {
    if (!Array.isArray(state[k])) state[k] = [];
  }
  settings = Object.assign(structuredClone(DEFAULT_SETTINGS), state.settings || {});
  settings.fx = Object.assign({ ...DEFAULT_SETTINGS.fx }, settings.fx || {});
  settings.vat = Object.assign(structuredClone(DEFAULT_SETTINGS.vat), settings.vat || {});
  if (!Array.isArray(settings.channels) || !settings.channels.length) settings.channels = structuredClone(DEFAULT_SETTINGS.channels);
  if (!settings.channels.some(channel => channel.name === 'Empik')) settings.channels.push({ name: 'Empik', fee: 0 });
  /* Własna strona: płatność przez Stripe (karta EOG 1,5% + 1 zł), faktury za prowizję bez VAT PL. Wysyłkę ponoszę sam (darmowa dla kupującego). */
  if (!settings.channels.some(channel => channel.name === SITE_CH)) settings.channels.push({ name: SITE_CH, fee: 1.5, fixed: 1, ship: 15.23, feeVat: false, shipVat: true });
  if (!Array.isArray(settings.carriers) || !settings.carriers.length) settings.carriers = structuredClone(DEFAULT_CARRIERS);
  /* Kanały, na których wysyłam przez Apaczkę: przy sprzedaży wybieram przewoźnika (InPost / Orlen). */
  for (const channel of settings.channels) if (channel.carrier == null) channel.carrier = ['Empik', SITE_CH].includes(channel.name);
  /* Jednorazowo: wysyłka z Apaczki zamiast starego szacunku (Empik 16,49 zł, strona 12 zł). */
  if (!settings.carrierV1) {
    const emp = settings.channels.find(c => c.name === 'Empik'), site = settings.channels.find(c => c.name === SITE_CH);
    if (emp && Math.abs(num(emp.ship) - 16.49) < 0.005) emp.ship = settings.carriers[0].price;
    if (site) { if (Math.abs(num(site.ship) - 12) < 0.005) site.ship = settings.carriers[0].price; site.shipVat = true; }
    settings.carrierV1 = true;
  }
  /* Kanały: prowizja %, opłata stała, wysyłka po stronie sprzedawcy i czy platforma
     wystawia fakturę z VAT na firmę (wtedy VAT od prowizji / wysyłki się odlicza). */
  const INVOICING = ['Allegro', 'Empik', 'eBay', 'Cardmarket', 'Whatnot'];
  for (const ch of settings.channels) {
    if (ch.fixed == null) ch.fixed = 0;
    if (ch.ship == null) ch.ship = 0;
    if (ch.feeVat == null) ch.feeVat = INVOICING.includes(ch.name);
    if (ch.shipVat == null) ch.shipVat = INVOICING.includes(ch.name);
  }
  if (!Array.isArray(state.shops)) state.shops = [];
  if (!state.dwDone || typeof state.dwDone !== 'object') state.dwDone = {};
  if (!state.listings || typeof state.listings !== 'object' || Array.isArray(state.listings)) state.listings = {};
  if (!Array.isArray(state.deals)) state.deals = [];
  if (!state.site || typeof state.site !== 'object' || Array.isArray(state.site)) state.site = {};
  if (!state.site.slugs || typeof state.site.slugs !== 'object') state.site.slugs = {};
  if (!state.site.synced || typeof state.site.synced !== 'object') state.site.synced = {};
  state.settings = settings;

  /* Samonaprawa: box otwarty, ale któryś pull bez zapisanej bazy kosztowej
     (dane sprzed wprowadzenia allocCost albo ręcznie podpięta karta). */
  for (const box of state.boxes) {
    if (box.status !== 'opened') continue;
    const pulls = state.cards.filter(c => c.boxId === box.id);
    if (pulls.length && pulls.some(c => !Number.isFinite(c.allocCost))) reallocateBox(box.id);
  }
}
function saveState() {
  state.settings = settings;
  try {
    localStorage.setItem(CARDS_KEY, JSON.stringify(state));
  } catch (e) {
    toast('Nie udało się zapisać — pamięć przeglądarki pełna', 'err');
    return;
  }
  /* Budżet i wspólne KPI dostają odbicie po każdym udanym zapisie. */
  try {
    const snapshot = compute();
    publishCardsSummary(snapshot);
    syncBudget(true);
  } catch (e) {
    console.warn('Synchronizacja z budżetem nie powiodła się:', e);
  }
}

/** Zapis samej preferencji widoku — bez przeliczania i ruszania budżetu. */
function savePrefs() {
  state.settings = settings;
  try {
    localStorage.setItem(CARDS_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Nie udało się zapisać preferencji widoku:', e);
  }
}

/* ============================================================
   Warstwa wyliczeń
   ============================================================ */
function fxFor(currency, explicit) {
  if (!currency || currency === 'PLN') return 1;
  const e = numOrNull(explicit);
  if (e && e > 0) return e;
  return num(settings.fx[currency]) || 1;
}

/** Koszt boxa doprowadzonego do drzwi, w złotówkach. */
function boxLanded(box) {
  const fx = fxFor(box.currency, box.fx);
  return (num(box.price) + num(box.shipping) + num(box.fees)) * fx + num(box.customs);
}

/** Koszt własny karty (dotyczy zakupów single — pull z boxa ma koszt z alokacji). */
function cardOwnCost(card) {
  const fx = fxFor(card.currency, card.fx);
  return (num(card.price) + num(card.shipping) + num(card.fees)) * fx + num(card.customs);
}

/** Pełny koszt wysyłki do gradingu: opłaty za karty + wysyłka + dodatki. */
function gradingTotal(g) {
  if (!g) return 0;
  return num(g.feePerCard) * ((g.cardIds || []).length) + num(g.shipping) + num(g.extra);
}

/** Wpływ netto ze sprzedaży w złotówkach. */
function saleNet(sale) {
  if (!sale) return 0;
  const fx = fxFor(sale.currency, sale.fx);
  const gross = num(sale.price) * fx;
  const fee = (num(sale.price) * num(sale.feePct) / 100 + num(sale.feeAbs)) * fx;
  /* Częściowy zwrot pieniędzy (rabat po reklamacji) — towar zostaje u kupującego. */
  return gross - fee + num(sale.shippingIn) - num(sale.shippingOut) - num(sale.refund) * fx;
}
function saleFees(sale) {
  if (!sale) return 0;
  const fx = fxFor(sale.currency, sale.fx);
  return (num(sale.price) * num(sale.feePct) / 100 + num(sale.feeAbs)) * fx + num(sale.shippingOut) - num(sale.shippingIn);
}
/** VAT z faktur platformy za prowizję i wysyłkę — odliczany, gdy kanał wystawia fakturę na firmę. */
function saleCostVat(sale) {
  if (!saleInVat(sale)) return { fee: 0, ship: 0 };
  const ch = (settings.channels || []).find(c => c.name === sale.channel) || {};
  return {
    fee: ch.feeVat ? vatInGross(saleCommission(sale)) : 0,
    ship: ch.shipVat ? vatInGross(Math.max(0, num(sale.shippingOut))) : 0
  };
}
function saleGross(sale) {
  if (!sale) return 0;
  return num(sale.price) * fxFor(sale.currency, sale.fx);
}
/** Koszty transakcji rozbite na dwie części: prowizja platformy i wysyłka netto
    (wysłana minus to, co kupujący dopłacił). Razem dają dokładnie saleFees. */
function saleCommission(sale) {
  if (!sale) return 0;
  return (num(sale.price) * num(sale.feePct) / 100 + num(sale.feeAbs)) * fxFor(sale.currency, sale.fx);
}
function saleShipping(sale) {
  if (!sale) return 0;
  return num(sale.shippingOut) - num(sale.shippingIn);
}

/**
 * Rozliczenie zwrotu. Zwrot nie kasuje sprzedaży: pierwotna transakcja zostaje
 * w swoim dniu (zamknięte miesiące się nie ruszają), a w dniu zwrotu pojawia się
 * korekta. Pozycja wraca na stan z tą samą bazą kosztową, więc wynik obu zdarzeń
 * razem to czysta gotówka, którą zwrot kosztował:
 *   cash = netto ze sprzedaży − oddane kupującemu + prowizja, która wróciła − wysyłka zwrotna
 */
function returnCalc(r) {
  const sale = r.sale || {};
  const commission = saleCommission(sale);
  const feeBack = r.feeBack ? commission : 0;
  const refund = num(r.refund);
  const shipping = num(r.shipping);
  const net = saleNet(sale);
  return {
    gross: saleGross(sale), commission, feeBack, refund, shipping, net,
    outflow: refund - feeBack + shipping,          // co wyszło z kieszeni w dniu zwrotu
    cash: net - refund + feeBack - shipping        // bilans sprzedaży i zwrotu razem
  };
}

/* ============================================================
   VAT
   ------------------------------------------------------------
   Od daty rejestracji (settings.vat.from) moduł liczy jak czynny
   podatnik VAT. Trzy zasady trzymają rachunek w ryzach:

   1. Koszt towaru to koszt NETTO tam, gdzie VAT da się odliczyć
      (faktura krajowa, import). Odliczony VAT nie jest kosztem —
      wraca przez rozliczenie z urzędem.
   2. Przychód ze sprzedaży to brutto minus VAT należny: 23% od całości
      albo VAT-marża (23/123 od różnicy między ceną sprzedaży a zakupu)
      dla towaru kupionego bez VAT od osób prywatnych.
   3. Towar kupiony PRZED rejestracją, który 1. dnia VAT-owania wciąż
      leżał na stanie, daje prawo do jednorazowej korekty VAT naliczonego
      (art. 91 ust. 7d ustawy o VAT) w deklaracji za pierwszy okres.
      Sprzedane wcześniej nie dają nic — ich wynik się nie rusza.

   Wszystko spina się w tożsamości:
     wynik łączny = majątek netto + wpływy − wydatki − saldo VAT
   gdzie saldo VAT = należny − naliczony (dodatnie = winien urzędowi).
   ============================================================ */

/* Dokument zakupu decyduje o dwóch rzeczach: czy VAT z zakupu da się
   odliczyć i czy przy odsprzedaży wolno zastosować VAT-marżę. */
const VAT_DOCS = {
  fv:      { label: 'Faktura VAT na Twoje dane (PL)',   short: 'FV',    deduct: true,  margin: false, hint: 'VAT z faktury odliczasz — także z faktury bez NIP, ale na dane firmy (uzupełnij NIP notą korygującą)' },
  oss:     { label: 'Faktura z UE z polskim VAT 23% (OSS)', short: 'OSS', deduct: true, margin: false, hint: 'sklep z UE naliczył polski VAT — odliczasz w korekcie za towar sprzed rejestracji; po rejestracji kupuj jako WNT' },
  wnt:     { label: 'WNT — faktura z UE bez VAT',        short: 'WNT',   deduct: false, margin: false, hint: 'VAT-UE: naliczasz i odliczasz 23% — neutralnie' },
  import:  { label: 'Import spoza UE (VAT z odprawy)',  short: 'IMP',   deduct: true,  margin: false, hint: 'odliczasz VAT zapłacony przy odprawie' },
  foreign: { label: 'Paragon / VAT zagraniczny',        short: 'BRAK',  deduct: false, margin: false, hint: 'brak odliczenia, sprzedaż z 23% od całości' },
  private: { label: 'Od osoby prywatnej',               short: 'PRYW',  deduct: false, margin: true,  hint: 'brak VAT na zakupie, sprzedaż w VAT-marży' },
  margin:  { label: 'Faktura VAT-marża',                short: 'MARŻA', deduct: false, margin: true,  hint: 'brak odliczenia, sprzedaż w VAT-marży' },
  unknown: { label: 'Nie określono',                    short: '?',     deduct: false, margin: false, hint: 'traktowane jak zakup bez odliczenia' }
};
const VAT_SCHEMES = {
  std: '23% od całej kwoty',
  margin: 'VAT-marża (od zarobku)',
  zero: '0% / zwolnione'
};

function vatDocOptions(withUnknown) {
  return Object.entries(VAT_DOCS).filter(([k]) => withUnknown || k !== 'unknown').map(([value, d]) => ({ value, label: d.label }));
}
/** Podpowiedź pod polem dokumentu: co ten wybór znaczy dla odliczenia i sprzedaży. */
function vatDocHint(doc, date) {
  const d = VAT_DOCS[doc] || VAT_DOCS.unknown;
  if (!vatOn()) return d.hint;
  if (doc === 'oss' && date && date >= vatFrom()) return 'po rejestracji VAT z faktury OSS zwykle nie podlega odliczeniu — podaj sklepowi numer VAT-UE i wybierz WNT';
  if (date && date < vatFrom() && d.deduct) return `${d.hint} — zakup sprzed ${fmtDate(vatFrom())}, więc przez korektę za towar na stanie`;
  return d.hint;
}

function vatOn() { return settings.vat && settings.vat.enabled === 'on' && !!settings.vat.from; }
function vatFrom() { return settings.vat.from; }
function vatRate() { return Math.max(0, num(settings.vat.rate) || 23); }
/** VAT zawarty w kwocie brutto. */
function vatInGross(gross) { const r = vatRate(); return gross * r / (100 + r); }
/** Stawka „w stu” — ile z brutto zostaje po VAT należnym przy 23% od całości. */
function netShare() { return 100 / (100 + vatRate()); }

/** Dokument zakupu z danych albo domyślny: zakup w obcej walucie to zwykle paragon z VAT zagranicznym. */
function vatDocOf(p) {
  if (!p) return 'unknown';
  if (p.vatDoc && VAT_DOCS[p.vatDoc]) return p.vatDoc;
  if (p.acq && p.acq !== 'single' && p.acq !== 'box') return 'private';   // wymiana, prezent
  /* Zakup bez wskazanego dokumentu zostaje „nieokreślony” niezależnie od waluty —
     sklepy z UE zwykle naliczają polski VAT (OSS), więc waluta nic nie przesądza. */
  return 'unknown';
}

/** Wartość towaru z zakupu (bez cła) w złotówkach — podstawa do VAT z faktury. */
function purchaseGoodsPLN(p) {
  const fx = fxFor(p.currency, p.fx);
  return (num(p.price) + num(p.shipping) + num(p.fees)) * fx;
}

/**
 * VAT z dokumentu zakupu dla jednej pozycji (box albo karta single).
 *   deductible — kwota do odliczenia (faktura, import)
 *   wnt        — VAT od WNT: naliczony i należny jednocześnie, saldo zero
 * `vatIn` na rekordzie nadpisuje wyliczenie (kwota z faktury co do grosza).
 */
function purchaseVat(p) {
  const doc = vatDocOf(p);
  const manual = numOrNull(p.vatIn);
  if (doc === 'fv') return { doc, deductible: manual !== null ? manual : vatInGross(purchaseGoodsPLN(p)), wnt: 0 };
  /* OSS: przed rejestracją (podmiot zwolniony poniżej progu WNT 50 tys. zł) to prawidłowa
     sprzedaż wysyłkowa z polskim VAT — moduł bierze ją do korekty. Po rejestracji VAT-owiec
     powinien kupować jako WNT, a VAT z faktury OSS co do zasady nie podlega odliczeniu. */
  if (doc === 'oss') {
    const pre = vatOn() && p.date && p.date < vatFrom();
    return { doc, deductible: pre ? (manual !== null ? manual : vatInGross(purchaseGoodsPLN(p))) : 0, wnt: 0 };
  }
  if (doc === 'import') return { doc, deductible: manual !== null ? manual : 0, wnt: 0 };
  if (doc === 'wnt') return { doc, deductible: 0, wnt: manual !== null ? manual : purchaseGoodsPLN(p) * vatRate() / 100 };
  return { doc, deductible: 0, wnt: 0 };
}

/** Klucz okresu rozliczeniowego: 2026-11 albo 2026-Q4. */
function vatPeriodOf(date) {
  if (!date) return null;
  if (settings.vat.period === 'Q') return `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}`;
  return date.slice(0, 7);
}
function vatPeriodLastMonth(key) {
  if (key.includes('-Q')) { const q = Number(key.slice(-1)); return `${key.slice(0, 4)}-${String(q * 3).padStart(2, '0')}`; }
  return key;
}
function vatPeriodNext(key) {
  if (key.includes('-Q')) {
    const y = Number(key.slice(0, 4)), q = Number(key.slice(-1));
    return q === 4 ? `${y + 1}-Q1` : `${y}-Q${q + 1}`;
  }
  return addMonths(key, 1);
}
function vatPeriodLabel(key) {
  if (key.includes('-Q')) return `${key.slice(-2)} ${key.slice(0, 4)}`;
  const [y, m] = key.split('-');
  return `${MONTHS_PL[Number(m) - 1]} ${y}`;
}
/** Termin zapłaty: 25. dzień miesiąca po okresie. */
function vatPeriodDue(key) { return `${addMonths(vatPeriodLastMonth(key), 1)}-25`; }
function vatPeriodEnd(key) { return monthEnd(vatPeriodLastMonth(key)); }

/** Schemat VAT dla sprzedaży: ręczny wybór albo wynikający z dokumentu zakupu. */
function saleSchemeFor(sale, doc) {
  if (sale && sale.vatScheme && VAT_SCHEMES[sale.vatScheme]) return sale.vatScheme;
  return VAT_DOCS[doc] && VAT_DOCS[doc].margin ? 'margin' : 'std';
}
/** Kwota, od której liczy się VAT należny: cena + dopłata kupującego do wysyłki − zwrot. */
function saleTaxable(sale) {
  if (!sale) return 0;
  const fx = fxFor(sale.currency, sale.fx);
  return Math.max(0, saleGross(sale) + num(sale.shippingIn) - num(sale.refund) * fx);
}
/** VAT należny od brutto w danym schemacie. `cost` to cena nabycia — potrzebna tylko marży. */
function outputVat(scheme, gross, cost) {
  if (scheme === 'zero') return 0;
  if (scheme === 'margin') return vatInGross(Math.max(0, gross - Math.max(0, cost || 0)));
  return vatInGross(gross);
}
/** Czy sprzedaż z tą datą wchodzi do VAT. */
function saleInVat(sale) { return vatOn() && !!sale && !!sale.date && sale.date >= vatFrom(); }

/**
 * Rozkłada VAT naliczony na pozycje. Zwraca:
 *   card / box — Map id → { ded, date, kind } — VAT, o który spada koszt pozycji
 *   unalloc    — Map boxId → VAT od kosztu otwartego boxa nieprzypisanego do kart
 *   expense    — Map id → VAT z kosztów ogólnych
 *   events     — wiersze rejestru po stronie zakupów (in / corr / wnt)
 *
 * kind = 'in'   — zakup po rejestracji, odliczany w miesiącu zakupu
 * kind = 'corr' — towar sprzed rejestracji, wciąż na stanie 1. dnia — korekta remanentowa
 */
function vatAttribution() {
  const res = { card: new Map(), box: new Map(), unalloc: new Map(), expense: new Map(), events: [], opening: [] };
  if (!vatOn()) return res;
  const from = vatFrom();
  const corrLive = today() >= from;
  const soldBefore = sale => !!(sale && sale.date && sale.date < from);
  const pullsBy = groupBy(state.cards.filter(c => c.acq === 'box' && c.boxId), c => c.boxId);

  const push = (kind, date, ref, label, deductible, portionGross) => {
    if (deductible <= 0.0049) return;
    res.events.push({ kind, date, ref, label, vat: deductible, base: Math.max(0, portionGross - deductible) });
  };

  for (const box of state.boxes) {
    const pv = purchaseVat(box);
    const landed = boxLanded(box);
    const pre = !!box.date && box.date < from;
    if (pv.wnt > 0 && !pre) {
      res.events.push({ kind: 'wnt', date: box.date, ref: { type: 'box', id: box.id }, label: box.name, vat: pv.wnt, base: purchaseGoodsPLN(box) });
    }
    if (pv.deductible <= 0 || landed <= 0) continue;
    if (pre && (!corrLive || box.vatSkip)) continue;
    const kind = pre ? 'corr' : 'in';
    const date = pre ? from : box.date;
    const ratio = Math.min(1, pv.deductible / landed);
    const ref = { type: 'box', id: box.id };

    if (box.status === 'opened') {
      const pulls = pullsBy.get(box.id) || [];
      let total = 0, totalGross = 0, allocSum = 0;
      for (const p of pulls) {
        const alloc = Number.isFinite(p.allocCost) ? p.allocCost : 0;
        allocSum += alloc;
        if (pre && soldBefore(p.sale)) continue;
        const d = alloc * ratio;
        if (d > 0) { res.card.set(p.id, { ded: d, date, kind }); total += d; totalGross += alloc; }
      }
      /* Nieprzypisany koszt to w praktyce bulk. Przy korekcie liczy się tylko
         ta część, która 1. dnia wciąż leżała (wartość bulku), po rejestracji — całość. */
      const unalloc = Math.max(0, landed - allocSum);
      const unallocEligible = pre ? Math.min(unalloc, num(box.bulkValue)) : unalloc;
      if (unallocEligible > 0) { res.unalloc.set(box.id, unallocEligible * ratio); total += unallocEligible * ratio; totalGross += unallocEligible; }
      push(kind, date, ref, `${box.name}${pre ? ' — karty i bulk na stanie' : ''}`, total, totalGross);
      if (pre && total > 0) res.opening.push({ ref, ded: total, gross: totalGross });
    } else {
      if (pre && soldBefore(box.sale)) continue;
      res.box.set(box.id, { ded: pv.deductible, date, kind });
      push(kind, date, ref, box.name, pv.deductible, landed);
      if (pre) res.opening.push({ ref, ded: pv.deductible, gross: landed });
    }
  }

  for (const card of state.cards) {
    if (card.acq === 'box') continue;
    const pv = purchaseVat(card);
    const own = cardOwnCost(card);
    const pre = !!card.date && card.date < from;
    if (pv.wnt > 0 && !pre) {
      res.events.push({ kind: 'wnt', date: card.date, ref: { type: 'card', id: card.id }, label: cardTitle(card), vat: pv.wnt, base: purchaseGoodsPLN(card) });
    }
    if (pv.deductible <= 0 || own <= 0) continue;
    if (pre && (!corrLive || card.vatSkip || soldBefore(card.sale))) continue;
    const kind = pre ? 'corr' : 'in';
    const date = pre ? from : card.date;
    res.card.set(card.id, { ded: pv.deductible, date, kind });
    push(kind, date, { type: 'card', id: card.id }, cardTitle(card), pv.deductible, own);
    if (pre) res.opening.push({ ref: { type: 'card', id: card.id }, ded: pv.deductible, gross: own });
  }

  for (const e of state.expenses) {
    const v = num(e.vatIn);
    if (v <= 0 || !e.date || e.date < from) continue;
    res.expense.set(e.id, v);
    push('in', e.date, { type: 'expense', id: e.id }, e.note || EXPENSE_LABEL[e.category] || 'Koszt ogólny', v, num(e.amount));
  }
  return res;
}

/**
 * Rejestr VAT okres po okresie z przeniesieniem nadwyżki.
 * Każdy okres: należny (sprzedaż 23%, marża, WNT) − naliczony (zakupy, WNT, korekta).
 * Wynik dodatni po odjęciu nadwyżki z poprzedniego okresu = do zapłaty do 25.
 */
function buildVatLedger(attr, sales) {
  if (!vatOn()) return { periods: [], byKey: new Map(), outTotal: 0, inTotal: 0, balance: 0, carry: 0, current: null };
  const fromKey = vatPeriodOf(vatFrom());
  const nowKey = vatPeriodOf(today());
  const rows = [];
  for (const s of sales) {
    if (!s.vatIn) continue;
    /* VAT z faktur platformy za prowizję i wysyłkę — naliczony, w okresie sprzedaży. */
    if (s.feeVatIn) rows.push({ side: 'in', kind: 'fees', date: s.date, ref: { type: s.kind, id: s.id }, label: `Prowizja ${s.channel} — ${s.name}`, vat: s.feeVatIn, base: s.commission - s.feeVatIn, channel: s.channel });
    if (s.shipVatIn) rows.push({ side: 'in', kind: 'ship', date: s.date, ref: { type: s.kind, id: s.id }, label: `Wysyłka ${s.channel} — ${s.name}`, vat: s.shipVatIn, base: num(s.sale.shippingOut) - s.shipVatIn, channel: s.channel });
    rows.push({ side: 'out', kind: s.scheme, date: s.date, ref: { type: s.kind, id: s.id }, label: s.name, gross: s.taxable, vat: s.vat, base: s.taxable - s.vat, channel: s.channel, invoiced: !!(s.ref.sale && s.ref.sale.invoiced), cost: s.vatCost });
  }
  for (const e of attr.events) rows.push({ side: e.kind === 'wnt' ? 'wnt' : 'in', ...e });
  /* Pozycje spoza kart — ta sama JDG składa jeden JPK, więc do zapłaty liczy się razem.
     Nie wchodzą do wyniku modułu: saldo VAT kart (balance) liczy tylko sprzedaże i zakupy kart. */
  for (const x of (settings.vat.extra || [])) {
    if (!x || !x.date || x.date < vatFrom()) continue;
    rows.push({ side: x.side === 'in' ? 'in' : 'out', kind: 'other', date: x.date, ref: { type: 'extra', id: x.id }, label: x.label || 'Pozycja spoza kart', base: num(x.base), vat: num(x.vat), gross: num(x.base) + num(x.vat), cost: 0, extra: true });
  }

  const keys = new Set([fromKey]);
  rows.forEach(r => keys.add(vatPeriodOf(r.date)));
  let last = [...keys].sort().pop();
  if (nowKey > last) last = nowKey;
  const order = [];
  for (let k = fromKey; k <= last; k = vatPeriodNext(k)) order.push(k);

  let carry = num(settings.vat.carryIn);
  const periods = order.map(key => {
    const list = rows.filter(r => vatPeriodOf(r.date) === key);
    const pick = fn => list.filter(fn);
    const std = pick(r => r.side === 'out' && r.kind === 'std');
    const mar = pick(r => r.side === 'out' && r.kind === 'margin');
    const zero = pick(r => r.side === 'out' && r.kind === 'zero');
    const wnt = pick(r => r.side === 'wnt');
    const buys = pick(r => r.side === 'in' && r.kind === 'in');
    const corr = pick(r => r.side === 'in' && r.kind === 'corr');
    const p = {
      key, rows: list,
      stdBase: sum(std, r => r.base), stdVat: sum(std, r => r.vat), stdCount: std.length,
      marginGross: sum(mar, r => r.gross), marginBase: sum(mar, r => Math.max(0, r.gross - r.cost)), marginVat: sum(mar, r => r.vat), marginCount: mar.length,
      zeroBase: sum(zero, r => r.gross), zeroCount: zero.length,
      wntBase: sum(wnt, r => r.base), wntVat: sum(wnt, r => r.vat),
      buyBase: sum(buys, r => r.base), buyVat: sum(buys, r => r.vat), buyCount: buys.length,
      corrVat: sum(corr, r => r.vat), corrCount: corr.length,
      feeVat: sum(pick(r => r.side === 'in' && r.kind === 'fees'), r => r.vat),
      shipVat: sum(pick(r => r.side === 'in' && r.kind === 'ship'), r => r.vat),
      otherOut: sum(pick(r => r.kind === 'other' && r.side === 'out'), r => r.vat),
      otherIn: sum(pick(r => r.kind === 'other' && r.side === 'in'), r => r.vat)
    };
    p.outVat = p.stdVat + p.marginVat + p.wntVat + p.otherOut;
    p.inVat = p.buyVat + p.corrVat + p.wntVat + p.otherIn + p.feeVat + p.shipVat;
    p.carryIn = carry;
    p.due = p.outVat - p.inVat - carry;
    p.payable = Math.max(0, p.due);
    p.carryOut = Math.max(0, -p.due);
    p.dueDate = vatPeriodDue(key);
    p.closed = today() > vatPeriodEnd(key);
    p.current = key === nowKey;
    p.paidOn = (settings.vat.paid || {})[key] || null;
    carry = p.carryOut;
    return p;
  });
  const outTotal = sum(periods, p => p.stdVat + p.marginVat);
  const inTotal = sum(periods, p => p.buyVat + p.corrVat + p.feeVat + p.shipVat);
  return {
    periods, byKey: new Map(periods.map(p => [p.key, p])), outTotal, inTotal,
    balance: outTotal - inTotal,
    carry, current: periods.find(p => p.current) || periods[periods.length - 1] || null
  };
}

/** Historia wycen karty, posortowana rosnąco po dacie. */
function valuationIndex() {
  const map = new Map();
  for (const v of state.valuations) {
    if (!map.has(v.cardId)) map.set(v.cardId, []);
    map.get(v.cardId).push(v);
  }
  for (const arr of map.values()) arr.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return map;
}

/** Koszt gradingu przypadający na kartę (suma ze wszystkich wysyłek). */
function gradingCostIndex() {
  const map = new Map();
  for (const g of state.gradings) {
    const ids = g.cardIds || [];
    if (!ids.length) continue;
    const total = gradingTotal(g);
    const per = total / ids.length;
    for (const id of ids) map.set(id, (map.get(id) || 0) + per);
  }
  return map;
}

/**
 * Rozdziela koszt boxa na wyciągnięte z niego karty.
 * Metoda „value" waży kosztem udział karty w wartości breaka — droga
 * karta bierze na siebie większą część ceny boxa, więc ROI pojedynczej
 * karty nie jest sztucznie zawyżone tanim podziałem po równo.
 *
 * Wynik ZAPISUJEMY na kartach (allocCost), bo baza kosztowa jest wielkością
 * historyczną: raz ustalona nie może się ruszać. Gdyby liczyć ją w locie,
 * każda nowa wycena innej karty z tego samego boxa zmieniałaby wstecznie
 * zysk zrealizowany na karcie sprzedanej pół roku temu.
 */
function allocateFor(box, pulls) {
  const map = new Map();
  if (!pulls.length) return map;
  let base = boxLanded(box);
  if (settings.bulkOffset === 'yes') base = Math.max(0, base - num(box.bulkValue));
  if (settings.alloc === 'none') { pulls.forEach(c => map.set(c.id, 0)); return map; }
  if (settings.alloc === 'equal') { pulls.forEach(c => map.set(c.id, base / pulls.length)); return map; }

  const latestValue = card => {
    if (card.sale) return saleNet(card.sale);
    const arr = state.valuations.filter(v => v.cardId === card.id).sort((a, b) => (a.date < b.date ? -1 : 1));
    return arr.length ? num(arr[arr.length - 1].value) : 0;
  };
  const weights = pulls.map(c => Math.max(0, latestValue(c)));
  const total = sum(weights);
  if (total <= 0) { pulls.forEach(c => map.set(c.id, base / pulls.length)); return map; }
  pulls.forEach((c, i) => map.set(c.id, base * weights[i] / total));
  return map;
}

/** Ustala na nowo bazę kosztową pulli — wołane tylko wtedy, gdy realnie się zmienia. */
function reallocateBox(boxId) {
  const box = state.boxes.find(b => b.id === boxId);
  if (!box) return;
  const pulls = state.cards.filter(c => c.boxId === boxId);
  if (box.status !== 'opened') { pulls.forEach(c => { delete c.allocCost; }); return; }
  const map = allocateFor(box, pulls);
  pulls.forEach(c => { c.allocCost = map.has(c.id) ? map.get(c.id) : 0; });
}

function reallocateAll() {
  state.boxes.forEach(b => { if (b.status === 'opened') reallocateBox(b.id); });
}

function allocationIndex() {
  const alloc = new Map();
  for (const box of state.boxes) {
    if (box.status !== 'opened') continue;
    for (const c of state.cards) {
      if (c.boxId === box.id) alloc.set(c.id, Number.isFinite(c.allocCost) ? c.allocCost : 0);
    }
  }
  return alloc;
}

/** Zwraca pełny, policzony model — jedno źródło prawdy dla wszystkich widoków. */
function compute() {
  const vIdx = valuationIndex();
  const gIdx = gradingCostIndex();
  const t = today();

  const rawValue = card => {
    const arr = vIdx.get(card.id);
    if (arr && arr.length) {
      for (let i = arr.length - 1; i >= 0; i--) if (arr[i].date <= t) return num(arr[i].value);
      return num(arr[arr.length - 1].value);
    }
    return null;
  };
  const alloc = allocationIndex();
  const allocatedTotal = [...alloc.values()].reduce((a, v) => a + v, 0);
  const attr = vatAttribution();
  const vatLive = vatOn();
  const boxById = new Map(state.boxes.map(b => [b.id, b]));

  /* Cena nabycia bez gradingu — do VAT-marży liczy się tylko to, co zapłacone za sam towar. */
  const purchaseCostOf = card => (card.acq === 'box' ? (alloc.get(card.id) || 0) : cardOwnCost(card));
  const basisOf = card => purchaseCostOf(card) + (gIdx.get(card.id) || 0);
  const docOfCard = card => vatDocOf(card.acq === 'box' ? boxById.get(card.boxId) : card);

  const cards = state.cards.map(card => {
    const basisGross = basisOf(card);
    const vatDed = attr.card.has(card.id) ? attr.card.get(card.id).ded : 0;
    const basis = basisGross - vatDed;
    const vatCost = purchaseCostOf(card);
    const doc = docOfCard(card);
    const mvRaw = rawValue(card);
    const mv = mvRaw === null ? basis : mvRaw;
    const hist = (vIdx.get(card.id) || []).filter(v => v.date <= t);
    const lastVal = hist.length ? hist[hist.length - 1] : null;
    const prevVal = hist.length > 1 ? hist[hist.length - 2] : null;
    const sold = !!card.sale;
    const net = sold ? saleNet(card.sale) : 0;
    /* VAT od sprzedaży: faktyczny dla sprzedanych po rejestracji, oczekiwany dla
       trzymanych — wycena rynkowa to cena brutto, a do kieszeni wpada netto. */
    const scheme = saleSchemeFor(sold ? card.sale : null, doc);
    const vatOut = sold ? (saleInVat(card.sale) ? outputVat(scheme, saleTaxable(card.sale), vatCost) : 0) : 0;
    const vatExpected = !sold && vatLive ? outputVat(scheme, mv, vatCost) : 0;
    const mvNet = mv - vatExpected;
    const cv = sold ? saleCostVat(card.sale) : { fee: 0, ship: 0 };
    const pnl = sold ? net - vatOut + cv.fee + cv.ship - basis : mvNet - basis;
    const daysHeld = sold ? daysBetween(card.date, card.sale.date) : daysSince(card.date);
    return {
      ...card,
      basis,
      basisGross,
      vatDed,
      vatDoc: doc,
      vatScheme: scheme,
      vatCost,
      vatOut,
      vatExpected,
      feeVatIn: cv.fee,
      shipVatIn: cv.ship,
      costVat: cv.fee + cv.ship,
      marketValueNet: mvNet,
      marketValue: mv,
      hasValuation: mvRaw !== null,
      lastValuationDate: lastVal ? lastVal.date : null,
      valuationAge: lastVal ? daysSince(lastVal.date) : (card.date ? daysSince(card.date) : null),
      prevValue: prevVal ? num(prevVal.value) : null,
      moveAbs: (lastVal && prevVal) ? num(lastVal.value) - num(prevVal.value) : null,
      movePct: (lastVal && prevVal && num(prevVal.value) > 0) ? (num(lastVal.value) - num(prevVal.value)) / num(prevVal.value) * 100 : null,
      gradingCost: gIdx.get(card.id) || 0,
      sold,
      net,
      pnl,
      roi: basis > 0 ? pnl / basis * 100 : null,
      daysHeld,
      stale: !sold && (lastVal ? daysSince(lastVal.date) > settings.valDays : true),
      valuations: vIdx.get(card.id) || []
    };
  });

  const byId = new Map(cards.map(c => [c.id, c]));
  const held = cards.filter(c => !c.sold);
  const soldCards = cards.filter(c => c.sold);

  const boxes = state.boxes.map(box => {
    const landedGross = boxLanded(box);
    const pulls = cards.filter(c => c.boxId === box.id);
    const doc = vatDocOf(box);
    /* VAT odliczony od boxa: sealed i flip — z rekordu boxa, otwarty — suma z pulli i bulku. */
    const vatDed = box.status === 'opened'
      ? sum(pulls, c => c.vatDed) + (attr.unalloc.get(box.id) || 0)
      : (attr.box.has(box.id) ? attr.box.get(box.id).ded : 0);
    const landed = landedGross - vatDed;
    const pullsReturn = sum(pulls, c => (c.sold ? c.net - c.vatOut : c.marketValueNet));
    const bulk = num(box.bulkValue);
    const ret = pullsReturn + bulk;
    const flipNet = box.sale ? saleNet(box.sale) : 0;
    const isFlip = box.status === 'sold';
    const scheme = saleSchemeFor(box.sale, doc);
    const vatOut = isFlip && saleInVat(box.sale) ? outputVat(scheme, saleTaxable(box.sale), landedGross) : 0;
    const cvb = isFlip ? saleCostVat(box.sale) : { fee: 0, ship: 0 };
    const pnl = isFlip ? flipNet - vatOut + cvb.fee + cvb.ship - landed : (box.status === 'opened' ? ret - landed : 0);
    return {
      ...box,
      landed,
      landedGross,
      vatDed,
      vatDoc: doc,
      vatScheme: scheme,
      vatOut,
      feeVatIn: cvb.fee,
      shipVatIn: cvb.ship,
      costVat: cvb.fee + cvb.ship,
      pulls,
      pullsReturn,
      bulk,
      ret,
      flipNet,
      pnl,
      roi: landed > 0 ? pnl / landed * 100 : null,
      multiple: landed > 0 ? ret / landed : null,
      daysHeld: box.status === 'sold' ? daysBetween(box.date, box.sale.date)
        : box.status === 'opened' ? daysBetween(box.date, box.openedDate || t)
          : daysSince(box.date)
    };
  });

  const sealed = boxes.filter(b => b.status === 'sealed');
  const opened = boxes.filter(b => b.status === 'opened');
  const flipped = boxes.filter(b => b.status === 'sold');

  /* --- Pieniądze --- */
  const goodsSpend = sum(boxes, b => b.landedGross) + sum(cards.filter(c => c.acq !== 'box'), c => cardOwnCost(c));
  const gradingSpend = sum(state.gradings, g => gradingTotal(g));
  const overhead = sum(state.expenses, e => num(e.amount));
  const cashOut = goodsSpend + gradingSpend + overhead;
  /* Zwroty: każda zwrócona sprzedaż daje parę zdarzeń — pierwotną sprzedaż
     i korektę w dniu zwrotu. W gotówce i wyniku liczy się ich bilans. */
  const returns = [
    ...cards.flatMap(c => (c.returns || []).map(r => ({ kind: 'card', item: c, name: cardTitle(c), r, ...returnCalc(r) }))),
    ...boxes.flatMap(b => (b.returns || []).map(r => ({ kind: 'box', item: b, name: b.name, r, ...returnCalc(r) })))
  ].sort((a, b) => (a.r.date < b.r.date ? 1 : -1));
  const returnsCash = sum(returns, x => x.cash);
  const cashIn = sum(soldCards, c => c.net) + sum(flipped, b => b.flipNet) + returnsCash;
  const netCash = cashIn - cashOut;

  const heldValue = sum(held, c => c.marketValue);
  const heldValueNet = sum(held, c => c.marketValueNet);
  const heldBasis = sum(held, c => c.basis);
  const sealedValue = sum(sealed, b => b.landed);
  const bulkValue = sum(opened, b => b.bulk);
  const assets = heldValueNet + sealedValue + bulkValue;

  /* Saldo VAT: należny ze sprzedaży minus naliczony przypisany do towaru i kosztów.
     Dodatnie — tyle z wpływów należy się urzędowi; ujemne — urząd jest winien Tobie. */
  const vatOutReturns = sum(returns, x => {
    const sale = x.r.sale;
    if (!saleInVat(sale)) return 0;
    const v = outputVat(saleSchemeFor(sale, x.item.vatDoc), saleTaxable(sale), x.kind === 'box' ? x.item.landedGross : x.item.vatCost);
    return saleInVat({ date: x.r.date }) ? 0 : v;   // zwrot po rejestracji koryguje VAT do zera
  });
  const vatOutTotal = sum(soldCards, c => c.vatOut) + sum(flipped, b => b.vatOut) + vatOutReturns;
  const vatExpenseDed = sum([...attr.expense.values()]);
  const vatUnallocDed = sum([...attr.unalloc.values()]);
  const vatCostDed = sum(soldCards, c => c.costVat) + sum(flipped, b => b.costVat);
  const vatDedTotal = sum(cards, c => c.vatDed) + sum(boxes.filter(b => b.status !== 'opened'), b => b.vatDed) + vatUnallocDed + vatExpenseDed + vatCostDed;
  const vatBalance = vatOutTotal - vatDedTotal;
  const overheadNet = overhead - vatExpenseDed;

  const realized = sum(soldCards, c => c.pnl) + sum(flipped, b => b.pnl) + returnsCash - vatOutReturns;
  const unrealized = heldValueNet - heldBasis;
  const totalResult = assets + cashIn - cashOut - vatBalance;

  /* Koszt otwartych boxów, który nie trafił na żadną kartę. Bierze się stąd,
     że przy odliczaniu bulku baza pulli jest o niego mniejsza (wtedy bulk
     siedzi już w P&L kart) albo że box otwarto bez wpisania czegokolwiek.
     Rozbicie wyniku spina się dokładnie:
       wynik = zrealizowany + niezrealizowany + bulk − nieprzypisane − koszty ogólne */
  const openedLanded = sum(opened, b => b.landedGross);
  const unallocated = openedLanded - allocatedTotal - vatUnallocDed;
  const emptyBreaks = opened.filter(b => !b.pulls.length);
  const emptyBreakCost = sum(emptyBreaks, b => b.landed);
  const residual = totalResult - (realized + unrealized + bulkValue - unallocated - overheadNet);

  /* --- Sprzedaż --- */
  const sales = [
    ...soldCards.map(c => ({
      kind: 'card', id: c.id, ref: c, sale: c.sale, qty: 1, date: c.sale.date, name: cardTitle(c),
      channel: c.sale.channel || '—', gross: saleGross(c.sale), fees: saleFees(c.sale),
      commission: saleCommission(c.sale), shipping: saleShipping(c.sale),
      net: c.net, basis: c.basis, pnl: c.pnl,
      vat: c.vatOut, vatIn: saleInVat(c.sale), scheme: c.vatScheme, taxable: saleTaxable(c.sale), vatCost: c.vatCost,
      feeVatIn: c.feeVatIn, shipVatIn: c.shipVatIn,
      roi: c.basis > 0 ? c.pnl / c.basis * 100 : null,
      margin: saleGross(c.sale) > 0 ? c.pnl / saleGross(c.sale) * 100 : null,
      days: c.daysHeld
    })),
    ...flipped.map(b => ({
      kind: 'box', id: b.id, ref: b, sale: b.sale, qty: 1, date: b.sale.date, name: b.name,
      channel: b.sale.channel || '—', gross: saleGross(b.sale), fees: saleFees(b.sale),
      commission: saleCommission(b.sale), shipping: saleShipping(b.sale),
      net: b.flipNet, basis: b.landed, pnl: b.pnl,
      vat: b.vatOut, vatIn: saleInVat(b.sale), scheme: b.vatScheme, taxable: saleTaxable(b.sale), vatCost: b.landedGross,
      feeVatIn: b.feeVatIn, shipVatIn: b.shipVatIn,
      roi: b.landed > 0 ? b.pnl / b.landed * 100 : null,
      margin: saleGross(b.sale) > 0 ? b.pnl / saleGross(b.sale) * 100 : null,
      days: b.daysHeld
    })),
    /* Zwrócona sprzedaż (w swoim dniu) i korekta zwrotu (w dniu zwrotu). */
    ...returns.flatMap(x => {
      const basis = num(x.r.basis);
      const sale = x.r.sale;
      const base = { kind: x.kind, id: x.item.id, ref: x.item, sale, retId: x.r.id, ret: x.r, channel: sale.channel || '—' };
      /* VAT zwróconej sprzedaży: należny w dniu sprzedaży, korekta in minus w dniu zwrotu —
         netto zero, ale każdy okres JPK dostaje swoją część. */
      const vIn = saleInVat(sale);
      const vScheme = saleSchemeFor(sale, x.item.vatDoc);
      const vCost = x.kind === 'box' ? x.item.landedGross : x.item.vatCost;
      const v = vIn ? outputVat(vScheme, saleTaxable(sale), vCost) : 0;
      const vRet = saleInVat({ date: x.r.date }) ? v : 0;
      const vatFields = { scheme: vScheme, taxable: saleTaxable(sale), vatCost: vCost };
      const pnl = x.net - v - basis;
      const rpnl = -x.refund + basis + x.feeBack - x.shipping + vRet;
      return [
        {
          ...base, returned: true, qty: 1, date: sale.date, name: x.name,
          gross: x.gross, fees: x.commission + saleShipping(sale), commission: x.commission, shipping: saleShipping(sale),
          net: x.net, basis, pnl, vat: v, vatIn: vIn, ...vatFields,
          roi: basis > 0 ? pnl / basis * 100 : null,
          margin: x.gross > 0 ? pnl / x.gross * 100 : null,
          days: daysBetween(x.item.date, sale.date)
        },
        {
          ...base, isReturn: true, qty: -1, date: x.r.date, name: x.name,
          gross: -x.refund, fees: -x.feeBack + x.shipping, commission: -x.feeBack, shipping: x.shipping,
          net: -x.outflow, basis: -basis, pnl: rpnl, vat: -vRet, vatIn: vRet !== 0, ...vatFields, roi: null, margin: null, days: null
        }
      ];
    })
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.isReturn ? -1 : 1)));
  /* Transakcje doprowadzone do końca — do liczników, win rate i czasu sprzedaży. */
  const deals = sales.filter(s => !s.returned && !s.isReturn);

  const listed = held.filter(c => c.status === 'listed');
  const inGrading = held.filter(c => c.status === 'grading');

  const wins = deals.filter(s => s.pnl > 0).length;
  const avgDaysToSell = deals.length ? sum(deals.filter(s => s.days != null), s => s.days) / Math.max(1, deals.filter(s => s.days != null).length) : null;

  /* --- Breaki --- */
  const breakStats = {
    count: opened.length,
    cost: sum(opened, b => b.landed),
    ret: sum(opened, b => b.ret),
    pnl: sum(opened, b => b.pnl),
    hits: opened.filter(b => b.pnl > 0).length
  };
  breakStats.roi = breakStats.cost > 0 ? breakStats.pnl / breakStats.cost * 100 : null;
  breakStats.hitRate = opened.length ? breakStats.hits / opened.length * 100 : null;
  breakStats.avgReturn = opened.length ? breakStats.ret / opened.length : null;
  breakStats.avgCost = opened.length ? breakStats.cost / opened.length : null;

  const flipStats = {
    count: flipped.length,
    pnl: sum(flipped, b => b.pnl),
    cost: sum(flipped, b => b.landed)
  };
  flipStats.roi = flipStats.cost > 0 ? flipStats.pnl / flipStats.cost * 100 : null;

  /* --- Grading --- */
  const gradings = state.gradings.map(g => {
    const ids = g.cardIds || [];
    const total = gradingTotal(g);
    const items = ids.map(id => byId.get(id)).filter(Boolean);
    const before = sum(items, c => num((g.before || {})[c.id]));
    const after = sum(items, c => (c.sold ? c.net : c.marketValue));
    return {
      ...g, total, items, before, after,
      uplift: g.status === 'returned' ? after - before : null,
      pnl: g.status === 'returned' ? after - before - total : null,
      days: g.status === 'returned' ? daysBetween(g.date, g.returnedDate || t) : daysSince(g.date)
    };
  });
  const gradedReturned = gradings.filter(g => g.status === 'returned');
  const gradeValues = [];
  for (const g of gradedReturned) for (const c of g.items) if (c.grade && c.grade.value) gradeValues.push(num(c.grade.value));

  const vatLedger = buildVatLedger(attr, sales);

  return {
    cards, byId, held, soldCards, boxes, sealed, opened, flipped, sales, listed, inGrading,
    goodsSpend, gradingSpend, overhead, overheadNet, cashOut, cashIn, netCash,
    heldValue, heldValueNet, heldBasis, sealedValue, bulkValue, assets,
    vatOn: vatLive, vatAttr: attr, vatLedger, vatOutTotal, vatDedTotal, vatBalance, vatExpenseDed, vatUnallocDed,
    realized, unrealized, totalResult, residual, unallocated, emptyBreaks, emptyBreakCost,
    roiTotal: cashOut > 0 ? totalResult / cashOut * 100 : null,
    roiRealized: sum(sales, s => s.basis) > 0 ? sum(sales, s => s.pnl) / sum(sales, s => s.basis) * 100 : null,
    unrealizedPct: heldBasis > 0 ? unrealized / heldBasis * 100 : null,
    deals, returns, returnsCash,
    wins, winRate: deals.length ? wins / deals.length * 100 : null,
    avgDaysToSell,
    grossSales: sum(sales, s => s.gross),
    feesTotal: sum(sales, s => s.fees),
    marginPct: sum(sales, s => s.gross) > 0 ? sum(sales, s => s.pnl) / sum(sales, s => s.gross) * 100 : null,
    breakStats, flipStats, gradings, gradedReturned,
    gradingPnl: sum(gradedReturned, g => g.pnl || 0),
    gradingUplift: sum(gradedReturned, g => g.uplift || 0),
    avgGrade: gradeValues.length ? sum(gradeValues) / gradeValues.length : null,
    gemRate: gradeValues.length ? gradeValues.filter(v => v >= 10).length / gradeValues.length * 100 : null,
    valuationIdx: vIdx
  };
}

function cardTitle(c) {
  const bits = [c.player || 'Karta bez nazwy'];
  if (c.parallel && c.parallel.toLowerCase() !== 'base') bits.push(c.parallel);
  if (c.run) bits.push('/' + c.run);
  return bits.join(' · ');
}
function cardSubtitle(c) {
  const bits = [];
  if (c.product) bits.push(c.product);
  if (c.season) bits.push(c.season);
  if (c.number) bits.push('#' + c.number);
  if (c.team) bits.push(c.team);
  return bits.join(' · ');
}
function cardTags(c) {
  const tags = [];
  if (c.rookie) tags.push('<span class="cd-tag rc">RC</span>');
  if (c.auto) tags.push('<span class="cd-tag auto">AUTO</span>');
  if (c.patch) tags.push('<span class="cd-tag patch">PATCH</span>');
  if (num(c.run) === 1) tags.push('<span class="cd-tag one">1/1</span>');
  else if (c.run) tags.push(`<span class="cd-tag num">/${esc(c.run)}</span>`);
  if (c.acq === 'box') tags.push('<span class="cd-tag gold">PULL</span>');
  return tags.length ? `<span class="cd-tags">${tags.join('')}</span>` : '';
}
function gradeBadge(c) {
  if (!c.grade || !c.grade.company) return '<span class="cd-grade raw">RAW</span>';
  const cls = String(c.grade.company).toLowerCase();
  return `<span class="cd-grade ${cls}">${esc(c.grade.company)} ${esc(c.grade.value || '?')}</span>`;
}
const STATUS_LABEL = { held: 'Trzymam', listed: 'Wystawiona', grading: 'W gradingu', sold: 'Sprzedana' };
function statusTag(c) {
  const s = c.sold ? 'sold' : (c.status || 'held');
  return `<span class="cd-status ${s}">${STATUS_LABEL[s] || s}</span>`;
}
function emptyBox(icon, title, text) {
  return `<div class="tc-empty"><span class="material-symbols-outlined">${icon}</span><h4>${esc(title)}</h4><p>${esc(text)}</p></div>`;
}

/* ============================================================
   Render — orkiestracja
   ============================================================ */
let M = null;

function renderAll() {
  M = compute();
  refreshDatalists();
  renderTabCounts();
  renderOverview();
  renderCollection();
  renderBoxes();
  renderSales();
  renderGrading();
  renderCosts();
  renderAnalytics();
  renderWatchlist();
  renderVat();
  renderFxBadge();
  document.body.classList.toggle('vat-off', !vatOn());
}

function renderTabCounts() {
  el('cnt-collection').textContent = M.held.length;
  el('cnt-boxes').textContent = M.sealed.length;
  el('cnt-sales').textContent = M.deals.length;
  el('cnt-grading').textContent = M.gradings.filter(g => g.status !== 'returned').length;
  el('cnt-watch').textContent = state.watchlist.length;
}

function renderFxBadge() {
  const b = el('fx-badge');
  if (!b) return;
  const f = settings.fx;
  b.textContent = `EUR ${num(f.EUR).toFixed(2)} · USD ${num(f.USD).toFixed(2)} · GBP ${num(f.GBP).toFixed(2)}`;
  b.title = settings.fxUpdated ? `Kursy z ${settings.fxUpdated}` : 'Kursy wpisane ręcznie — pobierz z NBP w ustawieniach';
}

function setKpi(id, value, note, cls) {
  const v = el(id);
  if (v) { v.textContent = value; v.className = 'v mono ' + (cls || ''); }
  const n = el(id + '-n');
  if (n) n.textContent = note == null ? '' : note;
}

/* ============================================================
   PRZEGLĄD
   ============================================================ */
function renderOverview() {
  el('hero-value').textContent = fmtPLN0(M.heldValue);

  const unrealEl = el('hero-unreal');
  unrealEl.textContent = `${fmtPLN0(M.unrealized, true)} niezreal.`;
  unrealEl.className = 'cd-hero-chip ' + posClass(M.unrealized);

  const series = portfolioSeries();
  const last = series[series.length - 1];
  const prev = series.length > 1 ? series[series.length - 2] : null;
  const mom = prev && prev.market > 0 ? (last.market - prev.market) / prev.market * 100 : null;
  const momEl = el('hero-mom');
  momEl.textContent = mom === null ? 'brak historii m/m' : `${fmtPct(mom)} m/m`;
  momEl.className = 'cd-hero-chip ' + (mom === null ? '' : posClass(mom));

  const staleCount = M.held.filter(c => c.stale).length;
  el('hero-note').innerHTML = M.held.length
    ? `${nCards(M.held.length)} na stanie${M.sealed.length ? `, ${nBoxes(M.sealed.length)} sealed` : ''}. ` +
      (staleCount ? `${staleCount} ${plural(staleCount, 'wycena wymaga', 'wyceny wymagają', 'wycen wymaga')} odświeżenia.` : 'Wyceny aktualne.') +
      (M.vatOn && M.heldValue - M.heldValueNet > 0.5 ? ` Po VAT od sprzedaży zostaje <strong>${fmtPLN0(M.heldValueNet)}</strong>.` : '')
    : 'Pusto. Zacznij od dodania boxa albo pierwszego single — reszta policzy się sama.';

  setKpiHero('hero-cost', fmtPLN0(M.heldBasis), `${fmtPct(M.unrealizedPct)} do wyceny`);
  setKpiHero('hero-real', fmtPLN0(M.realized, true), `${M.deals.length} ${plural(M.deals.length, 'transakcja', 'transakcje', 'transakcji')}`, posClass(M.realized));
  const recoveredPct = M.cashOut > 0 ? M.cashIn / M.cashOut * 100 : null;
  setKpiHero('hero-capital', fmtPLN0(Math.max(0, -M.netCash)),
    recoveredPct === null ? 'gotówka jeszcze nieodzyskana' : `odzyskane ${fmtPct(recoveredPct, false, 0)} z ${fmtPLN0(M.cashOut)}`);
  setKpiHero('hero-total', fmtPLN0(M.totalResult, true), `ROI ${fmtPct(M.roiTotal)}`, posClass(M.totalResult));

  el('kpi-desc').textContent = `Baza: ${nCards(M.cards.length)}, ${nBoxes(M.boxes.length)}, ${M.deals.length} ${plural(M.deals.length, 'sprzedaż', 'sprzedaże', 'sprzedaży')}`;

  setKpi('k-total', fmtPLN0(M.totalResult, true), 'wycena + gotówka − wydatki', posClass(M.totalResult));
  setKpi('k-roi', fmtPct(M.roiTotal), `z ${fmtPLN0(M.cashOut)} wydanych`, posClass(M.roiTotal));
  setKpi('k-roi-real', fmtPct(M.roiRealized), `${M.wins}/${M.deals.length} ze zyskiem`, posClass(M.roiRealized));
  setKpi('k-box-ev', M.breakStats.count ? fmtPct(M.breakStats.roi) : '—',
    M.breakStats.count ? `${fmtPLN0(M.breakStats.avgReturn)} z boxa za ${fmtPLN0(M.breakStats.avgCost)}` : 'brak otwartych boxów',
    posClass(M.breakStats.roi));
  setKpi('k-box-hit', M.breakStats.count ? fmtPct(M.breakStats.hitRate, false, 0) : '—',
    M.breakStats.count ? `${M.breakStats.hits}/${M.breakStats.count} breaków na plusie` : '—');
  setKpi('k-dts', M.avgDaysToSell == null ? '—' : Math.round(M.avgDaysToSell) + ' dni',
    M.listed.length ? `${M.listed.length} ${plural(M.listed.length, 'pozycja wystawiona', 'pozycje wystawione', 'pozycji wystawionych')}` : 'nic nie wystawione');
  setKpi('k-overhead', fmtPLN0(M.overhead), M.cashOut > 0 ? `${fmtPct(M.overhead / M.cashOut * 100, false)} wszystkich kosztów` : '—');
  setKpi('k-cash', fmtPLN0(M.netCash, true), M.netCash < 0 ? 'tyle jeszcze nie wróciło' : 'jesteś na plusie kasowo', posClass(M.netCash));

  renderCapitalRecovery();
  renderCapitalFunnel();
  renderEquityChart(series);
  renderTodo();
  renderMovers();
  renderTopCards();
}

/* ============================================================
   ODZYSK KAPITAŁU
   ============================================================ */

/** Okno, z którego liczy się bieżące tempo wydatków i zwrotów. */
const REC_WINDOW = 90;
const REC_MONTH = 30.44;

/* Kolejność rung od najbliższej gotówce do najdalszej — drabina płynności
   ma się czytać jak lista „co da się upłynnić najszybciej". */
const REC_LADDER = [
  { key: 'listed', tone: 'listed', icon: 'sell', label: 'Wystawione', note: 'ogłoszenie żyje, czeka na kupca' },
  { key: 'held', tone: 'held', icon: 'style', label: 'Karty na stanie', note: 'gotowe do wystawienia' },
  { key: 'grading', tone: 'grading', icon: 'workspace_premium', label: 'W gradingu', note: 'zablokowane do powrotu z firmy' },
  { key: 'sealed', tone: 'sealed', icon: 'package_2', label: 'Sealed', note: 'w cenie zakupu, do ripu albo flipu' },
  { key: 'bulk', tone: 'bulk', icon: 'inventory_2', label: 'Bulk z breaków', note: 'najwolniej się upłynnia', noteCost: 'nieprzypisany koszt otwartych boxów' }
];

function recStockMode() { return settings.recStock === 'cost' ? 'cost' : 'market'; }

/**
 * Rachunek odzysku kapitału. Cała skala to wydane lifetime (`cashOut`):
 *
 *   wydane = odzyskane gotówką + luka pokryta towarem + luka bez pokrycia
 *
 * Towar wchodzi do paska w jednym z dwóch trybów:
 *
 *   market — po dzisiejszej wycenie: „ile da się jeszcze wyciągnąć z rynku",
 *   cost   — po cenie zakupu: pasek wypełnia się wyłącznie realnie wydanymi
 *            pieniędzmi, więc podniesienie wyceny go nie rusza.
 *
 * Tryb `cost` jest ostrzejszy z definicji: karta, która zdrożała, i tak liczy
 * się po tym, co za nią zapłaciłeś.
 */
function capitalRecovery() {
  const spent = M.cashOut;
  /* Po rejestracji VAT część wpływów należy do urzędu, a odliczony VAT naliczony
     wraca — liczy się to, co zostaje po rozliczeniu. */
  const cashBack = M.cashIn - M.vatBalance;
  const recovered = Math.min(cashBack, spent);
  const surplus = Math.max(0, cashBack - spent);
  const missing = Math.max(0, spent - cashBack);
  /* Bulk nie ma własnego kosztu — przy odliczaniu bulku baza pulli jest o niego
     mniejsza, więc jego stroną kosztową jest właśnie koszt nieprzypisany.
     Stąd `unallocated` zamiast `bulkValue` po stronie ceny zakupu. */
  const unallocated = Math.max(0, M.unallocated);
  const stockMarket = M.assets;
  const stockBasis = M.heldBasis + M.sealedValue + unallocated;
  const mode = recStockMode();
  const stock = mode === 'cost' ? stockBasis : stockMarket;
  const covered = Math.min(stock, missing);
  const gap = Math.max(0, missing - stock);
  const share = v => (spent > 0 ? v / spent * 100 : 0);

  /* Żeby na konto wpadło `missing`, wystawić trzeba za więcej — prowizje
     i wysyłka zjadają część brutto. Stawkę bierzemy z własnej historii
     sprzedaży, a nie z cennika kanału, bo miks kanałów jest indywidualny. */
  const feeRate = M.grossSales > 0 ? Math.min(0.9, Math.max(0, M.feesTotal / M.grossSales)) : null;
  const grossNeeded = missing > 0 ? missing / (1 - (feeRate || 0)) : 0;

  const since = daysAgo(REC_WINDOW);
  const spendWindow = sum(M.boxes.filter(b => b.date && b.date >= since), b => b.landedGross)
    + sum(M.cards.filter(c => c.acq !== 'box' && c.date && c.date >= since), c => cardOwnCost(c))
    + sum(state.gradings.filter(g => g.date && g.date >= since), g => gradingTotal(g))
    + sum(state.expenses.filter(e => e.date && e.date >= since), e => num(e.amount));
  const backWindow = sum(M.sales.filter(s => s.date && s.date >= since), s => s.net - s.vat)
    + sum(M.vatAttr.events.filter(e => e.kind !== 'wnt' && e.date >= since), e => e.vat);
  const months = REC_WINDOW / REC_MONTH;
  const spendRate = spendWindow / months;
  const backRate = backWindow / months;
  const netRate = backRate - spendRate;
  const etaMonths = missing > 0 && netRate > 0 ? missing / netRate : null;

  const firstDate = [
    ...M.boxes.map(b => b.date),
    ...M.cards.map(c => c.date),
    ...state.expenses.map(e => e.date)
  ].filter(Boolean).sort()[0] || null;
  const lifeDays = firstDate ? Math.max(1, daysSince(firstDate) || 1) : null;
  const lifeSpendRate = lifeDays ? spent / (lifeDays / REC_MONTH) : null;

  /* Drabina liczy się w tym samym trybie co pasek — inaczej udziały
     w towarze i w luce nie zgadzałyby się z liczbami nad nią. */
  const cardVal = c => (mode === 'cost' ? c.basis : c.marketValueNet);
  const plainHeld = M.held.filter(c => c.status !== 'listed' && c.status !== 'grading');
  const ladderValue = {
    listed: { value: sum(M.listed, cardVal), count: M.listed.length },
    held: { value: sum(plainHeld, cardVal), count: plainHeld.length },
    grading: { value: sum(M.inGrading, cardVal), count: M.inGrading.length },
    sealed: { value: M.sealedValue, count: M.sealed.length },
    bulk: { value: mode === 'cost' ? unallocated : M.bulkValue, count: M.opened.length }
  };
  const ladder = REC_LADDER
    .map(rung => ({ ...rung, ...ladderValue[rung.key], note: (mode === 'cost' && rung.noteCost) ? rung.noteCost : rung.note }))
    .filter(rung => rung.value > 0.005);

  return {
    mode, spent, cashBack, recovered, surplus, missing, stock, stockMarket, stockBasis, covered, gap,
    pctRecovered: spent > 0 ? recovered / spent * 100 : null,
    pctCash: spent > 0 ? cashBack / spent * 100 : null,
    pctCovered: share(covered),
    pctGap: share(gap),
    share,
    coverage: missing > 0 ? stock / missing : null,
    cushion: Math.max(0, stock - missing),
    feeRate, grossNeeded,
    spendRate, backRate, netRate, etaMonths, lifeSpendRate, firstDate,
    ladder, ladderTotal: sum(ladder, rung => rung.value)
  };
}

function etaLabel(months) {
  if (months == null) return null;
  if (months < 1.5) return 'ok. miesiąca';
  if (months < 12) return `ok. ${Math.round(months)} ${plural(Math.round(months), 'miesiąca', 'miesięcy', 'miesięcy')}`;
  const years = months / 12;
  return `ok. ${years.toFixed(1).replace('.', ',')} roku`;
}

function renderCapitalRecovery() {
  const R = capitalRecovery();
  const desc = el('rec-desc');
  const card = el('rec-card');

  card.classList.toggle('is-empty', R.spent <= 0.005);
  if (R.spent <= 0.005) {
    el('rec-empty').innerHTML = emptyBox('savings', 'Jeszcze nic nie wyszło z kieszeni',
      'Dodaj pierwszy box albo single — pasek odzysku zacznie się wypełniać przy pierwszej sprzedaży.');
    desc.textContent = 'brak wydatków';
    return;
  }
  el('rec-empty').innerHTML = '';
  desc.textContent = `Z ${fmtPLN0(R.spent)} wydanych wróciło ${fmtPLN0(R.cashBack)}`;

  el('rec-mode').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.mode === R.mode));
  el('rec-lead').textContent = R.mode === 'cost'
    ? 'Cały pasek to koszty poniesione lifetime. Zielone wróciło już gotówką, niebieskie stoi w towarze wycenionym po cenie zakupu — pasek wypełniają wyłącznie realnie wydane pieniądze, więc podniesienie wyceny go nie ruszy.'
    : 'Cały pasek to koszty poniesione lifetime. Zielone wróciło już gotówką, niebieskie stoi w towarze po dzisiejszej wycenie, szare to luka, której nie pokrywa nawet cały stan magazynu.';

  /* --- Pasek --- */
  const segs = [
    { cls: 'cash', label: 'Wróciło gotówką', value: R.recovered },
    { cls: 'stock', label: R.mode === 'cost' ? 'Stoi w towarze (koszt)' : 'Stoi w towarze', value: R.covered },
    { cls: 'gap', label: 'Luka bez pokrycia', value: R.gap }
  ].filter(seg => seg.value > 0.005);

  el('rec-bar').innerHTML = segs.map(seg => {
    const pct = R.share(seg.value);
    return `<span class="seg ${seg.cls}" style="width:${pct.toFixed(2)}%" title="${esc(seg.label)}: ${fmtPLN0(seg.value)} (${fmtPct(pct, false, 0)})">
      ${pct >= 12 ? `<i>${esc(seg.label)}</i><b>${fmtPLN0(seg.value)}</b>` : ''}
    </span>`;
  }).join('');
  el('rec-bar').setAttribute('aria-label',
    `Odzysk kapitału, towar liczony ${R.mode === 'cost' ? 'po cenie zakupu' : 'po dzisiejszej wycenie'}: `
    + `${fmtPct(R.pctRecovered, false, 0)} wydatków wróciło gotówką, ${fmtPct(R.pctCovered, false, 0)} stoi w towarze, ${fmtPct(R.pctGap, false, 0)} bez pokrycia.`);

  el('rec-scale').innerHTML = `
    <span>0 zł</span>
    <span class="mid">${fmtPLN0(R.spent / 2)}</span>
    <span class="end"><em>próg zwrotu kapitału</em>${fmtPLN0(R.spent)}</span>`;

  const legend = segs.map(seg =>
    `<span class="cd-rec-key"><i class="${seg.cls}"></i>${esc(seg.label)} <b class="mono">${fmtPLN0(seg.value)}</b> <small>${fmtPct(R.share(seg.value), false, 0)}</small></span>`);
  if (R.surplus > 0.005) {
    legend.push(`<span class="cd-rec-key surplus"><i class="surplus"></i>Nadwyżka ponad kapitał <b class="mono">${fmtPLN0(R.surplus, true)}</b></span>`);
  }
  /* Segment towaru jest przycięty do luki — pasek mierzy zwrot wydatków i nie
     ma prawa przekroczyć 100%. Zapas ponad lukę przepadłby bez tej pozycji,
     a to on najmocniej różni oba tryby wyceny. */
  if (R.cushion > 0.005) {
    legend.push(`<span class="cd-rec-key cushion"><i class="cushion"></i>Zapas towaru ponad lukę <b class="mono">${fmtPLN0(R.cushion, true)}</b> <small>poza paskiem</small></span>`);
  }
  el('rec-legend').innerHTML = legend.join('');

  const pctEl = el('rec-pct');
  pctEl.textContent = fmtPct(R.pctCash, false, 0);
  pctEl.className = 'v mono ' + (R.pctCash >= 100 ? 'pos' : R.pctCash >= 50 ? '' : 'warn');
  el('rec-pct-note').textContent = R.missing > 0
    ? `zostało ${fmtPLN0(R.missing)}`
    : 'kapitał wrócił w całości';

  /* --- Siatka liczb --- */
  const coverageCls = R.coverage == null ? 'pos' : R.coverage >= 1.2 ? 'pos' : R.coverage >= 1 ? '' : 'neg';
  const eta = etaLabel(R.etaMonths);
  const cells = [
    {
      k: 'Wydane lifetime', v: fmtPLN0(R.spent),
      n: R.lifeSpendRate ? `śr. ${fmtPLN0(R.lifeSpendRate)}/mies. od ${fmtDate(R.firstDate)}` : 'wszystkie koszty razem'
    },
    {
      k: 'Wróciło w gotówce', v: fmtPLN0(R.cashBack), cls: 'pos',
      n: `${fmtPct(R.pctCash, false, 0)} wydatków · ${M.deals.length} ${plural(M.deals.length, 'transakcja', 'transakcje', 'transakcji')}`
    },
    {
      k: 'Zostało do odzyskania', v: R.missing > 0.005 ? fmtPLN0(R.missing) : '0 zł',
      cls: R.missing > 0.005 ? 'warn' : 'pos',
      n: R.missing > 0.005
        ? (R.feeRate ? `sprzedaj za ~${fmtPLN0(R.grossNeeded)} brutto — prowizje zjadają ${fmtPct(R.feeRate * 100, false, 0)}` : 'tyle musi jeszcze wpłynąć netto')
        : (R.surplus > 0.005 ? `nadwyżka ${fmtPLN0(R.surplus, true)} ponad włożony kapitał` : 'kapitał wrócił co do złotówki')
    },
    {
      k: 'Zamrożone w towarze', v: fmtPLN0(R.stock),
      n: R.mode === 'cost'
        ? `w cenie zakupu · ${fmtPLN0(R.stockMarket)} po dzisiejszej wycenie`
        : `po dzisiejszej wycenie · ${fmtPLN0(R.stockBasis)} w cenie zakupu`
    },
    {
      k: 'Pokrycie luki towarem', v: R.coverage == null ? '∞' : fmtNum(R.coverage, 2) + '×', cls: coverageCls,
      n: R.coverage == null ? 'kapitał już wrócił, towar to czysty zysk'
        : R.coverage >= 1 ? `towar spina lukę z zapasem ${fmtPLN0(R.stock - R.missing)}`
          : `nawet po sprzedaży całości ${R.mode === 'cost' ? 'po cenie zakupu ' : ''}zostanie ${fmtPLN0(R.gap)} straty`
    },
    {
      k: `Tempo netto (${REC_WINDOW} dni)`, v: fmtPLN0(R.netRate, true) + '/mies.', cls: posClass(R.netRate),
      n: R.missing <= 0.005 ? 'kapitał odzyskany, to już czysty przepływ'
        : eta ? `w tym tempie próg zwrotu za ${eta}`
          : `wydajesz ${fmtPLN0(R.spendRate)}/mies., wraca ${fmtPLN0(R.backRate)}/mies. — luka rośnie`
    }
  ];
  el('rec-grid').innerHTML = cells.map(c =>
    `<div class="cell"><span class="k">${esc(c.k)}</span><span class="v mono ${c.cls || ''}">${c.v}</span><span class="n">${c.n}</span></div>`).join('');

  el('rec-note').innerHTML = recoveryNarrative(R);

  /* --- Drabina płynności --- */
  el('rec-liq-sub').textContent = R.ladderTotal > 0
    ? `${fmtPLN0(R.ladderTotal)} w towarze ${R.mode === 'cost' ? 'w cenie zakupu' : 'po wycenie'}, od najbliższego gotówce`
    : 'brak towaru na stanie';

  if (!R.ladder.length) {
    el('rec-ladder').innerHTML = emptyBox('inventory_2', 'Nic nie leży na stanie',
      'Cały kapitał jest albo w gotówce, albo już rozliczony. Nie ma czego upłynniać.');
    return;
  }

  const ladderBar = `<div class="cd-rec-ladder-bar">${R.ladder.map(rung =>
    `<span class="${rung.tone}" style="width:${(rung.value / R.ladderTotal * 100).toFixed(2)}%" title="${esc(rung.label)}: ${fmtPLN0(rung.value)}"></span>`).join('')}</div>`;

  const ladderRows = R.ladder.map(rung => {
    const shareOfStock = rung.value / R.ladderTotal * 100;
    const ofMissing = R.missing > 0 ? rung.value / R.missing * 100 : null;
    return `<div class="cd-rec-rung">
      <span class="cd-rec-rung-ico ${rung.tone}"><span class="material-symbols-outlined">${rung.icon}</span></span>
      <span class="cd-rec-rung-name"><strong>${esc(rung.label)}</strong><small>${rung.count ? `${rung.count} ${plural(rung.count, 'pozycja', 'pozycje', 'pozycji')} · ` : ''}${esc(rung.note)}</small></span>
      <span class="cd-rec-rung-bar"><i class="${rung.tone}" style="width:${shareOfStock.toFixed(2)}%"></i></span>
      <span class="cd-rec-rung-val mono">${fmtPLN0(rung.value)}<small>${fmtPct(shareOfStock, false, 0)} towaru${ofMissing != null ? ` · ${fmtPct(ofMissing, false, 0)} luki` : ''}</small></span>
    </div>`;
  }).join('');

  el('rec-ladder').innerHTML = ladderBar + ladderRows;
}

/** Jedno zdanie po polsku zamiast czytania sześciu kafelków naraz. */
function recoveryNarrative(R) {
  const bits = [];
  bits.push(`Wydałeś <strong>${fmtPLN0(R.spent)}</strong>, wróciło <strong>${fmtPLN0(R.cashBack)}</strong> — to <strong>${fmtPct(R.pctCash, false, 0)}</strong> włożonego kapitału.`);

  if (R.missing <= 0.005) {
    bits.push(`Kapitał jest z powrotem na koncie${R.surplus > 0.005 ? `, i to z nadwyżką <strong>${fmtPLN0(R.surplus, true)}</strong>` : ''}. Towar ${R.mode === 'cost' ? 'kupiony za' : 'wart dziś'} <strong>${fmtPLN0(R.stock)}</strong> to już czysty zysk — od teraz gra się o marżę, nie o wyjście na zero.`);
    return bits.join(' ');
  }

  bits.push(`Do wyjścia na zero brakuje <strong>${fmtPLN0(R.missing)}</strong>${R.feeRate ? `, czyli sprzedaży za ok. <strong>${fmtPLN0(R.grossNeeded)}</strong> brutto po Twoich prowizjach` : ''}.`);

  const stockPhrase = R.mode === 'cost'
    ? `Za towar na stanie zapłaciłeś <strong>${fmtPLN0(R.stock)}</strong>`
    : `Towar na stanie wyceniasz na <strong>${fmtPLN0(R.stock)}</strong>`;
  if (R.coverage != null && R.coverage >= 1) {
    bits.push(`${stockPhrase}, więc luka jest pokryta <strong>${fmtNum(R.coverage, 2)}×</strong> — pytanie jest o czas i płynność, nie o wypłacalność.`);
  } else {
    bits.push(`${stockPhrase}, czyli mniej niż luka: nawet sprzedaż całości ${R.mode === 'cost' ? 'po cenie zakupu' : 'po dzisiejszych cenach'} zostawia <strong class="neg">${fmtPLN0(R.gap)}</strong> pod kreską.`);
  }

  if (R.netRate > 0 && R.etaMonths != null) {
    bits.push(`Przez ostatnie ${nDays(REC_WINDOW)} netto wraca <strong class="pos">${fmtPLN0(R.netRate)}</strong> miesięcznie — w tym tempie próg zwrotu wypada za ${etaLabel(R.etaMonths)}.`);
  } else if (R.spendRate > 0.005 || R.backRate > 0.005) {
    bits.push(`Przez ostatnie ${nDays(REC_WINDOW)} wydajesz <strong>${fmtPLN0(R.spendRate)}</strong> miesięcznie przy <strong>${fmtPLN0(R.backRate)}</strong> wpływów — w tym tempie luka się nie domknie, tylko rośnie.`);
  } else {
    bits.push(`Przez ostatnie ${nDays(REC_WINDOW)} nic nie kupiłeś ani nie sprzedałeś — luka stoi w miejscu.`);
  }

  return bits.join(' ');
}

/** Rozbicie sprzedaży na karty single i sealed — jedna miara dla obu stron. */
function saleSplit(list) {
  const withDays = list.filter(sale => sale.days != null);
  const cost = sum(list, sale => sale.basis);
  const pnl = sum(list, sale => sale.pnl);
  return {
    count: sum(list, sale => sale.qty || 1),
    cost,
    value: sum(list, sale => sale.net - sale.vat),
    pnl,
    roi: cost > 0 ? pnl / cost * 100 : null,
    avgDays: withDays.length ? sum(withDays, sale => sale.days) / withDays.length : null
  };
}

function renderCapitalFunnel() {
  const soldBasis = sum(M.sales, sale => sale.basis);
  const vatDed = M.vatOn ? M.vatDedTotal : 0;
  const otherCost = Math.max(0, M.cashOut - soldBasis - M.heldBasis - M.sealedValue - vatDed);
  const soldValue = sum(M.sales, sale => sale.net - sale.vat);
  const otherValue = M.bulkValue;

  /* Karty i boxy sprzedają się inaczej — rozbicie pokazuje, która noga
     biznesu realnie zarabia. Podwiersze mają sens dopiero wtedy, gdy jest
     co porównywać, więc przy jednej nodze zostaje sam wiersz zbiorczy. */
  const cardSplit = saleSplit(M.sales.filter(sale => sale.kind === 'card'));
  const boxSplit = saleSplit(M.sales.filter(sale => sale.kind === 'box'));
  const bothSides = cardSplit.count > 0 && boxSplit.count > 0;
  const soldSub = `${M.deals.length} ${plural(M.deals.length, 'zamknięta transakcja', 'zamknięte transakcje', 'zamkniętych transakcji')}`;
  const splitNote = (() => {
    if (bothSides) {
      if (cardSplit.roi === null || boxSplit.roi === null) return '';
      if (Math.abs(cardSplit.roi - boxSplit.roi) < 0.05) return ' · obie nogi po równo';
      return cardSplit.roi > boxSplit.roi ? ' · lepiej idą karty' : ' · lepiej idą boxy';
    }
    if (cardSplit.count) return ' · same karty';
    if (boxSplit.count) return ' · same boxy';
    return '';
  })();

  const splitRow = (split, label, icon) => ({
    tone: 'realized', icon, label,
    sub: `${split.count} ${plural(split.count, 'sprzedaż', 'sprzedaże', 'sprzedaży')}${split.avgDays != null ? ` · śr. ${Math.round(split.avgDays)} dni do sprzedaży` : ''}`,
    cost: split.cost, value: split.value, pnl: split.pnl, paper: false, child: true
  });

  const rows = [
    {
      tone: 'realized', icon: 'check_circle', label: 'Sprzedany towar',
      sub: soldSub + splitNote,
      cost: soldBasis, value: soldValue, pnl: soldValue - soldBasis, paper: false
    },
    ...(bothSides ? [
      splitRow(cardSplit, 'Karty single', 'style'),
      splitRow(boxSplit, 'Sealed / boxy', 'package_2')
    ] : []),
    {
      tone: 'paper', icon: 'style', label: 'Karty na stanie',
      sub: `${nCards(M.held.length)} · wycena rynkowa${M.vatOn ? ' po VAT' : ''}`,
      cost: M.heldBasis, value: M.heldValueNet, pnl: M.unrealized, paper: true
    },
    {
      tone: 'sealed', icon: 'package_2', label: 'Nieotwarte boxy',
      sub: `${nBoxes(M.sealed.length)} · wycenione po koszcie${M.vatOn ? ' netto' : ''}`,
      cost: M.sealedValue, value: M.sealedValue, pnl: 0, paper: true
    }
  ];
  if (vatDed > 0.005) rows.push({
    tone: 'sealed', icon: 'account_balance', label: 'VAT naliczony',
    sub: 'odliczony w JPK — wraca przez rozliczenie z urzędem',
    cost: vatDed, value: vatDed, pnl: 0, paper: false
  });
  if (otherCost || otherValue) rows.push({
    tone: 'other', icon: 'inventory_2', label: 'Bulk i pozostałe koszty',
    sub: 'Bulk z breaków, nieprzypisany koszt i koszty ogólne',
    cost: otherCost, value: otherValue, pnl: otherValue - otherCost, paper: true
  });

  const maxCost = Math.max(...rows.map(row => row.cost), 1);
  el('funnel-wrap').innerHTML = `<table class="cd-funnel-table">
    <thead><tr><th>Etap</th><th class="num">Kapitał / koszt</th><th class="num">Przychód / wartość</th><th class="num">P&amp;L</th><th class="num">ROI</th></tr></thead>
    <tbody>${rows.map(row => {
      const roi = row.cost > 0 ? row.pnl / row.cost * 100 : null;
      return `<tr class="${row.paper ? 'is-paper' : ''}${row.child ? ' is-child' : ''}">
        <td><div class="cd-funnel-stage"><span class="cd-funnel-icon ${row.tone}"><span class="material-symbols-outlined">${row.icon}</span></span><span><strong>${row.label}</strong><small>${row.sub}</small></span></div><span class="cd-funnel-bar"><i class="${row.tone}" style="width:${row.cost / maxCost * 100}%"></i></span></td>
        <td class="num mono">${fmtPLN0(row.cost)}</td>
        <td class="num mono">${fmtPLN0(row.value)}${row.paper ? '<small>papierowo</small>' : `<small>${M.vatOn ? 'po VAT' : 'netto'}</small>`}</td>
        <td class="num mono ${posClass(row.pnl)}">${fmtPLN0(row.pnl, true)}</td>
        <td class="num mono ${posClass(roi)}">${fmtPct(roi)}</td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr><td>Łącznie</td><td class="num mono">${fmtPLN0(M.cashOut)}</td><td class="num mono">${fmtPLN0(M.cashIn - M.vatBalance + M.assets)}</td><td class="num mono ${posClass(M.totalResult)}">${fmtPLN0(M.totalResult, true)}</td><td class="num mono ${posClass(M.roiTotal)}">${fmtPct(M.roiTotal)}</td></tr></tfoot>
  </table>`;

  const inventory = M.heldBasis + M.sealedValue + Math.max(0, M.unallocated);
  const paperGain = M.totalResult - M.realized;
  const recovery = M.cashOut > 0 ? (M.cashIn - M.vatBalance) / M.cashOut * 100 : 0;
  el('funnel-recovered').textContent = `${fmtPct(recovery, false, 0)} wydatków wróciło w gotówce`;
  el('funnel-summary').innerHTML = `
    <div><span>Kapitał nadal w towarze</span><strong>${fmtPLN0(inventory)}</strong></div>
    <div class="paper"><span>Wynik papierowy</span><strong class="${posClass(paperGain)}">${fmtPLN0(paperGain, true)}</strong></div>
    <div><span>Zysk zrealizowany</span><strong class="${posClass(M.realized)}">${fmtPLN0(M.realized, true)}</strong></div>
    <div class="total"><span>Wynik całego biznesu</span><strong class="${posClass(M.totalResult)}">${fmtPLN0(M.totalResult, true)}</strong></div>`;
}

function setKpiHero(id, value, note, cls) {
  const v = el(id);
  if (v) { v.textContent = value; v.className = 'v ' + (cls || ''); }
  const n = el(id + '-n');
  if (n) n.textContent = note || '';
}

/** Miesięczne punkty: wycena kolekcji, koszt, majątek i zainwestowana gotówka. */
function portfolioSeries() {
  const dates = [];
  for (const c of M.cards) { if (c.date) dates.push(c.date); if (c.sale) dates.push(c.sale.date); }
  for (const b of M.boxes) { if (b.date) dates.push(b.date); if (b.sale) dates.push(b.sale.date); }
  for (const x of M.returns) dates.push(x.r.sale.date, x.r.date);
  for (const v of state.valuations) dates.push(v.date);
  for (const e of state.expenses) dates.push(e.date);
  const valid = dates.filter(Boolean).sort();
  if (!valid.length) return [];

  const startYm = valid[0].slice(0, 7);
  const endYm = today().slice(0, 7);
  const months = [];
  for (let ym = startYm; ym <= endYm; ym = addMonths(ym, 1)) months.push(ym);
  if (!months.length) months.push(endYm);

  const vIdx = M.valuationIdx;
  const vFrom = M.vatOn ? vatFrom() : null;
  const valueAt = (card, at) => {
    const arr = vIdx.get(card.id) || [];
    let v = null;
    for (const item of arr) { if (item.date <= at) v = num(item.value); else break; }
    if (v === null) return card.basis;
    /* Od rejestracji wycena liczy się po VAT, który odda się przy sprzedaży. */
    return vFrom && at >= vFrom ? v - outputVat(card.vatScheme, v, card.vatCost) : v;
  };
  /* Saldo VAT na dzień: należny ze sprzedaży minus naliczony odliczony do tego dnia. */
  const vatEvents = M.vatOn ? [
    ...M.sales.filter(x => x.vatIn).map(x => [x.date, x.vat]),
    ...M.vatAttr.events.filter(e => e.kind !== 'wnt').map(e => [e.date, -e.vat])
  ] : [];
  const vatAt = at => sum(vatEvents.filter(([d]) => d <= at), ([, v]) => v);
  const dedAt = (b, at) => (b.vatDed > 0 && M.vatAttr.box.has(b.id) && M.vatAttr.box.get(b.id).date <= at ? b.vatDed : 0);

  return months.map((ym, i) => {
    const at = (i === months.length - 1) ? today() : monthEnd(ym);
    const away = item => (item.sale && item.sale.date <= at) || (item.returns || []).some(r => r.sale.date <= at && r.date > at);
    const holdings = M.cards.filter(c => c.date && c.date <= at && !away(c));
    const market = sum(holdings, c => valueAt(c, at));
    const basis = sum(holdings, c => c.basis);
    const sealedAt = sum(M.boxes.filter(b => b.date && b.date <= at
      && !(b.status === 'opened' && (b.openedDate || b.date) <= at)
      && !away(b)), b => b.landedGross - dedAt(b, at));
    const bulkAt = sum(M.boxes.filter(b => b.status === 'opened' && (b.openedDate || b.date) <= at), b => b.bulk);
    const outAt = sum(M.boxes.filter(b => b.date <= at), b => b.landedGross)
      + sum(M.cards.filter(c => c.acq !== 'box' && c.date && c.date <= at), c => cardOwnCost(c))
      + sum(state.gradings.filter(g => g.date && g.date <= at), g => gradingTotal(g))
      + sum(state.expenses.filter(e => e.date && e.date <= at), e => num(e.amount));
    const inAt = sum(M.cards.filter(c => c.sale && c.sale.date <= at), c => saleNet(c.sale))
      + sum(M.boxes.filter(b => b.sale && b.sale.date <= at), b => saleNet(b.sale))
      + sum(M.returns.filter(x => x.r.sale.date <= at), x => x.net)
      - sum(M.returns.filter(x => x.r.date <= at), x => x.outflow);
    return {
      ym, at, market, basis,
      assets: market + sealedAt + bulkAt,
      invested: outAt - inAt,
      cashOut: outAt, cashIn: inAt,
      result: market + sealedAt + bulkAt + inAt - outAt - vatAt(at)
    };
  });
}

function renderTodo() {
  const items = [];
  const s = settings;

  const stale = M.held.filter(c => c.stale);
  if (stale.length) {
    items.push(['warn', 'update', `<strong>${stale.length}</strong> ${plural(stale.length, 'karta ma wycenę starszą', 'karty mają wyceny starsze', 'kart ma wyceny starsze')} niż ${nDays(s.valDays)}. Odpal sesję wyceny — bez tego wykres wartości kłamie.`, 'openValuation()']);
  }
  const oldSealed = M.sealed.filter(b => (daysSince(b.date) || 0) > s.sealedDays);
  if (oldSealed.length) {
    items.push(['info', 'package_2', `<strong>${nBoxes(oldSealed.length)}</strong> leży zapakowane dłużej niż ${nDays(s.sealedDays)}. Decyzja: ripujesz czy flipujesz? Sealed z czasem albo drożeje, albo traci hype.`, 'goTab("boxes")']);
  }
  const dead = M.held.filter(c => (c.daysHeld || 0) > s.agingDays && c.status !== 'listed');
  if (dead.length) {
    items.push(['warn', 'hourglass_bottom', `<strong>${nCards(dead.length)}</strong> leży ponad ${nDays(s.agingDays)} bez wystawienia. Kapitał śpi — wystaw albo świadomie uznaj za długi hold.`, 'goTab("collection")']);
  }
  const oldListings = M.listed.filter(c => c.listing && (daysSince(c.listing.date) || 0) > s.listingDays);
  if (oldListings.length) {
    items.push(['warn', 'sell', `<strong>${oldListings.length}</strong> ${plural(oldListings.length, 'ogłoszenie wisi', 'ogłoszenia wiszą', 'ogłoszeń wisi')} dłużej niż ${nDays(s.listingDays)}. Rynek mówi, że cena jest za wysoka.`, 'goTab("sales")']);
  }
  const underwater = M.held.filter(c => c.basis > 0 && c.pnl / c.basis < -0.3);
  if (underwater.length) {
    items.push(['bad', 'trending_down', `<strong>${nCards(underwater.length)}</strong> ${plural(underwater.length, 'jest', 'są', 'jest')} ponad 30% pod kreską. Sprawdź, czy to chwilowy dołek, czy teza się rozjechała.`, 'goTab("collection")']);
  }
  const openGrading = M.gradings.filter(g => g.status !== 'returned' && (g.days || 0) > 60);
  if (openGrading.length) {
    items.push(['info', 'workspace_premium', `<strong>${openGrading.length}</strong> ${plural(openGrading.length, 'wysyłka', 'wysyłki', 'wysyłek')} do gradingu czeka ponad 60 dni. Sprawdź status u firmy.`, 'goTab("grading")']);
  }
  const conc = concentration();
  if (conc.top && conc.top.share > s.concAlert) {
    items.push(['warn', 'donut_large', `<strong>${esc(conc.top.name)}</strong> to ${fmtPct(conc.top.share, false)} wartości kolekcji. Jeden transfer albo kontuzja i portfel leci razem z nim.`, 'goTab("analytics")']);
  }
  if (M.vatOn) {
    const unknownBuys = vatOpeningCandidates().filter(g => g.doc === 'unknown');
    if (unknownBuys.length) {
      items.push(['warn', 'account_balance', `<strong>${unknownBuys.length}</strong> ${plural(unknownBuys.length, 'zakup', 'zakupy', 'zakupów')} sprzed ${fmtDate(vatFrom())} leży na stanie bez określonego dokumentu. Zaznacz, które masz na fakturę VAT — od nich odliczysz VAT w korekcie.`, 'goTab("vat")']);
    } else if (!settings.vat.opening && sum(M.vatLedger.periods, p => p.corrVat) > 0.005) {
      items.push(['info', 'lock', `Korekta VAT za towar na stanie: <strong>${fmtPLN0(sum(M.vatLedger.periods, p => p.corrVat))}</strong>. Gdy wejdzie do JPK, zatwierdź ją, żeby moduł pilnował kwoty.`, 'goTab("vat")']);
    }
    const pending = M.vatLedger.periods.find(p => p.closed && p.dueDate >= today() && p.payable > 0.005);
    if (pending) {
      items.push(['info', 'payments', `VAT za ${vatPeriodLabel(pending.key)}: <strong>${fmtPLN0(pending.payable)}</strong> do zapłaty do ${fmtDate(pending.dueDate)}.`, 'goTab("vat")']);
    }
  }
  const taxSoon = M.vatOn ? [] : M.held.filter(c => {
    const d = c.daysHeld;
    return d != null && d >= 150 && d < 183;
  });
  if (taxSoon.length) {
    items.push(['info', 'gavel', `<strong>${nCards(taxSoon.length)}</strong> zbliża się do progu 6 miesięcy. Po nim sprzedaż rzeczy ruchomych jest poza PIT — czasem warto poczekać kilka tygodni.`, 'goTab("analytics")']);
  }
  const future = M.sales.filter(x => x.date > today());
  if (future.length) {
    items.push(['bad', 'event', `<strong>${future.length}</strong> ${plural(future.length, 'sprzedaż ma', 'sprzedaże mają', 'sprzedaży ma')} datę w przyszłości (np. ${esc(future[0].name)} — ${fmtDate(future[0].date)}). To pewnie literówka, a przez nią VAT ląduje w złym okresie.`, 'goTab("sales")']);
  }
  if (M.emptyBreaks.length) {
    items.push(['bad', 'report', `<strong>${nBoxes(M.emptyBreaks.length)}</strong> ${plural(M.emptyBreaks.length, 'jest oznaczony', 'są oznaczone', 'jest oznaczonych')} jako otwarte, ale bez wpisanej karty. ${fmtPLN0(M.emptyBreakCost)} wisi w kosztach bez pokrycia — dopisz pully, cofnij otwarcie albo usuń box.`, 'goTab("boxes")']);
  }
  if (!items.length) {
    items.push(['good', 'check_circle', 'Nic nie wisi. Wyceny świeże, nic nie zalega, ogłoszenia w normie.', null]);
  }

  el('todo-sub').textContent = items.length === 1 && items[0][0] === 'good' ? 'czysto' : `${items.length} ${plural(items.length, 'pozycja', 'pozycje', 'pozycji')}`;
  el('todo-list').innerHTML = items.map(([kind, icon, html, action]) => `
    <div class="cd-alert ${kind}">
      <span class="material-symbols-outlined">${icon}</span>
      <span>${html}</span>
      ${action ? `<button class="cd-alert-act" onclick='${action}'>Przejdź</button>` : ''}
    </div>`).join('');
}

function concentration() {
  const held = M.held;
  const total = sum(held, c => c.marketValue);
  if (!total) return { top: null, top5: null, hhi: null, rows: [] };
  const byPlayer = groupBy(held, c => c.player || 'Bez nazwy');
  const rows = [...byPlayer.entries()]
    .map(([name, list]) => ({ name, value: sum(list, c => c.marketValue), count: list.length, share: sum(list, c => c.marketValue) / total * 100 }))
    .sort((a, b) => b.value - a.value);
  const hhi = sum(rows, r => (r.share / 100) ** 2) * 10000;
  return { top: rows[0] || null, top5: sum(rows.slice(0, 5), r => r.share), hhi, rows, total };
}

function renderMovers() {
  const moved = M.held.filter(c => c.moveAbs !== null && Math.abs(c.moveAbs) > 0.005);
  const up = [...moved].sort((a, b) => b.moveAbs - a.moveAbs).filter(c => c.moveAbs > 0).slice(0, 8);
  const down = [...moved].sort((a, b) => a.moveAbs - b.moveAbs).filter(c => c.moveAbs < 0).slice(0, 8);
  el('movers-up').innerHTML = moverList(up, 'Brak wzrostów — potrzebne co najmniej dwie sesje wyceny tej samej karty.');
  el('movers-down').innerHTML = moverList(down, 'Brak spadków. Albo rynek rośnie, albo brakuje historii wycen.');
}
function moverList(list, emptyText) {
  if (!list.length) return emptyBox('show_chart', 'Brak danych', emptyText);
  const max = Math.max(...list.map(c => Math.abs(c.moveAbs)), 1);
  return `<div class="cd-rank">${list.map(c => `
    <div class="cd-rank-row center" onclick="openCardDrawer('${c.id}')" style="cursor:pointer">
      <div class="t">${esc(cardTitle(c))}<small>${esc(cardSubtitle(c) || '—')}</small></div>
      <div class="bar"><i class="${c.moveAbs < 0 ? 'neg' : 'pos'}" style="width:${Math.abs(c.moveAbs) / max * 50}%"></i></div>
      <div class="v ${posClass(c.moveAbs)}">${fmtPLN0(c.moveAbs, true)}</div>
      <div class="r">${fmtPct(c.movePct)}</div>
    </div>`).join('')}</div>`;
}

function renderTopCards() {
  const top = [...M.held].sort((a, b) => b.marketValue - a.marketValue).slice(0, 10);
  const wrap = el('top-cards-wrap');
  if (!top.length) { wrap.innerHTML = emptyBox('style', 'Kolekcja jest pusta', 'Dodaj pierwszą kartę albo otwórz box, żeby zobaczyć tutaj ranking wartości.'); return; }
  const total = M.heldValue || 1;
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Karta</th><th>Grade</th><th class="num">Koszt</th><th class="num">Wycena</th>
      <th class="num">P&L</th><th class="num">ROI</th><th class="num">Udział</th><th class="num">Dni</th>
    </tr></thead>
    <tbody>${top.map(c => `
      <tr class="clickable" onclick="openCardDrawer('${c.id}')">
        <td><div class="cd-name"><span class="t">${esc(cardTitle(c))}</span><span class="s">${esc(cardSubtitle(c) || '—')}</span>${cardTags(c)}</div></td>
        <td>${gradeBadge(c)}</td>
        <td class="num">${fmtPLN0(c.basis)}</td>
        <td class="num">${fmtPLN0(c.marketValue)}</td>
        <td class="num ${posClass(c.pnl)}">${fmtPLN0(c.pnl, true)}</td>
        <td class="num ${posClass(c.roi)}">${fmtPct(c.roi)}</td>
        <td class="num">${fmtPct(c.marketValue / total * 100, false)}</td>
        <td class="num">${c.daysHeld == null ? '—' : c.daysHeld}</td>
      </tr>`).join('')}</tbody></table>`;
}

/* ============================================================
   KOLEKCJA
   ============================================================ */
function filteredCards() {
  const f = colFilters;
  const q = f.q.trim().toLowerCase();
  return M.cards.filter(c => {
    if (f.status === 'active' && c.sold) return false;
    if (f.status === 'held' && (c.sold || c.status !== 'held')) return false;
    if (f.status === 'listed' && (c.sold || c.status !== 'listed')) return false;
    if (f.status === 'grading' && (c.sold || c.status !== 'grading')) return false;
    if (f.status === 'sold' && !c.sold) return false;
    if (f.player && c.player !== f.player) return false;
    if (f.product && c.product !== f.product) return false;
    if (f.origin && c.acq !== f.origin) return false;
    if (f.type) {
      if (f.type === 'auto' && !c.auto) return false;
      if (f.type === 'patch' && !c.patch) return false;
      if (f.type === 'numbered' && !c.run) return false;
      if (f.type === 'rookie' && !c.rookie) return false;
      if (f.type === 'graded' && !(c.grade && c.grade.company)) return false;
      if (f.type === 'raw' && c.grade && c.grade.company) return false;
      if (f.type === 'oneofone' && num(c.run) !== 1) return false;
    }
    if (q) {
      const hay = [c.player, c.team, c.product, c.brand, c.parallel, c.number, c.season, c.notes, c.source].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

const COL_SORTERS = {
  name: c => (c.player || '').toLowerCase(),
  date: c => c.date || '',
  basis: c => c.basis,
  value: c => (c.sold ? c.net : c.marketValue),
  pnl: c => c.pnl,
  roi: c => (c.roi == null ? -Infinity : c.roi),
  days: c => (c.daysHeld == null ? -1 : c.daysHeld),
  val: c => (c.valuationAge == null ? -1 : c.valuationAge)
};

function renderCollection() {
  const rows = filteredCards();
  const sorter = COL_SORTERS[colSort.key] || COL_SORTERS.value;
  rows.sort((a, b) => {
    const va = sorter(a), vb = sorter(b);
    const r = typeof va === 'string' ? va.localeCompare(vb, 'pl') : (va - vb);
    return colSort.dir === 'asc' ? r : -r;
  });

  const active = M.held;
  setKpi('c-value', fmtPLN0(M.heldValue), `${nCards(active.length)} na stanie`);
  setKpi('c-cost', fmtPLN0(M.heldBasis), 'baza kosztowa z alokacją boxów');
  setKpi('c-unreal', fmtPLN0(M.unrealized, true), fmtPct(M.unrealizedPct), posClass(M.unrealized));
  setKpi('c-count', String(active.length), `${M.cards.filter(c => c.acq === 'box').length} z boxów, ${M.cards.filter(c => c.acq === 'single').length} single`);
  setKpi('c-avg', active.length ? fmtPLN0(M.heldValue / active.length) : '—',
    active.length ? `mediana ${fmtPLN0(median(active.map(c => c.marketValue)))}` : '—');
  const stale = active.filter(c => c.stale).length;
  setKpi('c-stale', String(stale), stale ? `próg ${nDays(settings.valDays)}` : 'wszystko świeże', stale ? 'warn' : '');

  el('f-count').textContent = `${rows.length} / ${M.cards.length}`;
  renderFilterChips();
  const shownValue = sum(rows, c => (c.sold ? c.net : c.marketValue));
  const shownBasis = sum(rows, c => c.basis);
  el('col-summary').innerHTML = rows.length
    ? `Widok: <strong>${rows.length}</strong> ${plural(rows.length, 'pozycja', 'pozycje', 'pozycji')} · koszt <strong>${fmtPLN0(shownBasis)}</strong> · wartość <strong>${fmtPLN0(shownValue)}</strong> · wynik <strong class="${posClass(shownValue - shownBasis)}">${fmtPLN0(shownValue - shownBasis, true)}</strong>${shownBasis > 0 ? ` (${fmtPct((shownValue - shownBasis) / shownBasis * 100)})` : ''}`
    : 'Brak pozycji dla tych filtrów.';

  const wrap = el('collection-wrap');
  if (!rows.length) {
    wrap.innerHTML = emptyBox('style', 'Nic tu nie ma',
      M.cards.length ? 'Zmień filtry — w bazie są karty, ale żadna nie pasuje do wybranych warunków.' : 'Dodaj pierwszą kartę przyciskiem powyżej albo zaimportuj listę wklejką.');
    return;
  }

  const th = (key, label, cls = '') =>
    `<th class="sortable ${cls}" onclick="sortCollection('${key}')">${label}<span class="sort-ind">${colSort.key === key ? (colSort.dir === 'asc' ? '▲' : '▼') : ''}</span></th>`;

  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      ${th('name', 'Karta')}
      <th>Grade</th>
      ${th('date', 'Nabycie')}
      ${th('basis', 'Koszt', 'num')}
      ${th('value', 'Wycena', 'num')}
      ${th('pnl', 'P&L', 'num')}
      ${th('roi', 'ROI', 'num')}
      ${th('val', 'Wycena z', 'num')}
      ${th('days', 'Dni', 'num')}
      <th>Status</th>
      <th style="width:132px"></th>
    </tr></thead>
    <tbody>${rows.map(c => {
      const value = c.sold ? c.net : c.marketValue;
      return `<tr>
        <td onclick="openCardDrawer('${c.id}')" style="cursor:pointer"><div class="cd-name"><span class="t">${esc(cardTitle(c))}</span><span class="s">${esc(cardSubtitle(c) || '—')}</span>${cardTags(c)}</div></td>
        <td>${gradeBadge(c)}</td>
        <td class="cd-nowrap"><span class="cd-mono">${fmtDate(c.date)}</span><br><span class="cd-muted" style="font-size:10.5px">${esc(c.source || ACQ_LABEL[c.acq] || '—')}</span></td>
        <td class="num">${fmtPLN0(c.basis)}</td>
        <td class="num">${fmtPLN0(value)}${!c.sold && !c.hasValuation ? '<br><span class="cd-warn" style="font-size:10px">brak wyceny</span>' : ''}</td>
        <td class="num ${posClass(c.pnl)}">${fmtPLN0(c.pnl, true)}</td>
        <td class="num ${posClass(c.roi)}">${fmtPct(c.roi)}</td>
        <td class="num ${c.stale && !c.sold ? 'cd-val-stale' : ''}">${c.lastValuationDate ? fmtDate(c.lastValuationDate) : '—'}</td>
        <td class="num">${c.daysHeld == null ? '—' : c.daysHeld}</td>
        <td>${statusTag(c)}</td>
        <td>
          <div class="row-actions">
            <button class="row-btn" title="Szczegóły" onclick="openCardDrawer('${c.id}')"><span class="material-symbols-outlined">visibility</span></button>
            ${c.sold ? '' : `<button class="row-btn" title="Aktualizuj wycenę" onclick="quickValuation('${c.id}')"><span class="material-symbols-outlined">update</span></button>`}
            ${c.sold ? '' : `<button class="row-btn" title="Sprzedaj" onclick="openSell('card','${c.id}')" style="color:var(--tc-pos)"><span class="material-symbols-outlined">sell</span></button>`}
            <button class="row-btn" title="Edytuj" onclick="openCardModal('${c.id}')"><span class="material-symbols-outlined">edit</span></button>
            <button class="row-btn danger" title="Usuń" onclick="deleteCard('${c.id}')"><span class="material-symbols-outlined">delete</span></button>
          </div>
        </td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr>
      <td colspan="3">Razem (widok)</td>
      <td class="num">${fmtPLN0(shownBasis)}</td>
      <td class="num">${fmtPLN0(shownValue)}</td>
      <td class="num ${posClass(shownValue - shownBasis)}">${fmtPLN0(shownValue - shownBasis, true)}</td>
      <td class="num ${posClass(shownValue - shownBasis)}">${shownBasis > 0 ? fmtPct((shownValue - shownBasis) / shownBasis * 100) : '—'}</td>
      <td colspan="4"></td>
    </tr></tfoot></table>`;
}

const ACQ_LABEL = { single: 'Single', box: 'Pull z boxa', trade: 'Wymiana', gift: 'Prezent' };

/* Filtry zaawansowane (poza wyszukiwarką i statusem) — one liczą się do odznaki. */
const ADV_FILTERS = [
  { key: 'player', id: 'f-player', label: 'Zawodnik' },
  { key: 'product', id: 'f-product', label: 'Produkt' },
  { key: 'type', id: 'f-type', label: 'Typ' },
  { key: 'origin', id: 'f-origin', label: 'Źródło' }
];

function selectedLabel(id) {
  const sel = el(id);
  if (!sel || sel.selectedIndex < 0) return '';
  return sel.options[sel.selectedIndex].textContent.trim();
}

function activeAdvCount() {
  return ADV_FILTERS.filter(f => colFilters[f.key]).length;
}

/** Pigułki pokazują, co realnie zawęża widok — bez zaglądania w rozwinięty panel. */
function renderFilterChips() {
  const wrap = el('f-chips');
  const chips = [];
  if (colFilters.q.trim()) {
    chips.push({ key: 'q', label: 'Szukaj', value: colFilters.q.trim() });
  }
  if (colFilters.status !== 'active') {
    chips.push({ key: 'status', label: 'Status', value: selectedLabel('f-status') });
  }
  for (const f of ADV_FILTERS) {
    if (colFilters[f.key]) chips.push({ key: f.key, label: f.label, value: selectedLabel(f.id) });
  }

  const badge = el('f-badge');
  const n = activeAdvCount();
  badge.hidden = n === 0;
  badge.textContent = n;

  if (!chips.length) { wrap.hidden = true; wrap.innerHTML = ''; return; }
  wrap.hidden = false;
  wrap.innerHTML = `<span class="lbl">Filtry</span>` + chips.map(c => `
    <span class="cd-chip" title="${esc(c.label)}: ${esc(c.value)}">
      <span class="v">${esc(c.value)}</span>
      <button type="button" title="Usuń filtr" onclick="clearFilter('${c.key}')"><span class="material-symbols-outlined">close</span></button>
    </span>`).join('')
    + `<button type="button" class="clear-all" onclick="clearFilters()">Wyczyść wszystko</button>`;
}

function clearFilter(key) {
  if (key === 'q') { colFilters.q = ''; el('f-q').value = ''; }
  else if (key === 'status') { colFilters.status = 'active'; el('f-status').value = 'active'; }
  else {
    colFilters[key] = '';
    const f = ADV_FILTERS.find(x => x.key === key);
    if (f && el(f.id)) el(f.id).value = '';
  }
  renderCollection();
}

function clearFilters() {
  colFilters = { q: '', status: 'active', player: '', product: '', type: '', origin: '' };
  el('f-q').value = '';
  el('f-status').value = 'active';
  ADV_FILTERS.forEach(f => { if (el(f.id)) el(f.id).value = ''; });
  renderCollection();
}

function toggleAdvancedFilters(force) {
  const panel = el('f-advanced');
  const btn = el('f-toggle');
  const open = force === undefined ? panel.hidden : force;
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function sortCollection(key) {
  if (colSort.key === key) colSort.dir = colSort.dir === 'asc' ? 'desc' : 'asc';
  else { colSort.key = key; colSort.dir = key === 'name' || key === 'date' ? 'asc' : 'desc'; }
  renderCollection();
}

/* ============================================================
   BOXY I BREAKI
   ============================================================ */
const FORMAT_LABEL = {
  hobby: 'Hobby box', blaster: 'Blaster', mega: 'Mega box', tin: 'Tin',
  retail: 'Retail', case: 'Case', other: 'Inne'
};
const PURPOSE_LABEL = { rip: 'do otwarcia', flip: 'do odsprzedaży', undecided: 'bez decyzji' };

function renderBoxes() {
  const bs = M.breakStats, fs = M.flipStats;
  setKpi('b-pnl', bs.count ? fmtPLN0(bs.pnl, true) : '—',
    bs.count ? `zwrot ${fmtPLN0(bs.ret)} z ${fmtPLN0(bs.cost)}` : 'brak otwartych boxów', posClass(bs.pnl));
  setKpi('b-roi', fmtPct(bs.roi), bs.count ? `${nBoxes(bs.count)} otwarte` : '—', posClass(bs.roi));
  setKpi('b-hit', bs.count ? fmtPct(bs.hitRate, false, 0) : '—', bs.count ? `${bs.hits}/${bs.count} na plusie` : '—');
  setKpi('b-avg', bs.count ? fmtPLN0(bs.avgReturn) : '—',
    bs.count ? `mnożnik ${(bs.cost > 0 ? bs.ret / bs.cost : 0).toFixed(2)}×` : '—');
  setKpi('b-flip', fs.count ? fmtPLN0(fs.pnl, true) : '—',
    fs.count ? `${nBoxes(fs.count)}, ROI ${fmtPct(fs.roi)}` : 'brak flipów', posClass(fs.pnl));
  setKpi('b-sealed', String(M.sealed.length), M.sealed.length ? `wartość ${fmtPLN0(M.sealedValue)}` : 'nic nie leży');

  renderSealed();
  renderBreaks();
  renderProductEv();
  renderFlips();
}

function renderSealed() {
  const wrap = el('sealed-wrap');
  if (!M.sealed.length) {
    wrap.innerHTML = emptyBox('inventory_2', 'Brak sealed na stanie', 'Kupione i jeszcze nieotwarte boxy pojawią się tutaj — razem z licznikiem dni od zakupu.');
    return;
  }
  const rows = [...M.sealed].sort((a, b) => (a.date < b.date ? 1 : -1));
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Produkt</th><th>Format</th><th>Plan</th><th>Zakup</th>
      <th class="num">${vatOn() ? 'Koszt netto' : 'Koszt'}</th><th class="num">Waluta</th><th class="num">Dni</th><th style="width:170px"></th>
    </tr></thead>
    <tbody>${rows.map(b => {
      const old = (b.daysHeld || 0) > settings.sealedDays;
      return `<tr>
        <td><div class="cd-name"><span class="t">${esc(b.name)}</span><span class="s">${esc([b.brand, b.season, b.source].filter(Boolean).join(' · ') || '—')}</span></div></td>
        <td><span class="cd-status sealed">${FORMAT_LABEL[b.format] || b.format || '—'}</span></td>
        <td class="cd-muted">${PURPOSE_LABEL[b.purpose] || '—'}</td>
        <td class="cd-mono cd-nowrap">${fmtDate(b.date)}</td>
        <td class="num" title="${vatOn() ? `brutto ${fmtPLN(b.landedGross)} · ${esc((VAT_DOCS[b.vatDoc] || VAT_DOCS.unknown).label)}` : ''}">${fmtPLN0(b.landed)}${vatOn() ? ` <span class="cd-vat-doc ${b.vatDoc}">${esc((VAT_DOCS[b.vatDoc] || VAT_DOCS.unknown).short)}</span>` : ''}</td>
        <td class="num cd-muted">${b.currency && b.currency !== 'PLN' ? `${fmtNum(num(b.price), 2)} ${esc(b.currency)}` : '—'}</td>
        <td class="num ${old ? 'cd-warn' : ''}">${b.daysHeld == null ? '—' : b.daysHeld}</td>
        <td>
          <div class="row-actions">
            <button class="row-btn" title="Otwórz box" onclick="openBreakModal('${b.id}')" style="color:var(--cd-gold)"><span class="material-symbols-outlined">auto_awesome</span></button>
            <button class="row-btn" title="Sprzedaj sealed" onclick="openSell('box','${b.id}')" style="color:var(--tc-pos)"><span class="material-symbols-outlined">sell</span></button>
            <button class="row-btn" title="Edytuj" onclick="openBoxModal('${b.id}')"><span class="material-symbols-outlined">edit</span></button>
            <button class="row-btn danger" title="Usuń" onclick="deleteBox('${b.id}')"><span class="material-symbols-outlined">delete</span></button>
          </div>
        </td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr><td colspan="4">Razem</td><td class="num">${fmtPLN0(M.sealedValue)}</td><td colspan="3"></td></tr></tfoot>
  </table>`;
}

function renderBreaks() {
  const wrap = el('breaks-wrap');
  const opened = [...M.opened].sort((a, b) => ((a.openedDate || a.date) < (b.openedDate || b.date) ? 1 : -1));
  el('breaks-desc').textContent = opened.length
    ? `${nBoxes(opened.length)} · ${M.breakStats.hits} na plusie · ROI ${fmtPct(M.breakStats.roi)}`
    : 'jeszcze nic nie otwarte';
  if (!opened.length) {
    wrap.innerHTML = `<section class="tc-card" style="grid-column:1/-1">${emptyBox('auto_awesome', 'Brak breaków', 'Otwórz box z listy sealed — wpiszesz pully, a moduł policzy, ile realnie wyszło z tych pieniędzy.')}</section>`;
    return;
  }
  wrap.innerHTML = opened.map(b => {
    const cls = b.pnl > 0 ? 'win' : b.pnl < 0 ? 'loss' : '';
    const ratio = b.landed > 0 ? Math.min(1.6, b.ret / b.landed) : 0;
    const pulls = [...b.pulls].sort((a, c) => (c.sold ? c.net : c.marketValue) - (a.sold ? a.net : a.marketValue)).slice(0, 4);
    return `<article class="cd-break ${cls}">
      <div class="cd-break-head">
        <div>
          <div class="t">${esc(b.name)}</div>
          <div class="s">${esc([FORMAT_LABEL[b.format] || '', b.season, fmtDate(b.openedDate || b.date)].filter(Boolean).join(' · '))}</div>
        </div>
        <span class="cd-status opened">${b.multiple == null ? '—' : b.multiple.toFixed(2) + '×'}</span>
      </div>
      <div class="cd-break-body">
        <div class="cd-break-nums">
          <div class="cell"><div class="k">Koszt</div><div class="v">${fmtPLN0(b.landed)}</div></div>
          <div class="cell"><div class="k">Zwrot</div><div class="v">${fmtPLN0(b.ret)}</div></div>
          <div class="cell"><div class="k">Wynik</div><div class="v ${posClass(b.pnl)}">${fmtPLN0(b.pnl, true)}</div></div>
        </div>
        <div class="cd-break-bar">
          <i class="${b.pnl < 0 ? 'neg' : ''}" style="width:${Math.max(2, ratio / 1.6 * 100)}%"></i>
          <span class="mark" style="left:${100 / 1.6}%"></span>
        </div>
        <div class="cd-break-pulls">
          ${b.pulls.length ? pulls.map(c => `
            <div class="cd-break-pull" onclick="openCardDrawer('${c.id}')" style="cursor:pointer">
              <span class="material-symbols-outlined" style="font-size:14px;color:var(--tc-muted)">${c.sold ? 'sell' : 'style'}</span>
              <span>${esc(cardTitle(c))}</span>
              <span class="v">${fmtPLN0(c.sold ? c.net : c.marketValue)}</span>
            </div>`).join('')
            : '<div class="cd-break-pull cd-muted">Brak wpisanych kart z tego boxa</div>'}
          ${b.pulls.length > 4 ? `<div class="cd-break-pull cd-muted">+ ${b.pulls.length - 4} ${plural(b.pulls.length - 4, 'karta', 'karty', 'kart')}</div>` : ''}
          ${b.bulk > 0 ? `<div class="cd-break-pull"><span class="material-symbols-outlined" style="font-size:14px;color:var(--tc-muted)">layers</span><span>Bulk / reszta</span><span class="v">${fmtPLN0(b.bulk)}</span></div>` : ''}
        </div>
      </div>
      <div class="cd-break-foot">
        <button class="btn-small" onclick="openBreakModal('${b.id}')"><span class="material-symbols-outlined">edit</span>Popraw pully</button>
        <button class="btn-small ghost" onclick="openBoxModal('${b.id}')">Dane boxa</button>
        ${b.pulls.length ? '' : `<button class="btn-small ghost" onclick="reopenBox('${b.id}')" title="Cofnij do sealed — box wróci na stan jako nieotwarty"><span class="material-symbols-outlined">undo</span>Cofnij otwarcie</button>`}
        <button class="btn-small ghost" onclick="deleteBox('${b.id}')" style="margin-left:auto;color:var(--tc-neg)"><span class="material-symbols-outlined">delete</span>Usuń box</button>
      </div>
    </article>`;
  }).join('');
}

function renderProductEv() {
  const wrap = el('product-ev-wrap');
  if (!M.opened.length) {
    wrap.innerHTML = emptyBox('analytics', 'Za mało breaków', 'Po kilku otwartych boxach zobaczysz tu, który produkt realnie zwraca więcej niż kosztuje.');
    return;
  }
  const byProduct = groupBy(M.opened, b => b.name || 'Bez nazwy');
  const rows = [...byProduct.entries()].map(([name, list]) => {
    const cost = sum(list, b => b.landed);
    const ret = sum(list, b => b.ret);
    const rois = list.map(b => b.roi).filter(v => v != null);
    return {
      name, n: list.length, cost, ret, pnl: ret - cost,
      roi: cost > 0 ? (ret - cost) / cost * 100 : null,
      hit: list.filter(b => b.pnl > 0).length,
      best: rois.length ? Math.max(...rois) : null,
      worst: rois.length ? Math.min(...rois) : null,
      avgCost: cost / list.length,
      avgRet: ret / list.length
    };
  }).sort((a, b) => b.pnl - a.pnl);

  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Produkt</th><th class="num">Boxów</th><th class="num">Śr. koszt</th><th class="num">Śr. zwrot</th>
      <th class="num">Mnożnik</th><th class="num">Wynik</th><th class="num">ROI</th><th class="num">Trafione</th><th class="num">Najlepszy / najgorszy</th>
    </tr></thead>
    <tbody>${rows.map(r => `
      <tr>
        <td><strong>${esc(r.name)}</strong></td>
        <td class="num">${r.n}</td>
        <td class="num">${fmtPLN0(r.avgCost)}</td>
        <td class="num">${fmtPLN0(r.avgRet)}</td>
        <td class="num">${r.cost > 0 ? (r.ret / r.cost).toFixed(2) + '×' : '—'}</td>
        <td class="num ${posClass(r.pnl)}">${fmtPLN0(r.pnl, true)}</td>
        <td class="num ${posClass(r.roi)}">${fmtPct(r.roi)}</td>
        <td class="num">${r.hit}/${r.n}</td>
        <td class="num cd-muted">${fmtPct(r.best)} / ${fmtPct(r.worst)}</td>
      </tr>`).join('')}</tbody>
    <tfoot><tr>
      <td>Razem</td><td class="num">${M.opened.length}</td>
      <td class="num">${fmtPLN0(M.breakStats.avgCost)}</td>
      <td class="num">${fmtPLN0(M.breakStats.avgReturn)}</td>
      <td class="num">${M.breakStats.cost > 0 ? (M.breakStats.ret / M.breakStats.cost).toFixed(2) + '×' : '—'}</td>
      <td class="num ${posClass(M.breakStats.pnl)}">${fmtPLN0(M.breakStats.pnl, true)}</td>
      <td class="num ${posClass(M.breakStats.roi)}">${fmtPct(M.breakStats.roi)}</td>
      <td class="num">${M.breakStats.hits}/${M.opened.length}</td><td></td>
    </tr></tfoot></table>`;
}

function renderFlips() {
  const wrap = el('flips-wrap');
  if (!M.flipped.length) {
    wrap.innerHTML = emptyBox('local_shipping', 'Brak flipów', 'Kupujesz sealed taniej za granicą i sprzedajesz w PL? Zaznacz box jako sprzedany, a rozliczenie marży pojawi się tutaj.');
    return;
  }
  const rows = [...M.flipped].sort((a, b) => (a.sale.date < b.sale.date ? 1 : -1));
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Produkt</th><th>Kupno</th><th>Sprzedaż</th><th class="num">Koszt</th>
      <th class="num">Netto</th><th class="num">Wynik</th><th class="num">ROI</th><th class="num">Dni</th><th style="width:80px"></th>
    </tr></thead>
    <tbody>${rows.map(b => `
      <tr>
        <td><div class="cd-name"><span class="t">${esc(b.name)}</span><span class="s">${esc([b.source, b.sale.channel].filter(Boolean).join(' → ') || '—')}</span></div></td>
        <td class="cd-mono cd-nowrap">${fmtDate(b.date)}</td>
        <td class="cd-mono cd-nowrap">${fmtDate(b.sale.date)}</td>
        <td class="num">${fmtPLN0(b.landed)}</td>
        <td class="num">${fmtPLN0(b.flipNet - b.vatOut)}${b.vatOut > 0.005 ? ` <small class="cd-muted" title="VAT należny">−${fmtPLN0(b.vatOut)} VAT</small>` : ''}</td>
        <td class="num ${posClass(b.pnl)}">${fmtPLN0(b.pnl, true)}</td>
        <td class="num ${posClass(b.roi)}">${fmtPct(b.roi)}</td>
        <td class="num">${b.daysHeld == null ? '—' : b.daysHeld}</td>
        <td><div class="row-actions">
          <button class="row-btn" title="Edytuj" onclick="openBoxModal('${b.id}')"><span class="material-symbols-outlined">edit</span></button>
          <button class="row-btn danger" title="Usuń" onclick="deleteBox('${b.id}')"><span class="material-symbols-outlined">delete</span></button>
        </div></td>
      </tr>`).join('')}</tbody>
    <tfoot><tr>
      <td colspan="3">Razem</td>
      <td class="num">${fmtPLN0(M.flipStats.cost)}</td>
      <td class="num">${fmtPLN0(sum(M.flipped, b => b.flipNet - b.vatOut))}</td>
      <td class="num ${posClass(M.flipStats.pnl)}">${fmtPLN0(M.flipStats.pnl, true)}</td>
      <td class="num ${posClass(M.flipStats.roi)}">${fmtPct(M.flipStats.roi)}</td>
      <td colspan="2"></td>
    </tr></tfoot></table>`;
}

/* ============================================================
   SPRZEDAŻ
   ============================================================ */
function renderSales() {
  setKpi('s-pnl', fmtPLN0(sum(M.sales, s => s.pnl), true), `${M.deals.length} ${plural(M.deals.length, 'transakcja', 'transakcje', 'transakcji')}${M.returns.length ? ` · ${M.returns.length} ${plural(M.returns.length, 'zwrot', 'zwroty', 'zwrotów')}` : ''}`, posClass(sum(M.sales, s => s.pnl)));
  setKpi('s-gross', fmtPLN0(M.grossSales), M.vatOutTotal > 0.005 ? `w tym VAT należny ${fmtPLN0(M.vatOutTotal)}` : 'przed prowizjami i wysyłką');
  setKpi('s-fees', fmtPLN0(M.feesTotal), M.grossSales > 0 ? `${fmtPct(M.feesTotal / M.grossSales * 100, false)} przychodu` : '—');
  setKpi('s-margin', fmtPct(M.marginPct), `cel ${settings.targetMargin}%`, M.marginPct != null && M.marginPct >= settings.targetMargin ? 'pos' : M.marginPct != null ? 'warn' : '');
  setKpi('s-wr', fmtPct(M.winRate, false, 0), `${M.wins}/${M.deals.length} ze zyskiem`);
  const stoBase = M.deals.length + M.held.length;
  setKpi('s-sto', stoBase ? fmtPct(M.deals.length / stoBase * 100, false, 0) : '—', 'udział sprzedanych w całej bazie');

  renderListed();
  renderSalesTable();
  renderAccountingReport();
  renderChannelAnalysis();
  renderTaxPanel();
}

function renderListed() {
  const wrap = el('listed-wrap');
  if (!M.listed.length) {
    wrap.innerHTML = emptyBox('storefront', 'Nic nie wystawione', 'Oznacz kartę jako wystawioną, żeby pilnować wieku ogłoszenia i oczekiwanego wpływu netto.');
    return;
  }
  const rows = [...M.listed].sort((a, b) => ((a.listing && a.listing.date) < (b.listing && b.listing.date) ? -1 : 1));
  const expected = sum(rows, c => expectedNet(c));
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Karta</th><th>Kanał</th><th class="num">Cena</th><th class="num">Oczek. netto</th>
      <th class="num">Wycena</th><th class="num">Marża</th><th class="num">Wisi</th><th style="width:132px"></th>
    </tr></thead>
    <tbody>${rows.map(c => {
      const net = expectedNet(c);
      const margin = c.basis > 0 ? (net - c.basis) / c.basis * 100 : null;
      const age = c.listing ? daysSince(c.listing.date) : null;
      const old = age != null && age > settings.listingDays;
      return `<tr>
        <td onclick="openCardDrawer('${c.id}')" style="cursor:pointer"><div class="cd-name"><span class="t">${esc(cardTitle(c))}</span><span class="s">${esc(cardSubtitle(c) || '—')}</span></div></td>
        <td>${esc((c.listing && c.listing.channel) || '—')}</td>
        <td class="num">${fmtPLN0(c.listing && c.listing.price)}</td>
        <td class="num">${fmtPLN0(net)}</td>
        <td class="num cd-muted">${fmtPLN0(c.marketValue)}</td>
        <td class="num ${posClass(margin)}">${fmtPct(margin)}</td>
        <td class="num ${old ? 'cd-warn' : ''}">${age == null ? '—' : nDays(age)}</td>
        <td><div class="row-actions">
          <button class="row-btn" title="Sprzedane" onclick="openSell('card','${c.id}')" style="color:var(--tc-pos)"><span class="material-symbols-outlined">check_circle</span></button>
          <button class="row-btn" title="Zmień ogłoszenie" onclick="openListModal('${c.id}')"><span class="material-symbols-outlined">edit</span></button>
          <button class="row-btn" title="Zdejmij" onclick="unlistCard('${c.id}')"><span class="material-symbols-outlined">undo</span></button>
        </div></td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr><td colspan="3">Razem oczekiwane</td><td class="num">${fmtPLN0(expected)}</td><td colspan="4"></td></tr></tfoot></table>`;
}

function expectedNet(c) {
  if (!c.listing) return 0;
  const ch = settings.channels.find(x => x.name === c.listing.channel);
  const fee = ch ? num(ch.fee) : 0;
  const vat = vatOn() ? outputVat(c.vatScheme, num(c.listing.price), c.vatCost) : 0;
  return num(c.listing.price) * (1 - fee / 100) - vat;
}

/**
 * Cena brutto, przy której po prowizji kanału i VAT należnym zostaje `target`.
 *   23% od całości:  brutto · (1 − prowizja) − brutto · r/(100+r) = target
 *   VAT-marża:       brutto · (1 − prowizja) − (brutto − koszt) · r/(100+r) = target
 * Bez VAT wzór sprowadza się do starego target / (1 − prowizja).
 */
function breakEvenGross(target, feePct, scheme, purchaseCost) {
  const f = 1 - num(feePct) / 100;
  if (!vatOn() || scheme === 'zero') return f > 0 ? target / f : 0;
  const k = vatRate() / (100 + vatRate());
  if (scheme === 'margin') {
    const g = (target - k * purchaseCost) / (f - k);
    /* Poniżej ceny zakupu marża jest zerowa, więc VAT też — wtedy wystarczy wzór bez VAT. */
    return g < purchaseCost ? target / f : g;
  }
  return f - k > 0 ? target / (f - k) : 0;
}

function filteredSales() {
  const f = saleFilters;
  const t = today();
  return M.sales.filter(s => {
    if (f.channel && s.channel !== f.channel) return false;
    if (f.kind === 'ret') { if (!s.returned && !s.isReturn) return false; }
    else if (f.kind && s.kind !== f.kind) return false;
    if (f.period === 'ytd' && s.date.slice(0, 4) !== t.slice(0, 4)) return false;
    if (f.period !== 'all' && f.period !== 'ytd') {
      const d = daysBetween(s.date, t);
      if (d == null || d > Number(f.period)) return false;
    }
    return true;
  });
}

function renderSalesTable() {
  const rows = filteredSales();
  el('f-sale-count').textContent = `${rows.length} / ${M.sales.length}`;
  renderReturns();
  const wrap = el('sales-wrap');
  if (!rows.length) {
    wrap.innerHTML = emptyBox('receipt', 'Brak sprzedaży', M.sales.length ? 'Zmień filtry — transakcje są, ale nie w tym zakresie.' : 'Po pierwszej sprzedaży pojawi się tu pełne rozliczenie: brutto, prowizje, netto i ROI.');
    return;
  }
  const showVat = vatOn();
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Data</th><th>Pozycja</th><th>Kanał</th><th class="num">Brutto</th><th class="num">Koszty transakcji</th>
      ${showVat ? '<th class="num">VAT</th>' : ''}<th class="num">${showVat ? 'Netto po VAT' : 'Netto'}</th><th class="num">Baza</th><th class="num">P&L</th><th class="num">ROI</th><th class="num">Marża</th><th class="num">Dni</th><th></th>
    </tr></thead>
    <tbody>${rows.map(s => `
      <tr class="${[s.kind === 'card' ? 'clickable' : '', s.returned ? 'cd-row-returned' : '', s.isReturn ? 'cd-row-return' : ''].join(' ')}" ${s.kind === 'card' ? `onclick="openCardDrawer('${s.id}')"` : ''}>
        <td class="cd-mono cd-nowrap">${fmtDate(s.date)}</td>
        <td><div class="cd-name"><span class="t">${s.isReturn ? 'Zwrot: ' : ''}${esc(s.name)}${s.returned ? ' <span class="cd-ret-tag">zwrócona</span>' : ''}</span><span class="s">${s.isReturn ? `sprzedaż z ${fmtDate(s.sale.date)} · pozycja wróciła na stan` : s.returned ? `zwrot ${fmtDate(s.ret.date)}` : s.kind === 'box' ? 'sealed box' : esc(cardSubtitle(s.ref) || 'karta')}</span></div></td>
        <td>${esc(s.channel)}</td>
        <td class="num">${fmtPLN0(s.gross)}</td>
        <td class="num cd-neg">${fmtPLN0(-s.fees)}</td>
        ${showVat ? `<td class="num ${s.vat > 0 ? 'cd-neg' : 'cd-muted'}" title="${s.vatIn ? esc(VAT_SCHEMES[s.scheme]) : 'sprzedaż sprzed rejestracji VAT'}">${s.vatIn ? `${fmtPLN0(-s.vat)}${s.scheme === 'margin' ? ' <small>M</small>' : ''}` : '—'}</td>` : ''}
        <td class="num">${fmtPLN0(s.net - s.vat)}</td>
        <td class="num cd-muted">${fmtPLN0(s.basis)}</td>
        <td class="num ${posClass(s.pnl)}">${fmtPLN0(s.pnl, true)}</td>
        <td class="num ${posClass(s.roi)}">${fmtPct(s.roi)}</td>
        <td class="num ${posClass(s.margin)}">${fmtPct(s.margin)}</td>
        <td class="num">${s.days == null ? '—' : s.days}</td>
        <td>${saleRowActions(s)}</td>
      </tr>`).join('')}</tbody>
    <tfoot><tr>
      <td colspan="3">Razem (widok)</td>
      <td class="num">${fmtPLN0(sum(rows, s => s.gross))}</td>
      <td class="num cd-neg">${fmtPLN0(-sum(rows, s => s.fees))}</td>
      ${showVat ? `<td class="num cd-neg">${fmtPLN0(-sum(rows, s => s.vat))}</td>` : ''}
      <td class="num">${fmtPLN0(sum(rows, s => s.net - s.vat))}</td>
      <td class="num">${fmtPLN0(sum(rows, s => s.basis))}</td>
      <td class="num ${posClass(sum(rows, s => s.pnl))}">${fmtPLN0(sum(rows, s => s.pnl), true)}</td>
      <td class="num">${sum(rows, s => s.basis) > 0 ? fmtPct(sum(rows, s => s.pnl) / sum(rows, s => s.basis) * 100) : '—'}</td>
      <td colspan="3"></td>
    </tr></tfoot></table>`;
}

function saleRowActions(s) {
  if (s.returned) return '';
  if (s.isReturn) {
    return `<div class="row-actions"><button class="row-btn" title="Cofnij zwrot" onclick="event.stopPropagation();undoReturn('${s.kind}','${s.id}','${s.retId}')"><span class="material-symbols-outlined">undo</span></button></div>`;
  }
  return `<div class="row-actions">
    <button class="row-btn" title="Edytuj sprzedaż" onclick="event.stopPropagation();openEditSale('${s.kind}','${s.id}')"><span class="material-symbols-outlined">edit</span></button>
    <button class="row-btn" title="Zaksięguj zwrot" onclick="event.stopPropagation();openReturn('${s.kind}','${s.id}')"><span class="material-symbols-outlined">assignment_return</span></button>
  </div>`;
}

/* ============================================================
   Zwroty
   ============================================================ */
function renderReturns() {
  const wrap = el('returns-wrap');
  if (!wrap) return;
  const list = M.returns;
  el('returns-desc').textContent = list.length
    ? `${list.length} ${plural(list.length, 'zwrot', 'zwroty', 'zwrotów')} · kosztowały ${fmtPLN0(-sum(list, x => Math.min(0, x.cash)))}`
    : 'Pozycja wraca na stan, sprzedaż zostaje w historii jako zwrócona';
  if (!list.length) {
    wrap.innerHTML = emptyBox('assignment_return', 'Brak zwrotów', 'Zwrot księgujesz ikoną przy sprzedaży w historii poniżej. Karta wraca do kolekcji, box do sealed — gotowe do ponownej sprzedaży.');
    return;
  }
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Zwrot</th><th>Pozycja</th><th>Kanał</th><th>Sprzedana</th><th class="num">Netto ze sprzedaży</th><th class="num">Oddane kupującemu</th>
      <th class="num">Prowizja wróciła</th><th class="num">Wysyłka zwrotna</th><th class="num">Bilans</th><th>Status teraz</th><th style="width:60px"></th>
    </tr></thead>
    <tbody>${list.map(x => {
      const it = x.item;
      const status = x.kind === 'box'
        ? (it.status === 'sold' ? 'sprzedany ponownie' : it.status === 'opened' ? 'otwarty' : 'sealed na stanie')
        : (it.sold ? 'sprzedana ponownie' : STATUS_LABEL[it.status || 'held'] || 'na stanie');
      const latest = (it.returns || [])[it.returns.length - 1];
      const canUndo = latest && latest.id === x.r.id && !it.sale && (x.kind === 'card' || it.status === 'sealed');
      return `<tr ${x.kind === 'card' ? `class="clickable" onclick="openCardDrawer('${it.id}')"` : ''}>
        <td class="cd-mono cd-nowrap">${fmtDate(x.r.date)}</td>
        <td><div class="cd-name"><span class="t">${esc(x.name)}</span><span class="s">${x.kind === 'box' ? 'sealed box' : 'karta'}${x.r.note ? ` · ${esc(x.r.note)}` : ''}</span></div></td>
        <td>${esc(x.r.sale.channel || '—')}</td>
        <td class="cd-mono cd-nowrap">${fmtDate(x.r.sale.date)}</td>
        <td class="num">${fmtPLN0(x.net)}</td>
        <td class="num cd-neg">${fmtPLN0(-x.refund)}</td>
        <td class="num">${x.feeBack ? fmtPLN0(x.feeBack) : '—'}</td>
        <td class="num cd-neg">${x.shipping ? fmtPLN0(-x.shipping) : '—'}</td>
        <td class="num ${posClass(x.cash)}"><strong>${fmtPLN0(x.cash, true)}</strong></td>
        <td>${status}</td>
        <td><div class="row-actions">${canUndo ? `<button class="row-btn" title="Cofnij zwrot" onclick="event.stopPropagation();undoReturn('${x.kind}','${it.id}','${x.r.id}')"><span class="material-symbols-outlined">undo</span></button>` : ''}</div></td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr>
      <td colspan="4">Razem</td>
      <td class="num">${fmtPLN0(sum(list, x => x.net))}</td>
      <td class="num">${fmtPLN0(-sum(list, x => x.refund))}</td>
      <td class="num">${fmtPLN0(sum(list, x => x.feeBack))}</td>
      <td class="num">${fmtPLN0(-sum(list, x => x.shipping))}</td>
      <td class="num ${posClass(M.returnsCash)}">${fmtPLN0(M.returnsCash, true)}</td>
      <td colspan="2"></td>
    </tr></tfoot></table>`;
}

function returnTargetRef(kind, id) {
  return kind === 'card' ? state.cards.find(c => c.id === id) : state.boxes.find(b => b.id === id);
}

function openReturn(kind, id) {
  const ref = returnTargetRef(kind, id);
  if (!ref || !ref.sale) return;
  editing.returnTarget = { kind, id };
  const sale = ref.sale;
  const name = kind === 'card' ? cardTitle(ref) : `[SEALED] ${ref.name}`;
  el('rf-summary').innerHTML = `<strong>${esc(name)}</strong> — sprzedana ${fmtDate(sale.date)} na ${esc(sale.channel || '—')} za ${fmtPLN(saleGross(sale))}
    (netto ${fmtPLN(saleNet(sale))}).`;
  setVal('rf-date', today() < sale.date ? sale.date : today());
  setVal('rf-refund', saleGross(sale).toFixed(2));
  setVal('rf-shipping', '');
  setVal('rf-note', '');
  setChecked('rf-fee-back', saleCommission(sale) > 0.005);
  el('rf-fee-label').textContent = `Platforma oddała prowizję (${fmtPLN(saleCommission(sale))})`;
  el('rf-relist-wrap').style.display = kind === 'card' ? '' : 'none';
  el('rf-relist-label').textContent = `Wystaw od razu ponownie — ${sale.channel || 'ten sam kanał'}, ${fmtPLN0(saleGross(sale))}`;
  setChecked('rf-relist', false);
  el('rf-back').textContent = kind === 'card' ? 'Karta wraca do kolekcji' : 'Box wraca do sealed na stanie';
  updateReturnCalc();
  openModal('return-modal');
}

function readReturnForm() {
  return {
    date: getVal('rf-date') || today(),
    refund: num(getVal('rf-refund')),
    shipping: num(getVal('rf-shipping')),
    feeBack: isChecked('rf-fee-back'),
    note: getVal('rf-note').trim()
  };
}

function updateReturnCalc() {
  const t = editing.returnTarget;
  const ref = t && returnTargetRef(t.kind, t.id);
  if (!ref || !ref.sale) return;
  const x = returnCalc({ ...readReturnForm(), sale: ref.sale });
  el('rf-calc').innerHTML = `
    <div class="cell"><div class="k">Netto ze sprzedaży</div><div class="v">${fmtPLN(x.net)}</div></div>
    <div class="cell"><div class="k">Oddane kupującemu</div><div class="v neg">${fmtPLN(-x.refund)}</div></div>
    <div class="cell"><div class="k">Prowizja wraca</div><div class="v">${fmtPLN(x.feeBack)}</div></div>
    <div class="cell"><div class="k">Wysyłka zwrotna</div><div class="v neg">${fmtPLN(-x.shipping)}</div></div>
    <div class="cell"><div class="k">Bilans sprzedaży i zwrotu</div><div class="v ${posClass(x.cash)}">${fmtPLN(x.cash, true)}</div></div>`;
}

function saveReturn() {
  const t = editing.returnTarget;
  const ref = t && returnTargetRef(t.kind, t.id);
  if (!ref || !ref.sale) { toast('Nie ma sprzedaży do zwrotu', 'err'); return; }
  const f = readReturnForm();
  if (f.date < ref.sale.date) { toast('Zwrot nie może być przed datą sprzedaży', 'err'); return; }
  if (f.refund < 0 || f.shipping < 0) { toast('Kwoty nie mogą być ujemne', 'err'); return; }
  /* Baza kosztowa z chwili zwrotu — zamrożona, żeby korekta w historii się nie ruszała. */
  const basis = t.kind === 'card' ? (M.byId.get(ref.id) || {}).basis || 0 : boxLanded(ref);
  const sale = ref.sale;
  const r = { id: uid('ret'), date: f.date, refund: f.refund, shipping: f.shipping, feeBack: f.feeBack, note: f.note, basis, sale };
  ref.returns = [...(ref.returns || []), r];
  ref.sale = null;
  if (t.kind === 'card') {
    const relist = isChecked('rf-relist');
    ref.status = relist ? 'listed' : 'held';
    ref.listing = relist ? { date: f.date, price: saleGross(sale), channel: sale.channel || '' } : null;
  } else {
    ref.status = 'sealed';
  }
  saveState();
  renderAll();
  closeModal('return-modal');
  const x = returnCalc(r);
  toast(`Zwrot zaksięgowany — ${t.kind === 'card' ? 'karta wróciła do kolekcji' : 'box wrócił do sealed'}. Bilans ${fmtPLN0(x.cash, true)}`, x.cash >= 0 ? 'ok' : 'err');
}

function undoReturn(kind, id, retId) {
  const ref = returnTargetRef(kind, id);
  if (!ref || !ref.returns) return;
  const r = ref.returns[ref.returns.length - 1];
  if (!r || r.id !== retId) { toast('Cofnąć można tylko ostatni zwrot tej pozycji', 'err'); return; }
  if (ref.sale || (kind === 'box' && ref.status !== 'sealed')) { toast('Pozycja poszła już dalej (sprzedana lub otwarta) — najpierw cofnij tamto zdarzenie', 'err'); return; }
  if (!confirm('Cofnąć zwrot? Sprzedaż wróci do historii jako zamknięta, a pozycja zniknie ze stanu.')) return;
  ref.returns = ref.returns.slice(0, -1);
  if (!ref.returns.length) delete ref.returns;
  ref.sale = r.sale;
  ref.status = 'sold';
  if (kind === 'card') ref.listing = null;
  saveState();
  renderAll();
  toast('Zwrot cofnięty', 'ok');
}

function saleAccountingAmount(sale) {
  return Math.max(0, saleGross(sale) - num(sale.refund) * fxFor(sale.currency, sale.fx));
}

/** Wiersze DW. Od rejestracji VAT przychodem do ryczałtu jest kwota netto — VAT należny
    odejmujemy proporcjonalnie, bo podstawa VAT obejmuje też dopłatę kupującego do wysyłki. */
function accountingSales(month) {
  return M.sales.filter(s => s.date && s.date.slice(0, 7) === month && !s.sale.invoiced)
    .map(s => {
      /* Zwrot koryguje przychód w dniu zwrotu — o to, co realnie oddano za towar,
         nie więcej niż wcześniej trafiło do DW. Od rejestracji VAT przychodem jest netto. */
      const gross = s.isReturn ? -Math.min(num(s.ret.refund), saleAccountingAmount(s.sale)) : saleAccountingAmount(s.sale);
      const vat = s.vatIn && s.taxable > 0 ? Math.abs(s.vat) * gross / s.taxable : 0;
      return { ...s, accountingGross: gross, accountingVat: vat, accounting: gross - vat, orderId: s.sale.orderId || '', name: s.isReturn ? `Zwrot: ${s.name}` : s.name };
    })
    .filter(s => Math.abs(s.accountingGross) > 0.005);
}

function renderAccountingReport() {
  const month = getVal('accounting-month') || today().slice(0, 7);
  const rows = accountingSales(month);
  const days = [...groupBy(rows, s => s.date).entries()].sort(([a], [b]) => a.localeCompare(b));
  const withVat = rows.some(s => s.vatIn);
  el('accounting-summary').textContent = `${rows.length} ${plural(rows.length, 'sprzedaż', 'sprzedaże', 'sprzedaży')} bez faktury · ${fmtPLN(sum(rows, s => s.accounting))} ${withVat ? 'netto ' : ''}do DW`;
  const note = el('accounting-note');
  if (note) note.innerHTML = vatOn()
    ? `<strong>Zasada raportu:</strong> kwota zapłacona za towar przed prowizją platformy, pomniejszona o zwroty. Od ${fmtDate(vatFrom())} przychodem do ryczałtu jest <strong>kwota netto</strong> — bez VAT należnego (23% od całości albo od marży). Sprzedaże z fakturą są wykluczane. Każdy dzień tworzy osobny DW ze stawką ryczałtu 3%.`
    : '<strong>Zasada raportu:</strong> kwota zapłacona za towar przed prowizją platformy, pomniejszona o zwroty. Sprzedaże oznaczone jako zafakturowane są wykluczane. Każdy dzień tworzy osobny DW ze stawką ryczałtu 3%.';
  el('accounting-wrap').innerHTML = days.length ? `<table class="tc-tbl"><thead><tr><th>Dokument ING</th><th>Rozbicie kanałów</th>${withVat ? '<th class="num">Brutto</th><th class="num">VAT</th>' : ''}<th class="num">Przychód 3%</th></tr></thead><tbody>${days.map(([date, list]) => {
    const channels = [...groupBy(list, s => s.channel).entries()].map(([name, sales]) => `${esc(name)} ${fmtPLN(sum(sales, s => s.accounting))}`).join(' · ');
    return `<tr><td><div class="cd-name"><span class="t">DW/${date.replaceAll('-', '/')} — Sprzedaż kart kolekcjonerskich online</span><span class="s">${list.length} ${plural(list.length, 'transakcja', 'transakcje', 'transakcji')}</span></div></td><td>${channels}</td>${withVat ? `<td class="num cd-muted">${fmtPLN(sum(list, s => s.accountingGross))}</td><td class="num cd-neg">${fmtPLN(-sum(list, s => s.accountingVat))}</td>` : ''}<td class="num"><strong>${fmtPLN(sum(list, s => s.accounting))}</strong></td></tr>`;
  }).join('')}</tbody><tfoot><tr><td colspan="2">Razem miesiąc</td>${withVat ? `<td class="num">${fmtPLN(sum(rows, s => s.accountingGross))}</td><td class="num cd-neg">${fmtPLN(-sum(rows, s => s.accountingVat))}</td>` : ''}<td class="num">${fmtPLN(sum(rows, s => s.accounting))}</td></tr></tfoot></table>` : emptyBox('receipt_long', 'Brak sprzedaży do raportu', 'Sprzedaże z fakturą są celowo pomijane, aby nie księgować przychodu podwójnie.');
}

function exportAccountingReport() {
  const month = getVal('accounting-month') || today().slice(0, 7);
  const rows = accountingSales(month);
  const head = ['data', 'dokument_ing', 'platforma', 'id_zamowienia', 'produkt', 'sprzedaz_klienta_pln', 'zwrot_pln', 'vat_nalezny_pln', 'procedura_vat', 'kwota_do_dw_pln', 'stawka_ryczaltu'];
  const data = rows.map(s => [s.date, `DW/${s.date.replaceAll('-', '/')}`, s.channel, s.orderId, s.name, (s.isReturn ? 0 : s.gross).toFixed(2), (s.isReturn ? -s.accountingGross : s.gross - s.accountingGross).toFixed(2), s.accountingVat.toFixed(2), s.vatIn ? (s.scheme === 'margin' ? 'marża' : s.scheme === 'zero' ? '0%/zw' : '23%') : 'przed VAT', s.accounting.toFixed(2), '3%']);
  download(`raport_ksiegowy_${month}.csv`, [head, ...data].map(r => r.map(csvCell).join(';')).join('\n'));
  toast('Raport księgowy pobrany', 'ok');
}

function channelStats() {
  const byChannel = groupBy(M.sales, s => s.channel || '—');
  return [...byChannel.entries()].map(([name, list]) => {
    const gross = sum(list, s => s.gross);
    const pnl = sum(list, s => s.pnl);
    const daysList = list.filter(s => s.days != null).map(s => s.days);
    return {
      name, n: sum(list, s => s.qty), gross, fees: sum(list, s => s.fees), net: sum(list, s => s.net),
      pnl, margin: gross > 0 ? pnl / gross * 100 : null,
      feePct: gross > 0 ? sum(list, s => s.fees) / gross * 100 : null,
      avgDays: daysList.length ? sum(daysList) / daysList.length : null
    };
  }).sort((a, b) => b.pnl - a.pnl);
}

function renderChannelAnalysis() {
  const rows = channelStats();
  const wrap = el('channel-rank');
  if (!rows.length) {
    wrap.innerHTML = emptyBox('hub', 'Brak danych o kanałach', 'Po kilku sprzedażach zobaczysz, gdzie prowizje zjadają najwięcej marży.');
    renderChart('chart-channel', null);
    return;
  }
  const max = Math.max(...rows.map(r => Math.abs(r.pnl)), 1);
  wrap.innerHTML = `<div class="cd-rank">${rows.map(r => `
    <div class="cd-rank-row center">
      <div class="t">${esc(r.name)}<small>${r.n} ${plural(r.n, 'transakcja', 'transakcje', 'transakcji')} · prowizje ${fmtPct(r.feePct, false)} · ${r.avgDays == null ? '—' : Math.round(r.avgDays) + ' dni'}</small></div>
      <div class="bar"><i class="${r.pnl < 0 ? 'neg' : 'pos'}" style="width:${Math.abs(r.pnl) / max * 50}%"></i></div>
      <div class="v ${posClass(r.pnl)}">${fmtPLN0(r.pnl, true)}</div>
      <div class="r">${fmtPct(r.margin)}</div>
    </div>`).join('')}</div>`;

  renderChart('chart-channel', {
    type: 'bar',
    data: {
      labels: rows.map(r => r.name),
      datasets: [{ data: rows.map(r => r.margin == null ? 0 : r.margin), backgroundColor: rows.map(r => (r.margin || 0) >= 0 ? '#0b8a4a' : '#c0362c'), borderRadius: 5, maxBarThickness: 34 }]
    },
    options: {
      indexAxis: 'y', maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      plugins: { legend: { display: false }, tooltip: { ...TOOLTIP, callbacks: { label: c => `marża ${fmtPct(c.parsed.x)}` } } },
      scales: { x: axisPct(), y: axisCat() }
    }
  });
}

/* ============================================================
   GRADING
   ============================================================ */
function renderGrading() {
  setKpi('g-pnl', M.gradedReturned.length ? fmtPLN0(M.gradingPnl, true) : '—',
    M.gradedReturned.length ? `${M.gradedReturned.length} ${plural(M.gradedReturned.length, 'wysyłka rozliczona', 'wysyłki rozliczone', 'wysyłek rozliczonych')}` : 'brak rozliczonych', posClass(M.gradingPnl));
  setKpi('g-cost', fmtPLN0(M.gradingSpend), `${sum(M.gradings, g => (g.cardIds || []).length)} ${plural(sum(M.gradings, g => (g.cardIds || []).length), 'karta', 'karty', 'kart')}`);
  setKpi('g-uplift', M.gradedReturned.length ? fmtPLN0(M.gradingUplift, true) : '—', 'wzrost wartości po ocenie', posClass(M.gradingUplift));
  const open = M.gradings.filter(g => g.status !== 'returned');
  setKpi('g-open', String(sum(open, g => (g.cardIds || []).length)), open.length ? `${open.length} ${plural(open.length, 'wysyłka', 'wysyłki', 'wysyłek')} w toku` : 'nic nie wysłane');
  setKpi('g-avg', M.avgGrade == null ? '—' : M.avgGrade.toFixed(2), 'średnia ocena');
  setKpi('g-gem', M.gemRate == null ? '—' : fmtPct(M.gemRate, false, 0), 'udział ocen 10');

  const wrap = el('grading-wrap');
  if (!M.gradings.length) {
    wrap.innerHTML = emptyBox('workspace_premium', 'Brak wysyłek', 'Grading potrafi podnieść wartość karty kilkukrotnie, ale kosztuje i trwa. Zapisuj wysyłki, żeby wiedzieć, czy się opłaca.');
    return;
  }
  const rows = [...M.gradings].sort((a, b) => (a.date < b.date ? 1 : -1));
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Firma</th><th>Poziom</th><th>Wysłano</th><th class="num">Kart</th><th class="num">Koszt</th>
      <th class="num">Wartość przed</th><th class="num">Wartość po</th><th class="num">Wynik</th><th class="num">Dni</th><th>Status</th><th style="width:100px"></th>
    </tr></thead>
    <tbody>${rows.map(g => `
      <tr>
        <td><span class="cd-grade ${String(g.company).toLowerCase()}">${esc(g.company)}</span></td>
        <td>${esc(g.tier || '—')}</td>
        <td class="cd-mono cd-nowrap">${fmtDate(g.date)}</td>
        <td class="num">${(g.cardIds || []).length}</td>
        <td class="num">${fmtPLN0(g.total)}</td>
        <td class="num cd-muted">${g.status === 'returned' ? fmtPLN0(g.before) : '—'}</td>
        <td class="num">${g.status === 'returned' ? fmtPLN0(g.after) : '—'}</td>
        <td class="num ${posClass(g.pnl)}">${g.pnl == null ? '—' : fmtPLN0(g.pnl, true)}</td>
        <td class="num">${g.days == null ? '—' : g.days}</td>
        <td>${g.status === 'returned' ? '<span class="cd-status sold">Wróciło</span>' : '<span class="cd-status grading">W toku</span>'}</td>
        <td><div class="row-actions">
          ${g.status === 'returned' ? '' : `<button class="row-btn" title="Zarejestruj powrót" onclick="openGradingReturn('${g.id}')" style="color:var(--tc-pos)"><span class="material-symbols-outlined">inventory</span></button>`}
          <button class="row-btn danger" title="Usuń" onclick="deleteGrading('${g.id}')"><span class="material-symbols-outlined">delete</span></button>
        </div></td>
      </tr>`).join('')}</tbody></table>`;
}

function renderGradingCalc() {
  const raw = num(el('gc-raw').value);
  const cost = num(el('gc-cost').value);
  const v10 = num(el('gc-v10').value), v9 = num(el('gc-v9').value), v8 = num(el('gc-v8').value);
  const p10 = Math.max(0, Math.min(100, num(el('gc-p10').value)));
  const p9 = Math.max(0, Math.min(100 - p10, num(el('gc-p9').value)));
  const p8 = Math.max(0, 100 - p10 - p9);
  const fee = num(el('gc-fee').value) / 100;

  const netOf = v => v * (1 - fee);
  const ev = (p10 / 100) * netOf(v10) + (p9 / 100) * netOf(v9) + (p8 / 100) * netOf(v8) - cost;
  const rawNet = netOf(raw);
  const edge = ev - rawNet;
  const breakEvenP10 = (() => {
    // Przy jakiej szansie na 10 grading zrównuje się ze sprzedażą raw (reszta idzie na 9).
    const a = netOf(v10) - netOf(v9);
    if (a <= 0) return null;
    return ((rawNet + cost - netOf(v9)) / a) * 100;
  })();

  el('gc-out').innerHTML = `
    <div class="cell"><div class="k">Rozkład ocen</div><div class="v">${p10.toFixed(0)}/${p9.toFixed(0)}/${p8.toFixed(0)}</div></div>
    <div class="cell"><div class="k">EV po gradingu</div><div class="v ${posClass(ev)}">${fmtPLN0(ev)}</div></div>
    <div class="cell"><div class="k">Raw od ręki</div><div class="v">${fmtPLN0(rawNet)}</div></div>
    <div class="cell"><div class="k">Przewaga gradingu</div><div class="v ${posClass(edge)}">${fmtPLN0(edge, true)}</div></div>
    <div class="cell"><div class="k">Próg opłacalności</div><div class="v ${breakEvenP10 == null ? '' : (p10 >= breakEvenP10 ? 'pos' : 'warn')}">${breakEvenP10 == null ? '—' : fmtPct(breakEvenP10, false, 0)}</div></div>
    <div class="cell"><div class="k">Werdykt</div><div class="v ${edge > 0 ? 'pos' : 'neg'}">${edge > 0 ? 'Wysyłaj' : 'Sprzedaj raw'}</div></div>`;
}

/* ============================================================
   KOSZTY
   ============================================================ */
const EXPENSE_LABEL = {
  supplies: 'Materiały', shipping: 'Wysyłka', storage: 'Przechowywanie',
  tools: 'Narzędzia i subskrypcje', travel: 'Dojazdy i giełdy', insurance: 'Ubezpieczenie', other: 'Inne'
};

function costBreakdown() {
  const cardGoods = sum(M.cards.filter(c => c.acq !== 'box'), c => num(c.price) * fxFor(c.currency, c.fx));
  const boxGoods = sum(M.boxes, b => num(b.price) * fxFor(b.currency, b.fx));
  const shippingIn = sum(M.cards.filter(c => c.acq !== 'box'), c => num(c.shipping) * fxFor(c.currency, c.fx))
    + sum(M.boxes, b => num(b.shipping) * fxFor(b.currency, b.fx))
    + sum(M.cards, c => num(c.customs)) + sum(M.boxes, b => num(b.customs));
  const buyFees = sum(M.cards.filter(c => c.acq !== 'box'), c => num(c.fees) * fxFor(c.currency, c.fx))
    + sum(M.boxes, b => num(b.fees) * fxFor(b.currency, b.fx));
  const sellFees = M.feesTotal;
  return {
    cardGoods, boxGoods, shippingIn, buyFees, sellFees,
    grading: M.gradingSpend, overhead: M.overhead,
    total: cardGoods + boxGoods + shippingIn + buyFees + M.gradingSpend + M.overhead
  };
}

function renderCosts() {
  const c = costBreakdown();
  setKpi('e-total', fmtPLN0(M.cashOut), 'gotówka, która wyszła z portfela');
  setKpi('e-cards', fmtPLN0(c.cardGoods), M.cashOut > 0 ? fmtPct(c.cardGoods / M.cashOut * 100, false) : '—');
  setKpi('e-boxes', fmtPLN0(c.boxGoods), M.cashOut > 0 ? fmtPct(c.boxGoods / M.cashOut * 100, false) : '—');
  setKpi('e-ship', fmtPLN0(c.shippingIn), 'wysyłka przychodząca, cło i VAT');
  setKpi('e-fees', fmtPLN0(c.buyFees + c.sellFees), `zakup ${fmtPLN0(c.buyFees)} · sprzedaż ${fmtPLN0(c.sellFees)}`);
  setKpi('e-other', fmtPLN0(c.grading + c.overhead), `grading ${fmtPLN0(c.grading)} · materiały ${fmtPLN0(c.overhead)}`);

  renderCostChart(c);
  renderCashflowChart();
  renderBoxOpeningChart();
  renderReconStrip();
  renderExpenses();
  renderBudgetPanel();
}

function renderExpenses() {
  const wrap = el('expenses-wrap');
  if (!state.expenses.length) {
    wrap.innerHTML = emptyBox('receipt_long', 'Brak kosztów ogólnych',
      'Toploadery, koperty, paliwo na giełdę, subskrypcja cennika — to wszystko zjada marżę. Bez tych wpisów ROI jest zawyżone.');
    return;
  }
  const rows = [...state.expenses].sort((a, b) => (a.date < b.date ? 1 : -1));
  const byCat = groupBy(rows, e => e.category || 'other');
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr><th>Data</th><th>Kategoria</th><th>Opis</th><th class="num">Kwota</th><th class="num">Udział</th><th style="width:80px"></th></tr></thead>
    <tbody>${rows.map(e => `
      <tr>
        <td class="cd-mono cd-nowrap">${fmtDate(e.date)}</td>
        <td>${esc(EXPENSE_LABEL[e.category] || e.category)}${e.recurring === 'yes' ? ' <span class="cd-tag">CYKL</span>' : ''}</td>
        <td>${esc(e.note || '—')}</td>
        <td class="num">${fmtPLN0(num(e.amount))}</td>
        <td class="num cd-muted">${M.overhead > 0 ? fmtPct(num(e.amount) / M.overhead * 100, false) : '—'}</td>
        <td><div class="row-actions">
          <button class="row-btn" title="Edytuj" onclick="openExpenseModal('${e.id}')"><span class="material-symbols-outlined">edit</span></button>
          <button class="row-btn danger" title="Usuń" onclick="deleteExpense('${e.id}')"><span class="material-symbols-outlined">delete</span></button>
        </div></td>
      </tr>`).join('')}</tbody>
    <tfoot><tr>
      <td colspan="3">Razem — ${[...byCat.keys()].length} ${plural([...byCat.keys()].length, 'kategoria', 'kategorie', 'kategorii')}</td>
      <td class="num">${fmtPLN0(M.overhead)}</td><td colspan="2"></td>
    </tr></tfoot></table>`;
}

/* ============================================================
   Wykresy — wspólne ustawienia
   ============================================================ */
const TOOLTIP = { backgroundColor: '#0f172a', titleColor: '#fff', bodyColor: '#cbd5e1', padding: 10, displayColors: false, cornerRadius: 6 };
const PALETTE = ['#0057c0', '#0b8a4a', '#a16207', '#7c3aed', '#be185d', '#0369a1', '#c0362c', '#0f766e', '#b45309', '#4338ca', '#64748b', '#9333ea'];

function axisPLN() {
  return { grid: { color: 'rgba(226,232,240,0.7)' }, border: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, callback: v => Math.round(v).toLocaleString('pl-PL') } };
}
function axisPct() {
  return { grid: { color: 'rgba(226,232,240,0.7)' }, border: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, callback: v => v + '%' } };
}
function axisCat() {
  return { grid: { display: false }, border: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, autoSkip: false } };
}
function axisCount() {
  return { grid: { color: 'rgba(226,232,240,0.7)' }, border: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, precision: 0 } };
}
function legendBottom() {
  return { position: 'bottom', labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, pointStyle: 'circle', color: '#64748b', font: { size: 11 }, padding: 12 } };
}
function barColors(values) { return values.map(v => v >= 0 ? '#0b8a4a' : '#c0362c'); }

function renderChart(id, config) {
  const canvas = el(id);
  if (!canvas) return;
  if (charts[id]) { charts[id].destroy(); delete charts[id]; }
  if (!config || typeof Chart === 'undefined') return;
  charts[id] = new Chart(canvas.getContext('2d'), config);
}

function renderEquityChart(series) {
  let pts = series;
  if (eqRange !== 'all' && pts.length > 1) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - Number(eqRange));
    const c = cutoff.toISOString().slice(0, 10);
    const filtered = pts.filter((p, i) => i === pts.length - 1 || p.at >= c);
    if (filtered.length > 1) pts = filtered;
  }
  const last = pts[pts.length - 1];
  el('eq-net').textContent = last ? fmtPLN0(last.market) : '—';
  const delta = last ? last.market - last.basis : 0;
  const d = el('eq-delta');
  d.textContent = last ? `${fmtPLN0(delta, true)} nad kosztem` : '—';
  d.className = 'delta mono ' + posClass(delta);

  if (!pts.length) { renderChart('chart-equity', null); return; }

  renderChart('chart-equity', {
    type: 'line',
    data: {
      labels: pts.map(p => monthLabel(p.ym)),
      datasets: [
        {
          label: 'Wycena', data: pts.map(p => p.market), borderColor: '#0057c0',
          backgroundColor: ctx => {
            const g = ctx.chart.ctx.createLinearGradient(0, 0, 0, 240);
            g.addColorStop(0, 'rgba(0,87,192,0.22)'); g.addColorStop(1, 'rgba(0,87,192,0)');
            return g;
          },
          fill: true, borderWidth: 2, tension: 0.25, pointRadius: 0, pointHoverRadius: 4
        },
        {
          label: 'Koszt', data: pts.map(p => p.basis), borderColor: '#94a3b8',
          borderWidth: 1.5, borderDash: [5, 4], fill: false, tension: 0.25, pointRadius: 0, pointHoverRadius: 4
        }
      ]
    },
    options: {
      maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: { ...TOOLTIP, displayColors: true, callbacks: { label: c => `${c.dataset.label}: ${fmtPLN(c.parsed.y)}` } }
      },
      scales: { x: { ...axisCat(), ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 10 } }, y: axisPLN() }
    }
  });
}

function renderCostChart(c) {
  const rows = [
    ['Karty single', c.cardGoods],
    ['Boxy', c.boxGoods],
    ['Wysyłka i cło', c.shippingIn],
    ['Prowizje zakupu', c.buyFees],
    ['Prowizje sprzedaży', c.sellFees],
    ['Grading', c.grading],
    ['Materiały i reszta', c.overhead]
  ].filter(r => r[1] > 0.005);
  if (!rows.length) { renderChart('chart-costs', null); return; }
  renderChart('chart-costs', {
    type: 'doughnut',
    data: { labels: rows.map(r => r[0]), datasets: [{ data: rows.map(r => r[1]), backgroundColor: PALETTE, borderWidth: 2, borderColor: '#fff' }] },
    options: {
      maintainAspectRatio: false, responsive: true, cutout: '58%', animation: { duration: 220 },
      plugins: {
        legend: legendBottom(),
        tooltip: { ...TOOLTIP, displayColors: true, callbacks: { label: ctx => `${ctx.label}: ${fmtPLN0(ctx.parsed)} (${fmtPct(ctx.parsed / sum(rows, r => r[1]) * 100, false)})` } }
      }
    }
  });
}

/**
 * Za ile otwierasz boxy — miesięcznie, po dacie otwarcia (landed cost boxa).
 * Flipy sealed i boxy na stanie się nie liczą: to jest koszt rozrywki/ripu,
 * który ma sens pilnować osobno od zakupów „na towar”.
 */
function renderBoxOpeningChart() {
  const t = today();
  const opened = M.opened.map(b => ({ b, ym: (b.openedDate || b.date || t).slice(0, 7) }));
  const strip = el('box-open-strip');
  if (!opened.length) {
    strip.innerHTML = '';
    el('box-open-sub').textContent = 'żaden box nie został jeszcze otwarty';
    renderChart('chart-box-open', null);
    return;
  }
  const byMonth = groupBy(opened, x => x.ym);
  const first = opened.reduce((m, x) => (x.ym < m ? x.ym : m), t.slice(0, 7));
  const months = [];
  for (let ym = first; ym <= t.slice(0, 7); ym = addMonths(ym, 1)) months.push(ym);
  const shown = months.slice(-24);
  const rows = shown.map(ym => {
    const list = (byMonth.get(ym) || []).map(x => x.b);
    return { ym, n: list.length, cost: sum(list, b => b.landed), ret: sum(list, b => b.ret), pnl: sum(list, b => b.pnl) };
  });
  const cur = rows[rows.length - 1];
  const full = rows.slice(0, -1);                          // pełne miesiące, bez bieżącego
  const avg = k => { const l = full.slice(-k); return l.length ? sum(l, r => r.cost) / l.length : null; };
  const avg3 = avg(3), avg12 = avg(12);
  const prev = full.length ? full[full.length - 1] : null;
  const totalCost = sum(opened, x => x.b.landed), totalPnl = sum(opened, x => x.b.pnl);

  el('box-open-sub').textContent = `otwarte: ${nBoxes(opened.length)} za ${fmtPLN0(totalCost)} · po dacie otwarcia`;
  strip.innerHTML = `
    <div class="cell"><div class="k">Ten miesiąc</div><div class="v ${avg3 != null && cur.cost > avg3 * 1.25 ? 'warn' : ''}">${fmtPLN0(cur.cost)}</div><div class="d"><small>${nBoxes(cur.n)}</small></div></div>
    <div class="cell"><div class="k">Poprzedni</div><div class="v">${prev ? fmtPLN0(prev.cost) : '—'}</div><div class="d"><small>${prev ? nBoxes(prev.n) : ''}</small></div></div>
    <div class="cell"><div class="k">Średnio 3 mies.</div><div class="v">${avg3 == null ? '—' : fmtPLN0(avg3)}</div><div class="d"><small>pełne miesiące</small></div></div>
    <div class="cell"><div class="k">Średnio 12 mies.</div><div class="v">${avg12 == null ? '—' : fmtPLN0(avg12)}</div><div class="d"><small>pełne miesiące</small></div></div>
    <div class="cell"><div class="k">Wynik otwartych</div><div class="v ${posClass(totalPnl)}">${fmtPLN0(totalPnl, true)}</div><div class="d"><small>ROI ${totalCost > 0 ? fmtPct(totalPnl / totalCost * 100, true, 0) : '—'}</small></div></div>`;

  renderChart('chart-box-open', {
    data: {
      labels: rows.map(r => monthLabel(r.ym)),
      datasets: [
        { type: 'bar', label: 'Koszt otwartych boxów', data: rows.map(r => r.cost), backgroundColor: rows.map(r => (r.ym === t.slice(0, 7) ? 'rgba(180,83,9,0.45)' : '#b45309')), borderRadius: 4, maxBarThickness: 34, order: 2 },
        { type: 'line', label: 'Średnia 3 mies.', data: rows.map((_, i) => { const l = rows.slice(Math.max(0, i - 2), i + 1); return sum(l, r => r.cost) / l.length; }), borderColor: '#0f172a', borderWidth: 1.5, borderDash: [5, 4], tension: 0.25, pointRadius: 0, fill: false, order: 1 }
      ]
    },
    options: {
      maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: {
          ...TOOLTIP, displayColors: true,
          callbacks: {
            title: items => cap(monthName(rows[items[0].dataIndex].ym)),
            label: c => `${c.dataset.label}: ${fmtPLN0(c.parsed.y)}`,
            afterBody: items => {
              const r = rows[items[0].dataIndex];
              return r.n ? [`${nBoxes(r.n)} · wartość z breaków ${fmtPLN0(r.ret)}`, `wynik ${fmtPLN0(r.pnl, true)}`] : 'brak otwarć';
            }
          }
        }
      },
      scales: { x: { ...axisCat(), ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 12 } }, y: axisPLN() }
    }
  });
}

function renderCashflowChart() {
  const events = [];
  for (const b of M.boxes) { if (b.date) events.push([b.date.slice(0, 7), -b.landed]); if (b.sale) events.push([b.sale.date.slice(0, 7), saleNet(b.sale)]); }
  for (const c of M.cards) {
    if (c.acq !== 'box' && c.date) events.push([c.date.slice(0, 7), -cardOwnCost(c)]);
    if (c.sale) events.push([c.sale.date.slice(0, 7), saleNet(c.sale)]);
  }
  for (const x of M.returns) {
    events.push([x.r.sale.date.slice(0, 7), x.net]);
    events.push([x.r.date.slice(0, 7), -x.outflow]);
  }
  for (const g of state.gradings) if (g.date) events.push([g.date.slice(0, 7), -(gradingTotal(g))]);
  for (const e of state.expenses) if (e.date) events.push([e.date.slice(0, 7), -num(e.amount)]);
  if (M.vatOn) for (const p of M.vatLedger.periods) if (p.payable > 0.005) events.push([p.dueDate.slice(0, 7), -p.payable]);
  if (!events.length) { renderChart('chart-cashflow', null); return; }

  const months = [...new Set(events.map(e => e[0]))].sort();
  const full = [];
  for (let ym = months[0]; ym <= months[months.length - 1]; ym = addMonths(ym, 1)) full.push(ym);
  const outs = full.map(ym => -sum(events.filter(e => e[0] === ym && e[1] < 0), e => e[1]));
  const ins = full.map(ym => sum(events.filter(e => e[0] === ym && e[1] > 0), e => e[1]));
  let acc = 0;
  const net = full.map((ym, i) => (acc += ins[i] - outs[i]));

  renderChart('chart-cashflow', {
    data: {
      labels: full.map(monthLabel),
      datasets: [
        { type: 'bar', label: 'Wydatki', data: outs.map(v => -v), backgroundColor: '#c0362c', borderRadius: 4, maxBarThickness: 26, stack: 'cf' },
        { type: 'bar', label: 'Wpływy', data: ins, backgroundColor: '#0b8a4a', borderRadius: 4, maxBarThickness: 26, stack: 'cf' },
        { type: 'line', label: 'Gotówka narastająco', data: net, borderColor: '#0f172a', borderWidth: 2, tension: 0.25, pointRadius: 0, fill: false }
      ]
    },
    options: {
      maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: { ...TOOLTIP, displayColors: true, callbacks: { label: c => `${c.dataset.label}: ${fmtPLN(c.parsed.y)}` } }
      },
      scales: { x: { ...axisCat(), stacked: true, ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 12 } }, y: axisPLN() }
    }
  });
}

/* ============================================================
   ANALITYKA — dashboard zarządczy sprzedaży
   ------------------------------------------------------------
   Jedno pytanie: jak idzie biznes. Wszystko liczy się z M.sales
   (karty + flipy sealed) po dacie sprzedaży:
     przychód     = cena sprzedaży brutto w zł
     koszt towaru = baza kosztowa sprzedanej pozycji
     prowizje     = procent + opłata stała platformy
     wysyłka      = wysyłka wychodząca − dopłata kupującego
     zysk         = przychód − koszt towaru − prowizje − wysyłka  (= P&L transakcji)
     marża        = zysk / przychód,  ROI = zysk / koszt towaru
   Porównania są „do tego samego dnia": bieżący tydzień od
   poniedziałku do dziś kontra poprzedni od poniedziałku do tego
   samego dnia tygodnia; tak samo miesiąc (1…N vs 1…N) i rok.
   Daty liczone w UTC, tak jak today().
   ============================================================ */
const MONTHS_FULL = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const DOW_PL = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'];
const DC = {
  accent: '#0057c0', accentSoft: 'rgba(0,87,192,0.24)', ink: '#0f172a', muted: '#94a3b8',
  cogs: '#94a3b8', commission: '#b45309', shipping: '#7c3aed', profit: '#0b8a4a', loss: '#c0362c', lossSoft: 'rgba(192,54,44,0.28)'
};
const DASH_DEFAULTS = { metric: 'gross', kind: '', daily: '90', gran: 'month', preset: 'month', unit: 'pln' };
const DASH_CHARTS = ['chart-pace-week', 'chart-pace-month', 'chart-daily', 'chart-chan-mix', 'chart-trend', 'chart-cum'];

let dash = null;                                        // preferencje widoku, trzymane w ustawieniach
let chanRange = { anchor: null, from: null, to: null }; // okres analizy kanałów

function dashPrefs() {
  if (!dash) {
    dash = Object.assign({ ...DASH_DEFAULTS }, settings.dash || {});
    if (dash.preset === 'custom') dash.preset = 'month'; // własny zakres nie przeżywa odświeżenia
  }
  return dash;
}
function saveDashPrefs() { settings.dash = { ...dash }; savePrefs(); }

/* --- daty ISO (UTC) --- */
function isoAdd(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function isoDiff(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }
function isoDow(iso) { return (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7; } // 0 = poniedziałek
function isoWeekStart(iso) { return isoAdd(iso, -isoDow(iso)); }
function isoWeekNo(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 3 - isoDow(iso)); // czwartek tego tygodnia wyznacza rok ISO
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}
function daysInMonth(ym) { return Number(monthEnd(ym).slice(8, 10)); }
function pad2(n) { return String(n).padStart(2, '0'); }
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function monthName(ym) { return `${MONTHS_FULL[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`; }
function shortDate(iso) { return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`; }
function fmtRange(a, b) { return a === b ? fmtDate(a) : `${shortDate(a)}–${fmtDate(b)}`; }

/* --- agregaty --- */
function dashSales() {
  const kind = dashPrefs().kind;
  return M.sales.filter(s => s.date && (!kind || s.kind === kind));
}
function aggSales(list) {
  const a = { n: 0, gross: 0, cogs: 0, commission: 0, shipping: 0, pnl: 0, returns: 0, refunds: 0 };
  for (const s of list) {
    a.n += s.qty;
    if (s.isReturn) { a.returns++; a.refunds -= s.gross; }
    a.gross += s.gross; a.cogs += s.basis; a.commission += s.commission; a.shipping += s.shipping; a.pnl += s.pnl;
  }
  a.margin = a.gross > 0 ? a.pnl / a.gross * 100 : null;
  a.roi = a.cogs > 0 ? a.pnl / a.cogs * 100 : null;
  a.feePct = a.gross > 0 ? a.commission / a.gross * 100 : null;
  a.aov = a.n ? a.gross / a.n : null;
  a.ppu = a.n ? a.pnl / a.n : null;
  return a;
}
function salesBetween(list, from, to) { return list.filter(s => s.date >= from && s.date <= to); }
function aggBetween(list, from, to) { return aggSales(salesBetween(list, from, to)); }
function metricOf(a) { return dash.metric === 'pnl' ? a.pnl : a.gross; }
function metricName() { return dash.metric === 'pnl' ? 'zysk' : 'przychód'; }

function dailyIndex(list) {
  const map = new Map();
  for (const s of list) {
    if (!map.has(s.date)) map.set(s.date, { gross: 0, pnl: 0, n: 0 });
    const d = map.get(s.date);
    d.gross += s.gross; d.pnl += s.pnl; d.n += s.qty;
  }
  return map;
}
function dayVal(daily, iso) {
  const d = daily.get(iso);
  return d ? (dash.metric === 'pnl' ? d.pnl : d.gross) : 0;
}

/* --- zmiany --- */
function pctChange(cur, prev) {
  if (!Number.isFinite(prev) || Math.abs(prev) < 0.005) return null;
  return (cur - prev) / Math.abs(prev) * 100;
}
/** Chip ze zmianą procentową. invert — dla kosztów wzrost jest zły. */
function deltaChip(cur, prev, invert = false) {
  const d = pctChange(cur, prev);
  if (d == null) {
    return Math.abs(cur) > 0.005 ? '<span class="cd-delta new">nowe</span>' : '<span class="cd-delta flat">—</span>';
  }
  const good = invert ? d < 0 : d > 0;
  const cls = Math.abs(d) < 0.5 ? 'flat' : good ? 'pos' : 'neg';
  const icon = Math.abs(d) < 0.5 ? 'trending_flat' : d > 0 ? 'trending_up' : 'trending_down';
  const txt = Math.abs(d) >= 999.5 ? (d > 0 ? '>+999%' : '<−999%') : fmtPct(d, true, 0);
  return `<span class="cd-delta ${cls}"><span class="material-symbols-outlined">${icon}</span>${txt}</span>`;
}
/** Zmiana wskaźnika procentowego w punktach procentowych. */
function ppChip(cur, prev) {
  if (cur == null || prev == null) return '<span class="cd-delta flat">—</span>';
  const d = cur - prev;
  const cls = Math.abs(d) < 0.05 ? 'flat' : d > 0 ? 'pos' : 'neg';
  return `<span class="cd-delta ${cls}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)} pp</span>`;
}
/** Zmiana opisana słowami, razem z tym, do czego porównujemy. */
function deltaWord(cur, prev, what) {
  const d = pctChange(cur, prev);
  if (d == null) return Math.abs(cur) > 0.005 ? `${what} był na zerze` : `zero, tak jak ${what}`;
  if (Math.abs(d) < 0.5) return `tyle samo co ${what}`;
  return `<b class="${d > 0 ? 'pos' : 'neg'}">${fmtPct(d, true, 0)}</b> vs ${what}`;
}

/* --- okna tempa: bieżący okres do dziś kontra poprzedni do analogicznego dnia --- */
function paceWindows(t) {
  const dow = isoDow(t);
  const ym = t.slice(0, 7), day = Number(t.slice(8, 10));
  const pym = addMonths(ym, -1);
  const pDay = Math.min(day, daysInMonth(pym));
  const y = Number(t.slice(0, 4));
  const pyMd = t.slice(5) === '02-29' ? '02-28' : t.slice(5);
  const lastWeekDay = isoAdd(t, -7);
  return {
    today: { label: 'Dziś', cur: [t, t], prev: [lastWeekDay, lastWeekDay], vs: `vs ${DOW_PL[dow]} ${shortDate(lastWeekDay)}` },
    wtd: {
      label: 'Tydzień do dziś', cur: [isoAdd(t, -dow), t], prev: [isoAdd(t, -dow - 7), lastWeekDay],
      vs: dow === 0 ? 'vs pn poprz. tygodnia' : `vs pn–${DOW_PL[dow]} poprz. tygodnia`
    },
    mtd: {
      label: 'Miesiąc do dziś', cur: [`${ym}-01`, t], prev: [`${pym}-01`, `${pym}-${pad2(pDay)}`],
      vs: `vs 1–${pDay} ${MONTHS_PL[Number(pym.slice(5, 7)) - 1]}`
    },
    r30: { label: 'Ostatnie 30 dni', cur: [isoAdd(t, -29), t], prev: [isoAdd(t, -59), isoAdd(t, -30)], vs: 'vs poprzednie 30 dni' },
    ytd: { label: 'Rok do dziś', cur: [`${y}-01-01`, t], prev: [`${y - 1}-01-01`, `${y - 1}-${pyMd}`], vs: `vs ${y - 1} do ${pyMd.slice(3)}.${pyMd.slice(0, 2)}` }
  };
}

/* ============================================================
   Render dashboardu
   ============================================================ */
function renderAnalytics() {
  dashPrefs();
  syncDashControls();
  const t = today();
  el('dash-asof').textContent = `Stan na ${DOW_PL[isoDow(t)]} ${fmtDate(t)} · tydzień ${isoWeekNo(t)}`;

  const list = dashSales();
  const empty = !list.length;
  el('dash-body').hidden = empty;
  el('dash-empty').innerHTML = empty
    ? emptyBox('query_stats', 'Brak sprzedaży w tym widoku', M.sales.length
      ? 'W tej kategorii nie ma jeszcze transakcji — przełącz filtr Towar.'
      : 'Dashboard ożyje po pierwszej sprzedaży: tempo dzień po dniu, tydzień i miesiąc do tego samego dnia, rentowność kanałów.')
    : '';
  if (empty) {
    el('dash-narr').hidden = true;
    DASH_CHARTS.forEach(id => renderChart(id, null));
    return;
  }
  el('dash-narr').hidden = false;

  const daily = dailyIndex(list);
  renderDashNarrative(list, daily, t);
  renderPaceTiles(list, t);
  renderPaceWeek(daily, t);
  renderPaceMonth(daily, t);
  renderDailyChart(daily, t);
  renderChannelBoard(list, t);
  renderTrend(list, t);
}

function syncDashControls() {
  const setSeg = (id, v) => el(id).querySelectorAll('button[data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === String(v)));
  setSeg('dash-metric', dash.metric);
  setSeg('dash-kind', dash.kind);
  setSeg('dash-daily', dash.daily);
  setSeg('dash-gran', dash.gran);
  setSeg('chan-preset', dash.preset);
  setSeg('chan-unit', dash.unit);
}

/* --- podsumowanie jednym akapitem --- */
function renderDashNarrative(list, daily, t) {
  const W = paceWindows(t);
  const m = metricName();
  const mtd = aggBetween(list, ...W.mtd.cur), mtdPrev = aggBetween(list, ...W.mtd.prev);
  const wtd = aggBetween(list, ...W.wtd.cur), wtdPrev = aggBetween(list, ...W.wtd.prev);
  const day = Number(t.slice(8, 10));
  const ym = t.slice(0, 7), pym = addMonths(ym, -1);
  const prevMonthShort = MONTHS_PL[Number(pym.slice(5, 7)) - 1];

  const parts = [];
  parts.push(`${cap(MONTHS_FULL[Number(ym.slice(5, 7)) - 1])} do ${day}. dnia: <b>${fmtPLN0(metricOf(mtd))}</b> ${m === 'zysk' ? 'zysku' : 'przychodu'}
    z ${mtd.n} transakcji, ${deltaWord(metricOf(mtd), metricOf(mtdPrev), `${prevMonthShort} do tego samego dnia`)}.`);
  parts.push(`Bieżący tydzień: <b>${fmtPLN0(metricOf(wtd))}</b>, ${deltaWord(metricOf(wtd), metricOf(wtdPrev), `poprzedni tydzień do ${isoDow(t) === 0 ? 'poniedziałku' : 'tego samego dnia'}`)}.`);

  /* Trend średniej 7-dniowej: dziś vs tydzień temu. */
  const ma7 = end => { let s = 0; for (let i = 0; i < 7; i++) s += dayVal(daily, isoAdd(end, -i)); return s / 7; };
  const maNow = ma7(t), maPrev = ma7(isoAdd(t, -7));
  const maD = pctChange(maNow, maPrev);
  if (maD != null && Math.abs(maD) >= 0.5) {
    parts.push(`Średnia 7-dniowa ${maD > 0 ? 'rośnie' : 'spada'} (<b class="${maD > 0 ? 'pos' : 'neg'}">${fmtPct(maD, true, 0)}</b> tydzień do tygodnia, ${fmtPLN0(maNow)}/dzień).`);
  }

  /* Prognoza liniowa miesiąca. */
  const dim = daysInMonth(ym);
  if (day < dim && mtd.n) {
    const fc = metricOf(mtd) / day * dim;
    const prevFull = metricOf(aggBetween(list, `${pym}-01`, monthEnd(pym)));
    parts.push(`W tym tempie miesiąc zamknie się na ok. <b>${fmtPLN0(fc)}</b> (cały ${prevMonthShort}: ${fmtPLN0(prevFull)}).`);
  }

  /* Kanały z ostatnich 30 dni. */
  const rows = channelRows(salesBetween(list, ...W.r30.cur));
  if (rows.length >= 2) {
    const best = rows[0];
    const bestRoi = [...rows].filter(r => r.roi != null).sort((a, b) => b.roi - a.roi)[0];
    const feeTop = [...rows].filter(r => r.feePct != null && r.commission > 0.5).sort((a, b) => b.feePct - a.feePct)[0];
    let s = `W 30 dni najwięcej zarobił <b>${esc(best.name)}</b> (${fmtPLN0(best.pnl, true)})`;
    if (bestRoi && bestRoi.name !== best.name) s += `, najwyższy ROI ma <b>${esc(bestRoi.name)}</b> (${fmtPct(bestRoi.roi, true, 0)})`;
    if (feeTop) s += `, a najwięcej prowizji zjada <b>${esc(feeTop.name)}</b> — ${fmtPct(feeTop.feePct, false, 1)} przychodu`;
    parts.push(s + '.');
  }
  el('dash-narr').innerHTML = parts.join(' ');
}

/* --- kafle tempa --- */
function renderPaceTiles(list, t) {
  const W = paceWindows(t);
  const tile = (w, accent) => {
    const cur = aggBetween(list, ...w.cur), prev = aggBetween(list, ...w.prev);
    const v = metricOf(cur), pv = metricOf(prev);
    const sub = dash.metric === 'pnl'
      ? `przychód ${fmtPLN0(cur.gross)} · ROI ${fmtPct(cur.roi, true, 0)} · ${cur.n} szt.`
      : `zysk ${fmtPLN0(cur.pnl, true)} · marża ${fmtPct(cur.margin, false, 0)} · ${cur.n} szt.`;
    return `<div class="cd-pace-tile${accent ? ' accent' : ''}">
      <div class="k">${w.label}</div>
      <div class="row"><span class="v ${dash.metric === 'pnl' ? posClass(v) : ''}">${fmtPLN0(v)}</span>${deltaChip(v, pv)}</div>
      <div class="n">${esc(w.vs)}: <b>${fmtPLN0(pv)}</b></div>
      <div class="s">${sub}</div>
    </div>`;
  };

  /* Prognoza: liniowe tempo bieżącego miesiąca kontra cały poprzedni miesiąc. */
  const ym = t.slice(0, 7), pym = addMonths(ym, -1);
  const day = Number(t.slice(8, 10)), dim = daysInMonth(ym);
  const mtd = aggBetween(list, ...W.mtd.cur);
  const prevFull = aggBetween(list, `${pym}-01`, monthEnd(pym));
  const fc = metricOf(mtd) / day * dim;
  const forecast = `<div class="cd-pace-tile">
      <div class="k">Prognoza miesiąca</div>
      <div class="row"><span class="v ${dash.metric === 'pnl' ? posClass(fc) : ''}">${fmtPLN0(fc)}</span>${deltaChip(fc, metricOf(prevFull))}</div>
      <div class="n">vs cały ${MONTHS_PL[Number(pym.slice(5, 7)) - 1]}: <b>${fmtPLN0(metricOf(prevFull))}</b></div>
      <div class="s">tempo ${fmtPLN0(metricOf(mtd) / day)}/dzień · zostało ${nDays(dim - day)}</div>
    </div>`;

  el('dash-pace').innerHTML = tile(W.today) + tile(W.wtd, true) + tile(W.mtd, true) + tile(W.r30) + tile(W.ytd) + forecast;
}

function paceChartOptions(titleFn) {
  return {
    maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: legendBottom(),
      tooltip: {
        ...TOOLTIP, displayColors: true,
        filter: item => item.parsed.y != null,
        callbacks: {
          title: items => (items.length ? titleFn(items[0].dataIndex) : ''),
          label: c => `${c.dataset.label}: ${fmtPLN0(c.parsed.y)}`
        }
      }
    },
    scales: { x: { ...axisCat(), ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 16 } }, y: axisPLN() }
  };
}

/* --- tydzień narastająco: bieżący, poprzedni i średnia 4 tygodni --- */
function renderPaceWeek(daily, t) {
  const ws = isoWeekStart(t), dow = isoDow(t);
  const cum = (start, upto) => { let acc = 0; return DOW_PL.map((_, i) => (i > upto ? null : (acc += dayVal(daily, isoAdd(start, i))))); };
  const cur = cum(ws, dow);
  const prev = cum(isoAdd(ws, -7), 6);
  const weeks = [1, 2, 3, 4].map(w => cum(isoAdd(ws, -7 * w), 6));
  const avg4 = DOW_PL.map((_, i) => sum(weeks, w => w[i]) / 4);

  el('pace-week-sub').textContent = `${metricName()} · tydz. ${isoWeekNo(t)} (${fmtRange(ws, isoAdd(ws, 6))})`;
  renderChart('chart-pace-week', {
    type: 'line',
    data: {
      labels: DOW_PL,
      datasets: [
        { label: 'Ten tydzień', data: cur, borderColor: DC.accent, backgroundColor: 'rgba(0,87,192,0.10)', fill: true, borderWidth: 2.5, tension: 0.2, pointRadius: 3, pointBackgroundColor: DC.accent },
        { label: 'Poprzedni', data: prev, borderColor: DC.ink, borderWidth: 1.6, borderDash: [5, 4], fill: false, tension: 0.2, pointRadius: 0 },
        { label: 'Śr. 4 tygodni', data: avg4, borderColor: DC.muted, borderWidth: 1.4, borderDash: [2, 3], fill: false, tension: 0.2, pointRadius: 0 }
      ]
    },
    options: paceChartOptions(i => `${DOW_PL[i]} · ${shortDate(isoAdd(ws, i))} vs ${shortDate(isoAdd(ws, i - 7))}`)
  });
}

/* --- miesiąc narastająco: bieżący, poprzedni i prognoza liniowa --- */
function renderPaceMonth(daily, t) {
  const ym = t.slice(0, 7), pym = addMonths(ym, -1);
  const day = Number(t.slice(8, 10)), len = daysInMonth(ym), plen = daysInMonth(pym);
  const n = Math.max(len, plen);
  const cum = (m, upto) => { let acc = 0; return Array.from({ length: n }, (_, i) => (i >= upto ? null : (acc += dayVal(daily, `${m}-${pad2(i + 1)}`)))); };
  const cur = cum(ym, day);
  const prev = cum(pym, plen);
  const rate = cur[day - 1] / day;
  const forecast = Array.from({ length: n }, (_, i) => (day < len && i >= day - 1 && i < len ? rate * (i + 1) : null));

  el('pace-month-sub').textContent = `${metricName()} · ${monthName(ym)} vs ${MONTHS_FULL[Number(pym.slice(5, 7)) - 1]}`;
  const datasets = [
    { label: cap(MONTHS_FULL[Number(ym.slice(5, 7)) - 1]), data: cur, borderColor: DC.accent, backgroundColor: 'rgba(0,87,192,0.10)', fill: true, borderWidth: 2.5, tension: 0.15, pointRadius: 0, pointHoverRadius: 4 },
    { label: cap(MONTHS_FULL[Number(pym.slice(5, 7)) - 1]), data: prev, borderColor: DC.ink, borderWidth: 1.6, borderDash: [5, 4], fill: false, tension: 0.15, pointRadius: 0 }
  ];
  if (day < len) datasets.push({ label: 'Prognoza', data: forecast, borderColor: DC.accent, borderWidth: 1.4, borderDash: [2, 3], fill: false, tension: 0, pointRadius: 0 });
  renderChart('chart-pace-month', {
    type: 'line',
    data: { labels: Array.from({ length: n }, (_, i) => String(i + 1)), datasets },
    options: paceChartOptions(i => `${i + 1}. dzień miesiąca`)
  });
}

/* --- dzień po dniu ze średnimi kroczącymi --- */
function renderDailyChart(daily, t) {
  const N = Number(dash.daily) || 90;
  const LEAD = 55; // zapas wstecz: pełna średnia 28-dniowa od pierwszego dnia i jej wartość sprzed 28 dni
  const start = isoAdd(t, -(N - 1));
  const days = [];
  for (let d = isoAdd(start, -LEAD); d <= t; d = isoAdd(d, 1)) days.push(d);
  const vals = days.map(d => dayVal(daily, d));
  const ma = w => vals.map((_, i) => (i < w - 1 ? null : sum(vals.slice(i - w + 1, i + 1)) / w));
  const ma7 = ma(7), ma28 = ma(28);
  const view = days.slice(LEAD), v = vals.slice(LEAD), m7 = ma7.slice(LEAD), m28 = ma28.slice(LEAD);
  const last = vals.length - 1;

  const counts = view.map(d => (daily.get(d) || { n: 0 }).n);
  const active = counts.filter(c => c > 0).length;
  let bestI = 0;
  v.forEach((x, i) => { if (x > v[bestI]) bestI = i; });
  const total = sum(v);
  el('daily-strip').innerHTML = `
    <div class="cell"><div class="k">Suma ${N} dni</div><div class="v">${fmtPLN0(total)}</div><div class="d">${sum(counts)} ${plural(sum(counts), 'transakcja', 'transakcje', 'transakcji')}</div></div>
    <div class="cell"><div class="k">Średnia 7 dni</div><div class="v">${fmtPLN0(ma7[last])}</div><div class="d">${deltaChip(ma7[last], ma7[last - 7])} <small>vs tydzień temu</small></div></div>
    <div class="cell"><div class="k">Średnia 28 dni</div><div class="v">${fmtPLN0(ma28[last])}</div><div class="d">${deltaChip(ma28[last], ma28[last - 28])} <small>vs 28 dni temu</small></div></div>
    <div class="cell"><div class="k">Dni ze sprzedażą</div><div class="v">${active}/${N}</div><div class="d"><small>${fmtPct(active / N * 100, false, 0)} dni</small></div></div>
    <div class="cell"><div class="k">Najlepszy dzień</div><div class="v">${v[bestI] > 0 ? fmtPLN0(v[bestI]) : '—'}</div><div class="d"><small>${v[bestI] > 0 ? `${DOW_PL[isoDow(view[bestI])]} ${fmtDate(view[bestI])}` : 'brak sprzedaży'}</small></div></div>`;

  renderChart('chart-daily', {
    data: {
      labels: view.map(shortDate),
      datasets: [
        { type: 'bar', label: dash.metric === 'pnl' ? 'Zysk dnia' : 'Przychód dnia', data: v, backgroundColor: v.map(x => (x < 0 ? DC.lossSoft : DC.accentSoft)), hoverBackgroundColor: v.map(x => (x < 0 ? DC.loss : DC.accent)), borderRadius: 3, maxBarThickness: 18, order: 3 },
        { type: 'line', label: 'Średnia 7 dni', data: m7, borderColor: DC.accent, borderWidth: 2.4, tension: 0.3, pointRadius: 0, pointHoverRadius: 3, fill: false, order: 1 },
        { type: 'line', label: 'Średnia 28 dni', data: m28, borderColor: DC.ink, borderWidth: 1.4, borderDash: [5, 4], tension: 0.3, pointRadius: 0, fill: false, order: 2 }
      ]
    },
    options: {
      maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: {
          ...TOOLTIP, displayColors: true,
          callbacks: {
            title: items => `${DOW_PL[isoDow(view[items[0].dataIndex])]} ${fmtDate(view[items[0].dataIndex])}`,
            label: c => `${c.dataset.label}: ${fmtPLN0(c.parsed.y)}`,
            afterBody: items => { const n = counts[items[0].dataIndex]; return n ? `${n} ${plural(n, 'transakcja', 'transakcje', 'transakcji')}` : ''; }
          }
        }
      },
      scales: { x: { ...axisCat(), ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 14, maxRotation: 0 } }, y: axisPLN() }
    }
  });
}

/* ============================================================
   Kanały w wybranym okresie
   ============================================================ */
function channelRows(list) {
  const total = aggSales(list);
  return [...groupBy(list, s => s.channel || '—').entries()]
    .map(([name, l]) => {
      const a = aggSales(l);
      return { name, ...a, share: total.pnl > 0 ? a.pnl / total.pnl * 100 : null, revShare: total.gross > 0 ? a.gross / total.gross * 100 : null };
    })
    .sort((a, b) => b.pnl - a.pnl);
}

function chanResolve(list) {
  const t = today();
  const p = dash.preset;
  const a = chanRange.anchor || t;
  let from, to, label;
  if (p === 'week') {
    from = isoWeekStart(a); to = isoAdd(from, 6);
    label = `Tydzień ${isoWeekNo(from)} · ${fmtRange(from, to)}`;
  } else if (p === 'month') {
    const ym = a.slice(0, 7);
    from = `${ym}-01`; to = monthEnd(ym);
    label = cap(monthName(ym));
  } else if (p === 'year') {
    const y = a.slice(0, 4);
    from = `${y}-01-01`; to = `${y}-12-31`;
    label = `Rok ${y}`;
  } else if (p === 'all') {
    from = list.reduce((m, s) => (s.date < m ? s.date : m), t); to = t;
    label = 'Cała historia';
  } else {
    if (!chanRange.from || !chanRange.to) { chanRange.from = isoAdd(t, -29); chanRange.to = t; }
    from = chanRange.from; to = chanRange.to;
    if (from > to) [from, to] = [to, from];
    label = `${p === 'r30' ? '30 dni' : 'Własny zakres'} · ${fmtRange(from, to)}`;
  }

  /* Porównanie do tego samego dnia: okres w toku ucinamy na dziś,
     a poprzedni okres bierzemy od początku do analogicznego dnia. */
  const effTo = to < t ? to : t;
  let prev = null;
  if (p !== 'all' && effTo >= from) {
    if (p === 'week') prev = [isoAdd(from, -7), isoAdd(effTo, -7)];
    else if (p === 'month') {
      const pym = addMonths(from.slice(0, 7), -1);
      prev = effTo === to
        ? [`${pym}-01`, monthEnd(pym)] // miesiąc zamknięty — cały poprzedni
        : [`${pym}-01`, `${pym}-${pad2(Math.min(Number(effTo.slice(8, 10)), daysInMonth(pym)))}`];
    } else if (p === 'year') {
      const y = Number(from.slice(0, 4)) - 1;
      const md = effTo.slice(5) === '02-29' ? '02-28' : effTo.slice(5);
      prev = [`${y}-01-01`, `${y}-${md}`];
    } else {
      const len = isoDiff(from, effTo) + 1;
      prev = [isoAdd(from, -len), isoAdd(from, -1)];
    }
  }
  return { from, to, effTo, label, prev, partial: to > t, future: from > t };
}

function chanShift(dir) {
  const r = chanResolve(dashSales());
  const p = dash.preset;
  if (p === 'week') chanRange.anchor = isoAdd(r.from, 7 * dir);
  else if (p === 'month') chanRange.anchor = `${addMonths(r.from.slice(0, 7), dir)}-01`;
  else if (p === 'year') chanRange.anchor = `${Number(r.from.slice(0, 4)) + dir}-01-01`;
  else if (p === 'r30' || p === 'custom') {
    const len = isoDiff(r.from, r.to) + 1;
    chanRange.from = isoAdd(r.from, len * dir);
    chanRange.to = isoAdd(r.to, len * dir);
    dash.preset = 'custom';
  }
  renderAnalytics();
}

function renderChannelBoard(list, t) {
  const r = chanResolve(list);
  el('chan-label').textContent = r.label;
  el('chan-from').value = r.from;
  el('chan-to').value = r.to;
  el('chan-prev').disabled = dash.preset === 'all';
  el('chan-next').disabled = dash.preset === 'all' || r.to >= t;

  const cur = salesBetween(list, r.from, r.to);
  const A = aggSales(cur);
  const P = r.prev ? aggBetween(list, ...r.prev) : null;
  const cell = (k, v, d, cls = '') => `<div class="cell"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="d">${d || ''}</div></div>`;
  const dc = (key, invert) => (P ? deltaChip(A[key], P[key], invert) : '');
  el('chan-kpi').innerHTML =
    cell('Przychód', fmtPLN0(A.gross), dc('gross')) +
    cell('Koszt towaru', fmtPLN0(A.cogs), dc('cogs', true)) +
    cell('Prowizje', fmtPLN0(A.commission), P ? `${deltaChip(A.commission, P.commission, true)} <small>${fmtPct(A.feePct, false, 1)} przych.</small>` : `<small>${fmtPct(A.feePct, false, 1)} przych.</small>`) +
    cell('Wysyłka', fmtPLN0(A.shipping), dc('shipping', true)) +
    cell('Zysk', fmtPLN0(A.pnl, true), dc('pnl'), posClass(A.pnl)) +
    cell('Marża', fmtPct(A.margin, false, 1), P ? ppChip(A.margin, P.margin) : '') +
    cell('ROI', fmtPct(A.roi, true, 1), P ? ppChip(A.roi, P.roi) : '', posClass(A.roi)) +
    cell('Transakcje', String(A.n), dc('n')) +
    cell('Zwroty', String(A.returns), A.returns ? `<small>${fmtPLN0(A.refunds)} oddane</small>` : '<small>brak</small>', A.returns ? 'warn' : '') +
    cell('Śr. koszyk', fmtPLN0(A.aov), P ? deltaChip(A.aov || 0, P.aov || 0) : '');
  el('chan-cmp').innerHTML = r.future
    ? 'Okres jeszcze się nie zaczął.'
    : P
      ? `Zmiany vs <b>${fmtRange(...r.prev)}</b>${r.partial ? ' — okres w toku, więc porównanie do tego samego dnia' : ''}. Koszty rosnące szybciej niż przychód świecą na czerwono.`
      : 'Cała historia — bez okresu porównawczego.';

  const rows = channelRows(cur);
  renderChannelMix(rows);
  renderChannelInsights(rows, A);
  renderChannelTable(rows, A);
}

function renderChannelMix(rows) {
  const box = el('chan-mix-box');
  box.style.height = `${Math.max(170, rows.length * 42 + 70)}px`;
  if (!rows.length) { renderChart('chart-chan-mix', null); return; }
  const pct = dash.unit === 'pct';
  const val = (r, v) => (pct ? (r.gross > 0 ? v / r.gross * 100 : 0) : v);
  const parts = [
    ['Koszt towaru', 'cogs', DC.cogs],
    ['Prowizje', 'commission', DC.commission],
    ['Wysyłka', 'shipping', DC.shipping],
    ['Zysk', 'pnl', null]
  ];
  renderChart('chart-chan-mix', {
    type: 'bar',
    data: {
      labels: rows.map(r => r.name),
      datasets: parts.map(([label, key, color]) => ({
        label, data: rows.map(r => val(r, r[key])),
        backgroundColor: color || rows.map(r => (r.pnl >= 0 ? DC.profit : DC.loss)),
        borderWidth: 0, maxBarThickness: 26, borderSkipped: false
      }))
    },
    options: {
      indexAxis: 'y', maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', axis: 'y', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: {
          ...TOOLTIP, displayColors: true,
          callbacks: {
            title: items => { const r = rows[items[0].dataIndex]; return `${r.name} · przychód ${fmtPLN0(r.gross)}`; },
            label: c => {
              const r = rows[c.dataIndex], key = parts[c.datasetIndex][1];
              return `${c.dataset.label}: ${fmtPLN0(r[key])} · ${r.gross > 0 ? fmtPct(r[key] / r.gross * 100, false, 1) : '—'} przychodu`;
            }
          }
        }
      },
      scales: {
        x: { ...(pct ? axisPct() : axisPLN()), stacked: true },
        y: { ...axisCat(), stacked: true }
      }
    }
  });
}

function renderChannelInsights(rows, A) {
  const wrap = el('chan-insights');
  if (!rows.length) { wrap.innerHTML = emptyBox('hub', 'Brak sprzedaży w tym okresie', 'Zmień okres albo przesuń strzałkami.'); return; }
  const items = [];
  const best = rows[0];
  items.push(['emoji_events', 'pos', `Najwięcej zarabia <b>${esc(best.name)}</b>`,
    `${fmtPLN0(best.pnl, true)} zysku${best.share != null ? ` · ${fmtPct(best.share, false, 0)} całego zysku` : ''} przy ${fmtPct(best.revShare, false, 0)} przychodu`]);
  if (rows.length > 1) {
    const withRoi = rows.filter(r => r.roi != null);
    const topRoi = [...withRoi].sort((a, b) => b.roi - a.roi)[0];
    if (topRoi) items.push(['percent', 'accent', `Najwyższy ROI: <b>${esc(topRoi.name)}</b>`,
      `${fmtPct(topRoi.roi, true, 0)} na koszcie towaru · marża ${fmtPct(topRoi.margin, false, 0)}`]);
    const feeTop = [...rows].filter(r => r.commission > 0.5).sort((a, b) => b.feePct - a.feePct)[0];
    if (feeTop) items.push(['payments', 'warn', `Najdroższy kanał: <b>${esc(feeTop.name)}</b>`,
      `prowizje ${fmtPct(feeTop.feePct, false, 1)} przychodu · ${fmtPLN0(feeTop.commission)} oddane platformie`]);
    const bigRev = [...rows].sort((a, b) => b.gross - a.gross)[0];
    if (bigRev.name !== best.name) items.push(['warning', 'warn', `<b>${esc(bigRev.name)}</b> ma największy obrót, ale nie największy zysk`,
      `przychód ${fmtPLN0(bigRev.gross)}, zysk ${fmtPLN0(bigRev.pnl, true)} — sprawdź prowizje i ceny`]);
  }
  const losers = rows.filter(r => r.pnl < 0);
  if (losers.length) items.push(['trending_down', 'neg', `Strata na: ${losers.map(r => `<b>${esc(r.name)}</b>`).join(', ')}`,
    `razem ${fmtPLN0(sum(losers, r => r.pnl))} — sprzedaż poniżej kosztu`]);
  const costShare = A.gross > 0 ? (A.commission + A.shipping) / A.gross * 100 : null;
  if (costShare != null) items.push(['local_shipping', '', 'Koszty transakcyjne łącznie',
    `${fmtPLN0(A.commission + A.shipping)} · ${fmtPct(costShare, false, 1)} przychodu (prowizje ${fmtPLN0(A.commission)}, wysyłka ${fmtPLN0(A.shipping)})`]);

  wrap.innerHTML = `<ul class="cd-insights">${items.map(([icon, tone, t, s]) => `
    <li class="${tone}"><span class="material-symbols-outlined">${icon}</span><div><div class="t">${t}</div><div class="s">${s}</div></div></li>`).join('')}</ul>`;
}

function renderChannelTable(rows, A) {
  const wrap = el('chan-table');
  if (!rows.length) { wrap.innerHTML = ''; return; }
  const maxShare = Math.max(...rows.map(r => Math.max(0, r.share || 0)), 1);
  const topRoi = rows.length > 1 ? [...rows].filter(r => r.roi != null).sort((a, b) => b.roi - a.roi)[0] : null;
  const topFee = rows.length > 1 ? [...rows].filter(r => r.commission > 0.5).sort((a, b) => b.feePct - a.feePct)[0] : null;
  const tags = r => [
    rows.length > 1 && r === rows[0] && r.pnl > 0 ? '<span class="cd-ch-tag best">top zysk</span>' : '',
    topRoi && r === topRoi ? '<span class="cd-ch-tag roi">top ROI</span>' : '',
    topFee && r === topFee ? '<span class="cd-ch-tag fee">najdroższy</span>' : ''
  ].join('');
  wrap.innerHTML = `<table class="tc-tbl cd-chan-tbl">
    <thead><tr>
      <th>Kanał</th><th class="num">Szt.</th><th class="num">Przychód</th><th class="num">Koszt towaru</th>
      <th class="num">Prowizje</th><th class="num">Wysyłka</th><th class="num">Zysk</th><th class="num">Marża</th>
      <th class="num">ROI</th><th class="num">Prowizje % przych.</th><th class="num">Zysk / szt.</th><th>Udział w zysku</th>
    </tr></thead>
    <tbody>${rows.map(r => `
      <tr>
        <td><span class="cd-ch-name">${esc(r.name)}</span>${tags(r)}</td>
        <td class="num">${r.n}</td>
        <td class="num">${fmtPLN0(r.gross)}</td>
        <td class="num cd-muted">${fmtPLN0(r.cogs)}</td>
        <td class="num cd-muted">${fmtPLN0(r.commission)}</td>
        <td class="num cd-muted">${fmtPLN0(r.shipping)}</td>
        <td class="num ${posClass(r.pnl)}"><strong>${fmtPLN0(r.pnl, true)}</strong></td>
        <td class="num ${posClass(r.margin)}">${fmtPct(r.margin, false, 1)}</td>
        <td class="num ${posClass(r.roi)}">${fmtPct(r.roi, true, 1)}</td>
        <td class="num">${fmtPct(r.feePct, false, 1)}</td>
        <td class="num ${posClass(r.ppu)}">${fmtPLN0(r.ppu, true)}</td>
        <td><div class="cd-share"><div class="track"><i style="width:${Math.max(0, r.share || 0) / maxShare * 100}%"></i></div><span>${r.share == null ? '—' : fmtPct(r.share, false, 0)}</span></div></td>
      </tr>`).join('')}</tbody>
    <tfoot><tr>
      <td>Razem</td><td class="num">${A.n}</td><td class="num">${fmtPLN0(A.gross)}</td><td class="num">${fmtPLN0(A.cogs)}</td>
      <td class="num">${fmtPLN0(A.commission)}</td><td class="num">${fmtPLN0(A.shipping)}</td>
      <td class="num ${posClass(A.pnl)}">${fmtPLN0(A.pnl, true)}</td><td class="num">${fmtPct(A.margin, false, 1)}</td>
      <td class="num">${fmtPct(A.roi, true, 1)}</td><td class="num">${fmtPct(A.feePct, false, 1)}</td>
      <td class="num">${fmtPLN0(A.ppu, true)}</td><td></td>
    </tr></tfoot></table>`;
}

/* ============================================================
   Trend: tygodnie / miesiące
   ============================================================ */
function trendPeriods(list, gran, t) {
  const week = gran === 'week';
  const keyOf = d => (week ? isoWeekStart(d) : d.slice(0, 7));
  const first = list.reduce((m, s) => (s.date < m ? s.date : m), t);
  const keys = [];
  if (week) for (let k = isoWeekStart(first); k <= isoWeekStart(t); k = isoAdd(k, 7)) keys.push(k);
  else for (let k = first.slice(0, 7); k <= t.slice(0, 7); k = addMonths(k, 1)) keys.push(k);
  const by = groupBy(list, s => keyOf(s.date));
  return keys.map(k => {
    const current = k === keyOf(t);
    /* Okres w toku porównujemy z poprzednim do tego samego dnia. */
    let prevRange;
    if (week) prevRange = current ? [isoAdd(k, -7), isoAdd(t, -7)] : [isoAdd(k, -7), isoAdd(k, -1)];
    else {
      const pym = addMonths(k, -1);
      prevRange = current
        ? [`${pym}-01`, `${pym}-${pad2(Math.min(Number(t.slice(8, 10)), daysInMonth(pym)))}`]
        : [`${pym}-01`, monthEnd(pym)];
    }
    return {
      key: k, current, prevRange, ...aggSales(by.get(k) || []),
      label: week ? shortDate(k) : monthLabel(k),
      title: week ? `Tydzień ${isoWeekNo(k)} · ${fmtRange(k, isoAdd(k, 6))}` : cap(monthName(k))
    };
  });
}

function renderTrend(list, t) {
  const week = dash.gran === 'week';
  const all = trendPeriods(list, dash.gran, t);
  const shown = all.slice(-(week ? 26 : 24));

  /* Jedna miara naraz (przełącznik „Miara tempa”) — przychód na wspólnej
     skali spłaszczał zysk tak, że nie dało się go śledzić. */
  const pnlMode = dash.metric === 'pnl';
  const val = p => (pnlMode ? p.pnl : p.gross);
  el('trend-title').textContent = pnlMode ? 'Zysk per okres' : 'Przychód per okres';
  el('cum-title').textContent = pnlMode ? 'Zysk skumulowany' : 'Sprzedaż skumulowana';
  el('trend-sub').textContent = `${week ? `ostatnie ${shown.length} tyg.` : `ostatnie ${shown.length} mies.`} · linia: marża`;
  const barColor = p => (pnlMode
    ? (p.pnl < 0 ? (p.current ? DC.lossSoft : DC.loss) : (p.current ? 'rgba(11,138,74,0.35)' : DC.profit))
    : (p.current ? DC.accentSoft : DC.accent));
  renderChart('chart-trend', {
    data: {
      labels: shown.map(p => p.label),
      datasets: [
        { type: 'bar', label: pnlMode ? 'Zysk' : 'Przychód', data: shown.map(val), backgroundColor: shown.map(barColor), borderRadius: 3, maxBarThickness: 30, order: 2 },
        { type: 'line', label: 'Marża %', data: shown.map(p => p.margin), borderColor: DC.ink, borderWidth: 1.6, tension: 0.25, pointRadius: 2, fill: false, yAxisID: 'y1', spanGaps: true, order: 1 }
      ]
    },
    options: {
      maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: {
          ...TOOLTIP, displayColors: true,
          callbacks: {
            title: items => { const p = shown[items[0].dataIndex]; return p.title + (p.current ? ' (w toku)' : ''); },
            label: c => (c.dataset.yAxisID === 'y1' ? `Marża: ${fmtPct(c.parsed.y, false, 1)}` : `${c.dataset.label}: ${fmtPLN0(c.parsed.y)}`),
            afterBody: items => {
              const p = shown[items[0].dataIndex];
              return [pnlMode ? `Przychód: ${fmtPLN0(p.gross)}` : `Zysk: ${fmtPLN0(p.pnl, true)}`, `${p.n} transakcji`];
            }
          }
        }
      },
      scales: {
        x: { ...axisCat(), ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 14, maxRotation: 0 } },
        y: axisPLN(),
        y1: { position: 'right', grid: { display: false }, border: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 }, callback: v => v + '%' } }
      }
    }
  });

  /* Narastająco od pierwszej sprzedaży — pełna historia. */
  let cg = 0, cp = 0;
  const cumG = all.map(p => (cg += p.gross)), cumP = all.map(p => (cp += p.pnl));
  el('cum-sub').textContent = pnlMode
    ? `łącznie ${fmtPLN0(cp, true)} zysku z ${fmtPLN0(cg)} przychodu`
    : `łącznie ${fmtPLN0(cg)} przychodu · ${fmtPLN0(cp, true)} zysku`;
  renderChart('chart-cum', {
    type: 'line',
    data: {
      labels: all.map(p => p.label),
      datasets: [pnlMode
        ? { label: 'Zysk narastająco', data: cumP, borderColor: DC.profit, backgroundColor: 'rgba(11,138,74,0.12)', fill: true, borderWidth: 2.2, tension: 0.2, pointRadius: 0, pointHoverRadius: 3 }
        : { label: 'Przychód narastająco', data: cumG, borderColor: DC.accent, backgroundColor: 'rgba(0,87,192,0.10)', fill: true, borderWidth: 2.2, tension: 0.2, pointRadius: 0, pointHoverRadius: 3 }]
    },
    options: {
      maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: legendBottom(),
        tooltip: { ...TOOLTIP, displayColors: true, callbacks: { title: items => all[items[0].dataIndex].title, label: c => `${c.dataset.label}: ${fmtPLN0(c.parsed.y)}` } }
      },
      scales: { x: { ...axisCat(), ticks: { ...axisCat().ticks, autoSkip: true, maxTicksLimit: 14, maxRotation: 0 } }, y: axisPLN() }
    }
  });

  /* Rachunek wyników: ostatnie 12 okresów, najnowszy na górze. */
  const table = all.slice(-12).reverse();
  el('pl-sub').textContent = `${week ? 'tygodnie' : 'miesiące'} · Δ vs poprzedni okres (bieżący do tego samego dnia)`;
  const T = aggSales(salesBetween(list, week ? table[table.length - 1].key : `${table[table.length - 1].key}-01`, t));
  el('trend-table').innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Okres</th><th class="num">Szt.</th><th class="num">Przychód</th><th class="num">Δ przych.</th><th class="num">Koszt towaru</th>
      <th class="num">Prowizje</th><th class="num">Wysyłka</th><th class="num">Zysk</th><th class="num">Δ zysku</th><th class="num">Marża</th><th class="num">ROI</th>
    </tr></thead>
    <tbody>${table.map(p => {
      const prev = aggBetween(list, ...p.prevRange);
      return `<tr class="${p.current ? 'cd-current' : ''}">
        <td><span class="cd-ch-name">${esc(p.title)}</span>${p.current ? '<span class="cd-ch-tag live">w toku</span>' : ''}</td>
        <td class="num">${p.n}</td>
        <td class="num"><strong>${fmtPLN0(p.gross)}</strong></td>
        <td class="num">${deltaChip(p.gross, prev.gross)}</td>
        <td class="num cd-muted">${fmtPLN0(p.cogs)}</td>
        <td class="num cd-muted">${fmtPLN0(p.commission)}</td>
        <td class="num cd-muted">${fmtPLN0(p.shipping)}</td>
        <td class="num ${posClass(p.pnl)}"><strong>${fmtPLN0(p.pnl, true)}</strong></td>
        <td class="num">${deltaChip(p.pnl, prev.pnl)}</td>
        <td class="num">${fmtPct(p.margin, false, 1)}</td>
        <td class="num ${posClass(p.roi)}">${fmtPct(p.roi, true, 1)}</td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr>
      <td>Razem ${table.length} ${week ? plural(table.length, 'tydzień', 'tygodnie', 'tygodni') : plural(table.length, 'miesiąc', 'miesiące', 'miesięcy')}</td>
      <td class="num">${T.n}</td><td class="num">${fmtPLN0(T.gross)}</td><td></td><td class="num">${fmtPLN0(T.cogs)}</td>
      <td class="num">${fmtPLN0(T.commission)}</td><td class="num">${fmtPLN0(T.shipping)}</td>
      <td class="num ${posClass(T.pnl)}">${fmtPLN0(T.pnl, true)}</td><td></td>
      <td class="num">${fmtPct(T.margin, false, 1)}</td><td class="num">${fmtPct(T.roi, true, 1)}</td>
    </tr></tfoot></table>`;
}

function bindDashEvents() {
  const seg = (id, key, after) => el(id).addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    dashPrefs()[key] = b.dataset.v;
    if (after) after(b.dataset.v);
    saveDashPrefs();
    renderAnalytics();
  });
  seg('dash-metric', 'metric');
  seg('dash-kind', 'kind');
  seg('dash-daily', 'daily');
  seg('dash-gran', 'gran');
  seg('chan-unit', 'unit');
  seg('chan-preset', 'preset', v => {
    chanRange = { anchor: null, from: null, to: null };
    if (v === 'r30') { chanRange.from = isoAdd(today(), -29); chanRange.to = today(); }
  });
  el('chan-prev').addEventListener('click', () => chanShift(-1));
  el('chan-next').addEventListener('click', () => chanShift(1));
  ['chan-from', 'chan-to'].forEach(id => el(id).addEventListener('change', () => {
    const from = el('chan-from').value, to = el('chan-to').value;
    if (!from || !to) return;
    chanRange = { anchor: null, from, to };
    dashPrefs().preset = 'custom';
    renderAnalytics();
  }));
}
function renderReconStrip() {
  el('recon-strip').innerHTML = `
    <div class="cell"><div class="k">Zrealizowany</div><div class="v ${posClass(M.realized)}">${fmtPLN0(M.realized, true)}</div></div>
    <div class="cell"><div class="k">Na papierze</div><div class="v ${posClass(M.unrealized)}">${fmtPLN0(M.unrealized, true)}</div></div>
    <div class="cell"><div class="k">Bulk</div><div class="v">${fmtPLN0(M.bulkValue)}</div></div>
    <div class="cell"><div class="k">Nieprzypisane</div><div class="v ${M.unallocated > 0.5 ? 'warn' : ''}">${fmtPLN0(-M.unallocated)}</div></div>
    <div class="cell"><div class="k">Koszty ogólne</div><div class="v">${fmtPLN0(-M.overhead)}</div></div>
    <div class="cell"><div class="k">Wynik łączny</div><div class="v ${posClass(M.totalResult)}">${fmtPLN0(M.totalResult, true)}</div></div>
    <div class="cell"><div class="k">Różnica</div><div class="v ${Math.abs(M.residual) < 0.01 ? 'pos' : 'neg'}">${Math.abs(M.residual) < 0.01 ? '0 zł' : fmtPLN(M.residual)}</div></div>`;
}

function renderTaxPanel() {
  const held = M.held.filter(c => c.daysHeld != null);
  const free = held.filter(c => c.daysHeld >= 183);
  const soon = held.filter(c => c.daysHeld >= 150 && c.daysHeld < 183);
  const fresh = held.filter(c => c.daysHeld < 150);
  el('tax-sub').textContent = `${held.length} ${plural(held.length, 'pozycja', 'pozycje', 'pozycji')} na stanie`;
  el('tax-strip').innerHTML = `
    <div class="cell"><div class="k">Poza PIT</div><div class="v pos">${free.length}</div></div>
    <div class="cell"><div class="k">Wartość</div><div class="v">${fmtPLN0(sum(free, c => c.marketValue))}</div></div>
    <div class="cell"><div class="k">Blisko progu</div><div class="v warn">${soon.length}</div></div>
    <div class="cell"><div class="k">Świeże</div><div class="v">${fresh.length}</div></div>`;

  const wrap = el('tax-wrap');
  if (!soon.length) {
    wrap.innerHTML = `<div class="cd-note" style="margin:12px 14px">
      ${free.length ? `<strong>${nCards(free.length)}</strong> przekroczyło 6 miesięcy — sprzedaż tych pozycji nie rodzi obowiązku PIT.` : 'Żadna pozycja nie przekroczyła jeszcze 6 miesięcy.'}
      Karty kupione poniżej 1000 zł i sprzedane przed upływem pół roku podlegają PIT od dochodu — trzymaj dowody zakupu.
    </div>`;
    return;
  }
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr><th>Karta</th><th class="num">Dni</th><th class="num">Do progu</th><th class="num">Wycena</th><th class="num">Zysk na papierze</th></tr></thead>
    <tbody>${[...soon].sort((a, b) => b.daysHeld - a.daysHeld).map(c => `
      <tr class="clickable" onclick="openCardDrawer('${c.id}')">
        <td><div class="cd-name"><span class="t">${esc(cardTitle(c))}</span><span class="s">kupiona ${fmtDate(c.date)}</span></div></td>
        <td class="num">${c.daysHeld}</td>
        <td class="num cd-warn">${183 - c.daysHeld}</td>
        <td class="num">${fmtPLN0(c.marketValue)}</td>
        <td class="num ${posClass(c.pnl)}">${fmtPLN0(c.pnl, true)}</td>
      </tr>`).join('')}</tbody></table>`;
}

/* ============================================================
   WATCHLISTA
   ============================================================ */
const PRIO_LABEL = { high: 'wysoki', mid: 'średni', low: 'niski' };

function renderWatchlist() {
  const wrap = el('watch-wrap');
  if (!state.watchlist.length) {
    wrap.innerHTML = emptyBox('visibility', 'Watchlista pusta', 'Zapisz karty, na które polujesz, razem z ceną, przy której to okazja. Emocje z licytacji nie podniosą Ci wtedy progu.');
    return;
  }
  const order = { high: 0, mid: 1, low: 2 };
  const rows = [...state.watchlist].sort((a, b) => (order[a.priority] ?? 3) - (order[b.priority] ?? 3));
  wrap.innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Karta</th><th>Produkt</th><th>Priorytet</th><th class="num">Cel</th><th class="num">Rynek dziś</th>
      <th class="num">Luka</th><th class="num">Budżet</th><th>Notatka</th><th style="width:80px"></th>
    </tr></thead>
    <tbody>${rows.map(w => {
      const target = num(w.target), market = num(w.market);
      const gap = market && target ? (market - target) / target * 100 : null;
      const ready = gap != null && gap <= 0;
      return `<tr>
        <td><strong>${esc(w.name)}</strong></td>
        <td class="cd-muted">${esc(w.product || '—')}</td>
        <td><span class="cd-prio ${w.priority || 'mid'}">${PRIO_LABEL[w.priority] || 'średni'}</span></td>
        <td class="num">${fmtPLN0(target)}</td>
        <td class="num">${market ? fmtPLN0(market) : '—'}</td>
        <td class="num gap ${ready ? 'cd-pos' : gap != null ? 'cd-warn' : ''}">${gap == null ? '—' : (ready ? 'kupuj ' : '') + fmtPct(gap)}</td>
        <td class="num cd-muted">${w.budget ? fmtPLN0(num(w.budget)) : '—'}</td>
        <td class="cd-muted" style="max-width:260px">${esc(w.note || '—')}</td>
        <td><div class="row-actions">
          <button class="row-btn" title="Edytuj" onclick="openWatchModal('${w.id}')"><span class="material-symbols-outlined">edit</span></button>
          <button class="row-btn danger" title="Usuń" onclick="deleteWatch('${w.id}')"><span class="material-symbols-outlined">delete</span></button>
        </div></td>
      </tr>`;
    }).join('')}</tbody></table>`;
}

/* ============================================================
   Modale — obsługa ogólna
   ============================================================ */
function openModal(id) { const m = el(id); if (m) m.classList.add('on'); }
function closeModal(id) { const m = el(id); if (m) m.classList.remove('on'); }
function closeAllModals() { document.querySelectorAll('.tc-modal-ov.on').forEach(m => m.classList.remove('on')); }
function setVal(id, v) { const e = el(id); if (e) e.value = v == null ? '' : v; }
function getVal(id) { const e = el(id); return e ? e.value : ''; }
function setChecked(id, v) { const e = el(id); if (e) e.checked = !!v; syncCheckLabel(e); }
function isChecked(id) { const e = el(id); return e ? e.checked : false; }
function syncCheckLabel(input) {
  if (!input) return;
  const label = input.closest('.cd-check');
  if (label) label.classList.toggle('on', input.checked);
}

function fillSelect(id, options, selected, placeholder) {
  const s = el(id);
  if (!s) return;
  s.innerHTML = (placeholder ? `<option value="">${esc(placeholder)}</option>` : '')
    + options.map(o => {
      const value = typeof o === 'string' ? o : o.value;
      const label = typeof o === 'string' ? o : o.label;
      return `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
    }).join('');
}

function fillDatalist(id, values) {
  const dl = el(id);
  if (!dl) return;
  dl.innerHTML = [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pl'))
    .map(v => `<option value="${esc(v)}"></option>`).join('');
}

function refreshDatalists() {
  fillDatalist('dl-players', [...state.cards.map(c => c.player), ...state.watchlist.map(w => w.name)]);
  fillDatalist('dl-teams', state.cards.map(c => c.team));
  fillDatalist('dl-products', [...state.cards.map(c => c.product), ...SUGGEST.products]);
  fillDatalist('dl-box-products', [...state.boxes.map(b => b.name), ...SUGGEST.products]);
  fillDatalist('dl-brands', [...state.cards.map(c => c.brand), ...state.boxes.map(b => b.brand), ...SUGGEST.brands]);
  fillDatalist('dl-parallels', [...state.cards.map(c => c.parallel), ...SUGGEST.parallels]);
  fillDatalist('dl-seasons', [...state.cards.map(c => c.season), ...state.boxes.map(b => b.season), ...SUGGEST.seasons]);
  fillDatalist('dl-channels', [...state.cards.map(c => c.source), ...state.boxes.map(b => b.source), ...SUGGEST.buyChannels]);
  fillDatalist('dl-val-sources', [...state.valuations.map(v => v.source), ...SUGGEST.valSources]);

  const players = [...new Set(state.cards.map(c => c.player).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  const products = [...new Set(state.cards.map(c => c.product).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  fillSelect('f-player', players, colFilters.player, 'Każdy zawodnik');
  fillSelect('f-product', products, colFilters.product, 'Każdy produkt');
  const channels = [...new Set(M.sales.map(s => s.channel).filter(Boolean))];
  fillSelect('f-sale-channel', channels, saleFilters.channel, 'Każdy kanał');
}

/* ============================================================
   Modal: karta
   ============================================================ */
function openCardModal(cardId, prefill) {
  editing.card = cardId || null;
  const c = cardId ? state.cards.find(x => x.id === cardId) : null;
  el('card-modal-title').textContent = c ? 'Edycja karty' : 'Nowa karta';
  el('cf-save-next').style.display = c ? 'none' : '';

  const src = c || Object.assign({
    player: '', team: '', product: '', brand: '', season: '', number: '', parallel: '', run: '', serial: '',
    rookie: false, auto: false, patch: false, condition: 'NM-MT', grade: null,
    acq: 'single', boxId: '', date: today(), price: '', currency: 'PLN', fx: '',
    shipping: '', fees: '', customs: '', source: '', notes: ''
  }, prefill || {});

  setVal('cf-player', src.player); setVal('cf-team', src.team); setVal('cf-product', src.product);
  setVal('cf-brand', src.brand); setVal('cf-season', src.season); setVal('cf-number', src.number);
  setVal('cf-parallel', src.parallel); setVal('cf-run', src.run); setVal('cf-serial', src.serial);
  setChecked('cf-rookie', src.rookie); setChecked('cf-auto', src.auto); setChecked('cf-patch', src.patch);
  setVal('cf-condition', src.condition || 'NM-MT');
  setVal('cf-grade-company', (src.grade && src.grade.company) || '');
  setVal('cf-grade-value', (src.grade && src.grade.value) || '');
  setVal('cf-grade-cert', (src.grade && src.grade.cert) || '');
  setVal('cf-acq', src.acq || 'single');
  setVal('cf-date', src.date || today());
  setVal('cf-price', src.price); setVal('cf-currency', src.currency || 'PLN');
  setVal('cf-fx', src.fx || (src.currency && src.currency !== 'PLN' ? settings.fx[src.currency] : ''));
  setVal('cf-shipping', src.shipping); setVal('cf-fees', src.fees); setVal('cf-customs', src.customs);
  setVal('cf-source', src.source); setVal('cf-notes', src.notes);
  fillSelect('cf-vat-doc', vatDocOptions(!!c && !c.vatDoc), c ? vatDocOf(c) : (src.vatDoc || settings.vat.defaultDoc));
  setVal('cf-vat-in', src.vatIn != null ? src.vatIn : '');

  const boxOptions = state.boxes.filter(b => b.status !== 'sold').map(b => ({ value: b.id, label: `${b.name} · ${fmtDate(b.date)}` }));
  fillSelect('cf-box', boxOptions, src.boxId, '— wybierz box —');

  const cur = M.byId.get(cardId);
  setVal('cf-market', cur && cur.hasValuation ? cur.marketValue.toFixed(2) : '');
  setVal('cf-market-date', cur && cur.lastValuationDate ? cur.lastValuationDate : today());
  const lastVal = cur && cur.valuations.length ? cur.valuations[cur.valuations.length - 1] : null;
  setVal('cf-market-source', lastVal ? lastVal.source : '');

  toggleBoxPicker();
  updateCardCalc();
  openModal('card-modal');
  setTimeout(() => el('cf-player').focus(), 60);
}

function toggleBoxPicker() {
  el('cf-box-wrap').style.display = getVal('cf-acq') === 'box' ? '' : 'none';
}

function updateCardCalc() {
  const currency = getVal('cf-currency');
  const fx = fxFor(currency, getVal('cf-fx'));
  const own = (num(getVal('cf-price')) + num(getVal('cf-shipping')) + num(getVal('cf-fees'))) * fx + num(getVal('cf-customs'));
  const acq = getVal('cf-acq');
  const existing = editing.card ? M.byId.get(editing.card) : null;
  const basis = acq === 'box' ? (existing ? existing.basis : 0) : own;
  const market = num(getVal('cf-market'));
  const pnl = market > 0 ? market - basis : null;
  let vatCell = '';
  if (vatOn() && acq !== 'box') {
    const probe = { price: getVal('cf-price'), shipping: getVal('cf-shipping'), fees: getVal('cf-fees'), currency, fx: getVal('cf-fx'), vatDoc: getVal('cf-vat-doc'), vatIn: getVal('cf-vat-in'), acq, date: getVal('cf-date') };
    const pv = purchaseVat(probe);
    el('cf-vat-hint').textContent = vatDocHint(pv.doc, getVal('cf-date'));
    el('cf-vat-in').placeholder = (pv.doc === 'fv' || pv.doc === 'oss') ? vatInGross(purchaseGoodsPLN(probe)).toFixed(2) : (pv.doc === 'wnt' ? (purchaseGoodsPLN(probe) * vatRate() / 100).toFixed(2) : '0,00');
    vatCell = `<div class="cell"><div class="k">Koszt netto po odliczeniu VAT</div><div class="v">${fmtPLN(own - pv.deductible)}</div></div>`;
  }
  el('cf-calc').innerHTML = vatCell + `
    <div class="cell"><div class="k">${acq === 'box' ? 'Koszt z alokacji boxa' : 'Koszt nabycia'}</div><div class="v">${fmtPLN(basis)}</div>${acq === 'box' && !existing ? '<div class="k" style="text-transform:none;letter-spacing:0;font-weight:500;margin-top:2px">policzy się po zapisie</div>' : ''}</div>
    <div class="cell"><div class="k">Kurs</div><div class="v">${currency === 'PLN' ? '1,00' : fx.toFixed(4)}</div></div>
    <div class="cell"><div class="k">Wycena</div><div class="v">${market > 0 ? fmtPLN(market) : '—'}</div></div>
    <div class="cell"><div class="k">P&L na papierze</div><div class="v ${pnl == null ? '' : posClass(pnl)}">${pnl == null ? '—' : fmtPLN(pnl, true)}</div></div>
    <div class="cell"><div class="k">ROI</div><div class="v ${pnl == null ? '' : posClass(pnl)}">${pnl == null || basis <= 0 ? '—' : fmtPct(pnl / basis * 100)}</div></div>`;
}

function readCardForm() {
  const player = getVal('cf-player').trim();
  if (!player) { toast('Podaj przynajmniej zawodnika', 'err'); return null; }
  const acq = getVal('cf-acq');
  if (acq === 'box' && !getVal('cf-box')) { toast('Wybierz box, z którego pochodzi karta', 'err'); return null; }
  const company = getVal('cf-grade-company');
  return {
    player,
    team: getVal('cf-team').trim(),
    product: getVal('cf-product').trim(),
    brand: getVal('cf-brand').trim(),
    season: getVal('cf-season').trim(),
    number: getVal('cf-number').trim(),
    parallel: getVal('cf-parallel').trim(),
    run: getVal('cf-run').trim(),
    serial: getVal('cf-serial').trim(),
    rookie: isChecked('cf-rookie'),
    auto: isChecked('cf-auto'),
    patch: isChecked('cf-patch'),
    condition: getVal('cf-condition'),
    grade: company ? { company, value: getVal('cf-grade-value').trim(), cert: getVal('cf-grade-cert').trim() } : null,
    acq,
    boxId: acq === 'box' ? getVal('cf-box') : '',
    date: getVal('cf-date') || today(),
    price: num(getVal('cf-price')),
    currency: getVal('cf-currency'),
    fx: numOrNull(getVal('cf-fx')),
    shipping: num(getVal('cf-shipping')),
    fees: num(getVal('cf-fees')),
    customs: num(getVal('cf-customs')),
    source: getVal('cf-source').trim(),
    notes: getVal('cf-notes').trim(),
    ...(vatOn() && acq !== 'box' ? { vatDoc: getVal('cf-vat-doc') || undefined, vatIn: numOrNull(getVal('cf-vat-in')) } : {})
  };
}

function upsertValuation(cardId, date, value, source) {
  if (value === null || !Number.isFinite(value)) return;
  const d = date || today();
  const found = state.valuations.find(v => v.cardId === cardId && v.date === d);
  if (found) { found.value = value; found.source = source || found.source; }
  else state.valuations.push({ id: uid('val'), cardId, date: d, value, source: source || '' });
}

function saveCard(addAnother) {
  const data = readCardForm();
  if (!data) return;
  let id = editing.card;
  if (id) {
    const idx = state.cards.findIndex(c => c.id === id);
    state.cards[idx] = { ...state.cards[idx], ...data };
  } else {
    id = uid('card');
    state.cards.push({ id, status: 'held', createdAt: new Date().toISOString(), ...data });
  }
  const market = numOrNull(getVal('cf-market'));
  if (market !== null && market > 0) upsertValuation(id, getVal('cf-market-date') || data.date, market, getVal('cf-market-source'));
  if (data.boxId) reallocateBox(data.boxId);

  saveState();
  renderAll();
  toast(editing.card ? 'Karta zaktualizowana' : 'Karta dodana', 'ok');
  if (addAnother) {
    editing.card = null;
    ['cf-player', 'cf-number', 'cf-serial', 'cf-market', 'cf-notes'].forEach(f => setVal(f, ''));
    setChecked('cf-rookie', false); setChecked('cf-auto', false); setChecked('cf-patch', false);
    updateCardCalc();
    el('cf-player').focus();
  } else {
    closeModal('card-modal');
  }
}

function deleteCard(id) {
  const c = state.cards.find(x => x.id === id);
  if (!c) return;
  if (!confirm(`Usunąć „${cardTitle(c)}"? Znikną też jej wyceny.`)) return;
  state.cards = state.cards.filter(x => x.id !== id);
  state.valuations = state.valuations.filter(v => v.cardId !== id);
  state.gradings.forEach(g => { g.cardIds = (g.cardIds || []).filter(x => x !== id); });
  if (c.boxId) reallocateBox(c.boxId);
  saveState();
  renderAll();
  closeDrawer();
  toast('Karta usunięta');
}

/* ============================================================
   Modal: box
   ============================================================ */
function openBoxModal(boxId) {
  editing.box = boxId || null;
  const b = boxId ? state.boxes.find(x => x.id === boxId) : null;
  el('box-modal-title').textContent = b ? 'Edycja boxa' : 'Nowy box';
  const src = b || {
    name: '', brand: '', season: '', format: 'hobby', purpose: 'rip',
    date: today(), price: '', qty: 1, currency: 'PLN', fx: '', shipping: '', customs: '', fees: '', source: '', notes: ''
  };
  setVal('bf-name', src.name); setVal('bf-brand', src.brand); setVal('bf-season', src.season);
  setVal('bf-format', src.format || 'hobby'); setVal('bf-purpose', src.purpose || 'rip');
  setVal('bf-date', src.date || today()); setVal('bf-price', src.price);
  setVal('bf-qty', b ? 1 : 1);
  setVal('bf-currency', src.currency || 'PLN');
  setVal('bf-fx', src.fx || (src.currency && src.currency !== 'PLN' ? settings.fx[src.currency] : ''));
  setVal('bf-shipping', src.shipping); setVal('bf-customs', src.customs); setVal('bf-fees', src.fees);
  setVal('bf-source', src.source); setVal('bf-notes', src.notes);
  fillSelect('bf-vat-doc', vatDocOptions(!!b && !b.vatDoc), b ? vatDocOf(b) : settings.vat.defaultDoc);
  setVal('bf-vat-in', b && b.vatIn != null ? b.vatIn : '');
  el('bf-qty').closest('.ff').style.display = b ? 'none' : '';
  el('bf-delete').style.display = b ? '' : 'none';
  updateBoxCalc();
  openModal('box-modal');
  setTimeout(() => el('bf-name').focus(), 60);
}

function updateBoxCalc() {
  const currency = getVal('bf-currency');
  const fx = fxFor(currency, getVal('bf-fx'));
  const qty = Math.max(1, Math.round(num(getVal('bf-qty')) || 1));
  const landed = (num(getVal('bf-price')) + num(getVal('bf-shipping')) + num(getVal('bf-fees'))) * fx + num(getVal('bf-customs'));
  let vatCells = '';
  if (vatOn()) {
    const probe = { price: getVal('bf-price'), shipping: getVal('bf-shipping'), fees: getVal('bf-fees'), currency, fx: getVal('bf-fx'), vatDoc: getVal('bf-vat-doc'), vatIn: getVal('bf-vat-in'), date: getVal('bf-date') };
    const pv = purchaseVat(probe);
    el('bf-vat-hint').textContent = vatDocHint(pv.doc, getVal('bf-date'));
    el('bf-vat-in').placeholder = (pv.doc === 'fv' || pv.doc === 'oss') ? vatInGross(purchaseGoodsPLN(probe)).toFixed(2) : (pv.doc === 'wnt' ? (purchaseGoodsPLN(probe) * vatRate() / 100).toFixed(2) : '0,00');
    const netCost = landed - pv.deductible;
    const be = breakEvenGross(netCost, 0, VAT_DOCS[pv.doc].margin ? 'margin' : 'std', landed);
    vatCells = `<div class="cell"><div class="k">VAT do odliczenia</div><div class="v pos">${fmtPLN(pv.deductible)}</div></div>
    <div class="cell"><div class="k">Koszt netto</div><div class="v">${fmtPLN(netCost)}</div></div>`;
    el('bf-calc').innerHTML = `
    <div class="cell"><div class="k">Koszt boxa brutto</div><div class="v">${fmtPLN(landed)}</div></div>
    ${vatCells}
    <div class="cell"><div class="k">Sztuk</div><div class="v">${qty}</div></div>
    <div class="cell"><div class="k">Próg opłacalności brutto</div><div class="v warn">${fmtPLN(be)}</div></div>`;
    return;
  }
  el('bf-calc').innerHTML = `
    <div class="cell"><div class="k">Koszt boxa</div><div class="v">${fmtPLN(landed)}</div></div>
    <div class="cell"><div class="k">Kurs</div><div class="v">${currency === 'PLN' ? '1,00' : fx.toFixed(4)}</div></div>
    <div class="cell"><div class="k">Sztuk</div><div class="v">${qty}</div></div>
    <div class="cell"><div class="k">Razem</div><div class="v">${fmtPLN(landed * qty)}</div></div>
    <div class="cell"><div class="k">Próg opłacalności</div><div class="v warn">${fmtPLN(landed)}</div></div>`;
}

function saveBox() {
  const name = getVal('bf-name').trim();
  if (!name) { toast('Podaj nazwę produktu', 'err'); return; }
  const data = {
    name,
    brand: getVal('bf-brand').trim(),
    season: getVal('bf-season').trim(),
    format: getVal('bf-format'),
    purpose: getVal('bf-purpose'),
    date: getVal('bf-date') || today(),
    price: num(getVal('bf-price')),
    currency: getVal('bf-currency'),
    fx: numOrNull(getVal('bf-fx')),
    shipping: num(getVal('bf-shipping')),
    customs: num(getVal('bf-customs')),
    fees: num(getVal('bf-fees')),
    source: getVal('bf-source').trim(),
    notes: getVal('bf-notes').trim(),
    ...(vatOn() ? { vatDoc: getVal('bf-vat-doc') || undefined, vatIn: numOrNull(getVal('bf-vat-in')) } : {})
  };
  if (editing.box) {
    const idx = state.boxes.findIndex(b => b.id === editing.box);
    state.boxes[idx] = { ...state.boxes[idx], ...data };
    reallocateBox(editing.box);
    toast('Box zaktualizowany', 'ok');
  } else {
    const qty = Math.max(1, Math.round(num(getVal('bf-qty')) || 1));
    for (let i = 0; i < qty; i++) {
      state.boxes.push({ id: uid('box'), status: 'sealed', bulkValue: 0, createdAt: new Date().toISOString(), ...data });
    }
    toast(qty > 1 ? `Dodano ${nBoxes(qty)}` : 'Box dodany', 'ok');
  }
  saveState();
  renderAll();
  closeModal('box-modal');
}

function deleteBox(id) {
  const b = state.boxes.find(x => x.id === id);
  if (!b) return;
  const pulls = state.cards.filter(c => c.boxId === id);
  if (!confirm(`Usunąć „${b.name}"? Zniknie też jego zakup z budżetu.`)) return;

  let removedCards = 0;
  if (pulls.length) {
    // Karty z boxa bez samego boxa nie mają skąd wziąć kosztu — pytamy wprost,
    // zamiast po cichu zostawiać w kolekcji pozycje z zerową bazą.
    const alsoCards = confirm(
      `Z tego boxa pochodzi ${nCards(pulls.length)}.\n\n` +
      `OK — usuń razem z boxem.\n` +
      `Anuluj — zostaw w kolekcji jako single z zerowym kosztem.`
    );
    if (alsoCards) {
      const ids = new Set(pulls.map(c => c.id));
      state.cards = state.cards.filter(c => !ids.has(c.id));
      state.valuations = state.valuations.filter(v => !ids.has(v.cardId));
      state.gradings.forEach(g => { g.cardIds = (g.cardIds || []).filter(x => !ids.has(x)); });
      removedCards = pulls.length;
    } else {
      state.cards.forEach(c => { if (c.boxId === id) { c.boxId = ''; c.acq = 'single'; delete c.allocCost; } });
    }
  }

  state.boxes = state.boxes.filter(x => x.id !== id);
  saveState();
  renderAll();
  closeModal('box-modal');
  toast(removedCards ? `Box i ${nCards(removedCards)} usunięte` : 'Box usunięty');
}

/** Cofa otwarcie boxa — wraca na stan jako sealed. Tylko gdy nie ma pulli. */
function reopenBox(id) {
  const box = state.boxes.find(x => x.id === id);
  if (!box) return;
  if (state.cards.some(c => c.boxId === id)) {
    toast('Najpierw usuń karty przypisane do tego boxa', 'err');
    return;
  }
  if (!confirm(`Cofnąć otwarcie „${box.name}"? Box wróci na stan jako nieotwarty sealed.`)) return;
  box.status = 'sealed';
  delete box.openedDate;
  delete box.breakNote;
  box.bulkValue = 0;
  saveState();
  renderAll();
  toast('Box wrócił na stan jako sealed', 'ok');
}

/* ============================================================
   Modal: otwarcie boxa (break)
   ============================================================ */
function openBreakModal(boxId) {
  const candidates = state.boxes.filter(b => b.status === 'sealed' || b.id === boxId);
  if (!candidates.length) { toast('Brak boxów do otwarcia — dodaj najpierw sealed', 'err'); return; }
  const options = candidates.map(b => ({ value: b.id, label: `${b.name} · ${fmtDate(b.date)} · ${fmtPLN0(boxLanded(b))}` }));
  fillSelect('of-box', options, boxId || candidates[0].id);
  const box = state.boxes.find(b => b.id === (boxId || candidates[0].id));
  setVal('of-date', (box && box.openedDate) || today());
  setVal('of-bulk', box ? (box.bulkValue || '') : '');
  setVal('of-note', box ? (box.breakNote || '') : '');
  renderPullRows();
  updateBreakCalc();
  openModal('open-modal');
}

function renderPullRows() {
  const boxId = getVal('of-box');
  const box = state.boxes.find(b => b.id === boxId);
  const existing = state.cards.filter(c => c.boxId === boxId);
  const wrap = el('of-pulls');
  wrap.innerHTML = '';
  const soldOnes = existing.filter(c => c.sale);
  if (soldOnes.length) {
    const note = document.createElement('div');
    note.className = 'cd-note';
    note.style.marginBottom = '8px';
    note.innerHTML = `<strong>Sprzedane z tego boxa (nie da się edytować tutaj):</strong> `
      + soldOnes.map(c => `${esc(cardTitle(c))} — ${fmtPLN0(saleNet(c.sale))}`).join(', ');
    wrap.appendChild(note);
  }
  const editable = existing.filter(c => !c.sale);
  if (editable.length) editable.forEach(c => wrap.appendChild(pullRow(c, box)));
  else { wrap.appendChild(pullRow(null, box)); wrap.appendChild(pullRow(null, box)); }
}

function pullRow(card, box) {
  const row = document.createElement('div');
  row.className = 'ff-grid cols-4 pull-row';
  row.style.marginBottom = '8px';
  row.dataset.cardId = card ? card.id : '';
  const mv = card ? (M.byId.get(card.id) || {}).marketValue : '';
  row.innerHTML = `
    <div class="ff span-2"><label>Zawodnik</label><input class="p-player" list="dl-players" value="${esc(card ? card.player : '')}" placeholder="np. Vinícius Júnior" /></div>
    <div class="ff"><label>Parallel</label><input class="p-parallel" list="dl-parallels" value="${esc(card ? card.parallel : '')}" placeholder="np. Gold /50" /></div>
    <div class="ff"><label>Nakład</label><input class="p-run" inputmode="numeric" value="${esc(card ? card.run : '')}" placeholder="/X" /></div>
    <div class="ff"><label>Wartość dziś (zł)</label><input class="p-value" inputmode="decimal" value="${card && mv ? Number(mv).toFixed(2) : ''}" placeholder="0,00" /></div>
    <div class="ff"><label>Produkt</label><input class="p-product" list="dl-products" value="${esc(card ? card.product : (box ? box.name : ''))}" /></div>
    <div class="ff span-2" style="align-self:end">
      <div class="cd-check-row">
        <label class="cd-check rc${card && card.rookie ? ' on' : ''}"><input type="checkbox" class="p-rookie"${card && card.rookie ? ' checked' : ''} />RC</label>
        <label class="cd-check auto${card && card.auto ? ' on' : ''}"><input type="checkbox" class="p-auto"${card && card.auto ? ' checked' : ''} />AUTO</label>
        <label class="cd-check patch${card && card.patch ? ' on' : ''}"><input type="checkbox" class="p-patch"${card && card.patch ? ' checked' : ''} />PATCH</label>
        <button class="row-btn danger" type="button" title="Usuń wiersz" onclick="this.closest('.pull-row').remove();updateBreakCalc()"><span class="material-symbols-outlined">delete</span></button>
      </div>
    </div>`;
  return row;
}

function readPullRows() {
  return [...document.querySelectorAll('#of-pulls .pull-row')].map(row => ({
    cardId: row.dataset.cardId || null,
    player: row.querySelector('.p-player').value.trim(),
    parallel: row.querySelector('.p-parallel').value.trim(),
    run: row.querySelector('.p-run').value.trim(),
    product: row.querySelector('.p-product').value.trim(),
    value: num(row.querySelector('.p-value').value),
    rookie: row.querySelector('.p-rookie').checked,
    auto: row.querySelector('.p-auto').checked,
    patch: row.querySelector('.p-patch').checked
  })).filter(p => p.player);
}

function updateBreakCalc() {
  const box = state.boxes.find(b => b.id === getVal('of-box'));
  if (!box) { el('of-calc').innerHTML = ''; return; }
  const landed = boxLanded(box);
  const pulls = readPullRows();
  const soldValue = sum(state.cards.filter(c => c.boxId === box.id && c.sale), c => saleNet(c.sale));
  const ret = sum(pulls, p => p.value) + num(getVal('of-bulk')) + soldValue;
  const pnl = ret - landed;
  el('of-calc').innerHTML = `
    <div class="cell"><div class="k">Koszt boxa</div><div class="v">${fmtPLN(landed)}</div></div>
    <div class="cell"><div class="k">Kart wpisanych</div><div class="v">${pulls.length}</div></div>
    <div class="cell"><div class="k">Zwrot</div><div class="v">${fmtPLN(ret)}</div></div>
    <div class="cell"><div class="k">Wynik breaka</div><div class="v ${posClass(pnl)}">${fmtPLN(pnl, true)}</div></div>
    <div class="cell"><div class="k">Mnożnik</div><div class="v ${posClass(pnl)}">${landed > 0 ? (ret / landed).toFixed(2) + '×' : '—'}</div></div>`;
}

function saveBreak() {
  const boxId = getVal('of-box');
  const box = state.boxes.find(b => b.id === boxId);
  if (!box) { toast('Wybierz box', 'err'); return; }
  const openedDate = getVal('of-date') || today();
  const pulls = readPullRows();

  const keepIds = new Set(pulls.map(p => p.cardId).filter(Boolean));
  // Karty odpięte z formularza znikają — poza sprzedanymi, których nie ruszamy.
  const removed = state.cards.filter(c => c.boxId === boxId && !c.sale && !keepIds.has(c.id));
  for (const c of removed) {
    state.cards = state.cards.filter(x => x.id !== c.id);
    state.valuations = state.valuations.filter(v => v.cardId !== c.id);
  }

  for (const p of pulls) {
    const payload = {
      player: p.player, parallel: p.parallel, run: p.run, product: p.product || box.name,
      brand: box.brand, season: box.season, rookie: p.rookie, auto: p.auto, patch: p.patch,
      acq: 'box', boxId, date: openedDate, price: 0, currency: 'PLN', shipping: 0, fees: 0, customs: 0,
      source: box.name
    };
    let id = p.cardId;
    if (id && state.cards.some(c => c.id === id)) {
      const idx = state.cards.findIndex(c => c.id === id);
      state.cards[idx] = { ...state.cards[idx], ...payload };
    } else {
      id = uid('card');
      state.cards.push({ id, status: 'held', condition: 'NM-MT', grade: null, createdAt: new Date().toISOString(), ...payload });
    }
    if (p.value > 0) upsertValuation(id, openedDate, p.value, 'Break');
  }

  box.status = 'opened';
  box.openedDate = openedDate;
  box.bulkValue = num(getVal('of-bulk'));
  box.breakNote = getVal('of-note').trim();
  reallocateBox(boxId);

  saveState();
  renderAll();
  closeModal('open-modal');
  const b = compute().boxes.find(x => x.id === boxId);
  toast(`Break zamknięty: ${fmtPLN0(b.pnl, true)} (${b.multiple ? b.multiple.toFixed(2) + '×' : '—'})`, b.pnl >= 0 ? 'ok' : 'err');
}

/* ============================================================
   Modal: sprzedaż
   ============================================================ */
function openSell(kind, id) {
  editing.sellTarget = kind && id ? { kind, id } : null;
  el('sf-item').disabled = false;
  el('sf-save').textContent = 'Zaksięguj sprzedaż';
  const options = [
    ...M.held.map(c => ({ value: `card:${c.id}`, label: `${cardTitle(c)} · wycena ${fmtPLN0(c.marketValue)}` })),
    ...M.sealed.map(b => ({ value: `box:${b.id}`, label: `[SEALED] ${b.name} · koszt ${fmtPLN0(b.landed)}${vatOn() ? ' netto' : ''}` }))
  ];
  if (!options.length) { toast('Nie ma czego sprzedać', 'err'); return; }
  fillSelect('sf-item', options, editing.sellTarget ? `${kind}:${id}` : options[0].value);
  el('sell-modal-title').textContent = 'Sprzedaż';
  setVal('sf-date', today());
  setVal('sf-currency', 'PLN');
  setVal('sf-fx', '');
  setVal('sf-fee-abs', ''); setVal('sf-shipping', ''); setVal('sf-shipping-in', ''); setVal('sf-order-id', ''); setVal('sf-refund', ''); setChecked('sf-invoiced', false); setVal('sf-note', ''); setVal('sf-vat-scheme', '');
  fillSelect('sf-channel', settings.channels.map(c => c.name), settings.channels[0] && settings.channels[0].name);

  const sel = getVal('sf-item');
  const target = resolveSellTarget(sel);
  if (target) {
    setVal('sf-price', target.suggest ? target.suggest.toFixed(2) : '');
    if (target.kind === 'card' && target.card.listing) {
      setVal('sf-price', num(target.card.listing.price).toFixed(2));
      if (target.card.listing.channel) setVal('sf-channel', target.card.listing.channel);
    }
  }
  syncChannelFee();
  updateSellCalc();
  openModal('sell-modal');
}

function openEditSale(kind, id) {
  const ref = kind === 'card' ? state.cards.find(c => c.id === id) : state.boxes.find(b => b.id === id);
  if (!ref || !ref.sale) return;
  editing.sellTarget = { kind, id, edit: true };
  fillSelect('sf-item', [{ value: `${kind}:${id}`, label: kind === 'card' ? cardTitle(ref) : `[SEALED] ${ref.name}` }], `${kind}:${id}`);
  el('sf-item').disabled = true;
  el('sell-modal-title').textContent = 'Edytuj sprzedaż';
  const sale = ref.sale;
  setVal('sf-date', sale.date); setVal('sf-price', sale.price); setVal('sf-currency', sale.currency || 'PLN'); setVal('sf-fx', sale.fx || '');
  fillSelect('sf-channel', settings.channels.map(c => c.name), sale.channel);
  setVal('sf-fee-pct', sale.feePct); setVal('sf-fee-abs', sale.feeAbs); setVal('sf-shipping', sale.shippingOut); setVal('sf-shipping-in', sale.shippingIn);
  setVal('sf-order-id', sale.orderId || ''); setVal('sf-refund', sale.refund || ''); setChecked('sf-invoiced', sale.invoiced); setVal('sf-note', sale.note || ''); setVal('sf-vat-scheme', sale.vatScheme || '');
  el('sf-save').textContent = 'Zapisz zmiany';
  updateSellCalc(); openModal('sell-modal');
}

function resolveSellTarget(value) {
  if (!value) return null;
  const [kind, id] = value.split(':');
  if (kind === 'card') {
    const card = M.byId.get(id) || M.deals.find(s => s.kind === 'card' && s.id === id)?.ref;
    const computed = M.deals.find(s => s.kind === 'card' && s.id === id);
    return card ? { kind, id, card, basis: computed ? computed.basis : card.basis, suggest: card.marketValue, doc: card.vatDoc, vatCost: card.vatCost } : null;
  }
  const box = M.boxes.find(b => b.id === id) || M.deals.find(s => s.kind === 'box' && s.id === id)?.ref;
  const computed = M.deals.find(s => s.kind === 'box' && s.id === id);
  return box ? { kind, id, box, basis: computed ? computed.basis : box.landed, suggest: box.landedGross * 1.3, doc: box.vatDoc, vatCost: box.landedGross } : null;
}

function syncChannelFee() {
  const ch = settings.channels.find(c => c.name === getVal('sf-channel'));
  setVal('sf-fee-pct', ch ? ch.fee : 0);
}

function updateSellCalc() {
  const target = resolveSellTarget(getVal('sf-item'));
  const sale = readSaleForm();
  const v = saleVatPreview(sale, target);
  const net = saleNet(sale) - v.vat;
  const basis = target ? target.basis : 0;
  const pnl = net - basis;
  const gross = saleGross(sale);
  el('sf-calc').innerHTML = `
    <div class="cell"><div class="k">Brutto</div><div class="v">${fmtPLN(gross)}</div></div>
    <div class="cell"><div class="k">Koszty transakcji</div><div class="v neg">${fmtPLN(-saleFees(sale))}</div></div>
    ${v.active ? `<div class="cell"><div class="k">VAT należny${v.scheme === 'margin' ? ' (marża)' : ''}</div><div class="v neg">${fmtPLN(-v.vat)}</div></div>` : ''}
    <div class="cell"><div class="k">${v.active ? 'Zostaje po VAT' : 'Netto do kieszeni'}</div><div class="v">${fmtPLN(net)}</div></div>
    <div class="cell"><div class="k">Baza kosztowa</div><div class="v">${fmtPLN(basis)}</div></div>
    <div class="cell"><div class="k">Wynik</div><div class="v ${posClass(pnl)}">${fmtPLN(pnl, true)}</div></div>
    <div class="cell"><div class="k">ROI</div><div class="v ${posClass(pnl)}">${basis > 0 ? fmtPct(pnl / basis * 100) : '—'}</div></div>`;
}

function readSaleForm() {
  return {
    date: getVal('sf-date') || today(),
    price: num(getVal('sf-price')),
    currency: getVal('sf-currency'),
    fx: numOrNull(getVal('sf-fx')),
    channel: getVal('sf-channel'),
    feePct: num(getVal('sf-fee-pct')),
    feeAbs: num(getVal('sf-fee-abs')),
    shippingOut: num(getVal('sf-shipping')),
    shippingIn: num(getVal('sf-shipping-in')),
    orderId: getVal('sf-order-id').trim(),
    refund: num(getVal('sf-refund')),
    invoiced: isChecked('sf-invoiced'),
    note: getVal('sf-note').trim(),
    ...(getVal('sf-vat-scheme') ? { vatScheme: getVal('sf-vat-scheme') } : {})
  };
}

/** Podgląd VAT w oknie sprzedaży — ta sama funkcja co w rachunku, żeby liczby się zgadzały. */
function saleVatPreview(sale, target) {
  const active = saleInVat(sale);
  const doc = target ? target.doc : 'unknown';
  const scheme = saleSchemeFor(sale, doc);
  const vat = active ? outputVat(scheme, saleTaxable(sale), target ? target.vatCost : 0) : 0;
  const hint = el('sf-vat-hint');
  if (hint) {
    hint.textContent = !vatOn() ? '—'
      : !active ? `sprzedaż sprzed ${fmtDate(vatFrom())} — bez VAT`
        : `${VAT_SCHEMES[scheme]}${sale.vatScheme ? '' : ` · z dokumentu zakupu: ${(VAT_DOCS[doc] || VAT_DOCS.unknown).label.toLowerCase()}`}`;
  }
  return { active, scheme, vat };
}

function saveSale() {
  const value = getVal('sf-item');
  const target = resolveSellTarget(value);
  if (!target) { toast('Wybierz pozycję', 'err'); return; }
  const sale = readSaleForm();
  if (sale.price <= 0) { toast('Podaj cenę sprzedaży', 'err'); return; }

  if (target.kind === 'card') {
    const card = state.cards.find(c => c.id === target.id);
    card.sale = sale;
    card.status = 'sold';
    card.listing = null;
  } else {
    const box = state.boxes.find(b => b.id === target.id);
    box.sale = sale;
    box.status = 'sold';
  }
  saveState();
  renderAll();
  closeModal('sell-modal');
  const v = saleVatPreview(sale, target);
  const net = saleNet(sale) - v.vat;
  const pnl = net - target.basis;
  toast(`Zaksięgowane: ${v.active ? `po VAT ${fmtPLN0(net)}` : `netto ${fmtPLN0(net)}`}, wynik ${fmtPLN0(pnl, true)}`, pnl >= 0 ? 'ok' : 'err');
}

/* ============================================================
   Modal: wystawienie
   ============================================================ */
function openListModal(cardId) {
  const card = M.byId.get(cardId);
  if (!card) return;
  editing.listTarget = cardId;
  const listing = card.listing || {};
  setVal('lf-price', listing.price ? num(listing.price).toFixed(2) : (card.marketValue ? card.marketValue.toFixed(2) : ''));
  setVal('lf-date', listing.date || today());
  fillSelect('lf-channel', settings.channels.map(c => c.name), listing.channel || (settings.channels[0] && settings.channels[0].name));
  el('lf-unlist').style.display = card.listing ? '' : 'none';
  updateListCalc();
  openModal('list-modal');
}

function updateListCalc() {
  const card = M.byId.get(editing.listTarget);
  if (!card) return;
  const price = num(getVal('lf-price'));
  const ch = settings.channels.find(c => c.name === getVal('lf-channel'));
  const fee = ch ? num(ch.fee) : 0;
  const vat = vatOn() ? outputVat(card.vatScheme, price, card.vatCost) : 0;
  const net = price * (1 - fee / 100) - vat;
  const pnl = net - card.basis;
  const targetPrice = card.basis > 0 ? breakEvenGross(card.basis * (1 + settings.targetMargin / 100), fee, card.vatScheme, card.vatCost) : 0;
  el('lf-calc').innerHTML = `
    <div class="cell"><div class="k">Prowizja kanału</div><div class="v">${fee.toFixed(1)}%</div></div>
    ${vatOn() ? `<div class="cell"><div class="k">VAT${card.vatScheme === 'margin' ? ' (marża)' : ''}</div><div class="v neg">${fmtPLN(-vat)}</div></div>` : ''}
    <div class="cell"><div class="k">${vatOn() ? 'Zostaje po VAT' : 'Oczekiwane netto'}</div><div class="v">${fmtPLN(net)}</div></div>
    <div class="cell"><div class="k">Baza kosztowa</div><div class="v">${fmtPLN(card.basis)}</div></div>
    <div class="cell"><div class="k">Wynik</div><div class="v ${posClass(pnl)}">${fmtPLN(pnl, true)}</div></div>
    <div class="cell"><div class="k">ROI${vatOn() ? ' netto' : ''}</div><div class="v ${posClass(pnl)}">${card.basis > 0 ? fmtPct(pnl / card.basis * 100) : '—'}</div></div>
    <div class="cell"><div class="k">Cena na cel ${settings.targetMargin}%</div><div class="v warn">${targetPrice > 0 ? fmtPLN(targetPrice) : '—'}</div></div>`;
}

function saveListing() {
  const card = state.cards.find(c => c.id === editing.listTarget);
  if (!card) return;
  const price = num(getVal('lf-price'));
  if (price <= 0) { toast('Podaj cenę wystawienia', 'err'); return; }
  card.listing = { price, date: getVal('lf-date') || today(), channel: getVal('lf-channel') };
  card.status = 'listed';
  saveState();
  renderAll();
  closeModal('list-modal');
  toast('Wystawione', 'ok');
}

function unlistCard(id) {
  const card = state.cards.find(c => c.id === (id || editing.listTarget));
  if (!card) return;
  card.listing = null;
  card.status = 'held';
  saveState();
  renderAll();
  closeModal('list-modal');
  toast('Zdjęte z aukcji');
}

/* ============================================================
   Modal: sesja wyceny
   ============================================================ */
function openValuation() {
  setVal('vf-date', today());
  setVal('vf-source', '');
  renderValuationRows();
  openModal('val-modal');
}

function valuationCandidates() {
  const mode = getVal('vf-filter') || 'stale';
  let list = M.held;
  if (mode === 'stale') list = list.filter(c => c.stale);
  if (mode === 'top') list = [...list].sort((a, b) => b.marketValue - a.marketValue).slice(0, 25);
  return [...list].sort((a, b) => b.marketValue - a.marketValue);
}

function renderValuationRows() {
  const list = valuationCandidates();
  const wrap = el('vf-list');
  if (!list.length) {
    wrap.innerHTML = `<div style="padding:18px">${emptyBox('update', 'Nic do wyceny', 'Przy tym filtrze nie ma kart. Przełącz na „Wszystkie na stanie", żeby zobaczyć całą kolekcję.')}</div>`;
    updateValuationCalc();
    return;
  }
  wrap.innerHTML = list.map(c => `
    <div class="cd-val-row" data-card-id="${c.id}">
      <div class="nm">
        <div class="cd-name">
          <span class="t">${esc(cardTitle(c))}</span>
          <span class="s">${esc(cardSubtitle(c) || '—')} · ${c.lastValuationDate ? `wycena ${fmtDate(c.lastValuationDate)}` : 'brak wyceny'}</span>
        </div>
      </div>
      <div class="old ${c.stale ? 'cd-val-stale' : ''}">${fmtPLN0(c.marketValue)}</div>
      <div class="inp"><input class="v-input" inputmode="decimal" placeholder="${c.marketValue.toFixed(0)}" /></div>
      <div class="delta">—</div>
    </div>`).join('');
  updateValuationCalc();
}

function updateValuationCalc() {
  const rows = [...document.querySelectorAll('#vf-list .cd-val-row')];
  let touched = 0, before = 0, after = 0;
  for (const row of rows) {
    const card = M.byId.get(row.dataset.cardId);
    if (!card) continue;
    const input = row.querySelector('.v-input');
    const raw = input.value.trim();
    const deltaEl = row.querySelector('.delta');
    before += card.marketValue;
    if (raw === '') {
      input.classList.remove('touched');
      deltaEl.textContent = '—';
      deltaEl.className = 'delta';
      after += card.marketValue;
      continue;
    }
    touched++;
    input.classList.add('touched');
    const v = num(raw);
    after += v;
    const d = v - card.marketValue;
    deltaEl.textContent = `${fmtPLN0(d, true)}${card.marketValue > 0 ? ` · ${fmtPct(d / card.marketValue * 100)}` : ''}`;
    deltaEl.className = 'delta ' + posClass(d);
  }
  const diff = after - before;
  el('vf-calc').innerHTML = `
    <div class="cell"><div class="k">Pozycji w sesji</div><div class="v">${rows.length}</div></div>
    <div class="cell"><div class="k">Uzupełnionych</div><div class="v">${touched}</div></div>
    <div class="cell"><div class="k">Wartość przed</div><div class="v">${fmtPLN0(before)}</div></div>
    <div class="cell"><div class="k">Wartość po</div><div class="v">${fmtPLN0(after)}</div></div>
    <div class="cell"><div class="k">Zmiana</div><div class="v ${posClass(diff)}">${fmtPLN0(diff, true)}</div></div>
    <div class="cell"><div class="k">Zmiana %</div><div class="v ${posClass(diff)}">${before > 0 ? fmtPct(diff / before * 100) : '—'}</div></div>`;
}

function saveValuationSession(carryAll) {
  const date = getVal('vf-date') || today();
  const source = getVal('vf-source').trim();
  const rows = [...document.querySelectorAll('#vf-list .cd-val-row')];
  let n = 0;
  for (const row of rows) {
    const card = M.byId.get(row.dataset.cardId);
    if (!card) continue;
    const raw = row.querySelector('.v-input').value.trim();
    if (raw === '') {
      if (carryAll) { upsertValuation(card.id, date, card.marketValue, source || 'Bez zmian'); n++; }
      continue;
    }
    upsertValuation(card.id, date, num(raw), source);
    n++;
  }
  if (!n) { toast('Nie wpisano żadnej wyceny', 'err'); return; }
  saveState();
  renderAll();
  closeModal('val-modal');
  toast(`Zapisano ${n} ${plural(n, 'wycenę', 'wyceny', 'wycen')}`, 'ok');
}

function quickValuation(cardId) {
  const card = M.byId.get(cardId);
  if (!card) return;
  const raw = prompt(`Nowa wartość rynkowa dla „${cardTitle(card)}" (zł)`, card.marketValue.toFixed(0));
  if (raw === null) return;
  const v = num(raw);
  if (v <= 0) { toast('Podaj dodatnią wartość', 'err'); return; }
  upsertValuation(cardId, today(), v, 'Szybka wycena');
  saveState();
  renderAll();
  if (el('card-drawer').classList.contains('on')) openCardDrawer(cardId);
  const d = v - card.marketValue;
  toast(`Wycena zapisana: ${fmtPLN0(v)} (${fmtPLN0(d, true)})`, d >= 0 ? 'ok' : '');
}

/* ============================================================
   Modal: grading
   ============================================================ */
function openGradingModal() {
  const eligible = M.held.filter(c => !(c.grade && c.grade.company) && c.status !== 'grading');
  if (!eligible.length) { toast('Brak surowych kart do wysłania', 'err'); return; }
  setVal('gf-company', 'PSA'); setVal('gf-tier', ''); setVal('gf-date', today());
  setVal('gf-fee', '120'); setVal('gf-shipping', '150'); setVal('gf-extra', '');
  el('gf-cards').innerHTML = eligible.map(c => `
    <label style="display:flex;align-items:center;gap:8px;padding:5px 4px;font-size:12.5px;cursor:pointer">
      <input type="checkbox" class="g-card" value="${c.id}" />
      <span style="flex:1">${esc(cardTitle(c))} <span class="cd-muted">${esc(cardSubtitle(c) || '')}</span></span>
      <span class="cd-mono">${fmtPLN0(c.marketValue)}</span>
    </label>`).join('');
  updateGradingCalc();
  openModal('grading-modal');
}

function selectedGradingCards() {
  return [...document.querySelectorAll('#gf-cards .g-card:checked')].map(i => i.value);
}

function updateGradingCalc() {
  const ids = selectedGradingCards();
  const total = num(getVal('gf-fee')) * ids.length + num(getVal('gf-shipping')) + num(getVal('gf-extra'));
  const value = sum(ids.map(id => M.byId.get(id)).filter(Boolean), c => c.marketValue);
  el('gf-calc').innerHTML = `
    <div class="cell"><div class="k">Kart w wysyłce</div><div class="v">${ids.length}</div></div>
    <div class="cell"><div class="k">Koszt całkowity</div><div class="v">${fmtPLN(total)}</div></div>
    <div class="cell"><div class="k">Koszt na kartę</div><div class="v">${ids.length ? fmtPLN(total / ids.length) : '—'}</div></div>
    <div class="cell"><div class="k">Wartość raw</div><div class="v">${fmtPLN(value)}</div></div>
    <div class="cell"><div class="k">Koszt vs wartość</div><div class="v ${value > 0 && total / value > 0.5 ? 'warn' : ''}">${value > 0 ? fmtPct(total / value * 100, false) : '—'}</div></div>`;
}

function saveGrading() {
  const ids = selectedGradingCards();
  if (!ids.length) { toast('Zaznacz przynajmniej jedną kartę', 'err'); return; }
  const before = {};
  for (const id of ids) { const c = M.byId.get(id); if (c) before[id] = c.marketValue; }
  state.gradings.push({
    id: uid('grad'),
    company: getVal('gf-company'),
    tier: getVal('gf-tier').trim(),
    date: getVal('gf-date') || today(),
    feePerCard: num(getVal('gf-fee')),
    shipping: num(getVal('gf-shipping')),
    extra: num(getVal('gf-extra')),
    cardIds: ids,
    before,
    status: 'sent'
  });
  ids.forEach(id => { const c = state.cards.find(x => x.id === id); if (c) c.status = 'grading'; });
  saveState();
  renderAll();
  closeModal('grading-modal');
  toast(`Wysyłka zapisana — ${nCards(ids.length)}`, 'ok');
}

function openGradingReturn(gradingId) {
  editing.grading = gradingId;
  const g = M.gradings.find(x => x.id === gradingId);
  if (!g) return;
  setVal('grf-date', today());
  setVal('grf-source', '');
  el('grf-list').innerHTML = g.items.map(c => `
    <div class="ff-grid cols-3 grf-row" data-card-id="${c.id}" style="margin-bottom:8px">
      <div class="ff"><label>${esc(cardTitle(c))}</label><input value="${esc(cardSubtitle(c) || '')}" disabled /></div>
      <div class="ff"><label>Ocena ${esc(g.company)}</label><input class="grf-grade" inputmode="decimal" placeholder="np. 9.5" /></div>
      <div class="ff"><label>Wartość po gradingu (zł)</label><input class="grf-value" inputmode="decimal" placeholder="${c.marketValue.toFixed(0)}" /></div>
    </div>`).join('');
  openModal('grading-return-modal');
}

function saveGradingReturn() {
  const g = state.gradings.find(x => x.id === editing.grading);
  if (!g) return;
  const date = getVal('grf-date') || today();
  const source = getVal('grf-source').trim() || 'Po gradingu';
  for (const row of document.querySelectorAll('#grf-list .grf-row')) {
    const id = row.dataset.cardId;
    const card = state.cards.find(c => c.id === id);
    if (!card) continue;
    const grade = row.querySelector('.grf-grade').value.trim();
    const value = numOrNull(row.querySelector('.grf-value').value);
    if (grade) card.grade = { company: g.company, value: grade, cert: (card.grade && card.grade.cert) || '' };
    if (card.status === 'grading') card.status = 'held';
    if (value !== null && value > 0) upsertValuation(id, date, value, source);
  }
  g.status = 'returned';
  g.returnedDate = date;
  saveState();
  renderAll();
  closeModal('grading-return-modal');
  const fresh = compute().gradings.find(x => x.id === g.id);
  toast(`Powrót zapisany — wynik ${fmtPLN0(fresh.pnl, true)}`, (fresh.pnl || 0) >= 0 ? 'ok' : 'err');
}

function deleteGrading(id) {
  const g = state.gradings.find(x => x.id === id);
  if (!g) return;
  if (!confirm('Usunąć tę wysyłkę? Koszt gradingu zniknie z bazy kosztowej kart.')) return;
  (g.cardIds || []).forEach(cid => { const c = state.cards.find(x => x.id === cid); if (c && c.status === 'grading') c.status = 'held'; });
  state.gradings = state.gradings.filter(x => x.id !== id);
  saveState();
  renderAll();
  toast('Wysyłka usunięta');
}

/* ============================================================
   VAT — zakładka
   ============================================================ */
let vatOpeningGroups = [];
let vatOpeningFilter = 'all';
const vatOpeningSelected = new Set();

function renderVat() {
  const on = vatOn();
  el('vat-body').style.display = on ? '' : 'none';
  el('vat-setup').innerHTML = on ? '' : vatSetupCard();
  const badge = el('cnt-vat');
  if (!on) { badge.hidden = true; return; }

  const L = M.vatLedger;
  const t = today();
  const pending = L.periods.find(p => p.closed && !p.paidOn && p.payable > 0.005);
  const cur = L.current;
  if (pending) {
    el('v-pay-k').textContent = pending.dueDate < t ? `Po terminie (${fmtDate(pending.dueDate)})` : `Do zapłaty do ${fmtDate(pending.dueDate)}`;
    setKpi('v-pay', fmtPLN0(pending.payable), `za ${vatPeriodLabel(pending.key)} — przelew na mikrorachunek`, pending.dueDate < t ? 'neg' : 'warn');
  } else if (cur) {
    el('v-pay-k').textContent = cur.due >= 0 ? 'Narasta do zapłaty' : 'Narasta nadwyżka';
    setKpi('v-pay', fmtPLN0(Math.abs(cur.due)), `${vatPeriodLabel(cur.key)} · termin ${fmtDate(cur.dueDate)}`, cur.due > 0 ? 'warn' : 'pos');
  }
  if (cur) {
    setKpi('v-out', fmtPLN0(cur.outVat), `${cur.stdCount + cur.marginCount} ${plural(cur.stdCount + cur.marginCount, 'sprzedaż', 'sprzedaże', 'sprzedaży')} w ${vatPeriodLabel(cur.key)}${cur.marginCount ? ` · ${cur.marginCount} w marży` : ''}`);
    setKpi('v-in', fmtPLN0(cur.buyVat + cur.wntVat), `${cur.buyCount} ${plural(cur.buyCount, 'zakup', 'zakupy', 'zakupów')} z fakturą w ${vatPeriodLabel(cur.key)}`, 'pos');
  }
  const corr = sum(L.periods, p => p.corrVat);
  const locked = settings.vat.opening;
  setKpi('v-corr', fmtPLN0(corr), locked ? `zatwierdzona ${fmtDate(locked.lockedAt)}` : `do JPK za ${vatPeriodLabel(vatPeriodOf(vatFrom()))} — niezatwierdzona`, corr > 0 ? 'pos' : '');
  el('v-corr').closest('.tc-kpi').style.display = locked ? 'none' : '';
  const fold = el('vo-fold');
  if (fold && !fold.dataset.init) { fold.open = !locked; fold.dataset.init = '1'; }
  el('vo-fold-sum').textContent = locked ? `${fmtPLN0(num(locked.total))} · zatwierdzona ${fmtDate(locked.lockedAt)} · JPK za ${vatPeriodLabel(vatPeriodOf(vatFrom()))}` : `${fmtPLN0(corr)} · do zatwierdzenia`;
  setKpi('v-carry', fmtPLN0(L.carry), L.carry > 0.005 ? 'urząd jest Ci winien — schodzi z kolejnych okresów' : 'brak nadwyżki', L.carry > 0.005 ? 'pos' : '');
  const expected = M.heldValue - M.heldValueNet;
  setKpi('v-exp', fmtPLN0(expected), `tyle z wyceny ${nCards(M.held.length)} odda się przy sprzedaży`);

  const unknown = locked ? 0 : vatOpeningCandidates().filter(g => g.doc === 'unknown').length;
  badge.hidden = !(unknown || pending);
  badge.textContent = unknown ? String(unknown) : '!';

  renderVatOpening();
  renderVatMonth();
  renderVatLedger();
  renderVatExtra();
  renderVatRegister();
  renderVatPricing();
  el('vat-rules').innerHTML = vatRulesHtml();
}

function vatSetupCard() {
  return `<section class="tc-card"><div class="tc-card-body">
    <div class="cd-section" style="margin:0 0 10px"><span class="ico"><span class="material-symbols-outlined">account_balance</span></span><h2>Przejście na VAT</h2><span class="line"></span></div>
    <p style="margin:0 0 12px;font-size:13px;line-height:1.55">Od daty rejestracji moduł zacznie liczyć jak czynny podatnik:
      koszt towaru <strong>netto</strong> tam, gdzie VAT da się odliczyć, przychód <strong>po odjęciu VAT należnego</strong>,
      wycena kolekcji pomniejszona o VAT, który oddasz przy sprzedaży. Towar kupiony wcześniej i leżący na stanie w dniu
      rejestracji dostanie jednorazową <strong>korektę VAT naliczonego</strong>. Wyniki sprzedaży sprzed tej daty się nie ruszą.</p>
    <div class="ff-grid cols-3">
      <div class="ff"><label>VAT-owiec od dnia</label><input id="vs-from" type="date" value="${esc(settings.vat.from || '2026-11-01')}" /><div class="hint">Przy przekroczeniu limitu — dzień faktury, którą go przekroczono</div></div>
      <div class="ff"><label>Rozliczenie</label><select id="vs-period"><option value="M"${settings.vat.period !== 'Q' ? ' selected' : ''}>Miesięczne (JPK_V7M)</option><option value="Q"${settings.vat.period === 'Q' ? ' selected' : ''}>Kwartalne (JPK_V7K)</option></select></div>
      <div class="ff" style="align-self:end"><button class="btn-small primary" onclick="enableVat()"><span class="material-symbols-outlined">check</span>Włącz rozliczanie VAT</button></div>
    </div>
  </div></section>`;
}

function enableVat() {
  settings.vat.enabled = 'on';
  settings.vat.from = getVal('vs-from') || '2026-11-01';
  settings.vat.period = getVal('vs-period') || 'M';
  saveState();
  renderAll();
  toast(`VAT włączony od ${fmtDate(settings.vat.from)} — sklasyfikuj teraz dokumenty zakupu towaru na stanie`, 'ok');
}

/* --- Korekta za towar na stanie --- */

/** Pozycje kupione przed rejestracją i leżące na stanie w jej dniu, zgrupowane po zakupie. */
function vatOpeningCandidates() {
  if (!vatOn()) return [];
  const from = vatFrom();
  const soldBefore = sale => !!(sale && sale.date && sale.date < from);
  const attr = M.vatAttr;
  const groups = new Map();
  const add = (key, base, item) => {
    if (!groups.has(key)) groups.set(key, { key, ...base, ids: [], items: [], sealed: 0, opened: 0, cards: 0, single: 0, stockGross: 0, corr: 0 });
    const g = groups.get(key);
    g.ids.push(item.id);
    g.items.push(item);
    return g;
  };

  for (const box of M.boxes) {
    if (!box.date || box.date >= from || soldBefore(box.sale)) continue;
    let stockGross = 0, heldCards = 0;
    if (box.status === 'opened') {
      const allocSum = sum(box.pulls, c => Number.isFinite(c.allocCost) ? c.allocCost : 0);
      const held = box.pulls.filter(c => !soldBefore(c.sale));
      heldCards = held.length;
      stockGross = sum(held, c => Number.isFinite(c.allocCost) ? c.allocCost : 0) + Math.min(Math.max(0, box.landedGross - allocSum), num(box.bulkValue));
      if (stockGross <= 0.005) continue;
    } else {
      stockGross = box.landedGross;
    }
    const doc = vatDocOf(box);
    const key = ['box', box.name, box.date, box.source || '', box.price, box.currency, doc, box.vatIn == null ? '' : box.vatIn, box.vatSkip ? 1 : 0].join('|');
    const g = add(key, { type: 'box', name: box.name, date: box.date, source: box.source || '', currency: box.currency, price: num(box.price), doc, vatIn: box.vatIn, skip: !!box.vatSkip, unitGross: box.landedGross, unitGoods: purchaseGoodsPLN(box) }, box);
    if (box.status === 'opened') { g.opened++; g.cards += heldCards; } else g.sealed++;
    g.stockGross += stockGross;
    g.corr += box.vatDed;
  }
  for (const c of M.cards) {
    if (c.acq === 'box' || !c.date || c.date >= from || soldBefore(c.sale)) continue;
    const doc = vatDocOf(c);
    const key = ['card', c.id].join('|');
    const g = add(key, { type: 'card', name: cardTitle(c), date: c.date, source: c.source || '', currency: c.currency, price: num(c.price), doc, vatIn: c.vatIn, skip: !!c.vatSkip, unitGross: cardOwnCost(c), unitGoods: purchaseGoodsPLN(c) }, c);
    g.single++;
    g.stockGross += cardOwnCost(c);
    g.corr += attr.card.has(c.id) ? attr.card.get(c.id).ded : 0;
  }
  return [...groups.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
}

function renderVatOpening() {
  const all = vatOpeningCandidates();
  vatOpeningGroups = all;
  const from = vatFrom();
  const locked = settings.vat.opening;
  const total = sum(all, g => g.corr);
  const stock = sum(all, g => g.stockGross);
  const byDoc = groupBy(all, g => (VAT_DOCS[g.doc] || VAT_DOCS.unknown).deduct ? 'deduct' : g.doc === 'unknown' ? 'unknown' : 'none');
  const unknown = (byDoc.get('unknown') || []).length;
  const deductStock = sum(byDoc.get('deduct') || [], g => g.stockGross);
  el('vo-desc').textContent = `Stan na ${fmtDate(from)} · ${fmtPLN0(stock)} w cenie zakupu`;

  const diff = locked ? total - num(locked.total) : 0;
  el('vo-head').innerHTML = `
    <div class="cd-calc-strip">
      <div class="cell"><div class="k">Towar na stanie ${fmtDate(from)}</div><div class="v">${fmtPLN0(stock)}</div></div>
      <div class="cell"><div class="k">Z fakturą VAT</div><div class="v">${fmtPLN0(deductStock)}</div></div>
      <div class="cell"><div class="k">Korekta do odliczenia</div><div class="v pos">${fmtPLN(total)}</div></div>
      <div class="cell"><div class="k">Bez określonego dokumentu</div><div class="v ${unknown ? 'warn' : 'pos'}">${unknown}</div></div>
      <div class="cell"><div class="k">Status</div><div class="v ${locked ? 'pos' : 'warn'}" style="font-size:12px">${locked ? `zatwierdzona ${fmtDate(locked.lockedAt)}` : 'robocza'}</div></div>
    </div>
    ${locked && Math.abs(diff) > 0.5 ? `<div class="cd-alert bad" style="margin-top:10px"><span class="material-symbols-outlined">report</span>
      <span>Od zatwierdzenia korekta zmieniła się o <strong>${fmtPLN(diff, true)}</strong> (było ${fmtPLN(num(locked.total))}). Jeśli JPK za ${vatPeriodLabel(vatPeriodOf(from))} już poszedł, potrzebna będzie jego korekta.</span></div>` : ''}
    <div class="cd-note" style="margin-top:10px">
      Każdy wiersz to jeden zakup sprzed rejestracji, z którego coś leżało na stanie ${fmtDate(from)}. Wybierz, czym go
      udokumentowałeś. <strong>Faktura VAT na Twoje dane</strong> (także bez NIP — warto dopisać go notą korygującą) albo
      <strong>faktura z UE z polskim VAT 23% (OSS)</strong> daje odliczenie od tej części, która była na stanie
      (dla otwartych boxów: od kart niesprzedanych do ${fmtDate(from)} i od bulku). Kwota VAT podstawia się jako 23/123 ceny w złotówkach —
      jeśli faktura podaje inną, wpisz ją. <strong>Paragon bez NIP albo VAT niemiecki (19%)</strong> — bez odliczenia.
      <strong>Od osoby prywatnej</strong> — bez odliczenia, ale sprzedaż pójdzie w VAT-marży.
      ${!locked ? `Gdy wszystko się zgadza i korekta trafi do JPK, kliknij <em>Zatwierdź</em> — moduł zapamięta kwotę i ostrzeże, gdyby coś ją później zmieniło.` : ''}
    </div>
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      ${locked
        ? `<button class="btn-small" onclick="unlockVatOpening()"><span class="material-symbols-outlined">lock_open</span>Odblokuj do edycji</button>`
        : `<button class="btn-small primary" onclick="lockVatOpening()"><span class="material-symbols-outlined">lock</span>Zatwierdź korektę ${fmtPLN0(total)}</button>`}
    </div>`;

  fillSelect('vo-bulk-doc', vatDocOptions(false), settings.vat.defaultDoc);
  el('vo-bulk-doc').disabled = !!locked;
  el('vo-bulk-apply').disabled = !!locked;

  const rows = all.filter(g => {
    const d = VAT_DOCS[g.doc] || VAT_DOCS.unknown;
    if (vatOpeningFilter === 'unknown') return g.doc === 'unknown';
    if (vatOpeningFilter === 'deduct') return d.deduct;
    if (vatOpeningFilter === 'none') return !d.deduct;
    if (vatOpeningFilter === 'pln') return g.currency === 'PLN';
    if (vatOpeningFilter === 'fx') return g.currency !== 'PLN';
    return true;
  });
  el('vo-count').textContent = `${rows.length} / ${all.length} ${plural(all.length, 'zakup', 'zakupy', 'zakupów')}`;
  if (!rows.length) {
    el('vo-wrap').innerHTML = emptyBox('inventory', all.length ? 'Nic w tym filtrze' : 'Brak towaru sprzed rejestracji',
      all.length ? 'Zmień filtr, żeby zobaczyć pozostałe zakupy.' : `Wszystko, co kupiłeś przed ${fmtDate(from)}, zostało sprzedane wcześniej — korekta wynosi zero.`);
    return;
  }
  const dis = locked ? ' disabled' : '';
  el('vo-wrap').innerHTML = `<table class="tc-tbl cd-vat-tbl">
    <thead><tr>
      <th style="width:28px"><input type="checkbox" id="vo-all"${dis} /></th>
      <th>Zakup</th><th>Na stanie ${fmtDate(from)}</th><th class="num">Koszt stanu</th>
      <th style="min-width:210px">Dokument zakupu</th><th class="num" title="Puste = 23/123 ceny brutto. Przy fakturze w EUR wpisz VAT w zł po kursie NBP z dnia przed dostawą.">VAT z faktury / szt. (zł)</th><th class="num">Korekta</th><th class="num">Licz</th>
    </tr></thead>
    <tbody>${rows.map(g => {
      const idx = all.indexOf(g);
      const d = VAT_DOCS[g.doc] || VAT_DOCS.unknown;
      const units = g.sealed + g.opened + g.single;
      const parts = [];
      if (g.sealed) parts.push(`${g.sealed} ${g.type === 'box' ? 'sealed' : ''}`);
      if (g.opened) parts.push(`${g.opened} ${plural(g.opened, 'otwarty', 'otwarte', 'otwartych')} · ${nCards(g.cards)}`);
      if (g.single) parts.push('karta single');
      const autoVat = (g.doc === 'fv' || g.doc === 'oss') ? vatInGross(g.unitGoods) : 0;
      const vatEditable = d.deduct;
      return `<tr class="${g.doc === 'unknown' ? 'cd-vat-unknown' : ''}${g.skip ? ' is-paper' : ''}" data-idx="${idx}">
        <td><input type="checkbox" class="vo-sel" data-idx="${idx}"${vatOpeningSelected.has(g.key) ? ' checked' : ''}${dis} /></td>
        <td><div class="cd-name"><span class="t">${esc(g.name)}${units > 1 ? ` <span class="cd-muted">× ${units}</span>` : ''}</span><span class="s">${fmtDate(g.date)}${g.source ? ` · ${esc(g.source)}` : ''} · ${g.currency !== 'PLN' ? `${fmtNum(g.price, 2)} ${esc(g.currency)}` : fmtPLN(g.price)} / szt.</span></div></td>
        <td class="cd-muted">${parts.join(' + ')}</td>
        <td class="num">${fmtPLN0(g.stockGross)}</td>
        <td><select class="vo-doc" data-idx="${idx}"${dis}>${vatDocOptions(g.doc === 'unknown').map(o => `<option value="${o.value}"${o.value === g.doc ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select></td>
        <td class="num">${vatEditable ? `<input class="vo-vat" data-idx="${idx}" inputmode="decimal" style="width:90px;text-align:right" value="${g.vatIn != null ? esc(g.vatIn) : ''}" placeholder="${autoVat.toFixed(2)}"${dis} />` : '<span class="cd-muted">—</span>'}</td>
        <td class="num ${g.corr > 0 ? 'pos' : 'cd-muted'}">${g.corr > 0 ? fmtPLN(g.corr) : '0 zł'}</td>
        <td class="num"><input type="checkbox" class="vo-inc" data-idx="${idx}"${g.skip ? '' : ' checked'}${dis || (!d.deduct ? ' disabled' : '')} title="Uwzględnij w korekcie" /></td>
      </tr>`;
    }).join('')}</tbody>
    <tfoot><tr><td></td><td colspan="2">Razem (widok)</td><td class="num">${fmtPLN0(sum(rows, g => g.stockGross))}</td><td colspan="2"></td><td class="num pos">${fmtPLN(sum(rows, g => g.corr))}</td><td></td></tr></tfoot>
  </table>`;
}

/** Zapisuje zmianę na wszystkich rekordach grupy — grupa to jeden zakup z wieloma sztukami. */
function updateVatOpeningGroup(idx, patch) {
  const g = vatOpeningGroups[idx];
  if (!g) return;
  for (const id of g.ids) {
    const rec = g.type === 'box' ? state.boxes.find(b => b.id === id) : state.cards.find(c => c.id === id);
    if (!rec) continue;
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined) delete rec[k]; else rec[k] = v;
    }
  }
}

function vatOpeningChanged() {
  saveState();
  renderAll();
}

function lockVatOpening() {
  const all = vatOpeningCandidates();
  const unknown = all.filter(g => g.doc === 'unknown').length;
  if (unknown && !confirm(`${unknown} ${plural(unknown, 'zakup nie ma', 'zakupy nie mają', 'zakupów nie ma')} określonego dokumentu — liczą się jak bez odliczenia. Zatwierdzić mimo to?`)) return;
  settings.vat.opening = { lockedAt: today(), total: Number(sum(all, g => g.corr).toFixed(2)), count: all.length };
  saveState();
  renderAll();
  toast(`Korekta zatwierdzona: ${fmtPLN(settings.vat.opening.total)}`, 'ok');
}

function unlockVatOpening() {
  if (!confirm('Odblokować korektę? Jeśli JPK z tą kwotą już poszedł, każda zmiana będzie wymagała korekty deklaracji.')) return;
  settings.vat.opening = null;
  saveState();
  renderAll();
}

function exportVatOpening() {
  const from = vatFrom();
  const head = ['data_zakupu', 'pozycja', 'zrodlo', 'stan_na_dzien', 'sealed_szt', 'otwarte_szt', 'karty_szt', 'koszt_stanu_brutto_pln', 'dokument_zakupu', 'vat_z_faktury_na_szt_pln', 'korekta_vat_pln', 'uwzgledniona'];
  const rows = vatOpeningCandidates().map(g => [
    g.date, g.name, g.source, from, g.sealed, g.opened, g.cards + g.single, g.stockGross.toFixed(2),
    (VAT_DOCS[g.doc] || VAT_DOCS.unknown).label,
    (g.doc === 'fv' || g.doc === 'oss') ? (g.vatIn != null ? num(g.vatIn) : vatInGross(g.unitGoods)).toFixed(2) : (g.doc === 'import' ? num(g.vatIn).toFixed(2) : ''),
    g.corr.toFixed(2), g.skip ? 'nie' : 'tak'
  ]);
  download(`spis_z_natury_${from}.csv`, [head, ...rows].map(r => r.map(csvCell).join(';')).join('\n'));
  toast('Spis z natury pobrany', 'ok');
}

/* --- Rozliczenie okresów --- */
function renderVatLedger() {
  const P = M.vatLedger.periods;
  if (!P.length) { el('vl-wrap').innerHTML = emptyBox('calendar_month', 'Brak okresów', 'Pierwszy okres pojawi się od daty rejestracji.'); return; }
  el('vl-wrap').innerHTML = `<table class="tc-tbl">
    <thead><tr>
      <th>Okres</th><th class="num">Sprzedaż 23% netto</th><th class="num">VAT 23%</th><th class="num">Marża</th><th class="num">VAT marża</th>
      <th class="num">Zakupy netto</th><th class="num">VAT naliczony</th><th class="num">Korekta stanu</th><th class="num" title="Faktury B2B i zakupy firmowe spoza kart: VAT należny minus naliczony">B2B i inne</th><th class="num">Nadwyżka z poprz.</th>
      <th class="num">Do zapłaty</th><th class="num">Do przeniesienia</th><th>Termin</th><th>Status</th>
    </tr></thead>
    <tbody>${[...P].reverse().map(p => `
      <tr class="${p.current ? 'cd-vat-current' : ''}" style="cursor:pointer" onclick="setVal('vr-period','${p.key}');renderVatRegister();el('vr-wrap').scrollIntoView({behavior:'smooth',block:'center'})">
        <td><strong>${vatPeriodLabel(p.key)}</strong>${p.current ? ' <span class="cd-status listed">bieżący</span>' : ''}</td>
        <td class="num">${fmtPLN0(p.stdBase)}</td>
        <td class="num">${fmtPLN(p.stdVat)}</td>
        <td class="num cd-muted">${fmtPLN0(p.marginBase)}</td>
        <td class="num">${fmtPLN(p.marginVat)}</td>
        <td class="num">${fmtPLN0(p.buyBase + p.wntBase)}</td>
        <td class="num pos">${fmtPLN(p.buyVat + p.wntVat)}</td>
        <td class="num pos">${p.corrVat ? fmtPLN(p.corrVat) : '—'}</td>
        <td class="num ${p.otherOut - p.otherIn > 0 ? 'neg' : p.otherOut - p.otherIn < 0 ? 'pos' : 'cd-muted'}">${p.otherOut || p.otherIn ? fmtPLN(p.otherOut - p.otherIn, true) : '—'}</td>
        <td class="num cd-muted">${p.carryIn ? fmtPLN(p.carryIn) : '—'}</td>
        <td class="num ${p.payable > 0.005 ? 'neg' : ''}"><strong>${fmtPLN(p.payable)}</strong></td>
        <td class="num ${p.carryOut > 0.005 ? 'pos' : 'cd-muted'}">${p.carryOut > 0.005 ? fmtPLN(p.carryOut) : '—'}</td>
        <td class="cd-mono cd-nowrap ${!p.closed ? 'cd-muted' : ''}">${fmtDate(p.dueDate)}</td>
        <td class="cd-nowrap">${vatStatusHtml(p)}</td>
      </tr>`).join('')}</tbody>
  </table>
  <div class="cd-note" style="margin:10px 14px 14px">${M.vatLedger.carry > 0.005
    ? `Nadwyżka VAT naliczonego <strong>${fmtPLN(M.vatLedger.carry)}</strong> przechodzi na kolejny okres i zmniejsza przyszłe przelewy. Zwrotu na konto można żądać w JPK (standardowo 60 dni) — moduł zakłada przeniesienie.`
    : 'WNT (zakup z UE z numerem VAT-UE) liczy się po obu stronach — w VAT należnym i naliczonym — więc nie zmienia kwoty do zapłaty.'}</div>`;
}

/* --- Rozliczenie miesiąca: skąd bierze się kwota w JPK --- */
function vatStatusHtml(p) {
  if (p.paidOn) return `<span class="cd-status held">zapłacono ${shortDate(p.paidOn)}</span>`;
  if (!p.closed) return '<span class="cd-status listed">trwa</span>';
  if (p.payable <= 0.005) return '<span class="cd-status held">nic do zapłaty</span>';
  return p.dueDate < today() ? '<span class="cd-status sold cd-overdue">po terminie</span>' : '<span class="cd-status sold">do zapłaty</span>';
}

function vatMonthDefault() {
  const L = M.vatLedger;
  const unpaid = L.periods.find(p => p.closed && !p.paidOn && p.payable > 0.005);
  return (unpaid || L.current || L.periods[L.periods.length - 1] || {}).key;
}

function lastB2bInvoice() {
  return [...(settings.vat.extra || [])].filter(x => x.side === 'out').sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
}

function renderVatMonth() {
  const L = M.vatLedger;
  const sel = el('vm-period');
  if (!L.periods.length) { el('vm-wrap').innerHTML = ''; return; }
  const keep = sel.value && L.byKey.has(sel.value) ? sel.value : vatMonthDefault();
  sel.innerHTML = [...L.periods].reverse().map(p => `<option value="${p.key}">${vatPeriodLabel(p.key)}</option>`).join('');
  sel.value = keep;
  const p = L.byKey.get(keep);
  const cardsSales = p.stdVat + p.marginVat;
  const row = (label, hint, v, sign) => `<tr><td>${label}${hint ? `<div class="cd-muted" style="font-size:11px">${hint}</div>` : ''}</td><td class="num ${!v ? 'cd-muted' : sign > 0 ? 'neg' : 'pos'}">${v ? (sign > 0 ? '+ ' : '− ') + fmtPLN(v) : '—'}</td></tr>`;
  const b2b = lastB2bInvoice();
  const missingB2b = !p.otherOut && b2b;
  const result = p.due >= 0
    ? `<strong class="${p.payable > 0.005 ? 'neg' : ''}">${fmtPLN(p.payable)}</strong>`
    : `<strong class="pos">0 zł</strong> <span class="cd-muted">· ${fmtPLN(p.carryOut)} przechodzi na ${vatPeriodLabel(vatPeriodNext(p.key))}</span>`;
  el('vm-wrap').innerHTML = `
    ${missingB2b ? `<div class="cd-alert warn" style="margin-bottom:12px">
      <span class="material-symbols-outlined">receipt</span>
      <span>Brak faktury B2B za ${vatPeriodLabel(p.key)}. Ostatnia: ${esc(b2b.label)} — ${fmtPLN(num(b2b.base))} netto.</span>
      <button class="btn-small" onclick="repeatB2bInvoice('${p.key}')"><span class="material-symbols-outlined">content_copy</span>Dodaj taką samą</button>
    </div>` : ''}
    <table class="tc-tbl cd-vat-month">
      <tbody>
        ${row('VAT z faktur B2B', 'usługi i inna sprzedaż spoza kart', p.otherOut, 1)}
        ${row('VAT ze sprzedaży kart', `${p.stdCount + p.marginCount} ${plural(p.stdCount + p.marginCount, 'sprzedaż', 'sprzedaże', 'sprzedaży')}${p.marginCount ? `, w tym ${p.marginCount} w marży` : ''}`, cardsSales, 1)}
        ${row('VAT z zakupów kart', `${p.buyCount} ${plural(p.buyCount, 'zakup', 'zakupy', 'zakupów')} z fakturą`, p.buyVat, -1)}
        ${row('VAT z innych zakupów firmowych', 'telefon, komputer, oprogramowanie…', p.otherIn, -1)}
        ${p.corrVat ? row('Korekta za towar na stanie', 'jednorazowo, przy rejestracji', p.corrVat, -1) : ''}
        ${row('Nadwyżka z poprzedniego okresu', '', p.carryIn, -1)}
        <tr class="cd-vat-total"><td><strong>Do zapłaty</strong><div class="cd-muted" style="font-size:11px">termin ${fmtDate(p.dueDate)} · mikrorachunek podatkowy</div></td><td class="num">${result}</td></tr>
      </tbody>
    </table>
    <div class="cd-filters" style="margin-top:12px;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <span>${vatStatusHtml(p)}</span>
      ${p.closed && p.payable > 0.005 ? (p.paidOn
        ? `<button class="btn-small" onclick="setVatPaid('${p.key}', false)"><span class="material-symbols-outlined">undo</span>Cofnij „zapłacone”</button>`
        : `<button class="btn-small primary" onclick="setVatPaid('${p.key}', true)"><span class="material-symbols-outlined">task_alt</span>Oznacz jako zapłacone</button>`) : ''}
    </div>
    ${!p.closed ? `<div class="cd-note" style="margin-top:10px">Okres jeszcze trwa — kwota rośnie z każdą sprzedażą i maleje z każdym zakupem z fakturą. JPK za ${vatPeriodLabel(p.key)} składasz do ${fmtDate(p.dueDate)}.</div>` : ''}`;
}

function setVatPaid(key, on) {
  const paid = { ...(settings.vat.paid || {}) };
  if (on) paid[key] = today(); else delete paid[key];
  settings.vat.paid = paid;
  saveState();
  renderAll();
  if (on) toast(`VAT za ${vatPeriodLabel(key)} oznaczony jako zapłacony`, 'ok');
}

function repeatB2bInvoice(key) {
  const last = lastB2bInvoice();
  if (!last) return;
  const date = vatPeriodEnd(key);
  const label = String(last.label || 'Usługi').replace(/\s*\([^)]*\)\s*$/, '').replace(/\b\d{1,2}\/\d{4}\b/, `${key.slice(5, 7)}/${key.slice(0, 4)}`);
  if (!confirm(`Dodać „${label}” z datą ${fmtDate(date)}: ${fmtPLN(num(last.base))} netto + ${fmtPLN(num(last.vat))} VAT?`)) return;
  settings.vat.extra = [...(settings.vat.extra || []), { id: uid('vx'), date, label, side: 'out', base: num(last.base), vat: num(last.vat) }];
  saveState();
  renderAll();
  toast('Faktura dodana — kwotę możesz zmienić, usuwając i dodając ją ponownie', 'ok');
}

/* --- Pozycje spoza kart --- */
function renderVatExtra() {
  const list = [...(settings.vat.extra || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  setVal('vx-date', getVal('vx-date') || vatFrom());
  el('vx-wrap').innerHTML = list.length ? `<table class="tc-tbl">
    <thead><tr><th>Data</th><th>Opis</th><th>Strona</th><th class="num">Netto</th><th class="num">VAT</th><th>Okres JPK</th><th></th></tr></thead>
    <tbody>${list.map(x => `<tr>
      <td class="cd-mono cd-nowrap">${fmtDate(x.date)}</td>
      <td>${esc(x.label)}</td>
      <td><span class="cd-status ${x.side === 'in' ? 'held' : 'sold'}">${x.side === 'in' ? 'naliczony (zakup)' : 'należny (sprzedaż)'}</span></td>
      <td class="num">${fmtPLN(num(x.base))}</td>
      <td class="num ${x.side === 'in' ? 'pos' : 'neg'}">${fmtPLN(num(x.vat))}</td>
      <td>${x.date >= vatFrom() ? vatPeriodLabel(vatPeriodOf(x.date)) : '<span class="cd-warn">przed rejestracją</span>'}</td>
      <td><button class="row-btn danger" title="Usuń" onclick="removeVatExtra('${x.id}')"><span class="material-symbols-outlined">delete</span></button></td>
    </tr>`).join('')}</tbody></table>`
    : '<div class="cd-note" style="margin:0 14px 14px">Brak pozycji.</div>';
  el('vx-wrap').insertAdjacentHTML('beforeend', `<div class="cd-note" style="margin:10px 14px 14px">
    Jeden JPK dla całej JDG: <strong>sprzedaż</strong> to faktury za usługi (VAT należny), <strong>zakup</strong> to wszystko kupione na firmę poza kartami —
    telefon, laptop, monitor, oprogramowanie (VAT naliczony, odliczasz w całości, jeśli sprzęt służy działalności). Samochód osobowy: zwykle tylko 50% VAT —
    wpisz wtedy połowę w polu VAT. Te pozycje zmieniają kwotę do zapłaty, ale nie wynik kart.</div>`);
}

function addVatExtra() {
  const base = num(getVal('vx-base'));
  const date = getVal('vx-date');
  if (!date || base <= 0) { toast('Podaj datę i kwotę netto', 'err'); return; }
  const vatManual = numOrNull(getVal('vx-vat'));
  const item = { id: uid('vx'), date, label: getVal('vx-label').trim() || 'Faktura poza kartami', side: getVal('vx-side'), base, vat: vatManual !== null ? vatManual : Number((base * vatRate() / 100).toFixed(2)) };
  settings.vat.extra = [...(settings.vat.extra || []), item];
  ['vx-base', 'vx-vat', 'vx-label'].forEach(i => setVal(i, ''));
  saveState();
  renderAll();
  toast('Pozycja dodana do rozliczenia', 'ok');
}

function removeVatExtra(id) {
  settings.vat.extra = (settings.vat.extra || []).filter(x => x.id !== id);
  saveState();
  renderAll();
}

/* --- Ewidencja okresu --- */
function vatRegisterRows(key) {
  const p = M.vatLedger.byKey.get(key);
  if (!p) return [];
  const label = { std: 'Sprzedaż 23%', margin: 'Sprzedaż — marża', zero: 'Sprzedaż 0%/zw', in: 'Zakup', corr: 'Korekta — towar na stanie', wnt: 'WNT', other: 'Poza kartami', fees: 'Prowizja platformy', ship: 'Wysyłka' };
  return [...p.rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map(r => {
    const out = r.side === 'out';
    const doc = r.kind === 'other' ? 'faktura (poza kartami)' : out ? (r.invoiced ? 'faktura' : `DW/${r.date.replaceAll('-', '/')}`) : r.kind === 'corr' ? 'spis z natury' : r.ref.type === 'expense' ? 'faktura (koszt)' : 'faktura zakupu';
    return {
      date: r.date, type: label[out ? r.kind : r.kind] || r.kind, doc, name: r.label, channel: r.channel || '',
      gross: out ? r.gross : r.base + (r.side === 'wnt' ? 0 : r.vat), base: out ? (r.kind === 'margin' ? Math.max(0, r.gross - r.cost) - r.vat : r.kind === 'other' ? r.base : r.base) : r.base,
      vat: r.vat, side: r.side
    };
  });
}

function renderVatRegister() {
  const P = M.vatLedger.periods;
  const sel = el('vr-period');
  const current = sel.value && M.vatLedger.byKey.has(sel.value) ? sel.value : (M.vatLedger.current ? M.vatLedger.current.key : (P[0] && P[0].key));
  sel.innerHTML = [...P].reverse().map(p => `<option value="${p.key}"${p.key === current ? ' selected' : ''}>${vatPeriodLabel(p.key)}</option>`).join('');
  const rows = vatRegisterRows(current);
  el('vr-count').textContent = `${rows.length} ${plural(rows.length, 'pozycja', 'pozycje', 'pozycji')}`;
  if (!rows.length) {
    el('vr-wrap').innerHTML = emptyBox('receipt_long', 'Pusty okres', 'W tym okresie nie ma jeszcze sprzedaży ani zakupów z VAT.');
    return;
  }
  const outRows = rows.filter(r => r.side === 'out');
  const inRows = rows.filter(r => r.side !== 'out');
  el('vr-wrap').innerHTML = `<table class="tc-tbl">
    <thead><tr><th>Data</th><th>Rodzaj</th><th>Dokument</th><th>Pozycja</th><th class="num">Brutto</th><th class="num">Netto / podstawa</th><th class="num">VAT</th></tr></thead>
    <tbody>${rows.map(r => `<tr>
      <td class="cd-mono cd-nowrap">${fmtDate(r.date)}</td>
      <td><span class="cd-status ${r.side === 'out' ? 'sold' : r.side === 'wnt' ? 'grading' : 'held'}">${esc(r.type)}</span></td>
      <td class="cd-muted cd-nowrap">${esc(r.doc)}</td>
      <td><div class="cd-name"><span class="t">${esc(r.name)}</span>${r.channel ? `<span class="s">${esc(r.channel)}</span>` : ''}</div></td>
      <td class="num">${fmtPLN(r.gross)}</td>
      <td class="num">${fmtPLN(r.base)}</td>
      <td class="num ${r.side === 'out' ? 'neg' : 'pos'}">${fmtPLN(r.vat)}</td>
    </tr>`).join('')}</tbody>
    <tfoot>
      <tr><td colspan="4">VAT należny (sprzedaż${inRows.some(r => r.side === 'wnt') ? ' + WNT' : ''})</td><td class="num">${fmtPLN(sum(outRows, r => r.gross))}</td><td></td><td class="num neg">${fmtPLN(sum(outRows, r => r.vat) + sum(rows.filter(r => r.side === 'wnt'), r => r.vat))}</td></tr>
      <tr><td colspan="4">VAT naliczony (zakupy, korekta${inRows.some(r => r.side === 'wnt') ? ', WNT' : ''})</td><td></td><td></td><td class="num pos">${fmtPLN(sum(inRows, r => r.vat))}</td></tr>
    </tfoot>
  </table>`;
}

function exportVatRegister() {
  const key = getVal('vr-period');
  const rows = vatRegisterRows(key);
  const p = M.vatLedger.byKey.get(key);
  const head = ['data', 'rodzaj', 'dokument', 'pozycja', 'kanal', 'brutto_pln', 'netto_podstawa_pln', 'vat_pln', 'strona'];
  const data = rows.map(r => [r.date, r.type, r.doc, r.name, r.channel, r.gross.toFixed(2), r.base.toFixed(2), r.vat.toFixed(2), r.side === 'out' ? 'należny' : r.side === 'wnt' ? 'należny+naliczony' : 'naliczony']);
  if (p) {
    data.push([]);
    data.push(['', 'PODSUMOWANIE', vatPeriodLabel(key), '', '', '', '', '', '']);
    data.push(['', 'VAT należny', '', '', '', '', '', p.outVat.toFixed(2), '']);
    data.push(['', 'VAT naliczony (z korektą)', '', '', '', '', '', p.inVat.toFixed(2), '']);
    data.push(['', 'Nadwyżka z poprzedniego okresu', '', '', '', '', '', p.carryIn.toFixed(2), '']);
    data.push(['', 'Do zapłaty', p.dueDate, '', '', '', '', p.payable.toFixed(2), '']);
    data.push(['', 'Do przeniesienia', '', '', '', '', '', p.carryOut.toFixed(2), '']);
  }
  download(`ewidencja_vat_${key}.csv`, [head, ...data].map(r => r.map(csvCell).join(';')).join('\n'));
  toast('Ewidencja VAT pobrana', 'ok');
}

/* --- Ceny po VAT --- */
function renderVatPricing() {
  const chSel = el('vp-channel');
  const chName = chSel.value || (settings.channels[0] && settings.channels[0].name) || '';
  fillSelect('vp-channel', settings.channels.map(c => c.name), chName);
  if (!el('vp-margin').value) el('vp-margin').value = settings.targetMargin;
  const ch = settings.channels.find(c => c.name === chName);
  const fee = ch ? num(ch.fee) : 0;
  const margin = num(el('vp-margin').value);
  const plan = settings.vat.plan || {};

  const history = groupBy(M.flipped, b => b.name);
  const groups = [...groupBy(M.sealed, b => b.name).entries()].map(([name, list]) => {
    const n = list.length;
    const grossCost = sum(list, b => b.landedGross) / n;
    const netCost = sum(list, b => b.landed) / n;
    const scheme = list[0].vatScheme;
    const past = history.get(name) || [];
    const avgPrice = past.length ? sum(past, b => saleGross(b.sale)) / past.length : null;
    const planned = num(plan[name]) || null;
    const price = planned || avgPrice;
    const vat = price != null ? outputVat(scheme, price, grossCost) : null;
    const keep = price != null ? price * (1 - fee / 100) - vat : null;
    const profit = keep != null ? keep - netCost : null;
    return {
      name, n, grossCost, netCost, ded: grossCost - netCost, scheme, avgPrice, pastN: past.length, planned, price, vat, keep, profit,
      roi: profit != null && netCost > 0 ? profit / netCost * 100 : null,
      be: breakEvenGross(netCost, fee, scheme, grossCost),
      target: breakEvenGross(netCost * (1 + margin / 100), fee, scheme, grossCost)
    };
  }).sort((a, b) => b.n * b.netCost - a.n * a.netCost);

  el('vp-count').textContent = `${M.sealed.length} sealed · ${groups.length} ${plural(groups.length, 'produkt', 'produkty', 'produktów')}`;
  if (!groups.length) { el('vp-wrap').innerHTML = emptyBox('price_check', 'Brak sealed na stanie', 'Kupione boxy pojawią się tu z ceną minimalną po VAT.'); return; }
  const priced = groups.filter(g => g.profit != null);
  const totCost = sum(priced, g => g.netCost * g.n);
  const totProfit = sum(priced, g => g.profit * g.n);
  el('vp-wrap').innerHTML = `<table class="tc-tbl cd-vat-tbl">
    <thead><tr>
      <th>Produkt</th><th class="num">Szt.</th><th class="num">Koszt brutto</th><th class="num">VAT odliczony</th><th class="num">Koszt netto</th>
      <th class="num">Próg zera</th><th class="num">Cena na ${fmtNum(margin)}%</th><th class="num">Dotąd sprzedawałeś po</th>
      <th class="num">Twoja cena brutto</th><th class="num">VAT należny</th><th class="num">Zostaje</th><th class="num">Zysk / szt.</th><th class="num">ROI netto</th>
    </tr></thead>
    <tbody>${groups.map(g => `<tr>
      <td><div class="cd-name"><span class="t">${esc(g.name)}</span><span class="s">${g.scheme === 'margin' ? 'VAT-marża' : g.scheme === 'zero' ? '0%' : 'VAT 23% od całej ceny'}</span></div></td>
      <td class="num">${g.n}</td>
      <td class="num cd-muted">${fmtPLN0(g.grossCost)}</td>
      <td class="num ${g.ded > 0.005 ? 'pos' : 'cd-muted'}">${g.ded > 0.005 ? fmtPLN0(g.ded) : '—'}</td>
      <td class="num">${fmtPLN0(g.netCost)}</td>
      <td class="num warn">${fmtPLN0(g.be)}</td>
      <td class="num"><strong>${fmtPLN0(g.target)}</strong></td>
      <td class="num">${g.avgPrice != null ? `${fmtPLN0(g.avgPrice)} <small class="cd-muted">(${g.pastN}×)</small>` : '<span class="cd-muted">—</span>'}</td>
      <td class="num"><input class="vp-price" data-name="${esc(g.name)}" inputmode="decimal" style="width:80px;text-align:right" value="${g.planned ? esc(g.planned) : ''}" placeholder="${g.avgPrice != null ? g.avgPrice.toFixed(0) : ''}" /></td>
      <td class="num cd-neg">${g.vat != null ? fmtPLN0(-g.vat) : '—'}</td>
      <td class="num">${g.keep != null ? fmtPLN0(g.keep) : '—'}</td>
      <td class="num ${g.profit == null ? '' : posClass(g.profit)}">${g.profit == null ? '—' : fmtPLN0(g.profit, true)}</td>
      <td class="num ${g.roi == null ? '' : g.roi >= margin ? 'pos' : g.roi >= 0 ? 'warn' : 'neg'}">${g.roi == null ? '—' : fmtPct(g.roi)}</td>
    </tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="8">Gdyby wszystko z ceną zeszło po tych cenach (${priced.reduce((a, g) => a + g.n, 0)} szt.)</td><td colspan="3"></td>
      <td class="num ${posClass(totProfit)}">${fmtPLN0(totProfit, true)}</td><td class="num ${posClass(totProfit)}">${totCost > 0 ? fmtPct(totProfit / totCost * 100) : '—'}</td></tr></tfoot>
  </table>
  <div class="cd-note" style="margin:10px 14px 14px">Puste pole ceny = średnia z Twoich dotychczasowych sprzedaży tego produktu (szare). Wpisana cena zapamiętuje się.
  „Zostaje” to brutto minus prowizja kanału minus VAT należny; ROI netto liczony od kosztu netto (po odliczonym VAT).</div>`;
}

function vatRulesHtml() {
  const r = vatRate();
  return `<strong>Jak moduł liczy VAT</strong> (od ${fmtDate(vatFrom())}, stawka ${fmtNum(r)}%):
  <ul style="margin:6px 0 0 18px;padding:0;line-height:1.6">
    <li><strong>Sprzedaż</strong> — domyślnie VAT ${fmtNum(r)}% zawarty w cenie brutto (${fmtNum(r)}/${100 + r} kwoty). Towar kupiony od osoby prywatnej albo na fakturę VAT-marża idzie w <strong>procedurze marży</strong>: VAT tylko od różnicy między ceną sprzedaży a zakupu. Schemat da się zmienić ręcznie przy każdej sprzedaży. Marżę na towarach używanych potwierdź z księgową — wymaga dopisku „procedura marży — towary używane” na fakturze.</li>
    <li><strong>Zakup</strong> — VAT z faktury obniża koszt towaru i wraca w rozliczeniu. Liczy się faktura wystawiona na Ciebie jako firmę — brak NIP to wada formalna, którą usuwasz notą korygującą; paragon z NIP do 450 zł też jest fakturą. Paragon bez NIP i VAT niemiecki (19%) nie dają odliczenia.</li>
    <li><strong>Sklepy z UE z polskim VAT 23% (OSS)</strong> — przed rejestracją, jako zwolniony poniżej progu 50 tys. zł zakupów z UE, kupowałeś prawidłowo z polskim VAT; moduł bierze go do korekty. To obszar, w którym urząd bywa wymagający — dobrze to potwierdzić z księgową przed złożeniem JPK. Po rejestracji podawaj numer VAT-UE i kupuj jako WNT.</li>
    <li><strong>Zakupy w UE od teraz</strong> — z numerem VAT-UE sklep wystawia fakturę netto, a Ty wykazujesz WNT: ${fmtNum(r)}% należny i ${fmtNum(r)}% naliczony, saldo zero. Efekt jest taki sam jak odliczenie, ale bez sporu o fakturę OSS.</li>
    <li><strong>Przekroczenie limitu</strong> — zwolnienie traci moc od czynności, którą przekroczono limit (art. 113 ust. 5), więc datą VAT jest dzień tej faktury, a nie 1. dzień kolejnego miesiąca. Ta faktura jest już z VAT, a pierwszy JPK składasz za miesiąc, w którym ją wystawiłeś. Faktury za usługi w tej samej JDG dopisz w „Pozycjach spoza kart”, żeby kwota do zapłaty się zgadzała.</li>
    <li><strong>Towar na stanie w dniu rejestracji</strong> — korekta VAT naliczonego z faktur zakupu (art. 91 ust. 7d ustawy o VAT) w JPK za pierwszy okres. Podstawą jest spis z natury na ${fmtDate(vatFrom())} — pobierz go przyciskiem przy korekcie.</li>
    <li><strong>Ryczałt</strong> — przychodem jest kwota netto, bez VAT należnego. Raport DW w zakładce Sprzedaż od ${fmtDate(vatFrom())} pokazuje już netto.</li>
    <li><strong>Kasa fiskalna</strong> — sprzedaż osobom prywatnym wymaga kasy, chyba że korzystasz ze zwolnienia dla sprzedaży wysyłkowej opłaconej w całości przez bank lub pośrednika płatności, z ewidencją przypisującą płatność do transakcji. Warto to potwierdzić przed pierwszą sprzedażą.</li>
  </ul>
  <div style="margin-top:6px" class="cd-muted">Moduł planuje rentowność i przygotowuje dane dla księgowej — nie zastępuje JPK ani porady podatkowej.</div>`;
}

function bindVatEvents() {
  el('vo-filter').addEventListener('change', e => { vatOpeningFilter = e.target.value; renderVatOpening(); });
  el('vo-export').addEventListener('click', exportVatOpening);
  el('vo-wrap').addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'vo-all') {
      document.querySelectorAll('#vo-wrap .vo-sel').forEach(cb => {
        cb.checked = t.checked;
        const g = vatOpeningGroups[Number(cb.dataset.idx)];
        if (g) { if (t.checked) vatOpeningSelected.add(g.key); else vatOpeningSelected.delete(g.key); }
      });
      return;
    }
    const idx = Number(t.dataset.idx);
    const g = vatOpeningGroups[idx];
    if (!g) return;
    if (t.classList.contains('vo-sel')) { if (t.checked) vatOpeningSelected.add(g.key); else vatOpeningSelected.delete(g.key); return; }
    if (t.classList.contains('vo-doc')) { updateVatOpeningGroup(idx, { vatDoc: t.value, vatIn: null }); vatOpeningChanged(); return; }
    if (t.classList.contains('vo-vat')) { updateVatOpeningGroup(idx, { vatIn: t.value.trim() === '' ? null : num(t.value) }); vatOpeningChanged(); return; }
    if (t.classList.contains('vo-inc')) { updateVatOpeningGroup(idx, { vatSkip: t.checked ? null : true }); vatOpeningChanged(); }
  });
  el('vo-bulk-apply').addEventListener('click', () => {
    const doc = getVal('vo-bulk-doc');
    const picked = vatOpeningGroups.map((g, i) => [g, i]).filter(([g]) => vatOpeningSelected.has(g.key));
    if (!picked.length) { toast('Zaznacz zakupy w tabeli', 'err'); return; }
    picked.forEach(([, i]) => updateVatOpeningGroup(i, { vatDoc: doc, vatIn: null }));
    vatOpeningSelected.clear();
    vatOpeningChanged();
    toast(`Ustawiono „${VAT_DOCS[doc].label}” dla ${picked.length} ${plural(picked.length, 'zakupu', 'zakupów', 'zakupów')}`, 'ok');
  });
  el('vr-period').addEventListener('change', renderVatRegister);
  el('vm-period').addEventListener('change', renderVatMonth);
  el('vr-export').addEventListener('click', exportVatRegister);
  el('vx-add').addEventListener('click', addVatExtra);
  el('vp-channel').addEventListener('change', renderVatPricing);
  el('vp-margin').addEventListener('input', renderVatPricing);
  el('vp-wrap').addEventListener('change', e => {
    if (!e.target.classList.contains('vp-price')) return;
    settings.vat.plan = settings.vat.plan || {};
    const v = num(e.target.value);
    if (v > 0) settings.vat.plan[e.target.dataset.name] = v; else delete settings.vat.plan[e.target.dataset.name];
    savePrefs();
    renderVatPricing();
  });
}

/* ============================================================
   Modal: koszty i watchlista
   ============================================================ */
function openExpenseModal(id) {
  editing.expense = id || null;
  const e = id ? state.expenses.find(x => x.id === id) : null;
  el('expense-modal-title').textContent = e ? 'Edycja kosztu' : 'Koszt ogólny';
  setVal('ef-date', e ? e.date : today());
  setVal('ef-category', e ? e.category : 'supplies');
  setVal('ef-amount', e ? e.amount : '');
  setVal('ef-recurring', e ? (e.recurring || 'no') : 'no');
  setVal('ef-note', e ? e.note : '');
  setVal('ef-vat-in', e && e.vatIn ? e.vatIn : '');
  openModal('expense-modal');
}

function saveExpense() {
  const amount = num(getVal('ef-amount'));
  if (amount <= 0) { toast('Podaj kwotę', 'err'); return; }
  const data = {
    date: getVal('ef-date') || today(),
    category: getVal('ef-category'),
    amount,
    recurring: getVal('ef-recurring'),
    note: getVal('ef-note').trim(),
    vatIn: num(getVal('ef-vat-in')) || 0
  };
  if (data.vatIn > amount) { toast('VAT nie może być wyższy niż kwota brutto', 'err'); return; }
  if (editing.expense) {
    const idx = state.expenses.findIndex(x => x.id === editing.expense);
    state.expenses[idx] = { ...state.expenses[idx], ...data };
  } else {
    state.expenses.push({ id: uid('exp'), ...data });
  }
  saveState();
  renderAll();
  closeModal('expense-modal');
  toast('Koszt zapisany', 'ok');
}

function deleteExpense(id) {
  if (!confirm('Usunąć ten koszt?')) return;
  state.expenses = state.expenses.filter(x => x.id !== id);
  saveState();
  renderAll();
  toast('Koszt usunięty');
}

function openWatchModal(id) {
  editing.watch = id || null;
  const w = id ? state.watchlist.find(x => x.id === id) : null;
  el('watch-modal-title').textContent = w ? 'Edycja celu' : 'Cel zakupowy';
  setVal('wf-name', w ? w.name : '');
  setVal('wf-product', w ? w.product : '');
  setVal('wf-target', w ? w.target : '');
  setVal('wf-market', w ? w.market : '');
  setVal('wf-priority', w ? w.priority : 'mid');
  setVal('wf-budget', w ? w.budget : '');
  setVal('wf-note', w ? w.note : '');
  openModal('watch-modal');
}

function saveWatch() {
  const name = getVal('wf-name').trim();
  if (!name) { toast('Podaj nazwę karty', 'err'); return; }
  const data = {
    name,
    product: getVal('wf-product').trim(),
    target: num(getVal('wf-target')),
    market: num(getVal('wf-market')),
    priority: getVal('wf-priority'),
    budget: num(getVal('wf-budget')),
    note: getVal('wf-note').trim()
  };
  if (editing.watch) {
    const idx = state.watchlist.findIndex(x => x.id === editing.watch);
    state.watchlist[idx] = { ...state.watchlist[idx], ...data };
  } else {
    state.watchlist.push({ id: uid('watch'), ...data });
  }
  saveState();
  renderAll();
  closeModal('watch-modal');
  toast('Zapisane', 'ok');
}

function deleteWatch(id) {
  if (!confirm('Usunąć pozycję z watchlisty?')) return;
  state.watchlist = state.watchlist.filter(x => x.id !== id);
  saveState();
  renderAll();
  toast('Usunięte');
}

/* ============================================================
   Modal: import
   ============================================================ */
function openImportModal() {
  setVal('imf-data', '');
  el('imf-preview').innerHTML = '';
  fillSelect('imf-box', state.boxes.filter(b => b.status !== 'sold').map(b => ({ value: b.id, label: `${b.name} · ${fmtDate(b.date)}` })), '', '— bez boxa (single) —');
  openModal('import-modal');
}

function parseImport() {
  const raw = getVal('imf-data');
  const rows = [];
  const errors = [];
  raw.split('\n').map(l => l.trim()).filter(Boolean).forEach((line, i) => {
    const parts = line.split(';').map(p => p.trim());
    if (!parts[0]) { errors.push(`Linia ${i + 1}: brak zawodnika`); return; }
    const date = parts[6] || '';
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) { errors.push(`Linia ${i + 1}: data musi być w formacie RRRR-MM-DD`); return; }
    rows.push({
      player: parts[0],
      product: parts[1] || '',
      parallel: parts[2] || '',
      run: parts[3] || '',
      price: num(parts[4]),
      market: num(parts[5]),
      date: date || today()
    });
  });
  return { rows, errors };
}

function previewImport() {
  const { rows, errors } = parseImport();
  const wrap = el('imf-preview');
  if (!rows.length && !errors.length) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = `
    ${errors.length ? `<div class="cd-alert bad" style="margin-bottom:8px"><span class="material-symbols-outlined">error</span><span>${errors.map(esc).join('<br>')}</span></div>` : ''}
    ${rows.length ? `<div class="cd-calc-strip" style="margin-bottom:8px">
      <div class="cell"><div class="k">Kart do dodania</div><div class="v">${rows.length}</div></div>
      <div class="cell"><div class="k">Koszt</div><div class="v">${fmtPLN(sum(rows, r => r.price))}</div></div>
      <div class="cell"><div class="k">Wycena</div><div class="v">${fmtPLN(sum(rows, r => r.market))}</div></div>
      <div class="cell"><div class="k">Wynik</div><div class="v ${posClass(sum(rows, r => r.market) - sum(rows, r => r.price))}">${fmtPLN(sum(rows, r => r.market) - sum(rows, r => r.price), true)}</div></div>
    </div>
    <div class="tc-tbl-wrap"><table class="tc-tbl"><thead><tr><th>Zawodnik</th><th>Produkt</th><th>Parallel</th><th class="num">Nakład</th><th class="num">Cena</th><th class="num">Wycena</th><th>Data</th></tr></thead>
    <tbody>${rows.slice(0, 20).map(r => `<tr><td>${esc(r.player)}</td><td>${esc(r.product || '—')}</td><td>${esc(r.parallel || '—')}</td><td class="num">${esc(r.run || '—')}</td><td class="num">${fmtPLN0(r.price)}</td><td class="num">${fmtPLN0(r.market)}</td><td class="cd-mono">${fmtDate(r.date)}</td></tr>`).join('')}</tbody></table></div>
    ${rows.length > 20 ? `<div class="cd-count" style="margin-top:6px">…i jeszcze ${rows.length - 20}</div>` : ''}` : ''}`;
}

function runImport() {
  const { rows, errors } = parseImport();
  if (errors.length) { previewImport(); toast('Popraw błędy przed importem', 'err'); return; }
  if (!rows.length) { toast('Nie ma czego importować', 'err'); return; }
  const boxId = getVal('imf-box');
  for (const r of rows) {
    const id = uid('card');
    state.cards.push({
      id, status: 'held', createdAt: new Date().toISOString(),
      player: r.player, product: r.product, parallel: r.parallel, run: r.run,
      team: '', brand: '', season: '', number: '', serial: '',
      rookie: false, auto: false, patch: false, condition: 'NM-MT', grade: null,
      acq: boxId ? 'box' : 'single', boxId: boxId || '',
      date: r.date, price: boxId ? 0 : r.price, currency: 'PLN', fx: null,
      shipping: 0, fees: 0, customs: 0, source: boxId ? '' : 'Import', notes: ''
    });
    if (r.market > 0) upsertValuation(id, r.date, r.market, 'Import');
  }
  if (boxId) reallocateBox(boxId);
  saveState();
  renderAll();
  closeModal('import-modal');
  toast(`Zaimportowano ${nCards(rows.length)}`, 'ok');
}

/* ============================================================
   Modal: ustawienia
   ============================================================ */
function openSettingsModal() {
  setVal('sf-eur', settings.fx.EUR); setVal('sf-usd', settings.fx.USD); setVal('sf-gbp', settings.fx.GBP);
  el('sf-fx-info').textContent = settings.fxUpdated ? `ostatnia aktualizacja: ${settings.fxUpdated}` : 'kursy wpisane ręcznie';
  setVal('sf-alloc', settings.alloc);
  setVal('sf-bulk-offset', settings.bulkOffset);
  setVal('sf-val-days', settings.valDays);
  setVal('sf-aging', settings.agingDays);
  setVal('sf-listing-days', settings.listingDays);
  setVal('sf-sealed-days', settings.sealedDays);
  setVal('sf-target-margin', settings.targetMargin);
  setVal('sf-conc', settings.concAlert);
  setVal('sf-budget-sync', settings.budgetSync);
  setVal('sf-budget-income', settings.budgetIncome);
  setVal('sf-vat-on', settings.vat.enabled); setVal('sf-vat-from', settings.vat.from); setVal('sf-vat-rate', settings.vat.rate);
  setVal('sf-vat-period', settings.vat.period); setVal('sf-vat-carry', settings.vat.carryIn || '');
  fillSelect('sf-vat-doc', vatDocOptions(false), settings.vat.defaultDoc);
  renderBudgetCategoryPicker();
  renderChannelEditor();
  openModal('settings-modal');
}

function renderBudgetCategoryPicker() {
  const env = readBudgetEnvelope();
  const info = el('sf-budget-info');
  if (!env) {
    fillSelect('sf-budget-category', [], '', 'Budżet niedostępny');
    if (info) info.textContent = 'Nie znalazłem danych budżetu — otwórz raz zakładkę Budżet.';
    return;
  }
  const cats = (env.budget.categories || [])
    .filter(c => c && c.type === 'expense' && c.id !== 'c_fixed')
    .map(c => ({ value: c.id, label: `${c.emoji ? c.emoji + ' ' : ''}${c.name}` }));
  const current = settings.budgetCategoryId
    || (env.budget.categories || []).filter(c => c && c.type === 'expense' && c.id !== 'c_fixed')
      .find(c => /kart/i.test(String(c.name || '')))?.id
    || '';
  fillSelect('sf-budget-category', cats, current, '— utwórz „Karty piłkarskie" —');
  if (info) info.textContent = `${cats.length} ${plural(cats.length, 'kategoria wydatków zmiennych', 'kategorie wydatków zmiennych', 'kategorii wydatków zmiennych')} w budżecie.`;
}

function renderChannelEditor() {
  el('sf-channels').innerHTML = settings.channels.map((c, i) => `
    <div class="ff-grid cols-3 ch-row" style="margin-bottom:6px" data-i="${i}">
      <div class="ff span-2"><input class="ch-name" value="${esc(c.name)}" placeholder="Nazwa kanału" /></div>
      <div class="ff" style="display:flex;gap:6px;align-items:center">
        <input class="ch-fee" inputmode="decimal" value="${esc(c.fee)}" placeholder="% prowizji" />
        <button class="row-btn danger" type="button" onclick="removeChannel(${i})"><span class="material-symbols-outlined">delete</span></button>
      </div>
    </div>`).join('');
}

function readChannelEditor() {
  return [...document.querySelectorAll('#sf-channels .ch-row')]
    .map(r => ({ name: r.querySelector('.ch-name').value.trim(), fee: num(r.querySelector('.ch-fee').value) }))
    .filter(c => c.name);
}

function removeChannel(i) {
  settings.channels = readChannelEditor();
  settings.channels.splice(i, 1);
  renderChannelEditor();
}

function addChannel() {
  settings.channels = readChannelEditor();
  settings.channels.push({ name: '', fee: 0 });
  renderChannelEditor();
}

function saveSettings() {
  settings.fx.EUR = num(getVal('sf-eur')) || settings.fx.EUR;
  settings.fx.USD = num(getVal('sf-usd')) || settings.fx.USD;
  settings.fx.GBP = num(getVal('sf-gbp')) || settings.fx.GBP;
  settings.alloc = getVal('sf-alloc');
  settings.bulkOffset = getVal('sf-bulk-offset');
  settings.valDays = Math.max(1, Math.round(num(getVal('sf-val-days')) || 30));
  settings.agingDays = Math.max(1, Math.round(num(getVal('sf-aging')) || 180));
  settings.listingDays = Math.max(1, Math.round(num(getVal('sf-listing-days')) || 60));
  settings.sealedDays = Math.max(1, Math.round(num(getVal('sf-sealed-days')) || 90));
  settings.targetMargin = Math.max(0, Math.round(num(getVal('sf-target-margin')) || 30));
  settings.concAlert = Math.max(1, Math.round(num(getVal('sf-conc')) || 25));
  const channels = readChannelEditor();
  if (channels.length) settings.channels = channels;
  settings.budgetSync = getVal('sf-budget-sync');
  settings.budgetIncome = getVal('sf-budget-income');
  settings.budgetCategoryId = getVal('sf-budget-category');
  settings.vat.enabled = getVal('sf-vat-on');
  settings.vat.from = getVal('sf-vat-from') || settings.vat.from;
  settings.vat.rate = num(getVal('sf-vat-rate')) || 23;
  settings.vat.period = getVal('sf-vat-period');
  settings.vat.defaultDoc = getVal('sf-vat-doc') || 'fv';
  settings.vat.carryIn = num(getVal('sf-vat-carry'));
  reallocateAll();
  saveState();
  syncBudget(false);
  renderAll();
  closeModal('settings-modal');
  toast('Ustawienia zapisane', 'ok');
}

async function fetchNbpRates() {
  const info = el('sf-fx-info');
  info.textContent = 'pobieram…';
  try {
    const res = await fetch('https://api.nbp.pl/api/exchangerates/tables/A/?format=json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const table = data[0];
    const pick = code => (table.rates.find(r => r.code === code) || {}).mid;
    const eur = pick('EUR'), usd = pick('USD'), gbp = pick('GBP');
    if (eur) setVal('sf-eur', eur.toFixed(4));
    if (usd) setVal('sf-usd', usd.toFixed(4));
    if (gbp) setVal('sf-gbp', gbp.toFixed(4));
    settings.fxUpdated = table.effectiveDate;
    info.textContent = `tabela ${table.no} z ${table.effectiveDate}`;
    toast('Kursy pobrane z NBP', 'ok');
  } catch (e) {
    info.textContent = 'nie udało się pobrać — wpisz ręcznie';
    toast('NBP niedostępne: ' + e.message, 'err');
  }
}

/* ============================================================
   Szuflada ze szczegółami karty
   ============================================================ */
function openCardDrawer(cardId) {
  const c = M.byId.get(cardId);
  if (!c) return;
  el('dr-title').innerHTML = `${esc(cardTitle(c))} ${cardTags(c)}`;
  el('dr-sub').textContent = cardSubtitle(c) || 'brak opisu';

  const box = c.boxId ? M.boxes.find(b => b.id === c.boxId) : null;
  const value = c.sold ? c.net : c.marketValue;

  el('dr-body').innerHTML = `
    <div class="cd-kv">
      <div class="cell"><div class="k">Status</div><div class="v">${statusTag(c)}</div></div>
      <div class="cell"><div class="k">Grade</div><div class="v">${gradeBadge(c)}</div></div>
      <div class="cell"><div class="k">Baza kosztowa</div><div class="v mono">${fmtPLN(c.basis)}</div></div>
      <div class="cell"><div class="k">${c.sold ? 'Netto ze sprzedaży' : 'Wycena'}</div><div class="v mono">${fmtPLN(value)}</div></div>
      <div class="cell"><div class="k">Wynik</div><div class="v mono ${posClass(c.pnl)}">${fmtPLN(c.pnl, true)}</div></div>
      <div class="cell"><div class="k">ROI</div><div class="v mono ${posClass(c.roi)}">${fmtPct(c.roi)}</div></div>
      <div class="cell"><div class="k">${c.sold ? 'Czas do sprzedaży' : 'W kolekcji'}</div><div class="v mono">${c.daysHeld == null ? '—' : nDays(c.daysHeld)}</div></div>
      <div class="cell"><div class="k">Nabycie</div><div class="v">${ACQ_LABEL[c.acq] || '—'}</div></div>
    </div>

    ${M.vatOn ? `<div class="cd-kv">
      <div class="cell"><div class="k">Dokument zakupu</div><div class="v">${esc((VAT_DOCS[c.vatDoc] || VAT_DOCS.unknown).label)}</div></div>
      <div class="cell"><div class="k">VAT odliczony</div><div class="v mono ${c.vatDed > 0 ? 'pos' : ''}">${c.vatDed > 0 ? fmtPLN(c.vatDed) : '—'}</div></div>
      <div class="cell"><div class="k">VAT przy sprzedaży</div><div class="v">${esc(VAT_SCHEMES[c.vatScheme] || '—')}</div></div>
      <div class="cell"><div class="k">${c.sold ? 'VAT należny' : 'VAT od wyceny'}</div><div class="v mono neg">${fmtPLN(-(c.sold ? c.vatOut : c.vatExpected))}</div></div>
    </div>` : ''}

    ${!M.vatOn && !c.sold && c.daysHeld != null ? `<div class="cd-note">
      ${c.daysHeld >= 183
        ? '<strong>Poza PIT.</strong> Minęło ponad 6 miesięcy od nabycia — sprzedaż tej karty nie rodzi obowiązku podatkowego z tytułu sprzedaży rzeczy ruchomych.'
        : `<strong>Do progu 6 miesięcy: ${nDays(183 - c.daysHeld)}.</strong> Sprzedaż przed tą datą jest opodatkowana od dochodu (przychód minus udokumentowany koszt).`}
    </div>` : ''}

    <div>
      <div class="cd-section" style="margin:0 0 8px"><span class="ico"><span class="material-symbols-outlined">show_chart</span></span><h2>Historia wyceny</h2><span class="line"></span></div>
      ${c.valuations.length > 1
        ? '<div class="cd-hist-canvas"><canvas id="dr-chart"></canvas></div>'
        : '<div class="cd-note">Za mało punktów, żeby narysować wykres. Po drugiej sesji wyceny pojawi się tu krzywa wartości.</div>'}
    </div>

    <div>
      <div class="cd-section" style="margin:0 0 8px"><span class="ico"><span class="material-symbols-outlined">history</span></span><h2>Oś zdarzeń</h2><span class="line"></span></div>
      <div class="cd-timeline">${drawerTimeline(c, box)}</div>
    </div>

    ${c.notes ? `<div><div class="cd-section" style="margin:0 0 8px"><span class="ico"><span class="material-symbols-outlined">sticky_note_2</span></span><h2>Notatki</h2><span class="line"></span></div><div class="cd-note">${esc(c.notes)}</div></div>` : ''}`;

  el('dr-foot').innerHTML = `
    <button class="btn-small danger" onclick="deleteCard('${c.id}')"><span class="material-symbols-outlined">delete</span>Usuń</button>
    <button class="btn-small" onclick="openCardModal('${c.id}')"><span class="material-symbols-outlined">edit</span>Edytuj</button>
    ${c.sold ? '' : `<button class="btn-small" onclick="quickValuation('${c.id}')"><span class="material-symbols-outlined">update</span>Wycena</button>`}
    ${c.sold ? '' : `<button class="btn-small" onclick="openListModal('${c.id}')"><span class="material-symbols-outlined">storefront</span>${c.listing ? 'Zmień ofertę' : 'Wystaw'}</button>`}
    ${c.sold ? '' : `<button class="btn-small primary" onclick="openSell('card','${c.id}')"><span class="material-symbols-outlined">sell</span>Sprzedaj</button>`}`;

  el('card-drawer').classList.add('on');

  if (c.valuations.length > 1) {
    renderChart('dr-chart', {
      type: 'line',
      data: {
        labels: c.valuations.map(v => fmtDate(v.date)),
        datasets: [
          {
            label: 'Wycena', data: c.valuations.map(v => num(v.value)), borderColor: '#0057c0',
            backgroundColor: ctx => {
              const g = ctx.chart.ctx.createLinearGradient(0, 0, 0, 170);
              g.addColorStop(0, 'rgba(0,87,192,0.22)'); g.addColorStop(1, 'rgba(0,87,192,0)');
              return g;
            },
            fill: true, borderWidth: 2, tension: 0.25, pointRadius: 3
          },
          { label: 'Koszt', data: c.valuations.map(() => c.basis), borderColor: '#94a3b8', borderWidth: 1.4, borderDash: [5, 4], fill: false, pointRadius: 0 }
        ]
      },
      options: {
        maintainAspectRatio: false, responsive: true, animation: { duration: 200 },
        plugins: { legend: legendBottom(), tooltip: { ...TOOLTIP, displayColors: true, callbacks: { label: x => `${x.dataset.label}: ${fmtPLN(x.parsed.y)}` } } },
        scales: { x: axisCat(), y: axisPLN() }
      }
    });
  }
}

function drawerTimeline(c, box) {
  const items = [];
  if (c.date) {
    items.push([c.date, 'buy', c.acq === 'box' && box ? `Pull z boxa: ${esc(box.name)}` : `Zakup${c.source ? ` — ${esc(c.source)}` : ''}`, fmtPLN0(c.basis)]);
  }
  for (const v of c.valuations) items.push([v.date, 'val', `Wycena${v.source ? ` — ${esc(v.source)}` : ''}`, fmtPLN0(num(v.value))]);
  for (const g of M.gradings) {
    if (!(g.cardIds || []).includes(c.id)) continue;
    items.push([g.date, 'cost', `Wysyłka do ${esc(g.company)}${g.tier ? ` (${esc(g.tier)})` : ''}`, fmtPLN0(-(g.total / (g.cardIds.length || 1)))]);
    if (g.status === 'returned' && g.returnedDate) items.push([g.returnedDate, 'grade', `Powrót z gradingu${c.grade && c.grade.value ? ` — ocena ${esc(c.grade.value)}` : ''}`, '']);
  }
  if (c.listing) items.push([c.listing.date, 'val', `Wystawiona na ${esc(c.listing.channel || '—')}`, fmtPLN0(num(c.listing.price))]);
  for (const r of (c.returns || [])) {
    const x = returnCalc(r);
    items.push([r.sale.date, 'sell', `Sprzedaż — ${esc(r.sale.channel || '—')} <span class="cd-ret-tag">zwrócona</span>`, fmtPLN0(x.net)]);
    items.push([r.date, 'cost', `Zwrot od kupującego — karta wróciła na stan`, fmtPLN0(-x.outflow)]);
  }
  if (c.sale) items.push([c.sale.date, 'sell', `Sprzedaż — ${esc(c.sale.channel || '—')}`, fmtPLN0(c.net)]);
  items.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!items.length) return '<div class="cd-note">Brak zdarzeń.</div>';
  return items.map(([date, kind, text, value]) => `
    <div class="cd-timeline-item ${kind}">
      <span class="d">${fmtDate(date)}</span><span class="dot"></span>
      <span>${text}</span><span class="v">${value}</span>
    </div>`).join('');
}

function closeDrawer() { el('card-drawer').classList.remove('on'); }

/* ============================================================
   Eksport / import danych
   ============================================================ */
function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function download(filename, content, type = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿' + content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportCsv() {
  const head = [
    'id', 'zawodnik', 'klub', 'produkt', 'producent', 'sezon', 'nr', 'parallel', 'naklad', 'egzemplarz',
    'rookie', 'auto', 'patch', 'stan', 'firma_gradingowa', 'ocena', 'nabycie', 'box', 'data_nabycia',
    'cena', 'waluta', 'kurs', 'wysylka', 'prowizja', 'clo', 'koszt_gradingu', 'baza_kosztowa',
    'wycena', 'data_wyceny', 'status', 'data_sprzedazy', 'kanal_sprzedazy', 'cena_sprzedazy', 'netto_sprzedazy',
    'dokument_zakupu_vat', 'vat_odliczony', 'vat_od_sprzedazy', 'pnl', 'roi_proc', 'dni', 'zrodlo', 'notatki'
  ];
  const boxName = id => { const b = state.boxes.find(x => x.id === id); return b ? b.name : ''; };
  const rows = M.cards.map(c => [
    c.id, c.player, c.team, c.product, c.brand, c.season, c.number, c.parallel, c.run, c.serial,
    c.rookie ? 'tak' : 'nie', c.auto ? 'tak' : 'nie', c.patch ? 'tak' : 'nie', c.condition,
    c.grade ? c.grade.company : '', c.grade ? c.grade.value : '',
    ACQ_LABEL[c.acq] || c.acq, boxName(c.boxId), c.date,
    num(c.price).toFixed(2), c.currency, fxFor(c.currency, c.fx).toFixed(4),
    num(c.shipping).toFixed(2), num(c.fees).toFixed(2), num(c.customs).toFixed(2),
    c.gradingCost.toFixed(2), c.basis.toFixed(2),
    c.marketValue.toFixed(2), c.lastValuationDate || '',
    c.sold ? 'sprzedana' : (c.status || 'held'),
    c.sale ? c.sale.date : '', c.sale ? c.sale.channel : '',
    c.sale ? num(c.sale.price).toFixed(2) : '', c.sold ? c.net.toFixed(2) : '',
    M.vatOn ? (VAT_DOCS[c.vatDoc] || VAT_DOCS.unknown).label : '', c.vatDed.toFixed(2), (c.sold ? c.vatOut : c.vatExpected).toFixed(2),
    c.pnl.toFixed(2), c.roi == null ? '' : c.roi.toFixed(1), c.daysHeld == null ? '' : c.daysHeld,
    c.source, c.notes
  ]);
  const csv = [head, ...rows].map(r => r.map(csvCell).join(';')).join('\n');
  download(`karty_kolekcja_${today()}.csv`, csv);
  toast('CSV pobrany', 'ok');
}

function exportJson() {
  download(`karty_backup_${today()}.json`, JSON.stringify(state, null, 2), 'application/json');
  toast('Backup pobrany', 'ok');
}

function importJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || typeof data !== 'object') throw new Error('zły format');
      if (!confirm('Import nadpisze obecne dane modułu Karty. Kontynuować?')) return;
      localStorage.setItem(CARDS_KEY, JSON.stringify(data));
      loadState();
      renderAll();
      closeModal('settings-modal');
      toast('Dane wczytane', 'ok');
    } catch (e) {
      toast('Nie udało się wczytać pliku: ' + e.message, 'err');
    }
  };
  reader.readAsText(file);
}

function resetModule() {
  if (!confirm('Skasować wszystkie dane modułu Karty? Tej operacji nie da się cofnąć.')) return;
  if (!confirm('Na pewno? Znikną karty, boxy, wyceny, sprzedaże i koszty.')) return;
  localStorage.removeItem(CARDS_KEY);
  loadState();
  renderAll();
  closeModal('settings-modal');
  toast('Moduł wyczyszczony');
}

/* ============================================================
   Dane demo — do obejrzenia dashboardu przed pierwszym wpisem
   ============================================================ */
function loadDemo() {
  if (state.cards.length || state.boxes.length) {
    if (!confirm('Dane demo nadpiszą obecną zawartość modułu. Kontynuować?')) return;
  }
  const d = (monthsAgo, day = 12) => {
    const t = new Date();
    t.setMonth(t.getMonth() - monthsAgo);
    t.setDate(day);
    return t.toISOString().slice(0, 10);
  };

  const cards = [], boxes = [], valuations = [], expenses = [], gradings = [], watchlist = [];
  const addVal = (cardId, date, value, source) => valuations.push({ id: uid('val'), cardId, date, value, source });

  const mkBox = (o) => { const b = { id: uid('box'), status: 'sealed', bulkValue: 0, currency: 'PLN', shipping: 0, customs: 0, fees: 0, ...o }; boxes.push(b); return b; };
  const mkCard = (o) => {
    const c = {
      id: uid('card'), status: 'held', team: '', brand: 'Topps', season: '2024/25', number: '', serial: '',
      rookie: false, auto: false, patch: false, condition: 'NM-MT', grade: null, run: '', parallel: '',
      acq: 'single', boxId: '', currency: 'PLN', fx: null, price: 0, shipping: 0, fees: 0, customs: 0,
      source: '', notes: '', ...o
    };
    cards.push(c);
    return c;
  };

  /* Trzy breaki tego samego produktu — widać rozrzut wyników */
  const b1 = mkBox({ name: 'Topps Chrome UCL 2024/25', brand: 'Topps', season: '2024/25', format: 'hobby', purpose: 'rip', date: d(7), price: 620, source: 'Sklep PL', status: 'opened', openedDate: d(7, 14), bulkValue: 60 });
  const b2 = mkBox({ name: 'Topps Chrome UCL 2024/25', brand: 'Topps', season: '2024/25', format: 'hobby', purpose: 'rip', date: d(5), price: 640, source: 'Sklep PL', status: 'opened', openedDate: d(5, 9), bulkValue: 45 });
  const b3 = mkBox({ name: 'Panini Prizm Premier League 2024/25', brand: 'Panini', season: '2024/25', format: 'blaster', purpose: 'rip', date: d(3), price: 180, source: 'Allegro', status: 'opened', openedDate: d(3, 20), bulkValue: 20 });
  mkBox({ name: 'Topps Merlin Chrome 2024/25', brand: 'Topps', season: '2024/25', format: 'hobby', purpose: 'flip', date: d(4), price: 118, currency: 'EUR', fx: 4.31, shipping: 12, customs: 0, source: 'Kartenhaus DE', status: 'sold', sale: { date: d(2, 8), price: 690, currency: 'PLN', channel: 'Allegro', feePct: 9, feeAbs: 0, shippingOut: 18, shippingIn: 15, note: 'Flip z promocji DE' } });
  mkBox({ name: 'Topps Chrome UCL 2025/26', brand: 'Topps', season: '2025/26', format: 'hobby', purpose: 'undecided', date: d(2, 3), price: 690, source: 'Sklep PL' });
  mkBox({ name: 'Panini Select 2024/25', brand: 'Panini', season: '2024/25', format: 'hobby', purpose: 'flip', date: d(1, 18), price: 149, currency: 'EUR', fx: 4.29, shipping: 15, source: 'Kartenhaus DE' });

  const p1 = mkCard({ player: 'Jude Bellingham', team: 'Real Madryt', product: 'Topps Chrome UCL 2024/25', parallel: 'Gold Refractor', run: '50', acq: 'box', boxId: b1.id, date: b1.openedDate, price: 0 });
  addVal(p1.id, b1.openedDate, 520, 'Break');
  addVal(p1.id, d(4), 580, 'eBay sold 30d');
  addVal(p1.id, d(1), 640, 'eBay sold 30d');

  const p2 = mkCard({ player: 'Rodri', team: 'Manchester City', product: 'Topps Chrome UCL 2024/25', parallel: 'Refractor', acq: 'box', boxId: b1.id, date: b1.openedDate, price: 0, auto: true });
  addVal(p2.id, b1.openedDate, 210, 'Break');
  addVal(p2.id, d(1), 185, 'eBay sold 30d');

  const p3 = mkCard({ player: 'Florian Wirtz', team: 'Bayer Leverkusen', product: 'Topps Chrome UCL 2024/25', parallel: 'Aqua /99', run: '99', acq: 'box', boxId: b1.id, date: b1.openedDate, price: 0, rookie: true });
  addVal(p3.id, b1.openedDate, 160, 'Break');
  addVal(p3.id, d(1), 240, 'eBay sold 30d');

  const p4 = mkCard({ player: 'Kylian Mbappé', team: 'Real Madryt', product: 'Topps Chrome UCL 2024/25', parallel: 'SuperFractor 1/1', run: '1', acq: 'box', boxId: b2.id, date: b2.openedDate, price: 0, auto: true, patch: true, status: 'listed', listing: { price: 4200, date: d(1, 5), channel: 'eBay' } });
  addVal(p4.id, b2.openedDate, 3200, 'Break');
  addVal(p4.id, d(2), 3600, '130point');
  addVal(p4.id, d(1), 3900, '130point');

  const p5 = mkCard({ player: 'Vinícius Júnior', team: 'Real Madryt', product: 'Topps Chrome UCL 2024/25', parallel: 'Refractor', acq: 'box', boxId: b2.id, date: b2.openedDate, price: 0 });
  addVal(p5.id, b2.openedDate, 120, 'Break');
  addVal(p5.id, d(1), 105, 'eBay sold 30d');

  const p6 = mkCard({ player: 'Cole Palmer', team: 'Chelsea', product: 'Panini Prizm Premier League 2024/25', brand: 'Panini', parallel: 'Silver Prizm', acq: 'box', boxId: b3.id, date: b3.openedDate, price: 0 });
  addVal(p6.id, b3.openedDate, 95, 'Break');
  addVal(p6.id, d(1), 130, 'Cardmarket trend');

  const p7 = mkCard({ player: 'Bukayo Saka', team: 'Arsenal', product: 'Panini Prizm Premier League 2024/25', brand: 'Panini', parallel: 'Base', acq: 'box', boxId: b3.id, date: b3.openedDate, price: 0 });
  addVal(p7.id, b3.openedDate, 30, 'Break');
  addVal(p7.id, d(1), 26, 'Cardmarket trend');

  /* Single kupione na rynku wtórnym */
  const s1 = mkCard({ player: 'Lamine Yamal', team: 'FC Barcelona', product: 'Topps Chrome UCL 2023/24', parallel: 'Refractor', rookie: true, date: d(6, 4), price: 380, shipping: 15, source: 'Vinted', notes: 'RC z debiutanckiego sezonu — teza: kolejny Messi hype.' });
  addVal(s1.id, d(6, 4), 400, 'Vinted');
  addVal(s1.id, d(3), 560, 'eBay sold 30d');
  addVal(s1.id, d(1), 780, 'eBay sold 30d');

  const s2 = mkCard({ player: 'Erling Haaland', team: 'Manchester City', product: 'Panini Prizm World Cup 2022', brand: 'Panini', parallel: 'Silver', date: d(8, 21), price: 68, currency: 'EUR', fx: 4.32, shipping: 6, fees: 3, source: 'Cardmarket' });
  addVal(s2.id, d(8, 21), 320, 'Cardmarket trend');
  addVal(s2.id, d(1), 295, 'Cardmarket trend');

  const s3 = mkCard({ player: 'Jamal Musiala', team: 'Bayern Monachium', product: 'Topps Finest UCL 2023/24', parallel: 'Gold /50', run: '50', date: d(9, 15), price: 240, shipping: 12, source: 'Facebook / grupy', grade: { company: 'PSA', value: '10', cert: '' } });
  addVal(s3.id, d(9, 15), 260, 'Własna ocena');
  addVal(s3.id, d(4), 430, 'eBay sold graded');
  addVal(s3.id, d(1), 470, 'eBay sold graded');

  /* Sprzedane */
  const x1 = mkCard({ player: 'Harry Kane', team: 'Bayern Monachium', product: 'Topps Chrome UCL 2023/24', parallel: 'Refractor', date: d(9, 8), price: 150, shipping: 10, source: 'Vinted', status: 'sold', sale: { date: d(4, 12), price: 280, currency: 'PLN', channel: 'Vinted', feePct: 0, feeAbs: 0, shippingOut: 12, shippingIn: 12, note: '' } });
  addVal(x1.id, d(9, 8), 160, 'Vinted');

  const x2 = mkCard({ player: 'Phil Foden', team: 'Manchester City', product: 'Panini Mosaic 2023/24', brand: 'Panini', parallel: 'Gold /10', run: '10', date: d(7, 19), price: 420, shipping: 18, source: 'eBay', status: 'sold', sale: { date: d(2, 22), price: 165, currency: 'EUR', fx: 4.3, channel: 'eBay', feePct: 11, feeAbs: 0, shippingOut: 45, shippingIn: 30, note: 'Sprzedane po spadku formy' } });
  addVal(x2.id, d(7, 19), 450, 'eBay sold 30d');

  const x3 = mkCard({ player: 'Endrick', team: 'Real Madryt', product: 'Topps Chrome UCL 2024/25', parallel: 'Purple /150', run: '150', acq: 'box', boxId: b2.id, date: b2.openedDate, price: 0, rookie: true, status: 'sold', sale: { date: d(3, 6), price: 310, currency: 'PLN', channel: 'Allegro', feePct: 9, feeAbs: 0, shippingOut: 15, shippingIn: 15, note: '' } });
  addVal(x3.id, b2.openedDate, 280, 'Break');

  /* Grading w toku */
  gradings.push({
    id: uid('grad'), company: 'PSA', tier: 'Value Bulk', date: d(1, 10),
    feePerCard: 115, shipping: 180, extra: 40, cardIds: [p3.id], before: { [p3.id]: 240 }, status: 'sent'
  });
  const c3 = cards.find(c => c.id === p3.id);
  c3.status = 'grading';

  /* Grading rozliczony */
  gradings.push({
    id: uid('grad'), company: 'PSA', tier: 'Value', date: d(5, 2), returnedDate: d(4, 6),
    feePerCard: 115, shipping: 160, extra: 0, cardIds: [s3.id], before: { [s3.id]: 260 }, status: 'returned'
  });

  expenses.push(
    { id: uid('exp'), date: d(8, 3), category: 'supplies', amount: 180, recurring: 'no', note: '200x toploader + penny sleeves' },
    { id: uid('exp'), date: d(6, 11), category: 'supplies', amount: 95, recurring: 'no', note: 'Koperty bąbelkowe i karton' },
    { id: uid('exp'), date: d(4, 2), category: 'storage', amount: 140, recurring: 'no', note: 'Segregator + strony 9-pocket' },
    { id: uid('exp'), date: d(3, 1), category: 'travel', amount: 120, recurring: 'no', note: 'Giełda kart Warszawa — dojazd i wejściówka' },
    { id: uid('exp'), date: d(1, 1), category: 'tools', amount: 45, recurring: 'yes', note: 'Subskrypcja cennika' }
  );

  watchlist.push(
    { id: uid('watch'), name: 'Lamine Yamal RC', product: 'Topps Chrome UCL 2023/24 Gold /50', target: 2800, market: 3400, priority: 'high', budget: 3000, note: 'Czekam na korektę po hype z ME.' },
    { id: uid('watch'), name: 'Pedri', product: 'Panini Prizm Silver', target: 180, market: 165, priority: 'mid', budget: 250, note: 'Poniżej celu — można brać.' },
    { id: uid('watch'), name: 'Kobbie Mainoo RC', product: 'Topps Chrome PL 2023/24', target: 220, market: 310, priority: 'low', budget: 300, note: 'Za drogo jak na minuty w tym sezonie.' }
  );

  state.cards = cards;
  state.boxes = boxes;
  state.valuations = valuations;
  state.gradings = gradings;
  state.expenses = expenses;
  state.watchlist = watchlist;
  reallocateAll();
  settings.budgetSync = 'off';
  saveState();
  renderAll();
  closeModal('settings-modal');
  toast('Dane demo wczytane. Księgowanie w budżecie wyłączone, żeby demo go nie zaśmieciło', 'ok');
}

/* ============================================================
   Zakładki i zdarzenia
   ============================================================ */
function goTab(name) {
  activeTab = name;
  document.querySelectorAll('.trade-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  // Chart.js nie zna wymiarów ukrytych kanw — po pokazaniu panelu trzeba je przeliczyć.
  requestAnimationFrame(() => Object.values(charts).forEach(c => { try { c.resize(); } catch { } }));
}

function bindEvents() {
  document.querySelectorAll('.trade-tab').forEach(t => t.addEventListener('click', () => goTab(t.dataset.tab)));

  /* Pasek odzysku: wycena rynkowa kontra cena zakupu. To tylko sposób
     patrzenia na ten sam stan, więc zapisujemy preferencję bez przeliczania
     całego modułu i bez ruszania budżetu. */
  el('rec-mode').addEventListener('click', e => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn || btn.dataset.mode === recStockMode()) return;
    settings.recStock = btn.dataset.mode;
    savePrefs();
    renderCapitalRecovery();
  });

  bindDashEvents();

  el('eq-range').addEventListener('click', e => {
    const btn = e.target.closest('button[data-range]');
    if (!btn) return;
    eqRange = btn.dataset.range;
    el('eq-range').querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    renderEquityChart(portfolioSeries());
  });

  /* Nagłówek */
  el('btn-new-card').addEventListener('click', () => openCardModal(null));
  el('btn-new-box').addEventListener('click', () => openBoxModal(null));
  el('btn-valuation').addEventListener('click', openValuation);
  el('btn-settings').addEventListener('click', openSettingsModal);
  el('btn-export').addEventListener('click', exportCsv);

  /* Szybkie akcje */
  el('q-add-box').addEventListener('click', () => openBoxModal(null));
  el('q-open-box').addEventListener('click', () => openBreakModal(null));
  el('q-add-card').addEventListener('click', () => openCardModal(null));
  el('q-valuation').addEventListener('click', openValuation);
  el('q-sell').addEventListener('click', () => openSell(null, null));
  el('q-expense').addEventListener('click', () => openExpenseModal(null));

  /* Kolekcja */
  el('btn-add-card-2').addEventListener('click', () => openCardModal(null));
  el('btn-import').addEventListener('click', openImportModal);
  el('f-q').addEventListener('input', e => { colFilters.q = e.target.value; renderCollection(); });
  el('f-toggle').addEventListener('click', () => toggleAdvancedFilters());
  ['status', 'player', 'product', 'type', 'origin'].forEach(k => {
    el('f-' + k).addEventListener('change', e => { colFilters[k] = e.target.value; renderCollection(); });
  });

  /* Boxy */
  el('btn-add-box-2').addEventListener('click', () => openBoxModal(null));

  /* Sprzedaż */
  ['channel', 'period', 'kind'].forEach(k => {
    el('f-sale-' + k).addEventListener('change', e => { saleFilters[k] = e.target.value; renderSalesTable(); });
  });
  el('accounting-month').addEventListener('change', renderAccountingReport);
  el('accounting-export').addEventListener('click', exportAccountingReport);

  /* Grading */
  el('btn-add-grading').addEventListener('click', openGradingModal);
  ['gc-raw', 'gc-cost', 'gc-v10', 'gc-v9', 'gc-v8', 'gc-p10', 'gc-p9', 'gc-fee'].forEach(id => {
    el(id).addEventListener('input', renderGradingCalc);
  });

  /* Koszty / watchlista */
  el('btn-add-expense').addEventListener('click', () => openExpenseModal(null));
  el('btn-add-watch').addEventListener('click', () => openWatchModal(null));

  /* Modal: karta */
  el('cf-acq').addEventListener('change', () => { toggleBoxPicker(); updateCardCalc(); });
  el('cf-currency').addEventListener('change', () => {
    const cur = getVal('cf-currency');
    setVal('cf-fx', cur === 'PLN' ? '' : settings.fx[cur]);
    updateCardCalc();
  });
  el('card-modal').addEventListener('input', updateCardCalc);
  el('cf-save').addEventListener('click', () => saveCard(false));
  el('cf-save-next').addEventListener('click', () => saveCard(true));

  /* Modal: box */
  el('bf-currency').addEventListener('change', () => {
    const cur = getVal('bf-currency');
    setVal('bf-fx', cur === 'PLN' ? '' : settings.fx[cur]);
    updateBoxCalc();
  });
  el('box-modal').addEventListener('input', updateBoxCalc);
  el('bf-save').addEventListener('click', saveBox);
  el('bf-delete').addEventListener('click', () => { if (editing.box) deleteBox(editing.box); });

  /* Modal: break */
  el('of-box').addEventListener('change', () => { renderPullRows(); updateBreakCalc(); });
  el('of-add-pull').addEventListener('click', () => {
    const box = state.boxes.find(b => b.id === getVal('of-box'));
    el('of-pulls').appendChild(pullRow(null, box));
  });
  el('open-modal').addEventListener('input', updateBreakCalc);
  el('of-save').addEventListener('click', saveBreak);

  /* Modal: sprzedaż */
  el('sf-item').addEventListener('change', () => {
    const target = resolveSellTarget(getVal('sf-item'));
    if (target) setVal('sf-price', target.suggest ? target.suggest.toFixed(2) : '');
    updateSellCalc();
  });
  el('sf-channel').addEventListener('change', () => { syncChannelFee(); updateSellCalc(); });
  el('sf-currency').addEventListener('change', () => {
    const cur = getVal('sf-currency');
    setVal('sf-fx', cur === 'PLN' ? '' : settings.fx[cur]);
    updateSellCalc();
  });
  el('sell-modal').addEventListener('input', updateSellCalc);
  el('sf-vat-scheme').addEventListener('change', updateSellCalc);
  el('bf-vat-doc').addEventListener('change', () => { setVal('bf-vat-in', ''); updateBoxCalc(); });
  el('cf-vat-doc').addEventListener('change', () => { setVal('cf-vat-in', ''); updateCardCalc(); });
  el('sf-save').addEventListener('click', saveSale);

  /* Modal: zwrot */
  el('return-modal').addEventListener('input', updateReturnCalc);
  el('return-modal').addEventListener('change', updateReturnCalc);
  el('rf-save').addEventListener('click', saveReturn);

  /* Modal: wystawienie */
  el('list-modal').addEventListener('input', updateListCalc);
  el('lf-channel').addEventListener('change', updateListCalc);
  el('lf-save').addEventListener('click', saveListing);
  el('lf-unlist').addEventListener('click', () => unlistCard(null));

  /* Modal: wycena */
  el('vf-filter').addEventListener('change', renderValuationRows);
  el('vf-list').addEventListener('input', updateValuationCalc);
  el('vf-save').addEventListener('click', () => saveValuationSession(false));
  el('vf-carry').addEventListener('click', () => saveValuationSession(true));

  /* Modal: grading */
  el('gf-cards').addEventListener('change', updateGradingCalc);
  el('grading-modal').addEventListener('input', updateGradingCalc);
  el('gf-save').addEventListener('click', saveGrading);
  el('grf-save').addEventListener('click', saveGradingReturn);

  /* Modale: koszt, watchlista, import */
  el('ef-save').addEventListener('click', saveExpense);
  el('wf-save').addEventListener('click', saveWatch);
  el('imf-check').addEventListener('click', previewImport);
  el('imf-save').addEventListener('click', runImport);

  /* Modal: ustawienia */
  el('sf-save-settings').addEventListener('click', saveSettings);
  el('sf-budget-now').addEventListener('click', () => { syncBudget(false); renderAll(); });
  el('budget-sync-now').addEventListener('click', () => { syncBudget(false); renderAll(); });
  el('sf-add-channel').addEventListener('click', addChannel);
  el('sf-fetch-fx').addEventListener('click', fetchNbpRates);
  el('sf-export-json').addEventListener('click', exportJson);
  el('sf-import-json').addEventListener('click', () => el('sf-file').click());
  el('sf-file').addEventListener('change', e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
  el('sf-demo').addEventListener('click', loadDemo);
  el('sf-reset').addEventListener('click', resetModule);

  /* Zamykanie modali i szuflady */
  document.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { closeAllModals(); return; }
    if (e.target.closest('[data-close-drawer]')) { closeDrawer(); return; }
    if (e.target.classList.contains('tc-modal-ov')) closeAllModals();
    if (e.target.classList.contains('cd-drawer-ov')) closeDrawer();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeAllModals(); closeDrawer(); }
  });
  /* Etykiety pigułkowych checkboxów */
  document.addEventListener('change', e => {
    if (e.target.matches('.cd-check input[type="checkbox"]')) syncCheckLabel(e.target);
  });
}

/* ============================================================
   Start
   ============================================================ */
function init() {
  loadState();
  setVal('accounting-month', today().slice(0, 7));
  bindEvents();
  bindVatEvents();
  renderAll();
  renderGradingCalc();
}

/* Nowy interfejs (cards.html) ładuje ten plik jako silnik: ustawia CARDS_HEADLESS
   i sam woła loadState/compute. Stary interfejs (cards-legacy.html) startuje jak dawniej. */
if (!window.CARDS_HEADLESS) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}

/* ============================================================
   Integracja z Budżetem
   ------------------------------------------------------------
   Zasada: moduł Karty jest źródłem prawdy, budżet dostaje odbicie.
   Każdy wpis w budżecie ma deterministyczne id (tx_cards_… / inc_cards_…),
   więc synchronizacja jest uzgadniająca, nie doklejająca: liczymy zbiór
   docelowy, po czym dodajemy brakujące, aktualizujemy zmienione i kasujemy
   te, których już nie ma. Dzięki temu edycja ceny boxa albo usunięcie karty
   przenosi się do budżetu, a wielokrotne zapisy nie mnożą duplikatów.

   Co idzie do wydatków zmiennych (kwoty ujemne, kategoria „Karty piłkarskie"):
     • zakup boxa — pełny koszt z wysyłką, cłem i prowizją
     • zakup karty single (pull z boxa NIE, bo pieniądze wyszły przy boxie)
     • wysyłka do gradingu
     • koszt ogólny z zakładki Koszty
   Co idzie do przychodów:
     • sprzedaż karty i sprzedaż sealed — kwota netto, czyli to, co realnie
       zostaje w kieszeni po prowizjach i wysyłce
   ============================================================ */

const BUDGET_KEY = 'lifeos_budget_v4';
const KPI_KEY = 'lifeos_kpis_v1';
const TX_PREFIX = 'tx_cards_';
const INC_PREFIX = 'inc_cards_';

function readBudgetEnvelope() {
  let raw = null;
  try { raw = localStorage.getItem(BUDGET_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.modules && parsed.modules.budget && typeof parsed.modules.budget === 'object') {
      return { root: parsed, budget: parsed.modules.budget };
    }
    if (parsed.budget && typeof parsed.budget === 'object') return { root: parsed, budget: parsed.budget };
    return { root: parsed, budget: parsed };
  } catch { return null; }
}

function writeBudgetEnvelope(env) {
  if (!env || !env.root) return false;
  try { localStorage.setItem(BUDGET_KEY, JSON.stringify(env.root)); return true; }
  catch { return false; }
}

/** Znajduje kategorię wskazaną w ustawieniach, a jak jej nie ma — po nazwie. */
function resolveCardsCategory(budget) {
  if (!Array.isArray(budget.categories)) budget.categories = [];
  const expenses = budget.categories.filter(c => c && c.type === 'expense');
  if (settings.budgetCategoryId) {
    const picked = expenses.find(c => c.id === settings.budgetCategoryId);
    if (picked) return picked.id;
  }
  const byName = expenses.find(c => /kart/i.test(String(c.name || '')) && c.id !== 'c_fixed');
  if (byName) return byName.id;
  const id = 'c_cards_' + Date.now().toString(36);
  budget.categories.push({ id, name: 'Karty piłkarskie', type: 'expense', emoji: '🃏', budget: 0 });
  return id;
}

function budgetAccountId(budget) {
  if (!Array.isArray(budget.accounts) || !budget.accounts.length) {
    budget.accounts = [{ id: 'a_main', name: 'Konto główne' }];
  }
  return budget.accounts[0].id || 'a_main';
}

function ensureMonthlyBucket(budget, ym) {
  if (!budget.monthly || typeof budget.monthly !== 'object') budget.monthly = {};
  if (!budget.monthly[ym] || typeof budget.monthly[ym] !== 'object') budget.monthly[ym] = { incomes: [], fixed: [] };
  if (!Array.isArray(budget.monthly[ym].incomes)) budget.monthly[ym].incomes = [];
  if (!Array.isArray(budget.monthly[ym].fixed)) budget.monthly[ym].fixed = [];
}

/** Zbiór docelowy wpisów budżetowych wynikający z obecnego stanu modułu. */
function desiredBudgetEntries(m) {
  const expenses = [];
  const incomes = [];

  for (const box of m.boxes) {
    if (box.date && box.landed > 0.005) {
      expenses.push({
        id: `${TX_PREFIX}box_${box.id}`, date: box.date, amount: box.landed,
        note: `Karty — box: ${box.name}${box.source ? ` (${box.source})` : ''}`
      });
    }
    if (box.sale && box.sale.date) {
      const net = saleNet(box.sale);
      if (Math.abs(net) > 0.005) {
        incomes.push({
          id: `${INC_PREFIX}box_${box.id}`, date: box.sale.date, amount: net,
          note: `Karty — sprzedaż sealed: ${box.name}${box.sale.channel ? ` (${box.sale.channel})` : ''}`
        });
      }
    }
  }

  for (const card of m.cards) {
    if (card.acq !== 'box' && card.date) {
      const own = cardOwnCost(card);
      if (own > 0.005) {
        expenses.push({
          id: `${TX_PREFIX}card_${card.id}`, date: card.date, amount: own,
          note: `Karty — zakup: ${cardTitle(card)}${card.source ? ` (${card.source})` : ''}`
        });
      }
    }
    if (card.sale && card.sale.date) {
      const net = card.net;
      if (Math.abs(net) > 0.005) {
        incomes.push({
          id: `${INC_PREFIX}card_${card.id}`, date: card.sale.date, amount: net,
          note: `Karty — sprzedaż: ${cardTitle(card)}${card.sale.channel ? ` (${card.sale.channel})` : ''}`
        });
      }
    }
  }

  /* Zwroty: pierwotny wpływ zostaje w miesiącu sprzedaży, a zwrot to osobny
     wydatek (albo przychód, gdy prowizja i dopłaty przewyższyły to, co oddano). */
  for (const x of m.returns) {
    const tag = `${x.kind === 'box' ? 'sealed' : 'karta'}: ${x.name}${x.r.sale.channel ? ` (${x.r.sale.channel})` : ''}`;
    if (Math.abs(x.net) > 0.005) {
      incomes.push({ id: `${INC_PREFIX}retsale_${x.r.id}`, date: x.r.sale.date, amount: x.net, note: `Karty — sprzedaż zwrócona, ${tag}` });
    }
    if (x.outflow > 0.005) {
      expenses.push({ id: `${TX_PREFIX}ret_${x.r.id}`, date: x.r.date, amount: x.outflow, note: `Karty — zwrot, ${tag}` });
    } else if (x.outflow < -0.005) {
      incomes.push({ id: `${INC_PREFIX}ret_${x.r.id}`, date: x.r.date, amount: -x.outflow, note: `Karty — rozliczenie zwrotu, ${tag}` });
    }
  }

  for (const g of state.gradings) {
    const total = gradingTotal(g);
    if (g.date && total > 0.005) {
      expenses.push({
        id: `${TX_PREFIX}grad_${g.id}`, date: g.date, amount: total,
        note: `Karty — grading ${g.company}${g.tier ? ` ${g.tier}` : ''} (${(g.cardIds || []).length} szt.)`
      });
    }
  }

  for (const e of state.expenses) {
    const amount = num(e.amount);
    if (e.date && amount > 0.005) {
      expenses.push({
        id: `${TX_PREFIX}exp_${e.id}`, date: e.date, amount,
        note: `Karty — ${EXPENSE_LABEL[e.category] || 'koszt'}${e.note ? `: ${e.note}` : ''}`
      });
    }
  }

  /* VAT: zakupy i sprzedaże idą do budżetu tak, jak przepłynęła gotówka (brutto),
     więc rozliczenie z urzędem musi wejść osobno — jako przelew w dniu terminu.
     Nadwyżka przechodzi na kolejny okres, więc nie tworzy przychodu. */
  if (m.vatOn) {
    for (const p of m.vatLedger.periods) {
      if (p.payable <= 0.005) continue;
      expenses.push({
        id: `${TX_PREFIX}vat_${p.key}`, date: p.dueDate, amount: p.payable,
        note: `Karty — VAT za ${vatPeriodLabel(p.key)} (JPK)`
      });
    }
  }

  return { expenses, incomes };
}

/**
 * Uzgadnia budżet ze stanem modułu.
 * @param {boolean} silent – bez powiadomień (wywołania automatyczne przy zapisie)
 * @returns {{ok:boolean, reason?:string, added:number, updated:number, removed:number}}
 */
function hasCardsEntries(budget) {
  if ((budget.transactions || []).some(tx => String(tx.id || '').startsWith(TX_PREFIX))) return true;
  return Object.values(budget.monthly || {}).some(b => b && Array.isArray(b.incomes) && b.incomes.some(i => String(i.id || '').startsWith(INC_PREFIX)));
}

function syncBudget(silent = true) {
  const result = { ok: false, added: 0, updated: 0, removed: 0 };
  /* Wyłączone księgowanie = karty żyją tylko w swoim module: wpisy, które wcześniej
     trafiły do budżetu, są z niego usuwane (prywatne wpisy zostają nietknięte). */
  const off = settings.budgetSync !== 'on';

  const env = readBudgetEnvelope();
  if (!env || !env.budget || typeof env.budget !== 'object') { result.reason = off ? 'off' : 'noBudget'; return result; }
  const budget = env.budget;
  if (!Array.isArray(budget.transactions)) budget.transactions = [];
  if (off && !hasCardsEntries(budget)) { result.reason = 'off'; return result; }

  const m = off ? null : compute();
  const { expenses, incomes } = off ? { expenses: [], incomes: [] } : desiredBudgetEntries(m);
  const catId = resolveCardsCategory(budget);
  const accId = budgetAccountId(budget);

  /* --- Wydatki (transakcje) --- */
  const wanted = new Map(expenses.map(e => [e.id, e]));
  const kept = [];
  for (const tx of budget.transactions) {
    if (!String(tx.id || '').startsWith(TX_PREFIX)) { kept.push(tx); continue; }
    const want = wanted.get(tx.id);
    if (!want) { result.removed++; continue; }
    const amount = -Math.abs(want.amount);
    if (num(tx.amount) !== amount || tx.date !== want.date || tx.note !== want.note || tx.categoryId !== catId) {
      result.updated++;
    }
    kept.push({ ...tx, date: want.date, amount, categoryId: catId, accountId: tx.accountId || accId, note: want.note, src: 'cards' });
    wanted.delete(tx.id);
  }
  for (const want of wanted.values()) {
    kept.unshift({
      id: want.id, date: want.date, amount: -Math.abs(want.amount),
      categoryId: catId, accountId: accId, note: want.note, src: 'cards'
    });
    result.added++;
  }
  budget.transactions = kept;

  /* --- Przychody (kubełki miesięczne) --- */
  const wantIncome = !off && settings.budgetIncome === 'on';
  const wantedInc = new Map(wantIncome ? incomes.map(i => [i.id, i]) : []);
  if (!budget.monthly || typeof budget.monthly !== 'object') budget.monthly = {};
  for (const ym of Object.keys(budget.monthly)) {
    const bucket = budget.monthly[ym];
    if (!bucket || !Array.isArray(bucket.incomes)) continue;
    bucket.incomes = bucket.incomes.filter(inc => {
      if (!String(inc.id || '').startsWith(INC_PREFIX)) return true;
      const want = wantedInc.get(inc.id);
      // Wpis z innego miesiąca niż docelowy trzeba przenieść, więc tu go kasujemy.
      if (!want || want.date.slice(0, 7) !== ym) { if (!want) result.removed++; return false; }
      if (num(inc.amount) !== want.amount || inc.note !== want.note) result.updated++;
      inc.amount = want.amount;
      inc.note = want.note;
      inc.src = 'cards';
      wantedInc.delete(inc.id);
      return true;
    });
  }
  for (const want of wantedInc.values()) {
    const ym = want.date.slice(0, 7);
    ensureMonthlyBucket(budget, ym);
    budget.monthly[ym].incomes.unshift({ id: want.id, amount: want.amount, note: want.note, src: 'cards' });
    result.added++;
  }

  if (!writeBudgetEnvelope(env)) { result.reason = 'writeFailed'; return result; }

  result.ok = true;
  if (off) { result.reason = 'off'; if (!silent) toast(`Usunięto z budżetu ${result.removed} wpisów kart`, 'ok'); return result; }
  result.categoryName = (budget.categories.find(c => c.id === catId) || {}).name || '—';
  settings.budgetSyncedAt = new Date().toISOString();
  settings.budgetCategoryId = catId;
  try { localStorage.setItem(CARDS_KEY, JSON.stringify(state)); } catch { /* zapis stanu i tak zaraz nastąpi */ }

  if (!silent) {
    const parts = [];
    if (result.added) parts.push(`dodano ${result.added}`);
    if (result.updated) parts.push(`zaktualizowano ${result.updated}`);
    if (result.removed) parts.push(`usunięto ${result.removed}`);
    toast(parts.length ? `Budżet: ${parts.join(', ')}` : 'Budżet już aktualny', 'ok');
  }
  return result;
}

/** Podsumowanie dla innych modułów — stąd Salda EOM biorą kapitał zamrożony. */
function publishCardsSummary(m) {
  let kpis = {};
  try { kpis = JSON.parse(localStorage.getItem(KPI_KEY) || '{}') || {}; } catch { kpis = {}; }
  /* Kapitał zamrożony = to, co realnie wciąż siedzi w module: baza kosztowa kart
     na stanie (z alokacją boxów i gradingiem) + koszt boxów nieotwartych
     i niesprzedanych. Bez wyceny papierowej i bez bulku z otwartych boxów. */
  /* Po rejestracji VAT baza kosztowa jest netto, a odliczony VAT, którego urząd
     jeszcze nie „oddał” (nadwyżka do przeniesienia), też jest kapitałem zamrożonym. */
  const vatCarry = m.vatOn ? m.vatLedger.carry : 0;
  const frozenCapital = m.heldBasis + m.sealedValue + vatCarry;
  kpis.cards = {
    collectionValue: Number((m.vatOn ? m.heldValueNet : m.heldValue).toFixed(2)),
    collectionValueGross: Number(m.heldValue.toFixed(2)),
    vatCarry: Number(vatCarry.toFixed(2)),
    vatBalance: Number((m.vatOn ? m.vatBalance : 0).toFixed(2)),
    collectionCost: Number(m.heldBasis.toFixed(2)),
    sealedValue: Number(m.sealedValue.toFixed(2)),
    frozenCapital: Number(frozenCapital.toFixed(2)),
    bulkValue: Number(m.bulkValue.toFixed(2)),
    totalAssets: Number(m.assets.toFixed(2)),
    unrealized: Number(m.unrealized.toFixed(2)),
    realized: Number(m.realized.toFixed(2)),
    cardCount: m.held.length,
    sealedCount: m.sealed.length,
    updatedAt: new Date().toISOString()
  };
  kpis.timestamp = new Date().toISOString();
  try { localStorage.setItem(KPI_KEY, JSON.stringify(kpis)); } catch { /* brak miejsca — pominięte świadomie */ }
}

/* --- Panel „Połączenie z budżetem" w zakładce Koszty --- */
function renderBudgetPanel() {
  const wrap = el('budget-panel');
  if (!wrap) return;
  const env = readBudgetEnvelope();
  const on = settings.budgetSync === 'on';
  const { expenses, incomes } = desiredBudgetEntries(M);
  const catName = (() => {
    if (!env) return null;
    const cats = (env.budget.categories || []).filter(c => c && c.type === 'expense');
    const picked = cats.find(c => c.id === settings.budgetCategoryId) || cats.find(c => /kart/i.test(String(c.name || '')) && c.id !== 'c_fixed');
    return picked ? picked.name : null;
  })();

  if (!on) {
    wrap.innerHTML = `
    <div class="cd-calc-strip">
      <div class="cell"><div class="k">Status</div><div class="v">osobno</div></div>
      <div class="cell"><div class="k">Do Salda EOM</div><div class="v">${fmtPLN0(M.sealedValue + (M.vatOn ? M.vatLedger.carry : 0))}</div></div>
    </div>
    <div class="cd-note" style="margin-top:10px">
      Karty są rozliczane tylko w tym module — w <strong>Budżecie</strong> zostają wyłącznie wydatki prywatne i inwestycje.
      Zakupy, sprzedaże i VAT kart nie trafiają ani do wydatków, ani do przychodów. Do <strong>Salda EOM</strong>
      (konto „Karty”, przycisk „Pobierz aktualne”) nadal można pobrać wartość sealed boxów na stanie.
      Księgowanie w budżecie da się włączyć w Ustawieniach.
    </div>`;
    return;
  }
  const expenseTotal = sum(expenses, e => e.amount);
  const incomeTotal = sum(incomes, i => i.amount);
  const when = settings.budgetSyncedAt ? new Date(settings.budgetSyncedAt) : null;

  wrap.innerHTML = `
    <div class="cd-calc-strip">
      <div class="cell"><div class="k">Status</div><div class="v ${on && env ? 'pos' : 'warn'}">${!env ? 'brak budżetu' : on ? 'włączone' : 'wyłączone'}</div></div>
      <div class="cell"><div class="k">Kategoria</div><div class="v" style="font-size:12px">${esc(catName || 'Karty piłkarskie')}</div></div>
      <div class="cell"><div class="k">Wydatki</div><div class="v">${expenses.length}</div></div>
      <div class="cell"><div class="k">Kwota wydatków</div><div class="v neg">${fmtPLN0(-expenseTotal)}</div></div>
      <div class="cell"><div class="k">Przychody</div><div class="v">${settings.budgetIncome === 'on' ? incomes.length : '—'}</div></div>
      <div class="cell"><div class="k">Kwota przychodów</div><div class="v pos">${settings.budgetIncome === 'on' ? fmtPLN0(incomeTotal, true) : '—'}</div></div>
      <div class="cell"><div class="k">Do Salda EOM</div><div class="v">${fmtPLN0(M.sealedValue + (M.vatOn ? M.vatLedger.carry : 0))}</div></div>
      <div class="cell"><div class="k">Ostatnia synchr.</div><div class="v" style="font-size:12px">${when ? `${fmtDate(when.toISOString().slice(0, 10))} ${when.toTimeString().slice(0, 5)}` : '—'}</div></div>
    </div>
    ${!env ? `<div class="cd-alert warn" style="margin-top:10px">
      <span class="material-symbols-outlined">link_off</span>
      <span>Nie znalazłem danych budżetu w tej przeglądarce. Otwórz raz <strong>Budżet</strong>, żeby moduł się zainicjował, i wróć tutaj.</span>
    </div>` : ''}
    <div class="cd-note" style="margin-top:10px">
      Do <strong>wydatków zmiennych</strong> trafiają zakupy boxów i kart single, wysyłki do gradingu oraz koszty ogólne —
      pull z boxa nie, bo pieniądze wyszły już przy jego zakupie. Do <strong>przychodów</strong> idzie kwota netto ze sprzedaży,
      czyli po prowizjach i wysyłce. Do <strong>Salda EOM</strong> (konto „Karty”, przycisk „Pobierz aktualne”)
      idą <strong>tylko sealed boxy na stanie</strong> w cenie zakupu. Karty to prywatna, mało płynna kolekcja —
      do majątku trafiają dopiero jako gotówka na koncie po sprzedaży.
      ${M.vatOn ? `<br><br><strong>VAT:</strong> zakupy i sprzedaże idą w kwotach, które realnie przepłynęły (brutto), a rozliczenie z urzędem
      wchodzi osobnym wydatkiem „VAT za …” w dniu terminu płatności. Sealed liczy się w cenie zakupu netto, a nadwyżka VAT naliczonego
      (pieniądze, które urząd odda w kolejnych rozliczeniach) jest doliczana do Salda EOM.` : ''}
    </div>`;
}
