-- =============================================================================
-- IceFlow — 4 : corrections QA
--  1. Écart de chargement : le bon attend la décision de l'admin, aucun stock ne bouge
--     (approuver_chargement / rejeter_chargement).
--  2. creer_bon : création atomique d'un bon et de ses lignes (admin/chargeur).
--  3. valider_cloture : validation/rejet d'une clôture par l'admin (remplace l'UPDATE direct).
--  4. enregistrer_paiement : le livreur peut encaisser une dette sur sa tournée.
--  5. enregistrer_tournee : tournée + points de vente en une transaction.
-- =============================================================================

alter table public.bons_chargement
  add column if not exists ecart_decide_par uuid references public.profiles (id),
  add column if not exists ecart_decide_at  timestamptz,
  add column if not exists ecart_motif      text;

alter table public.clotures
  add column if not exists commentaire_admin text;

-- -----------------------------------------------------------------------------
-- 1. valider_chargement : sans écart → Validé + stock ; avec écart → Écart, en attente
-- -----------------------------------------------------------------------------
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
  if not public.has_role('admin', 'chargeur') then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  select * into v_bon from public.bons_chargement where id = p_bon_id for update;
  if not found then
    raise exception 'Bon de chargement introuvable' using errcode = 'P0002';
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
      raise exception 'Quantité chargée négative' using errcode = '22023';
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
    'lignes', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'prevu', bl.prevu, 'charge', bl.charge))
               from public.bon_lignes bl where bl.bon_id = p_bon_id)));
  return v_bon;
end;
$$;

-- Déplacement dépôt → camion des quantités chargées (interne)
create or replace function public._charger_bon(p_bon_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_bon public.bons_chargement;
  v_l   record;
begin
  select * into v_bon from public.bons_chargement where id = p_bon_id;
  for v_l in
    select bl.produit_id, bl.charge from public.bon_lignes bl
    where bl.bon_id = p_bon_id and bl.charge > 0 order by bl.produit_id
  loop
    perform public._mouvement_stock('chargement', v_l.produit_id, null, -v_l.charge, 'Chargement', v_bon.numero);
    perform public._mouvement_stock('chargement', v_l.produit_id, v_bon.camion_id, v_l.charge, 'Chargement', v_bon.numero);
  end loop;
end;
$$;

-- Admin accepte l'écart : les quantités réellement chargées passent dans le camion
create or replace function public.approuver_chargement(p_bon_id uuid)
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
  select * into v_bon from public.bons_chargement where id = p_bon_id for update;
  if not found then
    raise exception 'Bon de chargement introuvable' using errcode = 'P0002';
  end if;
  if v_bon.statut <> 'Écart' then
    raise exception 'Le bon % n''est pas en attente (statut « % »)', v_bon.numero, v_bon.statut using errcode = 'P0001';
  end if;

  perform public._charger_bon(p_bon_id);
  update public.bons_chargement
     set statut = 'Validé', ecart_decide_par = (select auth.uid()), ecart_decide_at = now(), updated_at = now()
   where id = p_bon_id
  returning * into v_bon;

  perform public._audit('approuver_chargement', 'bons_chargement', p_bon_id::text, jsonb_build_object(
    'numero', v_bon.numero,
    'lignes', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'prevu', bl.prevu, 'charge', bl.charge))
               from public.bon_lignes bl where bl.bon_id = p_bon_id)));
  return v_bon;
end;
$$;

-- Admin refuse l'écart : le bon retourne au chargeur, quantités à ressaisir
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
  perform set_config('iceflow.in_rpc', 'on', true);
  select * into v_bon from public.bons_chargement where id = p_bon_id for update;
  if not found then
    raise exception 'Bon de chargement introuvable' using errcode = 'P0002';
  end if;
  if v_bon.statut <> 'Écart' then
    raise exception 'Le bon % n''est pas en attente (statut « % »)', v_bon.numero, v_bon.statut using errcode = 'P0001';
  end if;

  update public.bons_chargement
     set statut = 'À charger', valide_par = null, valide_at = null,
         ecart_decide_par = (select auth.uid()), ecart_decide_at = now(), ecart_motif = p_motif, updated_at = now()
   where id = p_bon_id
  returning * into v_bon;
  update public.bon_lignes set charge = null where bon_id = p_bon_id;

  perform public._audit('rejeter_chargement', 'bons_chargement', p_bon_id::text,
                        jsonb_build_object('numero', v_bon.numero, 'motif', p_motif));
  return v_bon;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. creer_bon : p_lignes = [{ "produit_id": uuid, "prevu": int }]
-- -----------------------------------------------------------------------------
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
  if not public.has_role('admin', 'chargeur') then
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

-- -----------------------------------------------------------------------------
-- 3. valider_cloture : décision de l'admin ('Validée' ou 'Rejetée')
-- -----------------------------------------------------------------------------
create or replace function public.valider_cloture(
  p_cloture_id  uuid,
  p_decision    text default 'Validée',
  p_commentaire text default null
)
returns public.clotures
language plpgsql security definer set search_path = ''
as $$
declare
  v_c public.clotures;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if p_decision not in ('Validée', 'Rejetée') then
    raise exception 'Décision invalide : %', p_decision using errcode = '22023';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  select * into v_c from public.clotures where id = p_cloture_id for update;
  if not found then
    raise exception 'Clôture introuvable' using errcode = 'P0002';
  end if;
  if v_c.statut not in ('Conforme', 'Écart') then
    raise exception 'Clôture déjà traitée (« % »)', v_c.statut using errcode = 'P0001';
  end if;

  update public.clotures
     set statut = p_decision, valide_par = (select auth.uid()), valide_at = now(),
         commentaire_admin = nullif(btrim(p_commentaire), '')
   where id = p_cloture_id
  returning * into v_c;

  perform public._audit('valider_cloture', 'clotures', p_cloture_id::text, jsonb_build_object(
    'tournee_id', v_c.tournee_id, 'decision', p_decision, 'attendu', v_c.attendu,
    'remis', v_c.remis, 'ecart', v_c.ecart, 'commentaire', p_commentaire));
  return v_c;
end;
$$;

-- La clôture n'est plus modifiable directement (attendu/remis protégés)
drop policy if exists "clotures: admin valide" on public.clotures;

-- -----------------------------------------------------------------------------
-- 4. enregistrer_paiement : admin partout ; livreur sur un point de sa tournée en cours
-- -----------------------------------------------------------------------------
drop function if exists public.enregistrer_paiement(uuid, numeric, text);

create or replace function public.enregistrer_paiement(
  p_pdv_id     uuid,
  p_montant    numeric,
  p_mode       text default 'espèces',
  p_tournee_id uuid default null
)
returns public.paiements
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.paiements;
  v_t public.tournees;
begin
  if p_montant is null or p_montant <= 0 then
    raise exception 'Montant invalide' using errcode = '22023';
  end if;

  if p_tournee_id is not null then
    select * into v_t from public.tournees where id = p_tournee_id for update;
    if not found then
      raise exception 'Tournée introuvable' using errcode = 'P0002';
    end if;
  end if;

  if not public.is_admin() then
    if not (public.has_role('livreur') and v_t.id is not null and v_t.livreur_id = (select auth.uid())) then
      raise exception 'Accès refusé' using errcode = '42501';
    end if;
    if v_t.statut = 'Terminée' then
      raise exception 'La tournée est clôturée' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.tournee_pdv where tournee_id = v_t.id and pdv_id = p_pdv_id) then
      raise exception 'Ce point de vente ne fait pas partie de la tournée' using errcode = 'P0001';
    end if;
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  perform 1 from public.points_de_vente where id = p_pdv_id for update;
  if not found then
    raise exception 'Point de vente introuvable' using errcode = 'P0002';
  end if;

  insert into public.paiements (pdv_id, tournee_id, montant, mode, encaisse_par)
  values (p_pdv_id, p_tournee_id, p_montant, coalesce(p_mode, 'espèces'), (select auth.uid()))
  returning * into v_p;

  update public.points_de_vente set solde = solde - p_montant, updated_at = now() where id = p_pdv_id;

  if v_t.id is not null and v_t.statut = 'Planifiée' then
    update public.tournees set statut = 'En cours', updated_at = now() where id = v_t.id;
  end if;

  perform public._audit('enregistrer_paiement', 'points_de_vente', p_pdv_id::text, jsonb_build_object(
    'paiement_id', v_p.id, 'montant', p_montant, 'mode', v_p.mode, 'tournee_id', p_tournee_id));
  return v_p;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. enregistrer_tournee : création/mise à jour atomique (p_id NULL = création)
-- -----------------------------------------------------------------------------
create or replace function public.enregistrer_tournee(
  p_id         uuid,
  p_camion_id  uuid,
  p_livreur_id uuid,
  p_statut     text,
  p_pdv_ids    uuid[],
  p_date       date default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := p_id;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_livreur_id and role = 'livreur' and actif) then
    raise exception 'Livreur invalide ou désactivé' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.tournees (date, camion_id, livreur_id, statut)
    values (coalesce(p_date, current_date), p_camion_id, p_livreur_id, coalesce(p_statut, 'Planifiée'))
    returning id into v_id;
  else
    update public.tournees
       set camion_id = p_camion_id, livreur_id = p_livreur_id, statut = coalesce(p_statut, statut),
           date = coalesce(p_date, date)
     where id = v_id and not archived;
    if not found then
      raise exception 'Tournée introuvable' using errcode = 'P0002';
    end if;
  end if;

  delete from public.tournee_pdv where tournee_id = v_id;
  insert into public.tournee_pdv (tournee_id, pdv_id, ordre)
  select v_id, u.pdv_id, (u.ord - 1)::integer
  from unnest(coalesce(p_pdv_ids, '{}'::uuid[])) with ordinality as u(pdv_id, ord);

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
revoke execute on function
  public._charger_bon(uuid),
  public.approuver_chargement(uuid),
  public.rejeter_chargement(uuid, text),
  public.creer_bon(uuid, jsonb, date, uuid),
  public.valider_cloture(uuid, text, text),
  public.enregistrer_paiement(uuid, numeric, text, uuid),
  public.enregistrer_tournee(uuid, uuid, uuid, text, uuid[], date)
from public, anon, authenticated;

grant execute on function
  public.approuver_chargement(uuid),
  public.rejeter_chargement(uuid, text),
  public.creer_bon(uuid, jsonb, date, uuid),
  public.valider_cloture(uuid, text, text),
  public.enregistrer_paiement(uuid, numeric, text, uuid),
  public.enregistrer_tournee(uuid, uuid, uuid, text, uuid[], date)
to authenticated;
