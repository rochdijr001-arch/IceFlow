-- =============================================================================
-- IceFlow — 8 : workflow des bons de chargement avec validation de l'admin
--   draft → pending_admin_approval → approved → confirmed_by_driver
--                                  ↘ rejected            (et cancelled avant confirmation)
--  - Création/soumission : l'admin. Le stock ne bouge pas.
--  - approved (admin) : le dépôt doit couvrir les quantités ; elles sont RÉSERVÉES
--    (stock.reserve). Le dépôt ne baisse pas, le camion ne change pas.
--  - confirmed_by_driver (le livreur du camion uniquement) : en UNE transaction, la réserve
--    est libérée et les quantités reçues passent du dépôt au camion. Le livreur peut déclarer
--    moins que prévu (le reste reste au dépôt), jamais plus.
--  - rejected (admin, motif obligatoire) / cancelled (admin ; libère la réserve si approuvé).
--  - Chaque changement de statut est journalisé (audit_log : qui, quand, ancien/nouveau).
--  - Aucune écriture directe sur les bons : uniquement par les RPC ci-dessous.
-- =============================================================================

select set_config('iceflow.in_rpc', 'on', true);

-- -----------------------------------------------------------------------------
-- 1. Réserve de stock (dépôt) : disponible = qte - reserve
-- -----------------------------------------------------------------------------
alter table public.stock add column if not exists reserve integer not null default 0;
alter table public.stock add constraint stock_reserve_valide check (reserve >= 0 and reserve <= qte);

-- Toute sortie de stock respecte la réserve (message identique à l'ancien, « disponible » = libre)
create or replace function public._mouvement_stock(
  p_type text, p_produit_id uuid, p_camion_id uuid, p_delta integer, p_motif text, p_reference text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_qte     integer;
  v_reserve integer;
begin
  if p_delta is null or p_delta = 0 then
    return;
  end if;

  insert into public.stock (camion_id, produit_id, qte)
  values (p_camion_id, p_produit_id, 0)
  on conflict (camion_id, produit_id) do nothing;

  select s.qte, s.reserve into v_qte, v_reserve
  from public.stock s
  where s.camion_id is not distinct from p_camion_id and s.produit_id = p_produit_id
  for update;

  if v_qte + p_delta < v_reserve then
    raise exception 'Stock insuffisant pour « % » (%) : disponible %, demandé %',
      (select p.nom from public.produits p where p.id = p_produit_id),
      case when p_camion_id is null then 'dépôt'
           else (select c.nom from public.camions c where c.id = p_camion_id) end,
      v_qte - v_reserve, -p_delta
      using errcode = 'P0001';
  end if;

  update public.stock s
     set qte = s.qte + p_delta, updated_at = now()
   where s.camion_id is not distinct from p_camion_id and s.produit_id = p_produit_id;

  insert into public.stock_mouvements (type, produit_id, camion_id, qte, motif, reference, user_id)
  values (p_type, p_produit_id, p_camion_id, p_delta, p_motif, p_reference, (select auth.uid()));
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Statuts : colonnes de suivi, conversion des anciens statuts, contrainte
-- -----------------------------------------------------------------------------
alter table public.bons_chargement
  add column if not exists approuve_par uuid references public.profiles (id),
  add column if not exists approuve_at  timestamptz,
  add column if not exists rejete_par   uuid references public.profiles (id),
  add column if not exists rejete_at    timestamptz,
  add column if not exists rejet_motif  text,
  add column if not exists confirme_par uuid references public.profiles (id),
  add column if not exists confirme_at  timestamptz,
  add column if not exists annule_par   uuid references public.profiles (id),
  add column if not exists annule_at    timestamptz;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.bons_chargement'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%statut%'
  loop
    execute format('alter table public.bons_chargement drop constraint %I', c.conname);
  end loop;
end $$;

-- Lignes : modifiables seulement en brouillon, ou par une RPC
create or replace function public.trg_bon_lignes_verrou()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_statut text;
begin
  if current_setting('iceflow.in_rpc', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select b.statut into v_statut from public.bons_chargement b
  where b.id = case when tg_op = 'DELETE' then old.bon_id else new.bon_id end;
  if v_statut is not null and v_statut <> 'draft' then
    raise exception 'Le bon est % : ses lignes ne sont plus modifiables.', v_statut using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Suppression : brouillon uniquement (sinon : annuler)
create or replace function public.trg_bon_suppression()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.statut <> 'draft' then
    raise exception 'Le bon % est % : utilisez le statut « Annulé ».', old.numero, old.statut using errcode = 'P0001';
  end if;
  return old;
end;
$$;

-- Trace de la conversion, puis conversion
insert into public.audit_log (user_id, action, table_name, record_id, details)
select null, 'statut_bon', 'bons_chargement', b.id::text,
       jsonb_build_object('numero', b.numero, 'ancien', b.statut, 'migration', true,
         'nouveau', case b.statut when 'À charger' then 'pending_admin_approval'
                                  when 'Écart' then 'pending_admin_approval'
                                  when 'Validé' then 'confirmed_by_driver'
                                  when 'Annulé' then 'cancelled' else b.statut end)
from public.bons_chargement b;

-- « Écart » : aucun stock n'avait bougé ; le bon repasse en attente de validation
update public.bon_lignes l set charge = null
from public.bons_chargement b
where b.id = l.bon_id and b.statut in ('À charger', 'Écart');

update public.bons_chargement
   set statut = case statut when 'À charger' then 'pending_admin_approval'
                            when 'Écart' then 'pending_admin_approval'
                            when 'Validé' then 'confirmed_by_driver'
                            when 'Annulé' then 'cancelled' else statut end,
       confirme_par = case when statut = 'Validé' then valide_par end,
       confirme_at  = case when statut = 'Validé' then valide_at end;

alter table public.bons_chargement alter column statut set default 'draft';
alter table public.bons_chargement add constraint bons_chargement_statut_check check (statut in
  ('draft', 'pending_admin_approval', 'approved', 'confirmed_by_driver', 'rejected', 'cancelled'));

-- -----------------------------------------------------------------------------
-- 3. Machine à états + journal de chaque changement de statut
-- -----------------------------------------------------------------------------
create or replace function public.trg_bon_transition()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.statut not in ('draft', 'pending_admin_approval') then
      raise exception 'Transition interdite pour le bon % : « (nouveau) » → « % »', new.numero, new.statut
        using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.statut is distinct from old.statut and not (
       (old.statut = 'draft'                  and new.statut in ('pending_admin_approval', 'cancelled'))
    or (old.statut = 'pending_admin_approval' and new.statut in ('approved', 'rejected', 'cancelled'))
    or (old.statut = 'approved'               and new.statut in ('confirmed_by_driver', 'cancelled'))
  ) then
    raise exception 'Transition interdite pour le bon % : « % » → « % »', old.numero, old.statut, new.statut
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.trg_bon_audit_statut()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.statut is distinct from old.statut then
    perform public._audit('statut_bon', 'bons_chargement', new.id::text, jsonb_build_object(
      'numero', new.numero,
      'ancien', case when tg_op = 'INSERT' then null else old.statut end,
      'nouveau', new.statut,
      'motif', coalesce(new.rejet_motif, new.ecart_motif)));
  end if;
  return new;
end;
$$;

drop trigger if exists transition on public.bons_chargement;
create trigger transition before insert or update of statut on public.bons_chargement
  for each row execute function public.trg_bon_transition();
drop trigger if exists audit_statut on public.bons_chargement;
create trigger audit_statut after insert or update of statut on public.bons_chargement
  for each row execute function public.trg_bon_audit_statut();

-- -----------------------------------------------------------------------------
-- 4. RPC
-- -----------------------------------------------------------------------------
drop function if exists public.valider_chargement(uuid, jsonb);
drop function if exists public._charger_bon(uuid);
drop function if exists public.creer_bon(uuid, jsonb, date, uuid);

-- Bon verrouillé pour une transition ; erreur si absent ou dans un autre statut
create or replace function public._bon_pour(p_bon_id uuid, p_statuts text[])
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon public.bons_chargement;
begin
  select * into v_bon from public.bons_chargement where id = p_bon_id for update;
  if not found then
    raise exception 'Bon de chargement introuvable' using errcode = 'P0002';
  end if;
  if not (v_bon.statut = any (p_statuts)) then
    raise exception 'Le bon % est % : action impossible', v_bon.numero, v_bon.statut using errcode = 'P0001';
  end if;
  return v_bon;
end;
$$;

-- Création par l'admin : brouillon, ou directement soumis à validation
create function public.creer_bon(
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
  values (p_camion_id, v_cam.livreur_id, p_tournee_id, coalesce(p_date, current_date), (select auth.uid()),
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
  return v_bon;
end;
$$;

-- Brouillon → en attente de validation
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
  return v_bon;
end;
$$;

-- Validation : vérifie le dépôt et réserve les quantités (le dépôt ne baisse pas encore)
create or replace function public.approuver_chargement(p_bon_id uuid)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon public.bons_chargement;
  v_l   record;
  v_s   public.stock;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);
  v_bon := public._bon_pour(p_bon_id, array['pending_admin_approval']);

  for v_l in
    select bl.produit_id, bl.prevu from public.bon_lignes bl
    where bl.bon_id = p_bon_id order by bl.produit_id
  loop
    insert into public.stock (camion_id, produit_id, qte) values (null, v_l.produit_id, 0)
    on conflict (camion_id, produit_id) do nothing;
    select * into v_s from public.stock s
    where s.camion_id is null and s.produit_id = v_l.produit_id
    for update;
    if v_s.qte - v_s.reserve < v_l.prevu then
      raise exception 'Stock insuffisant pour « % » (dépôt) : disponible %, demandé %',
        (select p.nom from public.produits p where p.id = v_l.produit_id),
        v_s.qte - v_s.reserve, v_l.prevu
        using errcode = 'P0001';
    end if;
    update public.stock set reserve = reserve + v_l.prevu, updated_at = now() where id = v_s.id;
  end loop;

  update public.bons_chargement
     set statut = 'approved', approuve_par = (select auth.uid()), approuve_at = now(), updated_at = now()
   where id = p_bon_id
  returning * into v_bon;

  perform public._audit('approuver_chargement', 'bons_chargement', p_bon_id::text, jsonb_build_object(
    'numero', v_bon.numero,
    'reserve', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'qte', bl.prevu))
                from public.bon_lignes bl where bl.bon_id = p_bon_id)));
  return v_bon;
end;
$$;

-- Refus : motif obligatoire, rien ne bouge
create or replace function public.rejeter_chargement(p_bon_id uuid, p_motif text default null)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon public.bons_chargement;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if coalesce(btrim(p_motif), '') = '' then
    raise exception 'Le motif du refus est obligatoire' using errcode = '22023';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);
  v_bon := public._bon_pour(p_bon_id, array['pending_admin_approval']);

  update public.bons_chargement
     set statut = 'rejected', rejete_par = (select auth.uid()), rejete_at = now(),
         rejet_motif = btrim(p_motif), updated_at = now()
   where id = p_bon_id
  returning * into v_bon;
  return v_bon;
end;
$$;

-- Annulation (admin) avant confirmation ; un bon approuvé libère sa réserve
create or replace function public.annuler_bon(p_bon_id uuid, p_motif text default null)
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
  perform set_config('iceflow.in_rpc', 'on', true);
  v_bon := public._bon_pour(p_bon_id, array['draft', 'pending_admin_approval', 'approved']);

  if v_bon.statut = 'approved' then
    for v_l in
      select bl.produit_id, bl.prevu from public.bon_lignes bl
      where bl.bon_id = p_bon_id order by bl.produit_id
    loop
      update public.stock set reserve = reserve - v_l.prevu, updated_at = now()
       where camion_id is null and produit_id = v_l.produit_id;
    end loop;
  end if;

  update public.bons_chargement
     set statut = 'cancelled', annule_par = (select auth.uid()), annule_at = now(),
         rejet_motif = nullif(btrim(p_motif), ''), updated_at = now()
   where id = p_bon_id
  returning * into v_bon;
  return v_bon;
end;
$$;

-- Confirmation de réception par le livreur du camion : réserve libérée + dépôt → camion,
-- en une transaction. p_lignes = [{ "produit_id": uuid, "charge": int }] (défaut : quantité prévue)
create or replace function public.confirmer_reception(p_bon_id uuid, p_lignes jsonb default '[]'::jsonb)
returns public.bons_chargement
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon  public.bons_chargement;
  v_l    record;
  v_recu integer;
  v_ecart boolean := false;
begin
  if not public.has_role('livreur') then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  -- Ownership first: another truck's slip is reported as missing (no status leak)
  if not exists (select 1 from public.bons_chargement b
                 where b.id = p_bon_id and b.camion_id in (select public.my_camion_ids())) then
    raise exception 'Bon de chargement introuvable' using errcode = 'P0002';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);
  v_bon := public._bon_pour(p_bon_id, array['approved']);

  for v_l in
    select bl.id, bl.produit_id, bl.prevu from public.bon_lignes bl
    where bl.bon_id = p_bon_id order by bl.produit_id
  loop
    v_recu := null;
    select (x ->> 'charge')::integer into v_recu
    from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) x
    where (x ->> 'produit_id')::uuid = v_l.produit_id
    limit 1;
    v_recu := coalesce(v_recu, v_l.prevu);
    if v_recu < 0 or v_recu > v_l.prevu then
      raise exception 'Quantité reçue invalide pour « % » : entre 0 et %',
        (select p.nom from public.produits p where p.id = v_l.produit_id), v_l.prevu
        using errcode = '22023';
    end if;

    update public.stock set reserve = reserve - v_l.prevu, updated_at = now()
     where camion_id is null and produit_id = v_l.produit_id;
    perform public._mouvement_stock('chargement', v_l.produit_id, null, -v_recu, 'Chargement', v_bon.numero);
    perform public._mouvement_stock('chargement', v_l.produit_id, v_bon.camion_id, v_recu, 'Chargement', v_bon.numero);
    update public.bon_lignes set charge = v_recu where id = v_l.id;
    if v_recu <> v_l.prevu then
      v_ecart := true;
    end if;
  end loop;

  update public.bons_chargement
     set statut = 'confirmed_by_driver', confirme_par = (select auth.uid()), confirme_at = now(),
         updated_at = now()
   where id = p_bon_id
  returning * into v_bon;

  perform public._audit('confirmer_reception', 'bons_chargement', p_bon_id::text, jsonb_build_object(
    'numero', v_bon.numero, 'ecart', v_ecart,
    'lignes', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'prevu', bl.prevu, 'recu', bl.charge))
               from public.bon_lignes bl where bl.bon_id = p_bon_id)));
  return v_bon;
end;
$$;

revoke execute on function
  public._bon_pour(uuid, text[]),
  public.creer_bon(uuid, jsonb, date, uuid, boolean),
  public.soumettre_bon(uuid),
  public.annuler_bon(uuid, text),
  public.confirmer_reception(uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  public.creer_bon(uuid, jsonb, date, uuid, boolean),
  public.soumettre_bon(uuid),
  public.approuver_chargement(uuid),
  public.rejeter_chargement(uuid, text),
  public.annuler_bon(uuid, text),
  public.confirmer_reception(uuid, jsonb)
to authenticated;

-- -----------------------------------------------------------------------------
-- 5. RLS : lecture seule ; toute écriture passe par les RPC
--    admin : tous les bons ; livreur : les bons non brouillons de ses camions
-- -----------------------------------------------------------------------------
drop policy if exists "bons: lecture" on public.bons_chargement;
drop policy if exists "bons: création" on public.bons_chargement;
drop policy if exists "bons: modification avant chargement" on public.bons_chargement;
drop policy if exists "bons: suppression avant chargement" on public.bons_chargement;
drop policy if exists "bon_lignes: création" on public.bon_lignes;
drop policy if exists "bon_lignes: modification" on public.bon_lignes;
drop policy if exists "bon_lignes: suppression" on public.bon_lignes;

create policy "bons: lecture" on public.bons_chargement for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and statut <> 'draft'
             and (camion_id in (select public.my_camion_ids()) or livreur_id = (select auth.uid()))));

select set_config('iceflow.in_rpc', 'off', true);
