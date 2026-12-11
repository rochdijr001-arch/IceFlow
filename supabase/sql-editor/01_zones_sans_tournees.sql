-- =============================================================================
-- IceFlow v2 — étape 1 : zones clients et retrait des tournées
-- À coller dans Supabase → SQL Editor. Peut être relancé sans erreur.
--
--  1. Zones (ex. « Monastir ») gérées par l'admin ; chaque client a une zone.
--     Le livreur lit tous les clients actifs et filtre par zone dans l'app.
--  2. Plus de tournées planifiées : la table « tournees » devient une JOURNÉE DE CAISSE
--     invisible, ouverte automatiquement à la première vente ou au premier encaissement
--     du livreur (date de Tunis) et fermée par sa clôture de caisse. Tant qu'elle n'est
--     pas clôturée, les ventes suivantes s'y ajoutent (la caisse n'est jamais « perdue »).
--  3. enregistrer_vente / enregistrer_paiement n'ont plus de paramètre p_tournee_id ;
--     nouvelle RPC cloturer_journee(p_remis, p_justification).
--  4. Supprimés : tournee_pdv, enregistrer_tournee, my_pdv_ids, les écritures admin sur
--     les tournées, et les tournées « Planifiée » vides (sans vente, paiement, clôture ni bon).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Zones
-- -----------------------------------------------------------------------------
create table if not exists public.zones (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null check (btrim(nom) <> ''),
  nom_ar      text not null default '',
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists zones_nom_actif_unique on public.zones (lower(btrim(nom))) where not archived;

alter table public.points_de_vente add column if not exists zone_id uuid references public.zones (id);
create index if not exists points_de_vente_zone_id_idx on public.points_de_vente (zone_id);

-- Une zone qui a encore des clients actifs ne s'archive pas
create or replace function public.trg_zone_archivage()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.archived and not old.archived
     and exists (select 1 from public.points_de_vente where zone_id = new.id and not archived) then
    raise exception 'Des clients sont encore rattachés à cette zone : changez leur zone avant de l''archiver'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists touch on public.zones;
create trigger touch before update on public.zones
  for each row execute function public.trg_touch_updated_at();
drop trigger if exists audit on public.zones;
create trigger audit after insert or update on public.zones
  for each row execute function public.trg_audit();
drop trigger if exists no_delete on public.zones;
create trigger no_delete before delete on public.zones
  for each row execute function public.trg_interdire_suppression();
drop trigger if exists archivage on public.zones;
create trigger archivage before update of archived on public.zones
  for each row execute function public.trg_zone_archivage();

alter table public.zones enable row level security;
revoke all on public.zones from anon;
drop policy if exists "zones: lecture" on public.zones;
drop policy if exists "zones: admin crée" on public.zones;
drop policy if exists "zones: admin modifie" on public.zones;
create policy "zones: lecture" on public.zones for select to authenticated
  using ((select public.is_admin()) or (select public.has_role('livreur')));
create policy "zones: admin crée" on public.zones for insert to authenticated
  with check ((select public.is_admin()));
create policy "zones: admin modifie" on public.zones for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Clients : le livreur (actif) lit tous les clients, il filtre par zone dans l'app
drop policy if exists "pdv: lecture" on public.points_de_vente;
create policy "pdv: lecture" on public.points_de_vente for select to authenticated
  using ((select public.is_admin()) or (select public.has_role('livreur')));

-- -----------------------------------------------------------------------------
-- 2. Retrait des tournées planifiées
-- -----------------------------------------------------------------------------
-- Trace, puis suppression des tournées planifiées sans aucun historique
insert into public.audit_log (user_id, action, table_name, record_id, details)
select null, 'suppression_tournee_planifiee', 'tournees', t.id::text,
       jsonb_build_object('date', t.date, 'camion_id', t.camion_id, 'livreur_id', t.livreur_id, 'migration', true)
from public.tournees t
where t.statut = 'Planifiée'
  and not exists (select 1 from public.ventes v where v.tournee_id = t.id)
  and not exists (select 1 from public.paiements p where p.tournee_id = t.id)
  and not exists (select 1 from public.clotures c where c.tournee_id = t.id)
  and not exists (select 1 from public.bons_chargement b where b.tournee_id = t.id);

delete from public.tournees t
where t.statut = 'Planifiée'
  and not exists (select 1 from public.ventes v where v.tournee_id = t.id)
  and not exists (select 1 from public.paiements p where p.tournee_id = t.id)
  and not exists (select 1 from public.clotures c where c.tournee_id = t.id)
  and not exists (select 1 from public.bons_chargement b where b.tournee_id = t.id);

-- Les journées ne s'écrivent plus que par les RPC
drop policy if exists "tournees: admin crée" on public.tournees;
drop policy if exists "tournees: admin modifie" on public.tournees;
drop policy if exists "tournees: admin supprime (planifiée)" on public.tournees;

drop function if exists public.enregistrer_tournee(uuid, uuid, uuid, text, uuid[], date);
drop table if exists public.tournee_pdv;
drop function if exists public.my_pdv_ids();

-- -----------------------------------------------------------------------------
-- 3. Journée de caisse du livreur
-- -----------------------------------------------------------------------------
-- Journée ouverte du livreur (la plus ancienne non clôturée) ; créée si p_creer et absente,
-- sur le camion attribué au livreur. Interne : appelée seulement par les RPC.
create or replace function public._journee_courante(p_livreur_id uuid, p_creer boolean default true)
returns public.tournees
language plpgsql security definer set search_path = ''
as $$
declare
  v_t   public.tournees;
  v_cam uuid;
begin
  -- Deux ventes simultanées du même livreur n'ouvrent pas deux journées
  perform pg_advisory_xact_lock(hashtext('iceflow.journee'), hashtext(p_livreur_id::text));

  select * into v_t from public.tournees
   where livreur_id = p_livreur_id and statut <> 'Terminée' and not archived
   order by date, created_at
   limit 1
   for update;
  if found or not p_creer then
    return v_t;
  end if;

  select c.id into v_cam from public.camions c
   where c.livreur_id = p_livreur_id and not c.archived
   order by c.nom
   limit 1;
  if v_cam is null then
    raise exception 'Aucun camion n''est attribué à ce livreur' using errcode = 'P0001';
  end if;

  perform set_config('iceflow.in_rpc', 'on', true);
  insert into public.tournees (date, camion_id, livreur_id, statut)
  values ((now() at time zone 'Africa/Tunis')::date, v_cam, p_livreur_id, 'En cours')
  returning * into v_t;

  perform public._audit('ouvrir_journee', 'tournees', v_t.id::text,
    jsonb_build_object('date', v_t.date, 'camion_id', v_cam, 'livreur_id', p_livreur_id));
  return v_t;
end;
$$;

-- Vente : le livreur vend à n'importe quel client actif, sur sa journée (ouverte si besoin)
drop function if exists public.enregistrer_vente(uuid, uuid, jsonb, numeric, uuid);
create or replace function public.enregistrer_vente(
  p_pdv_id     uuid,
  p_lignes     jsonb,
  p_encaisse   numeric default null,
  p_vente_id   uuid default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_t      public.tournees;
  v_vente  public.ventes;
  v_items  jsonb;
  v_total  numeric(12,3);
  v_enc    numeric(12,3);
  v_l      record;
begin
  -- Rejeu idempotent (réseau mobile instable : même id = même vente)
  if p_vente_id is not null then
    select * into v_vente from public.ventes where id = p_vente_id;
    if found then
      if v_vente.livreur_id <> (select auth.uid()) and not public.is_admin() then
        raise exception 'Accès refusé' using errcode = '42501';
      end if;
      return jsonb_build_object('id', v_vente.id, 'numero', v_vente.numero, 'total', v_vente.total,
                                'encaisse', v_vente.encaisse, 'date', v_vente.date, 'rejeu', true);
    end if;
  end if;

  if not public.has_role('livreur') then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if not exists (select 1 from public.points_de_vente where id = p_pdv_id and not archived) then
    raise exception 'Point de vente introuvable' using errcode = 'P0002';
  end if;

  perform set_config('iceflow.in_rpc', 'on', true);
  v_t := public._journee_courante((select auth.uid()), true);

  -- Agrège les lignes (doublons fusionnés) et récupère le prix courant
  select coalesce(jsonb_agg(jsonb_build_object(
           'produit_id', q.produit_id, 'qte', q.qte, 'prix', p.prix, 'ok', p.id is not null)), '[]'::jsonb)
    into v_items
  from (
    select (x ->> 'produit_id')::uuid as produit_id, sum((x ->> 'qte')::integer)::integer as qte
    from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) x
    group by 1
  ) q
  left join public.produits p on p.id = q.produit_id and not p.archived
  where q.qte <> 0;

  if jsonb_array_length(v_items) = 0 then
    raise exception 'Ajoutez au moins un produit' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(v_items) as i(qte integer, ok boolean) where i.qte < 0 or not i.ok) then
    raise exception 'Ligne de vente invalide (quantité négative ou produit inconnu)' using errcode = '22023';
  end if;

  select sum(i.qte * i.prix) into v_total
  from jsonb_to_recordset(v_items) as i(qte integer, prix numeric);

  v_enc := coalesce(round(p_encaisse, 3), v_total);
  if v_enc < 0 then
    raise exception 'Montant encaissé négatif' using errcode = '22023';
  end if;

  insert into public.ventes (id, tournee_id, pdv_id, livreur_id, camion_id, total, encaisse)
  values (coalesce(p_vente_id, gen_random_uuid()), v_t.id, p_pdv_id, v_t.livreur_id, v_t.camion_id, v_total, v_enc)
  returning * into v_vente;

  for v_l in
    select i.produit_id, i.qte, i.prix
    from jsonb_to_recordset(v_items) as i(produit_id uuid, qte integer, prix numeric)
    order by i.produit_id
  loop
    insert into public.vente_lignes (vente_id, produit_id, qte, prix_unitaire)
    values (v_vente.id, v_l.produit_id, v_l.qte, v_l.prix);
    perform public._mouvement_stock('vente', v_l.produit_id, v_t.camion_id, -v_l.qte, null, 'Vente n°' || v_vente.numero);
  end loop;

  if v_enc > 0 then
    insert into public.paiements (pdv_id, vente_id, tournee_id, montant, mode, encaisse_par)
    values (p_pdv_id, v_vente.id, v_t.id, v_enc, 'espèces', (select auth.uid()));
  end if;

  -- Solde client : + total vendu − encaissé (un encaissement supérieur rembourse la dette)
  update public.points_de_vente
     set solde = solde + v_total - v_enc, updated_at = now()
   where id = p_pdv_id;

  if v_t.statut = 'Planifiée' then
    update public.tournees set statut = 'En cours', updated_at = now() where id = v_t.id;
  end if;

  perform public._audit('enregistrer_vente', 'ventes', v_vente.id::text, jsonb_build_object(
    'numero', v_vente.numero, 'pdv_id', p_pdv_id, 'tournee_id', v_t.id,
    'total', v_total, 'encaisse', v_enc, 'credit', greatest(v_total - v_enc, 0), 'lignes', v_items));

  return jsonb_build_object('id', v_vente.id, 'numero', v_vente.numero, 'total', v_total,
                            'encaisse', v_enc, 'date', v_vente.date, 'rejeu', false);
end;
$$;

-- Encaissement de dette : l'admin hors caisse ; le livreur sur sa journée (ouverte si besoin)
drop function if exists public.enregistrer_paiement(uuid, numeric, text, uuid);
create or replace function public.enregistrer_paiement(
  p_pdv_id     uuid,
  p_montant    numeric,
  p_mode       text default 'espèces'
)
returns public.paiements
language plpgsql security definer set search_path = ''
as $$
declare
  v_p     public.paiements;
  v_t     public.tournees;
  v_m     numeric(12,3) := round(p_montant, 3);
  v_solde numeric(12,3);
begin
  if v_m is null or v_m <= 0 then
    raise exception 'Montant invalide' using errcode = '22023';
  end if;
  if not (public.is_admin() or public.has_role('livreur')) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  select solde into v_solde from public.points_de_vente where id = p_pdv_id for update;
  if not found then
    raise exception 'Point de vente introuvable' using errcode = 'P0002';
  end if;
  if v_m > v_solde then
    raise exception 'Le montant dépasse la dette du client : % DT', greatest(v_solde, 0) using errcode = '22023';
  end if;

  if not public.is_admin() then
    v_t := public._journee_courante((select auth.uid()), true);
  end if;

  insert into public.paiements (pdv_id, tournee_id, montant, mode, encaisse_par)
  values (p_pdv_id, v_t.id, v_m, coalesce(p_mode, 'espèces'), (select auth.uid()))
  returning * into v_p;

  update public.points_de_vente set solde = solde - v_m, updated_at = now() where id = p_pdv_id;

  if v_t.id is not null and v_t.statut = 'Planifiée' then
    update public.tournees set statut = 'En cours', updated_at = now() where id = v_t.id;
  end if;

  perform public._audit('enregistrer_paiement', 'points_de_vente', p_pdv_id::text, jsonb_build_object(
    'paiement_id', v_p.id, 'montant', v_m, 'mode', v_p.mode, 'tournee_id', v_t.id));
  return v_p;
end;
$$;

-- Clôture de caisse du livreur : ferme sa journée ouverte
create or replace function public.cloturer_journee(p_remis numeric, p_justification text default null)
returns public.clotures
language plpgsql security definer set search_path = ''
as $$
declare
  v_t public.tournees;
begin
  if not public.has_role('livreur') then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  v_t := public._journee_courante((select auth.uid()), false);
  if v_t.id is null then
    raise exception 'Aucune caisse ouverte à clôturer' using errcode = 'P0002';
  end if;
  return public.cloturer_tournee(v_t.id, p_remis, p_justification);
end;
$$;

revoke execute on function
  public._journee_courante(uuid, boolean),
  public.trg_zone_archivage()
from public, anon, authenticated;
revoke execute on function
  public.enregistrer_vente(uuid, jsonb, numeric, uuid),
  public.enregistrer_paiement(uuid, numeric, text),
  public.cloturer_journee(numeric, text)
from public, anon;
grant execute on function
  public.enregistrer_vente(uuid, jsonb, numeric, uuid),
  public.enregistrer_paiement(uuid, numeric, text),
  public.cloturer_journee(numeric, text)
to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Nettoyage e2e : sans tournee_pdv, avec les zones « TEST … » / « E2E … »
-- -----------------------------------------------------------------------------
create or replace function public._e2e_cleanup(p_delete_accounts boolean default false)
returns setof uuid  -- profils supprimés (à retirer ensuite de auth.users)
language plpgsql security definer set search_path = ''
as $$
declare
  v_keep  text[] := case when p_delete_accounts then '{}'::text[] else array[
    'test-chargeur@iceflow.test', 'test-livreur1@iceflow.test', 'test-livreur2@iceflow.test',
    'test-livreur3@iceflow.test', 'test-livreur4@iceflow.test'] end;
  v_tables text[] := array['profiles', 'points_de_vente', 'produits', 'prix_historique', 'camions', 'fournisseurs',
    'stock', 'stock_mouvements', 'tournees', 'bons_chargement', 'bon_lignes', 'ventes', 'vente_lignes',
    'paiements', 'clotures', 'achats', 'depenses', 'audit_log', 'zones'];
  v_tu  uuid[]; v_cam uuid[]; v_pro uuid[]; v_pdv uuid[]; v_fou uuid[]; v_tou uuid[]; v_bon uuid[];
  v_ven uuid[]; v_pai uuid[]; v_clo uuid[]; v_dep uuid[]; v_ach uuid[]; v_del uuid[]; v_zon uuid[];
  v_ids text[];
  t text;
begin
  perform set_config('iceflow.in_rpc', 'on', true);

  v_tu  := array(select id from public.profiles where email like '%@iceflow.test');
  v_del := array(select id from public.profiles where email like '%@iceflow.test' and not (email = any (v_keep)));
  v_cam := array(select id from public.camions where nom like 'TEST %' or nom like 'E2E %');
  v_pro := array(select id from public.produits where nom like 'TEST %' or nom like 'E2E %');
  v_pdv := array(select id from public.points_de_vente where nom like 'TEST %' or nom like 'E2E %');
  v_fou := array(select id from public.fournisseurs where nom like 'TEST %' or nom like 'E2E %');
  v_zon := array(select id from public.zones where nom like 'TEST %' or nom like 'E2E %');
  v_tou := array(select id from public.tournees where livreur_id = any (v_tu) or camion_id = any (v_cam));
  v_bon := array(select id from public.bons_chargement
                 where camion_id = any (v_cam) or tournee_id = any (v_tou) or livreur_id = any (v_tu));
  v_ven := array(select id from public.ventes
                 where tournee_id = any (v_tou) or pdv_id = any (v_pdv) or livreur_id = any (v_tu));
  v_pai := array(select id from public.paiements
                 where vente_id = any (v_ven) or tournee_id = any (v_tou) or pdv_id = any (v_pdv) or encaisse_par = any (v_tu));
  v_clo := array(select id from public.clotures where tournee_id = any (v_tou) or livreur_id = any (v_tu));
  v_dep := array(select id from public.depenses
                 where libelle like 'TEST %' or libelle like 'E2E %' or camion_id = any (v_cam));
  v_ach := array(select id from public.achats where produit_id = any (v_pro) or fournisseur_id = any (v_fou));
  v_ids := array(select unnest(v_tu || v_cam || v_pro || v_pdv || v_fou || v_tou || v_bon || v_ven || v_pai
                               || v_clo || v_dep || v_ach || v_zon)::text);

  foreach t in array v_tables loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;

  -- Real clients touched by test activity get their balance back
  update public.points_de_vente p set solde = p.solde - x.delta
  from (select pdv_id, sum(total - encaisse) as delta from public.ventes
        where id = any (v_ven) and not (pdv_id = any (v_pdv)) group by pdv_id) x
  where p.id = x.pdv_id;
  update public.points_de_vente p set solde = p.solde + x.montant
  from (select pdv_id, sum(montant) as montant from public.paiements
        where id = any (v_pai) and vente_id is null and not (pdv_id = any (v_pdv)) group by pdv_id) x
  where p.id = x.pdv_id;
  -- Real clients placed in a test zone lose that zone
  update public.points_de_vente set zone_id = null where zone_id = any (v_zon) and not (id = any (v_pdv));

  delete from public.vente_lignes where vente_id = any (v_ven) or produit_id = any (v_pro);
  delete from public.paiements where id = any (v_pai);
  delete from public.clotures where id = any (v_clo);
  delete from public.ventes where id = any (v_ven);
  delete from public.bon_lignes where bon_id = any (v_bon) or produit_id = any (v_pro);
  delete from public.bons_chargement where id = any (v_bon);
  delete from public.tournees where id = any (v_tou);
  delete from public.stock_mouvements where produit_id = any (v_pro) or camion_id = any (v_cam) or user_id = any (v_tu);
  delete from public.stock where produit_id = any (v_pro) or camion_id = any (v_cam);
  delete from public.prix_historique where produit_id = any (v_pro);
  delete from public.achats where id = any (v_ach);
  delete from public.depenses where id = any (v_dep);
  delete from public.camions where id = any (v_cam);
  delete from public.produits where id = any (v_pro);
  delete from public.points_de_vente where id = any (v_pdv);
  delete from public.zones where id = any (v_zon);
  delete from public.fournisseurs where id = any (v_fou);
  delete from public.audit_log where user_id = any (v_tu) or record_id = any (v_ids);
  delete from public.profiles where id = any (v_del);

  foreach t in array v_tables loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;

  return query select unnest(v_del);
end;
$$;

revoke execute on function public._e2e_cleanup(boolean) from public, anon, authenticated;
grant execute on function public._e2e_cleanup(boolean) to service_role;

commit;
