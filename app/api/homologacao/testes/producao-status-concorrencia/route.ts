import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:'Não autorizado.'},{status:401});if(!financeiroUI71Isolado())return Response.json({ok:false,erro:'Ambiente isolado obrigatório.'},{status:403});
 const off=async()=>Boolean((await db.query('SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false')).rowCount);if(!await off())return Response.json({ok:false,erro:'Automações devem permanecer desligadas.'},{status:409});
 await ensureProcessLifecycleSchema();const tag='HOMOLOG_API93:'+randomUUID(),ids:string[]=[];let customer:string|undefined;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const cleanup=async()=>{if(!ids.length)return;const unsafe=(await db.query('SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])',[ids])).rowCount||(await db.query('SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])',[ids])).rowCount;if(unsafe)throw Error('Dados inesperados; fixtures preservadas.');await db.query('DELETE FROM processo_historico WHERE processo_id IN(SELECT id FROM processos WHERE origem=$1 AND vendedor_id=$2)',[tag,session.userId]);await db.query('DELETE FROM processos WHERE origem=$1 AND vendedor_id=$2 AND valor_pago=0 AND data_inicio_producao IS NULL AND estoque_baixado_em IS NULL',[tag,session.userId]);if(customer)await db.query("DELETE FROM clientes WHERE id=$1 AND nome='CLIENTE FICTICIO API93' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer]);};
 try{
  const auth=(await cookies()).get('fdc_session')?.value;if(!auth)throw Error('Sessão indisponível.');const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Porta inválida.');
  const call=async(id:string,body:unknown)=>{const r=await fetch('http://127.0.0.1:'+port+'/api/processos/'+id+'/status',{method:'POST',headers:{'Content-Type':'application/json',Cookie:'fdc_session='+auth},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))}};
  customer=(await db.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO API93','TESTE API93',true) RETURNING id")).rows[0].id;
  for(const name of ['A','B','LEGADO'])ids.push((await db.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,ativo,valor_total,valor_pago,status_financeiro) VALUES($1,$2,$3,$4,$4,'VENDA','COSTURA',true,1,0,'PENDENTE') RETURNING id",[customer,session.userId,'TESTE API93 '+name,tag])).rows[0].id);
  const row=async(id:string)=>(await db.query('SELECT status,valor_total,valor_pago,data_inicio_producao,estoque_baixado_em FROM processos WHERE id=$1',[id])).rows[0],history=async(id:string)=>(await db.query('SELECT tipo_evento,dados_anteriores,dados_novos FROM processo_historico WHERE processo_id=$1 ORDER BY criado_em',[id])).rows;
  add('Automações desligadas no início',await off());
  for(const malformed of ["malformado","123","00000000-0000-0000-0000-00000000000Z"]){
    const r=await call(malformed,{status:"CANCELADA"});
    add("ID malformado rejeitado sem detalhe SQL "+malformed,r.status===400&&r.body.erro==="Identificador de processo inválido.");
  }
  const invalidBodies:[string,unknown][]=[["nulo",null],["array",[]],["booleano",true],["status numérico",{status:1}],["status objeto",{status:{}}],["campo desconhecido",{status:"CANCELADA",extra:true}]];
  for(const [name,body] of invalidBodies){
    const before=JSON.stringify({row:await row(ids[0]),history:await history(ids[0])});
    const r=await call(ids[0],body);
    add("Corpo inválido "+name+" retorna400",r.status===400&&r.body.ok===false);
    add("Corpo inválido "+name+" preserva dados/histórico",JSON.stringify({row:await row(ids[0]),history:await history(ids[0])})===before);
  }
  const beforeBack=JSON.stringify({row:await row(ids[0]),history:await history(ids[0])});
  const backward=await call(ids[0],{status:'LAYOUT_APROVACAO',status_anterior:'COSTURA'});
  add('Retrocesso Costura para Layout retorna400 específico',backward.status===400&&backward.body.erro==='O retrocesso de etapas exige um procedimento de correção específico.');
  add('Retrocesso rejeitado preserva estado, valores e histórico',JSON.stringify({row:await row(ids[0]),history:await history(ids[0])})===beforeBack);
  for(const value of [null,1,{},'INVALIDO']){const r=await call(ids[0],{status:'LAYOUT_APROVACAO',status_anterior:value});add('Status anterior inválido '+JSON.stringify(value)+' não grava',r.status===400&&(await row(ids[0])).status==='COSTURA'&&(await history(ids[0])).length===0);}
  const responses=await Promise.all([call(ids[0],{status:'CANCELADA',status_anterior:'COSTURA'}),call(ids[0],{status:'CANCELADA',status_anterior:'COSTURA'})]);
  add('Disputa confirma uma requisição e rejeita outra',JSON.stringify(responses.map(r=>r.status).sort())==='[200,409]');add('Estado final da disputa é Cancelada',(await row(ids[0])).status==='CANCELADA');const h=await history(ids[0]);add('Disputa gera somente um histórico de status',h.length===1&&h[0].tipo_evento==='STATUS'&&h[0].dados_anteriores?.status==='COSTURA'&&h[0].dados_novos?.status==='CANCELADA');
  const replay=await call(ids[0],{status:'CANCELADA',status_anterior:'COSTURA'});add('Tela anterior não sobrescreve mudança confirmada',replay.status===409&&(await row(ids[0])).status==='CANCELADA'&&(await history(ids[0])).length===1);
  const stale=await call(ids[1],{status:'LAYOUT_APROVACAO',status_anterior:'LAYOUT_APROVACAO'});add('Estado anterior divergente preserva segundo pedido',stale.status===409&&(await row(ids[1])).status==='COSTURA'&&(await history(ids[1])).length===0);
  const fresh=await call(ids[0],{status:'LAYOUT_APROVACAO',status_anterior:'CANCELADA'});add('Estado anterior atualizado permite reativação manual em Layout',fresh.status===200&&(await row(ids[0])).status==='LAYOUT_APROVACAO'&&(await history(ids[0])).length===2);
  const second=await call(ids[1],{status:'CANCELADA',status_anterior:'COSTURA'});add('Segundo pedido continua independente',second.status===200&&(await row(ids[1])).status==='CANCELADA'&&(await history(ids[1])).length===1);
  const legacy=await call(ids[2],{status:'CANCELADA'});add('Cliente legado sem status anterior mantém compatibilidade',legacy.status===200&&(await row(ids[2])).status==='CANCELADA');
  const values=await Promise.all(ids.map(row));add('Valores preservados sem início de produção',values.every(p=>Number(p.valor_total)===1&&Number(p.valor_pago)===0&&p.data_inicio_producao==null&&p.estoque_baixado_em==null));add('Nenhum pagamento ou evento de entrega',(await db.query('SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])',[ids])).rowCount===0&&(await db.query('SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])',[ids])).rowCount===0);
  await cleanup();add('Pedidos e cliente fictício removidos',(await db.query('SELECT id FROM processos WHERE origem=$1',[tag])).rowCount===0&&(await db.query('SELECT id FROM clientes WHERE id=$1',[customer])).rowCount===0);add('Automações permanecem desligadas',await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:'POSTs HTTP reais; estado Costura inicial artificial; retrocesso a Layout bloqueado, disputa de cancelamento e reativação manual permitida sem produção. Status anterior opcional para compatibilidade: clientes que não o enviam não têm esta proteção. Não certifica duas abas reais, idempotência geral ou corrida de pagamento. Limpeza própria.'});
 }catch{return Response.json({ok:false,erro:'Não foi possível concluir a conferência de concorrência.',total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500})}finally{await cleanup()}
}
