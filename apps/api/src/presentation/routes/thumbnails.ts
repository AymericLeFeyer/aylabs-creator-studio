import express, { Router, type Response } from 'express';
import { z } from 'zod';
import type { Container } from '../../container.ts';
import type { ThumbnailImage } from '../../domain/thumbnail/entities/Thumbnail.ts';
import { fetchRemoteImage } from '../../infrastructure/thumbnail/api/remoteImage.ts';
import {
  addThumbnailAssetSchema,
  fetchThumbnailImageSchema,
  generateThumbnailSchema,
  saveThumbnailSchema,
  setWorkspaceImageSchema,
  updateThumbnailSettingsSchema,
  uploadThumbnailSchema,
} from '../validation.ts';
import { WORKSPACE_SLOTS, type WorkspaceSlot } from '../../domain/thumbnail/entities/Thumbnail.ts';
import { badRequest } from '../../shared/errors.ts';
import { param } from '../helpers.ts';

const querySchema = z.object({
  productionId: z.string().min(1).optional(),
  saved: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

/** Une image donnée ne change jamais de contenu : son identifiant suffit à la mettre en cache. */
const sendImage = (res: Response, image: ThumbnailImage) => {
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.type(image.mimeType).send(Buffer.from(image.data));
};

/**
 * Production → Miniatures, et ses réglages.
 *
 * Monté **avant** le `express.json` global de 1 Mo, avec sa propre limite : une génération
 * transporte ses images en base64. Les adresses d'image n'ont **pas d'extension**, pour la
 * même raison que les icônes de `branding.ts` : nginx les chercherait sur le disque.
 */
export const thumbnailsRouter = (container: Container): Router => {
  const router = Router();
  router.use(express.json({ limit: '40mb' }));
  const thumbnails = container.manageThumbnails;

  router.get('/settings', (_req, res) => {
    res.json(thumbnails.view());
  });

  router.patch('/settings', (req, res) => {
    res.json(thumbnails.update(updateThumbnailSettingsSchema.parse(req.body)));
  });

  router.get('/assets', (_req, res) => {
    res.json(thumbnails.listAssets());
  });

  router.post('/assets', (req, res) => {
    const { label, image } = addThumbnailAssetSchema.parse(req.body);
    res.status(201).json(thumbnails.addAsset(label, image));
  });

  // Une image par son adresse : téléchargée ici (le CORS l'interdirait au navigateur), rien
  // n'est stocké. Déclaré avant `/:id`.
  router.post('/fetch-image', async (req, res) => {
    const { url } = fetchThumbnailImageSchema.parse(req.body);
    res.json(await fetchRemoteImage(url));
  });

  router.get('/assets/:id/image', (req, res) => {
    sendImage(res, thumbnails.assetImage(param(req, 'id')));
  });

  router.delete('/assets/:id', (req, res) => {
    thumbnails.deleteAsset(param(req, 'id'));
    res.status(204).end();
  });

  const slotOf = (value: string): WorkspaceSlot => {
    const slot = WORKSPACE_SLOTS.find((entry) => entry === value);
    if (!slot) throw badRequest('Emplacement inconnu : « head » ou « product ».');
    return slot;
  };

  // L'espace de travail d'une vidéo : la tête et le produit, envoyés par défaut. Déclaré
  // avant `/:id`.
  router.get('/workspace/:productionId', (req, res) => {
    res.json(thumbnails.workspace(param(req, 'productionId')));
  });

  router.put('/workspace/:productionId/:slot', (req, res) => {
    const { image } = setWorkspaceImageSchema.parse(req.body);
    res.json(
      thumbnails.setWorkspaceImage(param(req, 'productionId'), slotOf(param(req, 'slot')), image),
    );
  });

  router.delete('/workspace/:productionId/:slot', (req, res) => {
    res.json(
      thumbnails.removeWorkspaceImage(param(req, 'productionId'), slotOf(param(req, 'slot'))),
    );
  });

  // L'adresse porte `?v=` : l'image d'une version ne change jamais.
  router.get('/workspace/:productionId/:slot/image', (req, res) => {
    sendImage(
      res,
      thumbnails.workspaceImage(param(req, 'productionId'), slotOf(param(req, 'slot'))),
    );
  });

  router.get('/', (req, res) => {
    res.json(thumbnails.list(querySchema.parse(req.query)));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await thumbnails.generate(generateThumbnailSchema.parse(req.body)));
  });

  /** Une miniature faite ailleurs, enregistrée d'office sur la vidéo (coche l'étape). */
  router.post('/upload', (req, res) => {
    res.status(201).json(thumbnails.upload(uploadThumbnailSchema.parse(req.body)));
  });

  router.post('/:id/save', (req, res) => {
    const { productionId } = saveThumbnailSchema.parse(req.body ?? {});
    res.json(thumbnails.save(param(req, 'id'), productionId));
  });

  router.delete('/:id/save', (req, res) => {
    res.json(thumbnails.unsave(param(req, 'id')));
  });

  router.get('/:id/image', (req, res) => {
    sendImage(res, thumbnails.image(param(req, 'id')));
  });

  router.delete('/:id', (req, res) => {
    thumbnails.delete(param(req, 'id'));
    res.status(204).end();
  });

  return router;
};
