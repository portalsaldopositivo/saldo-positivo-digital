import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const allowed = new Set(["overview", "orders", "products", "services", "subscriptions", "cv_orders", "audit"]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Inicia sessão para continuar." }, 401);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Error("Configuração do servidor incompleta.");
    const db = createClient(url, key);
    const { data: authData, error: authError } = await db.auth.getUser(auth.slice(7));
    const user = authData?.user;
    if (authError || !user) return json({ error: "Sessão inválida." }, 401);

    const { data: admin, error: adminError } = await db.from("admin_users")
      .select("user_id,role,is_active").eq("user_id", user.id).maybeSingle();
    if (adminError || !admin || !admin.is_active) return json({ error: "Acesso reservado à administração." }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "overview");
    if (!allowed.has(action)) return json({ error: "Ação não permitida." }, 400);

    if (action === "overview") {
      const [orders, cvs, products, services, subs] = await Promise.all([
        db.from("orders").select("id,status,total,currency,created_at", { count: "exact" }).order("created_at", { ascending: false }).limit(8),
        db.from("cv_orders").select("id,status,price_aoa,created_at", { count: "exact" }).order("created_at", { ascending: false }).limit(8),
        db.from("products").select("id,is_active", { count: "exact" }),
        db.from("service_requests").select("id,status", { count: "exact" }),
        db.from("subscriptions").select("id,status", { count: "exact" }),
      ]);
      for (const result of [orders, cvs, products, services, subs]) if (result.error) throw result.error;
      return json({
        role: admin.role,
        metrics: {
          orders_total: orders.count || 0,
          cv_orders_total: cvs.count || 0,
          products_total: products.count || 0,
          products_active: (products.data || []).filter((p: any) => p.is_active).length,
          services_open: (services.data || []).filter((s: any) => !["delivered", "cancelled"].includes(s.status)).length,
          subscriptions_active: (subs.data || []).filter((s: any) => s.status === "active").length,
        },
        recent_orders: orders.data || [],
        recent_cv_orders: cvs.data || [],
      });
    }

    if (action === "orders") {
      const { data, error } = await db.from("orders")
        .select("id,order_number,user_id,status,currency,subtotal,total,payment_provider,provider_reference,paid_at,created_at,order_items(id,item_name,quantity,unit_price)")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ orders: data || [] });
    }
    if (action === "products") {
      const { data, error } = await db.from("products")
        .select("id,slug,name,description,product_type,is_active,price_usd,price_aoa,gumroad_url,created_at")
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return json({ products: data || [] });
    }
    if (action === "services") {
      const { data, error } = await db.from("service_requests")
        .select("id,user_id,order_id,service_type,status,customer_notes,admin_notes,created_at,updated_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ requests: data || [] });
    }
    if (action === "subscriptions") {
      const { data, error } = await db.from("subscriptions")
        .select("id,user_id,plan_code,status,billing_period,currency,current_period_start,current_period_end,provider,created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ subscriptions: data || [] });
    }
    if (action === "cv_orders") {
      const { data, error } = await db.from("cv_orders")
        .select("order_code,template_name,category,price_aoa,customer_whatsapp,status,created_at,paid_at,delivered_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ cv_orders: data || [] });
    }
    if (action === "audit") {
      const { data, error } = await db.from("admin_audit_log")
        .select("id,actor_user_id,action,entity_type,entity_id,details,created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return json({ audit: data || [] });
    }
  } catch (error) {
    console.error("admin-core error:", error);
    return json({ error: "Não foi possível carregar os dados administrativos." }, 500);
  }
});
