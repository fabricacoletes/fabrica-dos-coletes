import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API105:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,erro:string|undefined;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  if(!customer)return;const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const c=await cx.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API105' AND ativo=false FOR UPDATE",[customer,tag]);if(c.rowCount!==1)throw Error("Identidade da fixture divergente; preservada");
   const own=await cx.query("SELECT id,valor_pago,data_inicio_producao,estoque_baixado_em,fase FROM processos WHERE cliente_id=$1 AND vendedor_id=$2 FOR UPDATE",[customer,session.userId]);
   if(own.rows.some(p=>Number(p.valor_pago)!==0||p.data_inicio_producao!=null||p.estoque_baixado_em!=null||!["ORCAMENTO","VENDA"].includes(p.fase)))throw Error("Efeitos inesperados; fixtures preservadas");const ids=own.rows.map(p=>p.id);
   if((await cx.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount||(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)throw Error("Lançamentos inesperados; fixtures preservadas");
   await cx.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND cliente_id=$2",[ids,customer]);
   await cx.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer,tag]);await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");const port=Number(process.env.PORT||8080);
  const call=async(method:string,path:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API105',$1,false,false) RETURNING id",[tag])).rows[0].id;
  const base={cliente_id:customer,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API105",prazo_dias_uteis:7,itens:[{descricao:tag,quantidade:1,valor_unitario:10,desconto:0}],desconto_total:0};
  const created=await call("POST","/api/orcamentos",base),id=created.data.id;add("Orçamento próprio criado",created.status===201&&Boolean(id));if(!id)throw Error("Fixture não criada");
  const read=async()=>await call("GET","/api/orcamentos/"+id);
  const state=async()=>JSON.stringify((await db.query("SELECT to_jsonb(p) AS dados,(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM processo_itens i WHERE processo_id=p.id) AS itens,(SELECT count(*)::int FROM processo_historico WHERE processo_id=p.id AND tipo_evento='EDICAO') AS historico FROM processos p WHERE id=$1",[id])).rows[0]);
  let current=await read();add("GET expõe versão opaca32 caracteres",/^[a-f0-9]{32}$/.test(current.data.orcamento?.versao));
  for(const versao of [undefined,null,true,1,{},"bad"]){const before=await state(),r=await call("PUT","/api/orcamentos/"+id,{...base,versao});evidencias.push({caso:"versão inválida",versao,...r});add("Versão inválida rejeitada "+JSON.stringify(versao),r.status===400);add("Versão inválida preserva processo/itens/histórico "+JSON.stringify(versao),await state()===before);}
  for(let round=0;round<3;round++){
    current=await read();const versao=current.data.orcamento.versao;
    const historyBefore=Number((await db.query("SELECT count(*)::int AS n FROM processo_historico WHERE processo_id=$1 AND tipo_evento='EDICAO'",[id])).rows[0].n);
    const edits=[{...base,versao,observacoes:tag+" A"+round,itens:[{...base.itens[0],valor_unitario:20+round}]},{...base,versao,observacoes:tag+" B"+round,itens:[{...base.itens[0],valor_unitario:30+round}]}];
    const replies=await Promise.all(edits.map(body=>call("PUT","/api/orcamentos/"+id,body)));evidencias.push({rodada:round,replies});add("Rodada "+round+" um200 e um409",JSON.stringify(replies.map(r=>r.status).sort())==="[200,409]");
    const winner=replies.findIndex(r=>r.status===200),after=await read(),o=after.data.orcamento;
    add("Rodada "+round+" mantém itens/valor/observação do vencedor",winner>=0&&Number(o.valor_total)===edits[winner].itens[0].valor_unitario&&o.observacoes===edits[winner].observacoes&&o.itens.length===1&&Number(o.itens[0].valor_unitario)===edits[winner].itens[0].valor_unitario);
    const n=Number((await db.query("SELECT count(*)::int AS n FROM processo_historico WHERE processo_id=$1 AND tipo_evento='EDICAO'",[id])).rows[0].n);add("Rodada "+round+" gera uma edição no histórico",n===historyBefore+1);
    add("Rodada "+round+" versão muda após commit",o.versao!==versao);
    const before=await state(),stale=await call("PUT","/api/orcamentos/"+id,edits[0]);add("Rodada "+round+" editor desatualizado409 sem gravação",stale.status===409&&await state()===before);
  }
  current=await read();const patch=await call("PATCH","/api/orcamentos/"+id,{status:"EM_NEGOCIACAO",versao:current.data.orcamento.versao});const before=await state(),stale=await call("PUT","/api/orcamentos/"+id,{...base,versao:current.data.orcamento.versao});
  add("PATCH de status invalida editor anterior",patch.status===200&&stale.status===409&&await state()===before);
  current=await read();const fresh=await call("PUT","/api/orcamentos/"+id,{...base,versao:current.data.orcamento.versao,status:"EM_NEGOCIACAO"});add("Reabrir permite salvar com versão atual",fresh.status===200);
  const previousLegacy=await state();const legacy=await call("PUT","/api/orcamentos/"+id,base);add("API antiga sem versão rejeitada",legacy.status===400);add("PUT sem versão preserva dados",await state()===previousLegacy);
  const beforeExtra=await state();
  const currentExtra=await read();
  const unknownField=await call("PATCH","/api/orcamentos/"+id,{versao:currentExtra.data.orcamento.versao,status:"EM_ABERTO",campo_inesperado:"ignorar-nao"});
  add("PATCH com campo desconhecido retorna400",unknownField.status===400);
  add("PATCH com campo desconhecido não altera dados/histórico",await state()===beforeExtra);
  // Etapa 123: PATCH rapido sem versão, versões inválidas, conflito e recuperação.
  for(const versao of [undefined,null,"invalida",1,{}]){
    const beforePatch=await state();
    const response=await call("PATCH","/api/orcamentos/"+id,{status:"AGUARDANDO_CLIENTE",versao});
    evidencias.push({caso:"PATCH versao rejeitada",versao:versao===undefined?"ausente":versao,status:response.status});
    add("PATCH versão ausente/inválida "+String(versao),response.status===400);
    add("PATCH inválido preserva processo/itens/histórico "+String(versao),await state()===beforePatch);
  }
  current=await read();
  const versaoInicial=current.data.orcamento.versao;
  const patchValido=await call("PATCH","/api/orcamentos/"+id,{status:"AGUARDANDO_CLIENTE",versao:versaoInicial});
  add("PATCH válido altera status",patchValido.status===200);
  const depoisPatch=await state();
  const patchAntigo=await call("PATCH","/api/orcamentos/"+id,{status:"EM_ABERTO",versao:versaoInicial});
  add("PATCH antigo retorna conflito409",patchAntigo.status===409);
  add("PATCH antigo não altera dados nem histórico",await state()===depoisPatch);
  current=await read();
  const patchRecuperado=await call("PATCH","/api/orcamentos/"+id,{vendedor_id:session.userId,versao:current.data.orcamento.versao});
  add("PATCH de vendedor com versão renovada",patchRecuperado.status===200);
  const depoisVendedor=await state();
  const vendedorAntigo=await call("PATCH","/api/orcamentos/"+id,{vendedor_id:session.userId,versao:current.data.orcamento.versao});
  add("PATCH vendedor antigo retorna409",vendedorAntigo.status===409);
  add("PATCH vendedor antigo não escreve histórico",await state()===depoisVendedor);
  add("Nenhum pagamento/produção/estoque/calendário",(await db.query("SELECT id FROM processos WHERE id=$1 AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[id])).rowCount===0&&(await db.query("SELECT id FROM pagamentos WHERE processo_id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM eventos_calendario WHERE processo_id=$1",[id])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[customer||null])).rowCount===0);add("Cliente próprio removido",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"Três corridasHTTP/HTTP reais com versão, conflito antes de gravar itens/cliente, repetição obsoleta e PATCH invalidando editor. Versão obrigatória para PUT/PATCH: requisições antigas sem versão são rejeitadas. Não certifica duas abasUI nem corrida de cadastroCliente, aprovação ou snapshotPDF. Fixtures próprias; sem pagamentos/mensagens."};
 console.info("HOMOLOG_RESULT105 "+JSON.stringify({etapa:105,tag,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
