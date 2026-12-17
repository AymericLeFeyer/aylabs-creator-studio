import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Dictée du navigateur (Web Speech API, `fr-FR`) en mode **talkie-walkie** : on lance, on
 * parle aussi longtemps qu'on veut, on arrête — et c'est seulement là que le texte part.
 * Pas d'écoute permanente ni de détection de fin de phrase : ce n'est pas un appel.
 *
 * Chrome coupe la reconnaissance après un long silence même en `continuous` : tant que
 * l'utilisateur n'a pas arrêté, on la relance et le texte déjà reconnu est conservé.
 * Chrome envoie l'audio aux serveurs de Google ; Safari passe par la dictée d'Apple.
 */

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

const getCtor = (): RecognitionCtor | undefined => {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ');

export const useDictation = () => {
  const supported = typeof window !== 'undefined' && Boolean(getCtor());
  const [listening, setListening] = useState(false);
  const [finalText, setFinalText] = useState('');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognition = useRef<Recognition | null>(null);
  const wanted = useRef(false); // l'utilisateur veut encore parler
  const finalRef = useRef('');
  const interimRef = useRef('');
  const finish = useRef<((text: string) => void) | null>(null);

  const spawn = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = 'fr-FR';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (event) => {
      let pending = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result) continue;
        if (result.isFinal) finalRef.current = join(finalRef.current, result[0].transcript);
        else pending += result[0].transcript;
      }
      interimRef.current = pending;
      setFinalText(finalRef.current);
      setInterim(pending);
    };
    r.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      setError(
        event.error === 'not-allowed'
          ? 'Micro refusé : autorise-le pour ce site dans le navigateur.'
          : `Dictée : ${event.error}`,
      );
      wanted.current = false;
    };
    r.onend = () => {
      // Ce qui était encore en cours de reconnaissance compte aussi.
      if (interimRef.current) {
        finalRef.current = join(finalRef.current, interimRef.current);
        interimRef.current = '';
        setFinalText(finalRef.current);
        setInterim('');
      }
      if (wanted.current) {
        try {
          r.start();
          return;
        } catch {
          /* relance refusée : on termine */
        }
      }
      recognition.current = null;
      setListening(false);
      finish.current?.(finalRef.current);
      finish.current = null;
    };
    recognition.current = r;
    r.start();
  }, []);

  /** Démarre une prise de parole. `seed` : texte déjà tapé, que la dictée prolonge. */
  const start = useCallback(
    (seed = '') => {
      if (!supported || recognition.current) return;
      setError(null);
      finalRef.current = seed.trim();
      interimRef.current = '';
      setFinalText(finalRef.current);
      setInterim('');
      wanted.current = true;
      setListening(true);
      try {
        spawn();
      } catch (e) {
        wanted.current = false;
        setListening(false);
        setError((e as Error).message);
      }
    },
    [supported, spawn],
  );

  /** Arrête et rend tout le texte, une fois les derniers mots reconnus. */
  const stop = useCallback(
    () =>
      new Promise<string>((resolve) => {
        wanted.current = false;
        if (!recognition.current) {
          resolve(finalRef.current);
          return;
        }
        finish.current = resolve;
        recognition.current.stop();
      }),
    [],
  );

  /** Abandonne la prise de parole sans rien garder. */
  const cancel = useCallback(() => {
    wanted.current = false;
    finish.current = null;
    recognition.current?.abort();
    finalRef.current = '';
    interimRef.current = '';
    setFinalText('');
    setInterim('');
  }, []);

  useEffect(
    () => () => {
      wanted.current = false;
      recognition.current?.abort();
    },
    [],
  );

  return {
    supported,
    listening,
    text: join(finalText, interim),
    finalText,
    interim,
    error,
    start,
    stop,
    cancel,
  };
};
