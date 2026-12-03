import { useEffect, useRef, useState } from 'react';
import { Download, LoaderCircle, Megaphone, RefreshCw, Save, WandSparkles, X } from 'lucide-react';
import type { AbTest, Production } from '../../../domain/production/entities/Production.ts';
import { resolvePaidPromotion } from '../../../domain/production/entities/Production.ts';
import {
  useAutoTodos,
  usePreviousPublication,
  useUpdateProduction,
} from '../../../application/production/usecases/useProductions.ts';
import {
  useAiDescription,
  useAiTags,
  useAiTitles,
} from '../../../application/production/usecases/useProductionAi.ts';
import { useAiSettings } from '../../../application/ai/usecases/useAi.ts';
import { formatDate } from '../../../shared/format.ts';
import { Button } from '../ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.tsx';
import { Checkbox } from '../ui/checkbox.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Label } from '../ui/label.tsx';
import { cn } from '../../../shared/cn.ts';
import { AbTestCard } from './AbTestCard.tsx';
import type { AutoTodoSignal } from '../../../infrastructure/production/api/productionApi.ts';

/** Le temps de laisser finir le mot avant de cocher : une lettre tapée par erreur ne coche rien. */
const AUTO_TODO_DELAY_MS = 800;

/** Limite YouTube d'un titre de vidéo. La dépasser fait rejeter la mise en ligne. */
const TITLE_MAX = 100;
/** Limite YouTube d'une description. */
const DESCRIPTION_MAX = 5000;

interface PublicationPanelProps {
  production: Production;
}

/** Un bouton d'IA : l'icône tourne le temps de la réponse, qui prend plusieurs secondes. */
const AiButton = ({
  pending,
  onClick,
  label,
}: {
  pending: boolean;
  onClick: () => void;
  label: string;
}) => (
  <Button variant="outline" size="sm" disabled={pending} onClick={onClick}>
    {pending ? (
      <LoaderCircle className="h-4 w-4 animate-spin" />
    ) : (
      <WandSparkles className="h-4 w-4" />
    )}
    {label}
  </Button>
);

/**
 * Le formulaire de mise en ligne, préparé **avant** que la vidéo existe.
 *
 * C'est le dernier quart d'heure d'une vidéo, celui qu'on fait toujours en retard et à
 * l'arrache : retrouver la description, remettre les liens, ne pas oublier la case de
 * déclaration. L'écrire ici pendant le montage, puis copier-coller le jour de la sortie,
 * transforme ce quart d'heure en trois clics.
 *
 * **Il n'enregistre pas tout seul**, comme l'éditeur de script et pour la même raison :
 * une description est un texte qu'on travaille en plusieurs passages, et une sauvegarde
 * continue écraserait un brouillon en cours de réflexion. L'indicateur « Non enregistré »
 * rend l'oubli visible.
 *
 * **Le titre public renomme aussi le projet.** Les deux ne faisaient qu'un pendant
 * l'écriture — le titre de travail n'est qu'un titre public provisoire —, et les laisser
 * diverger obligeait à renommer deux fois : une file d'attente pleine de titres périmés
 * pendant que la vraie accroche n'existait que dans cet onglet. Un seul enregistrement
 * fait les deux.
 *
 * Le champ reste **distinct en base** (`publishTitle` / `title`) : c'est ce qui permet de
 * garder les 100 caractères de YouTube, le compteur, et le titre public exact même si la
 * production venait à être renommée ailleurs.
 *
 * Un titre vide ne renomme rien : `title` est obligatoire côté API, et vider le champ
 * pour le retravailler ne doit pas casser la fiche.
 */
export const PublicationPanel = ({ production }: PublicationPanelProps) => {
  const update = useUpdateProduction();
  const previous = usePreviousPublication();
  const { data: aiSettings } = useAiSettings();
  const aiTitles = useAiTitles();
  const aiTags = useAiTags();
  const aiDescription = useAiDescription();
  const aiReady = aiSettings?.configured === true;

  /** Les trois titres proposés, et tous ceux déjà vus : un reroll ne les repropose pas. */
  const [titleIdeas, setTitleIdeas] = useState<string[]>([]);
  const [seenTitles, setSeenTitles] = useState<string[]>([]);
  /** La description proposée : elle ne remplace rien toute seule, le gabarit porte les liens. */
  const [descriptionIdea, setDescriptionIdea] = useState<string | null>(null);
  const [seenDescriptions, setSeenDescriptions] = useState<string[]>([]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [tags, setTags] = useState('');
  const [paidPromotion, setPaidPromotion] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  /**
   * Le formulaire se réarme sur la vidéo affichée **pendant le rendu**, sans `useEffect` :
   * c'est le pattern des formulaires du projet, et `react-hooks/set-state-in-effect`
   * refuse l'autre. `updatedAt` fait partie de la clé pour que l'enregistrement rafraîchisse
   * les champs avec ce que l'API a réellement retenu.
   */
  const stamp = `${production.id}:${production.updatedAt}`;
  const [lastStamp, setLastStamp] = useState<string | null>(null);
  if (lastStamp !== stamp) {
    setLastStamp(stamp);
    // Le titre de travail sert d'amorce tant qu'aucun titre public n'a été écrit.
    setTitle(production.publishTitle || production.title);
    setDescription(production.publishDescription);
    setHashtags(production.publishHashtags);
    setTags(production.publishTags);
    setPaidPromotion(resolvePaidPromotion(production));
    setDirty(false);
    setLoadError(null);
  }

  const edit =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setDirty(true);
    };

  /**
   * **Commencer à remplir un champ coche sa tâche** (« Titre définitif », « Description et
   * liens », « Tags et chapitres »), sans attendre l'enregistrement : le formulaire ne
   * s'enregistre pas tout seul, et c'est en écrivant qu'on avance. La règle vit côté API
   * (`autoTodos.ts`), l'écran ne fait que signaler ; chaque signal part **une fois** par
   * vidéo et par ouverture, et une tâche décochée à la main ne se recoche pas tant qu'on
   * ne rouvre pas la fiche.
   */
  const autoTodos = useAutoTodos();
  const sentSignals = useRef(new Set<string>());
  const pendingSignals: AutoTodoSignal[] = [];
  if (dirty) {
    const storedTitle = production.publishTitle || production.title;
    if (title.trim() && title.trim() !== storedTitle.trim()) pendingSignals.push('title');
    if (!production.publishDescription.trim() && description.trim()) {
      pendingSignals.push('description');
    }
    if (
      !production.publishTags.trim() &&
      !production.publishHashtags.trim() &&
      (tags.trim() || hashtags.trim())
    ) {
      pendingSignals.push('tags');
    }
  }
  const signalKey = pendingSignals.join(',');
  const productionId = production.id;
  const { mutate: sendSignals } = autoTodos;
  useEffect(() => {
    if (!signalKey) return;
    const timer = window.setTimeout(() => {
      const signals = (signalKey.split(',') as AutoTodoSignal[]).filter(
        (signal) => !sentSignals.current.has(`${productionId}:${signal}`),
      );
      if (signals.length === 0) return;
      for (const signal of signals) sentSignals.current.add(`${productionId}:${signal}`);
      sendSignals({ productionId, signals });
    }, AUTO_TODO_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [signalKey, productionId, sendSignals]);

  /** Le nom que portera la vidéo dans la file après enregistrement. */
  const trimmedTitle = title.trim();

  const save = () => {
    update.mutate({
      id: production.id,
      input: {
        publishTitle: title,
        // Le titre de travail suit le titre public : c'est le même titre, à deux moments
        // de sa vie. Vide, on n'y touche pas — l'API le refuserait, et un champ qu'on
        // vient d'effacer pour le réécrire ne doit pas casser la fiche.
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
        publishDescription: description,
        publishHashtags: hashtags,
        publishTags: tags,
        // Enregistrer **fige** la case : ce qui n'était qu'une déduction devient un
        // choix, et rattacher une sponso plus tard ne la fera plus bouger toute seule.
        // C'est ce qu'on veut — sinon une décision explicite se ferait défaire.
        paidPromotion,
      },
    });
    setDirty(false);
  };

  /**
   * Reprend la description de la sortie précédente.
   *
   * Elle **remplace** ce qui est là plutôt que de s'y ajouter : on charge pour repartir
   * d'un gabarit, pas pour concaténer deux descriptions. La confirmation ne se pose que
   * si quelque chose serait perdu.
   */
  const loadPrevious = async () => {
    if (
      description.trim() !== '' &&
      !window.confirm('Remplacer la description actuelle par celle de la vidéo précédente ?')
    ) {
      return;
    }
    setLoadError(null);
    try {
      const found = await previous.mutateAsync(production.id);
      if (!found) {
        setLoadError('Aucune autre sortie connue sur cette chaîne : il n’y a rien à reprendre.');
        return;
      }
      setDescription(found.description);
      // Les tags ne se devinent pas et se reprennent presque toujours tels quels ; on ne
      // les écrase que s'ils sont vides, pour ne pas défaire une saisie déjà faite.
      if (tags.trim() === '' && found.tags.length > 0) setTags(found.tags.join(', '));
      setDirty(true);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Chargement impossible');
    }
  };

  const suggestTitles = () =>
    aiTitles.mutate(
      { productionId: production.id, avoid: seenTitles },
      {
        onSuccess: ({ titles }) => {
          setTitleIdeas(titles);
          setSeenTitles((seen) => [...seen, ...titles].slice(-30));
        },
      },
    );

  const suggestDescription = () =>
    aiDescription.mutate(
      { productionId: production.id, avoid: seenDescriptions },
      {
        onSuccess: ({ description: idea }) => {
          setDescriptionIdea(idea);
          setSeenDescriptions((seen) => [...seen, idea].slice(-30));
        },
      },
    );

  /** Remplit les deux champs. Ce qui serait perdu se confirme, comme la description reprise. */
  const generateTags = () => {
    if (
      (tags.trim() !== '' || hashtags.trim() !== '') &&
      !window.confirm('Remplacer les tags et hashtags actuels ?')
    ) {
      return;
    }
    aiTags.mutate(production.id, {
      onSuccess: (generated) => {
        setTags(generated.tags.join(', '));
        setHashtags(generated.hashtags.join(' '));
        setDirty(true);
      },
    });
  };

  const takeDescription = (text: string) => {
    edit(setDescription)(text);
    setDescriptionIdea(null);
  };

  /** Ce que la case vaudrait si personne n'y avait touché : le texte d'aide s'en sert. */
  const deducedFromSponsorships = production.sponsorships.some(
    (sponsorship) => sponsorship.status !== 'cancelled',
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Megaphone className="h-4 w-4" />
            Formulaire de mise en ligne
          </CardTitle>
          <div className="flex items-center gap-2">
            {dirty && <span className="text-xs text-[var(--expense)]">Non enregistré</span>}
            <Button size="sm" disabled={!dirty || update.isPending} onClick={save}>
              <Save className="h-4 w-4" />
              {update.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="publish-title">Titre</Label>
              <span
                className={cn(
                  'tabular text-xs text-muted-foreground',
                  title.length > TITLE_MAX && 'font-medium text-[var(--negative)]',
                )}
              >
                {title.length} / {TITLE_MAX}
              </span>
            </div>
            <Input
              id="publish-title"
              value={title}
              onChange={(event) => edit(setTitle)(event.target.value)}
              placeholder="Le titre public, celui qui fait cliquer"
            />
            {aiReady && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <AiButton
                    pending={aiTitles.isPending}
                    onClick={suggestTitles}
                    label={
                      titleIdeas.length > 0 ? 'Trois autres idées' : 'Trouver des idées de titre'
                    }
                  />
                  {titleIdeas.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setTitleIdeas([])}
                      aria-label="Fermer les idées de titre"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                  {aiTitles.error && (
                    <span className="text-xs text-destructive">{aiTitles.error.message}</span>
                  )}
                </div>
                {titleIdeas.length > 0 && (
                  <ul className="space-y-1">
                    {titleIdeas.map((idea) => (
                      <li key={idea} className="flex items-stretch gap-1">
                        <button
                          type="button"
                          onClick={() => edit(setTitle)(idea)}
                          className={cn(
                            'min-w-0 flex-1 rounded-md border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-accent/50',
                            idea === title && 'border-primary bg-accent/50',
                          )}
                        >
                          {idea}
                        </button>
                        {(['A', 'B', 'C'] as const).map((variant, index) => {
                          const current = index === 0 ? title : production.abTest.titles[index - 1];
                          return (
                            <Button
                              key={variant}
                              type="button"
                              variant={current === idea ? 'default' : 'outline'}
                              className="h-auto w-9 px-0"
                              title={
                                index === 0
                                  ? 'Utiliser comme titre A (à enregistrer)'
                                  : `Enregistrer comme titre ${variant} du test A/B`
                              }
                              disabled={update.isPending}
                              onClick={() => {
                                if (index === 0) {
                                  edit(setTitle)(idea);
                                  return;
                                }
                                const titles: AbTest['titles'] = [...production.abTest.titles];
                                titles[index - 1] = idea;
                                update.mutate({
                                  id: production.id,
                                  input: { abTest: { ...production.abTest, titles } },
                                });
                              }}
                            >
                              {variant}
                            </Button>
                          );
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {trimmedTitle && trimmedTitle !== production.title ? (
                <>
                  En enregistrant, la vidéo sera renommée « {trimmedTitle} » dans la file — elle
                  s’appelle « {production.title} » pour l’instant.
                </>
              ) : (
                <>Enregistrer renomme aussi la vidéo dans la file d’attente.</>
              )}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Label htmlFor="publish-description">Description</Label>
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'tabular text-xs text-muted-foreground',
                    description.length > DESCRIPTION_MAX && 'font-medium text-[var(--negative)]',
                  )}
                >
                  {description.length} / {DESCRIPTION_MAX}
                </span>
                {aiReady && (
                  <AiButton
                    pending={aiDescription.isPending}
                    onClick={suggestDescription}
                    label="Générer une description courte"
                  />
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={previous.isPending}
                  onClick={loadPrevious}
                  title="Reprend la description de la sortie précédente de cette chaîne, telle qu'elle est sur YouTube"
                >
                  <Download className="h-4 w-4" />
                  {previous.isPending ? 'Chargement…' : 'Charger depuis la précédente vidéo'}
                </Button>
              </div>
            </div>
            {aiDescription.error && (
              <p className="text-xs text-destructive">{aiDescription.error.message}</p>
            )}
            {descriptionIdea !== null && (
              <div className="space-y-2 rounded-md border border-border bg-muted/50 p-3">
                <p className="whitespace-pre-wrap text-sm">{descriptionIdea}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      takeDescription(
                        description.trim() === ''
                          ? descriptionIdea
                          : `${descriptionIdea}\n\n${description}`,
                      )
                    }
                  >
                    Ajouter en tête
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => takeDescription(descriptionIdea)}
                  >
                    Remplacer
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={aiDescription.isPending}
                    onClick={suggestDescription}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Autre proposition
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDescriptionIdea(null)}
                    aria-label="Fermer la proposition"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
            <Textarea
              id="publish-description"
              className="min-h-[16rem] font-mono text-xs"
              value={description}
              onChange={(event) => edit(setDescription)(event.target.value)}
              placeholder="Liens, réseaux, chapitres, mentions…"
            />
            {previous.data && (
              <p className="text-xs text-muted-foreground">
                Repris de « {previous.data.title} », publiée le {formatDate(previous.data.date)}.
              </p>
            )}
            {loadError && <p className="text-xs text-destructive">{loadError}</p>}
          </div>

          {aiReady && (
            <div className="flex flex-wrap items-center gap-2">
              <AiButton
                pending={aiTags.isPending}
                onClick={generateTags}
                label="Générer les tags et hashtags"
              />
              {aiTags.error && (
                <span className="text-xs text-destructive">{aiTags.error.message}</span>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="publish-hashtags">Hashtags</Label>
              <Input
                id="publish-hashtags"
                value={hashtags}
                onChange={(event) => edit(setHashtags)(event.target.value)}
                placeholder="#tech #tuto #diy"
              />
              <p className="text-xs text-muted-foreground">
                Les trois premiers s’affichent au-dessus du titre sur YouTube.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="publish-tags">Tags</Label>
              <Input
                id="publish-tags"
                value={tags}
                onChange={(event) => edit(setTags)(event.target.value)}
                placeholder="séparés par des virgules"
              />
              <p className="text-xs text-muted-foreground">
                Invisibles pour le spectateur : ils ne servent qu’au référencement.
              </p>
            </div>
          </div>

          {/* La case se déduit des sponsos tant qu'on n'y a pas touché. Le dire évite de
            croire qu'elle a été cochée par erreur — et évite surtout de la décocher sans
            savoir qu'une sponso est rattachée. */}
          <Label
            htmlFor="publish-paid-promotion"
            className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 font-normal transition-colors hover:bg-accent/50"
          >
            <Checkbox
              id="publish-paid-promotion"
              className="mt-0.5"
              checked={paidPromotion}
              onCheckedChange={(checked) => edit(setPaidPromotion)(checked === true)}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">
                La vidéo contient une communication commerciale
              </span>
              <span className="block text-xs text-muted-foreground">
                {production.paidPromotion === null
                  ? deducedFromSponsorships
                    ? 'Cochée d’office : une sponso est rattachée à cette vidéo.'
                    : 'Décochée d’office : aucune sponso n’est rattachée à cette vidéo.'
                  : 'Choix enregistré : cette case ne suit plus les sponsos rattachées.'}
              </span>
            </span>
          </Label>
        </CardContent>
      </Card>
      <AbTestCard production={production} />
    </div>
  );
};
