const digits=v=>String(v||'').replace(/\D/g,'');
function selecionarMensagemOriginal(candidates,phone,timestamp){
 const matches=candidates.filter(m=>!m.fromMe&&!m.isStatus&&m.type==='chat'&&digits(m.from)===digits(phone)&&Number(m.timestamp)===Number(timestamp));
 if(matches.length!==1)return {ok:false,reason:matches.length?'AMBIGUA':'NAO_LOCALIZADA'};
 const m=matches[0];
 if(!m.id||typeof m.body!=='string'||!m.body.trim()||m.body.length>20000)return {ok:false,reason:'SEM_TEXTO'};
 return {ok:true,message:{id:String(m.id),from:digits(m.from),timestamp:Number(m.timestamp),text:m.body}};
}
module.exports={selecionarMensagemOriginal};
