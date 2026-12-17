/**
 * Client HTTP unique de l'application. Aucun `fetch` ne doit apparaître ailleurs :
 * la base d'URL, la sérialisation et le format d'erreur sont décidés ici.
 *
 * En dev, `VITE_API_URL` est vide et Vite proxifie `/api` vers l'API locale.
 * En production, nginx sert le front et proxifie `/api` vers le conteneur de l'API,
 * donc l'URL relative fonctionne dans les deux cas.
 */
const BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Array<{ field: string; message: string }>;

  constructor(
    message: string,
    status: number,
    code: string,
    details: Array<{ field: string; message: string }> = [],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Paramètres de requête ; les valeurs `undefined` sont ignorées. */
  query?: Record<string, string | number | boolean | undefined>;
}

export const request = async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
  const { method = 'GET', body, query } = options;

  const url = new URL(`${BASE_URL}${path}`, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const response = await fetch(url.toString(), {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // 204 No Content : pas de corps à lire.
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const error = payload as {
      error?: string;
      code?: string;
      details?: Array<{ field: string; message: string }>;
    } | null;
    throw new ApiError(
      error?.error ?? `Erreur ${response.status}`,
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.details ?? [],
    );
  }

  return payload as T;
};

/**
 * Le relais de brainstorming tourne **sur le Mac** d'Aymeric (dépôt `~/Git/aylabs-scripts`,
 * `relay/server.mjs`) : il lance Claude Code avec l'abonnement, pas l'API. Autre origine que
 * l'API du studio, d'où ces deux fonctions à part, toujours ici pour qu'aucun `fetch` ne
 * vive ailleurs. `127.0.0.1` et non `localhost` : le relais n'écoute qu'en IPv4.
 */
export const RELAY_URL = (
  import.meta.env.VITE_BRAINSTORM_RELAY_URL ?? 'http://127.0.0.1:4747'
).replace(/\/$/, '');

export const relayRequest = async <T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<T> => {
  const response = await fetch(`${RELAY_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: options.body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    throw new ApiError(
      payload?.error ?? `Relais : erreur ${response.status}`,
      response.status,
      'RELAY',
    );
  }
  return payload as T;
};

/**
 * Un POST dont la réponse est un flux d'événements (`event:` / `data:`), lu au fil de l'eau.
 * `EventSource` ne sait faire que du GET : on découpe le flux à la main.
 */
export const relayStream = async (
  path: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> => {
  const response = await fetch(`${RELAY_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(
      payload?.error ?? `Relais : erreur ${response.status}`,
      response.status,
      'RELAY',
    );
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = 'message';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (data) onEvent(event, JSON.parse(data) as unknown);
    }
  }
};

/**
 * Envoi d'un fichier en **corps brut**, avec sa progression. `fetch` ne sait pas rapporter
 * l'avancement d'un envoi : c'est le seul endroit de l'application qui passe par
 * `XMLHttpRequest`, pour une vidéo de plusieurs centaines de Mo.
 */
export const uploadFile = <T>(
  path: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', new URL(`${BASE_URL}${path}`, window.location.origin).toString());
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError('Envoi interrompu (réseau)', 0, 'NETWORK'));
    xhr.onload = () => {
      const payload = xhr.responseText ? (JSON.parse(xhr.responseText) as unknown) : null;
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }
      const error = payload as { error?: string; code?: string } | null;
      reject(
        new ApiError(error?.error ?? `Erreur ${xhr.status}`, xhr.status, error?.code ?? 'UNKNOWN'),
      );
    };
    xhr.send(file);
  });
