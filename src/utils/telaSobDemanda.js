// Carrega a tela só quando é aberta. Depois de uma publicação os arquivos antigos
// somem do servidor: nesse caso recarrega a página uma vez.
import { lazy } from "react";

const CHAVE = "afineRecarregou";
export default function telaSobDemanda(importar) {
  return lazy(() => importar().then(m => { sessionStorage.removeItem(CHAVE); return m; }).catch(erro => {
    if (!navigator.onLine || sessionStorage.getItem(CHAVE)) throw erro;
    sessionStorage.setItem(CHAVE, "1");
    window.location.reload();
    return new Promise(() => {});
  }));
}
