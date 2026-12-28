// Acompanhamento em tempo real da equipe de campo
import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { collection, deleteDoc, documentId, getDocs, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { getDepartamentoEfetivo } from "../constants/departamentos";
import { diaDeCorte } from "../utils/trajeto";
import RastreamentoHistorico from "./RastreamentoHistorico";
import CompartilharRastreio from "../components/CompartilharRastreio";

export const DEPS_RASTREIO = ["adm", "gestao", "financeiro", "comercial", "fiscal", "compras"];
const SEM_SINAL_MIN = 10;
const CORES = { ativo: "#1e7a43", semSinal: "#d99a00", parado: "#8a8f98" };

function situar(p, agora) {
  const min = Math.floor((agora - new Date(p.atualizado)) / 60000);
  const quando = min < 1 ? "agora" : min < 60 ? `há ${min} min`
    : new Date(p.atualizado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  if (!p.ativo) return { id: "parado", texto: `Rastreio encerrado · ${quando}` };
  if (min >= SEM_SINAL_MIN) return { id: "semSinal", texto: `Sem sinal · ${quando}` };
  return { id: "ativo", texto: quando };
}

export default function Rastreamento() {
  const { userProfile } = useAuth();
  const permitido = DEPS_RASTREIO.includes(getDepartamentoEfetivo(userProfile));
  const [pessoas, setPessoas] = useState([]);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [agora, setAgora] = useState(Date.now());
  const divMapa = useRef(null);
  const mapa = useRef(null);
  const camada = useRef(null);
  const enquadrado = useRef(false);
  const [aba, setAba] = useState("vivo");
  const limpos = useRef(new Set());

  // Apaga o que passou de 90 dias sempre que alguém abre a tela
  useEffect(() => {
    pessoas.filter(p => !limpos.current.has(p.id)).forEach(p => {
      limpos.current.add(p.id);
      getDocs(query(collection(db, "localizacoes", p.id, "dias"), where(documentId(), "<", diaDeCorte())))
        .then(s => Promise.all(s.docs.map(d => deleteDoc(d.ref))))
        .catch(() => {});
    });
  }, [pessoas]);

  useEffect(() => {
    if (!permitido) return;
    return onSnapshot(collection(db, "localizacoes"),
      s => { setPessoas(s.docs.map(d => ({ id: d.id, ...d.data() }))); setErro(""); },
      () => setErro("Sem permissão para ler as localizações. Publique a regra nova no Firebase."));
  }, [permitido]);

  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!permitido || aba !== "vivo") return;
    mapa.current = L.map(divMapa.current).setView([-23.55, -46.63], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "&copy; OpenStreetMap",
    }).addTo(mapa.current);
    camada.current = L.layerGroup().addTo(mapa.current);
    return () => { mapa.current.remove(); mapa.current = null; enquadrado.current = false; };
  }, [permitido, aba]);

  useEffect(() => {
    if (!mapa.current) return;
    camada.current.clearLayers();
    const pontos = [];
    pessoas.filter(p => p.lat != null).forEach(p => {
      const rotulo = document.createElement("span");
      rotulo.textContent = p.nome || "—"; // texto puro: o nome vem do banco
      L.circleMarker([p.lat, p.lng], { radius: 9, color: "#fff", weight: 2, fillOpacity: 1, fillColor: CORES[situar(p, agora).id] })
        .bindTooltip(rotulo, { permanent: true, direction: "right" })
        .addTo(camada.current);
      pontos.push([p.lat, p.lng]);
    });
    if (pontos.length && !enquadrado.current) {
      mapa.current.fitBounds(pontos, { padding: [40, 40], maxZoom: 15 });
      enquadrado.current = true;
    }
  }, [pessoas, agora, aba]);

  if (!permitido) return <div className="card">Seu departamento não tem acesso ao rastreamento.</div>;

  const linhas = pessoas.map(p => ({ ...p, sit: situar(p, agora) }))
    .filter(p => (p.nome || "").toLowerCase().includes(busca.toLowerCase()))
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
  const total = id => pessoas.filter(p => situar(p, agora).id === id).length;

  return (
    <div>
      <div className="panel-header"><div className="panel-title">Rastreamento da equipe de campo</div></div>
      {erro && <div className="card" style={{ color: "var(--vermelho)", marginBottom: 12 }}>{erro}</div>}
      <div className="tabs" style={{ marginBottom: 12 }}>
        <button className={`tab${aba === "vivo" ? " active" : ""}`} onClick={() => setAba("vivo")}>Ao vivo</button>
        <button className={`tab${aba === "historico" ? " active" : ""}`} onClick={() => setAba("historico")}>Histórico por dia</button>
      </div>
      {aba === "historico" ? <RastreamentoHistorico pessoas={pessoas} /> : <>
      <div className="rastreio-resumo">
        <div className="card"><b>{total("ativo")}</b>Ativos agora</div>
        <div className="card"><b>{total("semSinal")}</b>Sem sinal há {SEM_SINAL_MIN} min</div>
        <div className="card"><b>{total("parado")}</b>Encerrados ou em almoço</div>
      </div>
      <CompartilharRastreio pessoas={pessoas} />
      <div className="rastreio-grade">
        <div ref={divMapa} className="rastreio-mapa" />
        <div>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar funcionário" aria-label="Buscar funcionário" style={{ width: "100%", marginBottom: 8 }} />
          {linhas.map(p => (
            <button type="button" key={p.id} className="rastreio-linha"
              onClick={() => p.lat != null && mapa.current.setView([p.lat, p.lng], 16)}>
              <i style={{ background: CORES[p.sit.id] }} />{p.nome}
              <small>{[p.local, p.sit.texto].filter(Boolean).join(" · ")}</small>
            </button>
          ))}
          {linhas.length === 0 && <div className="card">Ninguém enviou localização ainda.</div>}
        </div>
      </div>
      </>}
    </div>
  );
}
