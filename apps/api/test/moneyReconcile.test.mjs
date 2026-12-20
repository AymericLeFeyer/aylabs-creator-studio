import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconcile } from '../src/domain/money/services/reconcile.ts';

const receipt = (id, date, amountCents, source = 'clients') => ({
  id,
  date,
  label: `Virement ${id}`,
  counterparty: id,
  source,
  amountCents,
});
const studio = (id, date, amountCents) => ({
  id,
  date,
  label: id,
  amountCents,
  categoryId: 'sponsors',
  categoryName: 'Sponsors',
  origin: 'sponsorship',
});

test('même montant à quelques semaines près : rapproché, une seule fois', () => {
  const result = reconcile(
    [receipt('a', '2026-03-20', 150000), receipt('b', '2026-03-25', 150000)],
    [studio('s1', '2026-03-01', 150000)],
    '2026-03-01',
    '2026-03-31',
  );
  assert.equal(result.receipts[0].status, 'matched');
  assert.equal(result.receipts[0].match.id, 's1');
  assert.equal(result.receipts[1].status, 'missing');
  assert.deepEqual(result.studioOnly, []);
});

test('la paire la plus proche gagne, pas la première rentrée', () => {
  const result = reconcile(
    [receipt('tôt', '2026-02-01', 5000), receipt('pile', '2026-03-01', 5000)],
    [studio('s1', '2026-03-02', 5000), studio('s2', '2026-01-20', 5000)],
    '2026-01-01',
    '2026-03-31',
  );
  assert.equal(result.receipts[1].match.id, 's1');
  assert.equal(result.receipts[0].match.id, 's2');
});

test("hors fenêtre, montant différent : rien n'est rapproché", () => {
  const result = reconcile(
    [receipt('loin', '2026-06-01', 5000), receipt('autre', '2026-03-02', 5001)],
    [studio('s1', '2026-03-01', 5000)],
    '2026-03-01',
    '2026-06-30',
  );
  assert.deepEqual(
    result.receipts.map((r) => r.status),
    ['missing', 'missing'],
  );
  assert.deepEqual(
    result.studioOnly.map((s) => s.id),
    ['s1'],
  );
});

test("AdSense est automatique, jamais rapproché ; seuls les revenus de la période restent « studio seul »", () => {
  const result = reconcile(
    [receipt('g', '2026-03-21', 4200, 'adsense')],
    [studio('s1', '2026-03-21', 4200), studio('avant', '2026-02-10', 100)],
    '2026-03-01',
    '2026-03-31',
  );
  assert.equal(result.receipts[0].status, 'auto');
  assert.deepEqual(
    result.studioOnly.map((s) => s.id),
    ['s1'],
  );
  assert.deepEqual(result.sources, [
    { source: 'adsense', label: 'Google AdSense (YouTube)', amountCents: 4200, count: 1, missingCount: 0 },
  ]);
});
