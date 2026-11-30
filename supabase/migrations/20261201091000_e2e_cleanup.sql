-- =============================================================================
-- IceFlow — 5 : nettoyage des données de test (e2e)
-- Supprime UNIQUEMENT les données marquées comme test :
--   comptes @iceflow.test, lignes nommées « TEST … » ou « E2E … », et tout ce qui en dépend
--   (ventes, paiements, clôtures, bons, mouvements de stock, journal d'audit).
-- Exécutable seulement avec la clé service_role (jamais par anon/authenticated).
-- Les triggers de protection sont désactivés le temps de la transaction uniquement.
-- Pour retirer cette fonction : drop function public._e2e_cleanup(boolean);
-- =============================================================================
create or replace function public._e2e_cleanup(p_delete_accounts boolean default false)
returns setof uuid  -- profils supprimés (à retirer ensuite de auth.users)
language plpgsql security definer set search_path = ''
as $$
declare
  v_keep  text[] := case when p_delete_accounts then '{}'::text[] else array[
    'test-chargeur@iceflow.test', 'test-livreur1@iceflow.test', 'test-livreur2@iceflow.test',
    'test-livreur3@iceflow.test', 'test-livreur4@iceflow.test'] end;
  v_tables text[] := array['profiles', 'points_de_vente', 'produits', 'prix_historique', 'camions', 'fournisseurs',
    'stock', 'stock_mouvements', 'tournees', 'tournee_pdv', 'bons_chargement', 'bon_lignes', 'ventes', 'vente_lignes',
    'paiements', 'clotures', 'achats', 'depenses', 'audit_log'];
  v_tu  uuid[]; v_cam uuid[]; v_pro uuid[]; v_pdv uuid[]; v_fou uuid[]; v_tou uuid[]; v_bon uuid[];
  v_ven uuid[]; v_pai uuid[]; v_clo uuid[]; v_dep uuid[]; v_ach uuid[]; v_del uuid[];
  v_ids text[];
  t text;
begin
  perform set_config('iceflow.in_rpc', 'on', true);

  v_tu  := array(select id from public.profiles where email like '%@iceflow.test');
  v_del := array(select id from public.profiles where email like '%@iceflow.test' and not (email = any (v_keep)));
  v_cam := array(select id from public.camions where nom like 'TEST %' or nom like 'E2E %');
  v_pro := array(select id from public.produits where nom like 'TEST %' or nom like 'E2E %');
  v_pdv := array(select id from public.points_de_vente where nom like 'TEST %' or nom like 'E2E %');
  v_fou := array(select id from public.fournisseurs where nom like 'TEST %' or nom like 'E2E %');
  v_tou := array(select id from public.tournees where livreur_id = any (v_tu) or camion_id = any (v_cam));
  v_bon := array(select id from public.bons_chargement
                 where camion_id = any (v_cam) or tournee_id = any (v_tou) or livreur_id = any (v_tu));
  v_ven := array(select id from public.ventes
                 where tournee_id = any (v_tou) or pdv_id = any (v_pdv) or livreur_id = any (v_tu));
  v_pai := array(select id from public.paiements
                 where vente_id = any (v_ven) or tournee_id = any (v_tou) or pdv_id = any (v_pdv) or encaisse_par = any (v_tu));
  v_clo := array(select id from public.clotures where tournee_id = any (v_tou) or livreur_id = any (v_tu));
  v_dep := array(select id from public.depenses
                 where libelle like 'TEST %' or libelle like 'E2E %' or camion_id = any (v_cam));
  v_ach := array(select id from public.achats where produit_id = any (v_pro) or fournisseur_id = any (v_fou));
  v_ids := array(select unnest(v_tu || v_cam || v_pro || v_pdv || v_fou || v_tou || v_bon || v_ven || v_pai || v_clo || v_dep || v_ach)::text);

  foreach t in array v_tables loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;

  -- Real clients touched by test activity get their balance back
  update public.points_de_vente p set solde = p.solde - x.delta
  from (select pdv_id, sum(total - encaisse) as delta from public.ventes
        where id = any (v_ven) and not (pdv_id = any (v_pdv)) group by pdv_id) x
  where p.id = x.pdv_id;
  update public.points_de_vente p set solde = p.solde + x.montant
  from (select pdv_id, sum(montant) as montant from public.paiements
        where id = any (v_pai) and vente_id is null and not (pdv_id = any (v_pdv)) group by pdv_id) x
  where p.id = x.pdv_id;

  delete from public.vente_lignes where vente_id = any (v_ven) or produit_id = any (v_pro);
  delete from public.paiements where id = any (v_pai);
  delete from public.clotures where id = any (v_clo);
  delete from public.ventes where id = any (v_ven);
  delete from public.bon_lignes where bon_id = any (v_bon) or produit_id = any (v_pro);
  delete from public.bons_chargement where id = any (v_bon);
  delete from public.tournee_pdv where tournee_id = any (v_tou) or pdv_id = any (v_pdv);
  delete from public.tournees where id = any (v_tou);
  delete from public.stock_mouvements where produit_id = any (v_pro) or camion_id = any (v_cam) or user_id = any (v_tu);
  delete from public.stock where produit_id = any (v_pro) or camion_id = any (v_cam);
  delete from public.prix_historique where produit_id = any (v_pro);
  delete from public.achats where id = any (v_ach);
  delete from public.depenses where id = any (v_dep);
  delete from public.camions where id = any (v_cam);
  delete from public.produits where id = any (v_pro);
  delete from public.points_de_vente where id = any (v_pdv);
  delete from public.fournisseurs where id = any (v_fou);
  delete from public.audit_log where user_id = any (v_tu) or record_id = any (v_ids);
  delete from public.profiles where id = any (v_del);

  foreach t in array v_tables loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;

  return query select unnest(v_del);
end;
$$;

revoke execute on function public._e2e_cleanup(boolean) from public, anon, authenticated;
grant execute on function public._e2e_cleanup(boolean) to service_role;
