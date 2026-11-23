import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function cleanPhone(value: unknown) {
  return String(value ?? "").trim().replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
}
function roleOf(value: unknown) { return String(value ?? "staff").trim().toLowerCase(); }
function statusOf(value: unknown) {
  const status = String(value ?? "").trim().toLowerCase();
  return status === "approved" ? "active" : status === "pending" ? "invited" : status === "deleted" ? "archived" : status;
}
function isActive(value: unknown) { return ["active", "approved"].includes(String(value ?? "").toLowerCase()); }
function redirectUrl(req: Request) {
  const siteUrl = Deno.env.get("SITE_URL") || req.headers.get("origin");
  return siteUrl ? \`\${siteUrl.replace(/\\/$/, "")}/staff-set-password.html\` : undefined;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return json({ error: "Invalid or expired session" }, 401);

  const { data: actor, error: actorError } = await admin.from("employees")
    .select("id,role,status,name").eq("auth_id", user.id).maybeSingle();
  const actorRole = roleOf(actor?.role);
  if (actorError || !actor || !["owner", "admin"].includes(actorRole) || !isActive(actor.status)) {
    return json({ error: "Only active Owner/Admin accounts can manage staff" }, 403);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const action = String(body.action || "").trim();

  if (action === "create") {
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = cleanPhone(body.phone);
    const role = roleOf(body.role);
    const dashboardAccess = body.dashboard_access === true && role === "staff";
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "A valid name and email are required" }, 400);
    if (!["staff", "admin"].includes(role) || (actorRole === "admin" && role !== "staff")) {
      return json({ error: actorRole === "admin" ? "Admins can create Staff accounts only" : "Choose Staff or Admin" }, 403);
    }
    const { data: matches, error: lookupError } = await admin.from("employees")
      .select("id,auth_id,name,email,role,status,dashboard_access").ilike("email", email).limit(2);
    if (lookupError) return json({ error: lookupError.message }, 400);
    const existing = (matches || []).find((row) => String(row.email || "").trim().toLowerCase() === email);
    if (existing) {
      const status = statusOf(existing.status);
      const allowedAction = status === "invited" ? "invite" : status === "suspended" ? "reactivate" : status === "archived" ? "restore" : null;
      return json({
        code: "EMPLOYEE_EXISTS",
        error: status === "active" ? "An active employee already uses this email." : \`This email already belongs to an \${status} employee record.\`,
        employee: existing,
        allowed_action: allowedAction,
      }, 409);
    }

    const redirectTo = redirectUrl(req);
    const options: Record<string, unknown> = { data: { full_name: name, role } };
    if (redirectTo) options.redirectTo = redirectTo;
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, options as any);
    if (inviteError || !invited?.user) return json({ error: inviteError?.message || "Unable to send setup email" }, 400);

    const sentAt = new Date().toISOString();
    const { data: employee, error: insertError } = await admin.from("employees").insert({
      name, email, phone_number: phone || null, role, status: "invited",
      auth_id: invited.user.id, password_setup_required: true,
      dashboard_access: dashboardAccess, last_setup_email_sent_at: sentAt,
      created_by: user.id, updated_by: user.id,
    }).select("id,auth_id,name,email,phone_number,role,status,dashboard_access,last_setup_email_sent_at").single();
    if (insertError) {
      await admin.auth.admin.deleteUser(invited.user.id);
      return json({ error: insertError.message }, 400);
    }
    return json({ employee, message: \`Setup email sent to \${email}. Portal access stays blocked until password setup is complete.\` }, 201);
  }

  const employeeId = String(body.employee_id || "").trim();
  if (!employeeId) return json({ error: "Employee ID is required" }, 400);
  const { data: target, error: targetError } = await admin.from("employees")
    .select("id,auth_id,name,email,phone_number,role,status,dashboard_access,password_setup_required")
    .eq("id", employeeId).maybeSingle();
  if (targetError || !target) return json({ error: "Employee not found" }, 404);

  const targetRole = roleOf(target.role);
  const targetStatus = statusOf(target.status);
  if (targetRole === "owner") return json({ error: "Owner records are protected and cannot be modified" }, 403);
  if (actorRole === "admin" && targetRole !== "staff") return json({ error: "Admins can manage Staff accounts only" }, 403);
  if (target.auth_id === user.id && ["suspend", "archive", "delete", "update"].includes(action)) {
    return json({ error: "You cannot suspend, archive or edit your own employee record" }, 403);
  }

  if (action === "invite") {
    if (targetStatus !== "invited") return json({ error: "Only invited accounts can be sent another setup email. Reactivate suspended accounts instead." }, 409);
    const redirectTo = redirectUrl(req);
    let authId = target.auth_id;
    if (!authId) {
      const { data: users, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) return json({ error: listError.message }, 400);
      const match = users.users.find((candidate) => candidate.email?.trim().toLowerCase() === String(target.email).trim().toLowerCase());
      if (match) authId = match.id;
    }
    if (authId) {
      const publicClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const resetOptions = redirectTo ? { redirectTo } : {};
      const { error: emailError } = await publicClient.auth.resetPasswordForEmail(String(target.email).trim().toLowerCase(), resetOptions);
      if (emailError) return json({ error: \`Setup email could not be sent: \${emailError.message}\` }, 400);
    } else {
      const options: Record<string, unknown> = { data: { full_name: target.name, role: targetRole } };
      if (redirectTo) options.redirectTo = redirectTo;
      const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(String(target.email).trim().toLowerCase(), options as any);
      if (inviteError || !invited?.user) return json({ error: inviteError?.message || "Unable to send setup email" }, 400);
      authId = invited.user.id;
    }
    const sentAt = new Date().toISOString();
    const { error: updateError } = await admin.from("employees").update({
      auth_id: authId, status: "invited", password_setup_required: true,
      last_setup_email_sent_at: sentAt, updated_at: sentAt, updated_by: user.id,
    }).eq("id", employeeId);
    if (updateError) return json({ error: updateError.message }, 400);
    return json({ message: \`Setup email resent to \${String(target.email).trim().toLowerCase()}\`, last_setup_email_sent_at: sentAt });
  }

  if (action === "dashboard_access") {
    if (targetRole !== "staff") return json({ error: "Dashboard Access can only be assigned to Staff accounts" }, 403);
    if (!["active", "invited"].includes(targetStatus)) return json({ error: "Dashboard Access can only be changed for active or invited Staff accounts" }, 409);
    const enabled = body.dashboard_access === true;
    const { data: updated, error } = await admin.from("employees").update({
      dashboard_access: enabled, updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId).select("id,role,status,dashboard_access").single();
    if (error) return json({ error: error.message }, 400);
    return json({ employee: updated, message: \`Dashboard access \${enabled ? "enabled" : "disabled"} for \${target.name}\` });
  }

  if (action === "update") {
    const name = String(body.name ?? target.name).trim();
    const phone = cleanPhone(body.phone ?? target.phone_number);
    const nextRole = actorRole === "owner" ? roleOf(body.role ?? targetRole) : targetRole;
    if (!name) return json({ error: "Staff name is required" }, 400);
    if (!["staff", "admin"].includes(nextRole)) return json({ error: "Only Staff or Admin roles can be assigned" }, 400);
    if (actorRole === "admin" && nextRole !== "staff") return json({ error: "Admins cannot assign the Admin role" }, 403);
    const dashboardAccess = nextRole === "staff" && ["active", "invited"].includes(targetStatus) && body.dashboard_access === true;
    const { data: updated, error } = await admin.from("employees").update({
      name, phone_number: phone || null, role: nextRole, dashboard_access: dashboardAccess,
      updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId).select("id,name,email,phone_number,role,status,dashboard_access,last_setup_email_sent_at").single();
    if (error) return json({ error: error.message }, 400);
    return json({ employee: updated, message: \`\${name}'s staff details updated\` });
  }

  if (action === "reactivate") {
    if (targetStatus !== "suspended") return json({ error: "Only suspended accounts can be reactivated" }, 409);
    if (!target.auth_id) return json({ error: "This employee has no linked login account. Resend the setup email instead." }, 409);
    const { error: authError } = await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: "none" });
    if (authError) return json({ error: authError.message }, 400);
    const { data: updated, error } = await admin.from("employees").update({
      status: "active", dashboard_access: false, date_reactivated: new Date().toISOString(),
      updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId).select("id,name,role,status,dashboard_access,date_reactivated").single();
    if (error) {
      await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: "876000h" });
      return json({ error: error.message }, 400);
    }
    return json({ employee: updated, message: \`\${target.name} reactivated. Enable Dashboard Access separately if required.\` });
  }

  if (action === "suspend") {
    if (targetStatus !== "active") return json({ error: "Only active accounts can be suspended" }, 409);
    if (target.auth_id === user.id) return json({ error: "You cannot suspend your own account" }, 403);
    const now = new Date().toISOString();
    const { error: updateError } = await admin.from("employees").update({
      status: "suspended", dashboard_access: false, date_suspended: now,
      updated_at: now, updated_by: user.id,
    }).eq("id", employeeId);
    if (updateError) return json({ error: updateError.message }, 400);
    if (target.auth_id) {
      const { error: banError } = await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: "876000h" });
      if (banError) {
        await admin.from("employees").update({ status: "active", dashboard_access: target.dashboard_access, updated_at: new Date().toISOString() }).eq("id", employeeId);
        return json({ error: \`Could not block the Auth account: \${banError.message}\` }, 400);
      }
    }
    return json({ message: \`\${target.name} suspended. Dashboard access was revoked and future operational requests are blocked.\` });
  }

  if (action === "archive" || action === "delete") {
    if (!["suspended", "invited"].includes(targetStatus)) {
      return json({ error: "Suspend an active account before archiving it. Invited accounts can be cancelled directly." }, 409);
    }
    if (target.auth_id === user.id) return json({ error: "You cannot archive your own account" }, 403);
    if (target.auth_id) {
      const { error: banError } = await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: "876000h" });
      if (banError) return json({ error: banError.message }, 400);
    }
    const { error } = await admin.from("employees").update({
      status: "deleted", dashboard_access: false, updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId);
    if (error) return json({ error: error.message }, 400);
    return json({ message: \`\${target.name} archived. Historical order and audit records remain intact.\` });
  }

  if (action === "restore") {
    if (targetStatus !== "archived") return json({ error: "Only archived accounts can be restored" }, 409);
    if (target.auth_id) {
      const { error: banError } = await admin.auth.admin.updateUserById(target.auth_id, { ban_duration: "876000h" });
      if (banError) return json({ error: banError.message }, 400);
    }
    const { data: updated, error } = await admin.from("employees").update({
      status: "suspended", dashboard_access: false, updated_at: new Date().toISOString(), updated_by: user.id,
    }).eq("id", employeeId).select("id,name,role,status,dashboard_access").single();
    if (error) return json({ error: error.message }, 400);
    return json({ employee: updated, message: \`\${target.name} restored as Suspended. Reactivate the account when ready.\` });
  }

  return json({ error: "Unsupported staff action" }, 400);
});
