// src/components/PhotoUploader.js — câmera + galeria + GPS + Firebase Storage
import { hojeBrasilia } from "../utils/hojeBrasilia";
import React, { useRef, useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { ref as storageRef, uploadBytes, getDownloadURL, getBlob } from "firebase/storage";
import { storage } from "../firebase";
import IconeCampo from "./IconeCampo";
import CroquiFoto from "./CroquiFoto";
import RelatorioFotografico from "./RelatorioFotografico";
import PlantaAmbientes, { ORDEM_AMBIENTES, ambientesOk, textoPendencias, resumoAmbientes } from "./PlantaAmbientes";

const DEFAULT_MIN = 15;

function comprimirImagem(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const { width, height } = img;
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        canvas.toBlob(blob => resolve({ blob, nome: file.name }), "image/jpeg", 0.85);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function capturarGPS() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) }),
      () => resolve(null),
      { timeout: 5000, maximumAge: 60000 }
    );
  });
}

/** Faz upload de um Blob para Firebase Storage e retorna a URL pública */
async function uploadParaStorage(blob, nome, storagePath) {
  const uid = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const ext  = nome.split(".").pop().toLowerCase() || "jpg";
  const path = `${storagePath}/${uid}.${ext}`;
  const sr   = storageRef(storage, path);
  const snap = await uploadBytes(sr, blob, { contentType: "image/jpeg" });
  return await getDownloadURL(snap.ref);
}

// storagePath: prefixo do caminho no Storage (ex: "fotos/manutencoes").
// Quando fornecido, fotos são enviadas ao Storage e salvas como { url, ... }.
// Sem storagePath: mantém comportamento base64 original.
function Lightbox({ fotos, startIdx, onClose }) {
  const [idx, setIdx] = useState(startIdx);
  const foto = fotos[idx];
  const src = foto?.url || foto?.base64;
  const thumbsRef  = useRef(null);
  const activeThumbRef = useRef(null);

  const prev = useCallback(() => setIdx(i => Math.max(0, i - 1)), []);
  const next = useCallback(() => setIdx(i => Math.min(fotos.length - 1, i + 1)), [fotos.length]);

  // Centraliza a miniatura ativa no scroll horizontal sempre que idx muda
  useEffect(() => {
    if (activeThumbRef.current && thumbsRef.current) {
      activeThumbRef.current.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [idx]);

  useEffect(() => {
    // PhotoUploader é position:fixed — não precisa setar overflow no body/html.
    // Apenas bloqueia scroll do fundo enquanto aberto.
    const stopScroll = e => e.preventDefault();
    document.addEventListener("touchmove", stopScroll, { passive: false });
    document.addEventListener("wheel", stopScroll, { passive: false });
    return () => {
      document.removeEventListener("touchmove", stopScroll);
      document.removeEventListener("wheel", stopScroll);
    };
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, prev, next]);

  async function baixar() {
    try {
      let blob;
      if (src.startsWith("data:")) {
        const res = await fetch(src);
        blob = await res.blob();
      } else {
        const match = src.match(/\/o\/(.+?)(\?|$)/);
        if (match) {
          blob = await getBlob(storageRef(storage, decodeURIComponent(match[1])));
        } else {
          const res = await fetch(src);
          blob = await res.blob();
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = foto.nome || `foto_${idx + 1}.jpg`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 2000);
    } catch {
      window.open(src, "_blank");
    }
  }

  // no body: dentro da janela da demanda o "fixed" ficava deslocado para cima
  return createPortal(
    <div style={{
      position:"fixed", inset:0, zIndex:9000,
      background:"rgba(0,0,0,0.92)",
      display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center",
    }} onClick={onClose}>
      {/* barra superior */}
      <div style={{
        position:"absolute", top:0, left:0, right:0,
        display:"flex", alignItems:"center", justifyContent:"space-between",
        padding:"10px 16px", background:"rgba(0,0,0,0.6)",
        zIndex:1,
      }} onClick={e=>e.stopPropagation()}>
        <span style={{color:"#fff",fontSize:13,fontWeight:600}}>
          {foto.caption || foto.nome || `Foto ${idx+1}`}
          <span style={{color:"rgba(255,255,255,0.5)",fontWeight:400,marginLeft:8}}>{idx+1} / {fotos.length}</span>
        </span>
        <div style={{display:"flex",gap:10,alignItems:"center"}}>
          {foto.gps && (
            <button onClick={()=>window.open(`https://www.google.com/maps?q=${foto.gps.lat},${foto.gps.lng}`,"_blank")}
              style={{background:"rgba(255,255,255,0.15)",border:"none",borderRadius:8,padding:"6px 12px",color:"#F5C800",cursor:"pointer",fontSize:12,fontWeight:600}}>
              <span className="emo">📍</span> GPS
            </button>
          )}
          <button onClick={baixar}
            style={{background:"#1A6B8A",border:"none",borderRadius:8,padding:"6px 14px",color:"#fff",cursor:"pointer",fontSize:12,fontWeight:600}}>
            ⬇ Baixar
          </button>
          <button onClick={onClose}
            style={{background:"rgba(255,255,255,0.15)",border:"none",borderRadius:8,padding:"6px 12px",color:"#fff",cursor:"pointer",fontSize:18,lineHeight:1}}>
            ✕
          </button>
        </div>
      </div>

      {/* imagem */}
      <img src={src} alt={foto.caption||"foto"}
        style={{maxWidth:"92vw",maxHeight:"80vh",objectFit:"contain",borderRadius:8,boxShadow:"0 8px 40px rgba(0,0,0,0.6)"}}
        onClick={e=>e.stopPropagation()}/>

      {/* navegação */}
      {fotos.length > 1 && (
        <>
          <button onClick={e=>{e.stopPropagation();prev();}} disabled={idx===0}
            style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",
              background:"rgba(255,255,255,0.18)",border:"none",borderRadius:"50%",
              width:44,height:44,fontSize:22,color:"#fff",cursor:"pointer",
              opacity:idx===0?0.3:1}}>‹</button>
          <button onClick={e=>{e.stopPropagation();next();}} disabled={idx===fotos.length-1}
            style={{position:"absolute",right:12,top:"50%",transform:"translateY(-50%)",
              background:"rgba(255,255,255,0.18)",border:"none",borderRadius:"50%",
              width:44,height:44,fontSize:22,color:"#fff",cursor:"pointer",
              opacity:idx===fotos.length-1?0.3:1}}>›</button>
        </>
      )}

      {/* miniaturas */}
      {fotos.length > 1 && (
        <div ref={thumbsRef} style={{
          position:"absolute", bottom:0, left:0, right:0,
          display:"flex", gap:6, overflowX:"auto", padding:"10px 16px",
          background:"rgba(0,0,0,0.6)",
          scrollbarWidth:"none",
        }} onClick={e=>e.stopPropagation()}>
          {fotos.map((f,i)=>(
            <img key={i} ref={i===idx ? activeThumbRef : null}
              src={f.url||f.base64} alt=""
              onClick={()=>setIdx(i)}
              style={{width:48,height:48,objectFit:"cover",borderRadius:6,cursor:"pointer",flexShrink:0,
                border: i===idx ? "2px solid #F5C800" : "2px solid transparent",
                opacity: i===idx ? 1 : 0.6,
                transition:"opacity .15s,border .15s"}}/>
          ))}
        </div>
      )}
    </div>,
    document.body
  );
}

export default function PhotoUploader({ fotos, onChange, minFotos, storagePath, readOnly, grande, planta, relatorio }) {
  const [verRelatorio, setVerRelatorio] = useState(false);
  const MIN = minFotos !== undefined ? minFotos : DEFAULT_MIN;
  const cameraRef  = useRef();
  const galeriaRef = useRef();
  const [loading,  setLoading]  = useState(false);
  const [editIdx,  setEditIdx]  = useState(null);
  const [lightbox, setLightbox] = useState(null); // índice aberto

  const [ambiente, setAmbiente] = useState("");
  const [momento,  setMomento]  = useState("antes");

  const [croquiIdx, setCroquiIdx] = useState(null);

  async function salvarCroqui(blob) {
    const { base64, url: antiga, ...dados } = fotos[croquiIdx];
    const imagem = storagePath
      ? { url: await uploadParaStorage(blob, "croqui.jpg", storagePath) }
      : { base64: await new Promise(res => { const r = new FileReader(); r.onload = ev => res(ev.target.result); r.readAsDataURL(blob); }) };
    onChange([...fotos, { ...dados, ...imagem, nome: "croqui.jpg", addedAt: new Date().toISOString(), croqui: true }]);
    setCroquiIdx(null);
  }

  async function handleFiles(e) {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    setLoading(true);
    try {
      const gps = await capturarGPS();
      const novas = await Promise.all(
        files.map(async f => {
          const { blob, nome } = await comprimirImagem(f);
          if (storagePath) {
            const url = await uploadParaStorage(blob, nome, storagePath);
            return { url, nome, caption: "", addedAt: new Date().toISOString(), gps };
          }
          // fallback: base64 (sem Storage)
          return new Promise(res => {
            const reader = new FileReader();
            reader.onload = ev => res({ base64: ev.target.result, nome, caption: "", addedAt: new Date().toISOString(), gps });
            reader.readAsDataURL(blob);
          });
        })
      );
      onChange([...fotos, ...(planta ? novas.map(f => ({ ...f, ambiente, momento })) : novas)]);
    } catch (err) { alert("Erro ao enviar foto: " + err.message); }
    setLoading(false);
    e.target.value = "";
  }

  function remover(idx) { onChange(fotos.filter((_, i) => i !== idx)); }
  function salvarCaption(idx, val) {
    onChange(fotos.map((f, i) => i === idx ? { ...f, caption: val } : f));
    setEditIdx(null);
  }

  function abrirMapa(gps) {
    if (!gps) return;
    window.open(`https://www.google.com/maps?q=${gps.lat},${gps.lng}`, "_blank");
  }

  const [baixandoLote, setBaixandoLote] = useState(false);
  const [baixandoDia, setBaixandoDia] = useState(null);

  // Converte URL ou base64 para Blob usando Firebase SDK (sem CORS)
  async function srcParaBlob(src) {
    if (src.startsWith("data:")) {
      const res = await fetch(src);
      return res.blob();
    }
    // Firebase Storage URL → extrai path e usa getBlob do SDK
    try {
      const match = src.match(/\/o\/(.+?)(\?|$)/);
      if (match) {
        const path = decodeURIComponent(match[1]);
        return await getBlob(storageRef(storage, path));
      }
    } catch {}
    // fallback: fetch direto
    const res = await fetch(src);
    return res.blob();
  }

  // Para desenhar: usa o mesmo link que já mostra a foto (sem reaproveitar o cache da miniatura)
  async function carregarParaDesenho(src) {
    try {
      const res = await fetch(src, { cache: "no-store" });
      if (!res.ok) throw new Error("código " + res.status);
      return await res.blob();
    } catch {
      return srcParaBlob(src);
    }
  }

  async function baixarTodasEmZip() {
    if (!fotos.length) return;
    setBaixandoLote(true);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      await Promise.all(fotos.map(async (foto, i) => {
        const src = foto.url || foto.base64;
        const blob = await srcParaBlob(src);
        const nome = foto.caption
          ? `${String(i+1).padStart(2,"0")}_${foto.caption.replace(/[^a-zA-Z0-9À-ú ]/g,"_").slice(0,40)}.jpg`
          : `foto_${String(i+1).padStart(2,"0")}.jpg`;
        zip.file(nome, blob);
      }));
      const zipBlob = await zip.generateAsync({ type:"blob" });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fotos_${hojeBrasilia()}.zip`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 2000);
    } catch(e) {
      console.error("Erro ZIP:", e);
      alert("Erro ao criar arquivo ZIP: " + (e?.message || String(e)));
    }
    setBaixandoLote(false);
  }

  async function baixarGrupoEmZip(dia, itens) {
    setBaixandoDia(dia);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      await Promise.all(itens.map(async ({ foto }, i) => {
        const src = foto.url || foto.base64;
        const blob = await srcParaBlob(src);
        const nome = foto.caption
          ? `${String(i+1).padStart(2,"0")}_${foto.caption.replace(/[^a-zA-Z0-9À-ú ]/g,"_").slice(0,40)}.jpg`
          : `foto_${String(i+1).padStart(2,"0")}.jpg`;
        zip.file(nome, blob);
      }));
      const zipBlob = await zip.generateAsync({ type:"blob" });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      const sufixo = dia.replace(/[^a-zA-Z0-9À-ú]/g,"_").slice(0,30);
      a.download = `fotos_${sufixo}.zip`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 2000);
    } catch(e) {
      alert("Erro ao criar ZIP do dia: " + (e?.message || String(e)));
    }
    setBaixandoDia(null);
  }

  const count  = fotos.length;
  const ok     = MIN === 0 || count >= MIN;
  const faltam = Math.max(0, MIN - count);

  // Agrupa fotos por dia (usa addedAt ou fallback para "Sem data")
  const grupos = fotos.reduce((acc, foto, idx) => {
    const dia = foto.addedAt
      ? new Date(foto.addedAt).toLocaleDateString("pt-BR", { weekday:"long", day:"2-digit", month:"long", year:"numeric" })
      : "Sem data";
    if (!acc[dia]) acc[dia] = [];
    acc[dia].push({ foto, idx });
    return acc;
  }, {});
  const diasOrdenados = Object.keys(grupos);

  // Com a planta, as fotos são agrupadas por ambiente (antes primeiro)
  const porAmbiente = [...ORDEM_AMBIENTES, "Sem ambiente"]
    .map(nome => [nome, fotos.map((foto, idx) => ({ foto, idx }))
      .filter(x => (x.foto.ambiente || "Sem ambiente") === nome)
      .sort((a, b) => (a.foto.momento === "depois") - (b.foto.momento === "depois"))])
    .filter(([, itens]) => itens.length);

  function renderThumb(foto, idx) {
    return (
      <div key={idx} className="photo-thumb">
        <img src={foto.url || foto.base64} alt={foto.caption || "foto"}
          onClick={() => setLightbox(idx)} style={{ cursor:"zoom-in" }} />
        <button onClick={() => setLightbox(idx)}
          style={{ position:"absolute", top:4, right: onChange ? 28 : 4, background:"rgba(0,0,0,.65)", border:"none", borderRadius:4, padding:"2px 6px", fontSize:11, color:"#fff", cursor:"pointer" }}
          title="Ver em tela cheia">⛶</button>
        {foto.momento && (
          <span style={{ position:"absolute", bottom: 52, left:4, background: foto.momento==="depois" ? "#2D6A1F" : "#7B4F00", color:"#fff", borderRadius:4, padding:"1px 6px", fontSize:10, fontWeight:700, pointerEvents:"none" }}>
            {foto.momento==="depois" ? "Depois" : "Antes"}{foto.croqui ? " · croqui" : ""}
          </span>
        )}
        {onChange && (
          <button type="button" onClick={() => setCroquiIdx(idx)}
            style={{ position:"absolute", bottom:22, right:4, background:"#F5C800", color:"#1A1A1A", border:"none", borderRadius:6, padding:"4px 8px", fontSize:11, fontWeight:700, cursor:"pointer" }}>
            ✎ Desenhar
          </button>
        )}
        {onChange && <button className="photo-del" onClick={() => remover(idx)}>×</button>}
        {foto.gps && (
          <button onClick={() => abrirMapa(foto.gps)}
            style={{ position:"absolute", top:4, left:4, background:"rgba(0,0,0,.65)", border:"none", borderRadius:4, padding:"2px 5px", fontSize:9, color:"#F5C800", cursor:"pointer" }}
            title={`GPS: ${foto.gps.lat.toFixed(5)}, ${foto.gps.lng.toFixed(5)} (±${foto.gps.acc}m)`}>
            📍
          </button>
        )}
        {onChange && (editIdx === idx ? (
          <div style={{ position:"absolute", bottom:0, left:0, right:0, background:"rgba(0,0,0,.85)", padding:4 }}>
            <input autoFocus defaultValue={foto.caption}
              onBlur={e => salvarCaption(idx, e.target.value)}
              onKeyDown={e => e.key === "Enter" && salvarCaption(idx, e.target.value)}
              style={{ width:"100%", fontSize:10, padding:"2px 4px", borderRadius:3, border:"none" }} />
          </div>
        ) : (
          <div className="photo-caption" onClick={() => setEditIdx(idx)}
            style={{ cursor:"text", color: foto.caption ? "#fff" : "rgba(255,255,255,.5)" }}>
            {foto.caption || "+ descrição"}
          </div>
        ))}
      </div>
    );
  }

  if (planta) {
    return (
      <div>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:4, flexWrap:"wrap" }}>
          <strong style={{ fontSize:13, color: ambientesOk(fotos) ? "var(--verde)" : "var(--vermelho)" }}>
            {count} foto{count !== 1 ? "s" : ""} · {resumoAmbientes(fotos)}{ambientesOk(fotos) ? " ✓" : ""}
          </strong>
          {count > 0 && <button type="button" className="btn btn-sm" onClick={baixarTodasEmZip} disabled={baixandoLote}>{baixandoLote ? "Gerando..." : "Baixar todas"}</button>}
        </div>
        {relatorio && count > 0 && <button type="button" className="btn btn-primary" style={{ marginBottom: 8 }} onClick={() => setVerRelatorio(true)}>Gerar relatório</button>}
        {verRelatorio && <RelatorioFotografico fotos={fotos} dados={relatorio} carregar={carregarParaDesenho} onFechar={() => setVerRelatorio(false)} />}
        {!ambientesOk(fotos) && <div className="alert alert-warning" style={{ fontSize:12, marginBottom:8 }}>{textoPendencias(fotos)}</div>}
        {onChange && <>
          <PlantaAmbientes fotos={fotos} ambiente={ambiente} onAmbiente={setAmbiente} />
          {!ambiente && <div className="alert alert-info">Toque no ambiente para anexar as fotos.</div>}
          {ambiente && createPortal(
            <div className="modal-bg" onClick={e => e.target === e.currentTarget && setAmbiente("")}>
              <div className="modal">
                <div className="modal-header">
                  <h2>{ambiente}</h2>
                  <button type="button" className="btn-close" aria-label="Fechar" onClick={()=>setAmbiente("")}>×</button>
                </div>
                <div className="modal-header-bar" />
                <div className="modal-body">
                  <div className="planta-acao">
                    <div className="planta-momento">
                      {[["antes","Antes"],["depois","Depois"]].map(([v,n]) => <button type="button" key={v} aria-pressed={momento===v} onClick={()=>setMomento(v)}>
                        {n} ({fotos.filter(x => x.ambiente===ambiente && !x.croqui && (x.momento==="depois" ? "depois" : "antes")===v).length}/5)
                      </button>)}
                    </div>
                    <button type="button" className="btn btn-primary" style={{ width:"100%" }} onClick={()=>cameraRef.current.click()} disabled={loading}>
                      {loading ? "Enviando..." : `Tirar foto (${momento})`}
                    </button>
                    <button type="button" className="btn" style={{ width:"100%", marginTop:6 }} onClick={()=>galeriaRef.current.click()} disabled={loading}>Escolher da galeria</button>
                  </div>
                  <div className="photo-grid" style={{ marginTop:10 }}>
                    {fotos.map((foto, idx) => ({ foto, idx })).filter(x => x.foto.ambiente === ambiente).map(({ foto, idx }) => renderThumb(foto, idx))}
                  </div>
                  <button type="button" className="btn" style={{ width:"100%", marginTop:10 }} onClick={()=>setAmbiente("")}>Pronto</button>
                </div>
              </div>
            </div>,
            document.body
          )}
          <input ref={cameraRef} type="file" accept="image/*" multiple capture="environment" onChange={handleFiles} style={{ display:"none" }} />
          <input ref={galeriaRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{ display:"none" }} />
        </>}
        {porAmbiente.map(([nome, itens]) => (
          <div key={nome} style={{ marginBottom:14 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:6 }}>
              <strong style={{ fontSize:12 }}>{nome} · {itens.length}</strong>
              <button type="button" className="btn btn-sm" onClick={()=>baixarGrupoEmZip(nome, itens)} disabled={baixandoDia===nome}>{baixandoDia===nome ? "Gerando..." : "Baixar"}</button>
            </div>
            <div className="photo-grid">{itens.map(({ foto, idx }) => renderThumb(foto, idx))}</div>
          </div>
        ))}
        {lightbox !== null && <Lightbox fotos={fotos} startIdx={lightbox} onClose={() => setLightbox(null)} />}
        {croquiIdx !== null && <CroquiFoto carregar={() => carregarParaDesenho(fotos[croquiIdx].url || fotos[croquiIdx].base64)} onSalvar={salvarCroqui} onFechar={() => setCroquiIdx(null)} />}
      </div>
    );
  }

  if (grande && onChange) {
    return (
      <div className="campo-fotos">
        <button type="button" className="campo-tirar" onClick={() => cameraRef.current.click()} disabled={loading}>
          <IconeCampo nome="camera" tam={76} />{loading ? "Enviando..." : "TIRAR FOTO"}
        </button>
        <div className="campo-contador">{count} <small>de {MIN}</small></div>
        <div className="campo-barra"><i style={{ width: `${Math.min(100, MIN ? count / MIN * 100 : 100)}%` }} /></div>
        <div className="photo-grid">{fotos.map((f, i) => renderThumb(f, i))}</div>
        <button type="button" className="campo-btn" onClick={() => galeriaRef.current.click()} disabled={loading}>
          <IconeCampo nome="foto" /> Galeria
        </button>
        <input ref={cameraRef} type="file" accept="image/*" multiple capture="environment" onChange={handleFiles} style={{ display:"none" }} />
        <input ref={galeriaRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{ display:"none" }} />
        {lightbox !== null && <Lightbox fotos={fotos} startIdx={lightbox} onClose={() => setLightbox(null)} />}
        {croquiIdx !== null && <CroquiFoto carregar={() => carregarParaDesenho(fotos[croquiIdx].url || fotos[croquiIdx].base64)} onSalvar={salvarCroqui} onFechar={() => setCroquiIdx(null)} />}
      </div>
    );
  }

  return (
    <div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:8 }}>
        <label style={{ fontSize:12, fontWeight:600, color:"#4A4A4A" }}>
          Fotos {MIN > 0 && <span style={{ color:"var(--vermelho)" }}>*</span>}
        </label>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          {count > 0 && (
            <button onClick={baixarTodasEmZip} disabled={baixandoLote}
              style={{fontSize:11,fontWeight:600,background:"#1A6B8A",color:"#fff",border:"none",borderRadius:6,padding:"3px 10px",cursor:"pointer",opacity:baixandoLote?0.7:1}}>
              {baixandoLote ? "⏳ Gerando ZIP..." : `⬇ Baixar todas (${count})`}
            </button>
          )}
          {MIN > 0 && (
            <span style={{ fontSize:12, fontWeight:600, color: ok ? "var(--verde)" : "var(--vermelho)" }}>
              {count}/{MIN} {ok ? "✓" : `(faltam ${faltam})`}
            </span>
          )}
          {MIN === 0 && <span style={{ fontSize:12, color:"#7A7A7A" }}>{count} foto{count !== 1 ? "s" : ""}</span>}
        </div>
      </div>

      {MIN > 0 && !ok && (
        <div className="alert alert-warning" style={{ marginBottom:10, fontSize:12 }}>
          ⚠ Mínimo <strong>{MIN} fotos</strong>. Faltam <strong>{faltam}</strong>.
        </div>
      )}

      {/* Fotos agrupadas por dia */}
      {diasOrdenados.map(dia => (
        <div key={dia} style={{ marginBottom:16 }}>
          <div style={{
            display:"flex", alignItems:"center", gap:8, marginBottom:8,
            fontSize:11, fontWeight:700, color:"#555", textTransform:"capitalize",
          }}>
            <span style={{ flex:1, height:1, background:"#ddd" }} />
            <span className="emo">📅</span> {dia} · {grupos[dia].length} foto{grupos[dia].length !== 1 ? "s" : ""}
            <button
              onClick={() => baixarGrupoEmZip(dia, grupos[dia])}
              disabled={baixandoDia === dia}
              title="Baixar todas as fotos deste dia"
              style={{ fontSize:10, fontWeight:600, background:"#1A6B8A", color:"#fff", border:"none", borderRadius:5, padding:"2px 8px", cursor:"pointer", opacity: baixandoDia===dia ? 0.7 : 1, flexShrink:0 }}>
              {baixandoDia === dia ? "⏳ ZIP..." : "⬇ Baixar dia"}
            </button>
            <span style={{ flex:1, height:1, background:"#ddd" }} />
          </div>
          <div className="photo-grid">
            {grupos[dia].map(({ foto, idx }) => renderThumb(foto, idx))}
          </div>
        </div>
      ))}

      {/* Botões de adicionar (sempre no final) */}
      {onChange && (
        <div className="photo-grid">
          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            <button className="photo-add" onClick={() => cameraRef.current.click()} disabled={loading}
              style={{ flex:1, borderColor:"var(--afine-yellow-dk)", color:"var(--afine-yellow-dk)" }}>
              {loading ? <span style={{ fontSize:11 }}>Enviando...</span> : <><span style={{ fontSize:18 }}>📷</span><span style={{ fontSize:10 }}>Câmera</span></>}
            </button>
            <button className="photo-add" onClick={() => galeriaRef.current.click()} disabled={loading} style={{ flex:1 }}>
              {loading ? <span style={{ fontSize:11 }}>...</span> : <><span style={{ fontSize:18 }}>🖼️</span><span style={{ fontSize:10 }}>Galeria</span></>}
            </button>
          </div>
        </div>
      )}

      {onChange && <>
        <input ref={cameraRef} type="file" accept="image/*" multiple capture="environment" onChange={handleFiles} style={{ display:"none" }} />
        <input ref={galeriaRef} type="file" accept="image/*" multiple onChange={handleFiles} style={{ display:"none" }} />
        <p style={{ fontSize:11, color:"#7A7A7A", marginTop:6 }}>
          <span className="emo">📍</span> GPS capturado automaticamente · Clique na foto para descrever · Toque em 📍 para ver no mapa
        </p>
      </>}

      {lightbox !== null && (
        <Lightbox fotos={fotos} startIdx={lightbox} onClose={() => setLightbox(null)} />
      )}
      {croquiIdx !== null && <CroquiFoto carregar={() => carregarParaDesenho(fotos[croquiIdx].url || fotos[croquiIdx].base64)} onSalvar={salvarCroqui} onFechar={() => setCroquiIdx(null)} />}
    </div>
  );
}
