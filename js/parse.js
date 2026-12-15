// Wczytywanie tras (GPX, TCX, KML, FIT) i liczenie statystyk.
// Każda trasa to { name, points: [{ lat, lon, ele|null, time|null (ms) }] }.

const R_EARTH = 6371008.8;
const RAD = Math.PI / 180;

export function haversine(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
}

const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const validPoint = (lat, lon) =>
  lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

const all = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
const first = (node, tag) => node.getElementsByTagNameNS('*', tag)[0] || null;
const text = (node, tag) => {
  const el = node && first(node, tag);
  return el ? el.textContent.trim() : '';
};

function parseXml(source) {
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Plik nie jest poprawnym XML-em.');
  return doc;
}

function parseGpx(doc, fallbackName) {
  const tracks = [];
  const docName = text(first(doc, 'metadata'), 'name');
  const read = (nodes) =>
    nodes
      .map((p) => {
        const lat = num(p.getAttribute('lat'));
        const lon = num(p.getAttribute('lon'));
        if (!validPoint(lat, lon)) return null;
        const t = Date.parse(text(p, 'time'));
        return { lat, lon, ele: num(text(p, 'ele')), time: Number.isFinite(t) ? t : null };
      })
      .filter(Boolean);
  for (const trk of all(doc, 'trk')) {
    const points = read(all(trk, 'trkpt'));
    if (points.length > 1) tracks.push({ name: directName(trk) || docName || fallbackName, points });
  }
  if (!tracks.length) {
    for (const rte of all(doc, 'rte')) {
      const points = read(all(rte, 'rtept'));
      if (points.length > 1) tracks.push({ name: directName(rte) || docName || fallbackName, points });
    }
  }
  return tracks;
}

function directName(node) {
  for (const child of node.children) if (child.localName === 'name') return child.textContent.trim();
  return '';
}

function parseTcx(doc, fallbackName) {
  const tracks = [];
  const containers = all(doc, 'Activity').concat(all(doc, 'Course'));
  for (const act of containers.length ? containers : [doc.documentElement]) {
    const points = all(act, 'Trackpoint')
      .map((p) => {
        const lat = num(text(p, 'LatitudeDegrees'));
        const lon = num(text(p, 'LongitudeDegrees'));
        if (!validPoint(lat, lon)) return null;
        const t = Date.parse(text(p, 'Time'));
        return { lat, lon, ele: num(text(p, 'AltitudeMeters')), time: Number.isFinite(t) ? t : null };
      })
      .filter(Boolean);
    if (points.length > 1) tracks.push({ name: directName(act) || fallbackName, points });
  }
  return tracks;
}

function parseKml(doc, fallbackName) {
  const tracks = [];
  const nameOf = (node) => {
    for (let n = node; n && n.nodeType === 1; n = n.parentNode) {
      if (n.localName === 'Placemark') return directName(n);
    }
    return '';
  };
  for (const line of all(doc, 'LineString')) {
    const points = text(line, 'coordinates')
      .split(/\s+/)
      .map((tuple) => {
        const [lon, lat, ele] = tuple.split(',').map(num);
        return validPoint(lat, lon) ? { lat, lon, ele: ele ?? null, time: null } : null;
      })
      .filter(Boolean);
    if (points.length > 1) tracks.push({ name: nameOf(line) || fallbackName, points });
  }
  for (const trk of all(doc, 'Track')) {
    const whens = all(trk, 'when').map((w) => Date.parse(w.textContent.trim()));
    const points = all(trk, 'coord')
      .map((c, i) => {
        const [lon, lat, ele] = c.textContent.trim().split(/\s+/).map(num);
        if (!validPoint(lat, lon)) return null;
        return { lat, lon, ele: ele ?? null, time: Number.isFinite(whens[i]) ? whens[i] : null };
      })
      .filter(Boolean);
    if (points.length > 1) tracks.push({ name: nameOf(trk) || fallbackName, points });
  }
  return tracks;
}

// Minimalny czytnik FIT: interesują nas tylko komunikaty „record" (nr 20).
const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z
const SEMICIRCLE = 180 / 2 ** 31;

function parseFit(buffer, fallbackName) {
  const view = new DataView(buffer);
  const headerSize = view.getUint8(0);
  const magic = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (magic !== '.FIT') throw new Error('To nie jest plik FIT.');
  const end = Math.min(view.byteLength, headerSize + view.getUint32(4, true));
  const defs = new Map();
  const points = [];
  let lastTime = null;
  let pos = headerSize;

  const readRecord = (def, at, compressedOffset) => {
    let lat = null, lon = null, ele = null, eleEnhanced = null, time = null;
    let p = at;
    for (const f of def.fields) {
      if (f.size === 4 && (f.num === 0 || f.num === 1)) {
        const v = view.getInt32(p, def.little);
        if (v !== 0x7fffffff) f.num === 0 ? (lat = v * SEMICIRCLE) : (lon = v * SEMICIRCLE);
      } else if (f.num === 2 && f.size === 2) {
        const v = view.getUint16(p, def.little);
        if (v !== 0xffff) ele = v / 5 - 500;
      } else if (f.num === 78 && f.size === 4) {
        const v = view.getUint32(p, def.little);
        if (v !== 0xffffffff) eleEnhanced = v / 5 - 500;
      } else if (f.num === 253 && f.size === 4) {
        const v = view.getUint32(p, def.little);
        if (v !== 0xffffffff) time = v;
      }
      p += f.size;
    }
    if (time != null) lastTime = time;
    else if (compressedOffset != null && lastTime != null) {
      // Skompresowany nagłówek niesie 5 najmłodszych bitów znacznika czasu.
      let t = (lastTime & ~31) | compressedOffset;
      if (t < lastTime) t += 32;
      lastTime = time = t;
    }
    if (def.global === 20 && validPoint(lat, lon)) {
      points.push({ lat, lon, ele: eleEnhanced ?? ele, time: time != null ? (time + FIT_EPOCH) * 1000 : null });
    }
  };

  while (pos < end) {
    const header = view.getUint8(pos++);
    if (header & 0x80) {
      const def = defs.get((header >> 5) & 3);
      if (!def) throw new Error('Uszkodzony plik FIT.');
      readRecord(def, pos, header & 31);
      pos += def.size;
    } else if (header & 0x40) {
      const little = view.getUint8(pos + 1) === 0;
      const global = view.getUint16(pos + 2, little);
      const count = view.getUint8(pos + 4);
      pos += 5;
      const fields = [];
      let size = 0;
      for (let i = 0; i < count; i++, pos += 3) {
        const f = { num: view.getUint8(pos), size: view.getUint8(pos + 1) };
        fields.push(f);
        size += f.size;
      }
      if (header & 0x20) {
        const devCount = view.getUint8(pos++);
        for (let i = 0; i < devCount; i++, pos += 3) size += view.getUint8(pos + 1);
      }
      defs.set(header & 15, { little, global, fields, size });
    } else {
      const def = defs.get(header & 15);
      if (!def) throw new Error('Uszkodzony plik FIT.');
      readRecord(def, pos, null);
      pos += def.size;
    }
  }
  return points.length > 1 ? [{ name: fallbackName, points }] : [];
}

function gunzip(buffer) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Ta przeglądarka nie rozpakuje pliku .gz.');
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** Zwraca listę tras z jednego pliku (plik może zawierać kilka śladów). */
export async function parseFile(name, buffer) {
  let fileName = name;
  let bytes = new Uint8Array(buffer);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    buffer = await gunzip(buffer);
    bytes = new Uint8Array(buffer);
    fileName = fileName.replace(/\.gz$/i, '');
  }
  const fallbackName = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const isFit = bytes.length > 12 && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === '.FIT';
  let tracks;
  if (isFit) {
    tracks = parseFit(buffer, fallbackName);
  } else {
    let doc;
    try {
      doc = parseXml(new TextDecoder().decode(bytes));
    } catch (err) {
      if (/\.(gpx|tcx|kml)$/i.test(fileName)) throw err;
      throw new Error('Nieobsługiwany format – użyj GPX, TCX, KML albo FIT.');
    }
    const root = doc.documentElement.localName.toLowerCase();
    if (root === 'gpx') tracks = parseGpx(doc, fallbackName);
    else if (root === 'trainingcenterdatabase') tracks = parseTcx(doc, fallbackName);
    else if (root === 'kml') tracks = parseKml(doc, fallbackName);
    else throw new Error('Nieobsługiwany format – użyj GPX, TCX, KML albo FIT.');
  }
  if (!tracks.length) throw new Error('W pliku nie ma śladu z pozycjami GPS.');
  return tracks;
}

function trackDistances(points) {
  const d = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) d[i] = d[i - 1] + haversine(points[i - 1], points[i]);
  return d;
}

// Wygładzanie wysokości średnią w oknie ~120 m: surowe dane z GPS/barometru zawyżają przewyższenie.
function smoothElevation(points, dist, window = 60) {
  const out = new Float64Array(points.length);
  let lo = 0, hi = 0, sum = 0, n = 0;
  for (let i = 0; i < points.length; i++) {
    while (hi < points.length && dist[hi] <= dist[i] + window) { sum += points[hi].ele; n++; hi++; }
    while (dist[lo] < dist[i] - window) { sum -= points[lo].ele; n--; lo++; }
    out[i] = sum / n;
  }
  return out;
}

// Wysokości trasy z uzupełnionymi pojedynczymi brakami; null, gdy danych jest za mało.
function elevations(points) {
  let known = 0;
  for (const p of points) if (p.ele != null) known++;
  if (known < points.length * 0.8) return null;
  if (known === points.length) return points;
  const filled = points.map((p) => ({ ...p }));
  let last = filled.find((p) => p.ele != null).ele;
  for (const p of filled) {
    if (p.ele == null) p.ele = last;
    else last = p.ele;
  }
  return filled;
}

/** Statystyki łączne dla wszystkich etapów + profil wysokości (maks. `samples` próbek). */
export function computeStats(tracks, samples = 360) {
  let distance = 0, timedDistance = 0, gain = 0, loss = 0, moving = 0, elapsed = 0;
  let minEle = Infinity, maxEle = -Infinity, start = null;
  let hasTime = false;
  // Przewyższenie i profil mają sens tylko wtedy, gdy każdy etap ma dane o wysokości.
  const withEle = tracks.map((t) => elevations(t.points));
  const hasEle = tracks.length > 0 && withEle.every(Boolean);
  const profile = []; // [km od startu, wysokość]
  const breaks = []; // km, na których zaczynają się kolejne etapy

  tracks.forEach((track, index) => {
    const pts = track.points;
    const dist = trackDistances(pts);
    const total = dist[dist.length - 1];
    if (distance > 0) breaks.push(distance / 1000);

    if (hasEle) {
      const ele = smoothElevation(withEle[index], dist);
      let ref = ele[0];
      for (let i = 0; i < ele.length; i++) {
        if (ele[i] < minEle) minEle = ele[i];
        if (ele[i] > maxEle) maxEle = ele[i];
        const diff = ele[i] - ref;
        if (diff >= 2) { gain += diff; ref = ele[i]; }
        else if (diff <= -2) { loss -= diff; ref = ele[i]; }
      }
      const step = Math.max(1, Math.floor(pts.length / samples));
      for (let i = 0; i < pts.length; i += step) profile.push([(distance + dist[i]) / 1000, ele[i]]);
      profile.push([(distance + total) / 1000, ele[ele.length - 1]]);
    }

    const t0 = pts[0].time, t1 = pts[pts.length - 1].time;
    if (t0 != null && t1 != null && t1 > t0) {
      hasTime = true;
      timedDistance += total;
      if (start == null || t0 < start) start = t0;
      elapsed += (t1 - t0) / 1000;
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].time == null || pts[i - 1].time == null) continue;
        const dt = (pts[i].time - pts[i - 1].time) / 1000;
        if (dt <= 0) continue;
        const speed = (dist[i] - dist[i - 1]) / dt;
        // Postój = brak ruchu albo długa przerwa w zapisie.
        if (speed > 0.4 && dt < 300) moving += dt;
      }
    }
    distance += total;
  });

  return {
    distance, // m
    timedDistance, // m – tylko etapy z zapisanym czasem (do liczenia prędkości)
    gain: hasEle ? gain : null,
    loss: hasEle ? loss : null,
    minEle: hasEle ? minEle : null,
    maxEle: hasEle ? maxEle : null,
    moving: hasTime ? moving : null, // s
    elapsed: hasTime ? elapsed : null,
    start: hasTime ? start : null,
    profile: hasEle ? profile : [],
    breaks,
  };
}

export function bounds(tracks) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const t of tracks) for (const p of t.points) {
    if (p.lon < w) w = p.lon;
    if (p.lon > e) e = p.lon;
    if (p.lat < s) s = p.lat;
    if (p.lat > n) n = p.lat;
  }
  return [[w, s], [e, n]];
}

/** Linie do warstwy mapy; bardzo gęste ślady są przerzedzane, żeby mapa pozostała płynna. */
export function toGeoJson(tracks, maxPoints = 40000) {
  const total = tracks.reduce((sum, t) => sum + t.points.length, 0);
  const step = Math.max(1, Math.ceil(total / maxPoints));
  const lines = [], ends = [];
  tracks.forEach((t, i) => {
    const coords = [];
    for (let k = 0; k < t.points.length; k += step) coords.push([t.points[k].lon, t.points[k].lat]);
    const last = t.points[t.points.length - 1];
    if (coords[coords.length - 1][0] !== last.lon || coords[coords.length - 1][1] !== last.lat) coords.push([last.lon, last.lat]);
    lines.push({ type: 'Feature', properties: { stage: i }, geometry: { type: 'LineString', coordinates: coords } });
    ends.push({ type: 'Feature', properties: { kind: i === 0 ? 'start' : 'stage' }, geometry: { type: 'Point', coordinates: coords[0] } });
    if (i === tracks.length - 1) {
      ends.push({ type: 'Feature', properties: { kind: 'finish' }, geometry: { type: 'Point', coordinates: coords[coords.length - 1] } });
    }
  });
  return {
    route: { type: 'FeatureCollection', features: lines },
    ends: { type: 'FeatureCollection', features: ends },
  };
}
