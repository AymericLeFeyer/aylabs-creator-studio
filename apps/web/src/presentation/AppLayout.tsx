import { useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, matchPath, useLocation } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { AppShell, type NavItem as ShellItem } from 'vibe-design';
import { DEFAULT_MOBILE_NAV, resolveMobileNav, type NavItem } from './navigation.ts';
import { usePreferences } from './hooks/usePreferences.ts';
import { useNavSections } from './hooks/useNavSections.ts';
import { FiltersBar } from './components/FiltersBar.tsx';
import { RunningTimerBar } from './components/production/RunningTimerBar.tsx';
import { CollectAction } from './components/filters/CollectAction.tsx';
import { FiltersSheet } from './components/filters/FiltersSheet.tsx';
import { AppBarProvider } from './hooks/useAppBar.tsx';
import { useNavBadges } from './hooks/useNavBadges.ts';
import { NavBadgePill } from './components/NavBadgePill.tsx';
import { SyncSources } from './components/shell/SyncSources.tsx';
import type { NavBadge } from './navBadges.ts';
import { useProduction } from '../application/production/usecases/useProductions.ts';
import { FORMAT_ROUTES } from '../domain/production/entities/Production.ts';
import { useBranding } from '../application/branding/usecases/useBranding.ts';
import {
  brandingIconUrl,
  DEFAULT_APP_NAME,
  DEFAULT_LOGO_URL,
} from '../domain/branding/entities/Branding.ts';
import { applyBranding } from './branding/applyBranding.ts';
import { cn } from '../shared/cn.ts';

/**
 * Routes sans barre de filtres : configurer une chaîne ou une catégorie ne dépend ni
 * d'une période ni d'une sélection de chaînes. Le module de production non plus — une
 * vidéo à écrire n'appartient à aucune fenêtre de temps —, et le tableau légal a sa
 * propre maille, le mois.
 */
const ROUTES_WITHOUT_FILTERS = [
  '/parametres',
  '/commentaires',
  '/planning',
  '/production',
  '/miniatures',
  '/shorts',
  '/directs',
  '/produits',
  '/sponsors',
  '/affiliations',
  '/discord',
  // Des paliers de toute une vie : aucune période ne s'y applique.
  '/achievements',
  '/legal',
  // Une boîte mail se lit en entier : aucune période ni chaîne n'y pilote quoi que ce soit.
  '/mails',
  // Un carnet de contacts n'a pas de période.
  '/marques',
  // Une app embarquée a sa propre interface : une barre de période au-dessus d'elle ne
  // piloterait rien.
  '/apps',
];

/**
 * Le libellé d'une entrée avec sa pastille (« 3 », point orange…). `AppShell` de Vibe Design
 * type le libellé en texte, mais l'affiche tel quel dans la barre latérale et le menu
 * « Plus » : la pastille y suit le libellé, comme avant. La barre du bas garde le libellé
 * court, en texte.
 */
const withBadge = (item: NavItem, badge: NavBadge | undefined): ShellItem['label'] =>
  (badge ? (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <NavBadgePill badge={badge} />
    </span>
  ) : (
    item.label
  )) as unknown as ShellItem['label'];

/**
 * La coquille de l'application : `AppShell` de Vibe Design (barre latérale, en-tête et barre
 * du bas sur téléphone), nourri par le menu du studio.
 *
 * - Le menu suit l'ordre des familles (Production, Admin, Audience, Revenus), applications
 *   externes, TikTok et Discord compris, chacune sous son sous-titre (`NavItem.group`) ;
 *   Paramètres se range en bas.
 * - La barre du bas garde les entrées choisies dans Paramètres → Général
 *   (`preferences.mobileNav`) ; toutes les autres passent dans le menu « Plus ».
 * - Les pastilles du menu (alertes de production, mails non lus…) suivent les libellés.
 * - En bas de la barre latérale, l'état des synchronisations (`SyncSources`).
 * - Au-dessus de chaque écran : le chronomètre en cours, puis la barre de filtres (période,
 *   chaînes, pas) là où elle a un sens. Sur téléphone, les filtres et la collecte passent
 *   dans l'en-tête, avec les actions que l'écran y dépose (`AppBarActions`).
 */
export const AppLayout = () => {
  /**
   * Le conteneur des actions de l'en-tête mobile. Une `ref` de callback plutôt qu'un
   * `useRef` : les pages y portent leur contenu par un portail, qui a besoin d'un nœud rendu.
   */
  const [actionsNode, setActionsNode] = useState<HTMLDivElement | null>(null);
  /** Même mécanique, dans la barre de filtres au large (`FilterBarActions`). */
  const [filterActionsNode, setFilterActionsNode] = useState<HTMLDivElement | null>(null);
  const { preferences } = usePreferences();
  const location = useLocation();
  const badges = useNavBadges();

  /** Le nom et le logo (Paramètres → Personnalisation), reportés sur l'onglet et les icônes. */
  const { data: branding } = useBranding();
  const appName = branding?.displayName ?? DEFAULT_APP_NAME;
  useEffect(() => applyBranding(branding), [branding]);
  const logoUrl = branding?.logoVersion ? brandingIconUrl(branding, 'icon-192') : DEFAULT_LOGO_URL;

  /*
   * La fiche d'une vidéo vit à `/production/:id`, quel que soit son format : sur la fiche
   * d'un short, « Vidéos » ne doit pas s'allumer. Son entrée passe alors en `end`.
   */
  const detailId = matchPath('/production/:id', location.pathname)?.params.id;
  const { data: detail } = useProduction(detailId);
  const detailRoute = detailId && detail ? FORMAT_ROUTES[detail.format] : null;

  const { sections } = useNavSections();
  const nav = useMemo<ShellItem[]>(() => {
    const bar = new Set(
      resolveMobileNav(preferences.mobileNav, sections, DEFAULT_MOBILE_NAV).map((item) => item.to),
    );
    // Chaque entrée porte le titre de sa famille (Production, Admin, Audience, Revenus) :
    // Vibe Design l'affiche en sous-titre devant la première entrée de la famille, dans la
    // barre latérale et le menu « Plus ». L'entrée de tête (sans famille) n'en a pas.
    const items: ShellItem[] = sections.flatMap((section) =>
      section.items.map((item) => ({
        to: item.to,
        label: withBadge(item, badges[item.to]),
        short: item.short ?? item.label,
        icon: item.icon,
        end: item.end || (item.to === '/production' && detailRoute === '/shorts'),
        mobile: bar.has(item.to) ? ('bar' as const) : ('more' as const),
        group: section.label ?? undefined,
      })),
    );
    // Paramètres se range en bas de la barre latérale (`bottom`), quelle que soit sa place ici.
    // Dans le menu « Plus », qui suit l'ordre de la liste, il rejoint les entrées sans famille
    // de tête : posé en dernier, il apparaîtrait sous le sous-titre de la dernière famille.
    const head = items.findIndex((item) => item.group !== undefined);
    items.splice(head === -1 ? items.length : head, 0, {
      to: '/parametres',
      label: withBadge(
        { to: '/parametres', label: 'Paramètres', icon: Settings, end: false },
        badges['/parametres'],
      ),
      short: 'Paramètres',
      icon: Settings,
      bottom: true,
      mobile: bar.has('/parametres') ? 'bar' : 'more',
    });
    return items;
  }, [sections, preferences.mobileNav, badges, detailRoute]);

  const showFilters = !ROUTES_WITHOUT_FILTERS.some((route) => location.pathname.startsWith(route));

  /*
   * `--app-header` : ce qui colle en haut de l'écran (en-tête mobile de Vibe Design, puis la
   * barre des filtres et du chronomètre). Les barres qui veulent s'arrêter **sous** lui en
   * défilant (celle de l'éditeur de script) le lisent. Posée par un `ResizeObserver`
   * directement sur le style, sans état React.
   */
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = topRef.current;
    if (!top) return;
    const root = document.documentElement;
    const shellHeader = () =>
      [...document.querySelectorAll('header')].find(
        (element) => getComputedStyle(element).position === 'sticky',
      ) ?? null;
    const apply = () => {
      const header = shellHeader();
      const headerHeight = header && header.offsetParent !== null ? header.offsetHeight : 0;
      root.style.setProperty('--shell-header', `${headerHeight}px`);
      root.style.setProperty('--app-header', `${headerHeight + top.offsetHeight}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(top);
    const header = shellHeader();
    if (header) observer.observe(header);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, []);

  return (
    <AppShell
      brand={{ name: appName, tagline: 'Studio de créateur', icon: logoUrl }}
      nav={nav}
      sidebar={<SyncSources />}
      actions={
        <>
          <div ref={setActionsNode} className="flex shrink-0 items-center gap-0.5" />
          {showFilters && <FiltersSheet />}
          {showFilters && <CollectAction compact />}
        </>
      }
      more={<SyncSources />}
    >
      <div
        ref={topRef}
        className={cn(
          'sticky z-20 -mx-3 mb-4 space-y-2 bg-bg/85 px-3 backdrop-blur empty:mb-0 md:-mx-8 md:px-8',
          'top-[var(--shell-header,0px)] md:top-0',
          showFilters && 'md:pt-2',
        )}
      >
        <RunningTimerBar />
        {showFilters && (
          <div className="hidden border-b border-line md:block">
            <FiltersBar actionsRef={setFilterActionsNode} />
          </div>
        )}
      </div>
      <AppBarProvider node={actionsNode} filterNode={filterActionsNode}>
        <Outlet />
      </AppBarProvider>
    </AppShell>
  );
};
