// Foto de documento assinado: escaneia sozinho e guarda no campo do próprio documento
import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "../firebase";
import { detectar, recortar } from "../utils/escanear";
import IconeCampo from "./IconeCampo";

// Cantos da folha já marcados; dá para arrastar antes de cortar
function AjustarCantos({ foto, onCortar, onRefazer }) {
  const [cantos, setCantos] = useState(foto.cantos);
  const arrastando = useRef(null);
  const svg = useRef(null);
  const { width: w, height: h } = foto.img;

  function mover(e) {
    if (arrastando.current === null) return;
    const r = svg.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setCantos(c => c.map((p, i) => (i === arrastando.current ? [x, y] : p)));
  }
  const soltar = () => { arrastando.current = null; };
  const pontos = cantos.map(([x, y]) => [x * w, y * h]);
  const raio = Math.max(w, h) * 0.028;

  return createPortal(
    <div className="campo-recorte">
      <div className="campo-recorte-area">
        <svg ref={svg} viewBox={`0 0 ${w} ${h}`} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}>
          <image href={foto.url} width={w} height={h} />
          <polygon points={pontos.join(" ")} />
          {pontos.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={raio}
              onPointerDown={e => { arrastando.current = i; e.currentTarget.setPointerCapture(e.pointerId); }} />
          ))}
        </svg>
      </div>
      <div className="campo-duo">
        <button type="button" className="campo-btn" onClick={onRefazer}><IconeCampo nome="camera" /> De novo</button>
        <button type="button" className="campo-btn verde" onClick={() => onCortar(cantos)}><IconeCampo nome="certo" /> Cortar</button>
      </div>
    </div>,
    document.body
  );
}

export default function FotoDocumento({ titulo, fotos = [], onChange, pasta }) {
  const input = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [ampliada, setAmpliada] = useState(null);
  const [recorte, setRecorte] = useState(null);

  function fechar() {
    URL.revokeObjectURL(recorte.url);
    setRecorte(null);
  }

  async function escolher(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    setEnviando(true);
    try {
      setRecorte(await detectar(arquivo));
    } catch (err) {
      alert("Foto inválida. Tire de novo.");
    }
    setEnviando(false);
  }

  async function guardar(cantos) {
    const { img } = recorte;
    fechar();
    setEnviando(true);
    try {
      await new Promise(r => setTimeout(r, 50)); // deixa a tela mostrar "Escaneando"
      const blob = await recortar(img, cantos);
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
      <input ref={input} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={escolher} />
      {recorte && <AjustarCantos foto={recorte} onCortar={guardar}
        onRefazer={() => { fechar(); input.current.click(); }} />}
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
