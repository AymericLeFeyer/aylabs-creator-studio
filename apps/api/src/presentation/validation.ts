import { z } from 'zod';
import { AI_PROVIDERS, AI_TASK_IDS } from '../domain/ai/entities/Ai.ts';
import { addDays, today } from '../shared/dates.ts';
import { AUTO_TODO_SIGNALS } from '../domain/production/services/autoTodos.ts';
import {
  EXTERNAL_APP_ICONS,
  EXTERNAL_APP_SECTIONS,
} from '../domain/externalApp/entities/ExternalApp.ts';
import { POST_DRAFT_STEPS, VIDEO_POST_KINDS } from '../domain/postDraft/entities/PostDraft.ts';
import { GOAL_METRICS, type GoalMetricId } from '../domain/goal/entities/Goal.ts';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ');

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Couleur attendue au format #rrggbb')
  .optional();

/** Un montant en euros côté client, converti en centimes entiers côté serveur. */
const amount = z
  .number()
  .finite()
  .transform((value) => Math.round(value * 100));

export const createChannelSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(120),
  mode: z.enum(['public', 'oauth', 'manual']),
  externalId: z.string().trim().min(1).nullable().optional(),
  handle: z.string().trim().nullable().optional(),
  color: hexColor,
  refreshToken: z.string().trim().nullable().optional(),
  /** Compte dans `/api/export` (Paramètres → API). Absent à la création = incluse. */
  exportEnabled: z.boolean().optional(),
});

export const updateChannelSchema = createChannelSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const resolveChannelSchema = z.object({
  query: z.string().trim().min(1, 'Indique un @handle, une URL ou un identifiant de chaîne'),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(60),
  nature: z.enum(['cash', 'in_kind']),
  /** Côté du grand livre où la catégorie a le droit d'exister. */
  scope: z.enum(['revenue', 'expense', 'both']).default('revenue'),
  color: hexColor,
  sortOrder: z.number().int().optional(),
});

export const updateCategorySchema = createCategorySchema.partial().extend({
  isArchived: z.boolean().optional(),
});

/** Filtres de `GET /api/categories` (query string : tout arrive en texte). */
export const categoryQuerySchema = z.object({
  includeArchived: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  scope: z.enum(['revenue', 'expense', 'both']).optional(),
});

export const createRevenueSchema = z.object({
  channelId: z.string().nullable().optional(),
  categoryId: z.string().min(1, 'La catégorie est obligatoire'),
  /** Rattachement facultatif à une sortie de vidéo. */
  videoId: z.string().nullable().optional(),
  /** Plateforme d'affiliation qui a rapporté ce revenu. Facultatif. */
  platformId: z.string().nullable().optional(),
  date: isoDate,
  amount,
  label: z.string().trim().min(1, 'Le libellé est obligatoire').max(200),
  notes: z.string().trim().nullable().optional(),
});

export const updateRevenueSchema = createRevenueSchema.partial();

export const createExpenseSchema = z.object({
  channelId: z.string().nullable().optional(),
  categoryId: z.string().min(1, 'La catégorie est obligatoire'),
  videoId: z.string().nullable().optional(),
  date: isoDate,
  amount,
  label: z.string().trim().min(1, 'Le libellé est obligatoire').max(200),
  notes: z.string().trim().nullable().optional(),
});

export const updateExpenseSchema = createExpenseSchema.partial();

export const manualMetricSchema = z.object({
  date: isoDate,
  views: z.number().int().min(0).default(0),
  watchMinutes: z.number().min(0).default(0),
  subscribersGained: z.number().int().min(0).default(0),
  subscribersLost: z.number().int().min(0).default(0),
  likes: z.number().int().min(0).default(0),
  comments: z.number().int().min(0).default(0),
  shares: z.number().int().min(0).default(0),
  estimatedRevenue: z.number().min(0).default(0),
});

export const manualSnapshotSchema = z.object({
  date: isoDate,
  subscribers: z.number().int().min(0),
  totalViews: z.number().int().min(0).default(0),
  totalVideos: z.number().int().min(0).default(0),
});

/**
 * Paramètres de requête du dashboard.
 * `channelIds` accepte une liste séparée par des virgules ; vide = vue cumulée.
 */
export const analyticsQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  granularity: z.enum(['day', 'week', 'month']).default('day'),
  channelIds: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  includeUnassigned: z
    .string()
    .optional()
    .transform((value) => value !== 'false'),
});

/** Applique la période par défaut (30 derniers jours) et garantit `from <= to`. */
export const resolveRange = (from?: string, to?: string): { from: string; to: string } => {
  const end = to ?? today();
  const start = from ?? addDays(end, -29);
  return start <= end ? { from: start, to: end } : { from: end, to: start };
};

/**
 * Filtres de `GET /api/videos`. La période est facultative : le sélecteur des
 * formulaires doit pouvoir proposer des vidéos plus anciennes que la période affichée.
 */
export const videoQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  channelIds: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  // `true` : seulement les directs.
  live: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  // `false` : sans les vidéos masquées (« Dernières sorties ») ; `true` : elles seules.
  hidden: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

/** `PATCH /api/videos/:id` : masquer ou réafficher dans « Dernières sorties ». */
export const setVideoHiddenSchema = z
  .object({ hidden: z.boolean().optional(), notLive: z.literal(true).optional() })
  .refine((v) => v.hidden !== undefined || v.notLive, 'Rien à modifier');

export const liveVideosSchema = z.object({
  channelIds: z.array(z.string()).default([]),
  limit: z.number().int().min(1).max(50).default(10),
});

/** Filtre optionnel sur une période, pour les listes de revenus et de dépenses. */
export const rangeQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  channelIds: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
});

// ---------------------------------------------------------------------------
// Module de production
// ---------------------------------------------------------------------------

/** Liste séparée par des virgules dans la query string ; vide = pas de filtre. */
const csvList = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

/** Un montant facultatif en euros, converti en centimes comme les revenus. */
const optionalAmount = z
  .number()
  .finite()
  .transform((value) => Math.round(value * 100))
  .optional();

const optionalIsoDate = isoDate.nullable().optional();

/** Horaire d'un créneau, ou `null` : un créneau sans heure reste un créneau. */
const time = z
  .string()
  .regex(/^\d{2}:\d{2}$/, 'Heure attendue au format HH:MM')
  .nullable()
  .optional();

export const createBrandSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(120),
  website: z.string().trim().nullable().optional(),
  contactName: z.string().trim().nullable().optional(),
  contactEmail: z.string().trim().nullable().optional(),
  color: hexColor,
  notes: z.string().trim().nullable().optional(),
});

export const updateBrandSchema = createBrandSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const brandQuerySchema = z.object({
  includeArchived: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
});

/** Un contact du carnet d'une marque. L'adresse est la clé, le reste se complète. */
export const createBrandContactSchema = z.object({
  email: z.string().trim().email('Adresse invalide').max(320),
  name: z.string().trim().max(200).optional(),
  role: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const updateBrandContactSchema = createBrandContactSchema.partial();

export const brandContactQuerySchema = z.object({
  brandId: z.string().optional(),
  search: z.string().optional(),
});

/** Bornes des classements du dashboard : mêmes paramètres que `/api/analytics`. */
export const brandStatsQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  channelIds: csvList,
});

/** Durée moyenne d'un travail, en minutes. `null` = « je ne sais pas », et c'est valide. */
const durationMinutes = z
  .number()
  .int()
  .min(5, 'Au moins 5 minutes')
  .max(24 * 60)
  .nullable()
  .optional();

export const createProductionStepSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(60),
  color: hexColor,
  sortOrder: z.number().int().optional(),
  defaultMinutes: durationMinutes,
});

export const updateProductionStepSchema = createProductionStepSchema.partial().extend({
  isArchived: z.boolean().optional(),
  // Seul `null` : étendre l'étape aux vidéos existantes. L'inverse n'a pas de geste.
  appliesFrom: z.null().optional(),
});

export const createProductionSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est obligatoire').max(200),
  channelId: z.string().nullable().optional(),
  videoId: z.string().nullable().optional(),
  format: z.enum(['video', 'short']).optional(),
  status: z.enum(['idea', 'in_progress', 'paused', 'done']).optional(),
  pausedReason: z.string().trim().nullable().optional(),
  startDate: optionalIsoDate,
  plannedDate: optionalIsoDate,
  script: z.string().optional(),
  /**
   * Le formulaire de mise en ligne. `publishTitle` est le titre **public**, distinct du
   * titre de travail : l'accroche qui fait cliquer se trouve rarement le jour où l'on
   * ouvre le projet.
   */
  publishTitle: z.string().max(200).optional(),
  publishDescription: z.string().max(10_000).optional(),
  publishHashtags: z.string().max(1000).optional(),
  publishTags: z.string().max(1000).optional(),
  /**
   * `null` est une valeur et pas une absence : il rend la case « collaboration
   * commerciale » à sa déduction (y a-t-il une sponso ?). `.nullable()` sans
   * `.optional()` l'imposerait ; les deux ensemble laissent le champ facultatif tout en
   * autorisant l'effacement explicite.
   */
  paidPromotion: z.boolean().nullable().optional(),
  /** Test A/B : titres B et C, et une miniature par variante (A, B, C). */
  abTest: z
    .object({
      titles: z.tuple([z.string().max(200), z.string().max(200)]),
      thumbnailIds: z.tuple([z.string().nullable(), z.string().nullable(), z.string().nullable()]),
    })
    .optional(),
});

export const updateProductionSchema = createProductionSchema.partial();

export const productionQuerySchema = z.object({
  statuses: csvList,
  formats: csvList,
  channelIds: csvList,
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().optional(),
});

/**
 * `format` borne la file, les chiffres et les créneaux à un seul menu (vidéos ou shorts).
 * Les **alertes**, elles, sont toujours complètes : ce sont elles qui alimentent les
 * pastilles de tous les menus.
 */
export const productionOverviewQuerySchema = z.object({
  format: z.enum(['video', 'short']).optional(),
});

/**
 * L'ordre complet d'un référentiel (étapes, tâches), dans l'ordre reçu.
 *
 * Le tableau porte **tous** les identifiants et non les deux à échanger : les rangs en
 * base ne sont pas garantis distincts, et un échange deux à deux sur deux rangs égaux ne
 * ferait rien du tout.
 */
export const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Rien à réordonner'),
});

export const autoTodosSchema = z.object({
  signals: z.array(z.enum(AUTO_TODO_SIGNALS)).max(AUTO_TODO_SIGNALS.length),
});

export const publishProductionSchema = z.object({
  videoId: z.string().min(1, 'Choisis la sortie correspondante'),
});

export const announceOnDiscordSchema = z.object({ date: isoDate });

export const createProductionSlotSchema = z.object({
  stepId: z.string().nullable().optional(),
  date: isoDate,
  startTime: time,
  endTime: time,
  label: z.string().trim().max(200).optional(),
  done: z.boolean().optional(),
  notes: z.string().trim().nullable().optional(),
});

/**
 * `origin` n'est modifiable qu'ici, pas à la création.
 *
 * Déplacer un créneau à la main le fait passer en `manual`, et le rend donc **immobile**
 * pour le moteur de placement : le poser soi-même est une décision, et le prochain
 * repositionnement n'a pas à la défaire. Sans ce champ, le glisser-déposer serait
 * silencieusement annulé au replacement suivant.
 */
export const updateProductionSlotSchema = createProductionSlotSchema.partial().extend({
  origin: z.enum(['manual', 'planner']).optional(),
});

/** Création depuis le router des créneaux : la production fait partie du corps. */
export const createSlotBodySchema = createProductionSlotSchema.extend({
  productionId: z.string().min(1, 'La production est obligatoire'),
});

export const slotQuerySchema = z.object({
  productionIds: csvList,
  from: isoDate.optional(),
  to: isoDate.optional(),
  includeDone: z
    .string()
    .optional()
    .transform((value) => value !== 'false'),
});

export const createProductSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(200),
  brandId: z.string().nullable().optional(),
  productionId: z.string().nullable().optional(),
  /** Sortie déjà publiée, quand elle n'a pas de fiche de production. */
  videoId: z.string().nullable().optional(),
  /** Sponso dont ce produit fait partie. Facultatif : beaucoup arrivent seuls. */
  sponsorshipId: z.string().nullable().optional(),
  channelId: z.string().nullable().optional(),
  url: z.string().trim().nullable().optional(),
  /** Valeur en euros, convertie en centimes. C'est elle qui devient le revenu en nature. */
  value: optionalAmount,
  status: z
    .enum(['discussion', 'confirmed', 'shipped', 'received', 'returned', 'cancelled'])
    .optional(),
  requestedAt: optionalIsoDate,
  deadline: optionalIsoDate,
  receivedAt: optionalIsoDate,
  notes: z.string().trim().nullable().optional(),
});

export const updateProductSchema = createProductSchema.partial();

export const productQuerySchema = z.object({
  statuses: csvList,
  brandIds: csvList,
  productionIds: csvList,
  sponsorshipIds: csvList,
  channelIds: csvList,
});

export const createSponsorshipSchema = z.object({
  label: z.string().trim().min(1, 'Le libellé est obligatoire').max(200),
  brandId: z.string().nullable().optional(),
  productionId: z.string().nullable().optional(),
  /** Sortie déjà publiée, quand elle n'a pas de fiche de production. */
  videoId: z.string().nullable().optional(),
  channelId: z.string().nullable().optional(),
  /** Montant en euros, converti en centimes. Devient le revenu cash une fois payé. */
  amount: optionalAmount,
  status: z
    .enum(['discussion', 'todo', 'in_progress', 'awaiting_payment', 'paid', 'cancelled'])
    .optional(),
  deadline: optionalIsoDate,
  paidAt: optionalIsoDate,
  /** Script de l'intégration, en markdown. Édité depuis son propre écran, pas la modale. */
  script: z.string().optional(),
  notes: z.string().trim().nullable().optional(),
});

export const updateSponsorshipSchema = createSponsorshipSchema.partial();

export const sponsorshipQuerySchema = z.object({
  statuses: csvList,
  brandIds: csvList,
  productionIds: csvList,
  channelIds: csvList,
});

/** Un plan à filmer exigé par la marque : un intitulé, et rien d'autre à la création. */
export const createRequirementSchema = z.object({
  label: z.string().trim().min(1, "L'intitulé est obligatoire").max(300),
});

export const updateRequirementSchema = z.object({
  label: z.string().trim().min(1).max(300).optional(),
  done: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export const createIdeaSchema = z.object({
  text: z.string().trim().min(1, "L'idée ne peut pas être vide").max(500),
  /** Le carnet où elle est notée : celui de l'écran « Vidéos » ou « Shorts & Réels ». */
  format: z.enum(['video', 'short']).optional(),
});

export const updateIdeaSchema = createIdeaSchema.partial();

/** Un live à faire. Le titre seul est obligatoire : la date vient quand on la connaît. */
export const createLiveIdeaSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est obligatoire').max(200),
  notes: z.string().trim().max(5000).optional(),
  plannedDate: optionalIsoDate,
  startTime: time,
  durationMinutes: z
    .number()
    .int()
    .min(15)
    .max(24 * 60)
    .optional(),
  channelId: z.string().nullable().optional(),
});

export const updateLiveIdeaSchema = createLiveIdeaSchema.partial();

export const liveIdeaQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

/**
 * Une note d'une vidéo. Tout est facultatif : « Nouvelle note » crée une note vide, le
 * titre et le contenu arrivent ensuite. Le contenu est du HTML (le même éditeur que le
 * script), d'où la marge large.
 */
export const createProductionNoteSchema = z.object({
  title: z.string().trim().max(200).optional(),
  content: z.string().max(200_000).optional(),
});

export const updateProductionNoteSchema = createProductionNoteSchema;

/** Un brouillon de publication : le titre seul est obligatoire, on complète ensuite. */
/** Les blocs du dashboard. L'identifiant vient du catalogue du front (`youtube.views`…). */
const widgetWidth = z.number().int().min(1).max(6);
export const createDashboardWidgetSchema = z.object({
  blockId: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9._-]{0,99}$/i, 'Identifiant de bloc invalide'),
  width: widgetWidth.optional(),
  title: z.string().max(120).nullable().optional(),
  icon: z.string().max(40).nullable().optional(),
  variant: z.string().max(20).nullable().optional(),
});
export const updateDashboardWidgetSchema = z.object({
  title: z.string().max(120).nullable().optional(),
  description: z.string().max(300).nullable().optional(),
  icon: z.string().max(40).nullable().optional(),
  width: widgetWidth.optional(),
  variant: z.string().max(20).nullable().optional(),
});

/**
 * Les objectifs. Les valeurs sont **dans l'unité de la métrique** — des centimes pour une
 * métrique d'argent, contrairement aux montants saisis ailleurs : ce ne sont pas des
 * écritures comptables mais des repères, relus tels quels sur la courbe.
 */
const goalMetric = z.enum(
  GOAL_METRICS.map((metric) => metric.id) as [GoalMetricId, ...GoalMetricId[]],
);
const goalValue = z.number().finite();
export const createGoalSchema = z.object({
  title: z.string().max(120).optional(),
  metric: goalMetric,
  entityId: z.string().min(1).nullable().optional(),
  startDate: isoDate,
  endDate: isoDate,
  startValue: goalValue,
  targetValue: goalValue,
  color: hexColor,
});
export const updateGoalSchema = createGoalSchema.partial();
export const goalPreviewQuerySchema = z.object({
  metric: goalMetric,
  entityId: z.string().min(1).optional(),
  startDate: isoDate,
  endDate: isoDate.optional(),
  today: isoDate.optional(),
});
export const todayQuerySchema = z.object({ today: isoDate.optional() });

/** Préférences partagées : une clé courte, une valeur JSON de 8 Ko au plus. */
export const preferenceKeySchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/, 'Clé de préférence invalide');
export const setPreferenceSchema = z.object({
  value: z
    .unknown()
    .refine((value) => value !== undefined, 'Valeur obligatoire')
    .refine((value) => JSON.stringify(value).length <= 8192, 'Valeur trop volumineuse'),
});

export const createPostDraftSchema = z.object({
  title: z.string().trim().min(1, 'Le titre est obligatoire').max(200),
  // 2 200 caractères : la limite d'une légende Instagram.
  description: z.string().max(2200).optional(),
  plannedDate: isoDate.nullable().optional(),
  productionId: z.string().min(1).nullable().optional(),
});

export const prepareVideoPostsSchema = z.object({
  productionId: z.string().min(1),
  kinds: z.array(z.enum(VIDEO_POST_KINDS)).min(1, 'Choisis au moins une publication'),
  releaseDate: isoDate,
});

export const updatePostDraftSchema = createPostDraftSchema.partial().extend({
  /** La liste complète des cases cochées : elle remplace l'ancienne. */
  steps: z.array(z.enum(POST_DRAFT_STEPS)).optional(),
  archived: z.boolean().optional(),
  /** L'heure de mise en ligne, instant UTC (le navigateur convertit l'heure locale). */
  scheduledAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage invalide')
    .transform((value) => new Date(value).toISOString())
    .nullable()
    .optional(),
  platforms: z.array(z.enum(['youtube', 'instagram', 'tiktok'])).optional(),
  options: z
    .object({
      hashtags: z.string().max(1000),
      youtube: z.object({
        tags: z.string().max(1000),
        visibility: z.enum(['public', 'unlisted', 'private']),
        categoryId: z
          .string()
          .regex(/^\d{1,3}$/)
          .nullable(),
        madeForKids: z.boolean(),
        notifySubscribers: z.boolean(),
      }),
      instagram: z.object({
        shareToFeed: z.boolean(),
        trial: z.enum(['MANUAL', 'SS_PERFORMANCE']).nullable(),
        collaborators: z.string().max(200),
        coverAtSeconds: z.number().min(0).max(3600).nullable(),
        autoDm: z.object({
          enabled: z.boolean(),
          keywords: z.string().max(500),
          message: z.string().max(1000),
          captionOverride: z.string().max(2200).default(''),
          publicReplies: z.array(z.string().max(300)).max(3).default([]),
          enabledAt: z
            .string()
            .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage invalide')
            .nullable(),
        }),
      }),
    })
    .optional(),
});

export const postDraftQuerySchema = z.object({
  archived: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  productionId: z.string().min(1).optional(),
});

/** `format` absent = les idées des deux carnets. */
export const ideaQuerySchema = z.object({
  format: z.enum(['video', 'short']).optional(),
});

/** Un mois, maille du tableau légal. */
const isoMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu au format AAAA-MM');

/** Champ texte facultatif d'une fiche : la chaîne vide vaut « pas renseigné ». */
const optionalText = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .transform((value) => (value === '' ? null : value));

export const updateCompanySchema = z.object({
  name: z.string().trim().max(200).optional(),
  legalForm: optionalText,
  siret: optionalText,
  vatNumber: optionalText,
  address: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
  /** Décide du premier mois du tableau des obligations. */
  foundedOn: optionalIsoDate,
  notes: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
});

export const createLegalObligationSchema = z.object({
  label: z.string().trim().min(1, 'Le libellé est obligatoire').max(200),
  /** Jour limite dans le mois. `null` = pas d'échéance : le mois entier fait foi. */
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  notes: optionalText,
  sortOrder: z.number().int().optional(),
});

export const updateLegalObligationSchema = createLegalObligationSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const legalMonthParamSchema = isoMonth;

/**
 * Un favori de l'écran Légal.
 *
 * `url` est validée comme une **URL absolue** : un chemin relatif ouvrirait une route de
 * l'application au lieu du site visé, et l'erreur ne se verrait qu'au clic.
 */
export const createLegalBookmarkSchema = z.object({
  label: z.string().trim().min(1, 'Le nom est obligatoire').max(80),
  url: z.string().trim().url('Adresse attendue, par exemple https://www.urssaf.fr').max(500),
  description: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
  /** Vignette. Vide = favicon du site cible, puis initiale sur fond coloré. */
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
  color: hexColor,
  sortOrder: z.number().int().optional(),
});

export const updateLegalBookmarkSchema = createLegalBookmarkSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Applications externes (iframe)
// ---------------------------------------------------------------------------

const externalAppUrl = z
  .string()
  .trim()
  .url('Adresse attendue, par exemple https://todo.mondomaine.fr')
  .max(500)
  .nullable()
  .optional();

const externalAppFields = {
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(40),
  url: externalAppUrl,
  localUrl: externalAppUrl,
  icon: z.enum(EXTERNAL_APP_ICONS).optional(),
  section: z.enum(EXTERNAL_APP_SECTIONS).optional(),
  enabled: z.boolean().optional(),
};

/**
 * Une app `link` sans adresse n'ouvrirait rien : l'adresse n'est facultative que pour
 * `todo`, qui reprend alors celle de sa connexion.
 */
export const createExternalAppSchema = z
  .object({ kind: z.enum(['todo', 'link']), ...externalAppFields })
  .refine((input) => input.kind === 'todo' || Boolean(input.url || input.localUrl), {
    message: 'Une adresse, externe ou locale, est obligatoire',
    path: ['url'],
  });

export const updateExternalAppSchema = z.object({
  ...externalAppFields,
  name: externalAppFields.name.optional(),
  sortOrder: z.number().int().optional(),
});

/** Le jour local du navigateur : c'est lui qui dit quelles tâches Todo sont en retard. */
export const todayTodosQuerySchema = z.object({ today: isoDate });

// ---------------------------------------------------------------------------
// Tâches d'étape, suivi du temps, dépenses récurrentes
// ---------------------------------------------------------------------------

/** Une tâche du référentiel : elle appartient à une étape et porte un intitulé. */
export const createStepTodoSchema = z.object({
  stepId: z.string().min(1, "L'étape est obligatoire"),
  label: z.string().trim().min(1, "L'intitulé est obligatoire").max(200),
  sortOrder: z.number().int().optional(),
  defaultMinutes: durationMinutes,
});

export const updateStepTodoSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  sortOrder: z.number().int().optional(),
  isArchived: z.boolean().optional(),
  defaultMinutes: durationMinutes,
  appliesFrom: z.null().optional(),
});

/** Une tâche ponctuelle, posée sur une seule vidéo. */
export const createProductionTodoSchema = z.object({
  stepId: z.string().nullable().optional(),
  label: z.string().trim().min(1, "L'intitulé est obligatoire").max(200),
  defaultMinutes: durationMinutes,
});

export const toggleTodoSchema = z.object({
  checked: z.boolean(),
});

/** Horodatage ISO complet : le chronomètre travaille à la minute, pas à la journée. */
const isoInstant = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage invalide');

export const startTimerSchema = z.object({
  productionId: z.string().min(1, 'La vidéo est obligatoire'),
  /** Sur quoi ce temps est passé. Facultatif : on peut chronométrer sans qualifier. */
  stepId: z.string().nullable().optional(),
  /** La sous-étape, plus fine que l'étape. Facultative pour la même raison. */
  todoId: z.string().nullable().optional(),
});

/**
 * L'arrêt du chronomètre.
 *
 * `from` et `nowMinutes` servent au replan qui suit quand la session venait d'un créneau :
 * ils viennent du navigateur, l'API tournant en UTC. Le corps entier est facultatif — un
 * arrêt depuis une fiche de production n'a rien à replanifier.
 */
/**
 * L'heure locale du navigateur, en minutes depuis minuit.
 *
 * Elle vient du client et non de l'horloge du serveur : l'API tourne en UTC dans un
 * conteneur, et s'y fier proposerait un créneau à 9 h alors qu'il est midi.
 */
const nowMinutes = z
  .number()
  .int()
  .min(0)
  .max(24 * 60)
  .optional();

/**
 * Le jour qu'il est **pour le navigateur**, compagnon obligé de `nowMinutes`.
 *
 * Une heure sans son jour ne dit rien : le placement peut repartir d'une date passée, et
 * c'est ce couple — et non le premier jour de l'horizon — qui décide de ce qui est déjà
 * écoulé. Même raison que `nowMinutes` : l'API tourne en UTC dans un conteneur.
 */
const nowDate = isoDate.optional();

/**
 * L'arrêt du chronomètre.
 *
 * `startDate` / `startTime` sont le **début local** de la session, calculés par le
 * navigateur depuis `startedAt`. Ils servent à poser le créneau d'un chronomètre lancé
 * depuis une fiche de vidéo, qui n'en avait aucun : `startedAt` est un horodatage UTC, et
 * en extraire l'heure côté serveur poserait le créneau deux heures trop tôt en été.
 *
 * Facultatifs : sans eux, la session s'arrête sans créneau — mieux vaut ça qu'une heure
 * inventée.
 */
export const stopTimerSchema = z.object({
  from: isoDate.optional(),
  startDate: isoDate.optional(),
  startTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'Heure attendue au format HH:MM')
    .optional(),
  nowDate,
  nowMinutes,
});

/** Saisie manuelle : on donne un début et une durée, jamais une fin. */
export const createTimeEntrySchema = z.object({
  productionId: z.string().min(1, 'La vidéo est obligatoire'),
  stepId: z.string().nullable().optional(),
  todoId: z.string().nullable().optional(),
  startedAt: isoInstant,
  minutes: z
    .number()
    .int()
    .min(1, 'Au moins une minute')
    .max(24 * 60),
  notes: z.string().trim().max(500).nullable().optional(),
  /**
   * Le jour et l'heure **locaux** du début, fournis par le navigateur. Présents, ils
   * posent le créneau du temps passé dans le planning (et l'agenda) du même geste. Ils ne
   * se déduisent pas de `startedAt`, qui est un instant UTC — le serveur, en UTC lui aussi,
   * poserait le créneau deux heures trop tôt en été.
   */
  date: isoDate.optional(),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
    .optional(),
});

export const updateTimeEntrySchema = z.object({
  stepId: z.string().nullable().optional(),
  todoId: z.string().nullable().optional(),
  startedAt: isoInstant.optional(),
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  /** Même rôle qu'à la création : recaler le créneau lié sur l'heure locale corrigée. */
  date: isoDate.optional(),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
    .optional(),
});

export const timeEntryQuerySchema = z.object({
  productionIds: csvList,
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const createRecurringExpenseSchema = z.object({
  channelId: z.string().nullable().optional(),
  categoryId: z.string().min(1, 'La catégorie est obligatoire'),
  label: z.string().trim().min(1, 'Le libellé est obligatoire').max(200),
  /** Montant en euros, converti en centimes comme toute écriture d'argent. */
  amount,
  /**
   * Périodicité en mois : 1 mensuel, 3 trimestriel, 12 annuel, 24 tous les deux ans.
   * Un nombre plutôt qu'une énumération — toute périodicité exprimable en mois existe
   * déjà, sans migration ni valeur à ajouter.
   */
  intervalMonths: z.number().int().min(1).max(120),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  startDate: isoDate,
  endDate: optionalIsoDate,
  notes: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateRecurringExpenseSchema = createRecurringExpenseSchema.partial();

/**
 * Une plateforme d'affiliation. `brandIds` remplace **entièrement** la liste des marques
 * quand il est fourni : le formulaire envoie l'état complet des cases cochées, et une
 * fusion rendrait impossible le retrait d'une marque.
 */
export const createAffiliatePlatformSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire').max(120),
  description: optionalText,
  url: z
    .string()
    .trim()
    .url('Adresse attendue, par exemple https://partenaires.amazon.fr')
    .max(500)
    .nullable()
    .optional(),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
  color: hexColor,
  notes: optionalText,
  sortOrder: z.number().int().optional(),
  brandIds: z.array(z.string().min(1)).optional(),
});

export const updateAffiliatePlatformSchema = createAffiliatePlatformSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

/** Bornes des gains par plateforme : mêmes paramètres que les classements de marques. */
export const platformQuerySchema = z.object({
  includeArchived: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

// ---------------------------------------------------------------------------
// Instagram
// ---------------------------------------------------------------------------

export const createInstagramAccountSchema = z.object({
  username: z.string().trim().min(1, "Le nom d'utilisateur est obligatoire").max(60),
  name: z.string().trim().nullable().optional(),
  /** Identifiant du compte côté Meta : c'est lui que portent tous les appels. */
  igUserId: z.string().trim().min(1, "L'identifiant du compte est obligatoire"),
  /** Jeton d'accès longue durée. `""` efface, absent conserve — comme `refreshToken`. */
  accessToken: z.string().trim().nullable().optional(),
  tokenExpiresAt: z.string().nullable().optional(),
  color: hexColor,
});

export const updateInstagramAccountSchema = createInstagramAccountSchema.partial().extend({
  isArchived: z.boolean().optional(),
  /** Compte dans `/api/export` (Paramètres → API). */
  exportEnabled: z.boolean().optional(),
});

/**
 * Fenêtre de l'écran Instagram.
 *
 * `accountIds` vide = vue cumulée sur tous les comptes, même convention que `channelIds`
 * sur l'analytics.
 */
export const instagramQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  granularity: z.enum(['day', 'week', 'month']).default('day'),
  accountIds: csvList,
});

// ---------------------------------------------------------------------------
// TikTok
// ---------------------------------------------------------------------------

/**
 * Aucun champ de création : un compte TikTok se crée tout seul au premier relevé du
 * profil configuré dans Paramètres → API, comme l'ancien profil public Instagram.
 */
export const updateTikTokAccountSchema = z.object({
  username: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().nullable().optional(),
  color: hexColor,
  isArchived: z.boolean().optional(),
  /** Compte dans `/api/export` (Paramètres → API). */
  exportEnabled: z.boolean().optional(),
});

export const tiktokQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  granularity: z.enum(['day', 'week', 'month']).default('day'),
  accountIds: csvList,
});

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

/** `HH:MM` sur 24 h. Les créneaux et les horaires de travail n'ont pas d'autre format. */
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM');

/**
 * Une plage travaillable. `weekday` va de 0 (lundi) à 6 (dimanche), même convention que
 * le découpage hebdomadaire des séries.
 */
export const workHoursSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startTime: clockTime,
  endTime: clockTime,
});

/**
 * La grille complète de la semaine, envoyée d'un bloc.
 * Un remplacement total et non des différences : sans ça, retirer une plage demanderait
 * un identifiant que le formulaire n'a aucune raison de connaître.
 */
export const replaceWorkHoursSchema = z.object({
  ranges: z.array(workHoursSchema).max(50),
});

export const planningSettingsSchema = z.object({
  /** Absolue et sans slash final. Le front complète le `https://` manquant. */
  calendarBaseUrl: z.string().trim().url('Adresse invalide (https://…)').nullable().optional(),
  /** `""` efface le jeton, absent le conserve — même convention que `refreshToken`. */
  calendarToken: z.string().nullable().optional(),
  targetCalendarId: z.string().trim().nullable().optional(),
  busyCalendarIds: z.array(z.string().trim().min(1)).max(20).optional(),
  slotGranularityMinutes: z.number().int().min(5).max(60).optional(),
  minBlockMinutes: z
    .number()
    .int()
    .min(5)
    .max(8 * 60)
    .optional(),
  maxBlockMinutes: z
    .number()
    .int()
    .min(15)
    .max(12 * 60)
    .optional(),
  breakMinutes: z.number().int().min(0).max(120).optional(),
  horizonDays: z.number().int().min(1).max(120).optional(),
  pushToCalendar: z.boolean().optional(),
  /** L'app Todo. Absolue, le front complète le `https://` manquant. `null` déconnecte. */
  todoBaseUrl: z.string().trim().url('Adresse invalide (https://…)').nullable().optional(),
  /** `""` ou `null` efface la clé, absent la conserve. Chiffrée avant d'être rangée. */
  todoApiKey: z.string().nullable().optional(),
  /** Slugs de tags à afficher. Vide = toutes les tâches. */
  todoTags: z.array(z.string().trim().min(1).max(48)).max(20).optional(),
});

/**
 * L'heure donnée à une tâche Todo. `dueDate` est son échéance actuelle : si elle diffère
 * de `date`, l'échéance est déplacée dans Todo — sinon rien n'y est écrit.
 */
export const todoPlacementSchema = z.object({
  date: isoDate,
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Heure attendue au format HH:MM'),
  minutes: z
    .number()
    .int()
    .min(5)
    .max(12 * 60),
  dueDate: isoDate.nullable().optional(),
});

/** Un rendez-vous à poser dans l'agenda (resto, appel, rendez-vous médical…). */
export const appointmentSchema = z
  .object({
    summary: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).optional(),
    date: isoDate,
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM'),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM'),
    calendarId: z.string().trim().min(1).max(200).optional(),
  })
  .refine((a) => a.endTime > a.startTime, {
    message: 'La fin doit venir après le début',
    path: ['endTime'],
  });

/** Renommer ou déplacer un rendez-vous déjà dans l'agenda (l'Intendant du QG). */
export const appointmentUpdateSchema = z.object({
  calendarId: z.string().trim().min(1).max(200),
  uid: z.string().trim().min(1).max(500),
  /** Le jour où l'événement se trouve aujourd'hui : c'est là qu'on le relit. */
  date: isoDate,
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
    .optional(),
  endTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
    .optional(),
  changes: z
    .object({
      summary: z.string().trim().min(1).max(200).optional(),
      date: isoDate.optional(),
      startTime: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
        .optional(),
      endTime: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:MM')
        .optional(),
    })
    .refine((c) => Object.values(c).some((v) => v !== undefined), {
      message: 'Rien à changer',
    })
    .refine((c) => !c.startTime || !c.endTime || c.endTime > c.startTime, {
      message: 'La fin doit venir après le début',
      path: ['endTime'],
    }),
});

/** Supprimer un rendez-vous : `?calendarId=&uid=`. */
export const appointmentDeleteQuerySchema = z.object({
  calendarId: z.string().trim().min(1).max(200),
  uid: z.string().trim().min(1).max(500),
});

/** Fenêtre affichée par l'écran de planning. */
export const planningBoardQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  /**
   * Le jour qu'il est **pour le navigateur** : c'est lui qui décide quelles tâches Todo
   * sont en retard. Le serveur tourne en UTC, et à 0 h 30 à Paris il serait encore la veille.
   */
  today: isoDate.optional(),
});

export const planTargetsSchema = z.object({
  productionId: z.string().min(1, 'La vidéo est obligatoire'),
  stepIds: z.array(z.string().min(1)).default([]),
  todoIds: z.array(z.string().min(1)).default([]),
  from: isoDate.optional(),
  nowDate,
  nowMinutes,
});

export const replanSchema = z.object({
  from: isoDate.optional(),
  /** Ne réorganiser qu'un jour : le bouton d'une colonne du planning. */
  onlyDate: isoDate.optional(),
  nowDate,
  nowMinutes,
});

/**
 * L'approbation d'un créneau. `finished` est **obligatoire** : c'est la question qu'on
 * pose à l'utilisateur, et une valeur par défaut y répondrait à sa place.
 */
/**
 * Transformer une session de travail en créneau.
 *
 * Le jour et l'heure sont **obligatoires et fournis par le client** : `startedAt` est un
 * horodatage UTC, et l'API tourne en UTC dans un conteneur — les recalculer ici poserait
 * le créneau deux heures trop tôt en été. Même règle que `nowMinutes`.
 */
export const slotFromTimeEntrySchema = z.object({
  date: isoDate,
  startTime: clockTime,
  /** « Maintenant » du navigateur : le replan qui suit ne posera rien avant. */
  nowDate,
  nowMinutes,
});

/**
 * Le démarrage d'un chronomètre sur un créneau.
 *
 * Le jour et l'heure sont **fournis par le navigateur** et obligatoires : `startedAt` est
 * produit en UTC côté serveur, et en tirer une heure locale poserait le créneau deux
 * heures trop tôt en été. Même règle que `nowMinutes` et `slotFromTimeEntrySchema`.
 */
export const startSlotTimerSchema = z.object({
  date: isoDate,
  startTime: clockTime,
});

/**
 * Poser soi-même un créneau sur une ligne de la pile — le glisser-déposer depuis
 * « En cours » vers la grille.
 *
 * `minutes` est **facultatif** : sans lui, l'API réserve le temps qui manque encore à la
 * ligne (`defaultSlotMinutes`). Le front l'envoie tout de même, parce que le bloc fantôme
 * qui suit le curseur doit faire exactement la taille du créneau qui sera posé.
 */
export const placeSlotSchema = z.object({
  itemId: z.string().min(1, 'La ligne de planning est obligatoire'),
  date: isoDate,
  startTime: clockTime,
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .optional(),
});

/**
 * « Continuer le travail » depuis un créneau. Le jour et l'heure viennent du navigateur :
 * le serveur tourne en UTC, et « maintenant » y serait deux heures trop tôt en été.
 */
export const continueSlotSchema = z.object({
  date: isoDate,
  startTime: clockTime,
  minutes: z
    .number()
    .int()
    .min(5)
    .max(24 * 60),
});

export const approveSlotSchema = z.object({
  finished: z.boolean(),
  /**
   * Heure de début réelle, pour un créneau posé **sans horaire** (« samedi »). Sans elle
   * il n'aurait aucune place dans la journée ; avec, il se valide comme les autres.
   */
  startTime: clockTime.optional(),
  /** Temps réellement passé, si différent de la durée prévue. */
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  from: isoDate.optional(),
  nowDate,
  nowMinutes,
});

// ---------------------------------------------------------------------------
// Commentaires
// ---------------------------------------------------------------------------

/**
 * Filtres de `GET /api/comments`.
 *
 * La période est **facultative**, contrairement à l'écran Instagram : on trie sa file de
 * commentaires en entier, pas mois par mois, et un commentaire de l'an dernier reste
 * parfaitement valable sur un mur des commentaires.
 */
export const commentQuerySchema = z.object({
  statuses: csvList,
  channelIds: csvList,
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});

export const commentStatsQuerySchema = z.object({
  channelIds: csvList,
});

/**
 * Le seul geste posé sur un commentaire : lui donner un statut.
 *
 * `new` en fait partie — c'est ce qui permet de **remettre dans la file de tri** un
 * commentaire écarté par erreur. Sans lui, une erreur de clic serait définitive.
 */
export const updateCommentSchema = z.object({
  status: z.enum(['new', 'encouraging', 'idea', 'ignored']),
});

/**
 * Les gabarits de script.
 *
 * `content` n'est **pas borné** comme une description de publication : ce n'est pas un
 * champ qui part chez YouTube, c'est du texte à dire, et un bloc d'introduction complet
 * dépasse allègrement les limites d'un formulaire. Il n'a pas non plus de valeur par
 * défaut à la création : on crée souvent le gabarit d'abord, on l'écrit ensuite.
 */
export const createScriptPresetSchema = z.object({
  label: z.string().trim().min(1, 'Le nom est obligatoire').max(80),
  description: optionalText,
  content: z.string().optional(),
  color: z.string().trim().min(1).optional(),
});

export const updateScriptPresetSchema = createScriptPresetSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

/**
 * Les angles de vue, référentiel comme ponctuels.
 *
 * Même schéma des deux côtés : un angle ponctuel n'est pas un angle au rabais, c'est le
 * même objet avec une portée plus courte. La couleur reste facultative — elle est
 * attribuée en rotation côté dépôt, et la demander à la création ferait renoncer à créer
 * un angle en cours d'écriture.
 */
export const createShotAngleSchema = z.object({
  label: z.string().trim().min(1, 'Le nom est obligatoire').max(60),
  description: optionalText,
  color: z.string().trim().min(1).optional(),
});

export const updateShotAngleSchema = createShotAngleSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

/**
 * Une source de l'export. `credentials` ne porte que les champs modifiés : absent =
 * conservé, `null` ou `""` = effacé — la même convention que `refreshToken`, parce qu'un
 * mot de passe ne se ressaisit pas pour cocher une case.
 */
export const updateIntegrationSchema = z.object({
  enabled: z.boolean().optional(),
  credentials: z.record(z.string(), z.string().max(500).nullable()).optional(),
});

export const createExportKeySchema = z.object({
  label: z.string().trim().min(1, 'Donne un nom à la clé (ex. « Home Assistant »)').max(60),
  scope: z.enum(['export', 'mcp']).default('export'),
});

/** Fenêtre de l'écran Affiliations → Domadoo : mêmes paramètres que l'aperçu Instagram. */
export const domadooQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
  granularity: z.enum(['day', 'week', 'month']).default('day'),
});

/** Période du rapprochement avec Money (Indy). */
export const moneyQuerySchema = z.object({ from: isoDate, to: isoDate });

/** Fenêtre de l'écran Affiliations → Amazon : la même que Domadoo. */
export const amazonQuerySchema = domadooQuerySchema;

/** Fenêtre de l'historique Discord : pas de granularité, chaque relevé est déjà un point. */
export const discordHistoryQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
});

/** Le nom de l'application. Vide ou `null` rend le nom par défaut. */
export const updateBrandingSchema = z.object({
  name: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((value) => value || null),
});

/**
 * Un PNG en base64, avec ou sans préfixe `data:image/png;base64,`. La signature est
 * vérifiée à la réception : une icône illisible casserait l'onglet et l'écran d'accueil
 * sans le moindre message.
 */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngSchema = z
  .string()
  .max(3_000_000)
  .transform((value) =>
    Uint8Array.from(Buffer.from(value.replace(/^data:image\/png;base64,/, ''), 'base64')),
  )
  .refine(
    (bytes) => PNG_SIGNATURE.every((byte, index) => bytes[index] === byte),
    'Image PNG attendue',
  );

export const setBrandingLogoSchema = z.object({
  icons: z.object({
    'favicon-32': pngSchema,
    'icon-192': pngSchema,
    'icon-512': pngSchema,
    'maskable-512': pngSchema,
    'apple-180': pngSchema,
  }),
});

// --- Mails ---------------------------------------------------------------------

const port = z.number().int().min(1).max(65_535);
const mailText = z.string().trim().max(500).nullable().optional();

export const updateMailSettingsSchema = z.object({
  imapHost: mailText,
  imapPort: port.optional(),
  imapSecure: z.boolean().optional(),
  smtpHost: mailText,
  smtpPort: port.optional(),
  smtpSecure: z.boolean().optional(),
  allowSelfSigned: z.boolean().optional(),
  username: mailText,
  password: z.string().max(500).nullable().optional(),
  authMode: z.enum(['password', 'gmail_oauth']).optional(),
  gmailOAuth: z
    .object({
      clientId: z.string().trim().min(1).max(500),
      clientSecret: z.string().trim().min(1).max(500),
      refreshToken: z.string().trim().min(1).max(4096),
    })
    .nullable()
    .optional(),
  fromName: z.string().trim().max(120).optional(),
  fromAddress: z
    .union([z.literal(''), z.string().trim().email('Adresse d’expédition invalide')])
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
  signature: z.string().max(5_000).optional(),
  rates: z.string().max(10_000).optional(),
  shippingAddress: z.string().max(2_000).optional(),
  addresses: z
    .array(z.string().trim().toLowerCase().email('Adresse suivie invalide'))
    .max(100)
    .optional(),
  syncDays: z.number().int().min(1).max(365).optional(),
  moveFolders: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
});

export const moveMailThreadSchema = z.object({ folder: z.string().trim().min(1).max(300) });

export const mailThreadsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  view: z.enum(['inbox', 'unread', 'linked', 'all']).optional(),
  folder: z.string().trim().min(1).max(300).optional(),
  brandId: z.string().min(1).optional(),
  productionId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const updateMailThreadSchema = z.object({
  brandId: z.string().min(1).nullable().optional(),
  productionId: z.string().min(1).nullable().optional(),
  read: z.boolean().optional(),
});

export const mailAiSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('summarize') }),
  z.object({ action: z.literal('follow_up') }),
  z.object({
    action: z.literal('draft'),
    intent: z.enum(['not_interested', 'interested', 'rates', 'reply']),
    notes: z.string().max(5_000).optional(),
  }),
  z.object({
    action: z.literal('translate'),
    text: z.string().min(1).max(50_000),
    language: z.string().trim().max(60).optional(),
  }),
  z.object({
    action: z.literal('refine'),
    text: z.string().min(1).max(50_000),
    instruction: z.string().trim().min(1).max(2_000),
  }),
]);

const mailAddress = z.object({
  name: z.string().trim().max(200).default(''),
  address: z.string().trim().email('Adresse invalide'),
});

/**
 * Le corps de l'envoi. `confirm: true` est **obligatoire** : c'est la trace, dans le
 * contrat, que l'utilisateur a validé l'envoi à l'écran. Rien d'autre ne fait partir un mail.
 */
export const sendMailSchema = z.object({
  to: z.array(mailAddress).min(1, 'Au moins un destinataire').max(50),
  cc: z.array(mailAddress).max(50).default([]),
  subject: z.string().trim().max(500),
  text: z.string().min(1, 'Le message est vide').max(100_000),
  threadId: z.string().min(1).nullable().default(null),
  /** Absente : l'adresse d'expédition par défaut. Sinon, une de `senders`, 400 autrement. */
  from: z.string().trim().toLowerCase().email().optional(),
  /** Le brouillon préparé par le MCP dont vient ce message : il est retiré après l'envoi. */
  draftId: z.string().min(1).optional(),
  confirm: z.literal(true, { errorMap: () => ({ message: 'Envoi non confirmé' }) }),
});

// --- Assistant IA ----------------------------------------------------------------

export const updateAiSettingsSchema = z.object({
  provider: z.enum(AI_PROVIDERS).optional(),
  enabled: z.boolean().optional(),
  adminKey: z.string().trim().max(500).nullable().optional(),
  defaultProvider: z.enum(AI_PROVIDERS).optional(),
  routes: z.record(z.enum(AI_TASK_IDS), z.enum(AI_PROVIDERS).nullable()).optional(),
  apiKey: z.string().trim().max(500).nullable().optional(),
  model: z.string().trim().max(100).nullable().optional(),
  creditBalance: z.number().min(0).max(1_000_000).nullable().optional(),
});

export const updateThumbnailSettingsSchema = z.object({
  apiKey: z.string().trim().max(500).nullable().optional(),
  model: z.string().trim().max(100).nullable().optional(),
  quality: z.enum(['low', 'medium', 'high']).optional(),
  generalPrompt: z.string().max(8000).optional(),
});

/** Le front réduit les images avant l'envoi : au-delà, ce n'est pas passé par lui. */
const thumbnailImageSchema = z
  .string()
  .min(1)
  .max(12_000_000)
  .transform((value) => Uint8Array.from(Buffer.from(value.replace(/^data:[^,]*,/, ''), 'base64')));

export const addThumbnailAssetSchema = z.object({
  label: z.string().trim().min(1).max(200),
  image: thumbnailImageSchema,
});

export const fetchThumbnailImageSchema = z.object({
  url: z.string().trim().min(1).max(4000),
});

export const generateThumbnailSchema = z.object({
  productionId: z.string().min(1).nullable().default(null),
  format: z.enum(['16:9', '9:16']),
  prompt: z.string().max(8000).default(''),
  assetIds: z.array(z.string().min(1)).max(16).default([]),
  images: z.array(thumbnailImageSchema).max(16).default([]),
  useWorkspace: z.boolean().default(true),
  title: z.string().trim().max(200).nullable().default(null),
});

export const uploadThumbnailSchema = z.object({
  productionId: z.string().min(1),
  format: z.enum(['16:9', '9:16']),
  image: thumbnailImageSchema,
});

export const setWorkspaceImageSchema = z.object({ image: thumbnailImageSchema });

export const saveThumbnailSchema = z.object({
  productionId: z.string().min(1).nullable().default(null),
});

export const productionAiScriptSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  script: z.string().max(200_000).default(''),
  selection: z.string().max(200_000).nullable().default(null),
});

/** Ce que l'IA a déjà proposé : c'est ce qui fait qu'une relance propose autre chose. */
export const productionAiAvoidSchema = z.object({
  avoid: z.array(z.string().max(6000)).max(30).default([]),
});
