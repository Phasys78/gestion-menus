'use strict';

/* =========================================================
   Gestion des menus — V2
   HTML + CSS + JavaScript, 100 % local (localStorage).
   V2 : plats / féculents / légumes, repas enregistrés par date
        (historique), options d'horaires et de date de début,
        export .ics paramétrable.
   Les données de la V1 (clé « gestionMenus.v1 ») ne sont jamais
   modifiées : elles sont migrées vers la clé « gestionMenus.v2 ».
   ========================================================= */

/* ---------- Constantes ---------- */

const STORAGE_KEY = 'gestionMenus.v2';
const LEGACY_KEY = 'gestionMenus.v1';
const MENU_TYPES_KEY = 'gestionMenus.menuTypes.v1';
const MENU_TYPES_VERSION = 1;

/* Google Calendar (API + Google Identity Services) */
const GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const GCAL_API = 'https://www.googleapis.com/calendar/v3';
const GCAL_APP_TAG = 'gestion-menus';
const TOKEN_KEY = 'gestionMenus.googleToken';

/* Assistant ingrédients (OpenRouter ou Gemini) */
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_AI_MODEL = 'openrouter/free';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_MODEL_SUGGESTIONS = ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-neon', 'gemini-4-carbon'];
const AI_TIMEOUT_MS = 12000; /* délai maximal par requête IA (ms) */

const UNITS = ['g', 'kg', 'ml', 'cl', 'l', 'pièce', 'tranche', 'gousse', 'botte', 'boîte', 'sachet', 'cube', 'c. à soupe', 'c. à café', 'pincée'];

/* Clés normalisées (sans accents) -> pluriel affiché */
const PLURALS = {
  piece: 'pièces',
  gousse: 'gousses',
  botte: 'bottes',
  boite: 'boîtes',
  sachet: 'sachets',
  cube: 'cubes',
  tranche: 'tranches',
  pincee: 'pincées',
};

/* Rayons de base (migrés dans state.aisles ; la liste réellement utilisée est aislesList()) */
const DEFAULT_AISLES = ['Fruits et légumes', 'Boucherie', 'Poissonnerie', 'Crémerie', 'Boulangerie', 'Épicerie salée', 'Épicerie sucrée', 'Surgelés', 'Boissons', 'Entretien / Droguerie', 'Autres'];

const CATEGORIES = {
  entrees: {
    key: 'entrees',
    title: 'Entrées',
    short: 'Entrées',
    emoji: '🥗',
    mealField: 'entreeId',
    optionLabel: '— Entrée —',
    newTitle: 'Nouvelle entrée',
    editTitle: 'Modifier l\u2019entrée',
    addLabel: 'Ajouter une entrée',
    namePlaceholder: 'Ex. Salade de tomates',
    categoryLabel: 'Entrée',
  },
  plats: {
    key: 'plats',
    title: 'Plats principaux',
    short: 'Plats',
    emoji: '🍗',
    mealField: 'platId',
    optionLabel: '— Plat principal —',
    newTitle: 'Nouveau plat principal',
    editTitle: 'Modifier le plat principal',
    addLabel: 'Ajouter un plat principal',
    namePlaceholder: 'Ex. Poulet rôti',
    categoryLabel: 'Plat principal',
  },
  feculents: {
    key: 'feculents',
    title: 'Féculents',
    short: 'Féculents',
    emoji: '🍚',
    mealField: 'feculentId',
    optionLabel: '— Féculent —',
    newTitle: 'Nouveau féculent',
    editTitle: 'Modifier le féculent',
    addLabel: 'Ajouter un féculent',
    namePlaceholder: 'Ex. Riz basmati',
    categoryLabel: 'Féculent',
  },
  legumes: {
    key: 'legumes',
    title: 'Légumes',
    short: 'Légumes',
    emoji: '🥦',
    mealField: 'legumeId',
    optionLabel: '— Légume —',
    newTitle: 'Nouveau légume',
    editTitle: 'Modifier le légume',
    addLabel: 'Ajouter un légume',
    namePlaceholder: 'Ex. Haricots verts',
    categoryLabel: 'Légume',
  },
};

/* Ordre du repas : Entrée → Plat → Féculent → Légume */
const CATEGORY_ORDER = ['entrees', 'plats', 'feculents', 'legumes'];

const SLOTS = [
  { id: 'midi', label: 'Midi' },
  { id: 'soir', label: 'Soir' },
];

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const MIN_PERSONS = 1;
const MAX_PERSONS = 50;
const DEFAULT_PERSONS = 4;
const DEFAULT_DAYS_TO_SHOW = 7;
const MIN_DAYS_TO_SHOW = 1;
const MAX_DAYS_TO_SHOW = 31;

/* Mots-clés utilisés lors de la migration V1 -> V2 : un ancien « accompagnement »
   dont le nom en contient un est rangé dans Légumes, sinon dans Féculents. */
const LEGUME_KEYWORDS = ['haricot', 'courgette', 'salade', 'epinard', 'brocoli', 'chou', 'carotte', 'tomate', 'poivron', 'aubergine', 'ratatouille', 'poireau', 'petit pois', 'concombre', 'champignon', 'betterave', 'navet', 'fenouil', 'artichaut', 'asperge', 'endive', 'roquette', 'mache', 'legume'];

/* ---------- Petits utilitaires ---------- */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeText(str) {
  return String(str == null ? '' : str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function capitalize(str) {
  const s = String(str || '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function roundQty(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function fmtQty(n) {
  const v = roundQty(n);
  const s = Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return s.replace('.', ',');
}

function pluralUnit(unit, qty) {
  if (!unit) return '';
  if (Number(qty) <= 1) return unit;
  return PLURALS[normalizeText(unit)] || unit;
}

function qtyLabel(entry) {
  const unit = pluralUnit(entry.unite, entry.quantite);
  return (fmtQty(entry.quantite) + (unit ? ' ' + unit : '')).trim();
}

function clampPersons(value, fallback = DEFAULT_PERSONS) {
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_PERSONS, Math.max(MIN_PERSONS, n));
}

function clampDuration(value, fallback = 60) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(600, Math.max(5, n));
}

function clampDays(value, fallback = DEFAULT_DAYS_TO_SHOW) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_DAYS_TO_SHOW, Math.max(MIN_DAYS_TO_SHOW, n));
}

/* Nombre de jours de la période affichée (Options → « Nombre de jours à afficher ») */
function daysToShow() {
  const raw = state && state.options ? state.options.daysToShow : DEFAULT_DAYS_TO_SHOW;
  return clampDays(raw, DEFAULT_DAYS_TO_SHOW);
}

/* Un repas « existe » dès qu'au moins une catégorie (entrée, plat, féculent, légume) est renseignée */
function mealHasContent(meal) {
  if (!meal) return false;
  return CATEGORY_ORDER.some((cat) => !!meal[CATEGORIES[cat].mealField]);
}

/* ---------- Dates ---------- */

function pad2(n) { return String(n).padStart(2, '0'); }

function dateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDateKey(key) {
  const parts = String(key).split('-').map(Number);
  return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
}

function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (d.getDay() + 6) % 7; /* lundi = 0 */
  return addDays(d, -offset);
}

/* Lundi de la semaine suivante : mondayOf(aujourd'hui) + 7 jours */
function defaultStartDate() {
  return dateKey(addDays(mondayOf(new Date()), 7));
}

function shortDate(date) {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function dayLabel(date) {
  return capitalize(`${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`);
}

/* « du lundi 28 décembre 2026 au dimanche 3 janvier 2027 » (X jours à partir de start) */
function rangeLabel(start) {
  const end = addDays(start, daysToShow() - 1);
  const first = `${WEEKDAYS[start.getDay()]} ${start.getDate()}`;
  const last = `${WEEKDAYS[end.getDay()]} ${end.getDate()}`;
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `du ${first} au ${last} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  }
  if (start.getFullYear() === end.getFullYear()) {
    return `du ${first} ${MONTHS[start.getMonth()]} au ${last} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
  }
  return `du ${first} ${MONTHS[start.getMonth()]} ${start.getFullYear()} au ${last} ${MONTHS[end.getMonth()]} ${end.getFullYear()}`;
}

/* ---------- Heures ---------- */

function parseTime(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value == null ? '' : value));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return { h: h, m: mi };
}

function timeLabel(value) {
  const t = parseTime(value) || { h: 12, m: 30 };
  return `${pad2(t.h)}h${pad2(t.m)}`;
}

function endTimeLabel(startValue, duration) {
  const t = parseTime(startValue) || { h: 12, m: 30 };
  const d = new Date(2000, 0, 1, t.h, t.m, 0);
  d.setMinutes(d.getMinutes() + clampDuration(duration, 60));
  return `${pad2(d.getHours())}h${pad2(d.getMinutes())}`;
}

function stampLabel(timestamp) {
  const d = new Date(Number(timestamp) || Date.now());
  return `${shortDate(d)} à ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/* ---------- État de l'application ---------- */

/*
  state = {
    version: 2,
    plats:       [ { id, nom, personnes, ingredients: [ { nom, quantite, unite, rayon } ] } ],
    feculents:   [ ... ],
    legumes:     [ ... ],
    meals: {
      "2026-12-28_midi": { platId, feculentId, legumeId, personnes, updatedAt },
      "2026-12-28_soir": { ... }
    },
    courses: { coches: { "haricots verts|g": true }, manuels: [ { id, nom, quantite, unite, rayon } ] },
    options: {
      startDate: "2026-12-28",
      midi: { start: "12:30", duration: 60 },
      soir: { start: "19:30", duration: 60 }
    }
  }

  Règle d'unicité : une seule entrée par clé « AAAA-MM-JJ_midi » ou
  « AAAA-MM-JJ_soir ». Toute nouvelle saisie remplace l'ancienne.
*/

let state = null;

/* État d'interface (non sauvegardé) */
let activeCategory = 'plats';
let viewStart = null;            /* Date : premier des 7 jours affichés */
let editingItemId = null;
let editingCategory = null;
let toastTimer = null;
let personDrafts = {};           /* personnes saisies avant le 1er choix d'un repas */
let migrationHappened = false;
let googleToken = null;          /* { accessToken, expiresAt } — jamais dans le localStorage */
let aiRequestId = 0;             /* jeton anti-réponse tardive pour les appels IA */

/* Menus types (modèles de semaine) — stockés dans leur propre clé localStorage */
let menuTypes = [];
let menuTypesView = 'list';      /* 'list' | 'editor' */
let editingMenuTypeId = null;    /* id du modèle en cours d'édition (null = nouveau) */
let pendingSaveJours = null;     /* jours à enregistrer via la modale */
let pendingImportTypeId = null;  /* modèle à importer */

/* ---------- Valeurs par défaut ---------- */

function defaultOptions() {
  return {
    startDate: defaultStartDate(),
    daysToShow: DEFAULT_DAYS_TO_SHOW,
    midi: { start: '12:30', duration: 60 },
    soir: { start: '19:30', duration: 60 },
    google: { clientId: '', calendarId: 'primary' },
    ai: {
      provider: 'openrouter',
      openRouterKey: '',
      openRouterModel: DEFAULT_AI_MODEL,
      geminiKey: '',
      geminiModel: DEFAULT_GEMINI_MODEL,
    },
  };
}

function seedPlats() {
  return [
    {
      id: 'p-poulet',
      nom: 'Poulet rôti',
      personnes: 4,
      ingredients: [
        { nom: 'Poulet fermier', quantite: 1, unite: 'pièce', rayon: 'Boucherie' },
        { nom: 'Ail', quantite: 3, unite: 'gousse', rayon: 'Fruits et légumes' },
        { nom: 'Citron', quantite: 1, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Thym', quantite: 2, unite: 'c. à café', rayon: 'Épicerie salée' },
        { nom: 'Huile d\u2019olive', quantite: 3, unite: 'c. à soupe', rayon: 'Épicerie salée' },
      ],
    },
    {
      id: 'p-bolognaise',
      nom: 'Spaghetti bolognaise',
      personnes: 4,
      ingredients: [
        { nom: 'Spaghetti', quantite: 400, unite: 'g', rayon: 'Épicerie salée' },
        { nom: 'Bœuf haché', quantite: 500, unite: 'g', rayon: 'Boucherie' },
        { nom: 'Tomates concassées', quantite: 800, unite: 'g', rayon: 'Épicerie salée' },
        { nom: 'Oignon', quantite: 2, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Ail', quantite: 2, unite: 'gousse', rayon: 'Fruits et légumes' },
        { nom: 'Parmesan râpé', quantite: 60, unite: 'g', rayon: 'Crémerie' },
      ],
    },
    {
      id: 'p-saumon',
      nom: 'Saumon grillé au citron',
      personnes: 4,
      ingredients: [
        { nom: 'Pavé de saumon', quantite: 4, unite: 'pièce', rayon: 'Poissonnerie' },
        { nom: 'Citron', quantite: 2, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Ciboulette', quantite: 1, unite: 'botte', rayon: 'Fruits et légumes' },
        { nom: 'Huile d\u2019olive', quantite: 2, unite: 'c. à soupe', rayon: 'Épicerie salée' },
      ],
    },
  ];
}

function seedFeculents() {
  return [
    {
      id: 'f-riz',
      nom: 'Riz basmati',
      personnes: 4,
      ingredients: [
        { nom: 'Riz basmati', quantite: 300, unite: 'g', rayon: 'Épicerie salée' },
        { nom: 'Bouillon de volaille', quantite: 1, unite: 'cube', rayon: 'Épicerie salée' },
        { nom: 'Beurre', quantite: 15, unite: 'g', rayon: 'Crémerie' },
      ],
    },
    {
      id: 'f-puree',
      nom: 'Purée maison',
      personnes: 4,
      ingredients: [
        { nom: 'Pommes de terre', quantite: 1, unite: 'kg', rayon: 'Fruits et légumes' },
        { nom: 'Lait', quantite: 20, unite: 'cl', rayon: 'Crémerie' },
        { nom: 'Beurre', quantite: 40, unite: 'g', rayon: 'Crémerie' },
        { nom: 'Muscade', quantite: 1, unite: 'pincée', rayon: 'Épicerie salée' },
      ],
    },
    {
      id: 'f-patates',
      nom: 'Pommes de terre sautées',
      personnes: 4,
      ingredients: [
        { nom: 'Pommes de terre', quantite: 800, unite: 'g', rayon: 'Fruits et légumes' },
        { nom: 'Oignon', quantite: 1, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Beurre', quantite: 30, unite: 'g', rayon: 'Crémerie' },
        { nom: 'Thym', quantite: 1, unite: 'c. à café', rayon: 'Épicerie salée' },
      ],
    },
  ];
}

function seedLegumes() {
  return [
    {
      id: 'l-haricots',
      nom: 'Haricots verts',
      personnes: 4,
      ingredients: [
        { nom: 'Haricots verts', quantite: 600, unite: 'g', rayon: 'Fruits et légumes' },
        { nom: 'Beurre', quantite: 20, unite: 'g', rayon: 'Crémerie' },
        { nom: 'Ail', quantite: 1, unite: 'gousse', rayon: 'Fruits et légumes' },
      ],
    },
    {
      id: 'l-ratatouille',
      nom: 'Ratatouille',
      personnes: 4,
      ingredients: [
        { nom: 'Courgette', quantite: 2, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Aubergine', quantite: 1, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Poivron', quantite: 2, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Tomates concassées', quantite: 400, unite: 'g', rayon: 'Épicerie salée' },
        { nom: 'Oignon', quantite: 1, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Huile d\u2019olive', quantite: 3, unite: 'c. à soupe', rayon: 'Épicerie salée' },
      ],
    },
    {
      id: 'l-epinards',
      nom: 'Épinards à la crème',
      personnes: 4,
      ingredients: [
        { nom: 'Épinards frais', quantite: 800, unite: 'g', rayon: 'Fruits et légumes' },
        { nom: 'Crème fraîche', quantite: 15, unite: 'cl', rayon: 'Crémerie' },
        { nom: 'Ail', quantite: 1, unite: 'gousse', rayon: 'Fruits et légumes' },
        { nom: 'Muscade', quantite: 1, unite: 'pincée', rayon: 'Épicerie salée' },
      ],
    },
  ];
}

function seedEntrees() {
  return [
    {
      id: 'e-tomates',
      nom: 'Salade de tomates',
      personnes: 4,
      ingredients: [
        { nom: 'Tomates', quantite: 4, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Oignon rouge', quantite: 1, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Huile d\u2019olive', quantite: 2, unite: 'c. à soupe', rayon: 'Épicerie salée' },
      ],
    },
    {
      id: 'e-oeufs',
      nom: 'Œufs mayonnaise',
      personnes: 4,
      ingredients: [
        { nom: 'Œuf', quantite: 4, unite: 'pièce', rayon: 'Crémerie' },
        { nom: 'Mayonnaise', quantite: 4, unite: 'c. à soupe', rayon: 'Épicerie salée' },
      ],
    },
    {
      id: 'e-soupe',
      nom: 'Soupe de légumes',
      personnes: 4,
      ingredients: [
        { nom: 'Poireau', quantite: 2, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Carottes', quantite: 3, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Pommes de terre', quantite: 2, unite: 'pièce', rayon: 'Fruits et légumes' },
        { nom: 'Bouillon de volaille', quantite: 1, unite: 'cube', rayon: 'Épicerie salée' },
      ],
    },
  ];
}

function seedItemsFor(category) {
  if (category === 'entrees') return seedEntrees();
  if (category === 'plats') return seedPlats();
  if (category === 'feculents') return seedFeculents();
  return seedLegumes();
}

/* Catalogue + 1 repas d'exemple + options par défaut (installation neuve) */
function seedState() {
  const startDate = defaultStartDate();
  const meals = {};
  meals[`${startDate}_soir`] = {
    platId: 'p-poulet',
    feculentId: 'f-riz',
    legumeId: 'l-haricots',
    personnes: 4,
    updatedAt: Date.now(),
  };
  return {
    version: 2,
    entrees: seedEntrees(),
    plats: seedPlats(),
    feculents: seedFeculents(),
    legumes: seedLegumes(),
    meals: meals,
    courses: { coches: {}, manuels: [] },
    options: defaultOptions(),
    aisles: normalizeAisles(null),
  };
}

/* ---------- Normalisation (lecture défensive) ---------- */

function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const nom = String(raw.nom == null ? '' : raw.nom).trim();
  if (!nom) return null;
  const ingredients = Array.isArray(raw.ingredients) ? raw.ingredients : [];
  return {
    id: String(raw.id || uid()),
    nom: nom,
    personnes: clampPersons(raw.personnes),
    ingredients: ingredients
      .filter((ing) => ing && typeof ing === 'object' && String(ing.nom || '').trim())
      .map((ing) => ({
        nom: String(ing.nom).trim(),
        quantite: Math.max(0, Number(ing.quantite) || 0),
        unite: String(ing.unite == null ? '' : ing.unite).trim(),
        rayon: String(ing.rayon == null ? '' : ing.rayon).trim(),
      })),
  };
}

function normalizeOptions(raw) {
  const base = defaultOptions();
  if (!raw || typeof raw !== 'object') return base;
  const out = {
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.startDate || '')) ? String(raw.startDate) : base.startDate,
    daysToShow: clampDays(raw.daysToShow, base.daysToShow),
    midi: { start: base.midi.start, duration: base.midi.duration },
    soir: { start: base.soir.start, duration: base.soir.duration },
    google: { clientId: '', calendarId: 'primary' },
    ai: {
      provider: 'openrouter',
      openRouterKey: '',
      openRouterModel: base.ai.openRouterModel,
      geminiKey: '',
      geminiModel: base.ai.geminiModel,
    },
  };
  SLOTS.forEach((slot) => {
    const src = raw[slot.id] && typeof raw[slot.id] === 'object' ? raw[slot.id] : {};
    out[slot.id] = {
      start: parseTime(src.start) ? String(src.start) : base[slot.id].start,
      duration: clampDuration(src.duration, base[slot.id].duration),
    };
  });
  if (raw.google && typeof raw.google === 'object') {
    out.google.clientId = String(raw.google.clientId || '').trim();
    out.google.calendarId = String(raw.google.calendarId || '').trim() || 'primary';
  }
  if (raw.ai && typeof raw.ai === 'object') {
    out.ai.provider = String(raw.ai.provider || '').toLowerCase() === 'gemini' ? 'gemini' : 'openrouter';
    out.ai.openRouterKey = String(raw.ai.openRouterKey || '').trim();
    /* compatibilité : l'ancien champ « model » devient « openRouterModel » */
    const legacyModel = raw.ai.openRouterModel !== undefined ? raw.ai.openRouterModel : raw.ai.model;
    out.ai.openRouterModel = String(legacyModel || '').trim() || base.ai.openRouterModel;
    out.ai.geminiKey = String(raw.ai.geminiKey || '').trim();
    out.ai.geminiModel = String(raw.ai.geminiModel || '').trim() || base.ai.geminiModel;
  }
  return out;
}

function normalizeMeals(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.keys(raw).forEach((key) => {
    const m = /^(\d{4}-\d{2}-\d{2})_(midi|soir)$/.exec(key);
    if (!m) return;
    const meal = raw[key];
    if (!meal || typeof meal !== 'object') return;
    const clean = {
      entreeId: String(meal.entreeId || ''),
      platId: String(meal.platId || ''),
      feculentId: String(meal.feculentId || ''),
      legumeId: String(meal.legumeId || ''),
      personnes: clampPersons(meal.personnes),
      updatedAt: Number(meal.updatedAt) || Date.now(),
    };
    if (!mealHasContent(clean)) return;
    out[`${m[1]}_${m[2]}`] = clean;
  });
  return out;
}

function normalizeCourses(raw) {
  const out = { coches: {}, manuels: [] };
  if (!raw || typeof raw !== 'object') return out;
  if (raw.coches && typeof raw.coches === 'object') {
    Object.keys(raw.coches).forEach((key) => {
      if (raw.coches[key]) out.coches[key] = true;
    });
  }
  if (Array.isArray(raw.manuels)) {
    out.manuels = raw.manuels
      .filter((m) => m && typeof m === 'object' && String(m.nom || '').trim())
      .map((m) => ({
        id: String(m.id || uid()),
        nom: String(m.nom).trim(),
        quantite: Math.max(0, Number(m.quantite) || 0),
        unite: String(m.unite == null ? '' : m.unite).trim(),
        rayon: String(m.rayon == null ? '' : m.rayon).trim(),
      }));
  }
  return out;
}

function normalizeState(raw) {
  const out = {
    version: 2,
    entrees: [],
    plats: [],
    feculents: [],
    legumes: [],
    meals: {},
    courses: { coches: {}, manuels: [] },
    options: defaultOptions(),
    aisles: normalizeAisles(null),
    googleSync: { lastSyncAt: 0, lastRange: '' },
  };
  if (!raw || typeof raw !== 'object') return out;
  CATEGORY_ORDER.forEach((cat) => {
    out[cat] = (Array.isArray(raw[cat]) ? raw[cat] : []).map(normalizeItem).filter(Boolean);
  });
  out.meals = normalizeMeals(raw.meals);
  out.courses = normalizeCourses(raw.courses);
  out.options = normalizeOptions(raw.options);
  out.aisles = normalizeAisles(raw.aisles);
  if (raw.googleSync && typeof raw.googleSync === 'object') {
    const t = Number(raw.googleSync.lastSyncAt);
    out.googleSync = {
      lastSyncAt: Number.isFinite(t) ? t : 0,
      lastRange: String(raw.googleSync.lastRange || ''),
    };
  }
  return out;
}

/* ---------- Migration V1 -> V2 ---------- */

function looksLikeVegetable(nom) {
  const n = normalizeText(nom);
  return LEGUME_KEYWORDS.some((word) => n.indexOf(word) !== -1);
}

/*
  Convertit les données V1 (cats plats + accompagnements, planning imbriqué)
  vers le modèle V2, sans changer les identifiants :
    - accompagnements  -> feculents (par défaut) ou legumes (si le nom évoque un légume)
    - planning[date][creneau] -> meals["date_creneau"], avec la bonne référence
    - courses (cochés + articles manuels) recopiés tels quels
*/
function migrateV1toV2(v1) {
  const out = normalizeState(null);
  const now = Date.now();

  out.plats = (Array.isArray(v1.plats) ? v1.plats : []).map(normalizeItem).filter(Boolean);

  const feculents = [];
  const legumes = [];
  const legumeIds = [];
  (Array.isArray(v1.accompagnements) ? v1.accompagnements : []).map(normalizeItem).filter(Boolean).forEach((item) => {
    if (looksLikeVegetable(item.nom)) {
      legumes.push(item);
      legumeIds.push(item.id);
    } else {
      feculents.push(item);
    }
  });
  out.feculents = feculents;
  out.legumes = legumes;

  const planning = (v1.planning && typeof v1.planning === 'object') ? v1.planning : {};
  let latestDate = '';
  Object.keys(planning).forEach((date) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const day = planning[date];
    if (!day || typeof day !== 'object') return;
    SLOTS.forEach((slot) => {
      const meal = day[slot.id];
      if (!meal || typeof meal !== 'object') return;
      const platId = String(meal.platId || '');
      const accompId = String(meal.accompId || '');
      if (!platId && !accompId) return;
      const record = {
        platId: platId,
        feculentId: '',
        legumeId: '',
        personnes: clampPersons(meal.personnes),
        updatedAt: now,
      };
      if (accompId) {
        if (legumeIds.indexOf(accompId) !== -1) record.legumeId = accompId;
        else record.feculentId = accompId;
      }
      out.meals[`${date}_${slot.id}`] = record;
      if (date > latestDate) latestDate = date;
    });
  });

  out.courses = normalizeCourses(v1.courses);

  /* Date de début : lundi de la semaine du repas migré le plus récent,
     pour que les repas déjà saisis soient visibles immédiatement. */
  out.options = defaultOptions();
  if (latestDate) out.options.startDate = dateKey(mondayOf(parseDateKey(latestDate)));

  return out;
}

/* Ajoute des exemples uniquement dans les catégories restées vides (migration) */
function ensureExamples(v2) {
  CATEGORY_ORDER.forEach((cat) => {
    if (!v2[cat].length) v2[cat] = seedItemsFor(cat);
  });
  return v2;
}

/* ---------- Chargement / sauvegarde ---------- */

function loadState() {
  try {
    const raw2 = localStorage.getItem(STORAGE_KEY);
    if (raw2) return normalizeState(JSON.parse(raw2));
  } catch (err) {
    console.warn('Sauvegarde V2 illisible.', err);
  }
  try {
    const raw1 = localStorage.getItem(LEGACY_KEY);
    if (raw1) {
      const migrated = ensureExamples(migrateV1toV2(JSON.parse(raw1)));
      migrationHappened = true;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch (err) {
    console.warn('Sauvegarde V1 illisible.', err);
  }
  return normalizeState(seedState());
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Impossible de sauvegarder dans le navigateur.', err);
  }
}

/* ---------- Accès aux données ---------- */

function findItem(category, id) {
  if (!id) return null;
  return (state[category] || []).find((item) => item.id === id) || null;
}

function mealKey(dateStr, slotId) {
  return `${dateStr}_${slotId}`;
}

function getMeal(dateStr, slotId) {
  return state.meals[mealKey(dateStr, slotId)] || null;
}

/*
  Enregistre un repas pour une date + un créneau.
  Un seul enregistrement par clé : la nouvelle valeur remplace l'ancienne.
  Si toutes les catégories (entrée, plat, féculent, légume) sont vides,
  l'enregistrement est supprimé.
*/
function setMeal(dateStr, slotId, patch) {
  const key = mealKey(dateStr, slotId);
  const current = state.meals[key] || {
    entreeId: '',
    platId: '',
    feculentId: '',
    legumeId: '',
    personnes: DEFAULT_PERSONS,
    updatedAt: 0,
  };
  const next = Object.assign({}, current, patch, { updatedAt: Date.now() });
  if (!mealHasContent(next)) {
    delete state.meals[key];
  } else {
    state.meals[key] = next;
  }
  saveState();
}

function removeItemFromMeals(category, id) {
  const field = CATEGORIES[category].mealField;
  Object.keys(state.meals).forEach((key) => {
    const meal = state.meals[key];
    if (meal[field] !== id) return;
    meal[field] = '';
    meal.updatedAt = Date.now();
    if (!mealHasContent(meal)) delete state.meals[key];
  });
}

/* Déplace un élément d'une catégorie à une autre en conservant les repas liés */
function moveItem(id, fromCat, toCat) {
  if (!fromCat || !toCat || fromCat === toCat) return;
  const item = findItem(fromCat, id);
  if (!item) return;
  state[fromCat] = state[fromCat].filter((it) => it.id !== id);
  state[toCat].push(item);

  const fromField = CATEGORIES[fromCat].mealField;
  const toField = CATEGORIES[toCat].mealField;
  Object.keys(state.meals).forEach((key) => {
    const meal = state.meals[key];
    if (meal[fromField] !== id) return;
    meal[fromField] = '';
    if (!meal[toField]) meal[toField] = id;
    meal.updatedAt = Date.now();
  });
}

/* ---------- Plage affichée (X jours à partir de viewStart, X = options.daysToShow) ---------- */

function viewDates() {
  const days = [];
  const total = daysToShow();
  for (let i = 0; i < total; i += 1) days.push(addDays(viewStart, i));
  return days;
}

function isInView(dateStr) {
  const first = dateKey(viewStart);
  const last = dateKey(addDays(viewStart, daysToShow() - 1));
  return dateStr >= first && dateStr <= last;
}

function viewRangeShort() {
  return `${shortDate(viewStart)} → ${shortDate(addDays(viewStart, daysToShow() - 1))}`;
}

/* ---------- Interface : utilitaires ---------- */

function fillDatalist(id, values) {
  const dl = document.getElementById(id);
  if (!dl) return;
  dl.innerHTML = values.map((v) => `<option value="${esc(v)}"></option>`).join('');
}

function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

function showTab(name) {
  $$('.tab').forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $$('.tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${name}`;
  });
  if (name === 'courses') renderCourses();
  if (name === 'history') renderHistory();
  if (name === 'options') renderOptions();
  if (name === 'planning') renderPlanning();
  if (name === 'menutypes') renderMenuTypes();
  window.scrollTo(0, 0);
}

function renderAll() {
  renderCatalogue();
  renderPlanning();
  renderCourses();
  renderHistory();
  renderOptions();
  renderAislesManager();
  renderMenuTypes();
}

/* ---------- Catalogue : affichage ---------- */

function renderIngredientsDatalist() {
  const names = new Map();
  CATEGORY_ORDER.forEach((cat) => {
    state[cat].forEach((item) => {
      item.ingredients.forEach((ing) => {
        if (ing.nom) names.set(normalizeText(ing.nom), ing.nom);
      });
    });
  });
  const list = Array.from(names.values()).sort((a, b) => a.localeCompare(b, 'fr'));
  fillDatalist('ingredients-list', list);
}

function renderCatalogue() {
  const cat = CATEGORIES[activeCategory];
  const items = state[activeCategory];

  $('#catalogue-title').textContent = `${cat.emoji} ${cat.title}`;
  $('#btn-add-item').textContent = '＋ ' + cat.addLabel;
  $('#count-plats').textContent = String(state.plats.length);
  $('#count-feculents').textContent = String(state.feculents.length);
  $('#count-legumes').textContent = String(state.legumes.length);
  $('#count-entrees').textContent = String(state.entrees.length);
  $$('#catalogue-switch .seg').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cat === activeCategory);
  });

  renderIngredientsDatalist();

  const list = $('#catalogue-list');
  if (!items.length) {
    list.innerHTML = `
      <div class="empty">
        <span class="empty-emoji" aria-hidden="true">${cat.emoji}</span>
        <p><strong>Rien dans « ${esc(cat.title)} » pour le moment</strong></p>
        <p class="hint">Utilise le bouton « ${esc(cat.addLabel)} » pour créer ton premier élément.</p>
      </div>`;
    return;
  }

  list.innerHTML = items.map((item) => {
    const nbIng = item.ingredients.length;
    const ingList = item.ingredients.map((ing) => `
      <li>
        <span>${esc(ing.nom)}</span>
        <span class="qty">${esc(qtyLabel({ quantite: ing.quantite, unite: ing.unite }))}</span>
        ${ing.rayon ? `<span class="aisle-tag">${esc(ing.rayon)}</span>` : ''}
      </li>`).join('');
    return `
      <article class="card" data-id="${esc(item.id)}">
        <div class="card-head">
          <div>
            <h3>${esc(item.nom)}</h3>
            <p class="meta">👥 Pour ${item.personnes} personne${item.personnes > 1 ? 's' : ''} · ${nbIng} ingrédient${nbIng > 1 ? 's' : ''}</p>
          </div>
          <div class="card-actions">
            <button class="btn small" type="button" data-action="edit" data-id="${esc(item.id)}">✏️ Modifier</button>
            <button class="btn small danger" type="button" data-action="delete" data-id="${esc(item.id)}">🗑️ Supprimer</button>
          </div>
        </div>
        ${nbIng ? `<ul class="ing-preview">${ingList}</ul>` : '<p class="hint">Aucun ingrédient renseigné.</p>'}
      </article>`;
  }).join('');
}

function onCatalogueClick(event) {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.dataset.id;
  if (btn.dataset.action === 'edit') {
    openItemModal(id);
  } else if (btn.dataset.action === 'delete') {
    deleteItem(id);
  }
}

function deleteItem(id) {
  const item = findItem(activeCategory, id);
  if (!item) return;
  const cat = CATEGORIES[activeCategory];
  if (!window.confirm(`Supprimer « ${item.nom} » du catalogue (${cat.title.toLowerCase()}) ?`)) return;
  state[activeCategory] = state[activeCategory].filter((it) => it.id !== id);
  removeItemFromMeals(activeCategory, id);
  saveState();
  renderAll();
  showToast(`« ${item.nom} » supprimé`);
}

/* ---------- Catalogue : fiche (modale) ---------- */

function openItemModal(id) {
  editingItemId = id || null;
  editingCategory = activeCategory;
  const cat = CATEGORIES[editingCategory];
  const item = editingItemId ? findItem(editingCategory, editingItemId) : null;

  $('#modal-title').textContent = item ? cat.editTitle : cat.newTitle;
  $('#item-category').value = editingCategory;
  $('#item-name').placeholder = cat.namePlaceholder;
  $('#item-name').value = item ? item.nom : '';
  $('#item-persons').value = item ? item.personnes : DEFAULT_PERSONS;

  const rows = $('#ing-rows');
  rows.innerHTML = '';
  const ingredients = item && item.ingredients.length ? item.ingredients : [{}];
  ingredients.forEach((ing) => addIngredientRow(ing));

  $('#modal').hidden = false;
  document.body.classList.add('modal-open');
  setTimeout(() => $('#item-name').focus(), 30);
}

function closeModal() {
  $('#modal').hidden = true;
  document.body.classList.remove('modal-open');
  hideInlineMsg($('#ai-suggest-msg'));
  editingItemId = null;
  editingCategory = null;
}

function addIngredientRow(ing) {
  const data = ing || {};
  const hasQty = data.quantite !== undefined && data.quantite !== null && data.quantite !== '';
  const row = document.createElement('div');
  row.className = 'ing-row';
  row.innerHTML = `
    <input type="text" class="ing-name" placeholder="Ingrédient (ex. tomates)" list="ingredients-list" autocomplete="off" aria-label="Nom de l'ingrédient" value="${esc(data.nom || '')}">
    <input type="number" class="ing-qty" placeholder="Qté" min="0" step="any" inputmode="decimal" aria-label="Quantité" value="${hasQty ? esc(String(data.quantite)) : ''}">
    <input type="text" class="ing-unit" placeholder="Unité (g, ml, pièce…)" list="units-list" autocomplete="off" aria-label="Unité" value="${esc(data.unite || '')}">
    ${comboHTML({ field: 'rayon', value: data.rayon || '', placeholder: 'Rayon (optionnel)', source: 'aisles', freeText: true, label: 'Rayon du magasin' })}
    <button type="button" class="btn small danger" data-remove-row aria-label="Supprimer cet ingrédient">✕</button>`;
  $('#ing-rows').appendChild(row);
  return row;
}

function handleItemSubmit(event) {
  event.preventDefault();

  const nom = $('#item-name').value.trim();
  if (!nom) {
    showToast('Donne un nom à cet élément');
    $('#item-name').focus();
    return;
  }
  const personnes = clampPersons($('#item-persons').value);
  const targetCat = CATEGORIES[$('#item-category').value] ? $('#item-category').value : activeCategory;

  const ingredients = $$('#ing-rows .ing-row').map((row) => {
    const rawQty = row.querySelector('.ing-qty').value;
    return {
      nom: row.querySelector('.ing-name').value.trim(),
      quantite: rawQty === '' ? 0 : Math.max(0, Number(rawQty) || 0),
      unite: row.querySelector('.ing-unit').value.trim(),
      rayon: row.querySelector('.combo-value').value.trim(),
    };
  }).filter((ing) => ing.nom);
  /* Un rayon saisi à la main rejoint la liste unique des rayons */
  ingredients.forEach((ing) => { if (ing.rayon) ing.rayon = addAisle(ing.rayon); });

  if (editingItemId) {
    const item = findItem(editingCategory, editingItemId);
    if (item) {
      item.nom = nom;
      item.personnes = personnes;
      item.ingredients = ingredients;
    }
    if (targetCat !== editingCategory) moveItem(editingItemId, editingCategory, targetCat);
  } else {
    state[targetCat].push({
      id: uid(),
      nom: nom,
      personnes: personnes,
      ingredients: ingredients,
    });
  }

  activeCategory = targetCat;
  saveState();
  closeModal();
  renderAll();
  showToast('Enregistré ✅');
}

/* ---------- Planning : affichage ---------- */

/* ---------- V4 : combobox « recherchable » (remplace les <select> natifs) ---------- */

/* Éléments d'une catégorie triés par nom (casse et accents ignorés) */
function sortedItems(category) {
  return (state[category] || [])
    .slice()
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
}

/*
  Markup d'un combobox.
  options : { field, value, placeholder, source, freeText, label }
  - source : 'cat:plats' (catalogue) ou 'aisles' (rayons du magasin)
  - value  : identifiant de l'élément sélectionné (catalogue) ou libellé du rayon
  La liste est remplie à l'ouverture par comboRenderList() ; la valeur courante est
  portée par l'input caché .combo-value (qui émet un événement « change »).
*/
function comboHTML(options) {
  const opts = options || {};
  const items = comboSourceItems(opts.source);
  const selectedId = String(opts.value == null ? '' : opts.value);
  const selected = selectedId ? items.find((it) => it.id === selectedId) : null;
  const text = selected ? selected.nom : (opts.freeText ? selectedId : '');
  return `
    <div class="combo" data-combo data-source="${esc(opts.source || '')}" data-free="${opts.freeText ? '1' : '0'}">
      <input type="text" class="combo-input" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-label="${esc(opts.label || opts.placeholder || '')}" placeholder="${esc(opts.placeholder || '')}" autocomplete="off" spellcheck="false" value="${esc(text)}">
      <button type="button" class="combo-clear" aria-label="Effacer la sélection" title="Effacer" tabindex="-1">✕</button>
      <input type="hidden" class="combo-value" data-field="${esc(opts.field || '')}" value="${esc(selectedId)}">
      <ul class="combo-list" role="listbox" hidden></ul>
    </div>`;
}

/* Liste source d'un combobox */
function comboSourceItems(source) {
  const src = String(source || '');
  if (src === 'aisles') return aislesList().map((name) => ({ id: name, nom: name }));
  if (src.indexOf('cat:') === 0) return sortedItems(src.slice(4));
  return [];
}

function comboItems(comboEl) {
  return comboSourceItems(comboEl ? comboEl.dataset.source : '');
}

let comboOpenEl = null;

function comboClose(comboEl) {
  if (!comboEl) return;
  const list = comboEl.querySelector('.combo-list');
  if (list) {
    list.hidden = true;
    list.innerHTML = '';
  }
  const input = comboEl.querySelector('.combo-input');
  if (input) input.setAttribute('aria-expanded', 'false');
  if (comboOpenEl === comboEl) comboOpenEl = null;
}

function comboCloseAll() {
  $$('.combo').forEach((comboEl) => {
    const list = comboEl.querySelector('.combo-list');
    if (list) {
      list.hidden = true;
      list.innerHTML = '';
    }
    const input = comboEl.querySelector('.combo-input');
    if (input) input.setAttribute('aria-expanded', 'false');
  });
  comboOpenEl = null;
}

const COMBO_LIST_MAX_HEIGHT = 260;

/*
  V4.1-fix — Place la liste en coordonnées écran (position: fixed).
  La liste n'est plus rognée par les cartes à overflow: hidden (.day, .mt-day) ni par
  la modale (overflow: auto). Elle s'ouvre vers le bas, et bascule vers le haut
  quand il manque de la place en dessous.
*/
function comboPlaceList(comboEl) {
  if (!comboEl) return;
  const input = comboEl.querySelector('.combo-input');
  const list = comboEl.querySelector('.combo-list');
  if (!input || !list || list.hidden) return;

  const rect = input.getBoundingClientRect();
  const margin = 8;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight || document.documentElement.clientHeight;

  const width = Math.max(160, Math.min(rect.width, vw - margin * 2));
  list.style.width = width + 'px';
  list.style.left = Math.max(margin, Math.min(rect.left, vw - width - margin)) + 'px';

  list.style.maxHeight = COMBO_LIST_MAX_HEIGHT + 'px';
  const natural = Math.min(list.scrollHeight, COMBO_LIST_MAX_HEIGHT);
  const spaceBelow = vh - rect.bottom - margin - 4;
  const spaceAbove = rect.top - margin - 4;
  const openUp = spaceBelow < natural && spaceAbove > spaceBelow;
  /* la liste ne doit jamais dépasser la fenêtre, même si le champ est hors écran */
  const available = Math.max(96, Math.min(vh - margin * 2, openUp ? spaceAbove : spaceBelow));
  const height = Math.min(natural, available);
  list.style.maxHeight = Math.min(COMBO_LIST_MAX_HEIGHT, available) + 'px';
  const top = openUp ? rect.top - 4 - height : rect.bottom + 4;
  const maxTop = Math.max(margin, vh - margin - height);
  list.style.top = Math.min(Math.max(margin, top), maxTop) + 'px';
}

function comboRenderList(comboEl, query) {
  if (!comboEl) return;
  comboCloseAll();
  const list = comboEl.querySelector('.combo-list');
  const input = comboEl.querySelector('.combo-input');
  const hidden = comboEl.querySelector('.combo-value');
  const freeText = comboEl.dataset.free === '1';
  const all = comboItems(comboEl);
  const raw = String(query == null ? '' : query);
  const q = normalizeText(raw);
  const typed = raw.trim();
  const exact = all.find((it) => normalizeText(it.nom) === q);
  const canCreate = freeText && !!typed && !exact;

  let shown = all;
  if (q) {
    shown = all
      .filter((it) => normalizeText(it.nom).indexOf(q) !== -1)
      .sort((a, b) => {
        const an = normalizeText(a.nom);
        const bn = normalizeText(b.nom);
        const ap = an.indexOf(q) === 0 ? 0 : 1;
        const bp = bn.indexOf(q) === 0 ? 0 : 1;
        return ap - bp || a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' });
      });
  }

  const current = hidden ? hidden.value : '';
  const rows = shown.map((it) => `<li class="combo-opt${it.id === current ? ' selected' : ''}" role="option" data-id="${esc(it.id)}" data-nom="${esc(it.nom)}">${esc(it.nom)}</li>`);

  if (canCreate) {
    rows.unshift(`<li class="combo-opt combo-create" role="option" data-create="1" data-nom="${esc(typed)}">＋ Utiliser « ${esc(typed)} »</li>`);
  }
  if (!rows.length) {
    rows.push(`<li class="combo-empty">${all.length ? 'Aucun résultat' : 'Aucun élément dans le catalogue'}</li>`);
  }

  list.innerHTML = rows.join('');
  list.hidden = false;
  comboPlaceList(comboEl);
  input.setAttribute('aria-expanded', 'true');
  comboOpenEl = comboEl;
}

function comboOpen(comboEl) {
  if (!comboEl) return;
  const list = comboEl.querySelector('.combo-list');
  if (comboOpenEl === comboEl && list && !list.hidden) return;
  comboRenderList(comboEl, '');
}

/* Événements délégués : un seul jeu d'écouteurs pour tous les combobox de la page */
function bindComboEvents() {
  document.addEventListener('focusin', (event) => {
    const input = event.target && event.target.closest ? event.target.closest('.combo-input') : null;
    if (input) comboOpen(input.closest('.combo'));
  });

  document.addEventListener('input', (event) => {
    const input = event.target && event.target.closest ? event.target.closest('.combo-input') : null;
    if (!input) return;
    const comboEl = input.closest('.combo');
    comboEl.dataset.dirty = '1';
    comboRenderList(comboEl, input.value);
  });

  document.addEventListener('pointerdown', (event) => {
    const opt = event.target && event.target.closest ? event.target.closest('.combo-opt') : null;
    if (!opt) return;
    event.preventDefault();
    comboPickOption(opt.closest('.combo'), opt);
  });

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!target || !target.closest) return;
    const clear = target.closest('.combo-clear');
    if (clear) {
      event.preventDefault();
      const comboEl = clear.closest('.combo');
      const input = comboEl.querySelector('.combo-input');
      const hidden = comboEl.querySelector('.combo-value');
      const changed = hidden.value !== '';
      input.value = '';
      hidden.value = '';
      delete comboEl.dataset.dirty;
      comboClose(comboEl);
      if (changed) hidden.dispatchEvent(new Event('change', { bubbles: true }));
      if (document.body.contains(input)) {
        input.focus();
        comboOpen(comboEl);
      }
      return;
    }
    if (!target.closest('.combo')) comboCloseAll();
  });

  document.addEventListener('keydown', (event) => {
    const input = event.target && event.target.closest ? event.target.closest('.combo-input') : null;
    if (!input) return;
    const comboEl = input.closest('.combo');
    const list = comboEl.querySelector('.combo-list');
    const isOpen = list && !list.hidden;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) comboRenderList(comboEl, input.value);
      comboMoveActive(comboEl, event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter') {
      if (!isOpen) return;
      const options = $$('.combo-opt', list);
      if (!options.length) return;
      event.preventDefault();
      comboPickOption(comboEl, list.querySelector('.combo-opt.active') || options[0]);
      return;
    }
    if (event.key === 'Escape') {
      if (!isOpen) return;
      event.preventDefault();
      comboRevert(comboEl);
      comboClose(comboEl);
      return;
    }
    if (event.key === 'Tab' && isOpen) {
      if (comboEl.dataset.dirty === '1') comboRevert(comboEl);
      comboClose(comboEl);
    }
  });

  document.addEventListener('focusout', (event) => {
    const input = event.target && event.target.closest ? event.target.closest('.combo-input') : null;
    if (!input) return;
    const comboEl = input.closest('.combo');
    if (comboEl.dataset.dirty === '1') comboRevert(comboEl);
    comboClose(comboEl);
  });

  /*
    La liste est en position: fixed : on la replace quand la page (ou la modale) défile
    ou quand la fenêtre change de taille. Les défilements de la liste elle-même sont ignorés.
  */
  window.addEventListener('scroll', (event) => {
    if (!comboOpenEl) return;
    const list = comboOpenEl.querySelector('.combo-list');
    const target = event.target;
    /* un scroll émis sur window n'a pas de cible « Node » : on ne teste contains() que sur un vrai nœud */
    const fromList = !!(list && target && (target === list || (target.nodeType && list.contains(target))));
    if (fromList) return;
    comboPlaceList(comboOpenEl);
  }, true);

  window.addEventListener('resize', () => {
    if (comboOpenEl) comboPlaceList(comboOpenEl);
  });
}

/* Valide une sélection : texte affiché, valeur cachée, liste fermée */
function comboCommit(comboEl, id, nom) {
  if (!comboEl) return;
  const input = comboEl.querySelector('.combo-input');
  const hidden = comboEl.querySelector('.combo-value');
  const nextId = String(id == null ? '' : id);
  input.value = nom == null ? '' : String(nom);
  const changed = hidden.value !== nextId;
  hidden.value = nextId;
  delete comboEl.dataset.dirty;
  comboClose(comboEl);
  if (changed) hidden.dispatchEvent(new Event('change', { bubbles: true }));
}

/*
  Saisie abandonnée : on revient à la sélection enregistrée.
  Pour un combobox « texte libre » (rayons), le texte tapé EST la valeur → on le valide.
*/
function comboRevert(comboEl) {
  if (!comboEl) return;
  const input = comboEl.querySelector('.combo-input');
  const hidden = comboEl.querySelector('.combo-value');
  delete comboEl.dataset.dirty;
  if (comboEl.dataset.free === '1') {
    const text = input.value.trim();
    input.value = text;
    const changed = hidden.value !== text;
    hidden.value = text;
    if (changed) hidden.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  const item = comboItems(comboEl).find((it) => it.id === hidden.value);
  input.value = item ? item.nom : '';
}

function comboMoveActive(comboEl, step) {
  const list = comboEl.querySelector('.combo-list');
  const options = $$('.combo-opt', list);
  if (!options.length) return;
  let index = options.findIndex((el) => el.classList.contains('active'));
  index = index === -1
    ? (step > 0 ? 0 : options.length - 1)
    : (index + step + options.length) % options.length;
  options.forEach((el) => el.classList.remove('active'));
  const active = options[index];
  active.classList.add('active');
  const listRect = list.getBoundingClientRect();
  const rect = active.getBoundingClientRect();
  if (rect.top < listRect.top) list.scrollTop -= (listRect.top - rect.top) + 4;
  else if (rect.bottom > listRect.bottom) list.scrollTop += (rect.bottom - listRect.bottom) + 4;
}

function comboPickOption(comboEl, optEl) {
  if (!comboEl || !optEl) return;
  if (optEl.dataset.create === '1') {
    comboCommit(comboEl, optEl.dataset.nom, optEl.dataset.nom);
    return;
  }
  comboCommit(comboEl, optEl.dataset.id, optEl.dataset.nom);
}

function mealHTML(dateStr, slot, meal) {
  const key = mealKey(dateStr, slot.id);
  const m = meal || {};
  const personnes = m.personnes || personDrafts[key] || DEFAULT_PERSONS;
  const slotLabel = slot.label.toLowerCase();

  const combos = CATEGORY_ORDER.map((cat) => {
    const c = CATEGORIES[cat];
    return comboHTML({
      field: c.mealField,
      value: m[c.mealField] || '',
      placeholder: c.optionLabel,
      source: 'cat:' + cat,
      freeText: false,
      label: `${c.title} (${slotLabel})`,
    });
  }).join('');

  return `
    <div class="meal" data-slot="${slot.id}">
      <div class="meal-tag ${slot.id}">${slot.label}<span class="meal-time">${esc(timeLabel(state.options[slot.id].start))}</span></div>
      <div class="meal-fields">
        ${combos}
        <div class="stepper" title="Nombre de personnes">
          <button type="button" class="step" data-step="-1" aria-label="Une personne de moins">−</button>
          <input type="number" class="step-input" data-field="personnes" min="1" max="50" step="1" inputmode="numeric" aria-label="Nombre de personnes" value="${personnes}">
          <button type="button" class="step" data-step="1" aria-label="Une personne de plus">+</button>
          <span class="step-unit">pers.</span>
        </div>
      </div>
    </div>`;
}

function countMeals(filterFn) {
  let count = 0;
  Object.keys(state.meals).forEach((key) => {
    const m = /^(\d{4}-\d{2}-\d{2})_(midi|soir)$/.exec(key);
    if (!m) return;
    if (filterFn && !filterFn(m[1])) return;
    const meal = state.meals[key];
    if (meal && mealHasContent(meal)) count += 1;
  });
  return count;
}

function renderPlanning() {
  const startOption = parseDateKey(state.options.startDate);
  $('#week-label').textContent = capitalize(`Repas ${rangeLabel(viewStart)}`);
  const inView = countMeals(isInView);
  const plannedDays = daysToShow();
  $('#week-sublabel').textContent = inView
    ? `${inView} repas enregistré${inView > 1 ? 's' : ''} sur ces ${plannedDays} jour${plannedDays > 1 ? 's' : ''}`
    : `Aucun repas enregistré sur ces ${plannedDays} jour${plannedDays > 1 ? 's' : ''}`;

  const btnStart = $('#btn-start-date');
  btnStart.textContent = `↺ Retour au ${shortDate(startOption)}`;
  btnStart.disabled = dateKey(viewStart) === state.options.startDate;

  const todayStr = dateKey(new Date());
  $('#planning-list').innerHTML = viewDates().map((day) => {
    const key = dateKey(day);
    return `
      <section class="day${key === todayStr ? ' is-today' : ''}" data-date="${key}">
        <header class="day-head">
          <strong>${esc(dayLabel(day))}</strong>
          ${key === todayStr ? '<span class="pill">Aujourd\u2019hui</span>' : ''}
        </header>
        <div class="meals">
          ${SLOTS.map((slot) => mealHTML(key, slot, getMeal(key, slot.id))).join('')}
        </div>
      </section>`;
  }).join('');

  const range = `du ${shortDate(viewStart)} au ${shortDate(addDays(viewStart, daysToShow() - 1))}`;
  const midi = state.options.midi;
  const soir = state.options.soir;
  const hours = `Midi ${timeLabel(midi.start)} (${midi.duration} min) · Soir ${timeLabel(soir.start)} (${soir.duration} min)`;
  $('#ics-info').textContent = inView
    ? `${inView} repas à exporter (${range}) · ${hours}.`
    : `Aucun repas sur ces ${daysToShow()} jour${daysToShow() > 1 ? 's' : ''} (${range}) · ${hours}.`;
  $('#btn-ics').disabled = inView === 0;

  renderGoogleStatus();
}

function updatePersons(dateStr, slotId, value) {
  if (getMeal(dateStr, slotId)) {
    setMeal(dateStr, slotId, { personnes: value });
    renderCourses();
  } else {
    personDrafts[mealKey(dateStr, slotId)] = value;
  }
}

function onPlanningChange(event) {
  const el = event.target;
  const dayEl = el.closest('.day');
  const mealEl = el.closest('.meal');
  if (!dayEl || !mealEl) return;
  const dateStr = dayEl.dataset.date;
  const slotId = mealEl.dataset.slot;

  if (el.matches('.combo-value[data-field]')) {
    const field = el.dataset.field;
    const category = CATEGORY_ORDER.find((cat) => CATEGORIES[cat].mealField === field) || 'plats';
    const existed = !!getMeal(dateStr, slotId);
    const patch = {};
    patch[field] = el.value;
    if (!existed) {
      const key = mealKey(dateStr, slotId);
      const item = el.value ? findItem(category, el.value) : null;
      patch.personnes = personDrafts[key] || (item ? item.personnes : DEFAULT_PERSONS);
      delete personDrafts[key];
    }
    setMeal(dateStr, slotId, patch);
    renderPlanning();
    renderCourses();
    renderHistory();
  } else if (el.matches('input[data-field="personnes"]')) {
    const value = clampPersons(el.value);
    el.value = value;
    updatePersons(dateStr, slotId, value);
  }
}

function onPlanningClick(event) {
  const btn = event.target.closest('button[data-step]');
  if (!btn) return;
  const mealEl = btn.closest('.meal');
  const dayEl = btn.closest('.day');
  if (!mealEl || !dayEl) return;
  const input = mealEl.querySelector('.step-input');
  const current = Number(input.value) || DEFAULT_PERSONS;
  const next = clampPersons(current + Number(btn.dataset.step));
  input.value = next;
  updatePersons(dayEl.dataset.date, mealEl.dataset.slot, next);
}

/* ---------- Historique des repas sauvegardés ---------- */

function historyEntries() {
  const out = [];
  Object.keys(state.meals).forEach((key) => {
    const m = /^(\d{4}-\d{2}-\d{2})_(midi|soir)$/.exec(key);
    if (!m) return;
    const meal = state.meals[key];
    if (!meal) return;
    const parts = [];
    CATEGORY_ORDER.forEach((cat) => {
      const item = findItem(cat, meal[CATEGORIES[cat].mealField]);
      if (item) parts.push(item.nom);
    });
    if (!parts.length) return;
    out.push({ key: key, date: m[1], slot: m[2], meal: meal, parts: parts, title: parts.join(' + ') });
  });
  out.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.slot === b.slot ? 0 : (a.slot === 'midi' ? -1 : 1);
  });
  return out;
}

function renderHistory() {
  const entries = historyEntries();
  $('#history-count').textContent = entries.length
    ? `${entries.length} repas enregistré${entries.length > 1 ? 's' : ''}`
    : '';

  const list = $('#history-list');
  if (!entries.length) {
    list.innerHTML = `
      <div class="empty">
        <span class="empty-emoji" aria-hidden="true">🕘</span>
        <p><strong>Aucun repas enregistré pour le moment</strong></p>
        <p class="hint">Choisis un plat, un féculent ou un légume dans l\u2019onglet « Planning » : le repas est enregistré automatiquement pour sa date.</p>
      </div>`;
    return;
  }

  let html = '';
  let currentDate = '';
  entries.forEach((entry) => {
    if (entry.date !== currentDate) {
      if (currentDate) html += '</div></section>';
      currentDate = entry.date;
      html += `<section class="hgroup">
        <h3 class="hgroup-title">${esc(dayLabel(parseDateKey(entry.date)))}</h3>
        <div class="hgroup-items">`;
    }
    const slot = SLOTS.find((s) => s.id === entry.slot) || SLOTS[0];
    html += `
      <article class="hcard" data-key="${esc(entry.key)}">
        <div class="hcard-main">
          <span class="meal-tag ${entry.slot}">${slot.label}</span>
          <strong class="hcard-title">${esc(entry.title)}</strong>
          <p class="meta">👥 ${entry.meal.personnes} personne${entry.meal.personnes > 1 ? 's' : ''} · enregistré le ${esc(stampLabel(entry.meal.updatedAt))}</p>
        </div>
        <div class="hcard-actions">
          <button class="btn small danger" type="button" data-action="delete" data-key="${esc(entry.key)}">🗑 Supprimer</button>
        </div>
      </article>`;
  });
  if (currentDate) html += '</div></section>';
  list.innerHTML = html;
}

function onHistoryClick(event) {
  const btn = event.target.closest('button[data-action="delete"]');
  if (!btn) return;
  const key = btn.dataset.key;
  const meal = state.meals[key];
  if (!meal) return;
  if (!window.confirm('Supprimer ce repas enregistré ?')) return;
  delete state.meals[key];
  saveState();
  renderHistory();
  renderPlanning();
  renderCourses();
  showToast('Repas supprimé de l\u2019historique');
}

/* ---------- Liste de courses : calcul ---------- */

/*
  Parcourt les 7 jours affichés, applique le ratio (personnes du repas /
  personnes de base de la recette) aux 3 parties (plat, féculent, légume)
  puis additionne les ingrédients identiques (même nom + même unité).
*/
function computeShoppingList() {
  const map = new Map();

  viewDates().forEach((day) => {
    const dateStr = dateKey(day);
    SLOTS.forEach((slot) => {
      const meal = getMeal(dateStr, slot.id);
      if (!meal) return;
      const persons = clampPersons(meal.personnes);
      CATEGORY_ORDER.forEach((cat) => {
        const id = meal[CATEGORIES[cat].mealField];
        if (!id) return;
        const item = findItem(cat, id);
        if (!item) return;
        const ratio = persons / clampPersons(item.personnes);
        item.ingredients.forEach((ing) => {
          const key = `${normalizeText(ing.nom)}|${normalizeText(ing.unite)}`;
          let entry = map.get(key);
          if (!entry) {
            entry = { key: key, nom: ing.nom, unite: ing.unite, quantite: 0, rayons: [] };
            map.set(key, entry);
          }
          entry.quantite += (Number(ing.quantite) || 0) * ratio;
          if (ing.rayon && entry.rayons.indexOf(ing.rayon) === -1) entry.rayons.push(ing.rayon);
        });
      });
    });
  });

  return Array.from(map.values()).map((entry) => ({
    key: entry.key,
    nom: entry.nom,
    unite: entry.unite,
    quantite: roundQty(entry.quantite),
    rayon: entry.rayons[0] || '',
    rayons: entry.rayons,
  }));
}

/* Articles calculés + articles ajoutés à la main */
function currentCourseEntries() {
  const computed = computeShoppingList();
  const manual = state.courses.manuels.map((m) => ({
    key: 'm:' + m.id,
    nom: m.nom,
    unite: m.unite,
    quantite: roundQty(Number(m.quantite) || 0),
    rayon: m.rayon || '',
    manuel: true,
    manuelId: m.id,
  }));
  return computed.concat(manual);
}

/* Tri des rayons : ordre alphabétique (accents/casse ignorés), « Autres » toujours en dernier */
function compareAisles(a, b) {
  const aLast = a === 'Autres' ? 1 : 0;
  const bLast = b === 'Autres' ? 1 : 0;
  return aLast - bLast || a.localeCompare(b, 'fr', { sensitivity: 'base' });
}

function groupByAisle(entries) {
  const groups = new Map();
  entries.forEach((entry) => {
    const aisle = entry.rayon || 'Autres';
    if (!groups.has(aisle)) groups.set(aisle, []);
    groups.get(aisle).push(entry);
  });
  return Array.from(groups.entries())
    .sort((a, b) => compareAisles(a[0], b[0]))
    .map((pair) => ({
      aisle: pair[0],
      items: pair[1].slice().sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' })),
    }));
}

/* ---------- Liste de courses : affichage ---------- */

function renderCourses() {
  const entries = currentCourseEntries();
  const total = entries.length;
  const done = entries.filter((e) => state.courses.coches[e.key]).length;
  const remaining = total - done;

  $('#courses-count').textContent = `${total} article${total > 1 ? 's' : ''}`;
  $('#courses-progress').textContent = total ? `${done}/${total} acheté${done > 1 ? 's' : ''}` : '';
  $('#courses-bar-fill').style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
  const scopeDays = daysToShow();
  $('#courses-scope').innerHTML = `Liste calculée pour ${scopeDays} jour${scopeDays > 1 ? 's' : ''} (${esc(viewRangeShort())}) — plats + féculents + légumes.`;

  const badge = $('#badge-courses');
  badge.hidden = remaining === 0;
  badge.textContent = String(remaining);

  const list = $('#courses-list');
  if (!total) {
    list.innerHTML = `
      <div class="empty">
        <span class="empty-emoji" aria-hidden="true">🛒</span>
        <p><strong>Ta liste de courses est vide</strong></p>
        <p class="hint">Planifie des repas dans l\u2019onglet « Planning » : les ingrédients s\u2019ajouteront ici automatiquement.</p>
      </div>`;
    return;
  }

  list.innerHTML = groupByAisle(entries).map((group) => `
    <section class="aisle">
      <h3 class="aisle-title">
        <span>${esc(group.aisle)}</span>
        <span>${group.items.length} article${group.items.length > 1 ? 's' : ''}</span>
      </h3>
      <ul class="items">
        ${group.items.map((it) => {
          const checked = !!state.courses.coches[it.key];
          return `
            <li class="item${checked ? ' checked' : ''}${it.manuel ? ' is-manual' : ''}">
              <label class="item-label">
                <input type="checkbox" class="item-check" data-key="${esc(it.key)}"${checked ? ' checked' : ''}>
                <span class="item-name">${esc(it.nom)}</span>
                <span class="item-qty">${esc(qtyLabel(it))}</span>
              </label>
              ${it.manuel ? `<button class="btn small danger" type="button" data-action="delete-manual" data-id="${esc(it.manuelId)}" aria-label="Supprimer ${esc(it.nom)}">✕</button>` : ''}
            </li>`;
        }).join('')}
      </ul>
    </section>`).join('');
}

/* ---------- Liste de courses : actions ---------- */

function onCoursesChange(event) {
  const cb = event.target.closest('.item-check');
  if (!cb) return;
  const key = cb.dataset.key;
  if (cb.checked) {
    state.courses.coches[key] = true;
  } else {
    delete state.courses.coches[key];
  }
  saveState();
  renderCourses();
}

function onCoursesClick(event) {
  const btn = event.target.closest('button[data-action="delete-manual"]');
  if (!btn) return;
  const id = btn.dataset.id;
  state.courses.manuels = state.courses.manuels.filter((m) => m.id !== id);
  delete state.courses.coches['m:' + id];
  saveState();
  renderCourses();
}

function handleManualSubmit(event) {
  event.preventDefault();
  const nameInput = $('#manual-name');
  const nom = nameInput.value.trim();
  if (!nom) {
    nameInput.focus();
    return;
  }
  const qtyRaw = $('#manual-qty').value;
  const aisleValue = $('#manual-aisle-combo .combo-value').value.trim();
  state.courses.manuels.push({
    id: uid(),
    nom: nom,
    quantite: qtyRaw === '' ? 0 : Math.max(0, Number(qtyRaw) || 0),
    unite: $('#manual-unit').value.trim(),
    rayon: aisleValue ? addAisle(aisleValue) : '',
  });
  saveState();
  nameInput.value = '';
  $('#manual-qty').value = '1';
  $('#manual-aisle-combo .combo-input').value = '';
  $('#manual-aisle-combo .combo-value').value = '';
  renderCourses();
  nameInput.focus();
  showToast('Article ajouté à la liste ✅');
}

function setAllChecked(flag) {
  currentCourseEntries().forEach((entry) => {
    if (flag) {
      state.courses.coches[entry.key] = true;
    } else {
      delete state.courses.coches[entry.key];
    }
  });
  saveState();
  renderCourses();
}

function listAsText() {
  const groups = groupByAisle(currentCourseEntries());
  const lines = [`🛒 Liste de courses — ${viewRangeShort()}`];
  groups.forEach((group) => {
    lines.push('', group.aisle.toUpperCase());
    group.items.forEach((it) => {
      const box = state.courses.coches[it.key] ? '[x]' : '[ ]';
      lines.push(`  ${box} ${it.nom} — ${qtyLabel(it)}`);
    });
  });
  return lines.join('\n');
}

function fallbackCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
  area.remove();
  showToast(ok ? 'Liste copiée ✅' : 'Copie impossible sur ce navigateur');
}

function copyList() {
  if (!currentCourseEntries().length) {
    showToast('La liste est vide');
    return;
  }
  const text = listAsText();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => showToast('Liste copiée dans le presse-papiers ✅'))
      .catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

/* ---------- V4 : rayons du magasin (liste unique et partagée) ---------- */

/* Normalise une liste de rayons : trim, sans doublon (casse/accents ignorés), triée */
function normalizeAisles(raw) {
  const source = Array.isArray(raw) ? raw : DEFAULT_AISLES;
  const seen = new Set();
  const out = [];
  source.forEach((value) => {
    const name = String(value == null ? '' : value).trim();
    if (!name) return;
    const key = normalizeText(name);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(name);
  });
  return out.sort(compareAisles);
}

/*
  Liste réellement utilisée partout (combobox des rayons, gestionnaire, liste de courses) :
  union de state.aisles + rayons des ingrédients du catalogue + rayons des articles manuels.
*/
function aislesList() {
  const seen = new Map();
  const add = (value) => {
    const name = String(value == null ? '' : value).trim();
    if (!name) return;
    const key = normalizeText(name);
    if (!seen.has(key)) seen.set(key, name);
  };
  ((state && state.aisles) || []).forEach(add);
  CATEGORY_ORDER.forEach((cat) => {
    ((state && state[cat]) || []).forEach((item) => {
      (item.ingredients || []).forEach((ing) => add(ing.rayon));
    });
  });
  const manuels = state && state.courses && Array.isArray(state.courses.manuels) ? state.courses.manuels : [];
  manuels.forEach((m) => add(m.rayon));
  return Array.from(seen.values()).sort(compareAisles);
}

/* Enregistre un rayon et retourne son libellé canonique (espaces retirés, doublon évité) */
function addAisle(name) {
  const value = String(name == null ? '' : name).trim();
  if (!value) return '';
  const key = normalizeText(value);
  const existing = aislesList().find((a) => normalizeText(a) === key);
  if (existing) return existing;
  if (!Array.isArray(state.aisles)) state.aisles = [];
  state.aisles.push(value);
  state.aisles = normalizeAisles(state.aisles);
  saveState();
  return value;
}

/* Nombre d'utilisations d'un rayon (ingrédients du catalogue + articles manuels) */
function aisleUsage(name) {
  const key = normalizeText(name);
  let count = 0;
  CATEGORY_ORDER.forEach((cat) => {
    (state[cat] || []).forEach((item) => {
      (item.ingredients || []).forEach((ing) => {
        if (normalizeText(ing.rayon) === key) count += 1;
      });
    });
  });
  (state.courses.manuels || []).forEach((m) => {
    if (normalizeText(m.rayon) === key) count += 1;
  });
  return count;
}

/* Remplace un rayon par un autre partout (catalogue + articles manuels) */
function replaceAisleEverywhere(fromName, toName) {
  const key = normalizeText(fromName);
  if (!key || normalizeText(toName) === key) return 0;
  let total = 0;
  CATEGORY_ORDER.forEach((cat) => {
    (state[cat] || []).forEach((item) => {
      (item.ingredients || []).forEach((ing) => {
        if (normalizeText(ing.rayon) === key) {
          ing.rayon = toName;
          total += 1;
        }
      });
    });
  });
  (state.courses.manuels || []).forEach((m) => {
    if (normalizeText(m.rayon) === key) {
      m.rayon = toName;
      total += 1;
    }
  });
  return total;
}

/* Retire un rayon déclaré de state.aisles */
function dropAisleFromList(name) {
  const key = normalizeText(name);
  if (!Array.isArray(state.aisles)) return;
  state.aisles = state.aisles.filter((a) => normalizeText(a) !== key);
}

/*
  Suppression d'un rayon :
    - mode 'autres' : ses ingrédients et articles manuels sont reclassés dans « Autres » ;
    - mode 'vider'  : le champ rayon de ses ingrédients et articles manuels est vidé.
  Retourne le nombre d'éléments mis à jour.
*/
function deleteAisle(name, mode) {
  const target = mode === 'vider' ? '' : 'Autres';
  const moved = replaceAisleEverywhere(name, target);
  dropAisleFromList(name);
  if (mode !== 'vider' && !(state.aisles || []).some((a) => normalizeText(a) === 'autres')) {
    state.aisles = normalizeAisles((state.aisles || []).concat(['Autres']));
  }
  saveState();
  renderAll();
  return moved;
}

/* Fusion : chaque rayon de `sources` est remplacé par `targetName` */
function mergeAisles(sources, targetName) {
  const target = addAisle(targetName) || 'Autres';
  const targetKey = normalizeText(target);
  let total = 0;
  (sources || []).forEach((src) => {
    const key = normalizeText(src);
    if (!key || key === targetKey) return;
    total += replaceAisleEverywhere(src, target);
    dropAisleFromList(src);
  });
  saveState();
  renderAll();
  return total;
}

/* Gestionnaire de rayons (Options → 🏷️ Rayons du magasin) */
function renderAislesManager() {
  const box = $('#aisles-manager');
  if (!box) return;
  const list = aislesList();
  if (!list.length) {
    box.innerHTML = '<p class="hint">Aucun rayon pour le moment : ajoute un rayon depuis une fiche du catalogue ou un article de courses.</p>';
    return;
  }
  box.innerHTML = list.map((name) => {
    const uses = aisleUsage(name);
    return `
      <div class="aisle-row" data-aisle="${esc(name)}">
        <label class="aisle-check">
          <input type="checkbox" class="aisle-pick" value="${esc(name)}">
          <span>${esc(name)}</span>
        </label>
        <span class="hint">${uses} utilisation${uses > 1 ? 's' : ''}</span>
        <button class="btn small" type="button" data-action="aisle-to-autres" data-name="${esc(name)}" title="Supprimer ce rayon et reclasser ses éléments dans « Autres »">♻️ Vers Autres</button>
        <button class="btn small danger" type="button" data-action="aisle-empty" data-name="${esc(name)}" title="Supprimer ce rayon et vider le champ rayon de ses éléments">🗑 Vider</button>
      </div>`;
  }).join('');
}

function onAislesManagerClick(event) {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  const name = btn.dataset.name || '';
  if (!name) return;
  const uses = aisleUsage(name);
  const msgEl = $('#aisles-msg');
  const plural = uses > 1 ? 's' : '';

  if (btn.dataset.action === 'aisle-to-autres') {
    if (!window.confirm(`Supprimer le rayon « ${name} » et reclasser ses ${uses} élément${plural} dans « Autres » ?`)) return;
    const moved = deleteAisle(name, 'autres');
    setInlineMsg(msgEl, 'ok', `Rayon « ${name} » supprimé : ${moved} élément${moved > 1 ? 's' : ''} reclassé${moved > 1 ? 's' : ''} dans « Autres ».`);
    showToast('Rayon supprimé');
    return;
  }

  if (btn.dataset.action === 'aisle-empty') {
    if (!window.confirm(`Supprimer le rayon « ${name} » et vider le champ rayon de ses ${uses} élément${plural} ?\n\nCes éléments n'auront plus de rayon (ils apparaîtront dans « Autres » sur la liste de courses).`)) return;
    const moved = deleteAisle(name, 'vider');
    setInlineMsg(msgEl, 'ok', `Rayon « ${name} » supprimé : ${moved} élément${moved > 1 ? 's' : ''} sans rayon.`);
    showToast('Rayon supprimé');
  }
}

function onMergeAislesClick() {
  const msgEl = $('#aisles-msg');
  const picked = $$('.aisle-pick:checked').map((cb) => cb.value);
  const target = $('#aisle-merge-target .combo-value').value.trim();
  if (picked.length < 2) {
    setInlineMsg(msgEl, 'error', 'Coche au moins deux rayons à fusionner dans la liste ci-dessus.');
    return;
  }
  if (!target) {
    setInlineMsg(msgEl, 'error', 'Indique le rayon cible (choisis-le dans la liste ou tape un nouveau nom).');
    return;
  }
  const targetKey = normalizeText(target);
  const moved = picked.reduce((sum, name) => sum + (normalizeText(name) === targetKey ? 0 : aisleUsage(name)), 0);
  const label = picked.map((n) => '« ' + n + ' »').join(', ');
  if (!window.confirm(`Fusionner ${label} vers « ${target} » ?\n\n${moved} élément${moved > 1 ? 's' : ''} seront mis à jour dans le catalogue et les articles manuels.`)) return;
  const total = mergeAisles(picked, target);
  setInlineMsg(msgEl, 'ok', `Rayons fusionnés vers « ${target} » : ${total} élément${total > 1 ? 's' : ''} mis à jour.`);
  showToast('Rayons fusionnés');
}

/* ---------- Options ---------- */

function renderOptions() {
  const opt = state.options;
  const startInput = $('#opt-start');
  if (document.activeElement !== startInput) startInput.value = opt.startDate;

  const daysInput = $('#opt-days');
  if (daysInput && document.activeElement !== daysInput) daysInput.value = daysToShow();

  const midiStart = $('#opt-midi-start');
  if (document.activeElement !== midiStart) midiStart.value = opt.midi.start;
  const soirStart = $('#opt-soir-start');
  if (document.activeElement !== soirStart) soirStart.value = opt.soir.start;

  const midiDur = $('#opt-midi-duration');
  if (document.activeElement !== midiDur) midiDur.value = opt.midi.duration;
  const soirDur = $('#opt-soir-duration');
  if (document.activeElement !== soirDur) soirDur.value = opt.soir.duration;

  const nextMonday = parseDateKey(defaultStartDate());
  $('#btn-next-monday').textContent = `↺ Réinitialiser au lundi prochain (${shortDate(nextMonday)})`;

  $('#opt-preview').textContent =
    `Aperçu : Midi ${timeLabel(opt.midi.start)} → ${endTimeLabel(opt.midi.start, opt.midi.duration)} · ` +
    `Soir ${timeLabel(opt.soir.start)} → ${endTimeLabel(opt.soir.start, opt.soir.duration)}`;

  const clientInput = $('#opt-gcal-clientid');
  if (clientInput && document.activeElement !== clientInput) clientInput.value = opt.google.clientId || '';
  const calendarInput = $('#opt-gcal-calendar');
  if (calendarInput && document.activeElement !== calendarInput) calendarInput.value = opt.google.calendarId || 'primary';

  const providerSelect = $('#opt-ai-provider');
  if (providerSelect && document.activeElement !== providerSelect) providerSelect.value = aiProvider();
  const keyInput = $('#opt-ai-key');
  if (keyInput && document.activeElement !== keyInput) keyInput.value = opt.ai.openRouterKey || '';
  const modelInput = $('#opt-ai-model');
  if (modelInput && document.activeElement !== modelInput) modelInput.value = opt.ai.openRouterModel || DEFAULT_AI_MODEL;
  const geminiKeyInput = $('#opt-ai-gemini-key');
  if (geminiKeyInput && document.activeElement !== geminiKeyInput) geminiKeyInput.value = opt.ai.geminiKey || '';
  const geminiModelInput = $('#opt-ai-gemini-model');
  if (geminiModelInput && document.activeElement !== geminiModelInput) geminiModelInput.value = opt.ai.geminiModel || DEFAULT_GEMINI_MODEL;
  renderAiProviderBlocks();

  renderGoogleStatus();
}

function applyOptionChange(input) {
  const id = input.id;
  const opt = state.options;

  if (id === 'opt-gcal-clientid') {
    opt.google.clientId = input.value.trim();
    saveState();
    input.value = opt.google.clientId;
    renderGoogleStatus();
    return;
  }
  if (id === 'opt-gcal-calendar') {
    const raw = input.value.trim();
    const calMsg = $('#opt-gcal-calendar-msg');
    if (!raw) {
      opt.google.calendarId = 'primary';
      saveState();
      input.value = opt.google.calendarId;
      setInlineMsg(calMsg, 'ok', 'Calendrier cible : agenda principal (« primary »).');
      renderGoogleStatus();
      showToast('Calendrier cible : agenda principal');
      return;
    }
    if (!googleCalendarIdLooksValid(raw)) {
      /* Refusé : un nom de calendrier ne peut pas être utilisé comme ID (Google répondrait 404) */
      input.value = opt.google.calendarId || 'primary';
      setInlineMsg(calMsg, 'error', `« ${raw} » ne ressemble pas à un identifiant de calendrier : laisse « primary » ou colle l\u2019ID copié dans Google Calendar (du type xxxx@group.calendar.google.com). Le nom affiché du calendrier ne fonctionne pas.`);
      renderGoogleStatus();
      return;
    }
    opt.google.calendarId = raw.toLowerCase() === 'primary' ? 'primary' : raw;
    saveState();
    input.value = opt.google.calendarId;
    setInlineMsg(calMsg, 'ok', opt.google.calendarId === 'primary'
      ? 'Calendrier cible : agenda principal (« primary »).'
      : `Calendrier cible : ${opt.google.calendarId}.`);
    renderGoogleStatus();
    showToast(opt.google.calendarId === 'primary' ? 'Calendrier cible : agenda principal' : 'Calendrier cible enregistré');
    return;
  }
  if (id === 'opt-ai-provider') {
    opt.ai.provider = input.value === 'gemini' ? 'gemini' : 'openrouter';
    saveState();
    renderAiProviderBlocks();
    setInlineMsg($('#ai-msg'), 'info', `Fournisseur actif : ${aiProviderLabel()}${aiKey() ? '.' : ' — pense à renseigner sa clé API ci-dessous.'}`);
    return;
  }
  if (id === 'opt-ai-key') {
    opt.ai.openRouterKey = input.value.trim();
    saveState();
    setInlineMsg($('#ai-msg'), opt.ai.openRouterKey ? 'ok' : 'info', opt.ai.openRouterKey
      ? 'Clé API OpenRouter enregistrée dans ce navigateur.'
      : 'Clé API OpenRouter effacée.');
    return;
  }
  if (id === 'opt-ai-model') {
    opt.ai.openRouterModel = input.value.trim() || DEFAULT_AI_MODEL;
    saveState();
    input.value = opt.ai.openRouterModel;
    return;
  }
  if (id === 'opt-ai-gemini-key') {
    opt.ai.geminiKey = input.value.trim();
    saveState();
    setInlineMsg($('#ai-msg'), opt.ai.geminiKey ? 'ok' : 'info', opt.ai.geminiKey
      ? 'Clé API Gemini enregistrée dans ce navigateur.'
      : 'Clé API Gemini effacée.');
    return;
  }
  if (id === 'opt-ai-gemini-model') {
    opt.ai.geminiModel = input.value.trim() || DEFAULT_GEMINI_MODEL;
    saveState();
    input.value = opt.ai.geminiModel;
    return;
  }

  if (id === 'opt-days') {
    const raw = String(input.value).trim();
    const n = Math.round(Number(raw));
    if (!raw || !Number.isFinite(n)) {
      input.value = daysToShow();
      setInlineMsg($('#opt-days-msg'), 'error', `Indique un nombre de jours entre ${MIN_DAYS_TO_SHOW} et ${MAX_DAYS_TO_SHOW}.`);
      return;
    }
    const clamped = clampDays(n);
    opt.daysToShow = clamped;
    saveState();
    input.value = clamped;
    setInlineMsg($('#opt-days-msg'), n !== clamped ? 'info' : 'ok', n !== clamped
      ? `Nombre ramené à ${clamped} (limites : ${MIN_DAYS_TO_SHOW} à ${MAX_DAYS_TO_SHOW}).`
      : `Période affichée : ${clamped} jour${clamped > 1 ? 's' : ''} à partir du ${shortDate(parseDateKey(state.options.startDate))}.`);
    renderPlanning();
    renderCourses();
    showToast(`Période affichée : ${clamped} jour${clamped > 1 ? 's' : ''}`);
    return;
  }

  if (id === 'opt-start') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.value)) return;
    opt.startDate = input.value;
    viewStart = parseDateKey(input.value);
    saveState();
    renderPlanning();
    renderOptions();
    showToast(`Date de début : ${shortDate(parseDateKey(opt.startDate))}`);
    return;
  }

  if (id === 'opt-midi-start' || id === 'opt-soir-start') {
    if (!parseTime(input.value)) return;
    opt[id === 'opt-midi-start' ? 'midi' : 'soir'].start = input.value;
  } else if (id === 'opt-midi-duration' || id === 'opt-soir-duration') {
    const slot = id === 'opt-midi-duration' ? 'midi' : 'soir';
    opt[slot].duration = clampDuration(input.value, opt[slot].duration);
    input.value = opt[slot].duration;
  } else {
    return;
  }

  saveState();
  renderOptions();
  renderPlanning();
}

function resetStartToNextMonday() {
  state.options.startDate = defaultStartDate();
  viewStart = parseDateKey(state.options.startDate);
  saveState();
  renderOptions();
  renderPlanning();
  renderCourses();
  showToast(`Date de début : ${shortDate(viewStart)} (lundi prochain)`);
}

/* ---------- Export Google Calendar (.ics) ---------- */

function escapeICS(text) {
  return String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function byteLength(str) {
  let bytes = 0;
  for (const ch of String(str)) {
    const code = ch.codePointAt(0);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code < 0x10000) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

/* Les lignes iCalendar ne doivent pas dépasser 75 octets : on les replie avec un espace. */
function foldLine(line) {
  const parts = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of String(line)) {
    const size = byteLength(ch);
    const limit = parts.length === 0 ? 75 : 74;
    if (current && currentBytes + size > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
    }
    current += ch;
    currentBytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function foldICS(content) {
  return content.split('\r\n').map(foldLine).join('\r\n');
}

function icsDateTime(date) {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}T${pad2(date.getHours())}${pad2(date.getMinutes())}00`;
}

function icsStamp() {
  const d = new Date();
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}

/* Description d'un repas (commune à l'export .ics et à l'envoi Google Calendar) */
function buildMealDescription(items, persons) {
  const lines = [`Repas pour ${persons} personne${persons > 1 ? 's' : ''}`];
  items.forEach((item) => {
    if (!item.ingredients.length) return;
    const ratio = persons / clampPersons(item.personnes);
    lines.push('', `${item.nom} :`);
    item.ingredients.forEach((ing) => {
      const qty = roundQty((Number(ing.quantite) || 0) * ratio);
      const unit = pluralUnit(ing.unite, qty);
      lines.push(`- ${ing.nom} : ${fmtQty(qty)}${unit ? ' ' + unit : ''}`);
    });
  });
  return lines.join('\n');
}

/*
  Source unique des repas à envoyer (export .ics ET envoi Google Calendar) :
    - les 7 jours affichés
    - heure de début + durée des Options
    - titre = « Plat + Féculent + Légume » (les catégories vides sont ignorées)
*/
function buildMealEvents() {
  const events = [];

  viewDates().forEach((day) => {
    const dateStr = dateKey(day);

    SLOTS.forEach((slot) => {
      const meal = getMeal(dateStr, slot.id);
      if (!meal) return;

      const items = CATEGORY_ORDER
        .map((cat) => findItem(cat, meal[CATEGORIES[cat].mealField]))
        .filter(Boolean);
      if (!items.length) return;

      const persons = clampPersons(meal.personnes);
      const opt = state.options[slot.id];
      const t = parseTime(opt.start) || { h: 12, m: 30 };
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), t.h, t.m, 0);
      const end = new Date(start.getTime() + clampDuration(opt.duration, 60) * 60000);

      events.push({
        key: mealKey(dateStr, slot.id),
        dateStr: dateStr,
        slotId: slot.id,
        title: items.map((item) => item.nom).join(' + '),
        description: buildMealDescription(items, persons),
        start: start,
        end: end,
      });
    });
  });

  return events;
}

function buildICSFile() {
  const stamp = icsStamp();
  const events = buildMealEvents().map((ev) => [
    'BEGIN:VEVENT',
    `UID:${ev.dateStr}_${ev.slotId}@gestion-des-menus`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${icsDateTime(ev.start)}`,
    `DTEND:${icsDateTime(ev.end)}`,
    `SUMMARY:${escapeICS(ev.title)}`,
    `DESCRIPTION:${escapeICS(ev.description)}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ].join('\r\n'));

  if (!events.length) return '';

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Gestion des menus//V2 FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Repas de la semaine',
  ].concat(events, ['END:VCALENDAR']);

  return foldICS(lines.join('\r\n')) + '\r\n';
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportICS() {
  const content = buildICSFile();
  if (!content) {
    showToast(`Aucun repas à exporter sur ces ${daysToShow()} jour${daysToShow() > 1 ? 's' : ''}`);
    return;
  }
  downloadFile(`repas-${dateKey(viewStart)}.ics`, content, 'text/calendar;charset=utf-8');
  showToast('Fichier .ics téléchargé ✅');
}

/* ---------- Réinitialisation ---------- */

function resetAll() {
  const ok = window.confirm(
    'Réinitialiser toutes les données (catalogue, repas enregistrés, liste de courses, dates et horaires) et revenir aux exemples ?\n\n' +
    'Tes menus types, tes rayons personnalisés et tes clés (Google, OpenRouter, Gemini) sont conservés. La sauvegarde de secours de la V1 (gestionMenus.v1) n\u2019est pas supprimée.'
  );
  if (!ok) return;
  const keepGoogle = Object.assign({}, state.options.google);
  const keepAi = Object.assign({}, state.options.ai);
  const keepAisles = (state.aisles || []).slice();
  state = normalizeState(seedState());
  state.options.google = keepGoogle;
  state.options.ai = keepAi;
  if (keepAisles.length) state.aisles = normalizeAisles(keepAisles);
  viewStart = parseDateKey(state.options.startDate);
  activeCategory = 'plats';
  personDrafts = {};
  saveState();
  renderAll();
  showToast('Données réinitialisées');
}

/* ---------- Événements ---------- */

function bindEvents() {
  /* Onglets */
  $$('.tab').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));

  /* Catalogue */
  $$('#catalogue-switch .seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderCatalogue();
    });
  });
  $('#btn-add-item').addEventListener('click', () => openItemModal(null));
  $('#catalogue-list').addEventListener('click', onCatalogueClick);

  /* Modale */
  $('#item-form').addEventListener('submit', handleItemSubmit);
  $('#btn-add-ing').addEventListener('click', () => {
    const row = addIngredientRow({});
    const input = row.querySelector('.ing-name');
    if (input) input.focus();
  });
  $('#ing-rows').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove-row]');
    if (!btn) return;
    const row = btn.closest('.ing-row');
    if (row) row.remove();
  });
  $('#modal-close').addEventListener('click', closeModal);
  $('#btn-cancel').addEventListener('click', closeModal);
  $$('[data-close-modal]').forEach((el) => el.addEventListener('click', closeModal));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('#modal').hidden) closeModal();
    else if (!$('#mt-modal').hidden) closeSaveMenuTypeModal();
    else if (!$('#mt-import-modal').hidden) closeImportMenuTypeModal();
  });

  /* Planning */
  $('#btn-prev-week').addEventListener('click', () => {
    viewStart = addDays(viewStart, -daysToShow());
    renderPlanning();
    renderCourses();
  });
  $('#btn-next-week').addEventListener('click', () => {
    viewStart = addDays(viewStart, daysToShow());
    renderPlanning();
    renderCourses();
  });
  $('#btn-start-date').addEventListener('click', () => {
    viewStart = parseDateKey(state.options.startDate);
    renderPlanning();
    renderCourses();
  });
  $('#planning-list').addEventListener('change', onPlanningChange);
  $('#planning-list').addEventListener('click', onPlanningClick);
  $('#btn-ics').addEventListener('click', exportICS);

  /* Liste de courses */
  $('#courses-list').addEventListener('change', onCoursesChange);
  $('#courses-list').addEventListener('click', onCoursesClick);
  $('#manual-form').addEventListener('submit', handleManualSubmit);
  $('#btn-check-all').addEventListener('click', () => setAllChecked(true));
  $('#btn-uncheck-all').addEventListener('click', () => setAllChecked(false));
  $('#btn-copy').addEventListener('click', copyList);
  $('#btn-print').addEventListener('click', () => window.print());
  window.addEventListener('beforeprint', () => showTab('courses'));

  /* Historique */
  $('#history-list').addEventListener('click', onHistoryClick);

  /* Options */
  [
    'opt-start', 'opt-days', 'opt-midi-start', 'opt-midi-duration', 'opt-soir-start', 'opt-soir-duration',
    'opt-gcal-clientid', 'opt-gcal-calendar', 'opt-ai-provider', 'opt-ai-key', 'opt-ai-model',
    'opt-ai-gemini-key', 'opt-ai-gemini-model',
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', () => applyOptionChange(el));
  });
  $('#btn-next-monday').addEventListener('click', resetStartToNextMonday);

  /* Rayons du magasin */
  $('#aisles-manager').addEventListener('click', onAislesManagerClick);
  $('#btn-merge-aisles').addEventListener('click', onMergeAislesClick);

  /* Google Calendar (connexion directe) */
  $('#btn-gcal-connect').addEventListener('click', connectGoogle);
  $('#btn-gcal-disconnect').addEventListener('click', disconnectGoogle);
  $('#btn-gcal-send').addEventListener('click', syncToGoogleCalendar);

  /* Sauvegarde / partage des données (export / import JSON) */
  $('#btn-export-data').addEventListener('click', exportData);
  $('#btn-import-data').addEventListener('click', () => {
    const input = $('#import-file');
    if (!input) return;
    input.value = '';
    input.click();
  });
  $('#import-file').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    handleImportFile(file);
  });

  /* Menus types (modèles de semaine) */
  $('#btn-new-menu-type').addEventListener('click', () => openMenuTypeEditor(null));
  $('#menutypes-cards').addEventListener('click', onMenuTypesClick);
  $('#btn-mt-editor-cancel').addEventListener('click', closeMenuTypeEditor);
  $('#btn-mt-editor-save').addEventListener('click', onEditorSaveMenuType);
  $('#btn-mt-add-day').addEventListener('click', onEditorAddDay);
  $('#btn-mt-remove-day').addEventListener('click', onEditorRemoveDay);
  $('#mt-editor-days').addEventListener('change', updateTemplateSummaries);
  $('#mt-editor-days').addEventListener('click', onEditorStepperClick);
  $('#btn-save-week-template').addEventListener('click', () => openSaveMenuTypeModal(menuTypeFromWeek(), {}));
  $('#mt-save-create').addEventListener('click', () => saveMenuTypeFromModal('create'));
  $('#mt-save-overwrite').addEventListener('click', () => saveMenuTypeFromModal('overwrite'));
  $('#mt-save-cancel').addEventListener('click', closeSaveMenuTypeModal);
  $('#mt-modal-close').addEventListener('click', closeSaveMenuTypeModal);
  $$('[data-close-mt-modal]').forEach((el) => el.addEventListener('click', closeSaveMenuTypeModal));
  $('#mt-import-ok').addEventListener('click', confirmImportMenuType);
  $('#mt-import-cancel').addEventListener('click', closeImportMenuTypeModal);
  $('#mt-import-close').addEventListener('click', closeImportMenuTypeModal);
  $$('[data-close-mt-import]').forEach((el) => el.addEventListener('click', closeImportMenuTypeModal));

  /* Assistant IA : proposition d'ingrédients pour un élément */
  $('#btn-suggest-ing').addEventListener('click', suggestIngredientsForModal);

  /* Pied de page */
  $('#btn-reset').addEventListener('click', resetAll);

  /* Combobox « recherchables » (planning, menus types, rayons) */
  bindComboEvents();
}

/* ---------- Démarrage ---------- */

function init() {
  fillDatalist('units-list', UNITS);
  fillDatalist('gemini-models', GEMINI_MODEL_SUGGESTIONS);
  state = loadState();
  googleToken = loadGoogleToken();
  menuTypes = loadMenuTypes();

  viewStart = parseDateKey(state.options.startDate);
  if (isNaN(viewStart.getTime())) viewStart = parseDateKey(defaultStartDate());

  bindEvents();
  saveState();
  renderAll();
  showTab('catalogue');

  if (migrationHappened) {
    showToast('Données de la V1 migrées ✅ — tes anciens accompagnements sont répartis entre « Féculents » et « Légumes » (modifiables pour les reclasser).');
  }
}

document.addEventListener('DOMContentLoaded', init);

/* =========================================================
   V3 — Google Calendar (connexion directe) et OpenRouter
   ========================================================= */

/* ---------- Messages en ligne ---------- */

function setInlineMsg(el, kind, text) {
  if (!el) return;
  el.hidden = false;
  el.className = 'inline-msg' + (kind ? ' ' + kind : '');
  el.textContent = text;
}

function hideInlineMsg(el) {
  if (!el) return;
  el.hidden = true;
  el.textContent = '';
  el.className = 'inline-msg';
}

function dateTimeLabel(date) {
  return `${pad2(date.getHours())}h${pad2(date.getMinutes())}`;
}

/* RFC 3339 sans décalage : l'heure locale est envoyée avec son fuseau IANA */
function rfc3339Local(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
  } catch (err) {
    return 'Europe/Paris';
  }
}

/* ---------- Google : jeton d'accès (sessionStorage, jamais localStorage) ---------- */

function loadGoogleToken() {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw);
    if (!t || !t.accessToken) return null;
    if (Number(t.expiresAt) < Date.now() + 30000) return null;
    return { accessToken: String(t.accessToken), expiresAt: Number(t.expiresAt) };
  } catch (err) {
    return null;
  }
}

function saveGoogleToken(token) {
  googleToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch (err) {
    /* sessionStorage indisponible : le jeton reste en mémoire */
  }
}

function googleConnected() {
  return !!(googleToken && googleToken.accessToken && googleToken.expiresAt > Date.now() + 30000);
}

function googleProtocolOk() {
  return location.protocol === 'http:' || location.protocol === 'https:';
}

function googleConfigured() {
  return !!(state && state.options && state.options.google && state.options.google.clientId);
}

/* Calendrier cible : « primary » (défaut) ou ID d'un calendrier partagé (ex. xxxx@group.calendar.google.com) */
function googleCalendarId() {
  const value = state && state.options && state.options.google ? state.options.google.calendarId : '';
  return String(value || '').trim() || 'primary';
}

/*
  V4.1 — Un identifiant de calendrier Google est soit « primary », soit un ID
  du type xxxx@group.calendar.google.com (ou l'adresse du compte propriétaire).
  Le NOM affiché du calendrier (« Repas famille ») n'est pas un ID : Google
  répond alors 404 et l'envoi échoue.
*/
function googleCalendarIdLooksValid(value) {
  const v = String(value == null ? '' : value).trim();
  if (!v) return false;
  if (v.toLowerCase() === 'primary') return true;
  return /^[^\s/@]+@[^\s/@]+$/.test(v);
}

function googleCalendarPath() {
  return '/calendars/' + encodeURIComponent(googleCalendarId()) + '/events';
}

/* ---------- Google : affichage du statut ---------- */

function renderGoogleStatus() {
  const statusEl = $('#gcal-status');
  const textEl = $('#gcal-status-text');
  const connectBtn = $('#btn-gcal-connect');
  const disconnectBtn = $('#btn-gcal-disconnect');
  const msgEl = $('#gcal-msg');
  const sendBtn = $('#btn-gcal-send');
  const infoEl = $('#gcal-send-info');
  if (!statusEl || !textEl || !connectBtn || !disconnectBtn || !msgEl || !sendBtn || !infoEl) return;

  const connected = googleConnected();
  const protocolOk = googleProtocolOk();
  const configured = googleConfigured();

  statusEl.classList.toggle('connected', connected);
  textEl.textContent = connected
    ? `Connecté (session jusqu\u2019à ${dateTimeLabel(new Date(googleToken.expiresAt))})`
    : 'Déconnecté';

  connectBtn.hidden = connected;
  disconnectBtn.hidden = !connected;
  connectBtn.disabled = !protocolOk || !configured;

  if (!protocolOk) {
    setInlineMsg(msgEl, 'info', 'Connexion Google indisponible : la page est ouverte en « file:// ». Google exige une page servie en http://localhost ou https:// (voir GUIDE_GOOGLE_CALENDAR.md). L\u2019export .ics reste disponible.');
  } else if (!configured) {
    setInlineMsg(msgEl, 'info', 'Colle ton Google Client ID ci-dessus (guide : GUIDE_GOOGLE_CALENDAR.md), puis clique sur « Se connecter ».');
  } else if (!googleCalendarIdLooksValid(state.options.google.calendarId)) {
    setInlineMsg(msgEl, 'error', `Calendrier cible invalide (« ${state.options.google.calendarId} ») : Google répondrait 404. Mets « primary » ou l\u2019ID du calendrier dans Options → Calendrier cible.`);
  } else if (!connected) {
    setInlineMsg(msgEl, 'info', 'Client ID enregistré. Clique sur « Se connecter à Google Calendar » pour autoriser l\u2019accès à ton agenda.');
  } else {
    const sync = state.googleSync && state.googleSync.lastSyncAt
      ? ` Dernière synchronisation : ${stampLabel(state.googleSync.lastSyncAt)} (${state.googleSync.lastRange}).`
      : '';
    setInlineMsg(msgEl, 'ok', 'Connecté à Google Calendar.' + sync);
  }

  const count = buildMealEvents().length;
  const calendarOk = googleCalendarIdLooksValid(state.options.google.calendarId);
  sendBtn.disabled = !connected || !protocolOk || count === 0 || !calendarOk;
  if (!protocolOk) {
    infoEl.textContent = 'Connexion Google impossible en file:// : utilise l\u2019export .ics ci-dessous.';
  } else if (!calendarOk) {
    infoEl.textContent = 'Calendrier cible invalide : corrige-le dans Options → Calendrier cible (« primary » ou l\u2019ID du type xxxx@group.calendar.google.com).';
  } else if (!connected) {
    infoEl.textContent = 'Connecte-toi à Google Calendar dans l\u2019onglet Options pour activer l\u2019envoi direct.';
  } else if (!count) {
    infoEl.textContent = `Aucun repas à envoyer sur ces ${daysToShow()} jour${daysToShow() > 1 ? 's' : ''}.`;
  } else {
    const cal = googleCalendarId();
    const calLabel = cal === 'primary' ? '' : ` · calendrier : ${cal}`;
    infoEl.textContent = `${count} repas à envoyer (${viewRangeShort()})${calLabel} : un seul événement par créneau, les anciens événements de l\u2019appli sont mis à jour ou supprimés.`;
  }
}

/* ---------- Google : messages d'erreur ---------- */

function googleAuthError(code) {
  const c = String(code || '').toLowerCase();
  if (c.indexOf('popup') !== -1 || c.indexOf('closed') !== -1) {
    return 'Autorisation annulée (fenêtre fermée). Réessaie quand tu veux.';
  }
  if (c.indexOf('access_denied') !== -1 || c.indexOf('denied') !== -1) {
    return 'Autorisation refusée : ajoute ton compte comme « utilisateur de test » de l\u2019appli OAuth (voir le guide), puis réessaie.';
  }
  if (c.indexOf('origin') !== -1) {
    return 'Origine non autorisée : ajoute l\u2019adresse de cette page (ex. http://localhost:8000) dans « Origines JavaScript autorisées » de ton Client ID.';
  }
  if (c.indexOf('idpiframe') !== -1 || c.indexOf('cookie') !== -1) {
    return 'Google a refusé l\u2019initialisation (cookies tiers bloqués ?). Autorise les cookies pour accounts.google.com puis réessaie.';
  }
  if (c.indexOf('invalid_client') !== -1) {
    return 'Client ID invalide : vérifie qu\u2019il se termine par « .apps.googleusercontent.com ».';
  }
  return `Erreur d\u2019autorisation Google (${code || 'inconnue'}).`;
}

/* ---------- Google : connexion / déconnexion ---------- */

function connectGoogle() {
  const msgEl = $('#gcal-msg');
  const btn = $('#btn-gcal-connect');
  const clientId = (state.options.google.clientId || '').trim();

  if (!googleProtocolOk()) {
    setInlineMsg(msgEl, 'error', 'La connexion Google exige une page servie en http://localhost ou https:// (pas file://). Utilise l\u2019export .ics, ou ouvre l\u2019appli via http://localhost:8000 (voir le guide).');
    return;
  }
  if (!clientId) {
    setInlineMsg(msgEl, 'error', 'Renseigne d\u2019abord ton Google Client ID ci-dessus (voir GUIDE_GOOGLE_CALENDAR.md).');
    const input = $('#opt-gcal-clientid');
    if (input) input.focus();
    return;
  }
  if (!window.google || !google.accounts || !google.accounts.oauth2) {
    setInlineMsg(msgEl, 'error', 'Impossible de charger Google Identity Services (vérifie ta connexion Internet puis recharge la page).');
    return;
  }

  hideInlineMsg(msgEl);
  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Connexion…';

  const finish = () => {
    btn.disabled = false;
    btn.textContent = originalLabel;
  };

  try {
    const tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GCAL_SCOPE,
      callback: (resp) => {
        finish();
        if (resp && resp.error) {
          setInlineMsg(msgEl, 'error', googleAuthError(resp.error));
          return;
        }
        if (!resp || !resp.access_token) {
          setInlineMsg(msgEl, 'error', 'Réponse inattendue de Google. Réessaie.');
          return;
        }
        const expiresIn = Number(resp.expires_in) || 3600;
        saveGoogleToken({ accessToken: resp.access_token, expiresAt: Date.now() + expiresIn * 1000 });
        renderGoogleStatus();
        showToast('Connecté à Google Calendar ✅');
      },
      error_callback: (err) => {
        finish();
        setInlineMsg(msgEl, 'error', googleAuthError(err && (err.type || err.message)));
      },
    });
    tokenClient.requestAccessToken({ prompt: 'consent' });
  } catch (err) {
    finish();
    setInlineMsg(msgEl, 'error', 'Connexion impossible : ' + (err && err.message ? err.message : 'erreur inconnue') + '. Vérifie ton Client ID et l\u2019origine autorisée.');
  }
}

function disconnectGoogle() {
  const token = googleToken && googleToken.accessToken;
  if (token && window.google && google.accounts && google.accounts.oauth2 && google.accounts.oauth2.revoke) {
    try { google.accounts.oauth2.revoke(token, () => {}); } catch (err) { /* on ignore */ }
  }
  saveGoogleToken(null);
  renderGoogleStatus();
  hideInlineMsg($('#gcal-send-msg'));
  showToast('Déconnecté de Google Calendar');
}

/* ---------- Google : appels API ---------- */

async function googleApiFetch(path, options) {
  const opts = options || {};
  const headers = {};
  if (opts.body) headers['Content-Type'] = 'application/json';
  if (googleToken && googleToken.accessToken) headers['Authorization'] = 'Bearer ' + googleToken.accessToken;
  const res = await fetch(GCAL_API + path, {
    method: opts.method || 'GET',
    headers: headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return { ok: true, status: 204, data: null };
  let data = null;
  try { data = await res.json(); } catch (err) { data = null; }
  return { ok: res.ok, status: res.status, data: data };
}

function googleApiError(res, action, opts) {
  const options = opts || {};
  const status = res ? res.status : 0;
  const apiMsg = res && res.data && res.data.error && res.data.error.message ? String(res.data.error.message) : '';
  let msg;
  if (status === 401) {
    msg = 'Session Google expirée : reconnecte-toi dans l\u2019onglet Options.';
  } else if (status === 403) {
    msg = `Google refuse l\u2019accès (${action}) : vérifie que l\u2019API Google Calendar est activée dans ta console et que le quota n\u2019est pas atteint.` + (apiMsg ? ' Détail : ' + apiMsg : '');
  } else if ((status === 404 || status === 410) && options.calendarLevel) {
    /* 404 « niveau calendrier » : l'ID du calendrier cible est faux ou non partagé */
    msg = `Calendrier introuvable : « ${googleCalendarId()} » n\u2019existe pas ou n\u2019est pas partagé avec ton compte (Google a répondu ${status}).`
      + ' Laisse « primary » ou colle l\u2019ID copié dans Google Calendar → ⚙️ Paramètres du calendrier → « Intégrer le calendrier » (du type xxxx@group.calendar.google.com) : le nom affiché du calendrier ne fonctionne pas.'
      + (apiMsg ? ' Détail : ' + apiMsg : '');
  } else if (status === 404 || status === 410) {
    msg = 'Événement introuvable dans l\u2019agenda (déjà supprimé ?).';
  } else if (status === 429) {
    msg = 'Trop de requêtes vers Google : réessaie dans quelques instants.';
  } else if (status >= 500) {
    msg = `Google Calendar est momentanément indisponible (${status}).`;
  } else {
    msg = `Erreur Google Calendar (${status || 'réseau'})` + (apiMsg ? ' : ' + apiMsg : '.');
  }
  const err = new Error(msg);
  err.status = status;
  return err;
}

/* Événements créés par l'appli sur une période (marqueur app=gestion-menus) */
async function googleListAppEvents(timeMin, timeMax) {
  const base = new URLSearchParams({
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    privateExtendedProperty: 'app=' + GCAL_APP_TAG,
    maxResults: '2500',
    singleEvents: 'true',
  });
  const events = [];
  let pageToken = '';
  let guard = 0;
  do {
    const qs = base.toString() + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    const res = await googleApiFetch(googleCalendarPath() + '?' + qs, { method: 'GET' });
    /* Un 404 ici signifie « calendrier cible introuvable », pas « événement introuvable » */
    if (!res.ok) throw googleApiError(res, 'lecture de l\u2019agenda', { calendarLevel: true });
    const data = res.data || {};
    (data.items || []).forEach((ev) => events.push(ev));
    pageToken = data.nextPageToken || '';
    guard += 1;
  } while (pageToken && guard < 10);
  return events;
}

function googleEventBody(ev) {
  const tz = localTimeZone();
  return {
    summary: ev.title,
    description: ev.description,
    start: { dateTime: rfc3339Local(ev.start), timeZone: tz },
    end: { dateTime: rfc3339Local(ev.end), timeZone: tz },
    extendedProperties: { private: { app: GCAL_APP_TAG, slot: ev.key } },
  };
}

function describeGoogleEvent(ev) {
  const start = ev && ev.start && ev.start.dateTime
    ? String(ev.start.dateTime).slice(0, 16).replace('T', ' ')
    : 'date inconnue';
  const title = ev && ev.summary ? ev.summary : '(sans titre)';
  return `${start} — ${title}`;
}

/* ---------- Google : synchronisation des 7 jours affichés ---------- */

/*
  Garantit un seul événement de l'appli par créneau « date_créneau » :
    1. inventaire des événements de l'appli sur les 7 jours affichés (marqueur app=gestion-menus)
    2. PATCH de l'événement existant / POST s'il n'y en a pas
    3. suppression des doublons et des événements qui ne correspondent plus à un repas
  Les événements sans marqueur (créés par l'utilisateur) ne sont jamais touchés.
*/
async function syncToGoogleCalendar() {
  const sendBtn = $('#btn-gcal-send');
  const msgEl = $('#gcal-send-msg');

  if (!googleProtocolOk()) {
    setInlineMsg(msgEl, 'error', 'La connexion Google exige une page servie en http://localhost ou https:// (pas file://). Utilise l\u2019export .ics.');
    return;
  }
  if (!googleConnected()) {
    setInlineMsg(msgEl, 'error', 'Tu n\u2019es pas connecté à Google Calendar : connecte-toi dans l\u2019onglet Options.');
    return;
  }

  const events = buildMealEvents();
  if (!events.length) {
    setInlineMsg(msgEl, 'error', `Aucun repas à envoyer sur ces ${daysToShow()} jour${daysToShow() > 1 ? 's' : ''}.`);
    return;
  }

  const originalLabel = sendBtn.textContent;
  sendBtn.disabled = true;
  sendBtn.textContent = '⏳ Synchronisation…';
  setInlineMsg(msgEl, 'info', 'Inventaire de ton agenda Google…');

  let created = 0;
  let updated = 0;
  let deleted = 0;
  const failures = [];

  try {
    const existing = await googleListAppEvents(viewStart, addDays(viewStart, daysToShow()));

    const bySlot = new Map();
    existing.forEach((ev) => {
      const slot = ev && ev.extendedProperties && ev.extendedProperties.private
        ? ev.extendedProperties.private.slot
        : '';
      if (!slot) return;
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot).push(ev);
    });

    /* 1) Création / mise à jour */
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      setInlineMsg(msgEl, 'info', `Envoi ${i + 1}/${events.length} — ${shortDate(ev.start)} ${ev.slotId} : ${ev.title}`);
      const list = bySlot.get(ev.key) || [];
      const target = list[0];
      try {
        if (target && target.id) {
          const res = await googleApiFetch(googleCalendarPath() + '/' + encodeURIComponent(target.id), { method: 'PATCH', body: googleEventBody(ev) });
          if (res.ok) { updated += 1; continue; }
          if (res.status !== 404 && res.status !== 410) throw googleApiError(res, 'mise à jour');
        }
        const res2 = await googleApiFetch(googleCalendarPath(), { method: 'POST', body: googleEventBody(ev) });
        if (!res2.ok) throw googleApiError(res2, 'création', { calendarLevel: true });
        created += 1;
      } catch (err) {
        if (err && err.status === 401) throw err;
        failures.push(`${shortDate(ev.start)} ${ev.slotId} : ${(err && err.message) || 'erreur'}`);
      }
    }

    /* 2) Nettoyage : doublons + événements de l'appli devenus sans repas */
    const plannedKeys = {};
    events.forEach((ev) => { plannedKeys[ev.key] = true; });
    const duplicates = [];
    const obsolete = [];
    bySlot.forEach((list, slot) => {
      if (!plannedKeys[slot]) {
        list.forEach((ev) => obsolete.push(ev));
      } else {
        list.slice(1).forEach((ev) => duplicates.push(ev));
      }
    });

    let toDelete = duplicates.slice();
    if (obsolete.length) {
      const lines = obsolete.slice(0, 8).map((ev) => '• ' + describeGoogleEvent(ev)).join('\n');
      const more = obsolete.length > 8 ? `\n… et ${obsolete.length - 8} autre(s)` : '';
      const ok = window.confirm(
        `${obsolete.length} événement(s) créé(s) par l\u2019appli sur ces ${daysToShow()} jours ne correspondent plus à un repas planifié et vont être supprimés :\n\n${lines}${more}\n\nContinuer ?`
      );
      if (ok) toDelete = toDelete.concat(obsolete);
    }

    if (toDelete.length) {
      setInlineMsg(msgEl, 'info', `Nettoyage : ${toDelete.length} ancien(s) événement(s)…`);
      for (let i = 0; i < toDelete.length; i += 1) {
        const ev = toDelete[i];
        try {
          const res = await googleApiFetch(googleCalendarPath() + '/' + encodeURIComponent(ev.id), { method: 'DELETE' });
          if (res.ok || res.status === 404 || res.status === 410) deleted += 1;
          else failures.push(`suppression ${describeGoogleEvent(ev)} : ${googleApiError(res, 'suppression').message}`);
        } catch (err) {
          if (err && err.status === 401) throw err;
          failures.push(`suppression ${describeGoogleEvent(ev)} : ${(err && err.message) || 'erreur'}`);
        }
      }
    }

    /* 3) Bilan */
    state.googleSync = { lastSyncAt: Date.now(), lastRange: viewRangeShort() };
    saveState();

    const parts = [];
    if (created) parts.push(`${created} créé${created > 1 ? 's' : ''}`);
    if (updated) parts.push(`${updated} mis à jour`);
    if (deleted) parts.push(`${deleted} ancien${deleted > 1 ? 's' : ''} événement${deleted > 1 ? 's' : ''} supprimé${deleted > 1 ? 's' : ''}`);
    const summary = `✅ ${events.length} repas synchronisé${events.length > 1 ? 's' : ''}${parts.length ? ' (' + parts.join(', ') + ')' : ''}.`;
    if (failures.length) {
      setInlineMsg(msgEl, 'error', `${summary} ⚠️ ${failures.length} échec${failures.length > 1 ? 's' : ''} : ${failures.slice(0, 3).join(' | ')}`);
      showToast(`${failures.length} échec(s) pendant la synchronisation`);
    } else {
      setInlineMsg(msgEl, 'ok', summary);
      showToast('Repas synchronisés avec Google Calendar ✅');
    }
  } catch (err) {
    if (err && err.status === 401) saveGoogleToken(null);
    const prefix = (created || updated || deleted)
      ? `Interrompu après ${created} créé(s), ${updated} mis à jour, ${deleted} supprimé(s). `
      : '';
    setInlineMsg(msgEl, 'error', prefix + ((err && err.message) || 'Erreur inconnue pendant la synchronisation.'));
    showToast('Synchronisation interrompue');
  } finally {
    sendBtn.textContent = originalLabel;
    renderGoogleStatus();
  }
}

/* ---------- Assistant IA : fournisseur, clés, erreurs ---------- */

function aiProvider() {
  return state && state.options && state.options.ai && state.options.ai.provider === 'gemini' ? 'gemini' : 'openrouter';
}

function aiProviderLabel(provider) {
  return (provider || aiProvider()) === 'gemini' ? 'Gemini' : 'OpenRouter';
}

function aiKey(provider) {
  const p = provider || aiProvider();
  const value = p === 'gemini' ? state.options.ai.geminiKey : state.options.ai.openRouterKey;
  return String(value || '').trim();
}

function aiModel(provider) {
  const p = provider || aiProvider();
  const value = p === 'gemini' ? state.options.ai.geminiModel : state.options.ai.openRouterModel;
  return String(value || '').trim() || (p === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_AI_MODEL);
}

function renderAiProviderBlocks() {
  const provider = aiProvider();
  const blockOpenRouter = $('#ai-block-openrouter');
  const blockGemini = $('#ai-block-gemini');
  if (blockOpenRouter) blockOpenRouter.hidden = provider !== 'openrouter';
  if (blockGemini) blockGemini.hidden = provider !== 'gemini';
}

function openRouterError(status, data) {
  const detail = data && data.error && data.error.message ? String(data.error.message) : '';
  let msg;
  if (status === 401 || status === 403) {
    msg = 'Clé API OpenRouter refusée : vérifie-la dans l\u2019onglet Options.';
  } else if (status === 402) {
    msg = 'Crédit OpenRouter insuffisant pour ce modèle.';
  } else if (status === 404) {
    msg = 'Modèle OpenRouter introuvable : vérifie le nom du modèle dans Options (ex. « openrouter/free »).' + (detail ? ' Détail : ' + detail : '');
  } else if (status === 429) {
    msg = 'Quota ou limite de débit OpenRouter atteint : réessaie dans quelques instants (ou change de fournisseur dans Options).';
  } else if (status >= 500) {
    msg = `Service OpenRouter momentanément indisponible (${status}), réessaie plus tard.`;
  } else {
    msg = `Erreur OpenRouter (${status})` + (detail ? ' : ' + detail : '.');
  }
  const err = new Error(msg);
  err.code = 'HTTP';
  err.status = status;
  err.provider = 'openrouter';
  return err;
}

function geminiError(status, data) {
  const detail = data && data.error && data.error.message ? String(data.error.message) : '';
  let msg;
  if (status === 400) {
    msg = 'Requête refusée par Gemini (400) : vérifie le nom du modèle (ex. « ' + DEFAULT_GEMINI_MODEL + ' »).' + (detail ? ' Détail : ' + detail : '');
  } else if (status === 401 || status === 403) {
    msg = 'Clé API Gemini refusée ou non autorisée : vérifie-la dans l\u2019onglet Options.';
  } else if (status === 404) {
    msg = 'Modèle Gemini introuvable : vérifie le nom du modèle dans Options (ex. « ' + DEFAULT_GEMINI_MODEL + ' »).' + (detail ? ' Détail : ' + detail : '');
  } else if (status === 429) {
    msg = 'Quota ou limite de débit Gemini atteint : réessaie dans quelques instants (ou change de fournisseur dans Options).';
  } else if (status >= 500) {
    msg = `Gemini est momentanément indisponible (${status}), réessaie plus tard.`;
  } else {
    msg = `Erreur Gemini (${status})` + (detail ? ' : ' + detail : '.');
  }
  const err = new Error(msg);
  err.code = 'HTTP';
  err.status = status;
  err.provider = 'gemini';
  return err;
}

function aiErrorMessage(err) {
  const code = err && err.code;
  const provider = (err && err.provider) || aiProvider();
  const name = aiProviderLabel(provider);
  const keyPage = provider === 'gemini' ? 'aistudio.google.com/apikey' : 'openrouter.ai/keys';
  if (code === 'NO_KEY') return `Aucune clé API ${name} : renseigne-la dans l\u2019onglet Options (clé gratuite sur ${keyPage}).`;
  if (code === 'TIMEOUT') return `Délai dépassé (${Math.round(AI_TIMEOUT_MS / 1000)} s) : ${name} n\u2019a pas répondu à temps. Réessaie, ou change de fournisseur dans Options.`;
  if (code === 'NETWORK') return `Erreur réseau ou appel bloqué par le navigateur (${name}) : vérifie ta connexion Internet.`;
  if (code === 'UNPARSABLE') return `Réponse illisible du fournisseur ${name} (JSON invalide, même après un réessai). Réessaie ou change de fournisseur dans Options.`;
  if (code === 'EMPTY') return `Réponse vide du fournisseur ${name}, réessaie.`;
  return (err && err.message) || 'Erreur inconnue.';
}

/* Requête HTTP JSON avec délai maximal : le contrôleur couvre la requête ET la lecture du corps */
async function aiFetchJson(url, options, provider) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    return { ok: res.ok, status: res.status, data: data };
  } catch (err) {
    const e = new Error('IA');
    e.provider = provider;
    if (err && err.name === 'AbortError') e.code = 'TIMEOUT';
    else e.code = 'NETWORK';
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* OpenRouter — le modèle utilisé est exactement celui des Options (aucun repli) */
async function askOpenRouter(messages) {
  const key = aiKey('openrouter');
  if (!key) {
    const e = new Error('NO_KEY');
    e.code = 'NO_KEY';
    e.provider = 'openrouter';
    throw e;
  }
  const model = aiModel('openrouter');
  const res = await aiFetchJson(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + key,
      'Content-Type': 'application/json',
      'X-Title': 'Gestion des menus',
    },
    body: JSON.stringify({ model: model, temperature: 0.3, messages: messages }),
  }, 'openrouter');
  if (!res.ok) throw openRouterError(res.status, res.data);
  const content = res.data && res.data.choices && res.data.choices[0] && res.data.choices[0].message
    ? res.data.choices[0].message.content
    : '';
  if (!content) {
    const e = new Error('EMPTY');
    e.code = 'EMPTY';
    e.provider = 'openrouter';
    throw e;
  }
  return { content: String(content), model: model, provider: 'openrouter' };
}

/* Gemini — sortie JSON imposée (responseMimeType), clé en en-tête x-goog-api-key */
async function askGemini(messages) {
  const key = aiKey('gemini');
  if (!key) {
    const e = new Error('NO_KEY');
    e.code = 'NO_KEY';
    e.provider = 'gemini';
    throw e;
  }
  const model = aiModel('gemini');

  const systemParts = [];
  const contents = [];
  (Array.isArray(messages) ? messages : []).forEach((msg) => {
    const text = String(msg && msg.content ? msg.content : '');
    if (!text) return;
    if (msg.role === 'system') { systemParts.push({ text: text }); return; }
    const last = contents[contents.length - 1];
    if (last && last.role === 'user') last.parts.push({ text: text });
    else contents.push({ role: 'user', parts: [{ text: text }] });
  });

  const body = {
    contents: contents.length ? contents : [{ role: 'user', parts: [{ text: '' }] }],
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
  };
  if (systemParts.length) body.system_instruction = { parts: systemParts };

  const url = GEMINI_API_BASE + '/' + encodeURIComponent(model) + ':generateContent';
  const res = await aiFetchJson(url, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, 'gemini');
  if (!res.ok) throw geminiError(res.status, res.data);

  const candidates = res.data && Array.isArray(res.data.candidates) ? res.data.candidates : [];
  const parts = candidates.length && candidates[0] && candidates[0].content && Array.isArray(candidates[0].content.parts)
    ? candidates[0].content.parts
    : [];
  const content = parts.map((p) => String(p && p.text ? p.text : '')).join('').trim();
  if (!content) {
    const e = new Error('EMPTY');
    e.code = 'EMPTY';
    e.provider = 'gemini';
    throw e;
  }
  return { content: content, model: model, provider: 'gemini' };
}

/* Point d'entrée unique : seul le fournisseur sélectionné dans les Options est appelé */
async function askAi(messages) {
  return aiProvider() === 'gemini' ? askGemini(messages) : askOpenRouter(messages);
}

/* Extraction tolérante du premier objet JSON (fences Markdown, texte autour…) */
function extractJsonObject(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  if (start === -1) return '';
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < s.length; i += 1) {
    const ch = s.charAt(i);
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return '';
}

/* Nettoyage léger : BOM, caractères de contrôle, virgules finales avant } ou ] */
function cleanupAiJson(text) {
  let s = String(text == null ? '' : text).replace(/^\uFEFF/, '');
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
  s = extractJsonObject(s);
  if (!s) return '';
  return s.replace(/,\s*([}\]])/g, '$1');
}

/* Parsing progressif : brut -> nettoyé -> guillemets typographiques convertis en " */
function parseAiJson(content) {
  const candidates = [];
  const raw = extractJsonObject(content);
  if (raw) candidates.push(raw);
  const cleaned = cleanupAiJson(content);
  if (cleaned && candidates.indexOf(cleaned) === -1) candidates.push(cleaned);
  const quoted = cleaned ? cleaned.replace(/[\u201C\u201D]/g, '"') : '';
  if (quoted && candidates.indexOf(quoted) === -1) candidates.push(quoted);

  for (let i = 0; i < candidates.length; i += 1) {
    try {
      return JSON.parse(candidates[i]);
    } catch (err) { /* on essaie la variante suivante */ }
  }
  const e = new Error('UNPARSABLE');
  e.code = 'UNPARSABLE';
  throw e;
}

/* Ancien nom conservé pour compatibilité */
function parseAiContent(content) {
  return parseAiJson(content);
}

const AI_RETRY_PROMPT = 'Ta réponse précédente n\u2019était pas un JSON valide. Renvoie UNIQUEMENT l\u2019objet JSON demandé, sans texte autour, sans balise Markdown et sans virgule finale.';

/*
  Appel IA + parsing, avec UN seul réessai si le JSON est mal formé.
  Délai maximal : AI_TIMEOUT_MS (12 s) par tentative (24 s dans le pire cas).
  Les erreurs HTTP, réseau ou de délai ne sont pas réessayées (message immédiat).
*/
async function requestAiJson(messages) {
  const provider = aiProvider();
  const base = Array.isArray(messages) ? messages : [];
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const payload = attempt === 0 ? base : base.concat([{ role: 'user', content: AI_RETRY_PROMPT }]);
    const result = await askAi(payload);
    try {
      const data = parseAiJson(result.content);
      return { data: data, model: result.model, provider: result.provider, retried: attempt > 0 };
    } catch (err) {
      lastError = err;
      lastError.provider = provider;
    }
  }
  throw lastError;
}

/*
  Bouton « en chargement » avec garantie de restauration :
    - restauré par l'appelant dans un finally ;
    - filet de sécurité : restauration automatique après 2 × 12 s + 5 s.
*/
function startButtonLoading(btn, label) {
  const original = btn.textContent;
  let restored = false;
  let watchdog = null;
  const restore = () => {
    if (restored) return;
    restored = true;
    if (watchdog) clearTimeout(watchdog);
    btn.disabled = false;
    btn.textContent = original;
  };
  btn.disabled = true;
  btn.textContent = label;
  watchdog = setTimeout(restore, AI_TIMEOUT_MS * 2 + 5000);
  return restore;
}

/* ---------- OpenRouter : proposition d'ingrédients pour un élément ---------- */

const AI_SYSTEM_PROMPT = 'Tu es un assistant de cuisine française. Tu réponds STRICTEMENT par un objet JSON valide, sans texte autour ni balises Markdown.';

function normalizeAiIngredients(rawList) {
  const out = [];
  (Array.isArray(rawList) ? rawList : []).forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const nom = String(raw.nom || raw.name || '').trim();
    if (!nom) return;
    const qteRaw = raw.quantite !== undefined ? raw.quantite : raw.quantity;
    out.push({
      nom: nom,
      quantite: Math.max(0, roundQty(Number(qteRaw) || 0)),
      unite: String(raw.unite || raw.unit || '').trim(),
      rayon: String(raw.rayon || raw.aisle || '').trim(),
    });
  });
  return out.slice(0, 25);
}

function buildIngredientPrompt(nom, personnes) {
  return [
    `Recette pour ${personnes} personne${personnes > 1 ? 's' : ''} : « ${nom} ».`,
    'Renvoie uniquement un objet JSON de la forme :',
    '{"ingredients":[{"nom":"Poulet fermier","quantite":1,"unite":"pièce","rayon":"Boucherie"}]}',
    'Contraintes : 3 à 10 ingrédients, quantités adaptées au nombre de personnes.',
    'Unités parmi : ' + UNITS.join(', ') + '.',
    'Rayons parmi : ' + aislesList().join(', ') + '.',
    'Noms d\u2019ingrédients en français, sans marque.',
  ].join(' ');
}

async function suggestIngredientsForModal() {
  const btn = $('#btn-suggest-ing');
  const msgEl = $('#ai-suggest-msg');
  const nameInput = $('#item-name');
  const nom = nameInput.value.trim();

  if (!nom) {
    setInlineMsg(msgEl, 'error', 'Saisis d\u2019abord le nom de l\u2019élément (ex. « Poulet rôti »).');
    nameInput.focus();
    return;
  }
  const provider = aiProvider();
  if (!aiKey(provider)) {
    setInlineMsg(msgEl, 'error', aiErrorMessage({ code: 'NO_KEY', provider: provider }));
    return;
  }

  const personnes = clampPersons($('#item-persons').value);
  const model = aiModel(provider);
  const requestId = ++aiRequestId;
  const restore = startButtonLoading(btn, '⏳ Recherche…');
  setInlineMsg(msgEl, 'info', `Interrogation du fournisseur ${aiProviderLabel(provider)} (${model}) — 12 s maximum par essai…`);

  try {
    const result = await requestAiJson([
      { role: 'system', content: AI_SYSTEM_PROMPT },
      { role: 'user', content: buildIngredientPrompt(nom, personnes) },
    ]);
    if (requestId !== aiRequestId || $('#modal').hidden) return; /* réponse tardive ou fenêtre fermée : ignorée */

    const ingredients = normalizeAiIngredients(result.data.ingredients);
    if (!ingredients.length) {
      setInlineMsg(msgEl, 'error', 'Le modèle n\u2019a proposé aucun ingrédient exploitable. Réessaie ou saisis-les à la main.');
      return;
    }

    const rows = $$('#ing-rows .ing-row');
    const hasContent = rows.some((row) => row.querySelector('.ing-name').value.trim() !== ''
      || row.querySelector('.ing-qty').value !== '');
    if (hasContent) {
      const ok = window.confirm(`Remplacer les ${rows.length} ligne(s) d\u2019ingrédients actuelles par les ${ingredients.length} propositions ?`);
      if (!ok) {
        setInlineMsg(msgEl, 'info', 'Proposition ignorée — tes ingrédients n\u2019ont pas été modifiés.');
        return;
      }
    }

    $('#ing-rows').innerHTML = '';
    ingredients.forEach((ing) => addIngredientRow(ing));
    setInlineMsg(msgEl, 'ok', `${ingredients.length} ingrédient${ingredients.length > 1 ? 's' : ''} proposé${ingredients.length > 1 ? 's' : ''} par ${aiProviderLabel(result.provider)} (${result.model})${result.retried ? ' après un réessai' : ''} — vérifie puis clique sur « Enregistrer ».`);
  } catch (err) {
    if (requestId !== aiRequestId) return;
    setInlineMsg(msgEl, 'error', aiErrorMessage(err));
  } finally {
    restore();
  }
}

/* ---------- Sauvegarde et partage des données (export / import JSON) ---------- */

/*
  Le fichier exporté contient catalogue, repas enregistrés, liste de courses et
  réglages NON secrets. Les clés API et le Client ID Google sont volontairement exclus.
*/
function buildExportPayload() {
  const opt = state.options;
  return {
    app: 'gestion-menus',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      entrees: state.entrees,
      plats: state.plats,
      feculents: state.feculents,
      legumes: state.legumes,
      meals: state.meals,
      courses: state.courses,
      aisles: state.aisles,
      menuTypes: menuTypes,
      options: {
        startDate: opt.startDate,
        daysToShow: opt.daysToShow,
        midi: opt.midi,
        soir: opt.soir,
        ai: {
          provider: opt.ai.provider,
          openRouterModel: opt.ai.openRouterModel,
          geminiModel: opt.ai.geminiModel,
        },
        google: { calendarId: opt.google.calendarId },
      },
    },
  };
}

function exportData() {
  const msgEl = $('#data-msg');
  try {
    const payload = buildExportPayload();
    const name = `gestion-menus-donnees-${dateKey(new Date())}.json`;
    downloadFile(name, JSON.stringify(payload, null, 2), 'application/json');
    setInlineMsg(msgEl, 'ok', `Fichier « ${name} » téléchargé (catalogue, repas, courses et réglages — sans tes clés API ni ton Client ID).`);
    showToast('Données exportées ✅');
  } catch (err) {
    setInlineMsg(msgEl, 'error', 'Export impossible : ' + ((err && err.message) || 'erreur inconnue'));
  }
}

/* Importe un JSON (enveloppe {app, data} ou état brut), en conservant les secrets locaux */
function importDataFromText(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text == null ? '' : text));
  } catch (err) {
    throw new Error('Fichier illisible : ce n\u2019est pas du JSON valide.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Fichier illisible : contenu inattendu.');
  const source = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  const hasData = ['entrees', 'plats', 'feculents', 'legumes', 'meals', 'courses', 'aisles'].some((key) => source[key] !== undefined);
  if (!hasData) throw new Error('Format non reconnu : ce fichier ne contient pas de données « Gestion des menus ».');

  const imported = normalizeState(source);
  /* un fichier sans liste de rayons (export V3) conserve la liste locale */
  if (!Array.isArray(source.aisles)) imported.aisles = (state.aisles || []).slice();
  /* les menus types ne sont remplacés que s'ils sont présents dans le fichier */
  if (Array.isArray(source.menuTypes)) {
    menuTypes = normalizeMenuTypesList(source.menuTypes);
    saveMenuTypes();
  }
  /* les secrets et réglages locaux non exportés sont conservés */
  imported.options.google.clientId = state.options.google.clientId;
  imported.options.ai.openRouterKey = state.options.ai.openRouterKey;
  imported.options.ai.geminiKey = state.options.ai.geminiKey;
  imported.options.google.calendarId = String(imported.options.google.calendarId || '').trim() || 'primary';

  state = imported;
  viewStart = parseDateKey(state.options.startDate);
  if (isNaN(viewStart.getTime())) viewStart = parseDateKey(defaultStartDate());
  personDrafts = {};
  saveState();
  renderAll();

  return {
    entrees: state.entrees.length,
    plats: state.plats.length,
    feculents: state.feculents.length,
    legumes: state.legumes.length,
    repas: Object.keys(state.meals).length,
    menusTypes: menuTypes.length,
  };
}

function handleImportFile(file) {
  const msgEl = $('#data-msg');
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function () {
    try {
      const ok = window.confirm(
        'Remplacer tes données actuelles (catalogue, repas, liste de courses, réglages) par celles du fichier ?\n\n' +
        'Tes clés API et ton Client ID Google sont conservés.'
      );
      if (!ok) {
        setInlineMsg(msgEl, 'info', 'Import annulé — rien n\u2019a été modifié.');
        return;
      }
      const r = importDataFromText(String(reader.result || ''));
      setInlineMsg(msgEl, 'ok', `✅ Import terminé : ${r.entrees} entrées, ${r.plats} plats, ${r.feculents} féculents, ${r.legumes} légumes, ${r.repas} repas enregistrés, ${r.menusTypes} menu${r.menusTypes > 1 ? 's' : ''} type${r.menusTypes > 1 ? 's' : ''}.`);
      showToast('Données importées ✅');
    } catch (err) {
      setInlineMsg(msgEl, 'error', (err && err.message) || 'Import impossible.');
    }
  };
  reader.onerror = function () {
    setInlineMsg(msgEl, 'error', 'Lecture du fichier impossible.');
  };
  reader.readAsText(file);
}

/* =========================================================
   Menus types (modèles de semaine, sans dates)
   Stockés dans leur propre clé localStorage (MENU_TYPES_KEY).
   ========================================================= */

/* ---------- Menus types : données ---------- */

function saveMenuTypes() {
  try {
    localStorage.setItem(MENU_TYPES_KEY, JSON.stringify({ version: MENU_TYPES_VERSION, types: menuTypes }));
  } catch (err) {
    console.warn('Impossible de sauvegarder les menus types.', err);
  }
}

function loadMenuTypes() {
  try {
    const raw = localStorage.getItem(MENU_TYPES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = parsed && Array.isArray(parsed.types) ? parsed.types : parsed;
    return normalizeMenuTypesList(list);
  } catch (err) {
    console.warn('Menus types illisibles.', err);
    return [];
  }
}

function normalizeMenuTypeSlot(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    entreeId: String(s.entreeId || ''),
    platId: String(s.platId || ''),
    feculentId: String(s.feculentId || ''),
    legumeId: String(s.legumeId || ''),
    personnes: clampPersons(s.personnes),
  };
}

/* Un créneau de modèle est « rempli » dès qu'une catégorie est renseignée */
function menuSlotHasContent(slot) {
  if (!slot) return false;
  return CATEGORY_ORDER.some((cat) => !!slot[CATEGORIES[cat].mealField]);
}

function normalizeMenuTypeDay(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  return { midi: normalizeMenuTypeSlot(d.midi), soir: normalizeMenuTypeSlot(d.soir) };
}

/* Longueur libre : 1 à 31 jours (index 0 = Jour 1), aucune date.
   Un modèle sans jours (format historique) retombe sur 7 jours. */
function normalizeDays(rawJours) {
  const src = Array.isArray(rawJours) ? rawJours : [];
  const length = clampDays(src.length || DEFAULT_DAYS_TO_SHOW);
  const jours = [];
  for (let i = 0; i < length; i += 1) jours.push(normalizeMenuTypeDay(src[i]));
  return jours;
}

function emptyDays(count) {
  const length = clampDays(count == null ? daysToShow() : count);
  const src = [];
  for (let i = 0; i < length; i += 1) src.push(null);
  return normalizeDays(src);
}

function newMenuTypeId() {
  let id = 'mt_' + uid();
  let guard = 0;
  while (findMenuTypeById(id) && guard < 5) { id = 'mt_' + uid(); guard += 1; }
  return id;
}

function normalizeMenuType(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const nom = String(raw.nom == null ? '' : raw.nom).trim();
  if (!nom) return null;
  const creeLe = Number(raw.creeLe) || Date.now();
  return {
    id: String(raw.id || '').trim() || newMenuTypeId(),
    nom: nom,
    creeLe: creeLe,
    modifieLe: Number(raw.modifieLe) || creeLe,
    jours: normalizeDays(raw.jours),
  };
}

/* Défensif : un seul enregistrement par id (on garde le plus récemment modifié) */
function normalizeMenuTypesList(rawList) {
  const out = [];
  const indexById = new Map();
  (Array.isArray(rawList) ? rawList : []).forEach((raw) => {
    const type = normalizeMenuType(raw);
    if (!type) return;
    if (indexById.has(type.id)) {
      const idx = indexById.get(type.id);
      if (type.modifieLe >= out[idx].modifieLe) out[idx] = type;
      return;
    }
    indexById.set(type.id, out.length);
    out.push(type);
  });
  return out;
}

function findMenuTypeById(id) {
  if (!id) return null;
  return menuTypes.find((t) => t.id === id) || null;
}

/* Comparaison de noms : insensible à la casse, aux accents et aux espaces */
function findMenuTypeByName(nom) {
  const key = normalizeText(nom);
  if (!key) return null;
  return menuTypes.find((t) => normalizeText(t.nom) === key) || null;
}

/* ---------- Menus types : écriture (toujours par id) ---------- */

/*
  Écriture unique :
   - un id existant est fourni → on écrase CETTE entrée (même id, creeLe conservé, modifieLe mis à jour) ;
   - sinon → nouveau modèle avec un id neuf.
  Le nom n'est jamais une clé : il sert seulement à l'affichage et à l'avertissement de doublon.
*/
function upsertMenuType(payload) {
  const data = payload || {};
  const jours = normalizeDays(data.jours);
  const now = Date.now();
  const existing = data.id ? findMenuTypeById(data.id) : null;

  if (existing) {
    existing.jours = jours;
    const nom = String(data.nom == null ? '' : data.nom).trim();
    if (nom) existing.nom = nom;
    existing.modifieLe = now;
    saveMenuTypes();
    return { created: false, item: existing };
  }

  const nom = String(data.nom == null ? '' : data.nom).trim() || 'Menu type';
  const item = { id: newMenuTypeId(), nom: nom, creeLe: now, modifieLe: now, jours: jours };
  menuTypes.push(item);
  saveMenuTypes();
  return { created: true, item: item };
}

function deleteMenuType(id) {
  const type = findMenuTypeById(id);
  if (!type) return;
  if (!window.confirm(`Supprimer le menu type « ${type.nom} » ?`)) return;
  menuTypes = menuTypes.filter((t) => t.id !== id);
  saveMenuTypes();
  renderMenuTypes();
  showToast(`Menu type « ${type.nom} » supprimé`);
}

function duplicateMenuType(id) {
  const type = findMenuTypeById(id);
  if (!type) return;
  let nom = type.nom + ' (copie)';
  let n = 2;
  while (findMenuTypeByName(nom)) {
    nom = type.nom + ' (copie ' + n + ')';
    n += 1;
  }
  const now = Date.now();
  menuTypes.push({
    id: newMenuTypeId(),
    nom: nom,
    creeLe: now,
    modifieLe: now,
    jours: normalizeDays(type.jours),
  });
  saveMenuTypes();
  renderMenuTypes();
  showToast(`Menu type dupliqué : « ${nom} »`);
}

function countMenuTypeMeals(type) {
  let n = 0;
  if (!type) return 0;
  normalizeDays(type.jours).forEach((day) => {
    SLOTS.forEach((slot) => {
      const s = day[slot.id];
      if (menuSlotHasContent(s)) n += 1;
    });
  });
  return n;
}

/* Construit un modèle (X jours) à partir des jours affichés dans le Planning */
function menuTypeFromWeek() {
  const jours = [];
  viewDates().forEach((day) => {
    const dateStr = dateKey(day);
    const dayData = { midi: normalizeMenuTypeSlot(null), soir: normalizeMenuTypeSlot(null) };
    SLOTS.forEach((slot) => {
      const meal = getMeal(dateStr, slot.id);
      if (!meal) return;
      dayData[slot.id] = {
        entreeId: meal.entreeId || '',
        platId: meal.platId || '',
        feculentId: meal.feculentId || '',
        legumeId: meal.legumeId || '',
        personnes: clampPersons(meal.personnes),
      };
    });
    jours.push(dayData);
  });
  return jours;
}

/*
  Applique un modèle aux jours affichés (donc à partir de la date de début en cours) :
    - mode 'fill'    : les créneaux déjà remplis sont conservés ;
    - mode 'replace' : tous les repas de la période affichée sont d'abord effacés.
  Un modèle peut être plus long que la période affichée : seuls les
  min(jours du modèle, jours affichés) premiers jours sont appliqués.
  Les références disparues du catalogue sont ignorées proprement (et signalées dans `missing`).
  L'écriture passe par setMeal() : même règle d'écrasement que le Planning, donc historique et
  liste de courses sont à jour automatiquement.
*/
function applyMenuType(menuType, mode) {
  const result = { written: 0, skippedFilled: 0, removed: 0, missing: [], startDate: dateKey(viewStart), templateDays: 0, windowDays: 0, appliedDays: 0 };
  if (!menuType) return result;
  const jours = normalizeDays(menuType.jours);
  const windowDates = viewDates();
  result.templateDays = jours.length;
  result.windowDays = windowDates.length;
  result.appliedDays = Math.min(jours.length, windowDates.length);

  if (mode === 'replace') {
    viewDates().forEach((day) => {
      const dateStr = dateKey(day);
      SLOTS.forEach((slot) => {
        const key = mealKey(dateStr, slot.id);
        if (state.meals[key]) {
          delete state.meals[key];
          result.removed += 1;
        }
      });
    });
  }

  const missing = new Set();
  viewDates().forEach((day, index) => {
    if (index >= result.appliedDays) return;
    const dateStr = dateKey(day);
    SLOTS.forEach((slot) => {
      const src = jours[index][slot.id];
      const ids = { entreeId: src.entreeId, platId: src.platId, feculentId: src.feculentId, legumeId: src.legumeId };
      const present = CATEGORY_ORDER.filter((cat) => ids[CATEGORIES[cat].mealField]);
      if (!present.length) return;

      const key = mealKey(dateStr, slot.id);
      if (mode === 'fill' && state.meals[key]) { result.skippedFilled += 1; return; }

      const patch = { entreeId: '', platId: '', feculentId: '', legumeId: '', personnes: clampPersons(src.personnes) };
      let valid = 0;
      present.forEach((cat) => {
        const field = CATEGORIES[cat].mealField;
        const id = ids[field];
        if (findItem(cat, id)) {
          patch[field] = id;
          valid += 1;
        } else {
          missing.add(id);
        }
      });
      if (!valid) return; /* rien d'exploitable pour ce créneau : on n'écrit rien */
      setMeal(dateStr, slot.id, patch);
      result.written += 1;
    });
  });

  result.missing = Array.from(missing);
  if (result.written || result.removed) {
    saveState();
    renderAll();
  }
  return result;
}

/* ---------- Menus types : liste et aperçu ---------- */

function renderMenuTypes() {
  const listEl = $('#menutypes-list');
  const editorEl = $('#menutypes-editor');
  if (!listEl || !editorEl) return;
  const showEditor = menuTypesView === 'editor';
  listEl.hidden = showEditor;
  editorEl.hidden = !showEditor;
  if (!showEditor) renderMenuTypesList();
}

function menuTypePreviewLines(type) {
  const lines = [];
  const jours = normalizeDays(type.jours);
  for (let i = 0; i < jours.length; i += 1) {
    SLOTS.forEach((slot) => {
      const s = jours[i][slot.id];
      const parts = [];
      CATEGORY_ORDER.forEach((cat) => {
        const id = s[CATEGORIES[cat].mealField];
        if (!id) return;
        const item = findItem(cat, id);
        parts.push(item ? item.nom : '⚠️ élément supprimé');
      });
      if (!parts.length) return;
      lines.push('Jour ' + (i + 1) + ' — ' + slot.label + ' : ' + esc(parts.join(' + ')) + ' · ' + s.personnes + ' pers.');
    });
  }
  return lines;
}

function renderMenuTypesList() {
  const cards = $('#menutypes-cards');
  if (!cards) return;

  if (!menuTypes.length) {
    cards.innerHTML = `
      <div class="empty">
        <span class="empty-emoji" aria-hidden="true">📋</span>
        <p><strong>Aucun menu type enregistré</strong></p>
        <p class="hint">Crée un modèle avec « ＋ Créer un menu type », ou enregistre la semaine affichée depuis l\u2019onglet Planning (« 💾 Enregistrer comme menu type »).</p>
      </div>`;
    return;
  }

  cards.innerHTML = menuTypes.map((type) => {
    const lines = menuTypePreviewLines(type);
    const meals = countMenuTypeMeals(type);
    return `
      <article class="card mt-card" data-id="${esc(type.id)}">
        <div class="card-head">
          <div>
            <h3>${esc(type.nom)}</h3>
            <p class="meta">📅 ${normalizeDays(type.jours).length} jours · ${meals} repas · modifié le ${esc(stampLabel(type.modifieLe))}</p>
          </div>
        </div>
        ${lines.length ? `<ul class="mt-preview">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : '<p class="hint">Modèle vide (aucun repas).</p>'}
        <div class="card-actions">
          <button class="btn small primary" type="button" data-action="import" data-id="${esc(type.id)}">📥 Importer dans le planning</button>
          <button class="btn small" type="button" data-action="edit" data-id="${esc(type.id)}">✏️ Modifier</button>
          <button class="btn small" type="button" data-action="duplicate" data-id="${esc(type.id)}">⧉ Dupliquer</button>
          <button class="btn small danger" type="button" data-action="delete" data-id="${esc(type.id)}">🗑 Supprimer</button>
        </div>
      </article>`;
  }).join('');
}

function onMenuTypesClick(event) {
  const btn = event.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.dataset.id;
  const action = btn.dataset.action;
  if (action === 'import') openImportMenuTypeModal(id);
  else if (action === 'edit') openMenuTypeEditor(id);
  else if (action === 'duplicate') duplicateMenuType(id);
  else if (action === 'delete') deleteMenuType(id);
}

/* ---------- Menus types : éditeur (Jour 1 → Jour 7) ---------- */

function openMenuTypeEditor(id) {
  editingMenuTypeId = id || null;
  const type = editingMenuTypeId ? findMenuTypeById(editingMenuTypeId) : null;
  menuTypesView = 'editor';
  $('#mt-editor-title').textContent = type ? '✏️ Modifier le menu type' : '＋ Nouveau menu type';
  $('#mt-editor-name').value = type ? type.nom : '';
  $('#mt-editor-days').innerHTML = renderMenuTypeDaysHTML(type ? type.jours : emptyDays());
  hideInlineMsg($('#mt-editor-msg'));
  renderMenuTypes();
  updateTemplateSummaries();
  window.scrollTo(0, 0);
}

function closeMenuTypeEditor() {
  menuTypesView = 'list';
  editingMenuTypeId = null;
  hideInlineMsg($('#mt-editor-msg'));
  renderMenuTypes();
}

function renderMenuTypeDaysHTML(rawJours) {
  const jours = normalizeDays(rawJours);
  return jours.map((dayData, index) => {
    const slotsHtml = SLOTS.map((slot) => {
      const s = dayData[slot.id];
      const combos = CATEGORY_ORDER.map((cat) => {
        const c = CATEGORIES[cat];
        return comboHTML({
          field: c.mealField,
          value: s[c.mealField] || '',
          placeholder: c.optionLabel,
          source: 'cat:' + cat,
          freeText: false,
          label: `${c.title} (jour ${index + 1}, ${slot.label.toLowerCase()})`,
        });
      }).join('');
      return `
        <div class="mt-slot" data-slot="${slot.id}">
          <div class="meal-tag ${slot.id}">${slot.label}</div>
          <div class="mt-slot-fields">
            ${combos}
            <div class="stepper" title="Nombre de personnes">
              <button type="button" class="step" data-step="-1" aria-label="Une personne de moins">−</button>
              <input type="number" class="step-input" data-field="personnes" min="1" max="50" step="1" inputmode="numeric" aria-label="Nombre de personnes" value="${s.personnes}">
              <button type="button" class="step" data-step="1" aria-label="Une personne de plus">+</button>
              <span class="step-unit">pers.</span>
            </div>
          </div>
        </div>`;
    }).join('');
    return `
      <details class="mt-day" data-day="${index}">
        <summary><span>Jour ${index + 1}</span><span class="hint mt-count">vide</span></summary>
        <div class="mt-day-body">${slotsHtml}</div>
      </details>`;
  }).join('');
}

/* Lit le formulaire de l'éditeur → jours normalisés (longueur libre) */
function readTemplateDays() {
  const jours = [];
  $$('#mt-editor-days .mt-day').forEach((dayEl) => {
    const day = { midi: normalizeMenuTypeSlot(null), soir: normalizeMenuTypeSlot(null) };
    SLOTS.forEach((slot) => {
      const slotEl = dayEl.querySelector('.mt-slot[data-slot="' + slot.id + '"]');
      if (!slotEl) return;
      const valueOf = (field) => {
        const el = slotEl.querySelector('.combo-value[data-field="' + field + '"]');
        return el ? el.value : '';
      };
      const personsEl = slotEl.querySelector('.step-input');
      day[slot.id] = {
        entreeId: valueOf('entreeId'),
        platId: valueOf('platId'),
        feculentId: valueOf('feculentId'),
        legumeId: valueOf('legumeId'),
        personnes: clampPersons(personsEl ? personsEl.value : DEFAULT_PERSONS),
      };
    });
    jours.push(day);
  });
  return normalizeDays(jours);
}

function updateTemplateSummaries() {
  const jours = readTemplateDays();
  $$('#mt-editor-days .mt-day').forEach((dayEl, index) => {
    const countEl = dayEl.querySelector('.mt-count');
    if (!countEl) return;
    let n = 0;
    SLOTS.forEach((slot) => {
      const s = jours[index] ? jours[index][slot.id] : null;
      if (menuSlotHasContent(s)) n += 1;
    });
    countEl.textContent = n ? n + ' repas' : 'vide';
  });
  const totalEl = $('#mt-editor-count');
  if (totalEl) totalEl.textContent = `${jours.length} jour${jours.length > 1 ? 's' : ''} dans ce modèle`;
}

function onEditorStepperClick(event) {
  const btn = event.target.closest('button[data-step]');
  if (!btn) return;
  const slotEl = btn.closest('.mt-slot');
  if (!slotEl) return;
  const input = slotEl.querySelector('.step-input');
  if (!input) return;
  input.value = clampPersons((Number(input.value) || DEFAULT_PERSONS) + Number(btn.dataset.step));
  updateTemplateSummaries();
}

/* Ajoute / retire un jour dans l'éditeur de menu type (1 à 31 jours) */
function onEditorAddDay() {
  const jours = readTemplateDays();
  if (jours.length >= MAX_DAYS_TO_SHOW) {
    setInlineMsg($('#mt-editor-msg'), 'error', `Un menu type compte au maximum ${MAX_DAYS_TO_SHOW} jours.`);
    return;
  }
  jours.push(normalizeMenuTypeDay(null));
  $('#mt-editor-days').innerHTML = renderMenuTypeDaysHTML(jours);
  hideInlineMsg($('#mt-editor-msg'));
  updateTemplateSummaries();
}

function onEditorRemoveDay() {
  const jours = readTemplateDays();
  if (jours.length <= MIN_DAYS_TO_SHOW) {
    setInlineMsg($('#mt-editor-msg'), 'error', 'Un menu type compte au minimum 1 jour.');
    return;
  }
  jours.pop();
  $('#mt-editor-days').innerHTML = renderMenuTypeDaysHTML(jours);
  hideInlineMsg($('#mt-editor-msg'));
  updateTemplateSummaries();
}

function onEditorSaveMenuType() {
  const jours = readTemplateDays();
  const nom = $('#mt-editor-name').value.trim();
  openSaveMenuTypeModal(jours, { presetName: nom, presetId: editingMenuTypeId });
}

/* ---------- Menus types : modale « Enregistrer un menu type » ---------- */

function openSaveMenuTypeModal(jours, options) {
  const opts = options || {};
  pendingSaveJours = normalizeDays(jours);
  hideInlineMsg($('#mt-save-msg'));
  $('#mt-save-name').value = opts.presetName || '';

  const select = $('#mt-save-target');
  if (menuTypes.length) {
    select.innerHTML = menuTypes
      .map((t) => `<option value="${esc(t.id)}">${esc(t.nom)} — ${esc(stampLabel(t.modifieLe))}</option>`)
      .join('');
    select.value = opts.presetId && findMenuTypeById(opts.presetId) ? opts.presetId : menuTypes[0].id;
  } else {
    select.innerHTML = '<option value="">(aucun menu type enregistré)</option>';
  }
  $('#mt-save-overwrite').disabled = !menuTypes.length;

  $('#mt-modal').hidden = false;
  document.body.classList.add('modal-open');
  setTimeout(() => $('#mt-save-name').focus(), 30);
}

function closeSaveMenuTypeModal() {
  $('#mt-modal').hidden = true;
  document.body.classList.remove('modal-open');
  pendingSaveJours = null;
}

function finishSaveMenuType(result) {
  const item = result && result.item;
  closeSaveMenuTypeModal();
  editingMenuTypeId = null;
  menuTypesView = 'list';
  renderMenuTypes();
  if (!item) return;
  const text = result.created
    ? `✅ Menu type « ${item.nom} » créé.`
    : `✅ Menu type « ${item.nom} » mis à jour.`;
  setInlineMsg($('#menutypes-msg'), 'ok', text);
  showToast(result.created ? `Menu type « ${item.nom} » créé ✅` : `Menu type « ${item.nom} » mis à jour ✅`);
}

/*
  mode 'create'    : nouveau nom → création ; si le nom (normalisé) existe déjà → confirmation puis écrasement de CELUI-LÀ (par son id)
  mode 'overwrite' : écrasement du modèle choisi dans la liste (toujours par son id)
*/
function saveMenuTypeFromModal(mode) {
  const msgEl = $('#mt-save-msg');
  if (!Array.isArray(pendingSaveJours)) {
    setInlineMsg(msgEl, 'error', 'Aucune semaine à enregistrer.');
    return;
  }

  if (mode === 'overwrite') {
    const target = findMenuTypeById($('#mt-save-target').value);
    if (!target) {
      setInlineMsg(msgEl, 'error', 'Choisis un menu type dans la liste.');
      return;
    }
    const ok = window.confirm(`Remplacer le menu type « ${target.nom} » ?\n\nSon contenu sera écrasé par la semaine en cours d\u2019enregistrement.`);
    if (!ok) return;
    finishSaveMenuType(upsertMenuType({ id: target.id, jours: pendingSaveJours }));
    return;
  }

  const nom = $('#mt-save-name').value.trim();
  if (!nom) {
    setInlineMsg(msgEl, 'error', 'Saisis un nom pour le nouveau menu type.');
    $('#mt-save-name').focus();
    return;
  }
  const existing = findMenuTypeByName(nom);
  if (existing) {
    const ok = window.confirm(`Un menu type s\u2019appelle déjà « ${existing.nom} ».\n\nL\u2019écraser par la semaine en cours d\u2019enregistrement ?`);
    if (!ok) {
      setInlineMsg(msgEl, 'info', 'Rien n\u2019a été enregistré : choisis un autre nom, ou écrase-le explicitement dans la liste ci-dessus.');
      return;
    }
    finishSaveMenuType(upsertMenuType({ id: existing.id, jours: pendingSaveJours }));
    return;
  }
  finishSaveMenuType(upsertMenuType({ id: null, nom: nom, jours: pendingSaveJours }));
}

/* ---------- Menus types : import dans le planning ---------- */

function openImportMenuTypeModal(id) {
  const type = findMenuTypeById(id);
  if (!type) return;
  pendingImportTypeId = id;
  const start = viewStart;
  const end = addDays(start, daysToShow() - 1);
  const joursModele = normalizeDays(type.jours).length;
  const joursAppliques = Math.min(joursModele, daysToShow());
  const compat = joursModele > daysToShow()
    ? ` Le modèle compte ${joursModele} jours : seuls les ${joursAppliques} premiers seront appliqués à la période affichée.`
    : '';
  $('#mt-import-info').textContent = `Modèle « ${type.nom} » (${countMenuTypeMeals(type)} repas) — appliqué aux ${daysToShow()} jours affichés : du ${shortDate(start)} au ${shortDate(end)}.${compat}`;
  $$('input[name="mt-import-mode"]').forEach((input) => { input.checked = input.value === 'fill'; });
  hideInlineMsg($('#mt-import-msg'));
  $('#mt-import-modal').hidden = false;
  document.body.classList.add('modal-open');
}

function closeImportMenuTypeModal() {
  $('#mt-import-modal').hidden = true;
  document.body.classList.remove('modal-open');
  pendingImportTypeId = null;
}

function confirmImportMenuType() {
  const type = findMenuTypeById(pendingImportTypeId);
  if (!type) return;
  const checked = document.querySelector('input[name="mt-import-mode"]:checked');
  const mode = checked && checked.value === 'replace' ? 'replace' : 'fill';
  const start = viewStart;
  const end = addDays(start, daysToShow() - 1);

  if (mode === 'replace') {
    const ok = window.confirm(`Remplacer tous les repas de la période affichée (${shortDate(start)} → ${shortDate(end)}) par le modèle « ${type.nom} » ?`);
    if (!ok) return;
  }

  closeImportMenuTypeModal();
  const res = applyMenuType(type, mode);

  const parts = [];
  if (res.written) parts.push(`${res.written} repas importé${res.written > 1 ? 's' : ''}`);
  if (res.removed) parts.push(`${res.removed} ancien${res.removed > 1 ? 's' : ''} repas retiré${res.removed > 1 ? 's' : ''}`);
  if (res.skippedFilled) parts.push(`${res.skippedFilled} créneau${res.skippedFilled > 1 ? 'x' : ''} déjà rempli${res.skippedFilled > 1 ? 's' : ''} conservé${res.skippedFilled > 1 ? 's' : ''}`);
  if (res.missing.length) parts.push(`⚠️ ${res.missing.length} référence${res.missing.length > 1 ? 's' : ''} introuvable${res.missing.length > 1 ? 's' : ''} ignorée${res.missing.length > 1 ? 's' : ''}`);
  if (res.templateDays > res.appliedDays) {
    const reste = res.templateDays - res.appliedDays;
    parts.push(`${reste} jour${reste > 1 ? 's' : ''} du modèle non appliqué${reste > 1 ? 's' : ''} (période affichée plus courte)`);
  }

  const text = parts.length ? parts.join(' · ') : 'Aucun repas à importer (modèle vide ou créneaux déjà remplis).';
  const kind = res.missing.length ? 'error' : (res.written ? 'ok' : 'info');
  setInlineMsg($('#menutypes-msg'), kind, `Import du menu type « ${type.nom} » sur les ${daysToShow()} jours du ${shortDate(start)} au ${shortDate(end)} : ${text}.`);
  showToast(res.written ? `Menu type importé : ${res.written} repas ✅` : 'Aucun repas importé');
  if (res.written) showTab('planning');
}
















