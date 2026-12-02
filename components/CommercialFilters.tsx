"use client";

import { DataComercial, FILTROS_COMERCIAIS_INICIAIS, FiltrosComerciais, PERIODOS_COMERCIAIS, PeriodoComercial, RegistroComercial, erroFiltrosComerciais, intervaloComercial } from "@/lib/commercial-filters";
import styles from "./CommercialFilters.module.css";

type Props={value:FiltrosComerciais;onChange:(f:FiltrosComerciais)=>void;status:Record<string,string>;vendedores:{id:string;nome:string}[];registros:RegistroComercial[];total:number;encontrados:number;vendas?:boolean;concluidos?:boolean};
export default function CommercialFilters({value:f,onChange,status,vendedores,registros,total,encontrados,vendas=false,concluidos=false}:Props){
  const alterar=(campo:keyof FiltrosComerciais,valor:string)=>onChange({...f,[campo]:valor});
  const porId=new Map(vendedores.map(v=>[v.id,v.nome]));
  registros.forEach(r=>{if(r.vendedor_id&&!porId.has(r.vendedor_id))porId.set(r.vendedor_id,r.vendedor_nome||"Vendedor não disponível");});
  const opcoesVendedores=Array.from(porId,([id,nome])=>({id,nome})).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
  const intervalo=f.periodo==="PERSONALIZADO"?{inicio:f.dataInicio,fim:f.dataFim}:intervaloComercial(f.periodo);
  const erro=erroFiltrosComerciais(f);
  function periodo(valor:PeriodoComercial){const datas=intervaloComercial(valor);onChange({...f,periodo:valor,dataInicio:valor==="PERSONALIZADO"?intervalo.inicio:datas.inicio,dataFim:valor==="PERSONALIZADO"?intervalo.fim:datas.fim});}
  function data(campo:"dataInicio"|"dataFim",valor:string){onChange({...f,periodo:"PERSONALIZADO",dataInicio:intervalo.inicio,dataFim:intervalo.fim,[campo]:valor});}

  return <section className={styles.panel} aria-label="Filtros comerciais">
    <div className={styles.heading}><h2>Filtros</h2><button type="button" className="button-secondary" data-ui-action="neutral" onClick={()=>onChange({...FILTROS_COMERCIAIS_INICIAIS})}>Limpar filtros</button></div>
    <div className={styles.grid}>
      <label className={styles.search}>Buscar<input type="search" placeholder="Número, cliente, equipe, vendedor, telefone ou documento" value={f.busca} onChange={e=>alterar("busca",e.target.value)}/></label>
      <label>Status<select value={f.status} onChange={e=>alterar("status",e.target.value)}><option value="">Todos os status</option>{Object.entries(status).map(([valor,label])=><option key={valor} value={valor}>{label}</option>)}{vendas&&!concluidos&&<option value="ATRASADOS">Atrasados</option>}</select></label>
      <label>Vendedor<select value={f.vendedor} onChange={e=>alterar("vendedor",e.target.value)}><option value="">Todos os vendedores</option><option value="SEM_VENDEDOR">Sem vendedor</option>{opcoesVendedores.map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
      <label>Período<select value={f.periodo} onChange={e=>periodo(e.target.value as PeriodoComercial)}>{PERIODOS_COMERCIAIS.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
      <label>Data de referência<select value={f.dataReferencia} onChange={e=>alterar("dataReferencia",e.target.value as DataComercial)}><option value="data_criacao">Criação do registro</option>{vendas&&<><option value="data_fechamento">Fechamento da venda</option><option value="data_prevista_entrega">Previsão de entrega</option></>}{concluidos&&<option value="data_entrega">Entrega realizada</option>}</select></label>
      <label>Data inicial<input type="date" value={intervalo.inicio} max={intervalo.fim||undefined} onChange={e=>data("dataInicio",e.target.value)}/></label>
      <label>Data final<input type="date" value={intervalo.fim} min={intervalo.inicio||undefined} onChange={e=>data("dataFim",e.target.value)}/></label>
      <label>Financeiro<select value={f.financeiro} onChange={e=>alterar("financeiro",e.target.value)}><option value="">Todas as situações</option><option value="EM_ABERTO">Com valor em aberto</option><option value="PENDENTE">Sem pagamento</option><option value="PARCIAL">Parcialmente pago</option><option value="PAGO">Pago</option></select></label>
      <label>Tipo de pedido<select value={f.reposicao} onChange={e=>alterar("reposicao",e.target.value)}><option value="">Todos os tipos</option><option value="NAO">Pedido normal</option><option value="SIM">Reposição</option></select></label>
      <label>Valor mínimo (R$)<input type="number" min="0" step="0.01" placeholder="Sem mínimo" value={f.valorMinimo} onChange={e=>alterar("valorMinimo",e.target.value)}/></label>
      <label>Valor máximo (R$)<input type="number" min="0" step="0.01" placeholder="Sem máximo" value={f.valorMaximo} onChange={e=>alterar("valorMaximo",e.target.value)}/></label>
      <label>Ordenar por<select value={f.ordem} onChange={e=>alterar("ordem",e.target.value)}><option value="NUMERO_DESC">Número: maior primeiro</option><option value="NUMERO_ASC">Número: menor primeiro</option><option value="DATA_DESC">Data de referência: mais recente</option><option value="DATA_ASC">Data de referência: mais antiga</option><option value="VALOR_DESC">Valor: maior primeiro</option><option value="VALOR_ASC">Valor: menor primeiro</option></select></label>
    </div>
    {erro&&<p className="login-error" role="alert">{erro}</p>}
    <p className={styles.result} role="status" aria-live="polite">Exibindo <strong>{encontrados}</strong> de <strong>{total}</strong> registros. Filtros aplicados automaticamente; os indicadores acompanham o resultado.</p>
    <p className={styles.note}>O período considera a data de referência selecionada, incluindo os dias inicial e final. Registros sem essa data não aparecem quando há um período definido.</p>
  </section>;
}
