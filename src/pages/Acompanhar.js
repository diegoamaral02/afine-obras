// Tela pública (sem login): o cliente acompanha o técnico enquanto o link valer
import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

export default function Acompanhar() {
  const { codigo } = useParams();
  const [link, setLink] = useState(undefined); // undefined = carregando, null = encerrado
  const [agora, setAgora] = useState(Date.now());
  const div = useRef(null), mapa = useRef(null), ponto = useRef(null);

  useEffect(() => onSnapshot(doc(db, "links_rastreio", codigo),
    s => setLink(s.exists() ? s.data() : null), () => setLink(null)), [codigo]);
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 15000); return () => clearInterval(t); }, []);

  const valido = !!link && link.ativo && link.expiraEm.toMillis() > agora;
  const temPosicao = valido && link.trabalhando && link.lat != null;

  useEffect(() => {
    if (!temPosicao) return;
    if (!mapa.current) {
      mapa.current = L.map(div.current).setView([link.lat, link.lng], 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(mapa.current);
      ponto.current = L.circleMarker([link.lat, link.lng], { radius: 11, color: "#fff", weight: 3, fillOpacity: 1, fillColor: "#1e7a43" }).addTo(mapa.current);
    }
    ponto.current.setLatLng([link.lat, link.lng]);
    mapa.current.panTo([link.lat, link.lng]);
  }, [temPosicao, link]);
  useEffect(() => {
    if (!temPosicao && mapa.current) { mapa.current.remove(); mapa.current = null; }
  }, [temPosicao]);

  const min = temPosicao ? Math.max(0, Math.floor((agora - new Date(link.atualizado)) / 60000)) : 0;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20, margin: "4px 0 12px" }}>AFINE{valido ? ` · ${link.tecnicoNome}` : ""}</h1>
      {link === undefined && <p>Carregando...</p>}
      {link !== undefined && !valido && <p><b>Link encerrado.</b> Peça um novo à AFINE.</p>}
      {valido && !temPosicao && <p>Localização indisponível no momento. Esta página atualiza sozinha.</p>}
      <div ref={div} style={{ height: temPosicao ? "65vh" : 0, borderRadius: 12 }} />
      {temPosicao && <p style={{ color: "#555" }}>Atualizado {min < 1 ? "agora" : `há ${min} min`} · link válido até {link.expiraEm.toDate().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>}
    </div>
  );
}
