import {NextRequest,NextResponse} from 'next/server';
import {catalogoLink,catalogoPublico,criarTokenLink,validarTokenLink,registrarPedidoLink} from '@/lib/public-quote';
import {validarPedidoLink} from '@/lib/public-quote-rules';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 try{
  const token=criarTokenLink();
  const r=NextResponse.json({produtos:catalogoPublico(await catalogoLink()),token},{headers:{'Cache-Control':'no-store'}});
  r.cookies.set('fdc_quote',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/api/orcamento-online',maxAge:7200});return r;
 }catch{return NextResponse.json({erro:'Não foi possível carregar os produtos. Tente novamente.'},{status:503});}
}
export async function POST(request:NextRequest){
 let origemValida=false;try{origemValida=new URL(request.headers.get('origin')||'').host===request.headers.get('host');}catch{}
 if(!origemValida)return NextResponse.json({erro:'Atualize a página e tente novamente.'},{status:403});
 if(Number(request.headers.get('content-length')||0)>12000)return NextResponse.json({erro:'Solicitação muito grande.'},{status:413});
 let body:any,id:string;
 try{
  const raw=await request.text();if(raw.length>12000)throw Error('Solicitação muito grande.');body=JSON.parse(raw);
  if(!body.token||body.token!==request.cookies.get('fdc_quote')?.value)throw Error('Atualize a página e tente novamente.');
  id=validarTokenLink(body.token);
  validarPedidoLink(body,await catalogoLink());
 }catch(e:any){return NextResponse.json({erro:e.message||'Confira os dados informados.'},{status:400});}
 try{
  const ip=request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||request.headers.get('x-real-ip')||'unknown';
  const result=await registrarPedidoLink(id!,body,ip);
  return NextResponse.json(result,{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({erro:'Não foi possível concluir agora. Sua solicitação pode estar em conferência. Evite reenviar e fale com a equipe.'},{status:503});}
}
