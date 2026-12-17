import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Enregistrement de la voix en mode **talkie-walkie** : on lance, on parle aussi longtemps
 * qu'on veut, on arrête — et c'est seulement là que l'audio part (vers Whisper, sur le Mac).
 * Pas d'écoute permanente ni de détection de fin de phrase : ce n'est pas un appel.
 *
 * `MediaRecorder` plutôt que la dictée du navigateur : Firefox n'a pas de reconnaissance
 * vocale, et l'audio reste à la maison au lieu de partir chez Google ou Apple.
 * Un `AnalyserNode` donne le niveau du micro, pour voir que ça capte.
 */

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/webm',
  'audio/mp4',
];

const pickMime = () =>
  typeof MediaRecorder === 'undefined'
    ? ''
    : (MIME_CANDIDATES.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? '');

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () =>
      reject(reader.error ?? new Error('Lecture de l’enregistrement impossible'));
    reader.readAsDataURL(blob);
  });

export interface Recording {
  audio: string;
  mime: string;
  seconds: number;
}

export const useVoiceRecorder = () => {
  const supported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const cleanup = useRef<(() => void) | null>(null);
  const resolver = useRef<((rec: Recording | null) => void) | null>(null);
  const discard = useRef(false);

  const release = () => {
    cleanup.current?.();
    cleanup.current = null;
    recorder.current = null;
    setRecording(false);
    setLevel(0);
  };

  const start = useCallback(async () => {
    if (!supported || recorder.current) return;
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (e) {
      setError(
        (e as Error).name === 'NotAllowedError'
          ? 'Micro refusé : autorise-le pour ce site dans le navigateur.'
          : `Micro indisponible : ${(e as Error).message}`,
      );
      return;
    }
    const mime = pickMime();
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    chunks.current = [];
    discard.current = false;
    rec.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.current.push(event.data);
    };
    rec.onstop = () => {
      const type = rec.mimeType || mime || 'audio/webm';
      const blob = new Blob(chunks.current, { type });
      const duration = (Date.now() - startedAt.current) / 1000;
      const done = resolver.current;
      resolver.current = null;
      release();
      if (discard.current || blob.size === 0) {
        done?.(null);
        return;
      }
      void toBase64(blob).then(
        (audio) => done?.({ audio, mime: type, seconds: duration }),
        () => done?.(null),
      );
    };

    // Niveau du micro et chronomètre, rafraîchis à chaque image.
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value - 128));
      setLevel(Math.min(1, peak / 64));
      setSeconds(Math.floor((Date.now() - startedAt.current) / 1000));
      frame = requestAnimationFrame(tick);
    };
    cleanup.current = () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    };

    recorder.current = rec;
    startedAt.current = Date.now();
    setSeconds(0);
    setRecording(true);
    rec.start(1000);
    frame = requestAnimationFrame(tick);
  }, [supported]);

  /** Arrête et rend l'enregistrement (`null` s'il est vide). */
  const stop = useCallback(
    () =>
      new Promise<Recording | null>((resolve) => {
        const rec = recorder.current;
        if (!rec) {
          resolve(null);
          return;
        }
        resolver.current = resolve;
        rec.stop();
      }),
    [],
  );

  /** Abandonne l'enregistrement, rien ne part. */
  const cancel = useCallback(() => {
    discard.current = true;
    recorder.current?.stop();
  }, []);

  useEffect(
    () => () => {
      discard.current = true;
      recorder.current?.stop();
      cleanup.current?.();
    },
    [],
  );

  return { supported, recording, seconds, level, error, start, stop, cancel };
};
