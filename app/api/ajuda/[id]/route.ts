import {randomUUID} from "node:crypto";
import {db} from "@/lib/db";
import {sessaoSuporte,chamadoPermitido,respostaErroSuporte,limitarCorpoSuporte} from "@/lib/support-http";
import {operadorSuporte,executorSuporteConfigurado} from "@/lib/support-schema";
import {criarOuResponderSuporte,analisarSuporte,erroSuporte} from "@/lib/support-service";
import {textoSuporte} from "@/lib/support-rules";
export const runtime="nodejs";
type Context={params:Promise<{id:string}>};
export async function GET(_r:Request,ctx:Context){try{
 const s=await sessaoSuporte(),{id}=await ctx.params,p=await chamadoPermitido(id,s);
 const mensagens=(await db.query("SELECT id,autor_tipo,autor_nome,texto,criado_em FROM suporte_mensagens WHERE chamado_id=$1 ORDER BY criado_em,id",[id])).rows;
 const anexos=(await db.query("SELECT id,mensagem_id,nome,mime,bytes FROM suporte_anexos WHERE chamado_id=$1 ORDER BY criado_em",[id])).rows;
 const {analise_token,lease_token,prompt_tecnico,...publico}=p;
 return Response.json({ok:true,chamado:publico,pode_responder:p.autor_id===s.userId,mensagens,anexos,prompt_tecnico:operadorSuporte(s)?prompt_tecnico:undefined},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return respostaErroSuporte(e);}}
export async function POST(r:Request,ctx:Context){try{
 const s=await sessaoSuporte(),{id}=await ctx.params;await chamadoPermitido(id,s);
 limitarCorpoSuporte(r);
 const result=await criarOuResponderSuporte(s,await r.formData(),id);
 if(result.novo)await analisarSuporte(id);
 return Response.json({ok:true,id});
 }catch(e){return respostaErroSuporte(e);}}
export async function PATCH(r:Request,ctx:Context){try{
 const s=await sessaoSuporte(),{id}=await ctx.params,p=await chamadoPermitido(id,s),b=await r.json();
 if(b.acao==="analisar"){
  if(!["RECEBIDO","ORIENTACAO","AGUARDANDO_CONEXAO","FILA_TECNICA"].includes(p.status))throw erroSuporte("Este chamado já está em andamento.");
  await analisarSuporte(id);return Response.json({ok:true});
 }
 let status="",mensagem="";
 if(b.acao==="resolver"){status="RESOLVIDO";mensagem="Funcionário confirmou que a dificuldade foi resolvida.";}
 else if(b.acao==="reabrir"){status="RECEBIDO";mensagem="Funcionário informou que ainda precisa de ajuda.";}
 else if(b.acao==="autorizar"){
  if(!operadorSuporte(s)||p.status!=="AGUARDANDO_EMPRESA")throw erroSuporte("Esta ação cabe ao responsável da empresa.",403);
  const motivo=textoSuporte(b.motivo,2000);if(motivo.length<10)throw erroSuporte("Descreva o escopo autorizado.");
  status=executorSuporteConfigurado()?"FILA_TECNICA":"AGUARDANDO_CONEXAO";mensagem="Responsável da empresa autorizou a investigação/correção neste escopo: "+motivo;
 }else throw erroSuporte("Ação inválida.");
 const c=await db.connect();try{
 await c.query("BEGIN");
 const changed=await c.query("UPDATE suporte_chamados SET status=$2,versao=versao+1,tentativas=0,analise_token=NULL,lease_token=NULL,lease_ate=NULL,atualizado_em=now() WHERE id=$1 AND versao=$3 RETURNING id",[id,status,p.versao]);
 if(!changed.rowCount)throw erroSuporte("O chamado mudou. Atualize antes de tentar novamente.",409);
 await c.query("INSERT INTO suporte_mensagens(chamado_id,autor_tipo,autor_nome,texto,solicitacao_id) VALUES($1,'SISTEMA',$2,$3,$4)",[id,s.nome,mensagem,randomUUID()]);
 await c.query("COMMIT");}catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
 return Response.json({ok:true});
 }catch(e){return respostaErroSuporte(e);}}

