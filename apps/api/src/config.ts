import { resolve } from 'node:path';
import { INTEGRATION_ENV_VARS } from './domain/integration/entities/Integration.ts';

const optional = (key: string): string | null => {
  const value = process.env[key]?.trim();
  return value ? value : null;
};

const bool = (key: string, fallback: boolean): boolean => {
  const value = optional(key);
  if (value === null) return fallback;
  return value === 'true' || value === '1';
};

const int = (key: string, fallback: number): number => {
  const value = Number(optional(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export interface Config {
  port: number;
  databasePath: string;
  youtubeApiKey: string | null;
  gcpClientId: string | null;
  gcpClientSecret: string | null;
  collectCron: string;
  collectAtStartup: boolean;
  backfillDays: number;
  corsOrigins: string[];
  /**
   * Clé de chiffrement des secrets saisis dans Paramètres → API (16 caractères minimum).
   * Sans elle, ces secrets ne peuvent passer que par les variables d'environnement.
   */
  secretsKey: string | null;
  /**
   * Identifiants des sources de l'export lus dans l'environnement (`AMAZON_LOGIN`…). Ils
   * l'emportent sur ce qui est saisi à l'écran.
   */
  integrationEnv: Record<string, string | null>;
  /**
   * L'app Todo affichée dans le planning. Facultatives : elles l'emportent sur ce qui est
   * saisi dans Paramètres → Planning, comme les identifiants de l'export.
   */
  todoBaseUrl: string | null;
  todoApiKey: string | null;
  /**
   * Le fuseau de l'utilisateur, pour les rares écritures qui décident seules d'un jour
   * sans navigateur pour le donner (les tâches Todo posées par la synchro). Le conteneur
   * tourne en UTC : sans lui, une vidéo du jour serait « d'hier » jusqu'à 2 h du matin.
   */
  timeZone: string;
  /**
   * L'adresse publique du studio, pour les liens rendus par le MCP. Facultative : sans
   * elle, le lien vers un brouillon reste un chemin relatif.
   */
  publicUrl: string | null;
  /** Le mot de passe de la boîte mail. Facultatif : il l'emporte sur l'écran. */
  mailPassword: string | null;
  /** Clé de l'assistant quand Anthropic est sélectionné. Elle l'emporte sur l'écran. */
  anthropicApiKey: string | null;
  /** Clé des miniatures. */
  openaiApiKey: string | null;
  /** Clé facultative de l'assistant quand OpenAI est sélectionné. */
  openaiAssistantApiKey: string | null;
  /** Clé admin OpenAI (facultative) : lit la dépense réelle de l'organisation. */
  openaiAdminKey: string | null;
  /** Le rythme du relevé de la boîte mail, plus serré que la collecte horaire. */
  mailCron: string;
  /**
   * Le stockage S3 éphémère de Production → Publish (Cloudflare R2 par défaut) : Meta
   * télécharge les Reels et leur couverture à une adresse publique, que le studio n'a pas.
   */
  /**
   * L'app développeur TikTok (Login Kit + Content Posting API), pour publier depuis
   * Production → Publish. `tiktokRedirectUri` doit être déclarée telle quelle dans le
   * portail TikTok (https obligatoire) ; par défaut `PUBLIC_URL/api/tiktok/oauth/callback`.
   */
  tiktokClientKey: string | null;
  tiktokClientSecret: string | null;
  tiktokRedirectUri: string | null;
  /**
   * Fine Print, l'outil des contrats de marque : le TL;DR du contrat d'une sponso sur la
   * fiche de la vidéo. Facultatives : sans elles, rien ne s'affiche.
   */
  finePrintUrl: string | null;
  finePrintApiKey: string | null;
  /**
   * Le QG AyLabs : la boîte mail confie toutes ses tâches d'IA à la Secrétaire, qui répond en
   * local sur le Mac. Adresse interne du homelab par défaut (`QG_URL`), clé `QG_AGENT_TOKEN`
   * (la même que `AGENT_TOKEN` du QG) ; sans clé, les boutons d'IA de la boîte mail s'éteignent.
   */
  qgUrl: string;
  qgAgentToken: string | null;
  /**
   * Money : rentrées d'argent lues dans le grand livre d'Indy. Adresse interne du homelab par
   * défaut (`MONEY_URL` la remplace), sans jeton : l'interface de Money est ouverte derrière le VPN.
   */
  moneyUrl: string;
  publishS3: {
    endpoint: string | null;
    bucket: string | null;
    accessKeyId: string | null;
    secretAccessKey: string | null;
    region: string;
  };
}

export const loadConfig = (): Config => ({
  port: int('PORT', 3001),
  databasePath: resolve(process.cwd(), optional('DATABASE_PATH') ?? './data/creator-studio.db'),
  youtubeApiKey: optional('YOUTUBE_API_KEY'),
  gcpClientId: optional('GCP_CLIENT_ID'),
  gcpClientSecret: optional('GCP_CLIENT_SECRET'),
  // Toutes les heures : YouTube consolide ses chiffres en continu, inutile d'aller plus vite.
  collectCron: optional('COLLECT_CRON') ?? '0 * * * *',
  collectAtStartup: bool('COLLECT_AT_STARTUP', false),
  // 2 ans de rattrapage au premier ajout d'une chaîne OAuth.
  backfillDays: int('BACKFILL_DAYS', 730),
  corsOrigins: (optional('CORS_ORIGINS') ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  secretsKey: optional('SECRETS_KEY'),
  integrationEnv: Object.fromEntries(INTEGRATION_ENV_VARS.map((key) => [key, optional(key)])),
  todoBaseUrl: optional('TODO_BASE_URL')?.replace(/\/+$/, '') ?? null,
  todoApiKey: optional('TODO_API_KEY'),
  timeZone: optional('APP_TIMEZONE') ?? 'Europe/Paris',
  publicUrl: optional('PUBLIC_URL')?.replace(/\/+$/, '') ?? null,
  mailPassword: optional('MAIL_PASSWORD'),
  anthropicApiKey: optional('ANTHROPIC_API_KEY'),
  openaiApiKey: optional('OPENAI_API_KEY'),
  openaiAssistantApiKey: optional('OPENAI_ASSISTANT_API_KEY'),
  openaiAdminKey: optional('OPENAI_ADMIN_KEY'),
  mailCron: optional('MAIL_CRON') ?? '*/5 * * * *',
  tiktokClientKey: optional('TIKTOK_CLIENT_KEY'),
  tiktokClientSecret: optional('TIKTOK_CLIENT_SECRET'),
  tiktokRedirectUri:
    optional('TIKTOK_REDIRECT_URI') ??
    (optional('PUBLIC_URL')
      ? `${optional('PUBLIC_URL')!.replace(/\/+$/, '')}/api/tiktok/oauth/callback`
      : null),
  finePrintUrl: optional('FINEPRINT_URL')?.replace(/\/+$/, '') ?? null,
  finePrintApiKey: optional('FINEPRINT_API_KEY'),
  qgUrl: (optional('QG_URL') ?? 'http://192.168.68.87:3280').replace(/\/+$/, ''),
  qgAgentToken: optional('QG_AGENT_TOKEN'),
  /** Money (compta, grand livre d'Indy), lu en lecture seule pour rapprocher les rentrées. */
  moneyUrl: (optional('MONEY_URL') ?? 'http://192.168.68.87:3310').replace(/\/+$/, ''),
  publishS3: {
    endpoint: optional('PUBLISH_S3_ENDPOINT'),
    bucket: optional('PUBLISH_S3_BUCKET'),
    accessKeyId: optional('PUBLISH_S3_ACCESS_KEY_ID'),
    secretAccessKey: optional('PUBLISH_S3_SECRET_ACCESS_KEY'),
    // R2 attend « auto » ; un autre fournisseur donne sa région.
    region: optional('PUBLISH_S3_REGION') ?? 'auto',
  },
});
