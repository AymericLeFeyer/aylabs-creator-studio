import type { Production } from '../entities/Production.ts';

/**
 * Ce que le studio sait constater tout seul sur une vidéo, et qui vaut une tâche faite.
 *
 * Chaque signal coche les tâches qui y répondent, **reconnues par leur identifiant fixe
 * (celles du seed) ou par leur libellé** : le référentiel appartient à l'utilisateur, il
 * renomme et ajoute des tâches, et une règle par identifiant seul raterait « Programmation
 * de la vidéo » créée à la main.
 *
 * **Un signal est une TRANSITION, jamais un état.** Il part quand le champ passe de vide à
 * rempli, pas à chaque enregistrement : décocher à la main une tâche cochée d'office doit
 * tenir, sinon le prochain enregistrement la recocherait sans qu'on puisse s'en défaire.
 * Et rien n'est jamais décoché tout seul : vider une description ne défait pas un travail.
 */
export const AUTO_TODO_SIGNALS = [
  'title',
  'description',
  'tags',
  'sponsorMention',
  'scheduled',
  'script',
  'shotAngles',
  'cta',
  'teaser',
  'productInsert',
  'sponsorInsert',
  'trialReel',
] as const;
export type AutoTodoSignal = (typeof AUTO_TODO_SIGNALS)[number];

interface Rule {
  ids: readonly string[];
  /** Sur le libellé normalisé : minuscules, sans accents, apostrophes droites. */
  pattern: RegExp;
}

const RULES: Record<AutoTodoSignal, Rule> = {
  title: { ids: ['todo-publication-titre'], pattern: /\btitres?\b/ },
  description: { ids: ['todo-publication-description'], pattern: /\bdescription/ },
  tags: { ids: ['todo-publication-tags'], pattern: /\b(tags?|hashtags?)\b/ },
  sponsorMention: {
    ids: ['todo-publication-sponsor'],
    pattern: /mentions?.*(sponso|partenariat)|(sponso|partenariat).*mentions?/,
  },
  scheduled: { ids: ['todo-publication-programmation'], pattern: /programm(ation|er|ee)/ },
  script: {
    ids: ['todo-ecriture-script'],
    pattern: /script (redige|ecrit|termine|fini)|redaction du script|ecrire le script/,
  },
  shotAngles: { ids: [], pattern: /(preparer|definir|choisir) les plans|angles? de vue/ },
  cta: { ids: [], pattern: /^ctas?$|appels? a l.action/ },
  teaser: { ids: [], pattern: /\bteaser\b/ },
  productInsert: { ids: [], pattern: /insert.*produit/ },
  sponsorInsert: { ids: [], pattern: /insert.*sponso/ },
  trialReel: { ids: [], pattern: /reels? d.essai/ },
};

export const normalizeLabel = (label: string): string =>
  label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘`]/g, "'").toLowerCase().trim();

export const matchesSignal = (
  todo: { id: string; label: string },
  signal: AutoTodoSignal,
): boolean => {
  const rule = RULES[signal];
  return rule.ids.includes(todo.id) || rule.pattern.test(normalizeLabel(todo.label));
};

/** Le nombre de mots d'un script HTML, balises retirées. */
export const scriptWords = (html: string): number =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/**
 * Le seuil où un script passe pour rédigé. Un vertical tient en quelques phrases : le
 * seuil est bas pour eux, une vidéo longue doit avoir de la matière.
 */
const SCRIPT_WORDS: Record<Production['format'], number> = { video: 250, short: 40 };

const filled = (value: string): boolean => value.trim().length > 0;
const hasShotAngle = (html: string): boolean => html.includes('data-shot-angle');
const CTA_PRESET = /data-preset-label="[^"]*(abonn|action|cta)/i;

/** Les signaux qu'une écriture de production vient de faire naître. */
export const productionSignals = (before: Production, after: Production): AutoTodoSignal[] => {
  const signals: AutoTodoSignal[] = [];

  // Le formulaire préremplit le titre public avec le titre de travail : l'enregistrer tel
  // quel ne dit pas qu'un titre a été écrit. Il faut qu'il en diffère.
  if (
    !filled(before.publishTitle) &&
    filled(after.publishTitle) &&
    after.publishTitle.trim() !== before.title.trim()
  ) {
    signals.push('title');
  }
  if (!filled(before.publishDescription) && filled(after.publishDescription)) {
    signals.push('description');
  }
  const beforeTags = filled(before.publishTags) || filled(before.publishHashtags);
  const afterTags = filled(after.publishTags) || filled(after.publishHashtags);
  if (!beforeTags && afterTags) signals.push('tags');
  if (before.paidPromotion === null && after.paidPromotion !== null) {
    signals.push('sponsorMention');
  }
  if (!before.videoId && after.videoId) signals.push('scheduled');

  const threshold = SCRIPT_WORDS[after.format] ?? SCRIPT_WORDS.video;
  if (scriptWords(before.script) < threshold && scriptWords(after.script) >= threshold) {
    signals.push('script');
  }
  if (!hasShotAngle(before.script) && hasShotAngle(after.script)) signals.push('shotAngles');
  if (!CTA_PRESET.test(before.script) && CTA_PRESET.test(after.script)) signals.push('cta');

  return signals;
};

/**
 * Les signaux d'une publication tirée d'une vidéo, au moment où une plateforme la met en
 * ligne. Le type se lit au titre que lui donne `prepare` (« Teaser vidéo — … ») : retouché
 * au point de ne plus commencer ainsi, la publication ne coche rien, et c'est accepté.
 */
export const postDraftSignals = (
  title: string,
  platform: string,
  instagramTrial: boolean,
): AutoTodoSignal[] => {
  const signals: AutoTodoSignal[] = [];
  const normalized = normalizeLabel(title);
  if (normalized.startsWith('teaser')) signals.push('teaser');
  if (normalized.startsWith('insert produit')) signals.push('productInsert');
  if (normalized.startsWith('insert sponso')) signals.push('sponsorInsert');
  if (instagramTrial && platform === 'instagram') signals.push('trialReel');
  return signals;
};
