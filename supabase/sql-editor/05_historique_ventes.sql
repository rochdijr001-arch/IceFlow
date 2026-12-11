-- =============================================================================
-- IceFlow v2 — étape 5 : historique des ventes (admin)
-- À coller dans Supabase → SQL Editor, après l'étape 3 (l'étape 4 n'a pas de SQL). Peut être relancé sans erreur.
--
--  rechercher_ventes(p_du, p_au, p_livreur_id, p_camion_id, p_pdv_id, p_zone_id) :
--    ventes dont le jour à Tunis (ventes.jour_tunis, étape 3) est entre p_du et p_au inclus,
--    filtrées par livreur / camion / client / zone (null = tous), les plus récentes d'abord,
--    avec les noms (livreur, camion, client, zone) prêts pour l'écran et l'export CSV.
--    La zone est la zone ACTUELLE du client. Réservé à l'administrateur.
--    « credit » = part de la vente laissée à crédit (total net − encaissé, jamais négatif).
-- =============================================================================

begin;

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

commit;
