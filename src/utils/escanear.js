// "Escâner" de documentos: acha a folha na foto, endireita e limpa o fundo.

export function paraCinza(rgba, w, h) {
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0; i < g.length; i++) g[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
  return g;
}

// Acha a folha pelas bordas: gradiente + Hough + melhor quadrilátero
export function acharCantos(g, w, h) {
  const n = w * h;
  let s = Float32Array.from(g);
  for (let passada = 0; passada < 2; passada++) {
    const t = Float32Array.from(s);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      s[p] = (4 * t[p] + 2 * (t[p - 1] + t[p + 1] + t[p - w] + t[p + w]) + t[p - w - 1] + t[p - w + 1] + t[p + w - 1] + t[p + w + 1]) / 16;
    }
  }
  const gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    gx[p] = s[p - w + 1] + 2 * s[p + 1] + s[p + w + 1] - s[p - w - 1] - 2 * s[p - 1] - s[p + w - 1];
    gy[p] = s[p + w - 1] + 2 * s[p + w] + s[p + w + 1] - s[p - w - 1] - 2 * s[p - w] - s[p - w + 1];
    mag[p] = Math.hypot(gx[p], gy[p]);
  }
  // bordas finas, inclusive as fracas (folha branca sobre folha branca)
  const borda = new Uint8Array(n); // 1 = horizontal, 2 = vertical
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const p = y * w + x;
    if (mag[p] < 18) continue;
    const horizontal = Math.abs(gy[p]) > Math.abs(gx[p]);
    const passo = horizontal ? w : 1;
    if (mag[p] >= mag[p - passo] && mag[p] > mag[p + passo]) borda[p] = horizontal ? 1 : 2;
  }

  const R = Math.ceil(Math.hypot(w, h));
  function linhas(tipo) {
    const base = tipo === 1 ? 90 : 0, angulos = 61; // -30° a +30°
    const acc = new Float32Array(angulos * (2 * R));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (borda[p] !== tipo) continue;
      let a = Math.atan2(gy[p], gx[p]) * 180 / Math.PI;
      if (a < -90 + (tipo === 1 ? 90 : 0)) a += 180;
      if (a > 90 + (tipo === 1 ? 90 : 0)) a -= 180;
      const centro = Math.round(a - base) + 30;
      for (let i = Math.max(0, centro - 4); i <= Math.min(angulos - 1, centro + 4); i++) {
        const t = (base + i - 30) * Math.PI / 180;
        acc[i * 2 * R + Math.round(x * Math.cos(t) + y * Math.sin(t)) + R]++;
      }
    }
    // linhas inclinadas dividem os votos entre posições vizinhas: soma as três
    for (let i = 0; i < angulos; i++) {
      let antes = 0;
      for (let k = i * 2 * R; k < (i + 1) * 2 * R; k++) {
        const atual = acc[k];
        acc[k] = antes + atual + (k + 1 < (i + 1) * 2 * R ? acc[k + 1] : 0);
        antes = atual;
      }
    }
    const picos = [];
    const minimo = (tipo === 1 ? w : h) * 0.18;
    while (picos.length < 14) {
      let m = 0, k = -1;
      for (let i = 0; i < acc.length; i++) if (acc[i] > m) { m = acc[i]; k = i; }
      if (m < minimo) break;
      const i = Math.floor(k / (2 * R)), r = k % (2 * R);
      for (let a = Math.max(0, i - 8); a <= Math.min(angulos - 1, i + 8); a++)
        for (let d = Math.max(0, r - 8); d <= Math.min(2 * R - 1, r + 8); d++) acc[a * 2 * R + d] = 0;
      const t = (base + i - 30) * Math.PI / 180;
      picos.push({ c: Math.cos(t), s: Math.sin(t), r: r - R });
    }
    // a própria borda da foto vale quando a folha sai do quadro
    picos.push(tipo === 1 ? { c: 0, s: 1, r: 1, foto: true } : { c: 1, s: 0, r: 1, foto: true });
    picos.push(tipo === 1 ? { c: 0, s: 1, r: h - 2, foto: true } : { c: 1, s: 0, r: w - 2, foto: true });
    const meio = l => (tipo === 1 ? (l.r - (w / 2) * l.c) / l.s : (l.r - (h / 2) * l.s) / l.c);
    return picos.map(l => ({ ...l, pos: meio(l) }));
  }

  const cruzar = (a, b) => {
    const det = a.c * b.s - a.s * b.c;
    return [(a.r * b.s - a.s * b.r) / det, (a.c * b.r - a.r * b.c) / det];
  };
  // fração do lado que tem borda de verdade por baixo
  function apoio(p1, p2, tipo) {
    const passos = Math.max(10, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2));
    let ok = 0;
    for (let i = 0; i <= passos; i++) {
      const x = Math.round(p1[0] + (p2[0] - p1[0]) * i / passos), y = Math.round(p1[1] + (p2[1] - p1[1]) * i / passos);
      for (let d = -2; d <= 2; d++) {
        const xx = tipo === 1 ? x : x + d, yy = tipo === 1 ? y + d : y;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && borda[yy * w + xx] === tipo) { ok++; break; }
      }
    }
    return ok / (passos + 1);
  }

  const H = linhas(1), V = linhas(2);
  let melhor = null;
  for (const topo of H) for (const base of H) {
    if (base.pos - topo.pos < h * 0.35) continue;
    for (const esq of V) for (const dir of V) {
      if (dir.pos - esq.pos < w * 0.35) continue;
      const c = [cruzar(topo, esq), cruzar(topo, dir), cruzar(base, dir), cruzar(base, esq)];
      if (c.some(([x, y]) => x < -w * 0.03 || y < -h * 0.03 || x > w * 1.03 || y > h * 1.03)) continue;
      const lados = [[topo, c[0], c[1], 1], [dir, c[1], c[2], 2], [base, c[3], c[2], 1], [esq, c[0], c[3], 2]];
      let soma = 0, per = 0, fraco = 1, deFoto = 0;
      for (const [linha, p1, p2, tipo] of lados) {
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const a = linha.foto ? 0.3 : apoio(p1, p2, tipo);
        if (linha.foto) deFoto++; else fraco = Math.min(fraco, a);
        soma += a * len; per += len;
      }
      if (deFoto > 2 || fraco < 0.3) continue;
      const area = Math.abs(c.reduce((t, [x, y], i) => t + x * c[(i + 1) % 4][1] - c[(i + 1) % 4][0] * y, 0)) / 2 / n;
      const nota = (soma / per) * Math.sqrt(area);
      if (!melhor || nota > melhor.nota) melhor = { nota, c };
    }
  }
  return melhor && melhor.c.map(([x, y]) => [Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y))]);
}

// Coeficientes que levam cada ponto do destino ao ponto correspondente na foto
export function homografia(destino, origem) {
  const m = [];
  destino.forEach(([x, y], i) => {
    const [u, v] = origem[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let l = c + 1; l < 8; l++) if (Math.abs(m[l][c]) > Math.abs(m[p][c])) p = l;
    [m[c], m[p]] = [m[p], m[c]];
    for (let l = 0; l < 8; l++) {
      if (l === c) continue;
      const f = m[l][c] / m[c][c];
      for (let k = c; k < 9; k++) m[l][k] -= f * m[c][k];
    }
  }
  return m.map((linha, i) => linha[8] / linha[i]);
}

export function endireitar(g, w, h, cantos, W, H) {
  const k = homografia([[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], cantos);
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = k[6] * x + k[7] * y + 1;
    const u = Math.min(w - 1, Math.max(0, (k[0] * x + k[1] * y + k[2]) / d));
    const v = Math.min(h - 1, Math.max(0, (k[3] * x + k[4] * y + k[5]) / d));
    const x0 = u | 0, y0 = v | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = u - x0, fy = v - y0;
    out[y * W + x] = (g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx) * (1 - fy)
      + (g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx) * fy;
  }
  return out;
}

// Compara cada ponto com a média ao redor: tira sombras e deixa papel branco e tinta escura
export function limpar(g, w, h) {
  const soma = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let linha = 0;
    for (let x = 0; x < w; x++) {
      linha += g[y * w + x];
      soma[(y + 1) * (w + 1) + x + 1] = soma[y * (w + 1) + x + 1] + linha;
    }
  }
  const r = Math.max(8, Math.round(w / 16));
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    const media = (soma[y1 * (w + 1) + x1] - soma[y0 * (w + 1) + x1] - soma[y1 * (w + 1) + x0] + soma[y0 * (w + 1) + x0])
      / ((x1 - x0) * (y1 - y0));
    out[y * w + x] = ((g[y * w + x] / Math.max(1, media) - 0.6) / 0.35) * 255;
  }
  return out;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function desenhar(img, lado) {
  const escala = Math.min(1, lado / Math.max(img.width, img.height));
  const tela = document.createElement("canvas");
  tela.width = Math.round(img.width * escala);
  tela.height = Math.round(img.height * escala);
  const ctx = tela.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, tela.width, tela.height);
  return { w: tela.width, h: tela.height, g: paraCinza(ctx.getImageData(0, 0, tela.width, tela.height).data, tela.width, tela.height) };
}

function abrir(arquivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("foto inválida")); };
    img.src = url;
  });
}

/** Abre a foto e procura a folha. Cantos em fração (0 a 1) da imagem. */
export async function detectar(arquivo) {
  const { img, url } = await abrir(arquivo);
  const p = desenhar(img, 500);
  const c = acharCantos(p.g, p.w, p.h);
  return {
    img, url,
    achou: !!c,
    cantos: c ? c.map(([x, y]) => [x / p.w, y / p.h]) : [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]],
  };
}

/** Recorta pelos cantos, endireita, limpa e devolve um Blob JPEG */
export function recortar(img, cantos) {
  let { w, h, g } = desenhar(img, 2000);
  const c = cantos.map(([x, y]) => [x * w, y * h]);
  const larg = Math.max(dist(c[0], c[1]), dist(c[3], c[2]));
  const alt = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
  const f = Math.min(1, 1600 / Math.max(larg, alt));
  const W = Math.round(larg * f), H = Math.round(alt * f);
  const limpa = limpar(endireitar(g, w, h, c, W, H), W, H);
  const tela = document.createElement("canvas");
  tela.width = W; tela.height = H;
  const ctx = tela.getContext("2d");
  const dados = ctx.createImageData(W, H);
  for (let i = 0; i < limpa.length; i++) {
    dados.data[i * 4] = dados.data[i * 4 + 1] = dados.data[i * 4 + 2] = limpa[i];
    dados.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(dados, 0, 0);
  return new Promise((resolve, reject) =>
    tela.toBlob(b => (b ? resolve(b) : reject(new Error("foto inválida"))), "image/jpeg", 0.85));
}
