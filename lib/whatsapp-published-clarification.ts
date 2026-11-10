import {perguntasPublicadas,resumirDadosPublicados} from '@/lib/whatsapp-published-budget-data';
/** Repeat the actual published question, with only its already confirmed facts. */
export function esclarecimentoPublicado(fluxo:any,estado:any,memoria?:any){
 const no=fluxo.nodes.find((n:any)=>n.id===estado.bloco_atual&&n.type==='ai');
 if(!no||!estado.aguardando_cliente)return null;
 let text=String(no.text||'').replace(/\\n/g,'\n').trim();
 if(/\{(?:resumo_do_orcamento|perguntas_dados_faltantes)\}/.test(text)){
  if(!memoria?.__coleta_publicada||new Date(memoria.__coleta_publicada.versao).getTime()!==new Date(fluxo.publicado_em).getTime())return null;
  try{
   const coleta=resumirDadosPublicados(memoria);
   if(text.includes('{resumo_do_orcamento}')){if(!coleta.completo)return null;text=text.replace('{resumo_do_orcamento}',()=>coleta.resumo);}
   if(text.includes('{perguntas_dados_faltantes}')){
    const pergunta=fluxo.nodes.find((n:any)=>n.id==='solicitar-dados-orcamento-pos-catalogo'&&n.type==='ai');
    if(!pergunta||!coleta.faltantes.length)return null;
    text=text.replace('{perguntas_dados_faltantes}',()=>perguntasPublicadas(pergunta.text,coleta.faltantes,coleta.dados));
   }
  }catch{return null;}
 }
 if(!text||/\{[a-z_][a-z0-9_]*\}/i.test(text))return null;
 const choices=(no.choices||[]).filter((v:string)=>v.trim());
 if(choices.length&&!choices.every((v:string)=>text.split('\n').some(l=>l.trim()===v.trim())))text+='\n\n'+choices.join('\n');
 return text;
}
