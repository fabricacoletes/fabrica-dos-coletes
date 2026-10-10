import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {POST as pay} from "@/app/api/processos/[id]/pagamentos/route";
import {randomUUID} from "crypto";
import {readFile,readdir,unlink,access} from "fs/promises";
import path from "path";
export const runtime="nodejs";export const dynamic="force-dynamic";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZuoAAAAASUVORK5CYII=","base64");
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API56:"+session.userId,c=await db.connect(),ids:string[]=[],testes:{nome:string;passou:boolean}[]=[];let customer:string|undefined,tx=false;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const flags=async()=>{const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 try{
  await c.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);if(!await flags())throw Error("Automações devem permanecer desligadas");add("Três automações desligadas antes dos testes",true);
  if((await c.query("SELECT id FROM processos WHERE origem=$1",[tag])).rowCount)throw Error("Fixture anterior preservada; investigar antes de repetir");
  await c.query("BEGIN");tx=true;customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio API56','Teste API56',true) RETURNING id")).rows[0].id;
  for(const name of ["A","B"])ids.push((await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,$3,$4,$4,'VENDA','LAYOUT_APROVACAO',1000,0,'PENDENTE',300,'PIX',true) RETURNING id",[customer,session.userId,"Teste API56 "+name,tag])).rows[0].id);
  await c.query("COMMIT");tx=false;
  const key=randomUUID(),cardKey=randomUUID();
  const call=async(id:string,k:string,opts:{valor?:string;obs?:string;name?:string;bytes?:Buffer;forma?:string;file?:boolean}={})=>{
   const fd=new FormData();fd.set("solicitacao_id",k);fd.set("forma",opts.forma||"PIX");fd.set("valor",opts.valor||"300");fd.set("parcelas","3");fd.set("observacao",opts.obs??tag);
   if(opts.file!==false)fd.set("comprovante",new File([new Uint8Array(opts.bytes??png)],opts.name??"comprovante-ficticio-api56.png",{type:"image/png"}));
   const r=await pay(new Request("http://homologacao.test/pay",{method:"POST",body:fd}),{params:Promise.resolve({id})});return {status:r.status,data:await r.json()};
  };
  const invalid=await call(ids[0],"invalida");add("Chave inválida rejeitada sem pagamento",invalid.status===400&&Number((await c.query("SELECT count(*) n FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows[0].n)===0);
  const pair=await Promise.all([call(ids[0],key),call(ids[0],key)]);
  add("Duas solicitações concorrentes recebem sucesso",pair.every(r=>r.status===200&&r.data.ok===true&&r.data.valor_pago===300&&r.data.saldo===700));
  add("Apenas uma resposta concorrente é repetição reconhecida",pair.filter(r=>r.data.ja_registrado===true).length===1);
  const first=(await c.query("SELECT * FROM pagamentos WHERE processo_id=$1",[ids[0]])).rows;
  add("Um pagamento com chave, valor e operador corretos",first.length===1&&first[0].solicitacao_id===key&&/^[0-9a-f]{64}$/.test(first[0].solicitacao_hash)&&first[0].registrado_por===session.userId&&Number(first[0].valor)===300);
  if(first.length!==1)throw Error("Pagamento concorrente inesperado; fixture preservada");const payment=first[0],dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","comprovantes",ids[0]),filePath=path.resolve(payment.comprovante_path);
  const own=path.dirname(filePath)===dir&&/^[0-9a-f-]{36}\.png$/i.test(path.basename(filePath));
  add("Concorrência grava somente um PNG fictício íntegro",own&&(await readdir(dir)).length===1&&(await readFile(filePath)).equals(png));
  const replay=await call(ids[0],key);add("Repetição sequencial devolve o mesmo pagamento",replay.status===200&&replay.data.ja_registrado===true&&replay.data.pagamento_id===payment.id);
  const normalized=await call(ids[0],key,{valor:"300.00"});add("Valor numericamente equivalente mantém identidade",normalized.status===200&&normalized.data.ja_registrado===true);
  for(const [label,opts] of [
   ["valor",{valor:"301"}], ["observação",{obs:tag+" alterada"}], ["bytes do comprovante",{bytes:Buffer.concat([png,Buffer.from([0])])}], ["nome do comprovante",{name:"outro-ficticio.png"}], ["forma",{forma:"CARTAO"}]
  ] as const){const r=await call(ids[0],key,opts);add("Mesma chave com outro "+label+" é rejeitada",r.status===409&&r.data.ok===false);}
  const card=await call(ids[0],cardKey,{forma:"CARTAO",file:false});add("Nova solicitação manual de cartão quita saldo fictício",card.status===200&&card.data.valor_pago===1000&&card.data.saldo===0&&card.data.status_financeiro==="PAGO");
  const cardReplay=await call(ids[0],cardKey,{forma:"CARTAO",file:false});add("Repetição de cartão quitado não cria nova cobrança",cardReplay.status===200&&cardReplay.data.ja_registrado===true&&cardReplay.data.valor_pago===1000);
  const older=await call(ids[0],key);add("Repetição anterior retorna financeiro atual sem novo Pix",older.status===200&&older.data.pagamento_id===payment.id&&older.data.valor_pago===1000&&older.data.saldo===0);
  const other=await call(ids[1],key,{file:false});add("Chave em outro pedido mantém registros separados",other.status===200&&other.data.ja_registrado!==true&&other.data.valor_pago===300);
  const payments=(await c.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows,rows=(await c.query("SELECT * FROM processos WHERE id=ANY($1::uuid[])",[ids])).rows;
  add("Persistência final tem dois pagamentos em A e um em B",payments.length===3&&payments.filter(p=>p.processo_id===ids[0]).length===2&&payments.filter(p=>p.processo_id===ids[1]).length===1&&rows.every(r=>Number(r.valor_pago)===(r.id===ids[0]?1000:300)&&Number(r.valor_entrada_acordado)===300));
  const extras=Number((await c.query("SELECT (SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_itens WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n);
  add("Sem aprovação, produção, eventos ou mensagens",extras===0&&rows.every(r=>r.origem===tag&&r.vendedor_id===session.userId&&r.cliente_id===customer&&r.status==="LAYOUT_APROVACAO"&&r.data_inicio_producao===null&&r.data_aprovacao_layout===null&&r.data_prevista_entrega===null));
  add("Automações permanecem desligadas ao concluir",await flags());
  if(!testes.every(t=>t.passou))return Response.json({ok:false,total:22,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigar. Nenhuma limpeza."});
  if(!own||!(await readFile(filePath)).equals(png)||payments.some(p=>p.registrado_por!==session.userId||p.observacao!==tag))throw Error("Limpeza fora do escopo próprio; fixture preservada");
  await c.query("BEGIN");tx=true;await c.query("SELECT id FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3 FOR UPDATE",[ids,tag,session.userId]);
  await unlink(filePath);let missing=false;try{await access(filePath)}catch(e:any){if(e.code!=="ENOENT")throw e;missing=true;}add("Comprovante fictício próprio removido",missing);
  await c.query("DELETE FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids]);await c.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3",[ids,tag,session.userId]);
  await c.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio API56' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer]);
  add("Pedidos, cliente e pagamentos fictícios removidos",Number((await c.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM clientes WHERE id=$2) n",[ids,customer])).rows[0].n)===0);
  await c.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:22,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Vinte e duas verificações chamando POST real, inclusive duas solicitações concorrentes com mesma chave e arquivo fictício. Proteção por pedido e chave; payload ou operador diferente é rejeitado. Clientes sem chave mantêm compatibilidade e não recebem esta garantia. Não identifica pagamentos bancários repetidos com chaves novas, não cobra cartão real e não simula perda de rede."});
 }catch(e){if(tx)await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,400),total:22,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dados fictícios preservados para investigação."},{status:500});}
 finally{try{await c.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]);}finally{c.release();}}
}
