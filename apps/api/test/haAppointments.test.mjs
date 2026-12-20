import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { buildContainer } from '../src/container.ts';
import { loadConfig } from '../src/config.ts';
import { closeDatabase } from '../src/infrastructure/db/database.ts';

const PERSO = 'calendar.lefeyer_aymeric_gmail_com';
const COUPLE = 'calendar.aymeric_emilie';
const TOKEN = 'ha-token-fixture';

/** Une trame texte serveur → client (jamais masquée). */
const frame = (text) => {
  const payload = Buffer.from(text);
  const header =
    payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 0xff]);
  return Buffer.concat([header, payload]);
};

/** Lit les trames texte client → serveur (masquées) d'un tampon ; rend le reste non lu. */
const readFrames = (buffer, onText, onClose) => {
  let offset = 0;
  while (buffer.length - offset >= 2) {
    const opcode = buffer[offset] & 0x0f;
    let length = buffer[offset + 1] & 0x7f;
    let pos = offset + 2;
    if (length === 126) {
      if (buffer.length < pos + 2) break;
      length = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (length === 127) {
      length = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }
    if (buffer.length < pos + 4 + length) break;
    const mask = buffer.subarray(pos, pos + 4);
    const data = Buffer.from(buffer.subarray(pos + 4, pos + 4 + length));
    for (let i = 0; i < data.length; i += 1) data[i] ^= mask[i % 4];
    if (opcode === 0x1) onText(data.toString());
    if (opcode === 0x8) onClose();
    offset = pos + 4 + length;
  }
  return buffer.subarray(offset);
};

/**
 * Un faux Home Assistant : REST (lecture d'une journée, `create_event`) et WebSocket
 * (`calendar/event/update` / `delete`). `updateSupported: false` imite Google.
 */
const fakeHa = async ({ updateSupported = true } = {}) => {
  const calendars = {
    [PERSO]: [
      {
        uid: 'evt-test',
        summary: 'test',
        description: 'note',
        start: { dateTime: '2026-12-20T18:00:00+01:00' },
        end: { dateTime: '2026-12-20T19:00:00+01:00' },
      },
    ],
    [COUPLE]: [],
  };
  const log = [];
  let nextUid = 1;

  const server = createServer((req, res) => {
    assert.equal(req.headers.authorization, `Bearer ${TOKEN}`);
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname.startsWith('/api/calendars/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/calendars/'.length));
      const day = url.searchParams.get('start').slice(0, 10);
      const rows = (calendars[id] ?? []).filter(
        (e) => (e.start.dateTime ?? e.start.date).slice(0, 10) === day,
      );
      res.end(JSON.stringify(rows));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/services/calendar/create_event') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const input = JSON.parse(body);
        log.push({ type: 'create', ...input });
        calendars[input.entity_id].push({
          uid: `new-${nextUid++}`,
          summary: input.summary,
          description: input.description,
          start: { dateTime: input.start_date_time.replace(' ', 'T') },
          end: { dateTime: input.end_date_time.replace(' ', 'T') },
        });
        res.end('[]');
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1')
      .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const send = (message) => socket.write(frame(JSON.stringify(message)));
    send({ type: 'auth_required', ha_version: '2026.12.0' });
    let pending = Buffer.alloc(0);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      pending = readFrames(
        Buffer.concat([pending, chunk]),
        (text) => {
          const message = JSON.parse(text);
          if (message.type === 'auth') {
            send({ type: message.access_token === TOKEN ? 'auth_ok' : 'auth_invalid' });
            return;
          }
          log.push(message);
          const events = calendars[message.entity_id] ?? [];
          const index = events.findIndex((e) => e.uid === message.uid);
          const fail = (code, msg) =>
            send({ id: message.id, type: 'result', success: false, error: { code, message: msg } });
          if (message.uid === 'boom') {
            fail('failed', 'Calendar is read only');
          } else if (message.type === 'calendar/event/update' && !updateSupported) {
            fail('not_supported', 'Calendar does not support event update');
          } else if (index === -1) {
            fail('failed', 'Error while deleting event: <HttpError 404 "Not Found">');
          } else if (message.type === 'calendar/event/delete') {
            events.splice(index, 1);
            send({ id: message.id, type: 'result', success: true, result: null });
          } else if (message.type === 'calendar/event/update') {
            const { summary, dtstart, dtend, description } = message.event;
            events[index] = {
              uid: message.uid,
              summary,
              description,
              start: { dateTime: dtstart },
              end: { dateTime: dtend },
            };
            send({ id: message.id, type: 'result', success: true, result: null });
          }
        },
        () => socket.end(),
      );
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { baseUrl, calendars, log, close: () => server.close() };
};

const setup = async (t, options) => {
  const ha = await fakeHa(options);
  const container = buildContainer({ ...loadConfig(), databasePath: ':memory:' });
  container.planningSettings.update({
    calendarBaseUrl: ha.baseUrl,
    calendarToken: TOKEN,
    busyCalendarIds: [PERSO, COUPLE],
  });
  t.after(() => {
    ha.close();
    closeDatabase();
  });
  return { ha, planning: container.managePlanning };
};

test('renommer « test » en « test 3 » passe par calendar/event/update, heures gardées', async (t) => {
  const { ha, planning } = await setup(t);
  await planning.updateAppointment({
    calendarId: PERSO,
    uid: 'evt-test',
    date: '2026-12-20',
    changes: { summary: 'test 3' },
  });
  const update = ha.log.find((m) => m.type === 'calendar/event/update');
  assert.equal(update.uid, 'evt-test');
  assert.equal(update.recurrence_id, undefined);
  assert.deepEqual(update.event, {
    summary: 'test 3',
    dtstart: '2026-12-20T18:00:00+01:00',
    dtend: '2026-12-20T19:00:00+01:00',
    description: 'note',
  });
  assert.equal(ha.calendars[PERSO][0].summary, 'test 3');
});

test('déplacer un rendez-vous : nouvelle date et nouvelles heures, sans décalage', async (t) => {
  const { ha, planning } = await setup(t);
  await planning.updateAppointment({
    calendarId: PERSO,
    uid: 'evt-test',
    date: '2026-12-20',
    changes: { date: '2026-12-21', startTime: '20:00', endTime: '21:30' },
  });
  const update = ha.log.find((m) => m.type === 'calendar/event/update');
  assert.equal(update.event.dtstart, '2026-12-21T20:00:00');
  assert.equal(update.event.dtend, '2026-12-21T21:30:00');
  assert.equal(update.event.summary, 'test');
});

test('changer seulement le jour garde les heures', async (t) => {
  const { ha, planning } = await setup(t);
  await planning.updateAppointment({
    calendarId: PERSO,
    uid: 'evt-test',
    date: '2026-12-20',
    changes: { date: '2026-12-22' },
  });
  const update = ha.log.find((m) => m.type === 'calendar/event/update');
  assert.equal(update.event.dtstart, '2026-12-22T18:00:00');
  assert.equal(update.event.dtend, '2026-12-22T19:00:00');
});

test('fin avant début après déplacement : 400, rien n’est envoyé', async (t) => {
  const { ha, planning } = await setup(t);
  await assert.rejects(
    planning.updateAppointment({
      calendarId: PERSO,
      uid: 'evt-test',
      date: '2026-12-20',
      changes: { startTime: '19:30' },
    }),
    (error) => error.status === 400,
  );
  assert.equal(ha.log.length, 0);
});

test('agenda sans modification (Google) : recréé avec les nouvelles valeurs, puis l’ancien supprimé', async (t) => {
  const { ha, planning } = await setup(t, { updateSupported: false });
  await planning.updateAppointment({
    calendarId: PERSO,
    uid: 'evt-test',
    date: '2026-12-20',
    changes: { summary: 'test 3' },
  });
  const create = ha.log.find((m) => m.type === 'create');
  assert.equal(create.summary, 'test 3');
  assert.equal(create.start_date_time, '2026-12-20 18:00:00');
  assert.equal(create.end_date_time, '2026-12-20 19:00:00');
  assert.equal(create.description, 'note');
  assert.deepEqual(
    ha.calendars[PERSO].map((e) => e.summary),
    ['test 3'],
  );
  assert.equal(ha.log.at(-1).type, 'calendar/event/delete');
});

test('supprimer : calendar/event/delete, puis 404 si on recommence', async (t) => {
  const { ha, planning } = await setup(t);
  await planning.deleteAppointment({ calendarId: PERSO, uid: 'evt-test' });
  assert.equal(ha.calendars[PERSO].length, 0);
  await assert.rejects(
    planning.deleteAppointment({ calendarId: PERSO, uid: 'evt-test' }),
    (error) => error.status === 404,
  );
});

test('renommer un événement absent du jour annoncé : 404', async (t) => {
  const { planning } = await setup(t);
  await assert.rejects(
    planning.updateAppointment({
      calendarId: PERSO,
      uid: 'evt-test',
      date: '2026-12-21',
      changes: { summary: 'x' },
    }),
    (error) => error.status === 404,
  );
});

test('un agenda hors de ceux permis : 400, Home Assistant n’est pas appelé', async (t) => {
  const { ha, planning } = await setup(t);
  await assert.rejects(
    planning.deleteAppointment({ calendarId: 'calendar.mealie', uid: 'evt-test' }),
    (error) => error.status === 400,
  );
  assert.equal(ha.log.length, 0);
});

test('une autre erreur de Home Assistant : 502 avec son message', async (t) => {
  const { planning } = await setup(t);
  await assert.rejects(
    planning.deleteAppointment({ calendarId: COUPLE, uid: 'boom' }),
    (error) => error.status === 502 && /Calendar is read only/.test(error.message),
  );
});
