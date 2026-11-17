"use client";

/** Native modal dialog: traps focus, supports Escape and never runs the action itself. */
export function confirmarExclusao(mensagem:string):Promise<boolean>{
 return new Promise(resolve=>{
  const anterior=document.activeElement as HTMLElement|null;
  const dialog=document.createElement("dialog");dialog.className="ui-delete-dialog";
  dialog.setAttribute("aria-labelledby","ui-delete-title");
  const titulo=document.createElement("h2");titulo.id="ui-delete-title";titulo.textContent="Confirmar exclusão";
  const texto=document.createElement("p");texto.textContent=mensagem;
  const acoes=document.createElement("div");acoes.className="modal-footer";
  const cancelar=document.createElement("button");cancelar.type="button";cancelar.textContent="Cancelar";cancelar.dataset.uiAction="neutral";
  const excluir=document.createElement("button");excluir.type="button";excluir.textContent="Excluir";excluir.dataset.uiAction="delete";
  let encerrado=false;
  const finalizar=(ok:boolean)=>{if(encerrado)return;encerrado=true;dialog.close();dialog.remove();anterior?.focus();resolve(ok);};
  cancelar.onclick=()=>finalizar(false);excluir.onclick=()=>finalizar(true);
  dialog.addEventListener("cancel",e=>{e.preventDefault();finalizar(false);});
  acoes.append(cancelar,excluir);dialog.append(titulo,texto,acoes);document.body.append(dialog);dialog.showModal();cancelar.focus();
 });
}
