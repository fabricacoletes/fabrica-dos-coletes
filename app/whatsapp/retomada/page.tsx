"use client";
import {useEffect,useState} from 'react';
import AppShell from '@/components/ui/AppShell';
const texto='Olá! Aqui é da Fábrica dos Coletes. Podemos continuar seu atendimento por aqui?';
export default function RetomadaPage(){
 const [dados,setDados]=useState<any>(null),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState('');
 async function atualizar(){
  const r=await fetch('/api/whatsapp/retomada/modelos',{cache:'no-store'}),d=await r.json();
  if(!r.ok)throw Error(d.erro||'Não foi possível consultar o status.');setDados(d);
 }
 useEffect(()=>{atualizar().catch(e=>setErro(e.message));},[]);
 async function cadastrar(){
  if(ocupado)return;setOcupado(true);setErro('');setAviso('');
  try{const r=await fetch('/api/whatsapp/retomada/modelos',{method:'POST'}),d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.erro||'Não foi possível cadastrar.');setAviso(d.existente?'O modelo já está cadastrado na Meta.':'Modelo cadastrado na Meta. Nenhuma mensagem foi enviada aos clientes.');await atualizar();}
  catch(e:any){setErro(e.message||'Não foi possível confirmar o cadastro. Atualize o status antes de tentar novamente.');}
  finally{setOcupado(false);}
 }
 const modelo=dados?.modelos?.find((m:any)=>m.nome==='retomar_atendimento'&&m.idioma==='pt_BR');
 const status=modelo?.status;
 return <AppShell title="Painel de Controle"><main className="content standalone" style={{maxWidth:760,margin:'0 auto',padding:24}}>
  <a href="/whatsapp">← Voltar ao WhatsApp</a>
  <h1>Mensagem de retomada</h1>
  <p>Mensagem usada para retomar o atendimento após o encerramento do prazo de 24 horas.</p>
  <div style={{border:'1px solid #dce2e8',borderRadius:12,padding:24,margin:'24px 0',background:'var(--surface,#fff)'}}>
   <h2 style={{fontSize:18}}>Texto da mensagem</h2><p style={{fontSize:17,lineHeight:1.6}}>{texto}</p>
   <p><strong>Status: </strong>{dados?.disponivel?'Aprovado — botão Retomar disponível':status==='PENDING'?'Aguardando aprovação da Meta':status==='REJECTED'?'Recusado pela Meta':status||'Ainda não cadastrado'}</p>
   {dados?.disponivel?<p>Depois do envio pelo botão Retomar, aguarde a resposta do cliente para continuar a conversa.</p>:null}
  </div>
  {erro?<p role="alert" style={{color:'#dc2626'}}>{erro}</p>:null}
  {aviso?<p role="status">{aviso}</p>:null}
  <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
   <button type="button" className="button-secondary" disabled={ocupado} onClick={()=>{setErro('');atualizar().catch(e=>setErro(e.message));}} data-ui-action="neutral">Atualizar status</button>
   {!modelo&&!dados?.disponivel?<button type="button" className="primary" disabled={ocupado||!dados} onClick={cadastrar} title={"Ver detalhes"} data-ui-action="add">{ocupado?'Cadastrando...':"Cadastrar modelo"}</button>:null}
  </div>
 </main></AppShell>;
}

