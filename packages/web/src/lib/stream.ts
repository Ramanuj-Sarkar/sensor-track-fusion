import type { Arena, ServerMessage, Snapshot } from '@tfc/shared';

/** ~90 s of history at the server's 10 Hz tick. */
export const HISTORY_LIMIT = 900;

export interface StreamState {
  connection: 'connecting' | 'open' | 'closed';
  arena: Arena | null;
  history: Snapshot[];
  /** Index into `history` being viewed, or null to follow the live edge. */
  cursor: number | null;
  lastError: string | null;
}

export type StreamAction =
  | { type: 'connecting' }
  | { type: 'closed' }
  | { type: 'message'; message: ServerMessage }
  | { type: 'scrub'; index: number | null };

export const initialStreamState: StreamState = {
  connection: 'connecting',
  arena: null,
  history: [],
  cursor: null,
  lastError: null,
};

/** Append to a bounded buffer; returns a new array and never exceeds `limit`. */
export function pushBounded<T>(items: readonly T[], item: T, limit: number): T[] {
  const next = [...items, item];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

export function streamReducer(state: StreamState, action: StreamAction): StreamState {
  switch (action.type) {
    case 'connecting':
      return { ...state, connection: 'connecting' };
    case 'closed':
      return { ...state, connection: 'closed' };
    case 'scrub': {
      if (action.index === null || state.history.length === 0) return { ...state, cursor: null };
      const clamped = Math.max(0, Math.min(state.history.length - 1, Math.trunc(action.index)));
      // Scrubbing to the newest frame means "go live".
      return { ...state, cursor: clamped === state.history.length - 1 ? null : clamped };
    }
    case 'message':
      return applyMessage(state, action.message);
  }
}

function applyMessage(state: StreamState, message: ServerMessage): StreamState {
  switch (message.type) {
    case 'hello':
      return { ...state, connection: 'open', arena: message.arena, history: [], cursor: null, lastError: null };
    case 'error':
      return { ...state, lastError: message.message };
    case 'snapshot': {
      const last = state.history[state.history.length - 1];
      // Server restarted or was reset: the old timeline is meaningless.
      if (last && message.time < last.time) return { ...state, history: [message], cursor: null };
      // Paused: same sim time, refreshed metadata. Replace instead of growing the buffer.
      if (last && message.time === last.time) {
        return { ...state, history: [...state.history.slice(0, -1), message] };
      }
      const history = pushBounded(state.history, message, HISTORY_LIMIT);
      const dropped = state.history.length + 1 - history.length;
      // Keep a scrubbed view pinned to the same frame as old frames fall off the front.
      const cursor = state.cursor === null ? null : state.cursor - dropped;
      return { ...state, history, cursor: cursor !== null && cursor < 0 ? 0 : cursor };
    }
  }
}

export function viewedSnapshot(state: StreamState): Snapshot | undefined {
  return state.cursor === null ? state.history[state.history.length - 1] : state.history[state.cursor];
}
