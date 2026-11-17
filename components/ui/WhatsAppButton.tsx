function digits(v:string){
  return String(v||"").replace(/\D/g,"");
}

function formatPhone(v:string){
  const d=digits(v);
  const br=d.startsWith("55")?d.slice(2):d;
  if(br.length===11)return "+55 ("+br.slice(0,2)+") "+br.slice(2,7)+"-"+br.slice(7);
  if(br.length===10)return "+55 ("+br.slice(0,2)+") "+br.slice(2,6)+"-"+br.slice(6);
  return v;
}

export default function WhatsAppButton({numero}:{numero?:string|null}){
  const raw=digits(numero||"");
  if(!raw)return null;
  const wa=raw.startsWith("55")?raw:"55"+raw;
  return <a
    className="bp-whatsapp-circle" data-ui-action="neutral" data-ui-icon="true"
    href={"https://wa.me/"+wa}
    target="_blank"
    rel="noopener noreferrer"
    aria-label="Falar no What's App"
    title={"Falar no What's App ("+formatPhone(wa)+")"}
  >
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 4.2A11.5 11.5 0 0 0 6.2 21.7L4.5 27.8l6.3-1.6A11.5 11.5 0 1 0 16 4.2Z"/>
      <path d="M12.4 10.1c-.3-.7-.7-.7-1-.7h-.8c-.3 0-.7.1-1 .5-.4.4-1.4 1.3-1.4 3.2s1.4 3.7 1.6 4c.2.3 2.7 4.3 6.7 5.8 3.3 1.2 4 .9 4.7.8.7-.1 2.3-1 2.6-1.8.3-.9.3-1.6.2-1.8-.1-.2-.4-.3-.8-.5l-2.4-1.1c-.4-.2-.7-.3-1 .3-.3.5-1.1 1.4-1.4 1.7-.3.3-.5.3-1 .1-.4-.2-1.8-.7-3.4-2.1-1.3-1.1-2.1-2.5-2.3-2.9-.2-.4 0-.6.2-.8l.7-.8c.2-.3.3-.5.5-.8.2-.3.1-.6 0-.8l-1.1-2.3Z"/>
    </svg>
  </a>;
}

