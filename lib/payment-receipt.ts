import {createHash} from "crypto";
export type ComprovanteValidado={nome:string;ext:string;mime:string;bytes:Buffer;hash:string};
export async function validarComprovante(arquivo:File,limite=10*1024*1024):Promise<ComprovanteValidado>{
 if(arquivo.size<=0)throw Error("Selecione um comprovante.");
 if(arquivo.size>limite)throw Error("O arquivo deve ter no máximo "+Math.round(limite/1024/1024)+" MB.");
 const bytes=Buffer.from(await arquivo.arrayBuffer());
 const ext=arquivo.name.toLowerCase().split(".").pop()||"";
 const pdf=bytes.subarray(0,1024).includes(Buffer.from("%PDF-"));
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpg=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const mime=pdf&&ext==="pdf"?"application/pdf":png&&ext==="png"?"image/png":jpg&&["jpg","jpeg"].includes(ext)?"image/jpeg":null;
 if(!mime)throw Error("Comprovante inválido. Envie um arquivo PDF, JPG ou PNG válido.");
 return {nome:arquivo.name,ext:"."+ext,mime,bytes,hash:createHash("sha256").update(bytes).digest("hex")};
}
