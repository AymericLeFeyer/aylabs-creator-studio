const MAX_SIDE = 1536;

const load = (src: string, name: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`« ${name} » n’est pas une image lisible.`));
    image.src = src;
  });

const loadFile = async (file: File): Promise<HTMLImageElement> => {
  const url = URL.createObjectURL(file);
  try {
    return await load(url, file.name);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Réduit une image avant l'envoi : une photo de téléphone pèse dix fois ce qu'OpenAI en
 * utilise. WebP garde la transparence d'un détourage ; Safari, qui ne sait pas en écrire,
 * retombe tout seul sur du PNG, et l'API lit le vrai type dans les octets.
 */
const shrink = (image: HTMLImageElement): string => {
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Ce navigateur ne sait pas préparer l’image.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.9);
};

export const prepareImage = async (file: File): Promise<string> => shrink(await loadFile(file));

/** Même préparation pour une image téléchargée par l'API (`data:` URL). */
export const prepareDataUrl = async (dataUrl: string, name: string): Promise<string> =>
  shrink(await load(dataUrl, name));

/** La limite de YouTube pour une miniature. */
const FINAL_MAX_BYTES = 2 * 1024 ** 2;
/** Le grand côté d'une miniature finale : 1920, au-delà YouTube réduit lui-même. */
const FINAL_MAX_SIDE = 1920;

/**
 * Prépare une miniature **finale** importée : JPEG (YouTube refuse le WebP), 1920 px de
 * grand côté au plus, sous 2 Mo (la qualité baisse jusqu'à y tenir). Le format se lit à
 * l'orientation de l'image.
 */
export const prepareFinalThumbnail = async (
  file: File,
): Promise<{ image: string; format: '16:9' | '9:16' }> => {
  const image = await loadFile(file);
  const format = image.naturalHeight > image.naturalWidth ? '9:16' : '16:9';
  const scale = Math.min(1, FINAL_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Ce navigateur ne sait pas préparer l’image.');
  // Fond blanc : un PNG transparent passé en JPEG sortirait sur du noir.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.92, 0.85, 0.75, 0.65, 0.5]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    // 4 caractères de base64 pour 3 octets.
    if (((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4 <= FINAL_MAX_BYTES) {
      return { image: dataUrl, format };
    }
  }
  throw new Error('Image trop lourde : même compressée, elle dépasse les 2 Mo de YouTube.');
};
