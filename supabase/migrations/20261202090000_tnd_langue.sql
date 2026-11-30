-- =============================================================================
-- IceFlow — 6 : dinar tunisien (3 décimales) et langue de l'utilisateur
--  1. Montants en numeric(12,3) : le dinar se divise en 1000 millimes.
--     Les colonnes calculées (vente_lignes.montant, clotures.ecart) sont recréées
--     autour du changement de type (Postgres refuse de modifier une colonne utilisée).
--  2. enregistrer_vente et cloturer_tournee recréées avec des variables en 3 décimales
--     (sinon les millimes seraient arrondis pendant le calcul) ; message d'écart en DT.
--  3. profiles.langue (fr | ar) + RPC set_langue : chacun enregistre sa propre langue.
-- =============================================================================

-- 1. Montants : numeric(12,2) -> numeric(12,3)
alter table public.points_de_vente alter column solde type numeric(12,3);
-- The price-history trigger watches "update of prix": drop it around the type change
drop trigger prix_historique on public.produits;
alter table public.produits alter column prix type numeric(12,3);
create trigger prix_historique after insert or update of prix on public.produits
  for each row execute function public.trg_prix_historique();
alter table public.prix_historique
  alter column ancien_prix type numeric(12,3),
  alter column nouveau_prix type numeric(12,3);
alter table public.ventes
  alter column total type numeric(12,3),
  alter column encaisse type numeric(12,3);
alter table public.paiements alter column montant type numeric(12,3);
alter table public.achats alter column montant type numeric(12,3);
alter table public.depenses alter column montant type numeric(12,3);

alter table public.vente_lignes drop column montant;
alter table public.vente_lignes alter column prix_unitaire type numeric(12,3);
alter table public.vente_lignes
  add column montant numeric(12,3) generated always as (qte * prix_unitaire) stored;

alter table public.clotures drop column ecart;
alter table public.clotures
  alter column attendu type numeric(12,3),
  alter column remis type numeric(12,3);
alter table public.clotures
  add column ecart numeric(12,3) generated always as (remis - attendu) stored;

-- 2. Fonctions recalculées en 3 décimales (copie de 20261130120100_functions.sql,
--    seuls les types numeric(12,3) et le libellé DT changent)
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
  v_total  numeric(12,3);
  v_enc    numeric(12,3);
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
  v_attendu numeric(12,3);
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
    raise exception 'Écart de % DT : une justification est obligatoire', p_remis - v_attendu using errcode = '22023';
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

-- 3. Langue de l'interface
alter table public.profiles
  add column if not exists langue text check (langue in ('fr', 'ar'));

create or replace function public.set_langue(p_langue text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Accès refusé' using errcode = '42501';
  end if;
  if p_langue not in ('fr', 'ar') then
    raise exception 'Langue invalide : %', p_langue using errcode = '22023';
  end if;
  -- Préférence d'affichage : pas d'entrée d'audit
  perform set_config('iceflow.in_rpc', 'on', true);
  update public.profiles set langue = p_langue where id = (select auth.uid());
end;
$$;

revoke execute on function public.set_langue(text) from public, anon;
grant execute on function public.set_langue(text) to authenticated;
