export function diasGradeMensal(referencia:Date){
  const inicio=new Date(referencia.getFullYear(),referencia.getMonth(),1);
  inicio.setDate(inicio.getDate()-(inicio.getDay()+6)%7);
  const ultimo=new Date(referencia.getFullYear(),referencia.getMonth()+1,0);
  ultimo.setDate(ultimo.getDate()+6-(ultimo.getDay()+6)%7);
  const dias:Date[]=[];
  for(let d=new Date(inicio);d<=ultimo;d.setDate(d.getDate()+1))dias.push(new Date(d));
  return dias;
}
