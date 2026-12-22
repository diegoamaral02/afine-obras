// Trajeto de um funcionário em um dia (guardado por 90 dias)
import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { limparTrajeto, paradas, trechos, metros, diaDeCorte, DIAS_HISTORICO } from "../utils/trajeto";

const hora = t => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const duracao = min => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`);

function nomeBatida(p) {
  if (p.subTipo === "almoco") return "Saída para almoço";
  if (p.subTipo === "retorno_almoco") return "Retorno do almoço";
  return p.tipo === "ENTRADA" ? "Entrada" : "Saída";
}

export default function RastreamentoHistorico({ pessoas }) {
  const hoje = new Date().toLocaleDateString("en-CA");
  const [uid, setUid] = useState("");
  const [dia, setDia] = useState(hoje);
  const [brutos, setBrutos] = useState([]);
  const [batidas, setBatidas] = useState([]);
  const [erro, setErro] = useState("");
  const divMapa = useRef(null);
  const mapa = useRef(null);
  const camada = useRef(null);

  useEffect(() => {
    mapa.current = L.map(divMapa.current).setView([-23.55, -46.63], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "&copy; OpenStreetMap",
    }).addTo(mapa.current);
    camada.current = L.layerGroup().addTo(mapa.current);
    return () => { mapa.current.remove(); mapa.current = null; };
  }, []);

  useEffect(() => {
    setBrutos([]); setBatidas([]); setErro("");
    if (!uid || !dia || dia < diaDeCorte()) return;
    const falhou = () => setErro("Não foi possível ler o histórico. Confira se a regra nova foi publicada no Firebase.");
    const pararTrilha = onSnapshot(doc(db, "localizacoes", uid, "dias", dia),
      s => setBrutos(s.data()?.pontos || []), falhou);
    const pararPontos = onSnapshot(query(collection(db, "pontos"), where("usuarioId", "==", uid),
      where("timestamp", ">=", new Date(dia + "T00:00:00").toISOString()),
      where("timestamp", "<=", new Date(dia + "T23:59:59.999").toISOString())),
      s => setBatidas(s.docs.map(d => d.data()).sort((a, b) => a.timestamp.localeCompare(b.timestamp))),
      () => setBatidas([]));
    return () => { pararTrilha(); pararPontos(); };
  }, [uid, dia]);

  const trajeto = useMemo(() => limparTrajeto(brutos), [brutos]);
  const paradasDoDia = useMemo(() => paradas(trajeto), [trajeto]);
  const km = trechos(trajeto).reduce((total, parte) =>
    total + parte.slice(1).reduce((s, p, i) => s + metros(parte[i], p), 0), 0) / 1000;

  useEffect(() => {
    if (!mapa.current) return;
    camada.current.clearLayers();
    const todos = [];
    const marcar = (p, cor, raio, texto) => {
      const rotulo = document.createElement("span");
      rotulo.textContent = texto;
      L.circleMarker([p.lat, p.lng], { radius: raio, color: "#fff", weight: 2, fillOpacity: 1, fillColor: cor })
        .bindTooltip(rotulo).addTo(camada.current);
      todos.push([p.lat, p.lng]);
    };
    trechos(trajeto).forEach(parte => L.polyline(parte.map(p => [p.lat, p.lng]), { color: "#1f4e8c", weight: 4 }).addTo(camada.current));
    trajeto.forEach(p => marcar(p, "#1f4e8c", 4, hora(p.t)));
    paradasDoDia.forEach(p => marcar(p, "#d99a00", 9, `Parado ${duracao(p.min)} (${hora(p.inicio)} às ${hora(p.fim)})`));
    batidas.filter(b => b.geo).forEach(b => marcar(b.geo, b.tipo === "ENTRADA" ? "#1e7a43" : "#b42318", 8, `${nomeBatida(b)} ${hora(b.timestamp)}`));
    if (todos.length) mapa.current.fitBounds(todos, { padding: [40, 40], maxZoom: 16 });
  }, [trajeto, paradasDoDia, batidas]);

  const eventos = [
    ...batidas.map(b => ({ quando: b.timestamp, titulo: nomeBatida(b), detalhe: b.vinculoNome, lugar: b.geo })),
    ...paradasDoDia.map(p => ({ quando: p.inicio, titulo: `Parado ${duracao(p.min)}`, detalhe: `${hora(p.inicio)} às ${hora(p.fim)}`, lugar: p })),
  ].sort((a, b) => a.quando.localeCompare(b.quando));

  return (
    <>
      <div className="rastreio-filtros">
        <select value={uid} onChange={e => setUid(e.target.value)} aria-label="Funcionário">
          <option value="">Escolha o funcionário</option>
          {[...pessoas].sort((a, b) => (a.nome || "").localeCompare(b.nome || ""))
            .map(p => <option key={p.id} value={p.id}>{p.nome || p.id}</option>)}
        </select>
        <input type="date" value={dia} min={diaDeCorte()} max={hoje} onChange={e => setDia(e.target.value)} aria-label="Data" />
      </div>
      {erro && <div className="card" style={{ color: "var(--vermelho)", marginBottom: 12 }}>{erro}</div>}
      <div className="rastreio-grade">
        <div ref={divMapa} className="rastreio-mapa" />
        <div>
          {uid && (
            <div className="card" style={{ marginBottom: 8, fontSize: 13 }}>
              {trajeto.length
                ? `${hora(trajeto[0].t)} às ${hora(trajeto[trajeto.length - 1].t)} · ${km.toFixed(1).replace(".", ",")} km aproximados`
                : "Sem localização registrada neste dia."}
            </div>
          )}
          {eventos.map((e, i) => (
            <button type="button" key={i} className="rastreio-linha"
              onClick={() => e.lugar && mapa.current.setView([e.lugar.lat, e.lugar.lng], 17)}>
              {hora(e.quando)} · {e.titulo}
              <small>{e.detalhe}</small>
            </button>
          ))}
          <div style={{ fontSize: 12, color: "var(--cinza-med)" }}>O histórico é guardado por {DIAS_HISTORICO} dias.</div>
        </div>
      </div>
    </>
  );
}
