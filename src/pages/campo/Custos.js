// Custos da equipe de campo: combustível, alimentação e hospedagem.
// Grava na mesma coleção da tela Despesas, para a gestão revisar e reembolsar.
import React, { useRef, useState } from "react";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "../../firebase";
import { useAuth } from "../../contexts/AuthContext";
import { addComAuditoria } from "../../services/auditoria";
import { useToast } from "../../hooks/useToast";
import IconeCampo from "../../components/IconeCampo";
import useMeusServicos, { hojeLocal } from "./useMeusServicos";

const TIPOS = {
  combustivel: { nome: "Combustível", icone: "bomba", categoria: "Gasolina",
    fotos: [["nota", "Nota fiscal", "nota"], ["bomba", "Bomba", "bomba"], ["painel", "Painel do carro", "painel"]] },
  alimentacao: { nome: "Alimentação", icone: "comida", categoria: "Alimentação",
    fotos: [["nota", "Nota ou recibo", "nota"]] },
  hospedagem: { nome: "Hospedagem", icone: "cama", categoria: "Hospedagem em atendimento",
    fotos: [["nota", "Nota ou recibo", "nota"]] },
};
const COMBUSTIVEIS = ["Gasolina", "Etanol", "Diesel", "GNV"];
const PAGAMENTOS = [["Cartão", "cartao"], ["PIX", "pix"], ["Dinheiro", "dinheiro"]];

// Reduz a foto da câmera antes do envio, mantendo a nota legível
function reduzir(arquivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const tela = document.createElement("canvas");
      tela.width = Math.round(img.width * escala);
      tela.height = Math.round(img.height * escala);
      tela.getContext("2d").drawImage(img, 0, 0, tela.width, tela.height);
      URL.revokeObjectURL(url);
      tela.toBlob(b => (b ? resolve(b) : reject(new Error("foto inválida"))), "image/jpeg", 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("foto inválida")); };
    img.src = url;
  });
}

function BotaoFoto({ nome, icone, valor, onFoto }) {
  const input = useRef(null);
  return (
    <>
      <button type="button" className={`campo-foto${valor ? " ok" : ""}`} onClick={() => input.current.click()}>
        {valor ? <img src={valor.previa} alt="" /> : <IconeCampo nome={icone} tam={38} />}
        {nome}
        <IconeCampo nome={valor ? "certo" : "camera"} tam={34} />
      </button>
      <input ref={input} type="file" accept="image/*" capture="environment" style={{ display: "none" }}
        onChange={e => { const f = e.target.files?.[0]; if (f) onFoto(f); e.target.value = ""; }} />
    </>
  );
}

function Formulario({ tipo, onVoltar, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const cfg = TIPOS[tipo];
  const combustivel = tipo === "combustivel";
  const nome = userProfile?.nome || currentUser?.email || "–";
  const { servicos } = useMeusServicos(currentUser?.uid);
  const [data, setData] = useState(hojeLocal());
  const [valor, setValor] = useState("");
  const [pagamento, setPagamento] = useState("");
  const [reembolso, setReembolso] = useState(null);
  const [tipoComb, setTipoComb] = useState("");
  const [servico, setServico] = useState("");
  const [km, setKm] = useState("");
  const [fotos, setFotos] = useState({});
  const [enviando, setEnviando] = useState(false);

  const falta = [];
  const numero = Number(String(valor).replace(",", "."));
  if (combustivel && !tipoComb) falta.push("combustível");
  if (!data) falta.push("data");
  if (!(numero > 0)) falta.push("valor");
  if (!pagamento) falta.push("pagamento");
  if (combustivel && !servico) falta.push("serviço");
  if (reembolso === null) falta.push("devolução");
  if (combustivel && !km) falta.push("KM");
  const semFoto = cfg.fotos.filter(([id]) => !fotos[id]).length;
  if (semFoto) falta.push(semFoto === 1 ? "1 foto" : `${semFoto} fotos`);

  function guardarFoto(id, arquivo) {
    setFotos(p => ({ ...p, [id]: { arquivo, previa: URL.createObjectURL(arquivo) } }));
  }

  async function subir(id) {
    const blob = await reduzir(fotos[id].arquivo);
    // Pasta já liberada pelas regras do Storage
    const caminho = `fotos/manutencoes/despesas/${currentUser.uid}/${Date.now()}_${id}.jpg`;
    const enviado = await uploadBytes(storageRef(storage, caminho), blob, { contentType: "image/jpeg" });
    return getDownloadURL(enviado.ref);
  }

  async function enviar() {
    if (falta.length || enviando) return;
    if (!navigator.onLine) { addToast("Sem internet. Tente de novo com sinal.", "error"); return; }
    setEnviando(true);
    try {
      const urls = {};
      for (const [id] of cfg.fotos) urls[id] = await subir(id);
      const s = servicos.find(x => x.tipo + x.id === servico);
      await addComAuditoria("despesas", {
        data, valor: numero,
        categoria: cfg.categoria,
        descricao: combustivel ? `Combustível — ${tipoComb}` : cfg.nome,
        metodoPagamento: pagamento,
        cartao: pagamento === "Cartão" ? userProfile?.cartaoCorporativo || "" : "",
        cartaoPessoal: false,
        reembolso, reembolsado: false, dataReembolso: "", revisado: false,
        funcionarioId: currentUser.uid, funcionarioNome: nome,
        vinculoTipo: s ? s.tipo : "nenhum",
        obraId: s?.tipo === "obra" ? s.id : "",
        obraNome: s?.tipo === "obra" ? s.local : "",
        manutencaoId: s?.tipo === "manutencao" ? s.id : "",
        manutencaoTitulo: s?.tipo === "manutencao" ? s.doc.titulo || s.local : "",
        emergencialId: s?.tipo === "emergencial" ? s.id : "",
        emergencialLabel: s?.tipo === "emergencial" ? [s.doc.processo, s.local].filter(Boolean).join(" — ") : "",
        tipoCombustivel: tipoComb,
        kmAtual: km,
        comprovante: { tipo: "imagem", data: urls.nota, nome: "comprovante.jpg" },
        fotoKm: urls.painel || null,
        fotoBomba: urls.bomba || null,
        obs: "",
      }, currentUser.uid, nome);
      addToast("✓ Enviado!");
      onVoltar();
    } catch (e) {
      addToast("Não enviou. Tente de novo. " + (e?.message || ""), "error");
      setEnviando(false);
    }
  }

  const opcao = (ativo, fazer, conteudo, chave) => (
    <button type="button" key={chave} className={`campo-op${ativo ? " on" : ""}`} onClick={fazer}>{conteudo}</button>
  );

  return (
    <div className="campo-form">
      <button type="button" className="campo-btn" onClick={onVoltar}><IconeCampo nome="volta" /> {cfg.nome}</button>
      <div className="campo-caixa"><IconeCampo nome="pessoa" /><b>{nome}</b></div>

      {combustivel && <>
        <div className="campo-tit">Combustível</div>
        <div className="campo-duo">{COMBUSTIVEIS.map(c => opcao(tipoComb === c, () => setTipoComb(c), c, c))}</div>
      </>}

      <div className="campo-duo">
        <label className="campo-caixa"><IconeCampo nome="data" />
          <input type="date" value={data} max={hojeLocal()} onChange={e => setData(e.target.value)} />
        </label>
        <label className="campo-caixa"><b>R$</b>
          <input inputMode="decimal" placeholder="0,00" value={valor}
            onChange={e => setValor(e.target.value.replace(/[^0-9,]/g, ""))} />
        </label>
      </div>

      <div className="campo-tit">Como pagou?</div>
      <div className="campo-trio">
        {PAGAMENTOS.map(([p, icone]) => opcao(pagamento === p, () => setPagamento(p), <><IconeCampo nome={icone} />{p}</>, p))}
      </div>

      {combustivel && <>
        <div className="campo-tit">Qual serviço?</div>
        <label className="campo-caixa"><IconeCampo nome="chave" />
          <select value={servico} onChange={e => setServico(e.target.value)}>
            <option value="">Toque para escolher</option>
            {servicos.map(s => <option key={s.tipo + s.id} value={s.tipo + s.id}>{s.local} — {s.titulo}</option>)}
            <option value="nenhum">Sem serviço</option>
          </select>
        </label>
      </>}

      <div className="campo-tit">Precisa devolver o dinheiro?</div>
      <div className="campo-duo">
        {opcao(reembolso === true, () => setReembolso(true), "SIM", "sim")}
        {opcao(reembolso === false, () => setReembolso(false), "NÃO", "nao")}
      </div>

      {combustivel && (
        <label className="campo-caixa"><IconeCampo nome="painel" /><b>KM</b>
          <input inputMode="numeric" placeholder="do veículo" value={km} onChange={e => setKm(e.target.value.replace(/\D/g, ""))} />
        </label>
      )}

      <div className="campo-tit">{cfg.fotos.length === 1 ? "1 foto obrigatória" : "3 fotos obrigatórias"}</div>
      {cfg.fotos.map(([id, rotulo, icone]) => (
        <BotaoFoto key={id} nome={rotulo} icone={icone} valor={fotos[id]} onFoto={f => guardarFoto(id, f)} />
      ))}

      <button type="button" className={`campo-btn verde${falta.length ? " travado" : ""}`}
        disabled={!!falta.length || enviando} onClick={enviar}>
        <IconeCampo nome={falta.length ? "cadeado" : "certo"} /> {enviando ? "Enviando..." : "Enviar"}
      </button>
      {falta.length > 0 && <div className="campo-falta">Falta: {falta.join(", ")}</div>}
    </div>
  );
}

export default function Custos() {
  const { toasts, addToast } = useToast();
  const [tipo, setTipo] = useState(null);
  return (
    <div>
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      {tipo ? <Formulario tipo={tipo} onVoltar={() => setTipo(null)} addToast={addToast} /> : (
        Object.entries(TIPOS).map(([id, t]) => (
          <button type="button" key={id} className="campo-tipo" onClick={() => setTipo(id)}>
            <IconeCampo nome={t.icone} tam={58} />{t.nome}
          </button>
        ))
      )}
    </div>
  );
}
