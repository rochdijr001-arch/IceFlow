// Domain types used by the pages (camelCase view of the Supabase rows).
export type Role = "admin" | "livreur";

export type Profile = {
  id: string;
  nom: string;
  telephone: string;
  email: string | null;
  role: Role;
  actif: boolean;
  langue?: "fr" | "ar" | null; // absent until migration 20261202090000 is applied
};
export type Zone = {
  id: string;
  nom: string;
  /** Arabic name; empty = show `nom`. */
  nomAr: string;
};
export type PointDeVente = {
  id: string;
  nom: string;
  responsable: string;
  telephone: string;
  adresse: string;
  /** Delivery zone (ex. Monastir); "" = none. */
  zoneId: string;
  solde: number;
};
export type Produit = {
  id: string;
  nom: string;
  categorie: "Glaçons" | "Glaces";
  unite: string;
  prix: number;
};
export type Camion = {
  id: string;
  nom: string;
  livreurId: string | null;
  stock: Record<string, number>;
};
/**
 * A driver's cash day (stored in the « tournees » table): opened by the server at the first
 * sale or collection, closed by the driver's cash closing. Never planned by hand.
 */
export type JourneeStatut = "Planifiée" | "En cours" | "Terminée";
export type Journee = {
  id: string;
  date: string;
  camionId: string;
  livreurId: string;
  statut: JourneeStatut;
};
export type Depense = {
  id: string;
  date: string;
  libelle: string;
  categorie: string;
  montant: number;
};
export type Fournisseur = {
  id: string;
  nom: string;
  contact: string;
  telephone: string;
  produit: string;
};
export type Utilisateur = {
  id: string;
  nom: string;
  email: string;
  password: string;
  role: Role;
  telephone: string;
  actif: "oui" | "non";
};
/** prevu = planned/approved quantity; charge = quantity received by the driver. */
export type LigneBon = { produitId: string; prevu: number; charge: number };
export type BonStatut =
  | "draft"
  | "pending_admin_approval"
  | "approved"
  | "confirmed_by_driver"
  | "rejected"
  | "cancelled";
export type Bon = {
  id: string;
  numero: string;
  camionId: string;
  livreur: string;
  date: string;
  statut: BonStatut;
  /** Reason given when the admin rejected or cancelled the slip. */
  rejetMotif: string | null;
  /** Confirmed by the automatic acceptance setting, without the driver. */
  autoConfirme: boolean;
  lignes: LigneBon[];
};
export type Achat = {
  id: string;
  date: string;
  fournisseurId: string;
  libelle: string;
  produitId: string | null;
  qte: number | null;
  montant: number;
};
export type Vente = {
  id: string;
  numero: number;
  journeeId: string;
  pdvId: string;
  /** Exact time of the sale (server clock, ISO); shown in Tunis time. */
  createdAt: string;
  date: string;
  lignes: { produitId: string; qte: number; prix: number }[];
  /** Before discount. */
  totalBrut: number;
  /** Discount in DT (0 = none), computed by the server. */
  remiseMontant: number;
  remiseType: "pourcentage" | "montant" | null;
  /** What was typed: % or DT. */
  remiseValeur: number | null;
  /** Net total (gross − discount): what the client owes. */
  total: number;
  encaisse: number;
};
/** App settings (single row), edited by the admin. */
export type Parametres = {
  /** Highest discount a driver may give, in % of the sale. */
  remiseMaxPct: number;
  /** Loadings created by the admin are confirmed at once (depot → truck). */
  chargementAutoAccepte: boolean;
};
export type Cloture = {
  id: string;
  journeeId: string;
  attendu: number;
  remis: number;
  ecart: number;
  justification: string | null;
  statut: string;
};

/** Day in Tunis as YYYY-MM-DD (for date inputs and day comparisons, not for display). */
export const todayISO = (d = new Date()) =>
  d.toLocaleDateString("sv-SE", { timeZone: "Africa/Tunis" });
