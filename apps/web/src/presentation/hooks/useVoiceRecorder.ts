import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Enregistrement de la voix en mode **talkie-walkie** : on lance, on parle aussi longtemps
 * qu'on veut, on arrête — le message ne part qu'à ce moment-là. Pas d'écoute permanente ni de
 * détection de fin de phrase : ce n'est pas un appel.
 *
 * Pour qu'une longue tirade ne fasse pas attendre à la fin, l'enregistrement est **découpé aux
 * pauses** : après `MIN_SEGMENT` secondes, le premier silence ferme un morceau (au plus tard à
 * `MAX_SEGMENT`), rendu par `onSegment` pendant qu'on continue de parler. La page le transcrit
 * aussitôt ; à l'arrêt, il ne reste que le dernier morceau à transcrire.
 * Chaque morceau est un fichier complet : un nouveau `MediaRecorder` démarre sur le même micro
 * juste avant que l'ancien s'arrête, sans trou.
 *
 * `MediaRecorder` plutôt que la dictée du navigateur : Firefox n'a pas de reconnaissance
 * vocale, et l'audio reste à la maison au lieu de partir chez Google ou Apple.
 */

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/webm',
  'audio/mp4',
];

/** Un morceau se ferme au premier silence après ce délai (s)… */
const MIN_SEGMENT = 20;
/** …ou de force à celui-ci, si on parle sans pause. */
const MAX_SEGMENT = 60;
/** Durée de silence qui marque une pause (ms). */
const PAUSE_MS = 700;
/** Niveau (0–1) sous lequel on considère que c'est le silence. */
const SILENCE = 0.08;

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

export const useVoiceRecorder = (onSegment?: (segment: Recording) => void) => {
  const supported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const startedAt = useRef(0);
  const cleanup = useRef<(() => void) | null>(null);
  const resolver = useRef<((rec: Recording | null) => void) | null>(null);
  const discard = useRef(false);
  const segmentCb = useRef(onSegment);
  useEffect(() => {
    segmentCb.current = onSegment;
  }, [onSegment]);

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
    discard.current = false;
    let segmentStart = Date.now();

    /**
     * Un enregistreur pour un morceau. Arrêté par `stop()`, c'est le dernier (il part par la
     * promesse de `stop`) ; coupé à une pause par `cut()`, il part par `onSegment`.
     */
    const open = () => {
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const begun = Date.now();
      let final = true;
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      rec.onstop = () => {
        const type = rec.mimeType || mime || 'audio/webm';
        const blob = new Blob(chunks, { type });
        const duration = (Date.now() - begun) / 1000;
        if (!final) {
          if (!discard.current && blob.size > 0)
            void toBase64(blob).then((audio) =>
              segmentCb.current?.({ audio, mime: type, seconds: duration }),
            );
          return;
        }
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
      rec.start(1000);
      return {
        rec,
        cut: () => {
          final = false;
          rec.stop();
        },
      };
    };

    let current = open();
    recorder.current = current.rec;

    // Niveau du micro, chronomètre et détection des pauses, à chaque image.
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    let quietSince: number | null = null;
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value - 128));
      const lvl = Math.min(1, peak / 64);
      const now = Date.now();
      setLevel(lvl);
      setSeconds(Math.floor((now - startedAt.current) / 1000));

      quietSince = lvl < SILENCE ? (quietSince ?? now) : null;
      const age = (now - segmentStart) / 1000;
      const paused = quietSince !== null && now - quietSince >= PAUSE_MS;
      if (segmentCb.current && ((age >= MIN_SEGMENT && paused) || age >= MAX_SEGMENT)) {
        // le morceau suivant tourne avant qu'on coupe le précédent : pas de trou
        const previous = current;
        current = open();
        recorder.current = current.rec;
        segmentStart = now;
        quietSince = null;
        previous.cut();
      }
      frame = requestAnimationFrame(tick);
    };
    cleanup.current = () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    };

    startedAt.current = Date.now();
    setSeconds(0);
    setRecording(true);
    frame = requestAnimationFrame(tick);
  }, [supported]);

  /** Arrête et rend le dernier morceau (`null` s'il est vide). */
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
