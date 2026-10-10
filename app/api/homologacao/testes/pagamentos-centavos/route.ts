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
 const tag="HOMOLOG_API59:"+session.userId,c=await db.connect(),ids:string[]=[],testes:{nome:string;passou:boolean}[]=[];let customer:string|undefined,tx=false;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const flags=async()=>{const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 try{
  await c.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);if(!await flags())throw Error("Automações devem permanecer desligadas");add("Três automações desligadas antes dos testes",true);
  if((await c.query("SELECT id FROM processos WHERE origem=$1",[tag])).rowCount)throw Error("Fixture anterior preservada; investigar antes de repetir");
  await c.query("BEGIN");tx=true;customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio API59','Teste API59',true) RETURNING id")).rows[0].id;
  for(const name of ["A"])ids.push((await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,$3,$4,$4,'VENDA','LAYOUT_APROVACAO',1,0,'PENDENTE',0.30,'PIX',true) RETURNING id",[customer,session.userId,"Teste API59 "+name,tag])).rows[0].id);
  await c.query("COMMIT");tx=false;
  const keys=[randomUUID(),randomUUID(),randomUUID()];
  const call=async(k:string,valor:string,file=false)=>{
   const fd=new FormData();fd.set("solicitacao_id",k);fd.set("forma","PIX");fd.set("valor",valor);fd.set("observacao",tag);
   if(file)fd.set("comprovante",new File([new Uint8Array(png)],"comprovante-ficticio-api59.png",{type:"image/png"}));
   const r=await pay(new Request("http://homologacao.test/pay",{method:"POST",body:fd}),{params:Promise.resolve({id:ids[0]})});return {status:r.status,data:await r.json()};
  };
  for(const value of ["0.0000000001","0.001","0.005","0.009","1.004","NaN","Infinity","0","-1"]){const r=await call(randomUUID(),value,true);add("Pix inválido "+value+" rejeitado antes da gravação",r.status===400&&r.data.ok===false);}
  let files:string[]=[];try{files=await readdir(path.resolve(process.env.UPLOAD_DIR||"/data/uploads","comprovantes",ids[0]));}catch(e:any){if(e.code!=="ENOENT")throw e;}
  const initial=(await c.query("SELECT * FROM processos WHERE id=$1",[ids[0]])).rows[0];
  add("Nove rejeições preservam financeiro zero e nenhum arquivo",Number((await c.query("SELECT count(*) n FROM pagamentos WHERE processo_id=$1",[ids[0]])).rows[0].n)===0&&Number(initial.valor_pago)===0&&initial.status_financeiro==="PENDENTE"&&files.length===0);
  const cent=await call(keys[0],"0.01");add("Um centavo válido é aceito",cent.status===200&&cent.data.valor_pago===0.01&&cent.data.saldo===0.99);
  const replay=await call(keys[0],"0.010");add("Centavo equivalente repetido não duplica",replay.status===200&&replay.data.ja_registrado===true&&Number((await c.query("SELECT count(*) n FROM pagamentos WHERE processo_id=$1",[ids[0]])).rows[0].n)===1);
  const partial=await call(keys[1],"0.29");add("Vinte e nove centavos preservam entrada parcial de trinta",partial.status===200&&Math.abs(partial.data.valor_pago-0.30)<1e-9&&partial.data.status_financeiro==="PARCIAL");
  const final=await call(keys[2],"0.70");add("Setenta centavos quitam o saldo sem diferença",final.status===200&&final.data.valor_pago===1&&final.data.saldo===0&&final.data.status_financeiro==="PAGO");
  const payments=(await c.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows,rows=(await c.query("SELECT * FROM processos WHERE id=ANY($1::uuid[])",[ids])).rows;
  add("Razão e resumo correspondem a três pagamentos válidos",payments.length===3&&Math.abs(payments.reduce((sum,p)=>sum+Number(p.valor),0)-1)<1e-9&&payments.every(p=>p.registrado_por===session.userId&&p.observacao===tag&&keys.includes(p.solicitacao_id)&&p.comprovante_path===null)&&rows.length===1&&Number(rows[0].valor_total)===1&&Number(rows[0].valor_pago)===1&&rows[0].status_financeiro==="PAGO"&&Number(rows[0].valor_entrada_acordado)===0.30);
  const extras=Number((await c.query("SELECT (SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_itens WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n);
  add("Sem aprovação, produção, eventos ou mensagens",extras===0&&rows.every(r=>r.origem===tag&&r.vendedor_id===session.userId&&r.cliente_id===customer&&r.status==="LAYOUT_APROVACAO"&&r.data_inicio_producao===null&&r.data_aprovacao_layout===null&&r.data_prevista_entrega===null));
  add("Automações permanecem desligadas ao concluir",await flags());
  if(!testes.every(t=>t.passou))return Response.json({ok:false,total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigação; nenhuma limpeza."});
  await c.query("BEGIN");tx=true;const locked=await c.query("SELECT id FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3 FOR UPDATE",[ids,tag,session.userId]);if(locked.rowCount!==1)throw Error("Escopo de limpeza divergente");
  const latest=(await c.query("SELECT * FROM pagamentos WHERE processo_id=$1",[ids[0]])).rows;if(latest.length!==3||latest.some(p=>p.registrado_por!==session.userId||p.observacao!==tag||p.comprovante_path!==null||!payments.some(original=>original.id===p.id)))throw Error("Pagamentos fora do escopo próprio");
  await c.query("DELETE FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids]);await c.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3",[ids,tag,session.userId]);
  await c.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio API59' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer]);
  add("Pedidos, cliente e pagamentos fictícios removidos",Number((await c.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM clientes WHERE id=$2) n",[ids,customer])).rows[0].n)===0);
  await c.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dezenove verificações do POST real: valores inválidos com PNG fictício sem gravação, três Pix manuais em centavos, repetição equivalente, reconciliação e limpeza própria. Sem recebimento bancário, produção ou mensagens."});
 }catch(e){if(tx)await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,400),total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dados fictícios preservados para investigação."},{status:500});}
 finally{try{await c.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]);}finally{c.release();}}
}
