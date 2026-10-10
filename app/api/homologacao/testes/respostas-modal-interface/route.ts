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
 const tags=["HOMOLOG_UI52_A:"+session.userId,"HOMOLOG_UI52_B:"+session.userId],client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tags[0]]);
  const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let rows=(await client.query("SELECT * FROM processos WHERE origem=ANY($1::text[]) AND vendedor_id=$2 FOR UPDATE",[tags,session.userId])).rows;
  if(rows.length>2||tags.some(tag=>rows.filter(r=>r.origem===tag).length>1))throw Error("Fixture duplicada");
  if(acao==="preparar"){
   for(let n=0;n<2;n++)if(!rows.some(r=>r.origem===tags[n])){
    const label=n===0?"A":"B",c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES($1,$2,true) RETURNING id",["Cliente Ficticio UI52 "+label,"Teste UI52 "+label])).rows[0];
    const p=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,$3,$4,$4,'VENDA','LAYOUT_APROVACAO',1000,0,'PENDENTE',300,'PIX',true) RETURNING *",[c.id,session.userId,"Teste UI52 "+label,tags[n]])).rows[0];rows.push(p);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI52','Fixture própria de resposta atrasada',$2,$3)",[p.id,session.userId,{numeroOriginal:p.numero}]);
   }
   await client.query("COMMIT");tx=false;return Response.json({ok:true,limite:"A tem atraso controlado de cinco segundos nos detalhes e na resposta de aprovação. Abra A, registre Pix 300 com HOMOLOG_UI52_PAGAMENTO, feche ao aparecer Carregando e abra B: pagamento zero. Reabra A, anexe layout-ficticio-ui42.png como Layout com HOMOLOG_UI52_ANEXO; feche durante a recarga e abra B: sem arquivos. Reabra A e aprove layout; feche durante Salvando e abra B: não aprovado. Confira cada tela B depois da resposta tardia; depois verifique/limpe. Sem produção ou mensagens.",pedidos:rows.map(r=>({numero:r.numero,equipe:r.equipe_empresa}))});
  }
  const a=rows.find(r=>r.origem===tags[0]),b=rows.find(r=>r.origem===tags[1]);if(!a||!b)throw Error("Prepare primeiro A e B");
  const ids=[a.id,b.id],cs=(await client.query("SELECT * FROM clientes WHERE id=ANY($1::uuid[])",[[a.cliente_id,b.cliente_id]])).rows;
  const payments=(await client.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows;
  const anexos=(await client.query("SELECT * FROM processo_anexos WHERE processo_id=ANY($1::uuid[])",[ids])).rows;
  const h=(await client.query("SELECT * FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids])).rows;
  const ap=payments.filter(p=>p.processo_id===a.id),bp=payments.filter(p=>p.processo_id===b.id),aa=anexos.filter(x=>x.processo_id===a.id),ba=anexos.filter(x=>x.processo_id===b.id),file=aa[0];
  const metadata=aa.length===1&&file.nome_arquivo==="layout-ficticio-ui42.png"&&file.mime_type==="image/png"&&file.categoria==="LAYOUT"&&file.observacao==="HOMOLOG_UI52_ANEXO"&&file.enviado_por===session.userId;
  const dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","processos",a.id),filePath=file?path.resolve(file.arquivo_path):"";
  const own=metadata&&path.dirname(filePath)===dir&&/^[0-9a-f-]{36}\.png$/i.test(path.basename(filePath));
  const hash=own?createHash("sha256").update(await readFile(filePath)).digest("hex"):"";
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  add("Automações desligadas e nenhum histórico WhatsApp",off&&!h.some(x=>x.tipo_evento==="WHATSAPP"));
  add("Pedido A mantém cliente e equipe próprios",a.equipe_empresa==="Teste UI52 A"&&cs.some(c=>c.id===a.cliente_id&&c.nome==="Cliente Ficticio UI52 A"));
  add("Pedido B mantém cliente e equipe próprios",b.equipe_empresa==="Teste UI52 B"&&cs.some(c=>c.id===b.cliente_id&&c.nome==="Cliente Ficticio UI52 B"));
  add("Ambas as numerações originais preservadas",rows.every(r=>String(r.numero)===String(h.find(x=>x.processo_id===r.id&&x.tipo_evento==="HOMOLOG_UI52")?.dados_novos?.numeroOriginal)));
  add("A registra somente entrada 30% e financeiro PARCIAL",Number(a.valor_total)===1000&&Number(a.valor_pago)===300&&Number(a.valor_entrada_acordado)===300&&a.status_financeiro==="PARCIAL");
  add("B permanece com pagamento zero e PENDENTE",Number(b.valor_total)===1000&&Number(b.valor_pago)===0&&Number(b.valor_entrada_acordado)===300&&b.status_financeiro==="PENDENTE");
  add("Um pagamento manual de A com origem e operador corretos",ap.length===1&&Number(ap[0].valor)===300&&ap[0].forma==="PIX"&&ap[0].observacao==="HOMOLOG_UI52_PAGAMENTO"&&ap[0].registrado_por===session.userId&&!ap[0].comprovante_path);
  add("Nenhum pagamento transferido para B",bp.length===0);
  add("Um anexo próprio de A com metadados corretos",metadata);
  add("Nenhum anexo transferido para B",ba.length===0);
  add("Arquivo fictício íntegro no diretório exclusivo de A",own&&hash==="66c5148250add5262bab1985630ac5b7afa2c0107606309976d80d94059ea7f8");
  const approvals=h.filter(x=>x.processo_id===a.id&&x.tipo_evento==="APROVACAO_LAYOUT");
  add("A tem uma aprovação manual com data e operador",Boolean(a.data_aprovacao_layout)&&a.layout_aprovado_por===session.userId&&approvals.length===1&&approvals[0].usuario_id===session.userId&&new Date(approvals[0].dados_novos?.data_aprovacao_layout).getTime()===new Date(a.data_aprovacao_layout).getTime());
  add("B não recebe aprovação tardia de A",b.data_aprovacao_layout===null&&!h.some(x=>x.processo_id===b.id&&x.tipo_evento==="APROVACAO_LAYOUT"));
  add("Nenhum pedido iniciou produção ou mudou de status",rows.every(r=>r.fase==="VENDA"&&r.status==="LAYOUT_APROVACAO"&&r.data_inicio_producao===null&&r.data_prevista_entrega===null));
  add("Nenhum evento de entrega criado",Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[ids])).rows[0].n)===0);
  if(!testes.every(t=>t.passou)){await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:18,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixtures preservadas para investigação. O relatório de banco não comprova os cliques e observações de respostas tardias."});}
  await unlink(filePath);let missing=false;try{await access(filePath)}catch(e:any){if(e.code!=="ENOENT")throw e;missing=true;}add("Arquivo fictício de A removido",missing);
  await client.query("DELETE FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids]);await client.query("DELETE FROM processo_anexos WHERE processo_id=ANY($1::uuid[])",[ids]);await client.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);await client.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids]);await client.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=ANY($2::text[]) AND vendedor_id=$3",[ids,tags,session.userId]);
  add("Dois pedidos e registros próprios removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n)===0);
  await client.query("DELETE FROM clientes WHERE id=ANY($1::uuid[]) AND nome IN ('Cliente Ficticio UI52 A','Cliente Ficticio UI52 B') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id)",[[a.cliente_id,b.cliente_id]]);
  add("Dois clientes fictícios removidos",Number((await client.query("SELECT count(*) n FROM clientes WHERE id=ANY($1::uuid[])",[[a.cliente_id,b.cliente_id]])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:18,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Dezoito verificações de persistência, isolamento e limpeza. Exige observar no navegador que B permanece intacto após cada resposta atrasada de A; o banco sozinho não prova isolamento de estado visual. Sem produção ou mensagens."});
 }catch(e){if(tx)await client.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{client.release();}
}
