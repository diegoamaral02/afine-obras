import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { AuthProvider } from "./contexts/AuthContext";

// Bloqueia pull-to-refresh em iOS e Android — só permite quando o scroll
// está no topo de um container que pode rolar para baixo
(function () {
  let lastY = 0;
  document.addEventListener("touchstart", e => {
    lastY = e.touches[0].clientY;
  }, { passive: true });

  document.addEventListener("touchmove", e => {
    const dy = e.touches[0].clientY - lastY;
    if (dy <= 0) return; // puxada para cima — scroll normal, sem risco de PTR

    // Verifica se existe algum container scrollável ancestral que ainda tem conteúdo acima
    let el = e.target;
    while (el && el !== document.documentElement) {
      const style = window.getComputedStyle(el);
      const ov = style.overflowY;
      if ((ov === "scroll" || ov === "auto") && el.scrollTop > 0) {
        return; // esse container pode rolar — deixa o gesto passar
      }
      el = el.parentElement;
    }
    // Nenhum container com conteúdo acima — bloqueia PTR
    e.preventDefault();
  }, { passive: false });
})();

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </React.StrictMode>
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js")
      .then(reg => {
        console.log("SW registrado");
        // Dispara Background Sync ao voltar online
        window.addEventListener("online", () => {
          if (reg.sync) reg.sync.register("afine-offline-queue").catch(()=>{});
        });
      })
      .catch(err => console.log("SW erro:", err));

    // Recebe mensagem do SW para processar fila offline
    navigator.serviceWorker.addEventListener("message", e => {
      if (e.data?.type === "SYNC_QUEUE") {
        window.dispatchEvent(new Event("afine-sync-queue"));
      }
    });
  });
}
