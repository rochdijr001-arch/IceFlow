-- =============================================================================
-- IceFlow v2 — étape 3 : date et heure de vente (fuseau Africa/Tunis)
-- À coller dans Supabase → SQL Editor, après l'étape 2. Peut être relancé sans erreur.
--
--  1. ventes.created_at est l'horodatage exact de la vente : posé par le serveur (default now())
--     à l'insertion, que seule la RPC enregistrer_vente effectue (aucune policy d'insertion
--     pour les clients), puis figé par le trigger « immuable ». Le téléphone ne l'envoie jamais.
--  2. ventes.jour_tunis : jour calendaire de la vente à Tunis (colonne calculée), pour filtrer
--     l'historique et grouper les rapports par jour sans décalage autour de minuit
--     (une vente à 00:30 heure de Tunis compte bien pour ce jour-là, pas pour la veille UTC).
--  3. public.jour_tunis(timestamptz) : la même règle, réutilisable par les rapports.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Jour de Tunis d'un horodatage
-- -----------------------------------------------------------------------------
create or replace function public.jour_tunis(p_ts timestamptz)
returns date
language sql immutable parallel safe set search_path = ''
as $$ select (p_ts at time zone 'Africa/Tunis')::date $$;

comment on function public.jour_tunis(timestamptz) is
  'Jour calendaire (Africa/Tunis) d''un horodatage.';

revoke execute on function public.jour_tunis(timestamptz) from public, anon;
grant execute on function public.jour_tunis(timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Colonne calculée ventes.jour_tunis + index
-- -----------------------------------------------------------------------------
alter table public.ventes
  add column if not exists jour_tunis date
  generated always as ((created_at at time zone 'Africa/Tunis')::date) stored;

create index if not exists ventes_created_at_idx on public.ventes (created_at desc);
create index if not exists ventes_jour_tunis_idx on public.ventes (jour_tunis, created_at desc);

comment on column public.ventes.created_at is
  'Date et heure exactes de la vente (posées par le serveur, affichées en Africa/Tunis).';
comment on column public.ventes.jour_tunis is
  'Jour de la vente à Tunis (calculé depuis created_at), pour les filtres et les rapports.';

commit;
