import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { AuthProvider } from "./contexts/AuthContext";

// ── Body Scroll Lock: previne pull-to-refresh no iOS Safari ──────────────────
// Quando um modal (.modal-bg) está aberto, trava o scroll do body.
// É a única técnica 100% confiável no iOS, onde overscroll-behavior não funciona.
(function () {
  let scrollY = 0;

  function lockBody() {
    scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
  }

  function unlockBody() {
    document.body.style.overflow = "";
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.width = "";
    window.scrollTo(0, scrollY);
  }

  let locked = false;
  const observer = new MutationObserver(() => {
    const hasModal = !!document.querySelector(".modal-bg");
    if (hasModal && !locked) { locked = true;  lockBody(); }
    if (!hasModal && locked) { locked = false; unlockBody(); }
  });
  observer.observe(document.body, { childList: true, subtree: true });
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
