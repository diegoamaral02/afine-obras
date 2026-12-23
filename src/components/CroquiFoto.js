// Desenho sobre a foto. Gera uma cópia: a original não é alterada.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const CORES = [["#E53935","Vermelho"],["#F5C800","Amarelo"],["#1E88E5","Azul"],["#FFFFFF","Branco"]];
const FERRAMENTAS = [["livre","Lápis"],["seta","Seta"],["retangulo","Retângulo"],["texto","Texto"]];
const LADO_MAXIMO = 2000;

function riscar(ctx, t, esp) {
  ctx.strokeStyle = ctx.fillStyle = t.cor;
  ctx.lineWidth = esp; ctx.lineCap = ctx.lineJoin = "round";
  const [a, b] = [t.pontos[0], t.pontos[t.pontos.length - 1]];
  if (t.tipo === "texto") {
    ctx.font = `bold ${esp * 6}px sans-serif`;
    ctx.lineWidth = esp; ctx.strokeStyle = t.cor === "#FFFFFF" ? "#000" : "#FFF";
    ctx.strokeText(t.texto, a.x, a.y); ctx.fillText(t.texto, a.x, a.y);
    return;
  }
  ctx.beginPath();
  if (t.tipo === "retangulo") ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
  else if (t.tipo === "seta") {
    const ang = Math.atan2(b.y - a.y, b.x - a.x), p = esp * 5;
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    for (const d of [-0.5, 0.5]) { ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - p * Math.cos(ang + d), b.y - p * Math.sin(ang + d)); }
  } else { ctx.moveTo(a.x, a.y); t.pontos.forEach(q => ctx.lineTo(q.x, q.y)); }
  ctx.stroke();
}

export default function CroquiFoto({ carregar, onSalvar, onFechar }) {
  const tela = useRef(null);
  const atual = useRef(null);
  const [img, setImg] = useState(null);
  const [tracos, setTracos] = useState([]);
  const [cor, setCor] = useState(CORES[0][0]);
  const [tipo, setTipo] = useState("livre");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let url, vivo = true;
    carregar().then(blob => {
      url = URL.createObjectURL(blob);
      const i = new Image();
      i.onload = () => vivo && setImg(i);
      i.onerror = () => vivo && setErro("Não foi possível abrir a foto.");
      i.src = url;
    }).catch(e => vivo && setErro("Não foi possível abrir a foto. Detalhe: " + (e?.code || e?.message || e)));
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, []); // eslint-disable-line

  function pintar(lista) {
    const c = tela.current, ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const esp = Math.max(3, Math.round(Math.max(c.width, c.height) / 200));
    lista.forEach(t => riscar(ctx, t, esp));
  }

  useEffect(() => {
    if (!img) return;
    const escala = Math.min(1, LADO_MAXIMO / Math.max(img.width, img.height));
    const c = tela.current;
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    pintar([]);
  }, [img]); // eslint-disable-line
  useEffect(() => { if (img) pintar(tracos); }, [tracos]); // eslint-disable-line

  const ponto = e => {
    const c = tela.current, r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height };
  };
  function inicio(e) {
    if (!img || salvando) return;
    const p = ponto(e);
    if (tipo === "texto") {
      const texto = window.prompt("Texto para a foto:");
      if (texto?.trim()) setTracos(v => [...v, { tipo, cor, texto: texto.trim(), pontos: [p] }]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    atual.current = { tipo, cor, pontos: [p] };
  }
  function mover(e) {
    if (!atual.current) return;
    atual.current.pontos.push(ponto(e));
    pintar([...tracos, atual.current]);
  }
  function fim() {
    const t = atual.current;
    atual.current = null;
    if (t && t.pontos.length > 1) setTracos(v => [...v, t]);
  }

  async function salvar() {
    setSalvando(true);
    try {
      const blob = await new Promise(r => tela.current.toBlob(r, "image/jpeg", 0.85));
      await onSalvar(blob);
    } catch (e) { setErro("Erro ao salvar: " + e.message); setSalvando(false); }
  }

  const botao = ativo => ({ font: "inherit", fontSize: 13, fontWeight: 600, minHeight: 40, padding: "6px 12px", borderRadius: 8, border: "none", cursor: "pointer", background: ativo ? "#F5C800" : "#333", color: ativo ? "#1A1A1A" : "#fff" });

  // no body: dentro da janela da demanda o "fixed" ficava deslocado para cima
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9500, background: "#111", display: "flex", flexDirection: "column", padding: 8, gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <button type="button" style={botao()} onClick={() => (!tracos.length || window.confirm("Sair sem salvar o desenho?")) && onFechar()}>Fechar</button>
        <button type="button" style={botao()} disabled={!tracos.length} onClick={() => setTracos(v => v.slice(0, -1))}>Desfazer</button>
        <button type="button" style={botao(true)} disabled={!tracos.length || salvando} onClick={salvar}>{salvando ? "Salvando..." : "Salvar"}</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
        {erro ? <span>{erro}</span> : !img && <span>Abrindo foto...</span>}
        <canvas ref={tela} onPointerDown={inicio} onPointerMove={mover} onPointerUp={fim} onPointerCancel={fim}
          style={{ maxWidth: "100%", maxHeight: "100%", touchAction: "none", display: img ? "block" : "none" }} />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
        {FERRAMENTAS.map(([v, n]) => <button type="button" key={v} style={botao(tipo === v)} aria-pressed={tipo === v} onClick={() => setTipo(v)}>{n}</button>)}
        {CORES.map(([v, n]) => <button type="button" key={v} aria-label={n} aria-pressed={cor === v} onClick={() => setCor(v)}
          style={{ width: 40, height: 40, borderRadius: "50%", background: v, cursor: "pointer", border: cor === v ? "4px solid #fff" : "1px solid #555", boxShadow: cor === v ? "0 0 0 2px #1E88E5" : "none" }} />)}
      </div>
    </div>,
    document.body
  );
}
