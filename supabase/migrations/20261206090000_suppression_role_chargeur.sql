-- =============================================================================
-- IceFlow — 7 : suppression du rôle « chargeur »
-- Il ne reste que deux rôles : admin (propriétaire) et livreur.
--  1. Comptes chargeur existants : passés en livreur DÉSACTIVÉ. Ils ne sont pas supprimés,
--     car bons (prepare_par, valide_par), mouvements de stock et audit_log les référencent.
--     L'admin peut les réactiver en livreur depuis la page Utilisateurs.
--     Chaque changement est journalisé dans audit_log ; aucune entrée existante n'est touchée.
--  2. Type app_role recréé avec ('admin', 'livreur') : les fonctions user_role/has_role/is_admin
--     et les policies qui les utilisent sont supprimées puis recréées.
--  3. Chargement : l'admin crée le bon (creer_bon, admin seul) ; le livreur du bon confirme la
--     réception (valider_chargement). Le stock dépôt → camion bouge à cette confirmation, comme
--     avant. Un écart reste soumis à l'admin (approuver_chargement / rejeter_chargement, inchangés).
--  4. Retours camion → dépôt et ajustements de stock : admin seul.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Comptes chargeur → livreur désactivé
-- -----------------------------------------------------------------------------
insert into public.audit_log (user_id, action, table_name, record_id, details)
select null, 'suppression_role_chargeur', 'profiles', p.id::text,
       jsonb_build_object('nom', p.nom, 'email', p.email, 'ancien_role', 'chargeur',
                          'nouveau_role', 'livreur', 'actif_avant', p.actif, 'actif_apres', false)
from public.profiles p
where p.role = 'chargeur';

-- Journalisé ci-dessus : le trigger d'audit générique est mis en sourdine le temps de l'UPDATE
select set_config('iceflow.in_rpc', 'on', true);
update public.profiles set role = 'livreur', actif = false where role = 'chargeur';
select set_config('iceflow.in_rpc', 'off', true);

-- Garde app_metadata.role aligné (l'Edge Function admin-users l'écrit aussi)
do $$
begin
  update auth.users
     set raw_app_meta_data = jsonb_set(coalesce(raw_app_meta_data, '{}'::jsonb), '{role}', '"livreur"')
   where raw_app_meta_data ->> 'role' = 'chargeur';
exception when insufficient_privilege then
  raise notice 'auth.users non modifiable ici : app_metadata.role sera corrigé à la prochaine modification du compte.';
end $$;

-- -----------------------------------------------------------------------------
-- 2. Recréation du type app_role
-- -----------------------------------------------------------------------------
-- Policies qui dépendent de user_role / has_role / is_admin
drop policy if exists "profiles: lecture" on public.profiles;
drop policy if exists "profiles: admin modifie" on public.profiles;
drop policy if exists "pdv: lecture" on public.points_de_vente;
drop policy if exists "pdv: admin crée" on public.points_de_vente;
drop policy if exists "pdv: admin modifie" on public.points_de_vente;
drop policy if exists "produits: lecture" on public.produits;
drop policy if exists "produits: admin crée" on public.produits;
drop policy if exists "produits: admin modifie" on public.produits;
drop policy if exists "prix_historique: admin lit" on public.prix_historique;
drop policy if exists "camions: lecture" on public.camions;
drop policy if exists "camions: admin crée" on public.camions;
drop policy if exists "camions: admin modifie" on public.camions;
drop policy if exists "stock: lecture" on public.stock;
drop policy if exists "mouvements: lecture" on public.stock_mouvements;
drop policy if exists "tournees: lecture" on public.tournees;
drop policy if exists "tournees: admin crée" on public.tournees;
drop policy if exists "tournees: admin modifie" on public.tournees;
drop policy if exists "tournees: admin supprime (planifiée)" on public.tournees;
drop policy if exists "tournee_pdv: admin crée" on public.tournee_pdv;
drop policy if exists "tournee_pdv: admin modifie" on public.tournee_pdv;
drop policy if exists "tournee_pdv: admin supprime" on public.tournee_pdv;
drop policy if exists "bons: lecture" on public.bons_chargement;
drop policy if exists "bons: création" on public.bons_chargement;
drop policy if exists "bons: modification avant chargement" on public.bons_chargement;
drop policy if exists "bons: suppression avant chargement" on public.bons_chargement;
drop policy if exists "bon_lignes: création" on public.bon_lignes;
drop policy if exists "bon_lignes: modification" on public.bon_lignes;
drop policy if exists "bon_lignes: suppression" on public.bon_lignes;
drop policy if exists "ventes: lecture" on public.ventes;
drop policy if exists "paiements: lecture" on public.paiements;
drop policy if exists "clotures: lecture" on public.clotures;
drop policy if exists "clotures: admin valide" on public.clotures;
drop policy if exists "fournisseurs: admin lit" on public.fournisseurs;
drop policy if exists "fournisseurs: admin crée" on public.fournisseurs;
drop policy if exists "fournisseurs: admin modifie" on public.fournisseurs;
drop policy if exists "achats: admin lit" on public.achats;
drop policy if exists "depenses: admin lit" on public.depenses;
drop policy if exists "depenses: admin crée" on public.depenses;
drop policy if exists "depenses: admin modifie" on public.depenses;
drop policy if exists "audit: admin lit" on public.audit_log;

-- Sans CASCADE : une dépendance inconnue fait échouer la migration au lieu d'être supprimée
drop function public.is_admin();
drop function public.has_role(public.app_role[]);
drop function public.user_role();

alter type public.app_role rename to app_role_old;
create type public.app_role as enum ('admin', 'livreur');
alter table public.profiles alter column role drop default;
alter table public.profiles alter column role type public.app_role using role::text::public.app_role;
alter table public.profiles alter column role set default 'livreur';
drop type public.app_role_old;

create function public.user_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.actif
$$;

create function public.has_role(variadic p_roles public.app_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.user_role() = any (p_roles), false)
$$;

create function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_role('admin')
$$;

-- -----------------------------------------------------------------------------
-- 3. Fonctions qui mentionnaient « chargeur »
-- -----------------------------------------------------------------------------
-- Création du profil à l'inscription : rôle admin ou livreur, sinon livreur désactivé
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_role_txt text := new.raw_app_meta_data ->> 'role';
begin
  insert into public.profiles (id, nom, telephone, email, role, actif)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nom', ''),
    coalesce(new.raw_user_meta_data ->> 'telephone', ''),
    new.email,
    case when v_role_txt in ('admin', 'livreur') then v_role_txt::public.app_role else 'livreur' end,
    coalesce(v_role_txt in ('admin', 'livreur'), false)
  );
  return new;
end;
$$;

-- Bon de chargement : créé par l'admin uniquement
create or replace function public.creer_bon(
  p_camion_id  uuid,
  p_lignes     jsonb,
  p_date       date default current_date,
  p_tournee_id uuid default null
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

  insert into public.bons_chargement (camion_id, livreur_id, tournee_id, date, prepare_par)
  values (p_camion_id, v_cam.livreur_id, p_tournee_id, coalesce(p_date, current_date), (select auth.uid()))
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
    'numero', v_bon.numero, 'camion_id', p_camion_id, 'lignes', p_lignes));
  return v_bon;
end;
$$;

-- Confirmation de réception par le livreur du bon (ou l'admin).
-- Sans écart : Validé + stock dépôt → camion. Avec écart : Écart, rien ne bouge, l'admin décide.
create or replace function public.valider_chargement(p_bon_id uuid, p_lignes jsonb default '[]'::jsonb)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon    public.bons_chargement;
  v_l      record;
  v_charge integer;
  v_ecart  boolean := false;
begin
  if not public.has_role('admin', 'livreur') then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  select * into v_bon from public.bons_chargement where id = p_bon_id for update;
  if not found then
    raise exception 'Bon de chargement introuvable' using errcode = 'P0002';
  end if;
  if not public.is_admin()
     and v_bon.livreur_id is distinct from (select auth.uid())
     and v_bon.camion_id not in (select public.my_camion_ids()) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if v_bon.statut <> 'À charger' then
    raise exception 'Le bon % est déjà « % »', v_bon.numero, v_bon.statut using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.bon_lignes where bon_id = p_bon_id) then
    raise exception 'Le bon % ne contient aucune ligne', v_bon.numero using errcode = 'P0001';
  end if;

  for v_l in
    select bl.id, bl.produit_id, bl.prevu, bl.charge
    from public.bon_lignes bl where bl.bon_id = p_bon_id order by bl.produit_id
  loop
    v_charge := null;
    select (x ->> 'charge')::integer into v_charge
    from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) x
    where (x ->> 'produit_id')::uuid = v_l.produit_id
    limit 1;
    v_charge := coalesce(v_charge, v_l.charge, v_l.prevu);
    if v_charge < 0 then
      raise exception 'Quantité reçue négative' using errcode = '22023';
    end if;
    -- On ne peut pas déclarer plus que ce que le dépôt contient, même en écart
    if v_charge > coalesce((select s.qte from public.stock s where s.camion_id is null and s.produit_id = v_l.produit_id), 0) then
      raise exception 'Stock insuffisant pour « % » (dépôt) : disponible %, demandé %',
        (select p.nom from public.produits p where p.id = v_l.produit_id),
        coalesce((select s.qte from public.stock s where s.camion_id is null and s.produit_id = v_l.produit_id), 0),
        v_charge
        using errcode = 'P0001';
    end if;
    update public.bon_lignes set charge = v_charge where id = v_l.id;
    if v_charge <> v_l.prevu then
      v_ecart := true;
    end if;
  end loop;

  if not v_ecart then
    perform public._charger_bon(p_bon_id);
  end if;

  update public.bons_chargement
     set statut = case when v_ecart then 'Écart' else 'Validé' end,
         valide_par = (select auth.uid()),
         valide_at = now(),
         updated_at = now()
   where id = p_bon_id
  returning * into v_bon;

  perform public._audit('valider_chargement', 'bons_chargement', p_bon_id::text, jsonb_build_object(
    'numero', v_bon.numero, 'statut', v_bon.statut, 'en_attente_admin', v_ecart,
    'confirme_par', public.user_role(),
    'lignes', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'prevu', bl.prevu, 'charge', bl.charge))
               from public.bon_lignes bl where bl.bon_id = p_bon_id)));
  return v_bon;
end;
$$;

-- Retour camion → dépôt : admin uniquement
create or replace function public.enregistrer_retour(
  p_camion_id uuid,
  p_lignes    jsonb,
  p_motif     text default 'Retour fin de tournée'
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_l   record;
  v_ref text := 'RET-' || to_char(now(), 'YYYYMMDD-HH24MISS');
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  for v_l in
    select (x ->> 'produit_id')::uuid as produit_id, sum((x ->> 'qte')::integer)::integer as qte
    from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) x
    group by 1
    order by 1
  loop
    if v_l.qte < 0 then
      raise exception 'Quantité de retour négative' using errcode = '22023';
    end if;
    perform public._mouvement_stock('retour', v_l.produit_id, p_camion_id, -v_l.qte, p_motif, v_ref);
    perform public._mouvement_stock('retour', v_l.produit_id, null, v_l.qte, p_motif, v_ref);
  end loop;

  perform public._audit('enregistrer_retour', 'camions', p_camion_id::text,
                        jsonb_build_object('reference', v_ref, 'motif', p_motif, 'lignes', p_lignes));
end;
$$;

-- Entrée de production, perte, correction d'inventaire : admin uniquement
create or replace function public.ajuster_stock(
  p_produit_id uuid,
  p_delta      integer,
  p_type       text,
  p_motif      text,
  p_camion_id  uuid default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if p_type not in ('entree', 'ajustement', 'perte') then
    raise exception 'Type de mouvement invalide : %', p_type using errcode = '22023';
  end if;
  if coalesce(btrim(p_motif), '') = '' then
    raise exception 'Le motif est obligatoire' using errcode = '22023';
  end if;
  if (p_type = 'entree' and p_delta <= 0) or (p_type = 'perte' and p_delta >= 0) then
    raise exception 'Signe de quantité incohérent avec le type « % »', p_type using errcode = '22023';
  end if;

  perform set_config('iceflow.in_rpc', 'on', true);
  perform public._mouvement_stock(p_type, p_produit_id, p_camion_id, p_delta, p_motif, null);
  perform public._audit('ajuster_stock', 'stock', p_produit_id::text, jsonb_build_object(
    'type', p_type, 'delta', p_delta, 'motif', p_motif, 'camion_id', p_camion_id));
end;
$$;

-- Fonctions recréées : Supabase accorde EXECUTE à anon par défaut, on le retire
revoke execute on function public.user_role(), public.has_role(public.app_role[]), public.is_admin()
  from public, anon;
grant execute on function public.user_role(), public.has_role(public.app_role[]), public.is_admin()
  to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Policies : admin (accès complet) et livreur (son périmètre) uniquement
-- -----------------------------------------------------------------------------
create policy "profiles: lecture" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "profiles: admin modifie" on public.profiles for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "pdv: lecture" on public.points_de_vente for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and id in (select public.my_pdv_ids())));
create policy "pdv: admin crée" on public.points_de_vente for insert to authenticated
  with check ((select public.is_admin()));
create policy "pdv: admin modifie" on public.points_de_vente for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "produits: lecture" on public.produits for select to authenticated
  using ((select public.user_role()) is not null);
create policy "produits: admin crée" on public.produits for insert to authenticated
  with check ((select public.is_admin()));
create policy "produits: admin modifie" on public.produits for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "prix_historique: admin lit" on public.prix_historique for select to authenticated
  using ((select public.is_admin()));

create policy "camions: lecture" on public.camions for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and id in (select public.my_camion_ids())));
create policy "camions: admin crée" on public.camions for insert to authenticated
  with check ((select public.is_admin()));
create policy "camions: admin modifie" on public.camions for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "stock: lecture" on public.stock for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and camion_id in (select public.my_camion_ids())));

create policy "mouvements: lecture" on public.stock_mouvements for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and camion_id in (select public.my_camion_ids())));

create policy "tournees: lecture" on public.tournees for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));
create policy "tournees: admin crée" on public.tournees for insert to authenticated
  with check ((select public.is_admin()));
create policy "tournees: admin modifie" on public.tournees for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tournees: admin supprime (planifiée)" on public.tournees for delete to authenticated
  using ((select public.is_admin()) and statut = 'Planifiée');

-- "tournee_pdv: lecture" (héritée des tournées) n'utilise pas les fonctions de rôle : conservée
create policy "tournee_pdv: admin crée" on public.tournee_pdv for insert to authenticated
  with check ((select public.is_admin()));
create policy "tournee_pdv: admin modifie" on public.tournee_pdv for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tournee_pdv: admin supprime" on public.tournee_pdv for delete to authenticated
  using ((select public.is_admin()));

-- Bons : l'admin prépare et modifie tant que « À charger » ; le livreur lit les bons
-- de ses camions et confirme la réception via valider_chargement.
create policy "bons: lecture" on public.bons_chargement for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur'))
             and (livreur_id = (select auth.uid()) or camion_id in (select public.my_camion_ids()))));
create policy "bons: création" on public.bons_chargement for insert to authenticated
  with check ((select public.is_admin()) and statut = 'À charger');
create policy "bons: modification avant chargement" on public.bons_chargement for update to authenticated
  using ((select public.is_admin()) and statut = 'À charger')
  with check ((select public.is_admin()) and statut in ('À charger', 'Annulé'));
create policy "bons: suppression avant chargement" on public.bons_chargement for delete to authenticated
  using ((select public.is_admin()) and statut = 'À charger');

-- "bon_lignes: lecture" (héritée des bons) conservée
create policy "bon_lignes: création" on public.bon_lignes for insert to authenticated
  with check ((select public.is_admin())
              and exists (select 1 from public.bons_chargement b where b.id = bon_id and b.statut = 'À charger'));
create policy "bon_lignes: modification" on public.bon_lignes for update to authenticated
  using ((select public.is_admin())
         and exists (select 1 from public.bons_chargement b where b.id = bon_id and b.statut = 'À charger'))
  with check ((select public.is_admin()));
create policy "bon_lignes: suppression" on public.bon_lignes for delete to authenticated
  using ((select public.is_admin())
         and exists (select 1 from public.bons_chargement b where b.id = bon_id and b.statut = 'À charger'));

create policy "ventes: lecture" on public.ventes for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));

create policy "paiements: lecture" on public.paiements for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and encaisse_par = (select auth.uid())));

-- Clôtures : lecture seule (la validation passe par valider_cloture)
create policy "clotures: lecture" on public.clotures for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));

create policy "fournisseurs: admin lit" on public.fournisseurs for select to authenticated
  using ((select public.is_admin()));
create policy "fournisseurs: admin crée" on public.fournisseurs for insert to authenticated
  with check ((select public.is_admin()));
create policy "fournisseurs: admin modifie" on public.fournisseurs for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "achats: admin lit" on public.achats for select to authenticated
  using ((select public.is_admin()));

create policy "depenses: admin lit" on public.depenses for select to authenticated
  using ((select public.is_admin()));
create policy "depenses: admin crée" on public.depenses for insert to authenticated
  with check ((select public.is_admin()));
create policy "depenses: admin modifie" on public.depenses for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "audit: admin lit" on public.audit_log for select to authenticated
  using ((select public.is_admin()));
