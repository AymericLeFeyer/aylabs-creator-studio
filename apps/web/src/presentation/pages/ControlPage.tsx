// Centre de contrôle : la régie du studio (scan), « En bref », les indices et les tendances.
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Clapperboard,
  Handshake,
  Inbox,
  Radio,
  Waves,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  BriefTag,
  HudPop,
  Indices,
  Notice,
  PageHeader,
  Panel,
  cx,
  useDismiss,
  useMedia,
  type HudTone,
} from 'vibe-design';
import { MixerScan } from '../components/control/MixerScan.tsx';
import { Sparkline } from '../components/control/Sparkline.tsx';
import { useControlData, WINDOW, type ControlData } from '../components/control/useControlData.ts';
import {
  ZONE_COLORS,
  change,
  clamp,
  daysAgo,
  dealsTone,
  growthTone,
  inboxTone,
  moneyRatio,
  moneyTone,
  plural,
  productionTone,
  publicationTone,
  type Zone,
} from '../components/control/controlModel.ts';
import { usePrivacy } from '../hooks/usePrivacy.tsx';
import { formatDate } from '../../shared/format.ts';

const pct = (delta: number | null) =>
  delta === null ? '—' : `${delta > 0 ? '+' : ''}${Math.round(delta)} %`;

export const ControlPage = () => {
  const data = useControlData();
  const privacy = usePrivacy();

  // « En bref » → zone ouverte sur le scan
  const [focus, setFocus] = useState<Zone | null>(null);
  const [pin, setPin] = useState<{ key: Zone; n: number } | null>(null);
  const [pinned, setPinned] = useState<Zone | null>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const pick = (zone: Zone | null) => {
    setPin(zone ? { key: zone, n: Date.now() } : null);
    const rect = scanRef.current?.getBoundingClientRect();
    if (zone && rect && (rect.bottom < 120 || rect.top > window.innerHeight - 120))
      scanRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // --- Indices
  const a = data.audience;
  const viewsDelta = change(a.views, a.previousViews);
  const elan = viewsDelta === null ? null : clamp(50 + viewsDelta);
  const p = data.publication;
  const regularity =
    p.spread === null || p.medianGap === null || p.sinceLast === null
      ? null
      : clamp(100 * (1 - Math.min(1, p.spread)) * (p.sinceLast > 2 * p.medianGap ? 0.5 : 1));
  const stats = data.production.stats;
  const progress = stats ? clamp(stats.averageProgress * 100 - 15 * stats.late) : null;
  const ratio = moneyRatio(data);
  const moneyIndex = ratio === null ? null : clamp(50 * ratio);
  const masked = (target: 'views' | 'totals') => privacy.change(1, target) === null;

  return (
    <div className="space-y-5 lg:space-y-4">
      <PageHeader
        kicker="Centre de contrôle"
        title="Régie du studio"
        right={
          <span className="label">
            {formatDate(data.from)} → {formatDate(data.today)}
          </span>
        }
      />
      {!data.loading && data.tracks.length === 0 && (
        <Notice
          action={
            <Link to="/parametres?onglet=youtube" className="btn btn-primary">
              Configurer
            </Link>
          }
        >
          Aucune chaîne pour l’instant : ajoute une chaîne YouTube (ou un compte Instagram, TikTok)
          dans les paramètres pour allumer les pistes de la régie.
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.7fr_1fr] lg:gap-4 [&>*]:min-w-0">
        <div ref={scanRef} className="scroll-mt-20">
          <Panel className="h-full overflow-hidden !p-0">
            <MixerScan data={data} focus={focus} pin={pin} onPin={setPinned} />
          </Panel>
        </div>

        <div className="flex flex-col gap-5 lg:gap-4">
          <Panel title="En bref" accent="var(--hud)" className="flex-1">
            <Brief data={data} active={pinned} onFocus={setFocus} onPick={pick} />
          </Panel>
          <Panel title="Indices" accent="var(--hud)">
            <Indices
              items={[
                {
                  key: 'elan',
                  label: 'Élan',
                  value: masked('views') ? null : elan,
                  color: ZONE_COLORS.audience,
                  title: 'Indice d’élan',
                  explain: (
                    <>
                      <p>
                        Les vues YouTube des {WINDOW} derniers jours comparées aux {WINDOW} jours
                        d’avant : <b>50</b> = autant, <b>100</b> = +50 % ou plus, <b>0</b> = −50 %
                        ou moins.
                      </p>
                      <p>
                        Calcul : 50 + évolution en %. Cette fenêtre{' '}
                        <b>{a.views === null ? '—' : privacy.count(a.views, 'views')}</b> vues, la
                        précédente{' '}
                        <b>
                          {a.previousViews === null ? '—' : privacy.count(a.previousViews, 'views')}
                        </b>{' '}
                        ({pct(privacy.change(viewsDelta, 'views'))}).
                      </p>
                    </>
                  ),
                },
                {
                  key: 'regularite',
                  label: 'Régularité',
                  value: regularity,
                  color: ZONE_COLORS.publication,
                  title: 'Indice de régularité',
                  explain: (
                    <>
                      <p>
                        La régularité des sorties sur 16 semaines, toutes chaînes : <b>100</b> =
                        toujours le même écart entre deux jours de sortie. Calcul : 100 × (1 −
                        écart-type ÷ moyenne des écarts), divisé par deux si la dernière sortie date
                        de plus de deux fois l’écart habituel.
                      </p>
                      <p>
                        {p.gaps.length < 2 ? (
                          'Pas assez de sorties pour mesurer un rythme.'
                        ) : (
                          <>
                            <b>{p.days.length}</b> jours de sortie, écart habituel (médiane){' '}
                            <b>{Math.round(p.medianGap ?? 0)} j</b>, dispersion{' '}
                            <b>{Math.round((p.spread ?? 0) * 100)} %</b> ; dernière sortie{' '}
                            <b>{daysAgo(p.sinceLast)}</b>.
                          </>
                        )}
                      </p>
                    </>
                  ),
                },
                {
                  key: 'avancement',
                  label: 'Avancement',
                  value: progress,
                  color: ZONE_COLORS.production,
                  title: 'Indice d’avancement',
                  explain: (
                    <>
                      <p>
                        L’avancement moyen de la file de production (étapes et tâches cochées, comme
                        la barre de chaque vidéo), moins <b>15 points</b> par vidéo dont la date de
                        sortie est passée.
                      </p>
                      <p>
                        {stats ? (
                          <>
                            Avancement moyen <b>{Math.round(stats.averageProgress * 100)} %</b> sur{' '}
                            <b>{plural(stats.inQueue, 'vidéo')}</b> en file,{' '}
                            <b>{plural(stats.late, 'en retard', 'en retard')}</b>.
                          </>
                        ) : (
                          'Chargement…'
                        )}
                      </p>
                    </>
                  ),
                },
                {
                  key: 'revenus',
                  label: 'Revenus',
                  value: masked('totals') ? null : moneyIndex,
                  color: ZONE_COLORS.money,
                  title: 'Indice de revenus',
                  explain: (
                    <>
                      <p>
                        Le CA des {WINDOW} derniers jours rapporté à l’habitude (moyenne des trois
                        fenêtres de {WINDOW} jours d’avant) : <b>50</b> = comme d’habitude,{' '}
                        <b>100</b> = le double ou plus.
                      </p>
                      <p>
                        Cette fenêtre{' '}
                        <b>
                          {data.revenue.value === null
                            ? '—'
                            : privacy.money(data.revenue.value, 'totals')}
                        </b>
                        , habitude{' '}
                        <b>
                          {data.revenue.habit === null
                            ? '—'
                            : privacy.money(data.revenue.habit, 'totals')}
                        </b>
                        {data.revenue.includeInKind ? ', produits reçus compris' : ''}.
                      </p>
                    </>
                  ),
                },
              ]}
            />
          </Panel>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Trend
          label="Vues / semaine"
          values={data.weeks.map((week) => (masked('views') ? null : week.views))}
          color={ZONE_COLORS.audience}
          format={(value) => privacy.count(value, 'views')}
        />
        <Trend
          label="Abonnés / semaine"
          values={data.weeks.map((week) => week.subscribers)}
          color={ZONE_COLORS.subscribers}
          format={(value) => privacy.signed(value, 'subscribers')}
        />
        <Trend
          label="CA / semaine"
          values={data.weeks.map((week) => (masked('totals') ? null : week.revenue))}
          color={ZONE_COLORS.money}
          format={(value) => privacy.money(value, 'totals')}
        />
        <Trend
          label="Sorties / semaine"
          values={data.weeks.map((week) => week.videos)}
          color={ZONE_COLORS.publication}
          format={(value) => String(Math.round(value))}
        />
      </div>
    </div>
  );
};

function Trend({
  label,
  values,
  color,
  format,
}: {
  label: string;
  values: (number | null)[];
  color: string;
  format: (value: number) => string;
}) {
  const known = values.filter((value): value is number => value !== null);
  const last = [...values].reverse().find((value) => value !== null) ?? null;
  const average = known.length ? known.reduce((x, y) => x + y, 0) / known.length : null;
  return (
    <div className="panel p-3.5">
      <div className="label !text-[9.5px]">{label} · 16 sem.</div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="num truncate text-xl font-semibold">
            {last === null ? '—' : format(last)}
          </div>
          <div className="num truncate text-[11px] text-muted">
            moy. {average === null ? '—' : format(average)}
          </div>
        </div>
        <Sparkline values={values} color={color} width={96} height={34} />
      </div>
    </div>
  );
}

/** « En bref » : une pastille par sujet ; un clic ouvre la zone du scan (ordinateur) ou une fenêtre (téléphone). */
function Brief({
  data,
  active,
  onFocus,
  onPick,
}: {
  data: ControlData;
  active: Zone | null;
  onFocus: (zone: Zone | null) => void;
  onPick: (zone: Zone | null) => void;
}) {
  const privacy = usePrivacy();
  const desktop = useMedia('(min-width: 1024px)');
  const [open, setOpen] = useState<Zone | null>(null);
  const box = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));

  const a = data.audience;
  const viewsDelta = change(a.views, a.previousViews);
  const subsDelta = change(a.subscribers, a.previousSubscribers);
  const p = data.publication;
  const stats = data.production.stats;
  const ratio = moneyRatio(data);
  const late = data.deals.list.filter((deal) => deal.late).length;

  const items: {
    key: Zone;
    label: string;
    icon: LucideIcon;
    color: string;
    tone: HudTone;
    text: ReactNode;
    wide?: boolean;
  }[] = [
    {
      key: 'audience',
      label: 'Audience',
      icon: Waves,
      color: ZONE_COLORS.audience,
      tone: growthTone(viewsDelta),
      wide: true,
      text: data.loading
        ? 'Chargement…'
        : a.views === null
          ? 'Pas encore de vues mesurées.'
          : `${privacy.count(a.views, 'views')} vues sur ${WINDOW} j (${pct(privacy.change(viewsDelta, 'views'))}), ${
              a.subscribers === null ? '—' : privacy.signed(a.subscribers, 'subscribers')
            } abonnés (${pct(privacy.change(subsDelta, 'subscribers'))}).`,
    },
    {
      key: 'publication',
      label: 'Sorties',
      icon: Radio,
      color: ZONE_COLORS.publication,
      tone: publicationTone(data),
      text:
        p.lastDay === null
          ? 'Aucune sortie sur 16 semaines.'
          : `Dernière ${daysAgo(p.sinceLast)}${
              p.medianGap !== null ? `, une tous les ${Math.round(p.medianGap)} j d’habitude` : ''
            }.`,
    },
    {
      key: 'production',
      label: 'Production',
      icon: Clapperboard,
      color: ZONE_COLORS.production,
      tone: productionTone(data),
      text: !stats
        ? 'Chargement…'
        : `${plural(stats.inProgress, 'vidéo')} en cours${
            stats.late > 0 ? `, ${plural(stats.late, 'en retard', 'en retard')}` : ''
          }${stats.nextRelease ? `, prochaine sortie le ${formatDate(stats.nextRelease.date)}` : ''}.`,
    },
    {
      key: 'money',
      label: 'Revenus',
      icon: Wallet,
      color: ZONE_COLORS.money,
      tone: moneyTone(data),
      text:
        data.revenue.value === null
          ? 'Chargement…'
          : `${privacy.money(data.revenue.value, 'totals')} sur ${WINDOW} j${
              ratio !== null && privacy.change(1, 'totals') !== null
                ? `, ${Math.round(ratio * 100)} % de l’habitude`
                : ''
            }.`,
    },
    {
      key: 'deals',
      label: 'Partenariats',
      icon: Handshake,
      color: ZONE_COLORS.deals,
      tone: dealsTone(data),
      text:
        data.deals.list.length === 0
          ? 'Aucune sponso ni produit en cours.'
          : `${plural(data.deals.list.length, 'en cours', 'en cours')}${
              data.deals.awaitingPayment.length
                ? `, ${plural(data.deals.awaitingPayment.length, 'paiement attendu', 'paiements attendus')}`
                : ''
            }${late ? `, ${plural(late, 'échéance passée', 'échéances passées')}` : ''}.`,
    },
    {
      key: 'inbox',
      label: 'Retours',
      icon: Inbox,
      color: ZONE_COLORS.inbox,
      tone: inboxTone(data),
      text: `${data.inbox.unread === null ? '—' : plural(data.inbox.unread, 'mail non lu', 'mails non lus')}, ${
        data.inbox.comments === null
          ? '—'
          : plural(data.inbox.comments, 'commentaire à trier', 'commentaires à trier')
      }.`,
    },
  ];

  return (
    <div ref={box} className="grid gap-2.5 sm:grid-cols-2">
      {items.map((item) => {
        const on = desktop ? active === item.key : open === item.key;
        if (!desktop && on) {
          return (
            <HudPop
              key={item.key}
              title={item.label}
              color={item.color}
              tone={item.tone}
              icon={item.icon}
              onClose={() => setOpen(null)}
              className={cx('w-full max-w-none', item.wide && 'sm:col-span-2')}
            >
              <p className="text-sm">{item.text}</p>
              <p className="mt-1 text-[11px] text-faint">Le détail est dans la régie, au-dessus.</p>
            </HudPop>
          );
        }
        return (
          <BriefTag
            key={item.key}
            icon={item.icon}
            label={item.label}
            tone={item.tone}
            text={item.text}
            color={item.color}
            on={on}
            wide={item.wide}
            onPointerDown={(event) => desktop && event.nativeEvent.stopImmediatePropagation()}
            onClick={() => (desktop ? onPick(on ? null : item.key) : setOpen(item.key))}
            onMouseEnter={() => desktop && onFocus(item.key)}
            onMouseLeave={() => desktop && onFocus(null)}
          />
        );
      })}
    </div>
  );
}
