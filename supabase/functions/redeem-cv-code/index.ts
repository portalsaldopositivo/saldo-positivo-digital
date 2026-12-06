import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"Método não permitido."},405);
  try{
    const body=await req.json();
    const code=String(body.delivery_code||"").trim().toUpperCase();
    if(!/^ENT-[A-HJ-NP-Z2-9]{8}$/.test(code)) return json({error:"Código de entrega inválido."},400);
    const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const {data:order,error}=await supabase.from("cv_orders")
      .select("id,order_code,template_code,template_name,category,status")
      .eq("delivery_code",code).maybeSingle();
    if(error) throw error;
    if(!order) return json({error:"Código não encontrado. Confirma se o código foi copiado corretamente."},404);
    if(!["paid","delivered"].includes(order.status)) return json({error:"Este código ainda não está liberado. Aguarda a confirmação do pagamento."},403);
    if(order.status==="paid"){
      const {error:updateError}=await supabase.from("cv_orders")
        .update({status:"delivered",delivered_at:new Date().toISOString()})
        .eq("id",order.id).eq("status","paid");
      if(updateError) throw updateError;
    }
    return json({template:{template_code:order.template_code,template_name:order.template_name,category:order.category},message:"Código validado. Modelo premium liberado."});
  }catch(e){
    console.error(e);
    return json({error:"Não foi possível validar o código neste momento."},500);
  }
});
