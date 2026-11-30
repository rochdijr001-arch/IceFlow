-- =============================================================================
-- IceFlow — 2/3 : fonctions, triggers et RPC transactionnelles
-- Toutes les fonctions SECURITY DEFINER fixent search_path = '' et qualifient
-- les objets, et vérifient elles-mêmes le rôle de l'appelant.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rôle de l'utilisateur courant (NULL si inconnu ou désactivé)
-- -----------------------------------------------------------------------------
create or replace function public.user_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.actif
$$;

create or replace function public.has_role(variadic p_roles public.app_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.user_role() = any (p_roles), false)
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_role('admin')
$$;

-- Camions du livreur courant : camion attribué + camions de ses tournées non terminées
create or replace function public.my_camion_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select c.id from public.camions c where c.livreur_id = (select auth.uid())
  union
  select t.camion_id from public.tournees t
  where t.livreur_id = (select auth.uid()) and t.statut <> 'Terminée'
$$;

-- Points de vente présents dans les tournées du livreur courant
create or replace function public.my_pdv_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select tp.pdv_id
  from public.tournee_pdv tp
  join public.tournees t on t.id = tp.tournee_id
  where t.livreur_id = (select auth.uid())
$$;

-- -----------------------------------------------------------------------------
-- Audit
-- -----------------------------------------------------------------------------
create or replace function public._audit(p_action text, p_table text, p_record_id text, p_details jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (user_id, action, table_name, record_id, details)
  values ((select auth.uid()), p_action, p_table, p_record_id, coalesce(p_details, '{}'::jsonb))
$$;

-- Trigger générique : journalise INSERT et les champs modifiés par UPDATE.
-- Les RPC posent iceflow.in_rpc = 'on' et journalisent elles-mêmes (évite le bruit).
create or replace function public.trg_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_diff jsonb;
begin
  if current_setting('iceflow.in_rpc', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    perform public._audit('insert', tg_table_name, new.id::text, to_jsonb(new));
    return new;
  end if;

  select coalesce(jsonb_object_agg(n.key, jsonb_build_object('avant', to_jsonb(old) -> n.key, 'apres', n.value)), '{}'::jsonb)
    into v_diff
  from jsonb_each(to_jsonb(new)) n
  where n.key <> 'updated_at'
    and n.value is distinct from (to_jsonb(old) -> n.key);

  if v_diff <> '{}'::jsonb then
    perform public._audit('update', tg_table_name, new.id::text, v_diff);
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Intégrité : pas de suppression physique des lignes avec historique
-- -----------------------------------------------------------------------------
create or replace function public.trg_interdire_suppression()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'Suppression interdite sur « % » : archivez la ligne à la place.', tg_table_name
    using errcode = 'P0001';
end;
$$;

create or replace function public.trg_interdire_modification()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'Les lignes de « % » sont immuables : enregistrez une correction.', tg_table_name
    using errcode = 'P0001';
end;
$$;

-- Bon : suppression possible tant qu'il n'est pas chargé
create or replace function public.trg_bon_suppression()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.statut <> 'À charger' then
    raise exception 'Le bon % est % : utilisez le statut « Annulé ».', old.numero, old.statut using errcode = 'P0001';
  end if;
  return old;
end;
$$;

-- Lignes de bon : figées une fois le bon validé
create or replace function public.trg_bon_lignes_verrou()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_statut text;
begin
  select b.statut into v_statut from public.bons_chargement b
  where b.id = case when tg_op = 'DELETE' then old.bon_id else new.bon_id end;
  if v_statut is not null and v_statut <> 'À charger' then
    raise exception 'Le bon est % : ses lignes ne sont plus modifiables.', v_statut using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Tournée : suppression possible seulement si planifiée (les FK bloquent si historique)
create or replace function public.trg_tournee_suppression()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.statut <> 'Planifiée' then
    raise exception 'Une tournée % ne peut pas être supprimée : archivez-la.', old.statut using errcode = 'P0001';
  end if;
  return old;
end;
$$;

-- -----------------------------------------------------------------------------
-- Divers triggers
-- -----------------------------------------------------------------------------
create or replace function public.trg_touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.trg_prix_historique()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.prix is distinct from old.prix then
    insert into public.prix_historique (produit_id, ancien_prix, nouveau_prix, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.prix end, new.prix, (select auth.uid()));
  end if;
  return new;
end;
$$;

-- Un admin ne peut pas se rétrograder ni se désactiver lui-même
create or replace function public.trg_profiles_garde()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.id = (select auth.uid()) and (new.role <> old.role or not new.actif) then
    raise exception 'Vous ne pouvez pas modifier votre propre rôle ni vous désactiver.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Création automatique du profil à l'inscription.
-- Le rôle vient de app_metadata (modifiable uniquement avec la clé service_role),
-- jamais de user_metadata. Sans rôle explicite : livreur désactivé.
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
    case when v_role_txt in ('admin', 'chargeur', 'livreur') then v_role_txt::public.app_role else 'livreur' end,
    coalesce(v_role_txt in ('admin', 'chargeur', 'livreur'), false)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Mouvement de stock élémentaire (usage interne aux RPC uniquement)
-- -----------------------------------------------------------------------------
create or replace function public._mouvement_stock(
  p_type text, p_produit_id uuid, p_camion_id uuid, p_delta integer, p_motif text, p_reference text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_qte integer;
begin
  if p_delta is null or p_delta = 0 then
    return;
  end if;

  insert into public.stock (camion_id, produit_id, qte)
  values (p_camion_id, p_produit_id, 0)
  on conflict (camion_id, produit_id) do nothing;

  select s.qte into v_qte
  from public.stock s
  where s.camion_id is not distinct from p_camion_id and s.produit_id = p_produit_id
  for update;

  if v_qte + p_delta < 0 then
    raise exception 'Stock insuffisant pour « % » (%) : disponible %, demandé %',
      (select p.nom from public.produits p where p.id = p_produit_id),
      case when p_camion_id is null then 'dépôt'
           else (select c.nom from public.camions c where c.id = p_camion_id) end,
      v_qte, -p_delta
      using errcode = 'P0001';
  end if;

  update public.stock s
     set qte = s.qte + p_delta, updated_at = now()
   where s.camion_id is not distinct from p_camion_id and s.produit_id = p_produit_id;

  insert into public.stock_mouvements (type, produit_id, camion_id, qte, motif, reference, user_id)
  values (p_type, p_produit_id, p_camion_id, p_delta, p_motif, p_reference, (select auth.uid()));
end;
$$;

-- =============================================================================
-- RPC
-- =============================================================================

-- -----------------------------------------------------------------------------
-- valider_chargement : dépôt → camion. p_lignes = [{ "produit_id": uuid, "charge": int }]
-- Statut « Écart » si au moins une quantité chargée diffère du prévu.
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

  -- Ordre stable par produit pour éviter les interblocages sur les lignes de stock
  for v_l in
    select bl.id, bl.produit_id, bl.prevu, bl.charge
    from public.bon_lignes bl
    where bl.bon_id = p_bon_id
    order by bl.produit_id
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

    update public.bon_lignes set charge = v_charge where id = v_l.id;
    if v_charge <> v_l.prevu then
      v_ecart := true;
    end if;

    if v_charge > 0 then
      perform public._mouvement_stock('chargement', v_l.produit_id, null, -v_charge, 'Chargement', v_bon.numero);
      perform public._mouvement_stock('chargement', v_l.produit_id, v_bon.camion_id, v_charge, 'Chargement', v_bon.numero);
    end if;
  end loop;

  update public.bons_chargement
     set statut = case when v_ecart then 'Écart' else 'Validé' end,
         valide_par = (select auth.uid()),
         valide_at = now(),
         updated_at = now()
   where id = p_bon_id
  returning * into v_bon;

  perform public._audit('valider_chargement', 'bons_chargement', p_bon_id::text, jsonb_build_object(
    'numero', v_bon.numero,
    'statut', v_bon.statut,
    'lignes', (select jsonb_agg(jsonb_build_object('produit_id', bl.produit_id, 'prevu', bl.prevu, 'charge', bl.charge))
               from public.bon_lignes bl where bl.bon_id = p_bon_id)
  ));

  return v_bon;
end;
$$;

-- -----------------------------------------------------------------------------
-- enregistrer_vente : baisse le stock camion, crée le paiement, met à jour le solde.
-- p_lignes = [{ "produit_id": uuid, "qte": int }] — les prix viennent de la base.
-- p_encaisse NULL = paiement comptant du total.
-- p_vente_id (généré côté client) rend l'appel idempotent en cas de réseau instable.
-- -----------------------------------------------------------------------------
create or replace function public.enregistrer_vente(
  p_tournee_id uuid,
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
  v_total  numeric(12,2);
  v_enc    numeric(12,2);
  v_l      record;
begin
  -- Rejeu idempotent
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

  select * into v_t from public.tournees where id = p_tournee_id for update;
  if not found then
    raise exception 'Tournée introuvable' using errcode = 'P0002';
  end if;
  if not (public.is_admin() or (public.has_role('livreur') and v_t.livreur_id = (select auth.uid()))) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if v_t.statut = 'Terminée' then
    raise exception 'La tournée est clôturée' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.tournee_pdv where tournee_id = p_tournee_id and pdv_id = p_pdv_id) then
    raise exception 'Ce point de vente ne fait pas partie de la tournée' using errcode = 'P0001';
  end if;

  perform set_config('iceflow.in_rpc', 'on', true);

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

  v_enc := coalesce(p_encaisse, v_total);
  if v_enc < 0 then
    raise exception 'Montant encaissé négatif' using errcode = '22023';
  end if;

  insert into public.ventes (id, tournee_id, pdv_id, livreur_id, camion_id, total, encaisse)
  values (coalesce(p_vente_id, gen_random_uuid()), p_tournee_id, p_pdv_id, v_t.livreur_id, v_t.camion_id, v_total, v_enc)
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
    values (p_pdv_id, v_vente.id, p_tournee_id, v_enc, 'espèces', coalesce((select auth.uid()), v_t.livreur_id));
  end if;

  -- Solde client : + total vendu − encaissé (un encaissement supérieur rembourse la dette)
  update public.points_de_vente
     set solde = solde + v_total - v_enc, updated_at = now()
   where id = p_pdv_id;

  if v_t.statut = 'Planifiée' then
    update public.tournees set statut = 'En cours', updated_at = now() where id = p_tournee_id;
  end if;

  perform public._audit('enregistrer_vente', 'ventes', v_vente.id::text, jsonb_build_object(
    'numero', v_vente.numero, 'pdv_id', p_pdv_id, 'tournee_id', p_tournee_id,
    'total', v_total, 'encaisse', v_enc, 'credit', greatest(v_total - v_enc, 0), 'lignes', v_items));

  return jsonb_build_object('id', v_vente.id, 'numero', v_vente.numero, 'total', v_total,
                            'encaisse', v_enc, 'date', v_vente.date, 'rejeu', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- cloturer_tournee : compare espèces attendues / remises, clôt la tournée.
-- Justification obligatoire si écart. Le stock restant reste dans le camion
-- jusqu'à l'enregistrement du retour par le chargeur.
-- -----------------------------------------------------------------------------
create or replace function public.cloturer_tournee(
  p_tournee_id    uuid,
  p_remis         numeric,
  p_justification text default null
)
returns public.clotures
language plpgsql security definer set search_path = ''
as $$
declare
  v_t       public.tournees;
  v_attendu numeric(12,2);
  v_c       public.clotures;
begin
  select * into v_t from public.tournees where id = p_tournee_id for update;
  if not found then
    raise exception 'Tournée introuvable' using errcode = 'P0002';
  end if;
  if not (public.is_admin() or (public.has_role('livreur') and v_t.livreur_id = (select auth.uid()))) then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if v_t.statut = 'Terminée' then
    raise exception 'La tournée est déjà clôturée' using errcode = 'P0001';
  end if;
  if p_remis is null or p_remis < 0 then
    raise exception 'Montant remis invalide' using errcode = '22023';
  end if;

  perform set_config('iceflow.in_rpc', 'on', true);

  select coalesce(sum(montant), 0) into v_attendu
  from public.paiements
  where tournee_id = p_tournee_id and mode = 'espèces';

  if p_remis <> v_attendu and coalesce(btrim(p_justification), '') = '' then
    raise exception 'Écart de % DA : une justification est obligatoire', p_remis - v_attendu using errcode = '22023';
  end if;

  insert into public.clotures (tournee_id, livreur_id, attendu, remis, justification, statut)
  values (p_tournee_id, v_t.livreur_id, v_attendu, p_remis, nullif(btrim(p_justification), ''),
          case when p_remis = v_attendu then 'Conforme' else 'Écart' end)
  returning * into v_c;

  update public.tournees
     set statut = 'Terminée', cloturee_at = now(), updated_at = now()
   where id = p_tournee_id;

  perform public._audit('cloturer_tournee', 'tournees', p_tournee_id::text, jsonb_build_object(
    'attendu', v_attendu, 'remis', p_remis, 'ecart', p_remis - v_attendu, 'justification', p_justification,
    'stock_restant', (select coalesce(jsonb_object_agg(s.produit_id, s.qte), '{}'::jsonb)
                      from public.stock s where s.camion_id = v_t.camion_id and s.qte > 0)));

  return v_c;
end;
$$;

-- -----------------------------------------------------------------------------
-- enregistrer_retour : camion → dépôt (chargeur/admin)
-- p_lignes = [{ "produit_id": uuid, "qte": int }]
-- -----------------------------------------------------------------------------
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
  if not public.has_role('admin', 'chargeur') then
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

-- -----------------------------------------------------------------------------
-- ajuster_stock : entrée de production, perte, ou correction d'inventaire (motif obligatoire)
-- -----------------------------------------------------------------------------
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
  if not public.has_role('admin', 'chargeur') then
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

-- -----------------------------------------------------------------------------
-- enregistrer_paiement : règlement d'une dette client (admin, page Dettes)
-- -----------------------------------------------------------------------------
create or replace function public.enregistrer_paiement(
  p_pdv_id  uuid,
  p_montant numeric,
  p_mode    text default 'espèces'
)
returns public.paiements
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.paiements;
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if p_montant is null or p_montant <= 0 then
    raise exception 'Montant invalide' using errcode = '22023';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  perform 1 from public.points_de_vente where id = p_pdv_id for update;
  if not found then
    raise exception 'Point de vente introuvable' using errcode = 'P0002';
  end if;

  insert into public.paiements (pdv_id, montant, mode, encaisse_par)
  values (p_pdv_id, p_montant, p_mode, (select auth.uid()))
  returning * into v_p;

  update public.points_de_vente set solde = solde - p_montant, updated_at = now() where id = p_pdv_id;

  perform public._audit('enregistrer_paiement', 'points_de_vente', p_pdv_id::text,
                        jsonb_build_object('paiement_id', v_p.id, 'montant', p_montant, 'mode', p_mode));
  return v_p;
end;
$$;

-- -----------------------------------------------------------------------------
-- enregistrer_achat : achat fournisseur, crédite le stock dépôt si un produit est indiqué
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
begin
  if not public.is_admin() then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  perform set_config('iceflow.in_rpc', 'on', true);

  insert into public.achats (fournisseur_id, date, libelle, produit_id, qte, montant, created_by)
  values (p_fournisseur_id, p_date, coalesce(p_libelle, ''), p_produit_id, p_qte, p_montant, (select auth.uid()))
  returning * into v_a;

  if p_produit_id is not null then
    perform public._mouvement_stock('achat', p_produit_id, null, p_qte, p_libelle, 'Achat ' || v_a.id);
  end if;

  perform public._audit('enregistrer_achat', 'achats', v_a.id::text, to_jsonb(v_a));
  return v_a;
end;
$$;

-- =============================================================================
-- Branchement des triggers
-- =============================================================================

-- updated_at
create trigger touch before update on public.profiles        for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.points_de_vente for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.produits        for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.camions         for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.fournisseurs    for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.tournees        for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.bons_chargement for each row execute function public.trg_touch_updated_at();
create trigger touch before update on public.depenses        for each row execute function public.trg_touch_updated_at();

-- Historique des prix
create trigger prix_historique after insert or update of prix on public.produits
  for each row execute function public.trg_prix_historique();

-- Garde-fou sur son propre profil
create trigger garde before update on public.profiles
  for each row execute function public.trg_profiles_garde();

-- Audit des changements sensibles
create trigger audit after insert or update on public.profiles        for each row execute function public.trg_audit();
create trigger audit after insert or update on public.points_de_vente for each row execute function public.trg_audit();
create trigger audit after insert or update on public.produits        for each row execute function public.trg_audit();
create trigger audit after insert or update on public.camions         for each row execute function public.trg_audit();
create trigger audit after insert or update on public.tournees        for each row execute function public.trg_audit();
create trigger audit after update           on public.clotures        for each row execute function public.trg_audit();
create trigger audit after insert or update on public.depenses        for each row execute function public.trg_audit();
create trigger audit after insert or update on public.fournisseurs    for each row execute function public.trg_audit();

-- Pas de suppression physique
create trigger no_delete before delete on public.profiles         for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.points_de_vente  for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.produits         for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.prix_historique  for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.camions          for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.fournisseurs     for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.stock            for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.stock_mouvements for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.ventes           for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.vente_lignes     for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.paiements        for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.clotures         for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.achats           for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.depenses         for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.audit_log        for each row execute function public.trg_interdire_suppression();
create trigger no_delete before delete on public.bons_chargement  for each row execute function public.trg_bon_suppression();
create trigger no_delete before delete on public.tournees         for each row execute function public.trg_tournee_suppression();
create trigger verrou before insert or update or delete on public.bon_lignes
  for each row execute function public.trg_bon_lignes_verrou();

-- Historique immuable
create trigger immuable before update on public.ventes           for each row execute function public.trg_interdire_modification();
create trigger immuable before update on public.vente_lignes     for each row execute function public.trg_interdire_modification();
create trigger immuable before update on public.paiements        for each row execute function public.trg_interdire_modification();
create trigger immuable before update on public.stock_mouvements for each row execute function public.trg_interdire_modification();
create trigger immuable before update on public.prix_historique  for each row execute function public.trg_interdire_modification();
create trigger immuable before update on public.audit_log        for each row execute function public.trg_interdire_modification();
create trigger immuable before update on public.achats           for each row execute function public.trg_interdire_modification();

-- =============================================================================
-- Droits d'exécution : rien pour anon, RPC publiques pour authenticated,
-- fonctions internes réservées (appelées seulement depuis les RPC).
-- =============================================================================
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.user_role(),
  public.has_role(public.app_role[]),
  public.is_admin(),
  public.my_camion_ids(),
  public.my_pdv_ids(),
  public.valider_chargement(uuid, jsonb),
  public.enregistrer_vente(uuid, uuid, jsonb, numeric, uuid),
  public.cloturer_tournee(uuid, numeric, text),
  public.enregistrer_retour(uuid, jsonb, text),
  public.ajuster_stock(uuid, integer, text, text, uuid),
  public.enregistrer_paiement(uuid, numeric, text),
  public.enregistrer_achat(uuid, numeric, text, uuid, integer, date)
to authenticated;
