type ReportBounds={inicio?:string|null;fim?:string|null};
export const REPORT_PROCESS_LIMIT=1000;
export function reportProcessFilter(bounds:ReportBounds){
 const params:string[]=[],clauses=["p.ativo=true"];
 if(bounds.inicio){params.push(bounds.inicio);clauses.push(`COALESCE(p.data_fechamento,p.data_criacao) >= $${params.length}::timestamptz`)}
 if(bounds.fim){params.push(bounds.fim);clauses.push(`COALESCE(p.data_fechamento,p.data_criacao) < $${params.length}::timestamptz`)}
 return {params,where:clauses.join(" AND ")};
}
export async function queryReportSales(client:{query:Function},bounds:ReportBounds){
 const {params,where}=reportProcessFilter(bounds);
 const [list,aggregate]=await Promise.all([
 client.query(`SELECT p.numero,p.fase,p.status,p.status_financeiro,p.valor_total,p.valor_pago,
 p.data_criacao,p.data_fechamento,p.data_prevista_entrega,
 c.nome AS cliente_nome,v.nome AS vendedor_nome,p.equipe_empresa
 FROM processos p LEFT JOIN clientes c ON c.id=p.cliente_id LEFT JOIN vendedores v ON v.id=p.vendedor_id
 WHERE ${where} ORDER BY p.numero DESC LIMIT ${REPORT_PROCESS_LIMIT}`,params),
 client.query(`SELECT COUNT(*)::int AS processos,
 COUNT(*) FILTER(WHERE p.fase='VENDA' AND p.status <> 'CANCELADA')::int AS vendas,
 COALESCE(SUM(p.valor_total) FILTER(WHERE p.fase='VENDA' AND p.status <> 'CANCELADA'),0) AS faturamento,
 COALESCE(SUM(p.valor_pago) FILTER(WHERE p.fase='VENDA' AND p.status <> 'CANCELADA'),0) AS recebido
 FROM processos p WHERE ${where}`,params)
 ]);
 return {rows:list.rows,resumo:aggregate.rows[0]??{processos:0,vendas:0,faturamento:0,recebido:0},
 limite:REPORT_PROCESS_LIMIT};
}
