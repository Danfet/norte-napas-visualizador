// Modelo 3D importado (public/modelos/car_seat.glb) — conjunto com 2 bancos dianteiros e o banco traseiro.
// "Car Seat" por sknikhil1818 (Sketchfab), licença CC BY 4.0: o crédito deve aparecer em algum lugar do site.
//
// O arquivo vem como uma malha única com um só material. Aqui ele é dividido em peças conectadas e cada
// triângulo é classificado numa parte do banco (miolo, abas, frente, costas, apoio de cabeça, vivos) pela
// posição da peça e pela direção da face. As faixas e costuras finas entram na parte em que estão.
// As coordenadas do arquivo já estão em centímetros, com y para cima e a frente do banco em +z.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const CREDITO = {
  titulo: "Car Seat",
  autor: "sknikhil1818",
  url: "https://sketchfab.com/3d-models/car-seat-e8382d75ca2e42e6ad81ec6fb8c644d6",
  licenca: "CC BY 4.0",
  licencaUrl: "http://creativecommons.org/licenses/by/4.0/",
};

const CHAO = 37.8; // y do ponto mais baixo do conjunto

// Linhas de costura que separam a frente do assento (cm, coordenadas do arquivo). Ajustáveis na administração.
export const DIVISOES_PADRAO = {
  dianteiro: { esq: 14.9, dir: 50.8, topo: 58.45 },
  traseiro: { lado: 47.6, topo: 55.15 },
};

// ---------- Leitura e análise ----------
export async function carregarConjunto(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  let malha = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !malha) malha = o; });
  const g = malha.geometry;
  const pos = g.attributes.position, uv = g.attributes.uv, nor = g.attributes.normal;
  const idx = g.index ? g.index.array : Uint32Array.from({ length: pos.count }, (_, i) => i);
  const nTri = idx.length / 3;

  // peças conectadas (vértices soldados pela posição)
  const chave = new Map(), soldado = new Int32Array(pos.count);
  for (let v = 0; v < pos.count; v++) {
    const k = `${pos.getX(v).toFixed(3)},${pos.getY(v).toFixed(3)},${pos.getZ(v).toFixed(3)}`;
    if (!chave.has(k)) chave.set(k, chave.size);
    soldado[v] = chave.get(k);
  }
  const pai = Int32Array.from({ length: chave.size }, (_, i) => i);
  const raiz = (x) => { while (pai[x] !== x) x = pai[x] = pai[pai[x]]; return x; };
  for (let t = 0; t < nTri; t++) {
    const a = raiz(soldado[idx[3 * t]]);
    pai[raiz(soldado[idx[3 * t + 1]])] = a;
    pai[raiz(soldado[idx[3 * t + 2]])] = a;
  }
  const pecas = new Map(), pecaDoTri = new Int32Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const r = raiz(soldado[idx[3 * t]]);
    let p = pecas.get(r);
    if (!p) { p = { id: pecas.size, n: 0, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; pecas.set(r, p); }
    p.n++;
    pecaDoTri[t] = p.id;
    for (let q = 0; q < 3; q++) {
      const v = idx[3 * t + q];
      for (let a = 0; a < 3; a++) {
        const c = pos.array[3 * v + a];
        if (c < p.min[a]) p.min[a] = c;
        if (c > p.max[a]) p.max[a] = c;
      }
    }
  }
  const listaPecas = [...pecas.values()].sort((a, b) => a.id - b.id);
  for (const p of listaPecas) { p.cx = (p.min[0] + p.max[0]) / 2; p.larg = p.max[0] - p.min[0]; }

  // cor original no centro de cada triângulo (para achar as faixas azuis)
  const azul = new Uint8Array(nTri);
  const img = malha.material.map?.image;
  if (img && uv) {
    const W = Math.min(1024, img.width), H = Math.min(1024, img.height);
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0, W, H);
    const px = cx.getImageData(0, 0, W, H).data;
    for (let t = 0; t < nTri; t++) {
      let u = 0, w = 0;
      for (let q = 0; q < 3; q++) { u += uv.getX(idx[3 * t + q]); w += uv.getY(idx[3 * t + q]); }
      u = ((u / 3) % 1 + 1) % 1; w = ((w / 3) % 1 + 1) % 1;
      const o = (Math.min(H - 1, Math.floor(w * H)) * W + Math.min(W - 1, Math.floor(u * W))) * 4;
      const r = px[o], gg = px[o + 1], b = px[o + 2];
      azul[t] = b > r + 50 && b > gg + 25 ? 1 : 0;
    }
  }

  // faixas decorativas: peças inteiras na cor azul do modelo original
  const azulPorPeca = new Int32Array(listaPecas.length);
  for (let t = 0; t < nTri; t++) if (azul[t]) azulPorPeca[pecaDoTri[t]]++;
  for (const p of listaPecas) { p.faixa = azulPorPeca[p.id] > p.n * 0.8; p.nMedia = new THREE.Vector3(); }

  // normal média de cada peça (faces voltadas para frente/cima), usada para "apagar" o relevo das faixas
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3();
  for (let t = 0; t < nTri; t++) {
    a.fromBufferAttribute(pos, idx[3 * t]); b.fromBufferAttribute(pos, idx[3 * t + 1]); c.fromBufferAttribute(pos, idx[3 * t + 2]);
    b.sub(a).cross(e.subVectors(c, a)); // comprimento = 2 × área
    if (b.z + b.y > 0) listaPecas[pecaDoTri[t]].nMedia.add(b);
  }
  for (const p of listaPecas) { if (p.nMedia.lengthSq() < 1e-12) p.nMedia.set(0, 0.3, 1); p.nMedia.normalize(); }

  // oclusão ambiente original (sombras nas costuras e dobras), usada pelos materiais via uv1
  const ao = malha.material.aoMap || null;
  let aoClaro = [0.5, 0.5];
  if (ao) {
    ao.channel = 1;
    // ponto mais claro do mapa: as faixas alisadas usam ele para não ficarem com a sombra da costura
    const im = ao.image, W = 256, H = 256;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(im, 0, 0, W, H);
    const px = cx.getImageData(0, 0, W, H).data;
    // sombra típica do estofado: média do mapa nos centros dos triângulos; usa o texel mais próximo dela
    const amostra = (u, w) => px[(Math.min(H - 1, Math.floor((((w % 1) + 1) % 1) * H)) * W + Math.min(W - 1, Math.floor((((u % 1) + 1) % 1) * W))) * 4];
    let soma = 0;
    for (let t = 0; t < nTri; t++) {
      let u = 0, w = 0;
      for (let q = 0; q < 3; q++) { u += uv.getX(idx[3 * t + q]); w += uv.getY(idx[3 * t + q]); }
      soma += amostra(u / 3, w / 3);
    }
    const media = soma / nTri;
    let melhor = 1e9;
    for (let i = 0; i < W * H; i++) {
      const d = Math.abs(px[i * 4] - media);
      if (d < melhor) { melhor = d; aoClaro = [(i % W + 0.5) / W, (Math.floor(i / W) + 0.5) / H]; }
    }
  }

  return { pos, uv, nor, idx, nTri, pecaDoTri, pecas: listaPecas, azul, ao, aoClaro };
}

// ---------- Montagem de um banco ----------
// filtroPeca(p) -> inclui a peça; classificar(info) -> id da parte, "metal" ou null (descarta).
// Sufixo "=" na parte: superfície lisa (uma direção de luz por parte, sem gomos nem sombra de costura).
// cortes: [{ peca(p), eixo: 0|1|2, valor }] corta os triângulos dessas peças num plano (coordenadas do
// arquivo), para a divisão entre partes seguir exatamente a linha da costura em vez dos triângulos.
function montar(dados, { filtroPeca, classificar, deslocar, cortes = [] }) {
  const { idx, nTri, pecaDoTri, pecas, azul } = dados;
  const VP = Array.from(dados.pos.array);
  const VN = dados.nor ? Array.from(dados.nor.array) : null;
  const VU = dados.uv ? Array.from(dados.uv.array) : null;
  const novoVertice = (i, j, f) => {
    const id = VP.length / 3;
    for (let k = 0; k < 3; k++) VP.push(VP[3 * i + k] + (VP[3 * j + k] - VP[3 * i + k]) * f);
    if (VN) {
      const m = [0, 1, 2].map((k) => VN[3 * i + k] + (VN[3 * j + k] - VN[3 * i + k]) * f);
      const l = Math.hypot(...m) || 1;
      VN.push(m[0] / l, m[1] / l, m[2] / l);
    }
    if (VU) for (let k = 0; k < 2; k++) VU.push(VU[2 * i + k] + (VU[2 * j + k] - VU[2 * i + k]) * f);
    return id;
  };

  // triângulos [a, b, c, triângulo original]
  let tris = [];
  for (let t = 0; t < nTri; t++) if (filtroPeca(pecas[pecaDoTri[t]])) tris.push([idx[3 * t], idx[3 * t + 1], idx[3 * t + 2], t]);
  for (const { peca, eixo, valor } of cortes) {
    const saida = [];
    for (const tr of tris) {
      if (!peca(pecas[pecaDoTri[tr[3]]])) { saida.push(tr); continue; }
      const d = [0, 1, 2].map((q) => VP[3 * tr[q] + eixo] - valor);
      const lado = d.map((x) => x >= 0);
      if (lado[0] === lado[1] && lado[1] === lado[2]) { saida.push(tr); continue; }
      const s = lado[0] === lado[1] ? 2 : lado[0] === lado[2] ? 1 : 0; // vértice sozinho do seu lado
      const A = tr[s], B = tr[(s + 1) % 3], C = tr[(s + 2) % 3];
      const dA = d[s], dB = d[(s + 1) % 3], dC = d[(s + 2) % 3];
      const P = novoVertice(A, B, dA / (dA - dB)), Q = novoVertice(A, C, dA / (dA - dC));
      saida.push([A, P, Q, tr[3]], [P, B, C, tr[3]], [P, C, Q, tr[3]]);
    }
    tris = saida;
  }

  const porParte = new Map(), achatar = new Set();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  const ler = (v, out) => out.fromArray(VP, 3 * v);
  tris.forEach((tr, i) => {
    ler(tr[0], a); ler(tr[1], b); ler(tr[2], c);
    n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
    const centro = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);
    let parte = classificar({ p: pecas[pecaDoTri[tr[3]]], n, c: centro, azul: azul[tr[3]] === 1 });
    if (!parte) return;
    if (parte.endsWith("=")) { parte = parte.slice(0, -1); achatar.add(i); }
    if (!porParte.has(parte)) porParte.set(parte, []);
    porParte.get(parte).push(i);
  });

  // superfície lisa: uma única direção de luz por parte (média das faces voltadas para frente/cima)
  const nParte = new Map();
  for (const [k, lista] of porParte) for (const i of lista) {
    if (!achatar.has(i)) continue;
    const tr = tris[i];
    ler(tr[0], a); ler(tr[1], b); ler(tr[2], c);
    b.sub(a).cross(e.subVectors(c, a));
    if (b.z + b.y > 0) (nParte.get(k) || nParte.set(k, new THREE.Vector3()).get(k)).add(b);
  }
  for (const v of nParte.values()) v.normalize();

  const ordem = [...porParte.keys()];
  const total = ordem.reduce((s, k) => s + porParte.get(k).length, 0) * 3;
  const P = new Float32Array(total * 3), N = new Float32Array(total * 3), UV1 = new Float32Array(total * 2), UV = new Float32Array(total * 2);
  const liso = new Uint8Array(total / 3);
  const geo = new THREE.BufferGeometry();
  let o = 0;
  for (const [gi, k] of ordem.entries()) {
    const ini = o;
    for (const i of porParte.get(k)) {
      const tr = tris[i], plano = achatar.has(i);
      if (plano) liso[o / 3] = 1;
      for (let q = 0; q < 3; q++, o++) {
        const v = tr[q];
        for (let j = 0; j < 3; j++) P[3 * o + j] = VP[3 * v + j] + deslocar[j];
        if (plano) {
          const nm = nParte.get(k) || pecas[pecaDoTri[tr[3]]].nMedia;
          N[3 * o] = nm.x; N[3 * o + 1] = nm.y; N[3 * o + 2] = nm.z;
          UV1[2 * o] = dados.aoClaro[0]; UV1[2 * o + 1] = dados.aoClaro[1];
          continue;
        }
        if (VN) for (let j = 0; j < 3; j++) N[3 * o + j] = VN[3 * v + j];
        if (VU) { UV1[2 * o] = VU[2 * v]; UV1[2 * o + 1] = VU[2 * v + 1]; }
      }
    }
    geo.addGroup(ini, o - ini, gi);
  }
  geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  if (!VN) geo.computeVertexNormals();
  geo.setAttribute("uv1", new THREE.BufferAttribute(UV1, 2));
  // UV em centímetros: projeção na direção dominante de cada triângulo (material na escala real)
  for (let i = 0; i < total; i += 3) {
    a.fromArray(P, 3 * i); b.fromArray(P, 3 * i + 3); c.fromArray(P, 3 * i + 6);
    if (liso[i / 3]) n.fromArray(N, 3 * i); // superfície lisa: uma projeção só, sem emendas no material
    else n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const q = k === 0 ? a : k === 1 ? b : c;
      let u, w;
      if (az >= ax && az >= ay) { u = n.z > 0 ? q.x : -q.x; w = q.y; }
      else if (ax >= ay) { u = n.x > 0 ? -q.z : q.z; w = q.y; }
      else { u = q.x; w = n.y > 0 ? -q.z : q.z; }
      UV[2 * (i + k)] = u; UV[2 * (i + k) + 1] = w;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(UV, 2));
  geo.computeBoundingSphere();
  return { geo, ordem };
}

function criarMalha(dados, mats, opcoes) {
  const { geo, ordem } = montar(dados, opcoes);
  const material = ordem.map((k) => (k === "metal" ? mats.metal : mats.parte(k)));
  const malha = new THREE.Mesh(geo, material);
  malha.castShadow = malha.receiveShadow = true;
  // partes clicáveis por grupo; o metal das hastes não é selecionável
  malha.userData.partes = ordem.map((k) => (k === "metal" ? null : k));
  malha.userData.fixos = Object.fromEntries(ordem.map((k, i) => [i, k === "metal" ? mats.metal : null]).filter(([, m]) => m));
  if (dados.ao) for (const k of ordem) if (k !== "metal") { const m = mats.parte(k); m.aoMap = dados.ao; m.aoMapIntensity = 1; }
  const raiz = new THREE.Group();
  raiz.add(malha);
  return { raiz };
}

// Faixas e costuras decorativas do miolo: viram parte do miolo (lisas, com "=").
const ehDecoracao = (p, naBorda = false) => p.faixa || (p.n <= 40 && !naBorda);

// Haste do apoio de cabeça: peça fina na faixa entre o encosto e o apoio
const ehHaste = (p, yIni, yFim) => p.larg < 5 && p.min[1] >= yIni - 1 && p.max[1] <= yFim + 1;

// ---------- Banco dianteiro (o da direita do conjunto; o outro é idêntico) ----------
export function bancoDianteiroGLB(dados, mats, div = {}) {
  const X0 = 32.8; // centro do banco no arquivo
  const ehAssento = (p) => p.min[2] > -27 && p.max[1] < 62 && p.max[2] > -10;
  const tocaBorda = (p) => p.min[0] < 10 || p.max[0] > 55.5;
  // Frente do assento: painel entre a costura da borda da frente (y 58,45) e as costuras dos cantos
  // (x 14,9 e 50,8), medidas no arquivo. A almofada é cortada nessas linhas para a divisão seguir a costura.
  const FRENTE = { ...DIVISOES_PADRAO.dianteiro, ...div };
  const ehAlmofada = (p) => ehAssento(p) && p.n > 2000;
  // borda interna do vivo das laterais do encosto (|x| no arquivo, a partir do centro do banco)
  const VIVO = 13.4;
  const ehMioloEncosto = (p) => !ehAssento(p) && !tocaBorda(p) && p.max[1] < 90 && p.larg > 3;
  return criarMalha(dados, mats, {
    deslocar: [-X0, -CHAO, 0],
    cortes: [
      { peca: ehMioloEncosto, eixo: 0, valor: X0 - VIVO },
      { peca: ehMioloEncosto, eixo: 0, valor: X0 + VIVO },
      { peca: ehAlmofada, eixo: 0, valor: FRENTE.esq },
      { peca: ehAlmofada, eixo: 0, valor: FRENTE.dir },
      { peca: ehAlmofada, eixo: 1, valor: FRENTE.topo },
    ],
    filtroPeca: (p) => p.cx > 0 && p.max[2] > -48,
    classificar: (info) => {
      const { p, c } = info;
      // fileiras de tirinhas finas sobre o miolo (costuras decorativas): passavam da costura e
      // apareciam como risquinhos e fendas escuras
      if (p.n <= 12 && !ehAssento(p)) return null;
      // vivo (cordão) que contorna o miolo do encosto: fica com as laterais, como a costura
      if (!ehAssento(p) && p.larg < 3 && p.max[1] - p.min[1] > 30 && Math.abs(Math.abs(p.cx - X0) - 13.4) < 1.5) return "encosto_laterais";
      const parte = classificarDianteiro(info);
      // a aba do miolo que passa por baixo do vivo não pode aparecer do lado de fora da costura
      if (parte?.startsWith("encosto_centro") && Math.abs(c.x - X0) > VIVO && c.y < 76) return "encosto_laterais";
      return parte;
    },
  });
  function classificarDianteiro({ p, n, c, azul }) {
    {
      if (p.min[1] >= 105.5 && p.n > 100) return "encosto_cabeca";
      if (ehHaste(p, 103, 107)) return "metal"; // guias das hastes no topo do encosto
      if (ehDecoracao(p, tocaBorda(p))) {
        if (ehAssento(p)) return "assento_centro=";
        // costuras acima do miolo ficam com as abas
        return Math.abs(c.x - X0) < 14 && c.y < 96 ? "encosto_centro=" : "encosto_laterais";
      }
      if (ehAssento(p)) {
        // faixa atrás do miolo (entre o miolo e o encosto): mesma parte do miolo
        if (p.max[1] < 53) return !tocaBorda(p) && p.larg > 25 ? "assento_centro" : "assento_laterais";
        if (!tocaBorda(p)) return "assento_centro=";
        const naFrente = c.z > 5 && c.y < FRENTE.topo && c.x > FRENTE.esq && c.x < FRENTE.dir && (n.z > 0.15 || n.y < -0.3);
        return naFrente ? "assento_frente" : "assento_laterais";
      }
      if (n.z < -0.45) return "encosto_laterais"; // traseira do encosto: mesma parte das laterais
      if (tocaBorda(p) || p.min[1] >= 95) return "encosto_laterais"; // tiras no topo da aba, acima do miolo
      return "encosto_centro=";
    }
  }
}

// ---------- Banco traseiro (inteiriço, 3 lugares) ----------
export function bancoTraseiroGLB(dados, mats, div = {}) {
  const Z0 = -86; // traz o banco para perto da origem
  const ehAssento = (p) => p.max[1] < 62 && p.max[2] > -97;
  // a casca grande das abas; o lugar do meio (peça estreita no centro) conta como miolo
  const ehCasca = (p) => p.n >= 1000 && !(Math.abs(p.cx) < 5 && p.larg < 40);
  // Frente do assento: abaixo da costura da borda (y 55,15) e entre as costuras dos cantos (x ±47,6)
  const FRENTE = { ...DIVISOES_PADRAO.traseiro, ...div };
  const ehAlmofada = (p) => ehAssento(p) && p.n >= 1000;
  return criarMalha(dados, mats, {
    deslocar: [0, -CHAO, -Z0],
    cortes: [
      { peca: ehAlmofada, eixo: 0, valor: -FRENTE.lado },
      { peca: ehAlmofada, eixo: 0, valor: FRENTE.lado },
      { peca: ehAlmofada, eixo: 1, valor: FRENTE.topo },
    ],
    filtroPeca: (p) => p.max[2] <= -48,
    classificar: ({ p, n, c, azul }) => {
      // fileiras de tirinhas finas sobre o tecido (relevo "espinha de peixe" das costuras): ficam de fora
      if (p.n <= 12) return null;
      if (p.min[1] >= 94 && p.max[1] > 108) return "encosto_cabeca";
      if (p.larg < 5 && p.min[1] > 88 && p.max[1] < 108) return "metal";
      if (ehDecoracao(p)) return ehAssento(p) ? "assento_centro=" : "encosto_centro=";
      if (ehAssento(p)) {
        if (ehAlmofada(p) && c.z > -62 && c.y < FRENTE.topo && Math.abs(c.x) < FRENTE.lado && (n.z > 0.15 || n.y < -0.3)) return "assento_frente";
        return ehCasca(p) ? "assento_laterais" : p.n < 1000 ? "assento_centro=" : "assento_centro";
      }
      if (n.z < -0.45) return "encosto_laterais"; // traseira do encosto: mesma parte das laterais
      return ehCasca(p) ? "encosto_laterais" : p.n < 1000 ? "encosto_centro=" : "encosto_centro";
    },
  });
}
