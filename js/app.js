import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { parseFile, computeStats, bounds, toGeoJson } from './parse.js';
import { THEMES, themeById, buildStyle } from './themes.js';
import { FORMATS, LAYOUTS, TYPES, byId, posterSize, computeLayout, drawPoster, fontsFor } from './poster.js';
import { renderPoster, canvasToBlob, canvasToPdf, download } from './export.js';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'plakat.ustawienia.v1';
const SAMPLE_URL = 'sample/petla-wokol-tatr.gpx';
const EMPTY_GEOJSON = { route: { type: 'FeatureCollection', features: [] }, ends: { type: 'FeatureCollection', features: [] } };

// Ustawienia wyglądu (zapamiętywane w przeglądarce) + teksty (zawsze liczone od nowa z trasy).
const state = {
  format: 'a3', orientation: 'portrait', layout: 'classic',
  theme: 'papier', type: 'grotesk', routeColor: null, routeWidth: 3.4,
  basemap: true, labels: true, relief: true, markers: true,
  view3d: false, pitch: 55, bearing: 0, exaggeration: 1.6,
  showStats: true, showProfile: true, dpi: 300,
  title: '', subtitle: '',
  stats: [{ label: '', value: '' }, { label: '', value: '' }, { label: '', value: '' }, { label: '', value: '' }],
};
const SAVED_KEYS = ['format', 'orientation', 'layout', 'theme', 'type', 'routeColor', 'routeWidth', 'basemap', 'labels', 'relief', 'markers', 'view3d', 'pitch', 'bearing', 'exaggeration', 'showStats', 'showProfile', 'dpi'];

let tracks = []; // [{ name, points, sample? }]
let stats = null;
let geojson = EMPTY_GEOJSON;
let layout = null;
let map = null;
let userFramed = false; // użytkownik sam ustawił kadr – nie dopasowujemy go automatycznie
const touched = new Set(); // pola tekstowe zmienione ręcznie

try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  for (const key of SAVED_KEYS) if (typeof saved[key] === typeof state[key] || (key === 'routeColor' && typeof saved[key] === 'string')) state[key] = saved[key];
} catch { /* brak dostępu do localStorage – trudno */ }
state.format = byId(FORMATS, state.format).id;
state.layout = byId(LAYOUTS, state.layout).id;
state.type = byId(TYPES, state.type).id;
state.theme = themeById(state.theme).id;
if (state.routeColor && !/^#[0-9a-f]{6}$/i.test(state.routeColor)) state.routeColor = null;

const saveSettings = () => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(SAVED_KEYS.map((k) => [k, state[k]]))));
  } catch { /* ignorujemy */ }
};

const colors = () => {
  const t = themeById(state.theme);
  return { ...t, route: state.routeColor || t.route };
};
const profile = () => (stats && stats.profile.length ? { points: stats.profile, breaks: stats.breaks } : null);
// Okolica trasy: jej prostokąt powiększony z każdej strony o 60% dłuższego boku.
function routeArea() {
  if (!tracks.length) return null;
  const [[w, s], [e, n]] = bounds(tracks);
  const m = Math.max(e - w, n - s, 0.05) * 0.6;
  const box = [Math.max(-180, w - m * 1.5), Math.max(-85, s - m), Math.min(180, e + m * 1.5), Math.min(85, n + m)];
  return { type: 'Polygon', coordinates: [[[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]], [box[0], box[1]]]] };
}
const mapStyle = () =>
  buildStyle(themeById(state.theme), {
    labelArea: state.view3d ? routeArea() : null,
    geojson, routeColor: state.routeColor, routeWidth: state.routeWidth,
    basemap: state.basemap, labels: state.labels, relief: state.relief, markers: state.markers,
    view3d: state.view3d, exaggeration: state.exaggeration,
  });

// ---------- teksty wyliczane z trasy ----------

const nf = (n, digits = 0) => n.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace(/ /g, ' ');

function formatDuration(seconds) {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min ${String(s % 60).padStart(2, '0')} s`;
}

function formatDates(startMs, endMs) {
  const day = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
  const a = new Date(startMs), b = new Date(endMs);
  if (a.toDateString() === b.toDateString()) return day.format(a);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.getDate()}–${day.format(b)}`;
  return `${day.format(a)} – ${day.format(b)}`;
}

function autoTexts() {
  const out = { title: '', subtitle: '', stats: state.stats.map(() => ({ label: '', value: '' })) };
  if (!tracks.length || !stats) return out;
  out.title = tracks[0].name || 'Moja trasa';
  const bits = [];
  if (stats.start != null) {
    const lastTrack = tracks[tracks.length - 1].points;
    bits.push(formatDates(stats.start, lastTrack[lastTrack.length - 1].time ?? stats.start));
  }
  if (tracks.length > 1) {
    const n = tracks.length;
    bits.push(`${n} ${n < 5 ? 'etapy' : 'etapów'}`);
  }
  out.subtitle = bits.join(' · ');

  const km = stats.distance / 1000;
  const list = [{ label: 'Dystans', value: `${nf(km, km < 100 ? 1 : 0)} km` }];
  if (stats.gain != null) list.push({ label: 'Przewyższenie', value: `${nf(Math.round(stats.gain))} m` });
  if (stats.moving) {
    list.push({ label: 'Czas ruchu', value: formatDuration(stats.moving) });
    const timedKm = stats.timedDistance / 1000;
    const kmh = timedKm / (stats.moving / 3600);
    if (kmh >= 13) list.push({ label: 'Średnia prędkość', value: `${nf(kmh, 1)} km/h` });
    else {
      const pace = Math.round(stats.moving / timedKm);
      list.push({ label: 'Średnie tempo', value: `${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, '0')} /km` });
    }
  } else if (stats.maxEle != null) {
    list.push({ label: 'Najwyższy punkt', value: `${nf(Math.round(stats.maxEle))} m n.p.m.` });
  }
  list.slice(0, out.stats.length).forEach((s, i) => (out.stats[i] = s));
  return out;
}

function applyAutoTexts(force = false) {
  const auto = autoTexts();
  if (force) touched.clear();
  if (!touched.has('title')) state.title = auto.title;
  if (!touched.has('subtitle')) state.subtitle = auto.subtitle;
  state.stats.forEach((s, i) => {
    if (!touched.has(`stat${i}.label`)) s.label = auto.stats[i].label;
    if (!touched.has(`stat${i}.value`)) s.value = auto.stats[i].value;
  });
  syncTextInputs();
}

// ---------- podgląd ----------

const stage = $('stage'), frame = $('frame'), poster = $('poster'), overlay = $('overlay');
let pendingFrame = 0;
let need = { style: false, fit: false };

/** Zleca odświeżenie podglądu (zbiera wiele zmian w jedną klatkę). */
function refresh({ style = false, fit = false } = {}) {
  need.style ||= style;
  need.fit ||= fit;
  if (pendingFrame) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    const todo = need;
    need = { style: false, fit: false };
    render(todo);
  });
}

function render({ style, fit }) {
  const previous = layout;
  layout = computeLayout(state, colors(), profile());
  const { W, H } = layout;

  // Plakat ma stały rozmiar projektu i jest skalowany do okna – mapa wygląda wtedy tak samo jak w druku.
  // Na wąskim ekranie podgląd stoi nad ustawieniami, a przełącznik widoku zajmuje pasek nad plakatem.
  const stacked = window.matchMedia('(max-width: 860px)').matches;
  const scale = Math.max(0.1, Math.min((stage.clientWidth - (stacked ? 24 : 48)) / W, (stage.clientHeight - (stacked ? 96 : 84)) / H));
  const resized = poster.style.width !== `${W}px` || poster.style.height !== `${H}px`;
  poster.style.width = `${W}px`;
  poster.style.height = `${H}px`;
  poster.style.transform = `scale(${scale})`;
  frame.style.width = `${W * scale}px`;
  frame.style.height = `${H * scale}px`;

  // Warstwa tekstu ma dokładnie tyle pikseli, ile zajmuje na ekranie – dzięki temu jest ostra.
  const q = Math.min(4, Math.max(0.25, scale * (window.devicePixelRatio || 1)));
  const cw = Math.round(W * q), ch = Math.round(H * q);
  if (overlay.width !== cw || overlay.height !== ch) {
    overlay.width = cw;
    overlay.height = ch;
  }
  const ctx = overlay.getContext('2d');
  ctx.setTransform(cw / W, 0, 0, ch / H, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawPoster(ctx, state, colors(), layout);

  if (map) {
    if (resized) map.resize();
    if (style) map.setStyle(mapStyle());
    const moved = !previous || JSON.stringify(previous.pad) !== JSON.stringify(layout.pad);
    if (fit || (moved && !userFramed)) fitRoute();
  }
  $('export-size').textContent = exportSizeText();
}

function fitRoute() {
  if (!map) return;
  if (!tracks.length) {
    map.jumpTo({ center: [19.4, 52.1], zoom: 5.2 });
    return;
  }
  const tilted = state.view3d;
  map.fitBounds(bounds(tracks), {
    padding: layout.pad, duration: 0, maxZoom: 16,
    bearing: tilted ? state.bearing : 0, pitch: tilted ? state.pitch : 0,
  });
  if (tilted) fitTilted();
}

// `fitBounds` liczy kadr jak dla mapy płaskiej. Po pochyleniu kamery trasa wychodzi za mała
// i za nisko, więc poprawiamy: mierzymy jej obrys na ekranie i dosuwamy go do okna mapy.
function fitTilted() {
  const { W, H, pad } = layout;
  const target = { x: pad.left, y: pad.top, w: W - pad.left - pad.right, h: H - pad.top - pad.bottom };
  const sample = [];
  for (const t of tracks) {
    const step = Math.max(1, Math.floor(t.points.length / 200));
    for (let i = 0; i < t.points.length; i += step) sample.push([t.points[i].lon, t.points[i].lat]);
  }
  const box = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of sample) {
      const s = map.project(p);
      if (s.x < x0) x0 = s.x;
      if (s.x > x1) x1 = s.x;
      if (s.y < y0) y0 = s.y;
      if (s.y > y1) y1 = s.y;
    }
    return { w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  for (let i = 0; i < 4; i++) {
    let b = box();
    if (![b.w, b.h, b.cx, b.cy].every(Number.isFinite)) return;
    const k = Math.min(target.w / b.w, target.h / b.h);
    map.jumpTo({ zoom: Math.min(16, map.getZoom() + Math.log2(k)) });
    b = box();
    if (![b.cx, b.cy].every(Number.isFinite)) return;
    map.panBy([b.cx - (target.x + target.w / 2), b.cy - (target.y + target.h / 2)], { duration: 0 });
  }
}

/** Ustawia kamerę i sterowanie zgodnie z trybem: płaska mapa „z góry" albo widok 3D. */
function applyCamera() {
  if (!map) return;
  const on = state.view3d;
  map.jumpTo({ pitch: on ? state.pitch : 0, bearing: on ? state.bearing : 0 });
  for (const handler of [map.dragRotate, map.touchPitch]) on ? handler.enable() : handler.disable();
  if (on) {
    map.touchZoomRotate.enableRotation();
    map.keyboard.enableRotation();
  } else {
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
  }
}

function setView3d(on) {
  state.view3d = on;
  saveSettings();
  syncDisabled();
  applyCamera();
  userFramed = false;
  refresh({ style: true, fit: true });
}

function syncCameraInputs() {
  $('pitch').value = state.pitch;
  $('bearing').value = state.bearing;
  $('exaggeration').value = state.exaggeration;
}

async function loadFonts() {
  try {
    await Promise.all(fontsFor(state).map(([font, text]) => document.fonts.load(font, text)));
  } catch { /* rysujemy fontem zastępczym */ }
}

let fontTimer = 0;
function textChanged() {
  refresh();
  // Nowe znaki (np. ą, ł) mogą wymagać dociągnięcia kolejnego podzbioru fontu.
  clearTimeout(fontTimer);
  fontTimer = setTimeout(() => loadFonts().then(() => refresh()), 120);
}

// ---------- trasy ----------

function setTracks(next) {
  tracks = next;
  if (tracks.length > 1 && tracks.every((t) => t.points[0].time != null)) tracks.sort((a, b) => a.points[0].time - b.points[0].time);
  stats = tracks.length ? computeStats(tracks) : null;
  geojson = tracks.length ? toGeoJson(tracks) : EMPTY_GEOJSON;
  userFramed = false;
  applyAutoTexts();
  renderTrackList();
  loadFonts().then(() => refresh({ style: true, fit: true }));
}

function renderTrackList() {
  const list = $('tracks');
  list.replaceChildren(
    ...tracks.map((t, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = t.name || `Etap ${i + 1}`;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${nf(computeStats([t]).distance / 1000, 1)} km${t.sample ? ' · przykład' : ''}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.setAttribute('aria-label', `Usuń trasę ${name.textContent}`);
      remove.textContent = '×';
      remove.addEventListener('click', () => setTracks(tracks.filter((x) => x !== t)));
      li.append(name, meta, remove);
      return li;
    }),
  );
}

async function addFiles(files) {
  const status = $('file-status');
  const loaded = [], errors = [];
  status.textContent = 'Wczytuję…';
  for (const file of files) {
    try {
      loaded.push(...(await parseFile(file.name, await file.arrayBuffer())));
    } catch (err) {
      errors.push(`${file.name}: ${err.message}`);
    }
  }
  status.textContent = errors.join(' ');
  status.classList.toggle('error', errors.length > 0);
  if (loaded.length) setTracks([...tracks.filter((t) => !t.sample), ...loaded]);
}

async function loadSample() {
  try {
    const res = await fetch(SAMPLE_URL);
    if (!res.ok) throw new Error(String(res.status));
    const sample = await parseFile('petla-wokol-tatr.gpx', await res.arrayBuffer());
    sample.forEach((t) => (t.sample = true));
    if (!tracks.length) setTracks(sample);
  } catch {
    /* przykład jest opcjonalny */
  }
}

// ---------- kontrolki ----------

function setSegmented(group, value) {
  for (const b of group.querySelectorAll('button')) {
    const on = b.dataset.value === value;
    b.setAttribute('aria-checked', on);
    b.tabIndex = on ? 0 : -1;
  }
}

function bindRadioGroup(group, key, onChange) {
  setSegmented(group, state[key]);
  const pick = (button) => {
    state[key] = button.dataset.value;
    setSegmented(group, state[key]);
    saveSettings();
    onChange();
  };
  group.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pick(b);
  });
  group.addEventListener('keydown', (e) => {
    const buttons = [...group.querySelectorAll('button')];
    const i = buttons.indexOf(document.activeElement);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || i < 0) return;
    e.preventDefault();
    const nextButton = buttons[(i + step + buttons.length) % buttons.length];
    nextButton.focus();
    pick(nextButton);
  });
}

function themeSwatch(t) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.dataset.value = t.id;
  b.title = t.name;
  b.innerHTML = `
    <svg viewBox="0 0 40 52" aria-hidden="true">
      <rect width="40" height="52" fill="${t.paper}"/>
      <rect x="4" y="4" width="32" height="31" fill="${t.land}"/>
      <path d="M4 26c8-3 9 4 17 1s8-9 15-8v16H4z" fill="${t.water}"/>
      <path d="M4 12l32 9M15 4l6 31" fill="none" stroke="${t.road}" stroke-width="1.6"/>
      <path d="M9 30c4-9 9-3 12-10s6-8 10-9" fill="none" stroke="${t.route}" stroke-width="2.2" stroke-linecap="round"/>
      <rect x="4" y="40" width="22" height="3.6" fill="${t.ink}"/>
      <rect x="4" y="46" width="13" height="1.6" fill="${t.muted}"/>
    </svg><span>${t.name}</span>`;
  return b;
}

function syncTextInputs() {
  for (const input of document.querySelectorAll('[data-text]')) {
    const [key, index, field] = input.dataset.text.split('.');
    const value = key === 'stat' ? state.stats[index][field] : state[key];
    if (input.value !== value) input.value = value;
  }
}

function syncRouteColor() {
  $('route-color').value = state.routeColor || themeById(state.theme).route;
  $('route-color-reset').hidden = !state.routeColor;
}

function exportSizeText() {
  if (!layout) return '';
  const [a, b] = layout.mm;
  const px = (mm) => Math.round((mm / 25.4) * state.dpi);
  return `${nf(px(a))} × ${nf(px(b))} px · wydruk ${nf(a / 10, a % 10 ? 1 : 0)} × ${nf(b / 10, b % 10 ? 1 : 0)} cm`;
}

function initControls() {
  $('format').append(...FORMATS.map((f) => new Option(f.name, f.id)));
  $('format').value = state.format;
  // Zmiana kształtu plakatu przestawia okno mapy, więc kadr dopasowujemy od nowa.
  const reframe = () => {
    userFramed = false;
    refresh({ fit: true });
  };
  $('format').addEventListener('change', (e) => {
    state.format = e.target.value;
    saveSettings();
    reframe();
  });

  const button = (item) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.value = item.id;
    b.textContent = item.name;
    return b;
  };
  $('layout').append(...LAYOUTS.map(button));
  $('type').append(...TYPES.map(button));
  $('themes').append(...THEMES.map(themeSwatch));

  bindRadioGroup(document.querySelector('[data-key="orientation"]'), 'orientation', reframe);
  bindRadioGroup($('layout'), 'layout', reframe);
  bindRadioGroup($('type'), 'type', () => loadFonts().then(() => refresh()));
  bindRadioGroup($('themes'), 'theme', () => {
    syncRouteColor();
    refresh({ style: true });
  });

  syncRouteColor();
  $('route-color').addEventListener('input', (e) => {
    state.routeColor = e.target.value;
    syncRouteColor();
    saveSettings();
    refresh({ style: true });
  });
  $('route-color-reset').addEventListener('click', () => {
    state.routeColor = null;
    syncRouteColor();
    saveSettings();
    refresh({ style: true });
  });
  $('route-width').value = state.routeWidth;
  $('route-width').addEventListener('input', (e) => {
    state.routeWidth = Number(e.target.value);
    saveSettings();
    refresh({ style: true });
  });

  for (const box of document.querySelectorAll('input[type="checkbox"][data-key]')) {
    const key = box.dataset.key;
    box.checked = state[key];
    box.addEventListener('change', () => {
      state[key] = box.checked;
      saveSettings();
      syncDisabled();
      if (key === 'view3d') {
        setView3d(box.checked);
        return;
      }
      refresh({ style: ['basemap', 'labels', 'relief', 'markers'].includes(key) });
    });
  }

  // Przełącznik widoku przy samym plakacie – to samo ustawienie co pole „Widok 3D" w panelu.
  $('view-switch').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setView3d(b.dataset.value === '3d');
  });
  $('view-switch').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    setView3d(!state.view3d);
    $('view-switch').querySelector('[aria-checked="true"]').focus();
  });

  // Kamera 3D: suwaki ustawiają kamerę, a kadr dopasowuje się, dopóki nie został ustawiony ręcznie.
  syncCameraInputs();
  for (const key of ['pitch', 'bearing']) {
    $(key).addEventListener('input', (e) => {
      state[key] = Number(e.target.value);
      saveSettings();
      applyCamera();
      refresh({ fit: !userFramed });
    });
  }
  $('exaggeration').addEventListener('input', (e) => {
    state.exaggeration = Number(e.target.value);
    saveSettings();
    refresh({ style: true });
  });

  // Cztery pola statystyk: etykieta + wartość.
  $('stats').append(
    ...state.stats.map((_, i) => {
      const row = document.createElement('div');
      row.className = 'stat-row';
      for (const [field, placeholder] of [['label', 'Etykieta'], ['value', 'Wartość']]) {
        const input = document.createElement('input');
        input.type = 'text';
        input.autocomplete = 'off';
        input.placeholder = placeholder;
        input.dataset.text = `stat.${i}.${field}`;
        input.setAttribute('aria-label', `Statystyka ${i + 1} – ${placeholder.toLowerCase()}`);
        row.append(input);
      }
      return row;
    }),
  );
  document.addEventListener('input', (e) => {
    const path = e.target.dataset?.text;
    if (!path) return;
    const [key, index, field] = path.split('.');
    if (key === 'stat') {
      state.stats[index][field] = e.target.value;
      touched.add(`stat${index}.${field}`);
    } else {
      state[key] = e.target.value;
      touched.add(key);
    }
    textChanged();
  });
  $('reset-texts').addEventListener('click', () => {
    applyAutoTexts(true);
    textChanged();
  });

  $('fit').addEventListener('click', () => {
    userFramed = false;
    refresh({ fit: true });
  });

  $('dpi').value = String(state.dpi);
  $('dpi').addEventListener('change', (e) => {
    state.dpi = Number(e.target.value);
    saveSettings();
    $('export-size').textContent = exportSizeText();
  });
  $('export-png').addEventListener('click', () => runExport('png'));
  $('export-pdf').addEventListener('click', () => runExport('pdf'));

  // Pliki: wybór z dysku i przeciągnij-upuść (na całą stronę).
  $('files').addEventListener('change', (e) => {
    if (e.target.files.length) addFiles([...e.target.files]);
    e.target.value = '';
  });
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    $('drop').classList.add('over');
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    if (--depth <= 0) {
      depth = 0;
      $('drop').classList.remove('over');
    }
  });
  window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $('drop').classList.remove('over');
    addFiles([...e.dataTransfer.files]);
  });

  syncDisabled();
}

function syncDisabled() {
  for (const key of ['labels', 'relief']) {
    const box = document.querySelector(`input[data-key="${key}"]`);
    box.disabled = !state.basemap;
    box.closest('label').classList.toggle('disabled', !state.basemap);
  }
  $('stats').classList.toggle('off', !state.showStats);
  $('view3d-controls').classList.toggle('off', !state.view3d);
  document.querySelector('input[data-key="view3d"]').checked = state.view3d;
  setSegmented($('view-switch'), state.view3d ? '3d' : 'flat');
}

// ---------- eksport ----------

function fileBase() {
  const slug = (state.title || 'plakat')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug || 'plakat'}-${state.format}`;
}

let exporting = false;
async function runExport(kind) {
  if (exporting || !map) return;
  exporting = true;
  const status = $('export-status');
  const buttons = [$('export-png'), $('export-pdf')];
  buttons.forEach((b) => (b.disabled = true));
  status.classList.remove('error');
  status.textContent = state.view3d ? 'Renderuję mapę 3D w pełnej rozdzielczości – to może potrwać dłużej…' : 'Renderuję mapę w pełnej rozdzielczości…';
  try {
    await loadFonts();
    const current = computeLayout(state, colors(), profile());
    const center = map.getCenter();
    const { canvas, pxW, pxH, mapDpi } = await renderPoster({
      state, colors: colors(), layout: current, style: mapStyle(),
      view: { center: [center.lng, center.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() },
      dpi: state.dpi,
    });
    status.textContent = 'Zapisuję plik…';
    const blob = kind === 'pdf' ? await canvasToPdf(canvas, current.mm) : await canvasToBlob(canvas, 'image/png');
    download(blob, `${fileBase()}.${kind}`);
    const note = mapDpi < state.dpi - 5 ? ` Mapa ma ok. ${mapDpi} DPI – to limit karty graficznej tego urządzenia.` : '';
    status.textContent = `Gotowe: ${nf(pxW)} × ${nf(pxH)} px, ${nf(blob.size / 1e6, 1)} MB.${note}`;
  } catch (err) {
    console.error(err);
    status.classList.add('error');
    status.textContent = `Eksport się nie udał: ${err.message}`;
  } finally {
    exporting = false;
    buttons.forEach((b) => (b.disabled = false));
  }
}

// ---------- start ----------

function initMap() {
  layout = computeLayout(state, colors(), profile());
  poster.style.width = `${layout.W}px`;
  poster.style.height = `${layout.H}px`;
  try {
    map = new maplibregl.Map({
      container: 'map',
      style: mapStyle(),
      center: [19.4, 52.1],
      zoom: 5.2,
      attributionControl: false,
      fadeDuration: 0,
      maxPitch: 80,
    });
  } catch (err) {
    console.error(err);
    $('export-status').classList.add('error');
    $('export-status').textContent = 'Ta przeglądarka nie obsługuje WebGL, więc mapa się nie wyświetli.';
    return;
  }
  applyCamera();
  // Ręczna zmiana kadru (zdarzenia wywołane przez użytkownika mają originalEvent).
  map.on('moveend', (e) => {
    if (!e.originalEvent) return;
    userFramed = true;
    if (state.view3d) {
      // Obrót i nachylenie ustawione na mapie wracają do suwaków.
      state.pitch = Math.round(map.getPitch());
      state.bearing = Math.round(map.getBearing());
      syncCameraInputs();
      saveSettings();
    }
  });
  let warned = false;
  map.on('error', (e) => {
    console.warn(e.error || e);
    if (warned) return;
    warned = true;
    $('file-status').textContent = 'Nie udało się pobrać części mapy – sprawdź połączenie z internetem.';
    $('file-status').classList.add('error');
  });
  window.plakat = { map, state }; // przydatne przy debugowaniu w konsoli
}

initControls();
initMap();
new ResizeObserver(() => refresh()).observe(stage);
loadFonts().then(() => refresh({ fit: true }));
document.fonts?.addEventListener?.('loadingdone', () => refresh());
loadSample();
