import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  FileText,
  Keyboard,
  Lightbulb,
  Link2,
  Plus,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  useProduction,
  useUpdateProduction,
} from '../../application/production/usecases/useProductions.ts';
import {
  useBrainstorm,
  useRelayStatus,
} from '../../application/brainstorm/usecases/useBrainstorm.ts';
import { relayApi } from '../../infrastructure/brainstorm/api/relayApi.ts';
import {
  applyShotAngles,
  paragraphPerLine,
  type BrainstormProduction,
} from '../../domain/brainstorm/entities/Brainstorm.ts';
import { useProductionShotAngles } from '../../application/script/usecases/useScript.ts';
import { scriptStats, toEditorHtml } from '../../domain/production/services/script.ts';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder.ts';
import { Button } from '../components/vibe/button.tsx';
import { Card } from '../components/vibe/card.tsx';
import { cn } from '../../shared/cn.ts';

type BoardTab = 'brainstorm.md' | 'script.md' | 'references.md';

const draftKey = (id: string | undefined) => `brainstorm:draft:${id ?? ''}`;

/** Les liens des références s'ouvrent dans un nouvel onglet, pas à la place de la page. */
const externalLinks = (html: string) =>
  html.replace(/<a href="(https?:[^"]+)"/g, '<a target="_blank" rel="noreferrer" href="$1"');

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
 * pendant qu'on parle. Espace pour parler, Espace pour envoyer : l'audio part à Whisper sur
 * le Mac, le texte à Claude. Tout passe par l'API du studio (`/api/relay`), qui le confie au
 * relais du Mac. Le script final rejoint la production par « Envoyer au studio ».
 */
export const BrainstormPage = () => {
  const { id } = useParams<{ id: string }>();
  const { data: production, isLoading } = useProduction(id);
  const update = useUpdateProduction();
  const relay = useRelayStatus();
  const relayUp = relay.data?.connected ?? false;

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
  // Les morceaux de la dictée déjà envoyés à Whisper pendant qu'on parle, dans l'ordre.
  const segments = useRef<Promise<string>[]>([]);
  const [segmentsDone, setSegmentsDone] = useState(0);
  const onSegment = useCallback((segment: { audio: string; mime: string }) => {
    const job = relayApi.transcribe(segment.audio, segment.mime).then(({ text }) => {
      setSegmentsDone((n) => n + 1);
      return text;
    });
    job.catch(() => undefined); // l'erreur est traitée à l'arrêt
    segments.current.push(job);
  }, []);
  const voice = useVoiceRecorder(onSegment);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Le brouillon survit à un rechargement ou à un départ de la page (gardé sur l'appareil).
  const [draft, setDraft] = useState(() => localStorage.getItem(draftKey(id)) ?? '');
  useEffect(() => {
    if (draft) localStorage.setItem(draftKey(id), draft);
    else localStorage.removeItem(draftKey(id));
  }, [draft, id]);
  const [refInput, setRefInput] = useState('');
  const [refNote, setRefNote] = useState('');
  const [addingRef, setAddingRef] = useState(false);
  const [anglesBusy, setAnglesBusy] = useState(false);
  const [anglesError, setAnglesError] = useState<string | null>(null);
  const shotAngles = useProductionShotAngles(id);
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
    if (chat.board['references.md'] !== before['references.md'] && before['references.md']) {
      setFlash('references.md');
    } else if (chat.board['script.md'] !== before['script.md'] && chat.board['script.md']) {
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

  /**
   * Le bouton micro : premier appui on enregistre, second appui on envoie. Whisper transcrit,
   * puis le texte part à Claude — précédé de ce qui était déjà tapé dans la zone de texte.
   */
  const toggleMic = useCallback(async () => {
    if (transcribing) return;
    if (!voice.recording) {
      segments.current = [];
      setSegmentsDone(0);
      void voice.start();
      return;
    }
    const recording = await voice.stop();
    const jobs = segments.current;
    segments.current = [];
    if (recording && recording.seconds >= 0.5)
      jobs.push(relayApi.transcribe(recording.audio, recording.mime).then(({ text }) => text));
    if (!jobs.length) return;
    setVoiceError(null);
    setTranscribing(true);
    try {
      // Les morceaux faits pendant qu'on parlait sont déjà prêts : il ne reste que le dernier.
      const results = await Promise.allSettled(jobs);
      const texts = results.map((r) => (r.status === 'fulfilled' ? r.value.trim() : ''));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      const text = texts.filter(Boolean).join(' ');
      const message = [draft.trim(), text].filter(Boolean).join(' ');
      if (failed) {
        // Un trou dans la dictée : on ne l'envoie pas tel quel, il reste dans la zone à relire.
        setDraft(message);
        setVoiceError(
          `Un morceau n’a pas pu être transcrit (${(failed.reason as Error).message}). Le reste est dans la zone de texte.`,
        );
      } else if (!text) setVoiceError('Je n’ai rien entendu dans cet enregistrement.');
      else submit(message);
    } finally {
      setTranscribing(false);
      setSegmentsDone(0);
    }
  }, [voice, transcribing, draft, submit]);

  const cancelVoice = useCallback(() => {
    segments.current = [];
    setSegmentsDone(0);
    voice.cancel();
  }, [voice]);

  const addReference = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!refInput.trim()) return;
    setAddingRef(true);
    try {
      await chat.addReference(refInput, refNote);
      setRefInput('');
      setRefNote('');
    } catch (e) {
      setVoiceError((e as Error).message);
    } finally {
      setAddingRef(false);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement | null)?.closest('textarea, input');
      if (event.code === 'Space' && !typing && relayUp && voice.supported) {
        event.preventDefault();
        if (!event.repeat) void toggleMic();
      } else if (event.key === 'Escape' && voice.recording) {
        event.preventDefault();
        cancelVoice();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMic, cancelVoice, voice, relayUp]);

  const script = chat.board['script.md'];
  const refCount = (chat.board['references.md'].match(/^## /gm) ?? []).length;
  const angleRefs = useMemo(() => shotAngles.data ?? [], [shotAngles.data]);
  const scriptHtml = useMemo(
    () => applyShotAngles(toEditorHtml(paragraphPerLine(script)), angleRefs),
    [script, angleRefs],
  );
  const boardHtml = useMemo(
    () =>
      applyShotAngles(externalLinks(toEditorHtml(paragraphPerLine(chat.board[tab]))), angleRefs),
    [chat.board, tab, angleRefs],
  );
  const hasAngles = /\{\{[^{}\n]*\}\}/.test(script);

  const generateAngles = async () => {
    setAnglesError(null);
    setAnglesBusy(true);
    try {
      await chat.generateAngles();
    } catch (e) {
      setAnglesError((e as Error).message);
    } finally {
      setAnglesBusy(false);
    }
  };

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
          title={
            relay.data?.connected
              ? `Claude Code ${relay.data.info.claude ?? '?'} · ${relay.data.info.whisper ?? 'Whisper'}`
              : undefined
          }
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

      {!relayUp && !relay.isLoading && (
        <div className="border-b border-line bg-panel px-4 py-3 text-sm">
          <p className="font-medium">Le relais du Mac n'est pas connecté au studio.</p>
          <p className="mt-1 text-muted">
            Le Mac est éteint ou en veille, ou le relais est arrêté (il démarre avec la session :{' '}
            <code className="rounded bg-panel-2 px-1.5 py-0.5 text-xs">
              ~/Git/aylabs-scripts/relay/install.sh
            </code>
            ). La page se reconnecte toute seule.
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
            {voice.recording || transcribing ? (
              <div className="mb-3 flex min-h-[3.5rem] items-center gap-3 rounded-lg border border-hud/40 bg-panel px-3 py-2 text-sm">
                {transcribing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-hud" />
                    <span className="text-muted">Whisper transcrit…</span>
                  </>
                ) : (
                  <>
                    <span className="font-mono tabular-nums">
                      {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, '0')}
                    </span>
                    {/* Le niveau du micro : on voit que ça capte. */}
                    <span className="flex h-6 flex-1 items-center gap-[3px]">
                      {Array.from({ length: 24 }, (_, i) => (
                        <span
                          key={i}
                          className="w-1 rounded-full bg-hud transition-[height] duration-75"
                          style={{
                            height: `${Math.max(12, Math.min(100, voice.level * 140 * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + voice.seconds)))))}%`,
                          }}
                        />
                      ))}
                    </span>
                    <span className="text-muted">
                      J'écoute
                      {segmentsDone > 0 && (
                        <span className="ml-1.5 text-xs text-faint">
                          · {segmentsDone} morceau{segmentsDone > 1 ? 'x' : ''} déjà transcrit
                          {segmentsDone > 1 ? 's' : ''}
                        </span>
                      )}
                    </span>
                  </>
                )}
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
                  voice.supported
                    ? 'Espace pour parler, ou écris ici (Entrée pour envoyer)'
                    : 'Écris ici (Entrée pour envoyer) — pas de micro dans ce navigateur'
                }
                className="mb-3 w-full resize-none rounded-lg border border-line bg-panel px-3 py-2 text-sm placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-hud/30"
              />
            )}
            <div className="flex items-center gap-3">
              {voice.supported && (
                <button
                  type="button"
                  onClick={() => void toggleMic()}
                  disabled={!relayUp || transcribing}
                  aria-label={voice.recording ? 'Arrêter et envoyer' : 'Parler'}
                  className={cn(
                    'relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition-all disabled:opacity-40',
                    voice.recording
                      ? 'bg-bad text-white shadow-[0_0_0_6px_color-mix(in_oklab,var(--bad,#ef4444)_25%,transparent)]'
                      : 'bg-hud text-bg hover:scale-105',
                  )}
                >
                  {voice.recording && (
                    <span className="absolute inset-0 animate-ping rounded-full bg-bad/40" />
                  )}
                  {transcribing ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : voice.recording ? (
                    <Send className="relative h-5 w-5" />
                  ) : (
                    <Mic className="h-6 w-6" />
                  )}
                </button>
              )}
              <div className="min-w-0 flex-1 text-xs text-muted">
                {voice.recording ? (
                  <>
                    <span className="font-medium text-text">Espace</span> : envoyer ·{' '}
                    <span className="font-medium text-text">Échap</span> : annuler
                  </>
                ) : chat.busy ? (
                  'Claude répond… tu peux déjà parler : ton texte attendra dans la zone.'
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Keyboard className="h-3.5 w-3.5" />
                    <span className="font-medium text-text">Espace</span> : parler
                  </span>
                )}
                {(voice.error ?? voiceError) && (
                  <p className="mt-1 text-bad">{voice.error ?? voiceError}</p>
                )}
              </div>
              {voice.recording ? (
                <Button variant="ghost" size="icon" onClick={cancelVoice} aria-label="Annuler">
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
                ['references.md', 'Références', Link2],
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
                {key === 'references.md' && refCount > 0 && (
                  <span className="text-xs text-faint">{refCount}</span>
                )}
              </button>
            ))}
            {flash && (
              <span className="ml-auto text-xs text-hud">
                {flash === 'script.md'
                  ? 'Script mis à jour'
                  : flash === 'references.md'
                    ? 'Références mises à jour'
                    : 'Tableau mis à jour'}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'script.md' && script.trim() && (
              <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 border-b border-line px-5 py-3 sm:px-8">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!relayUp || chat.busy || anglesBusy}
                  onClick={() => void generateAngles()}
                >
                  {anglesBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Video className="h-4 w-4" />
                  )}
                  {anglesBusy
                    ? 'Claude pose les angles…'
                    : hasAngles
                      ? 'Regénérer les angles'
                      : 'Générer les angles de vue'}
                </Button>
                <p className="min-w-0 flex-1 text-xs text-faint">
                  {anglesError ??
                    (hasAngles
                      ? 'Les angles partent avec le script dans le studio ; tu les retouches là-bas.'
                      : 'Décor AyLabs, Bibliothèque, Bureau… d’après tes habitudes. Le texte ne bouge pas.')}
                </p>
              </div>
            )}
            {tab === 'references.md' && (
              <form
                onSubmit={(event) => void addReference(event)}
                className="mx-auto flex max-w-3xl flex-col gap-2 border-b border-line px-5 py-4 sm:px-8"
              >
                <div className="flex gap-2">
                  <input
                    value={refInput}
                    onChange={(event) => setRefInput(event.target.value)}
                    placeholder="Un lien (fiche produit, article, vidéo…) ou un nom"
                    className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-2 text-sm placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-hud/30"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!refInput.trim() || !relayUp || addingRef}
                  >
                    {addingRef ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    Ajouter
                  </Button>
                </div>
                <input
                  value={refNote}
                  onChange={(event) => setRefNote(event.target.value)}
                  placeholder="Pourquoi (facultatif) : le prix, le test qui m'a marqué…"
                  className="rounded-lg border border-line bg-panel px-3 py-2 text-sm placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-hud/30"
                />
                <p className="text-xs text-faint">
                  Claude lit chaque lien au prochain message et en garde l’essentiel ici. Les
                  produits ou sites que tu cites à l’oral s’ajoutent aussi.
                </p>
              </form>
            )}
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
                  : tab === 'references.md'
                    ? 'Aucune référence pour l’instant.'
                    : 'Promesse, hook, vécu, ce dont on ne parle pas, le plan… tout s’affiche ici pendant qu’on parle.'}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
