import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {POST as webhookPost} from "@/app/api/whatsapp/webhook/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Homologação isolada obrigatória"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Três chaves operacionais desligadas",passou:off});
  if(!off)throw Error("Chaves ligadas: bateria bloqueada");
  const antes=await db.query("SELECT count(*)::bigint AS n FROM whatsapp_webhook_eventos");
  const payload={object:"whatsapp_business_account",entry:[{id:"FICTICIO",changes:[{field:"messages",value:{messages:[{id:"FICTICIO-INVALIDO",from:"000000",type:"text",text:{body:"Teste sem envio"}}]}}]}]};
  const url="https://homologacao.invalid/api/whatsapp/webhook";
  const req=(body:string,headers?:Record<string,string>)=>new Request(url,{method:"POST",headers:{"content-type":"application/json",...headers},body});
  const real=await webhookPost(req(JSON.stringify(payload)));
  testes.push({nome:"POST real bloqueado no ambiente isolado",passou:real.status===403});
  const signed=await webhookPost(req(JSON.stringify(payload),{"x-hub-signature-256":"sha256=invalid"}));
  testes.push({nome:"Assinatura falsa não contorna isolamento",passou:signed.status===403});
  const invalid=await webhookPost(req("{payload inválido"));
  testes.push({nome:"Payload inválido também bloqueado antes do parser",passou:invalid.status===403});
  const depois=await db.query("SELECT count(*)::bigint AS n FROM whatsapp_webhook_eventos");
  testes.push({nome:"Nenhum evento webhook foi gravado",passou:String(antes.rows[0]?.n)===String(depois.rows[0]?.n)});
  const enviados=await db.query("SELECT count(*)::int n FROM whatsapp_thread_mensagens WHERE meta_message_id='FICTICIO-INVALIDO'");
  testes.push({nome:"Nenhuma mensagem fictícia chegou à caixa de entrada",passou:enviados.rows[0]?.n===0});
  return Response.json({ok:testes.length===6&&testes.every(t=>t.passou),total:6,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Invoca diretamente o handler HTTP real do webhook dentro do processo homologado. Verifica bloqueio 403 e ausência de gravações; não chama HTTP externo, Meta ou worker. Não testa assinatura válida em produção."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:6,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500});}
}
