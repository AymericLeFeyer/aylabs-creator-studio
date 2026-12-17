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
 * qu'on tourne (on ne change pas de décor à chaque phrase). Dans un paragraphe, tout ce qui
 * suit la balise — gras et italique compris — tient dans **un seul** passage coloré, sinon
 * l'étiquette de l'angle se répéterait à chaque mot en gras. Les titres ne sont jamais
 * marqués. Un nom inconnu du studio efface la balise sans rien poser.
 */
export const applyShotAngles = (html: string, angles: readonly AngleRef[]): string => {
  if (!html.includes('{{')) return html;
  const byLabel = new Map(angles.map((angle) => [angle.label.trim().toLowerCase(), angle]));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let current: AngleRef | null = null;

  /** Retire les balises d'un morceau de texte et rend les morceaux, angle par angle. */
  const split = (text: string): Array<string | AngleRef | null> => {
    const out: Array<string | AngleRef | null> = [];
    let last = 0;
    for (const match of text.matchAll(ANGLE_MARKER)) {
      const index = match.index ?? 0;
      if (index > last) out.push(text.slice(last, index));
      out.push(byLabel.get((match[1] ?? '').trim().toLowerCase()) ?? null);
      last = index + match[0].length;
      if (text[last] === ' ') last += 1;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };

  const blocks = doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6');
  for (const block of blocks) {
    if (block.tagName !== 'P') {
      // Un titre : la balise compte pour la suite, mais le titre lui-même reste nu.
      for (const piece of split(block.textContent ?? ''))
        if (typeof piece !== 'string') current = piece;
      if (block.textContent?.includes('{{'))
        block.textContent = block.textContent.replace(ANGLE_MARKER, '').trim();
      continue;
    }
    // Une indication de tournage (« *Plan : …* », tout en italique) n'est pas dite : pas d'angle.
    const indication = [...block.childNodes].every(
      (node) => node.nodeName === 'EM' || !node.textContent?.trim(),
    );
    if (indication && !block.textContent?.includes('{{')) continue;
    const runs: Array<{ angle: AngleRef | null; nodes: Node[] }> = [{ angle: current, nodes: [] }];
    const push = (node: Node) => runs[runs.length - 1]!.nodes.push(node);
    for (const child of [...block.childNodes]) {
      if (!child.textContent?.includes('{{')) {
        push(child);
      } else if (child.nodeType === Node.TEXT_NODE) {
        for (const piece of split(child.textContent)) {
          if (typeof piece === 'string') push(doc.createTextNode(piece));
          else runs.push({ angle: (current = piece), nodes: [] });
        }
      } else {
        // Balise cachée dans un gras ou un lien : on la retire, elle vaut après l'élément.
        let next: AngleRef | null | undefined;
        const walker = doc.createTreeWalker(child, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node as Text;
          for (const piece of split(text.data)) if (typeof piece !== 'string') next = piece;
          text.data = text.data.replace(ANGLE_MARKER, '');
        }
        push(child);
        if (next !== undefined) runs.push({ angle: (current = next), nodes: [] });
      }
    }
    block.replaceChildren(
      ...runs.flatMap(({ angle, nodes }) => {
        if (!angle || !nodes.some((node) => node.textContent?.trim())) return nodes;
        const span = doc.createElement('span');
        span.setAttribute('data-shot-angle', angle.id);
        span.setAttribute('data-shot-label', angle.label);
        span.setAttribute('data-shot-color', angle.color);
        span.setAttribute('style', `--shot-color: ${angle.color}`);
        span.append(...nodes);
        return [span];
      }),
    );
  }
  return doc.body.innerHTML;
};
