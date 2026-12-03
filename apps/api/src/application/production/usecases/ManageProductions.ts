import type {
  CreateProductionInput,
  Production,
  UpdateProductionInput,
} from '../../../domain/production/entities/Production.ts';
import type { ProductionRepository } from '../../../domain/production/repositories/ProductionRepository.ts';
import type { ProductRepository } from '../../../domain/product/repositories/ProductRepository.ts';
import type { SponsorshipRepository } from '../../../domain/sponsorship/repositories/SponsorshipRepository.ts';
import type { ManageProducts } from '../../product/usecases/ManageProducts.ts';
import type { ManageSponsorships } from '../../sponsorship/usecases/ManageSponsorships.ts';
import { conflict, notFound } from '../../../shared/errors.ts';
import { productionSignals } from '../../../domain/production/services/autoTodos.ts';
import type { AutoCheckTodos } from './AutoCheckTodos.ts';

/**
 * Écritures de productions.
 *
 * La production est le porteur de la chaîne et de la vidéo : quand l'une des deux
 * change, **tous les revenus générés par ses produits et ses sponsos doivent suivre**,
 * sinon une sponso resterait rattachée à l'ancienne vidéo et fausserait son tableau de
 * performance. C'est la seule raison d'être de ce use case par-dessus le dépôt.
 */
export class ManageProductions {
  private readonly productions: ProductionRepository;
  private readonly products: ProductRepository;
  private readonly sponsorships: SponsorshipRepository;
  private readonly manageProducts: ManageProducts;
  private readonly manageSponsorships: ManageSponsorships;
  private readonly autoTodos: AutoCheckTodos;

  constructor(
    productions: ProductionRepository,
    products: ProductRepository,
    sponsorships: SponsorshipRepository,
    manageProducts: ManageProducts,
    manageSponsorships: ManageSponsorships,
    autoTodos: AutoCheckTodos,
  ) {
    this.autoTodos = autoTodos;
    this.productions = productions;
    this.products = products;
    this.sponsorships = sponsorships;
    this.manageProducts = manageProducts;
    this.manageSponsorships = manageSponsorships;
  }

  create(input: CreateProductionInput): Production {
    return this.productions.create(input);
  }

  update(id: string, input: UpdateProductionInput): Production {
    const before = this.productions.findById(id);
    if (!before) throw notFound('Production');

    const after = this.productions.update(id, input);

    if (before.channelId !== after.channelId || before.videoId !== after.videoId) {
      this.resync(id);
    }
    // Un titre, une description, un script qui prend forme : les tâches qui y répondent
    // se cochent d'elles-mêmes, à la transition seulement (voir `autoTodos.ts`).
    this.autoTodos.apply(id, productionSignals(before, after));
    return after;
  }

  /**
   * Supprime la production. Ses produits et ses sponsos ne partent pas avec elle
   * (`ON DELETE SET NULL`) : ils sont détachés, puis re-synchronisés — leurs revenus
   * doivent perdre le rattachement à la vidéo qui vient de disparaître.
   */
  remove(id: string): void {
    const productIds = this.products.findAll({ productionIds: [id] }).map((p) => p.id);
    const sponsorshipIds = this.sponsorships.findAll({ productionIds: [id] }).map((s) => s.id);

    this.productions.delete(id);

    for (const productId of productIds) this.manageProducts.update(productId, {});
    for (const sponsorshipId of sponsorshipIds) this.manageSponsorships.update(sponsorshipId, {});
  }

  /**
   * Marque la production publiée : rattache la sortie réelle et passe en terminé. La
   * vidéo quitte alors la file d'attente sans que rien ne soit perdu — script, créneaux
   * et argent restent consultables.
   *
   * **Aucune étape n'est cochée d'office** (seule la tâche « Programmation », que la
   * sortie rattachée prouve), pas même « publication » : on publie souvent avant que
   * tout soit fini (miniature à refaire, commentaire à épingler, tâches de l'étape de
   * publication elles-mêmes). Cocher à la place de l'utilisateur mentirait sur
   * l'avancement, et c'est ce reste à faire que l'alerte `production_incomplete` rappelle.
   */
  publish(id: string, videoId: string): Production {
    const existing = this.productions.findById(id);
    if (!existing) throw notFound('Production');

    const claimed = this.productions.findAll().find((p) => p.videoId === videoId && p.id !== id);
    if (claimed) {
      throw conflict(`Cette sortie est déjà rattachée à « ${claimed.title} ».`);
    }

    const published = this.productions.update(id, { videoId, status: 'done' });
    this.resync(id);
    // « Programmation » se constate : la sortie existe sur YouTube. C'est la seule tâche
    // que la publication coche, le reste à faire n'en dit rien.
    this.autoTodos.apply(id, productionSignals(existing, published));

    return published;
  }

  private resync(productionId: string): void {
    this.manageProducts.resyncProduction(productionId);
    this.manageSponsorships.resyncProduction(productionId);
  }
}
