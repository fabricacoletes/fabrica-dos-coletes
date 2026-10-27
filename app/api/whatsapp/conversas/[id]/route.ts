import {notificarMaterialEmLoja} from "@/lib/material-em-loja-notification";
import {calcularDataPrevistaEntrega} from "@/lib/prazo";
import {ETAPAS} from "@/lib/whatsapp-label-flow";
import {reiniciarContextoIa} from "@/lib/whatsapp-flow-experimental-state";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import {ensureWhatsappOwnershipSchema} from "@/lib/whatsapp-ownership";
import {retomarConversaIA} from "@/lib/whatsapp-resume";
import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { garantirClienteWhatsapp } from "@/lib/whatsapp-customer-flow";
import { normalizarNomeCadastro } from "@/lib/commercial-name";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { aprovarLayoutEIniciarProducao } from "@/lib/production-start";

export async function GET(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await Promise.all([ensureWhatsappInboxSchema(),ensureClientPhotoSchema(),ensureCommercialNamesNormalized()]);

  await ensureWhatsappOwnershipSchema();
  const {id}=await context.params;

  // Limpa avisos antigos já superados. Se um problema real voltar a ocorrer,
  // o webhook grava novamente o erro atual na própria conversa.
  await db.query(`
    UPDATE whatsapp_threads
       SET erro_ia=NULL,
           atualizado_em=now()
     WHERE id=$1
       AND erro_ia IS NOT NULL
       AND (
         erro_ia ILIKE '%rate limit%'
         OR erro_ia ILIKE '%requests per day%'
         OR erro_ia='Unexpected end of JSON input'
         OR erro_ia ILIKE '%resposta vazia%'
         OR erro_ia ILIKE '%formato inválido%'
       )
  `,[id]).catch(()=>{});

  const base=await db.query("SELECT id,wa_id,nome,cliente_id FROM whatsapp_threads WHERE id=$1",[id]);
  if(!base.rowCount)return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});
  if(!base.rows[0].cliente_id){
    await garantirClienteWhatsapp({waId:base.rows[0].wa_id,nome:base.rows[0].nome,threadId:id});
  }

  const [thread,msgs]=await Promise.all([
    db.query(`
      SELECT
        t.*,vr.nome AS responsavel_nome,
        c.nome AS cliente_nome,c.whatsapp,c.telefone,c.email,c.foto_url,
        p.numero AS processo_numero,
      p.fase AS processo_fase,COALESCE(p.equipe_empresa,c.equipe_empresa) AS equipe_empresa,p.status AS processo_status,
        p.status_financeiro,p.valor_total,p.valor_pago,p.data_prevista_entrega,
        v.nome AS vendedor_nome,
        COALESCE((
          SELECT json_agg(json_build_object('id',e.id,'nome',e.nome,'cor',e.cor) ORDER BY e.nome)
          FROM whatsapp_thread_etiquetas wte
          JOIN whatsapp_etiquetas e ON e.id=wte.etiqueta_id
          WHERE wte.thread_id=t.id AND e.ativo=true
        ),'[]'::json) AS etiquetas
      FROM whatsapp_threads t
      LEFT JOIN vendedores vr ON vr.id=t.responsavel_id
      LEFT JOIN clientes c ON c.id=t.cliente_id
      LEFT JOIN processos p ON p.id=t.processo_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
      WHERE t.id=$1
    `,[id]),
    db.query(`
      SELECT *
      FROM (
        SELECT
          m.id,
          m.direcao,
          m.tipo,
          m.texto,
          m.media_path,
          m.mime_type,
          m.nome_arquivo,
          m.status,
          m.criado_em,
          m.enviado_por,
          m.editado_em,
          COALESCE(m.enviado_por_nome,v.nome) AS enviado_por_nome,
          CASE
            WHEN m.direcao='ENTRADA' THEN 'CLIENTE'
            WHEN m.enviado_por IS NOT NULL THEN 'USUARIO'
            WHEN COALESCE(m.raw_json->>'origem','')='WHATSAPP_BUSINESS_APP' THEN 'WHATSAPP_BUSINESS_APP'
            ELSE 'IA'
          END AS origem
        FROM whatsapp_thread_mensagens m
        LEFT JOIN vendedores v ON v.id=m.enviado_por
        WHERE m.thread_id=$1
          AND m.excluido_em IS NULL
        ORDER BY m.criado_em DESC
        LIMIT 500
      ) ultimas
      ORDER BY criado_em ASC
    `,[id])
  ]);

  if(!thread.rowCount)return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});

  const markRead=new URL(request.url).searchParams.get("markRead")!=="0";
  if(markRead){
    await db.query("UPDATE whatsapp_threads SET nao_lidas=0 WHERE id=$1",[id]);
    thread.rows[0].nao_lidas=0;
  }

  const estadoIa=await db.query("SELECT bloco_atual,aguardando_cliente,reiniciado_em,versao_publicada_em,atualizado_em FROM whatsapp_fluxo_estados_experimentais WHERE thread_id=$1",[id]).catch(()=>({rows:[]}));
  return Response.json({conversa:thread.rows[0],mensagens:msgs.rows,estado_ia:estadoIa.rows[0]||null});
}

export async function PUT(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await Promise.all([ensureWhatsappInboxSchema(),ensureProcessLifecycleSchema()]);

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));

  if(body.reiniciar_contexto_ia===true){
    try{return Response.json(await reiniciarContextoIa(id));}
    catch(error:any){return Response.json({ok:false,erro:error?.message||"Não foi possível reiniciar o contexto."},{status:409});}
  }

  const client=await db.connect();
  let notificarProcesso:string|null=null;
  try{
    await client.query("BEGIN");

    if(typeof body.cliente_nome==="string"&&body.cliente_nome.trim()){
      const nome=normalizarNomeCadastro(body.cliente_nome);
      const atual=await client.query("SELECT cliente_id FROM whatsapp_threads WHERE id=$1",[id]);
      const clienteId=atual.rows[0]?.cliente_id;
      if(clienteId){
        await client.query("UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2",[nome,clienteId]);
      }
      await client.query("UPDATE whatsapp_threads SET nome=$1,atualizado_em=now() WHERE id=$2",[nome,id]);
    }

    await client.query(`
      UPDATE whatsapp_threads
         SET modo_atendimento=COALESCE($1,modo_atendimento),
             status_atendimento=COALESCE($2,status_atendimento),
             processo_id=COALESCE($3,processo_id),
             aguardando_humano=CASE WHEN $4::boolean IS NULL THEN aguardando_humano ELSE $4 END,
             motivo_humano=CASE WHEN $5::boolean THEN NULL ELSE COALESCE($6,motivo_humano) END,
             erro_ia=CASE WHEN $1='AGUARDANDO' AND $4::boolean=true AND erro_ia LIKE 'Fluxo publicado: Resposta sem conexão única na etapa atual:%' THEN NULL ELSE erro_ia END,
             atualizado_em=now()
       WHERE id=$7
    `,[
      body.modo_atendimento||null,
      body.status_atendimento||null,
      body.processo_id||null,
      typeof body.aguardando_humano==="boolean"?body.aguardando_humano:null,
      body.aguardando_humano===false,
      typeof body.motivo_humano==="string"?body.motivo_humano:null,
      id
    ]);

    // Ao devolver a conversa à IA, retirar apenas a etiqueta de fila humana.
    // Preservar todas as etiquetas comerciais e o histórico.
    if(body.modo_atendimento==="IA" && body.aguardando_humano===false){
      await client.query(`
        DELETE FROM whatsapp_thread_etiquetas wte
        USING whatsapp_etiquetas e
        WHERE wte.thread_id=$1
          AND wte.etiqueta_id=e.id
          AND e.nome='ATENDIMENTO HUMANIZADO'
      `,[id]);
    }

    if(body.modo_atendimento==="AGUARDANDO" && body.aguardando_humano===true){
      const etiqueta=await client.query("INSERT INTO whatsapp_etiquetas(nome,cor,ativo) VALUES('ATENDIMENTO HUMANIZADO','#64748B',true) ON CONFLICT (nome) DO UPDATE SET ativo=true RETURNING id");
      await client.query("INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,etiqueta.rows[0].id]);
    }

    if(body.marcar_nao_lida===true){
      await client.query(
        "UPDATE whatsapp_threads SET nao_lidas=GREATEST(COALESCE(nao_lidas,0),1),atualizado_em=now() WHERE id=$1",
        [id]
      );
    }

    if(Array.isArray(body.etiqueta_ids)){
      const anteriores=await client.query(`SELECT e.nome FROM whatsapp_thread_etiquetas w
        JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id WHERE w.thread_id=$1 FOR UPDATE OF w`,[id]);
      const nomesAnteriores=new Set(anteriores.rows.map((x:any)=>String(x.nome)));
      // Alterar etiquetas auxiliares não fixa a etapa comercial.
      await client.query(`
        UPDATE whatsapp_threads SET etapa_etiqueta_manual=true WHERE id=$1
        AND ARRAY(SELECT w.etiqueta_id::text FROM whatsapp_thread_etiquetas w
          JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id
          WHERE w.thread_id=$1 AND e.nome=ANY($3::text[]) ORDER BY w.etiqueta_id::text)
        IS DISTINCT FROM
        ARRAY(SELECT e.id::text FROM whatsapp_etiquetas e
          WHERE e.id::text=ANY($2::text[]) AND e.ativo=true AND e.nome=ANY($3::text[]) ORDER BY e.id::text)
      `,[id,body.etiqueta_ids,ETAPAS]);
      await client.query("DELETE FROM whatsapp_thread_etiquetas WHERE thread_id=$1",[id]);
      for(const etiquetaId of body.etiqueta_ids){
        await client.query(`
          INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
          SELECT $1,$2
          WHERE EXISTS (SELECT 1 FROM whatsapp_etiquetas WHERE id=$2 AND ativo=true)
          ON CONFLICT DO NOTHING
        `,[id,etiquetaId]);
      }

      const selecionadas=await client.query(`
        SELECT e.nome
        FROM whatsapp_thread_etiquetas wte
        JOIN whatsapp_etiquetas e ON e.id=wte.etiqueta_id
        WHERE wte.thread_id=$1 AND e.ativo=true
      `,[id]);
      const normalizarEtiqueta=(v:any)=>String(v??"")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g,"")
        .trim()
        .toUpperCase();
      const nomes=selecionadas.rows.map((x:any)=>String(x.nome));
      if(nomes.some((nome:string)=>normalizarEtiqueta(nome)==="ATENDIMENTO HUMANIZADO")) {
        await client.query(`UPDATE whatsapp_threads SET modo_atendimento='AGUARDANDO',
          aguardando_humano=true,status_atendimento='AGUARDANDO_HUMANO',
          motivo_humano='Atendimento humanizado selecionado',atualizado_em=now() WHERE id=$1`,[id]);
      }
      if(nomes.includes("LAYOUT EM DESENVOLVIMENTO")&&!nomesAnteriores.has("LAYOUT EM DESENVOLVIMENTO")) {
        const p=await client.query(`SELECT p.id,p.numero,p.cliente_id,p.equipe_empresa,c.nome
          FROM whatsapp_threads t JOIN processos p ON p.id=t.processo_id AND p.fase='VENDA' AND p.ativo=true
          LEFT JOIN clientes c ON c.id=p.cliente_id WHERE t.id=$1 FOR UPDATE OF p`,[id]);
        if(!p.rowCount)throw new Error("Vincule uma venda aprovada antes de iniciar o layout.");
        const pedido=p.rows[0];
        const agora=new Date();
        const diaPrazo=calcularDataPrevistaEntrega(new Date(agora.getTime()+24*60*60*1000),2);
        if(!diaPrazo)throw new Error("Não foi possível calcular o prazo do layout.");
        const horaBahia=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Bahia",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(agora);
        const prazo=new Date(diaPrazo+"T"+horaBahia+"-03:00").toISOString();
        const titulo="ENTREGA DE LAYOUT - "+(String(pedido.equipe_empresa||"").trim()||pedido.nome||"Cliente")+" #"+pedido.numero;
        const existente=await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem='ENTREGA_LAYOUT_ETIQUETA' AND ativo=true LIMIT 1",[pedido.id]);
        if(!existente.rowCount)await client.query(`INSERT INTO eventos_calendario
          (titulo,tipo,data_inicio,descricao,cliente_id,processo_id,origem,concluido,ativo)
          VALUES($1,'ENTREGA',$2,$3,$4,$5,'ENTREGA_LAYOUT_ETIQUETA',false,true)`,
          [titulo,prazo,"Prazo de dois dias úteis para entrega do layout.",pedido.cliente_id,pedido.id]);
      }
      if(nomes.includes("NA LOJA PARA RETIRADA")&&!nomesAnteriores.has("NA LOJA PARA RETIRADA")) {
        const pedido=await client.query("SELECT processo_id FROM whatsapp_threads WHERE id=$1",[id]);
        if(!pedido.rows[0]?.processo_id)throw new Error("Vincule uma venda antes de avisar que o material está pronto.");
        notificarProcesso=String(pedido.rows[0].processo_id);
        await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true",[notificarProcesso]);
      }
      if(nomes.includes("MATERIAL ENTREGUE")&&!nomesAnteriores.has("MATERIAL ENTREGUE")) {
        const p=await client.query(`SELECT p.id,p.status,p.valor_total,p.valor_pago,
          (SELECT COALESCE(SUM(valor),0) FROM pagamentos WHERE processo_id=p.id) AS recebido
          FROM whatsapp_threads t JOIN processos p ON p.id=t.processo_id
          WHERE t.id=$1 AND p.fase='VENDA' AND p.ativo=true FOR UPDATE OF p`,[id]);
        if(!p.rowCount)throw new Error("Vincule uma venda antes de marcar material entregue.");
        const pedido=p.rows[0];
        if(pedido.status==="CANCELADA")throw new Error("Pedido cancelado não pode ser concluído.");
        if(Math.abs(Number(pedido.recebido)-Number(pedido.valor_pago))>0.005 ||
           Number(pedido.valor_total)<=0 || Number(pedido.recebido)+0.005<Number(pedido.valor_total))
          throw new Error("Confira a quitação integral antes de concluir a entrega.");
        if(pedido.status!=="ENTREGUE"){
          await client.query("UPDATE processos SET status='ENTREGUE',atualizado_em=now() WHERE id=$1",[pedido.id]);
          await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
            VALUES($1,'STATUS','Material entregue pela etiqueta do WhatsApp',$2,$3,$4)`,
            [pedido.id,session.userId,{status:pedido.status},{status:"ENTREGUE"}]);
          await client.query("UPDATE eventos_calendario SET concluido=true,atualizado_em=now() WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true",[pedido.id]);
        }
      }
      if(nomes.some((nome:string)=>normalizarEtiqueta(nome)==="EM PRODUCAO")){
        const t=await client.query("SELECT processo_id FROM whatsapp_threads WHERE id=$1 FOR UPDATE",[id]);
        const processoId=t.rows[0]?.processo_id;
        if(!processoId)throw new Error("Vincule uma venda a esta conversa antes de colocá-la em produção.");
        await aprovarLayoutEIniciarProducao(client,processoId,session.userId);
        if(!nomesAnteriores.has("EM PRODUÇÃO"))await client.query("UPDATE eventos_calendario SET ativo=false,atualizado_em=now() WHERE processo_id=$1 AND origem='ENTREGA_LAYOUT_ETIQUETA' AND ativo=true",[processoId]);
        const p=await client.query(`SELECT p.numero,p.cliente_id,p.equipe_empresa,p.data_prevista_entrega,c.nome
          FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id WHERE p.id=$1`,[processoId]);
        const pedido=p.rows[0];
        const evento=await client.query("SELECT id FROM eventos_calendario WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true LIMIT 1",[processoId]);
        if(!evento.rowCount && pedido?.data_prevista_entrega)await client.query(`INSERT INTO eventos_calendario
          (titulo,tipo,data_inicio,cliente_id,processo_id,origem,concluido,ativo)
          VALUES($1,'ENTREGA',$2,$3,$4,'ENTREGA_AUTOMATICA',false,true)`,
          ["ENTREGA DE MATERIAL - "+(String(pedido.equipe_empresa||"").trim()||pedido.nome||"Cliente")+" #"+pedido.numero,pedido.data_prevista_entrega,pedido.cliente_id,processoId]);
      }
    }

    await client.query("COMMIT");
    const retomada=body.modo_atendimento==="IA"&&body.retomar_historico===true
      ?await retomarConversaIA(id):null;
    const aviso_material=notificarProcesso?await notificarMaterialEmLoja(notificarProcesso,session.userId,session.nome,id).catch((e:any)=>({ok:false,error:e?.message||"Falha ao enviar aviso."})):null;
    return Response.json({ok:true,retomada,aviso_material});
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({
      ok:false,
      erro:error?.message??"Não foi possível atualizar a conversa."
    },{status:400});
  }finally{
    client.release();
  }
}

