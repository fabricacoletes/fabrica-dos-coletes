export const QUOTE_BODY_MAX_BYTES=1024*1024;
export class QuoteBodyTooLarge extends Error{constructor(){super("Dados do orçamento excedem o limite de 1 MB.")}}
export async function readQuoteBody(request:Request):Promise<unknown>{
 const declared=request.headers.get("content-length");
 if(declared&&/^\d+$/.test(declared)&&Number(declared)>QUOTE_BODY_MAX_BYTES)throw new QuoteBodyTooLarge();
 if(!request.body)return null;
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{
  while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;
   if(bytes>QUOTE_BODY_MAX_BYTES){await reader.cancel().catch(()=>{});throw new QuoteBodyTooLarge()}
   chunks.push(part.value);
  }
 }finally{reader.releaseLock()}
 const joined=new Uint8Array(bytes);let offset=0;for(const part of chunks){joined.set(part,offset);offset+=part.byteLength}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(joined))}catch{return null}
}
