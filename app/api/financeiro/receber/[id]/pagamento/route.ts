import {registrarBaixaManual} from "@/lib/financeiro-baixa-manual";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const {id}=await context.params;
 return registrarBaixaManual(request,id,"RECEBER");
}
