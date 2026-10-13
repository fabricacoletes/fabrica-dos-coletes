import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 add("Automações desligadas no início",true);
 const snapshot=async()=>JSON.stringify((await db.query(`SELECT
 (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM processos p) AS processos,
 (SELECT md5(COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.id)::text,'[]')) FROM processo_itens i) AS itens,
 (SELECT md5(COALESCE(jsonb_agg(to_jsonb(h) ORDER BY h.id)::text,'[]')) FROM processo_historico h) AS historico,
 (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM pagamentos p) AS pagamentos`)).rows[0]);
 let erro:string|undefined;
 try{
  const before=await snapshot(),auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(q:string,cookie?:string)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/relatorios"+(q?"?"+q:""),{headers:cookie?{Cookie:"fdc_session="+cookie}:{},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  for(const [name,cookie] of [["sem sessão",undefined],["token inválido","homolog-invalido"]] as const){const r=await call("",cookie);add("GET "+name+" rejeitado401",r.status===401&&r.data.ok===false);evidencias.push({caso:name,status:r.status});}
  const cases:[string,string][]=[
   ["início vazio","inicio="],["fim vazio","fim="],["texto inválido","inicio=bad"],
   ["dia inexistente","inicio=2026-02-30T00:00:00Z"],["bissexto inválido","inicio=2026-02-29T00:00:00Z"],
   ["sem fuso","inicio=2026-10-13T00:00:00"],["hora24","inicio=2026-10-13T24:00:00Z"],
   ["minuto60","inicio=2026-10-13T00:60:00Z"],["offset inválido","inicio=2026-10-13T00:00:00%2B25:00"],
   ["período igual","inicio=2026-10-13T00:00:00Z&fim=2026-10-13T00:00:00Z"],
   ["período invertido","inicio=2026-10-14T00:00:00Z&fim=2026-10-13T00:00:00Z"],
   ["início duplicado","inicio=2026-10-13T00:00:00Z&inicio=2026-10-14T00:00:00Z"]
  ];
  for(const [name,q] of cases){const r=await call(q,auth);evidencias.push({caso:name,...r});add("Período inválido "+name+" retorna400",r.status===400&&r.data.ok===false&&typeof r.data.erro==="string");add("Período inválido "+name+" preserva dados",await snapshot()===before);}
  for(const [name,q] of [["sem filtros",""],["período comercial","inicio=2026-10-01T00:00:00-03:00&fim=2026-10-14T00:00:00-03:00"]]){const r=await call(q,auth);add("GET autenticado "+name+" disponível",r.status===200&&Array.isArray(r.data.vendas)&&Array.isArray(r.data.produtos)&&Array.isArray(r.data.estoque)&&Boolean(r.data.financeiro&&r.data.fiscal&&r.data.clientes));evidencias.push({caso:name,status:r.status});}
  add("Leituras válidas preservam processos/itens/histórico/pagamentos",await snapshot()===before);
 }catch(e){erro=String(e).slice(0,280)}
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"GETs HTTP internos autenticados; períodos inválidos não alteram hashes de processos,itens,histórico,pagamentos. Nenhuma fixture ou operação comercial criada. Não certifica precisão de todos os agregados, filtros de produtos/financeiro/fiscal, permissões por cargo ou falha real de rede."};
 console.info("HOMOLOG_RESULT135 "+JSON.stringify({etapa:135,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
