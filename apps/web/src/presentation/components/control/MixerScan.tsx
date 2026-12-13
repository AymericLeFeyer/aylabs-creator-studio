// La régie du studio : une table de mixage où chaque chaîne est une piste (vumètre des vues,
// vumètre des abonnés), le master est l'argent de la fenêtre, et la frise du bas est la
// production en cours (étape en cours de chaque vidéo, sorties prévues), avec les sponsos et
// les produits à leur date. En haut, le retour (talkback) : mails non lus et commentaires.
// Comme les scans des autres apps Vibe Design : des étiquettes reliées au visuel, survol = la
// zone s'allume, clic = une fenêtre HUD avec le détail.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import {
  Clapperboard,
  Handshake,
  Inbox,
  Radio,
  UserPlus,
  Wallet,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import {
  HudPop,
  HudStat,
  ScanBackdrop,
  StatusDot,
  cx,
  useDismiss,
  type HudTone,
} from 'vibe-design';
import { formatDate, formatMoney } from '../../../shared/format.ts';
import { usePrivacy } from '../../hooks/usePrivacy.tsx';
import { SPONSORSHIP_STATUS_LABELS } from '../../../domain/sponsorship/entities/Sponsorship.ts';
import { PRODUCT_STATUS_LABELS } from '../../../domain/product/entities/Product.ts';
import type { ControlData, Track } from './useControlData.ts';
import { WINDOW } from './useControlData.ts';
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
  relativeDay,
  type Zone,
} from './controlModel.ts';

type Tag = {
  key: Zone;
  side: 'left' | 'right';
  label: string;
  icon: LucideIcon;
  color: string;
  tone: HudTone;
  value: string;
  sub?: string;
  body: ReactNode;
  to: string;
  link: string;
};

const PAST = 14; // jours de passé sur la frise
const FUTURE = 28; // jours à venir
const SEGMENTS = 16;

/** Niveau d'un vumètre : la fenêtre comparée à la précédente ; à égalité, les deux tiers. */
const level = (value: number | null, previous: number | null) => {
  if (value === null) return 0;
  if (previous === null || previous <= 0) return value > 0 ? 0.6 : 0;
  return Math.max(0, Math.min(1, value / (previous * 1.5)));
};

const signedPct = (delta: number | null) =>
  delta === null ? '—' : `${delta > 0 ? '+' : ''}${Math.round(delta)} %`;

export function MixerScan({
  data,
  pin,
  onPin,
  focus,
}: {
  data: ControlData;
  pin?: { key: Zone; n: number } | null;
  onPin?: (zone: Zone | null) => void;
  focus?: Zone | null;
}) {
  const privacy = usePrivacy();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const mobile = size.w > 0 && size.w < 600;

  // --- Géométrie : la console au centre, les étiquettes de part et d'autre.
  const W = size.w;
  const H = mobile ? Math.max(440, Math.min(W * 1.3, 540)) : size.h;
  const side = mobile ? 12 : 176;
  const cw = Math.max(240, W - 2 * side);
  const x0 = (W - cw) / 2;
  const top = H * (mobile ? 0.1 : 0.1);
  const ch = H * (mobile ? 0.86 : 0.82);
  const header = { y: top + 12, h: 30 };
  const strips = { y: top + 54, h: ch * 0.45 };
  const timeline = { y: strips.y + strips.h + 26, h: top + ch - (strips.y + strips.h + 26) - 26 };

  // pistes + master
  const tracks = data.tracks.slice(0, 6);
  const masterW = Math.min(64, cw * 0.2);
  const stripArea = cw - 28 - masterW - 18;
  const stripW = tracks.length > 0 ? Math.min(58, stripArea / tracks.length) : 0;
  const stripX = (index: number) => x0 + 14 + index * stripW;
  const masterX = x0 + cw - 14 - masterW;
  const meterTop = strips.y + 34;
  const meterH = strips.h - 34 - 30;

  // frise
  const tlX0 = x0 + 64;
  const tlX1 = x0 + cw - 14;
  const dayX = (offset: number) => tlX0 + ((offset + PAST) / (PAST + FUTURE)) * (tlX1 - tlX0);
  const offsetOf = (date: string) => differenceInCalendarDays(parseISO(date), parseISO(data.today));
  const lanes = {
    publication: timeline.y + 26,
    production: timeline.y + 26 + (timeline.h - 26) * 0.38,
    deals: timeline.y + 26 + (timeline.h - 26) * 0.82,
  };

  // --- Les étiquettes.
  const tags: Tag[] = useMemo(() => {
    const a = data.audience;
    const viewsDelta = change(a.views, a.previousViews);
    const subsDelta = change(a.subscribers, a.previousSubscribers);
    const ratio = moneyRatio(data);
    const stats = data.production.stats;
    const trackLine = (track: Track) => (
      <li key={track.key} className="flex items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: track.color }} />
        <span className="min-w-0 truncate text-text/85">{track.name}</span>
        <span className="num ml-auto text-muted">
          {track.views === null ? '—' : privacy.count(track.views, 'views')} {track.viewsLabel}
        </span>
        <span className="num w-14 text-right" style={{ color: 'var(--muted)' }}>
          {signedPct(privacy.change(change(track.views, track.previousViews), 'views'))}
        </span>
      </li>
    );
    const list = (children: ReactNode) => (
      <ol className="mt-2.5 space-y-1 border-t border-line-soft pt-2 text-[12px]">{children}</ol>
    );
    const p = data.publication;
    const clips = [...data.production.clips].sort((x, y) =>
      (x.plannedDate ?? '9999').localeCompare(y.plannedDate ?? '9999'),
    );

    return [
      {
        key: 'audience',
        side: 'left',
        label: 'Audience',
        icon: Waves,
        color: ZONE_COLORS.audience,
        tone: growthTone(viewsDelta),
        value: a.views === null ? '—' : privacy.count(a.views, 'views'),
        sub: `vues · ${signedPct(privacy.change(viewsDelta, 'views'))} sur ${WINDOW} j`,
        to: '/youtube',
        link: 'audience YouTube',
        body: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <HudStat
                label={`Vues ${WINDOW} j`}
                value={a.views === null ? '—' : privacy.count(a.views, 'views')}
                color={ZONE_COLORS.audience}
              />
              <HudStat
                label="Avant"
                value={a.previousViews === null ? '—' : privacy.count(a.previousViews, 'views')}
              />
              <HudStat label="Évolution" value={signedPct(privacy.change(viewsDelta, 'views'))} />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Chaque piste de la console est une chaîne ou un compte : son vumètre monte aux deux
              tiers quand la fenêtre égale la précédente, en haut à +50 %.
            </p>
            {list(data.tracks.map(trackLine))}
          </>
        ),
      },
      {
        key: 'subscribers',
        side: 'left',
        label: 'Abonnés',
        icon: UserPlus,
        color: ZONE_COLORS.subscribers,
        tone: growthTone(subsDelta),
        value: a.subscribers === null ? '—' : privacy.signed(a.subscribers, 'subscribers'),
        sub:
          a.subscribersTotal === null
            ? `sur ${WINDOW} j`
            : `${privacy.count(a.subscribersTotal, 'subscribers')} au total`,
        to: '/youtube',
        link: 'audience YouTube',
        body: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <HudStat
                label={`Gagnés ${WINDOW} j`}
                value={a.subscribers === null ? '—' : privacy.signed(a.subscribers, 'subscribers')}
                color={ZONE_COLORS.subscribers}
              />
              <HudStat
                label="Avant"
                value={
                  a.previousSubscribers === null
                    ? '—'
                    : privacy.signed(a.previousSubscribers, 'subscribers')
                }
              />
              <HudStat
                label="Total"
                value={
                  a.subscribersTotal === null
                    ? '—'
                    : privacy.count(a.subscribersTotal, 'subscribers')
                }
              />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Le second vumètre de chaque piste : abonnés nets (gagnés moins perdus) de la fenêtre,
              comparés à la précédente.
            </p>
            {list(
              data.tracks.map((track) => (
                <li key={track.key} className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: track.color }}
                  />
                  <span className="min-w-0 truncate text-text/85">{track.name}</span>
                  <span className="num ml-auto text-muted">
                    {track.followers === null
                      ? '—'
                      : privacy.signed(track.followers, 'subscribers')}
                  </span>
                </li>
              )),
            )}
          </>
        ),
      },
      {
        key: 'publication',
        side: 'left',
        label: 'Sorties',
        icon: Radio,
        color: ZONE_COLORS.publication,
        tone: publicationTone(data),
        value: p.lastDay ? daysAgo(p.sinceLast) : '—',
        sub:
          p.medianGap === null
            ? `${plural(p.windowVideos, 'sortie')} sur ${WINDOW} j`
            : `une tous les ${Math.round(p.medianGap)} j d’habitude`,
        to: '/youtube',
        link: 'sorties',
        body: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <HudStat
                label="Dernière"
                value={daysAgo(p.sinceLast)}
                color={ZONE_COLORS.publication}
              />
              <HudStat
                label="Écart habituel"
                value={p.medianGap === null ? '—' : `${Math.round(p.medianGap)} j`}
              />
              <HudStat label={`Sorties ${WINDOW} j`} value={p.windowVideos} />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Les triangles de la frise sont les sorties des {PAST} derniers jours. L’écart habituel
              est la médiane des écarts entre deux jours de sortie sur 16 semaines.
            </p>
            {list(
              p.lastVideos.map((video) => (
                <li key={video.id} className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: video.channelColor }}
                  />
                  <span className="min-w-0 truncate text-text/85">{video.title}</span>
                  <span className="num ml-auto shrink-0 text-muted">{formatDate(video.date)}</span>
                </li>
              )),
            )}
          </>
        ),
      },
      {
        key: 'inbox',
        side: 'right',
        label: 'Retours',
        icon: Inbox,
        color: ZONE_COLORS.inbox,
        tone: inboxTone(data),
        value: `${data.inbox.unread ?? '—'} · ${data.inbox.comments ?? '—'}`,
        sub: 'mails non lus · commentaires',
        to: '/mails',
        link: 'boîte mail',
        body: (
          <>
            <div className="grid grid-cols-2 gap-2">
              <HudStat
                label="Mails non lus"
                value={data.inbox.unread ?? '—'}
                color={ZONE_COLORS.inbox}
              />
              <HudStat label="Commentaires à trier" value={data.inbox.comments ?? '—'} />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Les deux voyants du retour, en haut de la console : allumés tant qu’il reste un mail
              non lu ou un commentaire nouveau.
            </p>
            <Link to="/commentaires" className="label mt-2 inline-block hover:text-hud">
              trier les commentaires →
            </Link>
          </>
        ),
      },
      {
        key: 'money',
        side: 'right',
        label: 'Master · argent',
        icon: Wallet,
        color: ZONE_COLORS.money,
        tone: moneyTone(data),
        value: data.revenue.value === null ? '—' : privacy.money(data.revenue.value, 'totals'),
        sub: ratio === null ? `CA sur ${WINDOW} j` : `${Math.round(ratio * 100)} % de l’habitude`,
        to: '/chiffre-affaires',
        link: 'chiffre d’affaires',
        body: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <HudStat
                label={`CA ${WINDOW} j`}
                value={
                  data.revenue.value === null ? '—' : privacy.money(data.revenue.value, 'totals')
                }
                color={ZONE_COLORS.money}
              />
              <HudStat
                label="Habitude"
                value={
                  data.revenue.habit === null ? '—' : privacy.money(data.revenue.habit, 'totals')
                }
              />
              <HudStat
                label="Dépenses"
                value={
                  data.revenue.expenses === null
                    ? '—'
                    : privacy.money(data.revenue.expenses, 'expenses')
                }
              />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Le master : CA (AdSense, revenus cash
              {data.revenue.includeInKind ? ', produits reçus' : ''}) des {WINDOW} derniers jours,
              contre la moyenne des trois fenêtres de {WINDOW} jours d’avant. Le repère blanc est
              l’habitude.
            </p>
          </>
        ),
      },
      {
        key: 'production',
        side: 'right',
        label: 'Production',
        icon: Clapperboard,
        color: ZONE_COLORS.production,
        tone: productionTone(data),
        value: stats ? plural(stats.inProgress, 'en cours', 'en cours') : '—',
        sub: stats
          ? stats.late > 0
            ? `${plural(stats.late, 'en retard', 'en retard')}`
            : stats.nextRelease
              ? `sortie ${relativeDay(offsetOf(stats.nextRelease.date))}`
              : `${plural(stats.inQueue, 'vidéo')} en file`
          : undefined,
        to: '/production',
        link: 'file de production',
        body: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <HudStat
                label="En cours"
                value={stats?.inProgress ?? '—'}
                color={ZONE_COLORS.production}
              />
              <HudStat label="En retard" value={stats?.late ?? '—'} />
              <HudStat
                label="Avancement"
                value={stats ? `${Math.round(stats.averageProgress * 100)} %` : '—'}
              />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Sur la frise, chaque vidéo est un clip qui finit à sa date de sortie, à la couleur de
              son étape en cours ; le trait plein dit l’avancement.
            </p>
            {list(
              clips.slice(0, 6).map((clip) => (
                <li key={clip.id} className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-sm"
                    style={{ background: clip.stage?.color ?? 'var(--muted)' }}
                  />
                  <Link
                    to={`/production/${clip.id}`}
                    className="min-w-0 truncate text-text/85 hover:text-hud"
                  >
                    {clip.title}
                  </Link>
                  <span className="num ml-auto shrink-0 text-muted">
                    {Math.round(clip.progress * 100)} %
                  </span>
                  <span
                    className={cx(
                      'num w-[4.5rem] shrink-0 whitespace-nowrap text-right',
                      clip.late ? 'text-bad' : 'text-muted',
                    )}
                  >
                    {clip.plannedDate
                      ? formatDate(clip.plannedDate).replace(/ \d{4}$/, '')
                      : 'sans date'}
                  </span>
                </li>
              )),
            )}
          </>
        ),
      },
      {
        key: 'deals',
        side: 'right',
        label: 'Partenariats',
        icon: Handshake,
        color: ZONE_COLORS.deals,
        tone: dealsTone(data),
        value: plural(data.deals.list.length, 'en cours', 'en cours'),
        sub:
          data.deals.awaitingPayment.length > 0
            ? `${plural(data.deals.awaitingPayment.length, 'paiement attendu', 'paiements attendus')}`
            : data.deals.alerts.length > 0
              ? plural(data.deals.alerts.length, 'alerte')
              : 'sponsos et produits',
        to: '/sponsors',
        link: 'sponsors',
        body: (
          <>
            <div className="grid grid-cols-3 gap-2">
              <HudStat label="En cours" value={data.deals.list.length} color={ZONE_COLORS.deals} />
              <HudStat label="Paiement attendu" value={data.deals.awaitingPayment.length} />
              <HudStat label="Alertes" value={data.deals.alerts.length} />
            </div>
            <p className="mt-2 text-[12px] text-muted">
              Les losanges de la frise : l’échéance de chaque sponso (et la date attendue de chaque
              produit), à la couleur de la marque, cerclés de rouge une fois passée.
            </p>
            {list(
              data.deals.list.slice(0, 6).map((deal) => (
                <li key={deal.id} className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rotate-45"
                    style={{ background: deal.color ?? 'var(--in-kind)' }}
                  />
                  <span className="min-w-0 truncate text-text/85">
                    {deal.brand ? `${deal.brand} · ` : ''}
                    {deal.label}
                  </span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted">
                    {deal.kind === 'sponsorship'
                      ? SPONSORSHIP_STATUS_LABELS[
                          deal.status as keyof typeof SPONSORSHIP_STATUS_LABELS
                        ]
                      : PRODUCT_STATUS_LABELS[deal.status as keyof typeof PRODUCT_STATUS_LABELS]}
                  </span>
                  <span
                    className={cx(
                      'num w-[4.5rem] shrink-0 whitespace-nowrap text-right',
                      deal.late ? 'text-bad' : 'text-muted',
                    )}
                  >
                    {deal.date ? formatDate(deal.date).replace(/ \d{4}$/, '') : '—'}
                  </span>
                </li>
              )),
            )}
            <Link to="/produits" className="label mt-2 inline-block hover:text-hud">
              produits reçus →
            </Link>
          </>
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, privacy]);

  // --- Survol, sélection au clic, ouverture depuis « En bref ».
  const [hover, setHover] = useState<Zone | null>(null);
  const [pinned, setPinned] = useState<Zone | null>(null);
  const frame = useDismiss<HTMLDivElement>(pinned !== null, () => setPinned(null));
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setPinned(pin ? pin.key : null), [pin]);
  useEffect(() => onPin?.(pinned), [pinned, onPin]);
  const activeKey = pinned ?? focus ?? null;
  const active = tags.find((tag) => tag.key === activeKey) ?? null;
  const lit = active?.key ?? hover;
  const dim = (zone: Zone | Zone[]) =>
    lit === null || (Array.isArray(zone) ? zone.includes(lit) : zone === lit) ? 1 : 0.22;

  // Points d'arrivée des traits, sur la console.
  const anchors: Record<Zone, [number, number]> = {
    audience: [x0, strips.y + strips.h * 0.42],
    subscribers: [x0, strips.y + strips.h * 0.72],
    publication: [x0, lanes.publication],
    inbox: [x0 + cw, header.y + header.h / 2],
    money: [x0 + cw, strips.y + strips.h * 0.5],
    production: [x0 + cw, lanes.production],
    deals: [x0 + cw, lanes.deals],
  };

  // Étiquettes : posées à la hauteur de leur point d'arrivée, sans se chevaucher.
  const TAG_H = 62;
  const tagTops = useMemo(() => {
    const out: Partial<Record<Zone, number>> = {};
    for (const s of ['left', 'right'] as const) {
      let floor = 8;
      for (const tag of tags.filter((t) => t.side === s)) {
        const wanted = anchors[tag.key][1] - TAG_H / 2;
        const y = Math.min(Math.max(wanted, floor), H - TAG_H - 8);
        out[tag.key] = y;
        floor = y + TAG_H + 10;
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags, H, W]);

  const POP_W = 320;
  const popStyle = (tag: Tag): React.CSSProperties => {
    const y = tagTops[tag.key] ?? 0;
    const below = y > H / 2;
    return {
      ...(tag.side === 'left' ? { left: 12 } : { right: 12 }),
      width: POP_W,
      ...(below ? { bottom: Math.max(8, H - y - TAG_H) } : { top: Math.max(8, y) }),
    };
  };

  const tagButton = (tag: Tag) => {
    const on = lit === tag.key;
    return (
      <button
        key={tag.key}
        type="button"
        aria-expanded={activeKey === tag.key}
        onMouseEnter={() => setHover(tag.key)}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover(tag.key)}
        onBlur={() => setHover(null)}
        onClick={() => setPinned((k) => (k === tag.key ? null : tag.key))}
        className={cx(
          'hud-tag rounded-md px-2.5 py-1.5 transition-opacity duration-300',
          active && active.key !== tag.key && 'opacity-25',
          mobile
            ? 'w-full text-left'
            : cx(
                'absolute z-10 w-[156px]',
                tag.side === 'left' ? 'left-3 text-left' : 'right-3 text-right',
              ),
        )}
        style={{ ...(mobile ? {} : { top: tagTops[tag.key] ?? 0 }), ['--c' as string]: tag.color }}
        data-on={on}
      >
        <div
          className={cx(
            'flex items-center gap-1.5',
            !mobile && tag.side === 'right' && 'flex-row-reverse',
          )}
        >
          <tag.icon size={12} style={{ color: tag.color }} className="shrink-0" />
          <span
            className="label truncate !text-[9px] !tracking-[0.12em]"
            style={{ color: tag.color }}
          >
            {tag.label}
          </span>
          <span className={!mobile && tag.side === 'right' ? 'mr-auto' : 'ml-auto'}>
            <StatusDot tone={tag.tone} size={6} />
          </span>
        </div>
        <div className="num truncate text-[16px] font-semibold leading-tight">{tag.value}</div>
        {tag.sub && <div className="truncate text-[10.5px] text-muted">{tag.sub}</div>}
      </button>
    );
  };

  // --- Dessin.
  const meter = (x: number, w: number, value: number, color: string, zone: Zone, key: string) => {
    const segH = meterH / SEGMENTS;
    const count = Math.round(value * SEGMENTS);
    return (
      <g key={key} opacity={dim(zone)} style={{ transition: 'opacity .3s' }}>
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const on = i < count;
          const y = meterTop + meterH - (i + 1) * segH + 1;
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={w}
              height={Math.max(1.5, segH - 2.2)}
              rx={1}
              fill={on ? color : 'var(--line-soft)'}
              opacity={on ? 0.45 + (0.55 * i) / SEGMENTS : 0.9}
              style={
                on && i === count - 1 ? { filter: `drop-shadow(0 0 4px ${color})` } : undefined
              }
            />
          );
        })}
      </g>
    );
  };
  // Repère de la fenêtre précédente : les deux tiers du vumètre.
  const parityY = meterTop + meterH - meterH / 1.5;

  const knob = (cx0: number, cy0: number, delta: number | null, color: string) => {
    const angle = ((clamp(delta ?? 0, -60, 60) / 60) * 135 - 90) * (Math.PI / 180);
    return (
      <g>
        <circle
          cx={cx0}
          cy={cy0}
          r={8}
          fill="var(--panel-2)"
          stroke="var(--line)"
          strokeWidth={1}
        />
        <line
          x1={cx0}
          y1={cy0}
          x2={cx0 + 7 * Math.cos(angle)}
          y2={cy0 + 7 * Math.sin(angle)}
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      </g>
    );
  };

  const playX = dayX(0);
  const clips = data.production.clips;
  const undated = clips.filter((clip) => clip.plannedDate === null).length;
  const shown = clips
    .filter((clip) => clip.plannedDate !== null)
    .map((clip) => {
      const offset = Math.min(FUTURE, Math.max(0, offsetOf(clip.plannedDate!)));
      const length = Math.max(1.5, (1 - clip.progress) * 10);
      return { clip, end: offset, start: Math.max(-PAST, offset - length) };
    })
    .sort((a, b) => a.start - b.start);
  // deux rangées : un clip prend la première rangée libre
  const rows: number[] = [];
  const placed = shown.map((item) => {
    let row = rows.findIndex((end) => end <= item.start);
    if (row === -1) row = rows.length < 3 ? rows.length : rows.indexOf(Math.min(...rows));
    rows[row] = item.end + 0.5;
    return { ...item, row };
  });
  const rowH = Math.max(
    7,
    Math.min(12, ((lanes.deals - lanes.production) * 0.75) / Math.max(1, rows.length)),
  );

  const pastVideos = data.publication.days.filter((day) => offsetOf(day) >= -PAST);

  return (
    <div ref={frame} className="relative h-full">
      <div
        ref={box}
        className={cx(
          'relative select-none',
          mobile ? 'h-auto' : 'h-[640px] lg:h-full lg:min-h-[660px]',
        )}
        style={mobile ? { height: H } : undefined}
      >
        <ScanBackdrop label={`Régie · ${WINDOW} jours`} />

        {W > 0 && (
          <svg
            className="absolute inset-0 h-full w-full overflow-visible"
            role="img"
            aria-label="Régie du studio : audience, argent, production et partenariats"
          >
            {/* traits vers les étiquettes */}
            {!mobile &&
              tags.map((tag) => {
                const y0 = (tagTops[tag.key] ?? 0) + TAG_H / 2;
                const xs = tag.side === 'left' ? 12 + 156 : W - 12 - 156;
                const [ax, ay] = anchors[tag.key];
                const ex = xs + (tag.side === 'left' ? 10 : -10);
                const on = lit === tag.key;
                return (
                  <g key={tag.key} className="pointer-events-none" style={{ color: tag.color }}>
                    <polyline
                      points={`${xs},${y0} ${ex},${y0} ${ax},${ay}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={on ? 1.4 : 1}
                      strokeDasharray={on ? '4 4' : undefined}
                      className={cx(on && 'dash')}
                      opacity={on ? 1 : lit ? 0.15 : 0.45}
                    />
                    <circle
                      cx={ax}
                      cy={ay}
                      r={on ? 7 : 5}
                      fill="currentColor"
                      className="ping"
                      opacity={on ? 0.5 : 0.25}
                    />
                    <circle
                      cx={ax}
                      cy={ay}
                      r={on ? 3.5 : 2.5}
                      fill="currentColor"
                      opacity={on ? 1 : lit ? 0.3 : 0.8}
                    />
                  </g>
                );
              })}

            {/* la console */}
            <g>
              <rect
                x={x0}
                y={top}
                width={cw}
                height={ch}
                rx={14}
                fill="color-mix(in srgb, var(--panel) 88%, transparent)"
                stroke="var(--hud)"
                strokeWidth={1.3}
                opacity={0.9}
                style={{
                  filter: 'drop-shadow(0 0 10px color-mix(in srgb, var(--hud) 25%, transparent))',
                }}
              />
              <rect
                x={x0 + 7}
                y={top + 7}
                width={cw - 14}
                height={ch - 14}
                rx={9}
                fill="none"
                stroke="var(--hud)"
                strokeWidth={0.6}
                strokeDasharray="2 5"
                opacity={0.35}
              />
            </g>

            {/* en-tête : nom de la console et voyants du retour */}
            <g opacity={dim('inbox')} style={{ transition: 'opacity .3s' }}>
              <text
                x={x0 + 16}
                y={header.y + header.h / 2}
                dominantBaseline="middle"
                className="label"
                fill="var(--hud)"
                style={{ fontSize: 9.5 }}
              >
                RÉGIE · STUDIO
              </text>
              {[
                { label: 'MAIL', count: data.inbox.unread },
                { label: 'COMM', count: data.inbox.comments },
              ].map((led, i) => {
                const x = x0 + cw - 18 - (1 - i) * 74;
                const on = (led.count ?? 0) > 0;
                return (
                  <g key={led.label}>
                    <rect
                      x={x - 62}
                      y={header.y + 4}
                      width={64}
                      height={header.h - 8}
                      rx={5}
                      fill="var(--panel-2)"
                      stroke="var(--line)"
                    />
                    <circle
                      cx={x - 50}
                      cy={header.y + header.h / 2}
                      r={4}
                      fill={on ? 'var(--warn)' : 'var(--line)'}
                      className={on ? 'pulse' : undefined}
                      style={on ? { filter: 'drop-shadow(0 0 5px var(--warn))' } : undefined}
                    />
                    <text
                      x={x - 41}
                      y={header.y + header.h / 2 + 0.5}
                      dominantBaseline="middle"
                      className="num"
                      fill="var(--muted)"
                      style={{ fontSize: 8.5 }}
                    >
                      {led.label}
                    </text>
                    <text
                      x={x - 4}
                      y={header.y + header.h / 2 + 0.5}
                      dominantBaseline="middle"
                      textAnchor="end"
                      className="num"
                      fill="var(--text)"
                      style={{ fontSize: 10, fontWeight: 600 }}
                    >
                      {led.count ?? '—'}
                    </text>
                  </g>
                );
              })}
            </g>
            <line
              x1={x0 + 10}
              x2={x0 + cw - 10}
              y1={strips.y - 8}
              y2={strips.y - 8}
              stroke="var(--line)"
            />

            {/* les pistes : deux vumètres (vues, abonnés), un bouton, un nom */}
            {tracks.map((track, index) => {
              const x = stripX(index);
              const mw = Math.max(5, Math.min(10, stripW * 0.2));
              const vx = x + stripW / 2 - mw - 2;
              const sx = x + stripW / 2 + 2;
              const vDelta = change(track.views, track.previousViews);
              return (
                <g key={track.key}>
                  <rect
                    x={x + 3}
                    y={strips.y}
                    width={stripW - 6}
                    height={strips.h}
                    rx={6}
                    fill="var(--panel-2)"
                    opacity={0.55}
                    stroke="var(--line-soft)"
                  />
                  <g opacity={dim(['audience', 'subscribers'])}>
                    {knob(x + stripW / 2, strips.y + 16, vDelta, track.color)}
                  </g>
                  {meter(
                    vx,
                    mw,
                    level(track.views, track.previousViews),
                    track.color,
                    'audience',
                    'v',
                  )}
                  {meter(
                    sx,
                    mw,
                    level(track.followers, track.previousFollowers),
                    'var(--positive)',
                    'subscribers',
                    's',
                  )}
                  <text
                    x={x + stripW / 2}
                    y={strips.y + strips.h - 12}
                    textAnchor="middle"
                    className="num"
                    fill="var(--text)"
                    style={{ fontSize: Math.min(9.5, stripW / 5.2) }}
                    opacity={dim(['audience', 'subscribers'])}
                  >
                    {track.name.replace(/^@/, '').slice(0, Math.max(3, Math.floor(stripW / 6.5)))}
                  </text>
                  <title>{`${track.name} (${track.platform}) : ${track.views ?? '—'} ${track.viewsLabel}, ${track.followers ?? '—'} abonnés`}</title>
                </g>
              );
            })}
            {tracks.length === 0 && (
              <text
                x={x0 + 14 + stripArea / 2}
                y={strips.y + strips.h / 2}
                textAnchor="middle"
                className="label"
                fill="var(--muted)"
              >
                aucune chaîne branchée
              </text>
            )}
            {/* repère « comme la fenêtre précédente » */}
            <line
              x1={x0 + 14}
              x2={x0 + 14 + tracks.length * stripW}
              y1={parityY}
              y2={parityY}
              stroke="var(--text)"
              strokeWidth={0.7}
              strokeDasharray="2 3"
              opacity={0.35}
            />

            {/* le master : l'argent de la fenêtre contre l'habitude */}
            <g>
              <rect
                x={masterX}
                y={strips.y}
                width={masterW}
                height={strips.h}
                rx={6}
                fill="var(--panel-2)"
                opacity={0.7}
                stroke="color-mix(in srgb, var(--cash) 40%, var(--line))"
              />
              <g opacity={dim('money')}>
                {knob(
                  masterX + masterW / 2,
                  strips.y + 16,
                  ((moneyRatio(data) ?? 1) - 1) * 100,
                  'var(--cash)',
                )}
              </g>
              {meter(
                masterX + masterW / 2 - 9,
                18,
                level(data.revenue.value, data.revenue.habit),
                'var(--cash)',
                'money',
                'm',
              )}
              <line
                x1={masterX + 6}
                x2={masterX + masterW - 6}
                y1={parityY}
                y2={parityY}
                stroke="var(--text)"
                strokeWidth={1.2}
                opacity={0.7}
              />
              <text
                x={masterX + masterW / 2}
                y={strips.y + strips.h - 12}
                textAnchor="middle"
                className="label"
                fill="var(--cash)"
                style={{ fontSize: 8.5 }}
                opacity={dim('money')}
              >
                MASTER
              </text>
            </g>

            {/* la frise : sorties passées, production, partenariats */}
            <g>
              <line
                x1={x0 + 10}
                x2={x0 + cw - 10}
                y1={timeline.y - 12}
                y2={timeline.y - 12}
                stroke="var(--line)"
              />
              {Array.from({ length: (PAST + FUTURE) / 7 + 1 }, (_, i) => {
                const offset = -PAST + i * 7;
                const x = dayX(offset);
                return (
                  <g key={offset}>
                    <line
                      x1={x}
                      x2={x}
                      y1={timeline.y + 8}
                      y2={timeline.y + timeline.h}
                      stroke="var(--line-soft)"
                    />
                    <text
                      x={x}
                      y={timeline.y + 4}
                      textAnchor="middle"
                      className="num"
                      fill="var(--faint)"
                      style={{ fontSize: 8.5 }}
                    >
                      {offset === 0 ? '' : `${offset > 0 ? '+' : ''}${offset} j`}
                    </text>
                  </g>
                );
              })}
              {(
                [
                  ['publication', 'SORTIES'],
                  ['production', 'PROD'],
                  ['deals', 'DEALS'],
                ] as const
              ).map(([lane, label]) => (
                <text
                  key={lane}
                  x={x0 + 14}
                  y={lanes[lane]}
                  dominantBaseline="middle"
                  className="label"
                  fill={ZONE_COLORS[lane]}
                  style={{ fontSize: 8.5 }}
                  opacity={dim(lane)}
                >
                  {label}
                </text>
              ))}

              {/* sorties des 14 derniers jours */}
              <g opacity={dim('publication')} style={{ transition: 'opacity .3s' }}>
                {pastVideos.map((day) => {
                  const x = dayX(offsetOf(day));
                  const y = lanes.publication;
                  return (
                    <path
                      key={day}
                      d={`M${x - 4},${y - 5} L${x + 5},${y} L${x - 4},${y + 5} Z`}
                      fill="var(--in-kind)"
                      style={{ filter: 'drop-shadow(0 0 4px var(--in-kind))' }}
                    />
                  );
                })}
              </g>

              {/* clips de production */}
              <g opacity={dim('production')} style={{ transition: 'opacity .3s' }}>
                {placed.map(({ clip, start, end, row }) => {
                  const xa = dayX(start);
                  const xb = Math.max(xa + 6, dayX(end));
                  const y = lanes.production - (rows.length * (rowH + 3)) / 2 + row * (rowH + 3);
                  const color = clip.stage?.color ?? 'var(--muted)';
                  return (
                    <g key={clip.id}>
                      <rect
                        x={xa}
                        y={y}
                        width={xb - xa}
                        height={rowH}
                        rx={2.5}
                        fill={color}
                        fillOpacity={0.22}
                        stroke={clip.late ? 'var(--bad)' : color}
                        strokeWidth={clip.late ? 1.4 : 1}
                      />
                      <rect
                        x={xa}
                        y={y + rowH - 2.5}
                        width={(xb - xa) * clip.progress}
                        height={2.5}
                        fill={color}
                      />
                      <title>{`${clip.title} — ${clip.stage?.name ?? 'prête'} · ${Math.round(clip.progress * 100)} %${clip.plannedDate ? ` · sortie le ${formatDate(clip.plannedDate)}` : ''}`}</title>
                    </g>
                  );
                })}
                {undated > 0 && (
                  <text
                    x={tlX1}
                    y={timeline.y + timeline.h + 14}
                    textAnchor="end"
                    className="num"
                    fill="var(--muted)"
                    style={{ fontSize: 8 }}
                  >
                    +{undated} sans date
                  </text>
                )}
              </g>

              {/* partenariats */}
              <g opacity={dim('deals')} style={{ transition: 'opacity .3s' }}>
                {data.deals.list
                  .filter((deal) => deal.date !== null)
                  .map((deal) => {
                    const x = dayX(Math.max(-PAST, Math.min(FUTURE, offsetOf(deal.date!))));
                    const y = lanes.deals;
                    const c = deal.color ?? 'var(--in-kind)';
                    return (
                      <g key={deal.id}>
                        {deal.late && (
                          <circle
                            cx={x}
                            cy={y}
                            r={8}
                            fill="none"
                            stroke="var(--bad)"
                            strokeWidth={1.2}
                            className="pulse"
                          />
                        )}
                        <rect
                          x={x - 4.5}
                          y={y - 4.5}
                          width={9}
                          height={9}
                          transform={`rotate(45 ${x} ${y})`}
                          fill={c}
                          stroke="var(--panel)"
                          strokeWidth={1}
                        />
                        <title>{`${deal.brand ? `${deal.brand} · ` : ''}${deal.label} — ${formatDate(deal.date!)}${deal.amountCents ? ` · ${formatMoney(deal.amountCents)}` : ''}`}</title>
                      </g>
                    );
                  })}
              </g>

              {/* tête de lecture : aujourd'hui */}
              <line
                x1={playX}
                x2={playX}
                y1={timeline.y + 8}
                y2={timeline.y + timeline.h + 4}
                stroke="var(--text)"
                strokeWidth={1.2}
                strokeDasharray="3 3"
                className="dash"
                opacity={0.8}
              />
              <path
                d={`M${playX - 5},${timeline.y - 2} L${playX + 5},${timeline.y - 2} L${playX},${timeline.y + 5} Z`}
                fill="var(--text)"
              />
              <text
                x={playX}
                y={timeline.y + timeline.h + 14}
                textAnchor="middle"
                className="label"
                fill="var(--text)"
                style={{ fontSize: 8.5 }}
              >
                AUJ.
              </text>
            </g>
          </svg>
        )}

        {!mobile && tags.map(tagButton)}

        {active && !mobile && (
          <HudPop
            key={active.key}
            title={active.label}
            color={active.color}
            tone={active.tone}
            icon={active.icon}
            onClose={pinned ? () => setPinned(null) : undefined}
            className="absolute"
            style={popStyle(active)}
          >
            {active.body}
            <Link
              to={active.to}
              className="label mt-3 block hover:text-hud"
              style={{ color: active.color }}
            >
              {active.link} →
            </Link>
          </HudPop>
        )}
      </div>

      {mobile && (
        <div className="space-y-2 p-3 pt-0">
          <div className="grid grid-cols-2 gap-2">{tags.map(tagButton)}</div>
          {active && (
            <div
              key={active.key}
              ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
              className="scroll-mb-24"
            >
              <HudPop
                title={active.label}
                color={active.color}
                tone={active.tone}
                icon={active.icon}
                onClose={() => setPinned(null)}
                className="relative w-full"
              >
                {active.body}
                <Link
                  to={active.to}
                  className="label mt-3 block hover:text-hud"
                  style={{ color: active.color }}
                >
                  {active.link} →
                </Link>
              </HudPop>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
