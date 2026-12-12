// src/components/OSDigital.js — recebe descritivos pré-preenchidos da manutenção
import React, { useState } from "react";
import AssinaturaDigital from "./AssinaturaDigital";

const SERVICOS_OBRA = [
  "Execução de alvenaria / drywall","Instalação elétrica — infraestrutura","Instalação elétrica — fiação",
  "Instalação hidráulica","Aplicação de revestimento / piso","Pintura — massa corrida e tinta",
  "Instalação de forro","Montagem de mobiliário","Instalação de cabeamento",
  "Instalação de AC","Instalação de controle de acesso / CFTV","Limpeza grossa","Limpeza fina",
];
const SERVICOS_MANUT = [
  "Substituição de lâmpadas queimadas","Troca de tomadas/interruptores defeituosos",
  "Reparo no quadro elétrico","Manutenção de ar-condicionado — filtros",
  "Reparo de vazamento hidráulico","Substituição de torneiras/metais",
  "Reparo em forro/gesso danificado","Fixação de revestimentos soltos",
  "Reparo em porta/fechadura/dobradiça","Manutenção de cabeamento estruturado",
  "Reparo em câmera CFTV","Substituição de equipamento de acesso",
  "Pintura corretiva","Rejunte e silicone em banheiros","Revisão geral preventiva",
];

const EPIS_LISTA = [
  "Capacete de segurança","Protetor auricular","Luvas de borracha","Luvas revestida em PU",
  "Máscara PFF2","Óculos de proteção","Cinto de segurança tipo paraquedista","Botina de segurança",
];

export default function OSDigital({ manutencao, descritivos, descExtra, servicoInicial, funcionario, loja, otTicket, onSalvar, onFechar }) {
  const lista = manutencao ? SERVICOS_MANUT : SERVICOS_OBRA;
  // Pré-seleciona os descritivos vindos da manutenção
  const [servicosSel,    setServicosSel]    = useState(descritivos && descritivos.length > 0 ? [...descritivos] : []);
  const [servicoCustom,  setServicoCustom]  = useState(servicoInicial || "");
  const [descricaoExtra, setDescricaoExtra] = useState(descExtra || "");
  const [epis,           setEpis]           = useState([]);
  const [assinPrestador, setAssinPrestador] = useState(null);
  const [assinGerente,   setAssinGerente]   = useState(null);
  const [geoGerente,     setGeoGerente]     = useState(null);
  const [nomeGerente,    setNomeGerente]    = useState("");
  const [cpfGerente,     setCpfGerente]     = useState("");
  const [rgGerente,      setRgGerente]      = useState("");
  const [telefoneGerente,setTelefoneGerente]= useState("");
  const [passo, setPasso] = useState(1);

  function toggleServico(s) { setServicosSel(p => p.includes(s)?p.filter(x=>x!==s):[...p,s]); }
  function toggleEpi(e) { setEpis(p => p.includes(e)?p.filter(x=>x!==e):[...p,e]); }

  function adicionarServicoCustom() {
    const s = servicoCustom.trim();
    if (!s) return;
    setServicosSel(p => p.includes(s) ? p : [...p, s]);
    setServicoCustom("");
  }

  function avancar() {
    if (passo===1 && servicosSel.length===0 && !descricaoExtra.trim()) { alert("Selecione pelo menos um serviço ou descreva o serviço executado."); return; }
    if (passo===2 && !assinPrestador) { alert("O prestador precisa assinar."); return; }
    setPasso(p=>p+1);
  }

  function finalizar() {
    if (!assinGerente) { alert("O gerente precisa assinar."); return; }
    if (!geoGerente) { alert("É necessário confirmar a localização do dispositivo para validar a assinatura do gerente."); return; }
    if (!nomeGerente.trim()) { alert("Informe o nome do gerente."); return; }
    if (!cpfGerente.trim()) { alert("CPF do gerente é obrigatório."); return; }
    if (!rgGerente.trim()) { alert("RG do gerente é obrigatório."); return; }
    if (!telefoneGerente.trim()) { alert("Telefone do gerente é obrigatório."); return; }
    onSalvar({
      numero: `OS-${Date.now()}`,
      data: new Date().toLocaleString("pt-BR"),
      funcionario: funcionario||{},
      loja: loja||"", otTicket: otTicket||"",
      servicos: servicosSel,
      descricaoExtra,
      epis,
      assinPrestador,
      assinGerente,
      geoGerente,
      nomeGerente,
      cpfGerente,
      rgGerente,
      telefoneGerente,
      geradaEm: new Date().toISOString(),
    });
  }

  const dataHora = new Date().toLocaleString("pt-BR");

  return (
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      {/* Cabeçalho */}
      <div style={{background:"var(--azul)",borderRadius:8,padding:12,color:"#fff"}}>
        <div style={{fontWeight:700,fontSize:15}}>ORDEM DE SERVIÇO DIGITAL</div>
        <div style={{fontSize:10,opacity:.7,marginTop:2}}>AFINE – A.F. Nery Arquitetura e Construção · {dataHora}</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,marginTop:8,fontSize:12}}>
          <div><span style={{opacity:.7}}>Prestador:</span><br/><strong>{funcionario?.nome||"–"}</strong></div>
          <div><span style={{opacity:.7}}>Função:</span><br/><strong>{funcionario?.funcao||"–"}</strong></div>
        </div>
      </div>

      {/* Indicador de passo */}
      <div style={{display:"flex",gap:4}}>
        {["Serviços","Assin. Prestador","Assin. Gerente"].map((l,i)=>(
          <div key={i} style={{flex:1,textAlign:"center",fontSize:10,padding:"4px",borderRadius:6,
            background:passo===i+1?"var(--azul)":passo>i+1?"var(--verde-lt)":"var(--cinza-lt)",
            color:passo===i+1?"#fff":passo>i+1?"var(--verde)":"var(--cinza-med)",fontWeight:500}}>
            {passo>i+1?"✓ ":""}{l}
          </div>
        ))}
      </div>

      {/* PASSO 1 */}
      {passo===1 && (
        <>
          <div style={{fontSize:12,fontWeight:600,color:"#185FA5"}}>
            SERVIÇOS EXECUTADOS
            {descritivos?.length>0 && <span style={{fontSize:11,fontWeight:400,color:"var(--verde)",marginLeft:8}}>✓ Pré-preenchido da manutenção</span>}
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:200,overflowY:"auto"}}>
            {lista.map(s=>(
              <label key={s} style={{display:"flex",alignItems:"center",gap:8,fontSize:13,cursor:"pointer",padding:"4px 8px",borderRadius:6,
                background:servicosSel.includes(s)?"var(--azul-claro)":"var(--cinza-lt)"}}>
                <input type="checkbox" checked={servicosSel.includes(s)} onChange={()=>toggleServico(s)} style={{width:14,height:14}}/>
                <span style={{color:servicosSel.includes(s)?"var(--azul)":"inherit",fontWeight:servicosSel.includes(s)?500:400}}>{s}</span>
              </label>
            ))}
          </div>
          {/* Campo para adicionar serviço customizado */}
          <div style={{display:"flex",gap:6,alignItems:"flex-end",marginTop:4}}>
            <div className="form-group" style={{flex:1,marginBottom:0}}>
              <label style={{fontSize:11}}>Adicionar serviço não listado</label>
              <input value={servicoCustom} onChange={e=>setServicoCustom(e.target.value)}
                onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();adicionarServicoCustom();}}}
                placeholder="Digite e pressione + para adicionar..." style={{fontSize:13}}/>
            </div>
            <button className="btn btn-primary btn-sm" onClick={adicionarServicoCustom} style={{marginBottom:1}}>+</button>
          </div>

          {/* Serviços selecionados (incluindo custom) */}
          {servicosSel.length>0 && (
            <div style={{display:"flex",flexWrap:"wrap",gap:4}}>
              {servicosSel.map(s=>(
                <span key={s} style={{background:"var(--azul-claro)",color:"var(--azul)",fontSize:11,fontWeight:500,padding:"2px 8px",borderRadius:12,display:"flex",alignItems:"center",gap:4}}>
                  {s}
                  <button onClick={()=>setServicosSel(p=>p.filter(x=>x!==s))} style={{background:"none",border:"none",color:"var(--azul)",cursor:"pointer",fontSize:13,lineHeight:1,padding:0}}>×</button>
                </span>
              ))}
            </div>
          )}

          <div className="form-group">
            <label>Descrição adicional / observações</label>
            <textarea value={descricaoExtra} onChange={e=>setDescricaoExtra(e.target.value)} rows={3} placeholder="Detalhes adicionais..."/>
          </div>
          <div style={{display:"flex",gap:8}}>
            <button className="btn" onClick={onFechar}>Cancelar</button>
            <button className="btn btn-primary" style={{flex:1,justifyContent:"center"}} onClick={avancar}>Próximo →</button>
          </div>
        </>
      )}

      {/* PASSO 2 — Assinatura prestador */}
      {passo===2 && (
        <>
          <div style={{background:"var(--cinza-lt)",borderRadius:6,padding:10,fontSize:12}}>
            <strong>Resumo:</strong>
            {servicosSel.map((s,i)=><div key={i}>• {s}</div>)}
            {descricaoExtra&&<div style={{fontStyle:"italic",marginTop:4}}>{descricaoExtra}</div>}
          </div>
          <div style={{fontSize:12,fontWeight:600,color:"#185FA5"}}>CHECKLIST DE EPIs UTILIZADOS</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:4}}>
            {EPIS_LISTA.map(e=>(
              <label key={e} style={{display:"flex",alignItems:"center",gap:6,fontSize:12,cursor:"pointer",padding:"4px 6px",borderRadius:6,
                background:epis.includes(e)?"var(--verde-lt)":"var(--cinza-lt)"}}>
                <input type="checkbox" checked={epis.includes(e)} onChange={()=>toggleEpi(e)} style={{width:13,height:13}}/>
                <span style={{color:epis.includes(e)?"var(--verde)":"inherit"}}>{e}</span>
              </label>
            ))}
          </div>
          <AssinaturaDigital label="Assinatura do prestador de serviço" assinatura={assinPrestador} onChange={setAssinPrestador}/>
          <div style={{display:"flex",gap:8}}>
            <button className="btn" onClick={()=>setPasso(1)}>← Voltar</button>
            <button className="btn btn-primary" style={{flex:1,justifyContent:"center"}} onClick={avancar}>Próximo →</button>
          </div>
        </>
      )}

      {/* PASSO 3 — Assinatura gerente */}
      {passo===3 && (
        <>
          <div className="alert alert-warning" style={{fontSize:12}}>
            📱 <strong>Entregue o celular ao gerente da agência</strong> para assinar. A localização do dispositivo será solicitada para autenticar a identidade do responsável.
          </div>
          <div className="form-group">
            <label className="required">Nome do gerente / cliente</label>
            <input value={nomeGerente} onChange={e=>setNomeGerente(e.target.value)} placeholder="Nome completo"/>
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label className="required">CPF</label>
              <input value={cpfGerente} onChange={e=>setCpfGerente(e.target.value)} placeholder="000.000.000-00"/>
            </div>
            <div className="form-group">
              <label className="required">RG</label>
              <input value={rgGerente} onChange={e=>setRgGerente(e.target.value)} placeholder="00.000.000-0"/>
            </div>
          </div>
          <div className="form-group">
            <label className="required">Telefone do gerente</label>
            <input value={telefoneGerente} onChange={e=>setTelefoneGerente(e.target.value)} placeholder="(11) 9xxxx-xxxx"/>
          </div>
          <AssinaturaDigital
            label="Assinatura do gerente da agência"
            assinatura={assinGerente}
            onChange={setAssinGerente}
            requererLocalizacao
            geoInicial={geoGerente}
            onGeoChange={setGeoGerente}
          />
          <div style={{display:"flex",gap:8}}>
            <button className="btn" onClick={()=>setPasso(2)}>← Voltar</button>
            <button className="btn btn-primary" style={{flex:1,justifyContent:"center"}} onClick={finalizar}>✓ Finalizar OS</button>
          </div>
        </>
      )}
    </div>
  );
}
