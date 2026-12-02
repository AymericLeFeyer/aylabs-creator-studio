import { useState } from 'react';
import {
  useCreatePostDraft,
  usePostDraftsForProduction,
} from '../../../application/postDraft/usecases/usePostDrafts.ts';
import type { Production } from '../../../domain/production/entities/Production.ts';
import { localToday } from '../../../application/planning/usecases/usePlanning.ts';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { PostDraftForm } from '../publications/PostDraftDialog.tsx';
import { ScheduleShortDialog } from '../publications/ScheduleShortDialog.tsx';

/**
 * L'onglet « Planification » d'un vertical : tout ce qu'on saisissait avant dans la modale
 * d'un short (titre, jour, description, hashtags, couverture, plateformes, DM automatique,
 * mise en ligne). Il édite l'item du planning de Verticaux rattaché à la fiche.
 */
export const PlanningPanel = ({ production }: { production: Production }) => {
  const { data: drafts = [], isSuccess } = usePostDraftsForProduction(production.id);
  const create = useCreatePostDraft();
  const [scheduling, setScheduling] = useState(false);
  const today = localToday();
  // La plus ancienne non archivée : c'est l'item créé avec le vertical.
  const draft =
    [...drafts]
      .filter((item) => !item.archivedAt)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;

  if (!isSuccess) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  if (!draft) {
    return (
      <Card className="space-y-3 p-4">
        <p className="text-sm text-muted-foreground">
          Ce vertical n’a pas encore d’item dans le planning de Verticaux.
        </p>
        <Button
          size="sm"
          disabled={create.isPending}
          onClick={() =>
            create.mutate({
              title: production.title,
              plannedDate: production.plannedDate,
              productionId: production.id,
            })
          }
        >
          Créer l’item de planning
        </Button>
        {create.error && <p className="text-sm text-destructive">{create.error.message}</p>}
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <PostDraftForm
        key={draft.id}
        draft={draft}
        today={today}
        onSchedule={() => setScheduling(true)}
        onDone={() => undefined}
      />
      <ScheduleShortDialog
        draft={scheduling ? draft : null}
        onOpenChange={(value) => !value && setScheduling(false)}
      />
    </Card>
  );
};
