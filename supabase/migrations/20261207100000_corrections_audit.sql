-- =============================================================================
-- IceFlow — 9 : corrections issues de l'audit
--  1. Solde client : ne change que par une vente ou un encaissement (plus d'écrasement
--     par le formulaire du point de vente). Le solde d'ouverture reste possible à la création.
--  2. enregistrer_paiement : montant arrondi au millime, jamais supérieur à la dette.
--  3. Tournées : « Terminée » uniquement par la clôture de caisse ; une tournée terminée
--     n'est plus modifiable ; camion et livreur figés une fois la tournée commencée.
--  4. Camions : archivage refusé s'il reste du stock, une tournée ou un bon en cours.
--  5. enregistrer_achat : contrôles (fournisseur, produit actif, produit et quantité ensemble).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Solde client protégé
-- -----------------------------------------------------------------------------
create or replace function public.trg_pdv_solde_garde()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.solde is distinct from old.solde and current_setting('iceflow.in_rpc', true) is distinct from 'on' then
    raise exception 'Le solde d''un client ne change que par une vente ou un encaissement' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists solde_garde on public.points_de_vente;
create trigger solde_garde before update of solde on public.points_de_vente
  for each row execute function public.trg_pdv_solde_garde();

-- -----------------------------------------------------------------------------
-- 2. Encaissement de dette : au millime, plafonné à la dette
-- -----------------------------------------------------------------------------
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
  v_p     public.paiements;
  v_t     public.tournees;
  v_m     numeric(12,3) := round(p_montant, 3);
  v_solde numeric(12,3);
begin
  if v_m is null or v_m <= 0 then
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

  select solde into v_solde from public.points_de_vente where id = p_pdv_id for update;
  if not found then
    raise exception 'Point de vente introuvable' using errcode = 'P0002';
  end if;
  if v_m > v_solde then
    raise exception 'Le montant dépasse la dette du client : % DT', greatest(v_solde, 0) using errcode = '22023';
  end if;

  insert into public.paiements (pdv_id, tournee_id, montant, mode, encaisse_par)
  values (p_pdv_id, p_tournee_id, v_m, coalesce(p_mode, 'espèces'), (select auth.uid()))
  returning * into v_p;

  update public.points_de_vente set solde = solde - v_m, updated_at = now() where id = p_pdv_id;

  if v_t.id is not null and v_t.statut = 'Planifiée' then
    update public.tournees set statut = 'En cours', updated_at = now() where id = v_t.id;
  end if;

  perform public._audit('enregistrer_paiement', 'points_de_vente', p_pdv_id::text, jsonb_build_object(
    'paiement_id', v_p.id, 'montant', v_m, 'mode', v_p.mode, 'tournee_id', p_tournee_id));
  return v_p;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Tournées
-- -----------------------------------------------------------------------------
create or replace function public.trg_tournee_garde()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.statut = 'Terminée' then
    if (new.statut, new.camion_id, new.livreur_id, new.date) is distinct from
       (old.statut, old.camion_id, old.livreur_id, old.date) then
      raise exception 'Une tournée terminée ne peut plus être modifiée' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.statut = 'Terminée' and current_setting('iceflow.in_rpc', true) is distinct from 'on' then
    raise exception 'Une tournée se termine par la clôture de caisse du livreur' using errcode = 'P0001';
  end if;
  if old.statut <> 'Planifiée' and (new.camion_id, new.livreur_id) is distinct from (old.camion_id, old.livreur_id) then
    raise exception 'Le camion et le livreur ne changent plus une fois la tournée commencée' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists garde on public.tournees;
create trigger garde before update on public.tournees
  for each row execute function public.trg_tournee_garde();

-- Une tournée ne se crée pas directement « Terminée »
alter table public.tournees add constraint tournee_creee_ouverte check (cloturee_at is not null or statut <> 'Terminée') not valid;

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
  v_t  public.tournees;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_livreur_id and role = 'livreur' and actif) then
    raise exception 'Livreur invalide ou désactivé' using errcode = '22023';
  end if;
  if not exists (select 1 from public.camions where id = p_camion_id and not archived) then
    raise exception 'Camion introuvable' using errcode = 'P0002';
  end if;
  if coalesce(p_statut, 'Planifiée') = 'Terminée' then
    raise exception 'Une tournée se termine par la clôture de caisse du livreur' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.tournees (date, camion_id, livreur_id, statut)
    values (coalesce(p_date, current_date), p_camion_id, p_livreur_id, coalesce(p_statut, 'Planifiée'))
    returning id into v_id;
  else
    select * into v_t from public.tournees where id = v_id and not archived for update;
    if not found then
      raise exception 'Tournée introuvable' using errcode = 'P0002';
    end if;
    if v_t.statut = 'Terminée' then
      raise exception 'Une tournée terminée ne peut plus être modifiée' using errcode = 'P0001';
    end if;
    update public.tournees
       set camion_id = p_camion_id, livreur_id = p_livreur_id, statut = coalesce(p_statut, statut),
           date = coalesce(p_date, date)
     where id = v_id;
  end if;

  delete from public.tournee_pdv where tournee_id = v_id;
  insert into public.tournee_pdv (tournee_id, pdv_id, ordre)
  select v_id, u.pdv_id, (u.ord - 1)::integer
  from unnest(coalesce(p_pdv_ids, '{}'::uuid[])) with ordinality as u(pdv_id, ord);

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Archivage d'un camion
-- -----------------------------------------------------------------------------
create or replace function public.trg_camion_archivage()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.archived and not old.archived then
    if exists (select 1 from public.stock where camion_id = new.id and qte > 0) then
      raise exception 'Le camion contient encore du stock : enregistrez le retour au dépôt avant de l''archiver'
        using errcode = 'P0001';
    end if;
    if exists (select 1 from public.tournees where camion_id = new.id and statut <> 'Terminée' and not archived)
       or exists (select 1 from public.bons_chargement where camion_id = new.id
                  and statut in ('draft', 'pending_admin_approval', 'approved')) then
      raise exception 'Le camion a une tournée ou un bon de chargement en cours' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists archivage on public.camions;
create trigger archivage before update of archived on public.camions
  for each row execute function public.trg_camion_archivage();

-- -----------------------------------------------------------------------------
-- 5. Achats fournisseurs
-- -----------------------------------------------------------------------------
create or replace function public.enregistrer_achat(
  p_fournisseur_id uuid,
  p_montant        numeric,
  p_libelle        text,
  p_produit_id     uuid default null,
  p_qte            integer default null,
  p_date           date default current_date
)
returns public.achats
language plpgsql security definer set search_path = ''
as $$
declare
  v_a public.achats;
  v_m numeric(12,3) := round(p_montant, 3);
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if not exists (select 1 from public.fournisseurs where id = p_fournisseur_id and not archived) then
    raise exception 'Fournisseur introuvable' using errcode = 'P0002';
  end if;
  if v_m is null or v_m < 0 then
    raise exception 'Montant invalide' using errcode = '22023';
  end if;
  if (p_produit_id is null) <> (p_qte is null) or coalesce(p_qte, 1) <= 0 then
    raise exception 'Indiquez le produit et une quantité positive ensemble' using errcode = '22023';
  end if;
  if p_produit_id is not null and not exists (select 1 from public.produits where id = p_produit_id and not archived) then
    raise exception 'Produit introuvable' using errcode = 'P0002';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  insert into public.achats (fournisseur_id, date, libelle, produit_id, qte, montant, created_by)
  values (p_fournisseur_id, coalesce(p_date, current_date), coalesce(btrim(p_libelle), ''), p_produit_id, p_qte,
          v_m, (select auth.uid()))
  returning * into v_a;

  if p_produit_id is not null then
    perform public._mouvement_stock('achat', p_produit_id, null, p_qte, p_libelle, 'Achat ' || v_a.id);
  end if;

  perform public._audit('enregistrer_achat', 'achats', v_a.id::text, to_jsonb(v_a));
  return v_a;
end;
$$;
