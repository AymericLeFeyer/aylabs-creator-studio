import { QgSecretaryClient } from './infrastructure/mail/api/QgSecretaryClient.ts';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Config } from './config.ts';
import type { AiClient } from './domain/ai/repositories/AiRepository.ts';
import { getDatabase } from './infrastructure/db/database.ts';
import { SqliteChannelRepository } from './infrastructure/channel/repositories/SqliteChannelRepository.ts';
import { SqliteMetricsRepository } from './infrastructure/metrics/repositories/SqliteMetricsRepository.ts';
import { SqliteCategoryRepository } from './infrastructure/category/repositories/SqliteCategoryRepository.ts';
import { SqliteRevenueEntryRepository } from './infrastructure/revenue/repositories/SqliteRevenueEntryRepository.ts';
import { SqliteExpenseRepository } from './infrastructure/expense/repositories/SqliteExpenseRepository.ts';
import { SqliteVideoRepository } from './infrastructure/video/repositories/SqliteVideoRepository.ts';
import { SqliteBrandRepository } from './infrastructure/brand/repositories/SqliteBrandRepository.ts';
import { SqliteBrandContactRepository } from './infrastructure/brand/repositories/SqliteBrandContactRepository.ts';
import { ManageBrandContacts } from './application/brand/usecases/ManageBrandContacts.ts';
import { SqliteProductionRepository } from './infrastructure/production/repositories/SqliteProductionRepository.ts';
import { SqliteProductionStepRepository } from './infrastructure/production/repositories/SqliteProductionStepRepository.ts';
import { SqliteProductionSlotRepository } from './infrastructure/production/repositories/SqliteProductionSlotRepository.ts';
import { SqliteTimeEntryRepository } from './infrastructure/production/repositories/SqliteTimeEntryRepository.ts';
import { SqliteTodoRepository } from './infrastructure/production/repositories/SqliteTodoRepository.ts';
import { SqliteProductionNoteRepository } from './infrastructure/production/repositories/SqliteProductionNoteRepository.ts';
import { SqliteRecurringExpenseRepository } from './infrastructure/expense/repositories/SqliteRecurringExpenseRepository.ts';
import { SqliteProductRepository } from './infrastructure/product/repositories/SqliteProductRepository.ts';
import { FinePrintClient } from './infrastructure/contract/api/FinePrintClient.ts';
import { MoneyClient } from './infrastructure/money/api/MoneyClient.ts';
import { GetMoneyReconciliation } from './application/money/usecases/GetMoneyReconciliation.ts';
import { SqliteSponsorshipRepository } from './infrastructure/sponsorship/repositories/SqliteSponsorshipRepository.ts';
import { SqliteLiveIdeaRepository } from './infrastructure/live/repositories/SqliteLiveIdeaRepository.ts';
import { SqliteIdeaRepository } from './infrastructure/idea/repositories/SqliteIdeaRepository.ts';
import { SqlitePublishRepository } from './infrastructure/publish/repositories/SqlitePublishRepository.ts';
import { ManagePublishing } from './application/publish/usecases/ManagePublishing.ts';
import { ManageShorts } from './application/postDraft/usecases/ManageShorts.ts';
import { S3PublishStaging } from './infrastructure/publish/api/S3PublishStaging.ts';
import { SqlitePostDraftRepository } from './infrastructure/postDraft/repositories/SqlitePostDraftRepository.ts';
import { SqliteDashboardWidgetRepository } from './infrastructure/dashboard/repositories/SqliteDashboardWidgetRepository.ts';
import { SqliteBrandingRepository } from './infrastructure/branding/repositories/SqliteBrandingRepository.ts';
import { SqliteSharedPreferenceRepository } from './infrastructure/sharedPreference/repositories/SqliteSharedPreferenceRepository.ts';
import { SqliteScriptPresetRepository } from './infrastructure/script/repositories/SqliteScriptPresetRepository.ts';
import { SqliteShotAngleRepository } from './infrastructure/script/repositories/SqliteShotAngleRepository.ts';
import { SqliteCommentRepository } from './infrastructure/comment/repositories/SqliteCommentRepository.ts';
import { SqliteCompanyRepository } from './infrastructure/legal/repositories/SqliteCompanyRepository.ts';
import { SqliteLegalObligationRepository } from './infrastructure/legal/repositories/SqliteLegalObligationRepository.ts';
import { SqliteLegalBookmarkRepository } from './infrastructure/legal/repositories/SqliteLegalBookmarkRepository.ts';
import { SqliteAffiliatePlatformRepository } from './infrastructure/affiliate/repositories/SqliteAffiliatePlatformRepository.ts';
import { SqliteInstagramAccountRepository } from './infrastructure/instagram/repositories/SqliteInstagramAccountRepository.ts';
import { SqliteInstagramDataRepository } from './infrastructure/instagram/repositories/SqliteInstagramDataRepository.ts';
import { SqliteAutoDmRepository } from './infrastructure/postDraft/repositories/SqliteAutoDmRepository.ts';
import { ManageAutoDm } from './application/postDraft/usecases/ManageAutoDm.ts';
import { CollectInstagram } from './application/instagram/usecases/CollectInstagram.ts';
import { GetInstagramOverview } from './application/instagram/usecases/GetInstagramOverview.ts';
import { SqliteWorkHoursRepository } from './infrastructure/planning/repositories/SqliteWorkHoursRepository.ts';
import { SqlitePlanningSettingsRepository } from './infrastructure/planning/repositories/SqlitePlanningSettingsRepository.ts';
import { SqlitePlanningItemRepository } from './infrastructure/planning/repositories/SqlitePlanningItemRepository.ts';
import { HomeAssistantClient } from './infrastructure/planning/api/HomeAssistantClient.ts';
import { ManagePlanning } from './application/planning/usecases/ManagePlanning.ts';
import { seedDefaultCategories } from './application/category/usecases/SeedDefaultCategories.ts';
import { seedDefaultSteps } from './application/production/usecases/SeedDefaultSteps.ts';
import { AutoCheckTodos } from './application/production/usecases/AutoCheckTodos.ts';
import { postDraftSignals } from './domain/production/services/autoTodos.ts';
import { seedDefaultStepTodos } from './application/production/usecases/SeedDefaultStepTodos.ts';
import { seedLegalObligations } from './application/legal/usecases/SeedLegalObligations.ts';
import { seedScriptReferentials } from './application/script/usecases/SeedScriptReferentials.ts';
import { ManageProducts } from './application/product/usecases/ManageProducts.ts';
import { ManageSponsorships } from './application/sponsorship/usecases/ManageSponsorships.ts';
import { ManageProductions } from './application/production/usecases/ManageProductions.ts';
import { GetProductionOverview } from './application/production/usecases/GetProductionOverview.ts';
import { ManageTodos } from './application/production/usecases/ManageTodos.ts';
import { TrackTime } from './application/production/usecases/TrackTime.ts';
import { SyncRecurringExpenses } from './application/expense/usecases/SyncRecurringExpenses.ts';
import { GetLegalOverview } from './application/legal/usecases/GetLegalOverview.ts';
import { CollectMetrics } from './application/metrics/usecases/CollectMetrics.ts';
import { CollectComments } from './application/comment/usecases/CollectComments.ts';
import { GetPreviousPublication } from './application/production/usecases/GetPreviousPublication.ts';
import { RefreshLiveVideoStats } from './application/video/usecases/RefreshLiveVideoStats.ts';
import { ProposeAylabsCards } from './application/aylabs/usecases/ProposeAylabsCards.ts';
import { AnnounceOnDiscord } from './application/production/usecases/AnnounceOnDiscord.ts';
import { GetAnalytics } from './application/analytics/usecases/GetAnalytics.ts';
import { YouTubeDataClient } from './infrastructure/youtube/api/YouTubeDataClient.ts';
import { SqliteIntegrationRepository } from './infrastructure/integration/repositories/SqliteIntegrationRepository.ts';
import { SqliteExportKeyRepository } from './infrastructure/integration/repositories/SqliteExportKeyRepository.ts';
import { SqliteLocalSourceRepository } from './infrastructure/integration/repositories/SqliteLocalSourceRepository.ts';
import { SqliteDomadooSnapshotRepository } from './infrastructure/integration/repositories/SqliteDomadooSnapshotRepository.ts';
import { SqliteDiscordSnapshotRepository } from './infrastructure/integration/repositories/SqliteDiscordSnapshotRepository.ts';
import type { DiscordSnapshotRepository } from './domain/integration/repositories/DiscordSnapshotRepository.ts';
import { SecretBox } from './infrastructure/integration/secrets/SecretBox.ts';
import { AmazonScraper } from './infrastructure/integration/api/AmazonScraper.ts';
import { DomadooScraper } from './infrastructure/integration/api/DomadooScraper.ts';
import { DiscordClient } from './infrastructure/integration/api/DiscordClient.ts';
import { TikTokProfileClient } from './infrastructure/integration/api/TikTokProfileClient.ts';
import { SqliteExternalAppRepository } from './infrastructure/externalApp/repositories/SqliteExternalAppRepository.ts';
import { SqliteTikTokRepository } from './infrastructure/tiktok/repositories/SqliteTikTokRepository.ts';
import { CollectTikTok } from './application/tiktok/usecases/CollectTikTok.ts';
import { GetTikTokOverview } from './application/tiktok/usecases/GetTikTokOverview.ts';
import { ManageTikTokConnection } from './application/tiktok/usecases/ManageTikTokConnection.ts';
import { SqliteTikTokConnectionRepository } from './infrastructure/tiktok/repositories/SqliteTikTokConnectionRepository.ts';
import { GetAchievements } from './application/achievement/usecases/GetAchievements.ts';
import { ManageGoals } from './application/goal/usecases/ManageGoals.ts';
import { SqliteGoalRepository } from './infrastructure/goal/repositories/SqliteGoalRepository.ts';
import { SqliteGoalSourceRepository } from './infrastructure/goal/repositories/SqliteGoalSourceRepository.ts';
import { SqliteAchievementSourceRepository } from './infrastructure/achievement/repositories/SqliteAchievementSourceRepository.ts';
import { ManageExternalApps } from './application/externalApp/usecases/ManageExternalApps.ts';
import { ManageIntegrations } from './application/integration/usecases/ManageIntegrations.ts';
import { CollectIntegrations } from './application/integration/usecases/CollectIntegrations.ts';
import { GetDomadooOverview } from './application/integration/usecases/GetDomadooOverview.ts';
import { GetAmazonOverview } from './application/integration/usecases/GetAmazonOverview.ts';
import { SqliteAmazonSnapshotRepository } from './infrastructure/integration/repositories/SqliteAmazonSnapshotRepository.ts';
import { GetExport } from './application/integration/usecases/GetExport.ts';
import { ManageTodoTasks } from './application/todoApp/usecases/ManageTodoTasks.ts';
import { SqliteTodoPlacementRepository } from './infrastructure/todoApp/repositories/SqliteTodoPlacementRepository.ts';
import { SqliteTodoConnectionRepository } from './infrastructure/todoApp/repositories/SqliteTodoConnectionRepository.ts';
import { TodoAppClient } from './infrastructure/todoApp/api/TodoAppClient.ts';
import { SqliteTodoLinkRepository } from './infrastructure/todoApp/repositories/SqliteTodoLinkRepository.ts';
import { SyncStudioTodos } from './application/todoApp/usecases/SyncStudioTodos.ts';
import { ManageMail } from './application/mail/usecases/ManageMail.ts';
import { MailAssistant } from './application/mail/usecases/MailAssistant.ts';
import { MailVideoNotes } from './application/mail/usecases/MailVideoNotes.ts';
import { ManageMailDrafts } from './application/mail/usecases/ManageMailDrafts.ts';
import { SqliteMailDraftRepository } from './infrastructure/mail/repositories/SqliteMailDraftRepository.ts';
import { SqliteMailSettingsRepository } from './infrastructure/mail/repositories/SqliteMailSettingsRepository.ts';
import { SqliteMailStore } from './infrastructure/mail/repositories/SqliteMailStore.ts';
import { ImapMailServerFactory } from './infrastructure/mail/api/ImapMailServer.ts';
import { SmtpMailSender } from './infrastructure/mail/api/SmtpMailSender.ts';
import { ManageAi } from './application/ai/usecases/ManageAi.ts';
import { SqliteAiSettingsRepository } from './infrastructure/ai/repositories/SqliteAiSettingsRepository.ts';
import { ClaudeAiClient } from './infrastructure/ai/api/ClaudeAiClient.ts';
import { OpenAiCostClient } from './infrastructure/ai/api/OpenAiCostClient.ts';
import { OpenAiTextClient } from './infrastructure/ai/api/OpenAiTextClient.ts';
import { ProductionAssistant } from './application/production/usecases/ProductionAssistant.ts';
import { ManageThumbnails } from './application/thumbnail/usecases/ManageThumbnails.ts';
import { ManageStorage } from './application/storage/usecases/ManageStorage.ts';
import { RelayHub } from './application/relay/RelayHub.ts';
import { SqliteStorageRepository } from './infrastructure/storage/repositories/SqliteStorageRepository.ts';
import { SqliteThumbnailRepository } from './infrastructure/thumbnail/repositories/SqliteThumbnailRepository.ts';
import { OpenAiImageClient } from './infrastructure/thumbnail/api/OpenAiImageClient.ts';

export interface Container {
  db: DatabaseSync;
  config: Config;
  channels: SqliteChannelRepository;
  metrics: SqliteMetricsRepository;
  categories: SqliteCategoryRepository;
  revenues: SqliteRevenueEntryRepository;
  expenses: SqliteExpenseRepository;
  videos: SqliteVideoRepository;
  brands: SqliteBrandRepository;
  brandContacts: SqliteBrandContactRepository;
  manageBrandContacts: ManageBrandContacts;
  productions: SqliteProductionRepository;
  productionSteps: SqliteProductionStepRepository;
  productionSlots: SqliteProductionSlotRepository;
  /** Sessions de travail chronométrées ou saisies à la main. */
  timeEntries: SqliteTimeEntryRepository;
  /** Référentiel des tâches d'étape, tâches ponctuelles et coches, dans un seul dépôt. */
  todos: SqliteTodoRepository;
  /** Les notes d'une vidéo, en petits fichiers. Aucun effet de bord. */
  productionNotes: SqliteProductionNoteRepository;
  /** Règles de dépense récurrente. Les occurrences, elles, sont des `expenses`. */
  recurringExpenses: SqliteRecurringExpenseRepository;
  products: SqliteProductRepository;
  sponsorships: SqliteSponsorshipRepository;
  /** Les contrats liés à une sponso, relus dans Fine Print. Facultatif, ne lève jamais. */
  contractBriefs: FinePrintClient;
  ideas: SqliteIdeaRepository;
  /** Les lives à faire, datés ou non — relus par le planning. */
  liveIdeas: SqliteLiveIdeaRepository;
  postDrafts: SqlitePostDraftRepository;
  dashboardWidgets: SqliteDashboardWidgetRepository;
  sharedPreferences: SqliteSharedPreferenceRepository;
  branding: SqliteBrandingRepository;
  /** Les gabarits insérables dans un script. Aucun effet de bord : ils sont copiés, pas liés. */
  scriptPresets: SqliteScriptPresetRepository;
  /** Le référentiel des angles de vue, et les angles ponctuels d'une vidéo. */
  shotAngles: SqliteShotAngleRepository;
  /**
   * Les commentaires archivés et leur statut. La collecte ne réécrit jamais ce dernier :
   * c'est ce qui fait qu'un commentaire écarté le reste.
   */
  comments: SqliteCommentRepository;
  company: SqliteCompanyRepository;
  legalObligations: SqliteLegalObligationRepository;
  /** Liens utiles de l'écran Légal (Urssaf, impôts, banque…). */
  legalBookmarks: SqliteLegalBookmarkRepository;
  /** Plateformes d'affiliation, avec leurs marques et ce qu'elles rapportent. */
  affiliatePlatforms: SqliteAffiliatePlatformRepository;
  /** Applications externes ouvertes en iframe depuis le menu (l'app Todo, entre autres). */
  manageExternalApps: ManageExternalApps;
  /** Comptes Instagram suivis. Le jeton ne sort jamais de ce dépôt. */
  instagramAccounts: SqliteInstagramAccountRepository;
  /** Stories, publications et relevés archivés d'Instagram. */
  instagramData: SqliteInstagramDataRepository;
  /** Comptes TikTok suivis par leur profil public, et ce qu'on en a archivé. */
  tiktokAccounts: SqliteTikTokRepository;
  /** Plages travaillables de la semaine type. */
  workHours: SqliteWorkHoursRepository;
  /** Réglages du planning et connexion à l'agenda. Le jeton n'en sort jamais. */
  planningSettings: SqlitePlanningSettingsRepository;
  /** La pile de ce qui est en cours et attend des créneaux. */
  planningItems: SqlitePlanningItemRepository;
  collectMetrics: CollectMetrics;
  /**
   * La collecte des commentaires. Elle tourne avec celle des métriques, et **après**
   * elle : les vidéos doivent être connues pour que le rattachement se pose.
   */
  collectComments: CollectComments;
  getPreviousPublication: GetPreviousPublication;
  refreshLiveVideoStats: RefreshLiveVideoStats;
  announceOnDiscord: AnnounceOnDiscord;
  proposeAylabsCards: ProposeAylabsCards;
  getAnalytics: GetAnalytics;
  /**
   * Écritures du module de production. Les routes passent par elles et jamais par les
   * dépôts : c'est ici que le revenu généré par un produit ou une sponso est tenu à jour.
   */
  manageProducts: ManageProducts;
  manageSponsorships: ManageSponsorships;
  manageProductions: ManageProductions;
  getProductionOverview: GetProductionOverview;
  /**
   * Cocher une tâche a un effet sur son étape : la règle vit dans ce use case, et les
   * routes ne touchent jamais les coches directement.
   */
  manageTodos: ManageTodos;
  autoCheckTodos: AutoCheckTodos;
  /** Démarrage, arrêt et correction des sessions de travail. */
  trackTime: TrackTime;
  /** Projette les échéances des dépenses récurrentes. Idempotent. */
  syncRecurringExpenses: SyncRecurringExpenses;
  /** Tableau des obligations mensuelles + alertes reprises par le dashboard. */
  getLegalOverview: GetLegalOverview;
  /**
   * Le planning : placement des créneaux, approbation, publication dans l'agenda.
   * Seul point d'écriture du module — les routes ne touchent jamais la pile ni les
   * créneaux planifiés.
   */
  managePlanning: ManagePlanning;
  /**
   * La collecte Instagram. Les stories passent en premier : ce sont les seules données
   * qu'aucun rattrapage ne pourra jamais retrouver.
   */
  collectInstagram: CollectInstagram;
  getInstagramOverview: GetInstagramOverview;
  /** Écrit le relevé public TikTok dans les tables du module — appelé par `collectIntegrations`. */
  collectTikTok: CollectTikTok;
  getTikTokOverview: GetTikTokOverview;
  /** Connexions OAuth TikTok, pour publier depuis Production → Publish. */
  manageTikTokConnection: ManageTikTokConnection;
  getAchievements: GetAchievements;
  /** Les objectifs de l'écran Succès : CRUD, progression et prévision. */
  manageGoals: ManageGoals;
  /** `null` tant qu'aucune clé API YouTube n'est configurée. */
  youtubeData: YouTubeDataClient | null;
  /**
   * Paramètres → API : sources de l'export, identifiants et clés d'accès. Seul point où
   * un secret est chiffré ou déchiffré.
   */
  manageIntegrations: ManageIntegrations;
  /** Le relais du Mac (Claude Code + Whisper), connecté au studio. En mémoire. */
  relayHub: RelayHub;
  /** Amazon, Domadoo, Discord, et le profil public TikTok. YouTube et Instagram n'ont rien à collecter ici. */
  collectIntegrations: CollectIntegrations;
  /** L'écran Affiliations → Domadoo : séries et totaux reconstruits depuis l'historique. */
  getDomadooOverview: GetDomadooOverview;
  /** Les rentrées d'argent lues dans Money (Indy), rapprochées des revenus. Facultatif. */
  getMoneyReconciliation: GetMoneyReconciliation;
  /** L'écran Affiliations → Amazon : séries, mois et totaux reconstruits depuis l'historique. */
  getAmazonOverview: GetAmazonOverview;
  /** L'historique Discord : un point par collecte, sans transformation. */
  discordSnapshots: DiscordSnapshotRepository;
  /** Ce que lit Home Assistant sur `/api/export`. Ne collecte jamais rien. */
  getExport: GetExport;
  /**
   * Les tâches de l'app Todo dans le planning : lecture, coches, heures posées. Seul
   * point où la clé API de Todo est chiffrée ou déchiffrée.
   */
  manageTodoTasks: ManageTodoTasks;
  /**
   * Ce que le studio pose seul dans Todo : « surveiller la sortie » le jour d'une vidéo,
   * et les cases du tableau légal (synchronisées dans les deux sens).
   */
  syncStudioTodos: SyncStudioTodos;
  /**
   * La boîte mail : réglages (secrets chiffrés ici seulement), relevé IMAP, fils, et le
   * **seul chemin d'envoi** du studio.
   */
  manageMail: ManageMail;
  /** Résumés, traductions, brouillons, dates et note de vidéo. N'envoie jamais rien. */
  mailAssistant: MailAssistant;
  /** Les réponses préparées par le MCP. Le modèle prépare, seul un humain envoie. */
  manageMailDrafts: ManageMailDrafts;
  /** L'assistant IA (Paramètres → API) : seul endroit où sa clé est déchiffrée. */
  manageAi: ManageAi;
  /** L'IA d'une fiche : script, titres, tags, description. Propose, n'écrit rien. */
  productionAssistant: ProductionAssistant;
  /** La note « Échanges » d'un fil dans sa vidéo, pièces jointes comprises. */
  mailVideoNotes: MailVideoNotes;
  /** Les miniatures et leur banque d'images : seul endroit où la clé d'OpenAI est déchiffrée. */
  manageThumbnails: ManageThumbnails;
  /** La mise en ligne directe sur YouTube, Instagram et TikTok. */
  managePublishing: ManagePublishing;
  /** Production → Shorts : vidéo, heure et mise en ligne des publications. */
  manageShorts: ManageShorts;
  manageAutoDm: ManageAutoDm;
  /** Paramètres → Stockage : tailles et purges. */
  manageStorage: ManageStorage;
}

/** Assemble les implémentations concrètes derrière les interfaces du domaine. */
export const buildContainer = (config: Config): Container => {
  const db = getDatabase(config.databasePath);
  seedDefaultCategories(db);
  seedDefaultSteps(db);
  seedDefaultStepTodos(db);
  seedLegalObligations(db);
  seedScriptReferentials(db);

  const channels = new SqliteChannelRepository(db);
  const metrics = new SqliteMetricsRepository(db);
  const categories = new SqliteCategoryRepository(db);
  const revenues = new SqliteRevenueEntryRepository(db);
  const expenses = new SqliteExpenseRepository(db);
  const videos = new SqliteVideoRepository(db);
  const brands = new SqliteBrandRepository(db);
  const productions = new SqliteProductionRepository(db);
  const productionSteps = new SqliteProductionStepRepository(db);
  const productionSlots = new SqliteProductionSlotRepository(db);
  const timeEntries = new SqliteTimeEntryRepository(db);
  const todos = new SqliteTodoRepository(db);
  const productionNotes = new SqliteProductionNoteRepository(db);
  const recurringExpenses = new SqliteRecurringExpenseRepository(db);
  const products = new SqliteProductRepository(db);
  const sponsorships = new SqliteSponsorshipRepository(db);
  const ideas = new SqliteIdeaRepository(db);
  const liveIdeas = new SqliteLiveIdeaRepository(db);
  const postDrafts = new SqlitePostDraftRepository(db);
  const dashboardWidgets = new SqliteDashboardWidgetRepository(db);
  const sharedPreferences = new SqliteSharedPreferenceRepository(db);
  const branding = new SqliteBrandingRepository(db);
  const scriptPresets = new SqliteScriptPresetRepository(db);
  const shotAngles = new SqliteShotAngleRepository(db);
  const comments = new SqliteCommentRepository(db);
  const company = new SqliteCompanyRepository(db);
  const legalObligations = new SqliteLegalObligationRepository(db);
  const legalBookmarks = new SqliteLegalBookmarkRepository(db);
  const affiliatePlatforms = new SqliteAffiliatePlatformRepository(db);
  const instagramAccounts = new SqliteInstagramAccountRepository(db);
  const instagramData = new SqliteInstagramDataRepository(db);
  const tiktokAccounts = new SqliteTikTokRepository(db);
  const workHours = new SqliteWorkHoursRepository(db);
  const planningSettings = new SqlitePlanningSettingsRepository(db);
  const planningItems = new SqlitePlanningItemRepository(db);

  // Partagé : le planning enregistre une session de travail à chaque approbation, et
  // ce doit être exactement le même chemin que le chronomètre de la fiche.
  const trackTime = new TrackTime(timeEntries);
  // Construit en amont : `ManagePlanning` s'en sert pour fermer une ligne de pile, et la
  // règle « une étape est cochée quand toutes ses tâches le sont » ne doit exister qu'ici.
  const manageTodos = new ManageTodos(todos, productions, planningItems);
  const autoCheckTodos = new AutoCheckTodos(todos, manageTodos);

  const manageProducts = new ManageProducts(products, productions, brands, revenues);
  const manageSponsorships = new ManageSponsorships(sponsorships, productions, brands, revenues);

  // Les échéances à venir sont projetées au démarrage : l'écran des dépenses doit
  // montrer ce qui arrive même si aucune écriture n'a eu lieu depuis des semaines.
  const syncRecurringExpenses = new SyncRecurringExpenses(recurringExpenses, expenses);
  syncRecurringExpenses.execute();

  // Un seul coffre pour tous les secrets saisis à l'écran : même clé, même format.
  const secrets = new SecretBox(config.secretsKey);
  const manageTikTokConnection = new ManageTikTokConnection(
    new SqliteTikTokConnectionRepository(db),
    secrets,
    {
      clientKey: config.tiktokClientKey,
      clientSecret: config.tiktokClientSecret,
      redirectUri: config.tiktokRedirectUri,
    },
  );

  const integrations = new SqliteIntegrationRepository(db);
  const domadooSnapshots = new SqliteDomadooSnapshotRepository(db);
  const discordSnapshots = new SqliteDiscordSnapshotRepository(db);
  const discordClient = new DiscordClient();
  const amazonSnapshots = new SqliteAmazonSnapshotRepository(db);
  const manageIntegrations = new ManageIntegrations(
    integrations,
    new SqliteExportKeyRepository(db),
    new SqliteLocalSourceRepository(db),
    secrets,
    config.integrationEnv,
  );

  const collectInstagram = new CollectInstagram(instagramAccounts, instagramData);
  // Partagé : la collecte des sources de l'export y écrit le relevé du profil public.
  const collectTikTok = new CollectTikTok(tiktokAccounts, tiktokAccounts);

  const manageTodoTasks = new ManageTodoTasks(
    new SqliteTodoPlacementRepository(db),
    new SqliteTodoConnectionRepository(db),
    secrets,
    { baseUrl: config.todoBaseUrl, apiKey: config.todoApiKey },
    (baseUrl, apiKey) => new TodoAppClient(baseUrl, apiKey),
  );
  const getLegalOverview = new GetLegalOverview(company, legalObligations);
  const syncStudioTodos = new SyncStudioTodos({
    todoTasks: manageTodoTasks,
    links: new SqliteTodoLinkRepository(db),
    productions,
    videos,
    legalOverview: getLegalOverview,
    legalObligations,
    timeZone: config.timeZone,
  });

  // Une seule clé OpenAI pour le texte et les images : chacun emprunte celle de l'autre à
  // défaut de la sienne. `ownKey()` ne se replie jamais, donc rien ne boucle.
  const manageAi = new ManageAi(
    new SqliteAiSettingsRepository(db),
    secrets,
    {
      anthropic: config.anthropicApiKey,
      openai: config.openaiAssistantApiKey,
    },
    {
      sharedOpenAiKey: (): string | null => manageThumbnails.ownKey(),
      adminKeyEnv: config.openaiAdminKey,
      costs: new OpenAiCostClient(),
    },
  );
  const aiClients = {
    anthropic: new ClaudeAiClient(manageAi.observer('anthropic')),
    openai: new OpenAiTextClient(manageAi.observer('openai')),
  };
  const aiClient: AiClient = {
    complete: (credentials, request) =>
      aiClients[credentials.provider].complete(credentials, request),
  };
  // la boîte mail est tenue par la Secrétaire du QG (IA locale du Mac), jamais par un fournisseur du cloud
  const mailSecretary = new QgSecretaryClient(config.qgUrl, config.qgAgentToken);
  const mailStore = new SqliteMailStore(db);
  const manageMail = new ManageMail(
    new SqliteMailSettingsRepository(db),
    mailStore,
    secrets,
    { password: config.mailPassword },
    new ImapMailServerFactory(),
    new SmtpMailSender(),
    mailSecretary,
  );
  const mailVideoNotes = new MailVideoNotes(manageMail, mailStore, productionNotes);
  const brandContacts = new SqliteBrandContactRepository(db);
  const manageBrandContacts = new ManageBrandContacts(brandContacts, manageMail);
  manageMail.onThreadsChanged(async (threadIds) => {
    manageBrandContacts.recordThreads(threadIds);
    await mailVideoNotes.refreshMany(threadIds);
  });
  const mailAssistant = new MailAssistant({
    mail: manageMail,
    store: mailStore,
    secretary: mailSecretary,
    notes: productionNotes,
    productions,
    todoTasks: manageTodoTasks,
    todoLinks: new SqliteTodoLinkRepository(db),
    videoNotes: mailVideoNotes,
  });

  const manageThumbnails = new ManageThumbnails(
    new SqliteThumbnailRepository(db),
    productions,
    productionSteps,
    manageTodos,
    new OpenAiImageClient(),
    secrets,
    config.openaiApiKey,
    (): string | null => manageAi.ownOpenAiKey(),
    (): boolean => manageAi.openAiEnabled(),
  );

  const uploadsDir =
    config.databasePath === ':memory:'
      ? join(process.cwd(), 'data', 'publish-uploads')
      : join(dirname(config.databasePath), 'publish-uploads');

  const managePublishing = new ManagePublishing(
    new SqlitePublishRepository(db),
    channels,
    instagramAccounts,
    manageTikTokConnection,
    new S3PublishStaging(config.publishS3),
    {
      storageDir: uploadsDir,
      gcpClientId: config.gcpClientId,
      gcpClientSecret: config.gcpClientSecret,
    },
  );

  return {
    db,
    config,
    relayHub: new RelayHub(),
    manageMail,
    manageAi,
    brandContacts,
    manageBrandContacts,
    mailVideoNotes,
    manageTikTokConnection,
    managePublishing,
    manageShorts: new ManageShorts(
      postDrafts,
      productions,
      managePublishing,
      (id) => manageThumbnails.image(id),
      (draft, platform) => {
        if (!draft.productionId) return;
        autoCheckTodos.apply(
          draft.productionId,
          postDraftSignals(draft.title, platform, draft.options.instagram.trial !== null),
        );
      },
    ),
    manageAutoDm: new ManageAutoDm(postDrafts, new SqliteAutoDmRepository(db), instagramAccounts),
    manageStorage: new ManageStorage(
      new SqliteStorageRepository(db, config.databasePath, uploadsDir),
    ),
    manageThumbnails,
    productionAssistant: new ProductionAssistant({
      productions,
      ai: aiClient,
      settings: manageAi,
    }),
    mailAssistant,
    manageMailDrafts: new ManageMailDrafts(
      new SqliteMailDraftRepository(db),
      manageMail,
      mailAssistant,
    ),
    channels,
    metrics,
    categories,
    revenues,
    expenses,
    videos,
    brands,
    productions,
    productionSteps,
    productionSlots,
    timeEntries,
    todos,
    productionNotes,
    recurringExpenses,
    products,
    sponsorships,
    contractBriefs: new FinePrintClient(config.finePrintUrl, config.finePrintApiKey),
    ideas,
    liveIdeas,
    postDrafts,
    dashboardWidgets,
    sharedPreferences,
    branding,
    scriptPresets,
    shotAngles,
    comments,
    company,
    legalObligations,
    legalBookmarks,
    affiliatePlatforms,
    instagramAccounts,
    instagramData,
    tiktokAccounts,
    workHours,
    planningSettings,
    planningItems,
    manageProducts,
    manageSponsorships,
    manageProductions: new ManageProductions(
      productions,
      products,
      sponsorships,
      manageProducts,
      manageSponsorships,
      autoCheckTodos,
    ),
    getProductionOverview: new GetProductionOverview(
      productions,
      productionSlots,
      products,
      sponsorships,
      productionSteps,
      timeEntries,
    ),
    manageTodos,
    autoCheckTodos,
    trackTime,
    managePlanning: new ManagePlanning(
      planningItems,
      workHours,
      planningSettings,
      productionSlots,
      productions,
      productionSteps,
      todos,
      manageTodos,
      trackTime,
      (baseUrl, token) => new HomeAssistantClient(baseUrl, token),
      manageTodoTasks,
      liveIdeas,
    ),
    syncRecurringExpenses,
    getLegalOverview,
    collectMetrics: new CollectMetrics(channels, metrics, videos, {
      youtubeApiKey: config.youtubeApiKey,
      gcpClientId: config.gcpClientId,
      gcpClientSecret: config.gcpClientSecret,
      backfillDays: config.backfillDays,
    }),
    collectComments: new CollectComments(channels, comments, {
      youtubeApiKey: config.youtubeApiKey,
      gcpClientId: config.gcpClientId,
      gcpClientSecret: config.gcpClientSecret,
    }),
    collectInstagram,
    getInstagramOverview: new GetInstagramOverview(instagramAccounts, instagramData),
    collectTikTok,
    getTikTokOverview: new GetTikTokOverview(tiktokAccounts, tiktokAccounts),
    getAchievements: new GetAchievements(new SqliteAchievementSourceRepository(db)),
    manageGoals: new ManageGoals(new SqliteGoalRepository(db), new SqliteGoalSourceRepository(db)),
    getPreviousPublication: new GetPreviousPublication(productions, videos, channels, {
      youtubeApiKey: config.youtubeApiKey,
      gcpClientId: config.gcpClientId,
      gcpClientSecret: config.gcpClientSecret,
    }),
    refreshLiveVideoStats: new RefreshLiveVideoStats(videos, channels, {
      youtubeApiKey: config.youtubeApiKey,
      gcpClientId: config.gcpClientId,
      gcpClientSecret: config.gcpClientSecret,
    }),
    announceOnDiscord: new AnnounceOnDiscord(productions, manageIntegrations, discordClient),
    proposeAylabsCards: new ProposeAylabsCards(productions, videos, products, config.youtubeApiKey),
    getAnalytics: new GetAnalytics(channels, metrics, revenues, categories, expenses, videos),
    youtubeData: config.youtubeApiKey ? new YouTubeDataClient(config.youtubeApiKey) : null,
    manageIntegrations,
    collectIntegrations: new CollectIntegrations(
      integrations,
      manageIntegrations,
      {
        amazon: new AmazonScraper(),
        domadoo: new DomadooScraper(),
        discord: discordClient,
        tiktok: new TikTokProfileClient(),
      },
      collectTikTok,
      domadooSnapshots,
      discordSnapshots,
      amazonSnapshots,
    ),
    discordSnapshots,
    getDomadooOverview: new GetDomadooOverview(domadooSnapshots),
    getMoneyReconciliation: new GetMoneyReconciliation(new MoneyClient(config.moneyUrl), revenues),
    getAmazonOverview: new GetAmazonOverview(amazonSnapshots),
    getExport: new GetExport(integrations, manageIntegrations),
    manageTodoTasks,
    syncStudioTodos,
    // L'adresse de l'app Todo retombe sur celle de sa connexion : relue à chaque appel,
    // pour qu'un changement de connexion se voie dans le menu sans redémarrer.
    manageExternalApps: new ManageExternalApps(
      new SqliteExternalAppRepository(db),
      () => manageTodoTasks.view().baseUrl,
    ),
  };
};
