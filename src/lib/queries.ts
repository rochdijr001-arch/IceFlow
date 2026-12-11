// React Query hooks, one group per table. Reads go straight to the tables (RLS filters
// what each role sees); stock, sales, payments and closings go through the RPCs.
import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { supabase } from "./supabase";
import i18n from "./i18n";
import { edgeFunctionErrorMessage } from "./edge-errors";
import type { RemiseType } from "./remise";
import {
  type Achat,
  type Bon,
  type Camion,
  type Cloture,
  type Depense,
  type Fournisseur,
  type Journee,
  type Parametres,
  type PointDeVente,
  type Produit,
  type Profile,
  type Utilisateur,
  type Vente,
  type Zone,
} from "./types";

// Untyped client (no generated Database types): rows are mapped explicitly below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

function unwrap<T = Row>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** For update/delete: RLS silently skips forbidden rows, so an empty result means "refused". */
function ensureRows(
  res: { data: unknown[] | null; error: { message: string } | null },
  message = i18n.t("errors.actionRefused"),
) {
  const rows = unwrap(res);
  if (!rows || rows.length === 0) throw new Error(message);
}

export const keys = {
  pdv: ["points_de_vente"],
  produits: ["produits"],
  camions: ["camions"],
  stock: ["stock"],
  journees: ["journees"],
  zones: ["zones"],
  parametres: ["parametres"],
  bons: ["bons"],
  ventes: ["ventes"],
  paiements: ["paiements"],
  clotures: ["clotures"],
  depenses: ["depenses"],
  fournisseurs: ["fournisseurs"],
  profiles: ["profiles"],
  achats: ["achats"],
} satisfies Record<string, QueryKey>;

const num = (v: unknown) => Number(v ?? 0);

// -----------------------------------------------------------------------------
// Simple reference tables: list non-archived rows, insert/update, archive instead of delete
// -----------------------------------------------------------------------------
function useArchivableTable<T extends { id: string }>(opts: {
  table: string;
  key: QueryKey;
  order: string;
  ascending?: boolean;
  map: (r: Row) => T;
  toDb: (row: T) => Record<string, unknown>;
  /** Wider key to refresh after writes (defaults to key). */
  invalidateKey?: QueryKey;
}) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: opts.key,
    queryFn: async () =>
      unwrap(
        await supabase
          .from(opts.table)
          .select("*")
          .eq("archived", false)
          .order(opts.order, { ascending: opts.ascending ?? true }),
      ).map(opts.map),
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: opts.invalidateKey ?? opts.key });
  const save = useMutation({
    mutationFn: async (row: T) => {
      const values = opts.toDb(row);
      if (row.id)
        ensureRows(await supabase.from(opts.table).update(values).eq("id", row.id).select("id"));
      else unwrap(await supabase.from(opts.table).insert(values));
    },
    onSuccess: invalidate,
  });
  const archive = useMutation({
    mutationFn: async (id: string) =>
      ensureRows(
        await supabase.from(opts.table).update({ archived: true }).eq("id", id).select("id"),
      ),
    onSuccess: invalidate,
  });
  return {
    rows: query.data ?? [],
    isLoading: query.isLoading,
    save: save.mutateAsync,
    remove: archive.mutate,
  };
}

const mapPdv = (r: Row): PointDeVente => ({
  id: r.id,
  nom: r.nom,
  responsable: r.responsable,
  telephone: r.telephone,
  adresse: r.adresse,
  zoneId: r.zone_id ?? "",
  solde: num(r.solde),
});
export const usePointsDeVente = () =>
  useArchivableTable<PointDeVente>({
    table: "points_de_vente",
    key: keys.pdv,
    order: "nom",
    map: mapPdv,
    // The balance is set once (opening balance); afterwards only sales and payments change it
    toDb: (r) => ({
      nom: r.nom,
      responsable: r.responsable,
      telephone: r.telephone,
      adresse: r.adresse,
      zone_id: r.zoneId || null,
      ...(r.id ? {} : { solde: num(r.solde) }),
    }),
  });

/** Delivery zones managed by the admin (Monastir, Sousse…); drivers filter clients by zone. */
export const useZones = () =>
  useArchivableTable<Zone>({
    table: "zones",
    key: keys.zones,
    order: "nom",
    map: (r) => ({ id: r.id, nom: r.nom, nomAr: r.nom_ar ?? "" }),
    toDb: (r) => ({ nom: r.nom.trim(), nom_ar: (r.nomAr ?? "").trim() }),
  });

/** Clients that owe money, archived ones included (their debt is still due). */
export function useDettes() {
  const query = useQuery({
    queryKey: [...keys.pdv, "dettes"],
    queryFn: async () =>
      unwrap(
        await supabase.from("points_de_vente").select("*").gt("solde", 0).order("solde", {
          ascending: false,
        }),
      ).map(mapPdv),
  });
  return { debiteurs: query.data ?? [], isLoading: query.isLoading };
}

const mapProduit = (r: Row): Produit => ({
  id: r.id,
  nom: r.nom,
  categorie: r.categorie,
  unite: r.unite,
  prix: num(r.prix),
});
export const useProduits = () =>
  useArchivableTable<Produit>({
    table: "produits",
    key: keys.produits,
    order: "nom",
    map: mapProduit,
    toDb: (r) => ({
      nom: r.nom,
      categorie: r.categorie || "Glaçons",
      unite: r.unite,
      prix: num(r.prix),
    }),
  });

export const useFournisseurs = () =>
  useArchivableTable<Fournisseur>({
    table: "fournisseurs",
    key: keys.fournisseurs,
    order: "nom",
    map: (r) => ({
      id: r.id,
      nom: r.nom,
      contact: r.contact,
      telephone: r.telephone,
      produit: r.produit,
    }),
    toDb: (r) => ({ nom: r.nom, contact: r.contact, telephone: r.telephone, produit: r.produit }),
  });

export const useDepenses = () =>
  useArchivableTable<Depense>({
    table: "depenses",
    key: keys.depenses,
    order: "date",
    ascending: false,
    map: (r) => ({
      id: r.id,
      date: r.date,
      libelle: r.libelle,
      categorie: r.categorie,
      montant: num(r.montant),
    }),
    toDb: (r) => ({
      date: r.date || undefined,
      libelle: r.libelle,
      categorie: r.categorie || "Autre",
      montant: num(r.montant),
    }),
  });

export type CamionRow = {
  id: string;
  nom: string;
  immatriculation: string;
  livreurId: string | null;
};
export const useCamionsCrud = () =>
  useArchivableTable<CamionRow>({
    table: "camions",
    key: [...keys.stock, "camions-crud"],
    invalidateKey: keys.stock, // also refreshes useCamions
    order: "nom",
    map: (r) => ({
      id: r.id,
      nom: r.nom,
      immatriculation: r.immatriculation ?? "",
      livreurId: r.livreur_id,
    }),
    toDb: (r) => ({
      nom: r.nom,
      immatriculation: r.immatriculation || null,
      livreur_id: r.livreurId || null,
    }),
  });

// -----------------------------------------------------------------------------
// Camions (with their stock) and dépôt stock
// -----------------------------------------------------------------------------
export function useCamions() {
  const query = useQuery({
    queryKey: [...keys.stock, "camions"], // under "stock" so stock invalidations refresh it
    queryFn: async (): Promise<Camion[]> =>
      unwrap(
        await supabase
          .from("camions")
          .select("id, nom, livreur_id, stock(produit_id, qte)")
          .eq("archived", false)
          .order("nom"),
      ).map((c: Row) => ({
        id: c.id,
        nom: c.nom,
        livreurId: c.livreur_id,
        stock: Object.fromEntries((c.stock ?? []).map((s: Row) => [s.produit_id, s.qte])),
      })),
  });
  return { camions: query.data ?? [], isLoading: query.isLoading };
}

/** Depot stock per product: quantity on hand and quantity reserved by approved slips. */
export function useStockDepot() {
  const query = useQuery({
    queryKey: [...keys.stock, "depot"],
    queryFn: async (): Promise<Record<string, { qte: number; reserve: number }>> =>
      Object.fromEntries(
        unwrap(
          await supabase.from("stock").select("produit_id, qte, reserve").is("camion_id", null),
        ).map((s: Row) => [s.produit_id, { qte: s.qte, reserve: s.reserve ?? 0 }]),
      ),
  });
  const depot = query.data ?? {};
  return {
    depot,
    stockDepot: Object.fromEntries(Object.entries(depot).map(([k, v]) => [k, v.qte])),
    isLoading: query.isLoading,
  };
}

function useStockRpc<V>(
  fn: (v: V) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: V) => unwrap(await fn(v)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.stock });
      qc.invalidateQueries({ queryKey: keys.achats });
    },
  });
}

/** Production entry (+), loss (−) or inventory correction (±) in the depot; reason required. */
export const useAjusterStock = () =>
  useStockRpc(
    (m: {
      produitId: string;
      delta: number;
      type: "entree" | "perte" | "ajustement";
      motif: string;
    }) =>
      supabase.rpc("ajuster_stock", {
        p_produit_id: m.produitId,
        p_delta: m.delta,
        p_type: m.type,
        p_motif: m.motif,
      }),
  );

/** Truck → depot return (end of tournée). */
export const useEnregistrerRetour = () =>
  useStockRpc(
    (r: { camionId: string; lignes: { produitId: string; qte: number }[]; motif: string }) =>
      supabase.rpc("enregistrer_retour", {
        p_camion_id: r.camionId,
        p_lignes: r.lignes.map((l) => ({ produit_id: l.produitId, qte: l.qte })),
        p_motif: r.motif || "Retour fin de tournée",
      }),
  );

// -----------------------------------------------------------------------------
// Achats fournisseurs (a product + quantity credits the depot)
// -----------------------------------------------------------------------------
export function useAchats() {
  const query = useQuery({
    queryKey: keys.achats,
    queryFn: async (): Promise<Achat[]> =>
      unwrap(
        await supabase
          .from("achats")
          .select("id, date, fournisseur_id, libelle, produit_id, qte, montant")
          .order("date", { ascending: false })
          .order("created_at", { ascending: false }),
      ).map((a: Row) => ({
        id: a.id,
        date: a.date,
        fournisseurId: a.fournisseur_id,
        libelle: a.libelle,
        produitId: a.produit_id,
        qte: a.qte,
        montant: num(a.montant),
      })),
  });
  return { achats: query.data ?? [], isLoading: query.isLoading };
}

export const useEnregistrerAchat = () =>
  useStockRpc(
    (a: {
      fournisseurId: string;
      montant: number;
      libelle: string;
      date: string;
      produitId: string | null;
      qte: number | null;
    }) =>
      supabase.rpc("enregistrer_achat", {
        p_fournisseur_id: a.fournisseurId,
        p_montant: a.montant,
        p_libelle: a.libelle,
        p_produit_id: a.produitId,
        p_qte: a.qte,
        p_date: a.date || null,
      }),
  );

// -----------------------------------------------------------------------------
// Journée de caisse du livreur (table « tournees ») : ouverte par le serveur à la première
// vente ou au premier encaissement, fermée par la clôture. Jamais créée depuis l'app.
// -----------------------------------------------------------------------------
const mapJournee = (t: Row): Journee => ({
  id: t.id,
  date: t.date,
  statut: t.statut,
  camionId: t.camion_id,
  livreurId: t.livreur_id,
});

/**
 * The signed-in driver's cash day: the open one (oldest first, as the server picks it),
 * else the latest closed one (to show its closing summary); null before the first sale.
 */
export function useMaJournee(livreurId: string) {
  const query = useQuery({
    queryKey: [...keys.journees, "mine", livreurId],
    queryFn: async () => {
      const rows = unwrap(
        await supabase
          .from("tournees")
          .select("id, date, statut, camion_id, livreur_id, created_at")
          .eq("livreur_id", livreurId)
          .eq("archived", false)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(10),
      ).map(mapJournee);
      // Rows are newest first: the oldest open day is the last open one
      const ouvertes = rows.filter((t) => t.statut !== "Terminée");
      return ouvertes[ouvertes.length - 1] ?? rows[0] ?? null;
    },
  });
  return { journee: query.data ?? null, isLoading: query.isLoading };
}

/**
 * Driver pages: the truck sales are taken from — the open cash day's truck, else the truck
 * assigned to the driver — with its stock.
 */
export function useMonCamion(livreurId: string) {
  const { journee, isLoading } = useMaJournee(livreurId);
  const { camions, isLoading: camionsLoading } = useCamions();
  const ouverte = journee && journee.statut !== "Terminée" ? journee : null;
  const camion =
    camions.find((c) => c.id === ouverte?.camionId) ??
    camions.find((c) => c.livreurId === livreurId) ??
    null;
  return { journee, camion, isLoading: isLoading || camionsLoading };
}

// -----------------------------------------------------------------------------
// Utilisateurs (profiles) — creation/updates go through the admin-users Edge Function
// -----------------------------------------------------------------------------
export function useProfiles() {
  const query = useQuery({
    queryKey: keys.profiles,
    queryFn: async (): Promise<Profile[]> =>
      unwrap(
        await supabase
          .from("profiles")
          .select("id, nom, telephone, email, role, actif")
          .order("nom"),
      ),
  });
  return { profiles: query.data ?? [], isLoading: query.isLoading };
}

async function invokeAdminUsers(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("admin-users", { body });
  if (error) throw new Error(await edgeFunctionErrorMessage(error, "admin-users"));
  return data;
}

export function useUtilisateurs() {
  const qc = useQueryClient();
  const { profiles, isLoading } = useProfiles();
  const rows: Utilisateur[] = profiles.map((p) => ({
    id: p.id,
    nom: p.nom,
    email: p.email ?? "",
    password: "",
    role: p.role,
    telephone: p.telephone,
    actif: p.actif ? "oui" : "non",
  }));
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.profiles });
  const save = useMutation({
    mutationFn: async (u: Utilisateur) => {
      const role = u.role || "livreur";
      const actif = u.actif !== "non";
      const res = (await invokeAdminUsers({
        action: u.id ? "update" : "create",
        id: u.id || undefined,
        email: u.email.trim(),
        password: u.password || undefined,
        nom: u.nom,
        telephone: u.telephone,
        role,
        actif,
      })) as { id?: string } | null;
      // Supabase Auth applies app_metadata after inserting the account, so the profile trigger
      // created it as an inactive livreur. Set the real values (allowed for admins by RLS);
      // a no-op once the Edge Function version that does it server-side is deployed.
      if (!u.id && res?.id) {
        ensureRows(
          await supabase
            .from("profiles")
            .update({ nom: u.nom, telephone: u.telephone, role, actif })
            .eq("id", res.id)
            .select("id"),
          i18n.t("errors.profileUpdateFailed"),
        );
      }
      return res;
    },
    onSuccess: invalidate,
  });
  const deactivate = useMutation({
    mutationFn: (id: string) => invokeAdminUsers({ action: "update", id, actif: false }),
    onSuccess: invalidate,
  });
  return { rows, isLoading, save: save.mutateAsync, remove: deactivate.mutate };
}

// -----------------------------------------------------------------------------
// Bons de chargement
// -----------------------------------------------------------------------------
export function useBons() {
  const query = useQuery({
    queryKey: keys.bons,
    queryFn: async (): Promise<Bon[]> =>
      unwrap(
        await supabase
          .from("bons_chargement")
          .select(
            "id, numero, camion_id, date, statut, rejet_motif, auto_confirme, livreur:profiles!bons_chargement_livreur_id_fkey(nom), bon_lignes(produit_id, prevu, charge)",
          )
          .order("date", { ascending: false })
          .order("numero", { ascending: false }),
      ).map((b: Row) => ({
        id: b.id,
        numero: b.numero,
        camionId: b.camion_id,
        date: b.date,
        statut: b.statut,
        livreur: b.livreur?.nom ?? "",
        rejetMotif: b.rejet_motif ?? null,
        autoConfirme: !!b.auto_confirme,
        lignes: (b.bon_lignes ?? []).map((l: Row) => ({
          produitId: l.produit_id,
          prevu: l.prevu,
          charge: l.charge ?? l.prevu,
        })),
      })),
  });
  return { bons: query.data ?? [], isLoading: query.isLoading };
}

function useBonRpc<V>(
  fn: (v: V) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: V) => unwrap(await fn(v)) as { statut: Bon["statut"]; numero: string },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.bons });
      qc.invalidateQueries({ queryKey: keys.stock });
    },
  });
}
/** Admin: new slip, kept as a draft or sent straight for approval. */
export const useCreerBon = () =>
  useBonRpc(
    (b: {
      camionId: string;
      date: string;
      lignes: { produitId: string; prevu: number }[];
      soumettre: boolean;
    }) =>
      supabase.rpc("creer_bon", {
        p_camion_id: b.camionId,
        p_date: b.date || null,
        p_lignes: b.lignes.map((l) => ({ produit_id: l.produitId, prevu: l.prevu })),
        p_soumettre: b.soumettre,
      }),
  );
export const useSoumettreBon = () =>
  useBonRpc((bonId: string) => supabase.rpc("soumettre_bon", { p_bon_id: bonId }));
/** Admin approval: checks and reserves the depot stock. */
export const useApprouverChargement = () =>
  useBonRpc((bonId: string) => supabase.rpc("approuver_chargement", { p_bon_id: bonId }));
export const useRejeterChargement = () =>
  useBonRpc((r: { bonId: string; motif: string }) =>
    supabase.rpc("rejeter_chargement", { p_bon_id: r.bonId, p_motif: r.motif }),
  );
export const useAnnulerBon = () =>
  useBonRpc((bonId: string) => supabase.rpc("annuler_bon", { p_bon_id: bonId }));
/** Driver: confirms reception; the server moves the stock depot → truck in one transaction. */
export const useConfirmerReception = () =>
  useBonRpc((bon: Bon) =>
    supabase.rpc("confirmer_reception", {
      p_bon_id: bon.id,
      p_lignes: bon.lignes.map((l) => ({ produit_id: l.produitId, charge: l.charge })),
    }),
  );

// -----------------------------------------------------------------------------
// Ventes, paiements, clôtures
// -----------------------------------------------------------------------------
const VENTE_SELECT =
  "id, numero, tournee_id, pdv_id, date, created_at, total, total_brut, remise_type, remise_valeur, remise_montant, encaisse, vente_lignes(produit_id, qte, prix_unitaire)";
const mapVente = (v: Row): Vente => ({
  id: v.id,
  numero: v.numero,
  journeeId: v.tournee_id,
  pdvId: v.pdv_id,
  createdAt: v.created_at ?? v.date,
  date: v.date,
  totalBrut: num(v.total_brut ?? v.total),
  remiseMontant: num(v.remise_montant),
  remiseType: v.remise_type ?? null,
  remiseValeur: v.remise_valeur == null ? null : num(v.remise_valeur),
  total: num(v.total),
  encaisse: num(v.encaisse),
  lignes: (v.vente_lignes ?? []).map((l: Row) => ({
    produitId: l.produit_id,
    qte: l.qte,
    prix: num(l.prix_unitaire),
  })),
});

/** Sales since an instant (admin dashboard) or for one cash day (driver), oldest first. */
export function useVentes(filter: { depuis: string } | { journeeId: string | undefined }) {
  const query = useQuery({
    queryKey: [...keys.ventes, filter],
    enabled: !("journeeId" in filter) || !!filter.journeeId,
    queryFn: async () => {
      let q = supabase.from("ventes").select(VENTE_SELECT).order("created_at");
      q =
        "depuis" in filter
          ? q.gte("created_at", filter.depuis)
          : q.eq("tournee_id", filter.journeeId as string);
      return unwrap(await q).map(mapVente);
    },
  });
  return { ventes: query.data ?? [], isLoading: query.isLoading };
}

// -----------------------------------------------------------------------------
// Sales history (admin): rechercher_ventes RPC, Tunis days, optional filters
// -----------------------------------------------------------------------------
export type FiltresHistorique = {
  /** Tunis days, "YYYY-MM-DD", both included. */
  du: string;
  au: string;
  livreurId: string;
  camionId: string;
  pdvId: string;
  zoneId: string;
};

export type LigneHistorique = {
  id: string;
  numero: number;
  createdAt: string;
  livreurNom: string;
  camionNom: string;
  pdvNom: string;
  zoneNom: string;
  zoneNomAr: string;
  totalBrut: number;
  remiseType: RemiseType | null;
  remiseValeur: number | null;
  remiseMontant: number;
  total: number;
  encaisse: number;
  credit: number;
};

const PAGE = 1000; // PostgREST returns at most 1000 rows per request: fetch page by page

export async function fetchHistorique(f: FiltresHistorique): Promise<LigneHistorique[]> {
  const args = {
    p_du: f.du,
    p_au: f.au,
    p_livreur_id: f.livreurId || null,
    p_camion_id: f.camionId || null,
    p_pdv_id: f.pdvId || null,
    p_zone_id: f.zoneId || null,
  };
  const out: LigneHistorique[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows: Row[] = unwrap(
      await supabase.rpc("rechercher_ventes", args).range(from, from + PAGE - 1),
    );
    for (const r of rows)
      out.push({
        id: r.id,
        numero: r.numero,
        createdAt: r.created_at,
        livreurNom: r.livreur_nom ?? "",
        camionNom: r.camion_nom ?? "",
        pdvNom: r.pdv_nom ?? "",
        zoneNom: r.zone_nom ?? "",
        zoneNomAr: r.zone_nom_ar ?? "",
        totalBrut: num(r.total_brut),
        remiseType: r.remise_type ?? null,
        remiseValeur: r.remise_valeur == null ? null : num(r.remise_valeur),
        remiseMontant: num(r.remise_montant),
        total: num(r.total),
        encaisse: num(r.encaisse),
        credit: num(r.credit),
      });
    if (rows.length < PAGE) return out;
  }
}

export function useHistoriqueVentes(filtres: FiltresHistorique) {
  const valide = !!filtres.du && !!filtres.au && filtres.du <= filtres.au;
  const query = useQuery({
    queryKey: [...keys.ventes, "historique", filtres],
    enabled: valide,
    queryFn: () => fetchHistorique(filtres),
  });
  return { lignes: query.data ?? [], isLoading: query.isLoading && valide, valide };
}

export function usePaiementsDepuis(depuis: string) {
  const query = useQuery({
    queryKey: [...keys.paiements, depuis],
    queryFn: async () =>
      unwrap(
        await supabase.from("paiements").select("montant, created_at").gte("created_at", depuis),
      ).map((p: Row) => ({ montant: num(p.montant), date: p.created_at as string })),
  });
  return { paiements: query.data ?? [], isLoading: query.isLoading };
}

/** Cash collected on a cash day (sales + old debts): what the driver must hand in. */
export function usePaiementsJournee(journeeId: string | undefined) {
  const query = useQuery({
    queryKey: [...keys.paiements, "journee", journeeId],
    enabled: !!journeeId,
    queryFn: async () =>
      unwrap(
        await supabase
          .from("paiements")
          .select("montant, mode, vente_id")
          .eq("tournee_id", journeeId as string),
      ).map((p: Row) => ({
        montant: num(p.montant),
        mode: p.mode as string,
        venteId: p.vente_id as string | null,
      })),
  });
  return { paiements: query.data ?? [], isLoading: query.isLoading };
}

export type VenteResult = {
  id: string;
  numero: number;
  /** Net total. */
  total: number;
  encaisse: number;
  date: string;
  total_brut: number;
  remise_montant: number;
  remise_type: RemiseType | null;
  remise_valeur: number | null;
};

// -----------------------------------------------------------------------------
// Paramètres (single row): discount cap…
// -----------------------------------------------------------------------------
export function useParametres() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: keys.parametres,
    queryFn: async (): Promise<Parametres> => {
      const p = unwrap<Row>(await supabase.from("parametres").select("*").maybeSingle());
      // Missing row (SQL step 2 not applied yet): no discount allowed
      return {
        remiseMaxPct: p ? num(p.remise_max_pct) : 0,
        chargementAutoAccepte: !!p?.chargement_auto_accepte,
      };
    },
  });
  const save = useMutation({
    mutationFn: async (p: Parametres) =>
      ensureRows(
        await supabase
          .from("parametres")
          .update({
            remise_max_pct: p.remiseMaxPct,
            chargement_auto_accepte: p.chargementAutoAccepte,
          })
          .eq("id", true)
          .select("id"),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.parametres }),
  });
  return {
    parametres: query.data ?? null,
    isLoading: query.isLoading,
    save: save.mutateAsync,
  };
}

export function useEnregistrerVente() {
  const qc = useQueryClient();
  return useMutation({
    // The server picks (or opens) the driver's cash day and truck
    mutationFn: async (v: {
      venteId: string;
      pdvId: string;
      lignes: { produitId: string; qte: number }[];
      encaisse: number;
      /** Discount as typed; the server computes the amount and checks the cap. */
      remise: { type: RemiseType; valeur: number } | null;
    }) => {
      const r = unwrap<Row>(
        await supabase.rpc("enregistrer_vente", {
          p_pdv_id: v.pdvId,
          p_lignes: v.lignes.map((l) => ({ produit_id: l.produitId, qte: l.qte })),
          p_encaisse: v.encaisse,
          p_vente_id: v.venteId,
          p_remise_type: v.remise?.type ?? null,
          p_remise_valeur: v.remise?.valeur ?? null,
        }),
      );
      return {
        ...r,
        total: num(r.total),
        encaisse: num(r.encaisse),
        total_brut: num(r.total_brut ?? r.total),
        remise_montant: num(r.remise_montant),
        remise_valeur: r.remise_valeur == null ? null : num(r.remise_valeur),
      } as VenteResult;
    },
    onSuccess: () => {
      for (const k of [keys.ventes, keys.stock, keys.pdv, keys.journees, keys.paiements])
        qc.invalidateQueries({ queryKey: k });
    },
  });
}

/** Debt collection: on the driver's cash day, or outside any cash day for the admin. */
export function useEnregistrerPaiement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { pdvId: string; montant: number }) =>
      unwrap(
        await supabase.rpc("enregistrer_paiement", {
          p_pdv_id: p.pdvId,
          p_montant: p.montant,
        }),
      ) as { id: string; montant: number; created_at: string },
    onSuccess: () => {
      for (const k of [keys.pdv, keys.paiements, keys.journees])
        qc.invalidateQueries({ queryKey: k });
    },
  });
}

export function useCloture(journeeId: string | undefined) {
  const query = useQuery({
    queryKey: [...keys.clotures, journeeId],
    enabled: !!journeeId,
    queryFn: async (): Promise<Cloture | null> => {
      const c = unwrap<Row>(
        await supabase
          .from("clotures")
          .select("*")
          .eq("tournee_id", journeeId as string)
          .maybeSingle(),
      );
      return (
        c && {
          id: c.id,
          journeeId: c.tournee_id,
          attendu: num(c.attendu),
          remis: num(c.remis),
          ecart: num(c.ecart),
          justification: c.justification,
          statut: c.statut,
        }
      );
    },
  });
  return { cloture: query.data ?? null, isLoading: query.isLoading };
}

/** Closes the signed-in driver's open cash day. */
export function useCloturerJournee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: { remis: number; justification: string }) =>
      unwrap(
        await supabase.rpc("cloturer_journee", {
          p_remis: c.remis,
          p_justification: c.justification || null,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.clotures });
      qc.invalidateQueries({ queryKey: keys.journees });
    },
  });
}

// -----------------------------------------------------------------------------
// Clôtures (admin)
// -----------------------------------------------------------------------------
export type ClotureAdmin = Cloture & {
  date: string;
  livreur: string;
  commentaireAdmin: string | null;
  valideAt: string | null;
};
export function useClotures() {
  const query = useQuery({
    queryKey: [...keys.clotures, "admin"],
    queryFn: async (): Promise<ClotureAdmin[]> =>
      unwrap(
        await supabase
          .from("clotures")
          .select("*, livreur:profiles!clotures_livreur_id_fkey(nom), tournee:tournees(date)")
          .order("created_at", { ascending: false }),
      ).map((c: Row) => ({
        id: c.id,
        journeeId: c.tournee_id,
        attendu: num(c.attendu),
        remis: num(c.remis),
        ecart: num(c.ecart),
        justification: c.justification,
        statut: c.statut,
        date: c.tournee?.date ?? "",
        livreur: c.livreur?.nom ?? "",
        commentaireAdmin: c.commentaire_admin,
        valideAt: c.valide_at,
      })),
  });
  return { clotures: query.data ?? [], isLoading: query.isLoading };
}

export function useValiderCloture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      clotureId: string;
      decision: "Validée" | "Rejetée";
      commentaire?: string;
    }) =>
      unwrap(
        await supabase.rpc("valider_cloture", {
          p_cloture_id: v.clotureId,
          p_decision: v.decision,
          p_commentaire: v.commentaire || null,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.clotures }),
  });
}
