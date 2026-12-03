import type {
  ProductionRepository,
  ProductionStepRepository,
} from '../../../domain/production/repositories/ProductionRepository.ts';
import { appliesTo } from '../../../domain/production/services/appliesTo.ts';
import type { ManageTodos } from '../../production/usecases/ManageTodos.ts';
import type { SecretCipher } from '../../../domain/integration/repositories/IntegrationRepository.ts';
import {
  DEFAULT_THUMBNAIL_MODEL,
  MAX_THUMBNAIL_IMAGES,
  THUMBNAIL_SIZES,
  THUMBNAIL_STEP_ID,
  type GenerateThumbnailInput,
  type Thumbnail,
  type ThumbnailAsset,
  type ThumbnailCredentials,
  type ThumbnailFormat,
  type ThumbnailImage,
  type ThumbnailKeySource,
  type ThumbnailSettingsInput,
  type ThumbnailSettingsView,
  type ThumbnailWorkspace,
  type WorkspaceSlot,
} from '../../../domain/thumbnail/entities/Thumbnail.ts';
import type {
  ThumbnailImageClient,
  ThumbnailRepository,
} from '../../../domain/thumbnail/repositories/ThumbnailRepository.ts';
import { imageMimeType } from '../../../domain/thumbnail/services/imageType.ts';
import { composeThumbnailPrompt } from '../../../domain/thumbnail/services/prompt.ts';
import { badRequest, conflict, notFound } from '../../../shared/errors.ts';

const KEY_CONTEXT = 'thumbnail:openaiKey';

const toImage = (data: Uint8Array): ThumbnailImage => {
  const mimeType = imageMimeType(data);
  if (!mimeType) throw badRequest('Image PNG, JPEG ou WebP attendue.');
  return { data, mimeType };
};

/**
 * Les miniatures, et le **seul** endroit où la clé d'OpenAI est déchiffrée.
 * `OPENAI_API_KEY` l'emporte toujours sur l'écran.
 */
export class ManageThumbnails {
  private readonly thumbnails: ThumbnailRepository;
  private readonly productions: ProductionRepository;
  private readonly steps: ProductionStepRepository;
  private readonly todos: ManageTodos;
  private readonly client: ThumbnailImageClient;
  private readonly cipher: SecretCipher;
  private readonly envKey: string | null;
  private readonly assistantKey: () => string | null;
  private readonly enabled: () => boolean;

  constructor(
    thumbnails: ThumbnailRepository,
    productions: ProductionRepository,
    steps: ProductionStepRepository,
    todos: ManageTodos,
    client: ThumbnailImageClient,
    cipher: SecretCipher,
    envKey: string | null,
    assistantKey: () => string | null = () => null,
    /** OpenAI désactivé dans l'assistant IA : les miniatures le sont aussi. */
    enabled: () => boolean = () => true,
  ) {
    this.thumbnails = thumbnails;
    this.productions = productions;
    this.steps = steps;
    this.todos = todos;
    this.client = client;
    this.cipher = cipher;
    this.envKey = envKey;
    this.assistantKey = assistantKey;
    this.enabled = enabled;
  }

  /**
   * La clé OpenAI **propre** aux miniatures (environnement ou écran), sans repli : c'est ce que
   * l'assistant IA lui emprunte à son tour.
   */
  ownKey(): string | null {
    return this.envKey ?? this.storedKey();
  }

  private storedKey(): string | null {
    const { encryptedApiKey } = this.thumbnails.settings();
    return encryptedApiKey ? this.cipher.decrypt(encryptedApiKey, KEY_CONTEXT) : null;
  }

  private keySource(): ThumbnailKeySource {
    if (this.envKey) return 'env';
    if (!this.thumbnails.settings().encryptedApiKey) {
      return this.assistantKey() ? 'shared' : null;
    }
    return this.storedKey() === null ? 'unreadable' : 'app';
  }

  view(): ThumbnailSettingsView {
    const settings = this.thumbnails.settings();
    const keySource = this.keySource();
    return {
      keySource,
      model: settings.model ?? DEFAULT_THUMBNAIL_MODEL,
      quality: settings.quality,
      generalPrompt: settings.generalPrompt,
      secretsKeyConfigured: this.cipher.available,
      configured:
        this.enabled() && (keySource === 'env' || keySource === 'app' || keySource === 'shared'),
    };
  }

  update(input: ThumbnailSettingsInput): ThumbnailSettingsView {
    const { apiKey, model, quality, generalPrompt } = input;
    if (apiKey !== undefined) {
      if (this.envKey) {
        throw conflict('La clé vient de OPENAI_API_KEY : elle se change dans l’environnement.');
      }
      // Jamais de clair : sans SECRETS_KEY, `encrypt` refuse en 409.
      this.thumbnails.updateSettings({
        encryptedApiKey: apiKey ? this.cipher.encrypt(apiKey, KEY_CONTEXT) : null,
      });
    }
    this.thumbnails.updateSettings({
      ...(model !== undefined ? { model: model?.trim() ? model.trim() : null } : {}),
      ...(quality !== undefined ? { quality } : {}),
      ...(generalPrompt !== undefined ? { generalPrompt } : {}),
    });
    return this.view();
  }

  private credentials(): ThumbnailCredentials {
    if (!this.enabled()) {
      throw badRequest('OpenAI est désactivé : active-le dans Paramètres → API → Assistant IA.');
    }
    const apiKey = this.ownKey() ?? this.assistantKey();
    if (!apiKey) {
      throw badRequest('Aucune clé OpenAI : renseigne-la dans Paramètres → API → Assistant IA.');
    }
    const { model, quality } = this.thumbnails.settings();
    return { apiKey, model: model ?? DEFAULT_THUMBNAIL_MODEL, quality };
  }

  listAssets(): ThumbnailAsset[] {
    return this.thumbnails.listAssets();
  }

  addAsset(label: string, data: Uint8Array): ThumbnailAsset {
    return this.thumbnails.addAsset(label, toImage(data));
  }

  assetImage(id: string): ThumbnailImage {
    const image = this.thumbnails.assetImage(id);
    if (!image) throw notFound('Image');
    return image;
  }

  deleteAsset(id: string): void {
    if (!this.thumbnails.deleteAsset(id)) throw notFound('Image');
  }

  workspace(productionId: string): ThumbnailWorkspace {
    if (!this.productions.findById(productionId)) throw notFound('Vidéo');
    return this.thumbnails.workspace(productionId);
  }

  setWorkspaceImage(
    productionId: string,
    slot: WorkspaceSlot,
    data: Uint8Array,
  ): ThumbnailWorkspace {
    if (!this.productions.findById(productionId)) throw notFound('Vidéo');
    this.thumbnails.setWorkspaceImage(productionId, slot, toImage(data));
    return this.thumbnails.workspace(productionId);
  }

  removeWorkspaceImage(productionId: string, slot: WorkspaceSlot): ThumbnailWorkspace {
    this.thumbnails.deleteWorkspaceImage(productionId, slot);
    return this.thumbnails.workspace(productionId);
  }

  workspaceImage(productionId: string, slot: WorkspaceSlot): ThumbnailImage {
    const image = this.thumbnails.workspaceImage(productionId, slot);
    if (!image) throw notFound('Image');
    return image;
  }

  list(filter: { productionId?: string; saved?: boolean } = {}): Thumbnail[] {
    return this.thumbnails.list(filter);
  }

  /**
   * Garde la miniature pour une vidéo, et **coche l'étape « miniature »** de cette vidéo :
   * une miniature enregistrée est une miniature faite. Passe par `ManageTodos.toggleStep`,
   * comme une coche à la main, pour que les tâches de l'étape et la pile du planning
   * suivent. Sans étape « miniature » active (supprimée, archivée, ou créée après la
   * vidéo), rien n'est coché. Autant d'enregistrées par vidéo qu'on veut.
   */
  save(id: string, productionId: string | null): Thumbnail {
    const thumbnail = this.thumbnails.findById(id);
    if (!thumbnail) throw notFound('Miniature');
    const targetId = productionId ?? thumbnail.productionId;
    if (!targetId) throw badRequest('Choisis la vidéo à laquelle enregistrer la miniature.');
    const production = this.productions.findById(targetId);
    if (!production) throw notFound('Vidéo');

    const saved = this.thumbnails.setSaved(id, {
      productionId: production.id,
      title: production.publishTitle || production.title,
      // Réenregistrer garde la date d'origine : l'ordre de l'onglet ne doit pas bouger.
      savedAt: thumbnail.savedAt ?? new Date().toISOString(),
    })!;

    const step = this.steps.findById(THUMBNAIL_STEP_ID);
    if (step && !step.isArchived && appliesTo(step, production.createdAt)) {
      this.todos.toggleStep(production.id, step.id, true);
    }
    return saved;
  }

  /**
   * Une miniature **faite ailleurs** (Photoshop, Canva…), importée telle quelle : elle entre
   * dans l'historique comme une générée, puis est aussitôt enregistrée sur la vidéo — ce qui
   * coche l'étape « miniature », exactement comme `save`. Aucune clé OpenAI n'est demandée.
   * Le front l'a déjà ramenée en JPEG sous 2 Mo (limite de YouTube).
   */
  upload(input: { productionId: string; format: ThumbnailFormat; image: Uint8Array }): Thumbnail {
    const production = this.productions.findById(input.productionId);
    if (!production) throw notFound('Vidéo');
    const added = this.thumbnails.add(
      {
        productionId: production.id,
        title: production.publishTitle || production.title,
        format: input.format,
        prompt: 'Miniature importée',
      },
      toImage(input.image),
    );
    return this.save(added.id, production.id);
  }

  /** Retire l'enregistrement. L'étape reste cochée : on ne défait pas un travail fait. */
  unsave(id: string): Thumbnail {
    const thumbnail = this.thumbnails.setSaved(id, null);
    if (!thumbnail) throw notFound('Miniature');
    return thumbnail;
  }

  image(id: string): ThumbnailImage {
    const image = this.thumbnails.image(id);
    if (!image) throw notFound('Miniature');
    return image;
  }

  delete(id: string): void {
    if (!this.thumbnails.delete(id)) throw notFound('Miniature');
  }

  async generate(input: GenerateThumbnailInput): Promise<Thumbnail> {
    const { productionId, format, prompt, assetIds, images, useWorkspace } = input;
    const chosenTitle = input.title?.trim() || null;
    const production = productionId ? this.productions.findById(productionId) : null;
    if (productionId && !production) throw notFound('Vidéo');
    if (!production && !prompt.trim()) {
      throw badRequest('Choisis une vidéo ou écris un prompt.');
    }
    const head =
      production && useWorkspace ? this.thumbnails.workspaceImage(production.id, 'head') : null;
    const product =
      production && useWorkspace ? this.thumbnails.workspaceImage(production.id, 'product') : null;
    const fromWorkspace = [head, product].filter((image) => image !== null);
    if (fromWorkspace.length + assetIds.length + images.length > MAX_THUMBNAIL_IMAGES) {
      throw badRequest(`OpenAI accepte ${MAX_THUMBNAIL_IMAGES} images au maximum.`);
    }

    const credentials = this.credentials();
    const bank = assetIds.map((id) => this.assetImage(id));
    const extras = images.map(toImage);
    const title = chosenTitle ?? (production ? production.publishTitle || production.title : null);

    const image = await this.client.generate(credentials, {
      prompt: composeThumbnailPrompt({
        generalPrompt: this.thumbnails.settings().generalPrompt,
        customPrompt: prompt,
        title,
        script: production?.script ?? '',
        format,
        workspace: { head: head !== null, product: product !== null },
        bankImages: bank.length,
        extraImages: extras.length,
      }),
      size: THUMBNAIL_SIZES[format],
      images: [...fromWorkspace, ...bank, ...extras],
    });

    return this.thumbnails.add({ productionId, title, format, prompt: prompt.trim() }, image);
  }
}
