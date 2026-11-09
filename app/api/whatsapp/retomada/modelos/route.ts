import {getSession} from '@/lib/auth';
import {listarModelosRetomada} from '@/lib/whatsapp-reengagement';
export async function GET(){
 if(!await getSession())return Response.json({erro:'Não autorizado.'},{status:401});
 try{const r=await listarModelosRetomada();return Response.json({modelos:r.modelos,disponivel:Boolean(r.modelo)},{headers:{'Cache-Control':'no-store'}});}
 catch(e:any){return Response.json({erro:e.message},{status:503});}
}

export async function POST(){
 if(!await getSession())return Response.json({erro:'Não autorizado.'},{status:401});
 try{const {cadastrarModeloRetomada}=await import('@/lib/whatsapp-reengagement');return Response.json({ok:true,...await cadastrarModeloRetomada()});}
 catch(e:any){return Response.json({erro:e.message||'Não foi possível cadastrar o modelo.'},{status:409});}
}
