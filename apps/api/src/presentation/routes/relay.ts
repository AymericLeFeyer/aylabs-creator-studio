import express, { Router, type Response } from 'express';
import { z } from 'zod';
import type { Container } from '../../container.ts';
import type { RelayJobType } from '../../application/relay/RelayHub.ts';
import { readToken } from '../helpers.ts';

/**
 * `/api/relay` — le relais du Mac (voir `RelayHub`).
 *
 * - `GET /connect` et `POST /jobs/:id/events` : **le relais**, avec une clé de portée `mcp`
 *   (c'est le même assistant que celui du MCP, avec les mêmes droits de lecture du studio).
 * - `GET /status` et `POST /call` : **la page**, sans clé, comme le reste du studio.
 *
 * Monté avant le parseur JSON global : une dictée d'une minute arrive en base64 dans `/call`.
 */

const callSchema = z.object({
  type: z.enum(['state', 'chat', 'stop', 'reset', 'transcribe', 'reference', 'angles', 'prompter']),
  payload: z.unknown(),
});

const eventsSchema = z.object({
  events: z.array(z.object({ event: z.string().min(1), data: z.unknown() })).max(500),
});

/** Ouvre un flux SSE : pas de cache, pas de tampon nginx, une ligne de vie toutes les 15 s. */
const openStream = (res: Response) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  return { send, stop: () => clearInterval(ping) };
};

export const relayRouter = (container: Container): Router => {
  const router = Router();
  const hub = container.relayHub;
  router.use(express.json({ limit: '30mb' }));

  const requireRelayKey: express.RequestHandler = (req, _res, next) => {
    container.manageIntegrations.authenticate(readToken(req), 'mcp');
    next();
  };

  router.get('/status', (_req, res) => {
    res.set('Cache-Control', 'no-store').json(hub.status());
  });

  router.get('/connect', requireRelayKey, (req, res) => {
    let info: Record<string, unknown> = {};
    try {
      info = JSON.parse(req.get('x-relay-info') ?? '{}') as Record<string, unknown>;
    } catch {
      /* infos facultatives */
    }
    const stream = openStream(res);
    const detach = hub.attach(stream.send, info);
    stream.send('hello', { ok: true });
    // `res`, pas `req` : la requête se ferme dès son corps lu, la réponse à la déconnexion.
    res.on('close', () => {
      stream.stop();
      detach();
    });
  });

  router.post('/jobs/:id/events', requireRelayKey, (req, res) => {
    const { events } = eventsSchema.parse(req.body);
    const known = hub.deliver(
      String(req.params.id),
      events.map((e) => ({ event: e.event, data: e.data ?? null })),
    );
    res.status(known ? 204 : 410).end();
  });

  router.post('/call', (req, res) => {
    const { type, payload } = callSchema.parse(req.body);
    let closed = false;
    let stream: ReturnType<typeof openStream> | null = null;
    const job = hub.dispatch(type as RelayJobType, payload, (event) => {
      if (closed || !stream) return;
      if (event.event === 'end') {
        stream.stop();
        res.end();
        closed = true;
        return;
      }
      stream.send(event.event, event.data);
    });
    if (!job) {
      res
        .status(503)
        .json({ error: 'Le relais du Mac n’est pas connecté.', code: 'RELAY_OFFLINE' });
      return;
    }
    stream = openStream(res);
    // L'onglet fermé n'arrête pas le travail : Claude finit d'écrire ses fichiers. On cesse
    // seulement de lui transmettre les événements.
    res.on('close', () => {
      closed = true;
      stream?.stop();
    });
  });

  return router;
};
