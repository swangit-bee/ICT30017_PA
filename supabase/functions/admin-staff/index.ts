import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await caller.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return json({ error: "Invalid or expired session" }, 401);

  const { data: actor, error: actorError } = await admin
    .from("employees")
    .select("id, role, status")
    .eq("auth_id", user.id)
    .maybeSingle();
  if (actorError || actor?.role !== "admin" || actor?.status !== "active") {
    return json({ error: "Only active administrators can manage staff" }, 403);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const action = String(body.action || "");

  if (action === "create") {
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "A valid staff name and email are required" }, 400);
    }

    const { data: existing } = await admin.from("employees").select("id").eq("email", email).maybeSingle();
    if (existing) return json({ error: "An employee record already uses this email" }, 409);

    const siteUrl = Deno.env.get("SITE_URL") || req.headers.get("origin");
    const inviteOptions: Record<string, unknown> = { data: { full_name: name, role: "staff" } };
    if (siteUrl) inviteOptions.redirectTo = `${siteUrl.replace(/\/$/, "")}/staff-set-password.html`;
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, inviteOptions);
    if (inviteError || !invited?.user) return json({ error: inviteError?.message || "Unable to send staff invitation" }, 400);

    const { data: employee, error: insertError } = await admin.from("employees").insert({
      name, email, phone_number: phone || null, role: "staff", status: "invited",
      auth_id: invited.user.id, password_setup_required: true,
      created_by: user.id, updated_by: user.id,
    }).select("id, auth_id, name, email, phone_number, role, status, date_added, created_at").single();

    if (insertError) {
      await admin.auth.admin.deleteUser(invited.user.id);
      return json({ error: insertError.message }, 400);
    }
    return json({ employee, message: "Invitation email sent. Staff must set a password before access is enabled." }, 201);
  }

  const employeeId = String(body.employee_id || "").trim();
  if (!employeeId) return json({ error: "Employee ID is required" }, 400);
  const { data: target, error: targetError } = await admin
    .from("employees")
    .select("id, auth_id, role, status, name")
    .eq("id", employeeId)
    .maybeSingle();
  if (targetError || !target) return json({ error: "Employee not found" }, 404);
  if (target.role !== "staff") return json({ error: "Administrator accounts cannot be changed here" }, 403);
  if (target.auth_id === user.id) return json({ error: "You cannot change your own administrator account here" }, 403);

  if (action === "invite") {
    const siteUrl = Deno.env.get("SITE_URL");
    const baseUrl = siteUrl ? (siteUrl.endsWith("/") ? siteUrl.slice(0, -1) : siteUrl) : "";
    const redirectTo = baseUrl ? baseUrl + "/staff-set-password.html" : undefined;
    let authId = target.auth_id;
    let sendRecovery = Boolean(authId);
    if (!authId) {
      const { data: users, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) return json({ error: listError.message }, 400);
      const existingUser = users.users.find((candidate) => candidate.email?.toLowerCase() === target.email.toLowerCase());
      if (existingUser) { authId = existingUser.id; sendRecovery = true; }
      else {
        const options: Record<string, unknown> = { data: { full_name: target.name, role: "staff" } };
        if (redirectTo) options.redirectTo = redirectTo;
        const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(target.email, options);
        if (inviteError || !invited?.user) return json({ error: inviteError?.message || "Unable to send invitation" }, 400);
        authId = invited.user.id;
      }
    }
    if (sendRecovery) {
      const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const resetOptions: Record<string, unknown> = {};
      if (redirectTo) resetOptions.redirectTo = redirectTo;
      const { error: resetError } = await publicClient.auth.resetPasswordForEmail(target.email, resetOptions);
      if (resetError) return json({ error: resetError.message }, 400);
    }
    const { error: updateError } = await admin.from("employees").update({
      auth_id: authId, status: "invited", password_setup_required: true,
      updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId);
    if (updateError) return json({ error: updateError.message }, 400);
    return json({ message: "Staff setup email sent to " + target.email });
  }

  if (action === "status") {
    const status = String(body.status || "");
    if (!["active", "suspended"].includes(status)) return json({ error: "Status must be active or suspended" }, 400);
    if (!target.auth_id) return json({ error: "This employee has no linked login account. Send a new invitation first." }, 409);
    const banDuration = status === "suspended" ? "876000h" : "none";
    const { error: authError } = await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: banDuration });
    if (authError) return json({ error: authError.message }, 400);
    const { data: updated, error: updateError } = await admin.from("employees").update({
      status, date_suspended: status === "suspended" ? new Date().toISOString() : null,
      date_reactivated: status === "active" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId).select("id, auth_id, name, email, phone_number, role, status, date_suspended, date_reactivated").single();
    if (updateError) {
      await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: status === "suspended" ? "none" : "876000h" });
      return json({ error: updateError.message }, 400);
    }
    return json({ employee: updated });
  }

  if (action === "delete") {
    if (!target.auth_id) {
      const { error } = await admin.from("employees").update({ status: "deleted", updated_at: new Date().toISOString(), updated_by: user.id }).eq("id", employeeId);
      return error ? json({ error: error.message }, 400) : json({ message: "Employee record archived" });
    }
    const { error: banError } = await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: "876000h" });
    if (banError) return json({ error: banError.message }, 400);
    const { error } = await admin.from("employees").update({ status: "deleted", updated_at: new Date().toISOString(), updated_by: user.id }).eq("id", employeeId);
    if (error) return json({ error: error.message }, 400);
    return json({ message: `${target.name} archived and login disabled` });
  }

  return json({ error: "Unsupported staff action" }, 400);
});