import type { DatabaseSync } from 'node:sqlite';

interface Migration {
  version: number;
  name: string;
  up: string;
  /**
   * Reconstruction de table : `PRAGMA foreign_keys` doit être coupé **autour** de la
   * transaction, pas dedans — SQLite y ignore silencieusement le pragma.
   *
   * C'est le seul moyen de changer une contrainte `CHECK` : il faut recréer la table,
   * donc la `DROP`, et un `DROP` avec les clés étrangères actives déclenche les
   * `ON DELETE SET NULL` des tables qui la référencent. Sur `sponsorships`, ça
   * détacherait tous les produits rattachés et tous les revenus générés — un historique
   * cassé pour une contrainte élargie. La procédure suivie est celle documentée par
   * SQLite : couper les clés, créer, copier, supprimer, renommer, recouper.
   */
  rebuildsTable?: boolean;
}

const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    up: `
      CREATE TABLE channels (
        id            TEXT PRIMARY KEY,
        name          TEXT NOT NULL,
        platform      TEXT NOT NULL DEFAULT 'youtube',
        mode          TEXT NOT NULL CHECK (mode IN ('public','oauth','manual')),
        external_id   TEXT,
        handle        TEXT,
        color         TEXT NOT NULL DEFAULT '#ef4444',
        refresh_token TEXT,
        is_archived   INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE UNIQUE INDEX idx_channels_external
        ON channels(platform, external_id) WHERE external_id IS NOT NULL;

      -- Metriques de FLUX : ce qui s'est passe un jour donne.
      CREATE TABLE daily_metrics (
        channel_id               TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        date                     TEXT NOT NULL,
        views                    INTEGER NOT NULL DEFAULT 0,
        watch_minutes            REAL    NOT NULL DEFAULT 0,
        average_view_duration_sec REAL   NOT NULL DEFAULT 0,
        subscribers_gained       INTEGER NOT NULL DEFAULT 0,
        subscribers_lost         INTEGER NOT NULL DEFAULT 0,
        likes                    INTEGER NOT NULL DEFAULT 0,
        comments                 INTEGER NOT NULL DEFAULT 0,
        shares                   INTEGER NOT NULL DEFAULT 0,
        estimated_revenue_cents  INTEGER NOT NULL DEFAULT 0,
        source                   TEXT    NOT NULL DEFAULT 'youtube_analytics',
        PRIMARY KEY (channel_id, date)
      );
      CREATE INDEX idx_daily_metrics_date ON daily_metrics(date);

      -- Totaux CUMULES observes a un instant (un seul par jour et par chaine).
      CREATE TABLE channel_snapshots (
        channel_id   TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        date         TEXT NOT NULL,
        captured_at  TEXT NOT NULL,
        subscribers  INTEGER NOT NULL DEFAULT 0,
        total_views  INTEGER NOT NULL DEFAULT 0,
        total_videos INTEGER NOT NULL DEFAULT 0,
        source       TEXT NOT NULL DEFAULT 'youtube_data',
        PRIMARY KEY (channel_id, date)
      );
      CREATE INDEX idx_snapshots_date ON channel_snapshots(date);

      CREATE TABLE revenue_categories (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        nature      TEXT NOT NULL CHECK (nature IN ('cash','in_kind')),
        color       TEXT NOT NULL DEFAULT '#64748b',
        is_auto     INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        sort_order  INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );

      CREATE TABLE revenue_entries (
        id           TEXT PRIMARY KEY,
        channel_id   TEXT REFERENCES channels(id) ON DELETE SET NULL,
        category_id  TEXT NOT NULL REFERENCES revenue_categories(id) ON DELETE RESTRICT,
        date         TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        label        TEXT NOT NULL,
        notes        TEXT,
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      CREATE INDEX idx_revenue_entries_date ON revenue_entries(date);
      CREATE INDEX idx_revenue_entries_channel ON revenue_entries(channel_id);
      CREATE INDEX idx_revenue_entries_category ON revenue_entries(category_id);

      CREATE TABLE tax_entries (
        id           TEXT PRIMARY KEY,
        channel_id   TEXT REFERENCES channels(id) ON DELETE SET NULL,
        date         TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        label        TEXT NOT NULL,
        notes        TEXT,
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      CREATE INDEX idx_tax_entries_date ON tax_entries(date);
      CREATE INDEX idx_tax_entries_channel ON tax_entries(channel_id);
    `,
  },
  {
    version: 2,
    name: 'expenses_and_shared_categories',
    // Les taxes deviennent des DEPENSES categorisees, et les categories sont partagees
    // entre revenus et depenses : scope dit de quel cote chacune a le droit d'exister.
    up: `
      ALTER TABLE revenue_categories RENAME TO categories;
      -- SQLite ne sait pas ajouter de CHECK sur une colonne existante :
      -- la valeur est validee cote application (CATEGORY_SCOPES).
      ALTER TABLE categories ADD COLUMN scope TEXT NOT NULL DEFAULT 'revenue';

      -- Categorie d'accueil des anciennes taxes. Identifiant fixe, comme celles du seed.
      INSERT INTO categories
        (id, name, nature, color, is_auto, is_archived, sort_order, scope, created_at, updated_at)
      SELECT 'impots', 'Impôts', 'cash', '#f97316', 0, 0, 10, 'expense',
             datetime('now'), datetime('now')
      WHERE NOT EXISTS (SELECT 1 FROM categories WHERE id = 'impots');

      -- Recreation plutot que ALTER : category_id doit etre NOT NULL avec sa cle
      -- etrangere, ce qu'un ADD COLUMN ne permet pas.
      CREATE TABLE expense_entries (
        id           TEXT PRIMARY KEY,
        channel_id   TEXT REFERENCES channels(id) ON DELETE SET NULL,
        category_id  TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
        date         TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        label        TEXT NOT NULL,
        notes        TEXT,
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      INSERT INTO expense_entries
        (id, channel_id, category_id, date, amount_cents, label, notes, created_at, updated_at)
      SELECT id, channel_id, 'impots', date, amount_cents, label, notes, created_at, updated_at
        FROM tax_entries;
      DROP TABLE tax_entries;

      CREATE INDEX idx_expense_entries_date ON expense_entries(date);
      CREATE INDEX idx_expense_entries_channel ON expense_entries(channel_id);
      CREATE INDEX idx_expense_entries_category ON expense_entries(category_id);
    `,
  },
  {
    version: 3,
    name: 'videos',
    // Les sorties de video servent de reperes sur les graphiques : on ne stocke que
    // ce qui sert a poser un trait (date + titre), pas les statistiques par video.
    up: `
      CREATE TABLE videos (
        id            TEXT PRIMARY KEY,
        channel_id    TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        external_id   TEXT NOT NULL,
        title         TEXT NOT NULL,
        published_at  TEXT NOT NULL,  -- horodatage ISO complet renvoye par YouTube
        date          TEXT NOT NULL,  -- AAAA-MM-JJ, pour tomber dans le bon bucket
        thumbnail_url TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE UNIQUE INDEX idx_videos_external ON videos(channel_id, external_id);
      CREATE INDEX idx_videos_date ON videos(date);
    `,
  },
  {
    version: 4,
    name: 'video_stats_and_links',
    // Deux ajouts d'un coup, parce qu'ils servent le meme ecran :
    // - les videos portent desormais leurs propres compteurs (collectes par chaine) ;
    // - un revenu ou une depense peut etre rattache a une video precise.
    // La cle etrangere est ajoutable par ALTER TABLE tant que le defaut vaut NULL.
    up: `
      ALTER TABLE videos ADD COLUMN views INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE videos ADD COLUMN watch_minutes REAL NOT NULL DEFAULT 0;
      ALTER TABLE videos ADD COLUMN subscribers_gained INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE videos ADD COLUMN likes INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE videos ADD COLUMN comments INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE videos ADD COLUMN estimated_revenue_cents INTEGER NOT NULL DEFAULT 0;
      -- NULL tant qu'aucune collecte de statistiques n'a abouti sur cette video :
      -- distingue « zero vue » de « pas encore mesure ».
      ALTER TABLE videos ADD COLUMN stats_updated_at TEXT;

      ALTER TABLE revenue_entries ADD COLUMN video_id TEXT
        REFERENCES videos(id) ON DELETE SET NULL;
      ALTER TABLE expense_entries ADD COLUMN video_id TEXT
        REFERENCES videos(id) ON DELETE SET NULL;
      CREATE INDEX idx_revenue_entries_video ON revenue_entries(video_id);
      CREATE INDEX idx_expense_entries_video ON expense_entries(video_id);
    `,
  },
  {
    version: 5,
    name: 'production',
    // Le module de production : ce qui se passe AVANT la publication.
    // Une `production` est une vidéo en préparation ; le jour où elle sort, elle se
    // rattache à la ligne `videos` collectée sur YouTube (`video_id`) et son travail
    // reste consultable au lieu d'être perdu.
    up: `
      -- Referentiel commun aux produits et aux sponsos : sans lui, « la marque qui
      -- donne le plus » ne serait qu'un champ texte impossible a regrouper.
      CREATE TABLE brands (
        id            TEXT PRIMARY KEY,
        name          TEXT NOT NULL,
        website       TEXT,
        contact_name  TEXT,
        contact_email TEXT,
        color         TEXT NOT NULL DEFAULT '#64748b',
        notes         TEXT,
        is_archived   INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_brands_name ON brands(name);

      -- Etapes configurables (ecriture, montage, miniature...). Ajouter une etape ne
      -- doit pas demander une migration : c'est une ligne, pas une colonne.
      CREATE TABLE production_steps (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        color       TEXT NOT NULL DEFAULT '#64748b',
        sort_order  INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );

      CREATE TABLE productions (
        id            TEXT PRIMARY KEY,
        channel_id    TEXT REFERENCES channels(id) ON DELETE SET NULL,
        -- Sortie reelle correspondante, renseignee a la publication.
        video_id      TEXT REFERENCES videos(id) ON DELETE SET NULL,
        title         TEXT NOT NULL,
        status        TEXT NOT NULL DEFAULT 'idea'
                      CHECK (status IN ('idea','in_progress','paused','done')),
        -- Pourquoi ca n'avance pas (attente d'un retour de marque, d'un produit...).
        paused_reason TEXT,
        paused_at     TEXT,
        start_date    TEXT,
        planned_date  TEXT,
        script        TEXT NOT NULL DEFAULT '',
        notes         TEXT,
        -- Ordre manuel de la file d'attente : l'outil ne deduit aucune priorite.
        sort_order    INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_productions_status ON productions(status);
      CREATE INDEX idx_productions_sort ON productions(sort_order);
      -- Une sortie ne peut representer qu'une seule production.
      CREATE UNIQUE INDEX idx_productions_video
        ON productions(video_id) WHERE video_id IS NOT NULL;

      -- La PRESENCE de la ligne vaut « case cochee » : cocher/decocher est un
      -- INSERT/DELETE, et la date de completion vient gratuitement avec.
      CREATE TABLE production_step_checks (
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        step_id       TEXT NOT NULL REFERENCES production_steps(id) ON DELETE CASCADE,
        checked_at    TEXT NOT NULL,
        PRIMARY KEY (production_id, step_id)
      );

      -- Creneaux de travail. Les heures sont facultatives : « mardi » est un creneau.
      CREATE TABLE production_slots (
        id            TEXT PRIMARY KEY,
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        step_id       TEXT REFERENCES production_steps(id) ON DELETE SET NULL,
        date          TEXT NOT NULL,
        start_time    TEXT,
        end_time      TEXT,
        label         TEXT NOT NULL DEFAULT '',
        done          INTEGER NOT NULL DEFAULT 0,
        notes         TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_production_slots_date ON production_slots(date);
      CREATE INDEX idx_production_slots_production ON production_slots(production_id);

      CREATE TABLE products (
        id               TEXT PRIMARY KEY,
        brand_id         TEXT REFERENCES brands(id) ON DELETE SET NULL,
        production_id    TEXT REFERENCES productions(id) ON DELETE SET NULL,
        channel_id       TEXT REFERENCES channels(id) ON DELETE SET NULL,
        -- Revenu en nature genere quand le produit passe a « recu ».
        revenue_entry_id TEXT REFERENCES revenue_entries(id) ON DELETE SET NULL,
        name             TEXT NOT NULL,
        url              TEXT,
        value_cents      INTEGER NOT NULL DEFAULT 0,
        status           TEXT NOT NULL DEFAULT 'discussion'
                         CHECK (status IN ('discussion','confirmed','shipped','received','returned','cancelled')),
        requested_at     TEXT,
        deadline         TEXT,
        received_at      TEXT,
        notes            TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL
      );
      CREATE INDEX idx_products_status ON products(status);
      CREATE INDEX idx_products_brand ON products(brand_id);
      CREATE INDEX idx_products_production ON products(production_id);
      CREATE INDEX idx_products_deadline ON products(deadline);

      CREATE TABLE sponsorships (
        id               TEXT PRIMARY KEY,
        brand_id         TEXT REFERENCES brands(id) ON DELETE SET NULL,
        production_id    TEXT REFERENCES productions(id) ON DELETE SET NULL,
        channel_id       TEXT REFERENCES channels(id) ON DELETE SET NULL,
        -- Revenu cash genere quand la sponso passe a « payee ».
        revenue_entry_id TEXT REFERENCES revenue_entries(id) ON DELETE SET NULL,
        label            TEXT NOT NULL,
        amount_cents     INTEGER NOT NULL DEFAULT 0,
        status           TEXT NOT NULL DEFAULT 'discussion'
                         CHECK (status IN ('discussion','todo','in_progress','paid','cancelled')),
        deadline         TEXT,
        paid_at          TEXT,
        notes            TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL
      );
      CREATE INDEX idx_sponsorships_status ON sponsorships(status);
      CREATE INDEX idx_sponsorships_brand ON sponsorships(brand_id);
      CREATE INDEX idx_sponsorships_production ON sponsorships(production_id);
      CREATE INDEX idx_sponsorships_deadline ON sponsorships(deadline);

      -- D'ou vient un revenu. Une entree generee par un produit ou une sponso ne se
      -- modifie plus depuis l'ecran Revenus, sinon les deux cotes divergent en silence.
      ALTER TABLE revenue_entries ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual';
    `,
  },
  {
    version: 6,
    name: 'product_sponsorship_link',
    // Un partenariat arrive souvent en deux morceaux : de l'argent ET du materiel.
    // Le lien est N:1 (une sponso peut venir avec plusieurs produits, un produit
    // n'appartient qu'a une sponso) et reste FACULTATIF des deux cotes : beaucoup de
    // produits arrivent sans contrepartie, et beaucoup de sponsos sans colis.
    // ON DELETE SET NULL : supprimer la sponso ne doit pas emporter le produit recu.
    up: `
      ALTER TABLE products ADD COLUMN sponsorship_id TEXT
        REFERENCES sponsorships(id) ON DELETE SET NULL;
      CREATE INDEX idx_products_sponsorship ON products(sponsorship_id);
    `,
  },
  {
    version: 7,
    name: 'ideas',
    // Le carnet de notes de la page production : ce qu'on jette en vrac avant de savoir
    // si ca fera une video. Volontairement pauvre — un titre et rien d'autre : le jour
    // ou l'idee merite des dates, un script et des creneaux, elle devient une production.
    up: `
      CREATE TABLE ideas (
        id         TEXT PRIMARY KEY,
        text       TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_ideas_created ON ideas(created_at);
    `,
  },
  {
    version: 8,
    name: 'partner_video_link',
    // Un produit ou une sponso peut concerner une video DEJA SORTIE, qui n'a jamais eu
    // de fiche de production dans l'outil (tout l'historique collecte sur YouTube).
    // On garde les deux rattachements plutot qu'un seul : `production_id` designe une
    // video en preparation, `video_id` une sortie reelle. Ils sont exclusifs a l'usage
    // — le formulaire n'en pose qu'un — et la synchronisation prend `video_id` en
    // priorite, puis celui de la production.
    up: `
      ALTER TABLE products ADD COLUMN video_id TEXT
        REFERENCES videos(id) ON DELETE SET NULL;
      ALTER TABLE sponsorships ADD COLUMN video_id TEXT
        REFERENCES videos(id) ON DELETE SET NULL;
      CREATE INDEX idx_products_video ON products(video_id);
      CREATE INDEX idx_sponsorships_video ON sponsorships(video_id);
    `,
  },
  {
    version: 9,
    name: 'legal',
    // Le suivi administratif de la societe : une ligne par mois depuis la creation, et
    // une case a cocher par obligation.
    //
    // Les obligations sont des LIGNES et non des colonnes, meme raison que les etapes de
    // production : en ajouter une ne demande aucune migration, et « cochee » est la
    // PRESENCE d'une ligne dans `legal_checks` — cocher/decocher devient un INSERT ou un
    // DELETE, et la date de realisation vient gratuitement.
    //
    // `company` est une table a ligne unique (id = 'default') plutot qu'un fichier de
    // config : les infos se saisissent dans l'interface, et `founded_on` decide du
    // premier mois du tableau.
    up: `
      CREATE TABLE company (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL DEFAULT '',
        legal_form  TEXT,
        siret       TEXT,
        vat_number  TEXT,
        address     TEXT,
        founded_on  TEXT,
        notes       TEXT,
        updated_at  TEXT NOT NULL
      );
      INSERT INTO company (id, name, updated_at)
        VALUES ('default', '', datetime('now'));

      CREATE TABLE legal_obligations (
        id           TEXT PRIMARY KEY,
        label        TEXT NOT NULL,
        -- Jour limite dans le mois. NULL = pas d'echeance connue : le mois entier fait foi.
        day_of_month INTEGER,
        notes        TEXT,
        sort_order   INTEGER NOT NULL DEFAULT 0,
        is_archived  INTEGER NOT NULL DEFAULT 0,
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );

      CREATE TABLE legal_checks (
        obligation_id TEXT NOT NULL REFERENCES legal_obligations(id) ON DELETE CASCADE,
        -- Mois vise, au format AAAA-MM : c'est la maille du tableau legal.
        month         TEXT NOT NULL,
        checked_at    TEXT NOT NULL,
        PRIMARY KEY (obligation_id, month)
      );
      CREATE INDEX idx_legal_checks_month ON legal_checks(month);
    `,
  },
  {
    version: 10,
    name: 'sponsorship_script',
    // Le texte de l'integration, ecrit par la marque ou negocie avec elle : elements de
    // langage, mentions obligatoires, code promo. Il vit sur la SPONSO et non sur la
    // production, parce qu'une meme video peut en porter deux, et qu'une sponso survit
    // au rattachement d'une production a l'autre.
    //
    // NOT NULL DEFAULT '' comme `productions.script` : une chaine vide se rend
    // directement, la sont les NULL a tester partout.
    up: `
      ALTER TABLE sponsorships ADD COLUMN script TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 11,
    name: 'sponsorship_requirements',
    // Ce que la marque exige de voir a l'image : plan produit en main, macro du logo,
    // mention du code promo. C'est un cahier des charges de TOURNAGE, coche plan par
    // plan pendant qu'on filme.
    //
    // Ces lignes appartiennent a UNE sponso et ne sont pas un referentiel partage
    // (contrairement aux `production_steps`) : chaque marque pose ses propres
    // conditions, et les mutualiser obligerait a cocher « plan macro du logo » sur des
    // partenariats qui ne l'ont jamais demande.
    //
    // Ici la ligne EST l'item : « fait » ne peut donc pas etre sa presence, d'ou la
    // colonne `done` et son `done_at`. ON DELETE CASCADE, contrairement aux produits
    // qui sont detaches : une condition n'a aucun sens sans son partenariat.
    up: `
      CREATE TABLE sponsorship_requirements (
        id             TEXT PRIMARY KEY,
        sponsorship_id TEXT NOT NULL REFERENCES sponsorships(id) ON DELETE CASCADE,
        label          TEXT NOT NULL,
        done           INTEGER NOT NULL DEFAULT 0,
        done_at        TEXT,
        sort_order     INTEGER NOT NULL DEFAULT 0,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE INDEX idx_sponsorship_requirements ON sponsorship_requirements(sponsorship_id);
    `,
  },
  {
    version: 12,
    name: 'time_tracking_todos_recurring',
    // Trois ajouts qui partagent la meme journee de travail :
    //
    // 1. LE TEMPS PASSE. Une ligne par session de travail. `ended_at` a NULL signifie
    //    « le chronometre tourne encore » — c'est ce qui permet de retrouver la session
    //    en cours apres un rechargement de page, sans rien stocker cote navigateur.
    //    `minutes` est FIGE a l'arret plutot que recalcule a la lecture : une saisie
    //    manuelle (« j'ai monte 2 h hier ») n'a pas d'horodatage fiable a soustraire.
    //
    // 2. LES TODOS D'ETAPE. Meme parti pris que les etapes elles-memes : ce sont des
    //    LIGNES, pas des colonnes. `step_todos` est le referentiel (les taches
    //    habituelles d'une etape, configurees une fois dans les parametres),
    //    `production_todos` porte les taches PONCTUELLES d'une seule video. Les deux se
    //    cochent dans la meme table `production_todo_checks`, ou la PRESENCE de la ligne
    //    vaut « fait » — comme `production_step_checks`. `todo_id` n'a donc pas de cle
    //    etrangere : il designe l'une ou l'autre des deux tables, et le nettoyage se
    //    fait a la suppression cote depot.
    //
    // 3. LES DEPENSES RECURRENTES. Un abonnement n'est pas une ligne de plus a saisir
    //    tous les mois : c'est une REGLE qui engendre des lignes. Les occurrences sont
    //    de vraies `expense_entries` (rien a changer dans les cumuls, les graphiques ou
    //    les categories), reliees a leur regle par `recurring_id`. L'index unique
    //    (recurring_id, date) rend la generation idempotente : la relancer ne cree
    //    jamais de doublon.
    up: `
      CREATE TABLE production_time_entries (
        id            TEXT PRIMARY KEY,
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        -- Sur quoi ce temps a ete passe. NULL = travail non qualifie.
        step_id       TEXT REFERENCES production_steps(id) ON DELETE SET NULL,
        started_at    TEXT NOT NULL,
        -- NULL = le chronometre tourne encore.
        ended_at      TEXT,
        -- Duree figee a l'arret. NULL tant que la session est en cours.
        minutes       INTEGER,
        notes         TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_time_entries_production ON production_time_entries(production_id);
      CREATE INDEX idx_time_entries_started ON production_time_entries(started_at);
      -- Retrouver la session en cours doit rester instantane : c'est la requete jouee
      -- a chaque chargement de l'ecran de production.
      CREATE INDEX idx_time_entries_running ON production_time_entries(ended_at)
        WHERE ended_at IS NULL;

      CREATE TABLE step_todos (
        id          TEXT PRIMARY KEY,
        step_id     TEXT NOT NULL REFERENCES production_steps(id) ON DELETE CASCADE,
        label       TEXT NOT NULL,
        sort_order  INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE INDEX idx_step_todos_step ON step_todos(step_id);

      CREATE TABLE production_todos (
        id            TEXT PRIMARY KEY,
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        step_id       TEXT REFERENCES production_steps(id) ON DELETE CASCADE,
        label         TEXT NOT NULL,
        sort_order    INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_production_todos_production ON production_todos(production_id);

      CREATE TABLE production_todo_checks (
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        -- Identifiant d'un step_todo OU d'un production_todo : pas de cle etrangere
        -- possible sur deux tables, le nettoyage se fait a la suppression.
        todo_id       TEXT NOT NULL,
        checked_at    TEXT NOT NULL,
        PRIMARY KEY (production_id, todo_id)
      );

      CREATE TABLE recurring_expenses (
        id            TEXT PRIMARY KEY,
        channel_id    TEXT REFERENCES channels(id) ON DELETE SET NULL,
        category_id   TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
        label         TEXT NOT NULL,
        amount_cents  INTEGER NOT NULL,
        frequency     TEXT NOT NULL CHECK (frequency IN ('monthly','yearly')),
        -- Jour de prelevement. Un 31 sur un mois de 30 jours est ramene au dernier jour.
        day_of_month  INTEGER NOT NULL DEFAULT 1,
        -- Mois de prelevement (1-12), pour une echeance annuelle uniquement.
        month_of_year INTEGER,
        start_date    TEXT NOT NULL,
        -- NULL = sans fin : la regle continue de projeter des occurrences.
        end_date      TEXT,
        notes         TEXT,
        is_active     INTEGER NOT NULL DEFAULT 1,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );

      ALTER TABLE expense_entries ADD COLUMN recurring_id TEXT
        REFERENCES recurring_expenses(id) ON DELETE SET NULL;
      CREATE INDEX idx_expense_entries_recurring ON expense_entries(recurring_id);
      -- Rend la generation idempotente : relancer la projection ne cree pas de doublon.
      CREATE UNIQUE INDEX idx_expense_recurring_date
        ON expense_entries(recurring_id, date) WHERE recurring_id IS NOT NULL;

      -- La miniature de la chaine, pour le selecteur compact de l'en-tete : une
      -- pastille de couleur ne suffit plus des qu'on en a cinq.
      ALTER TABLE channels ADD COLUMN thumbnail_url TEXT;
    `,
  },
  {
    version: 13,
    name: 'legal_bookmarks',
    // Les liens qu'on rouvre tous les mois pour faire ses declarations : Urssaf, impots,
    // portail de la banque, cabinet comptable. Ils n'ont rien a faire dans un signet de
    // navigateur — ils appartiennent a la meme page que les cases a cocher, juste au
    // dessus, parce que c'est la qu'on les cherche au moment de cocher.
    //
    // Une LIGNE et non une colonne, comme les obligations et les etapes de production :
    // en ajouter un ne demande aucune migration, et le referentiel se gere depuis
    // Parametres -> Societe.
    //
    // `image_url` est facultatif : sans image saisie, l'interface tente le favicon du
    // site cible puis retombe sur l'initiale sur fond colore. `color` est attribuee en
    // rotation a la creation, comme pour les chaines et les marques.
    up: `
      CREATE TABLE legal_bookmarks (
        id          TEXT PRIMARY KEY,
        label       TEXT NOT NULL,
        url         TEXT NOT NULL,
        description TEXT,
        image_url   TEXT,
        color       TEXT NOT NULL DEFAULT '#64748b',
        sort_order  INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE INDEX idx_legal_bookmarks_sort ON legal_bookmarks(sort_order);
    `,
  },
  {
    version: 14,
    name: 'video_stat_snapshots',
    // Un releve des compteurs d'une video, date du jour de la collecte.
    //
    // `videos` ne porte qu'un CUMUL depuis la sortie, ecrase a chaque collecte : il dit
    // « cette video a fait 40 000 vues », jamais « elle en a fait 800 le mois dernier ».
    // Or c'est cette seconde question qu'on pose devant un catalogue — une video de l'an
    // dernier qui rapporte encore des vues aujourd'hui n'apparaissait nulle part.
    //
    // Meme parti pris que `channel_snapshots` : une ligne CUMUL par jour, dont on prend
    // la DIFFERENCE entre deux dates pour obtenir un flux. YouTube Analytics ne donne les
    // compteurs par video qu'en cumul depuis la sortie, jamais jour par jour ; les
    // reconstituer par difference est la seule facon de les ventiler sur une periode
    // sans multiplier les appels d'API.
    //
    // Consequence assumee : l'historique commence a la premiere collecte suivant cette
    // migration. Tant qu'il n'existe pas deux releves encadrant la periode demandee, la
    // colonne affiche « — » plutot qu'un zero trompeur.
    up: `
      CREATE TABLE video_stat_snapshots (
        video_id                TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
        -- AAAA-MM-JJ : un seul releve par jour et par video, le dernier ecrase le
        -- precedent (la collecte tourne toutes les heures).
        date                    TEXT NOT NULL,
        views                   INTEGER NOT NULL DEFAULT 0,
        watch_minutes           REAL    NOT NULL DEFAULT 0,
        subscribers_gained      INTEGER NOT NULL DEFAULT 0,
        likes                   INTEGER NOT NULL DEFAULT 0,
        comments                INTEGER NOT NULL DEFAULT 0,
        estimated_revenue_cents INTEGER NOT NULL DEFAULT 0,
        captured_at             TEXT NOT NULL,
        PRIMARY KEY (video_id, date)
      );
      CREATE INDEX idx_video_snapshots_date ON video_stat_snapshots(date);
    `,
  },
  {
    version: 15,
    name: 'affiliate_platforms',
    // Les plateformes d'affiliation : Amazon Partenaires, Awin, Effiliation...
    //
    // On y revient pour deux raisons, et elles demandent deux choses differentes :
    // « ou est-ce que je gere l'affiliation de telle marque » (le lien et les marques
    // couvertes) et « laquelle me rapporte le plus » (l'argent). La premiere se lit sur
    // la fiche, la seconde suppose de RATTACHER les revenus a une plateforme — d'ou la
    // colonne `revenue_entries.platform_id`, exactement comme `video_id`.
    //
    // Le lien avec les marques est N:N et FACULTATIF des deux cotes : une plateforme
    // couvre plusieurs marques, une marque peut etre dispo sur plusieurs plateformes, et
    // beaucoup de plateformes n'ont aucune marque connue au depart.
    up: `
      CREATE TABLE affiliate_platforms (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        description TEXT,
        url         TEXT,
        image_url   TEXT,
        color       TEXT NOT NULL DEFAULT '#64748b',
        notes       TEXT,
        sort_order  INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );

      -- Table de liaison : la PRESENCE de la ligne vaut « cette marque est sur cette
      -- plateforme ». ON DELETE CASCADE des deux cotes — un lien n'a aucun sens sans
      -- l'un de ses deux bouts, et il ne porte aucune information propre a preserver.
      CREATE TABLE affiliate_platform_brands (
        platform_id TEXT NOT NULL REFERENCES affiliate_platforms(id) ON DELETE CASCADE,
        brand_id    TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
        PRIMARY KEY (platform_id, brand_id)
      );
      CREATE INDEX idx_platform_brands_brand ON affiliate_platform_brands(brand_id);

      -- Rattachement d'un revenu a sa plateforme. Facultatif : tous les revenus ne
      -- viennent pas de l'affiliation. ON DELETE SET NULL — supprimer une plateforme ne
      -- doit pas emporter les euros qu'elle a rapportes.
      ALTER TABLE revenue_entries ADD COLUMN platform_id TEXT
        REFERENCES affiliate_platforms(id) ON DELETE SET NULL;
      CREATE INDEX idx_revenue_entries_platform ON revenue_entries(platform_id);
    `,
  },
  {
    version: 16,
    name: 'recurring_interval_months',
    // « Mensuel ou annuel » ne suffisait pas : il existe des abonnements bisannuels, et
    // demain des trimestriels. Plutot que d'ajouter une valeur a l'enumeration a chaque
    // fois — donc une migration a chaque fois —, la recurrence devient un NOMBRE DE MOIS.
    // 1 = mensuel, 3 = trimestriel, 12 = annuel, 24 = tous les deux ans.
    //
    // L'ancrage vient desormais de `start_date` seule : une regle tous les 24 mois qui
    // demarre en mars 2026 tombe en mars 2028. `month_of_year` n'a donc plus d'objet.
    //
    // Les colonnes `frequency` et `month_of_year` sont CONSERVEES mais ne sont plus
    // lues. Les supprimer imposerait de recreer la table, donc un DROP — et avec
    // `PRAGMA foreign_keys = ON`, un DROP declenche le `ON DELETE SET NULL` de
    // `expense_entries.recurring_id` et DETACHERAIT toutes les occurrences deja
    // projetees. Une colonne morte coute moins cher qu'un historique casse ; le depot
    // continue d'y ecrire une valeur de compatibilite pour satisfaire son CHECK.
    up: `
      ALTER TABLE recurring_expenses ADD COLUMN interval_months INTEGER NOT NULL DEFAULT 1;

      -- Reprise de l'existant : mensuel -> 1 mois, annuel -> 12 mois.
      UPDATE recurring_expenses SET interval_months = 12 WHERE frequency = 'yearly';
      UPDATE recurring_expenses SET interval_months = 1  WHERE frequency = 'monthly';

      -- Une regle annuelle ancree sur un autre mois que celui de sa date de debut voit
      -- son ancrage recale : sans ca, elle changerait d'echeance en silence.
      UPDATE recurring_expenses
         SET start_date = substr(start_date, 1, 4) || '-' ||
                          substr('0' || month_of_year, -2, 2) || '-' ||
                          substr(start_date, 9, 2)
       WHERE frequency = 'yearly'
         AND month_of_year IS NOT NULL
         AND month_of_year <> CAST(substr(start_date, 6, 2) AS INTEGER);
    `,
  },
  {
    version: 17,
    name: 'video_deleted_at',
    // Une video retiree de YouTube ne doit plus compter nulle part — mais sa ligne, elle,
    // doit rester.
    //
    // La SUPPRIMER emporterait tout ce qui s'y rattache : les revenus et depenses
    // imputes seraient detaches (`ON DELETE SET NULL`), la production qui l'a publiee
    // perdrait sa sortie, et les releves de `video_stat_snapshots` partiraient en
    // cascade. Un marquage garde l'argent la ou il a ete gagne et reste REVERSIBLE : si
    // la video reapparait — c'est le cas d'une video repassee en public apres un passage
    // en prive —, la collecte suivante remet `deleted_at` a NULL toute seule.
    //
    // C'est justement ce qui rend le marquage obligatoire plutot que la suppression : en
    // mode `public`, la playlist « uploads » ne renvoie PAS les videos privees ou non
    // listees. Une video simplement masquee est donc indiscernable d'une video effacee,
    // et supprimer sur cette base perdrait un historique qu'on ne peut pas reconstituer.
    up: `
      ALTER TABLE videos ADD COLUMN deleted_at TEXT;
      CREATE INDEX idx_videos_deleted ON videos(deleted_at);
    `,
  },
  {
    version: 18,
    name: 'planning',
    // Le planning : poser dans un agenda ce qu'il reste a faire.
    //
    // Quatre choses arrivent d'un coup parce qu'elles n'ont aucun sens separement — un
    // moteur de placement sans duree ne sait rien caler, et une duree sans horaires de
    // travail ne sait pas ou la poser.
    //
    // 1. `default_minutes` sur les etapes et les taches : la duree moyenne du travail.
    //    NULLABLE et non zero — « je ne sais pas » et « ca ne prend pas de temps » sont
    //    deux reponses differentes, et seule la premiere doit faire retomber la tache
    //    sur la duree de son etape.
    //
    // 2. `work_hours` : les plages travaillables d'une semaine type. PLUSIEURS LIGNES
    //    par jour — une journee coupee par la pause du midi est le cas normal, et une
    //    seule plage par jour ferait planifier a l'heure du dejeuner. Un jour sans
    //    aucune ligne n'est simplement pas travaille.
    //
    // 3. `planning_items` : la PILE de ce qui est en cours. Ajouter une video au
    //    planning en cochant « Ecriture » y depose une ligne par sous-etape ; le moteur
    //    les couvre de creneaux, et cocher la tache retire la ligne de la pile. C'est
    //    cette table qui distingue « planifie » de « fait » — les creneaux, eux, restent.
    //
    // 4. Trois colonnes sur `production_slots`. Pas de `status` : `origin` dit qui a
    //    pose le creneau et le `done` existant dit s'il est passe. Un `status` en plus
    //    redirait la meme chose et finirait par la contredire.
    //    La regle de deplacement en decoule : le moteur ne touche QUE
    //    `origin = 'planner' AND done = 0`. Un creneau approuve (donc `done = 1`) ou
    //    pose a la main ne bouge jamais.
    up: `
      ALTER TABLE production_steps  ADD COLUMN default_minutes INTEGER;
      ALTER TABLE step_todos        ADD COLUMN default_minutes INTEGER;
      ALTER TABLE production_todos  ADD COLUMN default_minutes INTEGER;

      CREATE TABLE work_hours (
        id         TEXT PRIMARY KEY,
        -- 0 = lundi, 6 = dimanche. Meme convention que bucketStart : la semaine
        -- commence le lundi, c'est celle qu'affiche le planning.
        weekday    INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
        start_time TEXT NOT NULL,
        end_time   TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_work_hours_weekday ON work_hours(weekday);

      -- Reglages du planning, LIGNE UNIQUE comme "company".
      -- "calendar_token" est le jeton d'acces longue duree Home Assistant : il est
      -- stocke en clair, comme le refresh token des chaines, et ne sort jamais de
      -- l'API (le depot le remplace par "hasToken" dans la vue).
      CREATE TABLE planning_settings (
        id                       TEXT PRIMARY KEY,
        calendar_base_url        TEXT,
        calendar_token           TEXT,
        -- Entite calendrier ou les creneaux approuves sont publies.
        target_calendar_id       TEXT,
        -- Entites lues pour connaitre l'occupation. CSV : la liste est courte et ne se
        -- requete jamais autrement qu'en entier.
        busy_calendar_ids        TEXT NOT NULL DEFAULT '',
        slot_granularity_minutes INTEGER NOT NULL DEFAULT 15,
        min_block_minutes        INTEGER NOT NULL DEFAULT 30,
        max_block_minutes        INTEGER NOT NULL DEFAULT 180,
        break_minutes            INTEGER NOT NULL DEFAULT 10,
        horizon_days             INTEGER NOT NULL DEFAULT 21,
        push_to_calendar         INTEGER NOT NULL DEFAULT 1,
        created_at               TEXT NOT NULL,
        updated_at               TEXT NOT NULL
      );
      INSERT INTO planning_settings (id, created_at, updated_at)
      VALUES ('default', datetime('now'), datetime('now'));

      CREATE TABLE planning_items (
        id             TEXT PRIMARY KEY,
        production_id  TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        step_id        TEXT REFERENCES production_steps(id) ON DELETE CASCADE,
        -- Designe "step_todos" OU "production_todos" : aucune cle etrangere n'est
        -- possible, exactement comme "production_todo_checks.todo_id". Le menage se
        -- fait cote depot.
        todo_id        TEXT,
        label          TEXT NOT NULL,
        planned_minutes INTEGER NOT NULL,
        -- Rang voulu : le moteur cale les items dans cet ordre et jamais autrement.
        sequence       INTEGER NOT NULL DEFAULT 0,
        status         TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'done', 'cancelled')),
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      -- Une meme tache ne se met pas deux fois dans la pile. COALESCE parce qu'une
      -- etape sans tache porte "todo_id" a NULL, et NULL n'est jamais egal a NULL.
      CREATE UNIQUE INDEX idx_planning_items_unique
        ON planning_items(production_id, COALESCE(step_id, ''), COALESCE(todo_id, ''));
      CREATE INDEX idx_planning_items_status ON planning_items(status);

      ALTER TABLE production_slots ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual';
      ALTER TABLE production_slots ADD COLUMN item_id TEXT
        REFERENCES planning_items(id) ON DELETE SET NULL;
      -- Identifiant du creneau une fois publie dans l'agenda. Sa presence vaut
      -- « deja pousse » : republier creerait un doublon qu'on ne peut pas retirer.
      ALTER TABLE production_slots ADD COLUMN calendar_uid TEXT;
      -- Session de travail creee a l'approbation, pour pouvoir la defaire.
      ALTER TABLE production_slots ADD COLUMN time_entry_id TEXT;
      CREATE INDEX idx_slots_item ON production_slots(item_id);
    `,
  },
  {
    version: 19,
    name: 'time_entry_todo',
    // Le temps passe se qualifie desormais a la SOUS-ETAPE, pas seulement a l'etape.
    //
    // « Le montage me prend deux fois plus que je ne le crois » se lit deja ; « c'est le
    // sound design qui mange le montage » ne se lit nulle part. C'est pourtant la seule
    // maille sur laquelle on peut agir — et c'est aussi celle sur laquelle le planning
    // reserve du temps, donc la seule qui permette de comparer l'estime au vecu.
    //
    // Pas de cle etrangere : `todo_id` designe `step_todos` OU `production_todos`,
    // exactement comme `production_todo_checks.todo_id` et `planning_items.todo_id`.
    // Une tache supprimee laisse la session en place avec un identifiant orphelin — le
    // temps a bien ete passe, et le perdre serait pire que de l'afficher sans libelle.
    up: `
      ALTER TABLE production_time_entries ADD COLUMN todo_id TEXT;
      CREATE INDEX idx_time_entries_todo ON production_time_entries(todo_id);
    `,
  },
  {
    version: 20,
    name: 'instagram',
    // Instagram : le compte, ses stories, ses publications.
    //
    // Un domaine a part et non une "channel" de plus : une chaine YouTube et un compte
    // Instagram ne mesurent pas les memes choses. `daily_metrics` porte des minutes vues,
    // une duree moyenne de visionnage et des revenus AdSense, dont aucun n'a de sens ici ;
    // `videos` porte des compteurs YouTube. Les melanger obligerait a laisser la moitie des
    // colonnes a NULL des deux cotes, et le premier calcul de moyenne serait faux.
    //
    // Le partage assume : deux ecrans, deux collectes, et l'argent continue de se rattacher
    // aux chaines. Le jour ou un revenu devra viser un compte Instagram, ce sera une
    // colonne de plus sur `revenue_entries`, pas une refonte.
    up: `
      -- Un compte Instagram Business ou Creator. Le jeton est stocke en clair, comme le
      -- refresh token des chaines, et ne sort JAMAIS de l'API (toChannelView pour les
      -- chaines, toAccountView ici).
      --
      -- "token_expires_at" existe parce que Meta ne delivre pas de jeton perpetuel : un
      -- jeton longue duree vit 60 jours. Sans cette date, la collecte s'arreterait un
      -- matin sans que rien ne l'ait annonce.
      CREATE TABLE ig_accounts (
        id               TEXT PRIMARY KEY,
        username         TEXT NOT NULL,
        name             TEXT,
        -- Identifiant du compte cote Meta. Unique : deux lignes pour le meme compte
        -- feraient deux fois les memes appels et deux fois les memes chiffres.
        ig_user_id       TEXT NOT NULL UNIQUE,
        access_token     TEXT,
        token_expires_at TEXT,
        profile_picture  TEXT,
        color            TEXT NOT NULL DEFAULT '#e1306c',
        is_archived      INTEGER NOT NULL DEFAULT 0,
        last_collected_at TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL
      );

      -- CUMUL, une ligne par jour : abonnes, abonnements, nombre de publications.
      -- Meme nature que channel_snapshots — ces valeurs ne se somment pas entre deux
      -- jours, on prend la derniere connue du bucket.
      CREATE TABLE ig_account_snapshots (
        account_id      TEXT NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
        date            TEXT NOT NULL,
        followers_count INTEGER,
        follows_count   INTEGER,
        media_count     INTEGER,
        created_at      TEXT NOT NULL,
        PRIMARY KEY (account_id, date)
      );

      -- FLUX, une ligne par jour. Se somment dans le bucket ET entre comptes.
      --
      -- Seul "reach" revient en serie quotidienne d'une traite (metric_type=time_series) ;
      -- tout le reste est un total_value qu'il faut demander jour par jour. C'est ce qui
      -- explique la fenetre de rattrapage courte de la collecte : rattraper trois mois
      -- couterait quatre-vingt-dix requetes par metrique.
      CREATE TABLE ig_daily_metrics (
        account_id         TEXT NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
        date               TEXT NOT NULL,
        reach              INTEGER,
        views              INTEGER,
        total_interactions INTEGER,
        accounts_engaged   INTEGER,
        profile_links_taps INTEGER,
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL,
        PRIMARY KEY (account_id, date)
      );

      -- Les stories. C'est LA table qui justifie ce module.
      --
      -- L'API ne les expose que pendant leurs 24 heures de vie — ni archivees, ni a la
      -- une, ni via aucun autre point d'entree. Le comptage "combien de stories par jour"
      -- ne peut donc pas etre reconstitue : il ne peut qu'etre ARCHIVE au fil de l'eau.
      -- Chaque collecte insere ce qu'elle voit et n'ecrase jamais une ligne existante par
      -- du vide. L'historique commence a la premiere collecte, exactement comme
      -- video_stat_snapshots.
      --
      -- "insights_at" a NULL distingue "pas encore mesuree" de "zero vue" — et il reste a
      -- NULL pour de bon sur une story vue par moins de cinq comptes, pour laquelle
      -- l'API refuse toute statistique.
      CREATE TABLE ig_stories (
        id            TEXT PRIMARY KEY,
        account_id    TEXT NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
        ig_media_id   TEXT NOT NULL,
        media_type    TEXT,
        permalink     TEXT,
        thumbnail_url TEXT,
        -- Horodatage complet renvoye par l'API, et le jour local qui en est tire. Le jour
        -- est stocke plutot que calcule a la lecture : c'est la cle de tous les comptages,
        -- et le recalculer a chaque requete referait la conversion de fuseau a chaque fois.
        posted_at     TEXT NOT NULL,
        date          TEXT NOT NULL,
        views         INTEGER,
        reach         INTEGER,
        replies       INTEGER,
        insights_at   TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL,
        UNIQUE (account_id, ig_media_id)
      );
      CREATE INDEX idx_ig_stories_date ON ig_stories(account_id, date);

      -- Les publications : posts, carrousels, reels. Rattrapables retroactivement, elles
      -- (deux ans de retention cote Meta), contrairement aux stories.
      CREATE TABLE ig_media (
        id            TEXT PRIMARY KEY,
        account_id    TEXT NOT NULL REFERENCES ig_accounts(id) ON DELETE CASCADE,
        ig_media_id   TEXT NOT NULL,
        media_type    TEXT,
        caption       TEXT,
        permalink     TEXT,
        thumbnail_url TEXT,
        posted_at     TEXT NOT NULL,
        date          TEXT NOT NULL,
        views         INTEGER,
        reach         INTEGER,
        likes         INTEGER,
        comments      INTEGER,
        saved         INTEGER,
        shares        INTEGER,
        -- NULL tant qu'aucune collecte n'a mesure la publication : l'ecran affiche alors
        -- un tiret et non un zero, meme regle que videos.stats.updatedAt.
        stats_at      TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL,
        UNIQUE (account_id, ig_media_id)
      );
      CREATE INDEX idx_ig_media_date ON ig_media(account_id, date);
    `,
  },
  {
    version: 21,
    name: 'sponsorship_awaiting_payment',
    // « En attente de paiement » : la video est livree, la marque doit l'argent. C'etait
    // jusqu'ici indistinguable de « en cours », alors que ce sont deux gestes differents
    // — l'un demande de monter, l'autre de relancer. C'est ce statut qui passe en tete de
    // la liste des sponsos : c'est le seul sur lequel on peut agir aujourd'hui.
    //
    // Elargir un CHECK impose de recreer la table : d'ou `rebuildsTable`, et la procedure
    // documentee par SQLite. Les colonnes sont reprises dans l'ordre exact de la table
    // actuelle (migration 5, puis "video_id" en 8 et "script" en 10) ; les index sont
    // recrees, le DROP les ayant emportes.
    rebuildsTable: true,
    up: `
      CREATE TABLE sponsorships_new (
        id               TEXT PRIMARY KEY,
        brand_id         TEXT REFERENCES brands(id) ON DELETE SET NULL,
        production_id    TEXT REFERENCES productions(id) ON DELETE SET NULL,
        channel_id       TEXT REFERENCES channels(id) ON DELETE SET NULL,
        revenue_entry_id TEXT REFERENCES revenue_entries(id) ON DELETE SET NULL,
        label            TEXT NOT NULL,
        amount_cents     INTEGER NOT NULL DEFAULT 0,
        status           TEXT NOT NULL DEFAULT 'discussion'
                         CHECK (status IN ('discussion','todo','in_progress',
                                           'awaiting_payment','paid','cancelled')),
        deadline         TEXT,
        paid_at          TEXT,
        notes            TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL,
        video_id         TEXT REFERENCES videos(id) ON DELETE SET NULL,
        script           TEXT NOT NULL DEFAULT ''
      );

      INSERT INTO sponsorships_new
        (id, brand_id, production_id, channel_id, revenue_entry_id, label, amount_cents,
         status, deadline, paid_at, notes, created_at, updated_at, video_id, script)
      SELECT id, brand_id, production_id, channel_id, revenue_entry_id, label, amount_cents,
             status, deadline, paid_at, notes, created_at, updated_at, video_id, script
        FROM sponsorships;

      DROP TABLE sponsorships;
      ALTER TABLE sponsorships_new RENAME TO sponsorships;

      CREATE INDEX idx_sponsorships_status ON sponsorships(status);
      CREATE INDEX idx_sponsorships_brand ON sponsorships(brand_id);
      CREATE INDEX idx_sponsorships_production ON sponsorships(production_id);
      CREATE INDEX idx_sponsorships_deadline ON sponsorships(deadline);
      CREATE INDEX idx_sponsorships_video ON sponsorships(video_id);
    `,
  },
  {
    version: 22,
    name: 'production_publication',
    // Ce qu'on tape dans le formulaire de mise en ligne : titre, description, hashtags,
    // tags, et la case « collaboration commerciale ». Ca vit sur la production et non sur
    // la ligne "videos" : c'est du brouillon, ecrit AVANT que la video existe.
    //
    // Les quatre textes sont NOT NULL DEFAULT '' comme "productions.script" : l'editeur
    // n'a alors jamais a distinguer « vide » de « pas encore renseigne ».
    //
    // "paid_promotion" est le seul NULLABLE, et c'est delibere : NULL veut dire « pas
    // encore tranche », auquel cas la case se deduit de la presence d'une sponso. Un
    // defaut a 0 aurait ecrase cette deduction des la premiere ouverture de l'onglet, et
    // une video sponsorisee serait partie sans sa mention. Meme parti pris que
    // "default_minutes", ou « je ne sais pas » et « zero » sont deux reponses distinctes.
    up: `
      ALTER TABLE productions ADD COLUMN publish_title TEXT NOT NULL DEFAULT '';
      ALTER TABLE productions ADD COLUMN publish_description TEXT NOT NULL DEFAULT '';
      ALTER TABLE productions ADD COLUMN publish_hashtags TEXT NOT NULL DEFAULT '';
      ALTER TABLE productions ADD COLUMN publish_tags TEXT NOT NULL DEFAULT '';
      ALTER TABLE productions ADD COLUMN paid_promotion INTEGER;
    `,
  },
  {
    version: 23,
    name: 'comments',
    // Les commentaires laisses sous les videos, archives au fil de l'eau et **tries a la
    // main** : encourageant (mur des commentaires), idee (propositions de la communaute),
    // ou ignore.
    //
    // "status" par defaut a 'new' et non 'ignored' : « pas encore trie » et « ecarte »
    // sont deux reponses differentes, et c'est la premiere qui alimente la file de tri.
    // La collecte ne le reecrit JAMAIS — un commentaire ignore doit le rester, meme si
    // YouTube le renvoie a chaque passage. C'est toute la raison de la cle unique
    // (channel_id, external_id).
    //
    // Deux colonnes pour la video, et c'est delibere. "video_external_id" est toujours
    // renseigne ; "video_id" ne l'est que si la vidéo a deja ete collectee. Les
    // commentaires arrivent aussi sur de vieilles sorties, hors de la fenetre de collecte
    // des vidéos : exiger la cle etrangere ferait perdre le commentaire, alors qu'on peut
    // parfaitement l'afficher avec un lien YouTube. Le rattachement se rattrape tout seul
    // a la collecte suivante ("linkVideos").
    //
    // "curated_at" vient gratuitement, comme "checked_at" des coches : il dit quand on a
    // tranche, sans champ supplementaire a tenir a jour.
    up: `
      CREATE TABLE comments (
        id                TEXT PRIMARY KEY,
        channel_id        TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        external_id       TEXT NOT NULL,
        video_id          TEXT REFERENCES videos(id) ON DELETE SET NULL,
        video_external_id TEXT,
        author_name       TEXT NOT NULL,
        author_avatar_url TEXT,
        author_channel_id TEXT,
        text              TEXT NOT NULL,
        like_count        INTEGER NOT NULL DEFAULT 0,
        published_at      TEXT NOT NULL,
        date              TEXT NOT NULL,
        status            TEXT NOT NULL DEFAULT 'new'
                          CHECK (status IN ('new','encouraging','idea','ignored')),
        curated_at        TEXT,
        created_at        TEXT NOT NULL,
        updated_at        TEXT NOT NULL,
        UNIQUE (channel_id, external_id)
      );
      CREATE INDEX idx_comments_status ON comments(status);
      CREATE INDEX idx_comments_date ON comments(date);
      CREATE INDEX idx_comments_video ON comments(video_id);
      CREATE INDEX idx_comments_pending ON comments(channel_id, video_external_id);
    `,
  },
  {
    version: 24,
    name: 'script_presets_and_shot_angles',
    // Deux referentiels au service du meme ecran : l'editeur de script.
    //
    // "script_presets" porte des GABARITS : leur contenu est copie dans le script a
    // l'insertion, il n'y reste pas lie. D'ou "content" en TEXT et non une reference —
    // un appel a l'action se retouche pour la video qu'on ecrit, et un bloc qui se
    // reecrirait tout seul depuis les parametres emporterait ces retouches.
    //
    // "shot_angles" et "production_shot_angles" reprennent exactement le decoupage de
    // "step_todos" / "production_todos" : un referentiel global, et du ponctuel qui n'a
    // de sens que sur une video. Les angles poses dans le script, eux, ne sont dans
    // aucune table — ce sont des marques HTML portant leur libelle et leur couleur, si
    // bien qu'un angle supprime du referentiel ne vide pas le script de ses annotations.
    up: `
      CREATE TABLE script_presets (
        id          TEXT PRIMARY KEY,
        label       TEXT NOT NULL,
        description TEXT,
        content     TEXT NOT NULL DEFAULT '',
        color       TEXT NOT NULL DEFAULT '#3b82f6',
        sort_order  INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );

      CREATE TABLE shot_angles (
        id          TEXT PRIMARY KEY,
        label       TEXT NOT NULL,
        description TEXT,
        color       TEXT NOT NULL DEFAULT '#3b82f6',
        sort_order  INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );

      CREATE TABLE production_shot_angles (
        id            TEXT PRIMARY KEY,
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        label         TEXT NOT NULL,
        description   TEXT,
        color         TEXT NOT NULL DEFAULT '#3b82f6',
        sort_order    INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_production_shot_angles ON production_shot_angles(production_id);
    `,
  },
  {
    version: 25,
    name: 'production_format',
    // Une video longue ou un short / reel. Une colonne et non une table a part : tout
    // le reste (script, creneaux, planning, produits, sponsos) est commun aux deux, et
    // seuls les menus les separent. L'ALTER suffit — un CHECK sur une colonne ajoutee
    // est admis par SQLite tant que le defaut est une constante, et toutes les lignes
    // existantes deviennent des videos, ce qu'elles etaient.
    up: `
      ALTER TABLE productions ADD COLUMN format TEXT NOT NULL DEFAULT 'video'
        CHECK (format IN ('video','short'));
      CREATE INDEX idx_productions_format ON productions(format);
    `,
  },
  {
    version: 26,
    name: 'idea_format',
    // Le carnet d'idees suit le menu ou on le lit : une idee de short notee depuis
    // "Shorts & Reels" n'a rien a faire sous la file des videos longues. Toutes les
    // idees deja notees l'ont ete depuis l'unique ecran de production qui existait :
    // elles deviennent des videos, ce qu'elles etaient.
    up: `
      ALTER TABLE ideas ADD COLUMN format TEXT NOT NULL DEFAULT 'video'
        CHECK (format IN ('video','short'));
    `,
  },
  {
    version: 27,
    name: 'integrations',
    // L'export vers Home Assistant (ex YouTube-Money-Exporter) : les comptes que le
    // studio va chercher en plus des siens, et les cles qui autorisent a le lire.
    //
    // - "integration_settings" : une ligne par source, creee a la premiere ecriture.
    //   Pas de ligne = active, une source jamais touchee n'est pas desactivee.
    // - "integration_credentials" : identifiants, une LIGNE par champ et non une colonne,
    //   comme les etapes de production — ajouter un champ ne demande aucune migration.
    //   Les secrets y sont CHIFFRES (AES-256-GCM, cle SECRETS_KEY hors de la base).
    // - "integration_snapshots" : le dernier resultat de chaque collecte distante. Un
    //   echec n'ecrit que "last_error" : la derniere bonne valeur reste publiee.
    // - "export_keys" : seule l'EMPREINTE du jeton est stockee. Le jeton n'est montre
    //   qu'une fois, a la creation ; une fuite de la base ne donne acces a rien.
    up: `
      CREATE TABLE integration_settings (
        provider   TEXT PRIMARY KEY,
        enabled    INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE integration_credentials (
        provider   TEXT NOT NULL,
        key        TEXT NOT NULL,
        value      TEXT NOT NULL,
        is_secret  INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (provider, key)
      );

      CREATE TABLE integration_snapshots (
        key             TEXT PRIMARY KEY,
        data            TEXT,
        fetched_at      TEXT,
        last_attempt_at TEXT,
        last_error      TEXT,
        duration_ms     INTEGER
      );

      CREATE TABLE export_keys (
        id           TEXT PRIMARY KEY,
        label        TEXT NOT NULL,
        token_hash   TEXT NOT NULL UNIQUE,
        prefix       TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        last_used_at TEXT
      );
    `,
  },
  {
    version: 28,
    name: 'todo_link',
    // Les taches de l'app Todo, affichees dans le planning.
    //
    // - La connexion vit sur "planning_settings", ligne unique, a cote de celle de
    //   l'agenda : c'est le meme ecran et la meme question. La cle API y est CHIFFREE
    //   (SecretBox, cle SECRETS_KEY hors de la base), comme les secrets de l'export.
    // - "todo_placements" porte l'HEURE donnee a une tache. L'app Todo n'a qu'un jour et
    //   une duree : l'heure n'existe que dans le planning, et c'est donc ici qu'elle se
    //   range. Pas de cle etrangere possible, la tache vit dans une autre base ; un
    //   placement dont la tache a change de jour ou disparu est nettoye a la lecture.
    up: `
      ALTER TABLE planning_settings ADD COLUMN todo_base_url TEXT;
      ALTER TABLE planning_settings ADD COLUMN todo_api_key TEXT;
      ALTER TABLE planning_settings ADD COLUMN todo_tags TEXT NOT NULL DEFAULT '';

      CREATE TABLE todo_placements (
        task_id    TEXT PRIMARY KEY,
        date       TEXT NOT NULL,
        start_time TEXT NOT NULL,
        minutes    INTEGER NOT NULL CHECK (minutes > 0),
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_todo_placements_date ON todo_placements (date);
    `,
  },
  {
    version: 29,
    name: 'external_apps',
    // Les applications externes ouvertes dans le studio (iframe), rangees dans une
    // famille du menu. Une ligne par app, pas une colonne par app : en ajouter une ne
    // demande aucune migration.
    //
    // "url" est nullable pour la seule sorte "todo" : l'adresse retombe alors sur celle
    // de la connexion Todo du planning. L'index unique partiel interdit une seconde app
    // "todo" - deux entrees Taches porteraient la meme pastille.
    up: `
      CREATE TABLE external_apps (
        id         TEXT PRIMARY KEY,
        kind       TEXT NOT NULL CHECK (kind IN ('todo', 'link')),
        name       TEXT NOT NULL,
        url        TEXT,
        icon       TEXT NOT NULL DEFAULT 'app-window',
        section    TEXT NOT NULL DEFAULT 'production'
                   CHECK (section IN ('production', 'audience', 'revenus', 'entreprise')),
        enabled    INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX idx_external_apps_todo ON external_apps (kind) WHERE kind = 'todo';
    `,
  },
  {
    version: 30,
    name: 'post_drafts',
    // Les brouillons de publication (Instagram) : un titre, une description, une date
    // prevue. Rien d'autre, volontairement - c'est un outil d'organisation, pas une
    // production : pas de script, pas de creneaux, pas d'etapes. Aucune cle vers
    // "ig_media" : une publication parue se lit dans Audience, le brouillon se supprime.
    up: `
      CREATE TABLE post_drafts (
        id           TEXT PRIMARY KEY,
        title        TEXT NOT NULL,
        description  TEXT NOT NULL DEFAULT '',
        planned_date TEXT,
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      CREATE INDEX idx_post_drafts_planned ON post_drafts (planned_date);
    `,
  },
  {
    version: 31,
    name: 'post_draft_steps',
    // Les cases d'une publication (montage, sous-titres, miniature, puis YouTube,
    // Instagram, TikTok) et son archivage. Les cases sont une liste fermee de six : une
    // colonne texte (cles separees par des virgules) suffit, une table de coches par
    // brouillon serait un referentiel pour six valeurs qui ne bougent pas.
    // "archived_at" pose = sortie de la liste ; toutes cases cochees = publication
    // validee, celle qui compte pour la pastille du menu.
    up: `
      ALTER TABLE post_drafts ADD COLUMN steps TEXT NOT NULL DEFAULT '';
      ALTER TABLE post_drafts ADD COLUMN archived_at TEXT;
      CREATE INDEX idx_post_drafts_archived ON post_drafts (archived_at);
    `,
  },
  {
    version: 32,
    name: 'ig_story_log',
    // Le nombre de stories publiees chaque jour, SAISI A LA MAIN : le profil public ne
    // les expose pas, et l'API Graph n'est plus branchee. Une ligne par jour, sans
    // compte : on ne suit qu'un profil. Pas de ligne = zero ; ecrire 0 supprime la ligne.
    up: `
      CREATE TABLE ig_story_log (
        date       TEXT PRIMARY KEY,
        count      INTEGER NOT NULL CHECK (count > 0),
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 33,
    name: 'steps_applies_from',
    // A partir de quand une etape ou une tache du referentiel s'applique aux videos :
    // seules les videos CREEES a partir de cet instant la portent. NULL = toutes les
    // videos, et c'est ce que recoit tout l'existant — les taches ont ete semees par la
    // migration 12, apres une partie des videos, et comparer a "created_at" les ferait
    // disparaitre des fiches anciennes. Les nouvelles lignes recoivent leur date de
    // creation.
    up: `
      ALTER TABLE production_steps ADD COLUMN applies_from TEXT;
      ALTER TABLE step_todos       ADD COLUMN applies_from TEXT;
    `,
  },
  {
    version: 34,
    name: 'production_notes',
    // Les notes d'une video, en petits "fichiers" : un titre, un contenu HTML (le meme
    // editeur que le script), autant qu'on veut. Elles partent avec la video (CASCADE).
    // Le champ unique "productions.notes" est repris dans une note "Notes" puis n'est
    // plus lu : la colonne reste, la supprimer imposerait de reconstruire la table.
    // Le texte brut est converti en HTML ici (echappement, paragraphes, sauts de ligne) :
    // laisse tel quel, marked fondrait chaque retour a la ligne dans un seul paragraphe.
    up: `
      CREATE TABLE production_notes (
        id            TEXT PRIMARY KEY,
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        title         TEXT NOT NULL DEFAULT '',
        content       TEXT NOT NULL DEFAULT '',
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX idx_production_notes_production ON production_notes (production_id);

      INSERT INTO production_notes (id, production_id, title, content, created_at, updated_at)
      SELECT
        lower(hex(randomblob(16))),
        id,
        'Notes',
        '<p>' || replace(replace(
          replace(replace(replace(replace(trim(notes), char(13), ''),
            '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
          char(10) || char(10), '</p><p>'), char(10), '<br>') || '</p>',
        updated_at,
        updated_at
      FROM productions
      WHERE notes IS NOT NULL AND trim(notes) <> '';
    `,
  },
  {
    version: 35,
    name: 'domadoo_snapshots',
    // L'historique Domadoo, pour naviguer dans le passé.
    //
    // "integration_snapshots" (migration 27) ne garde que le DERNIER résumé : parfait
    // pour l'export, muet pour une question comme "qui a rapporté en mars". Une ligne par
    // jour, CUMUL comme "channel_snapshots" ou "ig_account_snapshots" — Domadoo renvoie
    // déjà des totaux depuis toujours (clics, ventes validées, gains, solde) — pour que
    // les gains d'une période se lisent par simple différence de deux relevés, sans
    // jamais confondre "gagné sur la période" et "cumul depuis toujours".
    //
    // Les montants sont en CENTIMES (contrainte 2), convertis à l'écriture depuis les
    // euros que renvoie le scraper : la conversion vit une seule fois, jamais recalculée
    // à la lecture.
    up: `
      CREATE TABLE domadoo_snapshots (
        date                   TEXT PRIMARY KEY,
        clicks                 INTEGER,
        unique_clicks          INTEGER,
        approved_sales         INTEGER,
        earnings_cents         INTEGER,
        payments_cents         INTEGER,
        waiting_payments_cents INTEGER,
        balance_cents          INTEGER,
        waiting_sales_cents    INTEGER,
        created_at             TEXT NOT NULL
      );
    `,
  },
  {
    version: 36,
    name: 'export_selection',
    // Quelles chaînes et quels comptes Instagram comptent dans l'export.
    //
    // `SqliteLocalSourceRepository` sommait jusqu'ici TOUTES les chaînes et comptes non
    // archivés : impossible de publier une chaîne perso sur `/api/export` sans l'exclure
    // aussi du studio. Une colonne plutôt qu'une table de liaison — même raison que
    // `is_archived` juste à côté : la présence d'une ligne suffit, pas de jointure de plus
    // pour une question purement binaire. Défaut à 1 : l'export d'une base existante ne
    // change pas de forme tant que personne n'a décoché quoi que ce soit.
    up: `
      ALTER TABLE channels ADD COLUMN export_enabled INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE ig_accounts ADD COLUMN export_enabled INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 37,
    name: 'tiktok',
    // TikTok, suivi par son profil public — même architecture que l'ancien profil public
    // Instagram (avant le passage à l'API Graph) : TikTok n'ouvre son API officielle qu'à
    // des partenaires validés, hors de portée d'un studio individuel. Un domaine séparé et
    // non une "channel" ou un "ig_account" de plus : les compteurs (cœurs, pas de revenu,
    // pas de minutes vues) ne recoupent ni YouTube ni Instagram.
    up: `
      CREATE TABLE tiktok_accounts (
        id                TEXT PRIMARY KEY,
        username          TEXT NOT NULL UNIQUE,
        name              TEXT,
        profile_picture   TEXT,
        color             TEXT NOT NULL DEFAULT '#000000',
        is_archived       INTEGER NOT NULL DEFAULT 0,
        export_enabled    INTEGER NOT NULL DEFAULT 1,
        last_collected_at TEXT,
        created_at        TEXT NOT NULL,
        updated_at        TEXT NOT NULL
      );

      -- CUMUL, une ligne par jour : abonnés, abonnements, coeurs, vidéos. Même nature que
      -- "ig_account_snapshots" — ces valeurs ne se somment pas entre deux jours, on prend
      -- la dernière connue du bucket.
      CREATE TABLE tiktok_account_snapshots (
        account_id      TEXT NOT NULL REFERENCES tiktok_accounts(id) ON DELETE CASCADE,
        date            TEXT NOT NULL,
        followers_count INTEGER,
        following_count INTEGER,
        heart_count     INTEGER,
        video_count     INTEGER,
        created_at      TEXT NOT NULL,
        PRIMARY KEY (account_id, date)
      );

      -- Les vidéos visibles sur le profil public, avec leurs compteurs au moment du
      -- relevé. Contrairement aux stories Instagram, une vidéo TikTok reste lisible tant
      -- qu'elle n'est pas supprimée : l'historique n'a pas la fragilité des 24 heures.
      CREATE TABLE tiktok_videos (
        id            TEXT PRIMARY KEY,
        account_id    TEXT NOT NULL REFERENCES tiktok_accounts(id) ON DELETE CASCADE,
        video_id      TEXT NOT NULL,
        description   TEXT,
        permalink     TEXT,
        thumbnail_url TEXT,
        posted_at     TEXT NOT NULL,
        date          TEXT NOT NULL,
        views         INTEGER,
        likes         INTEGER,
        comments      INTEGER,
        shares        INTEGER,
        stats_at      TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL,
        UNIQUE (account_id, video_id)
      );
      CREATE INDEX idx_tiktok_videos_date ON tiktok_videos(account_id, date);
    `,
  },
  {
    version: 38,
    name: 'discord_snapshots',
    // Un relevé Discord n'a rien de quotidien comme Domadoo : la collecte tourne toutes
    // les heures et chaque passage est un point de mesure a part entiere ("le nombre de
    // gens et le nombre de connectes a chaque fetch"). D'ou un INSERT par collecte plutot
    // qu'un upsert par jour, et un horodatage complet plutot qu'une simple date.
    up: `
      CREATE TABLE discord_snapshots (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        fetched_at      TEXT NOT NULL,
        members         INTEGER,
        members_online  INTEGER
      );
      CREATE INDEX idx_discord_snapshots_fetched_at ON discord_snapshots(fetched_at);
    `,
  },
  {
    version: 39,
    name: 'videos_is_short',
    // Short ou video classique, deduit de la duree et du ratio (voir "fetchVideoFormats").
    // Nullable : NULL veut dire "pas encore classee", et c'est ce qui fait redemander la
    // video au passage suivant. Un defaut a 0 ferait passer tout l'historique pour des
    // videos classiques sans que rien ne le rattrape.
    up: `
      ALTER TABLE videos ADD COLUMN is_short INTEGER;
    `,
  },
  {
    version: 40,
    name: 'dashboard_widgets',
    // Le dashboard compose : une ligne par bloc pose, designe par son identifiant de
    // catalogue ("block_id", cote front) et jamais par une copie de ses donnees. Le bloc
    // reste sur sa page d'origine. Unique : un bloc ne figure qu'une fois, et c'est ce qui
    // permet a l'icone d'ajout de se lire comme un interrupteur. NULL sur les retouches =
    // titre, description et icone d'origine. Aucune ligne a la creation : le dashboard
    // part vide et se remplit depuis les autres ecrans.
    up: `
      CREATE TABLE dashboard_widgets (
        id          TEXT PRIMARY KEY,
        block_id    TEXT NOT NULL UNIQUE,
        title       TEXT,
        description TEXT,
        icon        TEXT,
        width       INTEGER NOT NULL DEFAULT 1 CHECK (width BETWEEN 1 AND 6),
        sort_order  INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
    `,
  },
  {
    version: 41,
    name: 'videos_is_short_reclassify',
    // Le classement se fait desormais par les onglets de la chaine (playlists "UUSH" /
    // "UULF"), exacts, au lieu de la regle duree + ratio, qui se trompait sur un Short de
    // trois minutes en 16:9 ou une video verticale courte. On oublie donc l'ancien
    // classement : tout est reclasse aux collectes suivantes. Rien ne depend de la
    // colonne, la vider ne coute qu'un passage.
    up: `
      UPDATE videos SET is_short = NULL;
    `,
  },
  {
    version: 42,
    name: 'videos_hidden_from_latest',
    // Le classement Short / classique est abandonne : il ne tenait pas ses promesses. A la
    // place, on masque a la main une video de "Dernieres sorties" ("hidden_at"), et cette
    // liste seule en tient compte. DROP COLUMN ne reconstruit pas la table (aucun index ni
    // contrainte sur "is_short") : pas de ON DELETE declenche, rien ne se detache.
    up: `
      ALTER TABLE videos DROP COLUMN is_short;
      ALTER TABLE videos ADD COLUMN hidden_at TEXT;
    `,
  },
  {
    version: 43,
    name: 'dashboard_widgets_variant',
    // Les titres de section du dashboard : des lignes comme les autres ("block_id"
    // "heading.<aleatoire>", donc autant qu'on veut malgre l'unicite), dont le texte vit
    // dans "title", l'icone dans "icon", et le style dans cette colonne (h1, h2, h3,
    // label, divider). Generique plutot que "heading_level" : c'est une variante
    // d'affichage, et un futur bloc pourrait en avoir une.
    up: `
      ALTER TABLE dashboard_widgets ADD COLUMN variant TEXT;

      -- L'en-tete fixe de l'ecran devient un titre comme les autres, en tete : modifiable,
      -- deplacable, supprimable. Rien d'autre ne l'ecrit, il ne revient pas si on l'efface.
      INSERT INTO dashboard_widgets
        (id, block_id, title, description, variant, width, sort_order, created_at, updated_at)
      VALUES
        (lower(hex(randomblob(16))), 'heading.dashboard', 'Dashboard',
         'Les blocs que tu as choisis, sur tous tes appareils.', 'h1', 6, 0,
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    `,
  },
  {
    version: 44,
    name: 'app_preferences',
    // Les preferences partagees entre appareils (la barre du bas mobile en tete) : une
    // ligne par cle, valeur JSON. Une table cle/valeur plutot qu'une colonne par reglage :
    // en ajouter un ne doit pas demander de migration. Celles propres a un appareil
    // restent dans le navigateur.
    up: `
      CREATE TABLE app_preferences (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 45,
    name: 'app_branding',
    // Le nom et le logo de l'application, regles dans Parametres -> Personnalisation.
    // Ligne unique, comme "company". "name" NULL = le nom par defaut ; "logo_version" NULL
    // = pas de logo, les icones livrees avec le front servent. Les icones sont des PNG deja
    // redimensionnes par le navigateur (canvas) : l'API n'a aucune dependance d'image a
    // compiler, elle les range et les ressert tels quels.
    up: `
      CREATE TABLE app_branding (
        id           TEXT PRIMARY KEY CHECK (id = 'default'),
        name         TEXT,
        logo_version TEXT,
        updated_at   TEXT NOT NULL
      );
      INSERT INTO app_branding (id, updated_at)
      VALUES ('default', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

      CREATE TABLE app_branding_icons (
        key  TEXT PRIMARY KEY,
        data BLOB NOT NULL
      );
    `,
  },
  {
    version: 46,
    name: 'amazon_snapshots',
    // L'historique d'Amazon Partenaires : un releve par jour, comme "domadoo_snapshots",
    // pour que Affiliations -> Amazon navigue dans le passe ("integration_snapshots" ne
    // garde que le dernier). Difference de nature avec Domadoo : ce sont des cumuls DU
    // MOIS EN COURS, remis a zero le 1er par Amazon - le dernier releve d'un mois vaut son
    // total. Montants en CENTIMES. Le taux de conversion n'est pas stocke : c'est un ratio,
    // recalcule sur n'importe quelle periode.
    //
    // Le dernier releve deja collecte est repris, pour que l'ecran ne parte pas vide.
    up: `
      CREATE TABLE amazon_snapshots (
        date                   TEXT PRIMARY KEY,
        clicks                 INTEGER,
        items_ordered          INTEGER,
        items_shipped          INTEGER,
        items_returned         INTEGER,
        shipped_revenue_cents  INTEGER,
        earnings_cents         INTEGER,
        waiting_payments_cents INTEGER,
        created_at             TEXT NOT NULL
      );

      INSERT INTO amazon_snapshots
        (date, clicks, items_ordered, items_shipped, items_returned, shipped_revenue_cents,
         earnings_cents, waiting_payments_cents, created_at)
      SELECT substr(fetched_at, 1, 10),
             json_extract(data, '$.thisMonth.clicks'),
             json_extract(data, '$.thisMonth.itemsOrdered'),
             json_extract(data, '$.thisMonth.itemsShipped'),
             json_extract(data, '$.thisMonth.itemsReturned'),
             CAST(round(json_extract(data, '$.thisMonth.sumItemsShipped') * 100) AS INTEGER),
             CAST(round(json_extract(data, '$.thisMonth.earnings') * 100) AS INTEGER),
             CAST(round(json_extract(data, '$.waitingPayments') * 100) AS INTEGER),
             strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      FROM integration_snapshots
      WHERE key = 'amazon' AND data IS NOT NULL AND fetched_at IS NOT NULL;
    `,
  },
  {
    version: 47,
    name: 'external_apps_local_url',
    // L'adresse d'une app sur le reseau local, a cote de "url" (l'adresse externe). Le
    // navigateur choisit : ouvert par une IP privee, il prend la locale ; par un nom de
    // domaine, l'externe. Facultative : une app n'a souvent qu'une seule adresse.
    up: `
      ALTER TABLE external_apps ADD COLUMN local_url TEXT;
    `,
  },
  {
    version: 48,
    name: 'goals',
    // Les objectifs de l'ecran Succes : une metrique (et sa chaine ou son compte), une
    // fenetre de temps, une valeur de depart et une cible. La progression n'est pas
    // stockee : elle se recalcule a chaque lecture depuis l'historique, comme les paliers.
    // "start_value" l'est, elle : relevee a la creation, elle reste modifiable.
    // "entity_id" sans cle etrangere : il designe une chaine OU un compte selon la metrique.
    up: `
      CREATE TABLE goals (
        id           TEXT PRIMARY KEY,
        title        TEXT NOT NULL DEFAULT '',
        metric       TEXT NOT NULL,
        entity_id    TEXT,
        start_date   TEXT NOT NULL,
        end_date     TEXT NOT NULL,
        start_value  REAL NOT NULL,
        target_value REAL NOT NULL,
        color        TEXT NOT NULL,
        sort_order   INTEGER NOT NULL DEFAULT 0,
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
    `,
  },
  {
    version: 49,
    name: 'todo_links',
    // Ce que le studio a pose dans l'app Todo (sortie d'une video, case du tableau legal),
    // par cle metier. La ligne n'est jamais supprimee : une tache effacee a la main dans
    // Todo ne doit pas revenir a la synchro suivante. "done" est le dernier etat connu des
    // deux cotes, et c'est lui qui dit lequel a bouge depuis (synchro dans les deux sens).
    up: `
      CREATE TABLE todo_links (
        key        TEXT PRIMARY KEY,
        task_id    TEXT NOT NULL,
        done       INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 50,
    name: 'mails',
    // La boite mail dans le studio. "mail_settings" est une ligne unique, comme "company" :
    // connexion IMAP/SMTP (le mot de passe et la cle de l'IA sont CHIFFRES par SecretBox),
    // signature et tarifs repris par les brouillons de l'IA.
    // "mail_messages" est une copie locale des dossiers suivis (boite de reception et
    // envoyes) : l'IMAP ne sait ni grouper en fils ni chercher vite, et les rattachements
    // doivent survivre a un message deplace. "removed_at" marque ce qui a quitte le dossier
    // sur le serveur, sans rien supprimer : un fil rattache a une video garde son historique.
    // "mail_threads" ne porte que ce qui nous appartient : marque, video, resume, note.
    up: `
      CREATE TABLE mail_settings (
        id              TEXT PRIMARY KEY,
        imap_host       TEXT,
        imap_port       INTEGER NOT NULL DEFAULT 993,
        imap_secure     INTEGER NOT NULL DEFAULT 1,
        smtp_host       TEXT,
        smtp_port       INTEGER NOT NULL DEFAULT 465,
        smtp_secure     INTEGER NOT NULL DEFAULT 1,
        username        TEXT,
        password        TEXT,
        from_name       TEXT NOT NULL DEFAULT '',
        from_address    TEXT,
        signature       TEXT NOT NULL DEFAULT '',
        rates           TEXT NOT NULL DEFAULT '',
        sync_days       INTEGER NOT NULL DEFAULT 60,
        ai_api_key      TEXT,
        ai_model        TEXT,
        last_sync_at    TEXT,
        last_sync_error TEXT,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL
      );
      INSERT INTO mail_settings (id, created_at, updated_at)
        VALUES ('default', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

      CREATE TABLE mail_folders (
        path         TEXT PRIMARY KEY,
        role         TEXT NOT NULL CHECK (role IN ('inbox', 'sent')),
        uid_validity TEXT,
        last_uid     INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE mail_messages (
        id               TEXT PRIMARY KEY,
        folder           TEXT NOT NULL,
        uid              INTEGER NOT NULL,
        message_id       TEXT NOT NULL,
        in_reply_to      TEXT,
        refs             TEXT NOT NULL DEFAULT '',
        thread_id        TEXT NOT NULL,
        from_name        TEXT NOT NULL DEFAULT '',
        from_address     TEXT NOT NULL DEFAULT '',
        to_json          TEXT NOT NULL DEFAULT '[]',
        cc_json          TEXT NOT NULL DEFAULT '[]',
        subject          TEXT NOT NULL DEFAULT '',
        date             TEXT NOT NULL,
        snippet          TEXT NOT NULL DEFAULT '',
        text_body        TEXT NOT NULL DEFAULT '',
        html_body        TEXT,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        seen             INTEGER NOT NULL DEFAULT 0,
        outgoing         INTEGER NOT NULL DEFAULT 0,
        ai_summary       TEXT,
        removed_at       TEXT,
        created_at       TEXT NOT NULL,
        UNIQUE (folder, uid)
      );
      CREATE INDEX idx_mail_messages_thread ON mail_messages (thread_id);
      CREATE INDEX idx_mail_messages_message_id ON mail_messages (message_id);
      CREATE INDEX idx_mail_messages_date ON mail_messages (date);

      CREATE TABLE mail_threads (
        id            TEXT PRIMARY KEY,
        brand_id      TEXT REFERENCES brands (id) ON DELETE SET NULL,
        production_id TEXT REFERENCES productions (id) ON DELETE SET NULL,
        note_id       TEXT,
        summary       TEXT,
        summary_at    TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
    `,
  },
  {
    version: 51,
    name: 'mail_self_signed',
    // Proton Mail Bridge presente un certificat auto-signe : sans cette case, IMAP et
    // SMTP refusent la connexion. Desactivee par defaut, et pour ce seul serveur.
    up: `
      ALTER TABLE mail_settings ADD COLUMN allow_self_signed INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 52,
    name: 'mail_addresses',
    // Une boite Proton (Bridge) melange toutes les adresses du compte dans une seule INBOX.
    // "addresses" : celles qu'on suit (une par ligne, vide = toutes). "recipients" : les
    // adresses auxquelles un message a ete ecrit (To, Cc, Delivered-To, X-Original-To), en
    // minuscules, entourees d'espaces pour un instr() sans faux positif. L'existant est
    // repris depuis To et Cc, les seuls en-tetes deja stockes.
    up: `
      ALTER TABLE mail_settings ADD COLUMN addresses TEXT NOT NULL DEFAULT '';
      ALTER TABLE mail_messages ADD COLUMN recipients TEXT NOT NULL DEFAULT '';
      UPDATE mail_messages SET recipients = ' ' || COALESCE((
        SELECT group_concat(lower(json_extract(entry.value, '$.address')), ' ')
          FROM (SELECT value FROM json_each(mail_messages.to_json)
                UNION ALL
                SELECT value FROM json_each(mail_messages.cc_json)) AS entry
      ), '') || ' ';
    `,
  },
  {
    version: 53,
    name: 'ai_settings',
    // L'assistant IA quitte les reglages mail pour Parametres -> API : il servira a autre
    // chose que les mails. La cle chiffree est recopiee telle quelle (un chiffre ne se
    // reecrit pas en SQL) : ManageAi la relit sous l'ancien contexte puis la rechiffre.
    // Les colonnes "ai_api_key" / "ai_model" de "mail_settings" restent, mortes.
    up: `
      CREATE TABLE ai_settings (
        id         TEXT PRIMARY KEY,
        api_key    TEXT,
        model      TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO ai_settings (id, api_key, model, created_at, updated_at)
        SELECT 'default', ai_api_key, ai_model, created_at, updated_at
          FROM mail_settings WHERE id = 'default';
      INSERT OR IGNORE INTO ai_settings (id, created_at, updated_at)
        VALUES ('default', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    `,
  },
  {
    version: 54,
    name: 'mail_folders_attachments',
    // "move_folders" : les dossiers du serveur proposes pour ranger un fil (une ligne par
    // chemin). "note_body" : la partie redigee par l'IA de la note de video, gardee pour
    // reecrire la note quand une piece jointe arrive sans rappeler l'IA.
    // "mail_attachments" : une ligne par piece jointe ; "data" n'est rempli qu'a la demande
    // (telechargement, note de video, rangement) — la boite entiere n'a pas a peser dans la
    // base. Pas de cle etrangere : une piece deja telechargee doit survivre a un message
    // reimporte, c'est elle que pointent les notes. Reprise des metadonnees existantes.
    up: `
      ALTER TABLE mail_settings ADD COLUMN move_folders TEXT NOT NULL DEFAULT '';
      ALTER TABLE mail_threads ADD COLUMN note_body TEXT;
      CREATE TABLE mail_attachments (
        id           TEXT PRIMARY KEY,
        message_id   TEXT NOT NULL,
        position     INTEGER NOT NULL,
        filename     TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size         INTEGER NOT NULL,
        data         BLOB,
        created_at   TEXT NOT NULL,
        UNIQUE (message_id, position)
      );
      INSERT INTO mail_attachments (id, message_id, position, filename, content_type, size, created_at)
        SELECT lower(hex(randomblob(16))), m.id, CAST(a.key AS INTEGER),
               COALESCE(json_extract(a.value, '$.filename'), 'piece jointe'),
               COALESCE(json_extract(a.value, '$.contentType'), 'application/octet-stream'),
               COALESCE(json_extract(a.value, '$.size'), 0),
               m.created_at
          FROM mail_messages m, json_each(m.attachments_json) a;
    `,
  },
  {
    version: 55,
    name: 'mail_followed_folders',
    // Les dossiers de rangement se relevent aussi, pour etre lisibles dans l'ecran : le role
    // "folder" s'ajoute. Elargir un CHECK impose de recreer la table ; aucune cle etrangere
    // ne la vise, donc pas besoin de "rebuildsTable". Un index aide a lire un dossier.
    up: `
      CREATE TABLE mail_folders_new (
        path         TEXT PRIMARY KEY,
        role         TEXT NOT NULL CHECK (role IN ('inbox', 'sent', 'folder')),
        uid_validity TEXT,
        last_uid     INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO mail_folders_new SELECT path, role, uid_validity, last_uid FROM mail_folders;
      DROP TABLE mail_folders;
      ALTER TABLE mail_folders_new RENAME TO mail_folders;
      CREATE INDEX idx_mail_messages_folder ON mail_messages (folder);
    `,
  },
  {
    version: 56,
    name: 'ai_credit',
    // Anthropic n'expose pas le solde de credits : il se releve a la main dans la Console.
    // "credit_balance_cents" est ce releve (dollars en centimes), "credit_spent_micros" ce
    // que le studio a consomme depuis (millioniemes de dollar : un appel coute moins d'un
    // centime). "credit_exhausted_at" : l'API a repondu que le solde etait epuise.
    up: `
      ALTER TABLE ai_settings ADD COLUMN credit_balance_cents INTEGER;
      ALTER TABLE ai_settings ADD COLUMN credit_set_at TEXT;
      ALTER TABLE ai_settings ADD COLUMN credit_spent_micros INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE ai_settings ADD COLUMN credit_exhausted_at TEXT;
    `,
  },
  {
    version: 57,
    name: 'production_discord_announcement',
    // Quand la sortie a ete annoncee sur Discord : c'est ce qui grise le bouton.
    up: `
      ALTER TABLE productions ADD COLUMN discord_announced_at TEXT;
    `,
  },
  {
    version: 58,
    name: 'mcp_access',
    // Le serveur MCP. "scope" separe les cles : celle de Home Assistant lit des chiffres,
    // celle du MCP lit les mails et pilote le chronometre. Une cle existante reste "export".
    //
    // "mail_drafts" : une reponse preparee depuis le MCP, qui attend un geste humain.
    // Seule l'EMPREINTE du jeton de confirmation est stockee. "sending_at" reserve
    // l'envoi : deux clics ne doivent pas faire partir deux mails.
    up: `
      ALTER TABLE export_keys ADD COLUMN scope TEXT NOT NULL DEFAULT 'export'
        CHECK (scope IN ('export', 'mcp'));

      CREATE TABLE mail_drafts (
        id           TEXT PRIMARY KEY,
        thread_id    TEXT NOT NULL,
        from_address TEXT,
        to_json      TEXT NOT NULL,
        cc_json      TEXT NOT NULL DEFAULT '[]',
        subject      TEXT NOT NULL,
        body         TEXT NOT NULL,
        signature    TEXT NOT NULL DEFAULT '',
        token_hash   TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        sending_at   TEXT
      );
      CREATE INDEX idx_mail_drafts_created ON mail_drafts(created_at);
    `,
  },
  {
    version: 59,
    name: 'miniatures : reglages OpenAI, banque d images et miniatures generees',
    up: `
      CREATE TABLE thumbnail_settings (
        id             TEXT PRIMARY KEY,
        api_key        TEXT,
        model          TEXT,
        quality        TEXT NOT NULL DEFAULT 'high' CHECK (quality IN ('low', 'medium', 'high')),
        general_prompt TEXT NOT NULL DEFAULT '',
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      INSERT INTO thumbnail_settings (id, created_at, updated_at)
      VALUES ('default', datetime('now'), datetime('now'));

      CREATE TABLE thumbnail_assets (
        id         TEXT PRIMARY KEY,
        label      TEXT NOT NULL,
        mime_type  TEXT NOT NULL,
        data       BLOB NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE thumbnails (
        id            TEXT PRIMARY KEY,
        production_id TEXT REFERENCES productions(id) ON DELETE SET NULL,
        title         TEXT,
        format        TEXT NOT NULL CHECK (format IN ('16:9', '9:16')),
        prompt        TEXT NOT NULL DEFAULT '',
        mime_type     TEXT NOT NULL,
        data          BLOB NOT NULL,
        created_at    TEXT NOT NULL
      );
      CREATE INDEX idx_thumbnails_production ON thumbnails(production_id, created_at);
    `,
  },
  {
    version: 60,
    name: 'miniatures enregistrees sur une video',
    up: `
      -- Une miniature enregistree est celle qu on garde pour la video (onglet Miniatures de
      -- la fiche) ; les autres ne sont que l historique des generations.
      ALTER TABLE thumbnails ADD COLUMN saved_at TEXT;
      CREATE INDEX idx_thumbnails_saved ON thumbnails(production_id, saved_at);
    `,
  },
  {
    version: 61,
    name: 'carnet de contacts des marques',
    up: `
      -- Une personne chez une marque, une fois par adresse (en minuscules). Rempli par les
      -- fils de mails rattaches a la marque ; "hidden_at" retire du carnet sans oublier,
      -- pour qu un contact ecarte ne revienne pas au releve suivant.
      CREATE TABLE brand_contacts (
        id              TEXT PRIMARY KEY,
        brand_id        TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
        email           TEXT NOT NULL,
        name            TEXT NOT NULL DEFAULT '',
        role            TEXT NOT NULL DEFAULT '',
        phone           TEXT NOT NULL DEFAULT '',
        notes           TEXT NOT NULL DEFAULT '',
        source          TEXT NOT NULL CHECK (source IN ('mail', 'manual')),
        last_contact_at TEXT,
        hidden_at       TEXT,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        UNIQUE (brand_id, email)
      );
      CREATE INDEX idx_brand_contacts_brand ON brand_contacts(brand_id);

      -- Le contact deja saisi sur la fiche de la marque.
      INSERT OR IGNORE INTO brand_contacts
        (id, brand_id, email, name, source, created_at, updated_at)
      SELECT lower(hex(randomblob(16))), id, lower(trim(contact_email)),
             coalesce(trim(contact_name), ''), 'manual', created_at, updated_at
      FROM brands
      WHERE contact_email IS NOT NULL AND instr(contact_email, '@') > 0;

      -- Les fils deja rattaches : expediteurs des messages recus, destinataires des messages
      -- envoyes, sans mes propres adresses (celles qui ont expedie un message envoye).
      WITH mine AS (
        SELECT DISTINCT lower(from_address) AS address FROM mail_messages WHERE outgoing = 1
      ),
      people AS (
        SELECT t.brand_id, lower(m.from_address) AS email, m.from_name AS name, m.date
        FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id
        WHERE t.brand_id IS NOT NULL AND m.outgoing = 0
        UNION ALL
        SELECT t.brand_id, lower(json_extract(r.value, '$.address')),
               coalesce(json_extract(r.value, '$.name'), ''), m.date
        FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id,
             json_each(m.to_json) r
        WHERE t.brand_id IS NOT NULL AND m.outgoing = 1
        UNION ALL
        SELECT t.brand_id, lower(json_extract(r.value, '$.address')),
               coalesce(json_extract(r.value, '$.name'), ''), m.date
        FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id,
             json_each(m.cc_json) r
        WHERE t.brand_id IS NOT NULL AND m.outgoing = 1
      )
      INSERT INTO brand_contacts
        (id, brand_id, email, name, source, last_contact_at, created_at, updated_at)
      SELECT lower(hex(randomblob(16))), brand_id, email, max(name), 'mail', max(date),
             strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      FROM people
      WHERE instr(email, '@') > 0 AND email NOT IN (SELECT address FROM mine)
      GROUP BY brand_id, email
      ON CONFLICT (brand_id, email) DO UPDATE SET last_contact_at = excluded.last_contact_at;
    `,
  },
  {
    version: 62,
    name: 'publications rattachees a une video, case metricool',
    up: `
      -- Le teaser et les inserts tires d une video gardent le lien vers elle, pour naviguer
      -- de l une a l autre. Supprimer la video detache la publication.
      ALTER TABLE post_drafts ADD COLUMN production_id TEXT
        REFERENCES productions(id) ON DELETE SET NULL;
      CREATE INDEX idx_post_drafts_production ON post_drafts(production_id);

      -- Nouvelle case "metricool" : les publications deja archivees sont passees par la.
      -- La case "sous_titres" disparait d elle-meme a la lecture (liste fermee cote code).
      UPDATE post_drafts
         SET steps = CASE WHEN steps = '' THEN 'metricool' ELSE steps || ',metricool' END
       WHERE archived_at IS NOT NULL
         AND instr(',' || steps || ',', ',metricool,') = 0;
    `,
  },
  {
    version: 63,
    name: 'banc d essai de la publication directe',
    up: `
      -- Production -> Publish, temporaire : la video vit sur le disque, la table ne garde
      -- que ses metadonnees et le jeton de son adresse publique (Meta vient la chercher).
      CREATE TABLE publish_uploads (
        id           TEXT PRIMARY KEY,
        file_name    TEXT NOT NULL,
        mime_type    TEXT NOT NULL,
        size_bytes   INTEGER NOT NULL,
        public_token TEXT NOT NULL UNIQUE,
        created_at   TEXT NOT NULL
      );

      -- Un envoi par plateforme et par cible (chaine, compte).
      CREATE TABLE publish_attempts (
        id          TEXT PRIMARY KEY,
        upload_id   TEXT NOT NULL REFERENCES publish_uploads(id) ON DELETE CASCADE,
        platform    TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'tiktok')),
        target_id   TEXT NOT NULL,
        target_name TEXT NOT NULL,
        status      TEXT NOT NULL CHECK (status IN
                      ('uploading', 'processing', 'ready', 'publishing', 'published', 'failed')),
        privacy     TEXT,
        title       TEXT NOT NULL DEFAULT '',
        external_id TEXT,
        url         TEXT,
        error       TEXT,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE INDEX idx_publish_attempts_upload ON publish_attempts(upload_id);
    `,
  },
  {
    version: 64,
    name: 'miniature posee sur un envoi YouTube',
    up: `
      ALTER TABLE publish_attempts ADD COLUMN thumbnail_set_at TEXT;
    `,
  },
  {
    version: 65,
    name: 'connexions OAuth TikTok',
    up: `
      -- Une ligne par compte TikTok connecte (Login Kit), pour publier depuis
      -- Production -> Publish. Jetons chiffres (SecretBox). Sans lien avec tiktok_accounts,
      -- qui suit le profil public sans jeton.
      CREATE TABLE tiktok_connections (
        id                 TEXT PRIMARY KEY,
        open_id            TEXT NOT NULL UNIQUE,
        username           TEXT,
        display_name       TEXT,
        avatar_url         TEXT,
        scopes             TEXT NOT NULL DEFAULT '',
        access_token       TEXT NOT NULL,
        refresh_token      TEXT NOT NULL,
        access_expires_at  TEXT NOT NULL,
        refresh_expires_at TEXT NOT NULL,
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL
      );
    `,
  },
  {
    version: 66,
    name: 'shorts : video, heure et plateformes sur les publications',
    up: `
      -- Production -> Shorts (ex-Publications) : une publication porte sa video (un depot
      -- de publish_uploads, fichier sur le disque), l heure de mise en ligne (instant UTC)
      -- et les plateformes visees (les trois par defaut). publish_started_at est pose au
      -- lancement : c est lui qui empeche une seconde mise en ligne.
      ALTER TABLE post_drafts ADD COLUMN upload_id TEXT
        REFERENCES publish_uploads(id) ON DELETE SET NULL;
      ALTER TABLE post_drafts ADD COLUMN scheduled_at TEXT;
      ALTER TABLE post_drafts ADD COLUMN platforms TEXT NOT NULL
        DEFAULT 'youtube,instagram,tiktok';
      ALTER TABLE post_drafts ADD COLUMN publish_started_at TEXT;
      CREATE INDEX idx_post_drafts_scheduled ON post_drafts(scheduled_at)
        WHERE publish_started_at IS NULL;
    `,
  },
  {
    version: 67,
    name: 'shorts : options de publication et couverture',
    up: `
      -- Tout ce qui part avec la video, plateforme par plateforme (hashtags, tags YouTube,
      -- visibilite, reel d essai...), en JSON : une option de plus ne demande aucune
      -- migration, et les valeurs absentes retombent sur leur defaut a la lecture.
      ALTER TABLE post_drafts ADD COLUMN publish_options TEXT NOT NULL DEFAULT '{}';

      -- La couverture (miniature YouTube, couverture Instagram), a part : les listes ne
      -- lisent jamais l image.
      CREATE TABLE post_draft_covers (
        draft_id   TEXT PRIMARY KEY REFERENCES post_drafts(id) ON DELETE CASCADE,
        data       BLOB NOT NULL,
        mime_type  TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 68,
    name: 'productions : test A/B des titres et miniatures',
    up: `
      -- Le test A/B d'une video, en JSON : deux titres en plus du titre public (A), et
      -- une miniature par variante (A, B, C). Une colonne et non une table : trois
      -- variantes fixes, lues et ecrites toujours ensemble.
      ALTER TABLE productions ADD COLUMN ab_test TEXT NOT NULL DEFAULT '{}';
    `,
  },
  {
    version: 69,
    name: 'miniatures : espace de travail par video (tete et produit)',
    up: `
      -- Les deux images qu'une video envoie par defaut a la generation de miniature : la
      -- tete et la photo du produit. Une ligne par emplacement, a part des listes.
      CREATE TABLE production_workspace_images (
        production_id TEXT NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
        slot          TEXT NOT NULL CHECK (slot IN ('head', 'product')),
        mime_type     TEXT NOT NULL,
        data          BLOB NOT NULL,
        updated_at    TEXT NOT NULL,
        PRIMARY KEY (production_id, slot)
      );
    `,
  },
  {
    version: 70,
    name: 'assistant IA : réglages par fournisseur',
    up: `
      ALTER TABLE ai_settings ADD COLUMN active_provider TEXT NOT NULL DEFAULT 'anthropic'
        CHECK (active_provider IN ('anthropic', 'openai'));
      ALTER TABLE ai_settings ADD COLUMN credit_unpriced INTEGER NOT NULL DEFAULT 0;
      INSERT INTO ai_settings (id, created_at, updated_at)
        VALUES ('openai', datetime('now'), datetime('now'));
    `,
  },
  {
    version: 71,
    name: 'mails : connexion Gmail via OAuth',
    up: `
      ALTER TABLE mail_settings ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'password'
        CHECK (auth_mode IN ('password', 'gmail_oauth'));
      ALTER TABLE mail_settings ADD COLUMN gmail_oauth TEXT;
    `,
  },
  {
    version: 72,
    name: 'assistant IA : un fournisseur par tache',
    up: `
      -- Le fournisseur choisi pour une tache (script, titres, redaction de mails...).
      -- Pas de ligne = le fournisseur par defaut (ai_settings.active_provider). Une ligne
      -- par tache et non une colonne : ajouter une tache ne demande aucune migration.
      -- Cle admin OpenAI (chiffree), facultative : seule a pouvoir lire la depense reelle.
      ALTER TABLE ai_settings ADD COLUMN admin_key TEXT;
      CREATE TABLE ai_task_routes (
        task     TEXT PRIMARY KEY,
        provider TEXT NOT NULL CHECK (provider IN ('anthropic', 'openai'))
      );
    `,
  },
  {
    version: 73,
    name: 'assistant IA : desactiver un fournisseur',
    up: `
      -- Un fournisseur qu'on n'utilise pas se desactive sans perdre sa cle ni ses reglages.
      ALTER TABLE ai_settings ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 74,
    name: 'instagram : journal des DM automatiques',
    up: `
      -- Un DM envoye (ou refuse) par commentaire. comment_id unique : un commentaire ne
      -- declenche jamais deux fois ; commenter_key (identifiant ou pseudo) evite de
      -- re-ecrire a quelqu'un qui commente plusieurs fois le meme reel.
      CREATE TABLE ig_auto_dm_log (
        id TEXT PRIMARY KEY,
        draft_id TEXT NOT NULL,
        comment_id TEXT NOT NULL UNIQUE,
        commenter_key TEXT NOT NULL,
        commenter_username TEXT,
        status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
        error TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_ig_auto_dm_log_draft ON ig_auto_dm_log (draft_id, commenter_key);
    `,
  },
  {
    version: 75,
    name: 'lives : reperage des directs et carnet d idees de lives',
    up: `
      -- Date de debut reelle d un direct, lue dans liveStreamingDetails (videos.list).
      -- NULL = pas un direct (ou pas encore releve) : YouTube est la seule source fiable.
      ALTER TABLE videos ADD COLUMN live_started_at TEXT;
      CREATE INDEX idx_videos_live ON videos (live_started_at) WHERE live_started_at IS NOT NULL;

      -- Les lives a faire. La date est facultative (une idee se note avant d avoir un jour),
      -- l heure aussi ; avec une date, le live apparait dans le planning.
      CREATE TABLE live_ideas (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        planned_date TEXT,
        start_time TEXT,
        duration_minutes INTEGER NOT NULL DEFAULT 120,
        channel_id TEXT REFERENCES channels (id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_live_ideas_date ON live_ideas (planned_date);
    `,
  },
  {
    version: 76,
    name: 'directs : pic et moyenne de spectateurs simultanes',
    up: `
      -- YouTube Analytics (averageConcurrentViewers, peakConcurrentViewers), OAuth seulement.
      -- NULL = pas mesure : distinct de 0 spectateur.
      ALTER TABLE videos ADD COLUMN live_peak_viewers INTEGER;
      ALTER TABLE videos ADD COLUMN live_avg_viewers INTEGER;
    `,
  },
  {
    version: 77,
    name: 'directs : exclusion manuelle (premieres)',
    up: `
      -- Une premiere porte les memes liveStreamingDetails qu un direct : YouTube ne les
      -- distingue pas. L exclusion est manuelle et survit aux collectes.
      ALTER TABLE videos ADD COLUMN live_excluded_at TEXT;
    `,
  },
  {
    version: 78,
    name: 'instagram : reponses publiques automatiques',
    up: `
      -- Etat de la reponse publique postee sous le commentaire (NULL = aucune prevue).
      ALTER TABLE ig_auto_dm_log ADD COLUMN reply_status TEXT;
      ALTER TABLE ig_auto_dm_log ADD COLUMN reply_error TEXT;
    `,
  },
  {
    version: 79,
    name: 'mails : adresse de livraison',
    up: `
      -- Mes coordonnees de livraison, inserees par le bouton "Voici mon adresse de livraison".
      ALTER TABLE mail_settings ADD COLUMN shipping_address TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 80,
    name: 'shorts : version Instagram de la video',
    up: `
      -- Une seconde video, facultative, que seul Instagram recoit (YouTube et TikTok gardent
      -- la principale).
      ALTER TABLE post_drafts ADD COLUMN instagram_upload_id TEXT
        REFERENCES publish_uploads(id) ON DELETE SET NULL;
    `,
  },
];

/**
 * Applique les migrations manquantes dans une transaction.
 * `user_version` est le compteur natif de SQLite : pas de table de suivi à maintenir.
 *
 * Renvoie `true` quand la base **vient d'être créée** (`user_version` à 0 avant l'appel).
 * C'est la seule information qui permette aux seeds de distinguer « première ouverture »
 * de « redémarrage » : une base neuve reçoit ses référentiels de départ, une base déjà
 * utilisée n'y touche plus jamais. Sans ça, un référentiel ne peut pas se fier au fait que
 * sa table soit vide — la migration 2 insère par exemple la catégorie « impots » avant que
 * le moindre seed n'ait tourné.
 */
export const runMigrations = (db: DatabaseSync): boolean => {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  const current = row?.user_version ?? 0;
  const fresh = current === 0;

  const pending = migrations.filter((m) => m.version > current);
  if (pending.length === 0) return fresh;

  for (const migration of pending) {
    // Hors transaction, sinon le pragma est ignoré sans le moindre message.
    if (migration.rebuildsTable) db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec(migration.up);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec('COMMIT');
      console.log(`[db] migration ${migration.version} appliquée : ${migration.name}`);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      if (migration.rebuildsTable) db.exec('PRAGMA foreign_keys = ON');
    }
  }

  return fresh;
};
