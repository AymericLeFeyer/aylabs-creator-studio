import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { relayApi } from '../../../infrastructure/brainstorm/api/relayApi.ts';
import {
  EMPTY_BOARD,
  withDefaults,
  type BrainstormBoard,
  type BrainstormMessage,
  type BrainstormProduction,
} from '../../../domain/brainstorm/entities/Brainstorm.ts';

/**
 * Le relais du Mac est-il branché sur le studio ? Sondé toutes les 10 s : il se reconnecte
 * seul après un redéploiement ou une sortie de veille, la page se débloque d'elle-même.
 */
export const useRelayStatus = () =>
  useQuery({
    queryKey: ['relayStatus'],
    queryFn: relayApi.status,
    refetchInterval: 10_000,
  });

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
            setBoard(withDefaults(state.board));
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
        setBoard(withDefaults(state.board));
        setBusy(state.busy);
        setLoaded(true);
      })
      .catch((e: Error) => setError(e.message));
  }, [relayUp, id]);

  // Retour sur la page (onglet repris, téléphone rallumé) : on relit l'état du Mac, où la
  // conversation a pu avancer sans nous.
  useEffect(() => {
    if (!relayUp || !id) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !abort.current)
        void load().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [relayUp, id, load]);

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
            else if (event.type === 'board') setBoard(withDefaults(event.board));
            else if (event.type === 'error') setError(event.message);
          },
          controller.signal,
        );
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      } finally {
        // Le flux a pu couper (studio redéployé, réseau) alors que Claude continue sur le Mac :
        // on relit l'état, qui relance le suivi si le tour n'est pas fini.
        window.setTimeout(() => void load().catch(() => undefined), 1500);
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
    [production, busy, load],
  );

  const addReference = useCallback(
    async (ref: string, note: string) => {
      if (!production || !ref.trim()) return;
      setBoard(withDefaults(await relayApi.addReference(production, ref.trim(), note.trim())));
    },
    [production],
  );

  const generateAngles = useCallback(async () => {
    if (!production) return;
    setBoard(withDefaults(await relayApi.angles(production)));
  }, [production]);

  const stop = useCallback(() => {
    if (id) void relayApi.stop(id);
  }, [id]);

  const reset = useCallback(async () => {
    if (!id) return;
    await relayApi.reset(id);
    setMessages([]);
  }, [id]);

  return {
    messages,
    board,
    busy,
    activity,
    error,
    loaded,
    send,
    stop,
    reset,
    addReference,
    generateAngles,
  };
};
