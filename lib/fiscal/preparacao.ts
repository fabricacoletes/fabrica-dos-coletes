export const fiscalSolicitacoes = [
  {
    id: "emissor",
    destinatario: "Suporte do Última Gestão",
    resumo: "Confirmar se podemos aproveitar o emissor que a fábrica já utiliza.",
    texto: `Olá! Usamos o Última Gestão na Fábrica dos Coletes e estamos integrando nosso ERP próprio à emissão de NF-e.

Nosso plano permite integração por API? Precisamos emitir, consultar autorização, cancelar notas e baixar XML autorizado e DANFE. Se houver, enviem a documentação técnica oficial, formas de autenticação, ambiente de testes, webhooks, limites e eventuais custos adicionais.

Como funciona o certificado digital nessa integração? Quais tipos são aceitos? Como devemos separar a série e controlar a numeração para evitar duplicidade com as notas emitidas diretamente pelo Última Gestão?

Neste primeiro momento, precisamos apenas das orientações e da documentação. Não enviem senhas, tokens ou certificados nesta conversa.`,
  },
  {
    id: "contabilidade",
    destinatario: "Contador ou escritório de contabilidade da fábrica",
    resumo: "Obter as regras fiscais corretas da empresa e de cada produto.",
    texto: `Olá! Estamos preparando o módulo fiscal do ERP da Fábrica dos Coletes. Hoje emitimos pelo Última Gestão. Precisamos da validação de vocês antes de configurar impostos e emitir notas pelo ERP.

Por favor, confirmem:
1. CNPJ, razão social, inscrição estadual, endereço fiscal, regime tributário e CRT da empresa.
2. Para coletes, camisas, shorts, abadás e bandeiras: NCM, origem, unidade e tributação aplicável. Informem quais itens são fabricação própria ou revenda.
3. Natureza da operação, CFOP e CST/CSOSN adequados às nossas vendas dentro e fora da Bahia, e o tratamento de reposições, devoluções e outras operações que realizamos.
4. Regras, alíquotas, bases e eventuais benefícios de ICMS, IPI, PIS/COFINS e IBS/CBS que se aplicam à empresa nas datas das operações, incluindo as exigências da reforma tributária.
5. Série e numeração atualmente utilizadas, e como devemos organizar a emissão pelo ERP enquanto o Última Gestão continuar em uso.
6. Tipo do certificado digital (A1 ou A3), validade e quem é responsável por ele. Não precisamos da senha nem do arquivo nesta conversa.

Podem fornecer a relação fiscal dos produtos e um XML de nota autorizada representativa das nossas vendas, por um canal seguro, para conferência? Precisaremos também da validação de vocês sobre os testes antes de habilitar a emissão real.`,
  },
] as const;
