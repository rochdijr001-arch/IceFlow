import { supabase } from "./supabase";
import i18n, { isLang, LANG_STORAGE_KEY, type Lang } from "./i18n";
import type { Profile } from "./types";

/** Saves the language on the signed-in user's profile (no-op when signed out). */
async function saveOnProfile(lang: Lang) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  const { error } = await supabase.rpc("set_langue", { p_langue: lang });
  // Before migration 20261202090000 the function doesn't exist: the device choice still applies
  if (error) console.warn("Langue non enregistrée sur le profil :", error.message);
}

/** Switches the UI language: localStorage (via i18n), <html lang dir>, and the user's profile. */
export async function setLanguage(lang: Lang) {
  await i18n.changeLanguage(lang);
  await saveOnProfile(lang);
}

/**
 * After sign-in: a language chosen on this device wins and is saved on the profile;
 * otherwise the profile's language is applied.
 */
export async function syncLanguageAfterLogin(profile: Profile) {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    stored = null;
  }
  if (isLang(stored)) {
    if (profile.langue !== stored) await saveOnProfile(stored);
  } else if (isLang(profile.langue) && profile.langue !== i18n.language) {
    await i18n.changeLanguage(profile.langue);
  }
}
