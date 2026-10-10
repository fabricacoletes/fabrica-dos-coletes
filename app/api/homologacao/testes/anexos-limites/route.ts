import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {POST as upload} from "@/app/api/processos/[id]/arquivos/route";
import {MAX_ATTACHMENT_SIZE,validateAttachment,persistAttachment} from "@/lib/process-attachment";
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm,stat} from "fs/promises";
import path from "path";
import {randomUUID} from "crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const root=process.env.UPLOAD_DIR||"/data/uploads";let dir:string|undefined;
 const flags=async()=>{const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 try{
  if(!await flags())throw Error("Automações devem permanecer desligadas");add("Três automações permanecem desligadas",true);
  const absent=randomUUID();
  const file=(name="ficticio.png",type="image/png",bytes:Uint8Array=new Uint8Array([1,2,3]))=>new File([bytes as BlobPart],name,{type});
  const call=async(f:File|null,category="OUTRO",id:string=absent)=>{const form=new FormData();if(f)form.set("arquivo",f);form.set("categoria",category);const r=await upload(new Request("http://homologacao.test/upload",{method:"POST",body:form}),{params:Promise.resolve({id})});return {status:r.status,data:await r.json()};};
  const rejects=async(name:string,f:File|null,category="OUTRO",id:string=absent)=>{const r=await call(f,category,id);add(name,r.status===400&&r.data.ok===false&&typeof r.data.erro==="string");};
  await rejects("Handler rejeita formulário sem arquivo",null);
  await rejects("Handler rejeita arquivo vazio",file("vazio.png","image/png",new Uint8Array()));
  await rejects("Handler rejeita arquivo acima de 20 MB",file("grande.png","image/png",new Uint8Array(MAX_ATTACHMENT_SIZE+1)));
  await rejects("Handler rejeita formato não permitido",file("ficticio.html","text/html"));
  await rejects("Handler rejeita MIME ausente",file("ficticio.png",""));
  await rejects("Handler rejeita categoria desconhecida",file(),"INVALIDA");
  await rejects("Handler rejeita identificador inválido sem erro SQL",file(),"OUTRO","id-invalido");
  const malformed=await upload(new Request("http://homologacao.test/upload",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}),{params:Promise.resolve({id:absent})});const malformedData=await malformed.json();
  add("Handler retorna JSON 400 para corpo incompatível",malformed.status===400&&malformedData.ok===false);
  const missing=await call(file());add("Handler rejeita processo inexistente sem gravar arquivo",missing.status===404&&missing.data.ok===false);
  await rejects("Handler rejeita extensão incompatível com MIME",file("ficticio.html","image/png"));
  add("Validador aceita exatamente 20 MB",validateAttachment(file("limite.png","image/png",new Uint8Array(MAX_ATTACHMENT_SIZE)),"LAYOUT")===null);
  add("Formatos comerciais e cinco categorias continuam aceitos",[
   ["f.pdf","application/pdf"],["f.JPG","image/jpeg"],["f.png","image/png"],["f.xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],["f.xls","application/vnd.ms-excel"],["f.doc","application/msword"],["f.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document"]
  ].every(([name,type])=>validateAttachment(file(name,type),"OUTRO")===null)&&["OUTRO","LAYOUT","ARTE","PLANILHA","DOCUMENTO"].every(c=>validateAttachment(file(),c)===null));
  await mkdir(root,{recursive:true});dir=await mkdtemp(path.join(root,".homolog44-"));
  const failed=path.join(dir,"metadata");let metadataFailed=false;
  try{await persistAttachment(failed,file(),async()=>{throw Error("Falha fictícia de metadados");});}catch(e){metadataFailed=String(e).includes("Falha fictícia de metadados");}
  add("Falha simulada de metadados remove arquivo órfão",metadataFailed&&(await readdir(failed)).length===0);
  const blocked=path.join(dir,"bloqueado");await writeFile(blocked,"TESTE FICTICIO");let callback=false;let ioFailed=false;
  try{await persistAttachment(blocked,file(),async()=>{callback=true;});}catch{ioFailed=true;}
  add("Falha de armazenamento não grava metadados",ioFailed&&!callback&&(await readFile(blocked,"utf8"))==="TESTE FICTICIO");
  const success=path.join(dir,"sucesso");let stored="";
  const result=await persistAttachment(success,file(),async dest=>{stored=dest;return "METADADO FICTICIO";});
  add("Rotina preserva bytes e resultado após gravação bem-sucedida",result==="METADADO FICTICIO"&&(await readFile(stored)).equals(Buffer.from([1,2,3]))&&(await readdir(success)).length===1);
  const rows=Number((await db.query("SELECT (SELECT count(*) FROM processo_anexos WHERE processo_id=$1)+(SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM processos WHERE id=$1) n",[absent])).rows[0].n);
  let noDirectory=false;try{await stat(path.join(root,"processos",absent));}catch(e){noDirectory=(e as NodeJS.ErrnoException).code==="ENOENT";}
  add("Rejeições não criam processo, pagamento, anexo ou diretório",rows===0&&noDirectory);
  add("Automações seguem desligadas ao concluir",await flags());
  await rm(dir,{recursive:true});let cleaned=false;try{await stat(dir);}catch(e){cleaned=(e as NodeJS.ErrnoException).code==="ENOENT";}dir=undefined;
  add("Diretório temporário e todos os arquivos fictícios removidos",cleaned);
  return Response.json({ok:testes.every(t=>t.passou),total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Rejeições chamam o handler real. Limite exato e compatibilidade usam o validador; falhas de armazenamento/metadados usam a rotina real com callback fictício e diretório temporário próprio. Não valida conteúdo interno dos documentos nem simula falha do banco real. Sem pagamentos, produção, clientes ou mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,300),total:19,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{if(dir)await rm(dir,{recursive:true});}
}
