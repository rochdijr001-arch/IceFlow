-- =============================================================================
-- IceFlow v2 — étape 6 : acceptation automatique du chargement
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
-- =============================================================================

begin;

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
