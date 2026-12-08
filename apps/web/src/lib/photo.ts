import { thumbnail } from './image';
export interface Face {
  // Centre of the face and its height, as fractions of the photo
  x: number;
  y: number;
  height: number;
  // The photo's full size, so a frame can be worked out before it loads
  width: number;
  tall: number;
}

// Photos carry where the face is as `#face=x,y,h,w,h` (percentages, then the original size in
// pixels), found once by face detection. The fragment never reaches the server.
export function faceOf(url: string): Face | undefined {
  const match = /#face=([\d.]+),([\d.]+),([\d.]+),(\d+),(\d+)$/.exec(url);
  if (!match) return undefined;
  const [x = 0, y = 0, height = 0, width = 0, tall = 0] = match.slice(1).map(Number);
  return { x: x / 100, y: y / 100, height: height / 100, width, tall };
}

// For a plain cover-fitted image: aim the crop at the face, or near the top without one
export function facePosition(url: string): string {
  const face = faceOf(url);
  return face ? `${Math.round(face.x * 100)}% ${Math.round(face.y * 100)}%` : '50% 18%';
}

// Where the photo sits so the face is centred a little above the middle and fills a share of
// the frame that suits its size: close up in a small badge, more of the player in a big card.
// It never leaves a gap at an edge.
export function framePhoto(face: Face, box: { w: number; h: number }) {
  const share = box.w < 80 ? 0.5 : box.w < 200 ? 0.4 : 0.28;
  const cover = Math.max(box.w / face.width, box.h / face.tall);
  const scale = Math.min(Math.max(cover, (share * box.h) / (face.height * face.tall)), cover * 3.5);
  const width = face.width * scale;
  const height = face.tall * scale;
  const clamp = (value: number, min: number) => Math.min(0, Math.max(min, value));
  const left = clamp(box.w / 2 - face.x * width, box.w - width);
  const top = clamp(box.h * 0.44 - face.y * height, box.h - height);
  return { width, height, left, top };
}

const pixelRatio = () =>
  typeof window === 'undefined' ? 2 : Math.min(window.devicePixelRatio || 1, 2);

// The address PlayerPhoto asks for when it fills a box of this size, so a photo can be fetched
// ahead of time without fetching a different rendition from the one that will be shown
export function photoSource(imageUrl: string, box: { w: number; h: number }): string {
  const face = faceOf(imageUrl);
  if (!face) return thumbnail(imageUrl, 330);
  return thumbnail(imageUrl, framePhoto(face, box).width * pixelRatio(), face.width);
}
