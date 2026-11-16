type OperacaoIA = "ATENDIMENTO" | "RETOMADA" | "TRANSCRICAO" | "MIDIA" | "COMPROVANTE" | "SUPORTE";

/** Mensagens fixas, sem expor o corpo de erro, chave ou conteúdo do cliente. */
export function erroLimiteIA(status:number,data:any):Error|null{
 if(status!==429)return null;
 const codigo=data?.error?.code||data?.error?.type;
 if(codigo==='insufficient_quota')return Error('API de IA: cota indisponível. Verifique saldo e limite do projeto da chave configurada. Histórico preservado.');
 if(codigo==='rate_limit_exceeded'||codigo==='rate_limit_error')return Error('API de IA: limite temporário de requisições atingido. Aguarde a liberação do provedor antes de retomar. Histórico preservado.');
 return Error('API de IA: serviço limitou a solicitação (HTTP 429). Verifique a cota e os limites de requisições do projeto. Histórico preservado.');
}

let pausaAte=0;
let codigoPausa='rate_limit_exceeded';
function codigoLimiteSeguro(data:any){
 const c=data?.error?.code||data?.error?.type;
 return c==='insufficient_quota'?'insufficient_quota':c==='rate_limit_exceeded'||c==='rate_limit_error'?'rate_limit_exceeded':'http_429';
}

function quantidade(valor:unknown):number|null{
  return typeof valor==="number" && Number.isSafeInteger(valor) && valor>=0 ? valor : null;
}
function modeloSeguro(valor:unknown):string|null{
  return typeof valor==="string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/.test(valor) ? valor : null;
}

// Lista fechada de metadados: nunca registrar corpo, cabeçalhos, textos,
// nomes de arquivos, telefones, identificadores de clientes ou erros da API.
export function registrarConsumoIA(args:{
  operacao:OperacaoIA;modelo:string;data?:any;status:number|null;
  duracaoMs:number;jsonValido?:boolean;
}){
  try{
    const u=args.data?.usage;
    const entrada=quantidade(u?.input_tokens);
    const saida=quantidade(u?.output_tokens);
    const cache=quantidade(u?.input_tokens_details?.cached_tokens);
    const audio=quantidade(u?.input_token_details?.audio_tokens);
    const texto=quantidade(u?.input_token_details?.text_tokens);
    const raciocinio=quantidade(u?.output_tokens_details?.reasoning_tokens);
    const segundos=typeof u?.seconds==="number" && Number.isFinite(u.seconds) && u.seconds>=0 ? u.seconds : null;
    console.info("[whatsapp-ia-consumo]",JSON.stringify({
      versao:1,
      operacao:args.operacao,
      modelo_solicitado:modeloSeguro(args.modelo),
      modelo_retornado:modeloSeguro(args.data?.model),
      status_http:args.status,
      limite_ia:args.status===429?codigoLimiteSeguro(args.data):null,
      resultado:args.status===null?"SEM_RESPOSTA":args.status>=200&&args.status<300?"HTTP_OK":"ERRO_HTTP",
      duracao_ms:Math.max(0,Math.round(args.duracaoMs)),
      json_valido:args.jsonValido??false,
      consumo_informado:entrada!==null||saida!==null||segundos!==null,
      tokens_entrada:entrada,tokens_saida:saida,
      tokens_total:quantidade(u?.total_tokens),
      tokens_entrada_cache:cache!==null&&entrada!==null&&cache<=entrada?cache:null,
      tokens_entrada_audio:audio,tokens_entrada_texto:texto,
      tokens_raciocinio:raciocinio!==null&&saida!==null&&raciocinio<=saida?raciocinio:null,
      audio_segundos:segundos
    }));
  }catch{
    // Uma falha de observabilidade nunca altera o atendimento ou gera reenvio.
  }
}

export async function consultarOpenAiMedido(
  operacao:OperacaoIA,modelo:string,url:string,init:RequestInit
):Promise<{response:Response;data:any}>{
  const inicio=Date.now();
  if(inicio<pausaAte){
    const data={error:{code:codigoPausa}};
    return {response:new Response(JSON.stringify(data),{status:429,headers:{'Retry-After':String(Math.ceil((pausaAte-inicio)/1000))}}),data};
  }
  let response:Response;
  try{
    response=await fetch(url,init);
  }catch(error){
    registrarConsumoIA({operacao,modelo,status:null,duracaoMs:Date.now()-inicio});
    throw error;
  }
  let data:any={};
  let jsonValido=true;
  try{data=await response.json();}catch{jsonValido=false;}
  if(response.status===429){
    codigoPausa=codigoLimiteSeguro(data);
    const retry=Number(response.headers.get('retry-after'));
    const intervalo=Number.isFinite(retry)&&retry>0?Math.min(900,Math.max(60,retry)):codigoPausa==='insufficient_quota'?900:60;
    pausaAte=Date.now()+intervalo*1000;
  }
  registrarConsumoIA({operacao,modelo,data,status:response.status,duracaoMs:Date.now()-inicio,jsonValido});
  return {response,data};
}



