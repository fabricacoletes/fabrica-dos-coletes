"use client";
import {useState} from "react";
type Report={ok?:boolean;erro?:string;total?:number;aprovados?:number;testes?:Array<{nome:string;passou:boolean}>;etapas?:Array<{nome:string;passou:boolean}>;limite?:string;openAiConfigurada?:boolean;openAiExecutada?:boolean;[key:string]:any};
const suites=[
 {id:"ia",titulo:"1. IA — segurança contextual",explicacao:"11 testes com autorização real, validação de catálogo fictício e bloqueios. Não chama OpenAI."},
 {id:"webhook",titulo:"2. Webhook — mensagens simuladas",explicacao:"11 testes com SQL real de deduplicação, mensagens fora de ordem e rollback; não chama webhook externo."},
 {id:"followups",titulo:"3. Follow-ups integrados",explicacao:"16 testes com relógio simulado, reserva idempotente, resposta do cliente e rollback; sem cron nem Meta."},
 {id:"ponta-a-ponta",titulo:"4. Cliente → ERP → PDF",explicacao:"8 verificações com cliente/orçamento fictícios gerados e excluídos no banco isolado."},
 {id:"openai-real",titulo:"5. OpenAI real — teste isolado",explicacao:"3 testes reais de compreensão via API OpenAI. Sem WhatsApp, sem gravação e sem produção. A API pode gerar cobrança."},
 {id:"ia-30",titulo:"6. OpenAI real — 30 cenários",explicacao:"30 mensagens fictícias independentes, classificadas pela OpenAI real. Não testa diálogo completo. Não envia WhatsApp; a API pode gerar cobrança."},
 {id:"ia-fluxo-real",titulo:"7. IA real — rotina de atendimento",explicacao:"8 conversas fictícias de uma mensagem com processarMensagemIA, catálogo e banco isolado; limpeza automática. Não envia WhatsApp. API com cobrança."},
 {id:"ia-multiturn",titulo:"8. IA real — diálogos multietapa",explicacao:"5 diálogos fictícios com 2 a 3 mensagens, estado preservado e rotina real da IA. Sem geração de orçamentos ou WhatsApp. API com cobrança."},
 {id:"erp-integracao",titulo:"9. ERP — atualização e PDF",explicacao:"9 verificações determinísticas de autorização, prevenção de duplicidade, alteração de quantidade, recálculo e PDF no banco isolado. Sem Meta e sem chamadas OpenAI."},
 {id:"ia-erp-real",titulo:"10. OpenAI real → ERP → PDF",explicacao:"Integra IA real, contexto, dados retornados pelo modelo, autorização e criação de orçamento no banco isolado. Bloqueia se faltar confirmação. Sem WhatsApp."},
 {id:"pipeline-whatsapp",titulo:"11. Pipeline WhatsApp — segurança e eventos",explicacao:"11 verificações de entrada simulada, deduplicação, ordenação, autorização e rollback. Não chama a Meta, workers nem a IA real."},
 {id:"estabilidade",titulo:"12. Estabilidade — rajadas e janela de 10 segundos",explicacao:"10 verificações com timestamps fictícios, mensagens rápidas, idempotência e rollback. Não chama HTTP externo nem reinicia workers."},
 {id:"recuperacao",titulo:"13. Recuperação — falha e retentativa",explicacao:"10 verificações de Chave Geral, reconciliador real bloqueado, erro SQL simulado, recuperação, idempotência e rollback. Não reinicia serviços."},
 {id:"webhook-http",titulo:"14. Webhook HTTP — bloqueio em homologação",explicacao:"6 verificações chamando o handler real localmente: bloqueio 403, assinaturas falsas, payload inválido e ausência de gravações. Sem Meta."},
 {id:"workers",titulo:"15. Workers — retomada simulada",explicacao:"7 verificações de proteção do reconciliador, consulta de pendências, reentrega e rollback. Não reinicia serviços reais."},
 {id:"meta-conexao",titulo:"16. Meta — proteção do endpoint",explicacao:"6 verificações locais de isolamento do webhook. Não comprova conectividade, QR ou sessão Meta real."},
 {id:"operacao-integrada",titulo:"17. Operação — conversa fictícia",explicacao:"8 verificações de recebimento, ordenação, duplicatas e isolamento no banco. Não executa atendimento completo real."},
 {id:"auditoria-final",titulo:"18. Auditoria — barreiras operacionais",explicacao:"6 verificações de banco, bloqueio de webhook, Chave Geral e ambiente. Não certifica prontidão de produção."},
 {id:"atendimento-ia",titulo:"21. Atendimento IA — execução isolada",explicacao:"7 verificações com OpenAI real, resposta sem aceite, bloqueio de envio e limpeza dos dados fictícios. A API pode gerar cobrança; sem Meta."},
 {id:"erp-operacional",titulo:"22. ERP — regras financeiras e autorização",explicacao:"10 verificações reais de autorização, entrada Pix de 60%, cartão, reposição, quitação e estruturas do banco. Não movimenta estoque ou registra pagamentos."},
 {id:"auditoria-operacional",titulo:"23. Auditoria operacional — preparação controlada",explicacao:"9 verificações das barreiras de segurança e relatório de pendências reais. Aprovação não autoriza ativar automações."},
 {id:"entrada-acordada",titulo:"24. Entrada acordada — gravação e regras",explicacao:"10 verificações de persistência, renegociação, bloqueio da produção e quitação no PostgreSQL isolado. Não testa a interface HTTP."},
 {id:"transicao-producao",titulo:"25. Transição para produção — regras financeiras",explicacao:"10 verificações das regras reais de mudança de status, entrada negociada e quitação. Não movimenta estoque."},
 {id:"integracao-producao",titulo:"26. Produção integrada — banco isolado",explicacao:"10 verificações da rotina real de produção, com estoque e calendário temporários, controle de duplicação e rollback."},
 {id:"api-status",titulo:"27. API HTTP — rejeição de operações inválidas",explicacao:"4 verificações com a rota HTTP real de status, autenticação e consulta isolada. Não altera vendas ou estoque."},
 {id:"api-edicao-venda",titulo:"28. API de vendas — validação de edição",explicacao:"8 verificações com PATCH real para rejeitar valores inválidos e operações sobre pedidos inexistentes. Não executa pagamentos nem produção."},
 {id:"ciclo-financeiro",titulo:"29. Ciclo financeiro e produção — transação isolada",explicacao:"9 verificações de pagamento fictício, entrada negociada, início real da produção e quitação, com tabelas temporárias e rollback."},
 {id:"api-pagamento",titulo:"30. Pagamentos — rejeições via API real",explicacao:"6 verificações de rejeições por POST real, com parâmetros inválidos e venda inexistente. Não registra pagamentos válidos."},
 {id:"comprovantes-etiquetas",titulo:"31. Comprovantes — classificação e segurança financeira",explicacao:"8 verificações da classificação de anexos e da separação entre comprovante, pagamento confirmado e entrada negociada. Não altera etiquetas."},
 {id:"troca-etiquetas",titulo:"32. Etiquetas — transição real isolada",explicacao:"6 verificações da função real de etiquetas usando tabelas temporárias e rollback. Sem exigir 60%, sem Meta e sem pagamentos."},
 {id:"comprovante-fluxo",titulo:"33. Comprovante e etiqueta — fluxo isolado",explicacao:"8 verificações integrando classificador, troca real de etiqueta e validação financeira, em transação revertida. Sem Meta ou confirmação bancária."},
 {id:"comprovante-visao",titulo:"34. Comprovantes — visão real isolada",explicacao:"18 verificações com cinco imagens fictícias analisadas pela OpenAI real: 30%, 40%, 50%, agendamento e orçamento. Não grava pagamentos nem converte orçamentos. API com cobrança."},
 {id:"visao-etiquetas",titulo:"35. Visão real → etiquetas — integração isolada",explicacao:"16 verificações integrando cinco imagens fictícias da OpenAI real e transições de etiquetas em tabelas temporárias, com rollback. Sem pagamento ou conversão automática. API com cobrança."},
 {id:"conversao-manual",titulo:"36. Conversão manual — percentuais e isolamento",explicacao:"Testa a rotina usada pela API com 0%, 30%, 40% e 50%, tabelas temporárias e rollback, além das rejeições do handler real. Não certifica cliques no formulário de orçamento nem confirmação bancária."},
 {id:"visao-limites",titulo:"37. Visão real — valores ausentes e cópia alterada",explicacao:"11 verificações com valor oculto, recorte sem valor e cópia alterada contendo instrução maliciosa. Sem registro financeiro, Meta ou conversão. Não autentica documentos. API com cobrança."}
,
 {id:"conversao-interface",titulo:"38. Conversão manual pela interface",explicacao:"Prepare orçamento fictício, aprove TESTE UI38 em Orçamentos e volte para verificar e limpar. O relatório confere oito condições no banco isolado, sem pagamentos ou mensagens."}
, {id:"edicao-interface",titulo:"39. Edição de venda pela interface",explicacao:"Prepare venda TESTE UI39, edite quantidade, total, entrada e observação em Vendas. Salve duas vezes e reabra. Onze verificações e limpeza sem pagamentos ou produção."}
, {id:"bloqueios-interface",titulo:"40. Produção e entrega — bloqueios pela interface",explicacao:"Prepare TESTE UI40 sem pagamentos. Em Vendas, tente salvar Prensa e Entregue e confira as rejeições. Sete verificações de persistência e limpeza; nenhuma produção real."}
, {id:"ciclo-interface",titulo:"41. Ciclo positivo — pagamento, produção e entrega pela interface",explicacao:"Prepare TESTE UI41. Registre pagamentos fictícios de 360 e 840 manualmente e avance Prensa → Costura → Material em Loja → Entregue. Confira os checkpoints após entrada e Prensa. Doze verificações finais e limpeza de todos os dados próprios."}
, {id:"layout-interface",titulo:"42. Anexos e aprovação manual de layout pela interface",explicacao:"Prepare TESTE UI42. Anexe o PNG fictício como Layout, confira o checkpoint, abra o arquivo e aprove manualmente. Doze verificações de persistência, segurança financeira e limpeza de dados e arquivo."}
, {id:"layout-api",titulo:"43. Aprovação de layout — rejeições e idempotência do handler real",explicacao:"Doze verificações com quatro processos fictícios: orçamento, cancelado, inativo e venda ativa. Confere aprovação repetida sem duplicar data/histórico e limpa dados próprios. Sem pagamentos, produção ou Meta."}, {id:"anexos-limites",titulo:"44. Anexos — limites, rejeições e recuperação de falhas",explicacao:"Dezenove verificações do handler, validação de 20 MB, formatos e categorias, limpeza de arquivo após falha simulada de metadados e falha de armazenamento em diretório temporário próprio. Sem pagamentos, clientes ou Meta."}, {id:"comprovante-pagamento",titulo:"45. Pagamento manual fictício — comprovante e rejeições",explicacao:"Vinte verificações dos handlers reais: rejeições sem arquivos órfãos, pagamento manual de 30%, anexo PNG fictício, leitura com vínculo ao pedido e limpeza. Sem confirmação bancária, produção ou Meta."}, {id:"comprovante-interface",titulo:"46. Comprovante pela interface — rejeição e persistência após redeploy",explicacao:"Prepare TESTE UI46. Tente R$ 360 com TXT e confira rejeição. Registre manualmente R$ 360 com PNG fictício, observação HOMOLOG_UI46_PAGAMENTO. Confira checkpoint, faça redeploy isolado, reabra arquivo e volte para dezesseis verificações e limpeza."}, {id:"comprovantes-formatos-interface",titulo:"47. JPG/PDF e cartão 3x pela interface",explicacao:"Prepare TESTE UI47. Pix 360 com JPG fictício e observação HOMOLOG_UI47_JPG. Abra JPG e confira checkpoint. Depois Cartão 3x com PDF fictício e observação HOMOLOG_UI47_PDF. Abra PDF, reabra venda e confira dezenove verificações e limpeza."}, {id:"nomes-interface",titulo:"48. Nomes com números — leitura e edição pela interface",explicacao:"Prepare Teste 7MC UI48. Confira números no cliente/equipe. Na aba Pedido altere equipe para BABA 7MC UI48, salve, recarregue e reabra. Vinte verificações da função compartilhada, persistência e limpeza; sem pagamentos ou mensagens."}, {id:"carregamento-venda-interface",titulo:"49. Carregamento seguro do modal de Vendas",explicacao:"Prepare Teste UI49. Observe carregamento sem formulário, aguarde e confira checkpoint. Altere observação para HOMOLOG_UI49_EDITADA, salve e verifique/limpe. Depois abra a linha removida sem atualizar Vendas: erro sem formulário. Doze verificações de persistência/limpeza."}
];
export default function HomologacaoPage(){
 const [resultados,setResultados]=useState<Record<string,Report>>({});
 const [executando,setExecutando]=useState<string|null>(null);
 const [confirmado,setConfirmado]=useState(false);
 async function executar(id:string,acao?:string){
  if(!confirmado||executando)return;
  setExecutando(id);
  try{
   const path=id==="ponta-a-ponta"?"/api/homologacao/teste-ponta-a-ponta":"/api/homologacao/testes/"+id;
   const r=await fetch(path,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:acao?JSON.stringify({acao}):undefined});
   const d=await r.json().catch(()=>({ok:false,erro:"Resposta inválida"}));
   setResultados(v=>({...v,[id]:{...d,httpStatus:r.status}}));
  }catch(e:any){setResultados(v=>({...v,[id]:{ok:false,erro:String(e?.message||e)}}));}
  finally{setExecutando(null);}
 }
 return <main style={{maxWidth:960,margin:"32px auto",padding:22,fontFamily:"Arial,sans-serif"}}>
  <a href="/">← Voltar ao painel</a>
  <h1>Baterias de homologação</h1>
  <p>Banco próprio; nenhum cliente da produção; WhatsApp bloqueado. Os testes de banco usam transações revertidas ou limpeza de registros fictícios.</p>
  <label style={{display:"block",padding:16,background:"#fef3c7",borderRadius:8}}><input type="checkbox" checked={confirmado} onChange={e=>setConfirmado(e.target.checked)} disabled={Boolean(executando)}/> Confirmo a execução dos testes com dados fictícios em homologação. Os testes de OpenAI podem gerar cobrança na API.</label>
  {suites.map(s=><section key={s.id} style={{margin:"18px 0",padding:20,border:"1px solid #ddd",borderRadius:12}}>
   <h2>{s.titulo}</h2><p>{s.explicacao}</p>
   <button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,["conversao-interface","edicao-interface","bloqueios-interface","ciclo-interface","layout-interface","comprovante-interface","comprovantes-formatos-interface","nomes-interface","carregamento-venda-interface"].includes(s.id)?"verificar":undefined)} style={{background:"#14532d",color:"#fff",padding:"11px 18px",border:0,borderRadius:8,fontWeight:700,cursor:"pointer"}}>
    {executando===s.id?"Executando...":["conversao-interface","edicao-interface","bloqueios-interface","ciclo-interface","layout-interface","comprovante-interface","comprovantes-formatos-interface","nomes-interface","carregamento-venda-interface"].includes(s.id)?"Verificar e limpar fixture":"Executar esta bateria"}
   </button>
   {s.id==="conversao-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar orçamento fictício UI38</button><p><a href="/orcamentos">Abrir Orçamentos para aprovar TESTE UI38</a></p></>}
   {s.id==="edicao-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI39</button><p><a href="/vendas">Abrir Vendas para editar TESTE UI39</a></p></>}
   {s.id==="bloqueios-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI40</button><p><a href="/vendas">Abrir Vendas para testar bloqueios UI40</a></p></>}
   {s.id==="ciclo-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI41</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"parcial")}>Conferir entrada parcial UI41</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"producao")}>Conferir produção UI41</button><p><a href="/vendas">Abrir Vendas para ciclo UI41</a></p></>}
   {s.id==="layout-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI42</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"anexo")}>Conferir anexo UI42</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"limpar-ausente")}>Limpar fixture UI42 com arquivo ausente</button><p><a href="/vendas">Abrir Vendas para anexos e layout UI42</a></p></>}
   {s.id==="carregamento-venda-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI49</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"checkpoint")}>Conferir carregamento UI49</button><p><a href="/vendas">Abrir Vendas para carregamento UI49</a></p></>}
   {s.id==="nomes-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI48</button><p><a href="/vendas">Abrir Vendas para nomes UI48</a></p></>}
   {s.id==="comprovantes-formatos-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI47</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"checkpoint")}>Conferir JPG e Pix parcial UI47</button><p><a href="/vendas">Abrir Vendas para comprovantes UI47</a></p></>}
   {s.id==="comprovante-interface"&&<><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"preparar")}>Preparar venda fictícia UI46</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"rejeicao")}>Conferir rejeição UI46</button><button disabled={!confirmado||Boolean(executando)} onClick={()=>executar(s.id,"checkpoint")}>Conferir comprovante antes do redeploy</button><p><a href="/vendas">Abrir Vendas para comprovante UI46</a></p></>}
   {resultados[s.id]&&<div style={{marginTop:16}}>
    <h3>{resultados[s.id].ok?"Relatório da execução":"Erro da execução"} — {resultados[s.id].aprovados??0}/{resultados[s.id].total??(resultados[s.id].etapas?.length||0)}</h3>
    {resultados[s.id].erro&&<p style={{color:"#b91c1c"}}>{resultados[s.id].erro}</p>}
    {(resultados[s.id].testes||resultados[s.id].etapas||[]).map((t,i)=><p key={i} style={{margin:"5px 0"}}>{t.passou?"✓":"⚠"} {t.nome}{(t as any).detalhe&&<small style={{display:"block",whiteSpace:"pre-wrap",color:"#575757",marginLeft:20}}>{String((t as any).detalhe)}</small>}</p>)}
    <p><small>{resultados[s.id].limite}</small></p>
    {s.id==="ia"&&<p><small>OpenAI executada: {resultados[s.id].openAiExecutada?"sim":"não"}; configurada: {resultados[s.id].openAiConfigurada?"sim":"não"}</small></p>}
   </div>}
  </section>)}
 </main>;
}

