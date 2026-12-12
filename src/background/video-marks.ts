import type { WatermarkScheme } from '../shared/messages';
import type { PixelImage } from './preprocess';
import soraLogo from './sora-logo.json';
import { bestCorrelation, decode, detectVisibleWatermark, featureGrid, HEADROOM, makeTemplate, PAD, type Template } from './visible-watermark';

const SORA_RANGE = [0.11, 0.28];
const SORA_STEP = 1.05;
const SORA_THRESHOLD = 0.7;
const COARSE_FACTOR = 2;
const MIN_COARSE_CELL = 2;
const CANDIDATES = 8;
const REFINE_FACTORS = [0.975, 1, 1.025];
const REFINE_OFFSETS = [0, 0.5];

interface Candidate {
  score: number;
  x: number;
  y: number;
  logo: number;
}

interface SoraTemplates {
  coarse: Template;
  whole: Template;
  text: Template;
}

let soraTemplates: SoraTemplates | null = null;

function loadSora(): SoraTemplates {
  const { width, height, contrast } = soraLogo;
  const values = decode(contrast);
  const part = (left: number, columns: number) =>
    makeTemplate(Float64Array.from({ length: columns * height }, (_, i) => values[Math.floor(i / columns) * width + left + (i % columns)]), columns, height);
  const columns = width / COARSE_FACTOR;
  const rows = Math.floor(height / COARSE_FACTOR);
  const reduced = new Float64Array(columns * rows);
  for (let y = 0; y < rows * COARSE_FACTOR; y++) {
    for (let x = 0; x < width; x++) reduced[Math.floor(y / COARSE_FACTOR) * columns + Math.floor(x / COARSE_FACTOR)] += values[y * width + x];
  }
  return { coarse: makeTemplate(reduced, columns, rows), whole: part(0, width), text: part(width / 2, width / 2) };
}

function summed(columns: number, rows: number, value: (x: number, y: number) => number): Float64Array {
  const stride = columns + 1;
  const table = new Float64Array(stride * (rows + 1));
  for (let y = 0; y < rows; y++) {
    let line = 0;
    for (let x = 0; x < columns; x++) {
      line += value(x, y);
      table[(y + 1) * stride + x + 1] = table[y * stride + x + 1] + line;
    }
  }
  return table;
}

function boxSum(table: Float64Array, stride: number, x0: number, y0: number, x1: number, y1: number): number {
  return table[y1 * stride + x1] - table[y0 * stride + x1] - table[y1 * stride + x0] + table[y0 * stride + x0];
}

function darkestChannel({ width, height, channels, data }: PixelImage): Float64Array {
  return summed(width, height, (x, y) => {
    const p = (y * width + x) * channels;
    return Math.min(data[p], data[p + 1], data[p + 2]);
  });
}

function coarseCandidates(image: PixelImage, template: Template): Candidate[] {
  const { width, height } = image;
  const pixels = darkestChannel(image);
  const short = Math.min(width, height);
  const found: Candidate[] = [];
  for (let logo = SORA_RANGE[0] * short; logo <= SORA_RANGE[1] * short; logo *= SORA_STEP) {
    const cell = logo / template.columns;
    if (cell < MIN_COARSE_CELL) continue;
    const columns = Math.floor(width / cell);
    const rows = Math.floor(height / cell);
    const xs = Array.from({ length: columns + 1 }, (_, i) => Math.round(i * cell));
    const ys = Array.from({ length: rows + 1 }, (_, i) => Math.round(i * cell));
    const grid = new Float64Array(columns * rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const area = (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]);
        grid[y * columns + x] = -Math.log(255 + HEADROOM - boxSum(pixels, width + 1, xs[x], ys[y], xs[x + 1], ys[y + 1]) / area);
      }
    }
    collect(found, grid, columns, rows, cell, logo, template);
  }
  return found;
}

function collect(found: Candidate[], grid: Float64Array, columns: number, rows: number, cell: number, logo: number, template: Template): void {
  const stride = columns + 1;
  const sums = summed(columns, rows, (x, y) => grid[y * columns + x]);
  const squares = summed(columns, rows, (x, y) => grid[y * columns + x] ** 2);
  const { values, columns: w, rows: h, energy } = template;
  for (let y = 0; y + h <= rows; y++) {
    for (let x = 0; x + w <= columns; x++) {
      const sum = boxSum(sums, stride, x, y, x + w, y + h);
      const variance = boxSum(squares, stride, x, y, x + w, y + h) - (sum * sum) / (w * h);
      if (variance < 1e-3) continue;
      let dot = 0;
      for (let i = 0; i < h; i++) {
        const row = (y + i) * columns + x;
        for (let j = 0; j < w; j++) dot += grid[row + j] * values[i * w + j];
      }
      const score = dot / Math.sqrt(variance * energy);
      if (found.length < CANDIDATES || score > found[found.length - 1].score) keep(found, { score, x: x * cell, y: y * cell, logo });
    }
  }
}

function keep(found: Candidate[], candidate: Candidate): void {
  const near = found.findIndex(({ x, y, logo }) => Math.abs(x - candidate.x) < logo / 8 && Math.abs(y - candidate.y) < logo / 8);
  if (near >= 0) {
    if (found[near].score >= candidate.score) return;
    found.splice(near, 1);
  }
  found.push(candidate);
  found.sort((a, b) => b.score - a.score);
  found.length = Math.min(found.length, CANDIDATES);
}

function refinedScore(image: PixelImage, { x, y, logo }: Candidate, { whole, text }: SoraTemplates): number {
  let best = -1;
  for (const factor of REFINE_FACTORS) {
    const scale = (logo * factor) / whole.columns;
    const correlation = (template: Template, left: number, dx: number, dy: number) => {
      const x0 = x + (left - PAD + dx) * scale;
      const y0 = y + (dy - PAD) * scale;
      const fits = x0 >= 0 && y0 >= 0 && x0 + (template.columns + 2 * PAD) * scale <= image.width && y0 + (template.rows + 2 * PAD) * scale <= image.height;
      return fits ? bestCorrelation(featureGrid(image, x0, y0, scale, template), template) : -1;
    };
    for (const dy of REFINE_OFFSETS) {
      for (const dx of REFINE_OFFSETS) {
        best = Math.max(best, Math.min(correlation(whole, 0, dx, dy), correlation(text, whole.columns - text.columns, dx, dy)));
      }
    }
  }
  return best;
}

export function soraLogoScore(image: PixelImage): number {
  soraTemplates ??= loadSora();
  const templates = soraTemplates;
  return Math.max(-1, ...coarseCandidates(image, templates.coarse).map((candidate) => refinedScore(image, candidate, templates)));
}

export function detectVideoMark(frame: PixelImage): WatermarkScheme | null {
  return detectVisibleWatermark(frame) ?? (soraLogoScore(frame) >= SORA_THRESHOLD ? 'sora-visible' : null);
}
