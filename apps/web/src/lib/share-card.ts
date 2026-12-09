import { MARK_BOWL, MARK_STEM } from './brand';

// Picture cards for a group chat: a squad after the auction, the top buys, a result, the table.
// Drawn on a canvas in the browser, so they cost nothing to make and need no server.

export interface ShareCardRow {
  label: string;
  meta?: string;
  value?: string;
  // A team colour shown as a small bar before the label
  swatch?: string;
}

export interface ShareCardSpec {
  // What it is from, e.g. "Sunday Smash · Auction results"
  eyebrow: string;
  title: string;
  subtitle?: string;
  // The team's colour, or the house red for cards about the whole league
  accent?: string;
  stats?: { label: string; value: string }[];
  rows: ShareCardRow[];
  // Column names shown above the rows' values, e.g. "P  W  L  Pts"
  valueHeading?: string;
}

export const CARD = { width: 1080, height: 1350 } as const;

const ink = {
  void: '#09070c',
  deck: '#110e15',
  chalk: '#f4efe6',
  mist: '#c4bcb2',
  haze: '#958d85',
  rail: 'rgba(244, 236, 224, 0.12)',
  paddle: '#ff3d5a',
  ice: '#ecd5a8',
};

const DISPLAY = '"Archivo Variable", "Arial Black", sans-serif';
const SANS = '"Hanken Grotesk Variable", system-ui, sans-serif';

type Measure = (text: string) => number;

// The longest start of the text that fits, with an ellipsis when something had to go
export function fitText(text: string, maxWidth: number, measure: Measure): string {
  if (measure(text) <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low).trimEnd()}…`;
}

// Breaks text into at most maxLines lines at spaces, shortening the last line if it still runs over
export function wrapLines(
  text: string,
  maxWidth: number,
  measure: Measure,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const [index, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= maxWidth || !line) {
      line = next;
      continue;
    }
    if (lines.length === maxLines - 1) {
      lines.push(fitText(words.slice(index - line.split(' ').length).join(' '), maxWidth, measure));
      return lines;
    }
    lines.push(line);
    line = word;
  }
  if (line) lines.push(fitText(line, maxWidth, measure));
  return lines;
}

// How many rows fit under the header, so a long squad is cut with a "and N more" line
export function rowsThatFit(spec: ShareCardSpec): number {
  const top = spec.stats?.length ? 640 : 500;
  return Math.max(3, Math.floor((CARD.height - 170 - top) / 74));
}

export async function drawShareCard(spec: ShareCardSpec, host: string): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`760 96px ${DISPLAY}`),
    document.fonts.load(`600 36px ${SANS}`),
    document.fonts.load(`400 28px ${SANS}`),
  ]).catch(() => undefined);

  const canvas = document.createElement('canvas');
  canvas.width = CARD.width;
  canvas.height = CARD.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the card');
  const accent = /^#[0-9a-f]{6}$/i.test(spec.accent ?? '') ? spec.accent! : ink.paddle;
  const pad = 84;
  const inner = CARD.width - pad * 2;
  const font = (value: string) => {
    ctx.font = value;
    return (text: string) => ctx.measureText(text).width;
  };

  ctx.fillStyle = ink.void;
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  // A wash of the accent from the top corner, like stadium light on the stands
  const glow = ctx.createRadialGradient(CARD.width, 0, 40, CARD.width, 0, 900);
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, CARD.width, 14);

  ctx.textBaseline = 'alphabetic';
  let y = pad + 40;
  ctx.fillStyle = ink.haze;
  const eyebrow = font(`600 30px ${SANS}`);
  ctx.fillText(fitText(spec.eyebrow, inner, eyebrow), pad, y);

  y += 104;
  ctx.fillStyle = ink.chalk;
  const title = font(`760 92px ${DISPLAY}`);
  for (const line of wrapLines(spec.title, inner, title, 2)) {
    ctx.fillText(line, pad, y);
    y += 100;
  }

  if (spec.subtitle) {
    y += 4;
    ctx.fillStyle = ink.mist;
    const subtitle = font(`400 34px ${SANS}`);
    for (const line of wrapLines(spec.subtitle, inner, subtitle, 2)) {
      ctx.fillText(line, pad, y);
      y += 46;
    }
  }

  if (spec.stats?.length) {
    y += 34;
    const width = inner / spec.stats.length;
    spec.stats.forEach((stat, index) => {
      const x = pad + index * width;
      ctx.fillStyle = ink.haze;
      ctx.fillText(fitText(stat.label, width - 24, font(`600 26px ${SANS}`)), x, y);
      ctx.fillStyle = ink.chalk;
      ctx.fillText(fitText(stat.value, width - 24, font(`760 52px ${DISPLAY}`)), x, y + 62);
    });
    y += 104;
  }

  y = Math.max(y + 24, spec.stats?.length ? 640 : 500) - 20;
  if (spec.valueHeading) {
    ctx.fillStyle = ink.haze;
    font(`600 26px ${SANS}`);
    ctx.textAlign = 'right';
    ctx.fillText(spec.valueHeading, pad + inner, y);
    ctx.textAlign = 'left';
  }
  y += 20;

  const limit = rowsThatFit(spec);
  const shown = spec.rows.length > limit ? spec.rows.slice(0, limit - 1) : spec.rows;
  const rows: ShareCardRow[] =
    shown.length < spec.rows.length
      ? [...shown, { label: `and ${spec.rows.length - shown.length} more` }]
      : shown;
  for (const row of rows) {
    ctx.fillStyle = ink.rail;
    ctx.fillRect(pad, y, inner, 2);
    const base = y + 50;
    let x = pad;
    if (row.swatch) {
      ctx.fillStyle = row.swatch;
      ctx.fillRect(x, base - 28, 10, 34);
      x += 30;
    }
    const valueWidth = row.value ? font(`760 40px ${DISPLAY}`)(row.value) : 0;
    if (row.value) {
      ctx.fillStyle = ink.ice;
      ctx.textAlign = 'right';
      ctx.fillText(row.value, pad + inner, base);
      ctx.textAlign = 'left';
    }
    const room = pad + inner - x - valueWidth - 32;
    ctx.fillStyle = row.value || row.meta ? ink.chalk : ink.haze;
    const label = font(`600 36px ${SANS}`);
    const labelText = fitText(row.label, row.meta ? room * 0.66 : room, label);
    ctx.fillText(labelText, x, base);
    if (row.meta) {
      const after = x + label(labelText) + 18;
      ctx.fillStyle = ink.haze;
      const meta = font(`400 28px ${SANS}`);
      ctx.fillText(fitText(row.meta, pad + inner - valueWidth - 32 - after, meta), after, base);
    }
    y += 74;
  }

  // The footer says where it came from, and that it is a demo, not a real league's record
  const foot = CARD.height - pad + 8;
  ctx.fillStyle = ink.rail;
  ctx.fillRect(pad, foot - 64, inner, 2);
  // The split D, 40 px tall, then the name in tracked capitals, as in the site's header
  const markScale = 40 / 52;
  ctx.save();
  // Centred on the capitals' height, which is about 0.7 of the type size
  ctx.translate(pad - 9 * markScale, foot - 31 - 6 * markScale);
  ctx.scale(markScale, markScale);
  ctx.fillStyle = ink.chalk;
  ctx.fill(new Path2D(MARK_STEM));
  ctx.fillStyle = ink.paddle;
  ctx.fill(new Path2D(MARK_BOWL));
  ctx.restore();
  ctx.fillStyle = ink.chalk;
  font(`600 30px ${DISPLAY}`);
  ctx.letterSpacing = '5px';
  ctx.fillText('THE DUGOUT', pad + 36 + 22, foot);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = ink.haze;
  const small = font(`400 24px ${SANS}`);
  ctx.textAlign = 'right';
  ctx.fillText(fitText(`${host} · a demo project`, inner - 300, small), pad + inner, foot);
  ctx.textAlign = 'left';

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The card could not be drawn'))),
      'image/png',
    ),
  );
}

// A file name made from the card's title, safe on every system
export const cardFileName = (title: string) =>
  `${
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'the-dugout'
  }.png`;

// A link that opens WhatsApp, on a phone or the desktop app, with the message typed in
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
