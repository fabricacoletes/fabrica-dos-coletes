import fs from "node:fs/promises";
import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {storageSummary,archiveLocalBatch} from "@/lib/private-file-storage";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function volume(root:string){try{const s=await fs.statfs(root);const total=s.blocks*s.bsize,free=s.bavail*s.bsize;return {total,free,used:total-free,percent:Math.round((total-free)/total*100)};}catch{return null;}}
export async function GET(){
 if(!await getSession())return Response.json({erro:"Não autorizado"},{status:401});
 const files=await storageSummary();const web=await volume(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads");
 let worker:any=null;
 const base=String(process.env.WHATSAPP_PROFILE_SERVICE_URL||"").replace(/\/$/,"");
 if(base&&process.env.FDC_STORAGE_WORKER_TOKEN){try{const r=await fetch(base+"/storage",{headers:{"x-worker-token":process.env.FDC_STORAGE_WORKER_TOKEN},signal:AbortSignal.timeout(5000),cache:"no-store"});if(r.ok)worker=await r.json();}catch{}}
 let samples:any[]=[];
 if(files.configured)try{samples=(await db.query(`SELECT m.id,m.tipo FROM whatsapp_thread_mensagens m JOIN storage_files sf ON sf.local_path=m.media_path WHERE sf.local_removed_at IS NOT NULL ORDER BY sf.verified_at DESC LIMIT 3`)).rows;}catch{}
 return Response.json({files,web,worker,samples},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(request:Request){
 if(!await getSession())return Response.json({erro:"Não autorizado"},{status:401});
 const origin=request.headers.get("origin");if(origin&&new URL(origin).host!==request.headers.get("host")&&new URL(origin).host!==request.headers.get("x-forwarded-host"))return Response.json({erro:"Origem inválida"},{status:403});
 try{return Response.json(await archiveLocalBatch(500));}catch{return Response.json({erro:"Não foi possível migrar. Os arquivos locais foram preservados."},{status:503});}
}
