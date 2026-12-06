import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Método não permitido."},405);
 try{
  const body=await req.json();const code=String(body.delivery_code||"").trim().toUpperCase();
  if(!/^ENT-[A-HJ-NP-Z2-9]{8}$/.test(code))return json({error:"Código de entrega inválido."},400);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const {data:order,error}=await db.from("cv_orders").select("id,template_code,template_name,category,status").eq("delivery_code",code).maybeSingle();
  if(error)throw error;
  if(!order)return json({error:"Código não encontrado. Confirma se foi copiado corretamente."},404);
  if(order.status!=="paid")return json({error:order.status==="delivered"?"Este código já foi utilizado. Contacta o atendimento se precisares de ajuda.":"Este código ainda não está liberado. Aguarda a confirmação do pagamento."},409);
  const {data:updated,error:updateError}=await db.from("cv_orders").update({status:"delivered",delivered_at:new Date().toISOString()}).eq("id",order.id).eq("status","paid").select("id").maybeSingle();
  if(updateError)throw updateError;
  if(!updated)return json({error:"Este código já foi utilizado."},409);
  return json({template:{template_code:order.template_code,template_name:order.template_name,category:order.category},message:"Código aceite. O modelo foi liberado e a entrega registada."});
 }catch(e){console.error(e);return json({error:"Não foi possível validar o código neste momento."},500);}
});
