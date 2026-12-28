// Mostra quantas fotos ainda esperam sinal e cuida do envio
import React, { useEffect, useState } from "react";
import { fotosAguardando, sincronizarFotos } from "../utils/fotosOffline";

export default function AvisoFotos() {
  const [n, setN] = useState(fotosAguardando);
  useEffect(() => {
    const contar = () => setN(fotosAguardando());
    window.addEventListener("afine-fotos", contar);
    window.addEventListener("online", sincronizarFotos);
    sincronizarFotos();
    const relogio = setInterval(sincronizarFotos, 60000);
    return () => {
      window.removeEventListener("afine-fotos", contar);
      window.removeEventListener("online", sincronizarFotos);
      clearInterval(relogio);
    };
  }, []);
  if (!n) return null;
  return (
    <div role="status" style={{ position: "fixed", left: 12, bottom: 84, zIndex: 8000, background: "#1A1A1A", color: "#F5C800", padding: "8px 12px", borderRadius: 20, fontSize: 13, fontWeight: 600 }}>
      📷 {n} foto(s) aguardando sinal
    </div>
  );
}
