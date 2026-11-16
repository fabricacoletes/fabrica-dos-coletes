import {createHash,timingSafeEqual} from "node:crypto";
export function executorSuporteAutorizado(request:Request){
 const configured=process.env.FDC_SUPPORT_WORKER_TOKEN;
 if(!configured||configured.length<32)return false;
 const value=(request.headers.get("authorization")||"").replace(/^Bearer /,"");
 return timingSafeEqual(createHash("sha256").update(value).digest(),createHash("sha256").update(configured).digest());
}

