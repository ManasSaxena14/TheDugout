// On the free plan the API, its database and Redis sleep when nobody uses them. The page starts
// waking them the moment it opens. A visitor who acts before they are up has their request held
// until the server answers, and is told why; once it answers, they are told it is ready. When the
// server was already up, or came up before anyone needed it, nothing is shown.

export type WakeNotice = 'none' | 'starting' | 'started';

// A cold start on the free plan takes up to a minute; past this, requests go through and fail or
// succeed on their own rather than wait forever
const DEADLINE_MS = 90_000;
// Below this a hold is too short to have been noticed, so it is not followed by a ready message
const NOTICED_MS = 800;
const STARTED_SHOWN_MS = 3000;

let phase: 'idle' | 'waking' | 'up' = 'idle';
let awake: Promise<void> = Promise.resolve();
let heldSince: number | null = null;
let notice: WakeNotice = 'none';
const listeners = new Set<() => void>();

function show(next: WakeNotice) {
  if (notice === next) return;
  notice = next;
  listeners.forEach((listener) => listener());
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

declare global {
  interface Window {
    // Started by the script at the top of index.html, before this code had loaded
    __dugoutWake?: Promise<boolean>;
  }
}

// Asks for readiness until the server, database and Redis all answer
async function poll(): Promise<boolean> {
  const deadline = Date.now() + DEADLINE_MS;
  let wait = 500;
  const early = globalThis.window?.__dugoutWake;
  if (early) {
    if (await early) return true;
    await pause(wait);
  }
  while (Date.now() < deadline) {
    try {
      const response = await fetch('/api/health/ready', { cache: 'no-store' });
      if (response.ok) return true;
    } catch {
      // No answer yet: the server is still starting
    }
    await pause(wait);
    wait = Math.min(wait * 1.6, 4000);
  }
  return false;
}

export function wakeServer(): void {
  if (phase !== 'idle') return;
  phase = 'waking';
  awake = poll().then((up) => {
    phase = 'up';
    const held = heldSince !== null && Date.now() - heldSince >= NOTICED_MS;
    if (up && held) {
      show('started');
      setTimeout(() => show('none'), STARTED_SHOWN_MS);
    } else {
      show('none');
    }
  });
}

// Every request waits here; it returns at once unless the server is still waking. A quiet request
// waits without telling the visitor.
export async function untilAwake(quiet = false): Promise<void> {
  if (phase !== 'waking') return;
  if (!quiet) {
    heldSince ??= Date.now();
    show('starting');
  }
  await awake;
}

export const serverWake = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  get: (): WakeNotice => notice,
};

// For tests: back to a page that has not started waking anything
export function resetServerWake(): void {
  phase = 'idle';
  awake = Promise.resolve();
  heldSince = null;
  notice = 'none';
}
