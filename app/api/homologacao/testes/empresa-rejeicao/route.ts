import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {companyFields} from "@/lib/company-input";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});let erro:string|undefined;
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const hash=async()=>(await db.query("SELECT md5(to_jsonb(e)::text) AS hash FROM empresa_configuracao e WHERE id=1")).rows[0]?.hash;
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const path="http://127.0.0.1:"+Number(process.env.PORT||8080)+"/api/configuracoes/empresa";
  const call=async(method:string,body?:string)=>{const r=await fetch(path,{method,headers:{Cookie:"fdc_session="+auth,"Content-Type":"application/json"},body,signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  add("GET real disponível",(await call("GET")).status===200);const original=await hash();if(!original)throw Error("Configuração ausente; sem testes de escrita");
  const raw=["{","null","[]","true","12",'"texto"',"{}",'{"desconhecido":"x"}',...companyFields.map(field=>JSON.stringify({[field]:true}))];
  for(let i=0;i<raw.length;i++){
   const r=await call("PUT",raw[i]);evidencias.push({caso:i,status:r.status,erro:r.data.erro});
   add("PUT inválido "+i+" rejeitado",r.status===400);
   const unchanged=await hash()===original;add("PUT inválido "+i+" preserva configuração",unchanged);
   if(!unchanged)throw Error("Configuração divergiu; parar e preservar evidências");
  }
  add("GET real recupera após rejeições",(await call("GET")).status===200);add("Automações continuam desligadas",await off());
 }catch(e){erro=String(e).slice(0,280)}
 const resultado={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"PUTHTTP reais somente inválidos; hash do registro inteiro confirma ausência de gravação. Nenhuma edição válida no cadastro compartilhado, fixture, mensagem ou pagamento. Caminho válido testado apenas com banco simulado."};
 console.info("HOMOLOG_RESULT110 "+JSON.stringify({executado_em:new Date().toISOString(),resultado}));return Response.json(resultado,{status:erro?500:200});
}
