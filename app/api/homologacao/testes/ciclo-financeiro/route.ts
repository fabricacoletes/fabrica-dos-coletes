import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {aprovarLayoutEIniciarProducao} from "@/lib/production-start";
import {calcularStatusFinanceiro} from "@/lib/financeiro";
import {validarAvancoStatus} from "@/lib/processo";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente não isolado"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null,tx=false,id="";
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const ch=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const seguro=ch?.automacao_ativa===false&&ch?.fluxo_ia_ativo===false&&ch?.followups_ativos===false;
  testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:seguro});if(!seguro)throw Error("AUTOMACOES_LIGADAS");
  client=await db.connect();await client.query("BEGIN");tx=true;
  await client.query(`
   CREATE TEMP TABLE estoque(produto_id uuid PRIMARY KEY,quantidade_atual numeric NOT NULL,atualizado_em timestamptz);
   CREATE TEMP TABLE movimentacoes_estoque(id uuid DEFAULT gen_random_uuid(),produto_id uuid,tipo text,quantidade numeric,fornecedor_id uuid,valor numeric,usuario_id uuid,observacao text);
   CREATE TEMP TABLE eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
   CREATE TEMP TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_novos jsonb);
   CREATE TEMP TABLE pagamentos(processo_id uuid,forma text,valor numeric(12,2),criado_em timestamptz DEFAULT now());
  `);
  const prod=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];
  if(!prod)throw Error("PRODUTO_TESTE_AUSENTE");
  const cliente=(await client.query("INSERT INTO clientes(nome,ativo) VALUES('CLIENTE TESTE ETAPA 29',true) RETURNING id")).rows[0];
  const p=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,'TIME TESTE 29','VENDA','LAYOUT_APROVACAO',1000,0,400,'PIX',true) RETURNING id",[cliente.id])).rows[0];id=p.id;
  await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA TESTE',2,60,120)",[id,prod.id]);
  await client.query("INSERT INTO estoque(produto_id,quantidade_atual) VALUES($1,8)",[prod.id]);
  testes.push({nome:"Venda fictícia existente com entrada negociada de R$ 400",passou:Boolean(id)});
  async function pagar(valor:number){
   await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',$2)",[id,valor]);
   const r=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS pago FROM pagamentos WHERE processo_id=$1",[id]);
   const total=Number(r.rows[0].pago);await client.query("UPDATE processos SET valor_pago=$1,status_financeiro=$2 WHERE id=$3",[total,calcularStatusFinanceiro(1000,total),id]);return total;
  }
  const pago1=await pagar(300);
  let bloqueado=false;try{await aprovarLayoutEIniciarProducao(client,id)}catch(e:any){bloqueado=/Pagamento insuficiente/.test(String(e?.message))}
  const antesDaEntrada=(await client.query("SELECT status,data_aprovacao_layout,data_inicio_producao,estoque_baixado_em FROM processos WHERE id=$1",[id])).rows[0];
  testes.push({nome:"Layout aprovado com R$ 300 não dispensa entrada PIX mínima de 60% nem inicia produção",passou:pago1===300&&bloqueado&&Boolean(antesDaEntrada.data_aprovacao_layout)&&antesDaEntrada.status==="LAYOUT_APROVACAO"&&!antesDaEntrada.data_inicio_producao&&!antesDaEntrada.estoque_baixado_em});
  const pago2=await pagar(100);
  const parcial=(await client.query("SELECT valor_pago,status_financeiro FROM processos WHERE id=$1",[id])).rows[0];
  testes.push({nome:"Pagamento complementar totaliza R$ 400 e status PARCIAL",passou:pago2===400&&parcial.status_financeiro==="PARCIAL"});
  let bloqueadoAos40=false;try{await aprovarLayoutEIniciarProducao(client,id)}catch(e:any){bloqueadoAos40=/Pagamento insuficiente/.test(String(e?.message))}
  const apos40=(await client.query("SELECT status,data_inicio_producao,estoque_baixado_em FROM processos WHERE id=$1",[id])).rows[0];
  testes.push({nome:"R$ 400 (40%) não libera produção mesmo com entrada negociada de R$ 400",passou:bloqueadoAos40&&apos40.status==="LAYOUT_APROVACAO"&&!apos40.data_inicio_producao&&!apos40.estoque_baixado_em});
  const pagoMinimo=await pagar(200);
  testes.push({nome:"Entrada PIX de R$ 600 (60%) mantém status financeiro PARCIAL",passou:pagoMinimo===600&&(await client.query("SELECT status_financeiro FROM processos WHERE id=$1",[id])).rows[0].status_financeiro==="PARCIAL"});
  const inicio=await aprovarLayoutEIniciarProducao(client,id);
  testes.push({nome:"Layout aprovado inicia produção somente após entrada PIX mínima de 60%",passou:inicio.ok===true});
  const mov=(await client.query("SELECT quantidade_atual FROM estoque WHERE produto_id=$1",[prod.id])).rows[0];
  const eventos=(await client.query("SELECT count(*)::int n FROM eventos_calendario WHERE processo_id=$1",[id])).rows[0].n;
  testes.push({nome:"Estoque e calendário atualizados pela rotina real",passou:Number(mov.quantidade_atual)===6&&eventos===1});
  let entregaBloqueada=false;try{validarAvancoStatus({statusAtual:"MATERIAL_EM_LOJA",novoStatus:"ENTREGUE",formaPagamento:"PIX",valorTotal:1000,valorPago:pagoMinimo,reposicao:false,valorEntradaAcordado:400})}catch{entregaBloqueada=true}
  testes.push({nome:"Entrega bloqueada com saldo de R$ 400",passou:entregaBloqueada});
  const pago3=await pagar(400);
  let entregaLiberada=true;try{validarAvancoStatus({statusAtual:"MATERIAL_EM_LOJA",novoStatus:"ENTREGUE",formaPagamento:"PIX",valorTotal:1000,valorPago:pago3,reposicao:false,valorEntradaAcordado:400})}catch{entregaLiberada=false}
  testes.push({nome:"Quitação integral libera validação de entrega",passou:pago3===1000&&entregaLiberada});
  await client.query("ROLLBACK");tx=false;
  const res=(await db.query("SELECT count(*)::int n FROM processos WHERE id=$1",[id])).rows[0].n;
  testes.push({nome:"Rollback remove venda fictícia e pagamentos temporários",passou:res===0});
  return Response.json({ok:testes.length===11&&testes.every(t=>t.passou),total:11,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Integra lançamentos SQL fictícios, cálculo financeiro e rotina real de produção sob rollback. Pagamentos, estoque, calendário e histórico usam tabelas temporárias. Não executa as rotas HTTP PATCH/POST de escrita real nem valida tabelas definitivas ou Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:11,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500})}
 finally{if(client){if(tx)await client.query("ROLLBACK").catch(()=>{});client.release()}}
}
