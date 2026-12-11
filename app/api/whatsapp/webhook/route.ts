import {encaminharFalhaFluxoParaEquipe} from "@/lib/whatsapp-flow-failure";
import {erroDeRecibo} from "@/lib/whatsapp-reengagement";
import {marcarConversaLidaPorRespostaExterna} from "@/lib/whatsapp-unread";
import {textoRespostaInterativa} from "@/lib/whatsapp-interactive-buttons";
import {receberPedidoLink} from "@/lib/public-quote";
import {ativarIAPorPedidoCatalogo} from "@/lib/whatsapp-catalog-auto-start";
import {somenteListaJogadores} from "@/lib/whatsapp-player-list-data";
import {capturarListaJogadores} from "@/lib/whatsapp-player-list";
import {reabrirConversaComMensagemNova} from "@/lib/whatsapp-reopen";
import {contatoAutorizadoTesteIA} from "@/lib/whatsapp-test-contacts";
import {executarRespostaPublicada} from "@/lib/whatsapp-published-response";
import { continuacaoCatalogoPublicado } from "@/lib/whatsapp-catalog-published-continuation";
import {ensureWhatsappOwnershipSchema} from "@/lib/whatsapp-ownership";
import { mensagemColetaDoFluxo } from "@/lib/whatsapp-orcamento-mensagem";
import { personalizarTextoDoFluxo } from "@/lib/whatsapp-customer-name";
import { nomeCompletoConfirmado } from "@/lib/whatsapp-customer-name";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
import { resolverAtendentePublicado } from "@/lib/whatsapp-human-published-path";
import { planejarTransicaoReposicao } from "@/lib/whatsapp-reposicao-published-path";
import { createHmac, timingSafeEqual } from "node:crypto";
import {readStoredFile as readFile} from "@/lib/private-file-storage";
import { db } from "@/lib/db";
import {after} from "next/server";
import {preservarMidiasWhatsapp} from "@/lib/whatsapp-preservation";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { montarRespostaAutomatica, obterRespostaSistema, perguntaSobreHorario } from "@/lib/whatsapp-auto-reply";
import { enviarDocumentoWhatsapp, enviarMidiaWhatsapp, enviarTextoWhatsapp, metaWhatsappConfigured } from "@/lib/meta-whatsapp";
import { baixarMidiaWhatsapp } from "@/lib/meta-whatsapp-media";
import { transcreverAudioWhatsapp } from "@/lib/whatsapp-audio";
import { entenderMidiaWhatsapp } from "@/lib/whatsapp-media-understanding";
import { resolverProcessoParaMensagem, resolverSelecaoPedido } from "@/lib/whatsapp-process-resolver";
import { registrarArquivoWhatsapp } from "@/lib/whatsapp-file-router";
import { processarMensagemIA } from "@/lib/whatsapp-ai";
import { planejarAtendimentoPublicado } from "@/lib/whatsapp-flow-execution-plan";
import { prepararComandosFluxo } from "@/lib/whatsapp-flow-command-builder";
import { mensagemCatalogoAposFotos } from "@/lib/whatsapp-catalog-category-messages";
import { lerEstadoFluxo, estadoCompativelComPublicado, salvarEstadoFluxoExperimental, reservarExecucaoFluxoExperimental, concluirExecucaoFluxoExperimental, falharExecucaoFluxoExperimental } from "@/lib/whatsapp-flow-experimental-state";
import { enviarPdfOrcamentoConfirmado } from "@/lib/whatsapp-orcamento-pdf-send";
import { aprenderGatilhoSeguro, observarPossivelAjusteFluxo } from "@/lib/whatsapp-learning";
import { atendimentoHumanoDisponivel } from "@/lib/whatsapp-hours";
import { respostaHorarioHumano } from "@/lib/whatsapp-human-hours-messages";
import { classificarArquivoWhatsapp } from "@/lib/whatsapp-automation";
import { classificarImagemPagamentoWhatsapp } from "@/lib/whatsapp-payment-vision";
import { reconciliarWhatsappOperacao } from "@/lib/whatsapp-reconcile";
import { garantirClienteWhatsapp, criarOuAtualizarOrcamentoWhatsapp } from "@/lib/whatsapp-customer-flow";
import { definirEtiquetaEtapaWhatsapp, marcarEtiquetaHumanizadaWhatsapp } from "@/lib/whatsapp-label-flow";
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

  const tipoGravado=type==="REACTION"?"TEXT":type;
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
  if(!['REVOKE','REACTION','UNSUPPORTED','UNKNOWN'].includes(type))await marcarConversaLidaPorRespostaExterna(thread.id,echo?.timestamp);
  if(!['REVOKE','REACTION'].includes(type))await reabrirConversaComMensagemNova(db,thread,echo?.timestamp);
  // Replay antigo não restaura conversas excluídas nem reaparece no novo histórico.
  if(thread.ativo===false&&thread.conversa_excluida_em){
    await db.query("UPDATE whatsapp_thread_mensagens SET excluido_em=now() WHERE id=$1 AND excluido_em IS NULL",[inserted.rows[0].id]);
    return;
  }

  if(mediaId)after(async()=>{try{await preservarMidiasWhatsapp(1,String(inserted.rows[0].id));}catch{console.warn('[whatsapp-preservation] anexo agendado para nova tentativa');}});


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
      nome=COALESCE(NULLIF(whatsapp_threads.nome,''),EXCLUDED.nome),
      cliente_id=COALESCE(EXCLUDED.cliente_id,whatsapp_threads.cliente_id),
      atualizado_em=now()
    RETURNING *
  `,[waId,phoneNumberId??null,nome,clienteExistente?.id??null]);
  const thread=threadResult.rows[0];
  const cliente=clienteExistente??await garantirClienteWhatsapp({waId,nome,threadId:thread.id});
  if(!thread.cliente_id&&cliente?.id)thread.cliente_id=cliente.id;

  const respostaInterativa=textoRespostaInterativa(message);
  const type=respostaInterativa!==null?"TEXT":String(message?.type??"text").toUpperCase();
  let texto:string|null=null;
  let mediaId:string|null=null;
  let nomeArquivo:string|null=null;
  let mimeType:string|null=null;
  let legenda:string|null=null;
  let midiaBaixada:any=null;

  // Reação é um evento de interface, não uma nova mensagem para a IA.
  // Representar como texto legível para evitar "Tipo de mensagem: REACTION".
  if(message?.type==="reaction"){
    const emoji=String(message?.reaction?.emoji??"").trim();
    texto=emoji ? "Reagiu com "+emoji : "Removeu uma reação";
  }
  if(respostaInterativa!==null)texto=respostaInterativa;
  else if(type==="TEXT")texto=String(message?.text?.body??"");
  else if(["image","document","audio","video","sticker"].includes(message?.type)){
    const obj=message[message.type]??{};
    mediaId=obj.id??null;
    nomeArquivo=obj.filename??null;
    mimeType=obj.mime_type??null;
    legenda=obj.caption??null;
    texto=legenda;
  }

  const tipoGravado=type==="REACTION"?"TEXT":type;
  const inserted=await db.query(`
    INSERT INTO whatsapp_thread_mensagens
      (thread_id,meta_message_id,direcao,tipo,texto,media_id,mime_type,nome_arquivo,status,raw_json)
    VALUES ($1,$2,'ENTRADA',$3,$4,$5,$6,$7,'RECEBIDA',$8)
    ON CONFLICT (meta_message_id) DO NOTHING
    RETURNING id
  `,[thread.id,message.id??null,tipoGravado,texto,mediaId,mimeType,nomeArquivo,message]);

  if(!inserted.rowCount)return;
  if(!['REVOKE','REACTION'].includes(type))await reabrirConversaComMensagemNova(db,thread,message?.timestamp);
  // Replay antigo não restaura conversas excluídas nem reaparece no novo histórico.
  if(thread.ativo===false&&thread.conversa_excluida_em){
    await db.query("UPDATE whatsapp_thread_mensagens SET excluido_em=now() WHERE id=$1 AND excluido_em IS NULL",[inserted.rows[0].id]);
    return;
  }

  if(mediaId)after(async()=>{try{await preservarMidiasWhatsapp(1,String(inserted.rows[0].id));}catch{console.warn('[whatsapp-preservation] anexo agendado para nova tentativa');}});

  // Revogação não é novo conteúdo do cliente e nunca deve disparar IA, orçamento ou pagamento.
  if(type==="REVOKE")return;
  if(type==="REACTION")return;

  const primeiraEntrada=await db.query(
    "SELECT count(*)::int AS total FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao=\'ENTRADA\'",
    [thread.id]
  );

  await ensureWhatsappOwnershipSchema();
  await db.query(`
    UPDATE whatsapp_threads
       SET atendimento_encerrado=false,ultima_mensagem=$1,ultima_mensagem_em=now(),nao_lidas=nao_lidas+1,atualizado_em=now()
     WHERE id=$2
  `,[texto||("["+type+"]"),thread.id]);

  if(cliente?.ativo===false){
    console.info("[whatsapp-inativo] mensagem recebida e registrada sem resposta",JSON.stringify({
      threadId:thread.id,
      clienteId:cliente.id
    }));
    return;
  }

  // Solicitação expressa pelo link é independente da IA por conversa.
  if(texto&&await receberPedidoLink(texto,String(thread.id),String(waId),async()=>{
    await encaminharFalhaFluxoParaEquipe(db,String(thread.id),String(inserted.rows[0].id),'Fluxo publicado: solicitação de orçamento pelo link precisa de conferência.');
  }))return;

  // Piloto supervisionado: somente uma conversa explicitamente ligada
  // à IA pode executar qualquer ação automática do webhook.
  // As mensagens de entrada já foram registradas acima.
  if(process.env.WHATSAPP_IA_TEST_ONLY!=="true"||contatoAutorizadoTesteIA(waId)){
    const ativada=await ativarIAPorPedidoCatalogo(db,String(thread.id),{tipo:type,texto,timestamp:message?.timestamp});
    if(ativada)Object.assign(thread,ativada);
  }
  if(thread.modo_atendimento!=="IA" || thread.aguardando_humano===true ||
     thread.status_atendimento==="AGUARDANDO_HUMANO"){
    return;
  }

  // Modo seguro de implantação: registra toda mensagem, mas não executa
  // qualquer etapa automática para contatos diferentes do número autorizado.
  // A configuração global da IA permanece sob controle humano no painel.
  if(process.env.WHATSAPP_IA_TEST_ONLY==="true"){
    if(!contatoAutorizadoTesteIA(waId)){
      console.info("[whatsapp-ia-teste] automação ignorada para conversa não autorizada",JSON.stringify({threadId:thread.id}));
      return;
    }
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
  // Durante o piloto, somente o executor publicado pode responder ao contato
  // autorizado. Fluxos legados anteriores não devem interceptar a mensagem.
  const pilotoFluxoPublicado=process.env.WHATSAPP_IA_TEST_ONLY==="true" &&
    process.env.WHATSAPP_NOVO_FLUXO_EXECUTOR==="true" &&
    contatoAutorizadoTesteIA(waId);

  // No piloto nenhuma mídia deve invocar uma resposta da IA antiga.
  if(pilotoFluxoPublicado && (type!=="TEXT" || !metaWhatsappConfigured())){
    console.info("[whatsapp-piloto-sem-fallback]",JSON.stringify({threadId:thread.id,motivo:"Mídia ou provedor indisponível."}));
    return;
  }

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
               SET texto=$1,media_path=$2,mime_type=COALESCE(mime_type,$3),nome_arquivo=COALESCE(nome_arquivo,$4),status='ANALISADA'
             WHERE id=$5
          `,[
            texto,
            midiaBaixada.path,
            midiaBaixada.mimeType,
            nomeArquivo||midiaBaixada.filename,
            inserted.rows[0].id
          ]);
          await db.query(
            "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
            [ehPdf?"📄 "+entendimento.resumo:"🖼️ "+entendimento.resumo,thread.id]
          );
        }
      }catch(error:any){
        console.warn("[whatsapp-media-understanding]",String(error?.message??error));
      }
    }
  }

  // Agrupa rajadas de texto/áudio/imagem/PDF para evitar várias respostas enquanto o
  // cliente ainda está digitando ou enviando informações em sequência.
  if(atendimentoIaAtivo&&texto&&(type==="TEXT"||message?.type==="audio"||message?.type==="image"||message?.type==="document")){
    const deveProcessar=await mensagemMaisRecenteAposJanela(thread.id,inserted.rows[0].id);
    if(!deveProcessar){
      console.info("[whatsapp-batch] aguardando mensagem mais recente",JSON.stringify({threadId:thread.id}));
      return;
    }
  }

  // A continuação automática passa exclusivamente pelo executor do publicado.
  // Retorna inclusive quando bloqueado: nunca cair nos atalhos ou no texto livre legado.
  if(atendimentoIaAtivo){
    const lista=await capturarListaJogadores(thread.id,String(inserted.rows[0].id)).catch(error=>{console.warn('[whatsapp-lista-jogadores]',String(error?.message||error));return {capturada:false};});
    if(lista.capturada||somenteListaJogadores(texto||''))return;
    // Anexos devem chegar ao executor publicado mesmo quando a análise da mídia
    // não produziu texto (ex.: comprovante em imagem sem legenda).
    const anexoRecebido=Boolean(mediaId)&&(message?.type==="image"||message?.type==="document");
    if((texto||anexoRecebido)&&metaWhatsappConfigured()){
      await executarRespostaPublicada({threadId:thread.id,mensagemId:String(inserted.rows[0].id),texto:texto||"[ANEXO RECEBIDO]",waId,phoneNumberId});
    }else{
      await encaminharFalhaFluxoParaEquipe(db,String(thread.id),String(inserted.rows[0].id),"Fluxo publicado: mensagem sem texto interpretável ou provedor indisponível.");
    }
    return;
  }

  if(
    fluxoIaAtivo &&
    (type==="TEXT"||message?.type==="audio") &&
    texto &&
    !thread.processo_id &&
    textoTemIntencaoComercial(texto)
  ){
    await definirEtiquetaEtapaWhatsapp(thread.id,"GERAR ORÇAMENTO");
    console.info("[whatsapp-intencao-comercial]",JSON.stringify({
      threadId:thread.id,
      gatilho:"GERAR ORÇAMENTO"
    }));
  }

  if(
    atendimentoIaAtivo && !pilotoFluxoPublicado &&
    type==="TEXT" &&
    texto &&
    thread.processo_id &&
    textoConfirmaLayoutAprovado(texto)
  ){
    const client=await db.connect();
    try{
      await client.query("BEGIN");
      const proc=await client.query(
        "SELECT id,fase,ativo FROM processos WHERE id=$1 FOR UPDATE",
        [thread.processo_id]
      );
      if(proc.rowCount&&proc.rows[0].ativo!==false&&proc.rows[0].fase==="VENDA"){
        await aprovarLayoutEIniciarProducao(client,thread.processo_id,null);
        await client.query("COMMIT");
        await definirEtiquetaEtapaWhatsapp(thread.id,"EM PRODUÇÃO");
        console.info("[whatsapp-layout-aprovado]",JSON.stringify({
          threadId:thread.id,
          processoId:thread.processo_id
        }));
      }else{
        await client.query("ROLLBACK");
      }
    }catch(error:any){
      await client.query("ROLLBACK").catch(()=>{});
      console.error("[whatsapp-layout-aprovado]",String(error?.message??error));
    }finally{
      client.release();
    }
  }

  // Quando o atendimento já foi entregue à equipe humana, nenhuma automação
  // deve responder às mensagens seguintes. Elas continuam sendo registradas
  // normalmente no painel para o atendente acompanhar.
  const atendimentoHumanoAtivo=
    thread.status_atendimento==="AGUARDANDO_HUMANO" ||
    thread.modo_atendimento==="AGUARDANDO" ||
    thread.modo_atendimento==="HUMANO";

  // Pedido explicito de atendimento humano: texto e caminho vindos do publicado.
  // Nao depende de "mensagens automaticas" legadas e respeita a Chave Geral/IA.
  if(atendimentoIaAtivo && !pilotoFluxoPublicado && !atendimentoHumanoAtivo && type==="TEXT" && texto && metaWhatsappConfigured()){
    const publicado=await obterFluxoPublicadoParaIA();
    const horarioCfg=await db.query("SELECT * FROM whatsapp_configuracao WHERE id=1");
    const horario=horarioCfg.rows[0];
    const dentro=horario?atendimentoHumanoDisponivel(new Date(),{
      segSexInicio:String(horario.humano_seg_sex_inicio).slice(0,5),
      segSexFim:String(horario.humano_seg_sex_fim).slice(0,5),
      sabInicio:String(horario.humano_sab_inicio).slice(0,5),
      sabFim:String(horario.humano_sab_fim).slice(0,5),
      domingo:Boolean(horario.humano_domingo)
    },horario.timezone):false;
    const decisao=resolverAtendentePublicado(publicado,texto,dentro);
    if(decisao){
      const enviado=await enviarTextoWhatsapp(waId,decisao.texto,phoneNumberId);
      if(!enviado?.messages?.[0]?.id)throw new Error("Meta não confirmou envio da resposta publicada.");
      await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
        VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
      `,[thread.id,enviado.messages[0].id,decisao.texto,{...enviado,origem:"FLUXO_PUBLICADO_HUMANO",bloco:decisao.bloco}]);
      await db.query(`
        UPDATE whatsapp_threads
           SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now(),
               aguardando_humano=true,modo_atendimento='AGUARDANDO',
               status_atendimento='AGUARDANDO_HUMANO',
               motivo_humano='Pedido explicito de atendente'
         WHERE id=$2
      `,[decisao.texto,thread.id]);
      await marcarEtiquetaHumanizadaWhatsapp(thread.id);
      console.info("[whatsapp-handoff-publicado]",JSON.stringify({threadId:thread.id,bloco:decisao.bloco}));
      return;
    }
  }

  // Gatilhos de horario dependem do fluxograma publicado. Nao enviar
  // mensagem fixa nem cair na IA livre enquanto o executor de etapas
  // e etiquetas deste ramo nao estiver homologado.
  if(atendimentoIaAtivo && !pilotoFluxoPublicado && !atendimentoHumanoAtivo && type==="TEXT"){
    const consultaHorario=respostaHorarioHumano(texto||"");
    if(consultaHorario){
      const publicado=await obterFluxoPublicadoParaIA();
      const possiveis=publicado.nodes.filter((n:any)=>
        /hor[aá]rio|atendimento humano|consultor/i.test(String(n.title||"")));
      console.warn("[whatsapp-horario-fluxo-pendente]",JSON.stringify({
        threadId:thread.id,publicado:publicado.disponivel,
        blocos:possiveis.map((n:any)=>({id:n.id,tipo:n.type})),
        motivo:"Sem executor homologado para conexoes e etiquetas; nenhuma mensagem fixa enviada."
      }));
      return;
    }
  }

  if(atendimentoHumanoAtivo && !mediaId){
    console.info("[whatsapp-handoff] mensagem registrada sem resposta automática",JSON.stringify({
      threadId:thread.id,
      status:thread.status_atendimento,
      modo:thread.modo_atendimento
    }));
    return;
  }

  if(atendimentoIaAtivo && !pilotoFluxoPublicado && !atendimentoHumanoAtivo && (type==="TEXT"||message?.type==="audio"||message?.type==="image"||message?.type==="document") && texto && thread.status_atendimento==="AGUARDANDO_PEDIDO" && cliente?.id){
    const escolhido=await resolverSelecaoPedido(cliente.id,texto);
    if(escolhido){
      // Selecionar um orçamento para vincular arquivo NÃO equivale a aprovar
      // a compra. A conversão para VENDA exige confirmação específica no
      // fluxo comercial, sem antecipar pagamento, layout ou produção.
      const pendingId=thread.dados_coletados?.arquivo_pendente??null;
      if(pendingId){
        const pending=await db.query(`
          SELECT id,media_path,mime_type,nome_arquivo,texto
          FROM whatsapp_thread_mensagens
          WHERE id=$1 AND thread_id=$2
        `,[pendingId,thread.id]);

        const arq=pending.rows[0];
        if(arq?.media_path){
          await registrarArquivoWhatsapp({
            processoId:escolhido.id,
            nomeArquivo:arq.nome_arquivo,
            mimeType:arq.mime_type,
            arquivoPath:arq.media_path,
            legenda:arq.texto
          });
          await definirEtiquetaEtapaWhatsapp(thread.id,"EM PRODUÇÃO");
        }
      }

      await db.query(`
        UPDATE whatsapp_threads
           SET processo_id=$1,
               status_atendimento='ABERTO',
               dados_coletados=dados_coletados - 'arquivo_pendente',
               atualizado_em=now()
         WHERE id=$2
      `,[escolhido.id,thread.id]);

      return;
    }else{
      // Mantém a conversa aguardando a seleção do pedido, sem enviar
      // mensagens automáticas de vinculação ou "pedido não identificado".
      return;
    }
  }

  if(atendimentoIaAtivo && !pilotoFluxoPublicado && !atendimentoHumanoAtivo && (type==="TEXT"||message?.type==="audio"||message?.type==="image"||message?.type==="document") && texto){
    // Fluxo determinístico para leads que chegam pelo anúncio pedindo catálogo.
    // A IA não improvisa a saudação nem escolhe arquivos: o backend envia
    // somente as mídias aprovadas na Biblioteca de Catálogo.
    if(mensagensAutomaticasAtivas && ehEntradaCatalogoAnuncio(texto) && metaWhatsappConfigured()){
      await marcarFluxoCatalogo(thread.id);
      const result=await enviarTextoWhatsapp(
        waId,
        MENSAGEM_INICIAL_CATALOGO,
        phoneNumberId,
        {automatico:true,origem:"CATALOGO_ANUNCIO_ENTRADA"}
      );
      await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
        VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
      `,[
        thread.id,
        result?.messages?.[0]?.id??null,
        MENSAGEM_INICIAL_CATALOGO,
        result
      ]);
      await db.query(
        "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
        [MENSAGEM_INICIAL_CATALOGO,thread.id]
      );
      return;
    }

    if(mensagensAutomaticasAtivas && await fluxoCatalogoAtivo(thread.id)){
      const categorias=categoriasCatalogoDaMensagem(texto);
      const nomeExtraido=extrairNomeRespostaCatalogo(texto);
      const nomeAtual=normalizarNomeCadastro(cliente?.nome||thread.nome);
      const nomeFinal=nomeExtraido||nomeAtual||null;

      if(nomeExtraido){
        await salvarNomeCatalogo(thread.id,cliente?.id??null,nomeExtraido);
      }

      if(categorias.length && metaWhatsappConfigured()){
        const apresentacao=nomeFinal
          ?"Claro, "+nomeFinal+"! Vou te mostrar nossas opções. 😊"
          :"Claro! Vou te mostrar nossas opções. 😊";

        const result=await enviarTextoWhatsapp(
          waId,
          apresentacao,
          phoneNumberId,
          {automatico:true,origem:"CATALOGO_ANUNCIO_CATEGORIA"}
        );
        await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
        `,[thread.id,result?.messages?.[0]?.id??null,apresentacao,result]);

        const enviados=await enviarCatalogos({
          threadId:thread.id,
          waId,
          phoneNumberId,
          categorias
        });

        const fluxoCatalogoPublicado=await obterFluxoPublicadoParaIA();
        const textoContinuacao=continuacaoCatalogoPublicado(fluxoCatalogoPublicado,categorias,enviados.enviadas);
        let continuacaoConfirmada=false;
        if(textoContinuacao){
          const textoPersonalizado=personalizarTextoDoFluxo(textoContinuacao,nomeFinal);
          const continuacao=await enviarTextoWhatsapp(waId,textoPersonalizado,phoneNumberId,
            {automatico:true,origem:"CATALOGO_ANUNCIO_PROXIMO_PASSO"});
          if(!(continuacao as any)?.blocked&&(continuacao as any)?.messages?.[0]?.id){
            await db.query(`INSERT INTO whatsapp_thread_mensagens
              (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
              VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)`,[
              thread.id,(continuacao as any).messages[0].id,textoPersonalizado,continuacao]);
            await db.query("UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",[textoPersonalizado,thread.id]);
            continuacaoConfirmada=true;
          }
        }
        if(!continuacaoConfirmada){
          await db.query("UPDATE whatsapp_threads SET erro_ia=$1,atualizado_em=now() WHERE id=$2",[
            enviados.enviadas>0?"Catálogo enviado; continuação publicada não confirmada.":"Nenhuma mídia do catálogo teve envio confirmado.",thread.id]);
          return;
        }

        await db.query(`
          UPDATE whatsapp_threads
             SET dados_coletados=jsonb_set(
                   jsonb_set(
                     COALESCE(dados_coletados,'{}'::jsonb),
                     '{catalogo_categorias}',
                     to_jsonb($1::text[]),
                     true
                   ),
                   '{fluxo_catalogo_anuncio}',
                   'false'::jsonb,
                   true
                 ),
                 ultima_mensagem_em=now(),
                 atualizado_em=now()
           WHERE id=$2
        `,[
          categorias,
          thread.id
        ]);
        return;
      }

      // Se o cliente informou só o nome, salvamos e pedimos somente a categoria.
      if(nomeExtraido && metaWhatsappConfigured()){
        const pergunta="Perfeito, "+nomeExtraido+". Qual opção você quer conhecer: coletes, camisas, shorts ou uniforme completo?";
        const result=await enviarTextoWhatsapp(
          waId,
          pergunta,
          phoneNumberId,
          {automatico:true,origem:"CATALOGO_ANUNCIO_PERGUNTA"}
        );
        await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
        `,[thread.id,result?.messages?.[0]?.id??null,pergunta,result]);
        await db.query(
          "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
          [pergunta,thread.id]
        );
        return;
      }
    }

    // Aprender apenas padrões genéricos e confiáveis. Respeita a Chave Geral
    // e nunca altera o rascunho/publicado do fluxo nem envia mensagens.
    if(atendimentoIaAtivo && !atendimentoHumanoAtivo && type==="TEXT" && texto){
      try{
        await aprenderGatilhoSeguro(texto,thread.id);
        await observarPossivelAjusteFluxo(texto,thread.id);
      }
      catch(error:any){console.warn("[whatsapp-learning]",String(error?.message||error));}
    }

    // Executor experimental estritamente textual. Inativo sem habilitação explícita.
    // Nunca produz texto fora do publicado; não processa catálogo, PDF ou pagamento.
    if(process.env.WHATSAPP_NOVO_FLUXO_EXECUTOR==="true" &&
       process.env.WHATSAPP_IA_TEST_ONLY==="true" &&
       atendimentoIaAtivo && !atendimentoHumanoAtivo &&
       type==="TEXT" && Boolean(String(texto||"").trim()) && metaWhatsappConfigured()){
      if(contatoAutorizadoTesteIA(waId)){
        try{
          // Não responder duas vezes ao mesmo evento se outro automatismo já enviou.
          const respostaPrevia=await db.query(`
            SELECT EXISTS(
              SELECT 1 FROM whatsapp_thread_mensagens saida
              JOIN whatsapp_thread_mensagens entrada ON entrada.id=$2 AND entrada.thread_id=$1
              WHERE saida.thread_id=$1 AND saida.direcao='SAIDA'
                AND saida.criado_em>=entrada.criado_em
            ) AS ja_respondeu
          `,[thread.id,inserted.rows[0].id]);
          if(respostaPrevia.rows[0]?.ja_respondeu){
            console.info("[whatsapp-novo-fluxo-executor-bloqueado]",JSON.stringify({threadId:thread.id,motivo:"Já existe resposta após a mensagem recebida.",envios:0}));
            return;
          }
          const publicado=await obterFluxoPublicadoParaIA();
          const estado=await lerEstadoFluxo(thread.id);
          if(!estadoCompativelComPublicado(estado,publicado.publicado_em)){
            console.warn("[whatsapp-novo-fluxo-versao]",JSON.stringify({threadId:thread.id,motivo:"Estado anterior pertence a outra publicacao.",envios:0}));
            return;
          }
          const repeticao=String(texto||"").trim().toLowerCase()==="reexibir categorias" && estado.bloco_atual==="escolher-categoria-produtos" && estado.aguardando_cliente===true;
          // Reposição somente quando o estado já aponta para a decisão publicada.
          // A consulta não modifica pedidos e exige identificação do cliente.
          const reposicao=estado.bloco_atual==="localizar-pedido-reposicao"
            ?await planejarTransicaoReposicao({clienteId:cliente?.id||null,fluxo:publicado})
            :null;
          if(reposicao && !reposicao.seguro){
            console.info("[whatsapp-reposicao-bloqueada]",JSON.stringify({threadId:thread.id,motivo:reposicao.motivo,envios:0}));
            return;
          }
          const plano=planejarAtendimentoPublicado(repeticao?"1":texto,publicado,
            repeticao?{bloco_atual:"boas-vindas",aguardando_cliente:true}:estado,
            reposicao?.destino||null);
          const comandos=prepararComandosFluxo(plano);
          const textos=comandos.filter(c=>c.tipo==="TEXTO_APROVADO");
          // Qualquer intenção ou escolha determinística do contato de teste pode
          // avançar somente para UM bloco textual aprovado. Operações, catálogo,
          // decisões e planos ambíguos permanecem bloqueados sem fallback livre.
          const passoPermitido=Boolean(plano.inicio);
          // Um bloco aprovado seguido de AGUARDAR_CLIENTE é uma única
          // mensagem externa: o segundo passo só atualiza o estado.
          const aguardar=comandos.filter(c=>c.tipo==="AGUARDAR_CLIENTE");
          const executavel=passoPermitido && plano.seguro &&
            textos.length===1 && aguardar.length<=1 &&
            comandos.length===1+aguardar.length &&
            plano.passos.length===comandos.length &&
            comandos[0]?.tipo==="TEXTO_APROVADO" &&
            (aguardar.length===0||comandos[1]?.tipo==="AGUARDAR_CLIENTE") &&
            !comandos.some(c=>c.tipo==="BLOQUEADO");
          // Catálogo publicado no piloto: somente um comando isolado, aprovado
          // pelo planejador, com reserva idempotente antes de qualquer mídia.
          // Não enviar texto livre nem seguir se houver outros comandos.
          const catalogoUnico=comandos.length===1&&comandos[0].tipo==="CATALOGO"
            ?comandos[0]:null;
          if(plano.seguro&&plano.passos.length===1&&catalogoUnico){
            const idEntrada=String(inserted.rows[0].id);
            const reservado=await reservarExecucaoFluxoExperimental(thread.id,idEntrada);
            if(!reservado)return;
            try{
              const envio=await enviarCatalogos({
                threadId:thread.id,waId,phoneNumberId,
                categorias:catalogoUnico.categoria==="COMPLETO"
                  ?["CAMISA","COLETE","SHORT","ABADA"] as any
                  :[catalogoUnico.categoria]
              });
              if(Number(envio.enviadas||0)<1)
                throw new Error("Catálogo não confirmou envio de mídia.");
              await concluirExecucaoFluxoExperimental(idEntrada,catalogoUnico.blocoId,"CATALOGO_ENVIADO");
              const estadoSalvo=await salvarEstadoFluxoExperimental({
                threadId:thread.id,estado:plano.proximoEstado,
                publicadoEm:publicado.publicado_em,esperadoEm:estado.atualizado_em||null
              });
              if(!estadoSalvo)console.warn("[whatsapp-catalogo-publicado] estado não confirmado",JSON.stringify({threadId:thread.id}));
              console.info("[whatsapp-catalogo-publicado]",JSON.stringify({threadId:thread.id,bloco:catalogoUnico.blocoId,quantidade:envio.enviadas}));
            }catch(error:any){
              await falharExecucaoFluxoExperimental(idEntrada,String(error?.message||error));
              console.error("[whatsapp-catalogo-publicado]",String(error?.message||error));
            }
            return;
          }
          if(executavel && textos[0].tipo==="TEXTO_APROVADO"){
            const no=publicado.nodes.find(n=>n.id===textos[0].blocoId);
            if(!no||no.type!=="ai"||String(no.text||"").trim()!==textos[0].texto)
              throw new Error("Texto não corresponde ao bloco publicado.");
            // As opcoes fazem parte do conteudo aprovado do no publicado.
            const opcoes=Array.isArray(no.choices)?no.choices.map((x:any)=>String(x).trim()).filter(Boolean):[];
            const dadosNome=await db.query("SELECT dados_coletados FROM whatsapp_threads WHERE id=$1",[thread.id]);
            const nomeParaFluxo=nomeCompletoConfirmado(dadosNome.rows[0]?.dados_coletados);
            const textoPersonalizado=personalizarTextoDoFluxo(String(textos[0].texto||"").replace(/\\n/g,"\n"),nomeParaFluxo);
            const mensagemAprovada=textoPersonalizado+(opcoes.length?"\n\n"+opcoes.join("\n"):"");
            // Blocos com dados comerciais dinâmicos exigem executor que
            // resolva os valores antes do envio; nunca expor {resumo_*} etc.
            if(/\{[a-z_][a-z0-9_]*\}/i.test(mensagemAprovada))
              throw new Error("Bloco publicado contém variáveis ainda não resolvidas.");
            const idEntrada=String(inserted.rows[0].id);
            const reservado=await reservarExecucaoFluxoExperimental(thread.id,idEntrada);
            if(!reservado){
              console.warn("[whatsapp-novo-fluxo-executor-bloqueado]",JSON.stringify({threadId:thread.id,motivo:"Mensagem já reservada para execução.",envios:0}));
              return;
            }
            let envio:any;
            try{
              envio=await enviarTextoWhatsapp(waId,mensagemAprovada,phoneNumberId);
              if(!envio?.messages?.[0]?.id)throw new Error("Meta não confirmou identificação do envio.");
              await concluirExecucaoFluxoExperimental(idEntrada,no.id,envio.messages[0].id);
            }catch(error:any){
              await falharExecucaoFluxoExperimental(idEntrada,String(error?.message||error));
              throw error;
            }
            if(!envio?.messages?.[0]?.id)throw new Error("Meta não confirmou identificação do envio.");
            await db.query(`
              INSERT INTO whatsapp_thread_mensagens
                (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
              VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
            `,[thread.id,envio.messages[0].id,mensagemAprovada,
              {...envio,origem:"NOVO_FLUXO_HOMOLOGACAO",bloco:no.id}]);
            await db.query("UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
              [mensagemAprovada,thread.id]);
            const estadoSalvo=await salvarEstadoFluxoExperimental({threadId:thread.id,estado:plano.proximoEstado,publicadoEm:publicado.publicado_em,esperadoEm:estado.atualizado_em||null});
            if(!estadoSalvo)console.error("[whatsapp-novo-fluxo-estado-inconsistente]",JSON.stringify({threadId:thread.id,mensagemId:idEntrada,bloco:no.id}));
            console.info("[whatsapp-novo-fluxo-executor]",JSON.stringify({threadId:thread.id,bloco:no.id,envios:1,estadoSalvo}));
            return;
          }
          console.info("[whatsapp-novo-fluxo-executor-bloqueado]",JSON.stringify({
            threadId:thread.id,intencao:plano.intencao,motivo:plano.motivo,
            comandos:comandos.map(c=>c.tipo),envios:0
          }));
          // Falha fechada: não voltar a gerar resposta livre no teste experimental.
          return;
        }catch(error:any){
          console.error("[whatsapp-novo-fluxo-executor-erro]",String(error?.message||error));
          return;
        }
      }
    }

    // A mensagem de boas-vindas faz parte do atendimento automático da IA.
    // Se a IA dinâmica estiver desligada, não deve haver saudação automática.
    if(mensagensAutomaticasAtivas && atendimentoIaAtivo && !atendimentoHumanoAtivo && Number(primeiraEntrada.rows[0]?.total??0)===1 && metaWhatsappConfigured() && !perguntaSobreHorario(texto) && !String(texto||"").trim().startsWith("/")){
      const boasVindas=await obterRespostaSistema("BOAS_VINDAS",{saudacao_nome:nome?", "+nome:""})||("Olá"+(nome?", "+nome:"")+"! 👋 Seja bem-vindo(a) à Fábrica dos Coletes. Como posso ajudar? Se você quiser um orçamento, pode me dizer o nome do time/baba/empresa, quais itens deseja e as quantidades. Se já tiver informado algum desses dados, não precisa repetir.");
      try{
        const welcome=await enviarTextoWhatsapp(waId,boasVindas,phoneNumberId);
        await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES ($1,$2,\'SAIDA\',\'TEXT\',$3,\'ENVIADA\',$4)
        `,[thread.id,welcome?.messages?.[0]?.id??null,boasVindas,welcome]);
        await db.query(
          "UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$2",
          [boasVindas,thread.id]
        );
        // Não interrompe o processamento: a primeira mensagem pode já conter
        // pedido, produto e quantidade e deve seguir imediatamente para a IA.
      }catch(error:any){
        console.error("[whatsapp-boas-vindas]",String(error?.message??error));
      }
    }
    const auto=await montarRespostaAutomatica(texto);
    if(auto?.pronta_para_envio && metaWhatsappConfigured()){
      if(auto.texto){
        const result=await enviarTextoWhatsapp(waId,auto.texto,phoneNumberId);
        await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
        `,[thread.id,result?.messages?.[0]?.id??null,auto.texto,result]);
      }

      if(auto.arquivo_path&&auto.arquivo_tipo){
        try{
          const bytes=await readFile(auto.arquivo_path);
          let midia:any;
          if(auto.arquivo_tipo==="IMAGE"){
            midia=await enviarMidiaWhatsapp({
              waId,
              bytes,
              filename:auto.arquivo_nome||"imagem",
              mimeType:auto.arquivo_mime_type||"image/jpeg",
              tipo:"image",
              phoneNumberIdOverride:phoneNumberId,
              options:{automatico:true,origem:"COMANDO_AUTOMATICO"}
            });
          }else{
            midia=await enviarDocumentoWhatsapp({
              waId,
              bytes,
              filename:auto.arquivo_nome||"documento",
              mimeType:auto.arquivo_mime_type||"application/pdf",
              phoneNumberIdOverride:phoneNumberId,
              options:{automatico:true,origem:"COMANDO_AUTOMATICO"}
            });
          }

          if(!midia?.blocked){
            await db.query(`
              INSERT INTO whatsapp_thread_mensagens
                (thread_id,meta_message_id,direcao,tipo,texto,media_id,mime_type,nome_arquivo,status,raw_json)
              VALUES ($1,$2,'SAIDA',$3,NULL,$4,$5,$6,'ENVIADA',$7)
            `,[
              thread.id,
              midia?.messages?.[0]?.id??null,
              auto.arquivo_tipo==="IMAGE"?"IMAGE":"DOCUMENT",
              midia?.media_id??null,
              auto.arquivo_mime_type??null,
              auto.arquivo_nome??null,
              {...midia,origem:"COMANDO_AUTOMATICO",comando:auto.comando}
            ]);
          }
        }catch(error:any){
          console.error("[whatsapp-comando-anexo]",String(error?.message??error));
        }
      }

      const ultimaAuto=auto.texto||(
        auto.arquivo_tipo==="IMAGE"?"[IMAGEM ENVIADA]":
        auto.arquivo_tipo==="DOCUMENT"?"[DOCUMENTO ENVIADO]":
        "[COMANDO ENVIADO]"
      );
      await db.query("UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now() WHERE id=$2",[ultimaAuto,thread.id]);
    }else if(atendimentoIaAtivo){
      // Primeira integração isolada: planejamento paralelo apenas para o número de teste.
      // O executor NÃO envia mensagens, não substitui a IA atual e não modifica pedidos.
      if(process.env.WHATSAPP_NOVO_FLUXO_SOMBRA==="true" &&
         process.env.WHATSAPP_IA_TEST_ONLY==="true"){
        try{
          const estado=await lerEstadoFluxo(thread.id);
          const publicado=await obterFluxoPublicadoParaIA();
          const plano=planejarAtendimentoPublicado(texto,publicado,estado);
          const comandos=prepararComandosFluxo(plano);
          if(plano.seguro && comandos.length>0 && !comandos.some(c=>c.tipo==="BLOQUEADO")){
            // Modo sombra: planejamento não equivale a execução; não avançar estado.
            console.info("[whatsapp-novo-fluxo-sombra]",JSON.stringify({
              threadId:thread.id,intencao:plano.intencao,bloco:plano.inicio,
              comandos:comandos.map(c=>c.tipo),estadoGravado:false,envios:0
            }));
          }else{
            console.info("[whatsapp-novo-fluxo-sombra-pendente]",JSON.stringify({
              threadId:thread.id,intencao:plano.intencao,motivo:plano.motivo,
              comandos:comandos.map(c=>c.tipo),envios:0
            }));
          }
        }catch(error:any){
          // Uma falha no modo sombra não interrompe a conversa.
          console.warn("[whatsapp-novo-fluxo-sombra-erro]",String(error?.message??error));
        }
      }
      let ai=null;
      try{
        ai=await processarMensagemIA(thread.id,texto);
        await db.query("UPDATE whatsapp_threads SET erro_ia=NULL WHERE id=$1",[thread.id]);
      }catch(error:any){
        const erro=String(error?.message??error);
        console.error("[whatsapp-ai]",erro);
        await db.query("UPDATE whatsapp_threads SET erro_ia=$1,atualizado_em=now() WHERE id=$2",[erro,thread.id]);
      }

      if(ai){
        await db.query(`
          UPDATE whatsapp_threads
             SET resumo_ia=$1,
                 dados_coletados=$2,
                 aguardando_humano=$3,
                 motivo_humano=$4,
                 modo_atendimento=CASE WHEN $3 THEN 'AGUARDANDO' ELSE modo_atendimento END,
                 status_atendimento=CASE WHEN $3 THEN 'AGUARDANDO_HUMANO' ELSE status_atendimento END,
                 atualizado_em=now()
           WHERE id=$5
        `,[ai.resumo,ai.dados_coletados,ai.precisa_humano,ai.motivo_humano,thread.id]);

        const nomeConfirmado=nomeOuNull(nomeCompletoConfirmado(ai.dados_coletados));
        if(nomeConfirmado && cliente?.id){
          await db.query("UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2 AND (nome IS NULL OR nome<>$1)",[nomeConfirmado,cliente.id]);
          await db.query("UPDATE whatsapp_threads SET nome=$1,atualizado_em=now() WHERE id=$2",[nomeConfirmado,thread.id]);
        }

        const orcamento=cliente?.id?await criarOuAtualizarOrcamentoWhatsapp({
          threadId:thread.id,
          clienteId:cliente.id,
          solicitouOrcamento:ai.orcamento_confirmado,
          solicitouReposicao:ai.solicitou_reposicao,
          dados:ai.dados_coletados as Record<string,any>,
          resumo:ai.resumo
        }):null;

        // O orçamento pode ser criado/vinculado silenciosamente no sistema.
        // Não envie mensagens extras anunciando número de orçamento, nem mensagens
        // legadas de reposição. O cliente recebe somente a resposta da etapa atual.
        let respostaFinal=ai.resposta;
        if(String(texto||"").trim().toLowerCase()==="solicitar um orçamento"){
          const publicado=await obterFluxoPublicadoParaIA();
          const bloco=publicado.nodes.find((n:any)=>n.id==="solicitar-dados-orcamento-pos-catalogo");
          if(bloco?.text){
            const coleta=mensagemColetaDoFluxo(String(bloco.text),ai.dados_coletados as Record<string,any>);
            if(coleta.ok && !coleta.completo)respostaFinal=coleta.texto;
          }
        }
        const alteracoesPendentes=(ai.dados_coletados as any)?.__controle?.alteracoes_pendentes||{};
        const camposPendentes=Object.keys(alteracoesPendentes);
        const pediuPdf=/\b(pdf|orcamento)\b/i.test(String(texto||"")) &&
          /\b(envi|mand|ger|quero|preciso)\w*/i.test(String(texto||""));
        if(camposPendentes.length && (pediuPdf||ai.orcamento_confirmado)){
          respostaFinal="Ainda não posso enviar o PDF: há alteração de dados aguardando confirmação ("+
            camposPendentes.join(", ")+
            "). Confirme o modelo e a quantidade corretos para eu atualizar o orçamento.";
        }else if(pediuPdf && !ai.orcamento_confirmado){
          respostaFinal="Recebi seu pedido do PDF. Preciso validar sua confirmação e os itens do orçamento antes do envio. Confira o resumo do pedido e confirme explicitamente o modelo e a quantidade.";
        }
        if(ai.orcamento_confirmado && camposPendentes.length===0){
          if(orcamento && !orcamento.itensIncompletos){
            try{
              const pdf=await enviarPdfOrcamentoConfirmado({
                processoId:orcamento.id,threadId:thread.id,waId,phoneNumberId,dadosConfirmados:ai.dados_coletados as Record<string,any>
              });
              respostaFinal=pdf.repetido
                ?"O PDF deste orçamento já foi enviado nesta conversa."
                :"Seu orçamento foi gerado e o PDF foi enviado aqui no WhatsApp.";
            }catch(error:any){
              console.error("[whatsapp-orcamento-pdf]",String(error?.message??error));
              respostaFinal="Recebi sua confirmação, mas não consegui enviar o PDF automaticamente. Nossa equipe vai conferir o orçamento antes do envio.";
            }
          }else{
            respostaFinal="Recebi sua confirmação, mas ainda preciso validar o modelo e o preço do produto no orçamento. Não vou gerar um PDF com dados incompletos.";
          }
        }
        if(ai.solicitou_reposicao){
          await db.query(`INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
            SELECT $1,id FROM whatsapp_etiquetas WHERE nome='REPOSIÇÃO' AND ativo=true
            ON CONFLICT DO NOTHING`,[thread.id]);
        }
        const reposicaoNaoLocalizada=ai.solicitou_reposicao&&ai.motivo_humano==="Pedido de reposição não localizado com segurança.";
        if(reposicaoNaoLocalizada){
          await marcarEtiquetaHumanizadaWhatsapp(thread.id);
          respostaFinal=ai.resposta;
        }
        if(ai.precisa_humano&&!reposicaoNaoLocalizada){
          const conf=await db.query("SELECT * FROM whatsapp_configuracao WHERE id=1");
          const w=conf.rows[0];
          const humanoAgora=w?atendimentoHumanoDisponivel(new Date(),{
            segSexInicio:String(w.humano_seg_sex_inicio).slice(0,5),
            segSexFim:String(w.humano_seg_sex_fim).slice(0,5),
            sabInicio:String(w.humano_sab_inicio).slice(0,5),
            sabFim:String(w.humano_sab_fim).slice(0,5),
            domingo:Boolean(w.humano_domingo),
          },w.timezone):false;

          const handoff=humanoAgora
            ?(await obterRespostaSistema("HUMANO_DISPONIVEL")||"Vou encaminhar seu atendimento para nossa equipe. Um atendente dará continuidade por aqui.")
            :(await obterRespostaSistema("HUMANO_INDISPONIVEL")||"Olá! Recebemos sua mensagem.\nNo momento nosso atendimento humano está indisponível. Sua mensagem ficou registrada e nossa equipe dará continuidade assim que o atendimento estiver disponível.\nFábrica dos Coletes");

          respostaFinal=[ai.resposta,handoff].filter(Boolean).join("\n\n");
        }

        const categoriasDoCatalogo=categoriasCatalogoDaMensagem(String(texto||""));
        const clienteSolicitouCatalogo=/cat[aá]logo|ver (as )?(fotos|imagens)|mostrar (as )?(fotos|imagens)/i.test(String(texto||""));
        const prometeuCatalogo=/cat[aá]logo/i.test(respostaFinal) &&
          /vou|seguir|enviar|mostrar|confira|aqui|n[aã]o encontrei/i.test(respostaFinal);
        const executarCatalogo=!ai.precisa_humano&&!ai.orcamento_confirmado &&
          categoriasDoCatalogo.length>0&&(clienteSolicitouCatalogo||prometeuCatalogo||/^(coletes?|camisas?|shorts?|abad[aá]s?)$/i.test(String(texto||"").trim()));
        if(executarCatalogo)respostaFinal="";
        if((respostaFinal || executarCatalogo) && metaWhatsappConfigured()){
          if(respostaFinal){
          const result=await enviarTextoWhatsapp(waId,respostaFinal,phoneNumberId);
          await db.query(`
            INSERT INTO whatsapp_thread_mensagens
              (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
            VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
          `,[thread.id,result?.messages?.[0]?.id??null,respostaFinal,result]);
          await db.query("UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now() WHERE id=$2",[respostaFinal,thread.id]);
          }
          if(executarCatalogo){
            try{
              const envioCatalogo=await enviarCatalogos({
                threadId:thread.id,waId,phoneNumberId,categorias:categoriasDoCatalogo
              });
              let proximoTexto=mensagemCatalogoAposFotos(categoriasDoCatalogo,envioCatalogo.enviadas);
              if(envioCatalogo.enviadas>0 && categoriasDoCatalogo.length===1){
                const fluxoPublicado=await obterFluxoPublicadoParaIA();
                const idBloco={
                  CAMISA:"pos-catalogo-camisas",COLETE:"pos-catalogo-coletes",
                  SHORT:"pos-catalogo-shorts",ABADA:"pos-catalogo-abadas"
                }[categoriasDoCatalogo[0]];
                const blocoPublicado=fluxoPublicado.nodes.find((n:any)=>n.id===idBloco&&n.type==="ai");
                if(blocoPublicado?.text){
                  proximoTexto=personalizarTextoDoFluxo(String(blocoPublicado.text).replace(/\\n/g,"\n"),nomeCompletoConfirmado(ai.dados_coletados));
                  const opcoes=Array.isArray(blocoPublicado.choices)?blocoPublicado.choices.filter((v:any)=>String(v).trim()):[];
                  if(opcoes.length)proximoTexto+="\n\n"+opcoes.join("\n");
                }
              }
              if(proximoTexto){
                const retorno=await enviarTextoWhatsapp(waId,proximoTexto,phoneNumberId,{automatico:true,origem:"CATALOGO_IA_PROXIMO_PASSO"});
                if(!(retorno as any)?.blocked && (retorno as any)?.messages?.[0]?.id){
                  await db.query(`INSERT INTO whatsapp_thread_mensagens
                    (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
                    VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)`,[
                    thread.id,(retorno as any).messages[0].id,proximoTexto,retorno
                  ]);
                  await db.query("UPDATE whatsapp_threads SET ultima_mensagem=$1,ultima_mensagem_em=now() WHERE id=$2",[proximoTexto,thread.id]);
                }
              }
              console.info("[whatsapp-catalogo-ia]",JSON.stringify({threadId:thread.id,categorias:categoriasDoCatalogo,enviadas:envioCatalogo.enviadas}));
            }catch(error:any){
              console.error("[whatsapp-catalogo-ia-erro]",String(error?.message??error));
            }
          }
        }
      }
    }
  }

  if(automacaoAtiva && mediaId && cliente?.id && metaWhatsappConfigured()){
    let classificacao=classificarArquivoWhatsapp({
      nomeArquivo,
      legenda,
      mimeType
    });

    try{
      const media=midiaBaixada||await baixarMidiaWhatsapp(mediaId);
      if(String(media.mimeType||mimeType||"").toLowerCase().startsWith("image/")){
        try{
          const visual=await classificarImagemPagamentoWhatsapp({arquivoPath:media.path,mimeType:media.mimeType});
          (classificacao as any).visual=visual;
          if(visual.pagamento&&visual.confianca>=80){
            classificacao={tipo:"PAGAMENTO",confianca:visual.confianca,motivo:visual.motivo} as any;
            (classificacao as any).valor=visual.valor;
            (classificacao as any).visual=visual;
          }
        }catch(error:any){
          console.warn("[whatsapp-payment-vision]",String(error?.message??error));
        }
      }

      if(classificacao.tipo!=="PAGAMENTO"){
        await db.query(
          "UPDATE whatsapp_thread_mensagens SET status='NAO_ARMAZENADO',media_path=$2,mime_type=COALESCE(mime_type,$3),nome_arquivo=COALESCE(nome_arquivo,$4) WHERE id=$1",
          [inserted.rows[0].id,media.path,media.mimeType,nomeArquivo||media.filename]
        );
        return;
      }
      await db.query(`
        UPDATE whatsapp_thread_mensagens
           SET media_path=$1,mime_type=COALESCE(mime_type,$2),nome_arquivo=COALESCE(nome_arquivo,$3)
         WHERE id=$4
      `,[media.path,media.mimeType,nomeArquivo||media.filename,inserted.rows[0].id]);

      const resolved=await resolverProcessoParaMensagem(cliente.id);

      if(resolved.tipo==="UNICO" && resolved.processoId){
        await db.query("UPDATE whatsapp_threads SET processo_id=$1 WHERE id=$2",[resolved.processoId,thread.id]);
        // Comprovante no WhatsApp exige conferência humana; não confirma recebimento.
        // Não converter orçamento, registrar pagamento nem liberar produção automaticamente.
        await registrarArquivoWhatsapp({
          processoId:resolved.processoId,
          conversaId:thread.id,
          mensagemId:inserted.rows[0].id,
          nomeArquivo:nomeArquivo||media.filename,
          mimeType:media.mimeType,
          arquivoPath:media.path,
          legenda
        });
      }else if(resolved.tipo==="MULTIPLOS"){
        await db.query(`
          UPDATE whatsapp_threads
             SET status_atendimento='AGUARDANDO_PEDIDO',
                 dados_coletados=jsonb_set(dados_coletados,'{arquivo_pendente}',to_jsonb($1::text),true)
           WHERE id=$2
        `,[inserted.rows[0].id,thread.id]);

        if(!atendimentoIaAtivo)return;
        const result=await enviarTextoWhatsapp(waId,resolved.mensagem,phoneNumberId);
        await db.query(`
          INSERT INTO whatsapp_thread_mensagens
            (thread_id,meta_message_id,direcao,tipo,texto,status,raw_json)
          VALUES ($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4)
        `,[thread.id,result?.messages?.[0]?.id??null,resolved.mensagem,result]);
      }
    }catch(error:any){
      await db.query("UPDATE whatsapp_thread_mensagens SET status='ERRO_MIDIA' WHERE id=$1",[inserted.rows[0].id]);
    }
  }
}

export async function POST(request:Request){
  await ensureWhatsappInboxSchema();
  reconciliarWhatsappOperacao({maxMidias:30}).catch(error=>console.error("[whatsapp-reconcile-trigger]",String(error?.message??error)));

  const raw=await request.text();
  const appSecret=process.env.META_APP_SECRET;
  const signature=request.headers.get("x-hub-signature-256");

  if(appSecret){
    if(!signature?.startsWith("sha256="))return new Response("Unauthorized",{status:401});
    const expected="sha256="+createHmac("sha256",appSecret).update(raw).digest("hex");
    const a=Buffer.from(signature);
    const b=Buffer.from(expected);
    if(a.length!==b.length||!timingSafeEqual(a,b))return new Response("Unauthorized",{status:401});
  }

  const requestUrl=new URL(request.url);
  const forwardedHost=request.headers.get("x-forwarded-host")||request.headers.get("host");
  const forwardedProto=request.headers.get("x-forwarded-proto")||"https";
  const callbackUrl=forwardedHost
    ?forwardedProto+"://"+forwardedHost+requestUrl.pathname
    :requestUrl.origin+requestUrl.pathname;
  await ensureMetaSubscriptions(callbackUrl);

  const payload=(()=>{try{return JSON.parse(raw)}catch{return null}})();
  if(!payload)return Response.json({ok:false},{status:400});

  const event=await db.query(`
    INSERT INTO whatsapp_webhook_eventos(payload)
    VALUES ($1)
    RETURNING id
  `,[payload]);

  try{
    for(const entry of payload.entry??[]){
      for(const change of entry.changes??[]){
        const value=change.value??{};
        const field=String(change?.field??"");
        const contacts=value.contacts??[];

        console.info("[whatsapp-webhook-change]",JSON.stringify({
          field,
          messages:Array.isArray(value.messages)?value.messages.length:0,
          message_echoes:Array.isArray(value.message_echoes)?value.message_echoes.length:0,
          statuses:Array.isArray(value.statuses)?value.statuses.length:0,
          has_metadata:Boolean(value.metadata),
          keys:Object.keys(value||{})
        }));

        const loteEcos=field==="smb_message_echoes"||field==="message_echoes"||Array.isArray(value.message_echoes);
        if(loteEcos){
          // O formato oficial usa value.message_echoes. Alguns intermediários/versões
          // podem normalizar a coleção como value.messages; aceitamos ambos sem
          // jamais tratar eco de mensagem do atendente como entrada do cliente.
          const echoes=Array.isArray(value.message_echoes)
            ?value.message_echoes
            :(Array.isArray(value.messages)?value.messages:[]);
          console.info("[whatsapp-smb-echo-batch]",JSON.stringify({
            field,
            echoes:echoes.length,
            source:Array.isArray(value.message_echoes)?"message_echoes":"messages"
          }));
          for(const echo of echoes){
            await processMessageEcho(echo,value?.metadata?.phone_number_id??null);
          }
          // Processar os recibos depois de inserir os ecos, inclusive em lote misto.
        }

        for(const receipt of (Array.isArray(value.statuses)?value.statuses:[])){
          const metaId=String(receipt?.id??"").trim();
          const estado=String(receipt?.status??"").toLowerCase();
          const estados:Record<string,string>={sent:"ENVIADA",delivered:"ENTREGUE",read:"LIDA",failed:"FALHA"};
          const proximo=estados[estado];
          if(!metaId||!proximo)continue;
          await db.query(`
            UPDATE whatsapp_thread_mensagens
               SET status=CASE
                 WHEN status='LIDA' THEN status
                 WHEN status='ENTREGUE' AND $2 IN ('ENVIADA','FALHA') THEN status
                 WHEN status='FALHA' AND $2='ENVIADA' THEN status
                 ELSE $2
               END,
               raw_json=CASE WHEN $2='FALHA' AND status NOT IN ('ENTREGUE','LIDA')
                 THEN jsonb_set(COALESCE(raw_json,'{}'::jsonb),'{erro_envio}',$3::jsonb)
                 WHEN $2 IN ('ENTREGUE','LIDA') THEN COALESCE(raw_json,'{}'::jsonb)-'erro_envio'
                 ELSE raw_json END
             WHERE meta_message_id=$1 AND direcao='SAIDA'
          `,[metaId,proximo,JSON.stringify(erroDeRecibo(receipt))]);
        }

        if(loteEcos)continue;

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


