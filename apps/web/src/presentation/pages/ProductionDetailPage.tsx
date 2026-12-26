import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Globe,
  ExternalLink,
  Gift,
  Handshake,
  Lightbulb,
  Pencil,
  Plus,
  Timer,
  Trash2,
  Unlink,
  Upload,
} from 'lucide-react';
import {
  useDeleteProduction,
  useProduction,
  useProductionSteps,
  useUpdateProduction,
} from '../../application/production/usecases/useProductions.ts';
import { useProductionNotes } from '../../application/production/usecases/useProductionNotes.ts';
import { useThumbnails } from '../../application/thumbnail/usecases/useThumbnails.ts';
import { useProducts, useUpdateProduct } from '../../application/product/usecases/useProducts.ts';
import {
  useSponsorships,
  useUpdateSponsorship,
} from '../../application/sponsorship/usecases/useSponsorships.ts';
import {
  FORMAT_LABELS,
  FORMAT_ROUTES,
  STATUS_COLORS,
  STATUS_LABELS,
} from '../../domain/production/entities/Production.ts';
import { FormatIcon } from '../components/production/FormatIcon.tsx';
import type { ProductionStep } from '../../domain/production/entities/ProductionStep.ts';
import { formatDuration } from '../../domain/production/entities/TimeEntry.ts';
import { PRODUCT_STATUS_LABELS } from '../../domain/product/entities/Product.ts';
import { SPONSORSHIP_STATUS_LABELS } from '../../domain/sponsorship/entities/Sponsorship.ts';
import { formatDate } from '../../shared/format.ts';
import { usePrivacy } from '../hooks/usePrivacy.tsx';
import { Badge } from '../components/vibe/badge.tsx';
import { Button } from '../components/vibe/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '../components/vibe/card.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/vibe/tabs.tsx';
import { StepChips, StepProgress } from '../components/production/StepChips.tsx';
import { StepTodosDialog } from '../components/production/StepTodosDialog.tsx';
import { StartTimerDialog } from '../components/production/StartTimerDialog.tsx';
import { TimeSpentPanel } from '../components/production/TimeSpentPanel.tsx';
import { ProductionNotesPanel } from '../components/production/ProductionNotesPanel.tsx';
import { ProductionThumbnailsPanel } from '../components/production/ProductionThumbnailsPanel.tsx';
import { Confetti } from '../components/Confetti.tsx';
import { ScriptEditor } from '../components/production/ScriptEditor.tsx';
import { SendToPrompterButton } from '../components/production/SendToPrompterButton.tsx';
import { PublicationPanel } from '../components/production/PublicationPanel.tsx';
import { ProductionDialog } from '../components/forms/ProductionDialog.tsx';
import { ProductDialog } from '../components/forms/ProductDialog.tsx';
import { SponsorshipDialog } from '../components/forms/SponsorshipDialog.tsx';
import { ContractBriefCard } from '../components/partners/ContractBriefCard.tsx';
import {
  AttachExistingSelect,
  type AttachOption,
} from '../components/forms/AttachExistingSelect.tsx';
import { PublishDialog } from '../components/forms/PublishDialog.tsx';
import { DiscordAnnounceDialog } from '../components/forms/DiscordAnnounceDialog.tsx';
import { AylabsCardsDialog } from '../components/forms/AylabsCardsDialog.tsx';
import { usePostDraftsForProduction } from '../../application/postDraft/usecases/usePostDrafts.ts';
import { PlanningPanel } from '../components/production/PlanningPanel.tsx';
import { DiscordIcon } from '../components/icons/DiscordIcon.tsx';
import { cn } from '../../shared/cn.ts';

export const ProductionDetailPage = () => {
  const privacy = usePrivacy();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // `?onglet=notes` : la boîte mail y renvoie après avoir écrit la note des échanges.
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('onglet') ?? 'script';

  const { data: production, isLoading } = useProduction(id);
  const { data: postDrafts = [] } = usePostDraftsForProduction(id);
  const { data: steps = [] } = useProductionSteps();
  // Même requête que l'onglet : le compteur de l'onglet ne coûte aucun appel de plus.
  const { data: notes = [] } = useProductionNotes(id);
  const { data: savedThumbnails = [] } = useThumbnails(id ?? null, { saved: true });
  // Toutes les fiches, pas seulement celles de cette vidéo : la même liste sert à
  // afficher les rattachées ET à proposer les autres au rattachement.
  const { data: allProducts = [] } = useProducts();
  const { data: allSponsorships = [] } = useSponsorships();

  const update = useUpdateProduction();
  const remove = useDeleteProduction();
  const updateProduct = useUpdateProduct();
  const updateSponsorship = useUpdateSponsorship();

  const [editOpen, setEditOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [aylabsOpen, setAylabsOpen] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const [sponsorshipOpen, setSponsorshipOpen] = useState(false);
  /** L'étape dont on regarde les tâches. Cliquer une pastille ne coche plus rien. */
  const [openStep, setOpenStep] = useState<ProductionStep | null>(null);
  const [timerOpen, setTimerOpen] = useState(false);
  /** Un tir de confettis à la publication : le seul moment de l'outil qui se fête. */
  const [celebrating, setCelebrating] = useState(false);

  const products = useMemo(
    () => allProducts.filter((product) => product.productionId === id),
    [allProducts, id],
  );
  const sponsorships = useMemo(
    () => allSponsorships.filter((sponsorship) => sponsorship.productionId === id),
    [allSponsorships, id],
  );

  /**
   * Ce qu'on peut rattacher : tout ce qui n'est pas déjà sur cette vidéo. Les fiches
   * posées sur une autre le disent — déplacer reste possible, mais jamais à l'insu.
   */
  const attachableProducts = useMemo<AttachOption[]>(
    () =>
      allProducts
        .filter((product) => product.productionId !== id)
        .map((product) => ({
          id: product.id,
          label: product.name,
          hint: product.productionTitle
            ? `déplacer depuis « ${product.productionTitle} »`
            : (product.brandName ?? undefined),
        })),
    [allProducts, id],
  );
  const attachableSponsorships = useMemo<AttachOption[]>(
    () =>
      allSponsorships
        .filter((sponsorship) => sponsorship.productionId !== id)
        .map((sponsorship) => ({
          id: sponsorship.id,
          label: sponsorship.label,
          hint: sponsorship.productionTitle
            ? `déplacer depuis « ${sponsorship.productionTitle} »`
            : (sponsorship.brandName ?? undefined),
        })),
    [allSponsorships, id],
  );

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-xl border border-line bg-panel" />;
  }
  if (!production || !id) {
    return (
      <Card className="p-8 text-center text-sm text-muted">
        Cette vidéo n'existe plus.{' '}
        <Link to="/production" className="underline">
          Retour à la production
        </Link>
      </Card>
    );
  }

  const pendingSponsorships = sponsorships
    .filter((sponsorship) => sponsorship.status !== 'paid' && sponsorship.status !== 'cancelled')
    .reduce((total, sponsorship) => total + sponsorship.amountCents, 0);

  return (
    <div className="space-y-4">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2"
        onClick={() => navigate(FORMAT_ROUTES[production.format])}
      >
        <ArrowLeft className="h-4 w-4" />
        Vidéos
      </Button>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">{production.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted">
              <Badge variant="outline" style={{ color: STATUS_COLORS[production.status] }}>
                {STATUS_LABELS[production.status]}
              </Badge>
              <Badge variant="secondary" className="gap-1">
                <FormatIcon format={production.format} className="h-3 w-3" />
                {FORMAT_LABELS[production.format]}
              </Badge>
              <span>{production.channelName ?? 'Chaîne à décider'}</span>
              {production.plannedDate && (
                <span>· sortie visée {formatDate(production.plannedDate)}</span>
              )}
              {production.videoExternalId && (
                <a
                  href={`https://www.youtube.com/watch?v=${production.videoExternalId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 hover:text-text"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  Voir la vidéo
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" />
              Modifier
            </Button>
            <Button variant="outline" size="sm" onClick={() => setTimerOpen(true)}>
              <Timer className="h-4 w-4" />
              Chronomètre
            </Button>
            <Button size="sm" onClick={() => setPublishOpen(true)}>
              <Upload className="h-4 w-4" />
              {production.videoId ? 'Changer la sortie' : 'Marquer publiée'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                if (window.confirm(`Supprimer « ${production.title} » ?`)) {
                  remove.mutate(production.id, {
                    onSuccess: () => navigate(FORMAT_ROUTES[production.format]),
                  });
                }
              }}
            >
              <Trash2 className="h-4 w-4 text-bad" />
              <span className="sr-only">Supprimer</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Le brainstorming à la voix avec Claude (relais sur le Mac), dans un nouvel onglet. */}
          <Button asChild variant="outline" size="sm">
            <a href={`/production/${production.id}/brainstorming`} target="_blank" rel="noreferrer">
              <Lightbulb className="h-4 w-4" />
              Brainstorming
            </a>
          </Button>
          <SendToPrompterButton production={production} />
          <Button variant="outline" size="sm" onClick={() => setAylabsOpen(true)}>
            <Globe className="h-4 w-4" />
            Créer les fiches sur aylabs.fr
          </Button>
        </div>

        {/* La vie d'après la sortie, sur sa propre ligne : annoncer, puis relayer. */}
        {(production.status === 'done' || postDrafts.length > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {production.videoId && (
              <Button
                variant="outline"
                size="sm"
                disabled={production.discordAnnouncedAt !== null}
                title={
                  production.discordAnnouncedAt
                    ? `Annoncée le ${formatDate(production.discordAnnouncedAt.slice(0, 10))}`
                    : undefined
                }
                onClick={() => setAnnounceOpen(true)}
              >
                <DiscordIcon className="h-4 w-4" />
                {production.discordAnnouncedAt ? 'Annoncée sur Discord' : 'Annonce Discord'}
              </Button>
            )}
            {postDrafts.length > 0 && (
              <Button variant="ghost" size="sm" asChild>
                <Link to={`/shorts?publication=${postDrafts.map((draft) => draft.id).join(',')}`}>
                  <CalendarDays className="h-4 w-4" />
                  {postDrafts.length === 1 ? '1 publication' : `${postDrafts.length} publications`}
                </Link>
              </Button>
            )}
          </div>
        )}

        {production.status === 'paused' && production.pausedReason && (
          <p className="rounded-md bg-panel-2 px-3 py-2 text-sm text-muted">
            En pause : {production.pausedReason}
          </p>
        )}

        <div className="space-y-2">
          <StepChips production={production} steps={steps} size="md" onOpenStep={setOpenStep} />
          <StepProgress production={production} />
        </div>
      </Card>

      <Tabs defaultValue={initialTab}>
        <TabsList>
          <TabsTrigger value="script">Script</TabsTrigger>
          <TabsTrigger value="publication">Publication</TabsTrigger>
          <TabsTrigger value="miniatures">
            Miniatures{savedThumbnails.length > 0 && ` (${savedThumbnails.length})`}
          </TabsTrigger>
          {production.format === 'short' && (
            <TabsTrigger value="planning">Planification</TabsTrigger>
          )}
          {/* Un seul onglet, une seule liste : un créneau n'est que du temps passé qu'on
              n'a pas encore vécu. Le prévu et le réel s'y lisent côte à côte. */}
          <TabsTrigger value="time">
            Temps passé
            {production.trackedMinutes > 0 && ` · ${formatDuration(production.trackedMinutes)}`}
          </TabsTrigger>
          <TabsTrigger value="money">
            Produits &amp; sponsos ({products.length + sponsorships.length})
          </TabsTrigger>
          <TabsTrigger value="notes">Notes{notes.length > 0 && ` (${notes.length})`}</TabsTrigger>
        </TabsList>

        <TabsContent value="script">
          <ScriptEditor
            value={production.script}
            productionId={production.id}
            ai
            onSave={(script) => update.mutateAsync({ id: production.id, input: { script } })}
          />
        </TabsContent>

        {production.format === 'short' && (
          <TabsContent value="planning">
            <PlanningPanel production={production} />
          </TabsContent>
        )}

        <TabsContent value="time">
          <TimeSpentPanel
            production={production}
            steps={steps}
            onStartTimer={() => setTimerOpen(true)}
          />
        </TabsContent>

        <TabsContent value="publication">
          <PublicationPanel production={production} />
        </TabsContent>

        <TabsContent value="miniatures">
          <ProductionThumbnailsPanel productionId={production.id} />
        </TabsContent>

        <TabsContent value="money">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Gift className="h-4 w-4" />
                  Produits
                </CardTitle>
                {/* Deux gestes distincts et tous deux courants : un produit arrive
                    parfois avant qu'on sache pour quelle vidéo il servira. */}
                <div className="flex items-center gap-2">
                  <AttachExistingSelect
                    placeholder="Associer un produit"
                    emptyLabel="Aucun autre produit"
                    options={attachableProducts}
                    onSelect={(productId) =>
                      updateProduct.mutate({
                        id: productId,
                        input: { productionId: production.id },
                      })
                    }
                  />
                  <Button size="sm" variant="outline" onClick={() => setProductOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Créer
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {products.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted">Aucun produit rattaché.</p>
                ) : (
                  products.map((product) => (
                    <div
                      key={product.id}
                      className="flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm"
                    >
                      <Link to="/produits" className="min-w-0 flex-1 hover:underline">
                        <span className="block truncate font-medium">{product.name}</span>
                        <span className="block truncate text-xs text-muted">
                          {product.brandName ?? 'Sans marque'} ·{' '}
                          {PRODUCT_STATUS_LABELS[product.status]}
                          {product.sponsorshipLabel && ` · avec « ${product.sponsorshipLabel} »`}
                        </span>
                      </Link>
                      <span className="shrink-0 tabular text-[var(--in-kind)]">
                        {privacy.money(product.valueCents, 'inKind')}
                      </span>
                      {/* Détacher, pas supprimer : le produit reste reçu, il n'est plus
                          rattaché à cette vidéo. */}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        title="Détacher de cette vidéo"
                        onClick={() =>
                          updateProduct.mutate({ id: product.id, input: { productionId: null } })
                        }
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        <span className="sr-only">Détacher {product.name}</span>
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Handshake className="h-4 w-4" />
                  Sponsos
                  {pendingSponsorships > 0 && (
                    <span className="text-xs font-normal text-muted">
                      · {privacy.money(pendingSponsorships, 'sponsorships')} à encaisser
                    </span>
                  )}
                </CardTitle>
                <div className="flex items-center gap-2">
                  <AttachExistingSelect
                    placeholder="Associer une sponso"
                    emptyLabel="Aucune autre sponso"
                    options={attachableSponsorships}
                    onSelect={(sponsorshipId) =>
                      updateSponsorship.mutate({
                        id: sponsorshipId,
                        input: { productionId: production.id },
                      })
                    }
                  />
                  <Button size="sm" variant="outline" onClick={() => setSponsorshipOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Créer
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {sponsorships.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted">Aucune sponso rattachée.</p>
                ) : (
                  sponsorships.map((sponsorship) => (
                    <div key={sponsorship.id} className="rounded-md border border-line px-3 py-2">
                      <div className="flex items-center gap-2 text-sm">
                        <Link to="/sponsors" className="min-w-0 flex-1 hover:underline">
                          <span className="block truncate font-medium">{sponsorship.label}</span>
                          <span className="block truncate text-xs text-muted">
                            {sponsorship.brandName ?? 'Sans marque'} ·{' '}
                            {SPONSORSHIP_STATUS_LABELS[sponsorship.status]}
                            {sponsorship.productsCount > 0 &&
                              ` · ${sponsorship.productsCount} produit(s)`}
                          </span>
                        </Link>
                        <span
                          className={cn(
                            'shrink-0 tabular',
                            sponsorship.status === 'paid' ? 'text-[var(--positive)]' : 'text-muted',
                          )}
                        >
                          {privacy.money(sponsorship.amountCents, 'sponsorships')}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          title="Détacher de cette vidéo"
                          onClick={() =>
                            updateSponsorship.mutate({
                              id: sponsorship.id,
                              input: { productionId: null },
                            })
                          }
                        >
                          <Unlink className="h-3.5 w-3.5" />
                          <span className="sr-only">Détacher {sponsorship.label}</span>
                        </Button>
                      </div>
                      {/* Le TL;DR du contrat (Fine Print) : ce qu'on doit dire, montrer ou
                        éviter, relu au moment de travailler sur la vidéo. */}
                      <ContractBriefCard sponsorshipId={sponsorship.id} className="mt-2" />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="notes">
          <ProductionNotesPanel productionId={production.id} />
        </TabsContent>
      </Tabs>

      <ProductionDialog open={editOpen} onOpenChange={setEditOpen} production={production} />
      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        production={production}
        onPublished={() => setCelebrating(true)}
      />
      <DiscordAnnounceDialog
        open={announceOpen}
        onOpenChange={setAnnounceOpen}
        production={production}
      />
      <AylabsCardsDialog open={aylabsOpen} onOpenChange={setAylabsOpen} production={production} />
      <Confetti active={celebrating} onDone={() => setCelebrating(false)} />
      <StepTodosDialog
        open={openStep !== null}
        onOpenChange={(value) => !value && setOpenStep(null)}
        production={production}
        step={openStep}
      />
      <StartTimerDialog
        open={timerOpen}
        onOpenChange={setTimerOpen}
        production={timerOpen ? production : null}
      />
      <ProductDialog
        open={productOpen}
        onOpenChange={setProductOpen}
        defaultProductionId={production.id}
      />
      <SponsorshipDialog
        open={sponsorshipOpen}
        onOpenChange={setSponsorshipOpen}
        defaultProductionId={production.id}
      />
    </div>
  );
};
