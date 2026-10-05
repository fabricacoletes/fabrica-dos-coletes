import { readFile } from "node:fs/promises";

function outputText(data:any){
  if(typeof data?.output_text==="string")return data.output_text;
  for(const item of data?.output??[])for(const c of item?.content??[]){
    if(typeof c?.text==="string")return c.text;
  }
  return "";
}

export async function classificarImagemPagamentoWhatsapp(args:{arquivoPath:string;mimeType?:string|null}){
  const mime=String(args.mimeType||"").toLowerCase();
  if(!mime.startsWith("image/"))return {pagamento:false,confianca:0,motivo:"Não é imagem."};
  const key=process.env.OPENAI_API_KEY;
  const model=process.env.OPENAI_MODEL||"gpt-5.4-mini";
  if(!key)return {pagamento:false,confianca:0,motivo:"OpenAI não configurada."};

  const bytes=await readFile(args.arquivoPath);
  if(!bytes.length||bytes.length>12*1024*1024)return {pagamento:false,confianca:0,motivo:"Imagem inválida."};

  const r=await fetch("https://api.openai.com/v1/responses",{
    method:"POST",
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({
      model,
      input:[{role:"user",content:[
        {type:"input_text",text:"Classifique a imagem. Ela é comprovante de pagamento, PIX, transferência, depósito, recibo bancário ou tela bancária confirmando pagamento? Responda somente JSON válido: {\"pagamento\":true|false,\"confianca\":0-100,\"motivo\":\"texto curto\"}. Orçamento, camisa, layout, conversa e foto pessoal NÃO são pagamento."},
        {type:"input_image",image_url:"data:"+mime+";base64,"+bytes.toString("base64"),detail:"low"}
      ]}],
      max_output_tokens:160
    })
  });
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(data?.error?.message||"Falha na classificação visual.");
  const raw=outputText(data).trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
  const a=raw.indexOf("{"),b=raw.lastIndexOf("}");
  if(a<0||b<=a)throw new Error("Resposta visual inválida.");
  const parsed=JSON.parse(raw.slice(a,b+1));
  return {pagamento:Boolean(parsed.pagamento),confianca:Math.max(0,Math.min(100,Number(parsed.confianca||0))),motivo:String(parsed.motivo||"IA visual")};
}
