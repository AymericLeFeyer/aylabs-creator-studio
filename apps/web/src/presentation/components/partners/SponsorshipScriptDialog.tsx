import { useUpdateSponsorship } from '../../../application/sponsorship/usecases/useSponsorships.ts';
import type { Sponsorship } from '../../../domain/sponsorship/entities/Sponsorship.ts';
import { SPONSORSHIP_STATUS_LABELS } from '../../../domain/sponsorship/entities/Sponsorship.ts';
import { usePrivacy } from '../../hooks/usePrivacy.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../vibe/dialog.tsx';
import { ScriptEditor } from '../production/ScriptEditor.tsx';
import { RequirementsChecklist } from './RequirementsChecklist.tsx';
import { ContractBriefCard } from './ContractBriefCard.tsx';

/**
 * Le script d'une intégration sponsorisée, sur son propre écran.
 *
 * **Volontairement hors de la modale d'édition** : les deux gestes n'ont ni la même
 * durée ni le même risque. On corrige un montant ou une échéance en dix secondes et on
 * valide ; on écrit un script en plusieurs passages, et un formulaire qui se ferme par
 * mégarde emporterait le texte avec lui. Le bouton dédié dans la table ouvre donc un
 * espace large, avec son propre enregistrement.
 *
 * C'est le même `ScriptEditor` que les fiches de production — même mise en forme, même
 * durée de lecture, même enregistrement automatique : un script de sponso s'écrit
 * exactement comme un script de vidéo, et deux éditeurs divergeraient dès la première
 * retouche.
 *
 * Au-dessus, les **plans exigés par la marque** : ce sont eux qui dictent ce qu'on
 * écrit. Les ranger ailleurs obligerait à faire l'aller-retour à chaque paragraphe.
 */
export const SponsorshipScriptDialog = ({
  sponsorship,
  onOpenChange,
}: {
  /** `null` ferme le dialogue : c'est la sponso choisie qui l'ouvre. */
  sponsorship: Sponsorship | null;
  onOpenChange: (open: boolean) => void;
}) => {
  const privacy = usePrivacy();
  const update = useUpdateSponsorship();

  return (
    <Dialog open={sponsorship !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl">
        {sponsorship && (
          <>
            <DialogHeader>
              <DialogTitle>Script — {sponsorship.label}</DialogTitle>
              <DialogDescription>
                {sponsorship.brandName ?? 'Sans marque'} ·{' '}
                {SPONSORSHIP_STATUS_LABELS[sponsorship.status]} ·{' '}
                {privacy.money(sponsorship.amountCents, 'sponsorships')}
                {sponsorship.productionTitle && ` · ${sponsorship.productionTitle}`}
              </DialogDescription>
            </DialogHeader>

            {/* Les conditions de la marque avant le script : ce sont elles qui
                dictent ce qu'on écrit, et les ranger ailleurs obligerait à faire
                l'aller-retour à chaque paragraphe. */}
            <div className="space-y-3">
              {/* Le contrat d'abord, replié : il dit ce que l'intégration doit contenir. */}
              <ContractBriefCard sponsorshipId={sponsorship.id} />
              <RequirementsChecklist
                sponsorshipId={sponsorship.id}
                requirements={sponsorship.requirements}
              />

              {/* La modale défile toute seule : la barre d'outils s'y colle tout en
                  haut, et non sous l'en-tête de l'application, qui n'est pas son
                  conteneur de défilement. */}
              <ScriptEditor
                value={sponsorship.script}
                productionId={sponsorship.productionId ?? undefined}
                stickyOffset="0px"
                onSave={(script) => update.mutateAsync({ id: sponsorship.id, input: { script } })}
              />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
