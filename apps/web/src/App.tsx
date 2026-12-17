import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VibeToaster } from 'vibe-design';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { FiltersProvider } from './presentation/hooks/useFilters.tsx';
import { PrivacyProvider } from './presentation/hooks/usePrivacy.tsx';
import { AppLayout } from './presentation/AppLayout.tsx';
import { DashboardPage } from './presentation/pages/DashboardPage.tsx';
import { TurnoverPage } from './presentation/pages/TurnoverPage.tsx';
import { ContentPage } from './presentation/pages/ContentPage.tsx';
import { LegalPage } from './presentation/pages/LegalPage.tsx';
import { SettingsPage } from './presentation/pages/SettingsPage.tsx';
import { ProductionPage } from './presentation/pages/ProductionPage.tsx';
import { PlanningPage } from './presentation/pages/PlanningPage.tsx';
import { InstagramPage } from './presentation/pages/InstagramPage.tsx';
import { TikTokPage } from './presentation/pages/TikTokPage.tsx';
import { DiscordPage } from './presentation/pages/DiscordPage.tsx';
import { AchievementsPage } from './presentation/pages/AchievementsPage.tsx';
import { ProductionDetailPage } from './presentation/pages/ProductionDetailPage.tsx';
import { ProductsPage } from './presentation/pages/ProductsPage.tsx';
import { SponsorsPage } from './presentation/pages/SponsorsPage.tsx';
import { AffiliationsPage } from './presentation/pages/AffiliationsPage.tsx';
import { CommentsPage } from './presentation/pages/CommentsPage.tsx';
import { ExternalAppPage } from './presentation/pages/ExternalAppPage.tsx';
import { LivePage } from './presentation/pages/LivePage.tsx';
import { ShortsPage } from './presentation/pages/ShortsPage.tsx';
import { ThumbnailsPage } from './presentation/pages/ThumbnailsPage.tsx';
import { MailsPage } from './presentation/pages/MailsPage.tsx';
import { BrandsPage } from './presentation/pages/BrandsPage.tsx';
import { BrainstormPage } from './presentation/pages/BrainstormPage.tsx';

/** `/partenariats?onglet=…` → l'écran qui a remplacé l'onglet. */
const LegacyPartnersRedirect = () => {
  const [params] = useSearchParams();
  const tab = params.get('onglet');
  const target =
    tab === 'sponsors'
      ? '/sponsors'
      : tab === 'plateformes'
        ? '/affiliations?onglet=plateformes'
        : '/produits';
  return <Navigate to={target} replace />;
};

/** `/publications?…` → `/shorts?…` : les liens d'une fiche de vidéo y gardent leur cible. */
const LegacyPublicationsRedirect = () => {
  const [params] = useSearchParams();
  const query = params.toString();
  return <Navigate to={`/shorts${query ? `?${query}` : ''}`} replace />;
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Les données viennent d'une collecte horaire : un refetch au moindre focus
      // n'apporterait rien et ferait clignoter les graphiques.
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export const App = () => (
  <QueryClientProvider client={queryClient}>
    <FiltersProvider>
      {/* La confidentialité enveloppe toute l'application : cocher une case dans les
          réglages doit masquer les montants du dashboard sans recharger la page. */}
      <PrivacyProvider>
        <BrowserRouter>
          <Routes>
            {/* Plein écran, hors du cadre : on y parle à Claude, la page s'ouvre dans un onglet. */}
            <Route path="production/:id/brainstorming" element={<BrainstormPage />} />
            <Route element={<AppLayout />}>
              <Route index element={<DashboardPage />} />
              {/* Anciennes adresses du tableau de bord : un lien gardé ne casse pas. */}
              <Route path="tableau-de-bord" element={<Navigate to="/" replace />} />
              <Route path="dashboard" element={<Navigate to="/" replace />} />
              <Route path="youtube" element={<ContentPage />} />
              <Route path="contenu" element={<Navigate to="/youtube" replace />} />
              <Route path="instagram" element={<InstagramPage />} />
              <Route path="tiktok" element={<TikTokPage />} />
              <Route path="discord" element={<DiscordPage />} />
              <Route path="achievements" element={<AchievementsPage />} />
              <Route path="commentaires" element={<CommentsPage />} />
              <Route path="planning" element={<PlanningPage />} />
              <Route path="production" element={<ProductionPage format="video" />} />
              {/* « Shorts & Réels » a été retiré du menu : les formats courts se préparent
                  dans Publications. L'ancienne adresse ramène à la file des vidéos. */}
              {/* « Publications » est devenu « Shorts » : l'ancienne adresse garde ses paramètres. */}
              <Route path="shorts" element={<ShortsPage />} />
              <Route path="publications" element={<LegacyPublicationsRedirect />} />
              <Route path="directs" element={<LivePage />} />
              <Route path="miniatures" element={<ThumbnailsPage />} />
              <Route path="publish" element={<Navigate to="/shorts" replace />} />
              <Route path="production/:id" element={<ProductionDetailPage />} />
              <Route path="produits" element={<ProductsPage />} />
              <Route path="sponsors" element={<SponsorsPage />} />
              <Route path="affiliations" element={<AffiliationsPage />} />
              {/* « Plateformes » est devenu le second onglet d'« Affiliations » : l'ancienne
                  adresse mène au bon onglet, pour les signets. */}
              <Route
                path="plateformes"
                element={<Navigate to="/affiliations?onglet=plateformes" replace />}
              />
              {/* Les trois onglets des partenariats sont devenus trois écrans : l'ancienne
                  adresse mène au bon, pour les signets. */}
              <Route path="partenariats" element={<LegacyPartnersRedirect />} />
              <Route path="chiffre-affaires" element={<TurnoverPage />} />
              <Route path="legal" element={<LegalPage />} />
              <Route path="mails" element={<MailsPage />} />
              <Route path="marques" element={<BrandsPage />} />
              <Route path="apps/:id" element={<ExternalAppPage />} />
              {/* Revenus et dépenses sont désormais deux onglets du chiffre d'affaires.
                Les anciennes adresses mènent au bon onglet, pour les signets. */}
              <Route
                path="revenus"
                element={<Navigate to="/chiffre-affaires?onglet=revenus" replace />}
              />
              <Route
                path="depenses"
                element={<Navigate to="/chiffre-affaires?onglet=depenses" replace />}
              />
              <Route
                path="taxes"
                element={<Navigate to="/chiffre-affaires?onglet=depenses" replace />}
              />
              {/* Les dépenses récurrentes se gèrent désormais directement dans l'onglet
                Dépenses, plus dans les paramètres. */}
              <Route
                path="abonnements"
                element={<Navigate to="/chiffre-affaires?onglet=depenses" replace />}
              />
              {/* Tous les réglages vivent dans un seul écran à onglets : on configure
                rarement une seule chose. Les anciennes adresses mènent au bon onglet. */}
              <Route path="parametres" element={<SettingsPage />} />
              <Route
                path="chaines"
                element={<Navigate to="/parametres?onglet=youtube" replace />}
              />
              <Route
                path="categories"
                element={<Navigate to="/parametres?onglet=chiffre-affaires" replace />}
              />
              <Route path="etapes" element={<Navigate to="/parametres?onglet=etapes" replace />} />
              <Route
                path="societe"
                element={<Navigate to="/parametres?onglet=societe" replace />}
              />
              <Route
                path="horaires"
                element={<Navigate to="/parametres?onglet=planning" replace />}
              />
              <Route
                path="comptes-instagram"
                element={<Navigate to="/parametres?onglet=instagram" replace />}
              />
            </Route>
          </Routes>
        </BrowserRouter>
        <VibeToaster />
      </PrivacyProvider>
    </FiltersProvider>
  </QueryClientProvider>
);
