import {getSession} from '@/lib/auth';
import {db} from '@/lib/db';
import {organizarFluxoConversacional,assinaturaFluxoConversacional} from '@/lib/whatsapp-flow-audit';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(){
 if(!await getSession())return Response.json({erro:'Não autorizado.'},{status:401});
 const row=(await db.query('SELECT rascunho,atualizado_em FROM whatsapp_fluxos WHERE id=1')).rows[0];
 if(!row?.rascunho?.nodes)return Response.json({erro:'Fluxo ausente.'},{status:404});
 const r=organizarFluxoConversacional(row.rascunho);
 return Response.json({ok:true,versao:row.atualizado_em,antes:r.antes,depois:r.depois,alteracoes:r.alteracoes,arquivados:r.arquivados},{headers:{'Cache-Control':'no-store'}});
}
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({erro:'Não autorizado.'},{status:401});
 const body=await request.json().catch(()=>null);
 if(body?.acao!=='aplicar_publicar'||!body?.versao)return Response.json({erro:'Revise a prévia antes de aplicar.'},{status:400});
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  const row=(await c.query('SELECT rascunho,publicado,publicado_em,atualizado_em FROM whatsapp_fluxos WHERE id=1 FOR UPDATE')).rows[0];
  if(!row||new Date(row.atualizado_em).getTime()!==new Date(body.versao).getTime())throw Error('O fluxograma mudou. Gere uma nova revisão.');
  const r=organizarFluxoConversacional(row.rascunho);
  if(r.depois.problemas.length)throw Error('Revisão com pendências: '+r.depois.problemas.join(' '));
  if(row.publicado&&assinaturaFluxoConversacional(row.rascunho)===assinaturaFluxoConversacional(r.fluxo)&&assinaturaFluxoConversacional(row.publicado)===assinaturaFluxoConversacional(r.fluxo)){
   await c.query('COMMIT');return Response.json({ok:true,semAlteracoes:true,backup:'existente',publicado_em:row.publicado_em,antes:r.antes.blocos,depois:r.depois.blocos,conexoes:r.depois.conexoes,arquivados:0,encaminhadas:0,relatorio:r.depois});
  }
  await c.query(`CREATE TABLE IF NOT EXISTS whatsapp_fluxo_revisoes (id bigserial PRIMARY KEY,criado_em timestamptz NOT NULL DEFAULT now(),original jsonb NOT NULL,relatorio jsonb NOT NULL)`);
  const backup=(await c.query('INSERT INTO whatsapp_fluxo_revisoes(original,relatorio) VALUES($1::jsonb,$2::jsonb) RETURNING id',[JSON.stringify(row),JSON.stringify({antes:r.antes,depois:r.depois,arquivados:r.arquivados,alteracoes:r.alteracoes})])).rows[0].id;
  const updated=(await c.query('UPDATE whatsapp_fluxos SET rascunho=$1::jsonb,publicado=$1::jsonb,publicado_em=now(),atualizado_em=now() WHERE id=1 RETURNING publicado_em',[JSON.stringify(r.fluxo)])).rows[0];
  // An archived manual/payment branch never becomes an inferred commercial action.
  let encaminhadas=0;
  const table=(await c.query("SELECT to_regclass('whatsapp_fluxo_estados_experimentais') AS tabela")).rows[0];
  if(table?.tabela&&r.arquivados.length){
   const ativos=r.fluxo.nodes.map((n:any)=>n.id);
   const stale=await c.query(`UPDATE whatsapp_fluxo_estados_experimentais SET bloco_atual='aguardar-atendimento-humano',aguardando_cliente=false,versao_publicada_em=$2,atualizado_em=now()
    WHERE bloco_atual IS NOT NULL AND NOT(bloco_atual=ANY($1::text[])) RETURNING thread_id`,[ativos,updated.publicado_em]);
   const ids=stale.rows.map((x:any)=>x.thread_id);encaminhadas=ids.length;
   if(ids.length){
    await c.query(`UPDATE whatsapp_threads SET modo_atendimento='AGUARDANDO',aguardando_humano=true,status_atendimento='AGUARDANDO_HUMANO',motivo_humano='Etapa antiga arquivada na revisão do fluxograma; conferir atendimento',erro_ia=NULL WHERE id=ANY($1::uuid[])`,[ids]);
    await c.query(`WITH etiqueta AS (INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES('ATENDIMENTO HUMANIZADO','#64748B',true) ON CONFLICT(nome) DO UPDATE SET ativo=true RETURNING id)
      INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id) SELECT t.id,e.id FROM whatsapp_threads t CROSS JOIN etiqueta e WHERE t.id=ANY($1::uuid[]) ON CONFLICT DO NOTHING`,[ids]);
   }
   const novosMenus=r.fluxo.nodes.filter((n:any)=>n.type==='ai'&&n.choices?.length&&JSON.stringify(row.publicado?.nodes?.find((p:any)=>p.id===n.id)?.choices||[])!==JSON.stringify(n.choices)).map((n:any)=>n.id);
   if(novosMenus.length)await c.query(`UPDATE whatsapp_threads t SET dados_coletados=COALESCE(t.dados_coletados,'{}'::jsonb)||jsonb_build_object('__pergunta_revisada',jsonb_build_object('bloco',s.bloco_atual,'versao',$2::text))
     FROM whatsapp_fluxo_estados_experimentais s WHERE s.thread_id=t.id AND s.aguardando_cliente=true AND s.bloco_atual=ANY($1::text[])`,[novosMenus,new Date(updated.publicado_em).toISOString()]);
  }
  await c.query('COMMIT');
  return Response.json({ok:true,backup,publicado_em:updated.publicado_em,antes:r.antes.blocos,depois:r.depois.blocos,conexoes:r.depois.conexoes,arquivados:r.arquivados.length,encaminhadas,relatorio:r.depois});
 }catch(e:any){await c.query('ROLLBACK').catch(()=>{});return Response.json({erro:String(e?.message||e)},{status:409});}finally{c.release()}
}
