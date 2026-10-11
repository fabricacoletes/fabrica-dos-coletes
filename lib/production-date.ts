// Clock expression is supplied only by trusted application code, never request input.
export function productionTodaySql(clock="CURRENT_TIMESTAMP"){
 return "("+clock+" AT TIME ZONE 'America/Sao_Paulo')::date";
}
