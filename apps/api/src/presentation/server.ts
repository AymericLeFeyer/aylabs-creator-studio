import express from 'express';
import cors from 'cors';
import type { Container } from '../container.ts';
import { errorHandler } from './middleware/errorHandler.ts';
import { channelsRouter } from './routes/channels.ts';
import { categoriesRouter, revenuesRouter } from './routes/revenues.ts';
import { expensesRouter } from './routes/expenses.ts';
import { analyticsRouter } from './routes/analytics.ts';
import { videosRouter } from './routes/videos.ts';
import { brandsRouter } from './routes/brands.ts';
import {
  productionsRouter,
  productionSlotsRouter,
  productionStepsRouter,
} from './routes/productions.ts';
import { productionTimeRouter } from './routes/productionTime.ts';
import { productionTodosRouter, stepTodosRouter } from './routes/productionTodos.ts';
import { productionNotesRouter } from './routes/productionNotes.ts';
import { recurringExpensesRouter } from './routes/recurringExpenses.ts';
import { productsRouter } from './routes/products.ts';
import { sponsorshipsRouter } from './routes/sponsorships.ts';
import { ideasRouter } from './routes/ideas.ts';
import { liveIdeasRouter } from './routes/liveIdeas.ts';
import { postDraftsRouter } from './routes/postDrafts.ts';
import { dashboardRouter } from './routes/dashboard.ts';
import { preferencesRouter } from './routes/preferences.ts';
import { brandingRouter } from './routes/branding.ts';
import {
  productionShotAnglesRouter,
  scriptPresetsRouter,
  shotAnglesRouter,
} from './routes/script.ts';
import { commentsRouter } from './routes/comments.ts';
import { legalRouter } from './routes/legal.ts';
import { affiliatePlatformsRouter } from './routes/affiliatePlatforms.ts';
import { planningRouter } from './routes/planning.ts';
import { instagramRouter } from './routes/instagram.ts';
import { tiktokRouter } from './routes/tiktok.ts';
import { achievementsRouter } from './routes/achievements.ts';
import { goalsRouter } from './routes/goals.ts';
import { integrationsRouter } from './routes/integrations.ts';
import { domadooRouter } from './routes/domadoo.ts';
import { moneyRouter } from './routes/money.ts';
import { amazonRouter } from './routes/amazon.ts';
import { discordRouter } from './routes/discord.ts';
import { externalAppsRouter } from './routes/externalApps.ts';
import { exportRouter } from './routes/export.ts';
import { mailsRouter } from './routes/mails.ts';
import { aiRouter } from './routes/ai.ts';
import { mcpRouter } from './routes/mcp.ts';
import { thumbnailsRouter } from './routes/thumbnails.ts';
import { publishRouter } from './routes/publish.ts';
import { storageRouter } from './routes/storage.ts';
import { relayRouter } from './routes/relay.ts';

export const createServer = (container: Container): express.Express => {
  const app = express();

  app.use(
    cors({
      // Une liste vide (ou `*`) laisse passer tout le monde : pratique en local,
      // à restreindre via CORS_ORIGINS dès que l'API est exposée.
      origin: container.config.corsOrigins.includes('*') ? true : container.config.corsOrigins,
    }),
  );
  // Avant le parseur global : ces routeurs reçoivent des images, et posent leur propre limite.
  app.use('/api/branding', brandingRouter(container));
  app.use('/api/thumbnails', thumbnailsRouter(container));
  app.use('/api/publish', publishRouter(container));
  // Le relais du Mac : flux SSE et dictées en base64, avec sa propre limite.
  app.use('/api/relay', relayRouter(container));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/storage', storageRouter(container));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/api/channels', channelsRouter(container));
  app.use('/api/categories', categoriesRouter(container));
  app.use('/api/revenues', revenuesRouter(container));
  app.use('/api/expenses', expensesRouter(container));
  app.use('/api/videos', videosRouter(container));
  app.use('/api/analytics', analyticsRouter(container));
  app.use('/api/brands', brandsRouter(container));
  // Monté AVANT `/api/productions` : un router de préfixe plus long doit passer en
  // premier, sinon c'est le plus court qui capte la requête et répond 404.
  app.use('/api/productions/:id/todos', productionTodosRouter(container));
  app.use('/api/productions/:id/shot-angles', productionShotAnglesRouter(container));
  app.use('/api/productions/:id/notes', productionNotesRouter(container));
  app.use('/api/productions', productionsRouter(container));
  app.use('/api/production-steps', productionStepsRouter(container));
  app.use('/api/production-slots', productionSlotsRouter(container));
  app.use('/api/production-time', productionTimeRouter(container));
  app.use('/api/step-todos', stepTodosRouter(container));
  app.use('/api/recurring-expenses', recurringExpensesRouter(container));
  app.use('/api/products', productsRouter(container));
  app.use('/api/sponsorships', sponsorshipsRouter(container));
  app.use('/api/ideas', ideasRouter(container));
  app.use('/api/live-ideas', liveIdeasRouter(container));
  app.use('/api/post-drafts', postDraftsRouter(container));
  app.use('/api/dashboard', dashboardRouter(container));
  app.use('/api/preferences', preferencesRouter(container));
  app.use('/api/script-presets', scriptPresetsRouter(container));
  app.use('/api/shot-angles', shotAnglesRouter(container));
  app.use('/api/comments', commentsRouter(container));
  app.use('/api/legal', legalRouter(container));
  app.use('/api/affiliate-platforms', affiliatePlatformsRouter(container));
  app.use('/api/planning', planningRouter(container));
  app.use('/api/instagram', instagramRouter(container));
  app.use('/api/tiktok', tiktokRouter(container));
  app.use('/api/achievements', achievementsRouter(container));
  app.use('/api/goals', goalsRouter(container));
  app.use('/api/integrations', integrationsRouter(container));
  app.use('/api/domadoo', domadooRouter(container));
  app.use('/api/money', moneyRouter(container));
  app.use('/api/amazon', amazonRouter(container));
  app.use('/api/discord', discordRouter(container));
  app.use('/api/external-apps', externalAppsRouter(container));
  app.use('/api/mails', mailsRouter(container));
  app.use('/api/ai', aiRouter(container));
  // Les deux seules routes protégées par une clé : elles sont faites pour être appelées
  // depuis une autre machine (Home Assistant, un assistant), et portent des montants.
  app.use('/api/export', exportRouter(container));
  app.use('/api/mcp', mcpRouter(container));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route inconnue', code: 'NOT_FOUND' });
  });
  app.use(errorHandler);

  return app;
};
