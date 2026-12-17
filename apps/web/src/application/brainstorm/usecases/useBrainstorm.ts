import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { relayApi } from '../../../infrastructure/brainstorm/api/relayApi.ts';
import {
  EMPTY_BOARD,
  type BrainstormBoard,
  type BrainstormMessage,
  type BrainstormProduction,
} from '../../../domain/brainstorm/entities/Brainstorm.ts';

/**
 * Le relais tourne sur le Mac : on le sonde toutes les 5 s tant qu'il ne répond pas, pour
 * que la page se débloque seule quand il démarre. Pas de `retry` : une absence est un état,
 * pas une panne.
 */
export const useRelayHealth = (enabled = true) =>
  useQuery({
    queryKey: ['brainstormRelay'],
    queryFn: relayApi.health,
    enabled,
    retry: false,
    refetchInterval: (query) => (query.state.status === 'error' ? 5000 : 30000),
  });

/**
 * Le relais n'existe que sur le Mac (il écoute sur `127.0.0.1`). Un iPad se dit aussi
 * « Macintosh » : on l'écarte par l'écran tactile.
 */
export const isRelayHost = () =>
  typeof navigator !== 'undefined' &&
  /Macintosh/.test(navigator.userAgent) &&
  navigator.maxTouchPoints === 0;

/**
 * La conversation d'une vidéo. Pas de TanStack Query pour le fil : il se construit
 * morceau par morceau pendant que Claude écrit, ce qu'un cache de requêtes ne sait pas faire.
 */
export const useBrainstorm = (production: BrainstormProduction | null, relayUp: boolean) => {
  const [messages, setMessages] = useState<BrainstormMessage[]>([]);
  const [board, setBoard] = useState<BrainstormBoard>(EMPTY_BOARD);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const id = production?.id;

  const load = useCallback(
    () =>
      id
        ? relayApi.state(id).then((state) => {
            setMessages(state.history);
            setBoard(state.board);
            setBusy(state.busy);
            setLoaded(true);
          })
        : Promise.resolve(),
    [id],
  );

  useEffect(() => {
    if (!relayUp || !id) return;
    relayApi
      .state(id)
      .then((state) => {
        setMessages(state.history);
        setBoard(state.board);
        setBusy(state.busy);
        setLoaded(true);
      })
      .catch((e: Error) => setError(e.message));
  }, [relayUp, id]);

  // Un tour lancé depuis un autre onglet (ou avant un rechargement) : on attend qu'il finisse.
  useEffect(() => {
    if (!busy || abort.current) return;
    const timer = window.setInterval(() => void load().catch(() => undefined), 3000);
    return () => window.clearInterval(timer);
  }, [busy, load]);

  const send = useCallback(
    async (text: string) => {
      if (!production || busy || !text.trim()) return;
      setError(null);
      setBusy(true);
      setActivity('Réfléchit…');
      setMessages((current) => [
        ...current,
        { role: 'user', text: text.trim() },
        { role: 'assistant', text: '' },
      ]);
      const controller = new AbortController();
      abort.current = controller;
      try {
        await relayApi.chat(
          production,
          text,
          (event) => {
            if (event.type === 'delta') {
              setActivity(null);
              setMessages((current) => {
                const next = [...current];
                const last = next[next.length - 1];
                if (last?.role === 'assistant')
                  next[next.length - 1] = { ...last, text: last.text + event.text };
                return next;
              });
            } else if (event.type === 'tool') setActivity(event.label);
            else if (event.type === 'board') setBoard(event.board);
            else if (event.type === 'error') setError(event.message);
          },
          controller.signal,
        );
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      } finally {
        abort.current = null;
        setBusy(false);
        setActivity(null);
        // Une réponse vide (tour interrompu) ne laisse pas de bulle fantôme.
        setMessages((current) =>
          current.filter(
            (m, i) => !(i === current.length - 1 && m.role === 'assistant' && !m.text.trim()),
          ),
        );
      }
    },
    [production, busy],
  );

  const stop = useCallback(() => {
    if (id) void relayApi.stop(id);
  }, [id]);

  const reset = useCallback(async () => {
    if (!id) return;
    await relayApi.reset(id);
    setMessages([]);
  }, [id]);

  return { messages, board, busy, activity, error, loaded, send, stop, reset };
};
