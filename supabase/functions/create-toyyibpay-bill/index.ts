// These modules are resolved by the hosted Supabase Edge Runtime, not the browser project.
// @ts-ignore -- VS Code’s standard TypeScript resolver does not understand Deno npm: imports.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
// @ts-ignore -- Node compatibility is provided by the Edge Runtime; no local Node typings required.
import { createHash, timingSafeEqual } from "node:crypto";

// Local type-only declaration for the two runtime APIs used below.
// Supabase supplies the actual Deno global; no polyfill or local installation is needed.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};

// Sandbox only. Production requires a separately reviewed deployment.
const base = "https://dev.toyyibpay.com";
const environment = "sandbox";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
class PaymentError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
function cents(value: unknown): number {
  const s = String(value ?? "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return -1;
  const n = Math.round(Number(s) * 100);
  return Number.isSafeInteger(n) ? n : -1;
}
function getAllowedCustomerOrigins(req: Request): Set<string> {
  const expectedBase = Deno.env.get("CUSTOMER_BASE_URL")?.trim();
  const configuredOrigins = (Deno.env.get("CUSTOMER_ALLOWED_ORIGINS") || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);

  const candidates = [
    ...(expectedBase ? [expectedBase] : []),
    ...configuredOrigins
  ];

  // Preserve the existing local-development fallback when no explicit
  // customer URL or allow-list has been configured.
  if (candidates.length === 0) {
    const requestOrigin = req.headers.get("origin");
    if (requestOrigin) candidates.push(requestOrigin);
  }

  const allowed = new Set<string>();
  for (const candidate of candidates) {
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new PaymentError(503, "Customer URL configuration is invalid");
    }

    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if ((parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) ||
        parsed.username || parsed.password) {
      throw new PaymentError(503, "Customer URL origins must use HTTPS, except for localhost development");
    }
    allowed.add(parsed.origin);
  }

  return allowed;
}

function returnUrl(req: Request, value: unknown, kind: string, key: string, token: string) {
  let url: URL;
  try { url = new URL(String(value)); } catch { throw new PaymentError(400, "Invalid return page"); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const allowedOrigins = getAllowedCustomerOrigins(req);
  const page = kind === "normal" ? "tracking.html" : "bulk-status.html";
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      !allowedOrigins.has(url.origin) || url.username || url.password || !url.pathname.endsWith("/" + page)) {
    throw new PaymentError(400, "Invalid return page");
  }
  url.search = "";
  url.hash = "";
  url.searchParams.set(kind === "normal" ? "orderId" : "ref", key);
  url.searchParams.set("token", token);
  return url.toString();
}
async function gateway(endpoint: string, fields: Record<string, string>) {
  const response = await fetch(base + "/index.php/api/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new PaymentError(503, "Payment gateway is temporarily unavailable");
  try { return await response.json(); } catch { throw new PaymentError(503, "Invalid payment gateway response"); }
}
async function sendNormalOrderPlacedWhatsApp(db: ReturnType<typeof createClient>, orderId: number) {
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_WHATSAPP_FROM");
  const customerBaseUrl = Deno.env.get("CUSTOMER_BASE_URL");
  if (!accountSid || !authToken || !from || !customerBaseUrl) {
    console.error("Order Placed WhatsApp skipped: Twilio or CUSTOMER_BASE_URL secret is missing.");
    return;
  }

  const { data: order, error: orderError } = await db.from("orders")
    .select("id,order_number,queue_number,customer_name,customer_phone,pickup_mode,pickup_time,tracking_token,payment_status")
    .eq("id", orderId).maybeSingle();
  if (orderError || !order || order.payment_status !== "paid") {
    console.error("Order Placed WhatsApp skipped: paid order lookup failed.");
    return;
  }

  let digits = String(order.customer_phone || "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "60" + digits.slice(1);
  if (!digits.startsWith("60") || !/^60\d{9,10}$/.test(digits)) {
    console.error("Order Placed WhatsApp skipped: invalid customer phone.");
    return;
  }

  const trackingToken = String(order.tracking_token || "").trim();
  if (!trackingToken) {
    console.error("Order Placed WhatsApp skipped: tracking token is missing.");
    return;
  }
  let trackingUrl: URL;
  try {
    const baseUrl = new URL(customerBaseUrl.endsWith("/") ? customerBaseUrl : customerBaseUrl + "/");
    if (baseUrl.protocol !== "https:" || baseUrl.username || baseUrl.password) {
      throw new Error("Customer base URL must be a public HTTPS origin.");
    }
    trackingUrl = new URL("tracking.html", baseUrl);
    trackingUrl.searchParams.set("orderId", String(order.id));
    trackingUrl.searchParams.set("token", trackingToken);
  } catch (error) {
    console.error("Order Placed WhatsApp skipped: CUSTOMER_BASE_URL is invalid.", error);
    return;
  }
  const pickupMode = String(order.pickup_mode || "").trim().toLowerCase();
  const pickupText = ["schedule", "scheduled"].includes(pickupMode) && order.pickup_time
    ? new Date(order.pickup_time).toLocaleString("en-MY", { timeZone: "Asia/Kuching" })
    : "As soon as possible";
  const body = [
    `Hi ${order.customer_name || "Customer"}!`,
    "",
    "✅ Your M Coffee order is confirmed and payment has been received.",
    "",
    "ORDER DETAILS",
    `Order Reference: ${order.order_number || order.id}`,
    order.queue_number ? `Queue Number: #${order.queue_number}` : null,
    `Pickup: ${pickupText}`,
    "Payment Status: PAID",
    "",
    "TRACK YOUR ORDER",
    trackingUrl.toString(),
    "Tap the link above to view your order status and preparation progress.",
    "",
    "Thank you for choosing M Coffee!"
  ].filter(Boolean).join("\n");

  const { data: existing, error: existingError } = await db.from("whatsapp_notification_logs")
    .select("id,status").eq("order_id", order.id).eq("notification_type", "order_placed").maybeSingle();
  if (existingError) {
    console.error("Order Placed WhatsApp log lookup failed:", existingError.message);
    return;
  }
  if (existing?.status === "sent" || existing?.status === "pending") return;

  if (existing?.id) {
    const { error } = await db.from("whatsapp_notification_logs")
      .update({ status: "pending", sent_at: null }).eq("id", existing.id);
    if (error) {
      console.error("Order Placed WhatsApp retry log update failed:", error.message);
      return;
    }
  } else {
    const { error } = await db.from("whatsapp_notification_logs").insert({
      order_id: order.id, notification_type: "order_placed", status: "pending"
    });
    if (error) {
      // A concurrent callback may already have created the unique log row.
      if (error.code !== "23505") console.error("Order Placed WhatsApp log insert failed:", error.message);
      return;
    }
  }

  try {
    const form = new URLSearchParams({ From: from, To: `whatsapp:+${digits}`, Body: body });
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(accountSid + ":" + authToken),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form,
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const errorText = await response.text();
      console.error("Order Placed WhatsApp Twilio request failed:", response.status, errorText.slice(0, 500));
      await db.from("whatsapp_notification_logs").update({ status: "failed" })
        .eq("order_id", order.id).eq("notification_type", "order_placed");
      return;
    }
    await db.from("whatsapp_notification_logs").update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("order_id", order.id).eq("notification_type", "order_placed");
  } catch (error) {
    // Leave pending on an ambiguous network result to avoid duplicate messages.
    console.error("Order Placed WhatsApp request outcome is uncertain:", error);
  }
}


async function sendBulkOrderPaidWhatsApp(db: ReturnType<typeof createClient>, bulkOrderId: string) {
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const from = Deno.env.get("TWILIO_WHATSAPP_FROM");
  if (!accountSid || !authToken || !from) {
    console.error("Bulk Payment WhatsApp skipped: Twilio secrets are missing.");
    return;
  }

  const { data: order, error } = await db.from("bulk_orders")
    .select("id,request_number,queue_number,tracking_token,customer_name,customer_phone,pickup_date,pickup_time,payment_status,status")
    .eq("id", bulkOrderId).maybeSingle();
  if (error || !order || order.payment_status !== "paid" || order.status !== "approved") {
    console.error("Bulk Payment WhatsApp skipped: approved paid bulk order lookup failed.");
    return;
  }

  let digits = String(order.customer_phone || "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "60" + digits.slice(1);
  if (!digits.startsWith("60") || !/^60\d{9,10}$/.test(digits)) {
    console.error("Bulk Payment WhatsApp skipped: invalid customer phone.");
    return;
  }

  const pickup = order.pickup_date
    ? new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuching", dateStyle: "medium" }).format(new Date(String(order.pickup_date) + "T12:00:00+08:00")) +
      (order.pickup_time ? " at " + String(order.pickup_time).slice(0,5) : "")
    : "As confirmed with M Coffee";
  let trackingLine: string | null = null;
  const customerBaseUrl = Deno.env.get("CUSTOMER_BASE_URL")?.trim();
  if (customerBaseUrl) {
    try {
      const baseUrl = new URL(customerBaseUrl.endsWith("/") ? customerBaseUrl : customerBaseUrl + "/");
      if (baseUrl.protocol === "https:" && !baseUrl.username && !baseUrl.password) {
        const trackingToken = String(order.tracking_token || "").trim();
        if (!trackingToken) throw new Error("Bulk order tracking token is missing.");
        const trackingUrl = new URL("bulk-status.html", baseUrl);
        trackingUrl.searchParams.set("ref", String(order.request_number));
        trackingUrl.searchParams.set("token", trackingToken);
        trackingLine = trackingUrl.toString();
      }
    } catch {
      console.error("Bulk Payment WhatsApp tracking URL skipped: CUSTOMER_BASE_URL is invalid.");
    }
  }

  const body = [
    `Hi ${order.customer_name || "Customer"}!`,
    "",
    "✅ Your M Coffee bulk order is confirmed and payment has been received.",
    "",
    "ORDER DETAILS",
    `Bulk Order Reference: ${order.request_number}`,
    `Queue Number: ${order.queue_number || "Not assigned"}`,
    `Scheduled Pickup: ${pickup}`,
    "Payment Status: PAID",
    ...(trackingLine ? ["", "TRACK YOUR BULK ORDER", trackingLine, "Tap the link above to view your order status and preparation progress."] : []),
    "",
    "Thank you for choosing M Coffee. We look forward to serving you!"
  ].join("\n");

  const { data: existingLog, error: lookupError } = await db.from("bulk_order_whatsapp_notification_logs")
    .select("id,status").eq("bulk_order_id", order.id).eq("notification_type", "payment_success").maybeSingle();
  if (lookupError || existingLog?.status === "sent" || existingLog?.status === "pending") {
    if (lookupError) console.error("Bulk Payment WhatsApp log lookup failed:", lookupError.message);
    return;
  }
  if (existingLog?.id) {
    const { error: retryError } = await db.from("bulk_order_whatsapp_notification_logs")
      .update({ status: "pending", sent_at: null, twilio_sid: null }).eq("id", existingLog.id);
    if (retryError) {
      console.error("Bulk Payment WhatsApp retry log update failed:", retryError.message);
      return;
    }
  } else {
    const { error: logError } = await db.from("bulk_order_whatsapp_notification_logs")
      .insert({ bulk_order_id: order.id, notification_type: "payment_success", status: "pending" });
    if (logError) {
      if (logError.code !== "23505") console.error("Bulk Payment WhatsApp log insert failed:", logError.message);
      return;
    }
  }

  try {
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(accountSid + ":" + authToken),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({ From: from, To: `whatsapp:+${digits}`, Body: body }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const errorText = await response.text();
      console.error("Bulk Payment WhatsApp Twilio request failed:", response.status, errorText.slice(0, 500));
      await db.from("bulk_order_whatsapp_notification_logs").update({ status: "failed" })
        .eq("bulk_order_id", order.id).eq("notification_type", "payment_success");
      return;
    }
    const result = await response.json();
    await db.from("bulk_order_whatsapp_notification_logs")
      .update({ status: "sent", twilio_sid: result.sid || null, sent_at: new Date().toISOString() })
      .eq("bulk_order_id", order.id).eq("notification_type", "payment_success");
  } catch (error) {
    console.error("Bulk Payment WhatsApp request outcome is uncertain:", error);
  }
}

function validateHash(secret: string, status: string, reference: string, refno: string, hash: string) {
  if (!/^[a-f0-9]{32}$/i.test(hash)) return false;
  const expected = createHash("md5").update(secret + status + reference + refno + "ok").digest("hex");
  return timingSafeEqual(new TextEncoder().encode(expected), new TextEncoder().encode(hash.toLowerCase()));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("TOYYIBPAY_SECRET_KEY");
  const category = Deno.env.get("TOYYIBPAY_CATEGORY_CODE");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !category || !url || !serviceKey) return json({ error: "Payment service is not configured" }, 503);
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const callback = new URL(req.url).pathname.replace(/\/$/, "").endsWith("/callback");
  try {
    if (callback) {
      const form = await req.formData();
      const read = (key: string) => String(form.get(key) ?? "").trim();
      const status = read("status"), reference = read("order_id"), refno = read("refno");
      const bill = read("billcode"), hash = read("hash");
      if (!["1", "2", "3"].includes(status) || !/^MC[NB][a-f0-9]{32}$/.test(reference) ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(bill) || !refno ||
          !validateHash(secret, status, reference, refno, hash)) {
        return json({ error: "Invalid callback" }, 401);
      }
      const isNormal = reference.startsWith("MCN");
      const table = isNormal ? "normal_payment_attempts" : "bulk_payment_attempts";
      const attemptColumns = isNormal
        ? "external_reference,bill_code,amount,gateway_environment,status,order_id"
        : "external_reference,bill_code,amount,gateway_environment,status,bulk_order_id";
      const { data: attempt, error } = await db.from(table)
        .select(attemptColumns)
        .eq("external_reference", reference).maybeSingle();
      if (error) throw new PaymentError(503, "Payment lookup unavailable");
      if (!attempt || attempt.bill_code !== bill || attempt.gateway_environment !== environment) {
        return json({ error: "Unknown payment" }, 404);
      }
      if (attempt.status === "paid") {
        if (isNormal) await sendNormalOrderPlacedWhatsApp(db, Number(attempt.order_id));
        else await sendBulkOrderPaidWhatsApp(db, String(attempt.bulk_order_id));
        return json({ ok: true });
      }
      const transactions = await gateway("getBillTransactions", { billCode: bill, userSecretKey: secret });
      if (!Array.isArray(transactions)) throw new PaymentError(503, "Payment verification unavailable");
      const matches = transactions.filter((t) =>
        String(t.billExternalReferenceNo ?? "") === reference &&
        cents(t.billpaymentAmount) === cents(attempt.amount));
      // A verified success takes precedence over an older pending/failed callback.
      const paid = matches.find((t) => String(t.billpaymentStatus) === "1" && t.billpaymentInvoiceNo);
      const current = paid || matches.find((t) => status === "2"
        ? ["2", "4"].includes(String(t.billpaymentStatus))
        : status === "3" && String(t.billpaymentStatus) === "3");
      if (!current) throw new PaymentError(503, "Transaction not yet independently verified");
      const next = paid ? "paid" : status === "3" ? "failed" : "pending";
      const { error: settleError } = await db.rpc("settle_toyyibpay_bill", {
        p_reference: reference, p_bill_code: bill, p_environment: environment,
        p_amount: attempt.amount, p_status: next,
        p_gateway_reference: String(current.billpaymentInvoiceNo || refno),
        p_gateway_payload: { callback_status: status, transaction_status: String(current.billpaymentStatus),
          invoice: String(current.billpaymentInvoiceNo || ""), channel: String(current.billpaymentChannel || ""),
          amount: String(current.billpaymentAmount), external_reference: reference },
      });
      if (settleError) throw new PaymentError(503, "Payment settlement requires reconciliation");
      if (next === "paid") {
        if (isNormal) await sendNormalOrderPlacedWhatsApp(db, Number(attempt.order_id));
        else await sendBulkOrderPaidWhatsApp(db, String(attempt.bulk_order_id));
      }
      return json({ ok: true });
    }

    const body = await req.json();
    const kind = String(body.kind || ""), key = String(body.order_key || ""), token = String(body.tracking_token || "");
    if (!["normal", "bulk"].includes(kind) || !key || key.length > 100 || token.length < 20 || token.length > 200 ||
        (kind === "normal" && !/^\d+$/.test(key))) return json({ error: "Invalid payment access" }, 400);
    const returnPage = returnUrl(req, body.return_page, kind, key, token);
    const { data: reservation, error } = await db.rpc("reserve_toyyibpay_bill", {
      p_kind: kind, p_order_key: key, p_tracking_token: token, p_environment: environment,
    });
    if (error || !reservation) throw new PaymentError(409, "Order is not eligible for payment or its existing bill requires reconciliation");
    if (reservation.bill_code) return json({ payment_url: base + "/" + reservation.bill_code });
    const amount = cents(reservation.amount);
    if (amount < 100) throw new PaymentError(400, "Minimum payment is RM 1.00");
    const clean = String(reservation.reference || "").replace(/[^A-Za-z0-9 _]/g, "_");
    let phone = String(reservation.customer_phone || "").replace(/\D/g, "");
    if (phone.startsWith("60")) phone = "0" + phone.slice(2);
    const billData = await gateway("createBill", {
      userSecretKey: secret, categoryCode: category,
      billName: ("M Coffee " + clean).slice(0, 30),
      billDescription: ("Payment for M Coffee order " + clean).slice(0, 100),
      billPriceSetting: "1", billPayorInfo: "1", billAmount: String(amount),
      billReturnUrl: returnPage,
      billCallbackUrl: url.replace(/\/$/, "") + "/functions/v1/create-toyyibpay-bill/callback",
      billExternalReferenceNo: reservation.external_reference,
      billTo: String(reservation.customer_name), billEmail: String(reservation.customer_email),
      billPhone: phone, billPaymentChannel: "0", billChargeToCustomer: "",
    });
    const billCode = String(Array.isArray(billData) ? billData[0]?.BillCode ?? "" : "");
    // An ambiguous create response is never retried blindly: the reserved row
    // stays in creating until reconciliation, to avoid issuing a second bill.
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(billCode)) throw new PaymentError(503, "Bill creation requires reconciliation");
    const { error: attachError } = await db.rpc("attach_toyyibpay_bill", {
      p_reference: reservation.external_reference, p_bill_code: billCode, p_environment: environment,
    });
    if (attachError) throw new PaymentError(503, "Bill registration requires reconciliation");
    return json({ payment_url: base + "/" + billCode });
  } catch (err) {
    // Never log credentials, form data, payer details or tracking tokens.
    const status = err instanceof PaymentError ? err.status : 503;
    return json({ error: err instanceof PaymentError ? err.message : "Payment service temporarily unavailable" }, status);
  }
});
