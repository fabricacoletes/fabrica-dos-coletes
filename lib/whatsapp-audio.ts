import { readFile } from "node:fs/promises";

export function openAiAudioConfigured(){
  return Boolean(process.env.OPENAI_API_KEY);
}

export async function transcreverAudioWhatsapp(args:{arquivoPath:string;mimeType?:string|null;nomeArquivo?:string|null}){
  if(!openAiAudioConfigured())return null;

  const bytes=await readFile(args.arquivoPath);
  const nome=args.nomeArquivo||(
    String(args.mimeType||"").includes("mpeg")?"audio.mp3":
    String(args.mimeType||"").includes("mp4")?"audio.mp4":
    "audio.ogg"
  );

  const form=new FormData();
  form.set("model",process.env.OPENAI_TRANSCRIPTION_MODEL||"gpt-4o-mini-transcribe");
  form.set("language","pt");
  form.set("file",new Blob([new Uint8Array(bytes)],{type:args.mimeType||"audio/ogg"}),nome);

  const r=await fetch("https://api.openai.com/v1/audio/transcriptions",{
    method:"POST",
    headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY},
    body:form
  });

  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d?.error?.message||"Não foi possível transcrever o áudio.");

  const texto=String(d?.text??"").trim();
  return texto||null;
}
