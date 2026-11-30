// IceFlow — admin-users Edge Function (Deno).
// Creates and updates staff accounts. Only an active admin may call it.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const ROLES = ["admin", "chargeur", "livreur"] as const;
type Role = (typeof ROLES)[number];

type Body = {
  action: "create" | "update";
  id?: string;
  email?: string;
  password?: string;
  nom?: string;
  telephone?: string;
  role?: Role;
  actif?: boolean;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // 1. Identify the caller from their JWT and require an active admin profile
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: caller, error: callerErr } = await admin.auth.getUser(token);
  if (callerErr || !caller.user) return json({ error: "Session invalide" }, 401);
  const { data: callerProfile } = await admin
    .from("profiles")
    .select("role, actif")
    .eq("id", caller.user.id)
    .maybeSingle();
  if (!callerProfile?.actif || callerProfile.role !== "admin")
    return json({ error: "Réservé aux administrateurs" }, 403);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }
  if (body.role !== undefined && !ROLES.includes(body.role))
    return json({ error: "Rôle invalide" }, 400);
  if (body.password !== undefined && body.password.length < 8)
    return json({ error: "Mot de passe : 8 caractères minimum" }, 400);

  const audit = (action: string, recordId: string, details: Record<string, unknown>) =>
    admin.from("audit_log").insert({
      user_id: caller.user.id,
      action,
      table_name: "profiles",
      record_id: recordId,
      details,
    });

  // 2. Create: the auth trigger builds the profile from app_metadata.role (active)
  if (body.action === "create") {
    if (!body.email || !body.password)
      return json({ error: "Email et mot de passe obligatoires" }, 400);
    const role = body.role ?? "livreur";
    const { data, error } = await admin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
      app_metadata: { role },
      user_metadata: { nom: body.nom ?? "", telephone: body.telephone ?? "" },
    });
    if (error)
      return json(
        { error: error.message.includes("already") ? "Cet email est déjà utilisé" : error.message },
        400,
      );
    // Supabase Auth inserts the account BEFORE applying app_metadata, so the profile trigger
    // created it as an inactive livreur: write the real role/fields explicitly.
    const actif = body.actif !== false;
    const { error: pErr } = await admin
      .from("profiles")
      .update({
        nom: body.nom ?? "",
        telephone: body.telephone ?? "",
        role,
        actif,
        email: body.email,
      })
      .eq("id", data.user.id);
    if (pErr) return json({ error: pErr.message }, 400);
    if (!actif) await admin.auth.admin.updateUserById(data.user.id, { ban_duration: "876000h" });
    await audit("creer_utilisateur", data.user.id, {
      email: body.email,
      nom: body.nom,
      role,
      actif: body.actif !== false,
    });
    return json({ id: data.user.id });
  }

  // 3. Update profile fields, role and active flag (deactivated = banned from signing in)
  if (body.action === "update") {
    if (!body.id) return json({ error: "id manquant" }, 400);
    if (
      body.id === caller.user.id &&
      ((body.role && body.role !== "admin") || body.actif === false)
    ) {
      return json(
        { error: "Vous ne pouvez pas modifier votre propre rôle ni vous désactiver." },
        400,
      );
    }
    const patch: Record<string, unknown> = {};
    if (body.nom !== undefined) patch.nom = body.nom;
    if (body.telephone !== undefined) patch.telephone = body.telephone;
    if (body.role !== undefined) patch.role = body.role;
    if (body.actif !== undefined) patch.actif = body.actif;
    if (body.email) patch.email = body.email;

    const authPatch: Record<string, unknown> = {};
    if (body.role !== undefined) authPatch.app_metadata = { role: body.role };
    if (body.actif !== undefined) authPatch.ban_duration = body.actif ? "none" : "876000h";
    if (body.password) authPatch.password = body.password;
    if (body.email) authPatch.email = body.email;
    if (Object.keys(authPatch).length) {
      const { error } = await admin.auth.admin.updateUserById(body.id, authPatch);
      if (error) return json({ error: error.message }, 400);
    }
    if (Object.keys(patch).length) {
      const { error } = await admin.from("profiles").update(patch).eq("id", body.id);
      if (error) return json({ error: error.message }, 400);
    }
    await audit("modifier_utilisateur", body.id, {
      ...patch,
      mot_de_passe_change: !!body.password,
    });
    return json({ id: body.id });
  }

  return json({ error: "Action inconnue" }, 400);
});
