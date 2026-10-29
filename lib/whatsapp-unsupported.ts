export function detalhesMensagemIndisponivel(raw:any){
 const errors=Array.isArray(raw?.errors)?raw.errors:[];
 const code=errors.map((e:any)=>Number(e.code)).find((n:number)=>Number.isInteger(n)&&n>0)||null;
 const anuncio=raw?.referral?.source_type==='ad';
 return {codigo:code,anuncio,titulo:anuncio?'Mensagem vinculada a anúncio':'Conteúdo indisponível na integração',
  explicacao:code===131060?'A Meta restringiu a exibição desta mensagem na integração. Podemos tentar recuperar o texto original pela conexão do WhatsApp Web.':
   'O conteúdo não está disponível aqui. Tente recuperar o texto original pela conexão do WhatsApp Web.'};
}
export function textoOriginalRecebido(raw:any){
 const text=raw?.text?.body;
 return typeof text==='string'&&text.trim()&&text.length<=20000?text:null;
}
