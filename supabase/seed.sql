-- =============================================================================
-- IceFlow — données de démonstration (reprend l'ancien store + 4 camions)
-- À exécuter dans le SQL Editor (rôle postgres). Peut être relancé sans risque :
--   Partie 1 (référentiels + stock dépôt) : ignorée si des produits existent déjà.
--   Partie 2 (caisses, bons, vente)       : ignorée si des journées de caisse existent déjà,
--     et seulement si les livreurs « Karim Saadi » et « Mourad Belkacem » ont été
--     créés depuis la page Utilisateurs. Les bons sont préparés par le premier administrateur actif.
-- Le stock passe par public._mouvement_stock : chaque quantité a son mouvement.
-- Prérequis : les étapes 01 à 03 de supabase/sql-editor/ (zones, remise, date et heure).
-- =============================================================================
do $$
declare
  -- Identifiants fixes pour relier les deux parties
  pdv1 uuid := 'a0000000-0000-4000-8000-000000000001';
  pdv2 uuid := 'a0000000-0000-4000-8000-000000000002';
  pdv3 uuid := 'a0000000-0000-4000-8000-000000000003';
  pdv4 uuid := 'a0000000-0000-4000-8000-000000000004';
  pdv5 uuid := 'a0000000-0000-4000-8000-000000000005';
  p1 uuid := 'b0000000-0000-4000-8000-000000000001';
  p2 uuid := 'b0000000-0000-4000-8000-000000000002';
  p3 uuid := 'b0000000-0000-4000-8000-000000000003';
  p4 uuid := 'b0000000-0000-4000-8000-000000000004';
  p5 uuid := 'b0000000-0000-4000-8000-000000000005';
  c1 uuid := 'c0000000-0000-4000-8000-000000000001';
  c2 uuid := 'c0000000-0000-4000-8000-000000000002';
  c3 uuid := 'c0000000-0000-4000-8000-000000000003';
  c4 uuid := 'c0000000-0000-4000-8000-000000000004';
  t1 uuid := 'd0000000-0000-4000-8000-000000000001';
  t2 uuid := 'd0000000-0000-4000-8000-000000000002';
  z1 uuid := '90000000-0000-4000-8000-000000000001';
  z2 uuid := '90000000-0000-4000-8000-000000000002';
  z3 uuid := '90000000-0000-4000-8000-000000000003';
  jour date := (now() at time zone 'Africa/Tunis')::date;
  b1041 uuid := 'e0000000-0000-4000-8000-000000001041';
  b1042 uuid := 'e0000000-0000-4000-8000-000000001042';
  b1043 uuid := 'e0000000-0000-4000-8000-000000001043';
  v1 uuid := 'f0000000-0000-4000-8000-000000000001';
  karim uuid; mourad uuid; adm uuid;
  l record;
  v_numero bigint;
begin
  -- Les insertions de démo ne polluent pas le journal d'audit
  perform set_config('iceflow.in_rpc', 'on', true);

  -- ---------------------------------------------------------------------------
  -- Partie 1 : référentiels
  -- ---------------------------------------------------------------------------
  if exists (select 1 from public.produits) then
    raise notice 'Partie 1 ignorée : des produits existent déjà.';
  else
    insert into public.zones (id, nom, nom_ar) values
      (z1, 'Centre-ville', 'وسط المدينة'),
      (z2, 'Bab Ezzouar',  'باب الزوار'),
      (z3, 'Côte ouest',   'الساحل الغربي');

    insert into public.points_de_vente (id, nom, responsable, telephone, adresse, solde, zone_id) values
      (pdv1, 'Supérette El Baraka',     'Ahmed Benali',    '0550 12 34 56', 'Rue Didouche Mourad, Alger',  12500, z1),
      (pdv2, 'Café du Port',            'Yacine Haddad',   '0661 45 78 90', 'Boulevard Che Guevara, Alger', 0,     z1),
      (pdv3, 'Épicerie Nour',           'Fatima Zerrouki', '0770 98 65 43', 'Cité 500 Logts, Bab Ezzouar',  4800,  z2),
      (pdv4, 'Restaurant La Corniche',  'Sofiane Khelifi', '0555 22 11 33', 'Front de mer, Aïn Benian',     21000, z3),
      (pdv5, 'Kiosque Plage Azur',      'Rachid Mebarki',  '0698 77 66 55', 'Plage Azur, Zéralda',          0,     z3);

    insert into public.produits (id, nom, categorie, unite, prix) values
      (p1, 'Sac glaçons 2 kg',    'Glaçons', 'sac',         150),
      (p2, 'Sac glaçons 5 kg',    'Glaçons', 'sac',         320),
      (p3, 'Pain de glace 10 kg', 'Glaçons', 'pain',        500),
      (p4, 'Cornet vanille',      'Glaces',  'carton (24)', 1800),
      (p5, 'Bâtonnet chocolat',   'Glaces',  'carton (30)', 2100);

    insert into public.camions (id, nom, immatriculation) values
      (c1, 'Camion 01 – 12345-116-16', '12345-116-16'),
      (c2, 'Camion 02 – 67890-117-16', '67890-117-16'),
      (c3, 'Camion 03 – 24680-118-16', '24680-118-16'),
      (c4, 'Camion 04 – 13579-119-16', '13579-119-16');

    insert into public.fournisseurs (nom, contact, telephone, produit) values
      ('Glacière du Centre', 'Nadia Ouali', '0560 33 44 55', 'Glaces'),
      ('Plastiques Sahel',   'Omar Bouzid', '0661 10 20 30', 'Sacs d''emballage');

    insert into public.depenses (date, libelle, categorie, montant) values
      (jour,     'Carburant camion 01',        'Carburant',   4500),
      (jour - 1, 'Électricité chambre froide', 'Énergie',     18000),
      (jour - 3, 'Réparation compresseur',     'Maintenance', 12000);

    -- Stock dépôt initial (production)
    perform public._mouvement_stock('entree', p1, null, 800, 'Stock initial', 'SEED');
    perform public._mouvement_stock('entree', p2, null, 450, 'Stock initial', 'SEED');
    perform public._mouvement_stock('entree', p3, null, 120, 'Stock initial', 'SEED');
    perform public._mouvement_stock('entree', p4, null, 60,  'Stock initial', 'SEED');
    perform public._mouvement_stock('entree', p5, null, 45,  'Stock initial', 'SEED');

    raise notice 'Partie 1 : 3 zones, 5 points de vente, 5 produits, 4 camions, 2 fournisseurs, 3 dépenses, stock dépôt.';
  end if;

  -- ---------------------------------------------------------------------------
  -- Partie 2 : journées de caisse, bons de chargement, vente (nécessite les comptes)
  -- ---------------------------------------------------------------------------
  select id into karim  from public.profiles where nom = 'Karim Saadi'     and role = 'livreur' limit 1;
  select id into mourad from public.profiles where nom = 'Mourad Belkacem' and role = 'livreur' limit 1;
  select id into adm    from public.profiles where role = 'admin' and actif order by created_at limit 1;

  if exists (select 1 from public.tournees) then
    raise notice 'Partie 2 ignorée : des journées de caisse existent déjà.';
    return;
  end if;
  if karim is null or mourad is null then
    raise notice 'Partie 2 ignorée : créez d''abord les livreurs « Karim Saadi » et « Mourad Belkacem » (page Utilisateurs), puis relancez ce script.';
    return;
  end if;
  if not exists (select 1 from public.camions where id = c1) then
    raise notice 'Partie 2 ignorée : les camions de démo (partie 1) sont absents.';
    return;
  end if;

  update public.camions set livreur_id = karim  where id = c1;
  update public.camions set livreur_id = mourad where id = c2;

  -- Journées de caisse (ouvertes automatiquement par l'app en temps normal)
  insert into public.tournees (id, date, camion_id, livreur_id, statut) values
    (t1, jour, c1, karim,  'En cours'),
    (t2, jour, c2, mourad, 'En cours');

  -- Bons : saisis ici sans passer par les RPC (aucun utilisateur connecté) ; lignes autorisées
  perform set_config('iceflow.in_rpc', 'on', true);

  -- BC-1041 : validé hier par l'admin, reçu par Karim avec un écart (30 sacs de 5 kg prévus, 28 reçus)
  insert into public.bons_chargement (id, numero, camion_id, livreur_id, tournee_id, date, prepare_par, statut)
  values (b1041, 'BC-1041', c1, karim, t1, jour - 1, adm, 'pending_admin_approval');
  insert into public.bon_lignes (bon_id, produit_id, prevu, charge) values
    (b1041, p1, 60, 60), (b1041, p2, 30, 28), (b1041, p3, 10, 10), (b1041, p4, 5, 5), (b1041, p5, 4, 4);
  update public.bons_chargement set statut = 'approved', approuve_par = adm, approuve_at = now() - interval '1 day'
   where id = b1041;
  for l in select produit_id, charge from public.bon_lignes where bon_id = b1041 order by produit_id loop
    perform public._mouvement_stock('chargement', l.produit_id, null, -l.charge, 'Chargement', 'BC-1041');
    perform public._mouvement_stock('chargement', l.produit_id, c1,    l.charge, 'Chargement', 'BC-1041');
  end loop;
  update public.bons_chargement set statut = 'confirmed_by_driver', confirme_par = karim,
         confirme_at = now() - interval '1 day' where id = b1041;

  -- BC-1042 et BC-1043 : en attente de validation par l'admin
  insert into public.bons_chargement (id, numero, camion_id, livreur_id, tournee_id, date, prepare_par, statut) values
    (b1042, 'BC-1042', c2, mourad, t2, jour, adm, 'pending_admin_approval'),
    (b1043, 'BC-1043', c1, karim,  t1, jour, adm, 'pending_admin_approval');
  insert into public.bon_lignes (bon_id, produit_id, prevu) values
    (b1042, p1, 80), (b1042, p2, 40), (b1042, p3, 15), (b1042, p4, 6),
    (b1043, p1, 40), (b1043, p5, 3);

  -- Vente : 20 sacs de 2 kg au Café du Port, payés comptant
  insert into public.ventes (id, tournee_id, pdv_id, livreur_id, camion_id, total, encaisse)
  values (v1, t1, pdv2, karim, c1, 3000, 3000)
  returning numero into v_numero;
  insert into public.vente_lignes (vente_id, produit_id, qte, prix_unitaire) values (v1, p1, 20, 150);
  perform public._mouvement_stock('vente', p1, c1, -20, null, 'Vente n°' || v_numero);
  insert into public.paiements (pdv_id, vente_id, tournee_id, montant, mode, encaisse_par)
  values (pdv2, v1, t1, 3000, 'espèces', karim);

  raise notice 'Partie 2 : 2 journées de caisse, 3 bons (BC-1041 reçu avec écart, 2 en attente de validation), 1 vente.';
end;
$$;
