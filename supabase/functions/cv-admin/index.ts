import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{...cors,"Content-Type":"application/json"}
});
function deliveryCode(){
  const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes=crypto.getRandomValues(new Uint8Array(8));
  return "ENT-"+Array.from(bytes,b=>chars[b%chars.length]).join("");
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"Método não permitido."},405);
  const auth=req.headers.get("Authorization")||"";
  if(!auth.startsWith("Bearer ")) return json({error:"Inicia sessão para continuar."},401);
  try{
    const url=Deno.env.get("SUPABASE_URL")!;
    const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin=createClient(url,service);
    const token=auth.slice(7);
    const {data:{user},error:userError}=await admin.auth.getUser(token);
    if(userError||!user) return json({error:"Sessão inválida."},401);
    const {data:allowed}=await admin.from("cv_admins").select("user_id").eq("user_id",user.id).maybeSingle();
    if(!allowed) return json({error:"Acesso reservado à administração."},403);
    const body=await req.json();
    const action=String(body.action||"list");
    if(action==="list"){
      const {data,error}=await admin.from("cv_orders")
        .select("order_code,template_name,category,price_aoa,customer_whatsapp,status,created_at,paid_at,delivered_at,delivery_code")
        .order("created_at",{ascending:false}).limit(100);
      if(error) throw error;
      return json({orders:data||[]});
    }
    if(action==="confirm"){
      const code=String(body.order_code||"").trim().toUpperCase();
      if(!/^SP-CV-[A-HJ-NP-Z2-9]{5}$/.test(code)) return json({error:"Código de encomenda inválido."},400);
      const {data:order,error}=await admin.from("cv_orders").select("*").eq("order_code",code).maybeSingle();
      if(error) throw error;
      if(!order) return json({error:"Encomenda não encontrada."},404);
      if(order.status==="cancelled") return json({error:"Esta encomenda está cancelada."},409);
      if(order.status==="delivered") return json({error:"Esta encomenda já foi entregue.",order},409);
      if(order.status==="paid" && order.delivery_code) return json({order,message:"Pagamento já confirmado anteriormente."});
      const access=deliveryCode();
      const {data:updated,error:updateError}=await admin.from("cv_orders")
        .update({status:"paid",paid_at:new Date().toISOString(),delivery_code:access})
        .eq("id",order.id).eq("status","pending")
        .select("order_code,template_name,price_aoa,customer_whatsapp,status,delivery_code").single();
      if(updateError) throw updateError;
      return json({order:updated,message:"Pagamento marcado como confirmado. Envia o código de entrega ao cliente."});
    }
    if(action==="delivered"){
      const code=String(body.order_code||"").trim().toUpperCase();
      const {data:updated,error}=await admin.from("cv_orders")
        .update({status:"delivered",delivered_at:new Date().toISOString()})
        .eq("order_code",code).eq("status","paid")
        .select("order_code,status,delivered_at").maybeSingle();
      if(error) throw error;
      if(!updated) return json({error:"Encomenda não encontrada ou ainda não está paga."},409);
      return json({order:updated});
    }
    return json({error:"Ação desconhecida."},400);
  }catch(e){
    console.error(e);
    return json({error:"Ocorreu um erro ao processar o pedido."},500);
  }
});
