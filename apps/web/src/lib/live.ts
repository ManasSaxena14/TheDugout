import {
  type AutoBidAck,
  type BeatAck,
  type BidAck,
  type JoinAck,
  LIVE_SOCKET_PATH,
  type LiveBidEvent,
  type LiveResult,
  type LiveSealEvent,
  type LiveSnapshot,
  type SaleCommentary,
} from '@leagueforge/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getApiToken } from './neon';

// 'quiet': still connected, but the server has stopped answering; bids are held until it does
export type Connection = 'connecting' | 'live' | 'quiet' | 'reconnecting' | 'offline' | 'denied';

// Every BEAT_MS the screen checks in. No answer within QUIET_MS shows the link as quiet and stops
// bidding, since a bid sent now might land late; it often recovers on its own a moment later.
// A link silent for DEAD_MS has died without closing, as phones do, and is replaced.
const BEAT_MS = 2000;
const QUIET_MS = 3500;
const DEAD_MS = 8000;
// Clock samples kept; the one with the quickest round trip gives the tightest estimate
const CLOCK_SAMPLES = 12;

export interface RoomState {
  connection: Connection;
  snapshot: LiveSnapshot | null;
  canRun: boolean;
  biddableTeamIds: string[];
  message: string | null;
  // This person's auto-bid ceilings, by team, and the lot each one is for
  autoBids: Record<string, { playerId: string; max: number }>;
}

const requestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

// Keeps one live connection to an auction. The server is the authority: every change arrives as
// a sequence-numbered event, a bid delta is applied only if it is the very next number, and any
// gap triggers a fresh snapshot instead of guessing.
export function useLiveRoom(
  orgId: string,
  auctionId: string,
  onResult: (result: LiveResult) => void,
  // A line of commentary about a sale, which arrives a moment after the sale itself
  onCommentary?: (commentary: SaleCommentary) => void,
) {
  const [state, setState] = useState<RoomState>({
    connection: 'connecting',
    snapshot: null,
    canRun: false,
    biddableTeamIds: [],
    message: null,
    autoBids: {},
  });
  const socketRef = useRef<Socket | null>(null);
  const seqRef = useRef(-1);
  const offsetRef = useRef(0);
  const resultRef = useRef(onResult);
  const commentaryRef = useRef(onCommentary);
  useLayoutEffect(() => {
    resultRef.current = onResult;
    commentaryRef.current = onCommentary;
  });

  useEffect(() => {
    const socket = io({
      path: LIVE_SOCKET_PATH,
      transports: ['websocket'],
      reconnectionDelay: 300,
      reconnectionDelayMax: 3000,
      // A fresh token on every connection attempt, so reconnecting after an hour still works
      auth: (send) => {
        void getApiToken().then((token) => send({ token }));
      },
    });
    socketRef.current = socket;

    let lastHeard = Date.now();
    const samples: { rtt: number; offset: number }[] = [];
    const heard = () => {
      lastHeard = Date.now();
      setState((current) =>
        current.connection === 'quiet' ? { ...current, connection: 'live' } : current,
      );
    };
    const sample = (sent: number, server: number) => {
      const received = Date.now();
      samples.push({ rtt: received - sent, offset: server + (received - sent) / 2 - received });
      if (samples.length > CLOCK_SAMPLES) samples.shift();
      offsetRef.current = samples.reduce((best, next) =>
        next.rtt < best.rtt ? next : best,
      ).offset;
    };
    socket.onAny(heard);

    const beat = () => {
      if (!socket.connected) return;
      const sent = Date.now();
      socket
        .timeout(QUIET_MS)
        .emitWithAck('beat', { auctionId })
        .then((ack: BeatAck) => {
          heard();
          sample(sent, ack.now);
        })
        .catch(() => undefined);
    };
    const checkLink = () => {
      if (!socket.connected) return;
      const silent = Date.now() - lastHeard;
      if (silent >= DEAD_MS) {
        // Close it so Socket.IO opens a fresh one; joining again brings the room up to date
        socket.io.engine?.close();
      } else if (silent >= QUIET_MS) {
        setState((current) =>
          current.connection === 'live' ? { ...current, connection: 'quiet' } : current,
        );
      }
    };
    const beating = setInterval(beat, BEAT_MS);
    const watching = setInterval(checkLink, 500);

    const accept = (snapshot: LiveSnapshot | null | undefined) => {
      if (!snapshot || snapshot.seq < seqRef.current) return;
      seqRef.current = snapshot.seq;
      setState((current) => ({ ...current, snapshot }));
    };

    // A few quick round trips on joining, so countdowns are right from the start; the beat keeps
    // adding samples after that
    const syncClock = async () => {
      for (let i = 0; i < 4; i++) {
        const sent = Date.now();
        sample(sent, (await socket.timeout(2000).emitWithAck('time')) as number);
      }
    };

    const join = async () => {
      const ack = (await socket.timeout(5000).emitWithAck('join', { orgId, auctionId })) as JoinAck;
      if (!ack.ok) {
        setState((current) => ({ ...current, connection: 'denied', message: ack.message ?? null }));
        return;
      }
      seqRef.current = -1;
      accept(ack.snapshot ?? null);
      setState((current) => ({
        ...current,
        connection: 'live',
        canRun: ack.canRun ?? false,
        biddableTeamIds: ack.biddableTeamIds ?? [],
        message: null,
        snapshot: ack.snapshot ?? null,
        autoBids: Object.fromEntries(
          Object.entries(ack.autoBids ?? {}).flatMap(([team, max]) =>
            ack.snapshot?.lot ? [[team, { playerId: ack.snapshot.lot.playerId, max }]] : [],
          ),
        ),
      }));
    };

    socket.on('connect', () => {
      heard();
      void join()
        .then(syncClock)
        .catch(() => undefined);
    });
    let handoff: ReturnType<typeof setTimeout> | undefined;
    socket.on('disconnect', (reason) => {
      setState((current) => ({ ...current, connection: 'reconnecting' }));
      // A node that is shutting down closes its connections on purpose, which Socket.IO does
      // not retry by itself. Reconnect after a random pause so a whole room does not arrive at
      // the next node in the same instant.
      if (reason === 'io server disconnect') {
        handoff = setTimeout(() => socket.connect(), 100 + Math.random() * 900);
      }
    });
    socket.on('connect_error', (error) =>
      setState((current) => ({
        ...current,
        connection: error.message === 'unauthenticated' ? 'denied' : 'reconnecting',
      })),
    );
    socket.io.on('reconnect_failed', () =>
      setState((current) => ({ ...current, connection: 'offline' })),
    );

    socket.on('live:state', accept);
    // The room was rebuilt on the server, so its sequence numbers start over: fetch it afresh
    socket.on('live:resync', () => void join().catch(() => undefined));
    socket.on(
      'live:result',
      ({ result, snapshot }: { result: LiveResult; snapshot: LiveSnapshot }) => {
        if (result.seq <= seqRef.current) return;
        accept(snapshot);
        resultRef.current(result);
      },
    );
    socket.on('live:commentary', (commentary: SaleCommentary) =>
      commentaryRef.current?.(commentary),
    );
    socket.on('live:bid', (event: LiveBidEvent) => {
      if (event.seq <= seqRef.current) return;
      if (event.seq !== seqRef.current + 1) {
        void join();
        return;
      }
      seqRef.current = event.seq;
      setState((current) => {
        const lot = current.snapshot?.lot;
        if (!current.snapshot || !lot || lot.playerId !== event.playerId) return current;
        return {
          ...current,
          snapshot: {
            ...current.snapshot,
            seq: event.seq,
            lot: { ...lot, price: event.price, leaderId: event.leaderId, deadline: event.deadline },
          },
        };
      });
    });

    // Sealed format: only the count of bids changes, never an amount
    socket.on('live:sealed', (event: LiveSealEvent) => {
      if (event.seq <= seqRef.current) return;
      if (event.seq !== seqRef.current + 1) {
        void join();
        return;
      }
      seqRef.current = event.seq;
      setState((current) => {
        const lot = current.snapshot?.lot;
        if (!current.snapshot || !lot || lot.playerId !== event.playerId) return current;
        return {
          ...current,
          snapshot: {
            ...current.snapshot,
            seq: event.seq,
            lot: { ...lot, sealedCount: event.count },
          },
        };
      });
    });

    const goOffline = () => setState((current) => ({ ...current, connection: 'offline' }));
    // Back on the tab or the network: check the link now rather than at the next beat
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      if (socket.connected) beat();
      else socket.connect();
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', recheck);
    document.addEventListener('visibilitychange', recheck);

    return () => {
      clearInterval(beating);
      clearInterval(watching);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', recheck);
      document.removeEventListener('visibilitychange', recheck);
      clearTimeout(handoff);
      socket.emit('leave', { auctionId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [orgId, auctionId]);

  // A lost reply is retried with the same request ID, which the server answers from its first
  // result, so a slow network can never place the same bid twice
  // Nothing is queued while the link is down: a bid sent after reconnecting could reach a later
  // player, which is also why each bid names the player it is for.
  const bid = useCallback(
    async (franchiseId: string, amount: number, playerId?: string): Promise<BidAck> => {
      const socket = socketRef.current;
      if (!socket?.connected) return { ok: false, code: 'not_open', message: 'You are offline' };
      const payload = { auctionId, franchiseId, amount, requestId: requestId(), playerId };
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return (await socket.timeout(3000).emitWithAck('bid', payload)) as BidAck;
        } catch {
          // Timed out: ask again with the same request ID
        }
      }
      return { ok: false, code: 'not_open', message: 'No reply from the server. Try again.' };
    },
    [auctionId],
  );

  const setAutoBid = useCallback(
    async (franchiseId: string, playerId: string, max: number | null): Promise<AutoBidAck> => {
      const socket = socketRef.current;
      if (!socket?.connected) return { ok: false, message: 'You are offline' };
      try {
        const ack = (await socket
          .timeout(3000)
          .emitWithAck('autobid', { auctionId, franchiseId, max })) as AutoBidAck;
        if (ack.ok) {
          setState((current) => {
            const autoBids = { ...current.autoBids };
            if (ack.max === null) delete autoBids[franchiseId];
            else autoBids[franchiseId] = { playerId, max: ack.max };
            return { ...current, autoBids };
          });
        }
        return ack;
      } catch {
        return { ok: false, message: 'No reply from the server. Try again.' };
      }
    },
    [auctionId],
  );

  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  return { ...state, bid, setAutoBid, serverNow };
}
