-- =============================================================================
-- IceFlow v2 — étapes 3 à 7, en un seul script
-- À coller d'un bloc dans Supabase → SQL Editor, APRÈS les étapes 1 et 2
-- (01_zones_sans_tournees.sql, 02_remise_vente.sql). Peut être relancé sans erreur.
-- Tout s'exécute dans une seule transaction : en cas d'erreur, rien n'est appliqué.
-- Fichier généré à partir de 03_date_heure_vente.sql, 05_historique_ventes.sql et
-- 06_acceptation_auto_chargement.sql (même contenu).
-- =============================================================================

begin;

-- Prérequis : étapes 1 et 2 appliquées
do $$
begin
  if to_regclass('public.zones') is null or to_regclass('public.parametres') is null then
    raise exception 'Appliquez d''abord les étapes 1 et 2 (01_zones_sans_tournees.sql, 02_remise_vente.sql)';
  end if;
end;
$$;

-- #############################################################################
-- Étape 3 — date et heure de vente
-- (03_date_heure_vente.sql)
-- #############################################################################
-- étape 3 : date et heure de vente (fuseau Africa/Tunis)
-- À coller dans Supabase → SQL Editor, après l'étape 2. Peut être relancé sans erreur.
--
--  1. ventes.created_at est l'horodatage exact de la vente : posé par le serveur (default now())
--     à l'insertion, que seule la RPC enregistrer_vente effectue (aucune policy d'insertion
--     pour les clients), puis figé par le trigger « immuable ». Le téléphone ne l'envoie jamais.
--  2. ventes.jour_tunis : jour calendaire de la vente à Tunis (colonne calculée), pour filtrer
--     l'historique et grouper les rapports par jour sans décalage autour de minuit
--     (une vente à 00:30 heure de Tunis compte bien pour ce jour-là, pas pour la veille UTC).
--  3. public.jour_tunis(timestamptz) : la même règle, réutilisable par les rapports.
-- -----------------------------------------------------------------------------
-- 1. Jour de Tunis d'un horodatage
-- -----------------------------------------------------------------------------
create or replace function public.jour_tunis(p_ts timestamptz)
returns date
language sql immutable parallel safe set search_path = ''
as $$ select (p_ts at time zone 'Africa/Tunis')::date $$;

comment on function public.jour_tunis(timestamptz) is
  'Jour calendaire (Africa/Tunis) d''un horodatage.';

revoke execute on function public.jour_tunis(timestamptz) from public, anon;
grant execute on function public.jour_tunis(timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Colonne calculée ventes.jour_tunis + index
-- -----------------------------------------------------------------------------
alter table public.ventes
  add column if not exists jour_tunis date
  generated always as ((created_at at time zone 'Africa/Tunis')::date) stored;

create index if not exists ventes_created_at_idx on public.ventes (created_at desc);
create index if not exists ventes_jour_tunis_idx on public.ventes (jour_tunis, created_at desc);

comment on column public.ventes.created_at is
  'Date et heure exactes de la vente (posées par le serveur, affichées en Africa/Tunis).';
comment on column public.ventes.jour_tunis is
  'Jour de la vente à Tunis (calculé depuis created_at), pour les filtres et les rapports.';

-- #############################################################################
-- Étape 5 — historique des ventes (l'étape 4, interface livreur, n'a pas de SQL)
-- (05_historique_ventes.sql)
-- #############################################################################
-- étape 5 : historique des ventes (admin)
-- À coller dans Supabase → SQL Editor, après l'étape 3 (l'étape 4 n'a pas de SQL). Peut être relancé sans erreur.
--
--  rechercher_ventes(p_du, p_au, p_livreur_id, p_camion_id, p_pdv_id, p_zone_id) :
--    ventes dont le jour à Tunis (ventes.jour_tunis, étape 3) est entre p_du et p_au inclus,
--    filtrées par livreur / camion / client / zone (null = tous), les plus récentes d'abord,
--    avec les noms (livreur, camion, client, zone) prêts pour l'écran et l'export CSV.
--    La zone est la zone ACTUELLE du client. Réservé à l'administrateur.
--    « credit » = part de la vente laissée à crédit (total net − encaissé, jamais négatif).
drop function if exists public.rechercher_ventes(date, date, uuid, uuid, uuid, uuid);

create function public.rechercher_ventes(
  p_du         date,
  p_au         date,
  p_livreur_id uuid default null,
  p_camion_id  uuid default null,
  p_pdv_id     uuid default null,
  p_zone_id    uuid default null
)
returns table (
  id             uuid,
  numero         bigint,
  created_at     timestamptz,
  jour_tunis     date,
  livreur_id     uuid,
  livreur_nom    text,
  camion_id      uuid,
  camion_nom     text,
  pdv_id         uuid,
  pdv_nom        text,
  zone_id        uuid,
  zone_nom       text,
  zone_nom_ar    text,
  total_brut     numeric,
  remise_type    text,
  remise_valeur  numeric,
  remise_montant numeric,
  total          numeric,
  encaisse       numeric,
  credit         numeric
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if p_du is null or p_au is null or p_au < p_du then
    raise exception 'Période invalide';
  end if;

  return query
  select v.id, v.numero, v.created_at, v.jour_tunis,
         v.livreur_id, pr.nom, v.camion_id, c.nom,
         v.pdv_id, p.nom, p.zone_id, z.nom, z.nom_ar,
         v.total_brut, v.remise_type, v.remise_valeur, v.remise_montant,
         v.total, v.encaisse, greatest(v.total - v.encaisse, 0)
    from public.ventes v
    join public.points_de_vente p on p.id = v.pdv_id
    left join public.zones z on z.id = p.zone_id
    left join public.profiles pr on pr.id = v.livreur_id
    left join public.camions c on c.id = v.camion_id
   where v.jour_tunis between p_du and p_au
     and (p_livreur_id is null or v.livreur_id = p_livreur_id)
     and (p_camion_id  is null or v.camion_id  = p_camion_id)
     and (p_pdv_id     is null or v.pdv_id     = p_pdv_id)
     and (p_zone_id    is null or p.zone_id    = p_zone_id)
   order by v.created_at desc, v.numero desc;
end;
$$;

comment on function public.rechercher_ventes(date, date, uuid, uuid, uuid, uuid) is
  'Historique des ventes (admin) : période en jours de Tunis, filtres livreur/camion/client/zone.';

revoke execute on function public.rechercher_ventes(date, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.rechercher_ventes(date, date, uuid, uuid, uuid, uuid) to authenticated;

-- #############################################################################
-- Étape 6 — acceptation automatique du chargement (l'étape 7, CSS, n'a pas de SQL)
-- (06_acceptation_auto_chargement.sql)
-- #############################################################################
-- étape 6 : acceptation automatique du chargement
-- À coller dans Supabase → SQL Editor, après l'étape 5. Peut être relancé sans erreur.
--
--  1. parametres.chargement_auto_accepte (false par défaut) : réglage admin, page Paramètres.
--     Son changement est journalisé par le trigger d'audit de « parametres » (étape 2).
--  2. bons_chargement.auto_confirme : vrai pour un bon confirmé automatiquement.
--  3. Réglage activé : un bon que l'admin crée (non brouillon) ou soumet est, dans la même
--     transaction, validé (contrôle du stock dépôt), puis confirmé : le stock passe du dépôt
--     au camion pour les quantités prévues. Les deux changements de statut sont journalisés
--     comme d'habitude (statut_bon), plus une entrée « acceptation_auto » avec les quantités.
--     Stock dépôt insuffisant : rien n'est créé, l'erreur habituelle est renvoyée.
--     Réglage désactivé : rien ne change (validation admin puis confirmation par le livreur).
-- -----------------------------------------------------------------------------
-- 1. Colonnes
-- -----------------------------------------------------------------------------
alter table public.parametres
  add column if not exists chargement_auto_accepte boolean not null default false;
comment on column public.parametres.chargement_auto_accepte is
  'Vrai : un chargement créé par l''admin est accepté et confirmé immédiatement (dépôt → camion).';

alter table public.bons_chargement
  add column if not exists auto_confirme boolean not null default false;
comment on column public.bons_chargement.auto_confirme is
  'Bon confirmé automatiquement (réglage chargement_auto_accepte), sans action du livreur.';

-- -----------------------------------------------------------------------------
-- 2. Acceptation automatique d'un bon en attente (appelée par creer_bon / soumettre_bon)
-- -----------------------------------------------------------------------------
create or replace function public._accepter_automatiquement(p_bon_id uuid)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon public.bons_chargement;
  v_l   record;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  -- Validation habituelle : contrôle du stock dépôt + réservation (statut « approved »)
  v_bon := public.approuver_chargement(p_bon_id);
  perform set_config('iceflow.in_rpc', 'on', true);

  -- Réception : réserve libérée, dépôt → camion pour la quantité prévue
  for v_l in
    select bl.id, bl.produit_id, bl.prevu from public.bon_lignes bl
    where bl.bon_id = p_bon_id order by bl.produit_id
  loop
    update public.stock set reserve = reserve - v_l.prevu, updated_at = now()
     where camion_id is null and produit_id = v_l.produit_id;
    perform public._mouvement_stock('chargement', v_l.produit_id, null, -v_l.prevu, 'Chargement (auto)', v_bon.numero);
    perform public._mouvement_stock('chargement', v_l.produit_id, v_bon.camion_id, v_l.prevu, 'Chargement (auto)', v_bon.numero);
    update public.bon_lignes set charge = v_l.prevu where id = v_l.id;
  end loop;

  update public.bons_chargement
     set statut = 'confirmed_by_driver', auto_confirme = true,
         confirme_par = (select auth.uid()), confirme_at = now(), updated_at = now()
   where id = p_bon_id
  returning * into v_bon;

  perform public._audit('acceptation_auto', 'bons_chargement', p_bon_id::text, jsonb_build_object(
    'numero', v_bon.numero, 'camion_id', v_bon.camion_id,
    'lignes', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'qte', bl.charge)
                                order by bl.produit_id)
               from public.bon_lignes bl where bl.bon_id = p_bon_id)));
  return v_bon;
end;
$$;

revoke execute on function public._accepter_automatiquement(uuid) from public, anon, authenticated;

create or replace function public._chargement_auto_actif()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select chargement_auto_accepte from public.parametres where id), false) $$;

revoke execute on function public._chargement_auto_actif() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. creer_bon / soumettre_bon : acceptation automatique si le réglage est actif
--    (mêmes signatures et mêmes contrôles qu'avant)
-- -----------------------------------------------------------------------------
create or replace function public.creer_bon(
  p_camion_id  uuid,
  p_lignes     jsonb,
  p_date       date default current_date,
  p_tournee_id uuid default null,
  p_soumettre  boolean default true
)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_cam public.camions;
  v_bon public.bons_chargement;
  v_nb  integer;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  select * into v_cam from public.camions where id = p_camion_id and not archived;
  if not found then
    raise exception 'Camion introuvable' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) x where (x ->> 'prevu')::integer < 0
  ) then
    raise exception 'Quantité prévue négative' using errcode = '22023';
  end if;

  insert into public.bons_chargement (camion_id, livreur_id, tournee_id, date, prepare_par, statut)
  values (p_camion_id, v_cam.livreur_id, p_tournee_id,
          coalesce(p_date, (now() at time zone 'Africa/Tunis')::date), (select auth.uid()),
          case when coalesce(p_soumettre, true) then 'pending_admin_approval' else 'draft' end)
  returning * into v_bon;

  insert into public.bon_lignes (bon_id, produit_id, prevu)
  select v_bon.id, q.produit_id, q.prevu
  from (
    select (x ->> 'produit_id')::uuid as produit_id, sum((x ->> 'prevu')::integer)::integer as prevu
    from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) x
    group by 1
  ) q
  join public.produits p on p.id = q.produit_id and not p.archived
  where q.prevu > 0;
  get diagnostics v_nb = row_count;
  if v_nb = 0 then
    raise exception 'Ajoutez au moins un produit avec une quantité prévue' using errcode = '22023';
  end if;

  perform public._audit('creer_bon', 'bons_chargement', v_bon.id::text, jsonb_build_object(
    'numero', v_bon.numero, 'camion_id', p_camion_id, 'statut', v_bon.statut, 'lignes', p_lignes));

  if v_bon.statut = 'pending_admin_approval' and public._chargement_auto_actif() then
    v_bon := public._accepter_automatiquement(v_bon.id);
  end if;
  return v_bon;
end;
$$;

create or replace function public.soumettre_bon(p_bon_id uuid)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon public.bons_chargement;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);
  v_bon := public._bon_pour(p_bon_id, array['draft']);
  update public.bons_chargement set statut = 'pending_admin_approval', updated_at = now()
   where id = p_bon_id returning * into v_bon;

  if public._chargement_auto_actif() then
    v_bon := public._accepter_automatiquement(v_bon.id);
  end if;
  return v_bon;
end;
$$;

revoke execute on function
  public.creer_bon(uuid, jsonb, date, uuid, boolean),
  public.soumettre_bon(uuid)
from public, anon;
grant execute on function
  public.creer_bon(uuid, jsonb, date, uuid, boolean),
  public.soumettre_bon(uuid)
to authenticated;

select set_config('iceflow.in_rpc', 'off', true);

commit;
