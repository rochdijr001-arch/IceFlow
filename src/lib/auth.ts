import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";
import { supabase } from "./supabase";
import type { Profile, Role } from "./types";
import i18n from "./i18n";
import { syncLanguageAfterLogin } from "./language";

export const profileQuery = (uid: string) =>
  queryOptions({
    queryKey: ["profile", uid],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Profile | null> => {
      const { data, error } = await supabase
        .from("profiles")
        // "*" so the optional "langue" column never breaks login before its migration
        .select("*")
        .eq("id", uid)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as Profile | null;
    },
  });

export const homeFor = (role: Role) =>
  role === "admin" ? "/admin" : role === "chargeur" ? "/chargeur" : "/livreur";

export async function getCurrentProfile(qc: QueryClient): Promise<Profile | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return qc.ensureQueryData(profileQuery(data.session.user.id));
}

/** For beforeLoad: redirects to the login page, or to the user's own space if the role doesn't match. */
export async function requireRole(qc: QueryClient, ...roles: Role[]): Promise<Profile> {
  const profile = await getCurrentProfile(qc);
  if (!profile || !profile.actif) throw redirect({ to: "/" });
  if (!roles.includes(profile.role)) throw redirect({ to: homeFor(profile.role) });
  return profile;
}

export async function signIn(qc: QueryClient, email: string, password: string): Promise<Profile> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error)
    throw new Error(
      error.message === "Invalid login credentials"
        ? i18n.t("errors.badCredentials")
        : error.message,
    );
  const profile = await qc.fetchQuery(profileQuery(data.user.id));
  if (!profile || !profile.actif) {
    await supabase.auth.signOut();
    qc.clear();
    throw new Error(i18n.t("errors.accountDisabled"));
  }
  await syncLanguageAfterLogin(profile);
  return profile;
}

export async function signOut(qc: QueryClient) {
  await supabase.auth.signOut();
  qc.clear();
}
