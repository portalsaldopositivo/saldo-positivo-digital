import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const allowed = new Set(["overview", "orders", "products", "product_drafts", "save_product_draft", "submit_product_draft", "review_product_draft", "services", "subscriptions", "cv_orders", "audit"]);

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
    if (action === "product_drafts") {
      const { data, error } = await db.from("admin_product_drafts")
        .select("id,name,slug,description,product_type,price_usd,price_aoa,gumroad_url,status,review_note,created_at,updated_at,reviewed_at")
        .order("updated_at", { ascending: false }).limit(200);
      if (error) throw error;
      return json({ drafts: data || [] });
    }

    if (action === "save_product_draft") {
      if (!["owner", "manager"].includes(admin.role)) {
        return json({ error: "Apenas responsáveis autorizados podem criar ou editar rascunhos." }, 403);
      }
      const p = body.product || {};
      const name = String(p.name || "").trim();
      const slug = String(p.slug || "").trim().toLowerCase();
      const product_type = String(p.product_type || "digital");
      const description = p.description == null ? null : String(p.description).trim();
      const price_usd = p.price_usd === "" || p.price_usd == null ? null : Number(p.price_usd);
      const price_aoa = p.price_aoa === "" || p.price_aoa == null ? null : Number(p.price_aoa);
      const gumroad_url = p.gumroad_url == null || p.gumroad_url === "" ? null : String(p.gumroad_url).trim();
      if (name.length < 2 || name.length > 120 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
        return json({ error: "Indica um nome e um identificador (slug) válido, usando letras minúsculas, números e hífen." }, 400);
      }
      if (!["digital", "service", "tool", "course"].includes(product_type)) {
        return json({ error: "Tipo de produto inválido." }, 400);
      }
      if ((price_usd !== null && (!Number.isFinite(price_usd) || price_usd < 0)) ||
          (price_aoa !== null && (!Number.isFinite(price_aoa) || price_aoa < 0))) {
        return json({ error: "Os preços devem ser números iguais ou superiores a zero." }, 400);
      }
      if (gumroad_url && !/^https:\/\//i.test(gumroad_url)) {
        return json({ error: "O endereço Gumroad deve começar por https://." }, 400);
      }
      const record = {
        name, slug, description, product_type, price_usd, price_aoa,
        gumroad_url, status: "draft", review_note: null,
        updated_by: user.id, updated_at: new Date().toISOString()
      };
      let result;
      if (p.id) {
        result = await db.from("admin_product_drafts").update(record)
          .eq("id", String(p.id)).in("status", ["draft", "rejected"])
          .select("id,name,slug,status").maybeSingle();
      } else {
        result = await db.from("admin_product_drafts")
          .insert({ ...record, created_by: user.id })
          .select("id,name,slug,status").single();
      }
      if (result.error) throw result.error;
      if (!result.data) return json({ error: "Rascunho não encontrado ou já submetido para aprovação." }, 409);
      await db.from("admin_audit_log").insert({
        actor_user_id: user.id, action: p.id ? "product_draft_updated" : "product_draft_created",
        entity_type: "admin_product_draft", entity_id: result.data.id,
        details: { name, slug }
      });
      return json({ draft: result.data });
    }

    if (action === "submit_product_draft") {
      if (!["owner", "manager"].includes(admin.role)) {
        return json({ error: "Não tens autorização para submeter rascunhos." }, 403);
      }
      const id = String(body.id || "");
      const { data, error } = await db.from("admin_product_drafts")
        .update({ status: "pending_approval", review_note: null, updated_by: user.id, updated_at: new Date().toISOString() })
        .eq("id", id).in("status", ["draft", "rejected"])
        .select("id,name,status").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Rascunho não encontrado ou não pode ser submetido." }, 409);
      await db.from("admin_audit_log").insert({
        actor_user_id: user.id, action: "product_draft_submitted",
        entity_type: "admin_product_draft", entity_id: id, details: { name: data.name }
      });
      return json({ draft: data });
    }

    if (action === "review_product_draft") {
      if (admin.role !== "owner") {
        return json({ error: "A aprovação ou rejeição exige a conta principal (owner)." }, 403);
      }
      const id = String(body.id || "");
      const decision = String(body.decision || "");
      const note = body.note == null ? null : String(body.note).trim().slice(0, 1000);
      if (!["approved", "rejected"].includes(decision)) {
        return json({ error: "Decisão inválida." }, 400);
      }
      const { data, error } = await db.from("admin_product_drafts")
        .update({
          status: decision, review_note: note, reviewed_by: user.id,
          reviewed_at: new Date().toISOString(), updated_by: user.id,
          updated_at: new Date().toISOString()
        })
        .eq("id", id).eq("status", "pending_approval")
        .select("id,name,status,review_note").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Rascunho não encontrado ou já analisado." }, 409);
      await db.from("admin_audit_log").insert({
        actor_user_id: user.id, action: decision === "approved" ? "product_draft_approved" : "product_draft_rejected",
        entity_type: "admin_product_draft", entity_id: id, details: { name: data.name, note }
      });
      return json({ draft: data, message: decision === "approved"
        ? "Rascunho aprovado. Ainda não foi publicado na loja."
        : "Rascunho rejeitado. Pode ser revisto e submetido novamente." });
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
