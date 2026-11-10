import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {auditarFluxoConversacional} from "@/lib/whatsapp-flow-audit";
import {planejarRespostaEstrita} from "@/lib/whatsapp-published-response-plan";
import {encaminharFalhaFluxoParaEquipe} from "@/lib/whatsapp-flow-failure";
export const runtime="nodejs";
export const dynamic="force-dynamic";
// Authenticated, aggregate-only audit. Never dispatch, reconcile, migrate or
// expose customer text, phone numbers, names, attachments or provider secrets.
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const c=await db.connect();
 try{
  await c.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await c.query("SET LOCAL statement_timeout = '15s'");
  const f=(await c.query("SELECT publicado,publicado_em FROM whatsapp_fluxos WHERE id=1")).rows[0];
  const flags=(await c.query("SELECT automacao_ativa,ia_24h,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const threads=await c.query(`SELECT t.modo_atendimento,t.status_atendimento,t.aguardando_humano,
   CASE WHEN t.erro_ia IS NULL OR btrim(t.erro_ia)='' THEN NULL
    WHEN t.erro_ia LIKE 'API de IA:%' THEN 'PROVEDOR_IA'
    WHEN t.erro_ia ILIKE '%Histórico da coleta%' THEN 'HISTORICO_COLETA'
    WHEN t.erro_ia ILIKE '%publica%' THEN 'FLUXO_PUBLICADO'
    ELSE 'OUTRO_ERRO' END AS erro,
   e.bloco_atual,e.versao_publicada_em,
   EXISTS(SELECT 1 FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id
    AND m.excluido_em IS NULL AND m.criado_em>=now()-interval '30 days') AS recente,
   (t.modo_atendimento='IA' AND COALESCE(t.aguardando_humano,false)=false
    AND EXISTS(SELECT 1 FROM whatsapp_thread_mensagens i WHERE i.id=(SELECT m.id
     FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id AND m.excluido_em IS NULL
     ORDER BY m.criado_em DESC,m.id DESC LIMIT 1) AND i.direcao='ENTRADA'
     AND i.criado_em BETWEEN now()-interval '24 hours' AND now()-interval '2 minutes')) AS pendente_24h
   FROM whatsapp_threads t LEFT JOIN whatsapp_fluxo_estados_experimentais e ON e.thread_id=t.id WHERE t.ativo=true`);
  const messages=await c.query(`SELECT direcao,tipo,status,
   CASE WHEN direcao='SAIDA' THEN COALESCE(raw_json->>'origem','MANUAL_OU_LEGADO') ELSE 'CLIENTE' END AS origem,
   CASE WHEN raw_json->>'origem'='FLUXO_PUBLICADO_ESTRITO' THEN raw_json->>'bloco' ELSE NULL END AS bloco,
   count(*)::integer AS quantidade FROM whatsapp_thread_mensagens
   WHERE excluido_em IS NULL AND criado_em>=now()-interval '30 days'
   GROUP BY 1,2,3,4,5 ORDER BY quantidade DESC`);
  const media=await c.query("SELECT resultado,count(*)::integer AS quantidade FROM whatsapp_midia_revisoes GROUP BY resultado");
  await c.query("ROLLBACK");
  const flow={...f.publicado,disponivel:true,problemas:[],publicado_em:f.publicado_em};
  const graph=auditarFluxoConversacional(flow);
  const humane=flow.nodes.filter((n:any)=>n.type==='ai').flatMap((n:any)=>[true,false].map(dentro=>{
   const p=planejarRespostaEstrita(flow,{bloco_atual:n.id,aguardando_cliente:true},'Quero falar com uma pessoa',true,dentro);
   return {bloco:n.id,dentroHorario:dentro,ok:p.seguro&&p.passos.some((s:any)=>s.tipo==='HUMANO'),motivo:p.motivo};
  }));
  const group=(rows:any[],key:string)=>Object.fromEntries([...new Set(rows.map(r=>String(r[key]??'SEM_ESTADO')))].map(v=>[v,rows.filter((r:any)=>String(r[key]??'SEM_ESTADO')===v).length]));
  return Response.json({ok:true,somenteLeitura:true,semEnvio:true,consultadoEm:new Date().toISOString(),commit:process.env.RAILWAY_GIT_COMMIT_SHA??null,
   configuracao:flags,publicadoEm:f.publicado_em,grafo:{blocos:graph.blocos,conexoes:graph.conexoes,opcoes:graph.opcoes,problemas:graph.problemas},
   conversas:{ativas:threads.rows.length,recentes30dias:threads.rows.filter((r:any)=>r.recente).length,porModo:group(threads.rows,'modo_atendimento'),
    porEtapa:group(threads.rows,'bloco_atual'),comErro:threads.rows.filter((r:any)=>r.erro).length,erros:group(threads.rows.filter((r:any)=>r.erro),'erro'),
    iaComErroSemFila:threads.rows.filter((r:any)=>r.erro&&r.modo_atendimento==='IA'&&!r.aguardando_humano).length,
    ultimaEntradaSemSaida2minA24h:threads.rows.filter((r:any)=>r.pendente_24h).length,
    estadosOutraPublicacao:threads.rows.filter((r:any)=>r.versao_publicada_em&&new Date(r.versao_publicada_em).getTime()!==new Date(f.publicado_em).getTime()).length},
   mensagens30dias:messages.rows,midias:media.rows,atendimentoHumano:humane,
   limites:'Pendente não significa falha comprovada: pode incluir lista de jogadores ou espera intencional. Estados antigos não significam conversas ativas. Testes de caminhos não enviam mensagens nem usam OpenAI.'},
   {headers:{'Cache-Control':'no-store'}});
 }catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('[whatsapp-auditoria-operacional] Falha na consulta de leitura');return Response.json({ok:false,erro:'Não foi possível concluir a auditoria em leitura.'},{status:500});}
 finally{c.release();}
}

// Explicit operator action: only recent unanswered failures, never resend.
export async function POST(request:Request){
 if(!await getSession())return Response.json({ok:false,erro:'Não autorizado.'},{status:401});
 const body=await request.json().catch(()=>null);
 if(body?.acao!=='encaminhar-falhas-pendentes')return Response.json({ok:false,erro:'Ação inválida.'},{status:400});
 const rows=await db.query(`SELECT t.id,t.erro_ia,u.id AS mensagem_id FROM whatsapp_threads t
  JOIN LATERAL (SELECT m.id,m.direcao,m.criado_em FROM whatsapp_thread_mensagens m
   WHERE m.thread_id=t.id AND m.excluido_em IS NULL ORDER BY m.criado_em DESC,m.id DESC LIMIT 1) u ON true
  WHERE t.ativo=true AND t.modo_atendimento='IA' AND COALESCE(t.aguardando_humano,false)=false
   AND NULLIF(btrim(t.erro_ia),'') IS NOT NULL AND u.direcao='ENTRADA'
   AND u.criado_em BETWEEN now()-interval '24 hours' AND now()-interval '2 minutes' LIMIT 100`);
 let encaminhadas=0;
 for(const row of rows.rows)if(await encaminharFalhaFluxoParaEquipe(db,row.id,row.mensagem_id,row.erro_ia,true))encaminhadas++;
 return Response.json({ok:true,avaliadas:rows.rows.length,encaminhadas,mensagensEnviadas:0},{headers:{'Cache-Control':'no-store'}});
}
