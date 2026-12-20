import { Router } from 'express';
import type { Container } from '../../container.ts';
import { moneyQuerySchema } from '../validation.ts';

/**
 * Chiffre d'affaires → Banque : les rentrées d'argent lues dans Money (grand livre d'Indy),
 * rapprochées des revenus du studio. Toujours 200 : sans `MONEY_URL` / `MONEY_TOKEN`,
 * `configured` vaut `false` ; une panne de Money part dans `error`.
 */
export const moneyRouter = (container: Container): Router => {
  const router = Router();

  router.get('/receipts', async (req, res) => {
    const query = moneyQuerySchema.parse(req.query);
    res.json(await container.getMoneyReconciliation.execute(query.from, query.to));
  });

  return router;
};
