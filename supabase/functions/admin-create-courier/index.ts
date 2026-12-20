import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};

const jsonResponse = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method)) {
    return jsonResponse({ error: "Méthode non autorisée." }, 405);
  }

  const authorization = req.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return jsonResponse({ error: "Authentification requise." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Supabase function environment is incomplete.");
    return jsonResponse({ error: "Configuration serveur incomplète." }, 500);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) {
    return jsonResponse({ error: "Session invalide ou expirée." }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: actorProfile, error: actorError } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (actorError) {
    console.error("Unable to verify administrator role:", actorError.message);
    return jsonResponse({ error: "Impossible de vérifier les autorisations." }, 500);
  }
  if (actorProfile?.role !== "admin") {
    return jsonResponse({ error: "Réservé aux administrateurs." }, 403);
  }

  if (req.method === "GET") {
    const { data: couriers, error: couriersError } = await adminClient
      .from("profiles")
      .select("id, first_name, last_name, created_at")
      .eq("role", "livreur")
      .order("created_at", { ascending: false });
    if (couriersError) {
      console.error("Unable to list couriers:", couriersError.message);
      return jsonResponse({ error: "Impossible de charger la liste des livreurs." }, 500);
    }
    const courierResults = await Promise.all(
      (couriers ?? []).map(async (courier) => {
        const { data: authUser, error: authUserError } = await adminClient.auth.admin.getUserById(courier.id);
        return { courier, authUser, authUserError };
      }),
    );
    const failedResult = courierResults.find(({ authUserError }) => authUserError);
    if (failedResult?.authUserError) {
      console.error("Unable to load courier email:", failedResult.authUserError.message);
      return jsonResponse({ error: "Impossible de charger les coordonnées d’un livreur." }, 500);
    }

    const couriersWithEmails = courierResults.map(({ courier, authUser }) => ({
      ...courier,
      email: authUser?.user.email ?? "",
    }));
    return jsonResponse(couriersWithEmails, 200);
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "Requête invalide." }, 400);
  }

  if (!payload || typeof payload !== "object") {
    return jsonResponse({ error: "Requête invalide." }, 400);
  }
  const input = payload as Record<string, unknown>;
  const courierId = typeof input.id === "string" ? input.id : "";

  if (req.method === "DELETE" || req.method === "PATCH") {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(courierId)) {
      return jsonResponse({ error: "Identifiant de livreur invalide." }, 400);
    }

    const { data: courierProfile, error: courierProfileError } = await adminClient
      .from("profiles")
      .select("id, role")
      .eq("id", courierId)
      .maybeSingle();

    if (courierProfileError) {
      console.error("Unable to load courier profile:", courierProfileError.message);
      return jsonResponse({ error: "Impossible de vérifier ce compte livreur." }, 500);
    }
    if (courierProfile?.role !== "livreur") {
      return jsonResponse({ error: "Ce compte livreur est introuvable." }, 404);
    }

    if (req.method === "DELETE") {
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(courierId);
      if (deleteError) {
        console.error("Unable to delete courier:", deleteError.message);
        return jsonResponse({ error: deleteError.message }, 400);
      }
      return jsonResponse({ id: courierId }, 200);
    }

    const firstName = typeof input.first_name === "string" ? input.first_name.trim() : "";
    const lastName = typeof input.last_name === "string" ? input.last_name.trim() : "";
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const password = typeof input.password === "string" ? input.password : "";

    if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (password && password.length < 8)) {
      return jsonResponse({
        error: "Saisissez un prénom, un nom et un e-mail valide. Le nouveau mot de passe doit contenir au moins 8 caractères.",
      }, 400);
    }

    const { data: existingAuthUser, error: existingAuthUserError } = await adminClient.auth.admin.getUserById(courierId);
    if (existingAuthUserError) {
      console.error("Unable to load courier auth user:", existingAuthUserError.message);
      return jsonResponse({ error: "Impossible de charger le compte livreur." }, 500);
    }

    const authUpdates: {
      email?: string;
      email_confirm?: boolean;
      password?: string;
      user_metadata: { first_name: string; last_name: string };
    } = {
      user_metadata: { first_name: firstName, last_name: lastName },
    };
    if (email !== (existingAuthUser.user.email ?? "").toLowerCase()) {
      authUpdates.email = email;
      authUpdates.email_confirm = true;
    }
    if (password) authUpdates.password = password;

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(courierId, authUpdates);
    if (authUpdateError) {
      return jsonResponse({ error: authUpdateError.message }, 400);
    }

    const { error: profileUpdateError } = await adminClient
      .from("profiles")
      .update({ first_name: firstName, last_name: lastName })
      .eq("id", courierId);
    if (profileUpdateError) {
      console.error("Auth user updated but courier profile update failed:", profileUpdateError.message);
      return jsonResponse({
        error: "Le compte a été modifié, mais la mise à jour du profil a échoué. Rechargez la page et vérifiez les informations.",
      }, 500);
    }

    return jsonResponse({ id: courierId, first_name: firstName, last_name: lastName, email }, 200);
  }

  const firstName = typeof input.first_name === "string" ? input.first_name.trim() : "";
  const lastName = typeof input.last_name === "string" ? input.last_name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";

  if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    return jsonResponse({
      error: "Saisissez un prénom, un nom, un e-mail valide et un mot de passe d’au moins 8 caractères.",
    }, 400);
  }

  const { data: createdUser, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName },
  });

  if (createError || !createdUser.user) {
    return jsonResponse({ error: createError?.message || "La création du compte a échoué." }, 400);
  }

  const { error: profileError } = await adminClient
    .from("profiles")
    .upsert({
      id: createdUser.user.id,
      first_name: firstName,
      last_name: lastName,
      role: "livreur",
    }, { onConflict: "id" });

  if (profileError) {
    const { error: cleanupError } = await adminClient.auth.admin.deleteUser(createdUser.user.id);
    if (cleanupError) {
      console.error("Courier profile creation failed and auth user cleanup failed:", cleanupError.message);
    }
    console.error("Unable to assign courier role:", profileError.message);
    return jsonResponse({ error: "Le compte a été créé mais son rôle n’a pas pu être attribué." }, 500);
  }

  return jsonResponse({
    id: createdUser.user.id,
    email: createdUser.user.email,
    first_name: firstName,
    last_name: lastName,
  }, 201);
});
