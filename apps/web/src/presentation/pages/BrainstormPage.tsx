import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  FileText,
  Keyboard,
  Lightbulb,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Square,
  Upload,
  X,
} from 'lucide-react';
import {
  useProduction,
  useUpdateProduction,
} from '../../application/production/usecases/useProductions.ts';
import {
  useBrainstorm,
  useRelayHealth,
} from '../../application/brainstorm/usecases/useBrainstorm.ts';
import {
  paragraphPerLine,
  type BrainstormProduction,
} from '../../domain/brainstorm/entities/Brainstorm.ts';
import { scriptStats, toEditorHtml } from '../../domain/production/services/script.ts';
import { useDictation } from '../hooks/useDictation.ts';
import { Button } from '../components/vibe/button.tsx';
import { Card } from '../components/vibe/card.tsx';
import { cn } from '../../shared/cn.ts';

type BoardTab = 'brainstorm.md' | 'script.md';

const formatDate = (iso: string | null) =>
  iso
    ? new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
    : 'non datée';

/** Le texte que la page affiche d'un HTML de script : mêmes mots que le compteur de l'éditeur. */
const wordsOf = (html: string) =>
  scriptStats(new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').words;

/**
 * Brainstorming d'une vidéo avec Claude, à la voix. Plein écran, hors du cadre de l'app :
 * à gauche la conversation, à droite le tableau (brainstorm puis script) que Claude remplit
 * pendant qu'on parle. Espace pour parler, Espace pour envoyer. Le script final rejoint la
 * production par « Envoyer au studio ».
 */
export const BrainstormPage = () => {
  const { id } = useParams<{ id: string }>();
  const { data: production, isLoading } = useProduction(id);
  const update = useUpdateProduction();
  const health = useRelayHealth();
  const relayUp = health.isSuccess;

  const target = useMemo<BrainstormProduction | null>(
    () =>
      production
        ? {
            id: production.id,
            title: production.title,
            channelName: production.channelName,
            plannedDate: production.plannedDate,
            format: production.format,
          }
        : null,
    [production],
  );
  const chat = useBrainstorm(target, relayUp);
  const dictation = useDictation();

  const [draft, setDraft] = useState('');
  const [tab, setTab] = useState<BoardTab>('brainstorm.md');
  const [flash, setFlash] = useState<BoardTab | null>(null);
  const [sent, setSent] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const previousBoard = useRef(chat.board);

  useEffect(() => {
    document.title = production ? `Brainstorming · ${production.title}` : 'Brainstorming';
  }, [production]);

  // Le tableau bouge : on éclaire l'onglet modifié, et on bascule sur le script quand il naît.
  useEffect(() => {
    const before = previousBoard.current;
    previousBoard.current = chat.board;
    if (!chat.loaded) return;
    if (chat.board['script.md'] !== before['script.md'] && chat.board['script.md']) {
      if (!before['script.md']) setTab('script.md');
      setFlash('script.md');
      setSent(false);
    } else if (chat.board['brainstorm.md'] !== before['brainstorm.md']) {
      setFlash('brainstorm.md');
    }
    const timer = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(timer);
  }, [chat.board, chat.loaded]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [chat.messages, chat.activity]);

  const submit = useCallback(
    (text: string) => {
      if (!text.trim() || chat.busy) {
        setDraft(text);
        return;
      }
      setDraft('');
      void chat.send(text);
    },
    [chat],
  );

  /** Le bouton micro : premier appui on parle, second appui on envoie. */
  const toggleMic = useCallback(async () => {
    if (dictation.listening) {
      const text = await dictation.stop();
      submit(text);
    } else {
      dictation.start(draft);
    }
  }, [dictation, draft, submit]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement | null)?.closest('textarea, input');
      if (event.code === 'Space' && !typing && relayUp && dictation.supported) {
        event.preventDefault();
        if (!event.repeat) void toggleMic();
      } else if (event.key === 'Escape' && dictation.listening) {
        event.preventDefault();
        dictation.cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMic, dictation, relayUp]);

  const script = chat.board['script.md'];
  const scriptHtml = useMemo(() => toEditorHtml(paragraphPerLine(script)), [script]);
  const boardHtml = useMemo(
    () => toEditorHtml(paragraphPerLine(chat.board[tab])),
    [chat.board, tab],
  );

  const sendToStudio = async () => {
    if (!production || !script.trim()) return;
    const current = production.script ? wordsOf(toEditorHtml(production.script)) : 0;
    const next = wordsOf(scriptHtml);
    const message = current
      ? `Remplacer le script actuel (${current} mots) par celui du brainstorming (${next} mots) ?`
      : `Envoyer le script (${next} mots) dans « ${production.title} » ?`;
    if (!window.confirm(message)) return;
    await update.mutateAsync({ id: production.id, input: { script: scriptHtml } });
    setSent(true);
  };

  if (isLoading) return <p className="p-6 text-sm text-muted">Chargement…</p>;
  if (!production) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Card className="space-y-3 p-6 text-center">
          <p className="text-sm text-muted">Cette vidéo n'existe pas ou plus.</p>
          <Button asChild size="sm" variant="outline">
            <Link to="/production">Retour aux vidéos</Link>
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col bg-bg text-text">
      {/* Barre du haut */}
      <header className="flex items-center gap-3 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur">
        <Button asChild variant="ghost" size="icon">
          <Link to={`/production/${production.id}`} aria-label="Retour à la vidéo">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-xs text-muted">
            <Lightbulb className="h-3.5 w-3.5 text-hud" />
            Brainstorming
            {production.channelName && (
              <span className="flex items-center gap-1">
                ·
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: production.channelColor ?? 'var(--hud)' }}
                />
                {production.channelName}
              </span>
            )}
            <span>· {formatDate(production.plannedDate)}</span>
          </p>
          <h1 className="truncate text-base font-semibold">{production.title}</h1>
        </div>
        <span
          className={cn(
            'hidden items-center gap-1.5 text-xs sm:flex',
            relayUp ? 'text-muted' : 'text-bad',
          )}
          title={health.data ? `Claude Code ${health.data.claude}` : undefined}
        >
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              relayUp ? 'bg-[var(--positive)]' : 'bg-bad animate-pulse',
            )}
          />
          {relayUp ? 'Claude sur le Mac' : 'Relais éteint'}
        </span>
        {chat.messages.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            disabled={chat.busy}
            onClick={() => {
              if (window.confirm('Repartir d’une conversation neuve ? Le tableau est gardé.'))
                void chat.reset();
            }}
          >
            <RotateCcw className="h-4 w-4" />
            <span className="hidden md:inline">Nouvelle conversation</span>
          </Button>
        )}
        <Button
          size="sm"
          disabled={!script.trim() || chat.busy || update.isPending}
          onClick={() => void sendToStudio()}
        >
          {sent ? <Check className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
          {sent ? 'Script envoyé' : 'Envoyer au studio'}
        </Button>
      </header>

      {!relayUp && !health.isLoading && (
        <div className="border-b border-line bg-panel px-4 py-3 text-sm">
          <p className="font-medium">Le relais Claude ne répond pas sur ce Mac.</p>
          <p className="mt-1 text-muted">
            Lance-le dans un terminal :{' '}
            <code className="rounded bg-panel-2 px-1.5 py-0.5 text-xs">
              node ~/Git/aylabs-scripts/relay/server.mjs
            </code>{' '}
            — la page se reconnecte toute seule.
          </p>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(22rem,30rem)_1fr] lg:grid-rows-1">
        {/* Conversation */}
        <section className="flex min-h-0 flex-col border-line lg:border-r">
          <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5">
            {chat.messages.length === 0 && (
              <div className="mx-auto max-w-sm space-y-3 pt-10 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-panel-2">
                  <Mic className="h-5 w-5 text-hud" />
                </div>
                <p className="text-sm font-medium">Raconte-moi la vidéo.</p>
                <p className="text-sm text-muted">
                  Appuie sur <kbd className="rounded border border-line px-1.5 text-xs">Espace</kbd>{' '}
                  et parle aussi longtemps que tu veux. Appuie de nouveau pour envoyer. Le tableau
                  se remplit à droite au fil de la discussion.
                </p>
              </div>
            )}
            {chat.messages.map((message, index) =>
              message.role === 'user' ? (
                <div key={index} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-panel-2 px-3.5 py-2 text-sm">
                    {message.text}
                  </p>
                </div>
              ) : (
                <p
                  key={index}
                  className="max-w-[95%] whitespace-pre-wrap text-[0.95rem] leading-relaxed"
                >
                  {message.text}
                </p>
              ),
            )}
            {chat.busy && (
              <p className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {chat.activity ?? 'Écrit…'}
              </p>
            )}
            {chat.error && (
              <p className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">
                {chat.error}
              </p>
            )}
          </div>

          {/* Saisie */}
          <div className="border-t border-line px-4 pb-4 pt-3">
            {dictation.listening ? (
              <div className="mb-3 min-h-[3.5rem] rounded-lg border border-hud/40 bg-panel px-3 py-2 text-sm">
                {dictation.finalText} <span className="text-muted">{dictation.interim}</span>
                {!dictation.text && <span className="text-muted">Je t'écoute…</span>}
              </div>
            ) : (
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    submit(draft);
                  }
                }}
                rows={2}
                placeholder={
                  dictation.supported
                    ? 'Espace pour parler, ou écris ici (Entrée pour envoyer)'
                    : 'Écris ici (Entrée pour envoyer) — la dictée n’est pas disponible dans ce navigateur'
                }
                className="mb-3 w-full resize-none rounded-lg border border-line bg-panel px-3 py-2 text-sm placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-hud/30"
              />
            )}
            <div className="flex items-center gap-3">
              {dictation.supported && (
                <button
                  type="button"
                  onClick={() => void toggleMic()}
                  disabled={!relayUp}
                  aria-label={dictation.listening ? 'Arrêter et envoyer' : 'Parler'}
                  className={cn(
                    'relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition-all disabled:opacity-40',
                    dictation.listening
                      ? 'bg-bad text-white shadow-[0_0_0_6px_color-mix(in_oklab,var(--bad,#ef4444)_25%,transparent)]'
                      : 'bg-hud text-bg hover:scale-105',
                  )}
                >
                  {dictation.listening && (
                    <span className="absolute inset-0 animate-ping rounded-full bg-bad/40" />
                  )}
                  {dictation.listening ? (
                    <Send className="relative h-5 w-5" />
                  ) : (
                    <Mic className="h-6 w-6" />
                  )}
                </button>
              )}
              <div className="min-w-0 flex-1 text-xs text-muted">
                {dictation.listening ? (
                  <>
                    <span className="font-medium text-text">Espace</span> : envoyer ·{' '}
                    <span className="font-medium text-text">Échap</span> : annuler
                  </>
                ) : chat.busy ? (
                  'Claude répond… tu peux déjà parler, ton texte attendra la fin de sa réponse.'
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Keyboard className="h-3.5 w-3.5" />
                    <span className="font-medium text-text">Espace</span> : parler
                  </span>
                )}
                {dictation.error && <p className="mt-1 text-bad">{dictation.error}</p>}
              </div>
              {dictation.listening ? (
                <Button variant="ghost" size="icon" onClick={dictation.cancel} aria-label="Annuler">
                  <X className="h-4 w-4" />
                </Button>
              ) : chat.busy ? (
                <Button variant="outline" size="sm" onClick={chat.stop}>
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!draft.trim() || !relayUp}
                  onClick={() => submit(draft)}
                >
                  <Send className="h-4 w-4" />
                  Envoyer
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* Tableau */}
        <section className="flex min-h-0 flex-col border-t border-line bg-panel/40 lg:border-t-0">
          <div className="flex items-center gap-1 border-b border-line px-4 py-2">
            {(
              [
                ['brainstorm.md', 'Brainstorm', Lightbulb],
                ['script.md', 'Script', FileText],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={cn(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                  tab === key ? 'bg-panel-2 text-text' : 'text-muted hover:text-text',
                  flash === key && 'ring-2 ring-hud/50',
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
                {key === 'script.md' && script && (
                  <span className="text-xs text-faint">{wordsOf(scriptHtml)} mots</span>
                )}
              </button>
            ))}
            {flash && (
              <span className="ml-auto text-xs text-hud">
                {flash === 'script.md' ? 'Script mis à jour' : 'Tableau mis à jour'}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {boardHtml ? (
              <div
                className="prose-script prose-hud mx-auto max-w-3xl px-5 py-6 sm:px-8"
                // Le markdown vient des fichiers que Claude écrit sur le Mac d'Aymeric.
                dangerouslySetInnerHTML={{ __html: boardHtml }}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-8 text-center text-sm text-muted">
                {tab === 'script.md'
                  ? 'Le script s’écrira ici une fois le plan validé.'
                  : 'Promesse, hook, vécu, ce dont on ne parle pas, le plan… tout s’affiche ici pendant qu’on parle.'}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
