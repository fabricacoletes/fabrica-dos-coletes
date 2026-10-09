import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {POST as webhookPost} from "@/app/api/whatsapp/webhook/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente de homologação isolada obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 let client:any=null,open=false;
 try{
 await iniciarHomologacao();
 const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
 testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:off});
 if(!off)throw Error("Chave operacional ligada: teste abortado");

 const url="https://isolamento.invalid/api/whatsapp/webhook";
 const body=JSON.stringify({object:"whatsapp_business_account",entry:[]});
 const antes=await db.query("SELECT count(*)::bigint n FROM whatsapp_webhook_eventos");
 const r1=await webhookPost(new Request(url,{method:"POST",body,headers:{"content-type":"application/json"}}));
 testes.push({nome:"Webhook Meta bloqueado sem assinatura",passou:r1.status===403});
 const r2=await webhookPost(new Request(url,{method:"POST",body,headers:{"x-hub-signature-256":"sha256=teste-invalido"}}));
 testes.push({nome:"Webhook Meta bloqueado com assinatura fictícia",passou:r2.status===403});
 const r3=await webhookPost(new Request(url,{method:"POST",body:"{inválido"}));
 testes.push({nome:"Webhook Meta bloqueado com JSON inválido",passou:r3.status===403});
 const depois=await db.query("SELECT count(*)::bigint n FROM whatsapp_webhook_eventos");
 testes.push({nome:"Sem novos eventos Meta no banco isolado",passou:String(antes.rows[0].n)===String(depois.rows[0].n)});
 testes.push({nome:"Respostas HTTP negadas consistentemente",passou:[r1,r2,r3].every(r=>r.status===403)}); 
 return Response.json({ok:testes.length===6&&testes.every(t=>t.passou),total:6,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Valida apenas a proteção do webhook real e a inexistência de entrada fictícia; NÃO mede conexão Meta, recebimento externo, imagens, QR, token ou estabilidade de sessão."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:6,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,350)},{status:500});}
 finally{if(open&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}