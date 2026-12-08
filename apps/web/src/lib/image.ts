import type { SyntheticEvent } from 'react';
import { md5 } from './md5';

// Wikimedia renders thumbnails at a fixed set of widths; anything else is slow or refused
const STEPS = [60, 120, 250, 330, 500, 960, 1280, 1920];
const UPLOAD =
  /^https:\/\/upload\.wikimedia\.org\/wikipedia\/([\w-]+)\/[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/;
const FILE_PATH =
  /^https:\/\/(commons|en)\.(?:wikimedia|wikipedia)\.org\/wiki\/Special:FilePath\/([^?#]+)/;

const stepFor = (width: number) => STEPS.find((step) => step >= width) ?? STEPS.at(-1)!;

// Where Wikimedia keeps a rendition of a file: the path starts with the first one and two hex
// digits of the MD5 of the file's name, with spaces as underscores and a capital first letter
function renditionOf(project: string, encodedName: string, step: number): string {
  const decoded = decodeURIComponent(encodedName).replace(/ /g, '_');
  const name = decoded.charAt(0).toUpperCase() + decoded.slice(1);
  const hash = md5(name);
  const file = encodeURIComponent(name);
  const suffix = /\.svg$/i.test(name) ? '.png' : '';
  return `https://upload.wikimedia.org/wikipedia/${project}/thumb/${hash[0]}/${hash.slice(0, 2)}/${file}/${step}px-${file}${suffix}`;
}

// The smallest Wikimedia rendition that stays sharp at `width` pixels, asked for straight from
// the image host. A logo is often a half-megabyte SVG and a photo several megabytes, shown in a
// tile a few dozen pixels wide, and a Special:FilePath link costs two redirects first. Other
// hosts are returned unchanged, apart from any `#focus` framing suffix.
// `original` is the file's own width when known: Wikimedia will not render a photo wider than it,
// so the largest rendition below it is used instead, which at worst is slightly soft.
export function thumbnail(url: string, width: number, original?: number): string {
  const bare = url.split('#')[0]!;
  let step = stepFor(width);
  if (original !== undefined && step >= original) {
    const below = STEPS.filter((candidate) => candidate < original).at(-1);
    if (below === undefined) return bare;
    step = below;
  }
  const upload = UPLOAD.exec(bare);
  if (upload) return renditionOf(upload[1]!, upload[2]!, step);
  const linked = FILE_PATH.exec(bare);
  if (linked) {
    try {
      return renditionOf(linked[1]!, linked[2]!, step);
    } catch {
      return bare;
    }
  }
  return bare;
}

// Wikimedia's image host answers anonymous CORS requests, so asking for the image that way keeps
// its tracking cookies out of the browser. Other hosts may not, so they load as plain images.
export const crossOriginFor = (src: string) =>
  src.startsWith('https://upload.wikimedia.org/') ? ('anonymous' as const) : undefined;

// A rendition can be missing: the original may be smaller than the width asked for, or a file
// linked through the English Wikipedia may live on Commons. Fall back to the original link once
// before treating the image as broken. Returns true when it is retrying.
export function retryOriginal(event: SyntheticEvent<HTMLImageElement>, original: string): boolean {
  const img = event.currentTarget;
  const bare = original.split('#')[0]!;
  if (img.dataset.retried !== undefined || img.src === bare) return false;
  img.dataset.retried = '';
  img.removeAttribute('crossorigin');
  img.src = bare;
  return true;
}
