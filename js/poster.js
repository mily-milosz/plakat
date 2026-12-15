// Geometria plakatu i rysowanie wszystkiego, co nie jest mapą: papier z „oknem" na mapę,
// tytuł, statystyki, profil wysokości. Ta sama funkcja rysuje podgląd i plik do druku,
// więc eksport zawsze zgadza się z tym, co widać na ekranie.

export const SHORT_SIDE = 800; // krótszy bok plakatu w jednostkach projektu (= piksele CSS mapy)

export const FORMATS = [
  { id: 'a4', name: 'A4 · 21 × 29,7 cm', mm: [210, 297] },
  { id: 'a3', name: 'A3 · 29,7 × 42 cm', mm: [297, 420] },
  { id: 'a2', name: 'A2 · 42 × 59,4 cm', mm: [420, 594] },
  { id: '30x40', name: '30 × 40 cm', mm: [300, 400] },
  { id: '40x50', name: '40 × 50 cm', mm: [400, 500] },
  { id: '50x70', name: '50 × 70 cm', mm: [500, 700] },
  { id: '50x50', name: 'Kwadrat · 50 × 50 cm', mm: [500, 500] },
];

export const LAYOUTS = [
  { id: 'classic', name: 'Klasyczny' },
  { id: 'full', name: 'Pełny kadr' },
  { id: 'circle', name: 'Koło' },
];

export const TYPES = [
  {
    id: 'grotesk', name: 'Grotesk',
    title: { family: 'Archivo', weight: 900, upper: true, tracking: -0.012, leading: 0.94 },
    text: { family: 'Archivo', weight: 500 },
    value: { family: 'Archivo', weight: 700 },
    label: { family: 'JetBrains Mono', weight: 500 },
  },
  {
    id: 'szeryf', name: 'Szeryf',
    title: { family: 'Fraunces', weight: 600, upper: false, tracking: -0.01, leading: 1.02 },
    text: { family: 'Fraunces', weight: 400, italic: true },
    value: { family: 'Fraunces', weight: 600 },
    label: { family: 'Archivo', weight: 500 },
  },
  {
    id: 'geo', name: 'Geometryczny',
    title: { family: 'Space Grotesk', weight: 700, upper: false, tracking: -0.03, leading: 0.98 },
    text: { family: 'Space Grotesk', weight: 400 },
    value: { family: 'Space Grotesk', weight: 500 },
    label: { family: 'Space Grotesk', weight: 500 },
  },
  {
    id: 'mono', name: 'Mono',
    title: { family: 'JetBrains Mono', weight: 700, upper: true, tracking: -0.02, leading: 1.04 },
    text: { family: 'JetBrains Mono', weight: 400 },
    value: { family: 'JetBrains Mono', weight: 500 },
    label: { family: 'JetBrains Mono', weight: 400 },
  },
];

export const byId = (list, id) => list.find((x) => x.id === id) || list[0];

export function posterSize(state) {
  let [a, b] = byId(FORMATS, state.format).mm;
  if (state.orientation === 'landscape') [a, b] = [b, a];
  const k = SHORT_SIDE / Math.min(a, b);
  return { w: Math.round(a * k), h: Math.round(b * k), mm: [a, b] };
}

const fontOf = (f, size) => `${f.italic ? 'italic ' : ''}${f.weight} ${size}px "${f.family}", sans-serif`;

/** Fonty, które trzeba mieć wczytane przed pomiarem i rysowaniem tekstu na canvasie. */
export function fontsFor(state) {
  const type = byId(TYPES, state.type);
  const sample = [state.title, state.subtitle, ...state.stats.flatMap((s) => [s.label, s.value]), '0123456789 m n.p.m. ©'].join(' ');
  return [type.title, type.text, type.value, type.label].map((f) => [fontOf(f, 20), sample + sample.toUpperCase()]);
}

function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// Tekst z ręcznym światłem międzyliterowym (ctx.letterSpacing nie wszędzie działa).
function trackedWidth(ctx, str, tracking) {
  if (!tracking) return ctx.measureText(str).width;
  let w = 0;
  for (const ch of str) w += ctx.measureText(ch).width + tracking;
  return w - tracking;
}
function drawTracked(ctx, str, x, y, tracking, align = 'left') {
  if (!tracking) {
    ctx.textAlign = align;
    ctx.fillText(str, x, y);
    return;
  }
  const total = trackedWidth(ctx, str, tracking);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  for (const ch of str) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + tracking;
  }
}

// Podział słów na n wierszy tak, by najdłuższy wiersz był jak najkrótszy.
function balancedLines(words, n, measure) {
  if (n <= 1 || words.length <= 1) return [words.join(' ')];
  let best = null;
  const walk = (start, left, acc) => {
    if (left === 1) {
      const lines = [...acc, words.slice(start).join(' ')];
      const worst = Math.max(...lines.map(measure));
      if (!best || worst < best.worst) best = { lines, worst };
      return;
    }
    for (let end = start + 1; end <= words.length - (left - 1); end++) {
      walk(end, left - 1, [...acc, words.slice(start, end).join(' ')]);
    }
  };
  walk(0, Math.min(n, words.length), []);
  return best.lines;
}

function wrapGreedy(ctx, str, maxWidth, maxLines) {
  const words = str.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

/**
 * Układa blok tekstowy o zadanej szerokości. Zwraca jego wysokość i funkcję rysującą.
 * `narrow` = wąska kolumna obok mapy (plakat poziomy).
 */
function buildTextBlock(ctx, state, colors, width, { align, narrow, profile }) {
  const type = byId(TYPES, state.type);
  const parts = []; // { h, gap (odstęp przed), draw(ctx, x, y) }
  const anchor = (x) => (align === 'center' ? x + width / 2 : x);

  const titleText = (type.title.upper ? state.title.toUpperCase() : state.title).trim();
  if (titleText) {
    const maxSize = narrow ? 58 : 92;
    const minSize = narrow ? 30 : 46;
    const words = titleText.split(/\s+/);
    const widthAt = (str, size) => {
      ctx.font = fontOf(type.title, size);
      return trackedWidth(ctx, str, type.title.tracking * size);
    };
    let chosen = null;
    for (let n = 1; n <= Math.min(narrow ? 4 : 3, words.length); n++) {
      const lines = balancedLines(words, n, (s) => widthAt(s, 100));
      const widest = Math.max(...lines.map((s) => widthAt(s, 100)));
      const size = Math.min(maxSize, (width / widest) * 100);
      chosen = { lines, size };
      if (size >= minSize) break;
    }
    const { lines, size } = chosen;
    const lineH = size * type.title.leading;
    parts.push({
      h: lineH * lines.length, gap: 0,
      draw(c, x, y) {
        c.font = fontOf(type.title, size);
        c.fillStyle = colors.ink;
        c.textBaseline = 'alphabetic';
        lines.forEach((line, i) => drawTracked(c, line, anchor(x), y + lineH * i + size * 0.8, type.title.tracking * size, align));
      },
    });
  }

  const subtitle = state.subtitle.trim();
  if (subtitle) {
    const size = narrow ? 15 : 17;
    ctx.font = fontOf(type.text, size);
    const lines = wrapGreedy(ctx, subtitle, width, 2);
    const lineH = size * 1.35;
    parts.push({
      h: lineH * lines.length, gap: titleText ? (narrow ? 10 : 12) : 0,
      draw(c, x, y) {
        c.font = fontOf(type.text, size);
        c.fillStyle = rgba(colors.ink, 0.78);
        c.textBaseline = 'alphabetic';
        c.textAlign = align;
        lines.forEach((line, i) => c.fillText(line, anchor(x), y + lineH * i + size));
      },
    });
  }

  const stats = state.showStats ? state.stats.filter((s) => s.value.trim()) : [];
  if (stats.length) {
    const cols = narrow ? Math.min(2, stats.length) : stats.length;
    const rows = Math.ceil(stats.length / cols);
    const cellW = width / cols;
    const valueSize = narrow ? 22 : 26;
    const labelSize = 9;
    const rowH = valueSize + labelSize + 20;
    parts.push({
      h: 14 + rows * rowH - 6, gap: parts.length ? (narrow ? 22 : 24) : 0,
      draw(c, x, y) {
        c.fillStyle = rgba(colors.ink, 0.9);
        c.fillRect(x, y, width, 1.2);
        stats.forEach((s, i) => {
          const col = i % cols, row = Math.floor(i / cols);
          const cx = align === 'center' ? x + cellW * (col + 0.5) : x + cellW * col;
          const top = y + 14 + row * rowH;
          let size = valueSize;
          c.font = fontOf(type.value, size);
          const vw = c.measureText(s.value).width;
          if (vw > cellW - 10) {
            size *= (cellW - 10) / vw;
            c.font = fontOf(type.value, size);
          }
          c.fillStyle = colors.ink;
          c.textBaseline = 'alphabetic';
          c.textAlign = align;
          c.fillText(s.value, cx, top + valueSize * 0.86);
          c.font = fontOf(type.label, labelSize);
          c.fillStyle = colors.muted;
          drawTracked(c, s.label.toUpperCase(), cx, top + valueSize + labelSize + 7, labelSize * 0.14, align);
        });
      },
    });
  }

  if (state.showProfile && profile && profile.points.length > 2) {
    const h = narrow ? 64 : 70;
    parts.push({
      h, gap: parts.length ? 22 : 0,
      draw(c, x, y) {
        drawProfile(c, profile, colors, type, x, y, width, h);
      },
    });
  }

  let height = 0;
  for (const p of parts) height += p.gap + p.h;
  return {
    height,
    draw(c, x, y) {
      let cy = y;
      for (const p of parts) {
        cy += p.gap;
        p.draw(c, x, cy);
        cy += p.h;
      }
    },
  };
}

const formatMeters = (m) => `${Math.round(m).toLocaleString('pl-PL').replace(/ /g, ' ')} m n.p.m.`;

function drawProfile(c, profile, colors, type, x, y, w, h) {
  const pts = profile.points;
  const labelSize = 8;
  const top = y + labelSize + 9; // miejsce na podpis najwyższego punktu
  const base = y + h;
  const maxKm = pts[pts.length - 1][0] || 1;
  let lo = Infinity, hi = -Infinity, peak = pts[0];
  for (const p of pts) {
    if (p[1] < lo) lo = p[1];
    if (p[1] > hi) { hi = p[1]; peak = p; }
  }
  const span = Math.max(hi - lo, 20);
  const floor = lo - span * 0.22;
  const px = (km) => x + (km / maxKm) * w;
  const py = (ele) => base - ((ele - floor) / (hi - floor)) * (base - top);

  c.beginPath();
  c.moveTo(px(0), base);
  for (const p of pts) c.lineTo(px(p[0]), py(p[1]));
  c.lineTo(px(maxKm), base);
  c.closePath();
  const fill = c.createLinearGradient(0, top, 0, base);
  fill.addColorStop(0, rgba(colors.route, 0.3));
  fill.addColorStop(1, rgba(colors.route, 0.04));
  c.fillStyle = fill;
  c.fill();

  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(px(p[0]), py(p[1])) : c.moveTo(px(p[0]), py(p[1]))));
  c.lineJoin = 'round';
  c.lineWidth = 1.5;
  c.strokeStyle = colors.route;
  c.stroke();

  c.fillStyle = rgba(colors.ink, 0.35);
  c.fillRect(x, base, w, 0.8);
  for (const km of profile.breaks) c.fillRect(px(km) - 0.4, base - 5, 0.8, 5); // granice etapów

  // Najwyższy punkt.
  const kx = px(peak[0]), ky = py(peak[1]);
  c.beginPath();
  c.arc(kx, ky, 2.4, 0, Math.PI * 2);
  c.fillStyle = colors.route;
  c.fill();
  c.font = fontOf(type.label, labelSize);
  c.fillStyle = colors.muted;
  c.textBaseline = 'alphabetic';
  const label = formatMeters(peak[1]).toUpperCase();
  const tracking = labelSize * 0.1;
  const lw = trackedWidth(c, label, tracking);
  const lx = Math.min(Math.max(kx - lw / 2, x), x + w - lw);
  drawTracked(c, label, lx, ky - 7, tracking, 'left');
}

let measureCtx = null;
const measurer = () => (measureCtx ||= document.createElement('canvas').getContext('2d'));

/**
 * Liczy geometrię plakatu: okno mapy, położenie bloku tekstu i marginesy,
 * w których ma się zmieścić trasa (do `fitBounds`).
 */
export function computeLayout(state, colors, profile) {
  const { w: W, h: H, mm } = posterSize(state);
  const ctx = measurer();
  const M = 52;
  const landscape = W > H * 1.08;
  const side = landscape && state.layout !== 'full'; // tekst w kolumnie obok mapy
  const align = state.layout === 'circle' ? 'center' : 'left';

  let win, textX, textY, textW;
  if (side) {
    textW = Math.round(Math.min(340, Math.max(270, W * 0.29)));
    const block = buildTextBlock(ctx, state, colors, textW, { align, narrow: true, profile });
    const empty = block.height === 0;
    const mapW = empty ? W - 2 * M : W - 2 * M - 44 - textW;
    textX = W - M - textW;
    if (state.layout === 'circle') {
      const d = Math.min(H - 2 * M, mapW);
      win = { shape: 'circle', x: M + (mapW - d) / 2, y: (H - d) / 2, w: d, h: d };
      textY = (H - block.height) / 2;
    } else {
      win = { shape: 'rect', x: M, y: M, w: mapW, h: H - 2 * M };
      textY = H - M - block.height;
    }
    return finish(block);
  }

  textW = W - 2 * M;
  textX = M;
  const block = buildTextBlock(ctx, state, colors, textW, { align, narrow: false, profile });
  const gap = block.height ? 34 : 0;
  if (state.layout === 'full') {
    win = { shape: 'full', x: 0, y: 0, w: W, h: H };
    textY = H - M - block.height;
  } else if (state.layout === 'circle') {
    const d = Math.max(120, Math.min(W - 2 * M, H - 2 * M - gap - block.height));
    const free = H - 2 * M - d - block.height; // wolne miejsce rozkładamy nad kołem i między kołem a tekstem
    const y = M + Math.max(0, free - gap) * 0.4;
    win = { shape: 'circle', x: (W - d) / 2, y, w: d, h: d };
    textY = H - M - block.height - Math.max(0, free - gap) * 0.25;
  } else {
    win = { shape: 'rect', x: M, y: M, w: W - 2 * M, h: Math.max(120, H - 2 * M - gap - block.height) };
    textY = H - M - block.height;
  }
  return finish(block);

  function finish(blk) {
    // Marginesy dla fitBounds: trasa ma się zmieścić w oknie z oddechem.
    let pad;
    if (win.shape === 'full') {
      const breath = Math.min(W, H) * 0.09;
      pad = { top: breath, left: breath, right: breath, bottom: (blk.height ? blk.height + M * 1.6 : 0) + breath * 0.6 };
    } else {
      // Koło: trasa mieści się w kwadracie wpisanym w okrąg (z lekkim zapasem).
      const inset = win.shape === 'circle' ? win.w * 0.17 : Math.min(win.w, win.h) * 0.07;
      pad = { top: win.y + inset, left: win.x + inset, right: W - win.x - win.w + inset, bottom: H - win.y - win.h + inset };
    }
    return { W, H, mm, M, win, block: blk, textX, textY, textW, pad };
  }
}

/** Rysuje warstwę plakatu nad mapą. Kontekst musi być już przeskalowany do jednostek projektu. */
export function drawPoster(ctx, state, colors, layout) {
  const { W, H, M, win, block, textX, textY } = layout;
  ctx.save();

  if (win.shape === 'full') {
    if (block.height) {
      // Mapa płynnie przechodzi w papier; pod samym tekstem papier jest już kryjący.
      const solid = Math.max(0, textY - M * 0.5);
      const top = Math.max(0, solid - M * 3.2);
      const g = ctx.createLinearGradient(0, top, 0, solid);
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        g.addColorStop(k, rgba(colors.paper, k * k * (3 - 2 * k)));
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, top, W, H - top);
    }
  } else {
    // Papier z wyciętym oknem na mapę.
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (win.shape === 'circle') {
      ctx.moveTo(win.x + win.w, win.y + win.h / 2);
      ctx.arc(win.x + win.w / 2, win.y + win.h / 2, win.w / 2, 0, Math.PI * 2);
    } else {
      ctx.rect(win.x, win.y, win.w, win.h);
    }
    ctx.fillStyle = colors.paper;
    ctx.fill('evenodd');
    ctx.beginPath();
    if (win.shape === 'circle') ctx.arc(win.x + win.w / 2, win.y + win.h / 2, win.w / 2, 0, Math.PI * 2);
    else ctx.rect(win.x, win.y, win.w, win.h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(colors.ink, 0.28);
    ctx.stroke();
  }

  block.draw(ctx, textX, textY);

  if (state.basemap) {
    const type = byId(TYPES, state.type);
    ctx.font = fontOf(type.label, 6.2);
    ctx.fillStyle = rgba(colors.muted, 0.9);
    ctx.textBaseline = 'alphabetic';
    drawTracked(ctx, 'MAPA © OPENSTREETMAP · OPENFREEMAP', W - M, H - M * 0.4, 0.5, 'right');
  }
  ctx.restore();
}
