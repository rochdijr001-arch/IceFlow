-- =============================================================================
-- IceFlow — 1/3 : schéma (tables, contraintes, index)
-- Statuts stockés avec les libellés français utilisés par l'UI.
-- Aucune suppression physique des lignes ayant un historique : on archive.
-- =============================================================================

create type public.app_role as enum ('admin', 'chargeur', 'livreur');

-- -----------------------------------------------------------------------------
-- Utilisateurs
-- -----------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete restrict,
  nom         text not null default '',
  telephone   text not null default '',
  email       text,
  role        public.app_role not null default 'livreur',
  actif       boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Référentiels
-- -----------------------------------------------------------------------------
create table public.points_de_vente (
  id           uuid primary key default gen_random_uuid(),
  nom          text not null,
  responsable  text not null default '',
  telephone    text not null default '',
  adresse      text not null default '',
  solde        numeric(12,2) not null default 0,   -- > 0 : le client nous doit
  archived     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.produits (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null,
  categorie   text not null check (categorie in ('Glaçons', 'Glaces')),
  unite       text not null default '',
  prix        numeric(12,2) not null check (prix >= 0),
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.prix_historique (
  id            bigint generated always as identity primary key,
  produit_id    uuid not null references public.produits (id),
  ancien_prix   numeric(12,2),
  nouveau_prix  numeric(12,2) not null,
  changed_by    uuid references public.profiles (id),
  changed_at    timestamptz not null default now()
);
create index on public.prix_historique (produit_id, changed_at desc);

create table public.camions (
  id               uuid primary key default gen_random_uuid(),
  nom              text not null,                 -- ex. « Camion 01 – 12345-116-16 »
  immatriculation  text,
  livreur_id       uuid references public.profiles (id),
  archived         boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index on public.camions (livreur_id);

create table public.fournisseurs (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null,
  contact     text not null default '',
  telephone   text not null default '',
  produit     text not null default '',            -- nature de la fourniture
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Stock : une ligne par (emplacement, produit). camion_id NULL = dépôt.
-- Modifiable uniquement via les fonctions RPC (aucune policy d'écriture).
-- -----------------------------------------------------------------------------
create table public.stock (
  id          uuid primary key default gen_random_uuid(),
  camion_id   uuid references public.camions (id),
  produit_id  uuid not null references public.produits (id),
  qte         integer not null default 0 check (qte >= 0),
  updated_at  timestamptz not null default now(),
  emplacement text generated always as (case when camion_id is null then 'depot' else 'camion' end) stored,
  unique nulls not distinct (camion_id, produit_id)
);

create table public.stock_mouvements (
  id          bigint generated always as identity primary key,
  type        text not null check (type in ('entree', 'chargement', 'vente', 'retour', 'ajustement', 'perte', 'achat')),
  produit_id  uuid not null references public.produits (id),
  camion_id   uuid references public.camions (id),  -- emplacement touché (NULL = dépôt)
  qte         integer not null check (qte <> 0),     -- variation signée
  motif       text,
  reference   text,                                  -- n° de bon, id de vente…
  user_id     uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);
create index on public.stock_mouvements (produit_id, created_at desc);
create index on public.stock_mouvements (camion_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Tournées
-- -----------------------------------------------------------------------------
create table public.tournees (
  id           uuid primary key default gen_random_uuid(),
  date         date not null default current_date,
  camion_id    uuid not null references public.camions (id),
  livreur_id   uuid not null references public.profiles (id),
  statut       text not null default 'Planifiée' check (statut in ('Planifiée', 'En cours', 'Terminée')),
  cloturee_at  timestamptz,
  archived     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.tournees (livreur_id, date desc);
create index on public.tournees (camion_id);

create table public.tournee_pdv (
  tournee_id  uuid not null references public.tournees (id) on delete cascade,
  pdv_id      uuid not null references public.points_de_vente (id),
  ordre       integer not null default 0,
  primary key (tournee_id, pdv_id)
);
create index on public.tournee_pdv (pdv_id);

-- -----------------------------------------------------------------------------
-- Bons de chargement
-- -----------------------------------------------------------------------------
create sequence public.bon_numero_seq start 1044;

create table public.bons_chargement (
  id           uuid primary key default gen_random_uuid(),
  numero       text not null unique default ('BC-' || nextval('public.bon_numero_seq')),
  camion_id    uuid not null references public.camions (id),
  livreur_id   uuid references public.profiles (id),
  tournee_id   uuid references public.tournees (id),
  date         date not null default current_date,
  statut       text not null default 'À charger' check (statut in ('À charger', 'Validé', 'Écart', 'Annulé')),
  prepare_par  uuid references public.profiles (id),
  valide_par   uuid references public.profiles (id),
  valide_at    timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.bons_chargement (camion_id, date desc);
create index on public.bons_chargement (statut);

create table public.bon_lignes (
  id          uuid primary key default gen_random_uuid(),
  bon_id      uuid not null references public.bons_chargement (id) on delete cascade,
  produit_id  uuid not null references public.produits (id),
  prevu       integer not null check (prevu >= 0),
  charge      integer check (charge >= 0),           -- NULL tant que non chargé
  unique (bon_id, produit_id)
);

-- -----------------------------------------------------------------------------
-- Ventes et paiements
-- -----------------------------------------------------------------------------
create table public.ventes (
  id          uuid primary key default gen_random_uuid(),  -- fourni par le client (idempotence)
  numero      bigint generated always as identity unique,  -- n° de reçu
  tournee_id  uuid not null references public.tournees (id),
  pdv_id      uuid not null references public.points_de_vente (id),
  livreur_id  uuid not null references public.profiles (id),
  camion_id   uuid not null references public.camions (id),
  date        timestamptz not null default now(),
  total       numeric(12,2) not null check (total >= 0),
  encaisse    numeric(12,2) not null default 0 check (encaisse >= 0),
  created_at  timestamptz not null default now()
);
create index on public.ventes (tournee_id);
create index on public.ventes (pdv_id, date desc);
create index on public.ventes (livreur_id, date desc);
create index on public.ventes (date desc);

create table public.vente_lignes (
  id             uuid primary key default gen_random_uuid(),
  vente_id       uuid not null references public.ventes (id),
  produit_id     uuid not null references public.produits (id),
  qte            integer not null check (qte > 0),
  prix_unitaire  numeric(12,2) not null check (prix_unitaire >= 0),
  montant        numeric(12,2) generated always as (qte * prix_unitaire) stored
);
create index on public.vente_lignes (vente_id);

create table public.paiements (
  id            uuid primary key default gen_random_uuid(),
  pdv_id        uuid not null references public.points_de_vente (id),
  vente_id      uuid references public.ventes (id),
  tournee_id    uuid references public.tournees (id),
  montant       numeric(12,2) not null check (montant > 0),
  mode          text not null default 'espèces' check (mode in ('espèces', 'chèque', 'virement')),
  encaisse_par  uuid not null references public.profiles (id),
  created_at    timestamptz not null default now()
);
create index on public.paiements (pdv_id, created_at desc);
create index on public.paiements (tournee_id);
create index on public.paiements (created_at desc);

-- -----------------------------------------------------------------------------
-- Clôtures de tournée
-- -----------------------------------------------------------------------------
create table public.clotures (
  id             uuid primary key default gen_random_uuid(),
  tournee_id     uuid not null unique references public.tournees (id),
  livreur_id     uuid not null references public.profiles (id),
  attendu        numeric(12,2) not null,            -- espèces encaissées sur la tournée
  remis          numeric(12,2) not null check (remis >= 0),
  ecart          numeric(12,2) generated always as (remis - attendu) stored,
  justification  text,
  statut         text not null check (statut in ('Conforme', 'Écart', 'Validée', 'Rejetée')),
  valide_par     uuid references public.profiles (id),
  valide_at      timestamptz,
  created_at     timestamptz not null default now(),
  constraint justification_si_ecart check (remis = attendu or coalesce(btrim(justification), '') <> '')
);

-- -----------------------------------------------------------------------------
-- Achats et dépenses
-- -----------------------------------------------------------------------------
create table public.achats (
  id              uuid primary key default gen_random_uuid(),
  fournisseur_id  uuid not null references public.fournisseurs (id),
  date            date not null default current_date,
  libelle         text not null default '',
  produit_id      uuid references public.produits (id),  -- si renseigné, le stock dépôt est crédité
  qte             integer check (qte is null or qte > 0),
  montant         numeric(12,2) not null check (montant >= 0),
  created_by      uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  constraint achat_produit_qte check ((produit_id is null) = (qte is null))
);
create index on public.achats (fournisseur_id, date desc);

create table public.depenses (
  id          uuid primary key default gen_random_uuid(),
  date        date not null default current_date,
  libelle     text not null,
  categorie   text not null default 'Autre',
  montant     numeric(12,2) not null check (montant >= 0),
  camion_id   uuid references public.camions (id),
  archived    boolean not null default false,
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.depenses (date desc);

-- -----------------------------------------------------------------------------
-- Journal d'audit (insertion uniquement par fonctions/triggers)
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  user_id     uuid,
  action      text not null,
  table_name  text,
  record_id   text,
  details     jsonb not null default '{}'::jsonb
);
create index on public.audit_log (created_at desc);
create index on public.audit_log (table_name, record_id);
