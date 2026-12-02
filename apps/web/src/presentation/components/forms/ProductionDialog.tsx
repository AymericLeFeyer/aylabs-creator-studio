import { useState } from 'react';
import { useCreatePostDraft } from '../../../application/postDraft/usecases/usePostDrafts.ts';
import { useChannels } from '../../../application/channel/usecases/useChannels.ts';
import {
  useCreateProduction,
  useUpdateProduction,
} from '../../../application/production/usecases/useProductions.ts';
import type {
  Production,
  ProductionFormat,
  ProductionStatus,
} from '../../../domain/production/entities/Production.ts';
import {
  FORMAT_LABELS,
  PRODUCTION_FORMATS,
  PRODUCTION_STATUSES,
  STATUS_HINTS,
  STATUS_LABELS,
} from '../../../domain/production/entities/Production.ts';
import { Button } from '../ui/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.tsx';
import { Input } from '../ui/input.tsx';
import { Label } from '../ui/label.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { fromSelectValue, NONE, toSelectValue } from './selectNone.ts';

interface ProductionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  production?: Production | null;
  /** Titre de travail pré-rempli, quand la vidéo naît d'une idée du carnet. */
  defaultTitle?: string;
  /** Format d'une vidéo créée ici : celui de l'écran d'où on la crée. */
  defaultFormat?: ProductionFormat;
  /** Sortie visée pré-remplie d'une création (le jour sur lequel on a cliqué « + »). */
  defaultPlannedDate?: string | null;
  /** Appelé après une création réussie — c'est là que l'idée d'origine est retirée. */
  onCreated?: (production: Production) => void;
}

const EMPTY = {
  title: '',
  format: 'video' as ProductionFormat,
  channelId: NONE,
  status: 'idea' as ProductionStatus,
  pausedReason: '',
  startDate: '',
  plannedDate: '',
};

/**
 * Création et édition d'une vidéo en préparation.
 *
 * Le statut « terminée » n'est pas proposé ici : une vidéo devient terminée en étant
 * publiée, c'est-à-dire rattachée à sa sortie réelle. La proposer comme un statut
 * ordinaire produirait des vidéos « terminées » que rien ne relie à YouTube.
 */
export const ProductionDialog = ({
  open,
  onOpenChange,
  production,
  defaultTitle,
  defaultFormat,
  defaultPlannedDate,
  onCreated,
}: ProductionDialogProps) => {
  const { data: channels = [] } = useChannels();
  const create = useCreateProduction();
  const update = useUpdateProduction();
  const createDraft = useCreatePostDraft();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);

  const [lastKey, setLastKey] = useState<string | null>(null);
  // Le titre par défaut fait partie de la clé : deux idées promues d'affilée doivent
  // rouvrir le formulaire avec le bon titre, pas avec celui de la précédente.
  const key = `${open}-${production?.id ?? 'new'}-${defaultTitle ?? ''}-${defaultFormat ?? ''}-${defaultPlannedDate ?? ''}`;
  if (open && key !== lastKey) {
    setLastKey(key);
    setError(null);
    setForm(
      production
        ? {
            title: production.title,
            format: production.format,
            channelId: toSelectValue(production.channelId),
            status: production.status,
            pausedReason: production.pausedReason ?? '',
            startDate: production.startDate ?? '',
            plannedDate: production.plannedDate ?? '',
          }
        : {
            ...EMPTY,
            title: defaultTitle ?? '',
            format: defaultFormat ?? 'video',
            plannedDate: defaultPlannedDate ?? '',
          },
    );
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const payload = {
      title: form.title.trim(),
      format: form.format,
      channelId: fromSelectValue(form.channelId),
      status: form.status,
      // La raison ne survit pas à la sortie de pause : la garder ferait réapparaître
      // un vieux blocage à la prochaine mise en pause.
      pausedReason: form.status === 'paused' ? form.pausedReason.trim() || null : null,
      startDate: form.startDate || null,
      plannedDate: form.plannedDate || null,
    };

    try {
      if (production) {
        await update.mutateAsync({ id: production.id, input: payload });
      } else {
        // Deux temps, jamais `onCreated?.(await create.mutateAsync(…))` : un appel optionnel
        // court-circuite AUSSI ses arguments, et sans `onCreated` rien n'était créé.
        const created = await create.mutateAsync(payload);
        // Un vertical entre aussi dans le planning de Verticaux : son item (titre, jour) est
        // rattaché à la fiche, et c'est l'onglet « Planification » qui porte le reste.
        if (created.format === 'short') {
          await createDraft.mutateAsync({
            title: created.title,
            plannedDate: created.plannedDate,
            productionId: created.id,
          });
        }
        onCreated?.(created);
      }
      onOpenChange(false);
    } catch (mutationError) {
      setError(
        mutationError instanceof Error ? mutationError.message : 'Enregistrement impossible',
      );
    }
  };

  const pending = create.isPending || update.isPending || createDraft.isPending;
  const statuses = PRODUCTION_STATUSES.filter(
    (status) => status !== 'done' || production?.status === 'done',
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {production
              ? 'Modifier la vidéo'
              : form.format === 'short'
                ? 'Nouveau short'
                : 'Nouvelle vidéo'}
          </DialogTitle>
          <DialogDescription>
            Elle entre dans la file d'attente, classée par sortie visée. Un vertical entre aussi
            dans le planning de Verticaux.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="space-y-1.5">
              <Label htmlFor="production-title">Titre de travail</Label>
              <Input
                id="production-title"
                placeholder="Le sujet, tel que tu le nommes aujourd'hui"
                value={form.title}
                onChange={(event) => setForm((f) => ({ ...f, title: event.target.value }))}
                required
              />
            </div>

            {/* Vidéo (par défaut) ou vertical : un vertical qui demande du travail se prépare
                ici, et c'est ce choix qui le range dans le planning de Verticaux. */}
            <div className="space-y-1.5">
              <Label htmlFor="production-format">Format</Label>
              <Select
                value={form.format}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, format: value as ProductionFormat }))
                }
              >
                <SelectTrigger id="production-format">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRODUCTION_FORMATS.map((format) => (
                    <SelectItem key={format} value={format}>
                      {FORMAT_LABELS[format]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="production-channel">Chaîne</Label>
              <Select
                value={form.channelId}
                onValueChange={(value) => setForm((f) => ({ ...f, channelId: value }))}
              >
                <SelectTrigger id="production-channel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>À décider</SelectItem>
                  {channels.map((channel) => (
                    <SelectItem key={channel.id} value={channel.id}>
                      {channel.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Ça peut changer jusqu'à la publication.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="production-status">Statut</Label>
              <Select
                value={form.status}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, status: value as ProductionStatus }))
                }
              >
                <SelectTrigger id="production-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statuses.map((status) => (
                    <SelectItem key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{STATUS_HINTS[form.status]}</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="production-start">Début du travail</Label>
              <Input
                id="production-start"
                type="date"
                value={form.startDate}
                onChange={(event) => setForm((f) => ({ ...f, startDate: event.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="production-planned">Sortie visée</Label>
              <Input
                id="production-planned"
                type="date"
                value={form.plannedDate}
                onChange={(event) => setForm((f) => ({ ...f, plannedDate: event.target.value }))}
              />
            </div>
          </div>

          {form.status === 'paused' && (
            <div className="space-y-1.5">
              <Label htmlFor="production-paused">Qu'est-ce qui bloque ?</Label>
              <Input
                id="production-paused"
                placeholder="J'attends le retour de la marque, le produit n'est pas arrivé…"
                value={form.pausedReason}
                onChange={(event) => setForm((f) => ({ ...f, pausedReason: event.target.value }))}
              />
            </div>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
