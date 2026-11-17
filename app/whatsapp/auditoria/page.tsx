"use client";
import {useEffect,useState} from 'react';
export default function AuditoriaAtendimento(){
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 async function carregar(){setError('');try{const r=await fetch('/api/whatsapp/fluxo/auditoria-operacional',{cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.erro||'Não foi possível consultar a auditoria.');setData(d);}catch(e:any){setError(e.message);}}
 useEffect(()=>{void carregar()},[]);
 async function encaminhar(){setBusy(true);setNotice('');setError('');try{const r=await fetch('/api/whatsapp/fluxo/auditoria-operacional',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'encaminhar-falhas-pendentes'})});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.erro||'Não foi possível encaminhar.');setNotice(`${d.encaminhadas} atendimento(s) encaminhado(s) para a equipe. Nenhuma mensagem foi enviada.`);await carregar();}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 const labels:Record<string,string>={HISTORICO_COLETA:'Histórico da coleta',FLUXO_PUBLICADO:'Etapas e retomada',PROVEDOR_IA:'Serviço de IA',OUTRO_ERRO:'Outros erros'};
 const cards:Array<[string,number]>=data?[['Conversas ativas',data.conversas.ativas],['IA ligada',data.conversas.porModo.IA||0],['Conversas com erro registrado',data.conversas.comErro],['Entrada sem resposta há 2 min a 24 h',data.conversas.ultimaEntradaSemSaida2minA24h]]:[];
 const outgoing=(data?.mensagens30dias||[]).filter((r:any)=>r.direcao==='SAIDA');
 return <main style={{maxWidth:1080,margin:'32px auto',padding:'0 24px'}}>
  <a href="/whatsapp">← WhatsApp</a><h1>Auditoria do atendimento</h1><p>Verificação do fluxo publicado e dos registros de atendimento.</p>
  <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'20px 0'}}><button type="button" className="btn" onClick={()=>void carregar()} disabled={busy} data-ui-action="neutral">Atualizar</button><button type="button" className="btn primary" onClick={()=>void encaminhar()} disabled={busy||!data} title={"Ver detalhes"} data-ui-action="neutral">{busy?'Encaminhando…':"Encaminhar falhas"}</button></div>
  <p>O encaminhamento considera somente conversas com IA ligada, erro registrado e última mensagem do cliente ainda sem resposta entre 2 minutos e 24 horas. Preserva a conversa e coloca o atendimento na fila da equipe.</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!data&&!error&&<p>Consultando registros…</p>}
  {data&&<><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:14}}>{cards.map(([label,value])=><div key={String(label)} style={{border:'1px solid #64748b',borderRadius:10,padding:18}}><div>{label}</div><strong style={{fontSize:30}}>{value}</strong></div>)}</div>
   <h2>Fluxo publicado</h2><p>{data.grafo.blocos} etapas · {data.grafo.conexoes} conexões · {data.grafo.opcoes} opções de menu · {data.grafo.problemas.length} problemas estruturais.</p>
   <p>Transferência para atendente: {data.atendimentoHumano.filter((r:any)=>r.ok).length}/{data.atendimentoHumano.length} caminhos verificados.</p>
   <h2>Erros registrados</h2><table><thead><tr><th>Categoria</th><th>Conversas</th></tr></thead><tbody>{Object.entries(data.conversas.erros).map(([name,count])=><tr key={name}><td>{labels[name]||name}</td><td>{String(count)}</td></tr>)}</tbody></table>
   <p>{data.conversas.iaComErroSemFila} conversa(s) com IA ligada e erro registrado fora da fila humana. Registros antigos podem persistir mesmo após atendimento manual.</p>
   <h2>Últimos 30 dias</h2><p>{data.mensagens30dias.reduce((n:number,r:any)=>n+r.quantidade,0)} registros de mensagens. {outgoing.filter((r:any)=>r.status==='FALHA').reduce((n:number,r:any)=>n+r.quantidade,0)} saídas com falha registrada, incluindo envios manuais.</p>
   <p>Follow-ups: {data.configuracao.followups_ativos?'ativados':'desativados'}. IA global: {data.configuracao.automacao_ativa&&data.configuracao.ia_24h&&data.configuracao.fluxo_ia_ativo?'ativada':'desativada'}.</p>
   <p>Consulta: {new Date(data.consultadoEm).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}. Uma entrada sem saída não comprova falha: pode ser lista de jogadores ou espera intencional. Os testes de caminhos não enviam mensagens.</p>
  </>}
 </main>;
}

