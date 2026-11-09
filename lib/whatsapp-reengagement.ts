export const CODIGO_JANELA_ENCERRADA=131047;
export function erroDeRecibo(receipt:any){
  const erro=Array.isArray(receipt?.errors)?receipt.errors[0]:null;
  return erro?{codigo:Number(erro.code)||null,titulo:String(erro.title||'').slice(0,300),detalhe:String(erro.error_data?.details||erro.message||'').slice(0,700)}:null;
}
export function modeloRetomadaElegivel(t:any,nomeConfigurado=process.env.META_REENGAGEMENT_TEMPLATE_NAME){
  if(t?.status!=='APPROVED'||t.language!=='pt_BR'||!['UTILITY','MARKETING'].includes(t.category))return false;
  if(nomeConfigurado?t.name!==nomeConfigurado:!/(retom|continuar|reabrir).*atendimento|atendimento.*(retom|continuar|reabrir)/i.test(t.name||''))return false;
  const componentes=Array.isArray(t.components)?t.components:[];
  return componentes.some((c:any)=>c.type==='BODY'&&c.text)&&componentes.every((c:any)=>
    ['BODY','FOOTER'].includes(c.type)||(c.type==='HEADER'&&c.format==='TEXT'))&&
    componentes.every((c:any)=>!String(c.text||'').includes('{{'));
}
function credenciais(){
  const token=process.env.META_ACCESS_TOKEN,version=process.env.META_GRAPH_VERSION,waba=process.env.META_WABA_ID;
  if(!token||!version||!waba)throw Error('Conta da Meta indisponível para consultar o modelo de retomada.');
  return {token,version,waba};
}
export async function listarModelosRetomada(){
  const {token,version,waba}=credenciais();
  let after:string|undefined;const modelos:any[]=[];
  for(let pagina=0;pagina<10;pagina++){
    const query=new URLSearchParams({fields:'name,language,status,category,components',limit:'100',...(after?{after}:{})});
    const response=await fetch(`https://graph.facebook.com/${version}/${waba}/message_templates?${query}`,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(15000)});
    const d=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(d.error?.message||'Não foi possível consultar os modelos aprovados na Meta.');
    modelos.push(...(Array.isArray(d.data)?d.data:[]));
    if(!d.paging?.next)break;after=d.paging?.cursors?.after;if(!after)break;
  }
  const elegiveis=modelos.filter(t=>modeloRetomadaElegivel(t)).sort((a,b)=>a.name.localeCompare(b.name));
  return {modelos:modelos.map(t=>({nome:t.name,idioma:t.language,status:t.status,categoria:t.category,elegivel:modeloRetomadaElegivel(t)})),modelo:elegiveis[0]||null};
}
export async function enviarModeloRetomada(waId:string,phoneNumberId:string,modelo:any){
  if(!modeloRetomadaElegivel(modelo))throw Error('Modelo de retomada não aprovado ou incompatível.');
  const {token,version}=credenciais();
  const phone=phoneNumberId||process.env.META_PHONE_NUMBER_ID;
  if(!phone||phone!==process.env.META_PHONE_NUMBER_ID)throw Error('O modelo de retomada não está configurado para este número.');
  const response=await fetch(`https://graph.facebook.com/${version}/${phone}/messages`,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:waId.replace(/\D/g,''),type:'template',template:{name:modelo.name,language:{code:modelo.language}}}),signal:AbortSignal.timeout(20000)
  });
  const d=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(Error(d.error?.message||'A Meta recusou o modelo de retomada.'),{recusado:true});
  if(!d.messages?.[0]?.id)throw Error('Não foi possível confirmar a retomada. Confira a conversa antes de tentar novamente.');
  return d;
}
export async function erroMensagemRetomada(query:any,mensagem:any){
  if(mensagem.raw_json?.erro_envio?.codigo)return mensagem.raw_json.erro_envio;
  // Compatibilidade com falhas anteriores ao armazenamento do erro na mensagem.
  const r=await query(`SELECT s.valor->'errors'->0 AS erro FROM
    (SELECT payload FROM whatsapp_webhook_eventos WHERE criado_em>=now()-interval '4 days'
      AND jsonb_path_exists(payload,'$.entry[*].changes[*].value.statuses[*] ? (@.status == "failed")')
      ORDER BY criado_em DESC LIMIT 300) e
    CROSS JOIN LATERAL jsonb_path_query(e.payload,'$.entry[*].changes[*].value.statuses[*]') s(valor)
    WHERE s.valor->>'id'=$1 AND s.valor->>'status'='failed' LIMIT 1`,[mensagem.meta_message_id]);
  return erroDeRecibo({errors:r.rows[0]?.erro?[r.rows[0].erro]:[]});
}

export const TEXTO_RETOMADA_APROVADO='Olá! Aqui é da Fábrica dos Coletes. Podemos continuar seu atendimento por aqui?';
export async function cadastrarModeloRetomada(){
  const nome=process.env.META_REENGAGEMENT_TEMPLATE_NAME||'retomar_atendimento';
  if(!/^[a-z0-9_]+$/.test(nome))throw Error('Nome do modelo de retomada inválido.');
  const existentes=await listarModelosRetomada();
  const existente=existentes.modelos.find(t=>t.nome===nome&&t.idioma==='pt_BR');
  if(existente)return {nome,status:existente.status,existente:true};
  const {token,version,waba}=credenciais();
  const response=await fetch(`https://graph.facebook.com/${version}/${waba}/message_templates`,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({name:nome,language:'pt_BR',category:'MARKETING',components:[{type:'BODY',text:TEXTO_RETOMADA_APROVADO}]}),signal:AbortSignal.timeout(20000)
  });
  const d=await response.json().catch(()=>({}));
  if(!response.ok||!d.id)throw Error(d.error?.message||'Não foi possível confirmar o cadastro. Atualize o status antes de tentar novamente.');
  return {nome,id:d.id,status:d.status||'PENDING',existente:false};
}
