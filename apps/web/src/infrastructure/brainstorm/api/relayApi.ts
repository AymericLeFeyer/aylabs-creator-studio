import { request, streamRequest } from '../../http/httpClient.ts';
import type {
  BrainstormBoard,
  BrainstormProduction,
  BrainstormState,
  RelayStatus,
} from '../../../domain/brainstorm/entities/Brainstorm.ts';

/**
 * Le relais du Mac, **à travers l'API du studio** (`/api/relay`) : la page ne parle jamais au
 * Mac directement. Chaque appel devient un travail que le studio pousse au relais, et dont
 * les événements reviennent en flux.
 */

export type RelayEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; label: string }
  | { type: 'board'; board: BrainstormBoard }
  | { type: 'error'; message: string }
  | { type: 'done' };

type JobType =
  'state' | 'chat' | 'stop' | 'reset' | 'transcribe' | 'reference' | 'angles' | 'prompter';

const call = (
  type: JobType,
  payload: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
) => streamRequest('/api/relay/call', { type, payload }, onEvent, signal);

/** Un travail qui rend une seule valeur (l'événement `expected`), ou lève l'erreur du relais. */
const callFor = async <T>(type: JobType, payload: unknown, expected?: string): Promise<T> => {
  let result: T | undefined;
  let failure: string | null = null;
  await call(type, payload, (event, data) => {
    if (event === expected) result = data as T;
    else if (event === 'error') failure = String((data as { message?: unknown }).message);
  });
  if (failure) throw new Error(failure);
  return result as T;
};

export const relayApi = {
  status: () => request<RelayStatus>('/api/relay/status'),
  state: (productionId: string) => callFor<BrainstormState>('state', { id: productionId }, 'state'),
  stop: (productionId: string) => callFor<void>('stop', { id: productionId }),
  reset: (productionId: string) => callFor<void>('reset', { id: productionId }),
  /** La dictée → texte, par Whisper sur le Mac. */
  transcribe: (audio: string, mime: string) =>
    callFor<{ text: string; ms: number }>('transcribe', { audio, mime }, 'text'),
  /** Ajoute un lien ou un nom à `references.md`, sans attendre Claude (il le lit au tour suivant). */
  addReference: (production: BrainstormProduction, ref: string, note: string) =>
    callFor<BrainstormBoard>('reference', { production, ref, note }, 'board'),
  /** Claude pose les angles de tournage du studio sur script.md (balises `{{Angle}}`). */
  angles: (production: BrainstormProduction) =>
    callFor<BrainstormBoard>('angles', { production }, 'board'),
  /**
   * Le script **enregistré** de la vidéo part sur le prompteur Elgato : le relais le relit au
   * studio, le met en markdown sans les angles et l'écrit dans le dossier des scripts
   * d'Elgato Studio. Rend le nom du fichier écrit.
   */
  prompter: (production: Pick<BrainstormProduction, 'id' | 'title'>) =>
    callFor<{ file: string }>('prompter', { production }, 'prompter'),
  /** Un tour de conversation, rendu événement par événement. */
  chat: (
    production: BrainstormProduction,
    text: string,
    onEvent: (event: RelayEvent) => void,
    signal?: AbortSignal,
  ) =>
    call(
      'chat',
      { production, text },
      (event, data) => {
        const payload = data as Record<string, unknown>;
        if (event === 'delta') onEvent({ type: 'delta', text: String(payload.text ?? '') });
        else if (event === 'tool')
          onEvent({ type: 'tool', name: String(payload.name), label: String(payload.label) });
        else if (event === 'board')
          onEvent({ type: 'board', board: payload as unknown as BrainstormBoard });
        else if (event === 'error') onEvent({ type: 'error', message: String(payload.message) });
        else if (event === 'done') onEvent({ type: 'done' });
      },
      signal,
    ),
};
