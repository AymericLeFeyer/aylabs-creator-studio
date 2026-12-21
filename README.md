<div align="center">

<img src="apps/web/public/logo.svg" alt="" width="72" />

# AyLabs Creator Studio

**La régie d’une chaîne YouTube, de l’idée au virement.**<br/>
Vues, abonnés et argent gagné sur plusieurs chaînes ; vidéos en production, planning, mails des marques, sponsos et produits reçus.

[![Release](https://github.com/AymericLeFeyer/aylabs-creator-studio/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/AymericLeFeyer/aylabs-creator-studio/actions/workflows/release.yml)
![Node ≥ 24](https://img.shields.io/badge/node-%E2%89%A5%2024-417e38?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-2b4593?logo=typescript&logoColor=white)
![Auto-hébergé](https://img.shields.io/badge/auto--h%C3%A9berg%C3%A9-SQLite%20%2B%20Docker-2f7a4d?logo=docker&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.9.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

<br/>

<img src=".github/assets/dashboard-dark.png" alt="Tableau de bord : vues, abonnés gagnés, chiffre d’affaires et bénéfices sur 90 jours, audience et chiffre d’affaires par semaine" width="900" />

</div>

> Toutes les captures sont faites sur une base de démonstration : chaînes, montants, mails et contacts sont inventés.

## Ce que ça fait

<table>
<tr>
<td width="50%" valign="top">

### 📈 Le tableau de bord

Vues, abonnés gagnés, chiffre d’affaires et bénéfices sur la période choisie (de 7 jours à « Tout », par jour, semaine ou mois), chaîne par chaîne ou cumulés. Les blocs se choisissent et se rangent (« Modifier ») et suivent sur tous les appareils.

</td>
<td width="50%" valign="top">

### 💰 Revenus et dépenses

AdSense, affiliation, sponsos, produits offerts, impôts, matériel… chaque catégorie avec sa couleur. Bascule **CA ↔ Bénéfices**, distinction **encaissé / en nature**, et un repère à chaque sortie de vidéo sur le graphique, avec son titre au survol.

</td>
</tr>
<tr>
<td valign="top">

### 🎬 La production

Chaque vidéo a sa fiche : étapes (écriture, tournage, montage, miniature, publication), script dans un éditeur riche avec des blocs réutilisables, publication, miniatures, temps passé, produits et sponsos liés. Le planning pose les créneaux dans tes horaires de travail.

</td>
<td valign="top">

### ✉️ Mails, marques et sponsos

La boîte mail (IMAP/SMTP ou Gmail) rattache chaque fil à une marque ou à une vidéo. La Secrétaire du QG AyLabs (IA locale du Mac, aucun mail ne part dans le cloud) résume un fil, pré-remplit une réponse, la traduit ou propose une relance — rien ne part sans ton clic. Une sponso payée ou un produit reçu alimente les revenus tout seul.

</td>
</tr>
</table>

Le menu range les pages par famille : **Production** (planning, vidéos, verticaux, directs, miniatures), **Admin** (mails, marques, légal), **Audience** (YouTube, Instagram, commentaires) et **Revenus** (chiffre d’affaires, produits, sponsors, affiliations). Les pastilles comptent ce qui attend une action.

## En images

<table>
<tr>
<td width="50%"><img src=".github/assets/planning.png" alt="Planning de la semaine : les vidéos en cours en haut, les créneaux de miniature, tournage, montage et publication dans les horaires de travail" /></td>
<td width="50%"><img src=".github/assets/fiche-video-script.png" alt="Fiche d’une vidéo : étapes cochées, progression, et le script dans l’éditeur riche" /></td>
</tr>
<tr>
<td><img src=".github/assets/mails-assistant-ia.png" alt="Mails : un fil rattaché à une marque, et une réponse pré-remplie par l’assistant IA" /></td>
<td><img src=".github/assets/chiffre-affaires.png" alt="Chiffre d’affaires : CA, bénéfices, dépenses, produits reçus ; revenus par semaine et par catégorie ; marques et sponsors qui rapportent le plus" /></td>
</tr>
<tr>
<td><img src=".github/assets/sponsors.png" alt="Sponsors : alertes, paiements en attente, sponsos à encaisser et la liste avec leur vidéo" /></td>
<td><img src=".github/assets/produits.png" alt="Produits : produits attendus, en retard ou reçus, avec leur valeur et la vidéo prévue" /></td>
</tr>
<tr>
<td><img src=".github/assets/graphique-infobulle.png" alt="Infobulle d’un graphique : le chiffre d’affaires de la semaine par catégorie et les vidéos publiées" /></td>
<td><img src=".github/assets/dashboard-light.png" alt="Tableau de bord en thème clair" /></td>
</tr>
</table>

<p align="center">
<img src=".github/assets/menu.png" alt="Menu latéral : les pages rangées sous les sous-titres Production, Admin, Audience et Revenus" width="180" />
&nbsp;&nbsp;&nbsp;&nbsp;
<img src=".github/assets/mobile.png" alt="Tableau de bord sur téléphone, avec la navigation en bas de l’écran" width="300" />
</p>

Thème sombre, clair ou celui du système ; sur téléphone, la navigation passe en bas de l’écran.

## Démarrage

Prérequis : **Node 24+** (l’API s’appuie sur `node:sqlite` et l’exécution native de TypeScript).

```bash
git clone https://github.com/AymericLeFeyer/aylabs-creator-studio.git
cd aylabs-creator-studio
npm install
npm run dev
```

- Front : http://localhost:5173
- API : http://localhost:3001

L’application démarre sans aucune clé API : ajoute une chaîne en mode **Manuelle** et saisis tes chiffres. Les clés ne servent qu’à automatiser la collecte ; pour en déclarer, crée un fichier `.env` à la racine, lu par l’API (voir [Configuration](#configuration)).

## Modes de collecte

Chaque chaîne choisit son mode, indépendamment des autres.

| Mode         | Ce qu’il faut                                                      | Ce que tu obtiens                                                                              |
| ------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| **Publique** | `YOUTUBE_API_KEY`                                                  | Abonnés, vues totales, nombre de vidéos. Aucun revenu. Fonctionne sur n’importe quelle chaîne. |
| **OAuth**    | `GCP_CLIENT_ID`, `GCP_CLIENT_SECRET` + un refresh token par chaîne | Historique **jour par jour** et revenus AdSense. Uniquement pour tes propres chaînes.          |
| **Manuelle** | rien                                                               | Tout est saisi à la main.                                                                      |

### Clé API YouTube (mode Publique)

1. [Google Cloud Console](https://console.cloud.google.com) → nouveau projet
2. Activer **YouTube Data API v3**
3. Identifiants → Créer → Clé API → la coller dans `YOUTUBE_API_KEY`

### OAuth (mode OAuth)

Même procédure que [YouTube-Money-Exporter](https://github.com/AymericLeFeyer/YouTube-Money-Exporter) :

1. Activer **YouTube Analytics API** et **YouTube Data API v3**
2. Créer des identifiants OAuth (**application Web**) → `GCP_CLIENT_ID` / `GCP_CLIENT_SECRET`, et ajouter `https://developers.google.com/oauthplayground` aux **URI de redirection autorisés**
3. Sur [OAuth Playground](https://developers.google.com/oauthplayground/), ouvrir l’engrenage ⚙ et cocher **« Use your own OAuth credentials »** puis y coller le même client ID / client secret — sans ça, le refresh token appartient au client de Google et l’API répond `unauthorized_client`. Récupérer ensuite un **refresh token** avec les scopes :
   - `https://www.googleapis.com/auth/yt-analytics.readonly`
   - `https://www.googleapis.com/auth/yt-analytics-monetary.readonly` ← indispensable pour les revenus
   - `https://www.googleapis.com/auth/youtube.readonly`
4. Coller le refresh token dans le formulaire de la chaîne (il reste côté serveur, jamais renvoyé au navigateur)

À la première collecte, **deux ans d’historique** sont rattrapés d’un coup : le graphique est utilisable immédiatement. Les **sorties de vidéo** sont enregistrées au même moment, à partir de la playlist d’uploads de la chaîne : elles servent de repères sur le graphique d’argent, avec une case pour les masquer.

## Comment l’argent est calculé

Les catégories sont **communes aux revenus et aux dépenses**. Chacune déclare ce à quoi elle sert :

- **Revenus** : Affiliation, Sponsors, Produits… utilisable seulement à l’entrée.
- **Dépenses** : Impôts, Matériel, Abonnements… utilisable seulement à la sortie.
- **Les deux** : pour ce qui rentre et sort sous le même nom (du matériel revendu, par exemple).

Chaque catégorie de revenu a en plus une **nature** :

- **Encaissé** (`cash`) : l’argent arrive sur ton compte — AdSense, affiliation, sponsors.
- **En nature** (`in_kind`) : produits offerts que tu valorises en euros. Ça compte dans ce que tu as gagné, mais ce n’est pas du cash.

```
Chiffre d'affaires = AdSense + revenus encaissés + (en nature, si la case est cochée)
Bénéfices          = Chiffre d'affaires − dépenses
```

L’interrupteur **CA / Bénéfices** et la case **Produits reçus** (avantages en nature) sont en haut des pages d’argent. Les dépenses se saisissent dans l’onglet dédié (montants positifs, la soustraction est faite par le calcul). Une sponso passée à **Payée** et un produit passé à **Reçu** créent eux-mêmes leur revenu : pas de double saisie, pas de double comptage.

> Les revenus AdSense viennent de YouTube Analytics et ne se saisissent pas à la main : la catégorie est verrouillée pour éviter de compter deux fois le même euro.

## Assistant IA

Tout se règle dans **Paramètres → API → Assistant IA** : deux fournisseurs, **Claude (Anthropic)** et **GPT (OpenAI)**, chacun avec sa clé, son modèle et son suivi de crédits.

Un **fournisseur par défaut** répond à toutes les tâches, et chaque tâche peut être confiée à l’autre : script, titres, tags et description des fiches vidéo, rédaction de mails, analyse (résumés, vérification des dates). Un fournisseur sans clé ne peut pas être choisi ; si la clé d’un fournisseur choisi disparaît, c’est le défaut qui répond. Un fournisseur que tu n’utilises pas se **désactive** d’un interrupteur : il disparaît des choix, ses clés sont conservées (et pour OpenAI, les miniatures s’arrêtent avec lui). Les installations existantes démarrent avec Anthropic et retrouvent leurs réglages.

Saisis les clés à l’écran si `SECRETS_KEY` est configurée côté serveur (16 caractères minimum). Tu peux aussi déclarer `ANTHROPIC_API_KEY` ou `OPENAI_ASSISTANT_API_KEY` dans `.env` ou dans la stack.

**OpenAI : une seule clé pour le texte et les miniatures.** Sans clé propre à l’assistant, la clé des miniatures (`OPENAI_API_KEY`) est réutilisée, et inversement. Le modèle d’image et la qualité se règlent dans la même carte. Les appels sont facturés par le compte API OpenAI.

**Voir la dépense réelle d’OpenAI.** OpenAI ne fournit aucun solde par l’API. Avec une clé **admin** (`OPENAI_ADMIN_KEY`, ou saisie dans la carte OpenAI), le studio lit la dépense de l’organisation et en déduit ce qu’il reste du solde que tu as noté. Sans elle, il estime à partir de ce qu’il consomme lui-même.

## Mails

La boîte se configure dans **Paramètres → Admin → Mails** : IMAP/SMTP avec mot de passe (`MAIL_PASSWORD` l’emporte sur l’écran), ou Gmail par OAuth. Le relevé suit `MAIL_CRON` (toutes les 5 minutes par défaut). Avec la Secrétaire du QG branchée (`QG_URL`, `QG_AGENT_TOKEN` = `AGENT_TOKEN` du QG), un fil se résume, une réponse se pré-remplit (« Intéressé », « Pas intéressé », « Voici mes tarifs »…) dans la langue de l’interlocuteur, se traduit ou s’ajuste ; le brouillon reste à toi jusqu’à « Envoyer… ».

### Connecter Gmail avec OAuth

Cette option relie Gmail à une instance personnelle sur un NAS. Le retour OAuth se fait dans l’outil officiel de Google, ce qui permet de garder le Studio sur le réseau local.

1. Dans [Google Cloud](https://console.cloud.google.com/auth/overview), crée ou sélectionne ton projet. Configure Google Auth Platform. Pour un projet externe en mode **Test**, ajoute l’adresse Gmail concernée parmi les utilisateurs de test.
2. Dans **Clients**, crée un client OAuth de type **Application Web** avec `https://developers.google.com/oauthplayground` dans **URI de redirection autorisés**.
3. Dans [OAuth Playground](https://developers.google.com/oauthplayground/), ouvre l’engrenage, coche **Use your own OAuth credentials** et renseigne l’identifiant et le secret de ce client. Entre `https://mail.google.com/` comme scope, puis clique sur **Authorize APIs**. Autorise la boîte que tu veux relier au Studio.
4. Clique sur **Exchange authorization code for tokens** et copie le **Refresh token**. Dans **Paramètres → Mails → Gmail (OAuth)**, renseigne l’adresse Gmail, le client OAuth, son secret et le jeton de renouvellement. Clique sur **Enregistrer**, puis sur **Tester la connexion**. La `SECRETS_KEY` du serveur chiffre le tout en base.

En mode **Test**, Google fait expirer cette autorisation au bout de sept jours. Un déploiement durable dépend du statut de ton projet et des règles Google applicables au compte. [Règles de publication](https://support.google.com/cloud/answer/15549945) · [Usage personnel](https://support.google.com/cloud/answer/13464323).

## Configuration

Toutes les variables sont facultatives. En local, elles se déclarent dans un `.env` à la racine ; en production, dans la stack (`docker-compose.yml` les liste toutes).

| Variable                                                                                               | Défaut                                 | Rôle                                                                                           |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `PORT`                                                                                                 | `3001`                                 | Port de l’API                                                                                  |
| `DATABASE_PATH`                                                                                        | `./data/creator-studio.db`             | Fichier SQLite                                                                                 |
| `YOUTUBE_API_KEY`                                                                                      | —                                      | Chaînes publiques                                                                              |
| `GCP_CLIENT_ID`, `GCP_CLIENT_SECRET`                                                                   | —                                      | Chaînes OAuth                                                                                  |
| `COLLECT_CRON`                                                                                         | `0 * * * *`                            | Fréquence de collecte                                                                          |
| `COLLECT_AT_STARTUP`                                                                                   | `false`                                | Collecter au démarrage                                                                         |
| `BACKFILL_DAYS`                                                                                        | `730`                                  | Profondeur du rattrapage initial                                                               |
| `CORS_ORIGINS`                                                                                         | `http://localhost:5173`                | Origines autorisées (`*` pour tout)                                                            |
| `SECRETS_KEY`                                                                                          | —                                      | Chiffre les secrets saisis à l’écran (16 caractères minimum)                                   |
| `APP_TIMEZONE`                                                                                         | `Europe/Paris`                         | Fuseau des écritures faites sans navigateur (le conteneur tourne en UTC)                       |
| `PUBLIC_URL`                                                                                           | —                                      | Adresse publique du studio (liens du MCP, retour OAuth TikTok)                                 |
| `MAIL_PASSWORD`                                                                                        | —                                      | Mot de passe de la boîte mail (l’emporte sur l’écran)                                          |
| `MAIL_CRON`                                                                                            | `*/5 * * * *`                          | Rythme du relevé de la boîte mail                                                              |
| `ANTHROPIC_API_KEY`, `OPENAI_ASSISTANT_API_KEY`                                                        | —                                      | Clés de l’assistant IA                                                                         |
| `OPENAI_API_KEY`                                                                                       | —                                      | Miniatures (et assistant OpenAI sans clé propre)                                               |
| `OPENAI_ADMIN_KEY`                                                                                     | —                                      | Lecture de la dépense réelle OpenAI                                                            |
| `PUBLISH_S3_ENDPOINT`, `PUBLISH_S3_BUCKET`, `PUBLISH_S3_ACCESS_KEY_ID`, `PUBLISH_S3_SECRET_ACCESS_KEY` | —                                      | Stockage éphémère (Cloudflare R2 par défaut) des Reels et couvertures publiés depuis le studio |
| `PUBLISH_S3_REGION`                                                                                    | `auto`                                 | Région du stockage S3                                                                          |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`                                                            | —                                      | Publication TikTok (Login Kit + Content Posting API)                                           |
| `TIKTOK_REDIRECT_URI`                                                                                  | `PUBLIC_URL/api/tiktok/oauth/callback` | Retour OAuth TikTok, en https, déclaré tel quel dans le portail TikTok                         |
| `FINEPRINT_URL`, `FINEPRINT_API_KEY`                                                                   | —                                      | Résumé du contrat d’une sponso sur la fiche de la vidéo                                        |
| `TODO_BASE_URL`, `TODO_API_KEY`                                                                        | —                                      | L’app Todo affichée dans le planning                                                           |
| `AMAZON_*`, `DOMADOO_*`, `DISCORD_*`, `INSTAGRAM_USERNAME`, `SEARCH_API_APIKEY`                        | —                                      | Identifiants des sources de l’export ; ils l’emportent sur ce qui est saisi à l’écran          |
| `WEB_PORT`, `TAG`                                                                                      | `8080`, `latest`                       | Docker uniquement : port du front et tag des images                                            |

## Déploiement (Docker)

GitHub Actions publie les images de l’API, du front et du pont Proton Mail sur GHCR à chaque push sur `main`, à chaque tag `v*` ou à la demande, une fois les vérifications de la CI passées (typage, lint, tests, format, build, démarrage de l’API) :

```bash
git tag v1.0.0 && git push origin v1.0.0
```

Sur le serveur, crée une stack depuis ce dépôt (`docker-compose.yml`) et renseigne les variables. Le front est servi par nginx sur `WEB_PORT` (8080 par défaut) et proxifie `/api` vers le conteneur de l’API — aucun CORS à configurer.

La base vit dans le volume `creator-studio-data` : **ne pas le supprimer entre deux déploiements**, il contient tout l’historique.

Pour construire les images localement :

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Pour déployer une branche de test depuis son code sur un serveur Docker, place-toi dans son checkout, renseigne les variables de déploiement dans `.env`, puis lance :

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

Pour une mise à jour, fais un `git pull --ff-only` sur la branche et relance la même commande. Si tu reprends une installation existante, sauvegarde SQLite et réutilise le même projet Compose, le même volume et la même valeur de `SECRETS_KEY`. La variante `docker-compose.dev.yml` reconstruit les images de l’API et du front depuis le checkout.

## Structure

```
apps/
├── api/    Node 24 + Express 5 + SQLite (node:sqlite), TypeScript exécuté nativement
└── web/    React 19 + Vite 6 + Vibe Design + Tailwind v4 + Recharts (habillé Vibe Design)
docker/
└── proton-bridge/   Image du pont Proton Mail
```

Les deux applications suivent une architecture DDD (`domain` / `application` / `infrastructure` / `presentation`). Les détails techniques, pièges et conventions sont dans [`CLAUDE.md`](./CLAUDE.md).

| Commande            | Effet                                 |
| ------------------- | ------------------------------------- |
| `npm run dev`       | API et front en mode développement    |
| `npm run typecheck` | Typage de tous les espaces de travail |
| `npm run lint`      | ESLint                                |
| `npm test`          | Tests de l’API (`node --test`)        |
| `npm run format`    | Prettier sur les sources              |
| `npm run build`     | Typage de l’API et build du front     |
