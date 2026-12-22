// "Escâner" de documentos: acha a folha na foto, endireita e limpa o fundo.

export function paraCinza(rgba, w, h) {
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0; i < g.length; i++) g[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
  return g;
}

// Limiar de Otsu: separa a folha clara do fundo
function limiar(g) {
  const hist = new Array(256).fill(0);
  g.forEach(v => hist[v]++);
  const soma = hist.reduce((s, n, v) => s + n * v, 0);
  let n0 = 0, s0 = 0, melhor = 0, t = 127;
  for (let v = 0; v < 256; v++) {
    n0 += hist[v]; s0 += v * hist[v];
    const n1 = g.length - n0;
    if (!n0 || !n1) continue;
    const d = n0 * n1 * (s0 / n0 - (soma - s0) / n1) ** 2;
    if (d > melhor) { melhor = d; t = v; }
  }
  return t;
}

// Cantos [supEsq, supDir, infDir, infEsq] da maior área clara; null se não parecer uma folha
export function acharCantos(g, w, h) {
  const t = limiar(g);
  const visto = new Uint8Array(w * h);
  const pilha = new Int32Array(w * h);
  let melhor = null;
  for (let ini = 0; ini < w * h; ini++) {
    if (visto[ini] || g[ini] <= t) continue;
    let topo = 0, area = 0;
    const c = [null, null, null, null];
    const ext = [Infinity, -Infinity, -Infinity, Infinity];
    pilha[topo++] = ini; visto[ini] = 1;
    while (topo) {
      const p = pilha[--topo];
      const x = p % w, y = (p - x) / w;
      area++;
      if (x + y < ext[0]) { ext[0] = x + y; c[0] = [x, y]; }
      if (x - y > ext[1]) { ext[1] = x - y; c[1] = [x, y]; }
      if (x + y > ext[2]) { ext[2] = x + y; c[2] = [x, y]; }
      if (x - y < ext[3]) { ext[3] = x - y; c[3] = [x, y]; }
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < w * h && !visto[q] && g[q] > t) { visto[q] = 1; pilha[topo++] = q; }
      }
    }
    if (!melhor || area > melhor.area) melhor = { area, c };
  }
  if (!melhor || melhor.area < w * h * 0.2) return null;
  const c = melhor.c;
  const quad = Math.abs(c.reduce((s, [x, y], i) => {
    const [x2, y2] = c[(i + 1) % 4];
    return s + x * y2 - x2 * y;
  }, 0)) / 2;
  // o contorno precisa ser um quadrilátero bem preenchido
  if (quad < w * h * 0.2 || melhor.area / quad < 0.75 || melhor.area / quad > 1.2) return null;
  return c;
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
  ctx.drawImage(img, 0, 0, tela.width, tela.height);
  return { w: tela.width, h: tela.height, g: paraCinza(ctx.getImageData(0, 0, tela.width, tela.height).data, tela.width, tela.height) };
}

/** Recebe a foto da câmera e devolve um Blob JPEG com cara de escaneado */
export function escanear(arquivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("foto inválida")); };
    img.onload = () => {
      const pequena = desenhar(img, 400);
      let { w, h, g } = desenhar(img, 1800);
      const cantos = acharCantos(pequena.g, pequena.w, pequena.h);
      if (cantos) {
        const c = cantos.map(([x, y]) => [x * w / pequena.w, y * h / pequena.h]);
        const larg = Math.max(dist(c[0], c[1]), dist(c[3], c[2]));
        const alt = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
        const f = Math.min(1, 1600 / Math.max(larg, alt));
        const W = Math.round(larg * f), H = Math.round(alt * f);
        g = endireitar(g, w, h, c, W, H);
        w = W; h = H;
      }
      const limpa = limpar(g, w, h);
      const tela = document.createElement("canvas");
      tela.width = w; tela.height = h;
      const ctx = tela.getContext("2d");
      const dados = ctx.createImageData(w, h);
      for (let i = 0; i < limpa.length; i++) {
        dados.data[i * 4] = dados.data[i * 4 + 1] = dados.data[i * 4 + 2] = limpa[i];
        dados.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(dados, 0, 0);
      URL.revokeObjectURL(url);
      tela.toBlob(b => (b ? resolve(b) : reject(new Error("foto inválida"))), "image/jpeg", 0.85);
    };
    img.src = url;
  });
}
