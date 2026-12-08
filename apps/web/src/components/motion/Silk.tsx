import { useEffect, useRef } from 'react';
import { cn } from '../../lib/cn';
import { prefersReducedMotion } from './motion';

// Light falling across dark silk, like the drapes behind an auctioneer's rostrum. A fragment shader
// on a reduced-resolution canvas: the folds are soft by nature, so the GPU only shades a
// fraction of the pixels. Capped at 30 frames a second, paused off screen or in a hidden tab,
// and drawn once, still, for anyone who prefers reduced motion. With a mouse, a third light
// follows the pointer across the folds, easing after it like a spotlight operator would.
// Without a hardware GPU the shader runs on the CPU and would starve the page, so it is drawn once,
// still.

const VERTEX = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

const FRAGMENT = `
precision mediump float;
uniform vec2 r;
uniform float t;
uniform vec3 a;
uniform vec3 b;
uniform vec3 base;
uniform float k;
uniform vec3 m;

float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+1.),f.x),f.y);
}
float fbm(vec2 p){
  float v=0.,s=.5;
  for(int i=0;i<3;i++){v+=s*n(p);p=p*2.01+vec2(1.7,9.2);s*=.5;}
  return v;
}
void main(){
  vec2 uv=gl_FragCoord.xy/r;
  vec2 p=(gl_FragCoord.xy-.5*r)/r.y;
  float T=t*.05;
  p=mat2(.82,-.57,.57,.82)*p;
  float w=fbm(vec2(p.x*.6+T*.5,p.y*.9-T*.3));
  float w2=fbm(vec2(p.x*1.2-T*.4,p.y*1.6+3.1));
  float x=p.x*3.6+w*7.+w2*2.2;
  float fold=.5+.5*sin(x);
  float crest=pow(.5+.5*sin(x+1.1),36.);
  float lampA=smoothstep(1.35,0.,distance(uv,vec2(.82+.05*sin(T*2.),.95)));
  float lampB=smoothstep(1.1,0.,distance(uv,vec2(.1,.04+.05*cos(T*1.7))));
  vec3 col=base;
  col+=a*fold*fold*lampA*lampA*.42;
  col+=b*fold*fold*lampB*lampB*.16;
  col+=mix(a,vec3(1.,.93,.86),.55)*crest*(lampA*lampA*1.1+lampB*lampB*.5);
  float lampM=smoothstep(.5,0.,distance(uv*vec2(r.x/r.y,1.),m.xy*vec2(r.x/r.y,1.)))*m.z;
  col+=mix(b,vec3(1.),.35)*(fold*fold*.14+crest*.85)*lampM;
  col=mix(base,col,k);
  gl_FragColor=vec4(col,1.);
}`;

function rgb(name: string, fallback: [number, number, number]) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (!match?.[1]) return fallback;
  const hex = parseInt(match[1], 16);
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255] as const;
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

function paint(element: HTMLCanvasElement, strength: number): (() => void) | undefined {
  const options: WebGLContextAttributes = { antialias: false, premultipliedAlpha: false };
  const fast = element.getContext('webgl', { ...options, failIfMajorPerformanceCaveat: true });
  const gl = fast ?? element.getContext('webgl', options);
  if (!gl) return undefined;

  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  if (!program || !vertex || !fragment) return undefined;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform3fv(uniform('a'), rgb('--color-paddle', [1, 0.24, 0.35]));
  gl.uniform3fv(uniform('b'), rgb('--color-ice', [0.93, 0.84, 0.66]));
  gl.uniform3fv(uniform('base'), rgb('--color-void', [0.035, 0.027, 0.047]));
  const size = uniform('r');
  const time = uniform('t');
  const pointer = uniform('m');
  const strengthAt = uniform('k');

  const resize = () => {
    const scale = 0.5 * Math.min(window.devicePixelRatio, 1.5);
    element.width = Math.max(1, Math.round(element.clientWidth * scale));
    element.height = Math.max(1, Math.round(element.clientHeight * scale));
    gl.viewport(0, 0, element.width, element.height);
    gl.uniform2f(size, element.width, element.height);
  };

  // A random start, so two screens side by side never show the same fold
  const offset = Math.random() * 400;
  // The light eases toward the pointer and fades in or out as the pointer enters or leaves
  const aim = { x: 0.7, y: 0.6, on: 0 };
  const lamp = { x: 0.7, y: 0.6, on: 0 };
  // The silk itself comes up from dark over the first second, like house lights
  const born = performance.now();
  const still = prefersReducedMotion() || !fast;
  const draw = (now: number) => {
    lamp.x += (aim.x - lamp.x) * 0.08;
    lamp.y += (aim.y - lamp.y) * 0.08;
    lamp.on += (aim.on - lamp.on) * 0.06;
    const rise = still ? 1 : Math.min(1, (now - born) / 1400);
    gl.uniform1f(strengthAt, strength * (1 - (1 - rise) ** 3));
    gl.uniform3f(pointer, lamp.x, lamp.y, lamp.on);
    gl.uniform1f(time, offset + now / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  resize();
  draw(born);
  const sizer = new ResizeObserver(() => {
    resize();
    draw(performance.now());
  });
  sizer.observe(element);
  if (still) return () => sizer.disconnect();

  const track = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    const rect = element.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = 1 - (event.clientY - rect.top) / rect.height;
    const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    aim.on = inside ? 1 : 0;
    if (inside) {
      aim.x = x;
      aim.y = y;
    }
  };
  window.addEventListener('pointermove', track, { passive: true });

  let frame = 0;
  let last = 0;
  let onScreen = true;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    if (now - last < 33) return;
    last = now;
    draw(now);
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (onScreen && !document.hidden) frame = requestAnimationFrame(tick);
  };
  const watcher = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? true;
    run();
  });
  document.addEventListener('visibilitychange', run);
  watcher.observe(element);

  return () => {
    cancelAnimationFrame(frame);
    sizer.disconnect();
    watcher.disconnect();
    document.removeEventListener('visibilitychange', run);
    window.removeEventListener('pointermove', track);
  };
}

export function Silk({
  className,
  strength = 1,
}: {
  className?: string;
  // How much of the light shows through, 0 to 1; quieter screens turn it down
  strength?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    // Compiling the shader is the costly part, so even the first still frame waits until the
    // page is idle; until then the canvas shows the same dark base the silk rises from. Safari
    // has no idle callback, so it waits a moment instead.
    let stop: (() => void) | undefined;
    const begin = () => {
      stop = paint(element, strength);
    };
    const idle = 'requestIdleCallback' in window;
    const start = idle
      ? window.requestIdleCallback(begin, { timeout: 2000 })
      : window.setTimeout(begin, 600);
    return () => {
      if (idle) window.cancelIdleCallback(start);
      else window.clearTimeout(start);
      stop?.();
    };
  }, [strength]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className={cn('pointer-events-none block size-full bg-void', className)}
    />
  );
}
