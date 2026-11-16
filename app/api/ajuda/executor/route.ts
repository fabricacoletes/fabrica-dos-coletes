import {randomUUID} from "node:crypto";
import {db} from "@/lib/db";
import {ensureSupportSchema} from "@/lib/support-schema";
import {executorSuporteAutorizado} from "@/lib/support-executor-auth";
import {UUID,textoSuporte} from "@/lib/support-rules";
export const runtime="nodejs";
export async function POST(r:Request){
 if(!executorSuporteAutorizado(r))return Response.json({ok:false},{status:401});
 await ensureSupportSchema();
 const c=await db.connect();
 try{
 const b=await r.json();await c.query("BEGIN");
 await c.query("INSERT INTO suporte_executor_estado(id,ultimo_contato) VALUES(1,now()) ON CONFLICT(id) DO UPDATE SET ultimo_contato=now()");
 if(b.acao==="retirar"){
  await c.query("UPDATE suporte_chamados SET status='AGUARDANDO_EMPRESA',lease_token=NULL,lease_ate=NULL,atualizado_em=now() WHERE lease_ate<now() AND tentativas>=3 AND status IN ('EM_ANALISE','EM_CORRECAO')");

  const p=(await c.query(`SELECT * FROM suporte_chamados WHERE prompt_tecnico IS NOT NULL AND
   (status IN ('FILA_TECNICA','AGUARDANDO_CONEXAO') OR status IN ('EM_ANALISE','EM_CORRECAO') AND lease_ate<now())
   AND (lease_ate IS NULL OR lease_ate<now()) AND tentativas<3 ORDER BY criado_em FOR UPDATE SKIP LOCKED LIMIT 1`)).rows[0];
  if(!p){await c.query("COMMIT");return Response.json({ok:true,tarefa:null});}
  const lease=randomUUID();
  await c.query("UPDATE suporte_chamados SET status='EM_ANALISE',lease_token=$2,lease_ate=now()+interval '30 minutes',tentativas=tentativas+1,atualizado_em=now() WHERE id=$1",[p.id,lease]);
  const anexos=(await c.query("SELECT id,nome FROM suporte_anexos WHERE chamado_id=$1 ORDER BY criado_em",[p.id])).rows;
  const autorizacoes=(await c.query("SELECT texto FROM suporte_mensagens WHERE chamado_id=$1 AND autor_tipo='SISTEMA' AND texto LIKE 'Responsável da empresa autorizou%' ORDER BY criado_em DESC LIMIT 1",[p.id])).rows;
  await c.query("COMMIT");
  return Response.json({ok:true,tarefa:{id:p.id,numero:p.numero,lease_token:lease,versao:p.versao,risco:p.risco,prompt:p.prompt_tecnico,autorizacoes,anexos:anexos.map(a=>({nome:a.nome,url:"/api/ajuda/executor/anexos/"+a.id+"?chamado="+p.id}))}},{headers:{"Cache-Control":"no-store"}});
 }
 if(b.acao!=="atualizar"||!UUID.test(String(b.id))||!UUID.test(String(b.lease_token)))throw Error("Pedido inválido.");
 if(!["EM_CORRECAO","AGUARDANDO_EMPRESA","DISPONIVEL"].includes(b.status))throw Error("Estado inválido.");
 const msg=textoSuporte(b.mensagem,6000);if(msg.length<10)throw Error("Informe o resultado em linguagem simples.");
 if(b.status==="DISPONIVEL"&&(!/^[a-f0-9]{40}$/i.test(String(b.commit))||!UUID.test(String(b.deployment))||b.deployment_status!=="SUCCESS"||!Array.isArray(b.testes)||!b.testes.length))throw Error("Resultado exige commit, testes e deployment SUCCESS.");
 const p=(await c.query("SELECT id,versao FROM suporte_chamados WHERE id=$1 AND lease_token=$2 AND lease_ate>now() FOR UPDATE",[b.id,b.lease_token])).rows[0];
 if(!p)throw Error("Tarefa expirada ou alterada.");
 const fim=b.status!=="EM_CORRECAO";
 await c.query("UPDATE suporte_chamados SET status=$2,evidencias=$3,lease_token=CASE WHEN $4 THEN NULL ELSE lease_token END,lease_ate=CASE WHEN $4 THEN NULL ELSE now()+interval '30 minutes' END,atualizado_em=now() WHERE id=$1",[b.id,b.status,{commit:b.commit||null,deployment:b.deployment||null,deployment_status:b.deployment_status||null,testes:(b.testes||[]).slice(0,30)},fim]);
 await c.query("INSERT INTO suporte_mensagens(chamado_id,autor_tipo,autor_nome,texto,solicitacao_id) VALUES($1,'SUPORTE','Suporte técnico',$2,$3)",[b.id,msg,randomUUID()]);
 await c.query("COMMIT");return Response.json({ok:true});
 }catch{await c.query("ROLLBACK").catch(()=>{});return Response.json({ok:false,erro:"Tarefa inválida, expirada ou sem evidências de publicação."},{status:409});}
 finally{c.release();}
}

