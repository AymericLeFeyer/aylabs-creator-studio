# Aylabs Creator Studio

> Dernière mise à jour : 2026-12-20

Suivi des statistiques de créateur dans le temps : vues, abonnés, argent gagné — multi-chaînes, avec vue par chaîne et vue cumulée. **Et le pilotage de la production** : calendrier des vidéos, scripts, créneaux de travail, produits reçus et sponsos, dont l'argent rejoint la comptabilité sans ressaisie. **Et la boîte mail** (Admin → Mails), tenue par la Secrétaire du QG AyLabs (IA locale du Mac, `QgSecretaryClient` → `POST QG_URL/api/agent/secretaire`, clé `QG_AGENT_TOKEN`) qui propose — jamais n'envoie. Plus aucun fournisseur cloud pour les mails : `mail_reply` / `mail_analysis` ont quitté `AI_TASKS`. **Et un serveur MCP** (`/api/mcp`) pour piloter tout ça depuis un assistant. **Et le brainstorming à la voix** : écrire un script avec Claude et Whisper, qui tournent sur le Mac et s'y branchent par `/api/relay`. **Et la mise en ligne des shorts** (Production → Shorts) : titre, vidéo, heure, puis départ automatique sur YouTube, Instagram et TikTok.

## Stack

| Élément    | Choix                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------- |
| Monorepo   | npm workspaces (`apps/*`)                                                                                        |
| API        | Node 24 + Express 5 + TypeScript **exécuté nativement** (type stripping)                                         |
| Base       | SQLite via `node:sqlite` (module natif, aucune dépendance à compiler)                                            |
| Front      | React 19 + Vite 6 + TypeScript strict                                                                            |
| Design     | **Vibe Design 1.6.0 + Tailwind v4** — seul design system du projet (voir « Interface »), ne pas en mêler d'autre |
| Graphiques | Recharts 3                                                                                                       |
| Éditeur    | **TipTap 3** (ProseMirror) — scripts en WYSIWYG. Chunk isolé **et** chargé en `lazy`                             |
| Mails      | `imapflow` (IMAP), `nodemailer` (SMTP), `mailparser` — JS pur, rien à compiler                                   |
| IA         | Claude via `@anthropic-ai/sdk` ou GPT via l'API Responses d'OpenAI                                               |
| MCP        | `@modelcontextprotocol/sdk`, Streamable HTTP sans session, dans l'API                                            |
| Stockage   | `@aws-sdk/client-s3` + presigner : dépôt éphémère des Reels (R2), liens signés                                   |
| Données    | TanStack Query 5                                                                                                 |
| PWA        | Manifeste + service worker **écrits à la main**, aucune dépendance de build                                      |
| CI/CD      | GitHub Actions → images GHCR → stack Portainer sur VPS                                                           |

### Commandes

```bash
npm install
npm run dev            # API (3001) + front (5173) en parallèle
npm run dev:api        # API seule
npm run dev:web        # front seul
npm run build          # typecheck API + build front
npm run typecheck
npm run format         # prettier --write (la CI vérifie le format)
```

## Contraintes structurantes (à ne pas casser)

### 1. L'API tourne en TypeScript non compilé

Node 24 efface les types à la volée. Il n'y a **aucune étape de build** côté API, ce qui simplifie le Dockerfile. En contrepartie, `erasableSyntaxOnly: true` est actif et interdit :

- les **parameter properties** (`constructor(private readonly db: X) {}`) → déclarer le champ puis l'assigner ;
- les `enum` → utiliser des unions de littéraux (`type Mode = 'a' | 'b'`) ;
- les `namespace`.

Les imports relatifs portent l'extension `.ts` (obligatoire pour Node).

### 2. Les montants sont des entiers en centimes

`amount_cents` partout en base et dans le domaine. Les flottants fausseraient les cumuls annuels. Le front reçoit des centimes et divise par 100 à l'affichage (`shared/format.ts`). Les endpoints d'écriture acceptent `amount` **en euros** et le convertissent (schéma zod `validation.ts`).

### 3. Flux vs cumuls : deux natures de données qui ne s'agrègent pas pareil

| Table               | Nature | Agrégation                                                 |
| ------------------- | ------ | ---------------------------------------------------------- |
| `daily_metrics`     | FLUX   | se somment dans le bucket **et** entre chaînes             |
| `channel_snapshots` | CUMUL  | dernière valeur connue du bucket, puis somme entre chaînes |

Sommer des `subscribers` de deux jours n'a aucun sens. `GetAnalytics.applyCumulativeTotals()` reporte la dernière valeur connue (forward-fill) pour qu'un jour sans collecte ne fasse pas plonger la courbe à zéro.

### 4. AdSense n'est pas une entrée de revenu

Les revenus AdSense vivent dans `daily_metrics.estimated_revenue_cents`, alimentés par YouTube Analytics. La catégorie `adsense` porte `is_auto = 1` et **refuse toute saisie manuelle** (`SqliteRevenueEntryRepository.assertNotAutoCategory`), sinon le même euro serait compté deux fois. `GetAnalytics.buildCategoryBreakdown()` réinjecte AdSense dans la répartition depuis les métriques, et `buildSeries()` le rattache à la catégorie auto dans `revenueByCategory` pour que le graphique le colore comme les autres.

### 5. Cash vs en nature

`categories.nature` vaut `cash` ou `in_kind`. Elle ne concerne que les revenus : une dépense sort toujours du compte.

- `cash` : l'argent arrive sur le compte (AdSense, affiliation, sponsors).
- `in_kind` : produits offerts valorisés en €. Comptent dans ce qui est « gagné », jamais dans le cash, jamais taxés.

**Le domaine dit `in_kind`, l'interface dit « Produits reçus ».** Le libellé vit à un seul endroit, `NATURE_LABELS` (`apps/web/src/domain/category/entities/Category.ts`) : le renommer là suffit, et rien en base ni dans le contrat d'API ne bouge.

L'API expose les composantes **brutes** (`adsenseCents`, `manualCashCents`, `inKindCents`, `expenseCents`) et ne calcule ni CA ni bénéfice : c'est le consommateur qui compose, pour qu'il n'existe qu'une seule règle. Voir `domain/analytics/services/revenueMath.ts`, dupliqué à l'identique côté API et côté front.

```
CA        = adsense + manualCash + (includeInKind ? inKind : 0)
Bénéfice  = CA - dépenses
```

### 6. Un revenu généré n'a qu'un seul point d'écriture

Un produit passé à `received` et une sponso passée à `paid` **créent** l'entrée de revenu
correspondante (`produits` en nature, `sponsors` en cash) et la gardent liée par
`revenue_entry_id`. `revenue_entries.origin` (`manual` | `product` | `sponsorship`)
porte la trace, et `SqliteRevenueEntryRepository.update/delete` refuse en **409** toute
entrée non `manual` : deux points d'écriture sur la même ligne la feraient diverger en
silence — le montant corrigé côté Revenus ne remonterait jamais dans la fiche produit.

Les use cases `ManageProducts` / `ManageSponsorships` sont les seuls à passer par
`updateLinked` / `deleteLinked`, qui contournent la garde. **Les routes ne parlent jamais
directement aux dépôts `products` / `sponsorships` / `productions`** : un chemin
d'écriture qui les court-circuiterait oublierait la synchronisation.

La règle tient en une phrase par côté, et chaque écriture y ramène l'entrée quel que soit
le chemin emprunté : _un produit `received` valorisé a une entrée de revenu, tous les
autres n'en ont pas_ ; _une sponso `paid` a une entrée de revenu cash, toutes les autres
n'en ont pas._

## Structure DDD

Les deux applications suivent la même découpe.

```
apps/api/src/
├── domain/          channel, metrics, category, revenue, expense, video, analytics,
│                    brand, production, product, sponsorship, idea, postDraft, legal, integration,
│                    todoApp, externalApp, dashboard, branding, achievement, goal, mail
│   └── <domaine>/{entities,repositories,services}    # repositories = interfaces seules
├── application/<domaine>/usecases/
├── infrastructure/
│   ├── db/          database.ts, migrations.ts, filters.ts
│   ├── <domaine>/repositories/                       # implémentations SQLite
│   ├── youtube/api/                                  # clients googleapis
│   └── scheduler/
├── presentation/    server.ts, routes/, middleware/, validation.ts, helpers.ts
└── shared/          dates, money, errors, id

apps/web/src/
├── domain/          types de contrat + calculs purs
├── application/<domaine>/usecases/   # hooks TanStack Query
├── infrastructure/  http/httpClient.ts + <domaine>/api/
├── presentation/    AppLayout (AppShell), pages/, components/, components/vibe/ (briques Vibe Design), hooks/
└── shared/          cn, format
```

Les types du front **dupliquent** le contrat de l'API plutôt que de passer par un package partagé (un package imposerait une étape de build aux deux apps et à l'image Docker). **Toute évolution du contrat doit être répercutée des deux côtés.**

## Domaines

### `channel`

`Channel { id, name, platform, mode, externalId, handle, color, refreshToken, isArchived, exportEnabled }`

`exportEnabled` (migration 36, défaut `true`) ne pilote que `/api/export` : une chaîne
archivée en est de toute façon exclue, cette colonne permet d'en retirer une **active**
(une chaîne personnelle, par exemple) sans l'archiver dans le studio lui-même. Se règle
depuis Paramètres → API, dans la ligne YouTube dépliée — voir `integration`.

`mode` détermine ce qui est collectable :

| Mode     | Source                               | Données obtenues                                   |
| -------- | ------------------------------------ | -------------------------------------------------- |
| `public` | `YOUTUBE_API_KEY` (partagée)         | abonnés, vues totales, nb vidéos. **Aucun revenu** |
| `oauth`  | refresh token **propre à la chaîne** | historique jour par jour + revenus AdSense         |
| `manual` | —                                    | saisie à la main uniquement                        |

`toChannelView()` retire `refreshToken` et le remplace par `hasCredentials: boolean`. **Le token ne sort jamais de l'API.**

`ChannelRepository` : `findAll`, `findById`, `findByExternalId`, `create`, `update`, `delete`.

### `metrics`

- `DailyMetric` (flux) : `views, watchMinutes, averageViewDurationSec, subscribersGained/Lost, likes, comments, shares, estimatedRevenueCents, source`. Clé `(channelId, date)`.
- `ChannelSnapshot` (cumul) : `subscribers, totalViews, totalVideos`. Clé `(channelId, date)`, un seul par jour.

`source` ∈ `youtube_analytics` | `derived` | `manual`. **`manual` fait autorité** : la collecte ne l'écrase jamais.

### `category`

`Category { id, name, nature, scope, color, isAuto, isArchived, sortOrder }` — table `categories`, **commune aux revenus et aux dépenses**.

`scope` dit de quel côté du grand livre la catégorie a le droit d'exister :

| `scope`   | Utilisable en revenu | Utilisable en dépense | Exemple               |
| --------- | -------------------- | --------------------- | --------------------- |
| `revenue` | oui                  | non                   | Affiliation, Sponsors |
| `expense` | non                  | oui                   | Impôts, Matériel      |
| `both`    | oui                  | oui                   | du matériel revendu   |

`nature` (`cash` / `in_kind`) ne s'applique qu'aux revenus ; une catégorie de dépense pure la porte à `cash` sans que ça ne serve.

`GET /api/categories?scope=expense` renvoie les catégories `expense` **et** `both` : c'est ce qui permet aux deux formulaires de se servir dans le même référentiel sans proposer « Impôts » en revenu.

Gardes (toutes en 409) :

- un revenu dans une catégorie `expense` → refusé (`SqliteRevenueEntryRepository.assertAcceptsRevenue`) ;
- une dépense dans une catégorie `revenue` → refusé (`SqliteExpenseRepository.assertAcceptsExpense`) ;
- retirer un côté encore utilisé (passer `both` → `revenue` alors que des dépenses y sont rattachées) → refusé (`assertScopeStillFits`) ;
- `nature` et `scope` sont figés sur la catégorie auto (AdSense) ;
- suppression refusée si `isAuto` ou si des revenus **ou** des dépenses y sont rattachés.

Catégories créées au premier démarrage (`SeedDefaultCategories`, identifiants fixes) : `adsense` (revenue, cash, auto), `affiliation`, `sponsors` (revenue, cash), `produits` (revenue, **in_kind**), `impots`, `materiel`, `abonnements` (expense).

### `revenue`

`RevenueEntry { id, channelId, categoryId, videoId, date, amountCents, label, notes }` — `channelId: null` = revenu global, `videoId: null` = non imputé à une sortie. `RevenueEntryView` ajoute `videoTitle`.

### `expense`

`ExpenseEntry { id, channelId, categoryId, videoId, date, amountCents, label, notes }` — table `expense_entries`, ex-`tax_entries`. Montant **toujours positif** : c'est le calcul du bénéfice qui soustrait. Les impôts n'ont plus de statut à part, ils sont une catégorie de dépense parmi d'autres.

### `video`

`Video { id, channelId, externalId, title, publishedAt, date, thumbnailUrl, stats }` — table `videos`, clé unique `(channel_id, external_id)`. `VideoView` y ajoute `channelName` / `channelColor`.

`stats: { views, watchMinutes, subscribersGained, likes, comments, estimatedRevenueCents, updatedAt }` sont des **CUMULS depuis la sortie**, pas des flux : chaque collecte les remplace, ils ne s'additionnent jamais dans le temps et ne se recoupent pas avec `daily_metrics` (une vieille vidéo continue de faire des vues). `updatedAt` vaut `null` tant qu'aucune collecte n'a mesuré la vidéo — c'est ce qui distingue « 0 vue » de « pas encore mesuré », et le front affiche « — » dans ce cas.

La vidéo sert donc à trois choses : **repère temporel** (trait vertical au jour de sortie sur les graphiques d'argent et d'audience), **porte-clé** (les revenus et dépenses s'y rattachent par `video_id`) et **support de mesure** (tableau de performance par vidéo).

`VideoRepository` : `findAll`, `findAllWithChannel`, `findById`, `upsertMany` (titre/miniature, jamais les compteurs), `upsertStats` (compteurs seuls, **UPDATE sans INSERT** : une stat sans ligne de vidéo n'a nulle part où aller), `updateLiveStats`, `markMissing`, `findLatestDate`, `countByChannel`, `setHidden(id, hidden)`. `VideoFilter.hidden` : `false` écarte les vidéos masquées, `true` ne rend qu'elles, absent ne filtre pas ; `VideoFilter.ids` restreint à des identifiants.

**Une vidéo se masque de « Dernières sorties », et de là seulement** (`videos.hidden_at`,
migration 42 ; `Video.hiddenAt`). C'est un geste manuel (l'œil barré de `LatestVideoCard`) :
un Short, un direct ou une rediffusion n'ont rien à faire parmi « mes dix dernières
vidéos ». La liste est filtrée **côté API** (`GET /api/videos?hidden=false&limit=10`) pour
que la suivante prenne la place et qu'il en reste toujours dix. Rien d'autre ne lit le
drapeau : chiffres, repères, tableaux et sélecteurs de rattachement comptent toujours la
vidéo. Les masquées se relisent et se réaffichent par « Masquées » (`HiddenVideosDialog`,
`?hidden=true`, requête lancée à l'ouverture seulement).

Il **remplace le classement automatique Short / classique** (migrations 39 et 41, colonne
`is_short` supprimée par la 42) : ni la règle durée + ratio, ni les playlists `UUSH` /
`UULF` ne tenaient leurs promesses (`UUSH` plafonne à 200 vidéos, la règle se trompait sur
un Short de 3 min en 16:9), et la case « Afficher les Shorts » qui s'en servait a été
retirée. Ne pas le réintroduire sans une source que YouTube documente.

**Une vidéo retirée de YouTube est marquée, jamais supprimée** (`videos.deleted_at`,
migration 17). La supprimer emporterait tout ce qui s'y rattache : revenus et dépenses
détachés (`ON DELETE SET NULL`), production privée de sa sortie, relevés de
`video_stat_snapshots` partis en cascade. Le marquage garde l'argent là où il a été
gagné, et reste **réversible**.

`markMissing(channelId, since, presentExternalIds)` tourne après chaque `upsertMany` :
tout ce que YouTube ne renvoie plus **dans la fenêtre collectée** est marqué, et tout ce
qui réapparaît est démarqué. Trois garde-fous, chacun pour une raison précise :

- **borné à `since`** — la collecte ne remonte qu'à la dernière vidéo connue moins
  quelques jours ; comparer au-delà ferait passer tout l'historique antérieur pour
  supprimé ;
- **un lot vide ne marque rien** — une liste vide est bien plus souvent un quota épuisé
  ou une réponse tronquée qu'une chaîne entièrement effacée ;
- **le démarquage est automatique** — en mode `public`, la playlist « uploads » ne
  renvoie pas les vidéos **privées ou non listées** : une vidéo simplement masquée est
  indiscernable d'une vidéo effacée, et elle revient d'elle-même si elle repasse en public.

Le filtre `deleted_at IS NULL` vit dans le seul `buildWhere` du dépôt : toutes les
lectures en héritent (liste, compteurs de période, repères de graphique, performance par
vidéo), et `findLatestDate` l'applique aussi — une vidéo retirée ne doit pas servir de
point de reprise à la collecte suivante.

La collecte passe par la **playlist « uploads »** de la chaîne (`infrastructure/youtube/api/uploads.ts`, partagé par les deux clients) et non par `search.list` : 1 unité de quota par page de 50 contre 100 pour une recherche, et l'ordre antéchronologique garanti permet de s'arrêter dès qu'on dépasse la date voulue. Fonctionne en mode `public` (clé API) comme en mode `oauth` (`mine: true`). Les Shorts en font partie, YouTube ne les distingue pas à ce niveau — on les masque à la main de « Dernières sorties » (voir plus haut).

`CollectMetrics.collectVideos()` repart de la dernière vidéo connue moins 7 jours ; sans historique, il remonte `BACKFILL_DAYS`. Son échec est **avalé** (`console.warn`) : un repère d'affichage ne doit pas faire échouer une collecte de métriques déjà écrites. Le nombre de vidéos enregistrées revient dans `CollectResult.videosUpserted`.

`CollectMetrics.collectVideoStats()` rafraîchit ensuite les compteurs des vidéos sorties depuis `VIDEO_STATS_WINDOW_DAYS` (365). Son échec est avalé de la même façon, et le compte revient dans `CollectResult.videoStatsUpdated`. Deux sources selon le mode :

| Mode     | Appel                                                        | Ce qu'on obtient                                                    |
| -------- | ------------------------------------------------------------ | ------------------------------------------------------------------- |
| `oauth`  | `reports.query` `dimensions=video`, `filters=video==id1,id2` | vues, minutes, **abonnés gagnés**, likes, commentaires, **AdSense** |
| `public` | `videos.list` `part=statistics` (50 ids max par appel)       | vues, likes, commentaires. **Rien d'autre**                         |

La fenêtre Analytics part du jour de sortie de la plus ancienne vidéo du lot, pour qu'aucune vue ne soit tronquée. `filters=video==` plafonne à 500 identifiants : les lots font 200.

**Analytics a 2 à 3 jours de retard** : sur une vidéo du jour, il ne renvoie presque rien. En
mode `oauth`, chaque collecte pose donc les compteurs publics par-dessus (`overlayPublicStats`,
le plus élevé des deux pour vues, likes et commentaires).

**Le relevé en direct** (`RefreshLiveVideoStats`, `POST /api/videos/live`, outil MCP
`videos_live`) relit `videos.list` pour les dernières sorties non masquées, sans attendre la
collecte. 1 unité de quota par chaîne ; `useLatestVideos` le relance chaque minute tant que la
dernière vidéo a moins de 3 jours, toutes les 10 minutes sinon, jamais onglet caché. Il n'écrit
que `views`, `likes`, `comments` (`updateLiveStats`) et aucun relevé daté. **Le temps réel de
YouTube Studio (heures vues, abonnés, 48 h) n'est exposé par aucune API** : `LatestVideoCard`
affiche « — » tant que ces chiffres valent zéro, et l'heure du dernier relevé.

### `brand`

`Brand { id, name, website, contactName, contactEmail, color, notes, isArchived }` — table `brands`.

Référentiel **commun aux produits et aux sponsos** : sans identifiant partagé, « la marque qui me donne le plus » ne serait pas calculable (trois orthographes du même nom feraient trois lignes de classement). Suppression refusée en 409 dès qu'un produit ou une sponso s'y rattache — l'archivage est là pour ça.

**Écran Admin → Marques (`/marques`, `BrandsPage`)**, sorti des paramètres le 2026-11-03 :
liste à gauche (recherche sur les marques **et** le carnet — « jane » retrouve la marque de
Jane), fiche à droite (`?marque=`) : contacts, échanges (fils de mails rattachés, filtrés
au contact choisi), produits et sponsos. `/parametres?onglet=marques` redirige ici. Le
formulaire de marque (`BrandDialog`) ne porte plus le contact : `contactName` /
`contactEmail` restent en base et dans le contrat (reprises par la migration 61, encore lues
par la suggestion de marque par domaine), mais plus rien ne les écrit.

**Le carnet de contacts** — `BrandContact { id, brandId, email, name, role, phone, notes,
source, lastContactAt, hiddenAt }`, table `brand_contacts` (migration 61, `UNIQUE (brand_id,
email)`, adresse en minuscules, cascade sur la marque). `BrandContactView` y ajoute
`brandName` / `brandColor`. Port `BrandContactRepository` (`findAll({ brandId?, search? })`,
`findById`, `create(brandId, input)`, `update`, `hide`, `recordSeen(brandId, seen[])`).

- **Il se remplit tout seul** (`ManageBrandContacts.recordThread`, `source: 'mail'`) :
  rattacher un fil à une marque (route `PATCH /api/mails/threads/:id`), puis chaque relevé
  qui apporte un message dans un fil rattaché (`onThreadsChanged`, échec avalé). Expéditeur
  d'un message reçu, destinataires (À, Cc) d'un message envoyé, **mes adresses exclues**
  (`scope().mine`). `recordSeen` crée l'inconnu, complète un nom **vide** (un nom saisi
  l'emporte sur l'en-tête « Service presse ») et avance `lastContactAt`.
- **Retirer masque** (`hidden_at`), ne supprime pas : sinon le prochain relevé du fil le
  ferait revenir. `recordSeen` ne réaffiche jamais ; le **ressaisir à la main** le réaffiche
  (même adresse : 409 s'il est visible). La migration 61 a rempli le carnet depuis les fils
  déjà rattachés et depuis `brands.contact_email`.
- **Suggestion de marque d'un fil** (`MailThreadPanel`) : un interlocuteur connu du carnet
  d'abord (« contact connu »), sinon le domaine du site ou de `contactEmail`.

`color` est attribuée **en rotation** à la création quand elle n'est pas fournie (`DEFAULT_COLORS`, même mécanique que les chaînes) : une couleur par défaut unique rendrait les classements du dashboard illisibles, six barres grises ne se distinguant pas.

`stats(range, channelIds)` renvoie une `BrandStats` par marque : produits **reçus** sur la période (comptés à `received_at`), sponsos **encaissées** (comptées à `paid_at`), et `sponsorshipsPendingCents` — de l'argent promis, donc **hors période**, sinon une sponso signée sans échéance disparaîtrait du « à encaisser ». Les lignes sans marque sont regroupées sous `__none__` / « Sans marque » : les ignorer donnerait un classement dont la somme ne retombe pas sur les totaux. Trois lectures agrégées et non une jointure triple : les tables et les colonnes de date diffèrent, et une seule requête produirait un produit cartésien entre produits et sponsos.

### `production`

`Production { id, channelId, videoId, title, status, pausedReason, pausedAt, startDate, plannedDate, script, notes, sortOrder }` — table `productions`.

C'est **la vidéo avant sa publication**. Le jour de la sortie, elle se rattache à la ligne `videos` collectée sur YouTube (`video_id`, index unique partiel : une sortie n'appartient qu'à une production). Rien n'est supprimé à ce moment-là : elle quitte la file d'attente pour les terminées, script et créneaux intacts.

**`script` contient du HTML, plus du markdown** — même chose pour `sponsorships.script`.
La bascule est venue d'un besoin que le markdown ne sait pas exprimer : la **couleur**.
Surligner en rouge la phrase qu'on doit absolument dire n'a aucune syntaxe markdown, et
l'inventer aurait produit un dialecte qu'aucun autre outil ne relit.

La colonne n'a pas changé (`TEXT NOT NULL DEFAULT ''`) et **aucune migration n'a été
écrite** : les scripts déjà saisis sont convertis **à l'ouverture**
(`domain/production/services/script.ts`, `toEditorHtml`, via `marked`) et ne sont
réenregistrés en HTML qu'au premier enregistrement. Une migration aurait réécrit des
centaines de lignes en une transaction sans que personne ne puisse relire le résultat ;
une conversion à l'affichage se voit immédiatement, et un script qu'on n'ouvre jamais
reste tel qu'il a été écrit. La détection est une simple recherche de balise de bloc
(`HTML_BLOCK`) — un script markdown ne commence pas par `<p>`.

Deux reprises dans cette conversion, chacune pour ne pas perdre de sens : les **cases à
cocher** de GFM (`- [ ]`) deviennent une liste `data-type="taskList"`, sans quoi TipTap
effacerait la case et ne laisserait qu'une puce ; et l'extension **`TableKit` est
chargée** alors qu'aucun bouton ne pose de tableau, parce qu'un noeud dont l'extension
manque est **supprimé au parsing**, pas affiché en clair.

| `status`      | Sens                                                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `idea`        | notée, pas commencée                                                                                                              |
| `in_progress` | le travail est lancé                                                                                                              |
| `paused`      | bloquée par **quelqu'un d'autre** (retour de marque, produit qui n'arrive pas) — `pausedReason` dit quoi, `pausedAt` depuis quand |
| `done`        | publiée                                                                                                                           |

`paused_at` est posé par le **passage** en pause, pas par la mise à jour de la raison : corriger le libellé d'un blocage ne doit pas remettre le compteur « en pause depuis X jours » à zéro.

**« Shorts & Réels » a été retiré (2026-10-26)** : les formats courts se préparent dans
Publications. `/shorts` redirige vers `/production`, `FORMAT_ROUTES.short` vaut
`/production`, les blocs `production.short.*` ont quitté le catalogue (un dashboard qui en
portait affiche « Ce bloc n'existe plus »), et le champ Format de `ProductionDialog` ne
s'affiche plus que sur un short existant, pour le repasser en vidéo. La colonne et le
paramètre `format` restent : ce qui suit décrit le mécanisme d'origine.

**`format` (`video` | `short`, migration 25) ne sépare que les menus.** « Vidéos »
(`/production`) et « Shorts & Réels » (`/shorts`) montent le **même** `ProductionPage`
avec un `format` différent ; script, créneaux, tâches, produits, sponsos et planning sont
communs. Une colonne et non une table : deux tables auraient dupliqué tout le module pour
une étiquette. Le planning montre les deux formats **ensemble** — c'est le même temps de
travail — et seule l'icône les distingue (`FORMAT_ICONS`, `FormatIcon` :
`Clapperboard` / `Smartphone`, les mêmes que dans le menu). `productionFormat` est donc
porté par `ProductionSlotView`, `PlanningItemView` et `PlanningProductionSpan.format`.
Changer le format d'une fiche la déplace d'un menu à l'autre sans rien perdre.

**L'ordre de la file se déduit de la sortie visée, et ne se règle plus.**
`SqliteProductionRepository.findAll` trie par `planned_date IS NULL, planned_date,
sort_order, created_at` : l'échéance la plus proche en tête, les vidéos sans date à la fin.
Le réordonnancement manuel (deux flèches par carte, `POST /api/productions/reorder`,
`useReorderProductions`, `reorder(ids)` du dépôt) a été **supprimé** : il laissait la file
contredire le Gantt juste au-dessus. `sort_order` ne sert plus qu'à départager deux sorties
le même jour. L'ordre reste global, et le planning le suit (même tri dans
`SqlitePlanningItemRepository.findAll`).

`GetProductionOverview` porte aussi `stepAverages` (temps moyen **vécu** par étape,
`StepTimeAverage`) et `averageVideoMinutes` (temps total moyen d'une vidéo **publiée**),
bornés au format. Une vidéo ne compte pour une étape que si l'étape y est **terminée**
(cochée, ou vidéo `done`) : une vidéo en cours de montage tirerait sinon la moyenne vers le
bas pendant toute sa préparation. Seules les sessions comptent, jamais les créneaux prévus.
Affichés par `StepAveragesCard`, colonne de droite de `/production` et `/shorts`.

**« Prochaine sortie » n'est pas « prochaine à produire »** : `stats.nextRelease` et
`upcomingReleases` (le détail de la carte) lisent **toutes** les vidéos du format dont la
sortie visée est aujourd'hui ou plus tard, **terminées comprises** — une vidéo prête en
avance sort quand même ce jour-là. Elles le lisaient dans `queue`, qui exclut les `done`, et
la carte annonçait la vidéo suivante. **Seule la date visée compte, jamais `videoDate`** :
une vidéo programmée sur YouTube est collectée avec sa date d'**upload**, et l'écarter sur
`videoDate < aujourd'hui` faisait sauter les vidéos terminées et programmées.

**La file (`queue`) garde les vidéos terminées dont la sortie visée est strictement
après aujourd'hui** : prêtes, pas encore publiées. Elles comptent dans `inQueue` (donc la
pastille), mais pas dans `nextId` ni dans les alertes (toujours calculées sur
`idea | in_progress | paused`). Le Gantt dédoublonne file + terminées. L'onglet
**Terminées** se trie de la plus récente à la plus ancienne (`videoDate ?? plannedDate`).

`GetProductionOverview.execute(format?)` borne **la file, tous les chiffres et les
créneaux** au format demandé — y compris « Temps cette semaine », qui filtre les sessions de
travail par le format de leur production (publiées comprises : on a pu travailler cette
semaine sur une vidéo sortie hier). Chaque carte de l'écran parle donc du seul format
affiché ; **les alertes restent toujours complètes** et chacune porte
`productionFormat` (celui de la production concernée, `null` sans production) : ce sont
elles qui alimentent les pastilles de tous les menus.

Deux alertes s'ajoutent aux cinq existantes :

| `kind`                         | Quand                                                                                | Sévérité  |
| ------------------------------ | ------------------------------------------------------------------------------------ | --------- |
| `production_urgent`            | `plannedDate < aujourd'hui + 7` (dépassée comprise) **et** statut `idea` ou `paused` | `danger`  |
| `sponsorship_awaiting_payment` | sponso en `awaiting_payment` — une relance à faire, sans échéance à dépasser         | `warning` |

« Commencée » se lit au **statut**, pas aux cases : `idea` est précisément « notée, pas
commencée ». Une vidéo urgente **et** en pause depuis longtemps ne produit que l'alerte
urgente — la même carte ne doit pas crier deux fois. La carte correspondante passe en
**rouge** dans la file (`ProductionCard.urgent`), l'écran lisant l'alerte au lieu de
réécrire la règle. Aucun montant dans le texte d'une alerte : le masquage de
confidentialité ne s'applique pas à une phrase.

`sortOrder` n'est plus qu'un départage à date de sortie égale (posé en fin de file à la création) : l'ordre de la file suit `plannedDate`.

**À l'écran, la file se regroupe par statut** (`QUEUE_STATUS_RANK`, `ProductionQueueBlock`) :
en cours, en pause, terminées (pas encore sorties), puis idées ; tri stable, donc la sortie
visée départage à l'intérieur d'un groupe. L'API garde son tri par date (planning, MCP).

**Cocher une étape ou une tâche sur une vidéo `idea` la passe `in_progress`**
(`ManageTodos.startIfIdea`, appelé par `toggle` et `toggleStep` — donc aussi par
l'approbation d'un créneau ou l'enregistrement d'une miniature). Une vidéo en pause ou
terminée ne bouge pas.

Sur la fiche, **une vidéo terminée a une seconde ligne de boutons** : Annonce Discord (si une
sortie est rattachée), Préparer les publications, et le lien vers ses publications.

`ProductionView` embarque tout ce qu'une carte de file affiche (chaîne, vidéo, étapes cochées, prochain créneau, produits et sponsos rattachés) en **une** requête. Elle porte les **listes** et non des compteurs : « 2 produits » ne dit pas lesquels, et c'est précisément ce qu'on veut savoir au survol. Compteurs et montants en attente se dérivent côté front (`partnerCounts`) — une seule source, rien à resynchroniser. Produits et sponsos sont chargés par deux requêtes pour tout le lot (`loadPartners`), comme les étapes cochées : les joindre à la ligne de production produirait un produit cartésien, trois produits face à deux sponsos donnant six lignes à dédupliquer.

**Le formulaire de mise en ligne vit sur la production**, pas sur la ligne `videos` :
c'est du brouillon, écrit avant que la vidéo existe. `publishTitle`,
`publishDescription`, `publishHashtags`, `publishTags` (migration 22) sont toujours des
chaînes, jamais `null` — même règle que `script` : un champ de formulaire n'a pas à
distinguer « vide » de « pas encore renseigné ».

`publishTitle` est le titre **public**, et **l'enregistrer renomme aussi la
production** (`title`). Les deux ne font qu'un : le titre de travail n'est qu'un titre
public provisoire, et les laisser diverger obligeait à renommer deux fois — la file
d'attente restait pleine de titres périmés pendant que la vraie accroche n'existait que
dans l'onglet Publication. Les deux colonnes subsistent en base (c'est ce qui garde le
titre public exact, ses 100 caractères et son compteur), mais un seul enregistrement les
aligne. Un titre **vide** ne renomme rien : `title` est obligatoire côté API, et vider le
champ pour le retravailler ne doit pas casser la fiche.

`paidPromotion` est le seul **nullable**, et c'est un troisième état qui compte :
`null` = « pas encore tranché », auquel cas la case se déduit de la présence d'une
sponso non annulée (`resolvePaidPromotion`, côté front). Un défaut à `false` aurait
écrasé cette déduction dès la première ouverture de l'onglet, et une vidéo sponsorisée
serait partie sans sa mention. Enregistrer le formulaire **fige** la case : un choix
explicite ne doit plus bouger tout seul parce qu'on a rattaché une sponso après coup.
Même parti pris que `default_minutes`, où « je ne sais pas » et « zéro » sont deux
réponses distinctes.

`ManageProductions` possède les écritures : changer `channelId` ou `videoId` **re-synchronise** les revenus de tous les produits et sponsos rattachés (voir contrainte 6). `publish(id, videoId)` rattache la sortie et passe en `done`, **sans cocher aucune étape** — pas même `publication` : on publie souvent avant que tout soit fini, et cocher à la place de l'utilisateur mentirait sur l'avancement. Le reste à faire est rappelé par l'alerte `production_incomplete`.

**L'annonce Discord** (`AnnounceOnDiscord`, `POST /api/productions/:id/discord-announcement`,
`{ date }`) remplace le workflow n8n : bouton « Annonce Discord » sur la fiche d'une vidéo
publiée, modale de relecture (`DiscordAnnounceDialog`), puis un post dans un salon **forum**
(`POST /channels/:id/threads`, titre, lien, mention du rôle, date, miniature). La date
proposée est `plannedDate ?? videoDate` : `videoDate` vaut le jour d'upload sur une vidéo
programmée, or on annonce le jour « pour tous ». `discord_announced_at` (migration 57) n'est
posé qu'après la réponse de Discord et grise le bouton (2ᵉ envoi = 409) ; **changer de sortie
le remet à `null`** (`SqliteProductionRepository.update`). Réglages dans la source `discord`
(`botToken` secret, `announceChannelId`, `announceRoleId`, env `DISCORD_BOT_TOKEN`,
`DISCORD_ANNOUNCE_CHANNEL_ID`, `DISCORD_ANNOUNCE_ROLE_ID`), tous `optional` : le relevé des
membres n'en a pas besoin. La miniature est `i.ytimg.com/vi/<code>/maxresdefault.jpg`, sans
appel à YouTube : elle n'existe pas sur une vidéo sous 720p.

**Les fiches du site aylabs.fr** (`ProposeAylabsCards`, `GET /api/productions/:id/aylabs-cards`,
bouton « Créer les fiches sur aylabs.fr » toujours dispo sur une fiche (sans sortie rattachée, code YouTube, durée et accroche restent à saisir),
`AylabsCardsDialog`). Le studio **n'écrit rien** dans le dépôt du site : il prépare ce qu'il
sait (titre, accroche et durée lus sur YouTube avec `YOUTUBE_API_KEY`, sortie visée (à défaut le jour de mise en ligne YouTube)
à 17 h (Paris), produits rattachés avec leurs liens d'achat — un `🛒 nom : lien` par produit dans le
corps de la fiche vidéo) et la modale ouvre l'**Aylabs Content Studio**
(`https://aylabs-content.aycorp.dev`, `AYLABS_CONTENT_STUDIO_URL` côté code front) avec ces
valeurs **dans l'URL** : `?creer=video|produit` + les champs du brouillon (`title`, `pubDate`,
`pubTime`, `code`, `duration`, `body`, `price`, `videoCode`…), listes répétées (`tag`,
`buyLink`). Une fiche par ouverture (vidéo, puis chaque produit). Le contrat est lu par
`shared/prefill.ts` côté Content Studio : à garder aligné des deux côtés
(`web/src/domain/aylabs/services/contentStudioUrl.ts`).

### `productionNote` — les notes d'une vidéo, en fichiers

`ProductionNote { id, productionId, title, content, createdAt, updatedAt }` — table
`production_notes` (migration 34), `ON DELETE CASCADE` sur la production.

**Plusieurs petites notes par vidéo** (angle, références, retours d'un relecteur), là où
l'ancien champ unique `productions.notes` mêlait tout dans un bloc qu'on ne relisait plus.
Le champ a **quitté le formulaire « Modifier »** (`ProductionDialog`) et le contrat
(`Production.notes` n'existe plus, ni côté API ni côté front). La colonne reste en base,
**morte** : la supprimer imposerait une reconstruction de table. La migration 34 a repris
chaque `notes` non vide dans une note « Notes », convertie en HTML **en SQL** (échappement,
`

`→ paragraphe,`
`→`<br>`) — laissé en texte brut, `toEditorHtml`l'aurait passé
à`marked`, qui fond chaque retour à la ligne dans un seul paragraphe.

- Le contenu est du **HTML**, écrit avec le `ScriptEditor` du script (enregistrement
  automatique, Ctrl+S) en `scriptTools={false}` : ni gabarits, ni angles, ni mode lecture.
  `ScriptEditorView` accepte désormais `scriptTools`, `placeholder` et `minHeight`.
- `title` n'est jamais `null` ; vide, l'écran affiche « Sans titre » (`noteTitle`). Il se
  valide **à la sortie du champ**, comme `StepsPage`.
- Tri par **date de création**, jamais par dernière modification : la liste bougerait sous
  le curseur à chaque enregistrement automatique.
- CRUD nu dans le dépôt, sans use case : aucun effet de bord. Le dépôt vérifie que la note
  appartient à la vidéo de l'URL (404 sinon).

Écran : onglet **Notes** de la fiche (`ProductionNotesPanel`), liste de fichiers à gauche,
note ouverte à droite (la première d'office au large). Sur mobile, la liste seule, puis la
note avec un retour — bascule en CSS. **L'éditeur reçoit le contenu figé à l'ouverture**
(`useState(note.content)`) et une instance par note (`key`) : `useUpdateProductionNote`
écrit la réponse dans le cache (`setQueryData`, pas d'invalidation), et repasser ce contenu
à l'éditeur lui ferait rejouer un texte plus ancien que la frappe en cours.

### `productionStep` et `productionSlot`

`ProductionStep { id, name, color, sortOrder, defaultMinutes, isArchived }` — table
`production_steps`, seedée **à la création de la base** par `seedDefaultSteps` avec
`ecriture`, `tournage`, `montage`, `miniature`, `publication` (identifiants fixes).
**Ce sont des lignes, pas des colonnes** : ajouter une étape ne demande aucune migration.
`sortOrder` est un ordre d'**affichage** ; les cases se cochent dans n'importe quel sens.

**Une étape ou une tâche du référentiel ne s'applique qu'aux vidéos créées après elle**
(`applies_from`, migration 33, sur `production_steps` **et** `step_todos` ;
`domain/production/services/appliesTo.ts`). Ajouter « sous-titres » ne doit pas rouvrir
les vidéos déjà faites, ni faire crier l'alerte `production_incomplete` sur toutes les
sorties récentes : une vidéo garde le processus du jour où on l'a créée. Trois règles :

- `applies_from` `NULL` = **toutes les vidéos**. C'est ce qu'a reçu tout l'existant, et
  ce n'est pas `created_at` qui sert de borne : les tâches ont été semées par la
  migration 12, **après** une partie des vidéos, et s'y fier les aurait retirées des
  fiches anciennes. Une création pose `applies_from = created_at` ; les seeds le laissent
  à `NULL`.
- une case **déjà cochée** reste toujours affichée, même hors période ;
- Paramètres → Étapes peut **étendre** une étape ou une tâche à toutes les vidéos
  (`PATCH { appliesFrom: null }`, seule valeur admise par zod), avec confirmation : les
  sorties récentes la signaleront alors comme non cochée.

La règle vit à **deux** endroits côté API, et nulle part côté front :
`SqliteTodoRepository.listForProductions` filtre les tâches (tout l'aval — avancement,
`ManageTodos`, alerte — lit cette liste), et `ProductionView.stepIds` porte les étapes
**actives** qui s'appliquent à la vidéo, dans l'ordre d'affichage. Le front ne lit jamais
le référentiel entier pour une vidéo : `stepsOf(production, steps)` le filtre (pastilles,
`StartTimerDialog`, `AddToPlanDialog`, sélecteur d'étape du temps passé), et
`progressCounts` / `stepProgress` ne prennent plus de `totalSteps` — ils comptent
`stepIds`. L'avancement moyen de `GetProductionOverview.buildStats` suit la même règle.

**L'ordre se réécrit en entier**, jamais par échange de deux rangs :
`POST /api/production-steps/reorder` et `POST /api/step-todos/reorder` reçoivent la liste
complète et posent `1..n` en transaction. L'échange deux à deux qui existait avant ne
marchait que si les rangs étaient distincts — or une étape créée à la main prend `MAX + 1`,
et deux rangs égaux s'échangeaient sans que rien ne bouge. L'ordre est **global** : il vaut
pour toutes les vidéos, et les écrans qui le proposent depuis une fiche le disent.

Table `production_step_checks` (PK `(production_id, step_id)`, colonne `checked_at`) : **la présence de la ligne vaut « coché »**. Cocher/décocher est un INSERT `DO NOTHING` / DELETE, et la date de complétion vient gratuitement. Recocher ne repousse pas la date.

`ProductionSlot { id, productionId, stepId, date, startTime, endTime, label, done, notes }` — table `production_slots`. **Les heures sont facultatives** : « samedi » est un créneau valable, et les exiger ferait renoncer à en poser un. `slotMinutes()` renvoie `0` sans horaire complet — mieux vaut sous-estimer la charge que d'inventer une durée par défaut. Le helper est dupliqué à l'identique côté front.

### `timeEntry` — le temps passé

**Tout est du temps passé, prévu ou réel.** L'onglet de la fiche (`TimeSpentPanel`)
ne sépare plus « créneaux » et « temps passé » : un créneau non validé est du temps
**prévisionnel**, une session est du temps **réel**, et les deux vivent dans une seule
liste (prévu en pointillés, « à valider » une fois sa date passée). Trois règles, toutes
dans `ManagePlanning` — les routes de `/api/production-time` y délèguent leurs écritures :

- **ajouter du temps réel pose son créneau tout seul** (`addTimeEntry`) : `manual` +
  `done`, relié par `time_entry_id`, publié dans l'agenda. Le bouton « en faire un
  créneau » ne subsiste que pour les sessions antérieures à la règle ;
- **corriger une session recale son créneau** (`updateTimeEntry` : jour, heure, durée,
  étape, note ; le libellé ne suit l'étape que sur un créneau né d'une session, pas sur
  celui d'une ligne de pile) ;
- **supprimer une session supprime son créneau approuvé** (`removeTimeEntry`) ; un créneau
  encore en cours (chronomètre lancé depuis le planning) redevient seulement prévu.

Le jour et l'heure **locaux** voyagent dans le corps (`date`, `startTime`) : `startedAt`
est un instant UTC. Sans eux, la session est enregistrée sans créneau. Un créneau prévu
se **valide** par l'approbation du planning (`ApproveSlotDialog`), qui accepte désormais
un créneau **sans horaire** (`startTime` dans le corps, durée obligatoire) et ne pose la
question « as-tu terminé ? » que pour un créneau issu de la pile (`itemId`).

`SlotDialog` a été supprimé : le prévu se crée et se corrige depuis la modale du panneau
(bascule « Déjà fait » / « Prévu » à la création seulement — un prévu devient réel en le
validant, pas en changeant de case). Corriger un prévu le passe en `manual`.

`TimeEntry { id, productionId, stepId, todoId, startedAt, endedAt, minutes, notes }` — table
`production_time_entries` (migration 12, `todo_id` en migration 19).

**Le temps se qualifie à la sous-étape**, pas seulement à l'étape. « Le montage me prend
deux fois plus que je ne le crois » se lit déjà à l'étape ; « c'est le sound design qui
mange le montage » ne se lit nulle part ailleurs — et c'est la seule maille sur laquelle
on peut agir. C'est aussi celle sur laquelle le planning réserve du temps
(`planning_items.todo_id`), donc la seule qui permette de comparer l'estimation au vécu.
`todo_id` reste **facultatif** : mieux vaut un temps mal rangé qu'un temps jamais mesuré.

Comme partout ailleurs, `todo_id` désigne `step_todos` **ou** `production_todos` : aucune
clé étrangère n'est possible, et `TimeEntryView.todoLabel` vient d'un `COALESCE` sur les
deux tables. Une tâche supprimée laisse la session en place avec un identifiant orphelin
et un libellé `null` — le temps a bien été passé, et le perdre serait pire que de
l'afficher sans nom.

`TimeEntryView.slotId` dit si un **créneau de planning** a déjà été tiré de cette session
(sous-requête sur `production_slots.time_entry_id`). Sa présence est ce qui interdit d'en
tirer un second : une même heure de montage ne doit apparaître qu'une fois dans le
planning, et surtout pas deux dans l'agenda, où rien ne permettrait de retirer le doublon.

`endedAt` à `null` signifie **le chronomètre tourne encore**. L'état vit en base et non
dans le navigateur : recharger la page, fermer l'onglet ou reprendre sur une autre
machine ne perd rien. `minutes` est **figé à l'arrêt** plutôt que recalculé à la
lecture — une saisie manuelle (« j'ai monté 2 h hier ») n'a pas d'horodatage fiable à
soustraire, et corriger une durée ne doit pas déplacer l'heure de début.

**Une seule session tourne à la fois** : `TrackTime.start()` arrête celle qui courait au
lieu de refuser. Un refus obligerait à retrouver soi-même la session oubliée de la
veille — qui aurait alors compté douze heures de montage. L'arrêt plancher à **1 minute** :
un démarrage suivi d'un arrêt immédiat laisserait sinon une ligne à zéro.

Le jour de rattachement est celui du **début** (`entry.date`) : une session commencée à
23 h 40 appartient à la soirée où on s'y est mis.

`entryMinutes()` (dupliqué côté front) mesure une session en cours jusqu'à maintenant :
sinon le cumul de la semaine resterait figé pendant qu'on travaille.

### `stepTodo` — les tâches d'étape

Deux origines, **une seule façon de les cocher**.

| Table                    | Ce que c'est                                            |
| ------------------------ | ------------------------------------------------------- |
| `step_todos`             | Le **référentiel** : les tâches habituelles d'une étape |
| `production_todos`       | Les tâches **ponctuelles** d'une seule vidéo            |
| `production_todo_checks` | La coche. **La présence de la ligne vaut « fait »**     |

`production_todo_checks.todo_id` désigne l'une **ou** l'autre des deux tables : aucune
clé étrangère n'est possible, le nettoyage se fait à la suppression côté dépôt
(`deleteStepTodo` / `deleteProductionTodo` effacent leurs coches).

`TodoItem { id, stepId, label, origin: 'step' | 'production', checked, checkedAt, sortOrder }`
est la vue à plat, portée par `ProductionView.todos` — les pastilles affichent « 2/5 »
sur chaque carte de la file, et une requête par pastille ferait autant d'allers-retours
que d'étapes multipliées par le nombre de vidéos.

**La règle, en une phrase : une étape est cochée exactement quand toutes ses tâches le
sont.** Elle vit dans `ManageTodos` (jamais dans une route, jamais dans le front) :

- cocher la dernière tâche de « montage » coche « montage » ;
- en décocher une le décoche — symétrique, sinon on afficherait une étape terminée
  portant un reste à faire, et le pourcentage compterait deux fois le même travail ;
- **ajouter** une tâche ponctuelle à une étape close la **rouvre** ;
- `PUT /steps/:stepId` coche l'étape **et toutes ses tâches** — laisser des tâches
  ouvertes sous une étape terminée la rouvrirait à la resynchronisation suivante ;
- une étape **sans aucune tâche** échappe à la règle : elle se coche à la main, comme avant.

`seedDefaultStepTodos` pose 23 tâches de départ (identifiants fixes). **Elles ne sont
posées qu'à la création de la base**, comme les étapes, les catégories et les obligations
légales : une tâche supprimée ne revient plus jamais. Voir « Les référentiels ne se sèment
qu'une fois » dans les points d'attention.

#### Les tâches qui se cochent seules (`autoTodos.ts`, `AutoCheckTodos`)

Le studio coche d'office les tâches qu'il sait **constater**, reconnues par identifiant fixe
ou par libellé (`matchesSignal`, minuscules sans accents) : titre public écrit (différent du
titre de travail), description, tags/hashtags, case de partenariat tranchée (« Mentions
sponsor »), sortie rattachée (« Programmation »), script au-delà de 250 mots (40 pour un
vertical), un angle de vue posé (« Préparer les plans »), un gabarit d'appel à l'action
(« CTAs »), et à la mise en ligne d'une publication tirée de la vidéo : teaser, insert
produit / sponso, reel d'essai. **Un signal est une transition** (vide → rempli), jamais un
état : une tâche décochée à la main ne se recoche pas au prochain enregistrement, et rien
n'est jamais décoché tout seul. Déclenché par `ManageProductions.update` / `publish`, par
`ManageShorts` (`onPublished`), et dès la saisie par `PublicationPanel`
(`POST /api/productions/:id/auto-todos`, 800 ms après la frappe, une fois par signal).
Passe par `ManageTodos.toggle` : l'étape, la pile et le statut suivent. Ce que rien ne
prouve (AyLabs.fr, commentaire épinglé, story) reste à la main.

### `recurringExpense` — les dépenses qui reviennent

`RecurringExpense { id, channelId, categoryId, label, amountCents, intervalMonths, dayOfMonth, startDate, endDate, notes, isActive }` — table `recurring_expenses`.

Se gère dans `RecurringExpensesPanel`, monté sous la table dans l'onglet **Dépenses**
de `/chiffre-affaires` — plus dans les paramètres, dont il a été retiré : ces règles
engendrent les lignes du tableau juste au-dessus, les avoir sur le même écran évite
l'aller-retour vers une page de configuration séparée pour un geste répété (tarif qui
change, abonnement résilié).

**La périodicité est un nombre de mois**, pas une énumération (migration 16) : 1 mensuel,
3 trimestriel, 6 semestriel, 12 annuel, 24 tous les deux ans. Ajouter « tous les deux
ans » à une liste fermée demandait une migration, et la suivante en aurait demandé une
autre ; toute périodicité exprimable en mois existe désormais sans rien toucher.
`INTERVAL_PRESETS` ne fait que proposer les cinq rythmes courants dans le formulaire — un
rythme hors liste reste valide et s'affiche (`intervalLabel`).

**`startDate` ancre le rythme** : une règle tous les 24 mois démarrée en mars 2026 tombe
en mars 2028. C'est pour ça que `monthOfYear` a disparu — il ne disait rien que la date de
début ne dise déjà.

Les colonnes `frequency` et `month_of_year` **existent encore en base mais ne sont plus
lues**. Les supprimer imposerait de recréer la table, donc un `DROP` — et avec
`PRAGMA foreign_keys = ON`, un `DROP` déclenche le `ON DELETE SET NULL` de
`expense_entries.recurring_id` et **détacherait toutes les occurrences déjà projetées**.
Une colonne morte coûte moins cher qu'un historique cassé ; le dépôt y écrit une valeur
de compatibilité pour satisfaire son `CHECK`.

Ce n'est **pas** une ligne de dépense, c'est une **règle qui en engendre**. Les
occurrences sont de vraies `expense_entries` reliées par `recurring_id` : rien dans les
cumuls, les graphiques ou les catégories n'a à connaître les récurrences.

`SyncRecurringExpenses.execute()` garde **douze mois d'échéances d'avance**
(`OCCURRENCES_HORIZON_MONTHS`), et au minimum la prochaine. Un horizon en **durée** et non
un nombre fixe d'occurrences : douze échéances d'un abonnement annuel projetaient douze
ans de dépenses imaginaires dans la comptabilité. `occurrencesToProject(intervalMonths)`
en tire le compte — 12 pour un mensuel, 1 pour un annuel ou un bisannuel. Il ne cherche
pas ce qui manque : il redemande celles de l'horizon et insère en ignorant les conflits
sur l'index unique `(recurring_id, date)` — la projection est donc **idempotente**. Elle repart du **début
du mois courant** et non d'aujourd'hui : l'échéance du 5 alors qu'on est le 12 fait
partie du mois qu'on est en train de lire.

Elle tourne au **démarrage**, et à **chaque écriture d'une règle** (`reproject`, qui
efface d'abord les occurrences du mois courant et des suivants).

Conséquence assumée : **supprimer à la main une occurrence future la fait revenir**. Pour
retirer une échéance pour de bon, on arrête la règle (`isActive: false`) ou on la borne
(`endDate`). `ExpensesPanel` le dit dans sa confirmation de suppression.

Supprimer la règle supprime ses occurrences **futures** et **détache** les passées
(`ON DELETE SET NULL`) : ce qui a été payé fait partie de la comptabilité, la projection non.

`dueDateIn()` ramène un 31 au dernier jour d'un mois plus court, comme `dueDateOf` du
module légal.

### `product`

`Product { id, brandId, productionId, videoId, sponsorshipId, channelId, revenueEntryId, name, url, valueCents, status, requestedAt, deadline, receivedAt, notes }` — table `products`.

`status` ∈ `discussion | confirmed | shipped | received | returned | cancelled`. Seul `received` compte en argent : c'est lui qui déclenche le revenu **en nature**. `returned` et `cancelled` existent pour que le pipeline se vide — une négo morte laissée en « en discussion » pollue la vue pour toujours.

**Le tri de la table suit l'urgence, et elle est l'inverse de l'ordre chronologique du
pipeline** (`PRODUCT_SORT_RANK`, dupliqué de part et d'autre, appliqué dans le `ORDER BY`
du dépôt) : `shipped` (0) → `confirmed` (1) → `discussion` (2) → `received` **sans
vidéo** (3) → `received` **avec vidéo** (4) → `returned` (5) → `cancelled` (6). Un colis **expédié** arrive demain sans que sa vidéo
soit prête ; un **confirmé** part bientôt ; une **discussion** n'engage à rien ; un
**reçu** n'attend plus que d'être filmé. La table se lisait avant comme un journal de
réceptions : bon pour retrouver quand un colis est arrivé, inutile pour savoir quoi faire
aujourd'hui.

Deux clés secondaires **exclusives l'une de l'autre**, chacune neutralisée par un `CASE`
hors de sa famille : ce qui est attendu se classe à l'**échéance** la plus proche, ce qui
est arrivé à la **réception** la plus récente. Une seule clé commune trierait la moitié de
la table sur une colonne qui ne la concerne pas.

**`received` se scinde en deux**, et c'est `productSortRank` qui pose le cran
supplémentaire : un colis reçu **sans vidéo** est du travail qui attend, le même colis une
fois la vidéo faite ne demande plus rien. Les laisser dans un seul bloc obligeait à lire
la colonne « Vidéo » ligne par ligne pour retrouver ce qui restait à tourner — or c'est
exactement la question que cette table doit trancher d'un coup d'œil. « Avoir une vidéo »
s'y lit comme partout ailleurs : `videoId ?? productionId`.

**Côté écran, `ProductsTable` retrie la liste** (`sortProducts`,
`domain/product/services/productSort.ts`) : par défaut, les produits **reçus sans vidéo**
(`productIsOutstanding`) en tête, par **échéance croissante** (sans échéance en dernier),
le reste dans l'ordre de l'API (tri stable). Chaque en-tête est cliquable : croissant,
décroissant, puis retour à l'ordre par défaut (`nextProductSort`) ; les valeurs absentes
ferment la liste quel que soit le sens. La case « Reste à faire uniquement » y est
**cochée par défaut** (état local, non persisté).

`ProductView.productionStatus` porte l'état de la vidéo destinataire (`null` s'il n'y a
pas de fiche de production). C'est ce qui permet à la table de répondre d'un coup d'œil à
« lesquels de ces produits n'ont pas encore de vidéo ? » — le titre seul ne le disait pas,
une fiche à l'état d'idée et une sortie déjà en ligne s'y lisant exactement pareil.

Le revenu généré reprend la **chaîne et la vidéo de la production** : c'est ce qui fait remonter le produit dans la ligne de la bonne vidéo du tableau de performance, sans saisie de plus.

`videoId` (migration 8, sur `products` **et** `sponsorships`) rattache directement une sortie **déjà publiée**, quand elle n'a pas de fiche de production dans l'outil — tout l'historique collecté sur YouTube est dans ce cas. Les deux colonnes sont exclusives à l'usage (le champ n'en pose qu'une), et la synchronisation prend **`videoId` en priorité**, puis celui de la production : `videoId: product.videoId ?? production?.videoId ?? null`.

`sponsorshipId` (migration 6) rattache le produit à la sponso dont il fait partie. Le lien est **N:1** — une marque envoie parfois trois objets pour une seule intégration, un objet n'appartient qu'à un partenariat — et **facultatif des deux côtés** : beaucoup de produits arrivent sans contrepartie, beaucoup de sponsos sans colis. `ON DELETE SET NULL` : supprimer la sponso détache le produit, elle ne l'emporte pas.

Le lien est **purement informatif pour l'argent** : le produit vaut en nature ce que la sponso vaut en cash, les deux revenus restent distincts et rien n'est compté deux fois. `SponsorshipView` expose `productsCount` et `productsValueCents` (valeur des produits **reçus** seulement — un colis en route ne vaut encore rien).

### `sponsorship`

`Sponsorship { id, brandId, productionId, videoId, channelId, revenueEntryId, label, amountCents, status, deadline, paidAt, script, notes }` — table `sponsorships`.

`script` (migration 10, `NOT NULL DEFAULT ''` comme `productions.script`) porte le texte
de l'intégration, en HTML comme celui des productions : éléments de langage, mentions
obligatoires, code promo.
Il vit sur la **sponso** et non sur la production — une même vidéo peut en porter deux,
et la sponso survit à un changement de rattachement. Il s'édite depuis son **propre
bouton** dans la table des sponsors (`SponsorshipScriptDialog`), jamais depuis la modale
d'édition : on corrige un montant en dix secondes, on écrit un script en plusieurs
passages, et un formulaire refermé par mégarde emporterait le texte.

`status` ∈ `discussion | todo | in_progress | awaiting_payment | paid | cancelled`. Seul
`paid` crée le revenu **cash** ; tant qu'elle n'est pas payée, la sponso vit dans le
« à encaisser » du dashboard et **jamais dans le CA**. `cancelled` est là pour que le
pipeline se vide — une négo morte fausserait le montant « à encaisser » à vie.

`awaiting_payment` (« En attente de paiement », migration 21) : **la vidéo est livrée,
l'argent est dû**. C'était jusqu'ici indistinguable d'`in_progress`, alors que les deux
appellent des gestes opposés — l'un demande de monter, l'autre de relancer.

**Le tri de la table ne suit pas l'échéance seule** (`SPONSORSHIP_SORT_RANK`, dupliqué de
part et d'autre, appliqué dans le `ORDER BY` du dépôt). Trois familles d'abord, l'échéance
ensuite, à l'intérieur de chacune :

| Rang | Statuts                             | Ce qu'on y fait      |
| ---- | ----------------------------------- | -------------------- |
| 0    | `awaiting_payment`                  | **relancer**         |
| 1    | `discussion`, `todo`, `in_progress` | **travailler**       |
| 2    | `paid`                              | rien, c'est encaissé |
| 3    | `cancelled`                         | rien, c'est clos     |

L'échéance seule faisait remonter une sponso encaissée il y a six mois au-dessus d'une
négo en cours : une fois payée, sa date de livraison ne demande plus rien à personne.

**Chaque statut a sa couleur de badge** (`SPONSORSHIP_STATUS_BADGES`, à côté des
libellés pour la même raison qu'eux : trois écrans affichent le même statut, et trois
teintes choisies à la main finiraient par se contredire). La palette suit ce que le
statut **demande** : `discussion` en ambre (rien n'est signé), `todo` en gris (signé,
rien à faire tant qu'on n'y est pas), `in_progress` en bleu (le travail est en cours),
`awaiting_payment` en rouge — le seul statut qui coûte de l'argent si on l'oublie, et
celui pour qui tout l'ordre de la liste a été refait —, `paid` en vert, `cancelled` en
simple contour. Les variantes `cash` et `expense` du `Badge` ont été ajoutées pour ça,
sur la formule des trois existantes.

### `affiliatePlatform`

`AffiliatePlatform { id, name, description, url, imageUrl, color, notes, sortOrder, isArchived }` —
table `affiliate_platforms` (migration 15).

Amazon Partenaires, Awin, Effiliation… Elles répondent à **deux** questions posées à des
moments différents : _où_ est gérée l'affiliation d'une marque (le lien et les marques
couvertes) et _laquelle rapporte le plus_ (l'argent).

La seconde suppose de **rattacher les revenus** : `revenue_entries.platform_id`, posé
exactement comme `video_id`, alimenté par le champ « Plateforme » du formulaire de revenu.
Un revenu à `platform_id NULL` est le cas normal — tous les revenus ne viennent pas de
l'affiliation.

Le lien avec les marques est **N:N et facultatif des deux côtés** (`affiliate_platform_brands`,
la présence de la ligne vaut le lien) : une plateforme couvre plusieurs marques, une marque
peut être sur plusieurs plateformes, et beaucoup de plateformes n'en ont aucune de
renseignée. `brandIds` **remplace entièrement** la liste quand il est fourni — le
formulaire envoie l'état complet des cases cochées, et une fusion rendrait impossible le
retrait d'une marque.

`AffiliatePlatformView` porte `earnedCents` (**borné par la période**), `totalEarnedCents`
(**jamais borné**) et `entriesCount`. Les deux montants disent autre chose : « ce
trimestre » sert à comparer, « depuis toujours » à décider si le compte vaut encore la
peine d'être suivi.

Suppression : les liens vers les marques partent en cascade, les **revenus sont détachés**
(`ON DELETE SET NULL`). Supprimer une plateforme ne doit pas effacer les euros qu'elle a
rapportés — ils restent dans le chiffre d'affaires, sans rattachement.

### `idea`

`Idea { id, text, format, createdAt, updatedAt }` — table `ideas` (migration 7, `format` en migration 26).

**`format` n'est pas un champ qu'on remplit** : il vient de l'écran où l'idée est notée.
« Vidéos » et « Shorts & Réels » ont chacun leur carnet (`IdeaBox format=…`,
`GET /api/ideas?format=`), et la vidéo née d'une idée prend le format de l'écran — qui est
aussi celui de l'idée. Les idées notées avant la migration l'ont été depuis l'unique écran
de production d'alors : elles sont devenues des vidéos. La clé de cache est
`['ideas', format ?? 'all']`, si bien qu'une écriture invalide les deux carnets.

Volontairement pauvre : un texte, et rien d'autre. Lui donner une chaîne, une date ou un statut en ferait une production au rabais — or c'est justement l'absence de champs qui permet de noter une idée en trois secondes, et une idée qu'on ne note pas est une idée perdue. Le bouton « en faire une vidéo » la promeut en `Production` (son texte devient le titre de travail) et la retire du carnet. La promotion est faite **côté front en deux appels** : créer la production, puis supprimer l'idée — un endpoint dédié n'apporterait qu'une transaction sur deux écritures indépendantes, et l'idée ne doit disparaître que si la vidéo est réellement créée.

### `postDraft` — les shorts à venir (Production → Shorts, ex-Publications)

`PostDraft { id, title, description, plannedDate, productionId, steps, archivedAt, video, scheduledAt, platforms, publishStartedAt, attempts, options, cover, createdAt, updatedAt }`
— table `post_drafts` (migration 30, `steps` / `archived_at` en migration 31, `production_id` en migration 62,
`upload_id` / `scheduled_at` / `platforms` / `publish_started_at` en migration 66, `publish_options` et `post_draft_covers` en migration 67). Écran
**Production → Shorts** (`/shorts`, `ShortsPage` ; `/publications?…` y redirige en gardant les paramètres,
`/publish` aussi), **un couloir par jour**.

#### La mise en ligne (depuis le 2026-11-06)

**Deux temps** : le titre (et le jour) se notent en vitesse, puis la **vidéo** arrive — glissée
sur la ligne (`ShortStrip`, toute la ligne accepte un fichier) ou envoyée par l'**outil de
montage** (dépôt `../remotion/montage`, étape Export → « Envoyer dans Shorts »). Elle vit sur le
disque comme les autres dépôts (`publish_uploads`, voir `publish`), rattachée par
`post_drafts.upload_id` (`ON DELETE SET NULL`). Arrivée, elle **coche « Montage »**.

- `scheduledAt` (instant UTC, le navigateur convertit l'heure locale : `instantAt`) et
  `platforms` (CSV `youtube,instagram,tiktok`, **les trois par défaut**). Les plateformes se
  décochent **dans la fiche du short** (`PostDraftDialog`, une case dans la légende de chaque
  section YouTube / Instagram / TikTok ; décochée, ses réglages s'estompent sans se perdre ;
  figées une fois lancée) ; `ScheduleShortDialog` ne fait que les **rappeler en lecture
  seule**, avec le compte visé, ce qui bloquerait et le réglage clé (visibilité YouTube, reel
  normal ou **reel d'essai**, brouillon TikTok — `platformDetail`). La ligne dit aussi
  « Instagram (reel d'essai) » se posent par `PATCH`. Programmer pose aussi `plannedDate` (le short
  change de couloir). Programmer **sans vidéo** est permis : il partira dès qu'elle arrive — et
  aussitôt si l'heure est passée (l'écran le dit).
- **`ManageShorts`** (`application/postDraft/usecases/`) possède tout ce qui touche à la vidéo
  et à la mise en ligne : `attachVideo`, `removeVideo`, `delete` (emporte le fichier),
  `publishNow`, `tick`. **Les routes ne touchent plus `post_drafts` pour ça.**
- **`tick` toutes les 30 s** (`container.manageShorts.start()` dans `index.ts`) : `findDue(now)`
  = vidéo + heure passée + plateformes + pas lancée + pas archivée. Chaque plateforme part **en
  parallèle** (`ManagePublishing.publish`). Le fichier part sur R2 **au moment de publier**, pas
  avant.
- **`publish_started_at` est la seule garde contre un double envoi** : posé par
  `markStarted` (`UPDATE … WHERE publish_started_at IS NULL`) **avant** tout envoi. Ensuite
  `scheduledAt`, `platforms` et la vidéo sont figés (409). Un redémarrage pendant un envoi le
  laisse `failed` (`failInterrupted`), **jamais relancé tout seul**.
- **« Publier maintenant »** (`POST /api/post-drafts/:id/publish`, confirmation à l'écran) :
  avant le lancement, `scheduledAt` = maintenant et tout part ; après, ne relance **que les
  plateformes dont le dernier envoi a échoué** (c'est aussi le bouton « Réessayer »).
- **Tout ce qui peut partir est sur la fiche** (`PostDraftDialog`), même si chaque plateforme
  n'en prend qu'une partie. `ShortOptions` (colonne JSON `publish_options`, relue par
  `parseShortOptions` : une option absente prend son défaut, en ajouter une ne demande aucune
  migration ; `PATCH { options }` les **remplace toutes**) :

  | Option                                     | Où elle part                                                                                                                                                |
  | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `hashtags`                                 | fin de la description YouTube et de la légende Instagram (`captionWithHashtags`, une fois)                                                                  |
  | `youtube.tags` (virgules, `fitTags` 500)   | tags YouTube                                                                                                                                                |
  | `youtube.visibility`                       | `privacyStatus` (public par défaut)                                                                                                                         |
  | `youtube.categoryId`                       | `snippet.categoryId` (`null` = défaut)                                                                                                                      |
  | `youtube.madeForKids`, `notifySubscribers` | `selfDeclaredMadeForKids`, `notifySubscribers`                                                                                                              |
  | `instagram.trial`                          | `trial_params.graduation_strategy` : `MANUAL` ou `SS_PERFORMANCE` (reel d'essai, montré aux non-abonnés ; réservé aux comptes éligibles, Meta refuse sinon) |
  | `instagram.collaborators`                  | `collaborators` (3 au plus, sans `@`)                                                                                                                       |
  | `instagram.shareToFeed`                    | `share_to_feed`                                                                                                                                             |
  | `instagram.coverAtSeconds`                 | `thumb_offset`, seulement sans couverture                                                                                                                   |

  **TikTok n'en reçoit aucune** : en brouillon (inbox), l'API n'accepte ni légende ni
  couverture. Le bouton « copier » de la ligne copie la légende **avec** les hashtags.

- **La couverture** (`post_draft_covers`, une ligne par publication, cascade ; `cover.url`
  versionnée `?v=`) : miniature YouTube (`thumbnails.set` après l'envoi — refusée, la vidéo
  reste en ligne et l'erreur s'affiche) et couverture Instagram (`cover_url`, déposée sur R2
  avec la vidéo, JPEG seulement). `PUT /api/publish/drafts/:id/cover` `{ image }` (base64) ou
  `{ thumbnailId }` (copiée depuis Miniatures : la supprimer là-bas ne la retire pas ici) ;
  JPEG ou PNG, 2 Mo (limite YouTube). `CoverPicker` ramène toute image importée en JPEG 1080 × 1920 au plus, sous 2 Mo. Il montre
  d'abord **les miniatures de la vidéo d'origine** (`productionId` du short) : les
  enregistrées sur sa fiche (★, 9:16 en tête), puis les autres générées pour elle, puis les
  dernières générées ailleurs. **Un short lié à une vidéo et sans couverture se voit proposer
  d'office la miniature enregistrée** (`suggestedCover`, `coverChoice.ts` : la 9:16 de
  préférence), visible et retirée d'un clic ; elle n'est posée qu'à l'enregistrement de la
  fiche. Un short créé à la main n'a pas de vidéo : seulement les dernières miniatures.
- Ce qui part : `title` → titre YouTube (100 car.), `description` (+ hashtags) → description
  YouTube et légende Instagram (le titre à défaut). **Le titre d'une publication préparée depuis une
  vidéo (« Teaser vidéo — … ») part tel quel** : le retoucher avant. YouTube en **public**,
  Instagram publié dans la foulée du conteneur prêt, TikTok en **brouillon** dans l'app.
- Un envoi réussi coche sa case (`youtube`, `instagram`) ; **TikTok ne coche rien** : la vidéo
  n'est qu'un brouillon dans l'app, la case se coche à la main une fois publiée du téléphone.
- Cibles : la **première** chaîne OAuth (celle de la vidéo d'origine si elle l'est), le premier
  compte Instagram à jeton, la première connexion TikTok. Aucune cible = envoi `failed` avec la
  raison, visible sur la ligne. `ScheduleShortDialog` annonce le compte visé ou ce qui manque
  (`platformBlocker`).
- État d'une ligne (`shortState`, front) : `no_video`, `unscheduled`, `scheduled`, `running`,
  `failed`, `done`. `usePostDrafts` se relit toutes les 3 s pendant une mise en ligne, toutes
  les 20 s à moins de 2 min d'une heure programmée, jamais sinon.
- Glisser un short programmé vers un autre couloir garde **l'heure** (`rescheduleOnDay`) ; sur
  « Sans date », la programmation est retirée. Même règle quand on change le jour dans
  `PostDraftDialog`.
- Au démarrage, `ManagePublishing.prune` efface les dépôts qu'aucune publication ne porte (ceux
  de l'ancien banc d'essai) et les fichiers orphelins.

Une publication **avant** sa parution : un titre, une description (la légende, 2 200
caractères max — la limite d'Instagram, vérifiée par zod et par le compteur du
formulaire), une date prévue **facultative**, et **six cases** (`POST_DRAFT_STEPS`, liste
fermée dupliquée des deux côtés) : `montage`, `miniature`, `metricool`, puis `youtube`,
`instagram`, `tiktok`. **Cocher Metricool coche aussi les trois plateformes** (`toggleStep`,
front) ; le décocher ne décoche que lui. `sous_titres` a été retirée (2026-11-05) : elle
disparaît à la lecture (`parseSteps` filtre sur la liste connue), et la migration 62 a coché
`metricool` sur toutes les publications déjà archivées. Pas de script, pas de créneaux : c'est un outil d'organisation, pas
une production. **Aucun lien avec `ig_media`** : ce qui est paru se lit dans Audience →
Instagram.

- **Publications tirées d'une vidéo** : sur une fiche `done`, « Préparer les publications »
  (`PreparePostsDialog`) propose Teaser vidéo (coché d'office), Insert produit, Insert sponso.
  `POST /api/post-drafts/prepare` crée un brouillon par type, `productionId` posé, titre
  « <type> — <titre public> », **un jour chacun à partir de la sortie, sans trou**
  (`planVideoPosts`, `domain/postDraft/services/videoPosts.ts` : teaser J, puis les inserts
  retenus J+1, J+2 — l'insert sponso sort à J+1 sans insert produit). Sortie proposée :
  `plannedDate ?? videoDate`, modifiable. Navigation : la fiche affiche « N publications »
  (`usePostDraftsForProduction`, `?productionId=`, archivées comprises) qui ouvre
  `/shorts?publication=<id>` — l'écran s'ouvre sur cette ligne, encadrée ; une ligne
  rattachée porte une icône clap vers `/production/<id>`. Supprimer la vidéo détache
  (`ON DELETE SET NULL`).
- `steps` est une colonne **texte** (clés séparées par des virgules), lue et écrite dans
  l'ordre canonique et filtrée sur la liste connue. Six valeurs fixes ne justifient pas une
  table de coches. `PATCH { steps }` **remplace** la liste entière.
- **Couloirs par jour** (`ShortsPage`) : la question de l'écran est « quels jours
  n'ont rien ? », et une liste triée cache un trou de trois jours. **Chaque jour a sa ligne,
  vide comprise** : à venir sans rien = « Rien de prévu » en orange, passé sans rien = en
  creux. Ordre du calendrier (passé en haut, à venir en bas), au moins 30 jours avant et
  60 après, élargis jusqu'à la publication la plus lointaine (365 j max de chaque côté).
  Le défilement est **propre aux couloirs** (carte en `max-h` + `overflow-y-auto`) et
  **s'ouvre sur aujourd'hui**, une seule fois, une fois les deux listes chargées ; le bouton
  « Aujourd'hui » y revient. Un « + » par couloir crée une publication à ce jour
  (`PostDraftDialog.defaultDate`). Les publications **sans date** attendent dans une carte
  au-dessus des couloirs.
- **Glisser-déposer entre couloirs** (`useDraftDrag`, `components/publications/`) : une
  poignée par ligne (`touch-none`, le reste de la ligne continue de faire défiler au
  doigt) ; lâcher sur un couloir écrit `plannedDate`, sur la carte « Sans date » l'efface.
  Écrit à la main (`elementFromPoint` sur `[data-drop-day]`, écouteurs sur `window`, état
  vivant en ref) : le DnD HTML5 ne marche pas au doigt sur iOS. Les couloirs **défilent
  seuls** près de leurs bords, un fantôme annonce le jour visé, `Échap` annule. Les
  archivées n'ont pas de poignée. L'écriture passe par `useUpdatePostDraft`, donc
  optimiste : la ligne change de couloir au lâcher.
- **Plus de cases ni d'archivage (2026-11-06).** Les six cases ont quitté l'écran, remplacées
  par des **badges de plateforme** (`PlatformBadges`, `ShortStrip.tsx`) : avant le départ, les
  plateformes visées (« Instagram · essai » pour un reel d'essai) ; après, l'état de chacune
  (en ligne, dans la boîte TikTok, échec) avec son lien. Le bouton Archiver et « Restaurer »
  ont disparu, de même que l'outil MCP `publication_archive`. `steps` et `archived_at` restent
  en base et dans le contrat (historique, et `ManageShorts` coche encore les cases
  `montage` / `youtube` / `instagram` sans que rien ne les affiche) ; les publications
  archivées d'avant restent affichées, grisées, à leur jour.
- **Un short est en ligne dès qu'UNE plateforme l'a mis en ligne** (`isShortOnline`, dupliqué
  des deux côtés : dernier envoi `published`, ou `ready` pour la boîte TikTok). Une plateforme
  en échec n'y change rien. `isPostDraftOnline` y ajoute l'historique : archivée avec ses six
  cases. `summary()` rend `lastPublishedAt` = le plus récent des **premiers succès** de chaque
  short (`MIN(updated_at)` des envois réussis, par publication) ou des archivages complets
  d'avant, et `pending` = les shorts non archivés pas encore en ligne.
- **Pastille `-X`** sur l'entrée de menu (`publicationBadge`, `navBadges.ts`) : X = jours
  **locaux** écoulés depuis `lastPublishedAt` (ramené au jour du navigateur par
  `localDateOf`). Rien si un short est paru aujourd'hui ; neutre à -1, orange
  dès -2 ; un point si rien n'est jamais paru. `NavBadge.text` a été ajouté pour
  afficher « -3 » à la place d'un compte. La raison se relit en tête de `/shorts`
  (`PageAlerts`).
- Les cases se cochent en rafale : `useUpdatePostDraft` écrit **d'abord dans le cache**
  (`onMutate`, dans les **deux** listes — une ligne archivée à l'instant reste affichée au
  lieu de disparaître le temps de l'aller-retour ; l'écran dédoublonne par identifiant) et ne relit la liste qu'après la **dernière** écriture en vol
  (`isMutating`). Sans ça, le deuxième clic partait de l'état d'avant le premier et le
  décochait.

`description` n'est jamais `null`. Tri de la liste : `planned_date IS NULL, planned_date,
created_at` ; des archives : `archived_at DESC`. La description se **copie** d'un clic.
CRUD nu sans use case, comme `ideas` : toutes les mutations invalident `['postDrafts']`
(liste, archives et résumé), rien d'autre.

### `brainstorm` — écrire le script à la voix avec Claude (relais sur le Mac)

Bouton **Brainstorming** sur la fiche d'une vidéo → `/production/:id/brainstorming`, dans un
nouvel onglet, plein écran. À gauche la conversation, à droite le tableau que Claude remplit
pendant qu'on parle (`brainstorm.md` : promesse, hook, vécu, ce dont on ne parle pas, à
vérifier, plan ; puis `script.md` ; et `references.md`, les liens et noms qu'Aymeric ajoute
dans l'onglet **Références** — travail `reference`, écrit tout de suite par le relais avec une
ligne `_à lire_`, que Claude remplace au tour suivant par ce qu'il a lu de la page). **Envoyer au studio** convertit `script.md`
(`paragraphPerLine`, `toEditorHtml` puis `applyShotAngles`) et l'écrit dans `productions.script` par
`useUpdateProduction`, après confirmation.

**Angles de tournage.** Le relais met les angles de la vidéo (`/api/productions/:id/shot-angles`)
dans le prompt de chaque tour : le plan et le script parlent des vrais angles. Dans `script.md`,
un angle s'écrit `{{Nom exact}}` et vaut jusqu'à la balise suivante ; `applyShotAngles` en fait
les marques `shotAngle` de l'éditeur (libellé + couleur), à l'affichage comme à l'envoi. Le
bouton **Générer les angles de vue** de l'onglet Script lance le travail `angles` : Claude
(sans outils) rend le script balisé, et le relais ne l'écrit que si, balises retirées, le texte
est identique et que tous les noms existent dans le studio. Un `ping` toutes les 45 s évite
l'abandon à 5 min.

**Prompteur.** Le bouton **Prompteur** de la page d'une vidéo (`SendToPrompterButton`) lance
le travail `prompter` : le relais relit le script **enregistré** (`GET /api/productions/:id`,
après 1,5 s pour laisser l'autosave finir), le passe en markdown sans les marques d'angle, et
l'écrit dans le dossier des scripts d'**Elgato Studio** (`~/Documents/Elgato Studio/Scripts`,
`PROMPTER_DIR` dans le `.env` du relais) sous `<titre>.md`. Même titre = même fichier, remplacé.
Il rend `{ file, words }`.

**Le travail se fait sur le Mac d'Aymeric**, pas dans l'API : le relais
`~/Git/aylabs-scripts/relay/server.mjs` (Node sans dépendance, agent launchd) lance Claude Code
avec l'abonnement claude.ai (pas l'API, pas `ManageAi`) dans le dépôt `aylabs-scripts`, dont
`CLAUDE.md`, `STYLE.md` et `RETOURS.md` font l'agent d'écriture (il apprend des retours), et
transcrit la voix avec **Whisper** (whisper.cpp natif sur le Mac, puce graphique, API OpenAI,
`large-v3-turbo`, géré par Mac admin : `~/Git/mac-admin`). Une conversation par production,
retrouvée par `videos/<dossier>/.studio-id`. Le relais n'a jamais le droit de `bin/studio push`.

**C'est le relais qui se connecte au studio** (`RelayHub`, en mémoire) — jamais le navigateur
au Mac : Firefox et les bloqueurs refusent qu'un site public joigne le réseau local, et le
téléphone ne le pourrait pas. Ainsi la page marche partout où le Mac est allumé.

| Route (`presentation/routes/relay.ts`) | Qui               | Rôle                                                                                                                                               |
| -------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/relay/connect`               | relais, clé `mcp` | Flux SSE permanent : le studio y pousse des **travaux** (`job`). Infos dans `X-Relay-Info`                                                         |
| `POST /api/relay/jobs/:id/events`      | relais, clé `mcp` | `{ events: [{ event, data }] }`, par paquets ; `end` clôt le travail. 410 s'il n'existe plus                                                       |
| `GET /api/relay/status`                | page              | `{ connected, since, lastSeenAt, info }`                                                                                                           |
| `POST /api/relay/call`                 | page              | `{ type: state\|chat\|stop\|reset\|transcribe\|reference\|angles\|prompter, payload }` → flux SSE des événements du travail. 503 `RELAY_OFFLINE` sans relais |

- La clé est de portée `mcp` (même assistant, mêmes droits que le MCP) : pas de nouvelle portée
  ni de migration. Elle vit dans `aylabs-scripts/.env` (`STUDIO_RELAY_KEY`), non versionné.
- Monté **avant** le parseur JSON global, avec sa limite (30 Mo) : la dictée arrive en base64.
- SSE : `X-Accel-Buffering: no` (nginx ne tamponne pas), ligne de vie toutes les 15 s (le
  `proxy_read_timeout` est de 300 s). `res.on('close')` et non `req` : la requête se ferme
  dès son corps lu. Un onglet fermé n'arrête pas le travail : Claude finit ses fichiers.
- Un travail sans nouvelles depuis 5 min est abandonné ; un relais qui se déconnecte clôt
  tous les travaux en cours avec une erreur. Le dernier relais connecté remplace le précédent.
- Front : `streamRequest` (`httpClient.ts`, POST + flux lu à la main, `EventSource` ne fait
  que du GET), `relayApi`, `useRelayStatus` (10 s), `useBrainstorm` (fil construit morceau
  par morceau, hors TanStack Query).
- Voix : `useVoiceRecorder` (`MediaRecorder` + niveau par `AnalyserNode`), **talkie-walkie** et
  pas appel : Espace pour parler, Espace pour envoyer (transcription puis envoi), Échap pour
  annuler. Pas la dictée du navigateur : Firefox n'en a pas, et l'audio reste à la maison.
  **Découpage aux pauses** : après 20 s, le premier silence (au plus tard 60 s) ferme un morceau
  (nouveau `MediaRecorder` sur le même micro, sans trou) que la page transcrit aussitôt ; à
  l'arrêt il ne reste que le dernier. Un morceau en échec : le texte va dans la zone, pas envoyé.
- Reprise : le brouillon est gardé sur l'appareil (`localStorage`) ; la page relit l'état du Mac
  quand elle redevient visible, et après un flux coupé (redéploiement) pour suivre un tour qui
  continue là-bas.
- **Synchros** : ligne « Relais Mac » (`SyncSources`), sur tous les appareils.

### `script` — les gabarits et les angles de vue

Deux référentiels au service d'un seul écran : l'éditeur de script.

`ScriptPreset { id, label, description, content, color, sortOrder, isArchived }` — table
`script_presets`. Le rappel d'abonnement, l'appel à l'action de fin, la mention de
partenariat : tout ce qu'on réécrit à l'identique d'une vidéo à l'autre.

**C'est un gabarit, pas une référence.** Son `content` (du HTML, comme le script) est
**copié** dans le script à l'insertion et n'y reste pas lié. Même parti pris que « Charger
depuis la précédente vidéo » : un appel à l'action se retouche pour la vidéo qu'on écrit —
le produit du jour, le nom de la marque —, et un bloc qui se réécrirait tout seul depuis
les paramètres emporterait ces retouches. C'est aussi ce qui permet de **lire le script à
voix haute d'un bout à l'autre** : le texte est là, il n'est pas ailleurs.

Le bloc inséré est un noeud TipTap `scriptPreset` (`content: 'block+'`, donc éditable)
portant `data-preset-label` et `data-preset-color`. L'étiquette est un `::before` CSS
lisant l'attribut : elle n'est pas dans le document, donc elle ne se sélectionne pas, ne
se copie pas et n'est jamais dite.

`ShotAngle { id, label, description, color, sortOrder, isArchived }` — table
`shot_angles`, et `ProductionShotAngle` — table `production_shot_angles`. **Exactement le
découpage de `step_todos` / `production_todos`** : un référentiel global (plan large, face
caméra, insert, B-roll) et du ponctuel qui n'a de sens que sur une vidéo (« depuis le
drone »). `ShotAngleItem` est la vue à plat des deux, avec son `origin`.

Un angle ne range pas le script, il sert à **le tourner** : on sélectionne la phrase, on
clique l'angle, le fond se teinte. Sur le papier ça se note en marge ; dans un script
écrit, la marge n'existe pas.

**La marque `shotAngle` porte le libellé et la couleur, pas seulement l'identifiant.** Un
script est un document HTML autonome : n'y écrire qu'une clé étrangère ferait perdre
teinte et nom le jour où l'angle est supprimé ou renommé, et un script d'il y a six mois
redeviendrait illisible. `angleId` ne sert qu'à reconnaître un angle encore existant
(l'état actif du menu). Les attributs sont des `data-*` et **le style n'est que du
rendu** : `parseHTML` lit `data-shot-color`, jamais `element.style`, que le CSSOM
normalise différemment d'un navigateur à l'autre.

Conséquence assumée des deux copies : **renommer un gabarit ou un angle ne réécrit aucun
script**, et supprimer l'un ou l'autre n'en retire rien. `SCRIPT_ROOTS` ne croise donc
aucune autre racine de cache.

La couleur est attribuée **en rotation** à la création (`DEFAULT_COLORS`, même mécanique
que les marques) : c'est elle qu'on reconnaît dans un script de trois pages, et une teinte
par défaut unique rendrait six angles indistinguables.

`seedScriptReferentials` pose cinq angles et trois gabarits à identifiants fixes, **une
seule fois** — mais le filet « table vide » sert ici plus qu'ailleurs : ces tables naissent
vides sur une base déjà remplie (migration 24), et livrer les deux menus sans une seule
entrée les ferait passer pour cassés.

### `legal`

Le suivi administratif : la société, et une ligne par mois depuis sa création.

`Company { id, name, legalForm, siret, vatNumber, address, foundedOn, notes }` — table
`company`, **ligne unique** (`id = 'default'`, insérée par la migration). `foundedOn`
décide du **premier mois** du tableau ; sans elle, il retombe sur les 12 derniers mois.

`LegalObligation { id, label, dayOfMonth, notes, sortOrder, isArchived }` — table
`legal_obligations`, seedée **à la création de la base** par `seedLegalObligations` avec
`factures-affiliation`, `declaration-produits`, `urssaf` (jour 15), `des` (jour 15) —
identifiants fixes.
**Ce sont des lignes, pas des colonnes** : même raison que les étapes de production, en
ajouter une ne demande aucune migration, et le référentiel se gère depuis
Paramètres → Société.

`dayOfMonth` est le **jour limite dans le mois**. `null` = pas d'échéance connue : c'est
le mois entier qui fait foi, et rien n'est en retard tant qu'il n'est pas terminé. Un 31
sur un mois de 30 jours est ramené au dernier jour (`dueDateOf`).

Table `legal_checks` (PK `(obligation_id, month)`, colonne `checked_at`, `month` au
format `AAAA-MM`) : **la présence de la ligne vaut « fait »**. Cocher/décocher est un
INSERT `DO NOTHING` / DELETE, et la date de réalisation vient gratuitement — recocher ne
la repousse pas.

`GetLegalOverview.execute()` renvoie `{ company, obligations, months, alerts, totals }`.
`months` va du mois en cours à la création, **du plus récent au plus ancien** (garde-fou
à 180 mois : une date de création saisie de travers ne doit pas produire mille lignes).

Le **statut d'une case est calculé côté API** (`done | late | due_soon | pending`) : la
pastille du tableau et l'alerte du dashboard doivent dire la même chose de la même case,
et une règle dupliquée finirait par diverger. `due_soon` = échéance dans les 7 jours.
`alerts` reprend les `late` et `due_soon`, la plus ancienne échéance d'abord, plafonnées
à 8 — au-delà, une alerte devient un tableau qu'on ne lit plus.

Toutes les obligations actives s'appliquent à **tous** les mois de la période : c'est
l'archivage qui retire celle qui n'a plus lieu d'être, sans effacer l'historique coché.

### `legalBookmark`

`LegalBookmark { id, label, url, description, imageUrl, color, sortOrder, isArchived }` —
table `legal_bookmarks` (migration 13).

Les liens qu'on rouvre chaque mois pour faire ses démarches : Urssaf, impôts, portail
bancaire, cabinet comptable. Ils vivent **dans la page et non dans les signets du
navigateur** parce qu'on les cherche exactement au moment de cocher une case — et parce
qu'un signet ne dit pas _à quoi il sert_, là où une description de deux lignes le rappelle
un an plus tard.

Une **ligne** et non une colonne, comme les obligations et les étapes de production :
en ajouter un ne demande aucune migration, et le référentiel se gère depuis
Paramètres → Société. `sortOrder` est **manuel** — l'outil ne déduit aucune priorité
entre le portail Urssaf et celui des impôts.

La vignette a **deux replis** (`faviconOf`, dupliqué côté front) : l'image saisie, sinon
le favicon du site cible (`https://host/favicon.ico`), sinon l'initiale sur `color` —
attribuée en rotation à la création, comme pour les chaînes et les marques. Le favicon
est demandé **au site lui-même et jamais à un service de vignettes tiers** : ce serait
envoyer à un inconnu la liste des sites administratifs consultés, pour une image de seize
pixels. Un site sur deux ne répond pas ; il retombe alors sur l'initiale, sans que
personne ait rien appris au passage.

Suppression **franche**, contrairement aux obligations qu'on archive : un lien ne porte
aucun historique ni aucune case cochée, il n'y a rien à préserver.

### `privacy` — ce qu'on accepte de laisser voir

Un domaine **entièrement côté front** : aucune table, aucun endpoint, rien qui parte à
l'API. C'est une préférence d'affichage, et le dire ainsi est important — rien n'est
chiffré, rien n'est retiré des réponses, et le masquage ne survit pas aux outils de
développement. **Il protège d'un regard, pas d'un attaquant** : un partage d'écran, une
capture, un direct, un ordinateur ouvert dans un train.

`PrivacyKey` (`domain/privacy/entities/Privacy.ts`) — une clé par nature d'information, et
le découpage suit les questions qu'on se pose (« je montre mes vues, pas ce que me paient
mes sponsors ») plutôt que la structure des tables :

| Groupe         | Clés                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------- |
| **Argent**     | `adsense`, `sponsorships`, `affiliation`, `inKind`, `otherRevenue`, `expenses`, `totals` |
| **Audience**   | `views` (vues, heures vues, likes, commentaires), `subscribers`                          |
| **Entreprise** | `company` (SIRET, TVA, adresse — jamais le nom, qui est public)                          |

**Masquer une composante d'argent masque les totaux, et ce n'est pas négociable.** Le CA
est la somme de ses composantes : l'afficher à côté de celles qui restent visibles
annoncerait la manquante par simple soustraction. `resolveMasks` force donc `totals` dès
qu'une clé de `MONEY_COMPONENT_KEYS` est cochée, et l'écran de réglages affiche la case
cochée **et désactivée**, avec le motif à la place du sous-titre.

Deux cibles supplémentaires n'ont pas de case parce que l'API n'expose pas de granularité
plus fine à ces endroits : `manualCash` (ce que `manualCashCents` agrège — affiliation,
sponsos et le reste) et `cash` (l'encaissé, soit l'AdSense en plus). Chacune est masquée
dès qu'une des familles qu'elle agrège l'est — **sur une somme, le maillon le plus discret
décide**.

`revenueMaskKey(categoryId, nature)` (`domain/privacy/services/privacy.ts`) ramène une
catégorie de revenu à sa clé, par **identifiant fixe** et jamais par libellé : renommer
« Sponsors » en « Partenariats » est permis et ne doit pas démasquer les montants. Une
catégorie créée à la main tombe dans `otherRevenue`, ou `inKind` si sa nature le dit.

#### Texte ou graphique : deux masquages, une seule règle

| Où                                    | Ce qu'on fait | Pourquoi                                                                     |
| ------------------------------------- | ------------- | ---------------------------------------------------------------------------- |
| Cartes, tableaux, listes, infobulles  | `•••`         | on lit un chiffre, on peut lire qu'il est masqué                             |
| Barres, anneaux, courbes, classements | **zéro**      | un trou dans une pile dont le total est connu se lit aussi bien qu'une barre |

C'est toute la difficulté du module, et elle tient en une phrase : **retirer une valeur
d'un graphique en gardant le total revient à l'annoncer**. Le module ne masque donc jamais
un montant sans que ce qui le compose et ce qu'il compose ne suivent — d'où l'ordre imposé
partout, **masquer les composantes puis composer**, jamais l'inverse :

- `MoneyChart` **retire la catégorie masquée de ses séries** ; la ligne « net » et le total
  du titre se recalculent sur ce qui reste, il n'y a donc aucune soustraction possible. Le
  total du titre passe quand même à `•••` (`totals` est forcé) et le sous-titre annonce
  combien de catégories la confidentialité a retirées, à côté de celles que la légende a
  repliées — les deux ne se défont pas au même endroit ;
- `DonutBreakdown` / `RankingBars` écartent déjà les valeurs nulles : une part masquée
  vaut zéro et disparaît, total et longueurs se recalculant seuls. Quand **tout** est
  masqué, la prop `masked` remplace le message de vide par `MASKED_BREAKDOWN_LABEL`
  (`charts/maskedLabel.ts`) — « aucun revenu » et « masqué » mènent au même écran vide mais
  ne se corrigent pas au même endroit ;
- `withMoney(rows, options, mask)` applique le masque **avant** `grossRevenue` /
  `netProfit`, si bien que la colonne « CA » du tableau des vidéos retombe toujours sur la
  somme des colonnes affichées à sa gauche ;
- `AudienceChart` et `InstagramChart` posent leurs séries masquées à zéro plutôt que de les
  interrompre : une courbe qui s'arrête, ou un axe qui se rétrécit, donne déjà l'ordre de
  grandeur de ce qu'on vient de retirer.

`privacy.change()` efface aussi la **variation en pourcentage** d'une valeur masquée : elle
ne livre aucun montant, mais masquer un chiffre en laissant lire « +140 % » n'est pas
masquer grand-chose.

### `videoStatSnapshot`

Table `video_stat_snapshots` (migration 14) : un relevé daté des compteurs d'une vidéo,
clé `(video_id, date)`, écrit par `SqliteVideoRepository.upsertStats` à chaque collecte.

`videos` ne porte qu'un **cumul depuis la sortie**, écrasé à chaque passage : il dit
« cette vidéo a fait 40 000 vues », jamais « elle en a fait 800 le mois dernier ». Or
c'est cette seconde question qu'on pose devant un catalogue.

Même parti pris que `channel_snapshots` : une ligne CUMUL par jour, dont on prend la
**différence** entre deux dates pour obtenir un flux. `sumStatsOverRange(ids, range)`
renvoie, par vidéo, `dernier relevé ≤ to` moins `dernier relevé < from`. L'écart est
planché à zéro — YouTube révise ses chiffres à la baisse, et une période ne doit pas
afficher −12 vues.

**Une vidéo sans relevé antérieur à la période est absente du résultat**, et
`periodViews` vaut alors `null` (affiché « — », jamais « 0 ») : sur une vidéo sortie il y
a deux ans, afficher son cumul dans une colonne « sur la période » serait faux d'un
facteur cinquante.

Un seul relevé par jour, le dernier écrasant le précédent : la collecte tourne toutes les
heures, et douze lignes quotidiennes par vidéo ne diraient rien de plus.

**L'historique commence à la première collecte suivant la migration.** La colonne « Vues
(période) » n'apparaît donc pas tant qu'aucune ligne ne sait répondre — une colonne
entièrement remplie de « — » se lirait comme une panne.

### `planning` — poser le travail dans le temps qui reste

Trois tables, un moteur, et une règle de déplacement qui gouverne tout le reste.

`WorkHours { id, weekday, startTime, endTime }` — table `work_hours`. **0 = lundi**, même
convention que `bucketStart`. **Plusieurs lignes par jour** : une journée coupée par la
pause du midi est le cas normal, et une seule plage ferait poser un montage à 12 h 30. Un
jour sans aucune ligne n'est simplement pas travaillé — c'est ce qui remplace un
« actif oui/non » qui n'aurait rien dit de plus. L'écriture est un **remplacement total**
(`PUT`), comme `brandIds` : faire des différences ligne à ligne demanderait des
identifiants stables à un formulaire qui n'en a aucun besoin.

`PlanningSettings` — table `planning_settings`, **ligne unique** (`id = 'default'`), comme
`company`. Porte l'adresse Home Assistant, le jeton, le calendrier cible, les calendriers
à respecter, et la forme des créneaux (`minBlockMinutes`, `maxBlockMinutes`,
`breakMinutes`, `slotGranularityMinutes`, `horizonDays`, `pushToCalendar`). Le **jeton ne
sort jamais de l'API** : `PlanningSettingsView` le remplace par `hasToken`, et seul
`SqlitePlanningSettingsRepository.token()` le lit — même règle que `refreshToken` sur les
chaînes, pour la même raison.

`PlanningItem { id, productionId, stepId, todoId, label, plannedMinutes, sequence, status }`
— table `planning_items`. **La pile de ce qui est en cours.** Une étape s'y ajoute à
**deux mailles, au choix** : **en bloc** (`stepIds` → une seule ligne, `todo_id NULL`,
durée = somme de ses tâches ouvertes) ou **tâche par tâche** (`todoIds` → une ligne
chacune). On sait qu'on veut « faire le montage cette semaine » bien avant de savoir par
quelle sous-étape commencer : imposer le détail faisait renoncer à planifier. Pour une
même étape **le dernier choix l'emporte** — l'ajouter en bloc retire ses lignes de tâche
encore en attente, en détailler les tâches retire son bloc — sinon les mêmes heures
seraient posées deux fois. Le bloc se ferme quand l'étape est cochée, y compris par sa
**dernière tâche** cochée depuis une fiche (`ManageTodos.syncStep` → `closeForStep`). `todo_id`
désigne `step_todos` **ou** `production_todos` — aucune clé étrangère n'est possible,
exactement comme `production_todo_checks`. Index unique sur
`(production_id, COALESCE(step_id,''), COALESCE(todo_id,''))` : remettre la même tâche
dans la pile **la rouvre** au lieu d'échouer, parce que c'est le geste normal.

**La pile se vide d'un coup** (`useClearPlanningItems`, `DELETE /api/planning/items`) :
c'est le geste de reprise en main sur un planning laissé de côté, et le proposer ligne à
ligne obligerait à cliquer trente fois. Comme pour un retrait unitaire, les créneaux
**approuvés** restent — ils racontent du temps réellement passé —, aucune tâche n'est
décochée (retirer de la pile n'a jamais voulu dire « ce n'est plus à faire », seulement
« pas dans ce planning »), et **rien n'est replanifié**.

**L'ordre de travail se déduit, il ne se règle pas dans la pile** :
l'ordre de la file d'attente d'abord (`productions.planned_date`, sans date en dernier, puis
`productions.sort_order`), puis `production_steps.sort_order`,
puis `sequence` — posé dans l'ordre des tâches au moment de l'ajout. On finit une vidéo
avant d'attaquer la suivante, et le tournage avant le montage. Le tri vit dans le seul
`ORDER BY` de `SqlitePlanningItemRepository.findAll`.

Il est **strictement respecté** par le moteur : la ligne n+1 ne reçoit pas de créneau avant
que la n ait eu toutes ses minutes.

Un rang propre à la pile, réglable à la main, existait avant (`POST /items/reorder`, deux
flèches dans l'écran) : il pouvait **contredire la file de production**, et deux ordres
concurrents pour la même question finissent toujours par se répondre différemment. Il a été
retiré ; on change les priorités en réordonnant la file sur `/production`, et l'écran le
dit avec un lien.

**Les durées.** `production_steps.default_minutes`, `step_todos.default_minutes` et
`production_todos.default_minutes` sont **nullables et non à zéro** : « je ne sais pas » et
« ça ne prend pas de temps » sont deux réponses différentes, et seule la première fait
retomber la tâche sur la durée de son étape, puis sur `FALLBACK_MINUTES` (60).

#### La règle de déplacement

**Il n'y a pas de colonne `status` sur `production_slots`.** `origin`
(`manual` | `planner`) dit qui a posé le créneau, et le `done` existant dit s'il est
approuvé. Un troisième champ redirait la même chose et finirait par la contredire —
« suggéré » n'est rien d'autre que `planner` et pas encore `done`.

Il en découle une règle unique, écrite une seule fois dans
`SqliteProductionSlotRepository.clearSuggestions` : **le moteur ne réécrit que
`origin = 'planner' AND done = 0`**. Un créneau approuvé raconte du temps déjà passé ; un
créneau posé à la main a été voulu là où il est. Ni l'un ni l'autre ne bouge jamais.

Déplacer un créneau au doigt le fait passer en `manual` — c'est
`updateProductionSlotSchema` qui autorise ce champ, **et lui seul** : sans lui, zod
l'aurait silencieusement filtré et le glisser-déposer aurait été annulé au replacement
suivant.

#### Le moteur (`domain/planning/services/scheduler.ts`)

Fonction **pure**, sans accès aux dépôts : plages travaillables, occupations, tâches
ordonnées → blocs. C'est ce qui permet de la rejouer autant qu'on veut (« réorganiser ce
jour », « repositionner tout ») sans dépendre de ce qui est déjà en base.

Les **occupations** réunissent les événements de l'agenda et les créneaux immobiles
(approuvés ou manuels). Une tâche plus longue que `maxBlockMinutes` est **découpée en
plusieurs séances** ; le reliquat final est posé même sous `minBlockMinutes`, sinon les
dernières minutes ne trouveraient jamais leur place et la ligne resterait ouverte à vie.

`notBefore` — **un jour et une heure**, `{ date, minutes }` — vient du navigateur, jamais
de l'horloge du serveur : l'API tourne en UTC dans un conteneur, et s'y fier proposerait
un créneau à 9 h alors qu'il est midi. Même raison pour `from`, envoyé par le front
(`localToday()`).

**Le jour fait partie de l'information, et ce n'est pas un détail.** Le plancher portait
autrefois sur le _premier jour de l'horizon_ (`offset === 0`), ce qui revient au même tant
que le placement repart d'aujourd'hui — et diverge silencieusement dès qu'il repart d'une
date passée (matérialiser une session d'hier, arrêter un chronomètre lancé la veille). Le
moteur ferme désormais **entièrement** tout jour antérieur à `notBefore.date` et ne
tronque que celui qui est réellement aujourd'hui : aucune suggestion ne peut tomber avant
l'instant présent, quel que soit le chemin d'appel.

`ManagePlanning.replan()` en tire deux garde-fous de plus : `from` est **ramené** à
`notBefore.date` s'il lui est antérieur, et un `onlyDate` déjà écoulé ne fait **rien** —
réorganiser une colonne passée n'a pas d'objet, et la ramener à aujourd'hui réécrirait un
autre jour que celui qu'on a désigné.

Le couple voyage sous les noms `nowDate` / `nowMinutes` dans **tous** les corps de requête
qui replanifient (`/replan`, `/items`, `/slots/:id/approve`, `/time-entries/:id/slot`,
`/production-time/:id/stop`). Côté front, `planningNow()` les pose une fois pour toutes et
se spread dans chaque mutation : un seul appel qui les oublierait rouvrirait la faille.

#### La swimlane des vidéos

`PlanningBoard.productions` porte une `PlanningProductionSpan` par vidéo dont la fenêtre
`startDate → plannedDate` recoupe la période. Elle se dessine **au-dessus des heures**,
avant la grille : « sur quoi suis-je censé travailler ces jours-ci » se lit avant « à
quelle heure ». Une vidéo sans aucune des deux dates n'a pas de fenêtre et n'apparaît pas
— la poser sur le jour courant inventerait une échéance.

Le recoupement est calculé **dans `ManagePlanning.spans()` et non en SQL** : le `range` du
dépôt de productions filtre sur la seule `plannedDate`, ce qui laisserait de côté une
vidéo commencée la semaine dernière et attendue la semaine prochaine — précisément celle
sur laquelle on travaille aujourd'hui. La file d'attente se compte en dizaines de lignes.

Les bornes renvoyées sont **celles de la production**, jamais celles de la période : c'est
ce qui permet à la grille de savoir quel côté déborde du cadre et de laisser ce bord-là
carré. Une barre arrondie qui s'arrête net au bord se lirait comme une échéance.

#### Deux modes de placement, et un seul réécrit la journée

`ManagePlanning.replan({ mode })` :

- **`incremental`** (le défaut) — rien n'est effacé. **Ajouter une vidéo** (`addTargets`)
  le borne en plus aux lignes qu'il vient de créer ou rouvrir (`onlyItemIds`) : le reste à
  couvrir des **autres** lignes (créneau supprimé ou raccourci, estimation recalée) était
  sinon reposé au passage, en tête de pile, et toute la semaine prévisualisée se
  recomposait. Il attend désormais « Repositionner ». Les créneaux déjà posés comptent comme
  occupation, et le reste à couvrir d'une ligne tombe à zéro dès qu'elle a ses créneaux :
  seules les minutes qu'aucun créneau ne couvre reçoivent une place. C'est le mode de tout
  ce qui se déclenche **tout seul** — ajouter une vidéo, approuver, arrêter un chronomètre,
  matérialiser une session.
- **`full`** — table rase, réservé à `POST /api/planning/replan`, c'est-à-dire au bouton
  « Repositionner ».

**Réécrire un agenda est une décision, pas un effet de bord.** Un replan complet déclenché
par une suppression de ligne réécrivait toute la journée sans qu'on l'ait demandé — et, la
route ne transmettant pas `nowMinutes`, il reposait des créneaux à des heures déjà passées.
Retirer une ligne de la pile ne replanifie donc plus rien : elle emporte seulement **ses
propres créneaux non approuvés**, les approuvés restant puisqu'ils racontent du temps passé.

#### Le replan complet est un effacement, pas un ajustement

`ManagePlanning.replan()` **efface les suggestions déplaçables puis repose tout**.
Chercher quoi bouger reviendrait à réimplémenter le moteur à l'envers, et un placement à
moitié appliqué laisserait deux créneaux au même endroit — exactement ce que le replan
doit corriger.

L'ordre des deux opérations est un piège à lui seul : **le nettoyage vient avant le calcul
du reste à faire.** Ce qui survit à l'effacement — les créneaux manuels, et ceux des autres
jours quand on ne réorganise qu'une colonne — couvre déjà du travail ; le compter après les
avoir effacés est la seule façon de ne pas poser deux fois les mêmes heures. D'où
`minutes = plannedMinutes - approvedMinutes - scheduledMinutes`.

Un replan **complet** efface aussi les suggestions **passées jamais approuvées**
(`clearSuggestions(null, to)`) : elles n'ont rien raconté, et les laisser traîner ferait
croire que ce travail est déjà casé.

#### Poser un créneau à la main depuis la pile

`ManagePlanning.placeItem(itemId, { date, startTime, minutes? })` — le glisser-déposer
d'une ligne de « En cours » vers la grille. Le créneau naît **`manual`** (on vient de
choisir le moment, le prochain « Repositionner » n'a pas à le défaire) et garde son
`itemId`, si bien que le moteur le compte comme couverture. **Rien n'est replanifié.**

**On peut en poser autant qu'on veut sur la même ligne**, y compris quand elle est déjà
entièrement couverte : un montage de trois heures se fait souvent en trois soirées, et un
refus au motif que le compte est bon obligerait à gonfler l'estimation pour contourner
l'outil.

`defaultSlotMinutes(item, sizing)` décide de la durée : le **reste à couvrir** d'abord
(`plannedMinutes − approvedMinutes − scheduledMinutes`), plafonné par `maxBlockMinutes` ;
quand il ne reste rien, `minBlockMinutes`. Elle est **dupliquée à l'identique côté front**,
comme `slotMinutes` — le bloc fantôme qui suit le curseur doit faire exactement la taille
du créneau qui sera posé, sinon il saute de hauteur au relâchement. Le front envoie donc
`minutes` explicitement : entre le début du geste et le lâcher, un autre créneau a pu
changer le reste à couvrir.

#### Le chronomètre lancé depuis un créneau

`POST /api/planning/slots/:id/start-timer` est **l'autre chemin vers le même résultat
qu'`approve`** : au lieu de confirmer après coup un temps qu'on estime, on le mesure
pendant qu'on travaille.

Le lien tient dans `production_slots.time_entry_id`, **sans colonne supplémentaire** : le
démarrage l'écrit, et l'arrêt s'en sert (`findByTimeEntry`) pour retrouver le créneau à
compléter.

**Le créneau est déplacé à l'instant du démarrage, et cet instant vient du navigateur**
(`date` + `startTime`, obligatoires dans `startSlotTimerSchema`). Il ne peut pas venir de
`TimeEntry.startedAt`, qui est un horodatage **UTC** produit par
`new Date().toISOString()` : en extraire l'heure posait le créneau deux heures trop tôt en
été. À l'arrêt, **seule la durée** est reprise de la session — elle ne dépend d'aucun
fuseau — et la fin se calcule depuis le début déjà posé en heure locale.

Le créneau passe en `manual` dès le démarrage : on travaille dessus, le replan n'a plus à
le déplacer, et on le voit au bon endroit pendant que le chronomètre tourne. La
sous-étape vient de la ligne de pile que le créneau couvre, si bien que le temps se range
à la même maille que ce qui avait été estimé sans rien demander de plus.

À l'arrêt (`ManagePlanning.stopTimer`, appelé par `POST /api/production-time/:id/stop`),
le créneau **cesse d'être une suggestion** : ses horaires sont recalés sur le début et la
durée réels, il passe en `done` **et** `manual` — donc immobile —, il est publié dans
l'agenda, puis le reste est replanifié.

**Un chronomètre lancé depuis une fiche de vidéo aboutit au même résultat.** Il n'a aucun
créneau lié : l'arrêt lui en **crée** un, `manual` et `done`, posé au début local de la
session, relié par `time_entry_id` et publié dans l'agenda — exactement ce que fait
`slotFromTimeEntry`. C'était la moitié du chemin auparavant : la session s'arrêtait sans
rien laisser dans le planning, et il fallait aller cliquer « en faire un créneau » sur la
fiche pour que l'heure existe ailleurs que dans un total. Le geste était systématique,
donc il n'avait pas à être un geste.

`startDate` / `startTime` viennent **du navigateur** (`localStartOf(entry.startedAt)`,
à côté de `planningNow`) : `startedAt` est un horodatage UTC, et en extraire l'heure côté
serveur poserait le créneau deux heures trop tôt en été. Sans eux, la session s'arrête
sans créneau — mieux vaut ça qu'une heure inventée.

Deux différences volontaires avec `approve` :

- **`plannedMinutes` n'est pas gonflé.** Le temps mesuré se déduit de l'estimation : après
  40 minutes chronométrées sur une tâche estimée à 45, il reste 5 minutes que le replan
  ira caler. Un chronomètre mesure, il ne renégocie pas la charge.
- **La question « as-tu terminé ? » est posée APRÈS coup, pas avant**, et **quel que soit
  le chemin par lequel le chronomètre a été lancé**. L'arrêt rend `{ entry, completable }` ;
  `completableOf` préfère la ligne de pile quand il y en a une — c'est elle qui porte le
  libellé de ce qui avait été planifié — et retombe sinon sur la session elle-même, qui
  porte son étape et sa sous-étape, demandées au démarrage précisément pour ça. `itemId`
  vaut alors `null`, et ça ne change rien : ce qui compte est la **tâche à cocher**, et
  c'est elle qui retire au passage la ligne de pile s'il y en avait une. `null` seulement
  quand il n'y a **rien à cocher** — une session « sans étape » ne ferme rien, et la
  question n'aurait pas de réponse possible. L'écran s'en sert pour ouvrir
  `FinishWorkDialog`.

  On ne peut pas répondre à la place de l'utilisateur : arrêter un chronomètre est souvent
  une pause, et cocher d'office ferait disparaître de la pile un travail à moitié fait. Ne
  **rien** proposer, en revanche — ce que faisait la version d'avant — laissait la ligne
  traîner jusqu'à ce qu'on aille l'y retirer à la main alors même que le travail venait
  d'être fait.

Démarrer sur un créneau alors qu'un chronomètre courait **sur un autre créneau** complète
d'abord celui-là : le laisser arrêter par `TrackTime.start` figerait sa durée sans jamais
recaler son créneau, qui resterait une suggestion alors que le travail a eu lieu.

Un chronomètre lancé depuis une fiche de production n'a aucun créneau lié : l'arrêt se
contente alors d'arrêter la session.

#### Approuver n'est pas terminer

C'est toute la mécanique de `ManagePlanning.approve()`, et elle fait **quatre** choses pour
un clic — d'où le use case propriétaire, les routes ne touchant jamais la pile :

1. une `TimeEntry` est créée : c'est elle qui fait monter le compteur de la vidéo ;
2. le créneau est **redimensionné sur le temps réellement passé** (approuver 30 min d'un
   bloc de 45 laisse un bloc de 30), puis figé — la grille se lit comme un journal de ce
   qui a eu lieu, et ça évite de stocker la durée une seconde fois ;
3. il est publié dans l'agenda, **si** la connexion existe. L'échec est **avalé** : le
   temps passé est déjà enregistré, l'événement est du confort ;
4. `finished` décide de la suite. **Oui** : `complete()` ferme la ligne — voir plus bas.
   **Non** : `plannedMinutes` est recalé sur `approvedMinutes + durée prévue du créneau`,
   et le replan repose un créneau de cette durée. Répondre à la place de l'utilisateur
   ferait disparaître de la pile un travail à moitié fait, ou l'y laisserait pour toujours.

**Fermer une ligne de pile passe TOUJOURS par `ManageTodos`** (`ManagePlanning.complete`,
appelé par `approve(finished: true)` comme par la réponse « Terminé » de l'arrêt de
chronomètre). Le geste qui compte n'est pas de fermer la ligne mais de **cocher la
tâche** : c'est elle qui fait monter l'avancement de la vidéo, coche l'étape quand c'était
la dernière tâche, et retire la ligne de la pile au passage. `approve` appelait
`todos.check` directement : la tâche était bien cochée, mais l'étape restait ouverte et la
barre de progression ne bougeait pas d'un pixel. Une ligne qui couvre une **étape entière**
(aucune tâche à viser) coche l'étape, par `toggleStep`.

`unapprove` retire la session et rend le créneau mobile. La durée d'origine, elle, ne
revient pas : l'approbation l'a recalée sur le temps vécu, et l'estimation d'avant n'est
écrite nulle part. `calendarUid` est **conservé** — l'événement est toujours dans l'agenda
et rien ne permet de l'en retirer ; le garder évite d'en créer un second.

#### Home Assistant : ce qu'on peut, et ce qu'on ne peut pas

`infrastructure/planning/api/HomeAssistantClient.ts`. L'API REST permet de **lister** les
calendriers (`GET /api/calendars`), de **lire** leurs événements
(`GET /api/calendars/<entity>?start=&end=`) et d'en **créer** un
(`POST /api/services/calendar/create_event`). Elle ne permet **ni de modifier ni de
supprimer** : le core n'expose aucun service pour ça.

**C'est cette limite qui décide de toute l'architecture du planning.** Les suggestions
vivent dans l'outil, où elles se déplacent et se suppriment librement ; **seul un créneau
approuvé part dans l'agenda**, précisément parce qu'il ne bougera plus. Pousser les
suggestions laisserait au premier replan une traînée d'événements fantômes impossibles à
retirer.

**Rendez-vous libres** (`POST /api/planning/appointments`, `ManagePlanning.createAppointment`) : pour
l'Intendant du QG (« resto à 19 h 30 », « appel à 15 h »). Seulement dans un des agendas lus comme
ceux d'Aymeric (`busyCalendarIds`, le premier par défaut), jamais dans l'agenda d'organisation ni
dans ceux de Mealie. **Renommer, déplacer, supprimer** (`PATCH` / `DELETE /api/planning/appointments`,
mêmes agendas, 400 sinon) passent par l'**API WebSocket** de Home Assistant (`/api/websocket`, même
jeton, WebSocket natif de Node) : `calendar/event/update` et `calendar/event/delete`, sans
`recurrence_id`. Le `PATCH` relit l'événement au jour annoncé (404 s'il n'y est pas) pour garder ce
qui ne change pas ; un agenda qui refuse l'update (`not_supported`, Google) reçoit le nouvel événement
**puis** perd l'ancien. 204, 404 introuvable, 502 avec le message de HA. Le reste du planning ne
publie toujours que du définitif.

Les heures sont lues **textuellement** dans la chaîne renvoyée
(`2026-09-04T14:00:00+02:00` donne 14 h 00) et écrites **sans décalage**
(`2026-09-04 14:00:00`, que Home Assistant interprète dans son propre fuseau). Passer par
un `Date` recomposerait l'heure dans le fuseau du serveur — UTC — et décalerait la journée
de deux heures en été.

Les événements de **journée entière** sont affichés mais **n'occupent rien** : « congés »
couvrirait 24 h et rendrait la journée impossible, alors qu'ils servent surtout à
étiqueter.

Une lecture d'agenda qui échoue **ne fait pas échouer le planning** : la grille sort sans
occupations externes, avec `calendarError` renseigné. Une page vide dirait moins qu'une
page qui prévient qu'elle est incomplète.

### `todoApp` — les tâches de l'app Todo dans le planning

L'app Todo (dépôt voisin `../todo`, Fastify + SQLite, API REST) porte les tâches du
quotidien, avec un **jour** (`dueDate`) et une **durée** (15 | 30 | 60 | `null`), mais
**pas d'heure**. Le planning les affiche sous chaque jour et permet de leur en donner une.

**Todo reste la source de vérité.** Rien n'est copié : `ManageTodoTasks.forBoard` relit
l'API à chaque ouverture du board, et cocher ici coche là-bas
(`POST /api/tasks/:id/complete`). Le studio ne possède que l'**heure** :
`TodoPlacement { taskId, date, startTime, minutes }`, table `todo_placements`
(migration 28), une ligne par tâche placée.

Trois règles, toutes dans `ManageTodoTasks` :

- **Une tâche en retard s'affiche sous aujourd'hui**, comme dans l'app Todo
  (`TodoTaskView.overdue`, `dueDate` gardant l'échéance réelle). « Aujourd'hui » vient du
  navigateur (`?today=` sur `/board`) — le serveur est en UTC. Deux lectures : tout ce qui
  est daté dans la période (faites comprises, affichées barrées), puis, si aujourd'hui est
  à l'écran, les tâches **ouvertes** datées d'avant la période.
- **Poser une tâche sur un autre jour déplace son échéance dans Todo** (`PATCH dueDate`),
  **avant** d'écrire le placement : si Todo refuse, rien n'est posé. `date` d'un placement
  vaut donc toujours l'échéance de la tâche.
- **Un placement périmé se nettoie à la lecture** : tâche reportée ou supprimée depuis
  l'app → son heure n'a plus d'objet. Aucune clé étrangère n'est possible (autre base).
  **Seule une lecture réussie nettoie** : une Todo injoignable ne doit rien effacer.

**Une tâche placée occupe son heure pour le moteur** (`busyBlocks`, ajouté aux occupations
de `replan`), lu en **base locale** : un replan ne dépend jamais d'une autre machine. Une
tâche faite continue d'occuper — le temps a été pris.

Connexion : `todo_base_url`, `todo_api_key`, `todo_tags` sur `planning_settings`. La clé
est **chiffrée** par `SecretBox` (contexte `todo:apiKey`), la même instance que l'export ;
seul `ManageTodoTasks` chiffre et déchiffre. Elle est **facultative** : une instance Todo
sans `APP_PASSWORD` répond sans clé. `TODO_BASE_URL` / `TODO_API_KEY` l'emportent sur
l'écran (409 si on tente de les changer depuis l'écran). `PlanningSettingsView.todo`
(`TodoConnectionView`) n'expose que la provenance de la clé (`env | app | unreadable | null`).
`todo_tags` filtre par tag (`tagsMode=any`) ; Todo convertit lui-même les noms en slugs.

Côté grille (`PlanningGrid`) : une rangée « Todo » sous les en-têtes (tâches **sans heure**,
case à cocher, durée, retard en rouge), et les tâches placées en blocs dans les colonnes.
Les blocs Todo réutilisent **les mêmes états de geste** que les créneaux (`drag`, `resize`),
avec une clé préfixée `todo:` — donc les mêmes repères (heure dans la gouttière, trait de
visée). Le dépôt venu de la rangée passe par le même mécanisme que la pile : la prop
`pendingItem` est devenue `pendingGhost { label, color }`, alimentée par l'écran avec une
ligne de pile **ou** une tâche Todo. Allonger un bloc ne change que `minutes` dans le studio :
Todo ne connaît que 15/30/60.

**« À faire aujourd'hui »** (`TodayTodos`, sous la pile « En cours ») rappelle les tâches
Todo du jour **non faites**, en retard comprises : retard d'abord (le plus ancien en tête),
puis celles qui ont une heure, dans l'ordre de la journée, puis celles « à caler ». Cocher
coche dans Todo et fait sortir la ligne — c'est un rappel, pas un journal. La ligne se
glisse sur la grille comme depuis la rangée Todo (`onPickTask`, même `pendingTask`), la
case neutralisant son `pointerdown`. Le panneau **ne dépend pas de la fenêtre affichée** :
tant qu'elle contient aujourd'hui, il lit le board ; sinon `usePlanningBoard(today, today,
{ enabled })` fait une seconde lecture bornée au jour même, désactivée le reste du temps.
Absent quand Todo n'est pas connecté.

### `instagram` — le rythme de publication

> **Depuis le 2026-09-23 : l'API Graph est remise en place, et c'est la seule voie.**
> L'ancien repli « profil public » (sans compte Meta — `InstagramProfileClient`,
> `web_profile_info`/SearchAPI/page, le champ `profile` générique de Paramètres → API) a
> été **entièrement retiré** : Instagram redevient `collectable: false` côté
> `PROVIDERS` (comme YouTube), et toute collecte passe par `/api/instagram/collect`, un
> jeton par compte. `/instagram` demande toujours l'aperçu **au jour** (quelle que soit la
> maille des filtres) et se lit en trois blocs : une **alerte de jeton** en tête si un
> compte expire sous dix jours ou a expiré ; les **chiffres clés sur une ligne** (Stories,
> Abonnés + gain, Publications, **Portée**, **Interactions**) ; **tous les graphiques
> ensemble, en onglets** (`InstagramChart` : Activité, Abonnés, Gain par jour) ; puis le
> **calendrier des publications façon contributions GitHub** (`PostsCalendar` : une
> colonne par semaine, lundi en haut, clic sur une case = ses publications, avec
> vues/portée/j'aime/commentaires/enregistrements quand l'API Graph les a mesurés).
> Paramètres → Instagram porte le **formulaire de connexion** (nom d'utilisateur,
> identifiant Meta, jeton longue durée, expiration), l'archivage/suppression d'un compte,
> le bouton « Rafraîchir le jeton » (`useRefreshInstagramToken`) et la collecte d'un seul
> compte (`useCollectInstagramAccount`) — plus rien de tout ça dans Paramètres → API, qui
> ne parle plus que de ce qui _sort_ du studio (voir `integration`).
>
> **Les stories ne sont pas lisibles sans jeton** : c'est ce qui borne tout le module à
> l'API Graph — aucune voie publique n'existe, contrairement aux abonnés ou aux
> publications. Un compte sans jeton n'a donc plus sa place ici (`collectOne` refuse en
> 400). **Plus de saisie manuelle** (retirée le 2026-09-23, avec `ig_story_log`,
> `StoryCounter`, `storyBadge` et la route `/api/instagram/stories/:date`) : une story vit
> 24 h dans l'API, et la collecte tourne toutes les heures (`Config.collectCron`, défaut
> `0 * * * *`) — elle la voit donc forcément, tant que le serveur ne reste pas arrêté une
> journée entière. `upsertStory` dédoublonne par `ig_media_id` (`ON CONFLICT DO NOTHING`),
> si bien qu'une même story vue à plusieurs passages n'est comptée qu'une fois : le compte
> automatique est déjà exact, pas seulement « une valeur à l'instant T ».

`ig_story_log` (migration 32) reste en base, **morte** : la supprimer imposerait de
recréer la table pour rien. Voir « Les référentiels ne se sèment qu'une fois » pour le
même principe appliqué ailleurs — ici ce n'est pas un référentiel mais une table
abandonnée, même traitement que `productions.notes`.

- **Graphique d'activité** (`ActivityChart`, **premier onglet** d'`InstagramChart`) :
  stories et publications en barres, abonnés gagnés en ligne, **un seul axe** — trois
  comptes par jour du même ordre de grandeur, qu'on veut lire ensemble (« publier fait-il
  venir du monde ? »). Le total d'abonnés, d'une autre échelle, a son propre onglet.

Un domaine **à part** et non une `channel` de plus. Une chaîne YouTube et un compte
Instagram ne mesurent pas les mêmes choses : `daily_metrics` porte des minutes vues, une
durée moyenne de visionnage et des revenus AdSense, dont aucun n'a de sens ici ; `videos`
porte des compteurs YouTube. Les mélanger laisserait la moitié des colonnes à `NULL` des
deux côtés, et le premier calcul de moyenne serait faux. Deux écrans, deux collectes, et
l'argent continue de se rattacher aux chaînes.

#### La contrainte qui décide de tout : les stories ne vivent que 24 heures

L'API n'expose les stories que pendant leur fenêtre de vie — **ni archivées, ni à la une,
ni par aucun autre point d'entrée**. « Combien de stories ai-je publiées ce mois-ci » n'est
donc pas une question rétroactive : c'est une question à laquelle on ne peut répondre que
si on a **archivé au fil de l'eau**. Trois conséquences, toutes assumées :

- **L'historique commence à la première collecte**, exactement comme
  `video_stat_snapshots`. `InstagramOverview.firstStoryDate` porte cet aveu, et l'écran
  l'affiche : avant cette date, un zéro veut dire « rien collecté », pas « rien publié ».
- **Une journée sans collecte est perdue pour de bon.** Le cron horaire couvre largement
  la fenêtre, mais un serveur arrêté 24 h laisse un trou définitif — d'où la priorité
  d'Instagram dans le scheduler.
- **Un jeton expiré fait perdre des stories**, pas seulement des chiffres. C'est ce qui
  justifie l'alerte en tête d'écran dès `tokenDaysLeft <= 10`.

`ig_stories.insights_at` à `null` distingue « pas encore mesurée » de « zéro vue », et il
reste à `null` **pour de bon** sur une story vue par **moins de cinq comptes** : Meta
refuse alors toute statistique. L'écran affiche « — », jamais 0.

#### Ce que Meta rend, et sous quelle forme

| Donnée                                                                  | Endpoint                                           | Forme                     | Rétention |
| ----------------------------------------------------------------------- | -------------------------------------------------- | ------------------------- | --------- |
| Profil (abonnés, publications)                                          | `/{ig-user-id}`                                    | valeurs courantes         | —         |
| `reach`                                                                 | `/{ig-user-id}/insights` `metric_type=time_series` | **série quotidienne**     | 90 j      |
| `views`, `total_interactions`, `accounts_engaged`, `profile_links_taps` | idem, `metric_type=total_value`                    | **un total par requête**  | 90 j      |
| Stories                                                                 | `/{ig-user-id}/stories`                            | les **actives** seulement | 24 h      |
| Publications                                                            | `/{ig-user-id}/media` + `/{id}/insights`           | liste + compteurs         | 2 ans     |

**`reach` est la seule métrique de compte disponible en série.** Tout le reste est un
`total_value` qu'il faut demander **jour par jour** — c'est ce qui borne `BACKFILL_DAYS`
à 30 : remonter trois mois coûterait près de quatre cents appels pour un seul compte.

**`impressions` est mort** (avril 2025), remplacé partout par `views` ; `profile_views` a
suivi. Demander une métrique dépréciée fait échouer **toute** la requête, pas seulement le
champ — d'où le repli métrique par métrique de `fetchDayTotals`, même parti pris que
`YouTubeAnalyticsClient.fetchDailyMetrics`.

#### Les quatre étapes de la collecte, dans cet ordre

`CollectInstagram.collectOne()` : **stories**, profil, compteurs quotidiens, publications.
L'ordre n'est pas indifférent — les stories passent en premier parce que ce sont les seules
données qu'aucun rattrapage ne retrouvera jamais, et un quota épuisé en fin de parcours ne
doit pas les faire manquer. Chaque étape est **isolée** : son échec est journalisé et
n'interrompt pas les autres.

Une story déjà mesurée n'est **pas remesurée** : ses chiffres sont figés et chaque appel
coûte du quota. `upsertStory` fait `DO NOTHING` — une réponse partielle ne doit jamais
remplacer par du vide ce qu'une collecte complète avait ramené. Même raison pour le
`COALESCE(excluded.x, x)` de `upsertDailyMetric`.

#### FLUX et CUMUL, comme partout

`stories`, `posts`, `reach`, `views` se somment dans le bucket **et** entre comptes ;
`followers` non — c'est un cumul dont on prend la dernière valeur du bucket, reportée sur
les périodes sans relevé (`GetInstagramOverview.buildSeries`, même mécanique que
`applyCumulativeTotals`). Le gain d'abonnés se mesure contre `findSnapshotBefore(from)` :
sans point de départ antérieur, 1 200 abonnés pourrait être un gain de 10 comme de 400.

`storiesPerDay` rapporte au **nombre de jours de la période**, pas aux jours de
publication : « 2,4 stories par jour » se compare d'un mois à l'autre, « 4 stories les
jours où j'en poste » ne dit rien du rythme. `activeDays` reste exposé à côté pour la
seconde lecture.

#### Le jeton — un seul flux, la connexion directe

**Un seul flux d'authentification : « Instagram API with Instagram Login »**
(`graph.instagram.com`, jetons préfixés `IGAA…`), sans Page Facebook. L'ancien flux
« … with Facebook Login » (`graph.facebook.com`, Page requise, `META_APP_ID`/
`META_APP_SECRET`) a été **retiré du code** le 2026-09-23 : ce studio ne s'en sert pas, et
le garder pour un cas jamais utilisé aurait doublé chaque branchement de
`InstagramClient` pour rien. `POST /accounts` ne prend qu'un champ `accessToken`, sans
distinction de flux.

Meta ne délivre **pas** de jeton perpétuel : un jeton longue durée vit 60 jours.
`ig_accounts.token_expires_at` existe pour que l'échéance soit visible avant la panne, et
`POST /accounts/:id/refresh-token` l'échange contre un neuf via
`graph.instagram.com/refresh_access_token` (`ig_refresh_token`) — **sans variable
d'environnement**, le jeton se suffit à lui-même (seule condition posée par Meta : au
moins 24 h d'existence).

Comme le refresh token des chaînes, **il ne sort jamais de l'API** : `findAll` renvoie des
`InstagramAccountView` où il est remplacé par `hasToken`, et les routes d'écriture
relisent la vue plutôt que de renvoyer l'entité qu'elles viennent d'écrire.

`exportEnabled` (migration 36, défaut `true`, même rôle que sur `Channel`) ne pilote que
`/api/export` — se règle depuis Paramètres → API, dans la ligne Instagram dépliée.

### `tiktok` — le profil public, en attendant mieux

#### Connexion OAuth (publication, depuis le 2026-11-05)

`TikTokConnection { id, openId, username, displayName, avatarUrl, scopes, encryptedAccessToken,
encryptedRefreshToken, accessExpiresAt, refreshExpiresAt }` — table `tiktok_connections`
(migration 65, `open_id` unique), **sans lien avec `tiktok_accounts`** (le profil public suivi).
Une app développeur TikTok **sandbox** (Login Kit + Content Posting API, Direct Post activé,
son compte en « Target users ») : `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, et la redirect URI
`TIKTOK_REDIRECT_URI` (défaut `PUBLIC_URL/api/tiktok/oauth/callback`, https obligatoire, à
déclarer **au caractère près** dans Login Kit). Scopes `user.info.basic,video.upload,video.publish`.

- `ManageTikTokConnection` — `status()`, `start()` (`state` en mémoire, 15 min), `complete()`,
  `completeFromUrl(url)`, `disconnect(id)`, et pour la mise en ligne `targets()` / `session(id)`. **Seul
  endroit où les jetons sont déchiffrés** (`SecretBox`, contextes `tiktok:access:<openId>` /
  `tiktok:refresh:<openId>`, 409 sans `SECRETS_KEY`).
- **Le studio n'est pas exposé, et TikTok ne l'appelle jamais** : c'est le navigateur qui revient
  sur la redirect URI. Si c'est le studio, `GET /api/tiktok/oauth/callback` termine et redirige
  vers `/parametres?onglet=tiktok&tiktok=connecte|erreur&message=`. Sinon (adresse https d'un
  autre site), on colle l'adresse de la page de retour dans `TikTokConnectionCard`
  (`POST /oauth/complete`), dans les minutes qui suivent.
- **Le refresh token tourne** : chaque rafraîchissement (5 min avant l'échéance du jeton
  d'accès) en rend un neuf, écrit aussitôt ; il vit 180 jours, au-delà il faut reconnecter.
- Écran : carte « Publier sur TikTok » en tête de Paramètres → TikTok (redirect URI à copier,
  comptes connectés, Connecter dans un nouvel onglet, champ de repli).

Ajouté le 2026-09-23, en même temps qu'Instagram migrait vers l'API Graph : TikTok
n'ouvre la sienne (`Display API`, `Content Posting API`) qu'à des partenaires validés,
hors de portée d'un studio individuel. Le module reprend donc **l'architecture de
l'ancien profil public Instagram**, adaptée à ce que la page de TikTok rend réellement
(voir `integration` pour le détail du scraper).

`TikTokAccount { id, username, name, profilePicture, color, isArchived, exportEnabled,
lastCollectedAt }` — table `tiktok_accounts` (migration 37), `username` **unique**. Créé
tout seul au premier relevé du profil configuré dans Paramètres → API
(`CollectTikTok.recordPublicProfile`), retrouvé ensuite **par nom d'utilisateur**
(`COLLATE NOCASE`) faute d'identifiant numérique lisible depuis la page publique — sans
jeton, il n'y a pas de distinction « connecté » / « public » comme sur Instagram, un seul
chemin existe.

`TikTokSnapshot { accountId, date, followersCount, followingCount, heartCount,
videoCount }` — table `tiktok_account_snapshots`, **CUMUL** journalier, même nature que
`ig_account_snapshots` et `channel_snapshots` : on garde la dernière valeur connue du
bucket, jamais une somme entre deux jours. Contrairement à Instagram, ces chiffres sont
des **entiers exacts** renvoyés par le JSON de la page — pas de compteur arrondi à
corriger.

`TikTokVideo { id, accountId, videoId, description, permalink, thumbnailUrl, postedAt,
date, views, likes, comments, shares, statsAt }` — table `tiktok_videos`, clé unique
`(account_id, video_id)`. Écrite **en un seul bloc** (`upsertVideo`) : la page publique
rend la vidéo et ses compteurs d'une traite, pas de second appel d'insights à orchestrer
comme sur Instagram (`setMediaInsights`). La liste des vidéos récentes n'est présente que
sur certains profils ; son absence n'empêche pas le relevé du compte de réussir, elle
laisse simplement `tiktok_videos` sans nouvelle ligne ce jour-là.

`GetTikTokOverview.execute({ from, to, granularity, accountIds })` — version réduite de
`GetInstagramOverview` : pas de stories, pas de compteurs quotidiens de portée (TikTok ne
les expose pas publiquement), juste `videos` (FLUX, compté par bucket) et `followers` /
`hearts` (CUMUL, dernière valeur connue reportée sur les buckets sans relevé, plus
`followersGained` par différence avec le relevé antérieur à `from`).

Écran `/tiktok` (nav conditionnelle, voir `withTikTok` dans `presentation/navigation.ts` —
n'apparaît que si un profil est configuré, même règle que `withDiscord`) : cartes Abonnés
(+ gain), Coeurs, **Publications** (bloc `tiktok.videos`, `TikTokVideosCard` : total = somme des
`videoCount` du dernier relevé — le seul chiffre exact, `tiktok_videos` n'archivant que les dix
dernières ; « +N sur la période » compté dans `tiktok_videos`, donc depuis la première collecte) ; `TikTokChart` (onglets Abonnés / Vidéos, même schéma que
`DomadooChart`) ; **dernières vidéos** en carrousel (`LatestTikTokCard`, bloc `tiktok.latest` : les 10 dernières **hors période** — `TikTokOverview.latestVideos` —, vues/j'aime/commentaires/partages du dernier relevé, « — » tant que `statsAt` est `null`), même `LatestCarousel` que YouTube et Instagram. Paramètres → TikTok
(`TikTokSettingsPage`) reprend `ProviderCredentialsCard provider="tiktok"` et la liste des
comptes (archiver/supprimer) — exactement l'ancien `InstagramSettingsPage` d'avant l'API
Graph.

### Vidéos et verticaux : un seul lieu de travail

`/production` (« Vidéos ») regroupe **tous les formats** : un vertical qui demande du travail se
prépare ici, avec script, créneaux et planning. Le champ **Format** de `ProductionDialog` (Vidéo
par défaut / Vertical, `FORMAT_LABELS`) est toujours proposé. `scopeOf(format)`
(`productionBlocks.tsx`) ne borne que pour `short` : la page **Verticaux** monte
`production.short.gantt`, le planning des seuls verticaux travaillés (la file de Vidéos, ses
pastilles et ses chiffres comptent les deux formats). Les tuiles de Verticaux affichent toujours
date et heure de sortie. Une production n'a qu'une date de sortie, sans heure.

### `live` — les directs (Production → Directs)

Écran `/directs` (`LivePage`, libellé « Directs »). Deux moitiés :

- **Les directs passés** : des `videos` ordinaires, repérées par `videos.live_started_at`
  (migration 75), lu dans `liveStreamingDetails.actualStartTime` de `videos.list` — la seule
  source que YouTube documente. Posé par `collectVideoStats` (fenêtre `VIDEO_STATS_WINDOW_DAYS`,
  jamais effacé : `COALESCE`), donc un direct de plus d'un an n'est pas repéré. Pic et moyenne
  de spectateurs simultanés : `live_peak_viewers` / `live_avg_viewers` (migration 76), lus dans
  YouTube Analytics (`averageConcurrentViewers`, `peakConcurrentViewers`, OAuth seulement) par
  `CollectMetrics.collectLiveViewers` ; `null` = pas mesuré (« — »). Lus par
  `GET /api/videos?live=true`. L'écran montre, sur la période du `PeriodPicker`, trois chiffres
  (nombre de directs, pic moyen, viewers moyens — moyennes sur les seuls directs mesurés) et
  l'historique en **liste** (`LivesHistoryTable`). Blocs ajoutables : `live.count`, `live.peak`,
  `live.average`, `live.history`, `live.ideas` (`blocks/liveBlocks.tsx`).
- **Les directs à faire** : `LiveIdea { id, title, notes, plannedDate, startTime, durationMinutes,
channelId }`, table `live_ideas`, CRUD nu (`/api/live-ideas`). Date et heure facultatives.
  `ManagePlanning.board` les rend dans `PlanningDay.lives` ; avec une heure, ils occupent leur
  plage pour le moteur (`liveBusy`), sans heure ils étiquettent le jour. Les mutations
  invalident `liveIdeas` **et** `planningBoard`.

### `comment` — ce que les gens écrivent, et ce qu'on en fait

`Comment { id, channelId, externalId, videoId, videoExternalId, authorName, authorAvatarUrl,
authorChannelId, text, likeCount, publishedAt, date, status, curatedAt }` — table `comments`,
clé unique `(channel_id, external_id)`. `CommentView` y ajoute la chaîne (nom, couleur,
miniature) et la vidéo (titre, miniature).

#### La contrainte qui décide de tout : un commentaire ne se retrouve pas

L'API ne rend les commentaires que **par pages antéchronologiques**, sans recherche ni
archive. « Le commentaire qui m'avait fait plaisir en mars » est introuvable en septembre :
il faudrait repaginer tout le catalogue pour tomber dessus. On les archive donc au fil de
l'eau, comme les stories Instagram — à cette différence près qu'un jour manqué **se
rattrape** ici, tant qu'on ne dépasse pas ce que la pagination peut remonter.

Une fois la ligne écrite, elle ne dépend plus de YouTube, et le statut qu'on lui a donné
non plus.

#### Le statut est la seule chose qui nous appartienne

| `status`      | Sens                                                             | Où il s'affiche               |
| ------------- | ---------------------------------------------------------------- | ----------------------------- |
| `new`         | pas encore regardé — **la file de tri**, pas un quatrième tiroir | onglet Commentaires           |
| `encouraging` | ça fait plaisir                                                  | Wall of Love, **au hasard**   |
| `idea`        | une demande, une proposition                                     | Propositions de la communauté |
| `ignored`     | vu, écarté. On ne le revoit plus                                 | nulle part                    |

**`SqliteCommentRepository.upsertMany` n'écrit ni `status` ni `curated_at`** — ni à
l'INSERT, ni dans le `DO UPDATE`. C'est toute la garantie du module : la collecte
redescend les mêmes commentaires à chaque passage, et un commentaire écarté doit le
rester. Le texte, les likes et l'avatar, eux, suivent : un commentaire édité doit
s'afficher tel qu'il est aujourd'hui.

Distinguer `new` d'`ignored` est ce qui permet de dire « il me reste 40 commentaires à
regarder » plutôt que de relire chaque jour ceux qu'on a déjà écartés. Il n'y a **pas de
suppression** : écarter se fait par le statut, et supprimer la ligne la ferait revenir
dans la file à la collecte suivante.

`curatedAt` retombe à `null` quand on remet un commentaire dans la file : il dit quand on
a tranché, et re-cliquer la décision active dé-tranche.

#### Deux colonnes pour la vidéo, et c'est délibéré

`videoExternalId` est toujours renseigné ; `videoId` ne l'est que si la sortie a déjà été
collectée. Les commentaires tombent aussi sur de vieilles vidéos, hors de la fenêtre de
collecte (dernière vidéo connue moins 7 jours) : exiger la clé étrangère ferait **perdre**
ces commentaires, alors qu'on peut parfaitement les afficher avec un lien YouTube. La
jointure est donc un `LEFT JOIN`, et `linkVideos(channelId)` rattrape les rattachements à
chaque collecte, une fois la vidéo enfin connue.

#### La collecte

`CollectComments` passe par **`commentThreads.list` avec `allThreadsRelatedToChannelId`**
et non par une boucle sur les vidéos : une seule série d'appels couvre tout le catalogue,
y compris une sortie d'il y a deux ans, pour **1 unité de quota par page de 100** — contre
1 unité **par vidéo** pour l'autre chemin.

Seuls les **commentaires de premier niveau** sont ramenés (`topLevelComment`). Les réponses
sont laissées de côté : sur un mur, c'est le message écrit spontanément qui compte, et la
plupart des réponses d'un fil sont les nôtres. Les commentaires dont
`authorChannelId === channel.externalId` sont **écartés** — ses propres réponses n'ont rien
à faire dans la file de tri.

**L'arrêt est anticipé** : on s'arrête dès qu'une page ne contient aucun commentaire
inconnu (`isKnown`), l'ordre étant antéchronologique. Sans ça, chaque passage horaire
repaginerait tout l'historique. Plafond de 20 pages.

Le jeton de la chaîne passe **avant** la clé API, même règle que `fetchVideoSnippet` : c'est
le seul chemin qui voie les commentaires d'une sortie non listée.
`allThreadsRelatedToChannelId` exige un identifiant de chaîne **y compris en OAuth** — il
n'existe pas d'équivalent `mine: true` ici, d'où l'erreur explicite quand `externalId` est
absent.

Elle tourne dans le même passage que la collecte des métriques et **après** elle (les
vidéos doivent être connues pour que le rattachement se pose du premier coup). Son échec
est **avalé** : les métriques sont déjà écrites, et les commentaires se rattrapent au
passage suivant.

#### Ce que le studio pose tout seul dans Todo (`SyncStudioTodos`)

Le studio ne fait pas que lire Todo : il y **crée** deux sortes de tâches, par
`POST /api/tasks` avec un `externalId` `acs:<clé>` (Todo rend la tâche existante au lieu
d'en créer une seconde — un POST rejoué est sans danger).

| Clé                            | Tâche                                              | Échéance          |
| ------------------------------ | -------------------------------------------------- | ----------------- |
| `release:production:<id>`      | « Surveiller la sortie de « X » » (15 min)         | `plannedDate`     |
| `release:video:<id>`           | idem, vidéo collectée **sans** fiche de production | `videos.date`     |
| `legal:<obligation>:<AAAA-MM>` | « Urssaf (septembre 2026) », notes de l'obligation | `dueDate` du mois |

- **Sorties** : posées **le jour même** (sortie visée = aujourd'hui), jamais à l'avance —
  une date visée bouge souvent, et une tâche posée trop tôt resterait au mauvais jour.
  Une vidéo rattachée à une production n'est couverte que par la clé de la production.
  Limite connue : une vidéo **programmée** sur une chaîne OAuth est collectée à sa date
  d'upload ; sans fiche de production, sa tâche tombe ce jour-là.
- **Légal** : les cases **non cochées** du mois en cours, et celles du mois précédent
  encore **en retard**. **Synchronisées dans les deux sens** : cocher la tâche dans Todo
  coche la case (au passage suivant), cocher la case termine la tâche (**tout de suite**,
  `legalChanged` appelé par les routes `/api/legal/checks`, échec avalé).
- **`todo_links`** (migration 49) retient chaque tâche posée, **sans jamais être vidée** :
  une tâche supprimée à la main dans Todo ne revient pas. `done` y est le **dernier état
  commun** : le côté qui s'en écarte a bougé, l'autre suit. Sans cette mémoire, rouvrir la
  tâche dans Todo serait aussitôt défait par la case cochée, ou l'inverse. Une tâche
  supprimée dans Todo (`getTask` → `null`) laisse la case vivre sa vie.
- Tourne **à la fin de chaque passage du cron** (après la collecte : les vidéos du jour
  viennent d'être écrites), et au démarrage. Verrou en mémoire. Sans Todo connecté, rien.
- **« Aujourd'hui » vient de `APP_TIMEZONE`** (défaut `Europe/Paris`, `todayIn`) : aucun
  navigateur n'est là pour le donner, et le conteneur est en UTC.
- Les tâches portent le **premier tag** de la connexion Todo, s'il y en a : c'est ce qui les
  fait apparaître dans le planning quand il filtre par tag.

### `externalApp` — des applications ouvertes dans le studio

`ExternalApp { id, kind, name, url, localUrl, icon, section, enabled, sortOrder }` — table
`external_apps` (migration 29, `local_url` en migration 47). `ExternalAppView` y ajoute `frameUrl`.

Le besoin : piloter l'app Todo (et d'autres) **sans quitter le studio**, depuis une entrée
du menu qui ouvre `/apps/:id` — une **iframe pleine hauteur, sans `sandbox`** : on s'y
connecte, on coche, on glisse comme d'habitude. Le studio n'y lit ni n'y écrit rien.

- `kind` : `todo` (au plus une, index unique partiel) ou `link` (une adresse au moins,
  externe ou locale).
- **Deux adresses** : `url` (externe, nom de domaine) et `localUrl` (réseau local,
  facultative). **C'est le navigateur qui choisit** (`resolveFrameUrl`, domaine front) :
  studio ouvert par une IP privée, `localhost` ou un nom sans domaine public
  (`isLocalHostname` : `10.`, `172.16–31.`, `192.168.`, `*.local`, `*.lan`, `*.home.arpa`,
  nom sans point) → `localUrl` ; sinon `frameUrl`. Chacune retombe sur l'autre quand elle
  manque. L'API ne peut pas trancher : derrière nginx, elle ignore par quelle adresse le
  navigateur l'a jointe. Le formulaire complète `http://` sur une adresse locale,
  `https://` sur une externe.
- `section` : la **famille du menu** (`production | audience | revenus | entreprise`).
  `withExternalApps` (`navigation.ts`) ajoute l'entrée **après** les écrans du studio de
  cette famille, retrouvée par son libellé (`EXTERNAL_APP_SECTIONS`). `NAV_SECTIONS` reste
  statique ; `AppLayout` monte la version augmentée et prend le nom de l'app pour titre.
- `icon` : clé d'un jeu fermé (`EXTERNAL_APP_ICONS`, `presentation/externalAppIcons.ts`).
- `url` `null` sur une app Todo = **l'adresse de la connexion Todo**, résolue dans
  `ManageExternalApps.toView` (seul endroit). Elle peut devoir différer : l'API joint Todo
  par le réseau Docker, le navigateur par l'adresse publique.

**La pastille** de l'entrée Todo : `GET /api/planning/todo-tasks/today` →
`ManageTodoTasks.today()`, qui est `forBoard(today, today, today)` filtré sur les ouvertes
— la même lecture que la grille, pour ne pas compter autrement. Orange s'il y a du retard,
neutre sinon, aucune raison listée. `useTodayTodos` se **relit chaque minute** : ce qu'on
coche dans l'iframe ne passe par aucune mutation du studio. Les mutations Todo du planning
invalident aussi `todoToday`.

**Limites de l'iframe, à connaître** : un site peut refuser le cadre (`X-Frame-Options`,
`frame-ancestors`) ; un studio en `https` ne peut pas afficher une app en `http` (contenu
mixte) ; et le cookie de session de Todo est en `SameSite=Lax` — **sur deux domaines
différents, se connecter à Todo dans l'iframe échoue** (le cookie n'est pas envoyé dans un
cadre inter-sites). Sans `APP_PASSWORD` côté Todo, ou sur des sous-domaines d'un même
domaine, aucun problème. Le bouton « Nouvel onglet » est le repli dans tous ces cas.

### `integration` — l'export pour Home Assistant (ex YouTube-Money-Exporter)

Remplace l'outil séparé `YouTube-Money-Exporter` : le studio publie `GET /api/export`,
**même forme JSON** (`youtube.thisMonth.views`, `youtube.lastVideo.stats.viewCount`,
`amazon.thisMonth.earnings`, `domadoo.total.balance`, `discord.members_online`…), si bien
qu'une config Home Assistant existante ne change que d'adresse et gagne un en-tête. Deux
différences voulues : les valeurs sont des **nombres** (plus de `"12,34 €"` — les
gabarits HA existants passent, `replace`/`float` acceptent un nombre) et les montants
sont en **euros** (contrat de sortie, pas le domaine : un capteur `monetary` attend des
euros). Types dans `domain/integration/entities/ExportData.ts`.

| Source      | `kind`   | D'où                                                                                                      | Rythme                 |
| ----------- | -------- | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| `youtube`   | `local`  | calculé **à la lecture** : `daily_metrics` (flux), dernier `channel_snapshots` (cumul), dernière `videos` | chaque requête         |
| `instagram` | `local`  | `ig_accounts` + dernier `ig_account_snapshots`, alimentés par l'API Graph (`/api/instagram/collect`)      | chaque requête         |
| `tiktok`    | `local`  | `tiktok_accounts` + dernier `tiktok_account_snapshots`, alimentés par le profil public (voir plus bas)    | chaque requête         |
| `discord`   | `remote` | `GET discord.com/api/v10/invites/<code>?with_counts=true`, sans bot ni jeton                              | cron horaire           |
| `amazon`    | `remote` | Playwright Firefox sur partenaires.amazon.fr, code TOTP maison (`totp.ts`, RFC 6238 vérifiée)             | cron horaire           |
| `domadoo`   | `remote` | Playwright Firefox **furtif** (`playwright-extra` + stealth) : résumé, puis ventes en attente paginées    | horaire + `30 3 * * *` |

**Instagram n'a plus de repli public** (retiré le 2026-09-23) : `instagram` est
`collectable: false`, comme YouTube — rien à saisir dans `PROVIDERS`, toute la collecte
passe par les comptes connectés à l'API Graph (`/instagram`, jeton par compte). L'ancien
`InstagramProfileClient` (scraping `web_profile_info`/SearchAPI/page) a été supprimé, avec
les types `InstagramPublicProfile`/`InstagramPublicPost`. **TikTok en reprend
l'architecture** pour son propre profil public, ci-dessous.

**`youtube.total.subscribers` est la chaîne la plus suivie, pas la somme** (`views` et
`videos`, eux, restent sommés) : les mêmes personnes suivent souvent plusieurs chaînes, et
additionner compterait deux fois le même abonné. Le détail reste dans `youtube.channels`.

**Local = jamais figé** : une collecte lancée à la main depuis le dashboard doit se voir
dans l'export sans attendre le passage horaire. Chaînes et comptes archivés exclus,
`lastUpdate` = dernier `captured_at` / `last_collected_at`. Le jour est celui du serveur
(UTC) : aucun navigateur n'est là pour donner l'heure locale.

**TikTok, uniquement en profil public** — TikTok n'ouvre son API officielle (`Display`,
`Content Posting`) qu'à des partenaires validés, hors de portée d'un studio individuel :
même situation qu'Instagram avant sa migration vers l'API Graph, et même traitement. La
source `tiktok` est `local` mais porte `collectable: true` et un seul champ, `profile`
(`TIKTOK_USERNAME`, @pseudo ou URL, `parseTikTokUsername`). `TikTokProfileClient` n'a
**qu'une seule voie**, vérifiée en conditions réelles : la page du profil ne sert **aucune**
balise Open Graph exploitable (ni `og:description`, ni `name="description"`) — tout vient
du JSON du rendu serveur (`__UNIVERSAL_DATA_FOR_REHYDRATION__`, bloc
`webapp.user-detail`). Ses chiffres sont des **entiers exacts**, jamais arrondis
(`approximate` vaut donc toujours `false`, contrairement à Instagram) ; `statusCode !== 0`
(ex. `10221 "user banned"`) signale un compte introuvable ou inaccessible. Le résultat
**n'est pas un instantané d'export** : `CollectTikTok.recordPublicProfile` (port
`TikTokProfileSink`) crée ou retrouve le compte **par nom d'utilisateur** (`COLLATE
NOCASE` — TikTok n'a pas d'identifiant numérique lisible depuis la page publique) et écrit
le relevé du jour dans `tiktok_account_snapshots`. D'où la courbe d'abonnés de `/tiktok`
et l'export, sans rien de plus.

**Les vidéos récentes** (`TikTokPublicProfile.recentVideos`) sont archivées dans
`tiktok_videos` avec leurs compteurs du moment (`upsertVideo`, vidéo et statistiques en un
seul bloc ; `COALESCE` : un compteur absent n'efface jamais un chiffre connu).
**`userInfo.itemList` est toujours vide** (vérifié le 2026-09-25, y compris sur des comptes
à plus de mille vidéos), et l'API interne `/api/post/item_list` répond vide sans jeton
signé. La liste vient donc du **widget « profil intégré »** (`/embed/@pseudo`, bloc
`__FRONTITY_CONNECT_STATE__` → `videoList`) : les 10 dernières, avec identifiant,
description, miniature et vues. Chacune est complétée par **sa propre page**
(`webapp.video-detail` : j'aime, commentaires, partages, heure exacte) — dix lectures,
une fois par jour. Une page qui échoue garde les vues du widget et la date **tirée de
l'identifiant** (ses 32 bits de poids fort sont un horodatage Unix, `postedAtFromId`).
Le widget en panne ne fait pas échouer le relevé du compte. Les miniatures sont des URL
signées qui expirent en quelques jours : la collecte quotidienne les renouvelle pour les
dix dernières, les seules affichées. `TikTokSnapshot.videoCount` vient de
`stats.videoCount` du profil, le vrai total (vidéos privées exclues).

L'instantané du relevé garde `source` (toujours `'json'`) et `videosListed` pour le
diagnostic (aucun écran ne les lit). L'instantané `tiktok` ne garde qu'un résumé et les
échecs (`ManageIntegrations.view` les fusionne à la vue locale). **Une fois par jour** :
`shouldSkip` saute TikTok si une réussite date d'aujourd'hui (UTC) ; un échec est retenté
à l'heure suivante — même règle que l'ancien profil public Instagram.

**Remote = instantané** dans `integration_snapshots` (clé = la source, plus
`domadoo:sales` pour le relevé nocturne). `saveFailure` n'écrit **jamais** `data` ni
`fetched_at` : un captcha un mardi laisse la dernière bonne valeur publiée, et le
`lastUpdate` de l'export (= `fetched_at`) vieillit pour le dire. Une requête d'export ne
lance jamais de navigateur. Verrou en mémoire par clé (`CollectIntegrations.running`, 409) : le cron et un clic ne connectent pas deux navigateurs au même compte — c'est
exactement ce qui déclenche un captcha.

**Identifiants** : `PROVIDERS` décrit les champs de chaque source (`key`, `secret`,
`envVar`, `optional`) ; une **ligne par champ** dans `integration_credentials`, comme les
étapes — ajouter un champ ne demande aucune migration. Les variables d'environnement
gardent les noms de l'ancien outil (`AMAZON_LOGIN`, `AMAZON_PASSWORD`,
`AMAZON_SECRET_KEY`, `DOMADOO_LOGIN`, `DOMADOO_PASSWORD`, `DISCORD_SERVER_CODE`) et
**l'emportent toujours** : `update` refuse en 409 un champ couvert par l'env, sinon la
correction faite à l'écran « ne marcherait pas » sans raison visible.

**Secrets** : `SecretBox` (AES-256-GCM, clé dérivée par HKDF de `SECRETS_KEY`, 16
caractères minimum, format `v1:iv:tag:chiffré`, donnée authentifiée `provider:key` —
recopier un chiffré dans un autre champ le rend illisible). **La clé ne vit jamais dans
le volume** : une clé générée à côté de la base serait partie avec elle. Sans
`SECRETS_KEY`, écrire un secret répond 409 — jamais de clair. Changer la clé rend les
secrets `unreadable`, à ressaisir. **Seul `ManageIntegrations` chiffre ou déchiffre** ;
une `IntegrationView` ne dit d'un secret que sa `source` (`env` | `app` | `null`).

**Clés d'accès** (`export_keys`) : jeton `acs_` + 24 octets base64url, montré **une
seule fois** ; seule l'empreinte SHA-256 est stockée (pas de hachage lent : 192 bits
aléatoires, aucun dictionnaire à essayer). Une clé par client, révocable. Lue dans
`Authorization: Bearer …`, sinon `?key=`. Aucune clé = 401 partout. **`/api/export` et `/api/mcp` sont
les seules routes authentifiées de l'API** : elles sont faites pour être appelées depuis une
autre machine et portent des montants.

Use cases :

- `ManageIntegrations` — `overview()`, `view(p)`, `update(p, { enabled?, credentials? })`,
  `resolve(p)` → `{ values, missing }` **en clair, jamais renvoyé à une route**,
  `localData(p)`, `listKeys()`, `createKey(label)`, `deleteKey(id)`, `authenticate(token)`.
- `CollectIntegrations` — `collectAll()` (Discord, TikTok, Amazon puis Domadoo, sautées
  si désactivées ou incomplètes), `collectOne(p)` (400 sur une source non `collectable`
  comme YouTube ou Instagram — leur collecte a sa propre route), `collectDomadooSales()`.
  Le premier passage Domadoo relève les ventes s'il n'y en a pas encore, pour que
  `waitingSalesTotal` ne reste pas vide jusqu'à la nuit.
- `GetExport` — `execute()`, `entry(p)`. Les clés restent présentes à `null` : un gabarit
  HA doit tomber sur un vide, pas sur une clé absente qui casse tout le capteur REST.

Ports (`domain/integration/repositories/`) : `IntegrationRepository` (`isEnabled`,
`setEnabled`, `storedCredentials`, `setCredential`, `snapshot`, `saveSuccess`,
`saveFailure`), `ExportKeyRepository` (`findAll`, `create`, `delete`, `touch`, `count`),
`LocalSourceRepository` (`youtube(today)`, `instagram()`, `tiktok()`), `SecretCipher`,
`IntegrationCollectors`.

#### Paramètres → API ne parle plus que de ce qui _sort_ du studio (depuis le 2026-09-23)

La page mêlait identifiants (Amazon, Domadoo, Discord, le profil public), clés d'accès
et une carte « Secrets » à part — brouillon, et redondant avec les écrans où chaque
source vit déjà par ailleurs. Trois changements :

- **Les identifiants ont déménagé** avec le domaine qu'ils alimentent :
  `ProviderCredentialsCard` (`presentation/components/integration/`, un composant
  partagé — mêmes champs, mêmes règles `SECRETS_KEY`/`env`, pas dupliqué trois fois) porte
  le profil TikTok (`profile`) dans Paramètres → Audience → TikTok, Amazon et Domadoo dans
  Paramètres → Revenus → Affiliation (`AffiliationSettingsPage`), et Discord
  (`inviteCode`) dans Paramètres → Audience → Discord (`DiscordSettingsPage`). YouTube et
  Instagram n'ont jamais eu de champ ici (`fields: []`) : Instagram se connecte compte par
  compte, jeton compris, directement dans Paramètres → Audience → Instagram
  (`InstagramSettingsPage`, hors de `ProviderCredentialsCard` — un jeton par compte n'a
  pas sa place dans un formulaire à un seul jeu de champs).
- **La carte « Secrets » a disparu.** Son message (`SECRETS_KEY` absente ⇒ champs
  verrouillés) est maintenant **contextuel** : `ProviderCredentialsCard` ne l'affiche que
  si la source qu'elle porte a effectivement un champ secret bloqué. Un simple rappel
  d'une ligne subsiste sur `/parametres?onglet=api` quand `SECRETS_KEY` manque, pour dire
  où aller le résoudre.
- **Chaque source est une ligne dépliable** (`ProviderRow`, `<button>` + état React local,
  pas un `<details>` — un interrupteur et un statut devaient rester cliquables dans l'en-tête
  sans déclencher le repli/dépli). Repliée : icône, libellé, pastille de statut, interrupteur
  « Publier ». Dépliée : description, astuce spécifique au type de source, puis ce qui reste
  propre à l'export — bouton Collecter, dernier statut/erreur, aperçu JSON masqué par la
  confidentialité. **YouTube, Instagram et TikTok y gagnent une case à cocher par
  chaîne/compte** (`export_enabled`, voir `channel`, `instagram` et `tiktok`) : c'est ce
  qui permet de publier « la chaîne pro » sans publier une chaîne personnelle, sans
  l'archiver dans le studio.
- **« Accès à l'export » est renommé « API Keys »** — même carte, même comportement.

#### L'historique Domadoo (`/affiliations` → onglet Domadoo)

`integration_snapshots` (clé `domadoo`) ne garde que le **dernier** résumé : parfait pour
l'export, muet pour « qui a rapporté en mars ». Table `domadoo_snapshots` (migration 35,
PK `date`) écrit donc **un relevé cumulatif par jour**, même nature que
`channel_snapshots` — Domadoo renvoie déjà des totaux depuis toujours (clics, ventes
validées, gains, solde) — pour que les gains d'une période se lisent par simple
différence de deux relevés, jamais confondus avec le cumul depuis toujours.

Écrit par `CollectIntegrations.collectDomadoo()` à chaque collecte réussie (donc environ
chaque heure ; un seul relevé par jour, le dernier écrase le précédent), en **centimes**
(contrainte 2) — le scraper ne parle qu'en euros, la conversion vit à l'écriture et n'est
jamais recalculée à la lecture.

`GetDomadooOverview.execute({ from, to, granularity })` reconstruit la série demandée :
`clicksGained` / `approvedSalesGained` / `earningsGainedCents` sont des **FLUX**
(différence de deux relevés cumulatifs consécutifs, plancher à zéro — même raison que
`sumStatsOverRange` sur les vidéos, une correction à la baisse ne doit pas afficher un
gain négatif) ; `balanceCents` / `waitingPaymentsCents` / `waitingSalesCents` sont des
**ÉTATS** (dernier relevé connu du bucket, reporté sur les buckets sans collecte — comme
les abonnés Instagram). Un bucket **avant le premier relevé** rend `null` sur les champs
de flux, jamais zéro : sans relevé antérieur, la part de la période ne se distingue pas
du cumul d'avant. `firstSnapshotDate` porte cet aveu pour l'écran, comme
`InstagramOverview.firstStoryDate`.

Port dédié plutôt qu'une extension d'`IntegrationRepository` : `DomadooSnapshotRepository`
(`upsert`, `findInRange`, `findBefore`, `findAtOrBefore`, `findFirstDate`) — l'historique
n'a rien à voir avec les identifiants ou l'instantané d'export, et un dépôt qui mélangerait
les deux répondrait à deux questions différentes.

**Le graphique (`DomadooChart`) montre des états, pas les gains.** Onglet « Solde et en
attente » : `balanceCents` (en bas) et `waitingSalesCents` en **barres empilées** — la
hauteur est le **total théorique** du compte, repris en pied d'infobulle. La légende est
cliquable : une série masquée quitte la pile **et** le total, qui ne compte que ce qui
est affiché.
Les gains par jour qui tenaient ce rôle ne bougeaient qu'au rythme des validations de
Domadoo et ne représentaient pas l'activité. Onglet « Clics (30 j) » : `clicksGained` en
barres, **toujours sur les 30 derniers jours locaux** quelle que soit la période (seconde
lecture de `useDomadooOverview` dans `DomadooChartBlock`) — la fenêtre de Domadoo
lui-même, celle où l'on juge l'effet d'une vidéo sur ses liens.

#### L'historique Amazon (`/affiliations` → onglet Amazon)

Table `amazon_snapshots` (migration 46, PK `date`) : **un relevé par jour**, écrit par
`CollectIntegrations.collectAmazon()` à chaque collecte réussie (le dernier passage du jour
écrase le précédent), en **centimes**. La migration a repris le dernier instantané de
`integration_snapshots`, pour que l'onglet ne parte pas vide.

**Différence de nature avec Domadoo, et c'est tout le piège** : Amazon ne donne que le
**cumul du mois en cours**, remis à zéro le 1er — pas un total depuis toujours. Le dernier
relevé d'un mois vaut donc son total (`findMonthEnds`, `AmazonOverview.months`), et le gain
d'un jour se lit par différence avec le relevé précédent **du même mois** (`gainBetween`) ;
quand un relevé ouvre un nouveau mois, son cumul entier compte (ce qui s'est passé entre le
dernier relevé du mois d'avant et sa fin est perdu). Le **tout premier relevé** de
l'historique ne sert que de base (sauf un 1er du mois) : les séries de la période restent
vides tant qu'il n'y en a pas deux. Le taux de conversion n'est pas stocké : c'est un ratio,
recalculé (`commandés / clics`) sur chaque bucket et chaque période, jamais moyenné.

`GetAmazonOverview.execute({ from, to, granularity })` → `{ series, totals, previousTotals,
months, current, firstSnapshotDate }` ; `months` et `current` (le mois du dernier relevé,
avec `waitingPaymentsCents`) sont **hors période**. Port `AmazonSnapshotRepository`
(`upsert`, `findInRange`, `findBefore`, `findMonthEnds`, `findFirstDate`).

Écran (`AmazonTab`) : 6 cartes **du mois** tel qu'Amazon l'annonce (gains, clics,
commandés, conversion, ventes expédiées, paiements en attente — l'historique des mois au
survol), 3 cartes **de la période** (gains, clics, conversion, avec variation), graphique à
onglets (`AmazonChart` : Par mois, Gains, Clics, Conversion — la journée au-delà de 92 jours
passe à la semaine), entonnoir « Du clic à la commission » et tableau mois par mois. Tout
est bloc (`amazon.month.*`, `amazon.period.*`, `amazon.waiting`, `amazon.chart`,
`amazon.funnel`, `amazon.months` ; liste dans `blocks/amazonMetrics.ts`). Montants masqués
sous `affiliation`.

#### Le tableau de bord Discord (`/discord`)

Écran minimal (`DiscordPage`) : nom du serveur, membres, membres en ligne, heure du
dernier relevé — lus tels quels dans `integration.data` (le `DiscordExport` figé au
dernier passage du cron, comme toute source `remote`). **Aucune série temporelle** :
contrairement à Domadoo, Discord ne renvoie que des compteurs courants, jamais archivés
jour par jour — pas de table `discord_snapshots` à faire, deux chiffres suffisent à tout
dire.

**L'entrée de menu n'existe que si le serveur est configuré**
(`navigation.withDiscord(sections, configured)`, `AppLayout` la compose avec
`withExternalApps` en lisant `useIntegrations()` — un second `fetch`, léger, déjà en cache
partout ailleurs dans l'app). Même raison que les pastilles qui restent neutres sans
raison à afficher : une entrée qui mène à un écran vide se lit comme une panne. L'écran
reste joignable par adresse directe même hors du menu (le temps que la configuration se
propage au cache), et affiche alors un état vide qui renvoie vers Paramètres → Audience →
Discord plutôt qu'une redirection muette.

### `dashboard` — un tableau de bord composé

`DashboardWidget { id, blockId, title, description, icon, width, variant, sortOrder }` — table
`dashboard_widgets` (migration 40, `variant` en migration 43), `block_id` **unique**. CRUD nu, sans use case
(`SqliteDashboardWidgetRepository` : `findAll`, `create` — 409 si le bloc y est déjà —,
`update`, `delete`, `reorder(ids)` qui réécrit `1..n` en transaction).

**Le dashboard part vide et ne possède aucune donnée.** Chaque ligne désigne un **bloc du
catalogue** par son identifiant (`youtube.views`, `money.chart`, `domadoo.total.balance`…)
et n'en garde que la mise en page (ordre, `width` sur une grille de 6) et les retouches
d'affichage (`title`, `description`, `icon` : `null` = celles d'origine ; une description
`''` l'efface). Le catalogue vit **côté front** (`presentation/dashboard/registry.tsx`,
`BLOCKS`), qui seul sait dessiner : l'API ne valide que la forme de l'identifiant, et un
identifiant inconnu est ignoré à l'affichage (retirable en édition). **Renommer un
identifiant du registre fait disparaître le bloc des dashboards où il était posé.**

- **Un bloc = un composant autonome** (`presentation/blocks/*.tsx`) : il va chercher ses
  données lui-même, par les hooks partagés de `blocks/blockData.ts` (mêmes paramètres,
  donc même clé de cache — une requête pour toute une page). Il vit à **deux endroits** :
  sa page, qui le monte par `<Block id>` (`dashboard/Block.tsx`, avec l'icône d'ajout au
  survol), et le dashboard. **Une page ne monte plus une carte en direct** : tout passe par
  `<Block>`, donc tout est ajoutable. Les tables avec modales (produits, sponsos) ont été
  extraites avec leur état (`ProductsTable`, `SponsorshipsTable` : la case « Reste à faire »
  vit désormais dans le bloc) ; la file de production aussi (`ProductionQueueBlock`), et le
  carnet d'idées porte son propre formulaire de promotion (`IdeaBoxBlock`).
- **L'icône d'ajout est un interrupteur** (`AddToDashboardButton`, `Addable`) : cochée si
  le bloc est déjà sur le dashboard, recliquée elle l'en retire. **Visible au survol
  seulement** (coin haut droit, à cheval sur le bord), même quand le bloc y est déjà : une
  coche permanente sur chaque bloc ajouté chargeait les pages. Pas de survol sur tactile :
  elle apparaît au focus.
- **Domadoo** : les deux fenêtres (`DomadooWindowCard`) ne sont pas ajoutables en bloc ;
  **chaque ligne** porte son bouton et se pose en grand chiffre (`domadoo.<fenêtre>.<champ>`,
  `DOMADOO_ROWS` dans `blocks/domadooRows.ts`).
- **Les retouches passent par `WidgetContext`** (`dashboard/widgetContext.ts`), que
  `StatCard`, `CardTitle`, `CardDescription` et `BlockHeading` consultent : aucun bloc n'a à
  savoir qu'il est sur le dashboard. `CardTitle secondary` exclut un titre secondaire ;
  `CardDescription` s'efface quand une description est posée (c'est `CardTitle` qui
  l'affiche). Un bloc sans titre sur sa page monte `<BlockHeading />` sans `title` : rien
  ne s'affiche, sauf retouche.
- **Édition WYSIWYG** (crayon, `DashboardPage`) : les vrais blocs, rendus inertes
  (`pointer-events-none`), surmontés d'une barre (`WidgetToolbar` : poignée, texte, icône
  parmi `WIDGET_ICONS`, largeur, retrait). Glisser-déposer **écrit à la main** (poignée
  `touch-none`, `elementFromPoint` sur `[data-widget-id]`, ordre vivant en ref, défilement
  près des bords) ; l'ordre lâché reste affiché localement jusqu'à ce que le cache le
  rattrape (dérivé pendant le rendu). « Ajouter des blocs » ouvre le catalogue complet
  (`BlockCatalogDialog`).
- **Tous les appareils voient le même dashboard** : `useDashboardWidgets` relit toutes les
  15 s et au retour sur l'onglet. Pas de WebSocket/SSE pour une liste qui change quelques
  fois par semaine. Toutes les écritures sont **optimistes** et ne relisent qu'après la
  dernière en vol (même mécanique que `useUpdatePostDraft`).
- **Sur mobile**, grille de 2 : un bloc de largeur ≥ 3 prend les deux colonnes.
- **Titres de section** (`SectionHeading`) : des lignes comme les blocs, mais qui ne
  désignent rien du catalogue — `blockId` `heading.<aléatoire>` (`newHeadingId`, ce qui
  contourne l'unicité : autant de titres qu'on veut). Texte dans `title`, sous-titre dans
  `description`, icône dans `icon`, style dans `variant` (`HEADING_VARIANTS` : `h1` grand
  titre, `h2` section avec filet, `h3` sous-section, `label` intitulé en capitales,
  `divider` séparateur centré entre deux filets). Ils se glissent comme les blocs, prennent
  une largeur, et **toujours toute la largeur sur mobile**. En édition, le texte se tape
  **sur place** (validé à la sortie du champ ou sur Entrée, Échap annule) ; la barre porte
  en plus le choix du style. « Ajouter un titre » en pose un en fin de dashboard. Un titre
  vide ne s'affiche pas hors édition.
- **L'en-tête de l'écran est un titre comme les autres** : la migration 43 a posé
  `heading.dashboard` (`h1` « Dashboard », sous-titre « Les blocs que tu as choisis… »,
  `sort_order` 0). `DashboardPage` n'a plus de titre fixe — seulement la barre d'édition.
  Supprimé, il ne revient pas. L'état vide (« Ton dashboard est vide ») se lit sur
  l'absence de **blocs**, titres non comptés.
- **Le sélecteur de la barre de filtres, sur `/`, réunit chaînes YouTube, comptes Instagram
  et TikTok** (`useFilterPicker` → `groups`), **tous cochés par défaut** : sélection vide =
  tout ; décocher part de la liste complète, revenir à la liste complète la remet à vide ;
  la dernière case d'un groupe ne se décoche pas. Chaque groupe écrit dans son propre filtre
  (`channelIds`, `instagramAccountIds`, `tiktokAccountIds`), le même que sur `/instagram` et
  `/tiktok`.
- **Non ajoutables** (outils plein écran, pas des blocs) : grille du planning, couloirs de
  publications, fiche d'une production, tableau de tri des commentaires, paramètres.

### `branding` — le nom et le logo de l'application

`Branding { name, logoVersion, updatedAt }` — table `app_branding`, **ligne unique**
(`id = 'default'`, migration 45), plus `app_branding_icons (key, data BLOB)`. La vue
ajoute `displayName` (le nom, défaut `DEFAULT_APP_NAME` = « Creator Studio » compris).
Réglé dans Paramètres → Général → **Personnalisation** (`BrandingSettings`).

**En base et non dans le navigateur, parce que le manifeste PWA en dépend** : il est
désormais **servi par l'API** (`GET /api/branding/manifest`, `buildManifest`,
`domain/branding/services/manifest.ts`) et `index.html` y pointe. Le fichier statique
`public/manifest.webmanifest` a été **supprimé** — deux manifestes finiraient par se
contredire. Toutes ses adresses sont **absolues** (servi sous `/api/branding/`, un chemin
relatif y résoudrait `start_url`), et `id` reste `/` : le changer ferait de l'app
installée une seconde application pour Android.

- **Les icônes sont produites par le navigateur** (`renderLogoIcons`, canevas) : cinq PNG
  (`BRANDING_ICON_KEYS` : `favicon-32`, `icon-192`, `icon-512`, `maskable-512` sur blanc
  à 60 %, `apple-180` sur blanc à 80 %), envoyés en base64. L'API n'embarque aucune
  bibliothèque d'image (contrainte : rien à compiler) ; elle vérifie la **signature PNG**
  (422 sinon) et range les octets. Le logo est **contenu**, jamais rogné.
- **`logoVersion` change à chaque dépôt** et part dans l'adresse (`?v=`) : l'icône d'une
  version est servie `immutable`, un nouveau logo est une nouvelle adresse.
  `brandingIconUrl` / `iconUrl` (dupliqués) rendent l'icône livrée avec le front quand
  `logoVersion` est `null` — **versionnée elle aussi** (`DEFAULT_ICONS_VERSION`, `?v=vibe1`,
  dupliquée API / front et reprise dans `index.html` et `sw.js`) : sans elle, le cache
  HTTP de 7 jours des PNG, la fraîcheur devinée de `logo.svg` et le service worker (icônes
  en cache d'abord) gardaient l'ancien logo rouge des jours après le passage au nouveau
  dessin. **À changer à chaque nouveau logo par défaut.** `/api/branding/icons/:key` **redirige** vers elle (302)
  plutôt que de répondre 404 à une adresse restée en cache.
- **Côté page**, `applyBranding` (`presentation/branding/`) réécrit titre de l'onglet,
  favicons (en gardant l'adresse d'origine dans `data-default-href`), `apple-touch-icon`
  et `apple-mobile-web-app-title`. Appelé **avant le premier rendu** depuis un reflet
  local (`acs.branding`, `brandingCache.ts`, aussi `initialData` de `useBranding`) — sinon
  chaque chargement montrerait « Creator Studio » le temps que l'API réponde — puis par
  `AppLayout` à chaque changement. La barre latérale lit logo et nom directement.
- **Limite assumée sur une app déjà installée** : Android met à jour icône et nom de
  lui-même (en heures ou jours) en relisant le manifeste ; **iOS ne relit jamais** — il faut
  retirer l'app de l'écran d'accueil et l'ajouter à nouveau. L'écran le dit.
- Le routeur est monté **avant** le `express.json({ limit: '1mb' })` global, avec sa propre
  limite de 8 Mo : cinq PNG en base64 dépassent vite le mégaoctet, et le parseur global
  répondrait 413 avant de l'atteindre.

### `achievement` — les paliers franchis

Écran **Audience → Succès** (`/achievements` — l'écran s'appelait « Achievements » ; l'adresse
et les identifiants de blocs `achievements.*` ont gardé l'ancien nom, ce sont des contrats). Rien n'est stocké : `GetAchievements`
**recalcule tout à chaque lecture** depuis l'historique (port `AchievementSourceRepository`,
lectures seules, chaînes et comptes archivés exclus). Un palier franchi apparaît dès la
collecte suivante, et rien ne peut diverger des autres écrans.

`AchievementTrack { id, platform, entityId, entityName, entityColor, metric, label, unit,
current, historyStart, partialHistory, series, milestones }` — une courbe cumulée **par
chaîne ou par compte, jamais sommée** (additionner les abonnés de deux chaînes compte deux
fois la même personne ; « première vidéo » n'a de sens que pour une chaîne). `Milestone
{ threshold, title, reachedAt, before }`. `AchievementRecord { metric, title, value, unit,
date, detail }` : meilleure journée de vues, record d'abonnés en un jour, vidéo la plus vue,
**seuils du Programme Partenaire** (1 000 abonnés **et** 4 000 h sur 365 jours glissants, le
même jour), meilleure portée Instagram, record de stories en un jour, publication la plus
aimée, vidéo TikTok la plus vue. Paliers : `THRESHOLDS` (API seulement ; le front affiche
les titres reçus).

Trois façons de rebâtir une courbe (`domain/achievement/services/milestones.ts`, pures) :

| Fonction        | Pour                                               | Valeur de départ (`start`)                                  |
| --------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| `cumulateFlux`  | abonnés YouTube (OAuth), vues, AdSense             | recalée sur le **dernier relevé** (`anchor`)                |
| `fromSnapshots` | abonnés YouTube publics, Instagram, TikTok, coeurs | le premier relevé                                           |
| `countItems`    | vidéos, publications, stories                      | total annoncé − éléments connus (les plus anciens manquent) |

**La valeur de départ décide du « avant », pas le premier point** : un palier déjà atteint
par `start` a été franchi **avant l'historique** (`before`, affiché « avant le … »), jamais
daté du premier relevé — ce serait une date fausse. `partialHistory` = `start > 0` pour un
flux recalé, toujours vrai pour des relevés, vrai pour les stories (archivées depuis la
première collecte) et pour AdSense si la chaîne publiait avant le rattrapage.

Côté front : `AchievementTrackCard` (courbe, point à chaque palier franchi, ligne du
prochain en pointillés, grille de badges : acquis, prochain avec sa progression, le
suivant), et trois **blocs** ajoutables (`achievements.recent`, `.next`, `.records`).
**Confidentialité** : un palier révèle un ordre de grandeur, donc une métrique masquée
(`METRIC_MASKS` : abonnés, vues, coeurs, AdSense) masque sa courbe, ses paliers et ses
records. Vidéos, publications et stories ne sont jamais masquées.

**Des comptes peuvent être exclus** (« uniquement ma chaîne principale ») par le bouton
« Comptes » de l'écran (`AchievementAccountsPicker`). L'exclusion est une **préférence
partagée entre appareils** (`achievements.hiddenEntities`, liste de `plateforme:id`) et
vaut pour l'écran **et** les trois blocs : tous lisent `useVisibleAchievements`, jamais
`useAchievements` directement. On retient les **exclus** et non les retenus : un compte
connecté demain apparaît de lui-même. L'API renvoie toujours tout.

### `goal` — les objectifs (en tête de Succès)

`Goal { id, title, metric, entityId, startDate, endDate, startValue, targetValue, color,
sortOrder }` — table `goals` (migration 48). `GoalView` y ajoute `category`, `metricLabel`,
`unit`, `entityName`, `entityColor`, `current`, `currentDate`, `progress`, `elapsed`,
`achievedAt`, `status` et `series`.

**L'objectif est stocké, sa progression ne l'est pas** : comme les paliers, elle se
recalcule à chaque lecture depuis l'historique (`ManageGoals`, port
`GoalSourceRepository`). `startValue` est relevée **à la création** (valeur de la courbe au
jour de départ, via `/preview`) et reste modifiable : sans relevé à cette date, on la tape.

**Le catalogue vit côté API seulement** (`GOAL_METRICS`, `GOAL_CATEGORIES`, servis par
`/api/goals/catalog` avec les chaînes et comptes actifs) : le front ne duplique ni les
libellés ni les unités. Une métrique porte `entity` (`youtube | instagram | tiktok | null`)
et `entityOptional` (AdSense : sans chaîne = toutes additionnées). **Les abonnés se suivent
toujours par chaîne** — une somme compterait deux fois la même personne.

**Toutes les valeurs sont des cumuls**, d'où une seule règle
`progress = (valeur − départ) / (cible − départ)` (non bornée, et juste aussi pour une
cible à la baisse). Deux natures de série brute (`RawGoalSeries`) :

| `kind`  | Lecture d'un jour                              | Métriques                                                                                         |
| ------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `level` | dernier relevé ≤ jour ; `null` avant le 1er    | abonnés, vues/vidéos au total, IG followers/posts, TikTok, membres Discord, cumuls Domadoo        |
| `flux`  | somme des incréments ≤ jour ; `0` avant le 1er | heures vues, j'aime, AdSense, portée IG, stories, produits reçus, sponsos payées, affiliation, CA |

Amazon ne donne que des **cumuls du mois** : `SqliteGoalSourceRepository.amazon` les
convertit en flux (écart avec le relevé précédent du même mois, cumul entier à l'ouverture
d'un mois, plancher à 0). `money.*` refait `revenueMath` en un flux : revenus saisis
(`nature = 'cash'` seulement pour « CA encaissé ») + AdSense, moins les dépenses pour le
bénéfice. Discord : le dernier relevé de chaque jour.

**La prévision** (`goalMath.projectAt`) : pente des moindres carrés sur la série
quotidienne des **90 derniers jours** (`PROJECTION_WINDOW_DAYS`), prolongée de la valeur
d'aujourd'hui à l'échéance ; `null` sous 7 jours d'historique. Le formulaire l'**arrondit**
(`roundForecast`, deux chiffres significatifs) quand on clique le bouton graphique à côté de
la cible — un point de départ, pas une cible imposée. **La prévision ne vit que dans le
formulaire** (`/preview`) : `GoalView` ne la porte pas, et aucun bloc ne l'affiche une fois
l'objectif posé — elle sert à se donner une idée, pas à juger l'objectif ensuite.

`status` : `upcoming` (départ futur), `achieved` (cible atteinte — `achievedAt`, même
échéance passée), `missed`, sinon `on_track` si `progress ≥ elapsed` (part du temps
écoulé), `behind`. Tout se lit **borné à l'échéance** : un objectif clos ne bouge plus.
`?today=` porte le jour local du navigateur (serveur en UTC). La série passe à un point par
semaine au-delà de 540 jours.

**Les valeurs sont dans l'unité de la métrique — des centimes pour l'argent**, y compris
en écriture, contrairement aux montants comptables (`amount` en euros) : ce sont des
repères, pas des écritures. Le formulaire convertit (`toFieldValue` / `fromFieldValue`).

Front : `GoalDialog` (catégorie → propriété → chaîne/compte → début + valeur relevée →
échéance → cible + prévision → nom facultatif), `GoalRow` (barre + **trait du temps
écoulé** : barre devant le trait = en avance). **Deux blocs seulement**, `goals.list` et
`goals.chart` : le bloc par objectif (`goals.goal.<id>`) et le graphique individuel en
valeur ont été **retirés** — un dashboard qui en portait un affiche « Ce bloc n'existe
plus », retirable en édition.

`goals.chart` propose **quatre modes**, tous en **pourcentage de complétion** (la seule
échelle commune entre des abonnés et des euros, et elle ne révèle aucune valeur masquée) :
courbes dans le temps (`GoalsProgressChart`, abscisse en temps numérique), barres du jour
face au temps écoulé (`GoalsBarChart`), un anneau par objectif (`GoalsDonuts`), anneaux
concentriques (`GoalsRadialChart` — **toucher un anneau** ou sa ligne de légende l'isole et
affiche au centre son % **et sa valeur réelle** ; un clic et non un survol, pour le tactile). Le mode est une préférence **de l'appareil**
(`acs.goalsChartMode`). Les objectifs `upcoming` n'y figurent pas.
**Confidentialité** : `goalMask(metric)` → valeurs en `•••` dans la liste.

**Sur le dashboard, les blocs d'objectifs sont en lecture seule** : ni « Nouvel objectif »,
ni crayon, ni « Modifier », ni modale montée (`useOnDashboard` = `WidgetContext` non nul).
On crée et on corrige depuis Succès seulement.

### `mail` — la boîte mail (Admin → Mails)

**Règle absolue : aucun mail ne part sans un geste explicite de l'utilisateur.** Un seul
chemin d'envoi dans tout le studio : `ManageMail.send` → `SmtpMailSender`, atteint par deux
boutons et rien d'autre : `POST /api/mails/send`, dont le schéma zod exige `confirm: true`, que
seul « Envoyer maintenant » de la modale de `MailComposer` pose (`useSendMail`), et le bouton
de la carte du MCP (voir `mcp`). L'IA (`MailAssistant`) **n'a aucune référence** à ce chemin :
elle rend du texte, que l'écran pose dans le brouillon. Ne jamais brancher d'envoi automatique, de relance planifiée ou
d'envoi depuis l'IA.

Tables (migration 50) :

| Table              | Contenu                                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mail_settings`    | ligne unique : IMAP/SMTP, identifiant, **mot de passe chiffré** (`SecretBox`, contexte `mail:password`), signature, tarifs, `sync_days`, adresses suivies, dossiers de rangement, dernier relevé. `ai_api_key` / `ai_model` y sont **morts** depuis la migration 53 (voir le domaine `ai`) |
| `mail_attachments` | une ligne par pièce jointe (`message_id`, `position` dans la liste filtrée, nom, type, taille) ; `data` (BLOB) rempli **à la demande** — pas de clé étrangère, une pièce téléchargée survit au message                                                                                     |
| `mail_folders`     | `path`, `role` (`inbox`/`sent`), `uid_validity`, `last_uid`                                                                                                                                                                                                                                |
| `mail_messages`    | copie locale des messages (clé unique `(folder, uid)`), `thread_id`, `seen`, `outgoing`, `ai_summary`, `removed_at`                                                                                                                                                                        |
| `mail_threads`     | ce qui appartient au studio : `brand_id`, `production_id` (`ON DELETE SET NULL`), `summary`, `note_id`                                                                                                                                                                                     |

- **Relevé** (`ManageMail.sync`, verrou par promesse partagée) : cron `MAIL_CRON` (défaut
  `*/5 * * * *`) + au démarrage + bouton « Relever » + après chaque envoi. INBOX + dossier
  des envoyés (`\Sent`, sinon par nom). Fenêtre `sync_days` (défaut 60) ; au plus 300
  nouveaux messages par dossier et par passage (les plus récents) ; source > 15 Mo =
  enveloppe seule. `UIDVALIDITY` changé → dossier réimporté (les fils survivent, ils vivent
  dans `mail_threads`).
- **L'état lu suit le serveur** dans les deux sens : relevé = flags du serveur ; ouvrir un
  fil (`PATCH /threads/:id { read: true }`, une fois par ouverture) pose `\Seen` **sur le
  serveur d'abord**, puis en base.
- **Un message disparu du dossier est marqué `removed_at`, jamais supprimé** (archivé dans
  Gmail, supprimé sur le téléphone) : un fil rattaché à une vidéo garde son historique. Un
  fil sans message reçu actif sort de « Réception » (`archived`), reste dans « Tous ».
- **Fils** reconstruits par `References` / `In-Reply-To` (`SqliteMailStore.resolveThread`) :
  fil d'un message cité, sinon d'un message qui le cite, sinon `threadKey(racine)` (sha1, 24
  hex — un `Message-ID` ne tient pas dans une URL). Agrégats calculés à la lecture.
- **Une réponse** reprend `In-Reply-To` / `References` du dernier message ; le message est
  composé une fois (`MailComposer` de nodemailer), envoyé, puis copié dans les envoyés par
  IMAP `APPEND` — **sauf** Gmail / Office 365 / Outlook (`SAVES_SENT_ITSELF`), qui le font
  eux-mêmes. Après l'envoi, tout échec (copie, relevé) est avalé : on ne doit jamais faire
  croire à un échec d'envoi.
- **Corps HTML affiché dans une iframe `sandbox` sans `allow-scripts`** (`MailBody`), CSP
  `img-src data: cid:` : les **images distantes sont bloquées** par défaut (pixels
  espions), un clic les autorise pour le message.
- **Adresses suivies** (`mail_settings.addresses`, migration 52, une par ligne, vide =
  toutes) : une boîte Proton Bridge mélange toutes les adresses du compte dans une seule
  INBOX. Un message est **dans le périmètre** s'il est envoyé depuis une adresse suivie ou
  reçu sur l'une d'elles — `mail_messages.recipients` (`a b`, minuscules : To, Cc,
  `Delivered-To`, `X-Original-To`, ces deux derniers attrapant copies cachées et listes ;
  l'existant repris depuis To/Cc). Filtre **à la lecture** (`scopeSql`) : un fil n'apparaît
  que s'il a au moins un message dans le périmètre, seuls ceux-là comptent dans ses non lus
  et dans la pastille ; rien n'est supprimé, décocher fait tout revenir. Les adresses sont
  **proposées** depuis ce qui a été relevé (`GET /api/mails/addresses`,
  `MailAddressesCard`, une coche = un enregistrement).
- **Expéditeur** : `senders` = adresse d'expédition par défaut + adresses suivies. Une
  réponse part de `MailThreadView.replyFrom` (la plus récente de mes adresses à laquelle le
  fil a été écrit) — répondre depuis un autre alias le trahirait. `send` refuse en 400 un
  `from` hors de `senders`. Le choix « De » n'apparaît qu'à partir de deux adresses.
- **Marque** : rattachée au **fil** (une conversation avec une marque). Suggestion
  automatique quand le domaine d'un interlocuteur égale celui du `website` ou du
  `contactEmail` d'une marque. **Vidéo** : `production_id` du fil.
- **IA** (`MailAssistant`, sur le domaine `ai` — clé et modèle dans Paramètres → API) : résumé d'un message (gardé dans `ai_summary`), résumé
  du fil (gardé dans `mail_threads.summary`), relance, brouillons « Pas intéressé /
  Intéressé / Voici mes tarifs » (+ indications libres) et **« Répondre seulement »**
  (`intent: 'reply'` : ne dit que ce que portent les indications, sans accepter ni refuser
  à ma place ; grisé sans indications, 400 côté API), traduction du brouillon (dans la
  langue du fil, ou une langue saisie), **ajustement du brouillon** (`action: 'refine'`, champ
  libre + « Ajuster » : seule la modification demandée change, le reste reste mot pour mot,
  et « Annuler » rend le texte d'avant). Brouillons : texte brut, langue et registre du
  dernier message reçu, **toujours une salutation en tête et une formule de politesse
  professionnelle en fin** (sans nom : la signature suit, `DRAFT_RULES`), **champs inconnus entre crochets** (la modale de confirmation
  avertit s'il en reste), jamais de montant inventé — les tarifs viennent de
  `mail_settings.rates`. Le transcript retire les citations (`stripQuoted`) et tronque
  explicitement au-delà de 12 000 caractères par message.
- **« Vérifier les dates »** (`MailAssistant.checkDates`, `POST /threads/:id/check-dates
?today=`) : l'IA lit le fil (avec le jour local, la marque, les dates de la vidéo
  rattachée) et rend, **en JSON contraint** (`DATE_CHECK_SCHEMA`, structured outputs,
  revalidé par `parseDateCheck`), les échéances qui **m'engagent**, un résumé « urgent ou
  pas » et les incohérences avec la vidéo. Chaque échéance future devient une **tâche Todo**
  (`[Marque] titre`, échéance, durée 15/30/60, la phrase du mail en note, premier tag de la
  connexion) ; une échéance urgente en reçoit une seconde, « Commencer : … », à la date de
  départ proposée (ramenée à aujourd'hui si passée). Une échéance dépassée est signalée,
  jamais posée. **Une tâche n'est posée qu'une fois** : `todo_links`, clé
  `mail:<fil>:<sha1(titre|date)>` (+ `:start`), et `externalId` `acs:<clé>` — recliquer
  n'ajoute que le nouveau, une tâche supprimée dans Todo ne revient pas. Les incohérences
  portent `field` (`plannedDate` | `startDate`) et `suggestedDate` : l'écran
  (`MailDateCheckPanel`) propose « Mettre la sortie au … », **jamais appliqué sans clic**.
  Sans Todo connecté, l'analyse est rendue quand même (`not_connected`).
- **Note de vidéo** (`MailVideoNotes`) : une note « Échanges — <objet> » dans
  `production_notes`, **une seule par fil** (`mail_threads.note_id`), réécrite à chaque
  passage, recréée si supprimée ou si le fil a changé de vidéo. Son contenu = la partie
  rédigée par l'IA (« Résumé des échanges », « Ce qui est attendu » ; gardée dans
  `mail_threads.note_body`, HTML assaini par `sanitizeNoteHtml`) **+ une section « Pièces
  jointes »** (liens `/api/mails/attachments/<id>`). Trois déclencheurs : rattacher le fil
  à une vidéo (route `PATCH /threads/:id`), un relevé qui apporte un message avec pièce
  jointe dans un fil rattaché (`ManageMail.onThreadsChanged`, branché dans `container.ts`),
  et « Écrire la note dans la vidéo » (l'IA). Sans pièce jointe ni texte de l'IA, aucune
  note n'est créée. `ProductionNotesPanel` affiche les pièces jointes d'une note en boutons
  au-dessus de l'éditeur (`NoteAttachments`) : l'éditeur n'ouvre pas les liens au clic.
- **Pièces jointes** : métadonnées en base à l'import (`mail_attachments`), contenu
  **téléchargé à la demande** (`ManageMail.attachment` : relu sur le serveur par dossier,
  UID et position, puis gardé en base) et **d'office** avant un rangement ou une note de
  vidéo (`cacheAttachments`) — c'est ce qui garde les liens des notes valables une fois le
  mail rangé. La position est celle de `visibleAttachments` (même filtre à l'import et au
  téléchargement : tout sauf les images inline sans nom).
- **Aperçu des pièces jointes** (`MailAttachments`) : vignette pour les images, et images,
  PDF et texte s'ouvrent dans une modale (← → entre les pièces du message), le reste se
  télécharge. `?inline=1` sert la pièce en `inline` **seulement** si
  `previewContentType` (`domain/mail/services/attachmentPreview.ts`, dupliqué côté front)
  la reconnaît : liste fermée de types sans script (PNG, JPEG, GIF, WebP, AVIF, BMP, PDF,
  texte), l'extension tranchant quand le type déclaré est `application/octet-stream`.
  **Jamais de SVG ni de HTML en `inline`** : servis depuis notre origine, ils exécuteraient
  le script d'un expéditeur inconnu. `nosniff` sur toutes les réponses.
- **Rangement** (`ManageMail.move`, `POST /threads/:id/move`) : les dossiers se chargent du
  serveur dans les réglages (`GET /folders`, au clic seulement) et on en coche quelques-uns
  (`mail_settings.move_folders`) ; seuls ceux-là sont admis (400 sinon). IMAP `MOVE` des
  messages du fil encore dans la réception, puis `removed_at` posé localement : le fil sort
  de « Réception », reste lisible dans « Tous » et ses rattachements. Un relevé suit aussitôt.
- **Supprimer** (`ManageMail.trash`, `POST /threads/:id/trash`, bouton « Supprimer » d'un fil,
  avec confirmation) : les messages actifs du fil, **tous dossiers**, partent dans la
  **corbeille du serveur** (`\Trash`, sinon un dossier nommé Corbeille / Trash / Deleted /
  Bin ; 400 s'il n'y en a pas) — jamais un effacement définitif, le webmail les rend pendant
  le délai de sa corbeille. Puis `removed_at` comme après un rangement : le fil quitte la
  réception, garde marque, vidéo, note et pièces jointes (téléchargées d'office avant).
- **Dossiers lisibles** : les dossiers de rangement sont **relevés** (rôle `folder`, migration
  55, après la réception et les envoyés) et s'ouvrent dans la rangée à défilement horizontal
  de `/mails` (`GET /threads?folder=`). `insert` fait **suivre sa ligne** à un mail rangé (même
  `message_id`, ligne `removed_at`) : il garde résumé, fil et pièces jointes, redevenues
  téléchargeables. Une étiquette (même mail dans deux dossiers) donne deux lignes : tout se
  compte par `message_id` et `uniqueRows` n'en garde qu'une à l'affichage. **« Réception »,
  « Non lus » et la pastille ne lisent que `INBOX`** ; un mail non lu dans un dossier n'y
  compte pas. Un dossier disparu du serveur est sauté, sans faire échouer le relevé.
- **Secret** : `MAIL_PASSWORD` l'emporte sur l'écran (409 si on tente de le changer). Sans
  `SECRETS_KEY`, l'écran refuse de l'enregistrer.

Ports (`domain/mail/repositories/MailRepository.ts`) : `MailSettingsRepository`
(`get`, `update`), `MailStore` (`folders`, `saveFolder`, `resetFolder`, `insert`,
`knownUids`, `setSeen`, `markRemoved`, `unreadCount(scope)`, `addressCandidates`,
`listThreads(filter, scope)`, `findThread(id, scope)`,
`findMessage`, `setMessageSummary`, `linkThread`, `setThreadSummary`, `setThreadNote`,
`findAttachment`, `saveAttachmentData`, `markMessagesRemoved`, `threadNoteBody`,
`setThreadNoteBody`), `MailServer` / `MailServerFactory` (IMAP : `resolveFolders`,
`syncFolder`, `setSeen`, `listFolders`, `move`, `fetchAttachment`, `append`), `MailSender`
(SMTP).

Use cases : `ManageMail` — `view()`, `update(input)`, `test()`, `stats()`, `sync()`,
`listThreads(filter)`, `thread(id)`, `link(id, { brandId?, productionId? })`,
`setRead(id, read)`, `send({ to, cc, subject, text, threadId, from })`, `scope()`,
`addressCandidates()`, `writingContext()`, `folders()`, `move(id, folder)`,
`attachment(id)`, `cacheAttachments(thread)`, `onThreadsChanged(listener)` ;
`MailAssistant` — `summarizeMessage(id)`, `run(threadId, { action: 'summarize' |
'follow_up' | 'draft' | 'translate', … })`, `checkDates(threadId, today)`,
`writeVideoNote(threadId)` ; `MailVideoNotes` — `refresh(threadId, body?)`,
`refreshMany(threadIds)`.

Front : `/mails` (`MailsPage` : liste à gauche — Réception, Non lus, Rattachés, Tous,
recherche — fil à droite, `?fil=<id>`), `MailThreadPanel`, `MailComposer`, `MailBody`.
Dans `MailThreadPanel`, **le brouillon de réponse est en haut** (sous les boutons) et **les
messages vont du plus récent au plus ancien** (le plus récent ouvert d'office) : on répond
au message qu'on a sous les yeux. L'API rend toujours les messages dans l'ordre
chronologique (le transcript de l'IA en dépend) ; seul l'écran les inverse.
Réglages : Paramètres → Admin → Mails (`MailSettingsPage`, préréglages Proton Bridge,
Gmail, Outlook, OVH, iCloud, Infomaniak ; « Tester la connexion » ; `MailAddressesCard` ;
`MailFoldersCard`). Dans un fil : « Résumer le fil », « Proposer une relance »,
« Vérifier les dates » (boutons IA, absents sans clé), « Ranger dans… » (absent sans
dossier choisi). Pastille du menu = messages
reçus non lus (neutre). `ProductionDetailPage` accepte `?onglet=notes`.

### `ai` — l'assistant IA du studio

Deux fournisseurs, **Claude (Anthropic)** et **GPT (OpenAI)**, réglés au même endroit :
**Paramètres → API → Assistant IA** (`AiSettingsPage`, composants dans
`presentation/components/ai/`). Un domaine à part et non un réglage des mails : tout module
qui a besoin d'une IA passe par `ManageAi`.

`StoredAiSettings { encryptedApiKey, model, crédits…, encryptedAdminKey }` — table
`ai_settings`, une ligne par fournisseur (migration 70 ; la ligne historique `default` porte
Anthropic **et** le fournisseur par défaut, `active_provider`). `ai_task_routes (task,
provider)` (migration 72) : le fournisseur choisi pour une tâche ; **pas de ligne = le
fournisseur par défaut**.

**Un fournisseur par tâche.** `AI_TASKS` (`domain/ai/entities/Ai.ts`) liste ce que l'assistant
sait faire — `script`, `titles`, `tags`, `description` (fiche de vidéo), `thumbnails` (**verrouillée sur OpenAI** : `fixedProvider`, seul OpenAI génère des images, le choix est refusé en 400), `mail_reply`
(brouillons, relances, traductions, ajustements), `mail_analysis` (résumés, vérification des
dates, note « Échanges ») — avec libellé, groupe et description, **servis par l'API** : l'écran
ne duplique rien, ajouter une tâche = une ligne ici + un `task` à l'appel. Tout appel passe
`credentials(task)` ; `resolve` choisit **le choix de la tâche s'il est prêt, sinon le défaut,
sinon n'importe quel fournisseur prêt, sinon `null`** (400 explicite) — une clé qui disparaît ne coupe donc pas une tâche
(l'écran le signale sur la ligne). Choisir un fournisseur sans clé est refusé en 400.

- `ManageAi` — `view()` (`{ defaultProvider, providers[], tasks[], secretsKeyConfigured,
configured, credit }`), `update({ provider?, defaultProvider?, routes?, apiKey?, adminKey?,
model?, creditBalance? })`, `configured()` (au moins un fournisseur prêt), `credentials(task?)`
  (400 sans clé), `spend()`. **Seul endroit où les clés sont déchiffrées** (contextes
  `ai:apiKey` pour Anthropic, `ai:openaiKey`, `ai:openaiAdminKey`). `view().credit` est le solde
  le plus bas parmi les fournisseurs prêts : c'est lui qui allume la pastille du menu. La clé
  Anthropic héritée des mails, chiffrée sous `mail:aiKey`, est relue sous l'ancien contexte puis
  **rechiffrée** à la première lecture. `ANTHROPIC_API_KEY` et `OPENAI_ASSISTANT_API_KEY`
  l'emportent pour leurs fournisseurs (409 à l'écran).
- **Un fournisseur se désactive** (`ai_settings.enabled`, migration 73, interrupteur de sa
  carte) : « prêt » = **activé ET muni d'une clé** (`ready`), alors que `configured` ne dit
  que la clé. Désactivé, il n'est proposé nulle part (choix par tâche, défaut), ne répond à rien,
  et **garde clé, modèle et solde**. Désactiver le fournisseur par défaut passe le défaut à
  l'autre s'il est activé ; en faire le défaut ou lui confier une tâche est refusé (400). OpenAI
  désactivé **arrête aussi les miniatures** (`ManageThumbnails` reçoit `openAiEnabled`) : même
  clé, même interrupteur. Tout désactivé : `configured` passe à `false`, les boutons d'IA
  disparaissent et l'écran le dit.
- **Une seule clé OpenAI pour le texte et les images.** À défaut de sa propre clé,
  l'assistant réutilise celle des miniatures (`keySource: 'shared'`, `ManageThumbnails.ownKey()`),
  et les miniatures réutilisent celle de l'assistant. `ownKey()` / `ownOpenAiKey()` ne se
  replient **jamais** : un repli dans les deux sens bouclerait. Le modèle d'image et la qualité
  se règlent dans la carte OpenAI (`ThumbnailSettingsBlock`) ; `?onglet=openai` renvoie ici.
- `AiClient.complete(credentials, { system, prompt, schema? })` — `ClaudeAiClient` (SDK
  officiel, `claude-opus-5` par défaut, `fallbacks: 'default'` sur Opus 5 / Fable
  seulement). Avec `schema`, réponse contrainte par `output_config.format` (structured
  outputs) ; l'appelant la revalide quand même. **Aucun outil** : l'IA rend du texte ou des
  données, c'est le code appelant qui applique, dans ses limites.
- `OpenAiTextClient` utilise `fetch` et `/v1/responses` (`gpt-6.1-sol` par défaut,
  `store: false`). Les schémas passent par `text.format` en mode strict. Les réponses
  incomplètes et les refus produisent une erreur avant l'application du résultat.
- **La dépense réelle d'OpenAI** (`spend()`, `GET /api/ai/spend`, `OpenAiCostClient`) : OpenAI
  n'a **aucune API de solde**, seule la **clé admin** (`OPENAI_ADMIN_KEY`, ou saisie à l'écran,
  chiffrée) lit `GET /v1/organization/costs` — la dépense de l'organisation entière, par jour
  (UTC). Le reste affiché = solde noté − dépense depuis le jour de la note (le jour est compté
  en entier : mieux vaut un reste un peu bas que trop haut). Gardée 5 minutes en mémoire ; un
  échec est **rendu** (`error`), pas levé, pour ne pas casser l'écran. Sans clé admin, l'estimation
  du studio (ci-dessous) reste seule.
- `GET` / `PATCH /api/ai/settings`. Front : `useAiSettings`, `useUpdateAiSettings`
  (invalide aussi `['mails']` : `aiConfigured` y est lu, `['aiSpend']` et les réglages des
  miniatures ; `useAiSettings` se relit chaque minute, tout appel à l'IA entamant le solde).
- OpenAI a son propre relevé et sa propre estimation des crédits. Une consommation dont le
  tarif est inconnu suspend l'estimation du reste jusqu'au prochain relevé.
- **Les crédits sont une ESTIMATION** (`AiCreditView`, migration 56) : l'API d'Anthropic
  n'expose aucun solde, seule la Console l'affiche (l'Admin API donne des coûts, pas un
  solde, et n'existe pas sur un compte individuel). On note le solde relevé
  (`creditBalance`, **en dollars**, remet la consommation à zéro) et `ClaudeAiClient` rapporte
  chaque appel à `ManageAi` (`AiObserver.usage`), qui ajoute à `credit_spent_micros`
  (millionièmes de dollar, un appel coûte moins d'un centime ; `usageCostMicros`, tarifs dans
  `domain/ai/services/pricing.ts`, **à compléter à chaque nouveau modèle**, un modèle inconnu
  compte au tarif d'Opus 5). Une clé utilisée hors du studio n'est pas comptée, et le coût
  d'une relance interne ne l'est pas non plus. `exhausted` est le seul signal certain : le 400
  « credit balance » de l'API (`creditExhausted`), effacé au prochain appel réussi.
  `low` = épuisé ou reste < 2 $ (`AI_CREDIT_ALERT_CENTS`) → point orange (rouge si épuisé) sur
  Paramètres et sur son entrée Assistant IA (`aiCreditBadge`).
- `ClaudeAiClient` refuse aussi une réponse coupée (`stop_reason: 'max_tokens'`) : poser un
  script tronqué serait pire qu'une erreur.

**`ProductionAssistant`** — l'IA d'une fiche de production. Propose, **n'écrit rien en base** :

- `writeScript(id, { prompt, script, selection })` → HTML assaini (`sanitizeNoteHtml`).
  `script` et `selection` viennent **de l'éditeur** : le script enregistré peut retarder
  d'une phrase. Écran : `ScriptAiPanel` (baguette de la barre d'outils, prop `ai` de
  `ScriptEditor`, posée seulement sur la fiche — pas sur le script d'une sponso ni les notes).
  Un **panneau dans le bloc collant**, pas une modale : le texte reste lisible, et une modale
  dans la modale d'une sponso se refermerait de travers. Avec une sélection : « Remplacer la
  sélection ». Sans : « Insérer au curseur » ou « Remplacer tout le script ». Tout se défait
  par Ctrl+Z. Les positions visées ne valent que sur le document de la demande : si le script
  a changé, le panneau refuse (`doc.eq`). Une sélection dans un paragraphe perd ses espaces
  de bord (Windows prend l'espace après un mot au double-clic) et un `<p>` unique y est
  déballé, sinon il couperait le paragraphe. Remplacer perd les marques du passage (angle de
  vue, couleur).
- `titles(id, avoid)` : trois titres. `avoid` = ce qui a déjà été vu, pour que le reroll
  propose autre chose.
- `tags(id)` : `{ tags, hashtags }`, bornés à 500 caractères (`fitTags`) et nettoyés
  (`toHashtag`). L'écran remplit les deux champs, avec confirmation s'ils ne sont pas vides.
- `description(id, avoid)` : une **proposition** (« Ajouter en tête » / « Remplacer »), jamais
  posée d'office : le champ porte souvent le gabarit de liens de la chaîne.

Ces trois-là lisent le script **enregistré** (400 s'il est vide) et remplissent le formulaire
de `PublicationPanel`, qui reste à enregistrer. Boutons absents sans clé.

### `thumbnail` — les miniatures (Production → Miniatures)

`Thumbnail { id, productionId, title, format, prompt, savedAt, createdAt }` — table `thumbnails` ;
`ThumbnailAsset { id, label, createdAt }` — table `thumbnail_assets`, la **banque d'images**
(photos de soi) ; `thumbnail_settings`, ligne unique : clé OpenAI **chiffrée** (contexte
`thumbnail:openaiKey`), modèle, qualité, prompt général. Migration 59. Images en BLOB, que
les listes ne lisent jamais.

- **Réglages** : clé (la même que l'assistant IA), modèle d'image, qualité dans Paramètres → API → Assistant IA, carte OpenAI ;
  banque et prompt général dans Paramètres → Production → Miniatures
  (`ThumbnailSettingsPage`). `OPENAI_API_KEY` l'emporte sur l'écran (409).
- `ManageThumbnails` — `view()`, `update(input)`, `listAssets()`, `addAsset(label, data)`,
  `assetImage(id)`, `deleteAsset(id)`, `list({ productionId?, saved? })`, `image(id)`,
  `delete(id)`, `save(id, productionId)`, `unsave(id)`,
  `generate({ productionId, format, prompt, assetIds, images })`. **Seul endroit où la clé est
  déchiffrée.** Port `ThumbnailRepository` (mêmes opérations, plus `settings`,
  `updateSettings`), `ThumbnailImageClient.generate(credentials, { prompt, size, images })`.
- **Le prompt** (`composeThumbnailPrompt`, pur) : format, prompt général, rôle des images,
  titre (`publishTitle || title`, ou la variante A, B ou C du test A/B choisie à l'écran, `title` dans le corps), 6 000 caractères du script sans balises, puis le
  prompt personnalisé, en dernier pour pouvoir nuancer le général. Une vidéo **ou** un prompt
  est obligatoire (400).
- **Espace de travail d'une vidéo** (`production_workspace_images`, migration 69, cascade ;
  `WorkspaceCard`, dans l'onglet Miniatures de la fiche et sur `/miniatures` une fois la vidéo
  choisie) : deux emplacements, `head` (ma tête) et `product` (photo du produit). Ils sont
  **envoyés par défaut** à chaque génération pour cette vidéo (`useWorkspace`, défaut `true`),
  **avant** la banque, avec leur rôle écrit dans le prompt (`workspace` de
  `composeThumbnailPrompt`). Routes `/api/thumbnails/workspace/:productionId[/:slot[/image]]`.
- **Images envoyées** : l'espace de travail, puis la banque, puis les images ajoutées, 16 au
  maximum (limite d'OpenAI), espace de travail compris. À l'écran, les images de la banque
  sont **décochées par défaut** : on coche celles qu'on veut. Les images ajoutées ne sont **jamais conservées**. `prepareImage` les réduit
  à 1 536 px en WebP avant l'envoi ; l'API lit le vrai type dans les octets (`imageMimeType`,
  Safari écrit du PNG).
- **Une image par son adresse** (champ sous la grille d'images de `/miniatures`) :
  `POST /api/thumbnails/fetch-image { url }` la télécharge **côté API** (le CORS l'interdirait
  au navigateur, `infrastructure/thumbnail/api/remoteImage.ts`, http(s) seulement, 20 Mo, 15 s,
  pas de SVG) et la rend en `data:` URL ; une adresse de **page** prend son `og:image`. Rien
  n'est stocké : l'écran la passe à `prepareDataUrl`, comme un fichier importé.
- **Supprimer une miniature** de l'historique se fait sans confirmation.
- **Importer sa propre miniature** (« Importer ma miniature », onglet Miniatures de la fiche,
  `POST /api/thumbnails/upload` `{ productionId, format, image }`) : ramenée en JPEG ≤ 2 Mo par
  le front (`prepareFinalThumbnail`, format lu à l'orientation), ajoutée à l'historique puis
  **enregistrée d'office** — l'étape `miniature` se coche. Aucune clé OpenAI requise.
- **OpenAI** (`OpenAiImageClient`, `fetch` sans SDK) : `/v1/images/edits` en multipart
  (`image[]`) avec des images, `/v1/images/generations` sans. Modèle par défaut
  `gpt-image-2.5-sunburst`. **Tailles `1536x864` / `864x1536`** : les deux côtés doivent être
  divisibles par 16, donc pas de 1920 × 1080. `gpt-image-1.5` n'accepte pas ces tailles. Sortie
  **JPEG 90** : YouTube refuse une miniature de plus de 2 Mo.
- **La génération est synchrone** : la requête reste ouverte jusqu'à deux minutes, délai coupé
  à 280 s, sous les 300 s de nginx. Quitter l'écran n'annule rien : la miniature arrive dans
  l'historique. Chaque clic est facturé par OpenAI, et aucun solde n'est suivi.
- Le choix d'une vidéo restreint l'historique à ses miniatures. `production_id` passe à `NULL`
  si la vidéo est supprimée, `title` est copié pour survivre.
- **Enregistrer** (`saved_at`, migration 60 ; bouton sous chaque miniature de l'historique,
  `ThumbnailCard`) garde la miniature pour sa vidéo, **sans limite de nombre** : elle
  s'affiche dans l'onglet **Miniatures** de la fiche (`ProductionThumbnailsPanel`,
  `?saved=true`, plus récemment gardée d'abord). Une miniature générée sans vidéo prend celle
  choisie à l'écran (400 sans aucune). **Enregistrer coche l'étape `miniature`**
  (`THUMBNAIL_STEP_ID`, identifiant fixe du seed) par `ManageTodos.toggleStep` — ses tâches et
  la pile du planning suivent ; rien si l'étape est supprimée, archivée ou postérieure à la
  vidéo. **Retirer l'enregistrement ne décoche rien** (on ne défait pas un travail fait), et
  réenregistrer garde la date d'origine. `/miniatures?video=<id>` ouvre l'écran sur une vidéo
  (lien « Générer une miniature » de l'onglet).

### `publish` — la mise en ligne directe (au service de Production → Shorts)

`ManagePublishing` (ex-`ManagePublishTests`, le banc d'essai Production → Publish a été
**retiré** le 2026-11-06 : tout passe par Shorts, voir `postDraft`). Il dépose les vidéos
(`receive`), les sert (`fileByToken`) et les envoie (`publish(platform, uploadId, content)` →
`{ attempt, done }`, `done` ne rejette jamais : l'échec est écrit dans l'envoi). Il ne décide
pas **quand** : c'est `ManageShorts`. **Aucune configuration propre** : il reprend les chaînes
`oauth` à refresh token, les comptes Instagram à jeton et les connexions TikTok (`targets()`).

`PublishUpload { id, fileName, mimeType, sizeBytes, publicToken, createdAt }` — table
`publish_uploads` ; `PublishAttempt { id, uploadId, platform, targetId, targetName, status,
privacy, title, externalId, url, error }` — table `publish_attempts` (cascade). Migration 63, `thumbnail_set_at` en migration 64.
`status` : `uploading → processing → ready → publishing → published`, ou `failed`.

- **La vidéo vit sur le disque**, à côté de la base (`<dossier de la base>/publish-uploads/<id>.<ext>`,
  donc dans le volume), jamais en BLOB. Dépôt en **corps brut** (`Content-Type: video/*`, nom dans
  `X-File-Name`), écrit en flux (`ManagePublishing.receive`), 2 Go max, sur `POST /api/publish/drafts/:id/video`. Côté front, seul
  `uploadFile` (`httpClient.ts`) passe par `XMLHttpRequest`, pour la progression.
- **Les envois tournent en arrière-plan**, état en base ; l'écran relit toutes les 3 s tant
  qu'un envoi tourne. Au démarrage, ce qui était en cours passe `failed` (`failInterrupted`).
- **YouTube** (`YouTubeUploadClient`, `videos.insert`) : en **public** pour un short, lien
  `youtube.com/shorts/<id>`. Exige le scope **`youtube.upload`** sur le refresh token (les tokens de collecte ne
  l'ont pas : les régénérer) ; un projet GCP non audité force le privé ; ~1 600 unités de quota.
  Un Short = vertical, 3 min max, aucun drapeau d'API.
- **Miniatures / couvertures** : aucune n'est posée pour un short (Instagram prend la première
  image, TikTok se finit dans l'app). `YouTubeUploadClient.setThumbnail` et `cover_url` /
  `thumb_offset` de `createReelContainer` existent encore côté client, sans appelant.
- **Le studio n'a pas d'adresse publique, et rien ne doit l'exposer.** YouTube reçoit la
  vidéo poussée par le serveur. **Instagram ne sait que la télécharger** : l'envoi direct
  (`upload_type=resumable`) n'est pas ouvert via Instagram Login (« The parameter video_url
  is required », vérifié). D'où le **stockage éphémère S3** (`PublishStaging`,
  `S3PublishStaging`, Cloudflare R2 par défaut, `PUBLISH_S3_*`) : la vidéo y est déposée
  (`publish/<attemptId>/…`, `stagingKeys`), Meta reçoit un **lien signé de 24 h**, et les
  fichiers **restent 24 h**, succès ou échec : Meta peut relire vidéo et couverture au moment
  de `media_publish`, et les effacer dès le conteneur prêt est le suspect n° 1 d'un échec à
  la publication. Le studio les efface lui-même ensuite (`removeOlderThan('publish/', 24 h)`,
  au démarrage puis toutes les heures, `ListObjectsV2` + `DeleteObject`, échec avalé). Bucket
  privé ; une règle de cycle de vie d'un jour reste un bon filet. Le studio n'y fait que des
  connexions sortantes. `/api/publish/files/<publicToken>` ne sert que l'aperçu.
- **Instagram** (`InstagramClient.createReelContainer` / `containerStatus` /
  `publishContainer`, appels **versionnés** `v23.0`) : conteneur `REELS` + `video_url`, puis
  attente de `FINISHED`, puis **publication dans la foulée** (l'API n'a pas de mode privé : la
  programmation est le geste explicite). Permission `instagram_business_content_publish`. **`media_publish`
  répond parfois « An unexpected error has occurred »** (vu en vrai) : après chaque erreur,
  l'état du conteneur est relu — `PUBLISHED` vaut succès (média retrouvé en tête du compte
  par `fetchMedia(…, 1)`) — sinon deux nouveaux essais espacés (`PUBLISH_RETRIES`, 5 puis
  10 s). Un échec final rend l'envoi `failed`, l'erreur porte l'état du conteneur ; « Réessayer »
  recrée un conteneur.
- **TikTok** (`runTikTok`) : **brouillon seulement** pour un short. Vidéo **poussée par le serveur**
  (`FILE_UPLOAD`, `TikTokApiClient.uploadFile` : un morceau jusqu'à 64 Mo, sinon 10 Mo, dans
  l'ordre), donc ni stockage éphémère ni adresse publique. MP4 / MOV / WebM seulement. Deux
  modes (`privacy` porte `draft` | `private`, colonne sans `CHECK`) : **`draft`**
  (`video.upload`, inbox) → `ready`, affiché « Dans ta boîte TikTok », on finit dans l'app
  (5 brouillons en attente max par 24 h) ; **`private`** (`video.publish`) → `creator_info`
  d'abord (`SELF_ONLY` doit y figurer), puis publication directe en « Moi uniquement » avec
  légende et `video_cover_timestamp_ms` → `published`. **App non auditée : la publication
  directe n'est acceptée que sur un compte TikTok privé** (`unaudited_client_can_only_post_to_private_accounts`,
  traduit). Les identifiants de publication sont des int64 : `TikTokApiClient.call` les
  met entre guillemets avant `JSON.parse`. Les connexions viennent du domaine `tiktok`
  (voir « Connexion OAuth »), par le port `TikTokPublishAccess`.

### `mcp` — le studio pour un assistant

`POST /api/mcp` (`presentation/routes/mcp.ts`), Streamable HTTP **sans session** : un serveur
et un transport par requête. Les outils parlent aux use cases, pas à l'API par HTTP. Vit dans
l'API et non dans un paquet à part : aucun service de plus à déployer, nginx le sert déjà.

**Clé de portée `mcp`** (`export_keys.scope`, migration 58, se crée dans Paramètres → API),
lue comme celle de l'export (`Authorization: Bearer …`, sinon `?key=`). **Les portées ne se
croisent pas** : la clé de Home Assistant lit des chiffres, celle du MCP lit les mails et
pilote le chronomètre. `authenticate(token, scope)`, `touch` et `count` sont bornés à la portée.

| Fichier (`presentation/mcp/`) | Contenu                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `tooling.ts`                  | `readTool`, `registerTool`, `asJson`                                                               |
| `readTools.ts`                | 25 lectures, `briefing` en tête. Seule `videos_live` écrit : les compteurs qu'elle vient de relire |
| `actionTools.ts`              | Chronomètre, tri, archivage, `mail_prepare_reply`, les deux outils de la carte                     |
| `mailConfirmCard.html`        | La carte de confirmation (MCP Apps), écrite à la main                                              |

Lectures : `briefing`, `planning_get`, `tasks_get`, `mails_list`, `mail_thread_get`,
`time_entries_list`, `dashboard_get` (seul endroit qui compose CA et bénéfice, par
`revenueMath`), `channels_list`, `videos_list`, `videos_live`, `goals_list`, `achievements_get`,
`publications_list`, `productions_overview`, `productions_search`, `production_get`,
`products_list`, `sponsorships_list`, `brands_stats`, `money_entries_list`, `comments_list`,
`legal_overview`, `instagram_overview`, `tiktok_overview`, `affiliation_overview`. Les réponses
sont **allégées** (script et séries à la demande : ils coûtent à chaque tour). Actions :
`timer_status`, `timer_start`, `timer_stop`, `comment_set_status`, `mail_prepare_reply`
(`publication_archive` a été retiré avec l'archivage, le 2026-11-06).

`publications_list` et `comments_list` passent par `compactDraft` et `compactComment` : l'état
(`online`, `scheduledAt`, `uploads` par plateforme) et le texte viennent avant ce qui est long ou
inutile au modèle, car un client peut couper les résultats anciens. `production_get`
explique qu'un identifiant de publication n'est pas une production.

`videos_list` trie par date, ou par vues avec `sort: "views"` (sur toutes les vidéos, avant `limit` :
sans ce tri, un assistant demandant la « meilleure vidéo » avec `limit: 1` recevait la dernière sortie).
Il écarte les vidéos masquées (`includeHidden` pour les revoir) et cherche dans le
titre (`search`) : `hiddenAt` brut se lisait comme une sortie programmée, et un Short masqué
passait pour la dernière vidéo. `productions_search` filtre par `format`. `briefing` allège ses
sorties (`briefProduction`, sans tâches ni produits) : à 20 000 caractères, un client qui coupe
à 4 000 perdait la fin de la réponse.

**Le chronomètre passe par `managePlanning.stopTimer`**, jamais `TrackTime` seul (créneau,
agenda). `timer_start` arrête d'abord celui qui tourne par ce même chemin. Le navigateur
n'étant pas là, le jour et l'heure locaux viennent de `clockIn(config.timeZone)`.

**Le modèle prépare, un humain envoie** (`ManageMailDrafts`, table `mail_drafts`).
`mail_prepare_reply` range un brouillon (actions rapides de l'écran : `not_interested`,
`interested`, `rates`, `follow_up`, ou `custom` avec son propre texte) et ne fait rien partir.
Deux gestes seulement l'envoient :

- **la carte** : un outil lié à `ui://aylabs-studio/mail-confirm.html` (MCP Apps) fait afficher
  par l'hôte une carte modifiable. Son bouton appelle `mail_confirm_send`, outil
  `visibility: ['app']`, avec un **jeton à usage unique rendu dans `_meta`** : l'hôte le remet
  à la carte, pas au modèle. Sans jeton, cet outil ne peut rien, même sur un client qui
  ignorerait `visibility`. Seule l'empreinte est stockée ;
- **le studio** : le lien rendu (`/mails?fil=<id>&brouillon=<id>`, préfixé par `PUBLIC_URL`)
  rouvre le brouillon dans `MailComposer`, puis la modale habituelle. C'est le repli des clients
  qui n'affichent pas les cartes (Claude Code au terminal). `POST /send` reçoit `draftId` et
  retire le brouillon, pour que sa carte ne puisse plus l'envoyer.

`claim` (`sending_at`) précède l'envoi : un double clic ne fait pas partir deux mails, et un
échec SMTP rend le brouillon. Un brouillon vit 7 jours. La carte parle le protocole à la main
(JSON-RPC sur `postMessage`), sans le paquet `ext-apps` : une page, pas d'étape de build.

### `storage` — ce que le studio garde (Paramètres → Stockage)

Aucune table : `GET /api/storage` mesure à chaque lecture (`ManageStorage.overview`,
`SqliteStorageRepository`). Tailles de tables par `dbstat` (pages réelles, index compris),
base + journal WAL, fichiers du dossier `publish-uploads`, espace disque (`statfsSync`), puis
des **catégories** (miniatures générées / enregistrées, banque, têtes et produits, couvertures,
logo, pièces jointes en cache, messages, vidéos, fichiers orphelins), regroupées en Images /
Mails / Vidéos.

`POST /api/storage/purge` `{ kind, olderThanDays, compact }` — quatre purges, **chaque règle
vit dans le dépôt à côté de la requête qui la compte** (le chiffre annoncé est celui retiré) :

| `kind`              | Retire                                                             | Garde toujours                                                                            |
| ------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `thumbnail_history` | miniatures non enregistrées (seuil d'âge 0 / 30 / 90 j)            | enregistrées (`saved_at`) et celles d'un test A/B (`productions.ab_test`)                 |
| `mail_attachments`  | contenu en cache (`data = NULL`, la ligne reste, retéléchargeable) | pièces dont le mail a disparu du serveur (`removed_at`) : irrécupérables                  |
| `published_videos`  | **fichier** des vidéos dont la mise en ligne est partie            | lignes et tentatives (l'état « en ligne » ne bouge pas) ; tout short en cours ou en échec |
| `orphan_files`      | fichiers sans ligne `publish_uploads`                              | —                                                                                         |

Supprimer des BLOB ne rétrécit pas le fichier SQLite : `compact` (défaut vrai) lance `VACUUM`

- `wal_checkpoint(TRUNCATE)` après une purge de base. `POST /api/storage/compact` seul. Une
  opération à la fois (409). Le stockage éphémère R2 n'est pas mesuré (il s'efface seul en 24 h).

### `money` — les rentrées vues par la banque (Money, grand livre d'Indy)

**Money** (dépôt voisin `../money`) synthétise la compta à partir du grand livre exporté
d'Indy, **seule source de vérité de ce qui arrive sur le compte**. Décision d'Aymeric : le
studio **lit** Money, jamais l'inverse, et n'y écrit rien. `GET /api/money/receipts?from&to`
(`GetMoneyReconciliation`, `MoneyClient`, port `MoneyLedgerSource`) relit
`{MONEY_URL}/api/entries?from&to` (route de l'interface de Money, **sans jeton** : ouverte derrière le
VPN ; `MONEY_URL` vaut par défaut l'adresse interne `http://192.168.68.87:3310`, délai 8 s),
garde les recettes (`kind: 'recette'`, hors à-nouveaux) et les rapproche des revenus
**cash** du studio (`reconcile`, pur, `domain/money/services/reconcile.ts`) : **même montant
au centime, à 45 jours près** (`MATCH_WINDOW_DAYS`), la paire la plus proche d'abord, chaque
ligne une seule fois. AdSense est `auto` (le studio le lit dans YouTube Analytics, les
montants ne tombent jamais pile), une rentrée sans revenu est `missing` (« À relier »).
`studioOnly` = revenus cash de la période qu'Indy n'a pas vus arriver. **Toujours 200**,
comme Fine Print : une panne dans `error`.

Écran : Chiffre d'affaires → onglet **Banque** (`?onglet=banque`, bloc `money.bank`,
`MoneyReceiptsPanel`) : totaux par source, table des rentrées avec ce qui leur correspond,
« Ajouter au studio » ouvre `RevenueDialog` **prérempli** (prop `draft` : affiliation pour
Amazon/Domadoo/affiliations, sponsors sinon) — rien n'est écrit sans clic. Clé de cache
`['revenues', 'money', from, to]` : toute mutation d'argent refait le rapprochement.
L'état « à relier » d'une **dépense** orpheline vit dans Money, pas ici.

### `contract` — le TL;DR du contrat d'une sponso (Fine Print)

Les contrats de marque vivent dans **Fine Print** (dépôt voisin `../fineprint`), un outil à
part : stockage des contrats, analyse par IA, brouillons de demandes de modification. Le
studio **ne stocke rien** : `GET /api/sponsorships/:id/contract-brief` relit
`{FINEPRINT_URL}/api/studio/sponsorships/:id/brief` (`Authorization: Bearer
FINEPRINT_API_KEY`, `FinePrintClient`, port `ContractBriefSource`, délai 8 s) et rend
`{ configured, contracts: ContractBrief[], error }`. **Toujours 200** : sans les deux
variables, `configured: false` et aucun appel ; une erreur (clé refusée, Fine Print
injoignable) part dans `error`, jamais en exception — la fiche d'une vidéo ne doit pas
tomber parce qu'un autre outil est arrêté. `ContractBrief` est dupliqué des deux côtés
(`domain/contract/entities/ContractBrief.ts`) et normalisé à la lecture (un champ absent
d'une autre version de Fine Print devient vide).

`ContractBriefCard` (`components/partners/`) l'affiche **replié** sous chaque sponso de
l'onglet « Produits & sponsos » d'une fiche de production, et au-dessus des plans exigés
dans `SponsorshipScriptDialog` : TL;DR, à faire / à ne pas faire, échéances, points clés,
signaux d'alerte (pastille rouge du nombre d'alertes `high` sur l'en-tête replié). Rien du
tout tant que Fine Print n'est pas configuré. `useSponsorshipContractBrief` (clé
`['contractBrief', id]`, 5 min) ne croise aucune racine.

### `analytics`

`GetAnalytics.execute(query)` renvoie `{ query, series, totals, byCategory, byExpenseCategory, byChannel, videos, videoPerformance, previousTotals }`. `byCategory` = répartition des revenus (AdSense inclus), `byExpenseCategory` = celle des dépenses. `previousTotals` couvre la période précédente de même longueur, pour les variations en %.

`videos` liste les sorties de la période sous forme de `VideoMarker { id, channelId, channelName, channelColor, title, thumbnailUrl, date, bucket }`. **`bucket` est calculé côté API** (`bucketStart`) et tombe exactement sur un `series[].date` : la règle de découpage (semaine ISO commençant le lundi) n'existe qu'à un seul endroit.

`totals` porte aussi deux compteurs de cardinalité, `videosPublished` et `inKindEntries` (nombre de produits reçus, pas leur montant). Ils sont posés par `applyCounts()` après `sumTotals()` : les compter bucket par bucket les ferait doubler dès qu'une entrée tombe à cheval sur un découpage.

`videoPerformance` est une ligne par vidéo sortie dans la période : les compteurs collectés (`views`, `watchHours`, `subscribersGained`, `hasStats`) et l'argent, décomposé en `adsenseCents` / `manualCashCents` / `inKindCents` / `expenseCents` — les mêmes noms que `MoneyParts`, pour que le front y applique `moneyValue` comme à n'importe quel point de série. **L'argent rattaché ignore les bornes de la période** (`sumByVideo` n'a pas de filtre de date) : une sponso encaissée deux mois après la sortie appartient quand même à la vidéo qui l'a rapportée. C'est pour ça que ces montants ne se recoupent pas avec `totals`.

Chaque `TimeSeriesPoint` porte aussi `revenueByCategory` et `expenseByCategory` (`Record<categoryId, cents>`, les zéros omis) : c'est ce qui permet au `MoneyChart` d'empiler une barre par catégorie avec **sa** couleur. Deux dictionnaires séparés, sinon une catégorie `both` mélangerait ce qui rentre et ce qui sort le même jour.

## Endpoints API

Base : `http://localhost:3001`. En prod, nginx proxifie `/api/` vers le conteneur API.

| Méthode  | Route                                               | Rôle                                                                                                                                                                                                                                                                 |
| -------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/health`                                           | Sonde du conteneur                                                                                                                                                                                                                                                   |
| `GET`    | `/api/analytics`                                    | Séries + cumuls. Params : `from`, `to`, `granularity` (`day\|week\|month`), `channelIds` (CSV, vide = cumulé), `includeUnassigned`                                                                                                                                   |
| `POST`   | `/api/analytics/collect`                            | Collecte immédiate de toutes les chaînes                                                                                                                                                                                                                             |
| `GET`    | `/api/channels`                                     | Liste + `latestSnapshot` + `lastMetricDate`. Param `includeArchived`                                                                                                                                                                                                 |
| `POST`   | `/api/channels`                                     | Créer                                                                                                                                                                                                                                                                |
| `POST`   | `/api/channels/resolve`                             | `{ query }` (@handle / URL / UC…) → identifiant + stats                                                                                                                                                                                                              |
| `PATCH`  | `/api/channels/:id`                                 | Modifier (`refreshToken: ""` efface, absent = conserve). `exportEnabled` pilote `/api/export` (Paramètres → API)                                                                                                                                                     |
| `DELETE` | `/api/channels/:id`                                 | Supprimer                                                                                                                                                                                                                                                            |
| `POST`   | `/api/channels/:id/collect`                         | Collecter cette chaîne                                                                                                                                                                                                                                               |
| `PUT`    | `/api/channels/:id/metrics`                         | Saisie manuelle d'une journée (`source = manual`)                                                                                                                                                                                                                    |
| `DELETE` | `/api/channels/:id/metrics/:date`                   | Supprimer une journée                                                                                                                                                                                                                                                |
| `PUT`    | `/api/channels/:id/snapshots`                       | Saisie manuelle d'un total d'abonnés                                                                                                                                                                                                                                 |
| `GET`    | `/api/videos`                                       | Sorties de vidéo. Params `from`, `to`, `channelIds`, `limit` (200 par défaut), `hidden` (`false` = sans les masquées, `true` = elles seules). Période **facultative** : le sélecteur de rattachement doit proposer des vidéos plus anciennes que la période affichée |
| `POST`   | `/api/videos/live`                                  | `{ channelIds?, limit? }` (10 par défaut) → dernières sorties non masquées, vues, likes et commentaires relus sur YouTube. Une chaîne en échec garde ses derniers compteurs                                                                                          |
| `PATCH`  | `/api/videos/:id`                                   | `{ hidden }` → masque ou réaffiche la vidéo dans « Dernières sorties », et nulle part ailleurs. 404 si inconnue                                                                                                                                                      |
| `GET`    | `/api/categories`                                   | Params `includeArchived`, `scope` (`revenue                                                                                                                                                                                                                          | expense | both`;`both` répond toujours) |
| `POST`   | `/api/categories`                                   | Créer (`scope` défaut `revenue`)                                                                                                                                                                                                                                     |
| `PATCH`  | `/api/categories/:id`                               | Modifier / archiver                                                                                                                                                                                                                                                  |
| `DELETE` | `/api/categories/:id`                               | Refusé si `isAuto` ou si des revenus/dépenses y sont rattachés                                                                                                                                                                                                       |
| `GET`    | `/api/revenues`                                     | Params `from`, `to`, `channelIds`                                                                                                                                                                                                                                    |
| `POST`   | `/api/revenues`                                     | `amount` **en euros**, `videoId` facultatif. Refusé sur une catégorie `isAuto` ou `scope: expense`                                                                                                                                                                   |
| `PATCH`  | `/api/revenues/:id`                                 | Modifier                                                                                                                                                                                                                                                             |
| `DELETE` | `/api/revenues/:id`                                 | Supprimer                                                                                                                                                                                                                                                            |
| `GET`    | `/api/expenses`                                     | Params `from`, `to`, `channelIds`                                                                                                                                                                                                                                    |
| `POST`   | `/api/expenses`                                     | `amount` **en euros**, positif, `videoId` facultatif. `categoryId` obligatoire, refusé sur `scope: revenue`                                                                                                                                                          |
| `PATCH`  | `/api/expenses/:id`                                 | Modifier                                                                                                                                                                                                                                                             |
| `DELETE` | `/api/expenses/:id`                                 | Supprimer                                                                                                                                                                                                                                                            |
| `GET`    | `/api/brands`                                       | Param `includeArchived`                                                                                                                                                                                                                                              |
| `GET`    | `/api/brands/stats`                                 | Classements du dashboard. Params `from`, `to`, `channelIds`. **Déclaré avant `/:id`**                                                                                                                                                                                |
| `POST`   | `/api/brands`                                       | Créer                                                                                                                                                                                                                                                                |
| `PATCH`  | `/api/brands/:id`                                   | Modifier / archiver                                                                                                                                                                                                                                                  |
| `DELETE` | `/api/brands/:id`                                   | Refusé en 409 si des produits ou sponsos y sont rattachés                                                                                                                                                                                                            |
| `GET`    | `/api/brands/contacts`                              | Carnet de contacts (masqués exclus), dernier échange d'abord. Params `brandId`, `search` (nom, adresse, poste, marque). **Déclaré avant `/:id`**                                                                                                                     |
| `POST`   | `/api/brands/:id/contacts`                          | `{ email, name?, role?, phone?, notes? }` → contact `manual`. 409 si l'adresse est déjà visible ; un contact masqué est réaffiché                                                                                                                                    |
| `PATCH`  | `/api/brands/contacts/:contactId`                   | Mêmes champs, tous facultatifs. 409 si la nouvelle adresse est déjà dans le carnet                                                                                                                                                                                   |
| `DELETE` | `/api/brands/contacts/:contactId`                   | Retire du carnet (**masque** : un relevé ne le fera pas revenir). 204                                                                                                                                                                                                |
| `GET`    | `/api/productions`                                  | Params `statuses` (CSV), `formats` (CSV `video,short`), `channelIds`, `from`/`to` (sur `plannedDate`), `search`                                                                                                                                                      |
| `GET`    | `/api/productions/overview`                         | File d'attente + alertes + créneaux + charge de la semaine. Param `format` : borne file, chiffres et créneaux ; **les alertes restent complètes**. **Déclaré avant `/:id`**                                                                                          |
| `GET`    | `/api/productions/:id`                              | Une production (`ProductionView`)                                                                                                                                                                                                                                    |
| `POST`   | `/api/productions`                                  | Créer (entre en **fin** de file)                                                                                                                                                                                                                                     |
| `PATCH`  | `/api/productions/:id`                              | Modifier (dont `script`)                                                                                                                                                                                                                                             |
| `DELETE` | `/api/productions/:id`                              | Supprimer ; produits et sponsos sont **détachés**, pas supprimés                                                                                                                                                                                                     |
| `GET`    | `/api/productions/:id/previous-publication`         | Titre, description et tags de la **sortie précédente** de la même chaîne, lus en direct sur YouTube. `null` si la chaîne n'en a pas d'autre ; 400 sans chaîne renseignée                                                                                             |
| `POST`   | `/api/productions/:id/ai/script`                    | `{ prompt, script, selection }` → `{ html }`. N'écrit rien                                                                                                                                                                                                           |
| `POST`   | `/api/productions/:id/ai/titles`                    | `{ avoid }` → `{ titles }` (3). 400 sans script enregistré. N'écrit rien                                                                                                                                                                                             |
| `POST`   | `/api/productions/:id/ai/tags`                      | → `{ tags, hashtags }`. 400 sans script enregistré. N'écrit rien                                                                                                                                                                                                     |
| `POST`   | `/api/productions/:id/ai/description`               | `{ avoid }` → `{ description }`. 400 sans script enregistré. N'écrit rien                                                                                                                                                                                            |
| `POST`   | `/api/productions/:id/publish`                      | `{ videoId }` → rattache la sortie, passe en `done`. **Ne coche aucune étape**                                                                                                                                                                                       |
| `POST`   | `/api/productions/:id/discord-announcement`         | `{ date }` (jour « pour tous ») → publie l'annonce dans le salon forum, une seule fois. 400 sans sortie ou sans réglages, 409 si déjà annoncée, 502 si Discord refuse                                                                                                |
| `PUT`    | `/api/productions/:id/steps/:stepId`                | Cocher une étape (idempotent)                                                                                                                                                                                                                                        |
| `DELETE` | `/api/productions/:id/steps/:stepId`                | Décocher                                                                                                                                                                                                                                                             |
| `GET`    | `/api/productions/:id/notes`                        | Notes de la vidéo, ordre de création. 404 si la vidéo n'existe pas                                                                                                                                                                                                   |
| `POST`   | `/api/productions/:id/notes`                        | `{ title?, content? }` (tout facultatif : « Nouvelle » crée une note vide)                                                                                                                                                                                           |
| `PATCH`  | `/api/productions/:id/notes/:noteId`                | `{ title?, content? }`. 404 si la note n'appartient pas à cette vidéo                                                                                                                                                                                                |
| `DELETE` | `/api/productions/:id/notes/:noteId`                | Supprimer une note                                                                                                                                                                                                                                                   |
| `GET`    | `/api/production-steps`                             | Référentiel des étapes. Param `includeArchived`                                                                                                                                                                                                                      |
| `POST`   | `/api/production-steps`                             | Créer                                                                                                                                                                                                                                                                |
| `PATCH`  | `/api/production-steps/:id`                         | Modifier / archiver / réordonner. `appliesFrom: null` étend l'étape aux vidéos créées avant elle                                                                                                                                                                     |
| `DELETE` | `/api/production-steps/:id`                         | Supprimer (les cases cochées partent en cascade)                                                                                                                                                                                                                     |
| `GET`    | `/api/production-slots`                             | Params `productionIds`, `from`, `to`, `includeDone`                                                                                                                                                                                                                  |
| `POST`   | `/api/production-slots`                             | `productionId` dans le corps                                                                                                                                                                                                                                         |
| `PATCH`  | `/api/production-slots/:id`                         | Modifier / marquer fait                                                                                                                                                                                                                                              |
| `DELETE` | `/api/production-slots/:id`                         | Supprimer                                                                                                                                                                                                                                                            |
| `GET`    | `/api/products`                                     | Params `statuses`, `brandIds`, `productionIds`, `channelIds`                                                                                                                                                                                                         |
| `POST`   | `/api/products`                                     | `value` **en euros**. `received` déclenche le revenu en nature                                                                                                                                                                                                       |
| `PATCH`  | `/api/products/:id`                                 | Modifier (re-synchronise le revenu)                                                                                                                                                                                                                                  |
| `DELETE` | `/api/products/:id`                                 | Supprimer (le revenu lié part avec)                                                                                                                                                                                                                                  |
| `GET`    | `/api/sponsorships`                                 | Mêmes params que les produits                                                                                                                                                                                                                                        |
| `POST`   | `/api/sponsorships`                                 | `amount` **en euros**. `paid` déclenche le revenu cash                                                                                                                                                                                                               |
| `PATCH`  | `/api/sponsorships/:id`                             | Modifier (re-synchronise le revenu)                                                                                                                                                                                                                                  |
| `DELETE` | `/api/sponsorships/:id`                             | Supprimer (le revenu lié part avec)                                                                                                                                                                                                                                  |
| `GET`    | `/api/sponsorships/:id/contract-brief`              | TL;DR des contrats liés, relu dans Fine Print. Toujours 200 : `{ configured, contracts, error }`                                                                                                                                                                     |
| `POST`   | `/api/sponsorships/:id/requirements`                | Ajouter un plan à filmer (entre en fin de liste)                                                                                                                                                                                                                     |
| `PATCH`  | `/api/sponsorships/:id/requirements/:requirementId` | Cocher / renommer / réordonner un plan                                                                                                                                                                                                                               |
| `DELETE` | `/api/sponsorships/:id/requirements/:requirementId` | Retirer un plan                                                                                                                                                                                                                                                      |
| `GET`    | `/api/script-presets`                               | Gabarits de script. Param `includeArchived`                                                                                                                                                                                                                          |
| `POST`   | `/api/script-presets`                               | Créer. `content` facultatif : on crée souvent le gabarit avant de l'écrire                                                                                                                                                                                           |
| `POST`   | `/api/script-presets/reorder`                       | `{ ids }` → l'ordre du menu, le rang est l'index. **Déclaré avant `/:id`**                                                                                                                                                                                           |
| `PATCH`  | `/api/script-presets/:id`                           | Modifier / archiver                                                                                                                                                                                                                                                  |
| `DELETE` | `/api/script-presets/:id`                           | Supprimer. Aucun script n'est touché : les blocs insérés en portent une copie                                                                                                                                                                                        |
| `GET`    | `/api/shot-angles`                                  | Référentiel des angles de vue. Param `includeArchived`                                                                                                                                                                                                               |
| `POST`   | `/api/shot-angles`                                  | Créer. Couleur attribuée en rotation si absente                                                                                                                                                                                                                      |
| `POST`   | `/api/shot-angles/reorder`                          | `{ ids }` → l'ordre du menu. **Déclaré avant `/:id`**                                                                                                                                                                                                                |
| `PATCH`  | `/api/shot-angles/:id`                              | Modifier / archiver                                                                                                                                                                                                                                                  |
| `DELETE` | `/api/shot-angles/:id`                              | Supprimer. Les passages déjà marqués gardent leur teinte et leur nom                                                                                                                                                                                                 |
| `GET`    | `/api/productions/:id/shot-angles`                  | Ce que l'éditeur propose : référentiel **et** angles de cette vidéo, à plat                                                                                                                                                                                          |
| `POST`   | `/api/productions/:id/shot-angles`                  | Créer un angle **ponctuel**. Rend la liste complète, comme les tâches                                                                                                                                                                                                |
| `PATCH`  | `/api/productions/:id/shot-angles/:angleId`         | Modifier un angle ponctuel                                                                                                                                                                                                                                           |
| `DELETE` | `/api/productions/:id/shot-angles/:angleId`         | Retirer un angle ponctuel                                                                                                                                                                                                                                            |
| `GET`    | `/api/post-drafts`                                  | La liste, date prévue la plus proche en tête. `?archived=true` : les archives, plus récentes d'abord. `?productionId=` : celles d'une vidéo, archivées comprises                                                                                                     |
| `GET`    | `/api/post-drafts/summary`                          | `{ lastPublishedAt, pending }` — la pastille « -X » du menu. **Déclaré avant `/:id`**                                                                                                                                                                                |
| `POST`   | `/api/post-drafts/prepare`                          | `{ productionId, kinds: ('teaser'\|'product'\|'sponsorship')[], releaseDate }` → crée un brouillon par type, J, J+1… sans trou, rattachés à la vidéo. 404 si la vidéo n'existe pas. **Déclaré avant `/:id`**                                                         |
| `POST`   | `/api/post-drafts`                                  | `{ title, description?, plannedDate? }`. `description` ≤ 2 200 caractères                                                                                                                                                                                            |
| `PATCH`  | `/api/post-drafts/:id`                              | Modifier. `steps` remplace toutes les cases, `archived: true/false` archive ou restaure, `plannedDate: null` efface la date. `scheduledAt` (instant, `null` retire) et `platforms` (`youtube`/`instagram`/`tiktok`) : 409 une fois la mise en ligne lancée           |
| `POST`   | `/api/post-drafts/:id/publish`                      | « Publier maintenant » → 202. Avant le lancement : tout part ; après : seules les plateformes en échec. 400 sans vidéo ni plateforme, 409 si rien à relancer                                                                                                         |
| `DELETE` | `/api/post-drafts/:id`                              | Supprimer, **vidéo comprise** (ce qui est en ligne y reste)                                                                                                                                                                                                          |
| `GET`    | `/api/legal/overview`                               | Société, obligations, tableau mensuel et alertes en une requête                                                                                                                                                                                                      |
| `GET`    | `/api/legal/company`                                | Fiche société (ligne unique)                                                                                                                                                                                                                                         |
| `PATCH`  | `/api/legal/company`                                | Modifier. `foundedOn` décide du premier mois du tableau                                                                                                                                                                                                              |
| `GET`    | `/api/legal/obligations`                            | Référentiel des obligations. Param `includeArchived`                                                                                                                                                                                                                 |
| `POST`   | `/api/legal/obligations`                            | Créer                                                                                                                                                                                                                                                                |
| `PATCH`  | `/api/legal/obligations/:id`                        | Modifier / archiver / réordonner                                                                                                                                                                                                                                     |
| `DELETE` | `/api/legal/obligations/:id`                        | Supprimer (les cases cochées de tous les mois partent en cascade)                                                                                                                                                                                                    |
| `PUT`    | `/api/legal/checks/:obligationId/:month`            | Cocher un mois (`AAAA-MM`, 422 sinon). Idempotent                                                                                                                                                                                                                    |
| `DELETE` | `/api/legal/checks/:obligationId/:month`            | Décocher                                                                                                                                                                                                                                                             |
| `GET`    | `/api/affiliate-platforms`                          | Plateformes d'affiliation, avec marques et gains. Params `includeArchived`, `from`, `to`                                                                                                                                                                             |
| `POST`   | `/api/affiliate-platforms`                          | Créer. `brandIds` remplace entièrement la liste des marques                                                                                                                                                                                                          |
| `PATCH`  | `/api/affiliate-platforms/:id`                      | Modifier / archiver. `brandIds` absent = marques inchangées                                                                                                                                                                                                          |
| `DELETE` | `/api/affiliate-platforms/:id`                      | Supprimer ; les revenus rattachés sont **détachés**                                                                                                                                                                                                                  |
| `GET`    | `/api/domadoo/overview`                             | Historique Domadoo reconstruit depuis `domadoo_snapshots`. Params `from`, `to` (obligatoires), `granularity`. Ne collecte jamais rien — relit ce que `POST /api/integrations/domadoo/collect` a déjà écrit                                                           |
| `GET`    | `/api/money/receipts`                               | Rentrées lues dans Money (Indy) rapprochées des revenus cash. Params `from`, `to` (obligatoires). Toujours 200 : `{ configured, error, receipts, sources, studioOnly, lastMoneyDate }`                                                                               |
| `GET`    | `/api/amazon/overview`                              | Historique Amazon reconstruit depuis `amazon_snapshots` (cumuls **du mois**, remis à zéro le 1er). Params `from`, `to` (obligatoires), `granularity`. `months` et `current` hors période                                                                             |
| `GET`    | `/api/legal/bookmarks`                              | Liens utiles de l'écran Légal. Param `includeArchived`                                                                                                                                                                                                               |
| `POST`   | `/api/legal/bookmarks`                              | Créer. `url` doit être **absolue** (le front complète le `https://` manquant)                                                                                                                                                                                        |
| `PATCH`  | `/api/legal/bookmarks/:id`                          | Modifier / réordonner                                                                                                                                                                                                                                                |
| `DELETE` | `/api/legal/bookmarks/:id`                          | Supprimer (pas d'archivage : rien n'en dépend)                                                                                                                                                                                                                       |
| `GET`    | `/api/planning/board`                               | Grille, occupations, pile et tâches Todo en une requête. Params `from`, `to` (obligatoires), `today` (jour local, décide des tâches Todo en retard)                                                                                                                  |
| `GET`    | `/api/planning/settings`                            | Réglages. **Le jeton n'en sort jamais**, remplacé par `hasToken`                                                                                                                                                                                                     |
| `PATCH`  | `/api/planning/settings`                            | Modifier. `calendarToken: ""` efface, absent conserve                                                                                                                                                                                                                |
| `GET`    | `/api/planning/calendars`                           | Entités calendrier de l'instance. 400 tant qu'aucune connexion n'est configurée                                                                                                                                                                                      |
| `GET`    | `/api/planning/work-hours`                          | Plages travaillables de la semaine type                                                                                                                                                                                                                              |
| `PUT`    | `/api/planning/work-hours`                          | **Remplacement total** de la grille (`{ ranges }`)                                                                                                                                                                                                                   |
| `GET`    | `/api/planning/items`                               | La pile de ce qui est en cours                                                                                                                                                                                                                                       |
| `POST`   | `/api/planning/items`                               | Ajouter une vidéo : `{ productionId, stepIds, todoIds, from?, nowMinutes? }`. `stepIds` = étapes **en un seul bloc**, `todoIds` = tâches une à une. Replanifie dans la foulée                                                                                        |
| `POST`   | `/api/planning/items/reorder`                       | `{ ids }` → l'ordre de placement, le rang est l'index                                                                                                                                                                                                                |
| `DELETE` | `/api/planning/items`                               | **Vider la pile** : tout ce qui est encore à faire, et ses créneaux non approuvés. Rend `{ removed }`. Aucune tâche n'est décochée, rien n'est replanifié                                                                                                            |
| `DELETE` | `/api/planning/items/:id`                           | Retirer de la pile. Les créneaux déjà posés **restent**                                                                                                                                                                                                              |
| `POST`   | `/api/planning/slots`                               | **Poser un créneau à la main** sur une ligne de la pile (glisser-déposer). `{ itemId, date, startTime, minutes? }`. Naît `manual`, ne replanifie rien, et on peut en poser **plusieurs sur la même ligne**                                                           |
| `POST`   | `/api/planning/slots/:id/continue`                  | « Continuer le travail » (clic droit) : `{ date, startTime, minutes }` **locaux** → nouveau créneau `manual` non approuvé, même vidéo/étape/libellé, ligne de pile gardée si encore ouverte. Ne replanifie rien                                                      |
| `PATCH`  | `/api/planning/appointments`                        | `{ calendarId, uid, date, startTime?, endTime?, changes: { summary?, date?, startTime?, endTime? } }` → renomme/déplace un rendez-vous (WebSocket HA). 204, 404 introuvable, 400 agenda non permis, 502 refus de HA                                                  |
| `DELETE` | `/api/planning/appointments`                        | `?calendarId=&uid=` → supprime le rendez-vous. 204, 404, 400, 502                                                                                                                                                                                                    |
| `POST`   | `/api/planning/replan`                              | Repositionner. `onlyDate` = une seule colonne, sinon tout l'horizon                                                                                                                                                                                                  |
| `POST`   | `/api/planning/slots/:id/approve`                   | `{ finished, minutes?, startTime? }` — `startTime` pour un créneau posé sans horaire. `finished` **obligatoire**. Crée la session, fige et redimensionne le créneau, publie dans l'agenda ; renvoie `{ next }`, le créneau reposé si le travail continue             |
| `POST`   | `/api/planning/slots/:id/unapprove`                 | Défaire : la session part, le créneau redevient mobile                                                                                                                                                                                                               |
| `GET`    | `/api/planning/todo-tasks/today`                    | `?today=` (jour local). `{ connected, error, tasks }` : tâches Todo **ouvertes** du jour, retard compris — la pastille de l'entrée Todo. Déclaré avant `/todo-tasks/:id/…`                                                                                           |
| `GET`    | `/api/external-apps`                                | Applications externes du menu, avec `frameUrl` (adresse réellement ouverte)                                                                                                                                                                                          |
| `POST`   | `/api/external-apps`                                | `{ kind: 'todo' \| 'link', name, url?, localUrl?, icon?, section?, enabled? }`. `url` ou `localUrl` obligatoire pour `link`. 409 sur une seconde app `todo`                                                                                                          |
| `PATCH`  | `/api/external-apps/:id`                            | Modifier (nom, adresse, icône, famille, `enabled`, `sortOrder`). Vider l'adresse d'une app `link` → 400                                                                                                                                                              |
| `DELETE` | `/api/external-apps/:id`                            | Retirer du menu (l'app elle-même n'est pas touchée)                                                                                                                                                                                                                  |
| `POST`   | `/api/planning/todo-tasks/:id/complete`             | Coche la tâche **dans Todo**. `/uncomplete` la décoche. 204                                                                                                                                                                                                          |
| `PUT`    | `/api/planning/todo-tasks/:id/placement`            | `{ date, startTime, minutes, dueDate? }` → donne une heure. `dueDate` ≠ `date` déplace l'échéance dans Todo. Ne replanifie rien                                                                                                                                      |
| `DELETE` | `/api/planning/todo-tasks/:id/placement`            | Retire l'heure : la tâche retourne sous son jour. Rien n'est écrit dans Todo                                                                                                                                                                                         |
| `POST`   | `/api/planning/time-entries/:id/slot`               | Transforme une session de travail en créneau approuvé. `{ date, startTime }` **fournis par le client** (le serveur est en UTC). 409 si la session tourne encore ou a déjà son créneau                                                                                |
| `POST`   | `/api/production-time/:id/stop`                     | Arrête le chronomètre. `{ startDate, startTime }` **locaux** posent son créneau quand il n'en avait pas, et le publient dans l'agenda. Rend `{ entry, completable }`                                                                                                 |
| `POST`   | `/api/production-time`                              | Saisie manuelle `{ productionId, startedAt, minutes, stepId?, todoId?, notes?, date?, startTime? }`. `date`/`startTime` **locaux** posent le créneau approuvé dans le planning et l'agenda                                                                           |
| `PATCH`  | `/api/production-time/:id`                          | Corrige la session **et recale son créneau** (mêmes champs, tous facultatifs). Une session sans créneau en reçoit un si `date`/`startTime` sont fournis                                                                                                              |
| `DELETE` | `/api/production-time/:id`                          | Supprime la session **et son créneau approuvé** ; un créneau encore en cours redevient prévu                                                                                                                                                                         |
| `GET`    | `/api/instagram/overview`                           | Séries, totaux, stories et publications. Params `from`, `to` (obligatoires), `granularity`, `accountIds`                                                                                                                                                             |
| `GET`    | `/api/instagram/accounts`                           | Comptes suivis. **Le jeton n'en sort jamais**, remplacé par `hasToken` et `tokenDaysLeft`                                                                                                                                                                            |
| `POST`   | `/api/instagram/accounts`                           | Connecter un compte. 409 si l'`igUserId` est déjà suivi                                                                                                                                                                                                              |
| `PATCH`  | `/api/instagram/accounts/:id`                       | Modifier / archiver. `accessToken: ""` efface, absent conserve. `exportEnabled` pilote `/api/export` (Paramètres → API)                                                                                                                                              |
| `DELETE` | `/api/instagram/accounts/:id`                       | Supprimer **et tout l'historique** (cascade). Irrécupérable : les stories ne se recollectent pas                                                                                                                                                                     |
| `POST`   | `/api/instagram/collect`                            | Collecte immédiate de tous les comptes **à jeton**                                                                                                                                                                                                                   |
| `POST`   | `/api/instagram/accounts/:id/collect`               | Collecter ce compte                                                                                                                                                                                                                                                  |
| `POST`   | `/api/instagram/accounts/:id/refresh-token`         | Échange le jeton contre un neuf (60 j de plus). Aucune variable d'environnement requise                                                                                                                                                                              |
| `GET`    | `/api/tiktok/overview`                              | Séries et totaux du profil public. Params `from`, `to` (obligatoires), `granularity`, `accountIds`                                                                                                                                                                   |
| `GET`    | `/api/tiktok/accounts`                              | Comptes suivis. Param `includeArchived`                                                                                                                                                                                                                              |
| `PATCH`  | `/api/tiktok/accounts/:id`                          | Modifier / archiver. `exportEnabled` pilote `/api/export` (Paramètres → API). Pas de `POST` : un compte se crée tout seul au premier relevé (`/api/integrations/tiktok/collect`)                                                                                     |
| `GET`    | `/api/tiktok/connections`                           | `TikTokOAuthStatus` : app configurée, redirect URI, comptes connectés. Aucun jeton n'en sort                                                                                                                                                                         |
| `POST`   | `/api/tiktok/oauth/start`                           | → `{ url }`, l'adresse de consentement TikTok. 400 sans app ni redirect URI, 409 sans `SECRETS_KEY`                                                                                                                                                                  |
| `GET`    | `/api/tiktok/oauth/callback`                        | Retour du **navigateur** depuis TikTok : échange le code, puis 302 vers `/parametres?onglet=tiktok&tiktok=connecte\|erreur`                                                                                                                                          |
| `POST`   | `/api/tiktok/oauth/complete`                        | `{ url }` : l'adresse de retour collée à la main (repli). 400 si `state` inconnu ou expiré                                                                                                                                                                           |
| `DELETE` | `/api/tiktok/connections/:id`                       | Déconnecter un compte                                                                                                                                                                                                                                                |
| `DELETE` | `/api/tiktok/accounts/:id`                          | Supprimer **et tout l'historique** (cascade). Irrécupérable                                                                                                                                                                                                          |
| `GET`    | `/api/comments`                                     | Commentaires archivés. Params `statuses` (CSV), `channelIds`, `from`/`to`, `search`, `limit` (500). Période **facultative** : on trie sa file en entier                                                                                                              |
| `GET`    | `/api/comments/stats`                               | Compte par statut, pour les pastilles des onglets. Param `channelIds`. **Déclaré avant `/:id`**                                                                                                                                                                      |
| `POST`   | `/api/comments/collect`                             | Collecte immédiate de toutes les chaînes                                                                                                                                                                                                                             |
| `PATCH`  | `/api/comments/:id`                                 | Le seul geste : `{ status }`. `new` y est admis — c'est ce qui remet dans la file de tri. **Pas de DELETE** : écarter est un statut                                                                                                                                  |
| `GET`    | `/api/integrations`                                 | `{ secretsKeyConfigured, providers: IntegrationView[] }`. Aucun secret n'en sort, seulement sa `source`                                                                                                                                                              |
| `GET`    | `/api/integrations/keys`                            | Clés d'accès à l'export (sans jeton). **Déclaré avant `/:provider`**                                                                                                                                                                                                 |
| `POST`   | `/api/integrations/keys`                            | `{ label, scope? }` (`export` par défaut, ou `mcp`) → `{ key, token }`. Le jeton n'est **montré qu'une fois**                                                                                                                                                        |
| `DELETE` | `/api/integrations/keys/:id`                        | Révoquer une clé                                                                                                                                                                                                                                                     |
| `PATCH`  | `/api/integrations/:provider`                       | `{ enabled?, credentials? }` — champ absent conservé, `null`/`""` efface. 409 si le champ est couvert par l'env, ou si c'est un secret sans `SECRETS_KEY`                                                                                                            |
| `POST`   | `/api/integrations/:provider/collect`               | Collecte immédiate d'une source distante ou du profil public TikTok (400 sur `youtube`/`instagram`, non `collectable` ; 409 si déjà en cours). ~20 s avec navigateur sur les sources distantes. Rend `{ result, integration }`                                       |
| `GET`    | `/api/export`                                       | **Clé obligatoire** (`Authorization: Bearer acs_…` ou `?key=`). `{ generatedAt, youtube, instagram, tiktok, amazon, domadoo, discord }`, `null` si désactivée ou rien collecté. `Cache-Control: no-store`                                                            |
| `GET`    | `/api/export/:provider`                             | Une seule source, même clé. 404 si rien à publier                                                                                                                                                                                                                    |
| `GET`    | `/api/dashboard/widgets`                            | Les blocs du dashboard, dans l'ordre. Relu toutes les 15 s par le front                                                                                                                                                                                              |
| `POST`   | `/api/dashboard/widgets`                            | `{ blockId, width?, title?, icon?, variant? }` → en fin de dashboard. **409** si le bloc y est déjà. Un titre de section est un `blockId` `heading.<aléatoire>`                                                                                                      |
| `POST`   | `/api/dashboard/widgets/reorder`                    | `{ ids }` → réécrit l'ordre `1..n`. **Déclaré avant `/:id`**                                                                                                                                                                                                         |
| `PATCH`  | `/api/dashboard/widgets/:id`                        | `{ title?, description?, icon?, width?, variant? }` — `null` rend la valeur d'origine du bloc, `width` 1–6                                                                                                                                                           |
| `DELETE` | `/api/dashboard/widgets/:id`                        | Retirer du dashboard (le bloc reste sur sa page)                                                                                                                                                                                                                     |
| `GET`    | `/api/achievements`                                 | `{ tracks, records }` recalculés depuis tout l'historique. Aucun paramètre : hors période                                                                                                                                                                            |
| `GET`    | `/api/goals`                                        | `GoalView[]` (progression, prévision, série recalculées). `?today=` jour local                                                                                                                                                                                       |
| `GET`    | `/api/goals/catalog`                                | `{ categories, metrics, entities }` — ce que le formulaire propose. **Déclaré avant `/:id`**                                                                                                                                                                         |
| `GET`    | `/api/goals/preview`                                | `?metric=&entityId=&startDate=&endDate=&today=` → `{ startValue, current, currentDate, projected, dailyRate }`                                                                                                                                                       |
| `POST`   | `/api/goals`                                        | `{ title?, metric, entityId?, startDate, endDate, startValue, targetValue, color? }` — valeurs **dans l'unité de la métrique** (centimes pour l'argent). 400 si l'entité manque/est en trop ou si l'échéance ne suit pas le départ                                   |
| `POST`   | `/api/goals/reorder`                                | `{ ids }` → ordre `1..n`                                                                                                                                                                                                                                             |
| `PATCH`  | `/api/goals/:id`                                    | Mêmes champs, tous facultatifs                                                                                                                                                                                                                                       |
| `DELETE` | `/api/goals/:id`                                    | Supprimer                                                                                                                                                                                                                                                            |
| `GET`    | `/api/branding`                                     | `{ name, logoVersion, updatedAt, displayName }`                                                                                                                                                                                                                      |
| `PATCH`  | `/api/branding`                                     | `{ name }` — `null` ou `""` rend le nom par défaut, 40 caractères max                                                                                                                                                                                                |
| `PUT`    | `/api/branding/logo`                                | `{ icons: { 'favicon-32', 'icon-192', 'icon-512', 'maskable-512', 'apple-180' } }`, PNG en base64 (préfixe `data:` admis). 422 si ce n'est pas un PNG. Limite 8 Mo                                                                                                   |
| `DELETE` | `/api/branding/logo`                                | Retire le logo : les icônes livrées avec le front reprennent                                                                                                                                                                                                         |
| `GET`    | `/api/branding/manifest`                            | **Le manifeste PWA**, construit à chaque lecture (`no-cache`). Référencé par `index.html`                                                                                                                                                                            |
| `GET`    | `/api/branding/icons/:key`                          | Le PNG (`?v=` → `immutable`), ou 302 vers l'icône livrée sans logo. **Sans extension** : nginx servirait un `.png` depuis le disque                                                                                                                                  |

| `GET` | `/api/mails/settings` | Réglages mail. Aucun secret : `passwordSource` / `aiKeySource` (`env` \| `app` \| `unreadable` \| `null`) |
| `PATCH` | `/api/mails/settings` | Modifier. `password` / `aiApiKey` : absent conserve, `null`/`""` efface. 409 si couvert par l'env ou sans `SECRETS_KEY` |
| `POST` | `/api/mails/settings/test` | Ouvre une session IMAP et liste les dossiers suivis. 502 si refusé |
| `GET` | `/api/mails/folders` | Dossiers du serveur, lus en direct (`[{ path, name, specialUse }]`) — à cocher comme dossiers de rangement |
| `GET` | `/api/mails/attachments/:id` | `?inline=1` : affichée dans la page si son type le permet (images, PDF, texte), sinon téléchargée. Télécharge une pièce jointe (relue sur le serveur la 1ʳᵉ fois, puis gardée en base). 404 si le message n'est plus sur le serveur et la pièce jamais téléchargée |
| `POST` | `/api/mails/threads/:id/move` | `{ folder }` → range le fil sur le serveur (IMAP `MOVE`). 400 si le dossier n'est pas dans `moveFolders` |
| `POST` | `/api/mails/threads/:id/trash` | Met le fil à la corbeille **du serveur** (récupérable). 400 sans dossier corbeille |
| `POST` | `/api/mails/threads/:id/check-dates` | `?today=` (jour local) → `MailDateCheck` : résumé, tâches posées dans Todo, incohérences avec la vidéo |
| `GET` | `/api/ai/settings` | `{ defaultProvider, providers[], tasks[], secretsKeyConfigured, configured, credit }` — aucune clé n'en sort, seulement sa provenance (`env` \| `app` \| `shared` \| `unreadable`) |
| `GET` | `/api/ai/spend` | La dépense réelle d'OpenAI (clé admin) : `{ available, monthCents, sinceNoteCents, remainingCents, error, fetchedAt }`. Toujours 200, l'erreur est dans le corps |
| `PATCH` | `/api/ai/settings` | `{ provider?, enabled?, defaultProvider?, routes?, apiKey?, adminKey?, model?, creditBalance? }` — `provider` cible la clé, le modèle, le solde ou l'activation (`enabled`) — défaut : le fournisseur par défaut. `defaultProvider` change le défaut. `routes` : `{ <tâche>: 'anthropic' \| 'openai' \| null }`, 400 si le fournisseur n'a pas de clé. `apiKey: null` efface (409 si la clé vient de l'environnement). `adminKey` : OpenAI seulement. `creditBalance` : solde relevé **en dollars**, remet la consommation à zéro |
| `GET` | `/api/mails/addresses` | Adresses vues dans la boîte : `[{ address, received, sent }]`, les 60 plus fréquentes — à cocher comme adresses suivies |
| `GET` | `/api/mails/stats` | `{ configured, aiConfigured, unread, lastSyncAt, lastSyncError }` — la pastille, relue chaque minute |
| `POST` | `/api/mails/sync` | Relevé immédiat. `{ created, error, stats }` |
| `GET` | `/api/mails/threads` | `?view=inbox\|unread\|linked\|all&folder=&search=&brandId=&productionId=&limit=` (200). `folder` : les fils présents dans ce dossier |
| `GET` | `/api/mails/threads/:id` | `MailThreadView` : fil + messages complets |
| `PATCH` | `/api/mails/threads/:id` | `{ brandId?, productionId?, read? }`. `read` écrit `\Seen` **sur le serveur** d'abord ; un `productionId` écrit la note « Échanges » (pièces jointes) dans la vidéo |
| `POST` | `/api/mails/threads/:id/ai` | `{ action: 'summarize' \| 'follow_up' }`, `{ action: 'draft', intent, notes? }`, `{ action: 'translate', text, language? }`, `{ action: 'refine', text, instruction }` → `{ text }`. N'envoie rien |
| `POST` | `/api/mails/threads/:id/video-note` | Écrit/réécrit la note « Échanges » dans la vidéo rattachée (400 sans vidéo). Rend la `ProductionNote` |
| `POST` | `/api/mails/messages/:id/summarize` | `{ text }`, gardé dans `ai_summary` |
| `POST` | `/api/mails/send` | **Seul envoi de l'écran.** `{ to, cc, subject, text, threadId, from?, draftId?, confirm: true }` — 422 sans `confirm`, 400 si `from` n'est pas dans `senders`. `draftId` retire le brouillon du MCP |
| `GET` | `/api/mails/drafts/:id` | Le brouillon préparé par le MCP, repris dans le composeur. 404 s'il est parti ou abandonné |
| `DELETE` | `/api/mails/drafts/:id` | L'abandonner |
| `POST` | `/api/mcp` | **Le serveur MCP.** Clé de portée `mcp` obligatoire, une clé d'export y répond 401. `GET`/`DELETE` : 405 |
| `GET` | `/api/relay/connect` | **Le relais du Mac** (clé `mcp`) : flux SSE des travaux — voir « `brainstorm` » |
| `POST` | `/api/relay/jobs/:id/events` | Relais (clé `mcp`) : événements d'un travail, `end` le clôt |
| `GET` | `/api/relay/status` | Le relais est-il connecté (`connected`, `since`, `lastSeenAt`, `info`) |
| `POST` | `/api/relay/call` | `{ type, payload }` → flux SSE du travail confié au relais. 503 `RELAY_OFFLINE` |
| `GET` | `/api/thumbnails/settings` | `ThumbnailSettingsView`. La clé n'en sort jamais |
| `PATCH` | `/api/thumbnails/settings` | `{ apiKey?, model?, quality?, generalPrompt? }`. `apiKey: null` efface, 409 si `OPENAI_API_KEY` est définie |
| `GET` | `/api/thumbnails/assets` | La banque d'images |
| `POST` | `/api/thumbnails/fetch-image` | `{ url }` → `{ image, name }` (`data:` URL). Image ou page (`og:image`), téléchargée par l'API, rien n'est stocké. 400 si ce n'est pas une image, 502 si le site ne répond pas |
| `POST` | `/api/thumbnails/assets` | `{ label, image }`, en base64. 400 si ce n'est ni un PNG, ni un JPEG, ni un WebP |
| `GET` | `/api/thumbnails/assets/:id/image` | L'image. **Sans extension** : nginx la chercherait sur le disque |
| `DELETE` | `/api/thumbnails/assets/:id` | Retirer de la banque |
| `GET` | `/api/thumbnails` | L'historique, le plus récent d'abord. Params `productionId`, `saved` (`true` = les enregistrées, triées par `savedAt`) |
| `POST` | `/api/thumbnails/:id/save` | `{ productionId? }` (défaut : la vidéo de la miniature) → l'enregistre sur la vidéo **et coche l'étape `miniature`**. 400 sans vidéo |
| `DELETE` | `/api/thumbnails/:id/save` | Retire l'enregistrement. L'étape reste cochée |
| `POST` | `/api/thumbnails` | `{ productionId?, format, prompt?, assetIds?, images? }`. **Facturé**, jusqu'à 2 min. 400 sans clé, ou sans vidéo ni prompt ; 502 si OpenAI refuse |
| `GET` | `/api/thumbnails/:id/image` | Le JPEG |
| `DELETE` | `/api/thumbnails/:id` | Supprimer |
| `GET` | `/api/publish/targets` | Chaînes OAuth, comptes Instagram à jeton, connexions TikTok, `stagingConfigured` |
| `POST` | `/api/publish/drafts/:id/video` | **Corps brut** `video/*`, `X-File-Name` (encodé) → la publication, vidéo posée (remplace l'ancienne, coche « Montage »). 2 Go max (nginx : `location ^~ /api/publish/`). 409 une fois lancée. Appelée aussi par l'outil de montage |
| `DELETE` | `/api/publish/drafts/:id/video` | Retire la vidéo (409 une fois lancée) |
| `PUT` | `/api/publish/drafts/:id/cover` | `{ image }` (base64 JPEG/PNG ≤ 2 Mo) ou `{ thumbnailId }` → la publication, couverture posée. 400 sinon |
| `DELETE` | `/api/publish/drafts/:id/cover` | Retire la couverture |
| `GET` | `/api/publish/drafts/:id/cover` | L'image (`immutable` : l'adresse porte `?v=`) |
| `GET` | `/api/publish/files/:token` | La vidéo, pour l'aperçu de l'écran. `Range` géré |

Erreurs : `{ error, code, details? }`. `401` pour l'export sans clé valide, `422` pour une validation zod (avec `details[].field`), `409` pour un conflit métier, `502` pour une erreur YouTube ou d'une source de l'export.

## Interface : Vibe Design

Le front est entièrement en **Vibe Design** (paquet `vibe-design`, installé depuis son
`.tgz` en devDependency ; plugin `vibeDesign({ app: 'acs', themeKey: 'acs.theme' })` dans
`vite.config.ts`, qui injecte `/vibe-theme.js` et les `theme-color` ; `@import
'vibe-design/theme.css'` dans `index.css`). shadcn/ui et l'ancien thème ont été retirés.

- **Jetons** : `--bg --panel --panel-2 --line --line-soft --text --muted --faint --hud
--good --warn --bad --overlay` (classes `bg-panel`, `text-muted`, `border-line`…). Le
  thème est sur `data-theme` (clé `acs.theme`, `ThemePicker` dans Paramètres → Général).
  Seules les **couleurs de données** restent propres à l'app (`--positive --negative
--cash --in-kind --expense --now`, définies pour les deux thèmes dans `index.css`).
- **`components/vibe/`** remplace `components/ui/` : mêmes noms d'export (`Button`,
  `Card`, `Dialog`, `Select`, `Tabs`, `Table`…) pour ne pas réécrire les pages, mais
  habillés des classes Vibe (`btn`, `chip`, `panel`, `hud-pop`, `label`, `num`). Radix ne
  sert plus qu'au comportement (focus, clavier, portails). Les icônes de marque absentes
  de lucide 1 (YouTube, Instagram) sont dans `components/icons/BrandIcons.ts`.
- **Cadre** : `AppLayout` monte `AppShell` (barre latérale fixe, barre du bas sur
  téléphone réglée par `preferences.mobileNav`, « Plus » pour le reste). Les familles du
  menu gardent leur sous-titre (`NavItem.group` de Vibe Design, rempli depuis
  `NAV_SECTIONS` : Production, Admin, Audience, Revenus), dans la barre latérale comme dans
  « Plus », mais ne se replient plus, et le menu non plus (`sidebarCollapsed`,
  `collapsedNavSections` restent lus mais sans effet). En bas de la barre, **Synchros**
  (`components/shell/SyncSources.tsx`, `SourceRow`) : YouTube, Instagram, TikTok (retard
  au-delà de 3 h), mails IMAP (30 min), Amazon, Domadoo, Discord quand ils sont branchés.
- **Graphiques** : **Recharts reste**, habillé (règles `.recharts-*` et `.chart-tip` en fin
  d'`index.css` : chiffres des axes en mono, grille `--line-soft`, infobulles au style
  `TipBox`). Le remplacer par du SVG maison aurait réécrit une quinzaine de graphiques
  (synchronisation, brush, zones empilées) sans gain visible.
- **Infobulles et plans d'empilement** : `.panel` a un `backdrop-filter`, donc chaque
  panneau est un plan à part. Vibe Design 1.6.0 fait passer le panneau survolé (ou qui a le
  focus) devant ses voisins (`z-index: 5`) : les infobulles Recharts et le détail des
  `StatCard` ne glissent plus sous le panneau suivant. Le détail d'une `StatCard`, plus large
  que la carte, se cale sur un bord quand il sortirait de `main` (`tipAlign`) : centré sur la
  première colonne, il passait sous la barre latérale (fixe, `z-30`). Ne pas poser de
  `transform`, `isolate` ou `z-index` sur les enveloppes de blocs du tableau de bord : elles
  enfermeraient le `z-index` du panneau.
- **TipTap** reste ; le contenu porte `prose-hud` en plus de `prose-script` (les règles
  `prose-script`, hors couche, l'emportent).
- `noUncheckedIndexedAccess` reste actif dans `tsconfig.app.json` : les sources de
  `vibe-design` sont typées avec celles de l'app, et elles y survivent depuis la 1.6.0.

## Routes front

| Route                           | Page                   | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                             | `DashboardPage`        | **Composé et vide par défaut** : les blocs posés depuis les autres écrans (icône « + » au survol), en grille de 6. Crayon = édition WYSIWYG (glisser, texte, icône, largeur, retrait), catalogue complet. Sélecteur : chaînes YouTube + comptes Instagram + TikTok, tous cochés par défaut. Voir le domaine `dashboard` (`/dashboard` et `/tableau-de-bord` y redirigent)                                                                                                                                                                            |
| `/youtube`                      | `ContentPage`          | Titré **« YouTube »**. 3 cartes **hors période** (abonnés, vues et vidéos au total, dernier relevé de chaque chaîne), puis 6 cartes d'audience, graphique d'audience, classement + tableau de performance par vidéo — que de la mesure, sur la période. Les **dix dernières sorties** se masquent une à une (œil barré), la liste des masquées est derrière « Masquées »                                                                                                                                                                             |
| `/instagram`                    | `InstagramPage`        | **API Graph**, toujours au jour : alerte de jeton, chiffres clés (Stories, Abonnés, Publications, Portée, Interactions), **dernières publications** (`LatestPostCard` : les 10 dernières hors période — `InstagramOverview.latestMedia` —, aux chevrons ou au glissement, avec vues/portée/j'aime/commentaires/partages/enregistrements), courbes d'abonnés et de portée liées, graphiques en onglets (Activité, Abonnés, Gain par jour), calendrier des publications (vues/portée/j'aime/commentaires/enregistrements au clic)                      |
| `/tiktok`                       | `TikTokPage`           | **Profil public seulement**, toujours au jour : cartes Abonnés/Coeurs/Publications, **dernières vidéos** (carrousel hors période avec leurs stats, comme Instagram), graphique en onglets (Abonnés, Vidéos). N'apparaît dans le menu que si un profil est configuré (Paramètres → Audience → TikTok)                                                                                                                                                                                                                                                 |
| `/discord`                      | `DiscordPage`          | Membres, membres en ligne (le nom du serveur n'est plus qu'en sous-titre), dernier relevé, bouton Collecter. **Aucune série** : Discord ne renvoie que des compteurs courants. N'apparaît dans le menu que si un serveur est configuré (Paramètres → Audience → Discord)                                                                                                                                                                                                                                                                             |
| `/achievements`                 | `AchievementsPage`     | Titré **« Succès »**. En tête les **objectifs** (liste, graphique commun en quatre modes), puis derniers paliers, prochains paliers, records (trois blocs), puis une courbe par chaîne/compte et par métrique, en onglets par plateforme (`?plateforme=`). Hors période, sans barre de filtres                                                                                                                                                                                                                                                       |
| `/commentaires`                 | `CommentsPage`         | 3 vues (`?onglet=`) : Wall of Love (par défaut), Propositions, Commentaires (le tableau de tri). **Deux icônes à pastille** en tiennent lieu, pas des onglets                                                                                                                                                                                                                                                                                                                                                                                        |
| `/planning`                     | `PlanningPage`         | Grille horaire jour/semaine, pile de travail puis **« À faire aujourd'hui »** (tâches Todo du jour non faites) à droite, bouton « Ajouter une vidéo »                                                                                                                                                                                                                                                                                                                                                                                                |
| `/production`                   | `ProductionPage`       | `format="video"`, titré **« Vidéos »**. Raisons de la pastille, 6 cartes, **planning en permanence**, puis 2 onglets : file d'attente (créneaux et carnet d'idées à droite) / terminées                                                                                                                                                                                                                                                                                                                                                              |
| `/shorts`                       | —                      | **Retiré** : redirige vers `/production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/shorts`                       | `ShortsPage`           | Ex-`/publications` (redirige, paramètres gardés). **Un couloir par jour** (vides compris, ouvert sur aujourd'hui), badges de plateforme (état de la mise en ligne), et sous chaque ligne le short (`ShortStrip`) : vidéo glissée, heure + plateformes (`ScheduleShortDialog`, « Publier maintenant »), état par plateforme, « Réessayer ». Plus d'archivage (anciennes archivées grisées), « + » par jour. Pastille « -X jours »                                                                                                                     |
| `/miniatures`                   | `ThumbnailsPage`       | Vidéo, format 16:9 ou 9:16, images de la banque et images ajoutées, prompt personnalisé, puis l'historique à côté, restreint à la vidéo choisie, avec **Enregistrer** sous chaque miniature. `?video=<id>` présélectionne. Voir le domaine `thumbnail`                                                                                                                                                                                                                                                                                               |
| `/production/:id`               | `ProductionDetailPage` | En-tête (statut, étapes, progression) + onglets Script / **Publication** / **Miniatures** (les enregistrées) / **Temps passé** (prévu + réel) / Produits & sponsos / **Notes** (plusieurs, en fichiers)                                                                                                                                                                                                                                                                                                                                              |
| `/production/:id/brainstorming` | `BrainstormPage`       | **Plein écran, hors du cadre** (route sœur de `AppLayout`). Brainstorming à la voix avec Claude Code et Whisper via le relais du Mac — voir « `brainstorm` »                                                                                                                                                                                                                                                                                                                                                                                         |
| `/produits`                     | `ProductsPage`         | Raisons de la pastille, 4 cartes (Attendus, Valeur attendue, Produits reçus sur la période, À tourner), table des produits                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/sponsors`                     | `SponsorsPage`         | Raisons de la pastille, 4 cartes (Paiements en attente, À livrer, À encaisser, Encaissées sur la période), table. Bouton **Script** par sponso                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/affiliations`                 | `AffiliationsPage`     | Trois onglets (`?onglet=`) : **Amazon** (mois en cours, période, graphique en onglets, entonnoir, mois par mois), **Domadoo** (collecté tout seul dès que la source est renseignée — 6 cartes, graphique en deux onglets : Solde + Commissions en attente sur la période, Clics sur les 30 derniers jours) et **Plateformes** (4 cartes, `PlatformsPanel`, rattachées à la main). Ex-`/plateformes`, qui redirige ici                                                                                                                                |
| `/chiffre-affaires`             | `TurnoverPage`         | 4 cartes d'argent, puis 3 onglets (`?onglet=`) : Synthèse (graphique + répartitions + classements), Revenus, **Dépenses** (table + dépenses récurrentes, `RecurringExpensesPanel`)                                                                                                                                                                                                                                                                                                                                                                   |
| `/mails`                        | `MailsPage`            | Fils (Réception, Non lus, Rattachés, Tous, recherche) à gauche, fil ouvert à droite (`?fil=`) : marque, vidéo, note de vidéo, IA (résumés, relance, brouillons, traduction), réponse avec **confirmation obligatoire**. Voir le domaine `mail`                                                                                                                                                                                                                                                                                                       |
| `/marques`                      | `BrandsPage`           | Marques à gauche (recherche sur le carnet compris), fiche à droite (`?marque=`) : contacts, échanges mail (filtrés au contact choisi), produits, sponsos. Voir le domaine `brand`                                                                                                                                                                                                                                                                                                                                                                    |
| `/legal`                        | `LegalPage`            | Fiche société, **liens utiles**, avancement, alertes, tableau mensuel à cocher — un onglet par année (`?annee=`)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/apps/:id`                     | `ExternalAppPage`      | Une **application externe** en iframe, pleine hauteur (Recharger, Nouvel onglet). L'entrée vit dans la famille de menu choisie                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/parametres`                   | `SettingsPage`         | **Tous les réglages**, en **liste verticale groupée comme le menu** (`?onglet=`) : Général (`general`, `personnalisation` = nom et logo), Production (`planning`, `script`, `etapes`), Audience (`youtube`, `instagram` — accueille désormais le pseudo public suivi —, `discord`), Revenus (`chiffre-affaires` = catégories, `affiliation` = identifiants Amazon/Domadoo), Entreprise (`societe`), API (`api` — export, clés, sélection des chaînes/comptes exportés), Applications externes (`applications`). Sur mobile, un seul bouton déroulant |

**Les réglages sont rangés dans les familles du menu, en liste verticale** et non en
onglets : onze onglets passaient à la ligne dans un ordre qui ne disait rien. `GROUPS`
(`SettingsPage`) porte groupes et entrées ; les anciens identifiants restent valides par
`ALIASES` (`app` → `general`, `chaines` → `youtube`, `categories` →
`chiffre-affaires`). La connexion Todo (`TodoConnectionCard`) a quitté Planning pour
**Applications externes**, à côté de l'entrée de menu qu'elle alimente.

`/chaines`, `/categories`, `/etapes` et `/societe`
**redirigent** vers `/parametres` sur le bon onglet : c'étaient des entrées d'un menu
déroulant, donc autant d'adresses à connaître et autant d'allers-retours pour comparer deux
référentiels. Les pages existent toujours comme composants, montées dans les onglets —
leur titre est passé en `<h2>`, `SettingsPage` porte le `<h1>`.

`/revenus`, `/depenses`, `/taxes` et `/abonnements` **redirigent** vers `/chiffre-affaires`
sur le bon onglet : dépenses, dépenses récurrentes et revenus sont les moitiés d'une même
comptabilité, et se consultent l'une après l'autre. Les tables vivent désormais dans
`components/money/RevenuesPanel.tsx` et `ExpensesPanel.tsx` — ce sont les anciennes pages,
déplacées telles quelles. **Les dépenses récurrentes ont quitté les paramètres pour
l'onglet Dépenses** (`RecurringExpensesPanel`, monté sous `ExpensesPanel` dans
`TurnoverPage`) : elles engendrent les lignes de ce tableau, les gérer à côté d'elles
évite l'aller-retour vers un écran de configuration séparé pour un geste qu'on répète
souvent (une hausse de tarif, un abonnement résilié). Les textes qui renvoyaient vers
« Paramètres → Abonnements » (`ExpensesPanel`, ligne récurrente) pointent maintenant vers
ce même bloc, plus bas sur l'écran.

`/horaires` **redirige** vers `/parametres?onglet=planning`.

`/contenu` **redirige** vers `/youtube`, et `/partenariats?onglet=…` vers `/produits`,
`/sponsors` ou `/affiliations?onglet=plateformes` (`LegacyPartnersRedirect`, dans
`App.tsx`). Les trois onglets
des partenariats sont devenus **trois entrées de menu** : ils ne posent pas la même question
(quoi tourner, qui relancer, où est gérée l'affiliation), et chacun porte sa pastille — un
onglet n'aurait pas pu la montrer depuis le menu. Les cellules communes aux deux tables
(`DeadlineCell`, `LinkedVideoCell`, `OutstandingToggle`) vivent dans
`components/partners/PartnerCells.tsx`. La case « Reste à faire uniquement » est
désormais **propre à chaque écran**.

**La fiche d'un short allume « Shorts & Réels » dans le menu**, pas « Vidéos », bien
qu'elle vive à `/production/:id`. `AppLayout` lit le format de la fiche ouverte
(`useProduction`, même clé de cache que la page) et corrige l'état actif de `NavLink`
(`isItemActive`). Changer l'adresse en `/shorts/:id` aurait obligé chaque lien vers une
fiche — planning, alertes, chronomètre, partenaires — à connaître le format visé.

Les deux `<Route>` de `ProductionPage` portent une **`key`** (`video` / `short`) : sans
elle, React réutiliserait l'instance en passant d'un menu à l'autre, et les cartes
dépliées ou une modale ouverte passeraient d'un format à l'autre.

#### Les pastilles du menu remplacent les alertes du dashboard

Les alertes vivaient en deux bandeaux sur le dashboard, tous sujets mêlés. Elles sont
désormais **rangées dans le menu qui permet de les traiter** (`presentation/navBadges.ts`,
`buildNavBadges`), et l'écran ouvert redit **en tête** pourquoi (`PageAlerts`, avant les
cartes). Le calcul reste côté API ; le front ne fait que ranger.

| Menu            | Chiffre                                  | Raisons listées                                                 |
| --------------- | ---------------------------------------- | --------------------------------------------------------------- |
| Vidéos / Shorts | vidéos pas encore publiées du format     | `production_urgent`, `_stalled`, `_incomplete` de ce format     |
| Produits        | alertes `product_late`                   | idem                                                            |
| Sponsors        | **paiements en attente**                 | `sponsorship_due`, `_undelivered`, `_awaiting_payment`          |
| Légal           | alertes légales                          | `late` et `due_soon` de `GetLegalOverview`                      |
| Shorts          | `-X` : jours sans publication validée    | « Aucune publication validée aujourd'hui » (`publicationBadge`) |
| Commentaires    | commentaires **à trier** (`new`), orange | aucune (rien à zéro, `useCommentCounts`)                        |

**Le chiffre et la couleur ne disent pas la même chose** : la couleur est celle de la pire
raison (rouge `danger`, orange `warning`), et sans aucune raison la pastille reste
**neutre** — « 4 en cours » est une information, pas un problème. À zéro avec des raisons
(une vidéo publiée incomplète alors que la file est vide), elle devient un **point** : une
pastille « 0 » se lirait comme « rien à faire ». Repliée, la barre latérale n'affiche qu'un
point sur l'icône ; la barre du bas affiche le nombre.

`useNavBadges` lit l'aperçu de production **sans format** et l'aperçu légal — les mêmes clés
de cache que les écrans, si bien que la pastille et l'écran ne peuvent pas se contredire.
`PageAlerts` reçoit l'adresse de l'entrée de menu (`NavItem.to`) et non celle de la page,
se replie à 5 lignes avec un « tout afficher ».

`PlanningPage` porte **deux vues seulement, un jour ou sept, et pas de vue mois** : un
créneau de montage se décide à l'heure près, et une grille mensuelle ne montre plus les
heures. Ce qui se regarde au mois, c'est la sortie des vidéos — et le Gantt de
`/production` le dit déjà.

**La fenêtre est glissante et on avance d'un jour à la fois.** La vue large montrait
autrefois la semaine ISO (`startOfWeek`, supprimé) et les flèches sautaient de sept
jours : mercredi, on ne pouvait pas regarder les sept jours qui venaient sans perdre de
vue lundi et mardi. Sept jours **autour du jour choisi** répondent à la question qu'on
pose réellement, et le pas d'un jour permet d'y arriver depuis n'importe où. Le sous-titre
annonce la fenêtre affichée (`formatRange`) : sans elle écrite noir sur blanc, deux clics
de flèche perdraient le lecteur.

**`anchor` est le jour visé, pas la borne gauche.** En vue large la fenêtre recule d'un
jour (`from = shiftDate(anchor, -1)`), si bien que le jour visé occupe la **deuxième**
colonne et que la veille reste sous les yeux. C'est elle qui dit ce qui vient d'être fait
et ce qui a débordé — un créneau d'hier jamais approuvé est précisément ce qu'on vient
replacer aujourd'hui. Le bouton « Aujourd'hui » ramène `anchor`, donc la deuxième colonne.
Aucun risque de replanifier dans le passé : `ManagePlanning.replan()` ramène déjà `from` à
`notBefore.date`, et le bouton « Repositionner » envoie `today`, pas `from`.

**La teinte du jour courant est posée PAR-DESSUS les plages travaillables**, jamais sous
elles. Celles-ci sont opaques (`bg-background`) : sous elles, la couleur ne survivait que
dans les heures creuses, et la colonne d'aujourd'hui se repérait exactement là où on ne
travaille pas. En surimpression (`inset-0`, `bg-[var(--today)]/10`, `pointer-events-none`),
elle court sur toute la hauteur — c'est ce qui permet de retrouver aujourd'hui d'un coup
d'œil sur sept colonnes. Même opacité que l'en-tête et la swimlane, pour que la colonne se
lise d'un seul bloc.

La swimlane des vidéos est empilée en **bandes** et non en une ligne par vidéo
(`lanes`, placement glouton : première bande dont la fenêtre précédente s'est terminée
avant celle-ci). À six vidéos en cours, une bande chacune repousserait la grille horaire
sous le pli alors que la plupart des fenêtres ne se chevauchent pas. Le glouton n'est
correct que parce que **l'API trie par date de début**.

**Sur mobile, la grille prend tout ce qui reste de l'écran, et démarre au ras de la barre
d'application.** La page annule le `padding-top` de `main` (`-mt-4 sm:-mt-6 lg:mt-0`) :
c'est le seul écran qui le veut, et un interstice au-dessus d'une grille qui occupe déjà
toute la hauteur revenait à en amputer une demi-heure pour ne rien montrer. Sa racine est
en `flex flex-col gap-4` et non en `space-y-4` : le sélecteur de `space-y`
(`:not([hidden]) ~ :not([hidden])`) regarde l'**attribut** `hidden` et pas la classe, si
bien qu'il posait une marge au-dessus de la grille pour un en-tête qui n'existe plus à
l'écran. Un `gap` de flex ignore ce qui ne génère aucune boîte.

Elle **sort du conteneur**
(marges négatives compensant exactement le `px` de `CONTAINER`, bords sans arrondi ni trait
vertical) : c'est un tableau à sept colonnes, et lui laisser les marges de la page revenait
à en amputer un jour. Sa hauteur se **calcule** plutôt qu'elle ne se devine —
`100dvh` (et non `100vh`, qui ignore la barre d'adresse rétractable de Safari) moins
`--app-header` et `--bottom-nav`, les deux variables déjà posées sur la racine, moins la
marge verticale de `main`. Un écran de téléphone n'a la place que d'une chose à la fois :
une grille horaire qui n'occupe que le tiers du haut ne montre pas une journée.

Ses commandes remontent donc dans la barre d'application (`AppBarActions`) : le
**repositionnement** d'abord — c'est le geste qu'on déclenche —, puis la **fenêtre
affichée** dans un menu, parce qu'on la règle une fois et qu'elle occupait deux lignes en
haut de l'écran. Les contrôles sont **le même bloc JSX** monté aux deux endroits : un
second jeu tactile aurait fini par se contredire avec le premier.

**Toutes les rangées de la grille ont la même structure : gouttière figée, puis un unique
conteneur `flex-1` portant les jours.** Ce n'est pas une coquetterie. Les cellules
d'en-tête étaient posées en **frères** de la gouttière et se partageaient donc la largeur à
un niveau de flex, quand les colonnes se la partagent à deux — et leur `min-width: auto`
(le bouton de réorganisation, non rétrécissable) les empêchait de descendre aussi bas.
L'en-tête finissait plus large que sa colonne et tout le tableau se décalait. Un emboîtement
identique donne un partage identique ; `min-w-0` sur chaque cellule ferme la question.

**La grille défile dans sa carte, et son en-tête est collant.** `PlanningGrid` porte un
`max-h` et son propre `overflow-auto` : un `sticky` n'accroche qu'à un conteneur qui
défile réellement, et tant que la grille débordait dans le flux de la page, la ligne des
dates partait vers le haut dès qu'on descendait chercher une fin d'après-midi. Le bloc
collant réunit **en-têtes de jours, swimlane et journées entières** — les empiler
séparément demanderait un `top` par bande, recalculé chaque fois qu'une swimlane apparaît.
La gouttière des heures est `sticky left-0` pour la même raison, sur sept colonnes qui
défilent horizontalement.

**Le board garde les données précédentes pendant qu'il charge les suivantes**
(`placeholderData: (previous) => previous`, comme `useAnalytics`). Sans ça, chaque clic de
flèche changeait la clé de cache, la requête repartait de zéro et l'écran se **démontait** :
grille remplacée par « Chargement… », puis tout remonté — un clignotement à chaque pas.

**Une tâche de la pile se glisse sur la grille** pour lui donner une heure à la main. Le
partage des rôles est net et vaut pour tout geste inter-composants : **la pile dit ce
qu'on tient, la grille dit où on le lâche** — elle seule connaît sa géométrie. L'état
`pending` vit donc dans `PlanningPage`, qui monte les deux. Les écouteurs sont posés sur
`window` et non sur la grille : le geste a commencé ailleurs, il n'y a aucun pointeur à
capturer, et n'écouter qu'au-dessus de la grille ferait perdre le fil dès qu'on la survole
de biais. Lâcher hors du cadre ne pose rien — plus clair que de rabattre le bloc sur le
bord le plus proche.

Le fantôme lu au relâchement vient d'une **ref** et non de l'état : la closure de
l'écouteur figerait la valeur au moment de l'attache. Et l'état du fantôme n'est jamais
remis à `null` depuis l'effet — la règle `react-hooks/set-state-in-effect` le refuse ; il
est lu à travers `pendingItem` (`activeGhost`), ce qui revient au même.

**Un créneau se redimensionne par son bord bas**, et seule la **fin** bouge : on rallonge
une séance, on ne la déplace pas — c'est le glissement du bloc qui fait ça. Le
`stopPropagation` sur la poignée est indispensable, sans lui le même geste démarrerait
aussi le déplacement. La poignée est **absente sur un créneau approuvé** : sa durée est
celle de la session de travail enregistrée, et la tirer les ferait diverger sans que le
compteur de la vidéo bouge — le temps réellement passé se corrige sur la fiche.

`PlanningGrid` est **écrite à la main**, sans bibliothèque de calendrier ni de
glisser-déposer : le besoin tient en une conversion « pixels ↔ minutes » et trois
écouteurs de pointeur, là où une dépendance imposerait son modèle d'événement, son thème et
sa gestion du fuseau — même parti pris que le Gantt, les confettis et le service worker. Le
pointeur est **capturé** sur le bloc, sans quoi sortir de sa colonne pendant le geste
l'interromprait — or c'est exactement ce qu'on fait pour changer de jour. Le déplacement
est arrondi au quart d'heure : on ne cale pas un créneau à la minute près.

**La grille montre la journée entière, de minuit à minuit** (`DAY_BOUNDS`, qui a remplacé
`dayBounds`). Elle s'ouvrait sur la première plage travaillable : tout ce qui tombait hors
des horaires — une tâche Todo à 7 h, un rendez-vous à 21 h — n'avait nulle part où être
posé. C'est le **défilement à l'ouverture** qui remplace le cadrage : la grille se cale sur
l'heure qu'il est, au premier tiers de la zone visible. Les heures hors plage restent
teintées.

**Le zoom est une hauteur d'heure**, par crans (`ZOOM_LEVELS`, 24 → 140 px, défaut
`DEFAULT_ZOOM` = 56 px), réglé par les boutons − / % / + de la barre (montés au large et
dans le menu mobile) et mémorisé en préférence (`planningZoom`). En changeant de cran, **le
moment au centre de l'écran reste au centre** — sinon tout s'étirerait depuis minuit et la
vue repartirait vers le matin. Les deux défilements vivent dans un seul `useLayoutEffect`
qui garde le cran précédent en ref.

**Au large, la grille descend jusqu'au bas de l'écran.** Sa hauteur est **mesurée**
(`window.innerHeight` moins son `top` moins `BOTTOM_GAP`) et posée sur le style de
l'élément, sans état React — un `ResizeObserver` sur `document.body` suit l'apparition d'un
bandeau. Une constante (`calc(100vh-13rem)`) laissait un vide sous la grille. Sur mobile, la
hauteur reste le `calc(100dvh - …)` déjà exact.

**Les blocs qui se chevauchent se rangent côte à côte** (`layoutLanes`, domaine front) :
grappes de blocs qui se recouvrent de proche en proche, première colonne libre, largeur
partagée par la grappe. Créneaux et tâches Todo placées y passent **ensemble**, avec leur
fin **visuelle** (un bloc de 5 min occupe 20 px à l'écran). Les événements d'agenda restent
en fond, pleine largeur.

**Le clic droit sur un créneau ouvre « Continuer le travail »** (menu maison en portail,
fermé au clic ailleurs, à `Échap`, au défilement). Il crée un créneau d'**une heure,
maintenant** (quart d'heure entamé, borné à minuit), sur la même vidéo, étape et libellé —
approuvé ou non, puisque c'est en fin de séance qu'on l'enchaîne. Il naît non approuvé mais
**`manual`** : `planner`, le prochain « Repositionner » l'éloignerait de l'instant demandé.
Il garde la ligne de pile d'origine **si elle est encore ouverte**. Le glissement ignore
désormais tout bouton autre que le principal (`event.button !== 0`), sans quoi le clic droit
démarrait aussi un déplacement.

**La rangée des tâches Todo se replie** (icône ▾ de la gouttière, préférence
`planningTodosCollapsed`) sur un compteur par jour (« 3 à faire · 1 en retard »).

`AddToPlanDialog` se lit en deux temps : la vidéo (prise dans la file d'attente), puis les
étapes. **Cocher une étape la retient en bloc**, sans descendre dans ses tâches ; elles
sont **repliées par défaut** derrière « Détailler (N) », qui permet de n'en retenir que
certaines (« je fais l'écriture, mais pas le repérage »). Décocher une tâche d'une étape
prise en bloc bascule l'étape au détail, ses autres tâches restant retenues.
Ce qui est **déjà coché sur la vidéo** est grisé et non sélectionnable. Le total attendu
s'affiche en continu, pour qu'on sache qu'on vient de demander onze heures **avant** de
cliquer.

`ROUTES_WITHOUT_FILTERS` inclut `/planning` : la période s'y choisit dans l'écran lui-même,
et une seconde barre de dates au-dessus dirait autre chose que la grille.

`CommentsPage` porte **trois vues et non deux** : le mur, les propositions, et le tableau
de tri. Les deux premières sont le **produit** de la troisième — sans tri, elles restent
vides, et leur écran vide le dit. Les séparer est ce qui permet au mur de n'être qu'un mur :
on l'ouvre pour se faire du bien, pas pour travailler.

**Ce ne sont plus des onglets, mais deux icônes à pastille** (`CommentsActions`), posées à
droite du titre au large et dans la barre d'application sur mobile. « Wall of Love »,
« Propositions de la communauté » et « Commentaires » avec leurs compteurs faisaient une
rangée plus large qu'un téléphone : on la faisait défiler pour découvrir qu'il n'y avait
rien de plus à droite. Une bulle (ce qu'il reste à trier) et une ampoule (ce qui a été
proposé) disent la même chose en trois centimètres, et le nombre tient dans la pastille —
qui ne s'affiche pas à zéro, une pastille vide se lisant comme une alerte alors qu'elle ne
dit que « rien à faire ». **Le mur est la vue par défaut et n'a pas de bouton** : c'est
l'écran sur lequel on arrive, et re-cliquer le bouton actif y ramène — lui en donner un
troisième aurait remis une rangée là où on venait d'en retirer une. L'adresse garde la vue
(`?onglet=`), comme avant.

**Chaque proposition peut être écartée sur place** (`CommunityIdeas`). Une liste de
propositions se dépouille : on la relit en cherchant quoi tourner, et ce qui a été fait —
ou ce qu'on ne fera pas — doit pouvoir en sortir au moment où on le décide. Sans ce geste
il fallait retourner dans le tableau de tri retrouver la ligne parmi des centaines
d'autres, et la liste grossissait jusqu'à ne plus être lue. Un seul bouton, et pas les
trois du `CommentStatusPicker` : « ça fait plaisir » n'a pas de sens ici, et remettre à
trier se fait dans le tableau.

**Le mur affiche au hasard, les propositions dans l'ordre.** Ce ne sont pas les mêmes
objets : un mur se contemple, une liste de propositions se dépouille. Trié par date, le mur
raconterait une chronologie et les mêmes trois messages tiendraient le haut de la page
pendant des mois — au bout de la deuxième visite on ne le lirait plus. Le tirage
(`shuffle`, mulberry32) est **déterministe à graine fixe** et la graine vit dans un état :
sans ça, chaque rendu de React redistribuerait les cartes sous les yeux du lecteur. Le
bouton « Mélanger » est le seul à la changer, et il ne coûte aucun aller-retour — la liste
est déjà chargée. Le tirage vit côté écran plutôt que dans un `ORDER BY RANDOM()` pour
cette raison exacte.

Le mur est en **colonnes CSS** (`columns-*` + `break-inside-avoid`) et non en grille : un
commentaire va de trois mots à dix lignes, et une grille alignerait des cartes de hauteurs
très inégales en laissant des trous béants.

**Sur mobile, la file de tri passe en cartes à faire glisser** (`CommentSwipeDeck`) :
une carte à la fois, **droite = idée, gauche = ignoré, haut = encourageant**. Le tableau
demande de viser trois boutons de sept millimètres dans une ligne parmi trente — faisable
devant un écran large, pas au pouce. L'horizontale porte les deux décisions les plus
fréquentes, une par pouce ; le haut est réservé à celle qui demande de viser, parce qu'un
mur des commentaires qui se remplirait par accident ne vaudrait plus rien.

Les **trois boutons doublent les trois gestes et jouent la même animation** : un geste ne
s'apprend qu'en le voyant, et personne ne lit la légende d'une interface. En cliquant
« Idée » on voit la carte partir à droite, et la fois suivante on la pousse soi-même.

Cinq points de mécanique, chacun pour une raison précise :

- **Le basculement est en CSS** (`lg:hidden` / `hidden lg:block`) et non sur un point de
  rupture lu en JavaScript : les deux vues partagent alors la même requête, déjà en cache,
  et rien ne se remonte au redimensionnement. Le deck ne remplace le tableau **que** pour
  `new` — les autres statuts se consultent pour retrouver quelque chose, pas pour décider.
- **La sortie est validée par `transitionend`, avec un minuteur en filet.** Une transition
  de durée nulle n'émet aucun événement (système sans animations, onglet en arrière-plan) :
  sans le filet, la carte resterait bloquée hors du cadre et la file figée pour de bon.
  Les deux chemins passent par `finish()`, rendue **idempotente** par un `Set` de ref —
  un double appel classerait deux fois.
- **La carte suivante est remplacée, pas ramenée** (`key` sur l'identifiant) : sans ça,
  elle reviendrait en glissant depuis l'endroit d'où la précédente est sortie.
- **La file avance sans attendre le réseau** : `decided` retient localement ce qu'on vient
  de classer, et la requête se recharge en arrière-plan. Elle est une **liste** et non un
  ensemble, parce que c'est elle qui permet le retour arrière.
- **Un bouton « Annuler » est indispensable ici**, contrairement au tableau : un geste
  rate bien plus souvent qu'un clic, et sans lui une carte partie de travers serait
  classée sans recours depuis cet écran. Il remet le commentaire à `new` ; il réapparaît
  au prochain chargement, à sa place chronologique et pas forcément en tête.

Le texte est **tronqué et ne défile pas** : la carte porte `touch-none` pour que le geste
parte de n'importe où, ce qui interdit de toute façon le défilement au doigt. Une douzaine
de lignes suffisent à trancher « encourageant, idée ou bruit », et le texte entier reste à
un clic sur YouTube.

`CommentStatusPicker` pose les trois décisions en **un clic chacune**, et pas dans un
`Select` : on trie en rafale, et un menu déroulant demanderait deux clics et un déplacement
du curseur par ligne. **Re-cliquer la décision active la défait** et remet le commentaire
dans la file — c'est ce qui rattrape un clic de travers sans un quatrième bouton « À trier »
sur chaque ligne. Le tableau s'ouvre sur `new` : c'est une boîte de réception, elle se vide.

`ROUTES_WITHOUT_FILTERS` inclut `/commentaires` : ni la période, ni le mode CA/bénéfice, ni
l'interrupteur « produits reçus » n'y pilotent quoi que ce soit, et une barre décorative
au-dessus se lirait comme un filtre qui ne marche pas. Le filtrage propre à l'écran
(statut, chaîne, recherche) vit dans le tableau, là où il sert.

> Depuis Vibe Design, la barre latérale et la barre du bas sont celles d'`AppShell` (voir
> « Interface ») : `MobileMenu`, `ThemeToggle` et le menu replié n'existent plus. Le texte
> ci-dessous garde l'historique des choix de navigation.

`AppLayout` porte la navigation dans une **barre latérale à gauche**, pas dans une rangée
d'onglets horizontale. Trois raisons : la liste des écrans peut grandir sans se disputer
la largeur avec la barre de filtres ; l'écran actif se repère à sa position plutôt qu'à
sa couleur ; et sur mobile la même barre devient un **tiroir** (bouton hamburger dans
l'en-tête ; c'est désormais une page de tuiles, voir `MobileMenu`), au lieu d'une rangée qui défile
horizontalement.

**Les écrans sont groupés par famille** (`NAV_SECTIONS`, `presentation/navigation.ts`) :
le dashboard **et Succès, hors famille**, en tête, puis **Production** (Planning, Vidéos, Shorts &
Réels, Shorts — ex-Publications), **Admin** (Mails, Marques, Légal — ex-« Entreprise », renommée et remontée
juste après Production le 2026-10-30 : les mails des marques font avancer les vidéos ; le
groupe des paramètres suit le même ordre, et `EXTERNAL_APP_SECTIONS` garde l'id
`entreprise` avec le libellé « Admin »), **Audience** (YouTube, Instagram, Commentaires —
plus TikTok et Discord, conditionnels, voir plus bas) et **Revenus** (Produits, Sponsors,
Affiliations, Chiffre d'affaires). À neuf entrées, une liste à plat obligeait à lire
tous les libellés pour en trouver un — rien ne disait que « Contenu » et « Instagram »
répondent à la même question. Le dashboard n'a pas d'intitulé : c'est la vue d'ensemble,
elle n'appartient à aucun des métiers et lui en donner un ferait une rubrique d'une ligne.

La file de production est **coupée en deux entrées**, « Vidéos » (`/production`) et
« Shorts & Réels » (`/shorts`) : les formats courts se préparent pareil mais pas au même
rythme, et mêlés aux gros projets ils disparaissaient de la file. Le planning, lui, reste
unique. **« Entreprise » ne porte qu'une entrée**, et c'est assumé — cocher sa
déclaration d'Urssaf ne répond pas à la même question que « combien ai-je gagné », et
ranger le Légal sous « Revenus » ferait chercher l'administratif au milieu des sponsos. **Repliée, la
barre remplace chaque intitulé par un filet** : 3,75 rem n'ont pas la largeur d'un mot, et
un trait suffit à dire « on change de sujet ».

**L'ordre est fixe et ne se règle plus.** Il l'était — deux flèches dans Paramètres →
Application, `preferences.navOrder`, `orderedNav()` — et ça ne tient plus une fois les
entrées groupées : un ordre libre à plat n'a pas d'équivalent en familles, et déplacer un
écran hors de la sienne le rendrait introuvable. C'est d'ailleurs la position d'un écran
qui permet de le retrouver sans lire ; un menu qui ne bouge pas s'apprend une fois. Le
réglage, la préférence et `orderedNav` ont été supprimés ; une valeur `navOrder` restée
dans `localStorage` est simplement ignorée.

**Le logo en haut de la barre latérale mène au dashboard** (`NavLink to="/"`), comme sur
n'importe quel site — et celui du menu mobile aussi.

**Les familles du menu se replient** (clic sur l'intitulé, chevron au survol). L'état est
une préférence **de l'appareil** (`preferences.collapsedNavSections`, on retient les
**repliées** : une famille ajoutée plus tard arrive dépliée), pour **la barre latérale
seulement** — le menu mobile en tuiles montre toujours tout. Repliée, une famille garde
visible **l'écran ouvert** s'il en fait partie, et sa pastille fait la **somme** de celles qu'elle cache. La barre repliée sur ses
icônes n'a pas de familles repliables (un filet suffit).

**La somme des pastilles** (`sumBadges`, `navBadges.ts`) : poids d'une pastille =
son nombre, **1** pour une pastille-texte (« -3 » jours de publications ne soustrait
rien, c'est un point à traiter) ou un simple point, 0 si rien ne s'affiche
(`badgeWeight`). Couleur = la pire. Posée **sur une famille repliée seulement** — le
bouton du menu mobile a porté la somme de tout, retirée : elle ne disait pas où regarder.

**Sur mobile, le menu est une page entière de tuiles** (`MobileMenu`), plus la barre
latérale en tiroir : une liste de quinze lignes de 36 px se vise mal au pouce, des tuiles
de trois par rangée tiennent sur un écran. Il glisse depuis la gauche et les tuiles
apparaissent en cascade (`transitionDelay` par rang, `motion-reduce` coupe tout). **Toujours
monté** pour que la fermeture s'anime aussi : fermé, il est `inert`, `aria-hidden` et
`invisible` (la visibilité fait partie de la transition, elle ne bascule qu'à la fin).
`Échap` referme, le défilement de la page est bloqué pendant qu'il la couvre. En pied, la
tuile Paramètres et **le thème en tuile large à trois choix** (Auto, Clair, Sombre), dans la
grammaire des tuiles plutôt que le `ThemeToggle` de la barre latérale, qui y détonnait.

**Sur mobile, l'en-tête devient une barre d'application** : bouton du menu, **titre de
l'écran** (`pageTitle`, dérivé de l'adresse — faire remonter un titre depuis chaque page
demanderait un contexte et une ligne dans dix écrans pour une chaîne que l'URL porte
déjà), puis les **actions de l'écran** à droite, la collecte comprise sur les écrans qui
portent des filtres.

**Sous `lg`, le bloc titre disparaît en entier — titre ET sous-titre.** Le titre redisait
ce que la barre d'application affiche déjà. Le sous-titre, lui, _explique l'écran_ (« Une
ligne par mois depuis la création de la société », « Archivés au fil de l'eau… ») : c'est
utile quand on découvre l'outil au large, et c'est deux lignes de perdues sur un écran de
téléphone où l'on vient faire quelque chose de précis. Le bloc entier porte donc
`hidden lg:block`, plutôt que chaque élément séparément — masquer les enfants d'un
conteneur laisse le conteneur, son `gap` et la marge de `space-y-4`.

**Les actions d'un écran remontent dans cette barre par un portail** (`AppBarActions`,
`presentation/hooks/useAppBar.tsx`). `AppLayout` monte l'`Outlet` : il ne connaît pas
l'écran affiché, et lui faire remonter ses boutons demanderait un contexte à écrire dans
les dix pages. Un portail laisse chaque page déclarer ses actions **là où vivent leur état
et leurs mutations**, et les fait apparaître au bon endroit. Le conteneur d'arrivée est une
**ref de callback** et non un `useRef` : un portail vise un nœud rendu, et un `useRef` ne
provoque aucun rendu en se remplissant. Il vit dans un bloc `lg:hidden`, si bien que sur
grand écran ce qui y est porté n'est simplement pas affiché et que chaque page garde son
en-tête. S'en servent : les commentaires (les deux accès et la collecte), le planning
(repositionner et l'affichage), le légal (la roue crantée).

**Sous `lg`, `main` porte `overflow-x-clip`.** Un panneau de survol, une carte trop large
ou une piste de grille non bornée ne doit jamais faire glisser tout l'écran sur le côté —
un symptôme qu'on ne voit que sur un téléphone, et qu'il vaut mieux corriger une fois ici
qu'à chaque composant. `clip` et non `hidden` : `clip` ne crée pas de conteneur de
défilement, donc les en-têtes collants continuent de s'accrocher à la fenêtre. Il redevient
`visible` à partir de `lg`, où les panneaux des `StatCard` débordent volontairement du
conteneur — les rogner les couperait en deux sur la première et la dernière colonne.

**Sur mobile, les filtres sont une icône de la barre d'application** (`FiltersSheet`,
monté par `AppLayout` à côté de la collecte, sur les écrans à filtres) : dépliés, les cinq
réglages occupaient quatre lignes ; repliés en un bouton pleine largeur sous la barre
d'application, ils prenaient encore un bloc en haut de chaque écran — retiré le
2026-09-25, `FiltersBar` n'est plus monté sous `lg`. Le défaut convient presque toujours ;
la période et les chaînes retenues se lisent dans l'infobulle de l'icône et en tête de la
modale, qui monte **les mêmes composants** que
le grand écran (`PeriodPicker`, `ChannelPicker`) : un second jeu de contrôles tactiles
aurait fini par se contredire avec le premier. La collecte est sortie de `FiltersBar` dans
`CollectAction`, monté **deux fois** — en bouton dans la barre, en icône dans la barre
d'application — et masqué en CSS ; chacun porte sa mutation, un seul est cliquable.

**L'action principale d'un écran devient un bouton flottant sur mobile** (`Fab`) :
« Ajouter une vidéo » sur le planning, « Nouvelle vidéo » sur la production. Le bouton
mangeait une ligne entière en haut de l'écran, au plus loin du pouce. Même action, deux
emplacements, jamais les deux à la fois (`hidden lg:inline-flex` d'un côté, `lg:hidden` de
l'autre).

**La barre du bas est un bandeau plein, opaque, collé au bord** (`AppLayout`, `lg:hidden`).
Elle a été une capsule de verre flottante (`backdrop-blur`, reflet, ombre portée) : on
lisait le contenu à travers, et le pouce visait une cible détachée du bord — retirée le
2026-09-24. Désormais **rien ne passe derrière** : fond `bg-card`, trait `border-t`, et
`main` réserve exactement sa hauteur. Ne pas y remettre de transparence.

**`viewport-fit=cover` est dans le `<meta viewport>`, et c'est lui qui rend
`env(safe-area-inset-*)` non nul.** Sans lui la valeur vaut zéro et iOS insère lui-même une
bande sous la page — la barre du bas ne peut alors pas se poser au ras de la barre
gestuelle. Avec lui, c'est à l'application de réserver l'espace : `--bottom-nav` l'ajoute à
la hauteur des onglets, et l'en-tête collant porte un `padding-top:
env(safe-area-inset-top)` pour ne pas passer sous l'encoche.

**`--bottom-nav` est la seule source de la hauteur de la barre du bas** (`3 rem` plus la
zone de sécurité **rognée** : `max(inset − 0,75 rem, 0,25 rem)`, soit 22 px au lieu de 34 sur
un iPhone à barre gestuelle — les onglets peuvent recouvrir le haut de la zone sans gêner
le geste, comme les barres natives), posée en variable CSS sur la racine de `AppLayout`. Trois choses en
dépendent et doivent bouger ensemble : la barre, la réserve de padding sous le contenu
(`pb-[calc(var(--bottom-nav)+1rem)]`), et le bouton flottant qui se pose au-dessus. La
zone de sécurité s'**ajoute** à la hauteur au lieu de s'y fondre : la fondre rapetisserait
les onglets sur un iPhone à barre gestuelle.

**De une à cinq entrées, réglables** (`preferences.mobileNav`, liste ordonnée ; Paramètres →
Général → `MobileNavSettings` : choisir, déplacer, retirer, ajouter ;
`MOBILE_NAV_MIN` / `MOBILE_NAV_MAX`) : **YouTube, dashboard, planning** par défaut
(`DEFAULT_MOBILE_NAV`). La grille prend autant de colonnes que d'entrées. Tout écran du menu augmenté est proposé
(`useNavSections`, le même point de composition que la barre latérale : applications
externes, TikTok, Discord compris). `resolveMobileNav` **saute** une adresse qui n'existe
plus (une app retirée) plutôt que de la remplacer, écarte les doublons, plafonne à cinq, et
retombe sur le défaut si plus rien ne reste — la barre n'est jamais vide. Préférence **locale à l'appareil**, comme le reste de
`usePreferences`. L'onglet actif porte un trait en haut. Elle ne **remplace pas** le
tiroir, qui continue de porter **tout**.

Elle est en **`z-30`, sous le voile du tiroir** (`z-40`) — à z-index égal c'est l'ordre du
DOM qui tranche, et elle serait passée par-dessus le voile.

**Repliée, la barre ne montre que les icônes** (`SIDEBAR_CLOSED` 3,75 rem contre
`SIDEBAR_OPEN` 15 rem), le libellé revenant en infobulle. L'état est une préférence
persistée (`usePreferences`), pas un état d'écran : on choisit une fois. Le contenu suit
par un `lg:pl-[var(--sidebar-width)]`.

**Paramètres et thème sont en bas**, séparés par un filet : on n'y va pas dans le fil du
travail, et les mettre en tête ferait descendre les écrans qu'on ouvre chaque jour. Le
repli ne s'affiche qu'en colonne fixe (`lg`) — dans un tiroir il n'aurait pas de sens.

Le tiroir mobile se referme à la navigation, **dérivé pendant le rendu** (comparaison du
`pathname` précédent) et non dans un `useEffect` : c'est le pattern des formulaires du
projet, et la règle ESLint `react-hooks/set-state-in-effect` refuse l'autre.

La largeur du contenu reste fixée par `CONTAINER` (`max-w-[1800px]`).

Le **bandeau du chronomètre** (`RunningTimerBar`) vit **dans l'en-tête collant**, sous la
barre de filtres : on démarre une session sur la production puis on part consulter ses
revenus — et c'est là qu'on oublie de l'arrêter. L'y poser plutôt que de lui donner son
propre `sticky` à décalage fixe évite de le désaligner dès que la barre de filtres change
de hauteur. La durée est **recalculée en local à la seconde** depuis l'heure de début ; le
serveur n'est interrogé qu'une fois par minute (`useRunningTimer`), assez pour voir un
arrêt fait depuis un autre onglet sans marteler l'API pour animer un compteur.

La `FiltersBar` vit **dans l'en-tête collant**, sans trait de séparation : elle en fait
partie. Elle n'apparaît pas sur les routes de `ROUTES_WITHOUT_FILTERS` (`/parametres`,
`/commentaires`, `/planning`, `/production`, `/shorts`, `/produits`, `/sponsors`,
`/affiliations`, `/legal`, `/apps`).

**`/produits`, `/sponsors` et `/affiliations` montent le `PeriodPicker` seul, dans leur
en-tête** (ce qui suit parlait d'un seul écran `/partenariats`, désormais coupé en trois ;
la règle vaut pour chacun — `/affiliations` la partage entre ses deux onglets, Domadoo et
Plateformes, puisqu'elle pilote autant l'un que l'autre). L'écran n'a pas la
barre entière — chaînes, pas d'agrégation et interrupteur CA/bénéfice n'y pilotent rien et
resteraient décoratifs. La période, elle, y pilote beaucoup : les deux tables, les cinq
cartes et les gains par plateforme. Sans sélecteur, l'écran affichait une période qu'on ne
pouvait ni lire ni changer. Elle reste celle de tout l'outil : la régler là la règle
partout.

**Deux natures cohabitent sur cet écran, et chaque libellé dit laquelle.** La règle tient
en une phrase, portée par `inPartnerPeriod` : _ce qui est clos appartient à la période de
sa date de clôture ; ce qui est encore en cours n'appartient à aucune et reste visible
partout._

| Nature   | Lignes                                    | Date de rattachement   | Période |
| -------- | ----------------------------------------- | ---------------------- | ------- |
| **Flux** | produits `received`, sponsos `paid`       | `receivedAt`, `paidAt` | bornée  |
| **État** | produits attendus, sponsos non encaissées | aucune                 | ignorée |

C'est ce qui permet de borner l'écran sans faire disparaître le pipeline : un colis
attendu depuis mars est toujours attendu en juin, et le masquer parce qu'on regarde août
ferait perdre de vue précisément ce sur quoi il reste à agir. Une ligne close **sans
date** reste visible partout — elle ne peut être rangée dans aucune période, et la faire
disparaître de toutes serait la perdre de vue ; c'est un trou de saisie, pas une ligne à
masquer. Même convention de dates que `brandStats` côté API.

**La case « Reste à faire uniquement »** ne garde que ce sur quoi il reste à agir, dans
les **deux** tables d'un coup — la question se pose sur le pipeline entier, et deux cases
par onglet se contrediraient. La règle vit dans le domaine
(`productIsOutstanding` / `sponsorshipIsOutstanding`, `domain/partner/services/pipeline.ts`) :

- un **produit** reste à faire quand il est **reçu** et que sa vidéo n'est pas publiée —
  c'est la pile à tourner, exactement la carte « À tourner ». Un colis **pas encore reçu**
  (discussion, confirmé, expédié) n'en fait pas partie : on ne peut rien tourner sans lui,
  il se suit dans la carte « Attendus ». « Avoir une vidéo terminée » se lit comme partout
  ailleurs : une production `done`, ou une sortie déjà publiée rattachée en direct.
  `returned` et `cancelled` sont clos. **Cochée, la case ignore la période** sur
  `/produits` : un produit reçu en mars et pas tourné est toujours à tourner en août ;
- une **sponso** reste à faire tant qu'elle n'est pas `paid` — c'est exactement
  `PENDING_SPONSORSHIP_STATUSES`.

**Le total au-dessus de chaque table change de nature avec la case**, sans quoi il ne
retomberait plus sur les lignes affichées : « Valeur reçue sur la période » devient
« Valeur restant à intégrer » (somme des lignes visibles), et l'encaissé disparaît de
l'onglet Sponsors — plus une seule ligne affichée n'y contribue, et le laisser inviterait
à soustraire deux chiffres qui ne parlent pas des mêmes sponsos. Les quatre cartes du haut,
elles, ne bougent pas : elles annoncent le pipeline et l'encaissé côte à côte, et les
filtrer masquerait la moitié de la réponse.

C'est un **filtre** et non une préférence (état local, non persisté) : on l'active pour
trancher « qu'est-ce qui me reste à faire », puis on le retire pour retrouver
l'historique — plusieurs fois dans la même séance.

**Le filtrage est côté écran, jamais dans l'API.** `/api/products` et `/api/sponsorships`
alimentent aussi les sélecteurs de rattachement (`AttachExistingSelect`,
`ProductLinkField`, la modale d'une fiche de production) : les borner là-bas masquerait
silencieusement les fiches qu'on y cherche justement. La requête reste entière, partagée
et mise en cache. Les tables et `partnerPipeline` partagent **le même** prédicat
(`productInPeriod` / `sponsorshipInPeriod`), si bien que le total annoncé au-dessus d'une
table retombe toujours sur les lignes affichées en dessous.

Le dashboard, lui, appelle `partnerPipeline` **sans** `range` : il ne lui prend que les
deux états (« Sponsos à encaisser », « Produits attendus ») et tire ses flux d'`analytics`. Elle tient désormais sur **une seule ligne** —
elle en occupait deux — grâce à deux déclencheurs compacts :

- **`PeriodPicker`** : deux boutons au lieu de sept. Une famille **glissante** (30 jours
  par défaut, 7/90/12 mois derrière la flèche) et une famille **calendaire**. Chaque
  bouton affiche la période active de sa famille.

  Le menu calendaire ne liste pas que des préréglages : il descend dans les **périodes
  closes**, en trois mailles séparées par un filet — « Ce mois » puis les 12 mois révolus
  (« Août 2026 »), « Ce trimestre » puis les 4 derniers (« T2 2026 »), « Cette année »
  puis toutes les années jusqu'à `company.foundedOn`, et « Tout » pour finir. L'ordre suit
  la façon dont on cherche : le mois d'abord, puis on élargit.

  Ces entrées posent un `preset: 'custom'` avec des bornes **figées** — « Août 2026 »
  désigne août 2026 pour toujours, là où un préréglage se recalcule chaque jour — et un
  `customLabel` que le bouton affiche à la place du préréglage. Éditer les dates à la main
  efface ce nom : deux bornes libres ne sont plus « Août 2026 ». Sans `foundedOn`, la
  liste des années retombe sur trois ans (`MAX_YEARS` plafonne à 15 : une date de création
  saisie de travers ne doit pas produire un menu de cent lignes).
  Il n'y a **plus de bouton « Personnalisé »** : la période affichée est elle-même le
  bouton — cliquer « 5 août – 3 sept. 2026 » ouvre deux champs de date, préremplis avec
  les bornes courantes. Le préréglage `qtd` (« Ce trimestre ») a été ajouté pour cette
  famille : c'est la maille des échéances fiscales.

- **`ChannelPicker`** : un déclencheur unique qui empile les **miniatures** des chaînes
  retenues (`ChannelAvatar`, jusqu'à 3, puis un compteur) et affiche le nom quand il n'y
  en a qu'une. « Toutes » n'est pas une case mais **l'absence de sélection** — c'est déjà
  ce que l'API attend. Désormais porté par `EntityPicker` (chaînes, comptes Instagram, comptes TikTok selon l'écran, `useFilterPicker`), **masqué seulement à zéro entité** : à une seule, le menu d'un élément reste affiché — c'est ce qui dit quel compte on regarde sur `/instagram` et `/tiktok`. `onSelect` est neutralisé (`preventDefault`) pour que le menu ne se
  referme pas au premier clic : on en coche souvent deux.

`ChannelAvatar` affiche `channel.thumbnailUrl` (collecté par `CollectMetrics`, migration 12) et retombe sur l'**initiale sur la couleur de la chaîne** — ce n'est pas un cas
d'erreur : une chaîne manuelle n'a jamais de miniature. La couleur du texte passe par
`readableTextColor`.

La case **« Marquer les sorties de vidéo »** a quitté la barre pour **Paramètres →
Application** : c'était le seul réglage de la barre à ne jamais bouger, et il occupait
une place que la barre n'avait plus. La distinction est nette et vaut pour la suite : un
**filtre** change _ce qu'on regarde_ et se règle plusieurs fois par session ; une
**préférence** change _comment l'outil se présente_ et se règle une fois
(`usePreferences`, clé `acs.preferences` : `sidebarCollapsed`, `compactQueue` — l'ordre du menu n'en fait plus partie).

Ce qui reste dans la barre, dans l'ordre où on s'en sert : période, chaînes, pas
d'agrégation, puis l'interrupteur CA / Bénéfices, la case « Produits reçus » et le bouton
« Collecter ».

Ces réglages pilotent **tous** les graphiques et toutes les cartes : les laisser dans l'un des graphiques obligeait à remonter pour changer d'avis. Le titre du graphique d'argent suit l'interrupteur, il ne le porte plus. L'onglet Application lit le nombre de sorties via `useAnalytics(useAnalyticsParams())` — même clé de cache que le dashboard, donc requête partagée et non dupliquée.

**Toutes les cartes chiffrées déplient un panneau au survol** (prop `details` de `StatCard`, ouvert aussi au clavier et au toucher via `focus-within`) : **ce qui fait que le chiffre est ce qu'il est**. Un compteur dit combien, jamais lesquels — « 3 paiements en attente » ne dit pas qui relancer. Le contenu passe par `StatDetails` (`components/StatDetails.tsx`), une seule grammaire pour tous : titre, lignes (`DetailRow` : pastille de couleur, sous-ligne, `operator` `+`/`−`/`=` pour une ligne de calcul, `tone` pour un retard), total, note grise. Trois familles :

- **un calcul** : CA et bénéfices déroulent `revenueMath` catégorie par catégorie (`byCategory`, `byExpenseCategory`), abonnés gagnés = nouveaux − désabonnements, vues du catalogue = vues − vues des sorties ;
- **une liste** : les lignes exactes que la carte compte (paiements en attente, sponsos à livrer, produits attendus, vidéos en retard ou bloquées avec leur raison, obligations légales en retard, ventes Domadoo en attente…) ;
- **une répartition** : par chaîne, par compte, par plateforme, par statut, par obligation.

Chaque panneau **retombe sur le chiffre de sa carte** : mêmes bornes, mêmes chaînes, même prédicat (`productInPeriod`, `sponsorshipInPeriod`, `productIsOutstanding`…), même masquage (`revenueMaskKey` par catégorie). Le total d'affiliation est **recompté depuis les revenus** et non lu dans `platform.earnedCents`, qui ignore le filtre de chaînes. Le temps de la semaine relit les sessions (`useTimeEntries`, 7 jours locaux) : l'aperçu n'en donne que le total. Le détail des produits reçus vient de `useRevenues` borné **exactement** comme le dashboard. **Une nouvelle `StatCard` doit porter son `details`.**

La carte « Abonnés gagnés » met le **gain** en grand et le total en sous-titre : sur une période, ce qui se pilote est la progression, pas un cumul qui ne bouge qu'à la marge.

Le dashboard n'a plus de disposition fixe : il se compose (voir le domaine `dashboard`).
Les cartes qu'il portait — CA/bénéfices, vues, abonnés, heures vues, vidéos publiées,
produits reçus, dépenses, engagement, en production, sponsos à encaisser, produits
attendus, à venir, dernières sorties, graphiques d'argent et d'audience — sont des blocs
du catalogue comme les autres (`money.headline`, `youtube.views`…), à poser depuis leur
page ou le catalogue. Les états (en production, à encaisser, attendus) **ne suivent pas la
période**, et leur sous-titre le dit.

## Hooks

| Hook                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Fichier                                                        | Rôle                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useFilters` / `FiltersProvider`                                                                                                                                                                                                                                                                                                                                                                                                                            | `presentation/hooks/useFilters.tsx`                            | Période, chaînes, mode CA/bénéfice, en nature, repères de sortie de vidéo. Persisté en localStorage                                                                                                                                                          |
| `useAnalyticsParams`                                                                                                                                                                                                                                                                                                                                                                                                                                        | idem                                                           | Paramètres prêts pour `useAnalytics`                                                                                                                                                                                                                         |
| `useAnalytics`, `useCollectAll`                                                                                                                                                                                                                                                                                                                                                                                                                             | `application/analytics/usecases/useAnalytics.ts`               | Requête principale du dashboard                                                                                                                                                                                                                              |
| `useChannels`, `useCreateChannel`, `useCollectChannel`, `useSaveManualMetrics`, `useSaveManualSnapshot`, `useResolveChannel`                                                                                                                                                                                                                                                                                                                                | `application/channel/usecases/useChannels.ts`                  | CRUD chaînes + collecte                                                                                                                                                                                                                                      |
| `useCategories`, `useCreateCategory`, …                                                                                                                                                                                                                                                                                                                                                                                                                     | `application/category/usecases/useCategories.ts`               | Catégories (param `{ includeArchived, scope }`)                                                                                                                                                                                                              |
| `useVideos`, `useLatestVideos`                                                                                                                                                                                                                                                                                                                                                                                                                              | `application/video/usecases/useVideos.ts`                      | Sorties de vidéo pour le sélecteur de rattachement (cache 5 min)                                                                                                                                                                                             |
| `useRevenues`, `useCreateRevenue`, …                                                                                                                                                                                                                                                                                                                                                                                                                        | `application/revenue/usecases/useRevenues.ts`                  | Revenus                                                                                                                                                                                                                                                      |
| `useExpenses`, `useCreateExpense`, …                                                                                                                                                                                                                                                                                                                                                                                                                        | `application/expense/usecases/useExpenses.ts`                  | Dépenses                                                                                                                                                                                                                                                     |
| `useTheme`, `useLocalStorage`                                                                                                                                                                                                                                                                                                                                                                                                                               | `presentation/hooks/`                                          | Thème clair/sombre, stockage protégé                                                                                                                                                                                                                         |
| `useBrands`, `useBrandStats`, `useCreateBrand`, …, `useBrandContacts(brandId?)`, `useCreateBrandContact`, `useUpdateBrandContact`, `useDeleteBrandContact`                                                                                                                                                                                                                                                                                                  | `application/brand/usecases/useBrands.ts`                      | Marques, classements du dashboard, carnet de contacts (`['brandContacts']`, invalidé aussi par le rattachement d'un fil)                                                                                                                                     |
| `useProductions`, `useProduction`, `useProductionOverview`, `useCreateProduction`, `useUpdateProduction`, `useDeleteProduction`, `usePublishProduction`, `useToggleStep`                                                                                                                                                                                                                                                                                    | `application/production/usecases/useProductions.ts`            | Vidéos en préparation. `useProductionOverview(format?)` : sans format = tout (dashboard, pastilles) ; clé `['productionOverview', format ?? 'all']`                                                                                                          |
| `useNavBadges`                                                                                                                                                                                                                                                                                                                                                                                                                                              | `presentation/hooks/useNavBadges.ts`                           | Pastilles du menu et leurs raisons (`buildNavBadges`, `presentation/navBadges.ts`)                                                                                                                                                                           |
| `useProductionSteps`, `useCreateStep`, `useUpdateStep`, `useDeleteStep`                                                                                                                                                                                                                                                                                                                                                                                     | idem                                                           | Référentiel des étapes (cache 5 min)                                                                                                                                                                                                                         |
| `useProductionSlots`, `useCreateSlot`, `useUpdateSlot`, `useDeleteSlot`                                                                                                                                                                                                                                                                                                                                                                                     | idem                                                           | Créneaux de travail                                                                                                                                                                                                                                          |
| `useProducts`, `useCreateProduct`, …                                                                                                                                                                                                                                                                                                                                                                                                                        | `application/product/usecases/useProducts.ts`                  | Produits reçus                                                                                                                                                                                                                                               |
| `useSponsorships`, `useCreateSponsorship`, …                                                                                                                                                                                                                                                                                                                                                                                                                | `application/sponsorship/usecases/useSponsorships.ts`          | Sponsos                                                                                                                                                                                                                                                      |
| `useAddRequirement`, `useUpdateRequirement`, `useDeleteRequirement`                                                                                                                                                                                                                                                                                                                                                                                         | idem                                                           | Plans à filmer exigés par la marque                                                                                                                                                                                                                          |
| `useLegalOverview`, `useLegalObligations`, `useUpdateCompany`, `useCreateObligation`, `useUpdateObligation`, `useDeleteObligation`, `useToggleLegalCheck`                                                                                                                                                                                                                                                                                                   | `application/legal/usecases/useLegal.ts`                       | Société + obligations mensuelles                                                                                                                                                                                                                             |
| `useStepTodos`, `useCreateStepTodo`, `useUpdateStepTodo`, `useDeleteStepTodo`                                                                                                                                                                                                                                                                                                                                                                               | `application/production/usecases/useProductions.ts`            | Référentiel des tâches d'étape (cache 5 min)                                                                                                                                                                                                                 |
| `useProductionTodos`, `useToggleTodo`, `useAddProductionTodo`, `useDeleteProductionTodo`                                                                                                                                                                                                                                                                                                                                                                    | idem                                                           | Tâches d'une vidéo, coches comprises                                                                                                                                                                                                                         |
| `useTimeEntries`, `useRunningTimer`, `useStartTimer`, `useStopTimer`, `useCreateTimeEntry`, `useUpdateTimeEntry`, `useDeleteTimeEntry`                                                                                                                                                                                                                                                                                                                      | idem                                                           | Chronomètre et sessions de travail                                                                                                                                                                                                                           |
| `useProductionNotes`, `useCreateProductionNote`, `useUpdateProductionNote`, `useDeleteProductionNote`                                                                                                                                                                                                                                                                                                                                                       | `application/production/usecases/useProductionNotes.ts`        | Notes d'une vidéo. La modification écrit dans le cache (`setQueryData`) au lieu d'invalider : le contenu s'enregistre pendant la frappe                                                                                                                      |
| `useRecurringExpenses`, `useCreateRecurringExpense`, `useUpdateRecurringExpense`, `useDeleteRecurringExpense`                                                                                                                                                                                                                                                                                                                                               | `application/expense/usecases/useExpenses.ts`                  | Règles de dépense récurrente                                                                                                                                                                                                                                 |
| `useUpcomingExpenses`, `useUpcomingRevenues`, `useUpcomingRange`                                                                                                                                                                                                                                                                                                                                                                                            | `application/expense/usecases/useUpcoming.ts`                  | Ce qui est daté en avant (demain → +3 mois)                                                                                                                                                                                                                  |
| `usePreferences`                                                                                                                                                                                                                                                                                                                                                                                                                                            | `presentation/hooks/usePreferences.ts`                         | Menu replié, familles du menu repliées (`collapsedNavSections`), file compacte, zoom du planning (`planningZoom`), todos du planning repliés (`planningTodosCollapsed`). Persisté en localStorage                                                            |
| `usePrivacy` / `PrivacyProvider`                                                                                                                                                                                                                                                                                                                                                                                                                            | `presentation/hooks/usePrivacy.tsx`                            | Ce qui est masqué, et les formateurs qui l'appliquent. Persisté en localStorage (`acs.privacy`)                                                                                                                                                              |
| `AppBarActions` / `AppBarProvider`                                                                                                                                                                                                                                                                                                                                                                                                                          | `presentation/hooks/useAppBar.tsx`                             | Portail vers les actions de la barre d'application mobile                                                                                                                                                                                                    |
| `usePlanningBoard`, `usePlanningItems`, `useReplan`, `useAddPlanTargets`, `useApproveSlot`, `useUnapproveSlot`, `useRemovePlanningItem`, `useClearPlanningItems`, `usePlaceItem`, `useContinueSlot`                                                                                                                                                                                                                                                         | `application/planning/usecases/usePlanning.ts`                 | La grille, la pile et le placement                                                                                                                                                                                                                           |
| `useToggleTodoTask`, `usePlaceTodoTask`, `useUnplaceTodoTask`                                                                                                                                                                                                                                                                                                                                                                                               | `application/planning/usecases/usePlanning.ts`                 | Tâches Todo du planning. N'invalident **que** `planningBoard` : une coche Todo ne touche ni la pile ni la file                                                                                                                                               |
| `usePlanningSettings`, `useUpdatePlanningSettings`, `useWorkHours`, `useReplaceWorkHours`, `useCalendars`                                                                                                                                                                                                                                                                                                                                                   | idem                                                           | Horaires de travail et connexion à l'agenda                                                                                                                                                                                                                  |
| `useInstagramOverview`, `useInstagramAccounts`, `useCollectInstagram`, `useCollectInstagramAccount`, `useCreateInstagramAccount`, `useUpdateInstagramAccount`, `useDeleteInstagramAccount`, `useRefreshInstagramToken`                                                                                                                                                                                                                                      | `application/instagram/usecases/useInstagram.ts`               | Comptes Instagram (API Graph), séries et collecte                                                                                                                                                                                                            |
| `useTikTokOverview`, `useTikTokAccounts`, `useUpdateTikTokAccount`, `useDeleteTikTokAccount`, `useTikTokConnections`, `useStartTikTokOAuth`, `useCompleteTikTokOAuth`, `useDisconnectTikTok` (ces deux-là invalident `['tiktokConnections']` et `['publish', 'targets']`)                                                                                                                                                                                   | `application/tiktok/usecases/useTikTok.ts`                     | Profil public TikTok, séries — pas de création : le compte se crée tout seul au premier relevé (`useCollectIntegration('tiktok')`)                                                                                                                           |
| `useSlotFromTimeEntry`                                                                                                                                                                                                                                                                                                                                                                                                                                      | idem                                                           | Transforme une session de travail en créneau approuvé                                                                                                                                                                                                        |
| `useScriptPresets`, `useShotAngles`, `useProductionShotAngles`, `useCreateScriptPreset`, `useUpdateScriptPreset`, `useDeleteScriptPreset`, `useReorderScriptPresets`, `useCreateShotAngle`, `useUpdateShotAngle`, `useDeleteShotAngle`, `useReorderShotAngles`, `useCreateProductionShotAngle`, `useDeleteProductionShotAngle`                                                                                                                              | `application/script/usecases/useScript.ts`                     | Gabarits et angles de vue (cache 5 min)                                                                                                                                                                                                                      |
| `useComments`, `useCommentCounts`, `useSetCommentStatus`, `useCollectComments`                                                                                                                                                                                                                                                                                                                                                                              | `application/comment/usecases/useComments.ts`                  | Commentaires archivés, leur tri et leur collecte                                                                                                                                                                                                             |
| `planningNow`, `nowMinutes`, `localToday`, `shiftDate`                                                                                                                                                                                                                                                                                                                                                                                                      | idem                                                           | Le temps **local du navigateur**, envoyé à l'API — le serveur est en UTC                                                                                                                                                                                     |
| `useExternalApps`, `useCreateExternalApp`, `useUpdateExternalApp`, `useDeleteExternalApp`, `useTodayTodos`                                                                                                                                                                                                                                                                                                                                                  | `application/externalApp/usecases/useExternalApps.ts`          | Applications externes du menu ; tâches Todo du jour (pastille, **relue chaque minute** : ce qu'on coche dans l'iframe ne passe pas par le studio)                                                                                                            |
| `useSharedPreference(key, fallback, parse)`                                                                                                                                                                                                                                                                                                                                                                                                                 | `application/sharedPreference/usecases/useSharedPreference.ts` | Une préférence **partagée entre appareils** (`/api/preferences`, table `app_preferences`). `parse` valide la valeur, sinon `fallback`. Écriture optimiste. `['sharedPreferences']` ne croise aucune racine                                                   |
| `useGoals`, `useGoalCatalog`, `useGoalPreview`, `useCreateGoal`, `useUpdateGoal`, `useDeleteGoal`                                                                                                                                                                                                                                                                                                                                                           | `application/goal/usecases/useGoals.ts`                        | Objectifs. Clés sous la racine `['goals']` (liste avec jour local, catalogue, aperçu), invalidée entière à chaque écriture ; ne croise aucune autre racine                                                                                                   |
| `useAchievements`, `useVisibleAchievements`                                                                                                                                                                                                                                                                                                                                                                                                                 | `application/achievement/usecases/useAchievements.ts`          | Paliers et records. Relu au focus ; aucune écriture ne l'invalide (`['achievements']`)                                                                                                                                                                       |
| `useMailSettings`, `useUpdateMailSettings`, `useTestMail`, `useMailStats`, `useSyncMail`, `useMailThreads`, `useMailThread`, `useMailDraft`, `useUpdateMailThread`, `useMailAi`, `useSummarizeMailMessage`, `useMailVideoNote`, `useSendMail`, `useMailAddresses`, `useMailFolders` (au clic), `useMoveMailThread`, `useTrashMailThread`, `useMailDateCheck` (invalide `planningBoard` / `todoToday` quand des tâches sont créées)                          | `application/mail/usecases/useMails.ts`                        | Boîte mail. Tout sous `['mails']` ; la note de vidéo invalide en plus `productionNotes`. `useSendMail` n'est appelé que par la modale de confirmation                                                                                                        |
| `useAiScript`, `useAiTitles`, `useAiTags`, `useAiDescription`                                                                                                                                                                                                                                                                                                                                                                                               | `application/production/usecases/useProductionAi.ts`           | L'IA d'une fiche. Mutations (chaque appel coûte) ; n'invalident que `['aiSettings']`                                                                                                                                                                         |
| `useThumbnailSettings`, `useUpdateThumbnailSettings`, `useThumbnailAssets`, `useAddThumbnailAsset`, `useFetchThumbnailImage`, `useDeleteThumbnailAsset`, `useThumbnails(productionId, { saved? })`, `useGenerateThumbnail`, `useDeleteThumbnail`, `useSaveThumbnail`, `useUnsaveThumbnail`                                                                                                                                                                  | `application/thumbnail/usecases/useThumbnails.ts`              | Miniatures. Tout sous `['thumbnails']` ; seul `useSaveThumbnail` invalide aussi `PRODUCTION_ROOTS` (il coche l'étape)                                                                                                                                        |
| `useBranding`, `useUpdateBrandingName`, `useSetBrandingLogo`, `useClearBrandingLogo`                                                                                                                                                                                                                                                                                                                                                                        | `application/branding/usecases/useBranding.ts`                 | Nom et logo. `initialData` = reflet local (premier rendu sans flash), relu aussitôt et au focus. Les écritures posent la réponse en cache. `['branding']` ne croise aucune racine                                                                            |
| `useDashboardWidgets`, `useAddWidget`, `useUpdateWidget`, `useRemoveWidget`, `useReorderWidgets`                                                                                                                                                                                                                                                                                                                                                            | `application/dashboard/usecases/useDashboard.ts`               | Blocs du dashboard. Relu toutes les 15 s et au focus (synchro entre appareils). Écritures **optimistes**, relecture après la dernière en vol. `['dashboardWidgets']` ne croise aucune racine                                                                 |
| `usePostDrafts(archived)` (relu toutes les 3 s pendant une mise en ligne, 20 s à l'approche d'une heure), `usePostDraftsForProduction(id)`, `usePrepareVideoPosts`, `usePostDraftSummary`, `useCreatePostDraft`, `useUpdatePostDraft`, `useDeletePostDraft`, `useUploadDraftVideo` (XHR, progression), `useRemoveDraftVideo`, `useSetDraftCover`, `usePublishDraftNow`, `usePublishTargets` (`['publish', 'targets']`, invalidée par les connexions TikTok) | `application/postDraft/usecases/usePostDrafts.ts`              | Publications à venir. `useUpdatePostDraft` est **optimiste** (cases en rafale). N'invalident que `['postDrafts']`                                                                                                                                            |
| `useIntegrations`, `useUpdateIntegration`, `useCollectIntegration`, `useExportKeys`, `useCreateExportKey`, `useDeleteExportKey`, `useDomadooOverview`, `useAmazonOverview`                                                                                                                                                                                                                                                                                  | `application/integration/usecases/useIntegrations.ts`          | Sources de l'export et clés d'accès. `useUpdateIntegration` sert aussi `ProviderCredentialsCard`, monté hors de Paramètres → API (Instagram, Affiliation, Discord). `useDomadooOverview` / `useAmazonOverview` alimentent `/affiliations` → Domadoo / Amazon |

Toute mutation d'argent invalide `['analytics', 'revenues', 'expenses']` (`MONEY_ROOTS`, `application/queryKeys.ts`). Une mutation de catégorie invalide en plus `['categories']` : elle change les couleurs et les libellés de tous les graphiques.

Une écriture de **favori** n'invalide que `legalBookmarks`, et pas `LEGAL_ROOTS` :
contrairement à une obligation, un lien ne touche ni au tableau mensuel, ni aux alertes,
ni au dashboard — repartir sur tout l'écran ferait clignoter le tableau pour un
changement de libellé.

`LEGAL_ROOTS` (`legalOverview`, `legalObligations`) part en entier à chaque écriture du module légal : changer un jour limite déplace l'échéance sur tous les mois déjà affichés, et cocher une case retire une alerte du dashboard.

`PLANNING_ROOTS` = `PRODUCTION_ROOTS` + `planningSettings` + `workHours`, et
`PRODUCTION_ROOTS` porte désormais `planningBoard` / `planningItems` : le croisement va dans
les **deux** sens. Approuver un créneau enregistre une session et peut cocher une tâche —
l'avancement de la file et le compteur de la fiche bougent ; cocher une tâche depuis une
fiche la retire de la pile — la grille et la pile bougent. `calendars` n'est dans aucune
racine : la liste des calendriers de l'instance ne dépend d'aucune écriture de notre côté,
et la relire à chaque approbation ferait un aller-retour vers la domotique pour rien.

`COLLECT_ROOTS` (`analytics`, `channels`, `videos`) part à chaque collecte, qu'elle
porte sur toutes les chaînes ou sur une seule, **et à chaque écriture de chaîne**.
`videos` en fait partie et c'est le piège : une collecte n'écrit pas que des séries, elle
insère aussi les sorties. Sans cette racine, `/api/analytics` repartait bien — la vidéo
apparaissait sur le dashboard et dans le catalogue — pendant que les **sélecteurs de
rattachement** servaient encore une liste d'avant la collecte. `channels` y est parce que
la collecte rafraîchit miniature, abonnés et identifiant de chaîne ; et une `VideoView`
embarquant le nom et la couleur de sa chaîne, toute écriture de chaîne doit elle aussi
emporter `videos`.

`COMMENT_ROOTS` (`comments`, `commentCounts`) ne croise aucune autre racine : un
commentaire trié ne touche ni l'argent, ni la file de production, ni les alertes. Les
listes et les compteurs, en revanche, partent **toujours ensemble** — trier fait sortir la
ligne d'un onglet et entrer dans un autre, et les trois pastilles bougent d'un coup.

`integrations` et `exportKeys` ne croisent aucune racine, et pas davantage l'une
l'autre : ce que le studio publie à l'extérieur ne change ni un chiffre, ni une alerte,
ni une file. Une écriture de source n'invalide que `integrations`, une écriture de clé que
`exportKeys`.

**Exception locale et volontaire** : cocher/décocher une chaîne, un compte Instagram ou un
compte TikTok dans la ligne dépliée de Paramètres → API (`export_enabled`) passe par
`useUpdateChannel` / `useUpdateInstagramAccount` / `useUpdateTikTokAccount`, qui
n'invalident que `COLLECT_ROOTS` / `INSTAGRAM_ROOTS` / `TIKTOK_ROOTS` — la mutation
`.mutate(vars, { onSuccess })` de l'appelant ajoute **en plus** `['integrations']`,
directement dans `ApiSettingsPage`, plutôt que d'ajouter `integrations` aux racines
partagées : le faire là-bas aurait rafraîchi l'aperçu JSON à chaque modification de couleur
de chaîne, sans rapport avec l'export.

`RECURRING_ROOTS` = `MONEY_ROOTS` + `recurringExpenses` : écrire une règle crée, réécrit
ou supprime des dépenses, les vues d'argent repartent avec elle. Le contraire n'est pas
vrai — supprimer une occurrence à la main ne touche pas la règle.

`PRODUCTION_ROOTS` couvre le module de production, et `PARTNER_ROOTS` y ajoute `MONEY_ROOTS` + `brandStats` : **une écriture de produit ou de sponso crée, modifie ou supprime un revenu**, les vues d'argent doivent donc repartir en même temps. Le découpage n'est pas plus fin volontairement — un seul changement de statut peut faire bouger les alertes, les compteurs de la file et les classements, et le module est assez petit pour que le refetch soit indolore.

## Patterns

- **Client HTTP centralisé** : aucun `fetch` hors de `infrastructure/http/httpClient.ts`.
- **Repositories** : interfaces dans `domain/`, implémentations SQLite dans `infrastructure/`, assemblage dans `container.ts`.
- **Validation** : tous les corps de requête passent par un schéma zod de `presentation/validation.ts`. Les erreurs `ZodError` sont converties en 422 par `errorHandler`.
- **Params de route** : toujours via `param(req, 'id')` (`presentation/helpers.ts`) — Express 5 type `req.params` en `string | string[] | undefined`.
- **Migrations** : tableau ordonné dans `infrastructure/db/migrations.ts`, suivi par `PRAGMA user_version`, appliquées en transaction au démarrage. **Ajouter une migration, ne jamais modifier une existante.** La migration 3 ajoute la table `videos`. La migration 4 ajoute les compteurs par vidéo et les colonnes `video_id` de `revenue_entries` / `expense_entries` — une clé étrangère n'est ajoutable par `ALTER TABLE` que si son défaut vaut `NULL`, ce qui est le cas ici. La migration 2 renomme `revenue_categories` en `categories` (SQLite réécrit les clés étrangères des autres tables toute seule), ajoute `scope`, et transforme `tax_entries` en `expense_entries` en rattachant l'existant à la catégorie `impots`.
- **Couleurs de chaîne** attribuées en rotation à la création (`DEFAULT_COLORS`).
- **Use case propriétaire d'une écriture** : dès qu'une écriture a un effet de bord ailleurs (les revenus générés), elle vit dans un use case (`ManageProducts`, `ManageSponsorships`, `ManageProductions`) et la route ne touche plus le dépôt. Le dépôt garde une méthode technique (`setRevenueEntryId`) réservée à ce use case.
- **Sentinelle des `Select` facultatifs** : `NONE` / `toSelectValue` / `fromSelectValue` (`presentation/components/forms/selectNone.ts`). Radix refuse une `SelectItem` de valeur vide ; la sentinelle est partagée pour que trois formulaires n'en inventent pas trois différentes.
- **Référentiel plutôt que colonnes** : les étapes de production sont des lignes (`production_steps`) et l'état « coché » est la **présence** d'une ligne dans `production_step_checks`. En ajouter une ne demande aucune migration, et la date de complétion vient gratuitement.
- **Migration 5** ajoute `brands`, `production_steps`, `productions`, `production_step_checks`, `production_slots`, `products`, `sponsorships`, et la colonne `revenue_entries.origin`. **Migration 6** ajoute `products.sponsorship_id`, **migration 7** la table `ideas`, **migration 8** `products.video_id` et `sponsorships.video_id`.
- **Migration 9** ajoute `company` (ligne unique), `legal_obligations` et `legal_checks`. **Migration 10** ajoute `sponsorships.script`, **migration 11** la table `sponsorship_requirements`. **Migration 17** ajoute `videos.deleted_at`. **Migration 16** remplace `frequency` par
  `interval_months` sur les récurrences.
  **Migration 15** ajoute `affiliate_platforms`, `affiliate_platform_brands` et
  `revenue_entries.platform_id`. **Migration 14** ajoute `video_stat_snapshots`.
  **Migration 13** ajoute `legal_bookmarks`. **Migration 12** en ajoute trois d'un coup — `production_time_entries` (le temps passé), `step_todos` / `production_todos` / `production_todo_checks` (les tâches d'étape), `recurring_expenses` + `expense_entries.recurring_id` (les dépenses qui reviennent) — et la colonne `channels.thumbnail_url`.
- **Un panneau plutôt qu'une page dès que deux écrans le partagent** : `RevenuesPanel` et `ExpensesPanel` (ex-pages) sont montés dans les onglets de `/chiffre-affaires` ; `MoneyBreakdowns` porte les trois anneaux et les deux classements ; `PartnerCells` les cellules communes aux tables des produits et des sponsors ; `ProductionPage` les deux files (vidéos et shorts), paramétrée par `format`. Le dupliquer ferait diverger deux écrans qui doivent annoncer le même montant.
- **Le calcul du pipeline vit dans le domaine** (`domain/partner/services/pipeline.ts`, `partnerPipeline`) et non dans les écrans : le dashboard, `/produits` et `/sponsors` affichent le même « à encaisser », et deux comptages parallèles finiraient par se contredire.
- **Une alerte se range dans un menu, elle ne s'affiche pas en bloc.** Toute nouvelle alerte API doit être ajoutée à `buildNavBadges` (sinon elle n'apparaît nulle part) et porter ce qui permet de la ranger (`productionFormat` pour la production). L'écran visé monte `PageAlerts` **en tête**, avant ses cartes.
- **Migration 18** ajoute `work_hours`, `planning_settings`, `planning_items`, les colonnes
  `default_minutes` (étapes et tâches) et quatre colonnes sur `production_slots`
  (`origin`, `item_id`, `calendar_uid`, `time_entry_id`). Elle n'ajoute **pas** de `status`
  aux créneaux : `origin` + `done` disent déjà tout, et un troisième champ finirait par les
  contredire.
- **Migration 26** ajoute `ideas.format` (`'video'` par défaut, même `CHECK`) : le carnet
  d'idées suit le menu où on le lit, et toutes les idées déjà notées deviennent des vidéos.
- **Migration 33** ajoute `applies_from` à `production_steps` et `step_todos` (`NULL` pour
  l'existant = toutes les vidéos) : une étape ou une tâche créée ensuite ne s'applique
  qu'aux vidéos créées après elle.
- **Migration 34** ajoute `production_notes` (plusieurs notes par vidéo, cascade) et y
  reprend `productions.notes`, converti en HTML en SQL. La colonne `productions.notes`
  n'est plus lue ni écrite.
- **Migration 35** ajoute `domadoo_snapshots` (PK `date`) : un relevé cumulatif par jour,
  écrit à chaque collecte réussie, pour que `/affiliations` → Domadoo puisse naviguer
  dans le passé — `integration_snapshots` n'en gardait que le dernier.
- **Migration 36** ajoute `channels.export_enabled` et `ig_accounts.export_enabled`
  (`DEFAULT 1`) : ce qui compte dans `/api/export`, indépendamment de l'archivage. Un
  simple `ALTER ADD COLUMN` avec défaut constant, comme la migration 25.
- **Migration 78** ajoute `ig_auto_dm_log.reply_status` / `reply_error` (réponses publiques automatiques).
- **Migration 74** ajoute `ig_auto_dm_log` (DM automatiques envoyés ou refusés).
- **Migration 73** ajoute `ai_settings.enabled` (désactiver un fournisseur IA sans perdre ses réglages).
- **Migration 72** ajoute `ai_task_routes` (le fournisseur IA choisi par tâche) et `ai_settings.admin_key` (clé admin OpenAI, chiffrée).
- **Migration 71** ajoute `mail_settings.auth_mode` et `gmail_oauth` (connexion Gmail par OAuth).
- **Migration 70** ajoute `ai_settings.active_provider`, `credit_unpriced` et la ligne `openai` (un fournisseur IA de plus).
- **Migration 69** ajoute `production_workspace_images` (tête et produit d'une vidéo, pour les miniatures).
- **Migration 67** ajoute `post_drafts.publish_options` (JSON, `'{}'`) et la table `post_draft_covers`.
- **Migration 66** ajoute à `post_drafts` `upload_id` (→ `publish_uploads`, `ON DELETE SET NULL`), `scheduled_at`, `platforms` (`'youtube,instagram,tiktok'` par défaut) et `publish_started_at`, plus un index partiel sur `scheduled_at`.
- **Migration 65** ajoute `tiktok_connections` (connexions OAuth TikTok, jetons chiffrés).
- **Migration 64** ajoute `publish_attempts.thumbnail_set_at`.
- **Migration 63** ajoute `publish_uploads` et `publish_attempts` (banc d'essai Production → Publish, aujourd'hui les vidéos de Production → Shorts).
- **Migration 62** ajoute `post_drafts.production_id` (`ON DELETE SET NULL`) et coche `metricool` sur les publications archivées.
- **Migration 61** ajoute `brand_contacts` (carnet de contacts des marques), rempli depuis les fils déjà rattachés et `brands.contact_email`.
- **Migration 60** ajoute `thumbnails.saved_at` (miniature enregistrée sur sa vidéo).
- **Migration 59** ajoute `thumbnail_settings` (ligne unique), `thumbnail_assets` et `thumbnails`.
- **Migration 58** ajoute `export_keys.scope` (`export` pour l'existant) et `mail_drafts`.
- **Migration 57** ajoute `productions.discord_announced_at`.
- **Migration 56** ajoute à `ai_settings` le solde relevé, sa date, la consommation et la date d'épuisement.
- **Migration 55** élargit le `CHECK` de `mail_folders` au rôle `folder` (table recréée, aucune clé étrangère ne la vise) et indexe `mail_messages.folder`.
- **Migration 54** ajoute `mail_settings.move_folders`, `mail_threads.note_body` et `mail_attachments` (reprise des métadonnées par `json_each`). **Migration 53** ajoute `ai_settings` (reprise de la clé IA des mails).
- **Migration 52** ajoute `mail_settings.addresses` et `mail_messages.recipients` (repris de To/Cc par `json_each`). **Migration 51** ajoute `mail_settings.allow_self_signed` (Proton Bridge).
- **Migration 50** ajoute `mail_settings` (ligne unique), `mail_folders`, `mail_messages` et `mail_threads` (la boîte mail).
- **Migration 49** ajoute `todo_links` (tâches posées dans l'app Todo par le studio, jamais supprimées).
- **Migration 48** ajoute `goals` (objectifs de Succès). `entity_id` sans clé étrangère : il désigne une chaîne **ou** un compte selon la métrique.
- **Migration 47** ajoute `external_apps.local_url` (adresse sur le réseau local, choisie par le navigateur).
- **Migration 46** ajoute `amazon_snapshots` (PK `date`, cumuls du mois en centimes) et y reprend l'instantané Amazon d'`integration_snapshots` (`json_extract`).
- **Migration 43** ajoute `dashboard_widgets.variant` (style des titres de section) et pose le titre `heading.dashboard` en tête : l'en-tête de l'écran devient modifiable.
- **Migration 42** supprime `videos.is_short` (`DROP COLUMN`, sans reconstruction de table : aucun index ni contrainte dessus) et ajoute `videos.hidden_at`.
- **Migration 41** remettait `videos.is_short` à `NULL` (classement abandonné depuis, voir 42).
- **Migration 40** ajoute `dashboard_widgets` (`block_id` unique, `width` 1–6 en `CHECK`). Aucune ligne à la création : le dashboard part vide.
- **Migration 39** ajoutait `videos.is_short` (classement Short abandonné, supprimé par la 42).
- **Migration 37** ajoute `tiktok_accounts`, `tiktok_account_snapshots` et
  `tiktok_videos` : le profil public TikTok, sur le modèle de l'ancien profil public
  Instagram (comptes + relevés CUMUL + vidéos archivées).
- **Migration 32** ajoute `ig_story_log` (stories déclarées à la main, une ligne par jour,
  sans compte).
- **Migration 31** ajoute `post_drafts.steps` (texte, `''` par défaut) et
  `post_drafts.archived_at` (+ index).
- **Migration 30** ajoute `post_drafts` (brouillons de publication : titre, description
  `NOT NULL DEFAULT ''`, `planned_date` nullable). Aucune clé vers `ig_media`.
- **Migration 29** ajoute `external_apps` (une ligne par app, `CHECK` sur `kind` et
  `section`) et un index unique partiel `WHERE kind = 'todo'` : une seule app Todo.
- **Migration 28** ajoute `planning_settings.todo_base_url`, `todo_api_key` (chiffrée),
  `todo_tags`, et la table `todo_placements` (l'heure donnée à une tâche Todo, sans clé
  étrangère : la tâche vit dans une autre base).
- **Migration 27** ajoute `integration_settings` (pas de ligne = source active),
  `integration_credentials` (une ligne par champ, secrets **chiffrés**),
  `integration_snapshots` (dernier résultat de chaque collecte distante) et `export_keys`
  (empreinte du jeton seulement).
- **Un secret stocké en base est chiffré, et sa clé vient de l'environnement.** Le patron
  est `SecretBox` + `SecretCipher` : seul le use case propriétaire chiffre et déchiffre, le
  dépôt range des chiffrés, la vue n'expose que la provenance. Les jetons plus anciens
  (`channels.refresh_token`, `planning_settings.calendar_token`, `ig_accounts.access_token`)
  sont encore en clair et pourraient y passer.
- **Migration 25** ajoute `productions.format` (`'video'` par défaut, `CHECK` sur
  `video` / `short`) et son index. Un simple `ALTER` : un `CHECK` sur une colonne ajoutée
  est admis tant que le défaut est une constante, donc aucune reconstruction de table — et
  toutes les lignes existantes deviennent des vidéos, ce qu'elles étaient.
- **Migration 24** ajoute `script_presets`, `shot_angles` et `production_shot_angles`.
  Aucune colonne n'est ajoutée à `productions` : ce qu'on pose **dans** un script — un
  bloc de gabarit, un angle sur un passage — vit dans le HTML du script lui-même, pas dans
  une table de liaison. C'est ce qui rend un script lisible tout seul, et ce qui fait
  qu'aucun de ces deux référentiels n'a de contrainte de suppression.
- **Migration 23** ajoute la table `comments`. `status` y vaut `'new'` par défaut et non
  `'ignored'` : « pas encore trié » et « écarté » sont deux réponses différentes, et c'est
  la première qui alimente la file de tri. Deux colonnes pour la vidéo (`video_id`
  nullable, `video_external_id` toujours posé) parce qu'un commentaire tombe souvent sur
  une sortie hors de la fenêtre de collecte.
- **Migration 22** ajoute à `productions` les cinq champs du formulaire de mise en
  ligne : `publish_title`, `publish_description`, `publish_hashtags`, `publish_tags` et
  `paid_promotion`. Les quatre textes sont `NOT NULL DEFAULT ''` comme `script` ; seul
  `paid_promotion` est nullable, parce que `NULL` y veut dire « pas encore tranché ».
- **Migration 21** ajoute le statut `awaiting_payment` aux sponsos, et c'est la **première
  reconstruction de table du projet**. Élargir un `CHECK` impose de recréer la table, donc
  de la `DROP` — et un `DROP` avec `PRAGMA foreign_keys = ON` déclenche les
  `ON DELETE SET NULL` des tables qui la référencent : tous les produits rattachés et tous
  les revenus générés seraient détachés. D'où le drapeau `rebuildsTable` sur une migration.
  `runMigrations` coupe alors les clés étrangères **autour** de la transaction et jamais
  dedans (SQLite y ignore le pragma sans le moindre message), suit la procédure documentée
  — créer, copier, supprimer, renommer, recréer les index, que le `DROP` a emportés — et
  les rétablit dans un `finally`, même en cas d'échec.
- **Migration 20** ajoute `ig_accounts`, `ig_account_snapshots`, `ig_daily_metrics`,
  `ig_stories` et `ig_media` — un domaine séparé, pas une extension de `channels`.
- **Migration 19** ajoute `production_time_entries.todo_id` : le temps se qualifie à la
  sous-étape. Pas de clé étrangère — `todo_id` désigne l'une **ou** l'autre des deux tables
  de tâches, comme les coches et la pile du planning.
- **Le SQL des migrations n'accepte pas de backtick.** Le bloc `up` est un template
  literal : un `` `nom_de_table` `` dans un commentaire SQL le referme et casse tout le
  fichier. Les commentaires des migrations citent donc les identifiants entre guillemets
  doubles, et sans accents — comme le reste du fichier. **Le piège vaut pour tout SQL écrit
  dans un template literal**, y compris les requêtes des dépôts (`VIEW_SQL` de
  `SqliteTimeEntryRepository` est tombé dedans).
- **Logos de marque** : Lucide n'en a aucun. `DiscordIcon` (`components/icons/`) est le logo en **contour** (SVG Repo n° 447163, grille 24 × 24), écrit comme une icône Lucide (mêmes props, trait `currentColor`, `strokeWidth` du parent) et transtypé en `LucideIcon` pour entrer dans le menu et les réglages. Pas de couleur de marque imposée : dans le menu, une seule icône en couleur se lirait comme une alerte.
- **Contraste calculé, pas choisi** : `shared/contrast.ts` (`readableTextColor`) prend une couleur de fond libre et renvoie le blanc ou l'encre du thème, selon le meilleur **ratio WCAG réel** des deux. Les couleurs de chaîne sont libres — un vert clair et un bleu nuit peuvent cohabiter, et écrire en blanc sur les deux rend le premier illisible.

## Points d'attention

- **Aucun mail ne part sans confirmation, et l'IA n'envoie jamais.** Voir le domaine `mail`. Toute nouvelle fonctionnalité mail (relance, modèle, envoi groupé) doit passer par le brouillon + la modale de confirmation, jamais par un appel direct à `ManageMail.send`.
- **Un outil MCP ne reçoit jamais le jeton de confirmation dans `content` ni `structuredContent`** : le modèle les lit. `_meta` seulement. L'y remettre donnerait au modèle — donc à quiconque écrit un mail qu'il lit — le moyen d'envoyer seul. Pour la même raison, ne jamais ajouter d'outil d'envoi visible du modèle, et dire dans la description qu'un mail ou un commentaire est écrit par un tiers.
- **Nginx refuse par défaut tout corps de plus de 1 Mo**, avant même l'API. `client_max_body_size 40m` dans `location ^~ /api/` couvre les images des miniatures et les logos. Toute limite d'`express.json` plus haute doit aussi être reportée dans `apps/web/nginx.conf`. Exception : `location ^~ /api/publish/` (2 Go, `proxy_request_buffering off`, 900 s) pour les vidéos de Production → Shorts (dont celles envoyées par l'outil de montage).
- **Une nouvelle lecture MCP passe par une vue sans secret** (`toChannelView`, `InstagramAccountView`…), jamais par une entité brute.
- **Le corps HTML d'un mail ne s'injecte jamais dans la page** : iframe `sandbox` sans `allow-scripts`, images distantes bloquées par CSP. Ne pas ajouter `allow-scripts` (avec `allow-same-origin`, le mail pourrait sortir du bac à sable).
- **Proton Mail Bridge se met à jour tout seul, dans son volume, et la 3.2x exige `libfido2`** : l'image communautaire `shenxn/protonmail-bridge` ne l'a pas, le conteneur démarre, se met à jour puis ne relance plus (`libfido2.so.1: cannot open shared object file`). D'où `docker/proton-bridge/Dockerfile` (l'image communautaire + `libfido2-1`), publiée par la CI comme 3ᵉ image (`-proton-bridge`). Ne pas bloquer la mise à jour : Proton refuse les vieilles versions ; fournir les dépendances.
- **Gmail exige un mot de passe d'application** pour IMAP/SMTP (validation en deux étapes activée) ; le mot de passe habituel est refusé. Port SMTP 465 = SSL activé, 587 = SSL désactivé (STARTTLS).
- **`useLocalStorage` est partagé par clé** (`useSyncExternalStore` + abonnés par clé +
  événement `storage`). Il tenait un `useState` par instance : Paramètres → Général écrivait
  `preferences.mobileNav`, mais `AppLayout` gardait sa propre copie, et la barre du bas ne
  suivait qu'après un rechargement. Toute préférence lue à deux endroits en dépendait.
- **Jamais `crypto.randomUUID()` côté front.** Il n'existe qu'en contexte sécurisé (https,
  localhost) : ouvert en `http://<vps>:port`, il vaut `undefined` et l'appel lève sans rien
  afficher — c'est ce qui rendait « Ajouter un titre » du dashboard inopérant sur
  l'ordinateur. `newHeadingId` passe par `crypto.getRandomValues`, disponible partout.
- **Jamais `onCreated?.(await create.mutateAsync(payload))`.** Un appel optionnel
  court-circuite **aussi l'évaluation de ses arguments** : quand `onCreated` n'est pas
  passé, la mutation n'est jamais lancée, aucune requête ne part, et le code enchaîne sur
  `onOpenChange(false)` — le dialogue se referme sans erreur comme si tout s'était bien
  passé. C'est ce qui a rendu impossible, du 2 au 14 septembre 2026, la création d'un
  produit depuis `/produits` (`ProductDialog`) et d'une vidéo depuis l'écran vide de
  `/production` (`ProductionDialog`) : seuls les chemins qui passaient un `onCreated`
  (documenter un revenu en nature, promouvoir une idée) fonctionnaient. Toujours en deux
  temps : `const created = await create.mutateAsync(payload); onCreated?.(created);`.
- **L'image web n'installe que son propre workspace** (`npm ci --workspace=@acs/web`). Tout ce dont `vite.config.ts` a besoin doit donc être déclaré dans `apps/web/package.json` — dont `@types/node`, sans quoi le `tsc -b` du Dockerfile échoue sur `node:url` et `process` alors que le build local passe (la racine, elle, a les types via l'API).
- **Une seule instance de l'API par fichier SQLite.** Un second process échoue au démarrage sur `database is locked` (`PRAGMA journal_mode = WAL`). Bien arrêter le `npm run dev` précédent.
- **`subscriberCount` public est arrondi** à 3 chiffres significatifs au-delà de 1000. C'est pourquoi le mode `public` ne dérive **que** les vues (exactes) en `daily_metrics`, jamais les abonnés — leurs deltas seraient de faux escaliers. Seul le mode OAuth donne le compte exact.
- **Le refresh token doit être généré sur la bonne chaîne.** `channel==MINE` et `channels.list({ mine: true })` interrogent la chaîne du compte qui a accordé le token. Un token créé sur le compte Google personnel au lieu de la chaîne de marque renvoie une chaîne vide : la collecte réussit et écrit des mois de zéros. Dans l'écran de consentement OAuth, **sélectionner explicitement la chaîne** dans le sélecteur de compte. `CollectMetrics.collectViaOAuth` compare désormais `totals.channelId` à `channel.externalId` et refuse la collecte en cas d'écart, avant toute écriture.
- **`unauthorized_client` = le refresh token n'a pas été émis par ce `GCP_CLIENT_ID`.** Google renvoie cette erreur au moment d'échanger le refresh token contre un access token, donc avant tout appel API. Cause quasi systématique : sur OAuth Playground, la case ⚙ « Use your own OAuth credentials » n'était pas cochée — le token appartient alors au client de Google. Autres causes : client OAuth de type Desktop/TV au lieu d'application Web, ou secret régénéré depuis. À distinguer d'`invalid_grant` (token révoqué, expiré après 7 j en mode « Test », ou mot de passe Google changé), qui se corrige en régénérant le token avec les mêmes identifiants.
- **Une collecte ratée laisse des lignes qui bloquent le backfill.** `resolveStartDate()` repart de `findLastMetricDate() - 4 jours`. Si des lignes vides ont été écrites, le rattrapage sur `BACKFILL_DAYS` ne se redéclenche jamais : il faut supprimer les `daily_metrics` de la chaîne pour forcer un nouveau backfill complet.
- **YouTube révise ses chiffres ~72 h.** `CollectMetrics.REVISION_WINDOW_DAYS = 4` : on re-collecte toujours les derniers jours connus au lieu de repartir du lendemain.
- **Revenus AdSense optionnels — et le repli ne doit JAMAIS écrire de zéro.** Si le scope `yt-analytics-monetary.readonly` manque ou que la chaîne n'est pas monétisée, `YouTubeAnalyticsClient.fetchDailyMetrics` retombe sur les métriques sans revenu au lieu de tout perdre (`includesRevenue: false`). Ce repli renvoie `0` partout : l'écrire tel quel **effaçait, à chaque collecte, l'AdSense déjà connu de toute la fenêtre de révision**, et la courbe se vidait par la fin sans qu'aucune erreur ne soit rapportée — le symptôme « je n'ai plus d'AdSense depuis trois jours ». `CollectMetrics.collectViaOAuth` réinjecte donc la valeur déjà en base sur ces jours-là : « pas mesuré » et « zéro euro » sont deux choses différentes, même règle que le `COALESCE(excluded.x, x)` d'Instagram. `CollectResult.revenueAvailable` remonte l'information jusqu'à la barre de filtres, qui passe son compte-rendu en rouge — un volet de collecte qui échoue en silence est pire qu'un volet qui échoue.
- **Les deux ou trois derniers jours n'ont normalement pas encore d'AdSense.** YouTube consolide les revenus environ 72 h après coup, plus tard que les vues. Une fin de courbe à zéro sur ces jours-là est le fonctionnement attendu, pas une panne : c'est au-delà qu'il faut lire le compte-rendu de la collecte.
- **Backfill initial** : à la première collecte d'une chaîne OAuth, `BACKFILL_DAYS` (730 par défaut) sont rattrapés, découpés en fenêtres de 365 jours. Ça peut prendre du temps — d'où `proxy_read_timeout 300s` dans nginx.
- **Suppression d'une chaîne** : `daily_metrics` et `channel_snapshots` partent en cascade, mais les revenus et dépenses sont **détachés** (`channel_id → NULL`), jamais supprimés.
- **Le refresh token est stocké en clair** dans SQLite. Le fichier vit dans un volume Docker sur ton VPS ; ne pas exposer l'API publiquement sans authentification devant.
- **Les repères de vidéo sont dédoublonnés par bucket** : deux sorties le même jour — ou la même semaine en granularité `week` — donnent **un** trait, et l'infobulle du bucket liste les titres avec leur miniature. Sans ça les traits se superposeraient sans qu'on puisse les distinguer.
- **Les vidéos n'arrivent qu'avec une collecte.** Sur une base qui n'a jamais collecté depuis la migration 3, la case « Marquer les sorties de vidéo » n'a aucun effet : c'est `POST /api/channels/:id/collect` (ou le cron horaire) qui remplit la table. Le libellé de la case affiche le nombre de sorties connues sur la période.
- **Recharts n'a pas d'événement de survol sur une `ReferenceLine`** : ce qui s'affiche au survol du trait est en réalité l'infobulle du bucket. Les vidéos sont donc portées par la ligne de données (`ChartRow.videos`), pas par la `ReferenceLine`.
- **Le graphique d'argent lit `byCategory` pour savoir quoi empiler, et `revenueByCategory` pour les valeurs.** Les `dataKey` Recharts sont des clés plates (`r0`, `e1`…) et non les identifiants de catégorie : Recharts résout un `dataKey` texte comme un chemin, un identifiant contenant un point casserait la lecture.
- **La case « Compter les produits reçus » masque, elle ne grise pas.** Décochée, les catégories `in_kind` disparaissent des barres du graphique d'argent, de l'anneau des revenus, de la colonne « Produits reçus » du tableau des vidéos et du détail de son infobulle — parce que ces montants ne sont alors plus dans le CA, et qu'une colonne visible ferait lire une addition qui ne tombe pas juste. `VideoPerformanceTable` retombe sur un tri par date si la colonne triée vient de disparaître.
- **Une catégorie de portée `both` apparaît deux fois dans le graphique**, une barre au-dessus de l'axe et une en dessous, avec la même couleur. C'est voulu : ce sont deux mouvements différents, et les fondre ferait disparaître l'un des deux.
- **Les répartitions sont des anneaux, pas des barres** (`DonutBreakdown`) : le trou porte le total, qui est la valeur lue en premier, et le survol d'une tranche y remplace le total par cette tranche et sa part. La légende est en HTML sous le graphique — sur trois anneaux côte à côte, des étiquettes posées sur les tranches se chevaucheraient.
- **L'anneau « Revenus par chaîne » n'a pas le même total que celui des revenus.** `byChannel` exclut les revenus globaux (`channelId: null`), et l'anneau est en euros pour être comparable à ses deux voisins — pas en vues, qui n'ont pas la même unité.
- **`AudienceChart` n'affiche que des FLUX** (vues, abonnés gagnés, heures vues). La métrique « abonnés cumulés » a été retirée : `subscribersTotal` vaut `null` sur tous les buckets antérieurs au premier relevé de la chaîne, et une série trouée casse le calcul de domaine de Recharts (`domain={['dataMin - 100', …]}` part en `NaN` et l'aire ne se dessine plus). Le total d'abonnés se lit désormais en sous-titre de la carte « Abonnés gagnés ». `TimeSeriesPoint.subscribersTotal` / `viewsTotal` restent produits par l'API (le forward-fill sert aussi de garde-fou) mais **plus aucun écran ne les consomme**. En règle générale : pas de domaine en chaîne de caractères sur une série qui peut contenir des `null`.
- **Les deux graphiques du haut démarrent à la même hauteur** parce que leurs en-têtes font trois lignes chacun : titre, grand chiffre, et une petite ligne. Celle de l'audience (la variation vs période précédente) est rendue même quand la comparaison est impossible — c'est elle qui tient la hauteur.
- **Le graphique d'argent est en euros**, pas en centimes : `MoneyChart` divise par 100 pour Recharts et reformate dans le tooltip.
- **La légende du graphique d'argent est en HTML, pas celle de Recharts.** Cliquer une catégorie la retire de la vue : les séries masquées sont filtrées **avant** d'être passées aux `<Bar>`, elles disparaissent donc aussi de l'infobulle, ce que la prop `hide` de Recharts ne garantit pas. Le masquage est indexé par `r:<categoryId>` / `e:<categoryId>` et non par rang, sinon un changement de période réordonnerait les barres et dépareillerait le masquage. **La ligne « net » et le total du titre suivent les catégories visibles** — masquer « Sponsors » doit les retirer du total lu, sinon la ligne flotterait au-dessus de la pile qui la porte. Sans rien de masqué, la somme retombe exactement sur `moneyValue`.
- **Le survol est synchronisé entre le graphique d'argent et celui d'audience** par un `syncId` commun (`charts/syncId.ts`). Ça ne fonctionne que parce que les deux sont construits sur `data.series`, donc avec la même abscisse et le même nombre de points : Recharts synchronise **par index**. Ne jamais poser ce `syncId` sur un graphique aux points différents — le graphique de performance par vidéo, par exemple, désignerait n'importe quoi.
- **La coche « Marquer les sorties de vidéo » vit dans l'en-tête** (`filters.showVideos`) : elle pilote les deux graphiques d'un coup. Les helpers de repères sont scindés en deux fichiers (`videoMarkers.tsx`, qui n'exporte aucun composant, et `VideoTooltipList.tsx`) pour ne pas déclencher `react-refresh/only-export-components` — la règle ne s'applique qu'aux fichiers qui exportent **à la fois** un composant et autre chose.
- **Le tableau de vidéos est trié par en-tête cliquable** (`VideoPerformanceTable`), premier clic décroissant : sur des vues ou des euros, c'est presque toujours ce qu'on cherche. Ses colonnes suivent l'ordre du calcul : AdSense, Revenus liés, En nature, **CA**, Dépenses liées, **Bénéfices** — la soustraction se lit sur la ligne. Les deux montants composés sont affichés en même temps, indépendamment de l'interrupteur CA/Bénéfices du graphique d'argent ; seule la case « avantages en nature » les fait bouger. Le calcul vit dans `charts/videoPerformance.ts` (`withMoney`, `sumVideoRows`) et délègue la règle à `revenueMath` : les barres et le tableau doivent afficher le même montant pour la même vidéo.
- **Le tableau de performance par vidéo ne se compare pas aux totaux de la période.** Ses compteurs sont des cumuls depuis la sortie de chaque vidéo, et son argent rattaché n'a pas de borne de date ; les totaux du dashboard, eux, comptent ce qui s'est passé pendant la période, vieilles vidéos comprises. Les deux chiffres sont justes et différents.
- **Onglets plutôt que double axe** dans le graphique par vidéo : vues, abonnés et euros n'ont pas la même échelle, et un second axe y ferait lire des corrélations inventées.
- **Un revenu généré ne se modifie pas depuis l'écran Revenus.** L'API répond 409 et `RevenuesPage` grise les deux boutons en affichant un badge cliquable vers la fiche : sans ce badge, le bouton grisé serait vécu comme une panne. Corriger le montant se fait sur le produit ou la sponso, et la mise à jour redescend toute seule.
- **La production porte la chaîne et la vidéo, pas le produit.** Changer l'une des deux sur une production re-synchronise les revenus de tous ses produits et sponsos (`ManageProductions.update` → `resyncProduction`). Sans ça, une sponso resterait rattachée à l'ancienne vidéo et fausserait son tableau de performance.
- **Supprimer une production ne supprime pas ses produits ni ses sponsos** (`ON DELETE SET NULL`), mais `ManageProductions.remove` les re-synchronise après coup : leurs revenus doivent perdre le rattachement à la vidéo qui vient de disparaître. Les identifiants sont collectés **avant** la suppression, sinon plus rien ne les relierait.
- **Les vidéos n'arrivent qu'avec une collecte** — donc « Marquer publiée » n'a rien à proposer sur une base qui n'a jamais collecté. Même piège que la case « Marquer les sorties de vidéo ».
- **Une collecte doit invalider `videos`, pas seulement `analytics`.** C'est le bug qui
  faisait que « Marquer publiée » ne proposait pas la vidéo qu'on venait de mettre en
  ligne, alors qu'elle s'affichait déjà sur le dashboard et dans le catalogue : les deux
  écrans lisent `/api/analytics` (invalidé), les sélecteurs de rattachement lisent
  `/api/videos` (qui ne l'était pas), avec un `staleTime` de 5 minutes. `PublishDialog`
  étant **monté en permanence** dans `ProductionDetailPage`, sa requête restait active et
  ne repartait jamais tant qu'on ne quittait pas la page. D'où `COLLECT_ROOTS`, partagé
  par `useCollectAll` et `useChannelMutation` pour que les deux chemins ne divergent pas.
  Règle générale : une écriture serveur doit invalider **tout ce qu'elle écrit**, pas
  seulement l'écran depuis lequel on l'a déclenchée.
- **`PublishDialog` porte son propre bouton de collecte**, et c'est le seul écran dans ce
  cas. On y arrive juste après avoir mis la vidéo en ligne, donc souvent avant qu'aucune
  collecte n'ait tourné — et `/production/:id` n'a pas de barre de filtres, donc pas de
  bouton « Collecter ». Il fallait aller sur un autre écran, collecter, revenir. Le bouton
  collecte la **seule chaîne** de la production quand elle en a une (bien moins cher qu'un
  passage complet) et retombe sur toutes les chaînes sinon ; la liste se remplit d'elle-même
  grâce à `COLLECT_ROOTS`.
- **`PublishDialog` trie les sorties par proximité avec la date visée**, pas par date : celle qu'on cherche est presque toujours sortie près du jour prévu, et elle doit être en tête sans faire défiler des mois d'historique.
- **Créneaux et temps passé sont une seule liste** (`TimeSpentPanel`), pas deux cartes : un créneau n'est que du temps passé pas encore vécu. Le total par étape distingue le réel du prévu (« 3 h · (+1 h prévu) ») — les additionner ferait passer une estimation pour du travail fait. Un créneau coché « fait » à l'ancienne, sans session, s'affiche « fait, non chronométré » et n'entre dans aucun total.
- **`findByTimeEntry` ne rend que les créneaux NON approuvés par défaut** : c'est la question de l'arrêt du chronomètre. Corriger ou supprimer du temps passé doit passer `{ includeDone: true }` — sans ça, la correction créait un second créneau et la suppression laissait l'ancien dans la grille.
- **Enregistrer le formulaire de publication renomme la vidéo dans la file.**
  `publishTitle` et `title` sont le même titre à deux moments de sa vie : le champ est
  prérempli avec le titre de travail, et `PublicationPanel.save()` renvoie les deux. Ça
  vaut même quand on n'a touché que la description — le formulaire enregistre tout d'un
  bloc, et le texte d'aide sous le champ annonce le nouveau nom avant le clic. Un titre
  vide est ignoré : l'API refuse un `title` vide, et effacer le champ pour le réécrire ne
  doit pas casser la fiche.
- **L'onglet Publication n'enregistre pas tout seul**, contrairement à l'éditeur de script juste à côté. Ce n'est pas une incohérence oubliée : un script est un brouillon qui n'existe que dans l'outil, alors que ce formulaire est un **presse-papier vers YouTube** — on y charge la description de la sortie précédente pour la retravailler, et une sauvegarde continue figerait le gabarit d'à côté avant qu'on l'ait adapté. L'indicateur « Non enregistré » rend l'oubli visible. Les compteurs de caractères passent en rouge aux limites **de YouTube** (100 pour un titre, 5000 pour une description) : les dépasser fait rejeter la mise en ligne, et s'en apercevoir devant le formulaire de YouTube est trop tard.
- **« Charger depuis la précédente vidéo » lit YouTube en direct, et ne stocke rien.** Une description de chaîne est un gabarit — liens d'affiliation, réseaux, chapitres, mentions — qu'on réécrit à 90 % identique à chaque sortie ; la retaper de mémoire est le meilleur moyen d'oublier un lien. Le texte pourrait être collecté avec les vidéos, mais il n'existerait alors que pour les sorties parues **après** la migration : la fenêtre de collecte ne remonte qu'à la dernière vidéo connue moins sept jours, et le bouton aurait paru cassé pendant des mois sur un catalogue pourtant complet. Un appel coûte 1 unité de quota, et il part **sur le geste**, jamais au montage de l'écran (d'où une `useMutation` et non une `useQuery`).
- **La description chargée REMPLACE, les tags seulement s'ils sont vides.** On charge pour repartir d'un gabarit, pas pour concaténer deux descriptions — d'où la confirmation quand quelque chose serait perdu. Les tags, eux, ne s'écrasent que s'ils n'ont pas déjà été saisis : personne ne les retape volontairement, mais personne ne veut non plus les voir défaits.
- **`GetPreviousPublication` appelle `findAllWithChannel`, jamais `findAll`.** Le premier trie de la plus récente à la plus ancienne, le second de la plus **ancienne** à la plus récente — il alimente les repères chronologiques des graphiques. Se tromper de méthode rapporte la toute première vidéo de la chaîne, soit une description vieille de deux ans. Le piège vaut pour tout code qui cherche « la dernière sortie ».
- **Le jeton de la chaîne passe avant la clé API** pour lire une fiche de vidéo : l'OAuth est le seul chemin qui voie une vidéo **non listée**, or c'est exactement ce qu'est une sortie programmée dont on veut reprendre la description.
- **L'éditeur de script enregistre tout seul**, 1,2 s après la dernière frappe
  (`AUTOSAVE_DELAY_MS`). Il ne le faisait pas, et le bouton était justifié par la crainte
  d'écraser un brouillon — c'est-à-dire par un risque que l'historique de TipTap (Ctrl+Z)
  couvre déjà, au prix d'un oubli qui, lui, perdait tout. Trois filets, parce qu'un débit
  à retardement se perd exactement dans les moments où l'on quitte l'écran : le
  **démontage vide la file** (fermer la modale d'un script de sponso, changer d'onglet de
  fiche), `beforeunload` prévient si un envoi est encore en vol, et **Ctrl+S** force
  l'envoi. Un échec de requête **remet le contenu en file** au lieu de le jeter, et
  l'indicateur devient un bouton « réessayer » — c'est le seul état qui sorte du gris.
- **Une réponse du serveur n'écrase jamais un brouillon en cours de frappe.** L'éditeur
  ne rejoue le `value` entrant que si `pendingRef` est vide ; sans cette garde, la
  réponse de l'enregistrement précédent, arrivée pendant qu'on tape, remettrait le
  curseur au début et emporterait la phrase en cours. `savedRef` porte le dernier
  contenu que le serveur connaît : c'est lui, et pas une comparaison avec la prop, qui
  dit s'il y a quelque chose à envoyer.
- **L'éditeur de script est en WYSIWYG**, plus en deux panneaux. La barre d'outils porte
  titres, gras, italique, souligné, barré, code, **couleur de texte**, **surlignage**,
  listes (à puces, numérotées, à cocher), citation, séparateur, alignement, lien et
  effacement de mise en forme. `onMouseDown` est **neutralisé sur chaque bouton** : sans
  ça, le clic retire le focus de l'éditeur avant que la commande ne parte, la sélection
  se perd, et l'outil paraît n'agir que sur le curseur — même piège que les options du
  `BrandCombobox`.
- **Les couleurs sont figées en dur, à mi-clarté** (`scriptPalette.ts`, L ≈ 0,62). Pas de
  `var(--cash)` : une couleur choisie est écrite **dans le script** et lui survit, alors
  qu'un token se relirait différemment le jour où la palette bouge. Mi-clarté parce qu'un
  script s'écrit dans un thème et se relit souvent dans l'autre. Le surlignage, lui, est
  **transparent** (25 à 35 %) : un fond opaque clair rendrait le texte du thème sombre
  illisible.
- **La barre d'outils lit `useEditorState`, jamais `editor.isActive()` en direct.** Depuis
  TipTap 3, l'éditeur ne provoque plus de rendu à chaque transaction : une barre branchée
  directement resterait figée sur l'état du premier rendu, et les boutons ne
  s'allumeraient jamais.
- **`immediatelyRender: false` est obligatoire, et ce n'est pas un réglage de confort.**
  Au défaut (`true`), `useEditor` construit l'instance **pendant le rendu** puis programme
  sa destruction une milliseconde plus tard, annulée seulement si le composant s'est monté
  entre-temps (`EditorInstanceManager.scheduleDestroy`). Un rendu concurrent découpé par
  React suffit à dépasser ce délai : l'éditeur est détruit, `Editor.schema` passe à `null`,
  et le rendu qui suit lit encore l'instance morte — `getText()` y explose sur
  `can't access property "nodes", n is null`, écran blanc à l'ouverture du script. Créer
  l'instance dans l'effet de montage supprime la course. En contrepartie `editor` vaut
  `null` au premier rendu : d'où `ScriptEditorSkeleton`, monté **deux fois** — pendant le
  téléchargement du chunk, puis pendant la création de l'éditeur.
- **Un sélecteur `useEditorState` ne suppose jamais un éditeur vivant.** Il est appelé avec
  l'instantané courant, qui peut porter `null` (pas encore créé) ou une instance détruite,
  dont `schema` et `commandManager` valent `null` — `getText`, `isActive`, `getAttributes`
  et `can()` s'y écrasent tous. Les deux sélecteurs du module gardent donc `instance?.schema`
  et retombent sur une valeur neutre (`EMPTY_STATS`, `INACTIVE`). Le hook lui-même peut
  rendre `null`, d'où le `?? …` sur son résultat.
- **Un sélecteur `useEditorState` monté avant l'éditeur lit `editor` dans sa fermeture,
  pas dans l'instantané.** Le gestionnaire du hook naît au premier rendu, quand `editor`
  vaut encore `null` (`immediatelyRender: false`), et ne publie un nouvel instantané qu'à
  la **transaction** suivante — l'arrivée de l'éditeur n'en est pas une. `ScriptSurface`
  affichait donc « 0 mot » et « Lire » ouvrait un script vide jusqu'au premier clic dans
  le texte. Un sélecteur recréé à chaque rendu et lisant `editor` directement est
  réévalué dès que l'éditeur apparaît. `ScriptToolbar` n'est pas concernée : elle n'est
  montée qu'une fois l'éditeur créé. Le bouton « Lire » relit l'éditeur au clic
  (`editor.isEmpty`), jamais le compteur.
- **Le mode lecture du script (`ScriptReader`, bouton « Lire ») est une modale Radix plein écran**, pas un `fixed` maison : ouvert depuis le script d'une sponso, il vit dans une modale centrée par `transform`, où un `fixed` serait positionné par rapport à elle. Il rend le HTML **sérialisé par l'éditeur** (`getHTML`, déjà filtré par le schéma), jamais la chaîne en base, et n'est pas éditable — un doigt qui fait défiler ne doit pas ouvrir le clavier. Un **menu d'angles** (Tous / Aucun / un par angle, liste lue dans le HTML dans l'ordre d'apparition, clé `angleId` sinon libellé) choisit quels passages gardent leur teinte : le texte reste entier, les angles éteints reçoivent `data-shot-off` sur une **copie** du HTML (règle CSS à côté de `.script-angles-hidden`). L'état retient les angles **éteints**, pour qu'un angle ajouté depuis arrive allumé. Les titres de `.prose-script` étant en `rem`, `.script-reader` les repasse en `em` pour qu'ils suivent les trois tailles de texte.
- **Le compteur affiche la durée de lecture** (150 mots/min) plutôt que des caractères :
  c'est la seule mesure qui compte quand on écrit pour être dit à l'oral.
- **La barre d'outils est collante, et son décalage vient de l'appelant.** Un script fait
  plusieurs pages : devoir remonter en haut pour mettre un mot en gras revient à ne plus
  le mettre en gras. Elle se colle sous l'en-tête de l'application dans une page
  (`var(--app-header)`) et **tout en haut dans la modale d'un script de sponso**, qui est
  son propre conteneur de défilement — un `sticky` s'accroche à l'ancêtre qui défile
  réellement, et lui appliquer le décalage de l'écran y laisserait un trou.
- **`--app-header` est la seule source de la hauteur de l'en-tête**, mesurée par un
  `ResizeObserver` dans `AppLayout` et posée sur la racine, comme `--bottom-nav`. L'écrire
  en dur était impossible : l'en-tête fait une, deux ou trois rangées selon l'écran, la
  présence des filtres et celle du chronomètre. Elle est posée **directement sur le style
  de l'élément**, sans état React — un `setState` par redimensionnement relancerait le
  rendu de toute l'application pour une valeur que seul le CSS consomme.
- **Un gabarit inséré est du contenu, pas un widget.** Le noeud `scriptPreset` a un
  `content: 'block+'` : on écrit dedans, on le retouche, on le supprime comme un
  paragraphe. `defining: true` l'empêche de se dissoudre quand on vide sa première ligne.
  Ne jamais le transformer en noeud atomique lié au référentiel : le script cesserait
  d'être lisible tout seul, ce qui est toute la raison d'être de l'écran.
- **La marque `shotAngle` s'exclut elle-même** (`excludes: 'shotAngle'`) : marquer un
  passage déjà marqué **remplace** l'angle. Un plan ne se tourne pas sous deux cadrages à
  la fois, et deux fonds translucides empilés ne donneraient qu'une troisième couleur
  illisible. `inclusive: false` fait que le fond enveloppe le passage au lieu de s'étendre
  à ce qu'on tape juste après.
- **Le fond d'un angle est translucide, jamais opaque** (`color-mix(… 22%, transparent)`),
  exactement comme le surlignage et pour la même raison : une teinte pleine choisie sur le
  thème clair rendrait le texte illisible sur le sombre. `box-decoration-break: clone`
  redonne fond et arrondis à chaque ligne quand le passage en occupe plusieurs — sans lui,
  la teinte s'arrête au bord droit du bloc.
- **Le nom de l'angle est un `::after`, pas du texte.** Six teintes seraient six couleurs à
  mémoriser, or le marquage doit se lire d'un regard. Comme l'étiquette d'un gabarit, il ne
  se sélectionne pas, ne se copie pas et n'est jamais dit à voix haute.
- **`ScriptPresetNode` et `ShotAngleMark` sont chargés même quand les outils sont
  masqués** (le formulaire d'un gabarit). Un noeud ou une marque dont l'extension manque
  est **supprimé au parsing** : rouvrir un script dans un éditeur allégé le viderait de ses
  blocs et de ses angles. Même piège que `TableKit`.
- **Créer un angle ponctuel et l'appliquer sont un seul geste.** « Nouvel angle pour cette
  vidéo » ne demande que le nom — la couleur vient de la rotation côté API, comme pour une
  marque créée à la volée depuis un formulaire de partenariat. Demander une teinte au
  moment où l'on écrit ferait renoncer à créer l'angle, et l'angle non créé est une
  indication de tournage perdue.
- **Les angles ponctuels demandent une production.** Le script d'une sponso rattachée à une
  vidéo en propose (`sponsorship.productionId`) ; celui d'une sponso qui n'en a pas
  retombe sur le référentiel seul — il n'y a alors aucune fiche à laquelle les rattacher.
- **Un déclencheur `DropdownMenuTrigger asChild` doit relayer ses props ET sa ref.**
  `asChild` passe par le `Slot` de Radix, qui pose ses gestionnaires (`onPointerDown`,
  `aria-expanded`, la ref) sur son enfant : un composant qui les ignore reçoit un menu qui
  **ne s'ouvre jamais**, sans erreur ni log — juste un bouton mort. Un `<button>` nu, lui,
  est cloné directement, ce qui explique que les palettes de couleurs aient marché pendant
  que les menus « gabarits » et « angles » ne faisaient rien. Les quatre passent désormais
  par le même `MenuButton`, en `forwardRef` avec `...props` relayés.
- **Les deux menus de la barre sont montés conditionnellement, pas masqués.** Ils portent
  chacun leurs requêtes : les laisser tourner dans le formulaire d'un gabarit chargerait la
  liste des gabarits pour l'écran qui la modifie.
- **`ScriptSurface` ne sait rien de l'enregistrement.** `ScriptEditorView` pose l'écriture
  automatique par-dessus, le formulaire d'un gabarit la pilote en champ contrôlé
  (`ScriptFieldView`), et les deux partagent le **même module lazy** — le second `lazy` ne
  coûte aucun téléchargement de plus, il désigne un autre export du fichier déjà chargé.
  Les deux doivent écrire exactement le même HTML : un gabarit rédigé dans un éditeur plus
  pauvre produirait un bloc qui se relit mal une fois inséré.
- **Le contenu d'un gabarit ne s'enregistre PAS tout seul**, contrairement au script. Ce
  n'est pas une incohérence : ce texte part ensuite dans toutes les vidéos où on l'insère,
  et le valider explicitement est le bon niveau d'engagement. Le nom et la couleur, eux, se
  règlent sur la ligne de la liste et sont validés à la sortie du champ, comme `StepsPage`.
- **Masquer les angles est un FILTRE, pas une écriture.** La case « Masquer les angles de
  vue » pose une classe sur l'enveloppe de l'éditeur (`script-angles-hidden`) et le CSS
  éteint fond, soulignement et étiquette : le document n'est pas touché, aucune
  transaction n'est émise, rien n'est enregistré, et décocher rallume les couleurs telles
  quelles. Réécrire les marques pour les masquer aurait fait de la **lecture** une
  modification du script. L'état est **local et non persisté** — on l'active pour relire,
  on le retire pour annoter, plusieurs fois dans la même séance : même parti pris que
  « Reste à faire uniquement » sur l'écran des partenariats.
- **La case n'apparaît que si le script porte au moins un angle** (`hasShotAngles`, à côté
  de la marque qu'il cherche). Sur un script pas encore annoté — l'écrasante majorité au
  moment où on l'écrit — elle ne dirait rien et ferait un réglage de plus à lire dans une
  barre qui en porte déjà. Le parcours du document **s'arrête au premier angle trouvé** :
  il tourne à chaque transaction, donc à chaque frappe, et lire tout le document pour une
  réponse booléenne reviendrait à payer un script de dix pages à chaque lettre tapée. Il
  vit dans le **même sélecteur `useEditorState` que le compteur de mots** — deux
  abonnements pour deux valeurs lues au même endroit doubleraient le travail pour rien.
- **`.prose-script` habille le rendu ET la zone d'édition** (`index.css`, écrit à la main
  sans `@tailwindcss/typography`) : c'est ce qui fait qu'on écrit exactement ce qu'on
  lira, et deux feuilles finiraient par diverger. La palette reste celle du thème plutôt
  qu'un gris importé qui jurerait en mode sombre.
- **Un `manualChunks` isole, il ne rend pas facultatif.** TipTap et ProseMirror pèsent
  ~155 ko gzip, plus que le reste de l'application ; les mettre dans le chunk `editor` ne
  suffisait pas, un import statique les faisait télécharger dès le dashboard. C'est le
  **`lazy`** de `ScriptEditor.tsx` (une enveloppe de vingt lignes autour de
  `ScriptEditorView.tsx`) qui rend l'isolement réel. Le repli vit dans son **propre
  fichier** (`ScriptEditorSkeleton.tsx`) : l'enveloppe `lazy` ne peut rien importer de la
  vue, sinon le chunk serait chargé d'office. Il a la **hauteur de l'éditeur**, sinon le
  contenu de l'onglet remonterait puis redescendrait.
- **`@tiptap/pm` n'est pas listable dans `manualChunks`** : ce paquet n'expose que des
  sous-chemins (`@tiptap/pm/state`…) et rollup échoue à résoudre sa racine avec un
  `Missing "." specifier`. Ce sont les paquets `prosemirror-*` eux-mêmes qu'on nomme.
- **Le Gantt est une grille CSS maison**, sans bibliothèque : une barre par production, une colonne par jour, rien d'autre que des jours à compter. Sans `startDate`, la barre occupe le seul jour visé — une vidéo qu'on n'a pas commencé à planifier ne doit pas paraître étalée sur trois semaines.
- **Dans le Gantt, la couleur dit l'état et le logo dit la chaîne** (`STATUS_COLORS`, légende sous le titre ; `ChannelAvatar` de 14 px en tête de barre, miniature lue dans `useChannels`, repli sur l'initiale). Puis une icône `$` s'il y a une sponso, une icône de carton s'il y a un produit, et le **titre de la vidéo** — ni libellé d'état (la couleur le dit) ni pourcentage. **Le titre commence toujours dans la barre et peut en déborder** : il est posé deux fois au même endroit, en `BAR_INK` rogné à la barre, puis en encre du thème rognée (`clip-path`) à tout ce qui précède le bord droit — une seule encre ne se lirait pas des deux côtés en mode sombre. L'infobulle ne dit que « Prévue le … » (rien sans date de sortie). **Seules les vidéos dont la fenêtre `startDate → plannedDate` recoupe la période affichée** (le zoom) apparaissent : une sortie ancienne s'écrasait sinon contre le bord gauche, et tout l'historique s'y empilait. Le texte dans la barre est en encre fixe (`BAR_INK`) : les couleurs de statut sont des variables `oklch` que `readableTextColor` ne sait pas lire. **Un trait vertical par lundi** découpe les semaines sur toute la hauteur (lignes sans écart entre elles, sinon le trait serait haché), et le lundi de l'en-tête porte le même trait. **Au survol, toute la ligne s'éclaire** (`group` + `hover:bg-muted`, colonne des titres collante comprise) et la barre prend un contour.
- **Les barres du Gantt se glissent et se redimensionnent**, sans ouvrir la fiche. Glisser le corps décale début et sortie ensemble ; tirer un bord (`data-handle` `start` / `end`) n'en change qu'un, sans jamais les croiser (`applyDrag`). Une barre sans début n'en reçoit pas en étant déplacée, mais en reçoit un quand on tire son bord gauche. Pas d'un jour entier ; pendant le geste, la barre affiche les dates visées à la place du titre. Le geste vit sur l'enveloppe de la barre (pointeur capturé) ; au-delà de 4 px le `click` qui suit est avalé, sinon la fiche s'ouvrirait au relâchement. Écriture par `useUpdateProduction` ; les dates posées restent affichées (`pending`) tant que la production porte encore celles d'avant le geste, pour que la barre ne revienne pas en arrière le temps de l'aller-retour. **Au doigt**, seuls les bords sont `touch-none` : le corps laisse défiler le planning, donc le déplacement d'une barre entière ne se fait qu'à la souris.
- **Le planning est affiché en permanence sur `/production`, pas dans un onglet** : « qu'est-ce qui sort quand » est la première question de la page. Il se replie à `COLLAPSED_ROWS` (5) lignes pour ne pas repousser la file d'attente sous le pli. **L'ordre est chronologique (sortie visée, ou début à défaut), et seules les vidéos terminées dont l'échéance est passée sont renvoyées en bas.** Une vidéo terminée avant sa date garde sa place dans le calendrier, grisée : elle occupe toujours ce créneau de sortie, et la reléguer en bas faisait croire que la semaine était vide.
- **Le carnet d'idées vit à côté de la file d'attente**, sous les prochains créneaux : une idée se note pendant qu'on regarde ce qu'on est en train de faire, pas dans un écran à part. Champ + Entrée, et c'est noté ; le champ se vide aussitôt parce qu'on note souvent trois idées d'affilée. Le texte s'édite sur place, **validé à la sortie du champ** (même piège que `StepsPage` : une mutation par frappe partirait à chaque lettre).
- **Les classements de partenaires sont des barres, pas des anneaux.** Sur un top-N ordonné, ce qui se lit est le rang et l'écart au premier : une longueur le donne, un angle non. Les barres sont proportionnelles au **maximum** de la liste et non au total — un classement n'est pas une répartition, et rapporter au total écraserait tout le bas de liste.
- **`StepsPage` édite en champs non contrôlés, validés à la sortie** (`defaultValue` + `onBlur`) : un `onChange` branché sur la mutation enverrait une requête par lettre tapée.
- **« La vidéo concernée » est un seul champ pour deux mondes.** `VideoTargetSelect` liste les vidéos **en préparation** (`productions`) puis les sorties **déjà publiées** (`/api/videos`), en deux groupes, les plus récentes d'abord. Les séparer en deux sélecteurs obligerait à savoir d'avance dans quel monde chercher, alors qu'on cherche simplement la vidéo — parfois faite, parfois pas. L'encodage (`prod:` / `video:`) vit dans `videoTarget.ts` : sans préfixe, un `Select` ne saurait pas laquelle des deux tables a été désignée. Une sortie déjà revendiquée par une production **n'apparaît pas** dans le second groupe, sinon il faudrait choisir entre deux entrées identiques dont une seule porte le script et les créneaux.
- **Le bouton + des revenus en nature manuels crée la fiche produit manquante.** Il n'est proposé que sur `origin === 'manual'` et `nature === 'in_kind'` : ce sont les produits reçus saisis à la main, dont la marque, l'échéance et la sponso associée n'existent nulle part. Le formulaire s'ouvre pré-rempli (nom, valeur, date, chaîne, vidéo), et **l'entrée manuelle est supprimée après la création** — la fiche en régénère une équivalente en `origin: 'product'`, sinon le même euro compterait deux fois. Créer d'abord, supprimer ensuite : l'inverse perdrait la saisie si la création échouait.
- **L'alerte `production_incomplete` ne compte que les étapes de la vidéo** (`stepIds`), sans
  les étapes archivées : elle parcourait avant `findAll(true)`, si bien qu'une étape
  archivée ou ajoutée après coup apparaissait comme « non cochée » sur toutes les sorties
  récentes.
- **Publier à 80 % est légitime, et l'alerte le dit sans le reprocher** (`production_incomplete`). Une vidéo quitte la file d'attente le jour de sa sortie, et son reste à faire — épingler le commentaire, refaire la miniature, ranger les fichiers — disparaît de l'écran avec elle. L'alerte le remet sous les yeux, en listant les **sous-étapes** non cochées (quatre au plus, puis « et N autres »), avec un lien vers la fiche. `warning` et jamais `danger` : rien n'est en retard, c'est du travail qui traîne.
- **Cette alerte s'efface d'elle-même au bout de trois semaines** (`PUBLISHED_REVIEW_DAYS`), comptées sur la date de sortie **réelle** (`videoDate`, ou `plannedDate` quand la vidéo a été marquée publiée sans rattachement). Sans borne, chaque vieille sortie inachevée resterait au tableau pour toujours et noierait les échéances qui, elles, sont urgentes. C'est aussi ce qui rend l'alerte supportable quand on publie volontairement incomplet : elle rappelle, puis elle lâche.
- **« Publiée » se lit toujours de la même façon : `videoId ?? production.videoId`.** L'alerte « sponso payée, vidéo pas encore publiée » (`GetProductionOverview.isDelivered`) suit exactement la règle de la synchronisation des revenus. Ne regarder que la production faisait crier au retard sur une sponso rattachée en direct à une sortie importée depuis YouTube — qui est pourtant en ligne. Toute nouvelle règle qui parle de « la vidéo » d'un produit ou d'une sponso doit reprendre ce même `??`.
- **Un créneau s'affiche toujours pareil** (`SlotSummary`) : l'étape en titre — c'est elle qui dit ce qu'on va faire —, l'intitulé libre en dessous, puis date, horaire et vidéo. Les deux écrans qui en listent (les prochains créneaux de `/production` et l'onglet Créneaux d'une fiche) passent par ce composant : dupliqué, le rendu divergeait dès la première retouche.
- **Les deux tables de `/partenariats` se trient par STATUT avant toute date**, et pas pareil : les **produits** par urgence de réception (`PRODUCT_SORT_RANK` — expédié, confirmé, en discussion, puis reçu), les **sponsos** par ce qu'elles réclament (`SPONSORSHIP_SORT_RANK` — à relancer, à travailler, encaissé, clos). La date ne départage qu'à l'intérieur d'une famille : échéance croissante pour ce qui est attendu, réception décroissante pour ce qui est arrivé, les lignes sans date fermant leur famille. Trier à la date seule mélangeait ce qui demande une action avec ce qui est terminé depuis six mois. Le tri vit dans les dépôts (`ORDER BY`), donc il vaut aussi pour les sélecteurs de rattachement ; les deux tables de rang sont **dupliquées côté domaine** pour le rendre lisible.
- **La colonne « Vidéo » dit l'état, pas seulement le titre** (`LinkedVideoCell`). Trois cas, et un seul appelle une action : une production rattachée (son statut, dans sa couleur), une sortie déjà **publiée**, ou **« Aucune vidéo »** — en accent, parce que c'est précisément ce qu'on balaie du regard devant une pile de produits reçus. Le titre seul ne distinguait pas une fiche à l'état d'idée d'une vidéo en ligne depuis six mois.
- **Un compteur dit combien, jamais lesquels.** Les cartes de la file déplient la liste des produits et des sponsos au survol (`PartnerHoverList` : noms, montants, statuts, les en-attente en accent) — même mécanique CSS que le panneau des `StatCard`, ouvert aussi au clavier, sans bibliothèque de tooltip. Dans le **planning**, les icônes `$` et carton portent une infobulle **native** et non ce panneau : la vue défile horizontalement dans un conteneur qui rogne, un panneau en position absolue y serait coupé dès qu'on approche du bord.
- **Un créneau du jour dit « Aujourd'hui »**, dans la couleur qui marque déjà le présent sur le planning, et sa ligne se détache dans « Prochains créneaux » (filet à gauche + fond accentué). Lire « 02 sept. » demande de comparer mentalement à la date du jour — exactement le travail qu'une liste de prochains créneaux doit éviter, et c'est le seul créneau sur lequel on peut encore agir maintenant.
- **Le champ marque se tape, et crée à la volée** (`BrandCombobox`). Un `Select` obligerait à faire défiler une liste qui grandit à chaque partenariat, et surtout à quitter le formulaire pour créer une marque inexistante — en perdant la saisie en cours. La création ne demande **que le nom** ; la couleur vient de la rotation côté API, le reste se complète dans Admin → Marques. « Créer » n'apparaît pas si le nom existe déjà **à la casse près** : deux « Logitech » fausseraient les classements. Écrit à la main plutôt qu'avec `cmdk` + Popover — deux dépendances pour un seul champ. Deux détails non négociables : `onMouseDown` neutralisé sur les options (sinon le champ perd le focus avant que le clic n'arrive et la liste se referme sur du vide), et le `onBlur` porté par le conteneur (refermer n'a de sens que si le focus sort de l'ensemble champ + liste).
- **Créer et rattacher sont deux gestes distincts**, tous deux courants : un produit arrive parfois avant qu'on sache pour quelle vidéo il servira. Les deux sont proposés partout où un lien existe — `SponsorshipLinkField` (produit → sponso, avec création sur place), `ProductLinkField` (sponso → produits, liste avec ajout/retrait), et `AttachExistingSelect` dans l'onglet « Produits & sponsos » d'une fiche de production. Les helpers d'écriture vivent dans `partnerLinks.ts`, qui **n'exporte aucun composant** (règle `react-refresh/only-export-components`, même découpage que `videoMarkers.tsx`).
- **Ordre d'écriture des liens.** Une sponso créée depuis un produit l'est **avant** le produit (sans identifiant, rien à référencer) ; des produits rattachés depuis une sponso le sont **après** elle (en création, son identifiant n'existe pas encore). Inverser l'un ou l'autre laisserait une fiche orpheline si la seconde écriture échouait.
- **Les listes de rattachement sont triées, pas filtrées.** Les fiches de la même marque ou de la même vidéo remontent en tête, mais rien n'est masqué : un partenariat peut croiser deux marques. Seule exception, `ProductLinkField` cache les produits déjà rattachés à **une autre** sponso — les proposer reviendrait à les voler en silence. Dans une fiche de production, en revanche, déplacer est permis et le libellé le dit (« déplacer depuis « X » »).
- **`AttachExistingSelect` reste bloqué sur `NONE`** : il déclenche une action et se réarme, il ne mémorise pas de valeur. Sans ça, le déclencheur afficherait le dernier élément rattaché et se lirait comme un filtre.
- **Détacher n'est pas supprimer.** Le bouton ⛓ des listes d'une fiche de production met `productionId` à `null` : le produit reste reçu et son revenu existe toujours, il perd juste son rattachement à la vidéo (et donc le `videoId` de son revenu, par re-synchronisation).
- **Rattacher une vidéo force la chaîne** du revenu ou de la dépense (une vidéo appartient à une seule chaîne), et changer de chaîne détache la vidéo. `VideoSelect` garde en tête de liste la vidéo déjà rattachée même si elle sort du filtre courant, sinon une édition l'effacerait silencieusement.
- **Un nouveau bloc s'écrit dans `presentation/blocks/`, s'enregistre dans `BLOCKS` et se monte par `<Block id>`**, jamais en direct dans la page : sinon il n'est pas ajoutable au dashboard. Il doit être **autonome** (ses données par `blockData.ts`, ses modales avec lui) et porter son titre par `CardTitle`, `StatCard` ou `BlockHeading`, sinon il ne se renomme pas. Un bloc qui contient deux cartes titrées marque la seconde `secondary`, ou se découpe en deux blocs (c'est ce qui a été fait pour les répartitions et les deux graphiques Instagram liés).
- **Un identifiant de `BLOCKS` est un contrat stocké en base.** Le renommer vide silencieusement les dashboards qui l'avaient posé.
- **Des blocs par chaîne existent hors de `BLOCKS`** : `youtube.channel.<id>.subscribers`
  et `.views` (abonnés et vues au total **d'une seule chaîne**, `YouTubeChannelLifetimeCard`).
  `BLOCKS` étant une liste fixe, **toute lecture passe par `resolveBlock(id)`** (`Block`,
  `DashboardPage`), qui essaie le catalogue puis le motif, et le catalogue d'ajout y ajoute
  `channelBlocks(channels)`. Ne jamais relire `BLOCKS[id]` directement : les blocs par
  chaîne disparaîtraient. `/youtube` en monte une paire par chaîne retenue
  (`useLifetimeChannels`) : **une somme d'abonnés entre chaînes ne veut rien dire**. Les
  anciennes cartes cumulées (`youtube.lifetime.subscribers` / `.views`) restent déclarées
  pour les dashboards qui les portent, libellées « toutes chaînes cumulées ».
- **Le bloc des dernières sorties porte les DIX dernières, une à la fois** (`LatestVideoCard`, alimenté par `useVideos({ limit: 10 })`, carrousel commun `LatestCarousel` avec `LatestPostCard` : chevrons **et glissement au doigt ou à la souris**, seuil de 48 px, le clic qui suit un glissement est avalé pour ne pas ouvrir le lien). Une vidéo ne se juge pas dans l'absolu : 12 000 vues ne veulent rien dire tant qu'on ne sait pas ce que les deux précédentes ont fait. Elles défilent aux chevrons plutôt que de s'afficher côte à côte — la comparaison se fait alors sur les mêmes cases, au même endroit, ce que trois colonnes rétrécies rendraient impossible. Les chevrons **s'arrêtent aux bornes** au lieu de boucler (trois éléments se parcourent en deux clics, et un enroulement ferait repartir de la plus récente sans qu'on l'ait demandé), et le rang « 2 / 3 » est écrit entre eux. Le recadrage quand la liste rétrécit — un changement de chaîne dans les filtres — est **dérivé pendant le rendu**, jamais dans un effet : `react-hooks/set-state-in-effect` refuse l'autre.
- **Ce bloc ignore la période** (sans bornes de date) : « ma dernière vidéo marche comment » ne se pose pas dans une fenêtre de temps, et une période de 7 jours viderait le bloc précisément quand on vient le lire. Ses compteurs sont des **cumuls depuis la sortie** : ils ne s'additionnent pas avec les totaux affichés juste au-dessus, qui comptent aussi les vidéos plus anciennes. `stats.updatedAt` à `null` affiche « — » partout plutôt qu'une série de zéros.
- **`/youtube` (ex-`/contenu`) ne porte que de la mesure** : ce qui n'est pas encore publié se pilote sur `/production` et `/shorts`, la dernière sortie se lit sur le dashboard. Y remettre une file ou un fil de sorties ferait trois endroits où lire la même chose.
- **Une journée sans collecte Instagram est une journée de stories perdue pour toujours.**
  L'API ne les expose que 24 h, et rien — ni archive, ni story à la une — ne permet de
  revenir en arrière. C'est pour ça qu'Instagram passe **avant** YouTube dans le scheduler
  et que son échec est avalé séparément : une collecte YouTube ratée se rattrape au passage
  suivant, pas celle-là.
- **Un zéro story avant `firstStoryDate` ne veut pas dire « rien publié ».** L'écran le dit
  explicitement ; ne jamais retirer ce bandeau, un mois d'avant l'installation se lirait
  sinon comme un mois sans activité.
- **Une story vue par moins de cinq comptes ne renvoie aucune statistique** : Meta répond
  une erreur, pas un zéro. `insightsAt` reste à `null` et l'affichage montre « — ». Ce
  n'est pas une panne à corriger.
- **`impressions` et `profile_views` sont morts** (2025), remplacés par `views`. Une
  métrique dépréciée fait échouer **toute** la requête d'insights, pas seulement son champ
  — d'où le repli métrique par métrique de `fetchDayTotals` et le double essai de
  `fetchMediaInsights`. Ne jamais regrouper des métriques incertaines dans un seul appel.
- **`reach` est la seule métrique de compte disponible en série quotidienne.** Tout le
  reste est un `total_value` qui coûte **une requête par jour** : c'est ce qui borne
  `BACKFILL_DAYS` à 30, et pourquoi élargir la fenêtre coûte cher très vite.
- **`end_time` d'une série de portée désigne la FIN du jour mesuré** : le jour concerné est
  la veille. Le prendre tel quel décalerait toute la courbe d'une journée.
- **Le jeton Instagram expire au bout de 60 jours.** Meta n'en délivre pas de perpétuel.
  L'alerte se déclenche à 10 jours ; le rafraîchissement (`POST
/accounts/:id/refresh-token`) ne demande aucune variable d'environnement — le jeton de
  connexion directe se suffit à lui-même.
- **Supprimer un compte Instagram efface un historique irrécupérable.** Contrairement à une
  chaîne YouTube, dont tout se recollecte, les stories parties ne reviendront jamais.
  L'écran propose l'archivage et le dit dans sa confirmation.
- **Les référentiels ne se sèment qu'une fois : à la création de la base, et plus jamais.**
  Étapes, tâches d'étape, catégories et obligations légales tournaient à chaque démarrage
  en n'insérant que ce qui manquait (`ON CONFLICT DO NOTHING`), ce qui ressuscitait tout ce
  qu'on avait supprimé au redéploiement suivant — la suppression était de fait inopérante.
  La condition est **`isFreshDatabase()`** (`user_version` à 0 avant migration), pas la
  table vide : la migration 2 insère la catégorie « impots » avant que le moindre seed
  n'ait tourné, et se fier au décompte sauterait le seed des catégories — AdSense comprise,
  qui est structurelle. La table entièrement vide reste un filet en second, pour qu'un
  référentiel vidé par accident ne laisse pas un écran qui se lit comme une panne.
  Conséquence assumée : un futur défaut ajouté au code n'apparaîtra pas sur une base déjà
  remplie.
- **Une mutation de référentiel doit invalider SA clé, pas seulement `PRODUCTION_ROOTS`.**
  `useProductionMutation` n'invalide ni `productionSteps` ni `stepTodos` — ce sont
  `useStepMutation` et `useStepTodoMutation` qui s'en chargent. Brancher le
  réordonnancement sur le mauvais helper écrivait bien le nouvel ordre en base mais
  laissait l'écran afficher la liste servie par le cache (`staleTime` 5 min) : les flèches
  paraissaient ne rien faire. Vérifier la clé invalidée avant de conclure à un bug d'API.
- **L'ordre d'un référentiel se réécrit en entier.** `reorder` pose `1..n` sur toute la
  liste en transaction. Ne jamais revenir à un échange de deux `sortOrder` : rien ne
  garantit qu'ils soient distincts, et deux rangs égaux s'échangent sans effet visible.
  Les tâches se réordonnent dans leur étape mais l'API reçoit **toutes** les tâches, celles
  des autres étapes inchangées — le tri les regroupe déjà par étape, un rang par étape
  n'aurait rien apporté.
- **Le tableau légal s'applique rétroactivement.** Une obligation ajoutée aujourd'hui apparaît sur **tous** les mois depuis la création de la société, donc immédiatement « en retard » sur les mois passés. C'est le comportement demandé (une ligne par mois depuis la création) ; pour retirer une obligation devenue caduque sans perdre l'historique coché, l'**archiver** plutôt que la supprimer — la supprimer efface les cases de tous les mois.
- **Sans `company.foundedOn`, le tableau légal retombe sur les 12 derniers mois** (`FALLBACK_MONTHS`). Ce n'est pas un bug : c'est ce qui permet de cocher quelque chose avant d'avoir renseigné la fiche. La date se saisit dans Paramètres → Société.
- **Le mois d'une case est `AAAA-MM`, jamais une date.** `/api/legal/checks/:id/:month` valide le format en 422 : un `2026-3` passerait silencieusement à côté de toutes les lignes existantes, et la case paraîtrait ne jamais se cocher.
- **Le script d'une sponso a son propre bouton**, pas une case dans la modale d'édition : `SponsorshipScriptDialog` réutilise le `ScriptEditor` des productions (même mise en forme, même durée de lecture, même enregistrement automatique). `PartnersPage` garde l'**identifiant** de la sponso ouverte et non la fiche : après enregistrement la liste est rechargée, et un instantané figé laisserait l'éditeur croire éternellement qu'il reste du non-enregistré. Le lien de la barre d'outils passe par une **invite du navigateur** et non par une modale, précisément parce que l'éditeur vit ici **dans** un dialogue : une modale dans une modale se referme de travers à la première touche Échap.
- **Les plans exigés se cochent sans bouton d'enregistrement**, contrairement au script juste en dessous. Ce n'est pas une incohérence : cocher est un geste unique et sans perte possible, alors qu'un texte en cours de réflexion demande une décision explicite. Leurs mutations n'invalident que `['sponsorships']` et pas `PARTNER_ROOTS` — cocher « macro du logo » ne change ni un revenu, ni une alerte, ni un classement de marque, et repartir sur tout le module ferait clignoter le dashboard pour une case.

- **Le chronomètre vit en base, pas dans le navigateur.** Une session en cours est une ligne sans `ended_at`. Conséquence : il n'y en a **qu'une à la fois** pour tout l'outil, et démarrer un chronomètre arrête celui qui courait au lieu de refuser — un refus obligerait à retrouver soi-même la session oubliée de la veille, qui aurait alors compté douze heures de montage.
- **Un temps non qualifié ne se rattrape pas.** L'étape est demandée **au démarrage** (`StartTimerDialog`), pas à l'arrêt : au moment de couper, on ne sait déjà plus si l'heure passée était de l'écriture ou du montage — et c'est exactement la question à laquelle ce suivi doit répondre. « Sans étape » reste possible : mieux vaut un temps mal rangé qu'un temps jamais mesuré.
- **Cliquer une pastille d'étape ne coche plus l'étape** : elle ouvre `StepTodosDialog`. Une étape n'est pas un interrupteur, c'est une liste de choses à faire, et la marquer terminée alors qu'il reste le sound design est ce qui fait perdre le fil. La pastille affiche « 2/5 » dès qu'il y a des tâches, et un trait plein (au lieu de pointillé) quand elle est commencée sans être finie.
- **Une tâche pèse autant qu'une étape dans l'avancement.** `stepProgress` et `progressCounts` comptent `étapes + tâches` au dénominateur : une étape à cinq tâches vaut donc six points. C'est voulu — le travail est dans les tâches, et une barre qui ne compterait que les étapes sauterait de 0 à 20 % sans rien montrer entre les deux. Le même calcul tourne côté API (`GetProductionOverview.buildStats`) : deux pondérations feraient dire deux choses au même écran.
- **Le référentiel de tâches se gère dans les paramètres, jamais depuis une vidéo.** `StepTodosDialog` ne supprime que les tâches `origin: 'production'` : retirer une tâche du référentiel depuis une fiche l'enlèverait de toutes les vidéos, y compris celles où elle était cochée.
- **Une occurrence de dépense récurrente supprimée à la main revient.** La projection garde douze échéances d'avance sans mémoire de ce qu'on a effacé. `ExpensesPanel` le dit dans sa confirmation, et la vraie solution est d'arrêter la règle (`isActive: false`) ou de la borner (`endDate`). Corriger un montant se fait sur la règle : `reproject` réécrit le mois courant et les suivants, jamais les mois clos.
- **Les lignes futures sont hors des totaux, et le bloc le dit.** `UpcomingSection` liste ce qui est daté de demain à +3 mois (`UPCOMING_MONTHS`), sous le tableau de la période et en fond estompé. Les mélanger au tableau ferait gonfler les dépenses du mois en cours d'un trimestre d'URSSAF qui n'est pas encore tombé ; les ignorer ferait tomber ce même trimestre sans prévenir. La fenêtre démarre à **demain** : une dépense datée du jour est déjà comptée dans la période, la faire apparaître aussi ici la ferait lire deux fois.
- **« Dont X d'impôts » s'appuie sur l'identifiant fixe `impots`** (`TAX_CATEGORY_ID`), celui du seed et de la migration 2 — pas sur le libellé, qui casserait au premier renommage. Une autre catégorie fiscale (URSSAF, TVA) compte dans le total mais pas dans cette baseline ; le panneau déplié de la carte donne le détail par catégorie.
- **Les « vues du catalogue » sont une estimation, et l'écran le dit.** C'est `totals.views` moins les vues cumulées des vidéos sorties **pendant** la période. YouTube ne fournit les compteurs par vidéo qu'en **cumul depuis la sortie**, jamais jour par jour : la soustraction ne tombe juste que sur une période qui va jusqu'à aujourd'hui, d'où le plancher à zéro. Le tableau `catalogPerformance`, lui, est exact — ce sont des cumuls assumés comme tels.
- **Le trait d'aujourd'hui du Gantt est au MILIEU de sa cellule** (`todayOffset =
todayColumn * cell + cell / 2`), pas à son bord gauche. Au bord, il tombe exactement sur
  la frontière entre hier et aujourd'hui : on ne sait plus lequel des deux jours il
  désigne. Le centrage à l'ouverture s'appuie sur le même offset, sinon la vue s'ouvrirait
  décalée d'une demi-colonne.
- **Le chevron de repli d'une carte de file est au même endroit dans les deux vues** —
  dernier à droite. Le déplacer d'un bord à l'autre en repliant obligerait à le rechercher
  à chaque fois, sur le seul bouton qu'on utilise en rafale.
- **La colonne des titres du Gantt doit couvrir toute la hauteur de sa ligne.** Le
  `<Link>` collant portait bien `bg-card`, mais en tant qu'élément de flex centré il ne
  faisait que la hauteur de son texte : le trait d'aujourd'hui (`inset-y-0`) et les barres
  transparaissaient **au-dessus et en dessous** en défilant. `self-stretch` est la
  correction ; le filet de droite donne en prime un bord franc à la colonne.
- **L'ordre d'empilement du Gantt est explicite, du fond vers la surface** : barres (10),
  trait d'aujourd'hui (20, **par-dessus les barres**, 3 px), colonne des titres (30),
  en-tête des jours (40), son coin (50). Sous les barres, le trait disparaissait
  précisément sur les vidéos en cours. Les pastilles de créneau ont été **retirées** : un
  point par créneau sur une barre colorée ne se lisait pas, et le Gantt ne reçoit plus les
  créneaux. Ne jamais poser deux calques du Gantt au même niveau.
  **Ces z-index ne valent que dans le Gantt** : son conteneur de défilement porte `isolate`.
  Sans lui, ils entraient en concurrence avec ceux de l'application (en-tête collant et
  barre du bas en 30, voile du tiroir en 40) — les titres et la ligne des dates passaient
  par-dessus l'en-tête en faisant défiler la page, et les panneaux de survol des cartes du
  dessus passaient sous le Gantt. Même règle que `PlanningGrid`. Le conteneur défile aussi
  **verticalement** (`max-h-[min(70vh,44rem)]`) : c'est ce qui fait coller la ligne des
  dates une fois la liste dépliée — un `sticky` n'accroche qu'à l'ancêtre qui défile.
- **La largeur de la colonne des titres se mesure, elle ne se suppose pas.** Elle est plus
  étroite sur mobile (`w-36` contre `w-56`), sinon elle mangeait 224 px sur un écran de
  390 et il ne restait rien pour les barres. `TITLE_WIDTH` ne sert plus que de repli avant
  la première mesure : centrer sur la constante décalerait la vue de 80 px sur un téléphone.
- **`calc()` dans une valeur arbitraire Tailwind** : Tailwind v4 normalise bien
  `pb-[calc(var(--bottom-nav)+1rem)]` en insérant les espaces qu'exige CSS. Un style en
  ligne aurait en revanche battu le `lg:pb-6` qui annule cette réserve sur grand écran —
  c'est pour ça que la réserve passe par une classe et pas par `style`.
- **Sur mobile, le Gantt s'ouvre sur « 4 mois », sans descriptif, légende ni sélecteur de
  période** (`hidden lg:*`, zoom initial lu une fois par `isLargeScreen`) : ils repoussaient
  la grille sous le pli. **Le centrage sur aujourd'hui dépend aussi de `hasRows`** : les
  vidéos arrivent après le premier rendu, le conteneur n'existait pas encore, et l'effet ne
  se rejouait jamais — le Gantt restait collé deux mois dans le passé (surtout sur mobile,
  cache froid). `useLayoutEffect`, pour poser le défilement avant la première peinture.
- **Le planning s'ouvre centré sur aujourd'hui.** `ProductionGantt` pose `scrollLeft` au montage et à chaque changement de zoom, en retranchant la largeur de la colonne des titres (`TITLE_WIDTH`). Sans ça il s'ouvrait collé à sa borne gauche, sur des jours passés. Les fenêtres couvrent donc volontairement du passé (`before` : 14, 30 ou 60 jours) pour qu'on puisse reculer. La colonne des titres est `sticky left-0` : en défilant vers le futur, on doit continuer de savoir de quelle vidéo est la barre qu'on regarde.
- **Le badge de statut d'une carte de file est un menu, pas une étiquette**
  (`ProductionStatusMenu`). C'était un badge mort : on lisait « Idée » sur une vidéo qu'on
  venait de commencer, et la corriger demandait d'ouvrir la fiche, d'y trouver le
  formulaire, de changer un sélecteur et d'enregistrer — quatre gestes pour ce qui bouge le
  plus souvent sur une carte. « Terminée » y figure comme les autres mais **ne rattache
  aucune sortie** : c'est `PublishDialog`, depuis la fiche, qui relie la vidéo collectée
  (sans cocher aucune étape). L'entrée le dit ; l'interdire obligerait à passer par la
  fiche pour une correction de statut qui n'a rien à voir avec une publication.
- **Retirer une ligne de la pile du planning ne demande aucune confirmation.** Rien n'est
  détruit : la tâche reste à faire sur sa vidéo, elle n'est pas décochée, et l'y remettre
  est un geste. Un « es-tu sûr ? » sur une action qu'on répète en vidant une pile de trente
  lignes ne protège de rien. **Vider la pile entière**, en revanche, garde la sienne : ce
  n'est pas la même échelle, et c'est la seule qu'on ne peut pas défaire ligne à ligne.
- **Dans la file d'attente, le fond vert marque le travail EN COURS**
  (`production.status === 'in_progress'`), pas la prochaine vidéo. Celle-ci se repère à un
  anneau (`highlighted`). Le fond répondait avant à `nextId` : une seule carte surlignée ne
  disait pas où on en était sur toutes les autres, alors que c'est précisément ce qu'on
  cherche des yeux en ouvrant l'écran. `inProgress` est **dérivé du statut dans la carte**
  et non passé en prop : « en cours » est une propriété de la vidéo, pas une décision de
  l'écran qui l'affiche.
- **L'ordre de la barre latérale ne se règle plus** : il est porté par `NAV_SECTIONS` et
  fixe. Le réglage à deux flèches (`preferences.navOrder`, `orderedNav`) a été retiré en
  même temps que les familles ont été introduites — un ordre libre à plat n'a pas
  d'équivalent une fois les entrées groupées, et sortir un écran de sa famille le rendrait
  introuvable. Ne pas le réintroduire sans décider d'abord ce que « déplacer » veut dire
  entre deux rubriques. La liste vit dans `presentation/navigation.ts`, qui **n'exporte
  aucun composant** : la mettre dans `AppLayout.tsx` déclencherait
  `react-refresh/only-export-components`, même découpage que `videoMarkers.tsx`.
- **Un écran ajouté doit être rangé dans une famille**, sinon il n'apparaît nulle part :
  `NAV` est dérivé de `NAV_SECTIONS` et non l'inverse. C'est le contraire de l'ancien
  `orderedNav`, qui faisait fermer la marche aux entrées inconnues — il n'y a plus de
  liste de repli, et une entrée oubliée est une entrée absente.
- **Une entrée de menu peut être conditionnelle sans casser l'ordre fixe** : `withDiscord`
  et `withTikTok` (`navigation.ts`) insèrent leur entrée après Instagram **seulement si**
  un serveur/profil est configuré, sur le même modèle que `withExternalApps` — une
  fonction pure qui prend `NAV_SECTIONS` en entrée et rend des sections augmentées, jamais
  une seconde source de vérité. `AppLayout` les compose
  (`withTikTok(withDiscord(withExternalApps(externalApps), discordConfigured),
tiktokConfigured)`) : l'ordre de composition **compte** — `withTikTok` cherche d'abord
  une entrée Discord déjà posée pour s'insérer juste après elle, et ne retombe sur
  Instagram que si Discord est absent, ce qui donne Instagram → Discord → TikTok quand les
  deux sont configurés. Un écran dont la présence dépend d'une donnée suit ce patron
  plutôt que d'ajouter un `if` dans `NAV_SECTIONS`, qui doit rester une liste statique.
- **La barre du bas prend de un à cinq écrans réglables, et le tiroir les garde aussi.** En retirer
  un du tiroir sous prétexte qu'il est en bas ferait un trou dans le seul endroit qui liste
  tout.
- **Un composant plein écran avec ses propres z-index se pose en `isolate`.** L'en-tête
  collant de la grille du planning est en `z-40` : sans contexte d'empilement propre, il
  passait au-dessus de la barre d'application (`z-30`) et du voile du tiroir (`z-40`, plus
  tôt dans le DOM) — et sur Safari iOS, avalait le toucher sur le bouton du menu.
  `PlanningGrid` porte désormais `isolate` sur son conteneur de défilement.
- **La file d'attente a une vue compacte** (`preferences.compactQueue`) : une ligne par vidéo. Au-delà de cinq ou six vidéos en cours, la version détaillée oblige à faire défiler pour voir sa propre file. Le chevron d'une carte l'ouvre **à contre-courant du réglage global** (`exceptions`, un `Set` d'identifiants) : on veut souvent une file compacte _sauf_ la vidéo sur laquelle on travaille. Changer le réglage global vide les exceptions.
- **Les confettis sont maison** (`Confetti`, canvas, ~50 lignes, aucune dépendance) et ne se déclenchent qu'à la **publication** : c'est le seul moment de l'outil qui mérite d'être fêté, tout le reste est de la comptabilité et de la planification. Le canvas est `pointer-events-none` en position fixe — il recouvre l'écran sans jamais intercepter un clic — et se démonte tout seul.
- **Une vidéo supprimée sur YouTube disparaît des chiffres à la collecte suivante**, mais sa ligne reste en base (`deleted_at`). Les revenus et dépenses qui lui étaient rattachés gardent leur rattachement : l'argent a bien été gagné, même si la vidéo n'est plus en ligne. Conséquence à connaître : ces montants ne se lisent plus dans le tableau de performance, alors qu'ils comptent toujours dans les totaux de la période. C'est voulu — « ne plus être comptabilisée » porte sur la vidéo, pas sur l'euro.
- **La colonne « Plateforme » du tableau des revenus signale ce qui manque, pas ce qui est vide.** Un « À renseigner » en accent n'apparaît que sur les revenus de catégorie `affiliation` (identifiant fixe `AFFILIATE_CATEGORY_ID`) sans plateforme rattachée : AdSense, une sponso ou un produit reçu n'ont aucune raison d'en avoir une, et les marquer tous ferait une colonne d'avertissements qu'on cesserait de lire. Un compteur en tête donne le total à rattacher. La colonne entière disparaît tant qu'aucune plateforme n'existe — il n'y aurait rien à y renseigner.
- **Les identifiants fixes de catégorie vivent dans `domain/category/entities/Category.ts`**, des deux côtés (`ADSENSE_CATEGORY_ID`, `AFFILIATE_CATEGORY_ID`, `TAX_CATEGORY_ID`). Les règles qui doivent désigner _une_ catégorie précise s'y réfèrent : se fier au libellé casserait au premier renommage, qui est justement permis.
- **« Vues (période) » et « Vues (total) » ne mesurent pas la même chose.** La première vient de la différence de deux relevés datés (`video_stat_snapshots`), la seconde est le cumul depuis la sortie. Sur un catalogue, c'est l'écart entre les deux qui est l'information : une vidéo à 40 000 vues dont 30 sur le mois ne travaille plus, une à 4 000 dont 800 travaille encore. Le catalogue est d'ailleurs **trié sur la période** quand elle est connue, pas sur le cumul — sinon le classement ne bougerait jamais.
- **Les dépenses et revenus à venir sont dans le tableau, pas sous le tableau.** En tête, grisés, avec une icône de calendrier et une case pour les masquer. Ils **n'entrent jamais dans le total** affiché au-dessus, qui reste celui de la période — le sous-titre de la carte le répète, parce que c'est le genre de détail qui fait mal comprendre un chiffre.
- **Une vidéo à 0 % est repliée d'office** dans la file d'attente. Une carte détaillée sert à décider quoi faire ensuite : à 0 %, elle n'a ni étape cochée, ni créneau, ni argent à montrer. C'est un **défaut**, pas une règle : le chevron rouvre la carte, et le réglage global l'emporte dès qu'on y touche.
- **La carte de file affiche une FENÊTRE de travail, pas une échéance** (`DateRange`) : `startDate → plannedDate`, la flèche entre les deux. Les deux dates ensemble disent ce qu'aucune ne dit seule — la sortie donne l'échéance, le début dit s'il reste du temps devant ou si on est déjà dedans ; deux dates côte à côte sans flèche se liraient comme deux échéances. Le relatif (« dans 3 jours ») est **au survol** de chaque date et non dans le texte : il doublait la longueur de la ligne alors qu'on ne le lit que sur la vidéo qu'on s'apprête à attaquer — même parti pris que le détail de la barre de progression. La ligne disparaît entièrement quand aucune des deux dates n'est posée, enveloppe comprise, sinon le `gap` de la carte s'écarterait pour rien.
- **`days()` compare des jours de calendrier LOCAUX, jamais des heures écoulées.** Les deux bornes sont ramenées à minuit avant d'être soustraites. Soustraire l'instant présent d'une date à minuit UTC faisait basculer « aujourd'hui » en « hier » à partir de 22 h à Paris, l'écart réel dépassant alors la demi-journée que `Math.round` arbitre. Ce qu'on veut savoir est de combien de **nuits** la date est séparée d'aujourd'hui.
- **La barre de progression affiche le pourcentage, le détail est au survol.** Le pourcentage se compare d'une carte à l'autre ; le compte exact (« 18 sur 30 ») ne sert qu'à savoir combien il reste, ce qu'on ne demande que sur la vidéo qu'on s'apprête à attaquer.
- **L'en-tête n'a de hauteur que s'il porte la barre de filtres.** Sur les routes de `ROUTES_WITHOUT_FILTERS` (`/production`, `/shorts`, `/produits`, `/sponsors`, `/affiliations`, `/legal`, `/parametres`…), il perd son trait et son padding : un bandeau vide repoussait le contenu pour rien. Le bandeau du chronomètre, lui, porte une bordure **haut et bas** (`border-y`) parce qu'il peut se retrouver seul tout en haut — c'est même le cas le plus probable, `/production` étant l'écran sans filtres où un chronomètre tourne.
- **Les liens utiles s'intercalent entre la fiche société et les alertes**, avant le tableau à cocher : on ouvre le portail, on fait la démarche, on revient cocher la case juste en dessous. La carte **entière** est le lien (cible la plus large) et s'ouvre dans un **nouvel onglet** — une navigation ferait perdre l'année choisie et la position dans le tableau. Le bloc ne s'affiche pas du tout tant qu'aucun lien n'est configuré : un encart vide prendrait la place de ce qu'on vient réellement faire sur cet écran.
- **L'arrêt du chronomètre passe par `ManagePlanning`, pas par `TrackTime`.** L'arrêt ne
  fige pas seulement une durée : il pose ou recale un créneau, le publie dans l'agenda et
  replanifie la suite. La route `/api/production-time/:id/stop` délègue donc à `stopTimer`
  — un appel direct à `TrackTime.stop` laisserait le créneau en suggestion alors que le
  travail a eu lieu, ou ne laisserait aucune trace du tout.
- **Arrêter un chronomètre pose TOUJOURS son créneau et le publie dans l'agenda**, qu'il
  ait été lancé depuis le planning ou depuis une fiche de vidéo. Le second cas ne laissait
  rien derrière lui : il fallait aller cliquer « en faire un créneau » sur la fiche, un
  geste qu'on faisait systématiquement — donc qui n'avait pas à en être un. Seule
  condition : que le navigateur ait envoyé `startDate` / `startTime`. Comme toujours dans
  ce module, la publication dans l'agenda est **avalée en cas d'échec** : le temps passé
  est déjà enregistré, l'événement est du confort.
- **Ne jamais tirer une heure locale de `TimeEntry.startedAt`.** C'est un instant **UTC**
  (`new Date().toISOString()`), alors que `production_slots` stocke des heures locales sans
  fuseau. `slice(11, 16)` dessus donnait 12:00 pour 14:00 à Paris — le créneau se posait
  deux heures dans le passé. La règle du module s'applique **aussi** quand l'horodatage est
  produit par le serveur : l'heure locale vient du navigateur, toujours.
- **`production_slots.time_entry_id` sert deux fois** : la session créée à l'approbation,
  et celle démarrée depuis le créneau. Dans les deux cas il relie un créneau à son temps
  vécu — c'est ce qui a permis d'ajouter le chronomètre sur créneau sans migration.
- **Transformer une session en créneau ne crée aucune session.** La session existe déjà et
  c'est elle qui compte dans les totaux ; le créneau n'en est que la représentation dans le
  temps. Il naît `manual` **et** `done` — donc immobile, et occupant la place aux yeux du
  moteur, qui replanifie aussitôt ce qui se trouvait par-dessus. `time_entry_id` les relie,
  et `TimeEntryView.slotId` grise le bouton une fois le créneau posé.
- **`date` et `startTime` d'une conversion viennent du navigateur.** `startedAt` est un
  horodatage UTC et l'API tourne en UTC : en extraire l'heure côté serveur poserait le
  créneau deux heures trop tôt en été. Même règle que `nowMinutes` et `localToday`.
- **Approuver un créneau hérite de la sous-étape de la ligne de pile** (`planning_items.todoId`) :
  la session créée porte la même maille que ce qui avait été estimé, sans quoi on ne
  pourrait jamais comparer les deux.
- **La ligne « maintenant » et le jour courant ont leurs propres couleurs** (`--today`,
  `--now`), et non `--cash` / `--negative` qui portent déjà un sens comptable — un jour en
  bleu « cash » se lirait comme une information d'argent. Le trait traverse toute la
  largeur (situer l'heure sur les sept colonnes) et la pastille marque la seule colonne où
  « maintenant » a un sens. Il est rafraîchi toutes les 30 s : à la seconde, ce serait un
  rendu par seconde pour un pixel toutes les minutes.
- **L'heure visée est annoncée pendant tout le glissement**, à trois endroits : sur le
  bloc (elle prend la place du titre — sur un bloc d'un quart d'heure il n'y a qu'une
  ligne, et c'est l'heure qu'on veut y lire), dans la gouttière des heures, et par un trait
  en pointillés à la hauteur du début. Sans ça on déplace à l'aveugle : la grille n'a de
  repère qu'à l'heure pleine, et rien ne dit sur quel quart d'heure le bloc va retomber.
  Le déplacement est **borné à la grille visible** et non à la journée entière — sortir du
  cadre par un geste imprécis poserait un créneau à 3 h du matin.
- **Un créneau approuvé se corrige au clavier, jamais au doigt** (`SlotTimeDialog`). Il ne se glisse plus — il raconte du temps déjà passé, et le déplacer d'un geste réécrirait le passé par accident — mais on se trompe d'heure en confirmant (approuver à 18 h un montage fait le matin), et rien ne permettait de le rattraper. La modale ne change que **le jour et l'heure de début** : la durée est conservée, comme au glisser-déposer. Sur un créneau approuvé c'est d'ailleurs celle de la session de travail enregistrée, et la changer là les ferait diverger sans que le compteur de la vidéo bouge — le temps réellement passé se corrige sur la session, dans la fiche de la vidéo. Le créneau repart en `manual`, comme après un glissement : on vient de le poser à la main.
- **Chaque créneau porte un lien vers la fiche de sa vidéo**, approuvé ou non. C'est depuis un créneau qu'on veut le plus souvent y aller — relire le script avant de s'y mettre. Son `onPointerDown` est neutralisé comme celui des autres boutons du bloc : sans ça, le clic démarrerait un glissement au lieu de naviguer.
- **Le bloc en cours de glissement n'est jamais démonté.** Il reste dans sa colonne
  d'origine et se décale par un `translateX` d'un nombre entier de colonnes. Le rendre
  dans la colonne survolée le retirerait du DOM le temps d'un rendu, et `setPointerCapture`
  partirait avec lui : le geste s'interromprait exactement au franchissement d'une
  frontière entre deux jours — c'est-à-dire dès qu'on essaie de déplacer un créneau d'un
  jour à l'autre. C'est le bug qu'avait la première version.
- **Seul le bouton « Repositionner » réécrit la journée.** Tout le reste place en mode
  `incremental` : ce qui manque est posé, rien n'est déplacé. Ne jamais rebrancher un
  `mode: 'full'` sur une action automatique — c'est ce qui faisait réapparaître des créneaux
  à des heures déjà passées après une simple suppression.
- **Retirer une ligne de la pile ne replanifie rien**, et emporte ses créneaux **non
  approuvés** seulement. Les laisser afficherait du travail à faire pour une tâche qu'on
  vient de retirer ; emporter les approuvés effacerait du temps réellement passé.
- **L'ordre de la pile se déduit de la file de production**, jamais d'un rang propre.
- **Le planning ne déplace jamais un créneau approuvé ni un créneau posé à la main.** La
  règle vit dans un seul `DELETE` (`clearSuggestions` : `origin = 'planner' AND done = 0`)
  et elle est le contrat du module. Toute nouvelle écriture qui touche `production_slots`
  doit s'y ramener : un créneau approuvé raconte du temps déjà passé, un créneau manuel a
  été voulu là où il est.
- **Déplacer un créneau au doigt le rend immobile.** Le glisser-déposer envoie
  `origin: 'manual'`, sans quoi le prochain « Repositionner » annulerait le geste. Ce champ
  n'existe que dans `updateProductionSlotSchema` — s'il en disparaissait, zod le filtrerait
  en silence et le drag paraîtrait ne rien faire. C'est exactement le bug qui s'est produit
  la première fois.
- **Le replan efface avant de compter, jamais l'inverse.** Le reste à faire d'une ligne est
  `plannedMinutes − approvedMinutes − scheduledMinutes`, et `scheduledMinutes` n'a de sens
  qu'**après** l'effacement : il ne compte alors que les créneaux qui ont survécu (les
  manuels, et ceux des autres jours quand on ne réorganise qu'une colonne). Compter avant
  ferait poser une seconde fois des heures déjà planifiées.
- **Un replan complet balaie tout le passé non approuvé, y compris les créneaux MANUELS.**
  C'est la seule exception à « le moteur ne déplace jamais un créneau posé à la main », et
  elle est délibérée : cette règle protège une **intention**, or une intention passée qui
  n'a pas été tenue n'en est plus une — c'est du travail qui reste à faire, coincé à une
  date révolue. Le bouton ne nettoyait que les suggestions du moteur (`clearSuggestions`,
  `origin = 'planner'`) et laissait donc indéfiniment dans le passé tout créneau déplacé au
  doigt ou né d'un chronomètre abandonné — précisément ceux qu'on voulait voir revenir
  devant soi. `ManagePlanning.clearElapsed` s'en charge, avec quatre bornes : `done` est
  intouchable (c'est du temps vécu) ; il faut une **ligne de pile** (`item_id`), sans quoi
  le moteur n'aurait rien à reposer et la suppression serait une perte sèche — un
  « tournage samedi » ajouté depuis une fiche de vidéo ne bouge donc jamais ; un créneau
  lié à une **session de travail** est épargné (le chronomètre tourne peut-être, et
  `stopTimer` le retrouve par `time_entry_id`) ; et **écoulé veut dire entièrement
  écoulé** — un bloc de 14 h à 16 h n'est pas passé à 15 h, on est dedans, et un créneau
  sans horaire (« samedi ») ne l'est qu'au jour suivant. Réservé au mode `full` : réécrire
  l'agenda reste une décision.
- **Approuver n'est pas terminer, et l'API ne répond pas à la place de l'utilisateur.**
  `finished` est **obligatoire** dans le schéma zod. Un défaut ferait disparaître de la
  pile un travail à moitié fait, ou l'y laisserait pour toujours.
- **Approuver redimensionne le créneau sur le temps réellement passé.** Confirmer 30 minutes
  d'un bloc de 45 laisse un bloc de 30, et c'est cette durée qui est publiée dans l'agenda.
  Conséquence assumée : `unapprove` ne restaure pas la durée d'origine, qui n'est écrite
  nulle part — on la corrige à la main, ce qui est plus honnête que de réafficher une durée
  que personne n'a vécue.
- **Home Assistant sait créer un événement, pas le modifier ni le supprimer.** C'est la
  contrainte qui décide de toute l'architecture : les suggestions restent dans l'outil,
  seuls les créneaux approuvés partent dans l'agenda. Y publier des suggestions laisserait
  au premier replan une traînée d'événements fantômes qu'aucune API ne permet de retirer.
  Ne jamais « améliorer » ça sans vérifier que le core expose enfin une suppression.
- **La publication dans l'agenda ne peut pas faire échouer une approbation.** L'échec est
  avalé (`console.warn`) : le temps passé est déjà enregistré, et une instance domotique en
  train de redémarrer ne doit pas empêcher de cocher son travail. Même parti pris que
  `collectVideos`.
- **`calendar_uid` vaut « déjà poussé ».** Sa présence empêche de republier : sans lui, une
  réapprobation créerait un second événement, et rien ne permettrait de retirer le premier.
- **Les heures de l'agenda sont lues et écrites textuellement, jamais via un `Date`.**
  `2026-09-04T14:00:00+02:00` donne 14 h 00, et on renvoie `2026-09-04 14:00:00` sans
  décalage. L'API tourne en **UTC** dans un conteneur : recomposer l'heure avec l'horloge du
  serveur décalerait toute la journée de deux heures en été. Pour la même raison, `from` et
  `nowMinutes` viennent **du navigateur** (`localToday()`, `nowMinutes()`), jamais de
  `today()` côté API.
- **Les événements de journée entière n'occupent rien.** « Congés » couvrirait 24 h et
  rendrait la journée impossible à planifier, alors qu'il ne fait qu'étiqueter. Ils
  s'affichent en tête de colonne, hors de la grille horaire.
- **Une durée moyenne vide n'est pas zéro.** `default_minutes` à `null` fait retomber la
  tâche sur la durée de son étape, puis sur 60 minutes. Y écrire `0` ferait réserver zéro
  minute et le créneau ne serait jamais posé.
- **Cocher une tâche la retire de la pile, où qu'on le fasse.** La règle vit dans
  `ManageTodos`, à côté de celle qui coche l'étape : cocher depuis une fiche, depuis le
  planning ou par l'approbation d'un créneau doit avoir exactement le même effet. Décocher
  la remet dans la pile — **sans rendre les créneaux déjà posés**, qui racontent du temps
  passé et non du travail restant.
- **Retirer une ligne de la pile ne supprime pas ses créneaux** (`ON DELETE SET NULL` sur
  `item_id`), et supprimer un créneau ne retire pas la ligne de la pile — elle retrouvera
  une place au prochain replacement. C'est l'usage : « pas maintenant » n'est pas
  « jamais ».
- **Les créneaux suggérés apparaissent aussi dans l'écran Production** (prochains créneaux,
  charge de la semaine) : ce sont de vrais `production_slots`. C'est voulu — du
  travail planifié est du travail planifié, quelle que soit la main qui l'a posé.
- **Le planning fonctionne sans agenda.** Sans connexion, il place les créneaux dans les
  horaires de travail sans connaître les rendez-vous, et l'écran le dit. Sans **horaires**,
  en revanche, il n'a nulle part où poser : c'est le seul blocage réel, et le bandeau
  renvoie directement vers le réglage.
- **La swimlane des vidéos ne se déduit pas des créneaux.** Une vidéo peut avoir une
  période annoncée sans qu'aucune heure ne soit encore posée, et c'est précisément le cas
  qu'on veut voir en ouvrant l'écran. Elle est purement indicative : la fenêtre d'une vidéo
  se règle sur sa fiche, jamais en la glissant depuis le planning.
- **Poser un créneau à la main ne replanifie rien, et ne se refuse jamais.** On peut en
  poser plusieurs sur la même ligne de pile même si le compte de minutes est déjà bon :
  c'est le geste normal quand un montage s'étale sur trois soirées. La durée retombe alors
  sur `minBlockMinutes`.
- **La durée d'un bloc posé à la main est calculée des DEUX côtés** (`defaultSlotMinutes`,
  dupliquée) : le fantôme qui suit le curseur doit faire exactement la taille du créneau
  qui naîtra, sinon il saute de hauteur au relâchement. Le front envoie `minutes` plutôt
  que de laisser l'API recalculer — entre le début du geste et le lâcher, le reste à
  couvrir a pu changer.
- **Le redimensionnement ne touche que la fin du créneau**, et pas les approuvés. Ne pas y
  ajouter de poignée haute : déplacer le début est déjà ce que fait le glissement du bloc,
  et deux gestes pour le même résultat finiraient par se contredire.
- **Le pas de navigation du planning est le JOUR, dans les deux vues.** La fenêtre part du
  jour choisi et non du lundi : un pas de sept jours sur une semaine ISO rendait impossible
  de voir « les sept jours qui viennent » un mercredi. Ne pas y réintroduire d'alignement
  hebdomadaire sans réintroduire aussi un pas d'un jour, sinon les flèches redeviennent
  inopérantes six fois sur sept.
- **Vider la pile ne décoche rien et ne replanifie rien.** Les créneaux approuvés restent
  (du temps vécu), les suggestions partent avec leur ligne, et les tâches restent à faire
  sur leur vidéo. Réécrire l'agenda demeure la décision du seul bouton « Repositionner ».
- **« Reste à faire » sur un produit = reçu ET vidéo pas publiée.** C'est la pile à
  tourner, le cran de `productSortRank` entre un `received` avec et sans vidéo. Les colis
  pas encore reçus en sont **exclus** (ils attendent la marque, pas nous — carte
  « Attendus »). Ne jamais filtrer sur la seule réception : un colis reçu sans vidéo est
  précisément ce qu'il reste à tourner. Le filtre ignore la période, sinon un produit reçu
  il y a trois mois et jamais tourné disparaîtrait de la liste.
- **La collecte de commentaires ne réécrit JAMAIS un statut.** `upsertMany` n'inclut
  `status` ni dans ses colonnes insérées ni dans son `DO UPDATE` : c'est la seule chose
  qui empêche un commentaire écarté de remonter dans la file à chaque passage horaire. Une
  future catégorisation par IA devra poser son verdict ailleurs (une colonne de
  suggestion), jamais dans cette colonne-là.
- **Écarter n'est pas supprimer, et il n'y a pas de `DELETE`.** Supprimer la ligne ferait
  revenir le commentaire dans la file de tri à la collecte suivante — le statut `ignored`
  est précisément la mémoire de « déjà vu, déjà écarté ».
- **Un commentaire sans `videoId` n'est pas une anomalie.** La fenêtre de collecte des
  vidéos ne remonte qu'à la dernière connue moins sept jours, alors que les commentaires
  arrivent sur tout le catalogue. La jointure est un `LEFT JOIN`, l'écran affiche « Vidéo
  non collectée » avec le lien YouTube, et `linkVideos` rattrape le rattachement le jour
  où la sortie est enfin connue. Passer cette jointure en `JOIN` ferait disparaître ces
  commentaires de tous les écrans sans que rien ne le signale.
- **`allThreadsRelatedToChannelId` exige un identifiant de chaîne, même en OAuth.** Il n'y
  a pas d'équivalent `mine: true` sur les commentaires. Sur une chaîne jamais collectée,
  `externalId` est vide et la collecte répond une erreur explicite plutôt que de paginer
  dans le vide.
- **La collecte s'arrête à la première page entièrement connue.** L'ordre est
  antéchronologique : tout ce qui suit est déjà archivé. Ne jamais retirer ce garde-fou —
  sans lui, chaque passage horaire repaginerait tout le catalogue pour zéro nouveauté.
  Corollaire : une longue absence se rattrape tant qu'elle tient dans les 20 pages du
  plafond (2 000 commentaires), au-delà les plus anciens sont perdus. C'est moins grave
  que pour les stories Instagram, et volontairement moins protégé.
- **Le mur des commentaires ne se trie jamais par date.** L'ordre aléatoire est la
  fonctionnalité, pas une commodité : trié, il figerait les trois mêmes messages en haut
  de page et cesserait d'être lu au bout de deux visites. La graine vit dans un état pour
  que le mur ne se réorganise pas tout seul entre deux rendus — la remettre dans le rendu
  redistribuerait les cartes sous les yeux du lecteur.
- **Les propositions, elles, sont chronologiques.** Un mur se contemple, une liste de
  propositions se dépouille : on veut retrouver deux fois de suite la même ligne au même
  endroit, et un ordre aléatoire ferait relire trois fois la même idée en ratant les
  autres. Ne pas « harmoniser » les deux onglets.
- **Le compteur de l'onglet Commentaires est celui de la file de tri, pas le total.**
  C'est le seul chiffre qui appelle une action ; afficher les milliers de commentaires
  archivés n'en dirait rien.
- **Les commentaires n'arrivent qu'avec une collecte**, comme les vidéos. Sur une base qui
  n'a jamais collecté depuis la migration 23, les trois onglets sont vides — ce n'est pas
  une panne, et les écrans vides le disent.
- **Une piste de grille CSS a `min-width: auto` : elle s'élargit au contenu le plus long.**
  C'est ce qui faisait glisser `/production` sur le côté — un titre de vidéo, un intitulé
  de créneau ou une idée notée d'une traite élargissait la colonne au lieu d'être tronqué.
  `minmax(0,1fr)` borne la piste **déclarée**, `min-w-0` sur l'élément borne réellement les
  deux, et la colonne de droite (prochains créneaux, carnet d'idées) garde ses `20rem`.
  Toute nouvelle grille à colonne souple doit poser les deux.
- **`overflow-x-clip` sur `main` sous `lg` est un filet, pas une excuse.** Il empêche un
  débordement de décaler tout l'écran sur un téléphone, mais il **rogne** ce qui dépasse :
  un panneau ou une infobulle qui compte doit être borné par sa propre `max-width`. Il
  redevient `visible` à partir de `lg`, où les panneaux des `StatCard` débordent
  volontairement du conteneur.
- **Les actions d'un écran passent par `AppBarActions`, jamais par une prop remontée.**
  `AppLayout` monte l'`Outlet` et ne connaît pas l'écran affiché. Le conteneur d'arrivée est
  une **ref de callback** : un portail vise un nœud rendu, et un `useRef` ne provoque aucun
  rendu en se remplissant — le portail n'aurait jamais rien à viser.
- **`space-y-*` ne saute pas un enfant masqué par une CLASSE.** Son sélecteur est
  `:not([hidden]) ~ :not([hidden])` : il regarde l'attribut HTML `hidden`, pas
  `display: none`. Un en-tête en `hidden lg:flex` laisse donc une marge au-dessus de son
  voisin sur mobile. `flex flex-col gap-*` n'a pas ce défaut — un élément qui ne génère
  aucune boîte ne crée aucun `gap`. C'est le piège des interstices fantômes en vue mobile.
- **`env(safe-area-inset-*)` ne vaut quelque chose que grâce à `viewport-fit=cover`.** Le
  retirer du `<meta viewport>` remettrait la barre du bas au-dessus d'une bande insérée par
  iOS, et le `padding-top` de l'en-tête à zéro sous l'encoche. À l'inverse, le poser sans
  réserver l'espace ferait passer le contenu sous les deux.
- **Un montant masqué se met à ZÉRO dans un graphique, jamais en retrait.** Retirer une
  barre d'une pile dont le total reste affiché revient à l'annoncer par soustraction. La
  règle vaut dans les deux sens : `MoneyChart` retire la série **et** recalcule sa ligne
  et son total sur ce qui reste, `withMoney` masque les composantes **avant** de composer
  CA et bénéfice, et `DonutBreakdown` / `RankingBars` s'appuient sur le fait qu'une valeur
  nulle disparaît déjà de leur rendu. Toute nouvelle vue chiffrée doit se ramener à ça.
- **Une composante d'argent masquée entraîne les totaux, et l'utilisateur ne peut pas
  décocher.** C'est `resolveMasks` qui force `totals`, pas l'écran de réglages — une règle
  laissée à une case aurait fini décochée par curiosité, et le masquage n'aurait plus rien
  masqué. La case s'affiche cochée, désactivée, avec le motif à la place du sous-titre.
- **`revenueMaskKey` se fie aux identifiants fixes de catégorie, jamais aux libellés.**
  Renommer « Sponsors » est permis (c'est même pour ça que les identifiants existent) et ne
  doit pas démasquer les montants. Même règle que `TAX_CATEGORY_ID` et
  `AFFILIATE_CATEGORY_ID`, et `SPONSOR_CATEGORY_ID` a été ajouté côté front pour ça.
- **`manualCashCents` n'a pas de granularité plus fine côté API.** Affiliation, sponsos et
  autres revenus y sont déjà additionnés : il suffit qu'une des trois soit masquée pour que
  la somme le soit. Ne pas chercher à démêler ce que l'API a agrégé — c'est `manualCash`,
  la cible virtuelle du hook, qui porte cette règle, avec `cash` juste au-dessus.
- **La confidentialité passe par un contexte, pas par `usePreferences`.** Deux
  `useLocalStorage` montés côte à côte gardent chacun leur état : cocher une case dans les
  réglages n'aurait masqué que les réglages. C'est la même raison qui a donné son provider
  à `useFilters`, et les deux fichiers sont exemptés de
  `react-refresh/only-export-components` pour la même raison.
- **`buildPrivacy` est une fonction pure, hors de React, et doit le rester.** Le
  compilateur React refuse de mémoïser une valeur dont il ne peut pas suivre les fermetures
  (`react-hooks/preserve-manual-memoization`) : construire l'objet directement dans le
  `useMemo` du provider faisait échouer le lint. Un simple appel lui suffit.
- **Le masquage est un affichage, et l'écran de réglages le dit.** Rien n'est chiffré, rien
  ne change dans les réponses de l'API, et les montants restent lisibles dans l'onglet
  réseau. Ne jamais le présenter comme une protection : il protège d'un regard.
- **« — » l'emporte sur « ••• ».** Une vidéo pas encore mesurée, une story vue par moins de
  cinq comptes, une période sans relevé antérieur : ne pas savoir se dit **avant** de
  refuser de dire, sinon un masquage ferait passer une donnée manquante pour une donnée
  cachée, et on la chercherait dans les paramètres.
- **Ne jamais filtrer les alertes de l'aperçu par format.** `?format=` borne la file, les
  chiffres et les créneaux, mais les pastilles de **tous** les menus lisent les alertes de
  la même réponse. Les borner ferait disparaître la pastille des shorts dès qu'on ouvre
  l'écran des vidéos. Chaque écran garde les siennes par `productionFormat`.
- **La file ne se réordonne plus à la main : elle suit la sortie visée.** Ne pas
  réintroduire de flèches sans rebrancher aussi un ordre manuel côté API — le tri vit dans
  les deux `ORDER BY` (file de production et pile du planning), qui doivent rester
  identiques, sinon le planning travaillerait dans un autre ordre que celui affiché.
- **Le crayon d'une carte de file ouvre `ProductionDialog` sur place** (titre, format,
  chaîne, statut, dates, notes), dans les deux vues. `ProductionPage` garde l'**identifiant**
  édité et relit la vidéo dans la file rechargée, comme `StepTodosDialog`.
- **Un short se reconnaît à son icône, partout, et la même partout** (`FORMAT_ICONS`).
  Le planning mélange volontairement les deux formats : c'est la seule chose qui les y
  distingue. Ne pas inventer un second pictogramme pour un écran.
- **`/api/productions/:id/todos` est monté AVANT `/api/productions`** dans `server.ts` : un router de préfixe plus long doit passer en premier, sinon le plus court capte la requête et répond 404. Même vigilance que `/overview` déclaré avant `/:id`.
- **L'image de l'API est passée d'Alpine à Debian** (`node:24-bookworm-slim`) : Playwright
  ne fournit ses navigateurs que pour la glibc. Firefox est installé au build
  (`npx playwright install --with-deps firefox`, `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`),
  soit environ 500 Mo de plus ; `--build-arg INSTALL_BROWSERS=false` redonne une image
  légère où seules Amazon et Domadoo échouent. **Les imports de Playwright sont
  dynamiques** (`browser.ts`) : sans navigateur, l'API démarre quand même et la carte de la
  source dit quoi faire. En local : `npx playwright install firefox`.
- **Amazon et Domadoo sont du scraping, donc fragiles par nature.** Aucune API n'expose les
  gains d'un compte Partenaires ni l'espace d'affiliation Domadoo. Les sélecteurs sont repris
  de l'ancien outil ; un DOM modifié donne une erreur explicite sur la carte, et la dernière
  valeur reste publiée. Pour Amazon, la double authentification doit avoir l'**application**
  comme méthode par défaut (pas le SMS) et `AMAZON_SECRET_KEY` est la clé base32, pas un
  code à six chiffres.
- **Amazon a changé sa page de connexion (septembre 2026, connexion « unifiée »).** Le champ
  e-mail est devenu `#ap_email_login` (l'ancien `#ap_email` n'existe plus — c'était le
  `page.fill: Timeout … waiting for locator('#ap_email')`) et son bouton n'a plus
  d'identifiant. `AmazonScraper` accepte les deux noms et valide chaque étape par **Entrée**
  plutôt que par un bouton. Chaque attente passe par `visible()`, qui rapporte l'étape, le
  chemin et le titre de la page : c'est ce qui distingue un captcha d'un mot de passe refusé
  ou d'un nouveau remaniement. Ne jamais viser `input[name=password]` : la page de l'e-mail
  porte déjà un champ mot de passe caché (indice d'autoremplissage).
  **`/ax/claim/intent` (« Cet e-mail est nouveau pour nous ») veut dire qu'Amazon ne connaît
  pas l'identifiant envoyé** : ce n'est ni un captcha ni un blocage. L'erreur affiche
  l'identifiant masqué (`describeLogin` : initiale, domaine, longueur, guillemets) — des
  guillemets recopiés dans une variable Portainer y sont envoyés tels quels.
  Cas rencontré : un compte Partenaires rattaché à un **numéro de téléphone** et non à
  l'e-mail. `AMAZON_LOGIN` accepte les deux (`normalizeLogin` retire espaces, points et
  tirets d'un numéro ; un e-mail passe tel quel).
- **Jamais d'espace insécable littéral dans une source.** `no-irregular-whitespace` le
  refuse et il est invisible à la relecture — et un outil d'édition qui convertit ` `
  en caractère réel le réintroduit sans prévenir. `browser.ts` construit sa regex par
  `String.fromCharCode(0xa0, 0x202f)`.
- **Un compte Instagram sans jeton est un compte « profil public ».** `CollectInstagram.collectAll`
  le **saute** (sinon `collectOne` lèverait et couperait la boucle avant les comptes à
  stories), `GetInstagramOverview` dérive ses **publications** de la progression de
  `media_count` d'un relevé au suivant (planché à zéro, le premier relevé ne compte rien)
  **tant qu'il n'a aucune ligne `ig_media`** — dès qu'une publication est archivée (voies
  `api` / `searchapi`), ce sont les lignes qui comptent, sinon chaque post compterait deux
  fois. C'était le « Publications reste à 0 » : un seul relevé, donc aucune différence. Ni stories, ni portée : l'écran reste à zéro là-dessus,
  c'est attendu. Au-delà de 10 000 abonnés, le repli par la page donne des chiffres
  arrondis : la courbe monte alors par paliers.
- **`?key=` finit dans les journaux de nginx.** Il existe pour les clients qui ne savent pas
  poser d'en-tête ; Home Assistant sait (`headers:` du capteur `rest`), et l'écran propose
  l'en-tête.
- **L'aperçu « Données publiées » de Paramètres → API suit la confidentialité**
  (`PREVIEW_MASKS`) : un bloc JSON brut contournerait tous les masques, qui ne s'appliquent
  qu'à ce que l'outil affiche lui-même.

## PWA

L'application s'installe sur l'écran d'accueil et se lance sans barre d'adresse. Le
**manifeste est servi par l'API** (`/api/branding/manifest`, voir le domaine `branding`) :
il porte le nom et le logo réglés dans l'app. Le reste vit dans `apps/web/public/` (donc
copié tel quel dans `dist` par Vite) :

| Fichier                  | Rôle                                         |
| ------------------------ | -------------------------------------------- |
| `sw.js`                  | Service worker, écrit à la main              |
| `icon-*.png`, `favicon*` | Le jeu d'icônes, dérivé d'un seul PNG source |

### Les icônes

Les icônes **par défaut** (sans logo personnalisé) sont toutes rendues depuis
**`public/logo.svg`** (style Vibe Design : carré arrondi `#05080d`, écran de lecture et
courbe en traits `#5fd4ff` / `#e8f6ff` ; le tableau de bord Glance pointe sur
`/logo.svg`), par un rendu Playwright ponctuel — il n'y a pas de chaîne de génération dans
le build. Le manifeste (`buildManifest`) est en `#05080d`. Toutes les adresses de ces
icônes portent `?v=` + `DEFAULT_ICONS_VERSION` (voir le domaine `branding`) ; nginx sert
`/logo.svg` en `no-cache` pour Glance, qui le demande sans version.

| Fichier                 | Taille  | Fond                              | Pour qui                                 |
| ----------------------- | ------- | --------------------------------- | ---------------------------------------- |
| `favicon.ico`           | 16→48   | carré arrondi                     | onglet, vieux navigateurs                |
| `favicon-16/32.png`     | 16, 32  | carré arrondi                     | onglet, navigateurs modernes             |
| `icon-192/512.png`      | 192,512 | carré arrondi                     | manifeste, `purpose: any`                |
| `icon-maskable-512.png` | 512     | **`#05080d` plein**, sujet à 66 % | manifeste, `purpose: maskable` (Android) |
| `apple-touch-icon.png`  | 180     | **`#05080d` plein**               | écran d'accueil iOS                      |

Deux pièges, d'où les fonds pleins :

- **iOS ignore la transparence** et la compose sur du noir : sans fond opaque, l'icône
  d'écran d'accueil sort sur un carré noir. Elle est enregistrée en **RGB**, sans canal
  alpha, pour qu'il n'y ait aucune ambiguïté.
- **Une icône `maskable` est rognée** par Android selon la forme du lanceur (cercle,
  carré arrondi, squircle Samsung). Le sujet occupe donc **60 %** du canevas, ce qui le
  garde dans la zone de sécurité quelle que soit la découpe. Une icône transparente
  déclarée `maskable` se retrouverait, elle, sur un fond noir généré par le système.

iOS ne lit pas le manifeste pour l'icône : `apple-touch-icon` et les
`apple-mobile-web-app-*` de `index.html` sont **obligatoires** en plus, pas redondants.

### Le service worker

Écrit à la main plutôt qu'avec `vite-plugin-pwa` / Workbox, même parti pris que le Gantt
ou les confettis : le besoin tient en cinquante lignes, contre une dépendance de build et
un fichier généré de plus à déboguer.

**Aucune liste d'assets à précacher n'est figée** — c'est ce qui rend d'habitude un
service worker maison fragile, les fichiers de `dist/assets/` changeant de hash à chaque
build. La stratégie se déduit du type de requête :

| Requête               | Stratégie              | Pourquoi                                                               |
| --------------------- | ---------------------- | ---------------------------------------------------------------------- |
| Navigation            | réseau, cache en repli | en ligne, toujours le dernier `index.html`                             |
| `/assets/*`           | cache d'abord          | le hash est dans le nom, le contenu ne change jamais                   |
| Icônes, manifeste     | cache d'abord          | ils changent une fois par an                                           |
| `/api/*`              | **jamais de cache**    | un CA périmé affiché comme à jour fait plus de dégâts qu'un écran vide |
| Toute requête non-GET | ignorée                | mettre un POST en cache casse l'application en silence                 |

`skipWaiting()` + `clients.claim()` : la nouvelle version prend la main immédiatement,
sans quoi un correctif attendrait la fermeture de tous les onglets.

**Hors ligne, l'application se lance mais les écrans restent vides** : les données
viennent de l'API. C'est voulu.

`registerServiceWorker()` (appelé depuis `main.tsx`) **ne s'enregistre qu'en production**
(`import.meta.env.PROD`) : en développement, un service worker intercalé devant Vite sert
des modules périmés et fait passer le rechargement à chaud pour cassé. L'échec est avalé —
un contexte non sécurisé ou une navigation privée ne doit pas empêcher l'app de démarrer.

### Ce que nginx doit garantir

`nginx.conf` porte les règles sans lesquelles la PWA se met à jour mal ou pas du tout :

- `location = /sw.js`, `= /index.html` → `no-cache, must-revalidate`. Un service worker
  figé par un cache HTTP d'un an rendrait l'application impossible à mettre à jour sans
  vider le navigateur à la main. (Le manifeste, servi par l'API, pose lui-même son
  `no-cache` et son type `application/manifest+json`.)
- `location ^~ /api/` : sans le `^~`, la règle en expression régulière des icônes
  (`\.(png|ico)$`) passe **avant** un simple préfixe, et une image demandée à l'API serait
  cherchée sur le disque. Les icônes de l'API n'ont de toute façon pas d'extension.

  **Jamais de bloc `types` au niveau `server`.** La directive `types` _remplace_ la
  table MIME héritée du contexte `http` (`include mime.types`) au lieu de la compléter :
  plus de `text/html`, plus de `text/css`, plus d'`application/javascript`. Tout part en
  `application/octet-stream` et le navigateur **télécharge la page** au lieu de
  l'afficher. L'erreur a été commise une fois : elle rend le site entièrement
  inaccessible, et rien ne la signale — nginx répond 200 sur tout.

- `location ^~ /assets/` (et non `location /assets/`) : le `^~` fait passer ce préfixe
  **avant** la règle en expression régulière des icônes, qui sinon retirerait leur cache
  d'un an aux PNG hachés.

Le thème de la barre système suit le thème réel via deux `<meta name="theme-color">` à
`media` distinct ; le manifeste, lui, ne peut en porter qu'une seule (celle du thème
clair, celui par défaut).

## Déploiement

Images publiées sur GHCR par `.github/workflows/release.yml` :
`ghcr.io/aymericlefeyer/aylabs-creator-studio-api` et `-web`.

| Déclencheur          | Tags d'image produits              |
| -------------------- | ---------------------------------- |
| push sur `main`      | `latest` + `main-sha-<court>`      |
| tag `v1.2.3`         | `1.2.3`, `1.2`, `latest`           |
| déclenchement manuel | le tag saisi (`latest` par défaut) |

`release.yml` appelle `ci.yml` (`workflow_call`) en job `check` avant de builder : **aucune image n'est publiée si le typage, le lint, le format ou le build échouent**. C'est pour ça que `ci.yml` ne se déclenche plus sur `push: main` — sinon les vérifications tourneraient deux fois pour un même commit. Un `concurrency` annule la build précédente encore en cours sur la même ref, pour que deux pushes rapprochés ne se disputent pas le tag `latest`.

Sur le VPS, stack Portainer à partir de `docker-compose.yml`. Variables : `YOUTUBE_API_KEY`, `GCP_CLIENT_ID`, `GCP_CLIENT_SECRET`, `WEB_PORT`, `TAG`, `PUBLIC_URL` (adresse publique, pour les liens rendus par le MCP), `OPENAI_API_KEY` (facultative, les miniatures), `OPENAI_ASSISTANT_API_KEY` (facultative, l'assistant IA ; sinon la clé des miniatures sert aux deux), `OPENAI_ADMIN_KEY` (facultative, lit la dépense réelle d'OpenAI), `PUBLISH_S3_ENDPOINT` / `PUBLISH_S3_BUCKET` / `PUBLISH_S3_ACCESS_KEY_ID` / `PUBLISH_S3_SECRET_ACCESS_KEY` / `PUBLISH_S3_REGION` (défaut `auto`) (facultatives : le stockage éphémère des Reels, bucket R2 **privé** avec une règle d'expiration d'un jour sur `publish/`), `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` / `TIKTOK_REDIRECT_URI` (facultatives : l'app TikTok sandbox, publication depuis Production → Shorts), `MONEY_URL` (facultative : adresse de Money pour l'onglet Banque du chiffre d'affaires, défaut `http://192.168.68.87:3310`, aucun jeton), `FINEPRINT_URL` / `FINEPRINT_API_KEY` (facultatives : le TL;DR du contrat d'une sponso, lu dans Fine Print), **`SECRETS_KEY`** (chiffre les secrets saisis dans Paramètres → API, 16 caractères minimum — la perdre ou la changer oblige à les ressaisir), et facultativement les identifiants de l'export (`AMAZON_*`, `DOMADOO_*`, `DISCORD_SERVER_CODE`, `TIKTOK_USERNAME`), qui l'emportent sur l'écran, ainsi que `TODO_BASE_URL` / `TODO_API_KEY` (l'app Todo affichée dans le planning, et où le studio pose ses tâches de sortie et de légal ; `APP_TIMEZONE`, défaut `Europe/Paris`, décide du jour de ces tâches — **le conteneur de l'API doit pouvoir joindre Todo**, qui vit sur le homelab derrière VPN). Facultatifs pour la boîte mail : `MAIL_PASSWORD`, `MAIL_CRON` (défaut `*/5 * * * *`) et `ANTHROPIC_API_KEY` (l'assistant), qui l'emportent sur Paramètres → Admin → Mails. Le volume `creator-studio-data` porte la base — **ne pas le supprimer entre deux déploiements**.

Home Assistant lit l'export par nginx, sur le même port que le front : `http://<vps>:${WEB_PORT}/api/export`, avec `Authorization: Bearer acs_…`. Rien de plus à exposer. Le MCP passe par le même chemin : `claude mcp add --transport http aylabs-studio https://<studio>/api/mcp --header "Authorization: Bearer acs_…"`.

Build local des images : `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build`.
