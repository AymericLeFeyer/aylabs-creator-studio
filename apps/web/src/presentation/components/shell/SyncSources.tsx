import { SidebarSection, SourceRow } from 'vibe-design';
import { useChannels } from '../../../application/channel/usecases/useChannels.ts';
import { useInstagramAccounts } from '../../../application/instagram/usecases/useInstagram.ts';
import { useTikTokAccounts } from '../../../application/tiktok/usecases/useTikTok.ts';
import { useIntegrations } from '../../../application/integration/usecases/useIntegrations.ts';
import { useMailStats } from '../../../application/mail/usecases/useMails.ts';
import { useRelayStatus } from '../../../application/brainstorm/usecases/useBrainstorm.ts';

const HOUR = 3_600_000;
/** La collecte tourne chaque heure (`COLLECT_CRON`) : en retard au-delà de trois. */
const COLLECT_STALE = 3 * HOUR;
/** La boîte mail se relève toutes les cinq minutes (`MAIL_CRON`) : en retard au-delà d'une demi-heure. */
const MAIL_STALE = HOUR / 2;
/** L'état du relais est relu toutes les 10 s : au-delà d'une minute, l'information est vieille. */
const RELAY_STALE = 60_000;

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : null);
const latest = (dates: Array<string | null | undefined>) => {
  const values = dates.map(time).filter((value): value is number => value !== null);
  return values.length > 0 ? Math.max(...values) : null;
};

/**
 * Les synchronisations, en bas de la barre latérale : dernier relevé réussi de chaque source
 * (YouTube, Instagram, TikTok, mails IMAP, Amazon, Domadoo, Discord), en vert, orange si la
 * collecte a pris du retard, rouge si la dernière tentative a échoué, gris si la source n'est
 * pas branchée.
 *
 * Plus le **relais du Mac** (brainstorming : Claude Code + Whisper) : connecté au studio, il
 * se voit de n'importe quel appareil. Rouge quand le Mac est éteint ou le relais arrêté.
 */
export const SyncSources = () => {
  const { data: channels = [] } = useChannels();
  const { data: instagram = [] } = useInstagramAccounts();
  const { data: tiktok = [] } = useTikTokAccounts();
  const { data: integrations } = useIntegrations();
  const { data: mail } = useMailStats();
  const provider = (id: string) => integrations?.providers.find((item) => item.id === id);
  const remote = ['amazon', 'domadoo', 'discord'] as const;
  const { data: relay, dataUpdatedAt: relayCheckedAt } = useRelayStatus();

  return (
    <SidebarSection title="Synchros">
      <SourceRow
        label="YouTube"
        configured={channels.length > 0}
        at={latest(channels.map((channel) => channel.latestSnapshot?.capturedAt))}
        stale={COLLECT_STALE}
      />
      <SourceRow
        label="Instagram"
        configured={instagram.length > 0}
        at={latest(instagram.map((account) => account.lastCollectedAt))}
        stale={COLLECT_STALE}
      />
      <SourceRow
        label="TikTok"
        configured={tiktok.length > 0}
        at={latest(tiktok.map((account) => account.lastCollectedAt))}
        stale={COLLECT_STALE}
      />
      <SourceRow
        label="Mails (IMAP)"
        configured={mail?.configured ?? false}
        at={time(mail?.lastSyncAt)}
        error={mail?.lastSyncError}
        stale={MAIL_STALE}
      />
      {remote.map((id) => {
        const item = provider(id);
        return (
          <SourceRow
            key={id}
            label={item?.label ?? id}
            configured={(item?.configured && item.enabled) ?? false}
            at={time(item?.lastUpdate)}
            error={item?.lastError}
            stale={COLLECT_STALE}
          />
        );
      })}
      <SourceRow
        label="Relais Mac"
        configured
        at={relay?.connected ? relayCheckedAt : time(relay?.lastSeenAt)}
        error={relay && !relay.connected ? 'Relais du Mac déconnecté' : null}
        stale={RELAY_STALE}
      />
    </SidebarSection>
  );
};
