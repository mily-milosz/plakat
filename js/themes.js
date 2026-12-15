// Motywy kolorystyczne plakatu oraz styl mapy (MapLibre) budowany z kolorów motywu.
// Kafelki wektorowe: OpenFreeMap (schemat OpenMapTiles, dane © OpenStreetMap).

export const THEMES = [
  {
    id: 'papier', name: 'Papier',
    paper: '#f4eee1', ink: '#1d1a16', muted: '#7b7265',
    land: '#efe7d5', water: '#bfd0cd', green: '#dcdcbb', road: '#fffdf7', roadEdge: '#d3c8b0',
    path: '#b9ad94', building: '#e2d8c2', label: '#5e564a', route: '#d8432a', dark: false,
  },
  {
    id: 'atrament', name: 'Atrament',
    paper: '#ffffff', ink: '#111111', muted: '#777777',
    land: '#ffffff', water: '#dfe3e6', green: '#f1f2ee', road: '#c9c9c9', roadEdge: '#ffffff',
    path: '#cfcfcf', building: '#ececec', label: '#555555', route: '#111111', dark: false,
  },
  {
    id: 'noc', name: 'Noc',
    paper: '#0f1720', ink: '#f1ece0', muted: '#8493a3',
    land: '#131d28', water: '#0a1016', green: '#16252a', road: '#33465a', roadEdge: '#131d28',
    path: '#2a3a4b', building: '#1a2733', label: '#8ea0b3', route: '#ffc53d', dark: true,
  },
  {
    id: 'las', name: 'Las',
    paper: '#1c382d', ink: '#f1e9d6', muted: '#9db3a2',
    land: '#213f33', water: '#14291f', green: '#1b4534', road: '#40654f', roadEdge: '#213f33',
    path: '#36584a', building: '#27483a', label: '#a9c0ae', route: '#f2b84b', dark: true,
  },
  {
    id: 'terakota', name: 'Terakota',
    paper: '#f1e2d0', ink: '#3b1c10', muted: '#94705c',
    land: '#ecd9c3', water: '#a8c3c0', green: '#dbd0a8', road: '#fbf1e3', roadEdge: '#d6bb9f',
    path: '#c5a688', building: '#e2cab0', label: '#7a5440', route: '#a7331a', dark: false,
  },
  {
    id: 'lodowiec', name: 'Lodowiec',
    paper: '#eef2f4', ink: '#12273a', muted: '#6c8191',
    land: '#e3eaee', water: '#aec7d6', green: '#d3e2da', road: '#ffffff', roadEdge: '#c3d0d8',
    path: '#a9bac6', building: '#d5dee4', label: '#4f6577', route: '#e4502a', dark: false,
  },
  {
    id: 'neon', name: 'Neon',
    paper: '#0b0b10', ink: '#f4f4f6', muted: '#8a8a99',
    land: '#0e0e14', water: '#17171f', green: '#11131a', road: '#2d2d3a', roadEdge: '#0e0e14',
    path: '#25252f', building: '#15151c', label: '#8a8a99', route: '#ff3d81', dark: true,
  },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

const TILES = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

// Polska nazwa, jeśli jest; w przeciwnym razie zapis łaciński albo lokalny.
const NAME = ['coalesce', ['get', 'name:pl'], ['get', 'name:latin'], ['get', 'name']];

const width = (stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops.flat()];
const classIn = (...classes) => ['match', ['get', 'class'], classes, true, false];
const notTunnel = ['!=', ['get', 'brunnel'], 'tunnel'];

function roadLayers(t) {
  // [id, klasy, minzoom, szerokości wg zoomu]
  const defs = [
    ['minor', ['minor', 'service'], 11, [[11, 0.35], [13, 0.9], [14, 1.7], [18, 12]]],
    ['tertiary', ['tertiary'], 9, [[9, 0.4], [12, 1.1], [14, 2.4], [18, 16]]],
    ['secondary', ['secondary'], 8, [[8, 0.5], [12, 1.5], [14, 3], [18, 18]]],
    ['primary', ['primary'], 6, [[6, 0.5], [10, 1.3], [12, 2.1], [14, 3.8], [18, 22]]],
    ['trunk', ['trunk'], 5, [[5, 0.6], [10, 1.6], [12, 2.5], [14, 4.4], [18, 24]]],
    ['motorway', ['motorway'], 4, [[4, 0.6], [10, 2], [12, 3], [14, 5], [18, 26]]],
  ];
  const line = { 'line-cap': 'round', 'line-join': 'round' };
  const layers = [
    {
      id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12,
      filter: ['all', classIn('path', 'track'), notTunnel],
      layout: line,
      paint: { 'line-color': t.path, 'line-width': width([[12, 0.4], [15, 1], [18, 3]]), 'line-dasharray': [2.5, 1.5] },
    },
  ];
  // Najpierw wszystkie obrysy, potem wypełnienia – skrzyżowania zlewają się wtedy w całość.
  for (const [id, classes, minzoom, stops] of defs) {
    layers.push({
      id: `road-${id}-edge`, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: Math.max(minzoom, 9),
      filter: ['all', classIn(...classes), notTunnel],
      layout: line,
      paint: { 'line-color': t.roadEdge, 'line-width': width(stops.map(([z, w]) => [z, w + Math.max(0.8, w * 0.35)])) },
    });
  }
  layers.push({
    id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 9,
    filter: ['all', classIn('rail'), notTunnel],
    paint: { 'line-color': t.path, 'line-width': width([[9, 0.4], [14, 1], [18, 3]]) },
  });
  for (const [id, classes, minzoom, stops] of defs) {
    layers.push({
      id: `road-${id}`, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom,
      filter: ['all', classIn(...classes), notTunnel],
      layout: line,
      paint: { 'line-color': t.road, 'line-width': width(stops) },
    });
  }
  return layers;
}

function labelLayers(t, area) {
  const halo = { 'text-halo-color': t.land, 'text-halo-width': 1.4, 'text-halo-blur': 0.4 };
  const layers = [
    {
      id: 'label-water', type: 'symbol', source: 'omt', 'source-layer': 'water_name',
      filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 11, 'text-max-width': 6, 'text-letter-spacing': 0.06 },
      paint: { 'text-color': t.label, 'text-opacity': 0.75, ...halo, 'text-halo-color': t.water },
    },
    {
      id: 'label-peak', type: 'symbol', source: 'omt', 'source-layer': 'mountain_peak', minzoom: 9,
      filter: ['<=', ['coalesce', ['get', 'rank'], 9], 2],
      layout: {
        'text-field': ['format', NAME, {}, '\n', {}, ['concat', ['to-string', ['get', 'ele']], ' m'], { 'font-scale': 0.85 }],
        'text-font': ['Noto Sans Italic'], 'text-size': 10.5, 'text-max-width': 8, 'text-padding': 8,
      },
      paint: { 'text-color': t.label, ...halo },
    },
    {
      id: 'label-village', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 10,
      filter: classIn('village', 'suburb', 'hamlet'),
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-max-width': 7, 'text-padding': 6 },
      paint: { 'text-color': t.label, 'text-opacity': 0.85, ...halo },
    },
    {
      id: 'label-town', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 6,
      filter: classIn('town'),
      layout: {
        'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-max-width': 7, 'text-padding': 6,
        'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10, 12, 13],
      },
      paint: { 'text-color': t.label, ...halo },
    },
    {
      id: 'label-city', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 3,
      filter: classIn('city'),
      layout: {
        'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-max-width': 7, 'text-padding': 6,
        'text-transform': 'uppercase', 'text-letter-spacing': 0.12,
        'text-size': ['interpolate', ['linear'], ['zoom'], 4, 9.5, 12, 13.5],
      },
      paint: { 'text-color': t.label, ...halo },
    },
  ];
  // W widoku 3D kamera sięga po horyzont – nazwy zostają tylko w okolicy trasy.
  if (area) for (const layer of layers) layer.filter = ['all', layer.filter, ['within', area]];
  return layers;
}

/**
 * Buduje kompletny styl mapy. Trasa jest częścią stylu, więc jeden `setStyle`
 * odświeża wszystko naraz – i dokładnie ten sam styl trafia do eksportu.
 */
export function buildStyle(theme, opts) {
  const t = theme;
  const routeColor = opts.routeColor || t.route;
  const w = opts.routeWidth;
  const sources = {
    route: { type: 'geojson', data: opts.geojson.route },
    ends: { type: 'geojson', data: opts.geojson.ends },
  };
  const layers = [{ id: 'land', type: 'background', paint: { 'background-color': t.land } }];

  if (opts.basemap) {
    sources.omt = {
      type: 'vector', url: TILES,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://openfreemap.org">OpenFreeMap</a>',
    };
    layers.push(
      {
        id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park',
        paint: { 'fill-color': t.green, 'fill-opacity': 0.55 },
      },
      {
        id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: classIn('wood'),
        paint: { 'fill-color': t.green, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.55, 12, 0.9] },
      },
    );
    if (opts.relief) {
      sources.dem = { type: 'raster-dem', tiles: [TERRAIN], tileSize: 256, maxzoom: 13, encoding: 'terrarium' };
      layers.push({
        id: 'relief', type: 'hillshade', source: 'dem',
        paint: {
          // W widoku 3D cieniowanie niesie cały efekt głębi, więc jest mocniejsze.
          'hillshade-exaggeration': (t.dark ? 0.42 : 0.26) + (opts.view3d ? 0.14 : 0),
          'hillshade-shadow-color': t.dark ? '#000000' : t.label,
          'hillshade-highlight-color': t.dark ? t.road : '#ffffff',
          'hillshade-accent-color': t.dark ? '#000000' : t.label,
        },
      });
    }
    layers.push(
      {
        id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway',
        filter: notTunnel,
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': t.water, 'line-width': width([[8, 0.5], [12, 1.2], [16, 4]]) },
      },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', filter: notTunnel, paint: { 'fill-color': t.water } },
      ...(opts.view3d ? [] : [{
        id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13,
        paint: { 'fill-color': t.building, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 1] },
      }]),
      ...roadLayers(t),
      {
        id: 'border', type: 'line', source: 'omt', 'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': t.label, 'line-opacity': 0.55, 'line-width': 1, 'line-dasharray': [4, 2, 1, 2] },
      },
    );
  }

  layers.push(
    {
      id: 'route-edge', type: 'line', source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': t.land, 'line-width': w + 2.4, 'line-opacity': 0.9 },
    },
    {
      id: 'route', type: 'line', source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': routeColor, 'line-width': w },
    },
  );

  if (opts.basemap && opts.view3d) {
    // Bryły budynków – po trasie, żeby wszystkie warstwy „kładzione" na teren tworzyły jedną teksturę.
    layers.push({
      id: 'building-3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13,
      paint: {
        'fill-extrusion-color': t.building,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 0.92],
      },
    });
  }

  if (opts.basemap && opts.labels) {
    layers.push(...labelLayers(t, opts.view3d ? opts.labelArea : null));
  }

  if (opts.markers) {
    const r = Math.max(3.2, w * 1.25);
    layers.push(
      {
        id: 'ends-stage', type: 'circle', source: 'ends', filter: ['==', ['get', 'kind'], 'stage'],
        paint: { 'circle-radius': r * 0.8, 'circle-color': t.land, 'circle-stroke-color': routeColor, 'circle-stroke-width': r * 0.45 },
      },
      {
        id: 'ends-finish', type: 'circle', source: 'ends', filter: ['==', ['get', 'kind'], 'finish'],
        paint: { 'circle-radius': r, 'circle-color': routeColor, 'circle-stroke-color': t.land, 'circle-stroke-width': r * 0.45 },
      },
      {
        id: 'ends-start', type: 'circle', source: 'ends', filter: ['==', ['get', 'kind'], 'start'],
        paint: { 'circle-radius': r, 'circle-color': t.land, 'circle-stroke-color': routeColor, 'circle-stroke-width': r * 0.55 },
      },
    );
  }

  const style = { version: 8, glyphs: GLYPHS, sources, layers };
  if (opts.view3d) {
    // Osobne źródło wysokości dla siatki terenu (to samo co dla cieniowania pogarsza jakość obu).
    sources.dem3d = { type: 'raster-dem', tiles: [TERRAIN], tileSize: 256, maxzoom: 13, encoding: 'terrarium' };
    style.terrain = { source: 'dem3d', exaggeration: opts.exaggeration };
    // Daleki plan i niebo rozpływają się w kolorze papieru.
    style.sky = {
      'sky-color': t.paper, 'horizon-color': t.paper, 'fog-color': t.paper,
      'sky-horizon-blend': 1, 'horizon-fog-blend': 1, 'fog-ground-blend': 0.55, 'atmosphere-blend': 0,
    };
  }
  return style;
}
