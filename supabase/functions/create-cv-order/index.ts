import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const catalog: Record<string, {name:string;category:"professional"|"first";price:number}> = {
  "professional-04": {name:"04 · Executivo",category:"professional",price:700},
  "professional-05": {name:"05 · Faixa Lateral",category:"professional",price:700},
  "professional-06": {name:"06 · Contemporâneo",category:"professional",price:700},
  "professional-07": {name:"07 · Premium Elegante",category:"professional",price:700},
  "first-04": {name:"04 · Primeiro Emprego Executivo",category:"first",price:500},
  "first-05": {name:"05 · Competências em Destaque",category:"first",price:500},
  "first-06": {name:"06 · Perfil Jovem",category:"first",price:500},
  "first-07": {name:"07 · Entrada Profissional",category:"first",price:500},
};
const json = (body:unknown,status=200) => new Response(JSON.stringify(body),{
  status,headers:{...cors,"Content-Type":"application/json"}
});
function randomCode(prefix:string) {
  const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes=crypto.getRandomValues(new Uint8Array(5));
  return prefix+"-"+Array.from(bytes,b=>chars[b%chars.length]).join("");
}
Deno.serve(async req => {
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"Método não permitido."},405);
  try {
    const body=await req.json();
    const item=catalog[String(body.template_code||"")];
    if(!item) return json({error:"Modelo premium inválido."},400);
    const phone=String(body.customer_whatsapp||"").replace(/[^0-9]/g,"").slice(0,15);
    if(phone.length<9) return json({error:"Indica um número WhatsApp válido com indicativo do país."},400);
    const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let created;
    for(let attempt=0;attempt<4;attempt++){
      const order_code=randomCode("SP-CV");
      const {data,error}=await supabase.from("cv_orders").insert({
        order_code,template_code:String(body.template_code),template_name:item.name,
        category:item.category,price_aoa:item.price,customer_whatsapp:phone
      }).select("order_code,template_name,price_aoa,status").single();
      if(!error){created=data;break;}
      if(error.code!=="23505") throw error;
    }
    if(!created) throw new Error("Não foi possível gerar uma referência única. Tenta novamente.");
    return json({order:created, payment_instructions:"A encomenda foi registada. Aguarda as instruções de pagamento enviadas pelo atendimento. Não efetues transferência sem confirmar os dados e a referência."});
  } catch(e) {
    console.error(e);
    return json({error:"Não foi possível registar a encomenda. Tenta novamente mais tarde."},500);
  }
});
