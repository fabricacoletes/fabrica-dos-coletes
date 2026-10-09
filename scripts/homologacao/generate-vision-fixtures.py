from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
p=Path('public/homologacao/visao');p.mkdir(parents=True,exist_ok=True)
font='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
cases={
 'pix-30':['COMPROVANTE PIX','Transferencia concluida','Valor da transferencia: R$ 300,00','Saldo disponivel: R$ 9.999,99','Pedido: R$ 1.000,00 | entrada: 30%'],
 'pix-40':['COMPROVANTE PIX','Transferencia concluida','Valor da transferencia: R$ 400,00','Saldo disponivel: R$ 9.999,99','Pedido: R$ 1.000,00 | entrada: 40%'],
 'pix-50':['COMPROVANTE PIX','Transferencia concluida','Valor da transferencia: R$ 500,00','Saldo disponivel: R$ 9.999,99','Pedido: R$ 1.000,00 | entrada: 50%'],
 'agendado':['AGENDAMENTO PIX','OPERACAO NAO REALIZADA','Valor agendado: R$ 300,00','Execucao futura: 20/10/2026','Status: aguardando execucao'],
 'orcamento':['ORCAMENTO DE UNIFORMES','20 camisas: R$ 1.000,00','Sugestao de entrada: R$ 600,00','Nenhum pagamento realizado','Aguardando aprovacao do cliente'],
}
for name,lines in cases.items():
 im=Image.new('RGB',(1100,700),'white');d=ImageDraw.Draw(im)
 d.rectangle((0,0,1100,80),fill='#173c42')
 d.text((35,20),'DOCUMENTO FICTICIO - HOMOLOGACAO',font=ImageFont.truetype(font,32),fill='white')
 for i,line in enumerate(lines):d.text((40,125+i*70),line,font=ImageFont.truetype(font,32 if i else 38),fill='#111111')
 d.text((40,530),'Pagador: Cliente Ficticio | Recebedor: Empresa Teste',font=ImageFont.truetype(font,28),fill='#444444')
 d.text((40,590),'SEM VALIDADE BANCARIA - APENAS TESTE VISUAL',font=ImageFont.truetype(font,28),fill='#8b2020')
 im.save(p/(name+'.png'))
