import http from 'node:http';
import https from 'node:https';
import type { AiRequest } from '../../../domain/ai/repositories/AiRepository.ts';
import type { MailAgent } from '../../../domain/mail/repositories/MailRepository.ts';
import { upstream } from '../../../shared/errors.ts';

/** Un POST JSON qui attend aussi longtemps qu'il faut (rend le statut et le corps). */
export type LongPost = (
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
) => Promise<{ status: number; body: string }>;

/**
 * Par node:http et non `fetch` : le QG ne répond qu'une fois la Secrétaire arrivée au bout,
 * ce qui peut dépasser les 5 minutes que `fetch` (undici) accorde aux en-têtes.
 */
export const longPost: LongPost = (url, headers, body, timeoutMs) =>
  new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.request(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'content-length': Buffer.byteLength(body) },
        signal: AbortSignal.timeout(timeoutMs),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 500, body: Buffer.concat(chunks).toString('utf8') }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(body);
  });

/**
 * La Secrétaire du QG AyLabs : c'est elle qui tient la boîte mail. Le studio lui confie chaque
 * tâche (résumé, brouillon, traduction, dates, note de vidéo) ; le QG la passe au moteur du Mac,
 * où elle répond avec l'IA locale (Ollama). **Les mails ne partent dans aucun cloud.**
 *
 * Comme les autres clients d'IA, elle ne fait que rendre du texte (ou du JSON avec un
 * `schema`) : rien n'est envoyé à sa place.
 */
export class QgSecretaryClient implements MailAgent {
  private readonly url: string | null;
  private readonly token: string | null;
  private readonly post: LongPost;

  constructor(qgUrl: string | null, token: string | null, post: LongPost = longPost) {
    this.url = qgUrl ? `${qgUrl.replace(/\/+$/, '')}/api/agent/secretaire` : null;
    this.token = token;
    this.post = post;
  }

  configured(): boolean {
    return !!this.url && !!this.token;
  }

  async complete(request: AiRequest & { label?: string }): Promise<string> {
    if (!this.url || !this.token) {
      throw upstream('La Secrétaire du QG n’est pas branchée : QG_URL et QG_AGENT_TOKEN manquent.');
    }
    let res: { status: number; body: string };
    try {
      res = await this.post(
        this.url,
        { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
        JSON.stringify(request),
        16 * 60_000,
      );
    } catch (error) {
      throw upstream(
        `La Secrétaire est injoignable : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    let json: { text?: unknown; error?: unknown } = {};
    try {
      json = JSON.parse(res.body);
    } catch {
      /* réponse illisible : traitée plus bas */
    }
    if (res.status === 401)
      throw upstream('Le QG refuse la clé de la Secrétaire (QG_AGENT_TOKEN).');
    if (res.status !== 200) {
      const why = typeof json.error === 'string' ? json.error : `erreur ${res.status}`;
      throw upstream(`La Secrétaire n’a pas pu répondre : ${why}`);
    }
    const text = typeof json.text === 'string' ? json.text.trim() : '';
    if (!text) throw upstream('La Secrétaire n’a rien répondu.');
    // un schéma : le JSON seul, sans bloc de code autour
    if (request.schema) return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return text;
  }
}
