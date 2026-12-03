// Outros bancos importados (GLB do Sketchfab, licença CC BY 4.0: o crédito aparece no rodapé do site).
// Cada arquivo traz os painéis do estofamento separados pelas costuras: no Fiat 500 cada painel é uma malha
// própria; no Recaro tudo vem numa malha só, mas cada painel costurado é uma ilha de UV separada.
// Aqui cada triângulo vira uma parte do banco (ou fica com o material original: plástico, metal, linhas).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const CREDITOS_EXTRAS = [
  { titulo: "Recaro Speed Seat", autor: "Sukimoto", url: "https://sketchfab.com/3d-models/recaro-speed-seat-aee04f6cc4304e689559e121f87b24f6" },
  { titulo: "Car Seat - Fiat Abarth 500", autor: "Vladi", url: "https://sketchfab.com/3d-models/car-seat-fiat-abarth-500-687bc2a64dd74626885b83f04b547b69" },
];

export async function carregarExtra(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const malhas = [];
  gltf.scene.traverse((o) => { if (o.isMesh) malhas.push(o); });
  return { malhas };
}

// ilha de UV de cada triângulo (vértices com o mesmo UV contam como ligados)
function ilhasUV(g, idx, nTri) {
  const uv = g.attributes.uv;
  const chave = new Map(), id = new Int32Array(uv.count);
  for (let v = 0; v < uv.count; v++) {
    const k = `${uv.getX(v).toFixed(5)},${uv.getY(v).toFixed(5)}`;
    if (!chave.has(k)) chave.set(k, chave.size);
    id[v] = chave.get(k);
  }
  const pai = Int32Array.from({ length: chave.size }, (_, i) => i);
  const raiz = (x) => { while (pai[x] !== x) x = pai[x] = pai[pai[x]]; return x; };
  for (let t = 0; t < nTri; t++) {
    const a = raiz(id[idx[3 * t]]);
    pai[raiz(id[idx[3 * t + 1]])] = a;
    pai[raiz(id[idx[3 * t + 2]])] = a;
  }
  const num = new Map(), ilha = new Int32Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const r = raiz(id[idx[3 * t]]);
    if (!num.has(r)) num.set(r, num.size);
    ilha[t] = num.get(r);
  }
  return { ilha, total: num.size };
}

// Monta o banco: def = { escala, classificar(info) -> id da parte | "fixo" | null (some) , ilhas, info(malha) }
// info: { nome (da malha), mat (nome do material), c (centro do triângulo, coordenadas do arquivo), ilha: { n, min, max, c } }
function montarExtra(dados, mats, def) {
  const v = new THREE.Vector3(), nv = new THREE.Vector3(), mN = new THREE.Matrix3();
  const porParte = new Map(); // parte -> { P, N, UV1 }
  const fixos = [];           // { P, N, UV, mat }
  const caixa = new THREE.Box3();
  let ao = null;

  for (const malha of dados.malhas) {
    const g = malha.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const idx = g.index ? g.index.array : Uint32Array.from({ length: pos.count }, (_, i) => i);
    const nTri = idx.length / 3;
    const M = malha.matrixWorld;
    mN.getNormalMatrix(M);
    const W = new Float32Array(pos.count * 3), WN = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(M).toArray(W, 3 * i);
      if (nor) nv.fromBufferAttribute(nor, i).applyMatrix3(mN).normalize().toArray(WN, 3 * i);
    }
    // estatística de cada ilha de UV (posição e tamanho do painel)
    let ilhas = null;
    if (def.ilhas && uv) {
      const { ilha, total } = ilhasUV(g, idx, nTri);
      const st = Array.from({ length: total }, () => ({ n: 0, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], c: [0, 0, 0] }));
      for (let t = 0; t < nTri; t++) {
        const s = st[ilha[t]];
        s.n++;
        for (let q = 0; q < 3; q++) for (let a = 0; a < 3; a++) {
          const x = W[3 * idx[3 * t + q] + a];
          if (x < s.min[a]) s.min[a] = x;
          if (x > s.max[a]) s.max[a] = x;
          s.c[a] += x / 3;
        }
      }
      for (const s of st) s.c = s.c.map((x) => x / s.n);
      ilhas = { ilha, st };
    }
    const matNome = malha.material?.name || "";
    const fixo = { P: [], N: [], UV: [], mat: malha.material };
    for (let t = 0; t < nTri; t++) {
      const a = idx[3 * t], b = idx[3 * t + 1], c = idx[3 * t + 2];
      const centro = [0, 1, 2].map((k) => (W[3 * a + k] + W[3 * b + k] + W[3 * c + k]) / 3);
      const parte = def.classificar({ nome: malha.name, mat: matNome, c: centro, ilha: ilhas ? ilhas.st[ilhas.ilha[t]] : null });
      if (!parte) continue;
      let alvo;
      if (parte === "fixo") alvo = fixo;
      else {
        if (!porParte.has(parte)) porParte.set(parte, { P: [], N: [], UV1: [] });
        alvo = porParte.get(parte);
        if (!ao && malha.material?.aoMap) ao = malha.material.aoMap;
      }
      for (const i of [a, b, c]) {
        alvo.P.push(W[3 * i], W[3 * i + 1], W[3 * i + 2]);
        alvo.N.push(WN[3 * i], WN[3 * i + 1], WN[3 * i + 2]);
        const uu = uv ? uv.getX(i) : 0, ww = uv ? uv.getY(i) : 0;
        (alvo.UV1 || alvo.UV).push(uu, ww);
        caixa.expandByPoint(v.set(W[3 * i], W[3 * i + 1], W[3 * i + 2]));
      }
    }
    if (fixo.P.length) fixos.push(fixo);
  }

  // escala para centímetros, centro em x e z, chão em y = 0
  const s = def.escala;
  const desl = [-(caixa.min.x + caixa.max.x) / 2, -caixa.min.y, -(caixa.min.z + caixa.max.z) / 2];
  const ajustar = (P) => { for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) P[i + k] = (P[i + k] + desl[k]) * s; return P; };

  const raiz = new THREE.Group();
  // estofamento: uma malha, um grupo por parte, UV em centímetros (projeção na direção dominante da face)
  const ordem = [...porParte.keys()];
  const P = [], N = [], UV1 = [];
  const geo = new THREE.BufferGeometry();
  for (const [gi, k] of ordem.entries()) {
    const d = porParte.get(k), ini = P.length / 3;
    P.push(...ajustar(d.P)); N.push(...d.N); UV1.push(...d.UV1);
    geo.addGroup(ini, P.length / 3 - ini, gi);
  }
  const PA = new Float32Array(P), UV = new Float32Array((PA.length / 3) * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < PA.length / 3; i += 3) {
    a.fromArray(PA, 3 * i); b.fromArray(PA, 3 * i + 3); c.fromArray(PA, 3 * i + 6);
    n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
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
  geo.setAttribute("position", new THREE.BufferAttribute(PA, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(N), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(UV, 2));
  geo.setAttribute("uv1", new THREE.BufferAttribute(new Float32Array(UV1), 2));
  geo.computeBoundingSphere();
  const estofado = new THREE.Mesh(geo, ordem.map((k) => mats.parte(k)));
  estofado.castShadow = estofado.receiveShadow = true;
  estofado.userData.partes = ordem;
  estofado.userData.fixos = {};
  // sombra original das costuras e dobras (oclusão ambiente do arquivo), no segundo canal de UV
  if (ao) {
    const mapa = ao.clone();
    mapa.channel = 1;
    for (const k of ordem) { const m = mats.parte(k); m.aoMap = mapa; m.aoMapIntensity = 1; }
  }
  raiz.add(estofado);

  // peças com o material original (plástico, metal, linhas das costuras)
  for (const f of fixos) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(ajustar(new Float32Array(f.P)), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(f.N), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(f.UV), 2));
    const m = new THREE.Mesh(g, f.mat);
    m.castShadow = m.receiveShadow = true;
    raiz.add(m);
  }
  return { raiz };
}

// ---------- Recaro Speed ----------
// Malha única (unidade do arquivo ≈ 34 cm). Os painéis são as ilhas de UV:
// miolo do encosto (1 ilha), abas do encosto (1 por lado), topo com a passagem do cinto, casca traseira,
// assento (tampo inteiro, sem costura separando a frente), abas do assento (tampo da aba + lateral externa).
export function bancoRecaro(dados, mats) {
  return montarExtra(dados, mats, {
    escala: 34,
    ilhas: true,
    classificar: ({ ilha: s }) => {
      const cx = s.c[0], larg = s.max[0] - s.min[0], alt = s.max[1] - s.min[1];
      const fora = Math.min(Math.abs(s.min[0]), Math.abs(s.max[0]));
      if (Math.sign(s.min[0]) === Math.sign(s.max[0]) && fora >= 0.7) return "fixo"; // trilho, alavanca e botões
      if (alt > 2 && larg > 1.4) return "costas";                     // casca traseira inteira
      if (s.min[1] > 0.5) return "encosto_cabeca";                     // forro da passagem do cinto
      if (s.min[1] > 0.15 && larg > 1) return "encosto_cabeca";       // topo (apoio de cabeça integrado)
      if (s.max[1] > -0.7) return Math.abs(cx) < 0.1 ? "encosto_centro" : "encosto_laterais";
      if (Math.abs(cx) < 0.1) return s.max[1] < -1.4 ? "assento_externo" : "assento_centro"; // fundo / tampo
      return fora >= 0.62 ? "assento_externo" : "assento_laterais";
    },
  });
}

// ---------- Fiat 500 Abarth ----------
// Cada painel costurado é uma malha (unidade: cm). Logos e a sombra falsa do arquivo ficam de fora.
const PAINEIS_FIAT = [
  [/^Lether_Y_4_/, "encosto_centro"],
  [/^Lether_Y_1_/, "encosto_laterais"],
  [/^Leather_B_1_/, "encosto_cabeca"],
  [/^Leather_B_2_/, "encosto_externo"],
  [/^Leather_B_4_/, "costas"],
  [/^Leather_Y1_/, "assento_centro"],
  [/^Lether_Y_2_/, "assento_laterais"],
  [/^Leather_B_7_/, "assento_laterais"],
  [/^Leather_B_6_/, "assento_externo"],
  [/^Leather_B_8_/, "assento_externo"],
  [/^polySurface89_/, "detalhes"], // faixas duplas no meio do miolo
];
export function bancoFiat500(dados, mats) {
  return montarExtra(dados, mats, {
    escala: 1,
    classificar: ({ nome }) => {
      if (/Fake_Shadow|Logo|Deacal/.test(nome)) return null;
      for (const [re, parte] of PAINEIS_FIAT) if (re.test(nome)) return parte;
      return "fixo";
    },
  });
}
