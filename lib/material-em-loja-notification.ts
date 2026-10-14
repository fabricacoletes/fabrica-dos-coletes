import { db } from "@/lib/db";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { ensureWhatsappSchema } from "@/lib/ensure-whatsapp-schema";
import { enviarTextoWhatsapp } from "@/lib/meta-whatsapp";

function hora(v:any){
  return String(v??"").slice(0,5);
}

function enderecoEmpresa(e:any){
  return [
    e.logradouro,
    e.numero,
    e.complemento,
    e.bairro,
    e.cidade,
    e.uf,
    e.cep?"CEP "+e.cep:null
  ].filter(Boolean).join(" - ");
}

export async function notificarMaterialEmLoja(processoId:string,usuarioId?:string|null,usuarioNome?:string|null){
  await Promise.all([ensureCompanySchema(),ensureWhatsappSchema(),ensureWhatsappInboxSchema()]);

  const [proc,empresa,config,thread]=await Promise.all([
    db.query(`
      SELECT p.id,p.numero,p.equipe_empresa,p.cliente_id,
             c.nome AS cliente_nome,c.whatsapp,c.telefone,c.ativo AS cliente_ativo
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      WHERE p.id=$1
      LIMIT 1
    `,[processoId]),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1"),
    db.query("SELECT * FROM whatsapp_configuracao WHERE id=1"),
    db.query(`
      SELECT id,wa_id,phone_number_id
      FROM whatsapp_threads
      WHERE ativo=true AND (processo_id=$1 OR cliente_id=(SELECT cliente_id FROM processos WHERE id=$1))
      ORDER BY CASE WHEN processo_id=$1 THEN 0 ELSE 1 END, atualizado_em DESC
      LIMIT 1
    `,[processoId])
  ]);

  const p=proc.rows[0];
  if(!p)return {ok:false,skipped:true,reason:"processo-nao-encontrado"};
  if(p.cliente_ativo!==true)return {ok:false,skipped:true,reason:"CLIENTE_INATIVO"};

  const numero=String(p.whatsapp||p.telefone||"").replace(/\D/g,"");
  if(!numero)return {ok:false,skipped:true,reason:"cliente-sem-whatsapp"};

  const e=empresa.rows[0]??{};
  const w=config.rows[0]??{};
  const endereco=enderecoEmpresa(e)||"consulte nossa equipe";
  const segSex=hora(w.humano_seg_sex_inicio)&&hora(w.humano_seg_sex_fim)
    ? `segunda a sexta, das ${hora(w.humano_seg_sex_inicio)} às ${hora(w.humano_seg_sex_fim)}`
    : "segunda a sexta";
  const sabado=hora(w.humano_sab_inicio)&&hora(w.humano_sab_fim)
    ? `; sábado, das ${hora(w.humano_sab_inicio)} às ${hora(w.humano_sab_fim)}`
    : "";
  const equipe=p.equipe_empresa?` da equipe ${p.equipe_empresa}`:"";

  const texto=`Olá, ${p.cliente_nome||"cliente"}! Seu pedido #${p.numero}${equipe} está pronto e disponível para retirada.\n\n📍 Endereço: ${endereco}\n🕒 Horário para retirada: ${segSex}${sabado}.\n\nQuando vier retirar, informe o número do pedido #${p.numero}. Fábrica dos Coletes.`;

  const threadEncontrada=thread.rows[0]??null;
  // Enviar sempre ao WhatsApp cadastrado; só vincular ao atendimento do mesmo número.
  const t=threadEncontrada && String(threadEncontrada.wa_id||"").replace(/\D/g,"")===numero ? threadEncontrada : null;
  // A Chave Geral desligada impede qualquer reserva ou tentativa de envio.
  if(w.automacao_ativa!==true || w.ia_24h!==true){
    return {ok:false,skipped:true,reason:"AUTOMACAO_DESATIVADA"};
  }

  // Reserva durável e única por pedido: evita duplicação entre processos e
  // não repete automaticamente um envio cuja resposta da Meta seja incerta.
  const reserva=await db.connect();
  let reservado=false;
  try{
    await reserva.query("BEGIN");
    const pedido=await reserva.query(
      "SELECT id FROM processos WHERE id=$1 AND ativo=true AND status='MATERIAL_EM_LOJA' FOR UPDATE",
      [processoId]
    );
    if(!pedido.rowCount){
      await reserva.query("ROLLBACK");
      return {ok:false,skipped:true,reason:"PEDIDO_NAO_DISPONIVEL"};
    }
    const anterior=await reserva.query(
      "SELECT id FROM processo_historico WHERE processo_id=$1 AND tipo_evento='AVISO_RETIRADA_RESERVADO' LIMIT 1",
      [processoId]
    );
    if(anterior.rowCount){
      await reserva.query("ROLLBACK");
      return {ok:false,skipped:true,reason:"AVISO_JA_RESERVADO"};
    }
    await reserva.query(
      `INSERT INTO processo_historico
         (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
       VALUES ($1,'AVISO_RETIRADA_RESERVADO','Tentativa única de aviso de retirada reservada',$2,$3)`,
      [processoId,usuarioId||null,{estado:"PENDENTE",automatico:true}]
    );
    await reserva.query("COMMIT");
    reservado=true;
  }catch(error){
    await reserva.query("ROLLBACK").catch(()=>{});
    throw error;
  }finally{
    reserva.release();
  }
  if(!reservado)return {ok:false,skipped:true,reason:"SEM_RESERVA"};
  try{
    const enviado=await enviarTextoWhatsapp(numero,texto,t?.phone_number_id||null,{automatico:true,origem:"MATERIAL_EM_LOJA"});
    if(enviado?.blocked){
      await db.query(`
        INSERT INTO processo_historico
          (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
        VALUES ($1,'WHATSAPP','Aviso de retirada bloqueado antes do envio',$2,$3)
      `,[processoId,usuarioId||null,{estado:"BLOQUEADO",motivo:enviado.reason||"AUTOMACAO_DESATIVADA",reenvio_automatico:false}]).catch(()=>{});
      return {ok:false,skipped:true,reason:enviado.reason||"AUTOMACAO_DESATIVADA"};
    }
    const metaId=enviado?.messages?.[0]?.id??null;
    if(!metaId){
      throw new Error("WhatsApp não confirmou o identificador da mensagem de retirada.");
    }

    if(t?.id){
      await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,status,enviado_por,enviado_por_nome,raw_json)
        VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4,$5,$6)
      `,[t.id,metaId,texto,usuarioId||null,usuarioNome||"Automação",enviado]);

      await db.query(`
        UPDATE whatsapp_threads
        SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now()
        WHERE id=$2
      `,[texto,t.id]);
    }

    await db.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES ($1,'WHATSAPP','Aviso de retirada aceito para envio pela Meta',$2,$3)
    `,[processoId,usuarioId||null,{mensagem:texto,meta_message_id:metaId,estado:'ENVIADA',entrega_confirmada:false}]);

    return {ok:true};
  }catch(error:any){
    await db.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES ($1,'WHATSAPP','Falha ao avisar cliente sobre retirada',$2,$3)
    `,[processoId,usuarioId||null,{erro:error?.message??"Falha no envio",estado:"INCERTO",reenvio_automatico:false}]).catch(()=>{});
    return {ok:false,error:error?.message??"Falha no envio"};
  }
}
