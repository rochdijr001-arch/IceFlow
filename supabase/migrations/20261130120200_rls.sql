-- =============================================================================
-- IceFlow — 3/3 : Row Level Security
--   admin    : accès complet (lecture/écriture), sauf écritures réservées aux RPC
--   chargeur : stock, bons de chargement, retours
--   livreur  : uniquement sa tournée, son camion, ses ventes, paiements et clôture
-- Les tables d'historique (stock, mouvements, ventes, paiements, clôtures)
-- n'ont aucune policy d'écriture : elles ne changent que via les RPC.
-- =============================================================================

-- anon n'a besoin d'aucun accès direct
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;

alter table public.profiles          enable row level security;
alter table public.points_de_vente   enable row level security;
alter table public.produits          enable row level security;
alter table public.prix_historique   enable row level security;
alter table public.camions           enable row level security;
alter table public.fournisseurs      enable row level security;
alter table public.stock             enable row level security;
alter table public.stock_mouvements  enable row level security;
alter table public.tournees          enable row level security;
alter table public.tournee_pdv       enable row level security;
alter table public.bons_chargement   enable row level security;
alter table public.bon_lignes        enable row level security;
alter table public.ventes            enable row level security;
alter table public.vente_lignes      enable row level security;
alter table public.paiements         enable row level security;
alter table public.clotures          enable row level security;
alter table public.achats            enable row level security;
alter table public.depenses          enable row level security;
alter table public.audit_log         enable row level security;

-- -----------------------------------------------------------------------------
-- profiles : chacun lit son profil (même désactivé, pour afficher le message) ;
-- admin et chargeur lisent l'équipe ; seul l'admin modifie.
-- La création passe par l'Edge Function (service_role).
-- -----------------------------------------------------------------------------
create policy "profiles: lecture" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_role('admin', 'chargeur')));
create policy "profiles: admin modifie" on public.profiles for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- points_de_vente : admin ; livreur = points de ses tournées
-- -----------------------------------------------------------------------------
create policy "pdv: lecture" on public.points_de_vente for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and id in (select public.my_pdv_ids())));
create policy "pdv: admin crée" on public.points_de_vente for insert to authenticated
  with check ((select public.is_admin()));
create policy "pdv: admin modifie" on public.points_de_vente for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- produits : lecture pour tout utilisateur actif ; écriture admin
-- -----------------------------------------------------------------------------
create policy "produits: lecture" on public.produits for select to authenticated
  using ((select public.user_role()) is not null);
create policy "produits: admin crée" on public.produits for insert to authenticated
  with check ((select public.is_admin()));
create policy "produits: admin modifie" on public.produits for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "prix_historique: admin lit" on public.prix_historique for select to authenticated
  using ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- camions : admin/chargeur lisent tout ; livreur son camion ; écriture admin
-- -----------------------------------------------------------------------------
create policy "camions: lecture" on public.camions for select to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         or ((select public.has_role('livreur')) and id in (select public.my_camion_ids())));
create policy "camions: admin crée" on public.camions for insert to authenticated
  with check ((select public.is_admin()));
create policy "camions: admin modifie" on public.camions for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- stock et mouvements : lecture seule (écriture via RPC)
-- -----------------------------------------------------------------------------
create policy "stock: lecture" on public.stock for select to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         or ((select public.has_role('livreur')) and camion_id in (select public.my_camion_ids())));

create policy "mouvements: lecture" on public.stock_mouvements for select to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         or ((select public.has_role('livreur')) and camion_id in (select public.my_camion_ids())));

-- -----------------------------------------------------------------------------
-- tournées : admin gère ; chargeur lit (pour préparer les bons) ; livreur les siennes
-- -----------------------------------------------------------------------------
create policy "tournees: lecture" on public.tournees for select to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));
create policy "tournees: admin crée" on public.tournees for insert to authenticated
  with check ((select public.is_admin()));
create policy "tournees: admin modifie" on public.tournees for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tournees: admin supprime (planifiée)" on public.tournees for delete to authenticated
  using ((select public.is_admin()) and statut = 'Planifiée');

create policy "tournee_pdv: lecture" on public.tournee_pdv for select to authenticated
  using (exists (select 1 from public.tournees t where t.id = tournee_id));  -- hérite de la RLS des tournées
create policy "tournee_pdv: admin crée" on public.tournee_pdv for insert to authenticated
  with check ((select public.is_admin()));
create policy "tournee_pdv: admin modifie" on public.tournee_pdv for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "tournee_pdv: admin supprime" on public.tournee_pdv for delete to authenticated
  using ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- bons de chargement : admin/chargeur préparent et modifient tant que « À charger »
-- (la validation passe par valider_chargement) ; le livreur lit les siens.
-- -----------------------------------------------------------------------------
create policy "bons: lecture" on public.bons_chargement for select to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));
create policy "bons: création" on public.bons_chargement for insert to authenticated
  with check ((select public.has_role('admin', 'chargeur')) and statut = 'À charger');
create policy "bons: modification avant chargement" on public.bons_chargement for update to authenticated
  using ((select public.has_role('admin', 'chargeur')) and statut = 'À charger')
  with check ((select public.has_role('admin', 'chargeur')) and statut in ('À charger', 'Annulé'));
create policy "bons: suppression avant chargement" on public.bons_chargement for delete to authenticated
  using ((select public.has_role('admin', 'chargeur')) and statut = 'À charger');

create policy "bon_lignes: lecture" on public.bon_lignes for select to authenticated
  using (exists (select 1 from public.bons_chargement b where b.id = bon_id));  -- hérite de la RLS des bons
create policy "bon_lignes: création" on public.bon_lignes for insert to authenticated
  with check ((select public.has_role('admin', 'chargeur'))
              and exists (select 1 from public.bons_chargement b where b.id = bon_id and b.statut = 'À charger'));
create policy "bon_lignes: modification" on public.bon_lignes for update to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         and exists (select 1 from public.bons_chargement b where b.id = bon_id and b.statut = 'À charger'))
  with check ((select public.has_role('admin', 'chargeur')));
create policy "bon_lignes: suppression" on public.bon_lignes for delete to authenticated
  using ((select public.has_role('admin', 'chargeur'))
         and exists (select 1 from public.bons_chargement b where b.id = bon_id and b.statut = 'À charger'));

-- -----------------------------------------------------------------------------
-- ventes / paiements / clôtures : lecture admin ou propriétaire ; écriture via RPC
-- -----------------------------------------------------------------------------
create policy "ventes: lecture" on public.ventes for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));

create policy "vente_lignes: lecture" on public.vente_lignes for select to authenticated
  using (exists (select 1 from public.ventes v where v.id = vente_id));  -- hérite de la RLS des ventes

create policy "paiements: lecture" on public.paiements for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and encaisse_par = (select auth.uid())));

create policy "clotures: lecture" on public.clotures for select to authenticated
  using ((select public.is_admin())
         or ((select public.has_role('livreur')) and livreur_id = (select auth.uid())));
create policy "clotures: admin valide" on public.clotures for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- fournisseurs, achats, dépenses : admin uniquement
-- (achats créés via enregistrer_achat pour garder le stock cohérent)
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- audit_log : lecture admin uniquement
-- -----------------------------------------------------------------------------
create policy "audit: admin lit" on public.audit_log for select to authenticated
  using ((select public.is_admin()));
