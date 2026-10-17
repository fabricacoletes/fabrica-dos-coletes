import type {PlanoFluxo} from "@/lib/whatsapp-flow-execution-plan";
export type ComandoFluxo=
 |{tipo:"TEXTO_APROVADO";blocoId:string;texto:string}
 |{tipo:"CATALOGO";blocoId:string;categoria:"CAMISA"|"COLETE"|"SHORT"|"ABADA"|"COMPLETO"}
 |{tipo:"AGUARDAR_CLIENTE";blocoId:string}
 |{tipo:"BLOQUEADO";blocoId:string;motivo:string};
export function prepararComandosFluxo(plano:PlanoFluxo):ComandoFluxo[]{
 if(!plano.seguro)return [];
 const comandos:ComandoFluxo[]=[];
 for(const passo of plano.passos){
  if(passo.acao==="ENVIAR_TEXTO"){
   if(!passo.texto?.trim())return [{tipo:"BLOQUEADO",blocoId:passo.id,motivo:"Texto aprovado ausente."}];
   comandos.push({tipo:"TEXTO_APROVADO",blocoId:passo.id,texto:passo.texto});
  }else if(passo.acao==="ENVIAR_CATALOGO"){
   const categoria=passo.id==="catalogo-camisas"?"CAMISA":
    passo.id==="catalogo-coletes"?"COLETE":
    passo.id==="catalogo-shorts"?"SHORT":
    passo.id==="catalogo-abadas"?"ABADA":
    passo.id==="catalogo-completo-4"?"COMPLETO":null;
   if(!categoria)return [{tipo:"BLOQUEADO",blocoId:passo.id,motivo:"Categoria do catálogo desconhecida."}];
   comandos.push({tipo:"CATALOGO",blocoId:passo.id,categoria});
  }else if(passo.acao==="AGUARDAR_CLIENTE"){
   comandos.push({tipo:"AGUARDAR_CLIENTE",blocoId:passo.id});
  }else if(!["start","label"].includes(passo.tipo)){
   comandos.push({tipo:"BLOQUEADO",blocoId:passo.id,motivo:"Esta ação exige executor homologado."});
   break;
  }
 }
 return comandos;
}
