import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { montarRespostaAutomatica, obterRespostaSistema, perguntaSobreHorario } from "@/lib/whatsapp-auto-reply";
import { enviarDocumentoWhatsapp, enviarMidiaWhatsapp, enviarTextoWhatsapp, metaWhatsappConfigured } from "@/lib/meta-whatsapp";
import { baixarMidiaWhatsapp } from "@/lib/meta-whatsapp-media";
import { transcreverAudioWhatsapp } from "@/lib/whatsapp-audio";
import { entenderMidiaWhatsapp } from "@/lib/whatsapp-media-understanding";
import { resolverProcessoParaMensagem, resolverSelecaoPedido } from "@/lib/whatsapp-process-resolver";
import { registrarArquivoWhatsapp } from "@/lib/whatsapp-file-router";
import { processarMensagemIA } from "@/lib/whatsapp-ai";
import { aprenderGatilhoSeguro, observarPossivelAjusteFluxo } from "@/lib/whatsapp-learning";
import { atendimentoHumanoDisponivel } from "@/lib/whatsapp-hours";
import { classificarArquivoWhatsapp } from "@/lib/whatsapp-automation";
import { classificarImagemPagamentoWhatsapp } from "@/lib/whatsapp-payment-vision";
import { reconciliarWhatsappOperacao } from "@/lib/whatsapp-reconcile";
import { garantirClienteWhatsapp, criarOuAtualizarOrcamentoWhatsapp } from "@/lib/whatsapp-customer-flow";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";
import { aprovarLayoutEIniciarProducao } from "@/lib/production-start";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";
import {
  MENSAGEM_INICIAL_CATALOGO,
  ehEntradaCatalogoAnuncio,
  categoriasCatalogoDaMensagem,
  extrairNomeRespostaCatalogo,
  marcarFluxoCatalogo,
  fluxoCatalogoAtivo,
  salvarNomeCatalogo,
  enviarCatalogos
} from "@/lib/whatsapp-catalog-flow";

export async function GET(request:Request){
  const url=new URL(request.url);
  const mode=url.searchParams.get("hub.mode");
  const token=url.searchParams.get("hub.verify_token");
  const challenge=url.searchParams.get("hub.challenge");

  if(mode==="subscribe" && token && token===process.env.META_WEBHOOK_VERIFY_TOKEN){
    return new Response(challenge??"",{status:200});
  }
  return new Response("Forbidden",{status:403});
}

let metaSubscriptionsEnsured=false;

function textoTemIntencaoComercial(valor:string){
  const t=String(valor||"")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9\s]/g," ")
    .replace(/\s+/g," ")
    .trim();

  if(!t)return false;

  // Frase usada em anúncio/catálogo é apenas descoberta, não oportunidade.
  if(t==="gostaria de conhecer o catalogo de produtos")return false;

  const pedidoExplicito=/(orcamento|cotacao|fazer um pedido|fechar pedido|quero pedir|quero comprar|quanto fica|quanto custa|qual o valor|qual o preco|preco de|valor de)/.test(t);
  if(pedidoExplicito)return true;

  const produto=/(colete|coletes|camisa|camisas|short|shorts|bermuda|bermudas|abada|abadas|uniforme|uniformes|kit|kits)/.test(t);
  const quantidade=/\b\d{1,4}\b/.test(t);
  const intencao=/(quero|preciso|gostaria|fazer|produzir|comprar|pedir)/.test(t);

  return produto && quantidade && intencao;
}

function textoConfirmaLayoutAprovado(valor:string){
  const t=String(valor||"")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9\s]/g," ")
    .replace(/\s+/g," ")
    .trim();

  if(!t)return false;
  if(/\bnao\b/.test(t)&&/\b(aprovado|aprovei|aprovar)\b/.test(t))return false;

  return [
    /^layout aprovado$/,
    /^o layout (esta )?aprovado$/,
    /^layout (esta )?aprovado$/,
    /^layout ficou aprovado$/,
    /^aprovado o layout$/,
    /^aprovei o layout$/,
    /^layout pode seguir$/,
    /^pode seguir com o layout aprovado$/
  ].some(re=>re.test(t));
}


async function ensureMetaSubscriptions(callbackUrl?:string){
  if(metaSubscriptionsEnsured)return;
  const token=process.env.META_ACCESS_TOKEN;
  const version=process.env.META_GRAPH_VERSION;
  const waba=process.env.META_WABA_ID;
  const phoneNumberId=process.env.META_PHONE_NUMBER_ID;
  const verifyToken=process.env.META_WEBHOOK_VERIFY_TOKEN;
  if(!token||!version||!waba)return;

  try{
    // Primeiro registra a aplicação no WABA com a assinatura base oficial.
    // subscribed_fields pertence à configuração de Webhooks do app; tentar usá-lo
    // aqui pode retornar sucesso sem deixar a aplicação listada em subscribed_apps.
    const r=await fetch(
      "https://graph.facebook.com/"+version+"/"+waba+"/subscribed_apps",
      {
        method:"POST",
        headers:{Authorization:"Bearer "+token},
        cache:"no-store"
      }
    );
    const d=await r.json().catch(()=>({}));
    console.info("[whatsapp-waba-subscribe]",JSON.stringify({
      ok:r.ok,
      response:d
    }));
    if(!r.ok||d?.success!==true){
      throw new Error(d?.error?.message||"Falha ao assinar a aplicação no WABA.");
    }

    // Depois da inscrição base, solicita explicitamente os eventos usados
    // pela coexistência. A inscrição padrão costuma cobrir apenas messages.
    const coexistenceFields=[
      "messages",
      "message_echoes",
      "smb_message_echoes",
      "smb_app_state_sync",
      "history"
    ];
    const fieldsRes=await fetch(
      "https://graph.facebook.com/"+version+"/"+waba+"/subscribed_apps",
      {
        method:"POST",
        headers:{
          Authorization:"Bearer "+token,
          "Content-Type":"application/json"
        },
        body:JSON.stringify({subscribed_fields:coexistenceFields}),
        cache:"no-store"
      }
    );
    const fieldsData=await fieldsRes.json().catch(()=>({}));
    console.info("[whatsapp-coexistence-subscribe]",JSON.stringify({
      ok:fieldsRes.ok,
      fields:coexistenceFields,
      response:fieldsData
    }));
    if(!fieldsRes.ok){
      console.warn("[whatsapp-coexistence-subscribe] falhou",String(fieldsData?.error?.message||"Falha ao assinar campos de coexistência."));
    }

    // Em números que usam coexistência com o WhatsApp Business App,
    // smb_message_echoes é entregue no webhook do nível do número.
    // Garantimos aqui que ele aponte para este mesmo endpoint.
    if(phoneNumberId&&verifyToken&&callbackUrl){
      const override=await fetch(
        "https://graph.facebook.com/"+version+"/"+phoneNumberId+"?access_token="+encodeURIComponent(token),
        {
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({
            webhook_configuration:{
              override_callback_uri:callbackUrl,
              verify_token:verifyToken
            }
          }),
          cache:"no-store"
        }
      );
      const od=await override.json().catch(()=>({}));
      if(!override.ok){
        console.warn("[whatsapp-phone-webhook-override]",String(od?.error?.message||"Falha ao configurar webhook no número."));
      }else{
        console.info("[whatsapp-phone-webhook-override] ativo",JSON.stringify({phoneNumberId,callbackUrl}));
      }
    }

    const appId=process.env.META_APP_ID;
    const appSecret=process.env.META_APP_SECRET;
    if(appId&&appSecret&&verifyToken&&callbackUrl){
      try{
        const appAccessToken=appId+"|"+appSecret;
        const appWebhookFields=[
          "messages",
          "smb_message_echoes"
        ];
        const form=new URLSearchParams();
        form.set("object","whatsapp_business_account");
        form.set("callback_url",callbackUrl);
        form.set("verify_token",verifyToken);
        form.set("fields",appWebhookFields.join(","));
        form.set("access_token",appAccessToken);
        const appSubscribeRes=await fetch(
          "https://graph.facebook.com/"+version+"/"+appId+"/subscriptions",
          {
            method:"POST",
            headers:{"Content-Type":"application/x-www-form-urlencoded"},
            body:form.toString(),
            cache:"no-store"
          }
        );
        const appSubscribeData=await appSubscribeRes.json().catch(()=>({}));
        console.info("[whatsapp-app-subscribe]",JSON.stringify({
          ok:appSubscribeRes.ok,
          appId,
          fields:appWebhookFields,
          response:appSubscribeData
        }));
        if(!appSubscribeRes.ok||appSubscribeData?.success!==true){
          console.warn("[whatsapp-app-subscribe] falhou",String(appSubscribeData?.error?.message||"Falha ao configurar Webhooks do app."));
        }


        const subscriptionsRes=await fetch(
          "https://graph.facebook.com/"+version+"/"+appId+"/subscriptions?access_token="+encodeURIComponent(appAccessToken),
          {cache:"no-store"}
        );
        const subscriptionsData=await subscriptionsRes.json().catch(()=>({}));
        const safeSubscriptions=Array.isArray(subscriptionsData?.data)
          ?subscriptionsData.data.map((s:any)=>({
              object:s?.object??null,
              callback_url:s?.callback_url??null,
              active:s?.active??null,
              fields:Array.isArray(s?.fields)?s.fields.map((f:any)=>typeof f==="string"?f:(f?.name??null)).filter(Boolean):[]
            }))
          :[];
        console.info("[whatsapp-app-subscriptions]",JSON.stringify({
          ok:subscriptionsRes.ok,
          appId,
          subscriptions:safeSubscriptions,
          erro:subscriptionsRes.ok?null:(subscriptionsData?.error?.message??"consulta falhou")
        }));
      }catch(error:any){
        console.warn("[whatsapp-app-subscriptions]",String(error?.message??error));
      }
    }

    if(phoneNumberId){
      try{
        const status=await fetch(
          "https://graph.facebook.com/"+version+"/"+phoneNumberId+"?fields=is_on_biz_app,platform_type&access_token="+encodeURIComponent(token),
          {cache:"no-store"}
        );
        const sd=await status.json().catch(()=>({}));
        console.info("[whatsapp-coexistence-status]",JSON.stringify({
          phoneNumberId,
          ok:status.ok,
          is_on_biz_app:sd?.is_on_biz_app??null,
          platform_type:sd?.platform_type??null,
          erro:status.ok?null:(sd?.error?.message??"consulta falhou")
        }));
      }catch(error:any){
        console.warn("[whatsapp-coexistence-status]",String(error?.message??error));
      }
    }

    try{
      const knownApps=["1609757337341343","1380412433468506"];
      for(const appId of knownApps){
        try{
          const appRes=await fetch(
            "https://graph.facebook.com/"+version+"/"+appId+"?fields=id,name,link,company,app_type&access_token="+encodeURIComponent(token),
            {cache:"no-store"}
          );
          const appData=await appRes.json().catch(()=>({}));
          console.info("[whatsapp-app-diagnostic]",JSON.stringify({
            appId,
            ok:appRes.ok,
            data:appRes.ok?appData:null,
            erro:appRes.ok?null:(appData?.error?.message??"consulta falhou")
          }));
        }catch(error:any){
          console.warn("[whatsapp-app-diagnostic]",String(error?.message??error));
        }
      }
    }catch(error:any){
      console.warn("[whatsapp-app-diagnostic]",String(error?.message??error));
    }

    try{
      const appsRes=await fetch(
        "https://graph.facebook.com/"+version+"/"+waba+"/subscribed_apps",
        {
          headers:{Authorization:"Bearer "+token},
          cache:"no-store"
        }
      );
      const appsData=await appsRes.json().catch(()=>({}));
      console.info("[whatsapp-subscribed-apps]",JSON.stringify({
        ok:appsRes.ok,
        currentAppId:process.env.META_APP_ID??null,
        apps:Array.isArray(appsData?.data)
          ?appsData.data.map((x:any)=>({
              id:x?.whatsapp_business_api_data?.id??x?.id??null,
              name:x?.whatsapp_business_api_data?.name??x?.name??null,
              link:x?.whatsapp_business_api_data?.link??null
            }))
          :[],
        erro:appsRes.ok?null:(appsData?.error?.message??"consulta falhou")
      }));
    }catch(error:any){
      console.warn("[whatsapp-subscribed-apps]",String(error?.message??error));
    }

    metaSubscriptionsEnsured=true;
    console.info("[whatsapp-meta-subscriptions] messages,smb_message_echoes,message_echoes ativos");
  }catch(error:any){
    console.warn("[whatsapp-meta-subscriptions]",String(error?.message??error));
  }
}

function normalizePhone(v:string){
  return v.replace(/\D/g,"");
}

async function findClient(waId:string){
  const digits=normalizePhone(waId);
  const r=await db.query(`
    SELECT id,nome
    FROM clientes
    WHERE ativo=true
      AND NULLIF(regexp_replace(COALESCE(whatsapp,''),'\\D','','g'),'') IS NOT NULL
      AND RIGHT(regexp_replace(COALESCE(whatsapp,''),'\\D','','g'),11)=RIGHT($1,11)
    ORDER BY criado_em DESC
    LIMIT 1
  `,[digits]);
  return r.rows[0]??null;
}

async function processMessageEcho(echo:any,phoneNumberId?:string|null){
  const waId=String(echo?.to??"");
  if(!waId)return;

  const clienteExistente=await findClient(waId);

  const threadResult=await db.query(`
    INSERT INTO whatsapp_threads
      (wa_id,phone_number_id,nome,cliente_id,ultima_mensagem_em,atualizado_em)
    VALUES ($1,$2,$3,$4,now(),now())
    ON CONFLICT (wa_id) DO UPDATE SET
      phone_number_id=COALESCE(EXCLUDED.phone_number_id,whatsapp_threads.phone_number_id),
      cliente_id=COALESCE(EXCLUDED.cliente_id,whatsapp_threads.cliente_id),
      atualizado_em=now()
    RETURNING *
  `,[waId,phoneNumberId??null,clienteExistente?.nome??null,clienteExistente?.id??null]);

  const thread=threadResult.rows[0];
  const cliente=clienteExistente??await garantirClienteWhatsapp({waId,nome:null,threadId:thread.id});
  if(!thread.cliente_id&&cliente?.id)thread.cliente_id=cliente.id;

  const type=String(echo?.type??"text").toUpperCase();
  let texto:string|null=null;
  let mediaId:string|null=null;
  let nomeArquivo:string|null=null;
  let mimeType:string|null=null;

  if(echo?.type==="text"){
    texto=String(echo?.text?.body??echo?.text??"");
  }else if(["image","document","audio","video","sticker"].includes(echo?.type)){
    const obj=echo?.[echo.type]??{};
    mediaId=obj?.id??null;
    nomeArquivo=obj?.filename??null;
    mimeType=obj?.mime_type??null;
    texto=obj?.caption?String(obj.caption):null;
  }else if(echo?.type==="edit"){
    const editObj=echo?.edit??echo?.edited_message??{};
    const textoEditado=String(
      editObj?.text?.body??
      editObj?.body??
      echo?.text?.body??
      echo?.body??
      ""
    ).trim();
    const mensagemOriginalId=String(
      editObj?.message_id??
      editObj?.id??
      echo?.context?.id??
      echo?.message_id??
      ""
    ).trim();

    if(textoEditado&&mensagemOriginalId){
      const atualizado=await db.query(`
        UPDATE whatsapp_thread_mensagens
           SET texto=$1,
               tipo='TEXT',
               raw_json=$2,
               status='ENVIADA'
         WHERE thread_id=$3
           AND meta_message_id=$4
         RETURNING id
      `,[
        textoEditado,
        {...echo,origem:"WHATSAPP_BUSINESS_APP",editado:true},
        thread.id,
        mensagemOriginalId
      ]);

      if(atualizado.rowCount){
        await db.query(`
          UPDATE whatsapp_threads
             SET ultima_mensagem=CASE
                   WHEN ultima_mensagem=(SELECT texto FROM whatsapp_thread_mensagens WHERE id=$1)
                   THEN $2
                   ELSE ultima_mensagem
                 END,
                 atualizado_em=now()
           WHERE id=$3
        `,[atualizado.rows[0].id,textoEditado,thread.id]).catch(()=>{});
        console.info("[whatsapp-smb-echo-edit] mensagem atualizada",JSON.stringify({
          threadId:thread.id,
          originalMessageId:mensagemOriginalId
        }));
        return;
      }
    }

    // Eventos técnicos de edição sem conteúdo recuperável não viram mensagem no chat.
    console.info("[whatsapp-smb-echo-edit] evento ignorado sem texto/original",JSON.stringify({
      threadId:thread.id,
      metaMessageId:echo?.id??null
    }));
    return;
  }else if(echo?.type==="revoke"){
    texto="Esta mensagem foi apagada.";
  }

  const inserted=await db.query(`
    INSERT INTO whatsapp_thread_mensagens
      (thread_id,meta_message_id,direcao,tipo,texto,media_id,mime_type,nome_arquivo,status,raw_json)
    VALUES ($1,$2,'SAIDA',$3,$4,$5,$6,$7,'ENVIADA',$8)
    ON CONFLICT (meta_message_id) DO NOTHING
    RETURNING id
  `,[
    thread.id,
    echo?.id??null,
    type,
    texto,
    mediaId,
    mimeType,
    nomeArquivo,
    {...echo,origem:"WHATSAPP_BUSINESS_APP"}
  ]);

  if(!inserted.rowCount)return;

  const preview=texto||("["+type+"]");

  await db.query(`
    UPDATE whatsapp_threads
       SET ultima_mensagem=$1,
           ultima_mensagem_em=CASE
             WHEN $2::bigint IS NOT NULL THEN to_timestamp($2::bigint)
             ELSE now()
           END,
           aguardando_humano=false,
           motivo_humano=NULL,
           status_atendimento='ABERTO',
           atualizado_em=now()
     WHERE id=$3
  `,[
    preview,
    /^\d+$/.test(String(echo?.timestamp??""))?String(echo.timestamp):null,
    thread.id
  ]);

  console.info("[whatsapp-smb-echo] mensagem do WhatsApp Business registrada",JSON.stringify({
    threadId:thread.id,
    waId,
    metaMessageId:echo?.id??null,
    type
  }));
}

async function mensagemMaisRecenteAposJanela(threadId:string,mensagemId:string,ms=10000){
  await new Promise(resolve=>setTimeout(resolve,ms));
  const r=await db.query(`
    SELECT 1
    FROM whatsapp_thread_mensagens atual
    WHERE atual.id=$2
      AND EXISTS (
        SELECT 1
        FROM whatsapp_thread_mensagens nova
        WHERE nova.thread_id=$1
          AND nova.direcao='ENTRADA'
          AND nova.criado_em>atual.criado_em
      )
    LIMIT 1
  `,[threadId,mensagemId]);
  return r.rowCount===0;
}

async function processMessage(message:any,contact:any,phoneNumberId?:string|null){
  const waId=String(message?.from??contact?.wa_id??"");
  if(!waId)return;
  const nome=nomeOuNull(contact?.profile?.name);
  const clienteExistente=await findClient(waId);

  const threadResult=await db.query(`
    INSERT INTO whatsapp_threads
      (wa_id,phone_number_id,nome,cliente_id,ultima_mensagem_em,atualizado_em)
    VALUES ($1,$2,$3,$4,now(),now())
    ON CONFLICT (wa_id) DO UPDATE SET
      phone_number_id=COALESCE(EXCLUDED.phone_number_id,whatsapp_threads.phone_number_id),
      nome=COALESCE(EXCLUDED.nome,whatsapp_threads.nome),
      cliente_id=COALESCE(EXCLUDED.cliente_id,whatsapp_threads.cliente_id),
      atualizado_em=now()
    RETURNING *
  `,[waId,phoneNumberId??null,nome,clienteExistente?.id??null]);
  const thread=threadResult.rows[0];
  const cliente=clienteExistente??await garantirClienteWhatsapp({waId,nome,threadId:thread.id});
  if(!thread.cliente_id&&cliente?.id)thread.cliente_id=cliente.id;

  const type=String(message?.type??"text").toUpperCase();
  let texto:string|null=null;
  let mediaId:string|null=null;
  let nomeArquivo:string|null=null;
  let mimeType:string|null=null;
  let legenda:string|null=null;
  let midiaBaixada:any=null;

  if(message?.type==="text")texto=String(message?.text?.body??"");
  else if(["image","document","audio","video","sticker"].includes(message?.type)){
    const obj=message[message.type]??{};
    mediaId=obj.id??null;
    nomeArquivo=obj.filename??null;
    mimeType=obj.mime_type??null;
    legenda=obj.caption??null;
    texto=legenda;
  }

  const inserted=await db.query(`
    INSERT INTO whatsapp_thread_mensagens
      (thread_id,meta_message_id,direcao,tipo,texto,media_id,mime_type,nome_arquivo,status,raw_json)
    VALUES ($1,$2,'ENTRADA',$3,$4,$5,$6,$7,'RECEBIDA',$8)
    ON CONFLICT (meta_message_id) DO NOTHING
    RETURNING id
  `,[thread.id,message.id??null,type,texto,mediaId,mimeType,nomeArquivo,message]);

  if(!inserted.rowCount)return;
  // Revogação não é novo conteúdo do cliente e nunca deve disparar IA, orçamento ou pagamento.
  if(type==="REVOKE")return;

  const primeiraEntrada=await db.query(
    "SELECT count(*)::int AS total FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao=\'ENTRADA\'",
    [thread.id]
  );

  await db.query(`
    UPDATE whatsapp_threads
       SET ultima_mensagem=$1,ultima_mensagem_em=now(),nao_lidas=nao_lidas+1,atualizado_em=now()
     WHERE id=$2
  `,[texto||("["+type+"]"),thread.id]);

  if(cliente?.ativo===false){
    console.info("[whatsapp-inativo] mensagem recebida e registrada sem resposta",JSON.stringify({
      threadId:thread.id,
      clienteId:cliente.id
    }));
    return;
  }

  const automacaoCfg=await db.query(`
    SELECT automacao_ativa,ia_24h,comandos_ativos,mensagens_automaticas_ativas,fluxo_ia_ativo,followups_ativos
    FROM whatsapp_configuracao
    WHERE id=1
  `);
  const cfg=automacaoCfg.rows[0]??{};
  const automacaoAtiva=cfg.automacao_ativa===true;
  const iaDinamicaAtiva=automacaoAtiva&&cfg.ia_24h===true;
  const fluxoIaAtivo=automacaoAtiva&&cfg.fluxo_ia_ativo===true;
  const mensagensAutomaticasAtivas=automacaoAtiva&&cfg.mensagens_automaticas_ativas===true;
  const atendimentoIaAtivo=iaDinamicaAtiva&&fluxoIaAtivo;

  // Áudio entra no mesmo contexto do texto quando o atendimento por IA estiver ativo.
  if(atendimentoIaAtivo&&message?.type==="audio"&&mediaId){
    try{
      midiaBaixada=await baixarMidiaWhatsapp(mediaId);
      const transcricao=await transcreverAudioWhatsapp({
        arquivoPath:midiaBaixada.path,
        mimeType:midiaBaixada.mimeType||mimeType,
        nomeArquivo:nomeArquivo
      });
      if(transcricao){
        texto=transcricao;
        await db.query(`
          UPDATE whatsapp_thread_mensagens
             SET texto=$1,media_path=$2,mime_type=COALESCE(mime_type,$3),status='TRANSCRITA'
           WHERE id=$4
        `,[transcricao,midiaBaixada.path,midiaBaixada.mimeType,inserted.rows[0].id]);
        await db.query(
          "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
          ["🎤 "+transcricao,thread.id]
        );
      }
    }catch(error:any){
      console.warn("[whatsapp-audio-transcription]",String(error?.message??error));
    }
  }

  if(atendimentoIaAtivo&&mediaId&&(message?.type==="image"||message?.type==="document")){
    const mime=String(mimeType||"").toLowerCase();
    const ehImagem=message?.type==="image"||mime.startsWith("image/");
    const ehPdf=mime==="application/pdf"||String(nomeArquivo||"").toLowerCase().endsWith(".pdf");
    if(ehImagem||ehPdf){
      try{
        midiaBaixada=midiaBaixada||await baixarMidiaWhatsapp(mediaId);
        const entendimento=await entenderMidiaWhatsapp({
          arquivoPath:midiaBaixada.path,
          mimeType:midiaBaixada.mimeType||mimeType,
          nomeArquivo:nomeArquivo||midiaBaixada.filename,
          legenda
        });
        if(entendimento){
          const partes=[
            "[MÍDIA ANALISADA]",
            "Tipo: "+entendimento.tipo,
            entendimento.resumo?"Resumo: "+entendimento.resumo:"",
            entendimento.texto_identificado?"Texto identificado: "+entendimento.texto_identificado:"",
            Object.keys(entendimento.dados||{}).length?"Dados extraídos: "+JSON.stringify(entendimento.dados):""
          ].filter(Boolean);
          texto=partes.join("\n");
          await db.query(`
            UPDATE whatsapp_thread_mensagens
               SET status=CASE
                 WHEN status='LIDA' THEN status
                 WHEN status='ENTREGUE' AND $2 IN ('ENVIADA','FALHA') THEN status
                 WHEN status='FALHA' AND $2='ENVIADA' THEN status
                 ELSE $2
               END
             WHERE meta_message_id=$1 AND direcao='SAIDA'
          `,[metaId,proximo]);
        }

        for(const message of value.messages??[]){
          const contact=contacts.find((c:any)=>String(c.wa_id)===String(message.from))??contacts[0]??null;
          await processMessage(message,contact,value?.metadata?.phone_number_id??null);
        }
      }
    }

    await db.query("UPDATE whatsapp_webhook_eventos SET processado=true,processado_em=now() WHERE id=$1",[event.rows[0].id]);
  }catch(error:any){
    const erro=String(error?.message??error);
    console.error("[whatsapp-webhook]",erro);
    await db.query("UPDATE whatsapp_webhook_eventos SET erro=$1,processado_em=now() WHERE id=$2",[erro,event.rows[0].id]);
  }

  return Response.json({ok:true});
}
