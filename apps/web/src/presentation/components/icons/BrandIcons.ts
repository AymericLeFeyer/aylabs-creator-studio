import { createLucideIcon } from 'lucide-react';

/*
 * Les logos YouTube et Instagram, au trait, comme les icônes Lucide. Lucide 1 n'embarque
 * plus aucun logo de marque : ce sont les tracés qu'il fournissait avant, repris tels quels
 * pour que le menu, les réglages et les tuiles gardent les mêmes icônes.
 */
export const Youtube = createLucideIcon('youtube', [
  [
    'path',
    {
      d: 'M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17',
      key: 'yt-frame',
    },
  ],
  ['path', { d: 'm10 15 5-3-5-3z', key: 'yt-play' }],
]);

export const Instagram = createLucideIcon('instagram', [
  ['rect', { width: '20', height: '20', x: '2', y: '2', rx: '5', ry: '5', key: 'ig-frame' }],
  ['path', { d: 'M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z', key: 'ig-lens' }],
  ['line', { x1: '17.5', x2: '17.51', y1: '6.5', y2: '6.5', key: 'ig-dot' }],
]);
