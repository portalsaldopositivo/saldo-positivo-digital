// Saldo Positivo Digital — Gumroad webhook
// Deploy as Supabase Edge Function: gumroad-webhook
// Required secrets: GUMROAD_ACCESS_TOKEN, GUMROAD_WEBHOOK_SECRET
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are supplied by Supabase.

const MONTHLY_PRODUCT_ID = "v39lq-PpY94FbiCX6EiavA==";
const LIFETIME_PRODUCT_ID = "Be8TIGLpUHDp6eLiQuOk1Q==";

const encoder = new TextEncoder();

function constantTimeEqual(a: string, b: string): boolean {
  const aa = encoder.encode(a);
  const bb = encoder.encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function bool(value: unknown): boolean {
  return value === true || value === "true" || value === 1;
}

function cleanEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

async function gumroadGet(resource: string, id: string, token: string) {
  const url = new URL(`https://api.gumroad.com/v2/${resource}/${encodeURIComponent(id)}`);
  // Gumroad API v2 authenticates with access_token as a query parameter.
  url.searchParams.set("access_token", token);
  const response = await fetch(url, { method: "GET" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success !== true) {
    throw new Error(`Gumroad API verification failed for ${resource}.`);
  }
  return data;
}

async function supabaseRequest(
  path: string,
  method: string,
  serviceKey: string,
  body?: unknown,
  prefer?: string,
) {
  const base = Deno.env.get("SUPABASE_URL");
  if (!base) throw new Error("Missing Supabase URL.");
  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers["Prefer"] = prefer;
  const response = await fetch(`${base}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Supabase write failed:", response.status, detail.slice(0, 500));
    throw new Error("Could not save the verified entitlement.");
  }
  return response;
}

async function saveEntitlement(
  serviceKey: string,
  record: Record<string, unknown>,
) {
  await supabaseRequest(
    "product_entitlements?on_conflict=external_key",
    "POST",
    serviceKey,
    record,
    "resolution=merge-duplicates,return=minimal",
  );
}

async function logEvent(
  serviceKey: string,
  resourceName: string,
  eventKey: string,
  safePayload: Record<string, unknown>,
) {
  await supabaseRequest(
    "gumroad_webhook_events?on_conflict=resource_name,external_event_key",
    "POST",
    serviceKey,
    {
      resource_name: resourceName,
      external_event_key: eventKey,
      payload: safePayload,
    },
    "resolution=ignore-duplicates,return=minimal",
  );
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return json(405, { error: "Method not allowed." });
  }

  const webhookSecret = Deno.env.get("GUMROAD_WEBHOOK_SECRET") ?? "";
  const accessToken = Deno.env.get("GUMROAD_ACCESS_TOKEN") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  if (!webhookSecret || !accessToken || !serviceKey) {
    console.error("Gumroad webhook secrets are not configured.");
    return json(503, { error: "Webhook is not configured." });
  }

  const url = new URL(request.url);
  const suppliedSecret = url.searchParams.get("secret") ?? "";
  if (!constantTimeEqual(suppliedSecret, webhookSecret)) {
    return json(404, { error: "Not found." });
  }

  try {
    const rawBody = await request.text();
    if (rawBody.length > 100_000) return json(413, { error: "Payload too large." });
    const form = new URLSearchParams(rawBody);

    const resourceName = form.get("resource_name") || "sale";
    const allowed = new Set([
      "sale",
      "refund",
      "dispute",
      "dispute_won",
      "cancellation",
      "subscription_updated",
      "subscription_ended",
      "subscription_restarted",
    ]);
    if (!allowed.has(resourceName)) {
      return json(200, { received: true, ignored: true });
    }

    if (bool(form.get("test"))) {
      return json(200, { received: true, test: true, processed: false });
    }

    if (["sale", "refund", "dispute", "dispute_won"].includes(resourceName)) {
      const saleId = form.get("sale_id") || "";
      if (!saleId) return json(400, { error: "Missing sale_id." });

      // Never grant access from webhook fields: retrieve the sale directly from Gumroad.
      const verified = await gumroadGet("sales", saleId, accessToken);
      const sale = verified.sale;
      if (!sale || String(sale.id) !== saleId) {
        return json(404, { error: "Sale not found." });
      }

      const productId = String(sale.product_id ?? "");
      const email = cleanEmail(sale.email);
      const price = Number(sale.price ?? 0);
      if (!email || !Number.isFinite(price) || price <= 0 || bool(sale.test)) {
        return json(200, { received: true, ignored: true });
      }

      let purchaseType: "subscription" | "lifetime";
      let externalKey: string;
      if (productId === MONTHLY_PRODUCT_ID) {
        const subscriptionId = String(sale.subscription_id ?? "");
        if (!subscriptionId) {
          console.warn("Monthly sale has no subscription_id; entitlement withheld.");
          return json(202, { received: true, pending: true });
        }
        purchaseType = "subscription";
        externalKey = `gumroad:subscription:${subscriptionId}`;
      } else if (productId === LIFETIME_PRODUCT_ID) {
        purchaseType = "lifetime";
        externalKey = `gumroad:sale:${saleId}`;
      } else {
        return json(200, { received: true, ignored: true });
      }

      let status: "active" | "refunded" | "disputed" = "active";
      if (bool(sale.refunded) || bool(sale.partially_refunded)) {
        status = "refunded";
      } else if (resourceName === "dispute_won" || bool(sale.dispute_won)) {
        status = "active";
      } else if (bool(sale.chargedback) || bool(sale.disputed)) {
        status = "disputed";
      }

      await saveEntitlement(serviceKey, {
        purchaser_email: email,
        provider: "gumroad",
        provider_product_id: productId,
        purchase_type: purchaseType,
        external_key: externalKey,
        subscription_id: purchaseType === "subscription" ? String(sale.subscription_id) : null,
        source_sale_id: saleId,
        status,
        cancel_at_period_end: false,
        metadata: {
          verified_by: "gumroad_sales_api",
          last_resource: resourceName,
          price: sale.price ?? null,
          currency: sale.currency ?? null,
        },
        updated_at: new Date().toISOString(),
      });

      await logEvent(serviceKey, resourceName, saleId, {
        sale_id: saleId,
        product_id: productId,
        outcome: status,
      });
      return json(200, { received: true, processed: true });
    }

    // Membership lifecycle notifications use the subscriber API, not the sale payload.
    const subscriptionId = form.get("subscription_id") || "";
    if (!subscriptionId) return json(400, { error: "Missing subscription_id." });

    const verified = await gumroadGet("subscribers", subscriptionId, accessToken);
    const subscriber = verified.subscriber;
    if (!subscriber || String(subscriber.id ?? subscriptionId) !== subscriptionId) {
      return json(404, { error: "Subscriber not found." });
    }

    const productId = String(subscriber.product_id ?? "");
    const email = cleanEmail(subscriber.user_email ?? subscriber.email);
    if (productId !== MONTHLY_PRODUCT_ID || !email) {
      return json(200, { received: true, ignored: true });
    }

    let status: "active" | "expired" = "active";
    let cancelAtPeriodEnd = false;
    const subscriberStatus = String(subscriber.status ?? "").toLowerCase();
    if (resourceName === "subscription_ended" ||
        ["ended", "expired", "failed", "past_due"].includes(subscriberStatus)) {
      status = "expired";
    } else if (resourceName === "cancellation" ||
               ["cancelled", "canceled"].includes(subscriberStatus)) {
      // Gumroad membership cancellation keeps access through the paid period.
      cancelAtPeriodEnd = true;
    } else if (resourceName === "subscription_restarted" ||
               ["active", "alive"].includes(subscriberStatus)) {
      status = "active";
    }

    const endedAt = typeof subscriber.ended_at === "string"
      ? subscriber.ended_at
      : (typeof subscriber.cancelled_at === "string" ? subscriber.cancelled_at : null);
    await saveEntitlement(serviceKey, {
      purchaser_email: email,
      provider: "gumroad",
      provider_product_id: productId,
      purchase_type: "subscription",
      external_key: `gumroad:subscription:${subscriptionId}`,
      subscription_id: subscriptionId,
      status,
      valid_until: status === "expired" ? (endedAt || new Date().toISOString()) : null,
      cancel_at_period_end: cancelAtPeriodEnd,
      metadata: {
        verified_by: "gumroad_subscribers_api",
        last_resource: resourceName,
      },
      updated_at: new Date().toISOString(),
    });

    await logEvent(serviceKey, resourceName, subscriptionId, {
      subscription_id: subscriptionId,
      product_id: productId,
      outcome: status,
    });
    return json(200, { received: true, processed: true });
  } catch (error) {
    console.error("Gumroad webhook processing error:", error);
    // A 5xx allows Gumroad to retry transient failures.
    return json(500, { error: "Webhook processing failed; retry later." });
  }
});
