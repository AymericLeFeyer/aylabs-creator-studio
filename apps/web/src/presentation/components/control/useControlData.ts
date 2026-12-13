import { useMemo } from 'react';
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { useAnalytics } from '../../../application/analytics/usecases/useAnalytics.ts';
import {
  useProductionOverview,
  useProductionSteps,
} from '../../../application/production/usecases/useProductions.ts';
import { useSponsorships } from '../../../application/sponsorship/usecases/useSponsorships.ts';
import { useProducts } from '../../../application/product/usecases/useProducts.ts';
import { useMailStats } from '../../../application/mail/usecases/useMails.ts';
import { useCommentCounts } from '../../../application/comment/usecases/useComments.ts';
import { useInstagramOverview } from '../../../application/instagram/usecases/useInstagram.ts';
import { useTikTokOverview } from '../../../application/tiktok/usecases/useTikTok.ts';
import { grossRevenue } from '../../../domain/analytics/services/revenueMath.ts';
import type { TimeSeriesPoint } from '../../../domain/analytics/entities/Analytics.ts';
import { stepProgress, type Production } from '../../../domain/production/entities/Production.ts';
import type { Sponsorship } from '../../../domain/sponsorship/entities/Sponsorship.ts';
import type { Product } from '../../../domain/product/entities/Product.ts';
import { useFilters } from '../../hooks/useFilters.tsx';

/** La fenêtre de comparaison du centre de contrôle : 28 jours, soit quatre semaines pleines. */
export const WINDOW = 28;
const iso = (date: Date) => format(date, 'yyyy-MM-dd');

/** Une piste de la console : une chaîne ou un compte, vues et abonnés de la fenêtre et de la précédente. */
export interface Track {
  key: string;
  name: string;
  platform: 'YouTube' | 'Instagram' | 'TikTok';
  color: string;
  /** Vues (cœurs pour TikTok, qui ne rend pas les vues du profil). */
  views: number | null;
  previousViews: number | null;
  viewsLabel: string;
  followers: number | null;
  previousFollowers: number | null;
}

export interface Clip {
  id: string;
  title: string;
  format: Production['format'];
  status: Production['status'];
  plannedDate: string | null;
  progress: number;
  /** L'étape en cours : la première étape de la vidéo qui n'est pas cochée. */
  stage: { name: string; color: string } | null;
  late: boolean;
}

export interface Deal {
  id: string;
  kind: 'sponsorship' | 'product';
  label: string;
  brand: string | null;
  color: string | null;
  date: string | null;
  status: string;
  amountCents: number;
  late: boolean;
}

const sum = (points: TimeSeriesPoint[], pick: (point: TimeSeriesPoint) => number) =>
  points.reduce((total, point) => total + pick(point), 0);

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Tout ce que lit le centre de contrôle, calculé une fois : les pistes (audience par chaîne
 * et par compte), la frise de production, les partenariats, l'argent et la boîte de
 * réception. Uniquement des données réelles, lues sur les mêmes routes (et les mêmes clés
 * de cache) que les écrans du studio.
 */
export const useControlData = () => {
  const { includeInKind } = useFilters();
  const today = new Date();
  const todayIso = iso(today);
  const from = iso(addDays(today, -(WINDOW - 1)));
  const previousFrom = iso(addDays(today, -(2 * WINDOW - 1)));
  const previousTo = iso(addDays(today, -WINDOW));
  const historyFrom = iso(addDays(today, -(4 * WINDOW - 1)));

  const common = { granularity: 'day' as const, channelIds: [], includeUnassigned: true };
  const current = useAnalytics({ from, to: todayIso, ...common });
  const previous = useAnalytics({ from: previousFrom, to: previousTo, ...common });
  const history = useAnalytics({ from: historyFrom, to: todayIso, ...common });
  const instagram = useInstagramOverview({ from, to: todayIso, granularity: 'day' });
  const tiktok = useTikTokOverview({ from, to: todayIso, granularity: 'day' });
  const { data: overview } = useProductionOverview();
  const { data: steps = [] } = useProductionSteps();
  const { data: sponsorships = [] } = useSponsorships();
  const { data: products = [] } = useProducts();
  const { data: mail } = useMailStats();
  const { data: comments } = useCommentCounts();

  return useMemo(() => {
    const cur = current.data;
    const prev = previous.data;
    const hist = history.data;

    // --- Pistes : une par chaîne YouTube, puis Instagram et TikTok s'ils sont branchés.
    const tracks: Track[] = (cur?.byChannel ?? []).map((channel) => {
      const before = prev?.byChannel.find((item) => item.channelId === channel.channelId);
      return {
        key: `yt:${channel.channelId}`,
        name: channel.channelName,
        platform: 'YouTube',
        color: channel.color,
        views: channel.views,
        previousViews: before?.views ?? null,
        viewsLabel: 'vues',
        followers: channel.subscribersNet,
        previousFollowers: before?.subscribersNet ?? null,
      };
    });
    const ig = instagram.data;
    if (ig && ig.accounts.length > 0) {
      tracks.push({
        key: 'ig',
        name: ig.accounts.length === 1 ? `@${ig.accounts[0].username}` : 'Instagram',
        platform: 'Instagram',
        color: ig.accounts[0].color,
        views: ig.totals.views,
        previousViews: ig.previousTotals?.views ?? null,
        viewsLabel: 'vues',
        followers: ig.totals.followersGained,
        previousFollowers: ig.previousTotals?.followersGained ?? null,
      });
    }
    const tt = tiktok.data;
    if (tt && tt.accounts.length > 0) {
      tracks.push({
        key: 'tt',
        name: tt.accounts.length === 1 ? `@${tt.accounts[0].username}` : 'TikTok',
        platform: 'TikTok',
        color: tt.accounts[0].color,
        views: tt.totals.hearts,
        previousViews: tt.previousTotals?.hearts ?? null,
        viewsLabel: 'cœurs',
        followers: tt.totals.followersGained,
        previousFollowers: tt.previousTotals?.followersGained ?? null,
      });
    }

    // --- Audience cumulée (YouTube) : la fenêtre contre la précédente, de même longueur.
    const views = cur?.totals.views ?? null;
    const previousViews = cur?.previousTotals?.views ?? null;
    const subscribers = cur?.totals.subscribersNet ?? null;
    const previousSubscribers = cur?.previousTotals?.subscribersNet ?? null;
    const subscribersTotal = cur?.totals.subscribersTotal ?? null;

    // --- Argent : CA de la fenêtre, et l'habitude = moyenne des trois fenêtres d'avant.
    const series = hist?.series ?? [];
    const windowOf = (index: number) => {
      const end = iso(addDays(today, -index * WINDOW));
      const start = iso(addDays(today, -index * WINDOW - (WINDOW - 1)));
      return series.filter((point) => point.date >= start && point.date <= end);
    };
    const money = (points: TimeSeriesPoint[]) =>
      grossRevenue(
        {
          adsenseCents: sum(points, (point) => point.adsenseCents),
          manualCashCents: sum(points, (point) => point.manualCashCents),
          inKindCents: sum(points, (point) => point.inKindCents),
          expenseCents: sum(points, (point) => point.expenseCents),
        },
        includeInKind,
      );
    const revenue = hist ? money(windowOf(0)) : null;
    const pastRevenue = hist ? [1, 2, 3].map((index) => money(windowOf(index))) : [];
    const knownPast = pastRevenue.filter((value) => value > 0);
    const revenueHabit =
      knownPast.length > 0 ? knownPast.reduce((a, b) => a + b, 0) / knownPast.length : null;
    const expenses = hist ? sum(windowOf(0), (point) => point.expenseCents) : null;

    // --- Publication : les jours de sortie des 112 derniers jours, toutes chaînes confondues.
    const days = [...new Set((hist?.videos ?? []).map((video) => video.date))].sort();
    const gaps = days
      .slice(1)
      .map((day, index) => differenceInCalendarDays(parseISO(day), parseISO(days[index])));
    const medianGap = median(gaps);
    const meanGap = gaps.length > 0 ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
    const spread =
      meanGap && gaps.length > 1
        ? Math.sqrt(gaps.reduce((total, gap) => total + (gap - meanGap) ** 2, 0) / gaps.length) /
          meanGap
        : null;
    const lastDay = days.at(-1) ?? null;
    const sinceLast = lastDay ? differenceInCalendarDays(today, parseISO(lastDay)) : null;
    const lastVideos = [...(hist?.videos ?? [])]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
    const windowVideos = (hist?.videos ?? []).filter((video) => video.date >= from).length;

    // --- Production : la file, placée sur la frise par date de sortie prévue.
    const stepOrder = [...steps].sort((a, b) => a.sortOrder - b.sortOrder);
    const clips: Clip[] = (overview?.queue ?? []).map((production) => {
      const next = stepOrder.find(
        (step) =>
          production.stepIds.includes(step.id) &&
          !production.steps.some((check) => check.stepId === step.id),
      );
      return {
        id: production.id,
        title: production.title,
        format: production.format,
        status: production.status,
        plannedDate: production.plannedDate,
        progress: stepProgress(production),
        stage: next ? { name: next.name, color: next.color } : null,
        late: production.plannedDate !== null && production.plannedDate < todayIso,
      };
    });

    // --- Partenariats en cours : sponsos pas encore payées, produits pas encore reçus.
    const openSponsorships = sponsorships.filter(
      (item: Sponsorship) => item.status !== 'paid' && item.status !== 'cancelled',
    );
    const openProducts = products.filter(
      (item: Product) => !['received', 'returned', 'cancelled'].includes(item.status),
    );
    const deals: Deal[] = [
      ...openSponsorships.map((item) => ({
        id: item.id,
        kind: 'sponsorship' as const,
        label: item.label,
        brand: item.brandName,
        color: item.brandColor,
        date: item.deadline,
        status: item.status,
        amountCents: item.amountCents,
        late: item.deadline !== null && item.deadline < todayIso,
      })),
      ...openProducts.map((item) => ({
        id: item.id,
        kind: 'product' as const,
        label: item.name,
        brand: item.brandName ?? null,
        color: item.brandColor ?? null,
        date: item.deadline,
        status: item.status,
        amountCents: item.valueCents,
        late: item.deadline !== null && item.deadline < todayIso,
      })),
    ].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
    const awaitingPayment = openSponsorships.filter((item) => item.status === 'awaiting_payment');
    const dealAlerts = (overview?.alerts ?? []).filter(
      (alert) => alert.sponsorshipId !== null || alert.productId !== null,
    );

    // --- Tendances : quatre semaines par fenêtre, seize semaines en tout.
    const weeks = Array.from({ length: 16 }, (_, index) => {
      const end = iso(addDays(today, -(15 - index) * 7));
      const start = iso(addDays(today, -(15 - index) * 7 - 6));
      const points = series.filter((point) => point.date >= start && point.date <= end);
      return {
        start,
        views: hist ? sum(points, (point) => point.views) : null,
        subscribers: hist ? sum(points, (point) => point.subscribersNet) : null,
        revenue: hist ? money(points) : null,
        videos: hist
          ? (hist.videos ?? []).filter((video) => video.date >= start && video.date <= end).length
          : null,
      };
    });

    return {
      loading: current.isLoading || history.isLoading,
      today: todayIso,
      from,
      tracks,
      audience: { views, previousViews, subscribers, previousSubscribers, subscribersTotal },
      revenue: { value: revenue, habit: revenueHabit, past: pastRevenue, expenses, includeInKind },
      publication: { days, gaps, medianGap, spread, lastDay, sinceLast, lastVideos, windowVideos },
      production: {
        clips,
        stats: overview?.stats ?? null,
        alerts: (overview?.alerts ?? []).filter((alert) => alert.productionId !== null),
        running: overview?.running ?? null,
      },
      deals: { list: deals, awaitingPayment, alerts: dealAlerts },
      inbox: {
        unread: mail?.unread ?? null,
        mailConfigured: mail?.configured ?? false,
        comments: comments?.new ?? null,
      },
      weeks,
    };
    // `today` change à chaque rendu : les dates qui en dépendent suivent `todayIso`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    current.data,
    previous.data,
    history.data,
    instagram.data,
    tiktok.data,
    overview,
    steps,
    sponsorships,
    products,
    mail,
    comments,
    includeInKind,
    todayIso,
  ]);
};

export type ControlData = ReturnType<typeof useControlData>;
