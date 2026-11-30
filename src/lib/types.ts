// Domain types used by the pages (camelCase view of the Supabase rows).
export type Role = "admin" | "chargeur" | "livreur";

export type Profile = {
  id: string;
  nom: string;
  telephone: string;
  email: string | null;
  role: Role;
  actif: boolean;
};
export type PointDeVente = {
  id: string;
  nom: string;
  responsable: string;
  telephone: string;
  adresse: string;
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
export type TourneeStatut = "Planifiée" | "En cours" | "Terminée";
export type Tournee = {
  id: string;
  date: string;
  camionId: string;
  livreurId: string;
  livreur: string;
  pdvIds: string[];
  statut: TourneeStatut;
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
export type RoleLabel = "Administrateur" | "Chargeur" | "Livreur";
export type Utilisateur = {
  id: string;
  nom: string;
  email: string;
  password: string;
  role: RoleLabel;
  telephone: string;
  actif: "Oui" | "Non";
};
export type LigneBon = { produitId: string; prevu: number; charge: number };
export type BonStatut = "À charger" | "Validé" | "Écart" | "Annulé";
export type Bon = {
  id: string;
  numero: string;
  camionId: string;
  livreur: string;
  date: string;
  statut: BonStatut;
  ecartMotif: string | null;
  lignes: LigneBon[];
};
export type Vente = {
  id: string;
  numero: number;
  tourneeId: string;
  pdvId: string;
  date: string;
  lignes: { produitId: string; qte: number; prix: number }[];
  total: number;
  encaisse: number;
};
export type Cloture = {
  id: string;
  tourneeId: string;
  attendu: number;
  remis: number;
  ecart: number;
  justification: string | null;
  statut: string;
};

export const ROLE_LABELS: Record<Role, RoleLabel> = {
  admin: "Administrateur",
  chargeur: "Chargeur",
  livreur: "Livreur",
};
export const roleFromLabel = (l: string): Role =>
  l === "Administrateur" ? "admin" : l === "Chargeur" ? "chargeur" : "livreur";

export const formatDA = (n: number) => `${new Intl.NumberFormat("fr-FR").format(Math.round(n))} DA`;
/** Local date as YYYY-MM-DD. */
export const todayISO = (d = new Date()) => d.toLocaleDateString("sv-SE");
export const formatDateFR = (iso: string) => new Date(iso).toLocaleDateString("fr-FR");
