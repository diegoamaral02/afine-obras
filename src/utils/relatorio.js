// Relatório fotográfico: preenche o modelo .pptx do cliente e gera um PDF com o mesmo desenho
import JSZip from "jszip";

const EMU = 360000; // por centímetro
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const LARGURA = 1600, ALTURA = 1200; // fotos 4:3, como os espaços do modelo

// ── Modelo guardado só neste computador (não vai para o servidor) ─────────────
const banco = () => new Promise((ok, erro) => {
  const p = indexedDB.open("afine-relatorio", 1);
  p.onupgradeneeded = () => p.result.createObjectStore("modelo");
  p.onsuccess = () => ok(p.result); p.onerror = () => erro(p.error);
});
const pedido = async (modo, fn) => {
  const db = await banco();
  return new Promise((ok, erro) => {
    const r = fn(db.transaction("modelo", modo).objectStore("modelo"));
    r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
  });
};
export const lerModelo = () => pedido("readonly", s => s.get("atual"));
export const guardarModelo = async arquivo =>
  pedido("readwrite", s => s.put({ nome: arquivo.name, blob: arquivo }, "atual"));

// ── Fotos ─────────────────────────────────────────────────────────────────────
export const carregarImagem = blob => new Promise((ok, erro) => {
  const url = URL.createObjectURL(blob), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); ok(img); };
  img.onerror = () => { URL.revokeObjectURL(url); erro(new Error("Não foi possível abrir uma das imagens.")); };
  img.src = url;
});
const paraBlob = canvas => new Promise(ok => canvas.toBlob(ok, "image/jpeg", 0.82));
function encaixar(ctx, img, x, y, w, h) { // inteira, sem cortar
  const e = Math.min(w / img.width, h / img.height);
  ctx.drawImage(img, x + (w - img.width * e) / 2, y + (h - img.height * e) / 2, img.width * e, img.height * e);
}
export async function prepararFoto(blob) {
  const img = await carregarImagem(blob);
  const c = document.createElement("canvas"); c.width = LARGURA; c.height = ALTURA;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#F2F2F2"; ctx.fillRect(0, 0, LARGURA, ALTURA);
  encaixar(ctx, img, 0, 0, LARGURA, ALTURA);
  return paraBlob(c);
}

// ── Sequência dos slides (vale para PowerPoint e PDF) ─────────────────────────
// dados: { capa:{agencia,ot,data,responsavel}, escopo, ambientes:[{nome,texto,antes:[],depois:[]}], croquis:[], textoCroqui }
export function montarSlides({ escopo, ambientes, croquis, textoCroqui }) {
  const slides = [{ tipo: "capa" }];
  if (escopo.trim()) slides.push({ tipo: "texto", titulo: "Escopo", texto: escopo });
  croquis.forEach(foto => slides.push({ tipo: "unica", titulo: "Croqui", texto: textoCroqui || "", foto }));
  for (const a of ambientes) {
    const paginas = Math.ceil(Math.max(a.antes.length, a.depois.length) / 2);
    for (let p = 0; p < paginas; p++) {
      // ordem dos espaços: antes (cima), depois (cima), antes (baixo), depois (baixo)
      slides.push({ tipo: "quatro", titulo: a.nome, texto: a.texto, fotos: [a.antes[2 * p], a.depois[2 * p], a.antes[2 * p + 1], a.depois[2 * p + 1]] });
    }
  }
  return slides;
}

// ── PowerPoint ────────────────────────────────────────────────────────────────
const esc = t => String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const paragrafos = texto => String(texto || "").split("\n").map(l => l.trim() ? `<a:p><a:r><a:rPr lang="pt-BR"/><a:t>${esc(l)}</a:t></a:r></a:p>` : "<a:p/>").join("");
const rel = (id, tipo, alvo) => `<Relationship Id="${id}" Type="${REL}/${tipo}" Target="${alvo}"/>`;
const corpoTexto = t => `<p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragrafos(t)}</p:txBody>`;

async function lerPacote(modelo) {
  const zip = await JSZip.loadAsync(await modelo.arrayBuffer());
  const layouts = {};
  for (const f of Object.keys(zip.files).filter(n => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n))) {
    const nome = ((await zip.file(f).async("string")).match(/<p:cSld name="([^"]*)"/) || [])[1];
    if (nome) layouts[nome] = f.split("/").pop();
  }
  const precisa = { capa: "Capa", texto: "Texto e observações", unica: "Foto única + texto", quatro: "Quatro fotos" };
  const faltando = Object.values(precisa).filter(n => !layouts[n]);
  if (faltando.length) throw new Error("O modelo não tem o(s) layout(s): " + faltando.join(", "));
  return { zip, layout: tipo => layouts[precisa[tipo]] };
}

export async function gerarPptx(modelo, dados) {
  const { zip, layout } = await lerPacote(modelo);
  // capa: o slide do modelo que usa o layout "Capa", com os campos preenchidos
  let capa;
  for (let n = 1; zip.file(`ppt/slides/slide${n}.xml`); n++) {
    const rels = await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`).async("string");
    if (rels.includes(`/${layout("capa")}"`)) {
      capa = { xml: await zip.file(`ppt/slides/slide${n}.xml`).async("string"), rels: rels.replace(/<Relationship [^>]*notesSlide[^>]*\/>/g, "") };
      break;
    }
  }
  if (!capa) throw new Error("O modelo não tem um slide de capa.");
  const campos = { 11: dados.capa.agencia, 12: dados.capa.ot, 13: dados.capa.data, 14: dados.capa.responsavel };
  capa.xml = capa.xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, sp => {
    const i = (sp.match(/<p:ph [^>]*idx="(\d+)"/) || [])[1];
    return i in campos ? sp.replace(/<p:txBody>[\s\S]*<\/p:txBody>/, () => corpoTexto(campos[i])) : sp;
  });

  const prontos = [];
  let imagem = 0;
  for (const s of montarSlides(dados)) {
    if (s.tipo === "capa") { prontos.push(capa); continue; }
    let id = 1;
    const relacoes = [rel("rId1", "slideLayout", `../slideLayouts/${layout(s.tipo)}`)];
    const campo = (tipo, t) => `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="campo${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${tipo}/></p:nvPr></p:nvSpPr><p:spPr/>${corpoTexto(t)}</p:sp>`;
    const corpo = idx => campo(`type="body" sz="quarter" idx="${idx}"`, s.texto || " ");
    const foto = (idx, blob) => {
      const nome = `relatorio${++imagem}.jpg`, rid = `rId${relacoes.length + 1}`;
      zip.file(`ppt/media/${nome}`, blob);
      relacoes.push(rel(rid, "image", `../media/${nome}`));
      return `<p:pic><p:nvPicPr><p:cNvPr id="${++id}" name="foto${id}"/><p:cNvPicPr><a:picLocks noGrp="1"/></p:cNvPicPr><p:nvPr><p:ph type="pic" sz="quarter" idx="${idx}"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr/></p:pic>`;
    };
    const legenda = (x, texto, cor) => `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="legenda${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(x * EMU)}" y="1411200"/><a:ext cx="${Math.round(8.73 * EMU)}" cy="169200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="b"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="1100" b="1"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill></a:rPr><a:t>${texto}</a:t></a:r></a:p></p:txBody></p:sp>`;
    let formas = campo('type="title"', s.titulo);
    if (s.tipo === "texto") formas += corpo(10);
    if (s.tipo === "unica") formas += foto(10, s.foto) + corpo(11);
    if (s.tipo === "quatro") {
      formas += legenda(1.9, "ANTES", "595959") + legenda(10.93, "DEPOIS", "000066");
      s.fotos.forEach((f, k) => { if (f) formas += foto(10 + k, f); });
      formas += corpo(14);
    }
    prontos.push({
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${formas}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
      rels: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relacoes.join("")}</Relationships>`,
    });
  }

  // troca os slides do modelo pelos gerados
  Object.keys(zip.files).filter(f => /^ppt\/(slides|notesSlides|changesInfos)\//.test(f)).forEach(f => zip.remove(f));
  const ler = f => zip.file(f).async("string");
  let pres = await ler("ppt/presentation.xml");
  let presRels = (await ler("ppt/_rels/presentation.xml.rels")).replace(/<Relationship [^>]*(\/slide"|changesInfo)[^>]*\/>/g, "");
  let tipos = (await ler("[Content_Types].xml")).replace(/<Override [^>]*PartName="\/ppt\/(slides|notesSlides|changesInfos)\/[^>]*\/>/g, "");
  if (!/Extension="jpg"/.test(tipos)) tipos = tipos.replace("<Default ", '<Default Extension="jpg" ContentType="image/jpeg"/><Default ');
  let lista = "";
  prontos.forEach((s, k) => {
    const n = k + 1;
    zip.file(`ppt/slides/slide${n}.xml`, s.xml);
    zip.file(`ppt/slides/_rels/slide${n}.xml.rels`, s.rels);
    presRels = presRels.replace("</Relationships>", rel(`rIdS${n}`, "slide", `slides/slide${n}.xml`) + "</Relationships>");
    tipos = tipos.replace("</Types>", `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`);
    lista += `<p:sldId id="${256 + k}" r:id="rIdS${n}"/>`;
  });
  pres = pres.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, `<p:sldIdLst>${lista}</p:sldIdLst>`)
    .replace(/<p:ext [^>]*>(?:(?!<\/p:ext>)[\s\S])*?sectionLst[\s\S]*?<\/p:ext>/, "");
  zip.file("ppt/presentation.xml", pres);
  zip.file("ppt/_rels/presentation.xml.rels", presRels);
  zip.file("[Content_Types].xml", tipos);
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}

// ── PDF (uma imagem por página, desenhada como o modelo) ──────────────────────
const PX = 1600 / 33.867; // pixels por centímetro
async function logosDoModelo(modelo) {
  const { zip, layout } = await lerPacote(modelo);
  const imagens = async parte => {
    const [pasta, nome] = parte.split("/");
    const xml = await zip.file(`ppt/${pasta}/${nome}`).async("string");
    const rels = await zip.file(`ppt/${pasta}/_rels/${nome}.rels`).async("string");
    const lista = [];
    for (const pic of xml.match(/<p:pic>[\s\S]*?<\/p:pic>/g) || []) {
      const rid = (pic.match(/r:embed="([^"]+)"/) || [])[1];
      const alvo = (rels.match(new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*>`)) || [""])[0].match(/Target="\.\.\/media\/([^"]+)"/);
      const o = pic.match(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/);
      if (!alvo || !o) continue;
      const [x, y, w, h] = o.slice(1).map(v => (v / EMU) * PX);
      const corte = pic.match(/<a:srcRect([^>]*)\/>/);
      const c = k => (corte ? +((corte[1].match(new RegExp(` ${k}="(\\d+)"`)) || [])[1] || 0) / 100000 : 0);
      lista.push({ img: await carregarImagem(await zip.file("ppt/media/" + alvo[1]).async("blob")), x, y, w, h, l: c("l"), t: c("t"), r: c("r"), b: c("b") });
    }
    return lista;
  };
  let slideCapa = [];
  for (let n = 1; zip.file(`ppt/slides/slide${n}.xml`); n++) {
    if ((await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`).async("string")).includes(`/${layout("capa")}"`)) { slideCapa = await imagens(`slides/slide${n}.xml`); break; }
  }
  return { capa: [...await imagens(`slideLayouts/${layout("capa")}`), ...slideCapa], paginas: await imagens("slideMasters/slideMaster1.xml") };
}

function quebrar(ctx, texto, largura) {
  const linhas = [];
  for (const par of String(texto || "").split("\n")) {
    let linha = "";
    for (const palavra of par.split(/\s+/)) {
      const teste = linha ? `${linha} ${palavra}` : palavra;
      if (linha && ctx.measureText(teste).width > largura) { linhas.push(linha); linha = palavra; } else linha = teste;
    }
    linhas.push(linha);
  }
  return linhas;
}
function bloco(ctx, texto, x, y, w, h, corpo) { // reduz a letra até caber
  let tam = corpo, linhas;
  do { ctx.font = `${tam}px Calibri, Arial, sans-serif`; linhas = quebrar(ctx, texto, w); tam -= 1; }
  while (linhas.length * (tam + 1) * 1.3 > h && tam > 12);
  linhas.forEach((l, i) => ctx.fillText(l, x, y + i * (tam + 1) * 1.3));
}

async function desenhar(s, n, dados, logos) {
  const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
  const ctx = c.getContext("2d");
  const cm = v => v * PX;
  const escrever = (t, x, y, tam, cor = "#1A1A1A", negrito = false) => {
    ctx.fillStyle = cor; ctx.font = `${negrito ? "bold " : ""}${tam}px Calibri, Arial, sans-serif`; ctx.fillText(t, cm(x), cm(y));
  };
  const logo = l => ctx.drawImage(l.img, l.img.width * l.l, l.img.height * l.t, l.img.width * (1 - l.l - l.r), l.img.height * (1 - l.t - l.b), l.x, l.y, l.w, l.h);
  ctx.textBaseline = "top";
  ctx.fillStyle = "#FFF"; ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = "#FF6600"; ctx.fillRect(0, 0, 1600, cm(3.9));
  if (s.tipo === "capa") {
    escrever("Relatório Fotográfico", 1.2, 1.3, 58, "#000", true);
    escrever("Relatório Fotográfico | Manutenção", 3.4, 5.1, 44, "#1A1A1A", true);
    const campo = (rotulo, valor, x, y) => { escrever(rotulo, x, y, 22, "#595959", true); ctx.fillStyle = "#1A1A1A"; bloco(ctx, valor, cm(x), cm(y + 0.75), cm(x > 10 ? 8.5 : 15.5), cm(1.9), 40); };
    campo("AGÊNCIA", dados.capa.agencia, 3.4, 8.3); campo("OT", dados.capa.ot, 3.4, 10.9); campo("DATA DO ÚLTIMO ATENDIMENTO", dados.capa.data, 3.4, 13.5);
    campo("MANTENEDORA CIVIL", "AFINE", 20.7, 8.3); campo("RESPONSÁVEL", dados.capa.responsavel, 20.7, 10.9);
    logos.capa.forEach(logo);
  } else {
    logos.paginas.forEach(logo);
    escrever(s.titulo, 1.2, 1.4, 48, "#000", true);
    const imagem = async (blob, x, y, w, h) => ctx.drawImage(await carregarImagem(blob), cm(x), cm(y), cm(w), cm(h));
    const texto = (rotulo, x, y, w, h) => { if (rotulo) escrever(rotulo, x, y, 30, "#1A1A1A", true); ctx.fillStyle = "#1A1A1A"; bloco(ctx, s.texto, cm(x), cm(y + (rotulo ? 1.1 : 0)), cm(w), cm(h), 30); };
    if (s.tipo === "texto") texto("", 1.9, 4.8, 30, 13);
    if (s.tipo === "unica") { await imagem(s.foto, 1.9, 4.4, 18, 13.5); texto("ESCOPO:", 21, 4.4, 11, 12); }
    if (s.tipo === "quatro") {
      escrever("ANTES", 1.9, 3.95, 20, "#595959", true); escrever("DEPOIS", 10.93, 3.95, 20, "#000066", true);
      const pos = [[1.9, 4.4], [10.93, 4.4], [1.9, 11.25], [10.93, 11.25]];
      for (let k = 0; k < 4; k++) if (s.fotos[k]) await imagem(s.fotos[k], ...pos[k], 8.73, 6.55);
      texto("ESCOPO / OBSERVAÇÕES:", 20.66, 4.4, 11.3, 12);
    }
    escrever(String(n), 31.8, 18.4, 18, "#737373");
  }
  escrever("Corporativo | Interno", 0.4, 18.45, 17, "#737373");
  return new Uint8Array(await (await paraBlob(c)).arrayBuffer());
}

// PDF mínimo: cada página é um JPEG de 1600×900 em uma folha 16:9
export function montarPdf(paginas) {
  const enc = new TextEncoder(), partes = [], posicoes = [];
  let tamanho = 0;
  const grava = d => { const b = typeof d === "string" ? enc.encode(d) : d; partes.push(b); tamanho += b.length; };
  const objeto = (n, ...conteudo) => { posicoes[n] = tamanho; grava(`${n} 0 obj\n`); conteudo.forEach(grava); grava("\nendobj\n"); };
  grava("%PDF-1.4\n");
  objeto(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objeto(2, `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  paginas.forEach((jpg, i) => {
    const p = 3 + i * 3, desenho = "q 960 0 0 540 0 0 cm /F Do Q";
    objeto(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /XObject << /F ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
    objeto(p + 1, `<< /Length ${desenho.length} >>\nstream\n${desenho}\nendstream`);
    objeto(p + 2, `<< /Type /XObject /Subtype /Image /Width 1600 /Height 900 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, "\nendstream");
  });
  const inicio = tamanho, total = 3 + paginas.length * 3;
  grava(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) grava(`${String(posicoes[n]).padStart(10, "0")} 00000 n \n`);
  grava(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${inicio}\n%%EOF`);
  return new Blob(partes, { type: "application/pdf" });
}

export async function gerarPdf(modelo, dados) {
  const logos = await logosDoModelo(modelo);
  const slides = montarSlides(dados), paginas = [];
  for (let i = 0; i < slides.length; i++) paginas.push(await desenhar(slides[i], i + 1, dados, logos));
  return montarPdf(paginas);
}
