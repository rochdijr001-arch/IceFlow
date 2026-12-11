-- =============================================================================
-- IceFlow v2 — étape 2 : remise par vente
-- À coller dans Supabase → SQL Editor, après l'étape 1. Peut être relancé sans erreur.
--
--  1. Paramètres (une seule ligne) : remise_max_pct, plafond des remises en % (20 par défaut),
--     modifiable par l'admin seulement, lisible par les livreurs.
--  2. Ventes : remise_type ('pourcentage' | 'montant'), remise_valeur (saisie), remise_montant
--     (en DT, calculé par le serveur) et total_brut (colonne calculée = total + remise_montant).
--     « total » reste le TOTAL NET : soldes clients, clôtures et rapports existants sont inchangés.
--  3. enregistrer_vente(p_pdv_id, p_lignes, p_encaisse, p_vente_id, p_remise_type, p_remise_valeur) :
--     le serveur calcule brut, remise (arrondie au millime) et net, et refuse une remise
--     au-delà du plafond, que la remise soit en % ou en montant fixe.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Paramètres de l'application (une seule ligne, id = true)
-- -----------------------------------------------------------------------------
create table if not exists public.parametres (
  id              boolean primary key default true check (id),
  remise_max_pct  numeric(5,2) not null default 20 check (remise_max_pct between 0 and 100),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.profiles (id)
);
insert into public.parametres (id) values (true) on conflict (id) do nothing;

create or replace function public.trg_parametres_auteur()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

drop trigger if exists auteur on public.parametres;
create trigger auteur before update on public.parametres
  for each row execute function public.trg_parametres_auteur();
drop trigger if exists audit on public.parametres;
create trigger audit after update on public.parametres
  for each row execute function public.trg_audit();
drop trigger if exists no_delete on public.parametres;
create trigger no_delete before delete on public.parametres
  for each row execute function public.trg_interdire_suppression();

alter table public.parametres enable row level security;
revoke all on public.parametres from anon;
drop policy if exists "parametres: lecture" on public.parametres;
drop policy if exists "parametres: admin modifie" on public.parametres;
create policy "parametres: lecture" on public.parametres for select to authenticated
  using ((select public.is_admin()) or (select public.has_role('livreur')));
create policy "parametres: admin modifie" on public.parametres for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
-- Pas de policy insert/delete : la ligne unique existe déjà

-- -----------------------------------------------------------------------------
-- 2. Colonnes de remise sur les ventes
-- -----------------------------------------------------------------------------
alter table public.ventes
  add column if not exists remise_type    text,
  add column if not exists remise_valeur  numeric(12,3),
  add column if not exists remise_montant numeric(12,3) not null default 0;
alter table public.ventes
  add column if not exists total_brut numeric(12,3) generated always as (total + remise_montant) stored;

alter table public.ventes drop constraint if exists ventes_remise_type_check;
alter table public.ventes add constraint ventes_remise_type_check
  check (remise_type is null or remise_type in ('pourcentage', 'montant'));
alter table public.ventes drop constraint if exists ventes_remise_coherente;
alter table public.ventes add constraint ventes_remise_coherente check (
  remise_montant >= 0
  and (remise_type is null) = (remise_valeur is null)
  and (remise_type is not null or remise_montant = 0)
  and (remise_type is distinct from 'pourcentage' or remise_valeur between 0 and 100)
  and (remise_type is distinct from 'montant' or remise_valeur = remise_montant)
);

-- -----------------------------------------------------------------------------
-- 3. enregistrer_vente avec remise
-- -----------------------------------------------------------------------------
drop function if exists public.enregistrer_vente(uuid, jsonb, numeric, uuid);
create or replace function public.enregistrer_vente(
  p_pdv_id        uuid,
  p_lignes        jsonb,
  p_encaisse      numeric default null,
  p_vente_id      uuid default null,
  p_remise_type   text default null,
  p_remise_valeur numeric default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_t       public.tournees;
  v_vente   public.ventes;
  v_items   jsonb;
  v_brut    numeric(12,3);
  v_type    text := nullif(btrim(coalesce(p_remise_type, '')), '');
  v_valeur  numeric(12,3);
  v_remise  numeric(12,3) := 0;
  v_max_pct numeric(5,2);
  v_total   numeric(12,3);
  v_enc     numeric(12,3);
  v_l       record;
begin
  -- Rejeu idempotent (réseau mobile instable : même id = même vente)
  if p_vente_id is not null then
    select * into v_vente from public.ventes where id = p_vente_id;
    if found then
      if v_vente.livreur_id <> (select auth.uid()) and not public.is_admin() then
        raise exception 'Accès refusé' using errcode = '42501';
      end if;
      return jsonb_build_object('id', v_vente.id, 'numero', v_vente.numero, 'total', v_vente.total,
                                'encaisse', v_vente.encaisse, 'date', v_vente.date,
                                'total_brut', v_vente.total_brut, 'remise_montant', v_vente.remise_montant,
                                'remise_type', v_vente.remise_type, 'remise_valeur', v_vente.remise_valeur,
                                'rejeu', true);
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

  select sum(i.qte * i.prix) into v_brut
  from jsonb_to_recordset(v_items) as i(qte integer, prix numeric);

  -- Remise : calculée ici, jamais reprise du client ; une remise nulle = pas de remise
  if v_type is not null then
    if v_type not in ('pourcentage', 'montant') then
      raise exception 'Type de remise invalide : %', v_type using errcode = '22023';
    end if;
    v_valeur := round(p_remise_valeur, 3);
    if v_valeur is null or v_valeur < 0 then
      raise exception 'Remise invalide' using errcode = '22023';
    end if;
    if v_valeur = 0 then
      v_type := null;
      v_valeur := null;
    elsif v_type = 'pourcentage' then
      if v_valeur > 100 then
        raise exception 'Remise invalide' using errcode = '22023';
      end if;
      v_remise := round(v_brut * v_valeur / 100, 3);
    else
      if v_valeur > v_brut then
        raise exception 'La remise dépasse le total de la vente' using errcode = '22023';
      end if;
      v_remise := v_valeur;
    end if;

    select remise_max_pct into v_max_pct from public.parametres where id;
    v_max_pct := coalesce(v_max_pct, 0);
    -- Le % saisi et le montant obtenu respectent tous deux le plafond
    if (v_type = 'pourcentage' and v_valeur > v_max_pct)
       or v_remise > round(v_brut * v_max_pct / 100, 3) then
      raise exception 'La remise dépasse le plafond autorisé de % %%', trim_scale(v_max_pct)
        using errcode = '22023';
    end if;
  end if;

  v_total := v_brut - v_remise;
  v_enc := coalesce(round(p_encaisse, 3), v_total);
  if v_enc < 0 then
    raise exception 'Montant encaissé négatif' using errcode = '22023';
  end if;

  insert into public.ventes (id, tournee_id, pdv_id, livreur_id, camion_id, total, encaisse,
                             remise_type, remise_valeur, remise_montant)
  values (coalesce(p_vente_id, gen_random_uuid()), v_t.id, p_pdv_id, v_t.livreur_id, v_t.camion_id,
          v_total, v_enc, v_type, v_valeur, v_remise)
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

  -- Solde client : + total net − encaissé (un encaissement supérieur rembourse la dette)
  update public.points_de_vente
     set solde = solde + v_total - v_enc, updated_at = now()
   where id = p_pdv_id;

  if v_t.statut = 'Planifiée' then
    update public.tournees set statut = 'En cours', updated_at = now() where id = v_t.id;
  end if;

  perform public._audit('enregistrer_vente', 'ventes', v_vente.id::text, jsonb_build_object(
    'numero', v_vente.numero, 'pdv_id', p_pdv_id, 'tournee_id', v_t.id,
    'total_brut', v_brut, 'remise_type', v_type, 'remise_valeur', v_valeur, 'remise_montant', v_remise,
    'total', v_total, 'encaisse', v_enc, 'credit', greatest(v_total - v_enc, 0), 'lignes', v_items));

  return jsonb_build_object('id', v_vente.id, 'numero', v_vente.numero, 'total', v_total,
                            'encaisse', v_enc, 'date', v_vente.date,
                            'total_brut', v_brut, 'remise_montant', v_remise,
                            'remise_type', v_type, 'remise_valeur', v_valeur, 'rejeu', false);
end;
$$;

revoke execute on function public.trg_parametres_auteur() from public, anon, authenticated;
revoke execute on function public.enregistrer_vente(uuid, jsonb, numeric, uuid, text, numeric) from public, anon;
grant execute on function public.enregistrer_vente(uuid, jsonb, numeric, uuid, text, numeric) to authenticated;

commit;
