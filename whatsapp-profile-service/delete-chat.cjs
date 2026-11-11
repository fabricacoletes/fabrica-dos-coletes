const crypto = require('crypto');

// Executada dentro do WhatsApp Web. Preview nunca chama a ação de exclusão.
async function chatAction({phone, expected}) {
  const C = window.require('WAWebCollections');
  const self = window.require('WAWebUserPrefsMeUser').getMaybeMePnUser();
  const account = String(self?.user || '');
  if (!/^\d{10,15}$/.test(account)) return {ok:false,reason:'CONTA_INDISPONIVEL'};
  const phoneOf = c => {
    const wid = c.id;
    if (!wid || !['c.us','s.whatsapp.net','lid'].includes(String(wid.server))) return '';
    const pn = wid.server === 'lid' ? window.require('WAWebApiContact').getPhoneNumber(wid) : wid;
    return String(pn?.user || '');
  };
  const canonical = n => /^55\d{2}9\d{8}$/.test(n) ? n.slice(0,4)+n.slice(5) : n;
  let chats = C.Chat.getModelsArray().filter(c => canonical(phoneOf(c)) === canonical(phone));
  // Carrega sob demanda pelo mesmo resolvedor do whatsapp-web.js; não envia mensagem.
  if (!chats.length && !expected) {
    const wid = window.require('WAWebWidFactory').createWid(phone+'@c.us');
    const found = (await window.require('WAWebFindChatAction').findOrCreateLatestChat(wid))?.chat;
    if (found && canonical(phoneOf(found)) === canonical(phone)) chats = [found];
  }
  chats = [...new Map(chats.map(c => [c.id?._serialized||c.id?.$1,c])).values()];
  if (chats.length !== 1) return {ok:false,reason:chats.length?'CONVERSA_AMBIGUA':'CONVERSA_NAO_CARREGADA'};
  const chat = chats[0];
  const keyOf = value => typeof value === 'string' ? value : String(value?._serialized || value?.$1 || '');
  const chatId = keyOf(chat.id);
  // A connected browser may have only chat headers in memory. Load one batch
  // before signing the preview; reading does not mark the chat as read.
  let loaded = [];
  if (!chat.msgs?.getModelsArray?.().length) {
    try {
      const loader = window.require('WAWebChatLoadMessages');
      if (typeof loader?.loadEarlierMsgs === 'function') loaded = await loader.loadEarlierMsgs({chat}) || [];
    } catch { /* Fail closed below if WhatsApp still supplies no history. */ }
  }
  const messages = [...(chat.msgs?.getModelsArray?.() || []), ...loaded];
  const last = messages.reduce((latest,m) => !latest || Number(m.t || 0) >= Number(latest.t || 0) ? m : latest, null);
  const lastKey = keyOf(chat.lastReceivedKey);
  const lastId = keyOf(last?.id);
  const chatActivity = Number(chat.t);
  const messageActivity = Number(last?.t);
  const activity = Number.isFinite(chatActivity) && chatActivity > 0 ? chatActivity : messageActivity;
  if (!chatId || !Number.isFinite(activity) || activity <= 0 || (!lastKey && !lastId)) return {
    ok:false,reason:'HISTORICO_INDISPONIVEL',
    diagnostic:{chatId:!!chatId,chatActivity:Number.isFinite(chatActivity)&&chatActivity>0,
      messageActivity:Number.isFinite(messageActivity)&&messageActivity>0,lastKey:!!lastKey,lastId:!!lastId,messages:messages.length}
  };
  const snapshot = {phone,account,chatId,lastKey,lastId,activity};
  const action = window.require('WAWebDeleteChatAction');
  if (typeof action?.sendDelete !== 'function') return {ok:false,reason:'EXCLUSAO_INDISPONIVEL'};
  if (!expected) return {ok:true,snapshot};
  if (Object.keys(snapshot).some(k => snapshot[k] !== expected[k])) return {ok:false,reason:'CONVERSA_ATUALIZADA'};
  // History synchronization must not extend the signed confirmation's lifetime.
  if (!Number.isFinite(expected.issuedAt) || Date.now()-expected.issuedAt>120000 || Date.now()<expected.issuedAt) return {ok:false,reason:'CONFIRMACAO_OU_CONEXAO_INVALIDA'};
  // Não revoga mensagens, não sai de grupos, não remove contatos e não envia texto.
  await action.sendDelete(chat);
  return {ok:true,deleted:true,phone,account,chatId};
}

function signSnapshot(snapshot, secret, now=Date.now()) {
  const payload = Buffer.from(JSON.stringify({...snapshot,issuedAt:now,nonce:crypto.randomUUID()})).toString('base64url');
  const signature = crypto.createHmac('sha256',secret).update(payload).digest('base64url');
  return payload+'.'+signature;
}
function verifySnapshot(token,phone,secret,now=Date.now()) {
  if (typeof token !== 'string' || token.length > 3000 || secret.length < 32) throw Error('CONFIRMACAO_INVALIDA');
  const [payload,signature,...extra] = token.split('.');
  const wanted = crypto.createHmac('sha256',secret).update(payload||'').digest('base64url');
  if(extra.length || !signature || signature.length!==wanted.length || !crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(wanted))) throw Error('CONFIRMACAO_INVALIDA');
  const data=JSON.parse(Buffer.from(payload,'base64url').toString());
  if(data.phone!==phone || !Number.isFinite(data.issuedAt) || now-data.issuedAt>120000 || now<data.issuedAt) throw Error('CONFIRMACAO_EXPIRADA');
  return data;
}
module.exports={chatAction,signSnapshot,verifySnapshot};

