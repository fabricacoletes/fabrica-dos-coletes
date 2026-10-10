import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {readFile,unlink,access} from "fs/promises";
import {createHash} from "crypto";
import path from "path";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI54:"+session.userId,c=await db.connect();let tx=false;
 try{
  await c.query("BEGIN");tx=true;await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  const rows=(await c.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;if(rows.length>1)throw Error("Fixture duplicada");let p=rows[0];
  if(acao==="preparar"){
   if(!p){const cliente=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio UI54','Teste UI54',true) RETURNING id")).rows[0];
    p=(await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'Teste UI54',$3,$3,'VENDA','LAYOUT_APROVACAO',1000,0,'PENDENTE',300,'PIX',true) RETURNING *",[cliente.id,session.userId,tag])).rows[0];
    await c.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI54','Fixture própria de recuperação de resposta POST',$2,$3)",[p.id,session.userId,{numeroOriginal:p.numero}]);
   }
   await c.query("COMMIT");tx=false;return Response.json({ok:true,limite:"Em Teste UI54 registre manualmente Pix 300 com HOMOLOG_UI54_PAGAMENTO, sem comprovante. Observe erro sem formulário e clique Tentar novamente: pago 300, saldo 700, um pagamento. Depois anexe layout-ficticio-ui42.png como Layout com HOMOLOG_UI54_ANEXO. Observe novo erro e recupere: um anexo. Aprove layout manualmente, observe erro e recupere: layout aprovado. Não repita as gravações nem inicie produção. Volte para dezessete verificações e limpeza.",pedidos:[{numero:p.numero,equipe:p.equipe_empresa}]});
  }
  if(!p)throw Error("Prepare primeiro UI54");
  const cliente=(await c.query("SELECT * FROM clientes WHERE id=$1",[p.cliente_id])).rows[0],payments=(await c.query("SELECT * FROM pagamentos WHERE processo_id=$1",[p.id])).rows,files=(await c.query("SELECT * FROM processo_anexos WHERE processo_id=$1",[p.id])).rows,h=(await c.query("SELECT * FROM processo_historico WHERE processo_id=$1",[p.id])).rows,file=files[0];
  const metadata=files.length===1&&file.nome_arquivo==="layout-ficticio-ui42.png"&&file.mime_type==="image/png"&&file.categoria==="LAYOUT"&&file.observacao==="HOMOLOG_UI54_ANEXO"&&file.enviado_por===session.userId;
  const dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","processos",p.id),filePath=file?path.resolve(file.arquivo_path):"";
  const own=metadata&&path.dirname(filePath)===dir&&/^[0-9a-f-]{36}\.png$/i.test(path.basename(filePath)),hash=own?createHash("sha256").update(await readFile(filePath)).digest("hex"):"";
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  add("Automações desligadas e nenhum histórico WhatsApp",off&&!h.some(x=>x.tipo_evento==="WHATSAPP"));
  add("Cliente e equipe fictícios próprios preservados",cliente?.nome==="Cliente Ficticio UI54"&&p.equipe_empresa==="Teste UI54"&&!cliente.whatsapp&&!cliente.telefone);
  add("Numeração original preservada",String(p.numero)===String(h.find(x=>x.tipo_evento==="HOMOLOG_UI54")?.dados_novos?.numeroOriginal));
  add("Entrada negociada de 30% e resumo financeiro corretos",Number(p.valor_total)===1000&&Number(p.valor_pago)===300&&Number(p.valor_entrada_acordado)===300&&p.status_financeiro==="PARCIAL");
  add("Um único pagamento manual após recuperar resposta POST",payments.length===1&&Number(payments[0].valor)===300&&payments[0].forma==="PIX"&&payments[0].observacao==="HOMOLOG_UI54_PAGAMENTO"&&payments[0].registrado_por===session.userId);
  add("Pagamento não foi criado por interpretação de imagem",payments.length===1&&!payments[0].comprovante_path&&!payments[0].comprovante_nome);
  add("Um único anexo após recuperar resposta POST",metadata);
  add("Arquivo fictício íntegro e no diretório próprio",own&&hash==="66c5148250add5262bab1985630ac5b7afa2c0107606309976d80d94059ea7f8");
  for(const tipo of ["PAGAMENTO","ANEXO","APROVACAO"]){const marks=h.filter(x=>x.tipo_evento==="HOMOLOG_FALHA_UI54_"+tipo);const record=tipo==="PAGAMENTO"?payments[0]:tipo==="ANEXO"?file:h.find(x=>x.tipo_evento==="APROVACAO_LAYOUT");add("Uma falha de resposta POST após gravação de "+tipo.toLowerCase(),marks.length===1&&marks[0].usuario_id===session.userId&&Boolean(record)&&new Date(marks[0].criado_em).getTime()>=new Date(record.criado_em).getTime());}
  add("Sem produção ou mudança de status",p.data_inicio_producao===null&&p.data_prevista_entrega===null&&p.fase==="VENDA"&&p.status==="LAYOUT_APROVACAO");
  const approvals=h.filter(x=>x.tipo_evento==="APROVACAO_LAYOUT");add("Uma aprovação manual com data e operador corretos",Boolean(p.data_aprovacao_layout)&&p.layout_aprovado_por===session.userId&&approvals.length===1&&approvals[0].usuario_id===session.userId&&new Date(approvals[0].dados_novos?.data_aprovacao_layout).getTime()===new Date(p.data_aprovacao_layout).getTime());
  add("Nenhum item ou evento operacional criado",Number((await c.query("SELECT (SELECT count(*) FROM eventos_calendario WHERE processo_id=$1)+(SELECT count(*) FROM processo_itens WHERE processo_id=$1) n",[p.id])).rows[0].n)===0);
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");tx=false;return Response.json({ok:false,total:17,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigação; observe também os estados de erro e recuperação no navegador."});}
  await unlink(filePath);let missing=false;try{await access(filePath)}catch(e:any){if(e.code!=="ENOENT")throw e;missing=true;}add("Arquivo fictício removido",missing);
  await c.query("DELETE FROM pagamentos WHERE processo_id=$1",[p.id]);await c.query("DELETE FROM processo_anexos WHERE processo_id=$1",[p.id]);await c.query("DELETE FROM processo_historico WHERE processo_id=$1",[p.id]);await c.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[p.id,tag,session.userId]);
  add("Pedido e registros próprios removidos",Number((await c.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM processo_anexos WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1) n",[p.id])).rows[0].n)===0);
  await c.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio UI54' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id)",[p.cliente_id]);add("Cliente fictício removido",Number((await c.query("SELECT count(*) n FROM clientes WHERE id=$1",[p.cliente_id])).rows[0].n)===0);
  await c.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:17,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dezessete verificações de persistência, falha controlada única e limpeza. Exige observar erro sem formulário e recuperação no navegador. Simula HTTP 503 após gravação; não comprova interrupção real de transporte nem confirmação bancária. A falha é HTTP 503 do POST depois do commit, com recuperação pela leitura."});
 }catch(e){if(tx)await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{c.release();}
}
