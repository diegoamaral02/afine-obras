// src/components/DemandasProximas.js
import React, { useEffect, useState, useMemo } from "react";
import { collection, onSnapshot, query, limit } from "firebase/firestore";
import { db } from "../firebase";
import { distanciaKm } from "../utils/helpers";

const STATUS_EXCLUIR = ["CONCLUÍDA","CONCLUÍDO","CANCELADA","CANCELADO"];
const RAIO_KM = 10;

const TIPO_LABEL = { obra:"Obra", manutencao:"Manutenção", emergencial:"Emergencial" };
const TIPO_COLOR = { obra:"#185FA5", manutencao:"#C9A200", emergencial:"#B83232" };

export default function DemandasProximas({ lat, lng, demandaId, demandaTipo }) {
  const [obras,        setObras]        = useState([]);
  const [manutencoes,  setManutencoes]  = useState([]);
  const [emergenciais, setEmergenciais] = useState([]);
  const [aberto,       setAberto]       = useState(true);

  useEffect(() => {
    if (!lat || !lng) return;
    const u1 = onSnapshot(query(collection(db,"obras"),        limit(500)), s => setObras(s.docs.map(d=>({id:d.id,...d.data(),_tipo:"obra"}))));
    const u2 = onSnapshot(query(collection(db,"manutencoes"),  limit(500)), s => setManutencoes(s.docs.map(d=>({id:d.id,...d.data(),_tipo:"manutencao"}))));
    const u3 = onSnapshot(query(collection(db,"emergenciais"), limit(300)), s => setEmergenciais(s.docs.map(d=>({id:d.id,...d.data(),_tipo:"emergencial"}))), ()=>{});
    return () => { u1(); u2(); u3(); };
  }, [lat, lng]);

  const proximas = useMemo(() => {
    if (!lat || !lng) return [];
    const todas = [...obras, ...manutencoes, ...emergenciais];
    return todas
      .filter(d => {
        if (d.id === demandaId) return false;
        if (STATUS_EXCLUIR.some(s => d.status === s)) return false;
        if (!d.lat || !d.lng) return false;
        return distanciaKm(lat, lng, d.lat, d.lng) <= RAIO_KM;
      })
      .map(d => ({ ...d, _dist: distanciaKm(lat, lng, d.lat, d.lng) }))
      .sort((a, b) => a._dist - b._dist)
      .slice(0, 15);
  }, [obras, manutencoes, emergenciais, lat, lng, demandaId]);

  if (!lat || !lng) return (
    <div style={{border:"1px solid var(--borda)",borderRadius:8,overflow:"hidden",marginTop:8}}>
      <div style={{padding:"8px 12px",background:"var(--bg-hover,#f9f9f9)",display:"flex",alignItems:"center",gap:8}}>
        <span style={{fontWeight:700,fontSize:12,color:"#7A7A7A"}}><span className="emo">📍</span> Demandas próximas</span>
        <span style={{fontSize:11,color:"#aaa"}}>— Abra e salve este registro para ativar</span>
      </div>
    </div>
  );

  const titulo = d => d.nome || d.titulo || (d.numeroOT ? `OS ${d.numeroOT}` : d.processo) || "Sem título";
  const local  = d => d.bairro || d.endBairro || d.cidade || d.endCidade || "";

  return (
    <div style={{border:"1px solid var(--borda)",borderRadius:8,overflow:"hidden",marginTop:8}}>
      <div
        onClick={() => setAberto(a => !a)}
        style={{
          padding:"8px 12px",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center",
          background: proximas.length > 0 ? "rgba(26,107,138,.06)" : "var(--bg-hover,#f9f9f9)",
          userSelect:"none",
        }}
      >
        <span style={{fontWeight:700,fontSize:12,color:"#185FA5"}}>
          <span className="emo">📍</span> Demandas próximas ({proximas.length} no raio de {RAIO_KM}km)
        </span>
        <span style={{fontSize:12,color:"#7A7A7A"}}>{aberto ? "▲" : "▼"}</span>
      </div>

      {aberto && (
        <div>
          {proximas.length === 0 ? (
            <div style={{padding:"10px 12px",fontSize:12,color:"#999"}}>
              Nenhuma demanda aberta encontrada no raio de {RAIO_KM}km.
            </div>
          ) : (
            proximas.map(d => (
              <div key={d.id+d._tipo} style={{
                padding:"8px 12px",borderTop:"1px solid var(--borda)",
                display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8,
              }}>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontWeight:600,fontSize:12,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                    {titulo(d)}
                  </div>
                  <div style={{fontSize:11,color:"#7A7A7A",marginTop:1}}>
                    {local(d) && <span><span className="emo">📍</span> {local(d)} · </span>}
                    <span style={{color:TIPO_COLOR[d._tipo],fontWeight:600}}>{TIPO_LABEL[d._tipo]}</span>
                    {d.status && <span> · {d.status}</span>}
                  </div>
                </div>
                <div style={{
                  fontWeight:700,fontSize:11,color:"#185FA5",whiteSpace:"nowrap",
                  background:"rgba(26,107,138,.08)",borderRadius:4,padding:"2px 7px",flexShrink:0,
                }}>
                  {d._dist < 1 ? `${Math.round(d._dist*1000)}m` : `${d._dist.toFixed(1)}km`}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
