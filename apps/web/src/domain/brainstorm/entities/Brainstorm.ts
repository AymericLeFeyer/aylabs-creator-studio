/**
 * Le brainstorming d'une vidéo, mené avec Claude Code sur le Mac (relais `aylabs-scripts`,
 * connecté au studio — voir `RelayHub` côté API).
 * Rien de tout ça n'est en base : la conversation et le tableau vivent dans le dossier de la
 * vidéo, côté Mac. Seul le script final rejoint la production, par le bouton d'envoi.
 */

/** Les fichiers que Claude tient à jour pendant la discussion. */
export interface BrainstormBoard {
  'brainstorm.md': string;
  'script.md': string;
  /** Liens et noms donnés par Aymeric (onglet Références), lus et résumés par Claude. */
  'references.md': string;
}

export interface BrainstormMessage {
  role: 'user' | 'assistant';
  text: string;
  at?: string;
}

export interface BrainstormState {
  /** Dossier de la vidéo sous `videos/`, `null` avant le premier message. */
  dir: string | null;
  /** Un tour est déjà en cours (onglet rouvert pendant que Claude écrivait). */
  busy: boolean;
  history: BrainstormMessage[];
  board: BrainstormBoard;
}

/** `GET /api/relay/status` : le relais du Mac est-il branché sur le studio ? */
export interface RelayStatus {
  connected: boolean;
  since: string | null;
  lastSeenAt: string | null;
  info: { claude?: string; whisper?: string; host?: string };
}

/** Ce que la page envoie au relais pour situer la vidéo. */
export interface BrainstormProduction {
  id: string;
  title: string;
  channelName: string | null;
  plannedDate: string | null;
  format: string;
}

export const EMPTY_BOARD: BrainstormBoard = {
  'brainstorm.md': '',
  'script.md': '',
  'references.md': '',
};

/** Un relais plus ancien ne renvoie pas tous les fichiers : on complète. */
export const withDefaults = (board: Partial<BrainstormBoard> | undefined): BrainstormBoard => ({
  ...EMPTY_BOARD,
  ...board,
});

/**
 * Dans l'éditeur du studio, une ligne est un paragraphe. En markdown, deux lignes qui se
 * suivent fusionnent : « *Plan : …* » et la phrase dite finiraient dans le même `<p>`. On
 * sépare donc toute ligne de texte de la suivante — listes, titres et citations exceptés.
 */
export const paragraphPerLine = (markdown: string): string => {
  const isBlock = (line: string) => /^\s*([-*+]\s|\d+[.)]\s|#|>|\||```)/.test(line);
  const lines = markdown.split('\n');
  return lines
    .map((line, i) => {
      const next = lines[i + 1];
      const split = line.trim() && next?.trim() && !(isBlock(line) && isBlock(next));
      return split ? `${line}\n` : line;
    })
    .join('\n');
};

export interface AngleRef {
  id: string;
  label: string;
  color: string;
}

const ANGLE_MARKER = /\{\{([^{}\n]*)\}\}/g;

/**
 * Les balises `{{Nom de l'angle}}` que Claude pose dans script.md deviennent les marques
 * `shotAngle` de l'éditeur (`span[data-shot-angle]`, libellé et couleur compris).
 *
 * Une balise vaut **jusqu'à la suivante**, même sur plusieurs paragraphes : c'est comme ça
 * qu'on tourne (on ne change pas de décor à chaque phrase). Chaque morceau de texte est
 * enveloppé là où il est, donc un passage en gras garde son gras. Les titres ne sont jamais
 * marqués. Un nom inconnu du studio efface la balise sans rien poser.
 */
export const applyShotAngles = (html: string, angles: readonly AngleRef[]): string => {
  if (!html.includes('{{')) return html;
  const byLabel = new Map(angles.map((angle) => [angle.label.trim().toLowerCase(), angle]));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);

  let current: AngleRef | null = null;
  const wrap = (text: string): Node => {
    if (!current || !text.trim()) return doc.createTextNode(text);
    const span = doc.createElement('span');
    span.setAttribute('data-shot-angle', current.id);
    span.setAttribute('data-shot-label', current.label);
    span.setAttribute('data-shot-color', current.color);
    span.setAttribute('style', `--shot-color: ${current.color}`);
    span.textContent = text;
    return span;
  };

  for (const node of texts) {
    const value = node.data;
    const heading = node.parentElement?.closest('h1, h2, h3, h4, h5, h6');
    const parts: Node[] = [];
    let last = 0;
    for (const match of value.matchAll(ANGLE_MARKER)) {
      const before = value.slice(last, match.index ?? 0);
      if (before) parts.push(heading ? doc.createTextNode(before) : wrap(before));
      current = byLabel.get((match[1] ?? '').trim().toLowerCase()) ?? null;
      last = (match.index ?? 0) + match[0].length;
    }
    const rest = last > 0 ? value.slice(last).replace(/^ +/, '') : value;
    if (rest) parts.push(heading ? doc.createTextNode(rest) : wrap(rest));
    if (last === 0 && parts[0]?.nodeType === Node.TEXT_NODE) continue;
    node.replaceWith(...parts);
  }
  return doc.body.innerHTML;
};
