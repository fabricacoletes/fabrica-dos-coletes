import { consultarOpenAiMedido,erroLimiteIA } from "@/lib/whatsapp-ai-usage";
import {readStoredFile as readFile} from "@/lib/private-file-storage";

function outputText(data:any){
  if(typeof data?.output_text==="string")return data.output_text;
  for(const item of data?.output??[])for(const c of item?.content??[]){
    if(typeof c?.text==="string")return c.text;
  }
  return "";
}

function numeroSeguro(v:any){
  if(typeof v==="number")return Number.isFinite(v)?v:null;
  const s=String(v??"").trim();
  if(!s)return null;
  const normal=s.replace(/R\$/gi,"").replace(/\s/g,"").replace(/\./g,"").replace(",",".").replace(/[^0-9.-]/g,"");
  const n=Number(normal);
  return Number.isFinite(n)&&n>0?n:null;
}

export async function classificarImagemPagamentoWhatsapp(args:{arquivoPath:string;mimeType?:string|null}){
  const mime=String(args.mimeType||"").toLowerCase();
  if(!mime.startsWith("image/"))return {pagamento:false,confianca:0,motivo:"Não é imagem.",valor:null,forma:null};
  const key=process.env.OPENAI_API_KEY;
  const model=process.env.OPENAI_MODEL||"gpt-5.4-mini";
  if(!key)return {pagamento:false,confianca:0,motivo:"OpenAI não configurada.",valor:null,forma:null};

  const bytes=await readFile(args.arquivoPath);
  if(!bytes.length||bytes.length>12*1024*1024)return {pagamento:false,confianca:0,motivo:"Imagem inválida.",valor:null,forma:null};

  const {response:r,data}=await consultarOpenAiMedido("COMPROVANTE",model,"https://api.openai.com/v1/responses",{
    method:"POST",
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({
      model,
      input:[{role:"user",content:[
        {type:"input_text",text:"Analise este arquivo recebido no WhatsApp de uma fábrica. Determine se é comprovante real de pagamento (PIX, transferência, depósito ou recibo bancário). Extraia o VALOR EFETIVAMENTE PAGO, não saldo, limite, valor disponível, total da compra ou outro número. Responda SOMENTE JSON válido: {\"pagamento\":true|false,\"confianca\":0-100,\"valor\":123.45|null,\"forma\":\"PIX\"|\"TRANSFERENCIA\"|\"DEPOSITO\"|null,\"motivo\":\"texto curto\"}. Se não houver valor claramente identificável, use valor:null. Orçamento, camisa, layout, conversa e foto pessoal NÃO são pagamento."},
        {type:"input_image",image_url:"data:"+mime+";base64,"+bytes.toString("base64"),detail:"high"}
      ]}],
      max_output_tokens:220
    })
  });
  const limite=erroLimiteIA(r.status,data);if(limite)throw limite;
  if(!r.ok)throw new Error(data?.error?.message||"Falha na classificação visual.");
  const raw=outputText(data).trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
  const a=raw.indexOf("{"),b=raw.lastIndexOf("}");
  if(a<0||b<=a)throw new Error("Resposta visual inválida.");
  const parsed=JSON.parse(raw.slice(a,b+1));
  return {
    pagamento:Boolean(parsed.pagamento),
    confianca:Math.max(0,Math.min(100,Number(parsed.confianca||0))),
    valor:numeroSeguro(parsed.valor),
    forma:parsed.forma?String(parsed.forma).toUpperCase():null,
    motivo:String(parsed.motivo||"IA visual")
  };
}

