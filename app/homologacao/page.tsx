"use client";
import {useState} from "react";
export default function HomologacaoPage(){
 const [relatorio,setRelatorio]=useState<any>(null);
 const [carregando,setCarregando]=useState(false);
 async function executar(){
  if(!window.confirm("Executar teste no BANCO ISOLADO? Serão criados cliente, conversa e orçamento FICTÍCIOS, com limpeza ao final. Nenhuma mensagem será enviada."))return;
  setCarregando(true);setRelatorio(null);
  try{
   const r=await fetch("/api/homologacao/teste-ponta-a-ponta",{method:"POST",cache:"no-store"});
   const data=await r.json().catch(()=>({ok:false,erro:"Resposta inválida do servidor"}));
   setRelatorio({...data,httpStatus:r.status});
  }catch(e:any){setRelatorio({ok:false,erro:String(e?.message||e)});}
  finally{setCarregando(false);}
 }
 return <main style={{maxWidth:900,margin:"35px auto",padding:24,fontFamily:"Arial,sans-serif"}}>
 <a href="/">← Voltar ao painel</a>
 <h1>Teste ponta a ponta — homologação</h1>
 <p>Cliente e produtos fictícios → autorização contextual → rotina real de orçamento → PDF. A Meta está bloqueada, os dados são excluídos ao final e a produção não participa.</p>
 <button onClick={executar} disabled={carregando} style={{background:"#14532d",color:"white",padding:"12px 22px",border:0,borderRadius:9,cursor:"pointer",fontWeight:700}}>
 {carregando?"Executando...":"Executar teste cliente → ERP → PDF"}
 </button>
 {relatorio&&<section style={{marginTop:24,padding:20,border:"1px solid #ddd",borderRadius:12}}>
  <h2>{relatorio.ok?"Relatório da execução":"Erro detectado durante o teste"}</h2>
  <p>{relatorio.aprovados??0}/{relatorio.total??(relatorio.etapas?.length||0)} etapas aprovadas</p>
  {relatorio.erro&&<p style={{color:"#b91c1c"}}>{relatorio.erro}</p>}
  {(relatorio.etapas||[]).map((x:any,i:number)=><p key={i}>{x.passou?"✓":"⚠"} {x.nome}</p>)}
  <p><small>Limite: não executa webhook externo, OpenAI nem envios reais de WhatsApp.</small></p>
 </section>}
 </main>;
}
