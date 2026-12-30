// src/components/DemandasProximas.js
// Outras demandas em aberto que podem ser executadas na mesma visita
import React, { useEffect, useState, useMemo } from "react";
import { collection, onSnapshot, query, where, limit } from "firebase/firestore";
import { db } from "../firebase";
import { distanciaKm } from "../utils/helpers";
import { mesmaAgencia } from "../utils/proximidade";
import { STATUS_ABERTOS } from "../constants/manutencao";

const STATUS_EXCLUIR = ["CONCLUÍDA","CONCLUÍDO","CANCELADA","CANCELADO"];
const RAIO_KM = 10;

const TIPO_LABEL = { obra:"Obra", manutencao:"Manutenção", emergencial:"Emergencial" };
const TIPO_COLOR = { obra:"#185FA5", manutencao:"#C9A200", emergencial:"#B83232" };

function titulo(d) {
  if (d._tipo === "manutencao") {
    return [d.numeroOT ? `OT ${d.numeroOT}` : "S/OT", d.titulo].filter(Boolean).join(" — ");
  }
  return d.nome || d.sintoma || d.processo || "Sem título";
}
const agencia = d => d.agenciaNome || d.agencia || d.agencias?.[0]?.agenciaNome || "";

export default function DemandasProximas({ demanda }) {
  const [obras,        setObras]        = useState([]);
  const [manutencoes,  setManutencoes]  = useState([]);
  const [emergenciais, setEmergenciais] = useState([]);
  const [aberto,       setAberto]       = useState(true);
  const [verProximas,  setVerProximas]  = useState(false); // começa recolhido
  useEffect(() => setVerProximas(false), [demanda.id]);

  useEffect(() => {
    const ler = (tipo, gravar) => s => gravar(s.docs.map(d => ({ id: d.id, ...d.data(), _tipo: tipo })));
    // todas as manutenções em aberto (um limite simples deixava a maioria de fora)
    const u1 = onSnapshot(query(collection(db,"manutencoes"), where("status","in",STATUS_ABERTOS)), ler("manutencao", setManutencoes), ()=>{});
    const u2 = onSnapshot(query(collection(db,"obras"), limit(1000)), ler("obra", setObras), ()=>{});
    const u3 = onSnapshot(query(collection(db,"emergenciais"), limit(1000)), ler("emergencial", setEmergenciais), ()=>{});
    return () => { u1(); u2(); u3(); };
  }, []);

  const { naAgencia, proximas, semLocal } = useMemo(() => {
    const temLocal = !!(demanda.lat && demanda.lng);
    const outras = [...manutencoes, ...emergenciais, ...obras]
      .filter(d => d.id !== demanda.id && !STATUS_EXCLUIR.includes(d.status))
      .map(d => ({ ...d, _dist: temLocal && d.lat && d.lng ? distanciaKm(demanda.lat, demanda.lng, d.lat, d.lng) : null }));
    const naAgencia = outras.filter(d => mesmaAgencia(demanda, d));
    const resto = outras.filter(d => !mesmaAgencia(demanda, d));
    return {
      naAgencia,
      proximas: resto.filter(d => d._dist !== null && d._dist <= RAIO_KM).sort((a, b) => a._dist - b._dist).slice(0, 15),
      semLocal: resto.filter(d => !d.lat || !d.lng).length,
    };
  }, [obras, manutencoes, emergenciais, demanda]);

  const linha = (d, etiqueta) => (
    <div key={d.id+d._tipo} style={{ padding:"8px 12px",borderTop:"1px solid var(--borda)",display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8 }}>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontWeight:600,fontSize:12}}>{titulo(d)}</div>
        <div style={{fontSize:11,color:"#7A7A7A",marginTop:1}}>
          {agencia(d) && <span>{agencia(d)} · </span>}
          <span style={{color:TIPO_COLOR[d._tipo],fontWeight:600}}>{TIPO_LABEL[d._tipo]}</span>
          {d.status && <span> · {d.status}</span>}
        </div>
      </div>
      {etiqueta && (
        <div style={{ fontWeight:700,fontSize:11,color:"#185FA5",whiteSpace:"nowrap",background:"rgba(26,107,138,.08)",borderRadius:4,padding:"2px 7px",flexShrink:0 }}>
          {etiqueta}
        </div>
      )}
    </div>
  );
  const distancia = km => (km < 1 ? `${Math.round(km*1000)}m` : `${km.toFixed(1)}km`);
  const subtitulo = texto => <div style={{padding:"7px 12px",borderTop:"1px solid var(--borda)",fontSize:11,fontWeight:700,color:"#7A7A7A"}}>{texto}</div>;

  return (
    <div style={{border:"1px solid var(--borda)",borderRadius:8,overflow:"hidden",marginTop:8}}>
      <div onClick={() => setAberto(a => !a)}
        style={{ padding:"8px 12px",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center",
          background: naAgencia.length + proximas.length > 0 ? "rgba(26,107,138,.06)" : "var(--bg-hover,#f9f9f9)", userSelect:"none" }}>
        <span style={{fontWeight:700,fontSize:12,color:"#185FA5"}}>
          <span className="emo">📍</span> Aproveitar a visita ({naAgencia.length} na mesma agência · {proximas.length} até {RAIO_KM}km)
        </span>
        <span style={{fontSize:12,color:"#7A7A7A"}}>{aberto ? "▲" : "▼"}</span>
      </div>

      {aberto && (
        <div>
          {naAgencia.length > 0 && <>
            {subtitulo("Na mesma agência")}
            {naAgencia.map(d => linha(d, "Mesmo local"))}
          </>}
          {proximas.length > 0 && <>
            <button type="button" aria-expanded={verProximas} onClick={() => setVerProximas(v => !v)}
              style={{width:"100%",display:"flex",justifyContent:"space-between",padding:"9px 12px",border:"none",borderTop:"1px solid var(--borda)",background:"none",cursor:"pointer",fontSize:11,fontWeight:700,color:"#7A7A7A",textAlign:"left"}}>
              <span>Próximas, até {RAIO_KM}km ({proximas.length})</span>
              <span>{verProximas ? "▲" : "▼"}</span>
            </button>
            {verProximas && proximas.map(d => linha(d, distancia(d._dist)))}
          </>}
          {naAgencia.length + proximas.length === 0 && (
            <div style={{padding:"10px 12px",fontSize:12,color:"#999"}}>Nenhuma outra demanda aberta nesta agência ou por perto.</div>
          )}
          {(!demanda.lat || !demanda.lng || semLocal > 0) && (
            <div style={{padding:"7px 12px",borderTop:"1px solid var(--borda)",fontSize:11,color:"#999"}}>
              {!demanda.lat || !demanda.lng
                ? "Esta demanda ainda não tem localização no mapa, por isso a distância não é calculada."
                : `${semLocal} demanda(s) aberta(s) sem localização no mapa não entram no cálculo de distância.`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
