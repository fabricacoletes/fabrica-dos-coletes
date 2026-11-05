import { consultarOpenAiMedido } from "@/lib/whatsapp-ai-usage";
import {readStoredFile as readFile} from "@/lib/private-file-storage";

export function normalizarConfiancaMidia(valor:unknown){
 const n=Number(valor);
 if(!Number.isFinite(n)||n<0)return 0;
 return Math.min(100,n<=1?n*100:n);
}

function outputText(data:any){
  if(typeof data?.output_text==="string")return data.output_text;
  for(const item of data?.output??[])for(const c of item?.content??[]){
    if(typeof c?.text==="string")return c.text;
  }
  return "";
}

export async function entenderMidiaWhatsapp(args:{
  arquivoPath:string;
  mimeType?:string|null;
  nomeArquivo?:string|null;
  legenda?:string|null;
}){
  const key=process.env.OPENAI_API_KEY;
  const model=process.env.OPENAI_MODEL||"gpt-5.4-mini";
  if(!key)return null;

  const mime=String(args.mimeType||"").toLowerCase();
  const ehImagem=mime.startsWith("image/");
  const ehPdf=mime==="application/pdf"||String(args.nomeArquivo||"").toLowerCase().endsWith(".pdf");
  if(!ehImagem&&!ehPdf)return null;

  const bytes=await readFile(args.arquivoPath);
  if(!bytes.length||bytes.length>20*1024*1024)return null;

  const content:any[]=[{
    type:"input_text",
    text:[
      "Analise esta mídia recebida de um cliente da Fábrica dos Coletes.",
      "O objetivo é entender o que o cliente está mostrando e extrair informações úteis para continuar o atendimento no WhatsApp.",
      "Pode ser uniforme, camisa, colete, short, layout, logo, escudo, lista de nomes/números/tamanhos, orçamento, comprovante, referência visual ou outro documento.",
      "Não invente texto ou dados ilegíveis. Diga claramente quando algo não puder ser identificado.",
      "Informe confianca em porcentagem de 0 a 100. Não deduza face dupla, preços ou confirmação de pagamento pela aparência da imagem.",
      args.legenda?"Legenda do cliente: "+args.legenda:""
    ].filter(Boolean).join("\n")
  }];

  if(ehImagem){
    content.push({
      type:"input_image",
      image_url:"data:"+mime+";base64,"+bytes.toString("base64"),
      detail:"high"
    });
  }else{
    content.push({
      type:"input_file",
      filename:args.nomeArquivo||"documento.pdf",
      file_data:"data:application/pdf;base64,"+bytes.toString("base64")
    });
  }

  const {response:r,data}=await consultarOpenAiMedido("MIDIA",model,"https://api.openai.com/v1/responses",{
    method:"POST",
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({
      model,
      input:[{role:"user",content}],
      text:{
        format:{
          type:"json_schema",
          name:"whatsapp_media_context",
          strict:false,
          schema:{
            type:"object",
            additionalProperties:false,
            properties:{
              tipo:{type:"string"},
              resumo:{type:"string"},
              texto_identificado:{type:"string"},
              dados:{type:"object",additionalProperties:true},
              confianca:{type:"number"}
            },
            required:["tipo","resumo","texto_identificado","dados","confianca"]
          }
        }
      },
      max_output_tokens:900
    })
  });

  if(!r.ok)throw new Error(data?.error?.message||"Falha ao analisar mídia.");
  const raw=outputText(data).trim();
  if(!raw)return null;
  const parsed=JSON.parse(raw);
  return {
    tipo:String(parsed.tipo||"MIDIA"),
    resumo:String(parsed.resumo||"").trim(),
    texto_identificado:String(parsed.texto_identificado||"").trim(),
    dados:parsed.dados&&typeof parsed.dados==="object"?parsed.dados:{},
    confianca:normalizarConfiancaMidia(parsed.confianca)
  };
}

