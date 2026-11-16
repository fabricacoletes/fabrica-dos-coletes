import {S3Client,PutObjectCommand,GetObjectCommand,HeadObjectCommand} from "@aws-sdk/client-s3";
import fs from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import {db} from "@/lib/db";

const ROOT=path.resolve(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads");
const GROUPS=new Set(["whatsapp","comprovantes","processos","whatsapp-catalogo","whatsapp-comandos","clientes","suporte"]);
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
export function storageConfigured(){return process.env.FDC_STORAGE_ENABLED==="true"&&["ENDPOINT","BUCKET","REGION","ACCESS_KEY_ID","SECRET_ACCESS_KEY"].every(k=>Boolean(process.env["FDC_STORAGE_"+k]));}
function s3(){return new S3Client({endpoint:process.env.FDC_STORAGE_ENDPOINT,region:process.env.FDC_STORAGE_REGION||"auto",credentials:{accessKeyId:process.env.FDC_STORAGE_ACCESS_KEY_ID!,secretAccessKey:process.env.FDC_STORAGE_SECRET_ACCESS_KEY!},maxAttempts:2,requestHandler:{requestTimeout:30000,connectionTimeout:5000}});}
const bucket=()=>process.env.FDC_STORAGE_BUCKET!;
export function managedPath(file:string){const rel=path.relative(ROOT,path.resolve(file));return !rel.startsWith("..")&&!path.isAbsolute(rel)&&GROUPS.has(rel.split(path.sep)[0]);}
let schema:Promise<unknown>|null=null;
export async function ensureStorageSchema(){
 if(!schema)schema=db.query(`CREATE TABLE IF NOT EXISTS storage_files(local_path text PRIMARY KEY,object_key text NOT NULL,sha256 text NOT NULL,bytes bigint NOT NULL,verified_at timestamptz NOT NULL DEFAULT now(),local_removed_at timestamptz);CREATE INDEX IF NOT EXISTS storage_files_key_idx ON storage_files(object_key);`).catch(e=>{schema=null;throw e});
 await schema;
}
async function objectBytes(key:string){const r=await s3().send(new GetObjectCommand({Bucket:bucket(),Key:key}));if(!r.Body)throw Error("Objeto sem conteúdo");return Buffer.from(await r.Body.transformToByteArray());}
async function verifiedObject(bytes:Buffer){
 const hash=sha(bytes),key="sha256/"+hash.slice(0,2)+"/"+hash;
 let exists=false;try{const h=await s3().send(new HeadObjectCommand({Bucket:bucket(),Key:key}));exists=h.ContentLength===bytes.length&&h.Metadata?.sha256===hash;}catch(e:any){if(e?.$metadata?.httpStatusCode!==404&&e?.name!=="NotFound")throw e;}
 if(!exists)await s3().send(new PutObjectCommand({Bucket:bucket(),Key:key,Body:bytes,ContentType:"application/octet-stream",Metadata:{sha256:hash}}));
 const check=await objectBytes(key);if(check.length!==bytes.length||sha(check)!==hash)throw Error("Falha de integridade no armazenamento");
 return {hash,key};
}
async function register(file:string,bytes:Buffer){
 await ensureStorageSchema();const {hash,key}=await verifiedObject(bytes);
 await db.query(`INSERT INTO storage_files(local_path,object_key,sha256,bytes) VALUES($1,$2,$3,$4) ON CONFLICT(local_path) DO UPDATE SET object_key=EXCLUDED.object_key,sha256=EXCLUDED.sha256,bytes=EXCLUDED.bytes,verified_at=now(),local_removed_at=NULL`,[file,key,hash,bytes.length]);
 return {hash,key};
}
export async function readStoredFile(file:string):Promise<Buffer<ArrayBuffer>>{
 try{return Buffer.from(await fs.readFile(file));}catch(e:any){if(e.code!=="ENOENT"||!managedPath(file)||!storageConfigured())throw e;}
 await ensureStorageSchema();const row=(await db.query("SELECT object_key,sha256,bytes FROM storage_files WHERE local_path=$1",[file])).rows[0];
 if(!row)throw Object.assign(Error("Arquivo não encontrado"),{code:"ENOENT"});
 const bytes=await objectBytes(row.object_key);if(bytes.length!==Number(row.bytes)||sha(bytes)!==row.sha256)throw Error("Falha de integridade ao abrir arquivo");return bytes;
}
export async function writeStoredFile(file:string,bytes:Buffer,options?:any){
 if(storageConfigured()&&managedPath(file)){
  try{await register(file,bytes);return;}catch{console.warn("[storage] armazenamento privado indisponível; preservando cópia local");}
 }
 await fs.writeFile(file,bytes,options);
}
export async function storageSummary(){
 const configured=storageConfigured();if(!configured)return {configured:false,files:0,bytes:0,uniqueBytes:0,uniqueFiles:0,freedBytes:0};
 await ensureStorageSchema();const r=(await db.query(`SELECT count(*)::int AS files,COALESCE(sum(bytes),0) AS bytes,COALESCE(sum(bytes) FILTER(WHERE local_removed_at IS NOT NULL),0) AS freed_bytes FROM storage_files`)).rows[0];
 const u=(await db.query("SELECT count(*)::int AS files,COALESCE(sum(bytes),0) AS bytes FROM (SELECT object_key,max(bytes) AS bytes FROM storage_files GROUP BY object_key) x")).rows[0];
 return {configured,files:r.files,bytes:Number(r.bytes),uniqueFiles:u.files,uniqueBytes:Number(u.bytes),freedBytes:Number(r.freed_bytes)};
}
export async function archiveLocalBatch(limit=100,maxBytes=64*1024*1024){
 if(!storageConfigured())throw Error("Armazenamento privado não configurado");
 await ensureStorageSchema();const client=await db.connect();let locked=false;
 try{
  locked=Boolean((await client.query("SELECT pg_try_advisory_lock(19051105) AS locked")).rows[0].locked);
  if(!locked)return {busy:true,moved:0,freedBytes:0,remaining:true};
  const files:{file:string;size:number;mtime:number}[]=[];let scanned=0;
  async function walk(dir:string,depth=0){if(depth>8||scanned>40000)return;let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch{return;}
   for(const e of entries){if(++scanned>40000)break;const f=path.join(dir,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())await walk(f,depth+1);else if(e.isFile()){
    const st=await fs.lstat(f);if(st.isFile()&&Date.now()-st.mtimeMs>10*60*1000&&!/\.(tmp|part|partial|temp)$/i.test(e.name))files.push({file:f,size:st.size,mtime:st.mtimeMs});
   }}
  }
  for(const group of GROUPS)await walk(path.join(ROOT,group));
  files.sort((a,b)=>b.size-a.size);let moved=0,freedBytes=0,processed=0,failed=0;
  const root=await fs.realpath(ROOT);const started=Date.now();
  let next=0,claimed=0;
  async function worker(){while(next<files.length){
   if(claimed>=limit||processed>=maxBytes||Date.now()-started>40000)break;
   const f=files[next++];claimed++;processed+=f.size;
   try{
    const canonical=await fs.realpath(f.file);if(!canonical.startsWith(root+path.sep)||!managedPath(canonical))continue;
    const before=await fs.lstat(f.file);if(!before.isFile()||before.isSymbolicLink()||before.mtimeMs!==f.mtime)continue;
    const bytes=await fs.readFile(f.file);const registered=await register(f.file,bytes);
    // register already re-read and verified the full remote bytes before returning.
    const after=await fs.lstat(f.file);if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ino!==before.ino)continue;
    await fs.unlink(f.file);await db.query("UPDATE storage_files SET local_removed_at=now() WHERE local_path=$1 AND sha256=$2",[f.file,registered.hash]);
    moved++;freedBytes+=bytes.length;
   }catch{failed++;}
  }
  }
  await Promise.all(Array.from({length:4},()=>worker()));
  return {busy:false,moved,freedBytes,failed,remaining:files.length>moved,eligible:files.length};
 }finally{if(locked)await client.query("SELECT pg_advisory_unlock(19051105)");client.release();}
}


