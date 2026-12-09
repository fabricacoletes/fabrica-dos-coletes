import {Agent} from "undici";

// Restrito à Meta: a rota IPv4 foi validada no ambiente de produção.
// Não altera a rede das demais integrações nem repete POSTs de envio.
let dispatcher:Agent|undefined;
function metaDispatcher(){
  return dispatcher??=new Agent({connect:{family:4,timeout:10000},connections:8,pipelining:1});
}

export async function metaGraphFetch(url:string,init:RequestInit={}){
  const destino=new URL(url);
  if(destino.protocol!=="https:"||destino.hostname!=="graph.facebook.com")throw Error("Destino inválido para a integração do WhatsApp.");
  const method=String(init.method||"GET").toUpperCase();
  const timeout=typeof init.body==="string"||!init.body?25000:60000;
  try{
    return await fetch(url,{
      ...init,
      signal:init.signal||AbortSignal.timeout(timeout),
      dispatcher:metaDispatcher(),
      cache:"no-store"
    } as RequestInit&{dispatcher:Agent});
  }catch(error:any){
    // Não registrar token, URL com parâmetros, telefone, corpo ou stack da requisição.
    const codigo=String(error?.cause?.code||error?.code||error?.name||"NETWORK").replace(/[^A-Z0-9_]/gi,"").slice(0,60);
    console.warn("[whatsapp-meta-conexao]",JSON.stringify({metodo:method,codigo,rota:"IPV4"}));
    throw Object.assign(new Error("Não foi possível confirmar a comunicação com o WhatsApp. Confira a conversa antes de tentar novamente."),{
      status:503,codigo:"WHATSAPP_CONEXAO",envio_incerto:method==="POST"&&destino.pathname.endsWith("/messages")
    });
  }
}
