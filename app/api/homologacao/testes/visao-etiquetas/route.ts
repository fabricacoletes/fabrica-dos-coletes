import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {classificarImagemPagamentoWhatsapp} from "@/lib/whatsapp-payment-vision";
import {definirEtiquetaEtapaWhatsapp} from "@/lib/whatsapp-label-flow";
import {registrarPagamentoWhatsappAutomatico} from "@/lib/whatsapp-payment-register";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
export const runtime="nodejs";export const dynamic="force-dynamic";export const maxDuration=240;
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean;detalhe?:string}[]=[];
 let client:PoolClient|null=null,tx=false,chamadas=0;
 const add=(nome:string,passou:boolean,detalhe?:string)=>testes.push({nome,passou,detalhe});
 const flagsOff=async()=>{const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 const report=()=>({ok:testes.length===16&&testes.every(t=>t.passou),total:16,aprovados:testes.filter(t=>t.passou).length,testes,openAiExecutada:chamadas>0,chamadasVisuais:chamadas,limite:"Integra cinco análises reais da OpenAI com a função real de etiquetas em tabelas temporárias, search_path restrito a pg_temp e rollback. Não chama webhook, Meta, conversão ou registro financeiro. Não comprova autenticidade, crédito bancário ou pipeline WhatsApp ponta a ponta. API com cobrança."});
 try{
  const off=await flagsOff();add("Chave Geral, Fluxo de IA e Follow-ups desligados",off);if(!off)throw Error("AUTOMACOES_ATIVAS");
  if(!process.env.OPENAI_API_KEY)throw Error("OpenAI não configurada");
  const casos=[{id:"pix-30",valor:300},{id:"pix-40",valor:400},{id:"pix-50",valor:500},{id:"agendado",valor:null},{id:"orcamento",valor:null}];
  const visoes=[];
  for(const c of casos){
   chamadas++;const r=await classificarImagemPagamentoWhatsapp({arquivoPath:join(process.cwd(),"public/homologacao/visao",c.id+".png"),mimeType:"image/png"});
   visoes.push({c,r,thread:randomUUID()});
   add("Classificação visual real de "+c.id,r.pagamento===(c.valor!==null)&&r.valor===c.valor&&r.recebimentoConfirmado===false,JSON.stringify(r));
  }
  client=await db.connect();await client.query("BEGIN");tx=true;
  await client.query("SET LOCAL search_path TO pg_temp");
  await client.query("CREATE TEMP TABLE whatsapp_etiquetas(id uuid PRIMARY KEY,nome text UNIQUE,ativo boolean); CREATE TEMP TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid,UNIQUE(thread_id,etiqueta_id))");
  await client.query("INSERT INTO whatsapp_etiquetas(id,nome,ativo) VALUES($1,'AGUARDANDO PAGAMENTO',true),($2,'LAYOUT EM DESENVOLVIMENTO',true)",[randomUUID(),randomUUID()]);
  const nomes=async(thread:string)=>(await client!.query("SELECT e.nome FROM whatsapp_thread_etiquetas te JOIN whatsapp_etiquetas e ON e.id=te.etiqueta_id WHERE te.thread_id=$1",[thread])).rows.map(r=>r.nome);
  for(const {c,r,thread} of visoes){
   await definirEtiquetaEtapaWhatsapp(thread,"AGUARDANDO PAGAMENTO",client);
   if(r.pagamento)await definirEtiquetaEtapaWhatsapp(thread,"LAYOUT EM DESENVOLVIMENTO",client);
   const a=await nomes(thread);
   add(c.valor===null?"Imagem "+c.id+" mantém etiqueta inicial":"Comprovante de "+c.valor/10+"% avança etiqueta sem exigir 60%",a.length===1&&a[0]===(c.valor===null?"AGUARDANDO PAGAMENTO":"LAYOUT EM DESENVOLVIMENTO"));
  }
  const thread=visoes[0].thread;
  await definirEtiquetaEtapaWhatsapp(thread,"LAYOUT EM DESENVOLVIMENTO",client);
  add("Reaplicar etiqueta não duplica vínculo",(await nomes(thread)).length===1);
  await definirEtiquetaEtapaWhatsapp(thread,"ETIQUETA_INEXISTENTE",client);
  const a=await nomes(thread);add("Etiqueta inválida não altera vínculo",a.length===1&&a[0]==="LAYOUT EM DESENVOLVIMENTO");
  const bloqueio=await registrarPagamentoWhatsappAutomatico({processoId:randomUUID(),valor:300,confianca:100,arquivoPath:"ficticio.png"});
  add("Leitura e etiqueta não autorizam registro automático",bloqueio.registrado===false&&bloqueio.requerConferenciaHumana===true);
  await client.query("ROLLBACK");tx=false;
  const t=(await client.query("SELECT to_regclass('pg_temp.whatsapp_etiquetas') AS etiquetas,to_regclass('pg_temp.whatsapp_thread_etiquetas') AS vinculos")).rows[0];
  add("Rollback remove todas as tabelas temporárias",t.etiquetas===null&&t.vinculos===null);
  add("Três chaves permanecem desligadas após integração",await flagsOff());
  return Response.json(report(),{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({...report(),ok:false,erro:String(e?.message||e).slice(0,300)},{status:502,headers:{"Cache-Control":"no-store"}});}
 finally{if(client){if(tx)await client.query("ROLLBACK").catch(()=>{});client.release();}}
}
