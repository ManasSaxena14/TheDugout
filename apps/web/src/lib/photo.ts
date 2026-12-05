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
