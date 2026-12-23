// Tela do escritório: escolher fotos, escrever o descritivo e gerar PowerPoint ou PDF
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { collection, doc, getDoc, getDocs, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { nomeAgencia } from "../utils/nomeAgencia";
import { ORDEM_AMBIENTES } from "./PlantaAmbientes";
import { gerarPdf, gerarPptx, guardarModelo, lerModelo, prepararFoto } from "../utils/relatorio";

const br = d => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const chave = f => f.url || f.addedAt + f.nome;

export default function RelatorioFotografico({ fotos, dados, carregar, onFechar }) {
  const [modelo, setModelo] = useState(null);
  const [capa, setCapa] = useState({ agencia: dados.agencia || "", ot: dados.ot || "", data: br(dados.data) || new Date().toLocaleDateString("pt-BR"), responsavel: dados.responsavel || "" });
  const [escopo, setEscopo] = useState("");
  const [textoCroqui, setTextoCroqui] = useState("");
  const [textos, setTextos] = useState({});
  const [fora, setFora] = useState([]); // fotos desmarcadas
  const [ocupado, setOcupado] = useState("");
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    lerModelo().then(m => m && setModelo(m)).catch(() => {});
    if (!dados.id) return;
    getDoc(doc(db, dados.colecao, dados.id)).then(async s => {
      const d = s.data(), r = d?.relatorio;
      if (r) {
        // o que ficou em branco da última vez não apaga o que vem da demanda
        const preenchidos = Object.fromEntries(Object.entries(r.capa || {}).filter(([, v]) => v));
        setCapa(c => ({ ...c, ...preenchidos })); setEscopo(r.escopo || ""); setTextoCroqui(r.textoCroqui || "");
        setTextos(r.textos || {}); setFora(r.fora || []);
      }
      let nome = nomeAgencia(d);
      if (!nome) nome = nomeAgencia(d, (await getDocs(collection(db, "clientes"))).docs.map(x => x.data()));
      if (!nome && dados.colecao === "obras") nome = d?.nome || "";
      if (nome) setCapa(c => (c.agencia ? c : { ...c, agencia: nome }));
    }).catch(() => {});
  }, []); // eslint-disable-line

  const grupos = [["Croqui", fotos.filter(f => f.croqui)],
    ...[...ORDEM_AMBIENTES, "Sem ambiente"].map(n => [n, fotos.filter(f => !f.croqui && (f.ambiente || "Sem ambiente") === n)])]
    .filter(([, l]) => l.length);
  const marcada = f => !fora.includes(chave(f));
  const total = fotos.filter(marcada).length;
  const alternar = lista => {
    const chaves = lista.map(chave), todas = lista.every(marcada);
    setFora(v => (todas ? [...v, ...chaves] : v.filter(k => !chaves.includes(k))));
  };

  async function gerar(formato) {
    setAviso("");
    if (!modelo) return setAviso("Selecione o modelo .pptx primeiro.");
    if (!capa.agencia.trim()) return setAviso("Preencha o nome da agência.");
    if (!escopo.trim()) return setAviso("Escreva o descritivo geral.");
    if (!total) return setAviso("Marque pelo menos uma foto.");
    try {
      setOcupado("Preparando fotos...");
      const preparar = async lista => {
        const saida = [];
        for (const f of lista.filter(marcada)) saida.push(await prepararFoto(await carregar(f.url || f.base64)));
        return saida;
      };
      const ambientes = [];
      let croquis = [];
      for (const [nome, lista] of grupos) {
        if (nome === "Croqui") { croquis = await preparar(lista); continue; }
        const antes = await preparar(lista.filter(f => f.momento !== "depois"));
        const depois = await preparar(lista.filter(f => f.momento === "depois"));
        if (antes.length + depois.length) ambientes.push({ nome: nome === "Sem ambiente" ? "Registro fotográfico" : nome, texto: textos[nome] || "", antes, depois });
      }
      setOcupado("Montando o relatório...");
      const conteudo = { capa, escopo, textoCroqui, ambientes, croquis };
      const blob = formato === "pdf" ? await gerarPdf(modelo.blob, conteudo) : await gerarPptx(modelo.blob, conteudo);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `RF_${capa.agencia}_${capa.ot}_AFINE`.replace(/[\\/:*?"<>|]+/g, "-") + "." + formato;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      if (dados.id) {
        await updateDoc(doc(db, dados.colecao, dados.id), { relatorio: { capa, escopo, textoCroqui, textos, fora } })
          .catch(e => setAviso("Relatório gerado, mas as escolhas não foram salvas: " + e.message));
      }
    } catch (e) {
      setAviso("Erro ao gerar: " + (e?.message || e));
    } finally { setOcupado(""); }
  }

  const rotulo = { fontSize: 12, fontWeight: 600, display: "block", margin: "10px 0 4px" };
  const campo = { width: "100%", font: "inherit", fontSize: 13, padding: 8, border: "1px solid #ccc", borderRadius: 8 };

  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 9400, background: "rgba(0,0,0,.6)", overflowY: "auto", padding: 12 }}>
      <div style={{ background: "#fff", borderRadius: 12, maxWidth: 760, margin: "0 auto", padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 16 }}>Relatório fotográfico</strong>
          <button type="button" className="btn btn-sm" onClick={onFechar}>Fechar</button>
        </div>

        <label style={rotulo}>Modelo do cliente (.pptx) — fica guardado só neste computador</label>
        <input type="file" accept=".pptx" onChange={async e => {
          const f = e.target.files[0];
          if (!f) return;
          setModelo({ nome: f.name, blob: f });
          await guardarModelo(f).catch(() => setAviso("Não foi possível guardar o modelo neste computador."));
        }} />
        {modelo && <div style={{ fontSize: 12, color: "var(--verde)" }}>Em uso: {modelo.nome}</div>}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "0 10px" }}>
          {[["agencia", "Agência"], ["ot", "OT"], ["data", "Data do último atendimento"], ["responsavel", "Responsável"]].map(([k, n]) => (
            <label key={k} style={rotulo}>{n}<input style={campo} value={capa[k]} onChange={e => setCapa(c => ({ ...c, [k]: e.target.value }))} /></label>
          ))}
        </div>

        <label style={rotulo}>Descritivo geral (escopo) *<textarea style={{ ...campo, minHeight: 90 }} value={escopo} onChange={e => setEscopo(e.target.value)} /></label>

        {grupos.map(([nome, lista]) => (
          <div key={nome} style={{ marginTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: 13 }}>{nome} · {lista.filter(marcada).length} de {lista.length}</strong>
              <button type="button" className="btn btn-sm" onClick={() => alternar(lista)}>{lista.every(marcada) ? "Desmarcar todas" : "Marcar todas"}</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(110px,1fr))", gap: 6, margin: "6px 0" }}>
              {lista.map((f, i) => (
                <label key={i} style={{ position: "relative", display: "block", cursor: "pointer", border: marcada(f) ? "3px solid #185FA5" : "3px solid transparent", borderRadius: 8, opacity: marcada(f) ? 1 : 0.45 }}>
                  <img src={f.url || f.base64} alt="" loading="lazy" style={{ width: "100%", height: 80, objectFit: "cover", display: "block", borderRadius: 5 }} />
                  <input type="checkbox" checked={marcada(f)} onChange={() => alternar([f])} style={{ position: "absolute", top: 4, left: 4, width: 18, height: 18 }} />
                  {!f.croqui && f.momento && <span style={{ position: "absolute", bottom: 4, left: 4, background: "rgba(0,0,0,.7)", color: "#fff", fontSize: 10, padding: "0 5px", borderRadius: 4 }}>{f.momento === "depois" ? "Depois" : "Antes"}</span>}
                </label>
              ))}
            </div>
            <input style={campo} placeholder="Observação deste ambiente (opcional)"
              value={nome === "Croqui" ? textoCroqui : textos[nome] || ""}
              onChange={e => (nome === "Croqui" ? setTextoCroqui(e.target.value) : setTextos(t => ({ ...t, [nome]: e.target.value })))} />
          </div>
        ))}

        {aviso && <div className="alert alert-warning" style={{ marginTop: 12 }}>{aviso}</div>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          <button type="button" className="btn btn-primary" style={{ flex: 1, minHeight: 46 }} disabled={!!ocupado} onClick={() => gerar("pptx")}>{ocupado || `Gerar PowerPoint (${total} fotos)`}</button>
          <button type="button" className="btn" style={{ flex: 1, minHeight: 46 }} disabled={!!ocupado} onClick={() => gerar("pdf")}>Gerar PDF</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
