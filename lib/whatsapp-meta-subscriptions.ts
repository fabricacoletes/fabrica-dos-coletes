/** Meta may wrap application identity under whatsapp_business_api_data. */
export function aplicativosWhatsappInscritos(data:any){
 if(!Array.isArray(data?.data))return [];
 return data.data.map((entry:any)=>entry?.whatsapp_business_api_data??entry)
  .filter((app:any)=>typeof app?.id==='string'&&/^\d+$/.test(app.id))
  .map((app:any)=>({id:app.id,name:typeof app.name==='string'?app.name:null}));
}
