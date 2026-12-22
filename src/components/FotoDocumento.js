// Foto de documento assinado: escaneia sozinho e guarda no campo do próprio documento
import React, { useRef, useState } from "react";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "../firebase";
import { escanear } from "../utils/escanear";
import IconeCampo from "./IconeCampo";

export default function FotoDocumento({ titulo, fotos = [], onChange, pasta }) {
  const input = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [ampliada, setAmpliada] = useState(null);

  async function guardar(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    setEnviando(true);
    try {
      const blob = await escanear(arquivo);
      // Pasta já liberada pelas regras do Storage
      const caminho = `fotos/manutencoes/documentos/${pasta}/${Date.now()}.jpg`;
      const enviado = await uploadBytes(storageRef(storage, caminho), blob, { contentType: "image/jpeg" });
      const url = await getDownloadURL(enviado.ref);
      onChange([...fotos, { url, addedAt: new Date().toISOString() }]);
    } catch (err) {
      alert("Não foi possível guardar a foto. Tente de novo. " + (err?.message || ""));
    }
    setEnviando(false);
  }

  return (
    <div className="campo-fotos">
      <button type="button" className={`campo-tirar${fotos.length ? " menor" : ""}`} disabled={enviando}
        onClick={() => input.current.click()}>
        <IconeCampo nome="camera" tam={fotos.length ? 34 : 76} />
        {enviando ? "Escaneando..." : fotos.length ? "Outra página" : titulo}
      </button>
      <input ref={input} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={guardar} />
      {fotos.map((f, i) => (
        <div key={f.url} className="campo-documento">
          <img src={f.url} alt={`${titulo} ${i + 1}`} onClick={() => setAmpliada(f.url)} />
          <button type="button" aria-label="Apagar foto"
            onClick={() => { if (window.confirm("Apagar esta foto?")) onChange(fotos.filter((_, j) => j !== i)); }}>✕</button>
        </div>
      ))}
      {ampliada && (
        <div className="campo-ampliada" onClick={() => setAmpliada(null)}>
          <img src={ampliada} alt={titulo} />
        </div>
      )}
    </div>
  );
}
