import {open, mkdir, unlink} from "fs/promises";
import path from "path";
import {randomUUID} from "crypto";

export const MAX_ATTACHMENT_SIZE=20*1024*1024;
const extensions:Record<string,string[]>={
 "application/pdf":[".pdf"],"image/jpeg":[".jpg",".jpeg"],"image/png":[".png"],
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":[".xlsx"],
 "application/vnd.ms-excel":[".xls"],"application/msword":[".doc"],
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document":[".docx"]
};
const categories=new Set(["OUTRO","LAYOUT","ARTE","PLANILHA","DOCUMENTO"]);
export function validateAttachment(file:File,category:string):string|null{
 if(file.size<=0)return "Selecione um arquivo.";
 if(file.size>MAX_ATTACHMENT_SIZE)return "O arquivo deve ter no máximo 20 MB.";
 if(!extensions[file.type])return "Formato de arquivo não permitido.";
 if(!extensions[file.type].includes(path.extname(file.name).toLowerCase()))return "Extensão incompatível com o formato do arquivo.";
 if(!categories.has(category))return "Categoria de arquivo inválida.";
 return null;
}

// O arquivo só permanece se a gravação dos metadados concluir. Não substitui arquivos existentes.
export async function persistAttachment<T>(dir:string,file:File,persist:(destino:string)=>Promise<T>):Promise<T>{
 await mkdir(dir,{recursive:true});
 const destino=path.join(dir,randomUUID()+path.extname(file.name).toLowerCase());
 const handle=await open(destino,"wx");
 try{
  try{await handle.writeFile(Buffer.from(await file.arrayBuffer()));}finally{await handle.close();}
  return await persist(destino);
 }catch(error){
  await unlink(destino);
  throw error;
 }
}
