import type { VideoPerformanceRow } from '../../domain/analytics/entities/Analytics.ts';
import type { RevenueEntry } from '../../domain/revenue/entities/Revenue.ts';
import { formatDate } from '../../shared/format.ts';
import { usePrivacy } from '../hooks/usePrivacy.tsx';

/** Au-delà, le panneau dépasserait la carte : le reste est compté sur une ligne. */
const MAX_ITEMS = 5;

/**
 * Contenus des panneaux de survol des cartes de stats.
 *
 * Ils ne montrent que ce que le chiffre de la carte agrège — mêmes bornes de période,
 * mêmes chaînes — sinon le détail contredirait le total juste au-dessus.
 */

/** Les sorties de la période, avec leur miniature. */
export const VideoList = ({ videos }: { videos: VideoPerformanceRow[] }) => {
  if (videos.length === 0) {
    return <p className="text-muted">Aucune sortie sur cette période.</p>;
  }

  return (
    <div className="space-y-1.5">
      {videos.slice(0, MAX_ITEMS).map((video) => (
        <div key={video.videoId} className="flex items-center gap-2">
          {video.thumbnailUrl ? (
            <img
              src={video.thumbnailUrl}
              alt=""
              loading="lazy"
              className="h-9 w-16 shrink-0 rounded object-cover"
            />
          ) : (
            <span
              className="h-9 w-16 shrink-0 rounded"
              style={{ backgroundColor: `${video.channelColor}33` }}
              aria-hidden
            />
          )}
          <span className="min-w-0">
            <span className="line-clamp-2 text-text">{video.title}</span>
            <span className="text-[11px] text-muted">{formatDate(video.date)}</span>
          </span>
        </div>
      ))}
      {videos.length > MAX_ITEMS && (
        <p className="text-muted">et {videos.length - MAX_ITEMS} de plus…</p>
      )}
    </div>
  );
};

/** Les revenus en nature de la période, avec leur valorisation. */
export const InKindList = ({ entries }: { entries: RevenueEntry[] }) => {
  const privacy = usePrivacy();

  if (entries.length === 0) {
    return <p className="text-muted">Aucun produit reçu sur cette période.</p>;
  }

  const total = entries.reduce((sum, entry) => sum + entry.amountCents, 0);

  return (
    <div className="space-y-1">
      {entries.slice(0, MAX_ITEMS).map((entry) => (
        <div key={entry.id} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0">
            <span className="line-clamp-1 text-text">{entry.label}</span>
            <span className="text-[11px] text-muted">{formatDate(entry.date)}</span>
          </span>
          <span className="shrink-0 tabular text-[var(--in-kind)]">
            {privacy.money(entry.amountCents, 'inKind')}
          </span>
        </div>
      ))}
      {entries.length > MAX_ITEMS && (
        <p className="text-muted">et {entries.length - MAX_ITEMS} de plus…</p>
      )}
      <div className="flex items-baseline justify-between gap-3 border-t border-line pt-1 font-medium">
        <span className="text-muted">Total</span>
        <span className="tabular">{privacy.money(total, 'inKind')}</span>
      </div>
    </div>
  );
};
