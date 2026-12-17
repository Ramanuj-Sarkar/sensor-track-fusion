import { useCallback, useEffect, useReducer, useRef } from 'react';
import { parseServerMessage, type ClientMessage } from '@tfc/shared';
import { initialStreamState, streamReducer } from './stream';

/** Connects to the fusion server, validates every frame against the shared schema, and reconnects with backoff. */
export function useTrackStream(url: string) {
  const [state, dispatch] = useReducer(streamReducer, initialStreamState);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      dispatch({ type: 'connecting' });
      const ws = new WebSocket(url);
      socketRef.current = ws;
      ws.onopen = () => (retry = 0);
      ws.onmessage = (event) => {
        const parsed = parseServerMessage(String(event.data));
        if (parsed.ok) dispatch({ type: 'message', message: parsed.value });
        else console.warn('dropping invalid server frame:', parsed.error);
      };
      ws.onclose = () => {
        dispatch({ type: 'closed' });
        if (disposed) return;
        timer = setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
      };
    };
    connect();

    return () => {
      disposed = true;
      clearTimeout(timer);
      socketRef.current?.close();
    };
  }, [url]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = socketRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const scrub = useCallback((index: number | null) => dispatch({ type: 'scrub', index }), []);

  return { state, send, scrub };
}
