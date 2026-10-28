import {estruturaEtapaPublicada,estruturasEtapaEquivalentes} from '@/lib/whatsapp-published-step-identity';
/** Clarification replies are not new questions and must not erase the menu. */
export function ultimaPerguntaConfirmada(fluxo:any,mensagens:any[]){
 const ultima=mensagens.filter(m=>m.direcao==='SAIDA'&&m.raw_json?.origem!=='ESCLARECIMENTO_IA').at(-1);
 if(!ultima||ultima.enviado_por||ultima.tipo!=='TEXT'||ultima.raw_json?.origem!=='FLUXO_PUBLICADO_ESTRITO')return null;
 const meta=ultima.raw_json,no=fluxo.nodes.find((n:any)=>n.id===meta.bloco&&n.type==='ai');
 if(!no)return null;
 const mesmaVersao=new Date(meta.publicado_em).getTime()===new Date(fluxo.publicado_em).getTime();
 if(!mesmaVersao&&!estruturasEtapaEquivalentes(meta.estrutura_bloco,estruturaEtapaPublicada(fluxo,no.id)))return null;
 return {bloco_atual:no.id,aguardando_cliente:true,mensagem_id:ultima.id};
}
