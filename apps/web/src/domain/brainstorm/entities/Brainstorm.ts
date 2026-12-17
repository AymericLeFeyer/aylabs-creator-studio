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
