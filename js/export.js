// Eksport plakatu w rozdzielczości do druku (PNG lub PDF).
// Mapa jest renderowana jeszcze raz, poza ekranem, w tym samym rozmiarze CSS co podgląd,
// ale z dużym `pixelRatio` – dzięki temu kadr, etykiety i grubości linii są identyczne, tylko ostrzejsze.

import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { drawPoster } from './poster.js';

const MM_PER_INCH = 25.4;

function glLimit() {
  const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
  if (!gl) return 4096;
  const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const limit = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE), dims[0], dims[1]);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return limit;
}

function renderMap({ style, view, W, H, ratio, onProgress }) {
  return new Promise((resolve, reject) => {
    const holder = document.createElement('div');
    holder.style.cssText = `position:fixed;left:-100000px;top:0;width:${W}px;height:${H}px;pointer-events:none;`;
    document.body.appendChild(holder);
    const limit = glLimit();
    let map;
    const cleanup = () => {
      clearTimeout(timer);
      map?.remove();
      holder.remove();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Mapa nie wczytała się na czas – sprawdź połączenie i spróbuj ponownie.'));
    }, 240000);
    try {
      map = new maplibregl.Map({
        container: holder,
        style,
        center: view.center,
        zoom: view.zoom,
        bearing: view.bearing || 0,
        pitch: view.pitch || 0,
        maxPitch: 85,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
        pixelRatio: ratio,
        maxCanvasSize: [limit, limit],
        canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
      });
    } catch (err) {
      cleanup();
      reject(err);
      return;
    }
    map.on('data', () => onProgress?.());
    // Widok 3D: warstwy są najpierw rysowane do tekstur kładzionych na teren. Domyślna tekstura
    // (1024 px na kafel) wystarcza na ekran, ale w druku byłaby miękka – stąd większa.
    map.once('styledata', () => {
      const rtt = map.terrain && map.painter?.renderToTexture;
      if (rtt && ratio > 2.2) rtt.rttSize = Math.min(limit, rtt.rttSize * 2);
    });
    map.once('idle', () => {
      // Jeszcze jedna klatka, żeby etykiety na pewno były rozmieszczone po wczytaniu ostatnich kafli.
      map.once('idle', () => {
        try {
          const source = map.getCanvas();
          const copy = document.createElement('canvas');
          copy.width = source.width;
          copy.height = source.height;
          copy.getContext('2d').drawImage(source, 0, 0);
          cleanup();
          resolve(copy);
        } catch (err) {
          cleanup();
          reject(err);
        }
      });
      map.triggerRepaint();
    });
  });
}

/**
 * Składa gotowy plakat na canvasie.
 * `mapDpi` to faktyczna rozdzielczość mapy (bywa niższa od żądanej przy słabszej karcie graficznej).
 */
export async function renderPoster({ state, colors, layout, style, view, dpi, onProgress }) {
  const { W, H } = layout;
  const pxW = Math.round((layout.mm[0] / MM_PER_INCH) * dpi);
  const pxH = Math.round((layout.mm[1] / MM_PER_INCH) * dpi);
  const ratio = Math.max(pxW / W, pxH / H);

  const mapCanvas = await renderMap({ style, view, W, H, ratio, onProgress });

  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Za mało pamięci na tak duży obraz – wybierz niższą rozdzielczość.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mapCanvas, 0, 0, pxW, pxH);
  ctx.scale(pxW / W, pxH / H);
  drawPoster(ctx, state, colors, layout);

  // Gdy karta graficzna nie udźwignie pełnego rozmiaru, MapLibre renderuje mniejszą mapę (jest potem powiększana).
  const mapDpi = Math.round(dpi * (mapCanvas.width / pxW));
  return { canvas, pxW, pxH, mapDpi };
}

export const canvasToBlob = (canvas, type, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Nie udało się zapisać obrazu.'))), type, quality),
  );

/** Jednostronicowy PDF w dokładnym formacie papieru, z plakatem jako obrazem JPEG. */
export async function canvasToPdf(canvas, mm) {
  const jpeg = new Uint8Array(await (await canvasToBlob(canvas, 'image/jpeg', 0.94)).arrayBuffer());
  const pt = mm.map((v) => ((v / MM_PER_INCH) * 72).toFixed(2));
  const enc = new TextEncoder();
  const content = `q ${pt[0]} 0 0 ${pt[1]} 0 0 cm /Im0 Do Q`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt[0]} ${pt[1]}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    [`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream'],
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? enc.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  push('%PDF-1.4\n%âãÏÓ\n');
  objects.forEach((obj, i) => {
    offsets.push(length);
    push(`${i + 1} 0 obj\n`);
    (Array.isArray(obj) ? obj : [obj]).forEach(push);
    push('\nendobj\n');
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach((o) => push(`${String(o).padStart(10, '0')} 00000 n \n`));
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
