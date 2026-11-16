import {db} from "@/lib/db";
import {ensureSupportSchema,operadorSuporte,executorSuporteConfigurado} from "@/lib/support-schema";
import {sessaoSuporte,respostaErroSuporte,limitarCorpoSuporte} from "@/lib/support-http";
import {criarOuResponderSuporte,analisarSuporte} from "@/lib/support-service";
export const runtime="nodejs";
export async function GET(request:Request){try{
 const s=await sessaoSuporte();await ensureSupportSchema();
 const equipe=operadorSuporte(s)&&new URL(request.url).searchParams.get("equipe")==="1";
 await db.query("UPDATE suporte_chamados SET status=\'RECEBIDO\',analise_token=NULL,analise_erro=\'A análise foi interrompida. Relato preservado; tente novamente.\',atualizado_em=now() WHERE (autor_id=$1 OR $2::boolean) AND status=\'EM_ANALISE\' AND analise_token IS NOT NULL AND analise_em<now()-interval \'2 minutes\'",[s.userId,equipe]);
 const rows=(await db.query("SELECT id,numero,titulo,status,tipo,risco,resumo,pagina,autor_nome,atualizado_em,analise_erro FROM suporte_chamados WHERE ($1::boolean OR autor_id=$2) ORDER BY atualizado_em DESC LIMIT 100",[equipe,s.userId])).rows;
 const contato=(await db.query("SELECT ultimo_contato FROM suporte_executor_estado WHERE id=1")).rows[0]?.ultimo_contato||null;
 return Response.json({ok:true,chamados:rows,operador:operadorSuporte(s),executor_configurado:executorSuporteConfigurado(),executor_ultimo_contato:contato},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return respostaErroSuporte(e);}}
export async function POST(request:Request){try{
 const s=await sessaoSuporte();limitarCorpoSuporte(request);
 const result=await criarOuResponderSuporte(s,await request.formData());
 if(result.novo)await analisarSuporte(result.id);
 return Response.json({ok:true,id:result.id},{status:201});
 }catch(e){return respostaErroSuporte(e);}}

