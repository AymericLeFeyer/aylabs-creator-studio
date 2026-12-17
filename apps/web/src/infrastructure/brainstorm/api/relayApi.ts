import { relayRequest, relayStream } from '../../http/httpClient.ts';
import type {
  BrainstormBoard,
  BrainstormProduction,
  BrainstormState,
  RelayHealth,
} from '../../../domain/brainstorm/entities/Brainstorm.ts';

export type RelayEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; label: string }
  | { type: 'board'; board: BrainstormBoard }
  | { type: 'error'; message: string }
  | { type: 'done' };

export const relayApi = {
  health: () => relayRequest<RelayHealth>('/health'),
  state: (productionId: string) =>
    relayRequest<BrainstormState>(`/state?id=${encodeURIComponent(productionId)}`),
  stop: (productionId: string) =>
    relayRequest<{ ok: boolean }>('/stop', { method: 'POST', body: { id: productionId } }),
  reset: (productionId: string) =>
    relayRequest<{ ok: boolean }>('/reset', { method: 'POST', body: { id: productionId } }),
  /** Un tour de conversation, rendu événement par événement. */
  chat: (
    production: BrainstormProduction,
    text: string,
    onEvent: (event: RelayEvent) => void,
    signal?: AbortSignal,
  ) =>
    relayStream(
      '/chat',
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
