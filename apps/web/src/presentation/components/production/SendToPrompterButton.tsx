import { useEffect, useState } from 'react';
import { Check, MonitorPlay } from 'lucide-react';
import { relayApi } from '../../../infrastructure/brainstorm/api/relayApi.ts';
import { Button } from '../vibe/button.tsx';

type State =
  { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string };

/**
 * Envoie le script **enregistré** de la vidéo sur le prompteur Elgato, par le relais du Mac :
 * un fichier markdown, sans les angles, dans le dossier des scripts d'Elgato Studio. Le même
 * titre remplace le fichier d'avant, donc on peut renvoyer après chaque retouche.
 */
export function SendToPrompterButton({
  production,
}: {
  production: { id: string; title: string };
}) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  useEffect(() => {
    if (state.kind !== 'sent') return;
    const timer = window.setTimeout(() => setState({ kind: 'idle' }), 4000);
    return () => window.clearTimeout(timer);
  }, [state]);

  const send = async () => {
    setState({ kind: 'sending' });
    try {
      // L'éditeur enregistre 1,2 s après la dernière frappe : on lui laisse finir.
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      await relayApi.prompter({ id: production.id, title: production.title });
      setState({ kind: 'sent' });
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <span className="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={state.kind === 'sending'}
        onClick={() => void send()}
        title="Le script enregistré part dans Elgato Studio, sans les angles"
      >
        {state.kind === 'sent' ? (
          <Check className="h-4 w-4 text-good" />
        ) : (
          <MonitorPlay className="h-4 w-4" />
        )}
        {state.kind === 'sending'
          ? 'Envoi…'
          : state.kind === 'sent'
            ? 'Sur le prompteur'
            : 'Prompteur'}
      </Button>
      {state.kind === 'error' && <span className="text-sm text-bad">{state.message}</span>}
    </span>
  );
}
