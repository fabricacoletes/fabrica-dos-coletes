import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {iniciarProducaoProcesso} from "@/lib/production-start";
import {validarAvancoStatus} from "@/lib/processo";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente não isolado"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null,tx=false,processoId:string="";
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const chaves=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const desligadas=chaves?.automacao_ativa===false&&chaves?.fluxo_ia_ativo===false&&chaves?.followups_ativos===false;
  testes.push({nome:"Chaves operacionais desligadas",passou:desligadas});
  if(!desligadas)throw Error("AUTOMACOES_LIGADAS");
  client=await db.connect();await client.query("BEGIN");tx=true;
  // Apenas esta conexão usa as tabelas temporárias; nenhuma tabela de produção é alterada.
  await client.query(`
   CREATE TEMP TABLE pagamentos(processo_id uuid,forma text,valor numeric(12,2));
   CREATE TEMP TABLE estoque(produto_id uuid PRIMARY KEY,quantidade_atual numeric NOT NULL,atualizado_em timestamptz);
   CREATE TEMP TABLE movimentacoes_estoque(id uuid DEFAULT gen_random_uuid(),produto_id uuid,tipo text,quantidade numeric,fornecedor_id uuid,valor numeric,usuario_id uuid,observacao text);
   CREATE TEMP TABLE eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
   CREATE TEMP TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_novos jsonb);
  `);
  testes.push({nome:"Estoque, calendário e histórico temporários criados",passou:true});
  const produto=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001' LIMIT 1")).rows[0];
  if(!produto)throw Error("Produto de teste indisponível");
  const cliente=(await client.query("INSERT INTO clientes(nome,ativo) VALUES('CLIENTE TESTE INTEGRACAO 26',true) RETURNING id")).rows[0];
  const processo=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,'TIME TESTE 26','VENDA','LAYOUT_APROVACAO',1000,499,500,'PIX',true) RETURNING id",[cliente.id])).rows[0];
  processoId=processo.id;
  await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA TESTE',2,60,120)",[processoId,produto.id]);
  await client.query("INSERT INTO estoque(produto_id,quantidade_atual) VALUES($1,10)",[produto.id]);
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',499)",[processoId]);
  let bloqueado=false;
  try{await iniciarProducaoProcesso(client,processoId)}catch(e:any){bloqueado=/Pagamento insuficiente/.test(String(e.message))}
  testes.push({nome:"Rotina real bloqueia produção com entrada insuficiente",passou:bloqueado});
  const anterior=(await client.query("SELECT status,data_inicio_producao FROM processos WHERE id=$1",[processoId])).rows[0];
  const movAnterior=(await client.query("SELECT count(*)::int n FROM movimentacoes_estoque")).rows[0].n;
  testes.push({nome:"Falha financeira não muda status nem movimenta estoque",passou:anterior.status==="LAYOUT_APROVACAO"&&!anterior.data_inicio_producao&&movAnterior===0});
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',1)",[processoId]);
  await client.query("UPDATE processos SET valor_pago=500 WHERE id=$1",[processoId]);
  validarAvancoStatus({statusAtual:"LAYOUT_APROVACAO",novoStatus:"PRENSA",formaPagamento:"PIX",valorTotal:1000,valorPago:500,reposicao:false,valorEntradaAcordado:500});
  const inicio=await iniciarProducaoProcesso(client,processoId);
  testes.push({nome:"Rotina real inicia produção com entrada negociada",passou:inicio.ok===true});
  const atual=(await client.query("SELECT status,estoque_baixado_em,data_inicio_producao,data_prevista_entrega FROM processos WHERE id=$1",[processoId])).rows[0];
  testes.push({nome:"Pedido passou para Prensa com datas preenchidas",passou:atual.status==="PRENSA"&&Boolean(atual.estoque_baixado_em)&&Boolean(atual.data_inicio_producao)&&Boolean(atual.data_prevista_entrega)});
  const saldo=(await client.query("SELECT quantidade_atual FROM estoque WHERE produto_id=$1",[produto.id])).rows[0];
  testes.push({nome:"Estoque baixado exatamente duas unidades",passou:Number(saldo.quantidade_atual)===8});
  const calendario=(await client.query("SELECT titulo,tipo,origem FROM eventos_calendario WHERE processo_id=$1",[processoId])).rows;
  testes.push({nome:"Evento de entrega criado no calendário temporário",passou:calendario.length===1&&calendario[0].tipo==="ENTREGA"&&calendario[0].origem==="ENTREGA_AUTOMATICA"});
  const segundo=await iniciarProducaoProcesso(client,processoId);
  const contagem=(await client.query("SELECT count(*)::int n FROM movimentacoes_estoque")).rows[0].n;
  testes.push({nome:"Segundo início é idempotente, sem baixa duplicada",passou:segundo.ja_iniciado===true&&contagem===1});
  await client.query("ROLLBACK");tx=false;
  const res=(await db.query("SELECT count(*)::int n FROM processos WHERE id=$1",[processoId])).rows[0].n;
  testes.push({nome:"Rollback apaga pedido fictício e alterações",passou:res===0});
  return Response.json({ok:testes.length===10&&testes.every(t=>t.passou),total:10,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Executa iniciarProducaoProcesso real em transação revertida. Estoque/calendário/histórico são tabelas temporárias da sessão, não as estruturas definitivas. Não chama API HTTP de status nem testa pagamentos reais ou mensagens."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:10,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500})}
 finally{if(client){if(tx)await client.query("ROLLBACK").catch(()=>{});client.release()}}
}

