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
 const tag="HOMOLOG_API58:"+session.userId,c=await db.connect(),ids:string[]=[],testes:{nome:string;passou:boolean}[]=[];let customer:string|undefined,tx=false;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const flags=async()=>{const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 try{
  await c.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);if(!await flags())throw Error("Automações devem permanecer desligadas");add("Três automações desligadas antes dos testes",true);
  if((await c.query("SELECT id FROM processos WHERE origem=$1",[tag])).rowCount)throw Error("Fixture anterior preservada; investigar antes de repetir");
  await c.query("BEGIN");tx=true;customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio API58','Teste API58',true) RETURNING id")).rows[0].id;
  for(const name of ["A","B","C"])ids.push((await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,$3,$4,$4,'VENDA','LAYOUT_APROVACAO',1000,0,'PENDENTE',300,'PIX',true) RETURNING id",[customer,session.userId,"Teste API58 "+name,tag])).rows[0].id);
  await c.query("COMMIT");tx=false;
  const keys=Array.from({length:7},()=>randomUUID());
  const call=async(id:string,k:string,valor:string,forma="PIX")=>{
   const fd=new FormData();fd.set("solicitacao_id",k);fd.set("forma",forma);fd.set("valor",valor);fd.set("parcelas","3");fd.set("observacao",tag);
   fd.set("comprovante",new File([new Uint8Array(png)],"comprovante-ficticio-api58.png",{type:"image/png"}));
   const r=await pay(new Request("http://homologacao.test/pay",{method:"POST",body:fd}),{params:Promise.resolve({id})});return {status:r.status,data:await r.json()};
  };
  const records=async(id:string)=>(await c.query("SELECT * FROM pagamentos WHERE processo_id=$1",[id])).rows;
  const files=async(id:string)=>{const dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","comprovantes",id);try{return await readdir(dir)}catch(e:any){if(e.code!=="ENOENT")throw e;return [] as string[];}};
  const over=await Promise.all([call(ids[0],keys[0],"700"),call(ids[0],keys[1],"700")]);
  add("Pix concorrentes excedentes: um sucesso e uma rejeição",over.filter(r=>r.status===200&&r.data.ok===true).length===1&&over.filter(r=>r.status===400&&r.data.ok===false).length===1);
  const ar=await records(ids[0]);
  add("Excesso mantém um Pix de 700 e somente a chave vencedora",ar.length===1&&Number(ar[0].valor)===700&&keys.slice(0,2).includes(ar[0].solicitacao_id));
  add("Solicitação excedente não deixa PNG órfão",(await files(ids[0])).length===1);
  const loser=over[0].status===400?keys[0]:keys[1];const again=await call(ids[0],loser,"700");
  add("Repetição da solicitação rejeitada continua sem pagamento",again.status===400&&(await records(ids[0])).length===1);
  add("Repetição rejeitada mantém um único arquivo",(await files(ids[0])).length===1);
  const remainder=await call(ids[0],keys[2],"300");
  add("Nova operação aceita somente saldo restante de 300",remainder.status===200&&remainder.data.valor_pago===1000&&remainder.data.saldo===0);
  add("Pedido A fica quitado com dois pagamentos e dois arquivos",(await records(ids[0])).length===2&&(await files(ids[0])).length===2);
  const fit=await Promise.all([call(ids[1],keys[3],"300"),call(ids[1],keys[4],"700")]);
  add("Pix concorrentes que cabem no saldo têm dois sucessos",fit.every(r=>r.status===200&&r.data.ok===true));
  const br=await records(ids[1]);
  add("Pedido B mantém razão de 1000 com duas chaves diferentes",br.length===2&&br.reduce((s,p)=>s+Number(p.valor),0)===1000&&new Set(br.map(p=>p.solicitacao_id)).size===2&&br.every(p=>keys.slice(3,5).includes(p.solicitacao_id)));
  add("Pedido B preserva exatamente dois arquivos",(await files(ids[1])).length===2);
  const cards=await Promise.all([call(ids[2],keys[5],"0","CARTAO"),call(ids[2],keys[6],"0","CARTAO")]);
  add("Cartões concorrentes: um registro e uma rejeição de quitado",cards.filter(r=>r.status===200).length===1&&cards.filter(r=>r.status===400).length===1);
  const cr=await records(ids[2]);
  add("Pedido C tem um cartão de 1000 em três parcelas",cr.length===1&&Number(cr[0].valor)===1000&&cr[0].forma==="CARTAO"&&Number(cr[0].parcelas)===3&&keys.slice(5).includes(cr[0].solicitacao_id));
  add("Cartão rejeitado não deixa arquivo órfão",(await files(ids[2])).length===1);
  const payments=(await c.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows,rows=(await c.query("SELECT * FROM processos WHERE id=ANY($1::uuid[])",[ids])).rows;
  add("Cinco registros reconciliam três pedidos quitados",payments.length===5&&payments.reduce((s,p)=>s+Number(p.valor),0)===3000&&rows.length===3&&rows.every(r=>Number(r.valor_pago)===1000&&Number(r.valor_total)===1000&&r.status_financeiro==="PAGO"&&Number(r.valor_entrada_acordado)===300));
  const extras=Number((await c.query("SELECT (SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_itens WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n);
  add("Sem aprovação, produção, eventos ou mensagens",extras===0&&rows.every(r=>r.origem===tag&&r.vendedor_id===session.userId&&r.cliente_id===customer&&r.status==="LAYOUT_APROVACAO"&&r.data_inicio_producao===null&&r.data_aprovacao_layout===null&&r.data_prevista_entrega===null));
  add("Automações permanecem desligadas ao concluir",await flags());
  if(!testes.every(t=>t.passou))return Response.json({ok:false,total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixtures preservadas para investigação; nenhuma limpeza."});
  await c.query("BEGIN");tx=true;const locked=await c.query("SELECT id FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3 FOR UPDATE",[ids,tag,session.userId]);
  if(locked.rowCount!==3)throw Error("Escopo de limpeza divergente");
  const finalPayments=(await c.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows;
  if(finalPayments.length!==payments.length||finalPayments.some(p=>p.registrado_por!==session.userId||p.observacao!==tag||!payments.some(original=>original.id===p.id&&original.comprovante_path===p.comprovante_path)))throw Error("Pagamento fora do escopo próprio");
  const ownPaths:string[]=[];
  for(const p of finalPayments){const fp=path.resolve(p.comprovante_path),dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","comprovantes",p.processo_id);if(path.dirname(fp)!==dir||!/^[0-9a-f-]{36}\.png$/i.test(path.basename(fp))||!(await readFile(fp)).equals(png))throw Error("Arquivo fora do escopo próprio");ownPaths.push(fp);}
  for(const fp of ownPaths)await unlink(fp);
  let removed=0;for(const fp of ownPaths){try{await access(fp)}catch(e:any){if(e.code!=="ENOENT")throw e;removed++;}}
  add("Cinco PNGs fictícios próprios removidos",removed===5);
  await c.query("DELETE FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids]);await c.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3",[ids,tag,session.userId]);
  await c.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio API58' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer]);
  add("Pedidos, cliente e pagamentos fictícios removidos",Number((await c.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM clientes WHERE id=$2) n",[ids,customer])).rows[0].n)===0);
  await c.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dezenove verificações do POST real com chaves distintas: Pix excedentes, Pix que cabem no saldo e cartões concorrentes, razão financeiro e arquivos próprios. Não cobra banco/cartão externo, confirma recebimento, inicia produção ou simula transporte de rede."});
 }catch(e){if(tx)await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,400),total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dados fictícios preservados para investigação."},{status:500});}
 finally{try{await c.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]);}finally{c.release();}}
}
