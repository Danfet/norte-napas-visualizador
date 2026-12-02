// Modelos 3D genéricos de bancos automotivos, gerados por código (unidade: centímetro).
// Estrutura inspirada em banco de carro de passeio: encosto envolvente com abas laterais, miolo em três
// painéis, vivo no contorno, apoio de cabeça com vivo, assento com miolo vincado e base plástica com comandos.
//
// Peças estofadas são "esculpidas": uma caixa arredondada muito subdividida recebe um campo de relevo na
// face de uso. Cada triângulo é classificado numa zona (miolo, abas, costas...) e vira um grupo de material.
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const suave = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const sulco = (dist, larg) => Math.exp(-((dist / larg) ** 2));

// ---------- Escultura ----------
// opts: w,h,d,r, seg:[sx,sy,sz], desloc(u,t) -> cm na face +z, largura(t) -> fator em x,
//       classificar({u,t,zf,yf}) -> índice da zona
function esculpir(opts) {
  const { w, h, d } = opts;
  const r = Math.min(opts.r, w / 2 * 0.95, h / 2 * 0.95, d / 2 * 0.95);
  const hw = w / 2, hh = h / 2, hd = d / 2, ix = hw - r, iy = hh - r, iz = hd - r;
  const desloc = opts.desloc || (() => 0), largura = opts.largura || (() => 1);

  function transformar(x, y, z) {
    const cx = clamp(x, -ix, ix), cy = clamp(y, -iy, iy), cz = clamp(z, -iz, iz);
    let nx = x - cx, ny = y - cy, nz = z - cz;
    const len = Math.hypot(nx, ny, nz);
    const p = new THREE.Vector3(x, y, z);
    if (len > 1e-6) p.set(cx + (nx / len) * r, cy + (ny / len) * r, cz + (nz / len) * r);
    const u = x / hw, t = (y + hh) / h;
    const wf = clamp((p.z - iz) / r, 0, 1);
    p.z += desloc(u, t) * wf;
    p.x *= largura(t);
    return { p, u, t, zf: z / hd, yf: y / hh };
  }

  const [sx, sy, sz] = opts.seg || [60, 70, 12];
  let g = new THREE.BoxGeometry(w, h, d, sx, sy, sz);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const pos = g.attributes.position, zona = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const o = transformar(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXYZ(i, o.p.x, o.p.y, o.p.z);
    zona[i] = opts.classificar ? opts.classificar(o) : 0;
  }
  g.setAttribute("zona", new THREE.BufferAttribute(zona, 1));
  g = mergeVertices(g, 1e-3);
  g.computeVertexNormals();
  g = projetarUV(g.toNonIndexed());
  g = agruparZonas(g);
  // ponto sobre a face de uso (para passar vivos)
  const pele = (u, t, folga = 0.45) => { const o = transformar(u * hw, t * h - hh, hd); o.p.z += folga; return o.p; };
  const flat = { u: ix / hw, tBase: r / h, tTopo: 1 - r / h };
  return { geo: g, pele, flat };
}

// Reordena os triângulos por zona e cria um grupo de material por zona
function agruparZonas(g) {
  const z = g.attributes.zona, n = z.count / 3;
  const porZona = new Map();
  for (let i = 0; i < n; i++) {
    const a = z.getX(i * 3), b = z.getX(i * 3 + 1), c = z.getX(i * 3 + 2);
    const k = a === b || a === c ? a : b === c ? b : a;
    if (!porZona.has(k)) porZona.set(k, []);
    porZona.get(k).push(i);
  }
  const out = new THREE.BufferGeometry();
  const zonas = [...porZona.keys()].sort((a, b) => a - b);
  for (const nome of ["position", "normal", "uv"]) {
    const src = g.attributes[nome], it = src.itemSize, dst = new Float32Array(src.count * it);
    let o = 0;
    for (const k of zonas) for (const tri of porZona.get(k)) {
      dst.set(src.array.subarray(tri * 3 * it, tri * 3 * it + 3 * it), o);
      o += 3 * it;
    }
    out.setAttribute(nome, new THREE.BufferAttribute(dst, it));
  }
  let ini = 0;
  for (const k of zonas) { const qt = porZona.get(k).length * 3; out.addGroup(ini, qt, k); ini += qt; }
  return out;
}

// UV em centímetros por projeção na direção dominante de cada triângulo (material na escala real)
function projetarUV(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const q = k === 0 ? a : k === 1 ? b : c;
      let u, w;
      if (az >= ax && az >= ay) { u = n.z > 0 ? q.x : -q.x; w = q.y; }
      else if (ax >= ay) { u = n.x > 0 ? -q.z : q.z; w = q.y; }
      else { u = q.x; w = n.y > 0 ? -q.z : q.z; }
      uv[(i + k) * 2] = u; uv[(i + k) * 2 + 1] = w;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

// Arredonda os cantos superiores (vista de frente) encolhendo a largura perto do topo
function cantoTopo(t, raioCm, hCm, hwCm) {
  const t0 = 1 - raioCm / hCm;
  if (t <= t0) return 1;
  const q = (t - t0) / (1 - t0);
  return 1 - (raioCm / hwCm) * (1 - Math.sqrt(Math.max(0, 1 - q * q)));
}

// ---------- Relevo dos painéis ----------
// insertos: centros (em u, de -1 a 1) dos miolos; meia: meia-largura de cada miolo (em u)
// abaExt(t): altura das abas externas; abaDiv: altura das divisões entre miolos (banco traseiro)
function relevoEstofado({ insertos, meia, abaExt, abaDiv = null, topo = 2, costuras = [], bojo = 1.2, extra }) {
  const bordaMiolos = Math.max(...insertos.map((c) => Math.abs(c))) + meia;
  return (u, t) => {
    let dist = Infinity;
    for (const c of insertos) dist = Math.min(dist, Math.abs(u - c));
    const dentro = dist < meia && t < topo;
    const aba = suave(meia - 0.02, meia + 0.14, dist);
    const Bt = abaExt(t);
    const ext = suave(bordaMiolos - 0.01, bordaMiolos + 0.06, Math.abs(u));
    const B = abaDiv == null ? Bt : abaDiv + (Bt - abaDiv) * ext;
    const faixaTopo = topo < 1 ? suave(topo - 0.02, topo + 0.05, t) : 0;
    let z = Math.max(aba * B, faixaTopo * Bt * 0.55);
    if (dentro) {
      z += bojo * (1 - (dist / meia) ** 2) * (1 - faixaTopo);
      for (const s of costuras) z -= 0.9 * sulco(t - s, 0.011);
    }
    if (t < topo + 0.02) z -= 1.1 * sulco(dist - meia, 0.02);
    if (topo < 1 && dist < meia) z -= 1.0 * sulco(t - topo, 0.012);
    if (extra) z += extra(u, t, dentro);
    return z;
  };
}

// ---------- Peças ----------
function malha(geo, parte, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  if (Array.isArray(parte)) m.userData.partes = parte;
  else if (parte) m.userData.parte = parte;
  return m;
}

function colocar(obj, pai, pos = [0, 0, 0], rot = [0, 0, 0], ordem = "ZYX") {
  obj.position.set(...pos);
  obj.rotation.set(rot[0], rot[1], rot[2], ordem);
  pai.add(obj);
  return obj;
}

function cordao(pontos, fechado, mats, raio = 0.55) {
  const curva = new THREE.CatmullRomCurve3(pontos, fechado, "centripetal");
  const g = new THREE.TubeGeometry(curva, Math.max(64, pontos.length * 4), raio, 8, fechado);
  const uv = g.attributes.uv, comp = curva.getLength();
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * comp, uv.getY(i) * raio * 6);
  return malha(g, "detalhes", mats.parte("detalhes"));
}

// Vivo em "U invertido": sobe por um lado, contorna o topo e desce pelo outro
function vivoContorno(esc, mats, { tIni, tFim, u0, fechado = false, n = 40 }) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(esc.pele(-u0, tIni + (tFim - tIni) * (i / n)));
  for (let i = 1; i < n; i++) pts.push(esc.pele(-u0 + 2 * u0 * (i / n), tFim));
  for (let i = 0; i <= n; i++) pts.push(esc.pele(u0, tFim - (tFim - tIni) * (i / n)));
  if (fechado) for (let i = 1; i < n; i++) pts.push(esc.pele(u0 - 2 * u0 * (i / n), tIni));
  return cordao(pts, fechado, mats);
}

function malhaZonas(esc, ids, mats) {
  return malha(esc.geo, ids, ids.map((id) => mats.parte(id)));
}

// Encosto: zonas 0 miolo, 1 abas, 2 costas
function encosto(mats, { w, h, d, insertos, meia, abaExt, abaDiv, costuras, raioTopo, bojoLateral = 0.07 }) {
  const topo = 0.9;
  const esc = esculpir({
    w, h, d, r: 5, seg: [Math.round(w * 1.25), Math.round(h * 1.25), 12],
    desloc: relevoEstofado({ insertos, meia, abaExt, abaDiv, topo, costuras, bojo: 1.3 }),
    // contorno: mais estreito junto ao assento, mais largo na altura das costelas, ombros arredondados
    largura: (t) => (1 - bojoLateral + bojoLateral * Math.sin(Math.PI * t * 0.75)) * cantoTopo(t, raioTopo, h, w / 2),
    classificar: ({ u, t, zf }) => {
      if (zf < -0.6) return 2;
      const dist = Math.min(...insertos.map((c) => Math.abs(u - c)));
      return zf > 0.2 && dist < meia && t < topo ? 0 : 1;
    },
  });
  const g = new THREE.Group();
  g.add(malhaZonas(esc, ["encosto_centro", "encosto_laterais", "costas"], mats));
  g.add(vivoContorno(esc, mats, { tIni: 0.03, tFim: esc.flat.tTopo - 0.02, u0: esc.flat.u - 0.02 }));
  return g;
}

// Assento (deitado depois): t=0 frente, t=1 fundo; zonas 0 miolo, 1 abas/laterais, 2 frente
function assento(mats, { w, h, d, insertos, meia, abaExt, abaDiv }) {
  const esc = esculpir({
    w, h, d, r: 5, seg: [Math.round(w * 1.25), Math.round(h * 1.25), 12],
    desloc: relevoEstofado({
      insertos, meia, abaExt, abaDiv, costuras: [0.5], bojo: 1.0,
      extra: (u, t) => 1.4 * (1 - t) ** 2 - 1.0 * suave(0.55, 1, t),
    }),
    largura: (t) => 1 - 0.03 * t,
    classificar: ({ u, t, zf, yf }) => {
      const dist = Math.min(...insertos.map((c) => Math.abs(u - c)));
      if (yf < -0.8 && zf > -0.55 && dist < meia) return 2;
      return zf > 0.2 && dist < meia ? 0 : 1;
    },
  });
  const g = new THREE.Group();
  g.add(malhaZonas(esc, ["assento_centro", "assento_laterais", "assento_frente"], mats));
  // vivo em U: lateral esquerda, frente, lateral direita
  const u0 = esc.flat.u - 0.01, tF = esc.flat.tBase + 0.01, n = 40, pts = [];
  for (let i = 0; i <= n; i++) pts.push(esc.pele(-u0, 0.96 - (0.96 - tF) * (i / n)));
  for (let i = 1; i < n; i++) pts.push(esc.pele(-u0 + 2 * u0 * (i / n), tF));
  for (let i = 0; i <= n; i++) pts.push(esc.pele(u0, tF + (0.96 - tF) * (i / n)));
  g.add(cordao(pts, false, mats));
  return g;
}

function apoioCabeca(pai, mats, x, y, z, w = 28, h = 21) {
  const esc = esculpir({
    w, h, d: 10, r: 4.2, seg: [44, 34, 10],
    desloc: (u, t) => 1.6 * (1 - u * u) * (1 - (2 * t - 1) ** 2),
    largura: (t) => (0.88 + 0.12 * t) * cantoTopo(t, 7, h, w / 2) * (t < 0.3 ? 1 - 0.12 * ((0.3 - t) / 0.3) ** 2 : 1),
  });
  const g = colocar(new THREE.Group(), pai, [x, y, z], [-4 * DEG, 0, 0]);
  g.add(malha(esc.geo, "encosto_cabeca", mats.parte("encosto_cabeca")));
  g.add(vivoContorno(esc, mats, { tIni: esc.flat.tBase + 0.02, tFim: esc.flat.tTopo - 0.02, u0: esc.flat.u - 0.03, fechado: true, n: 24 }));
  for (const dx of [-0.27 * w, 0.27 * w]) {
    const haste = malha(new THREE.CylinderGeometry(0.65, 0.65, 9, 16), null, mats.metal);
    colocar(haste, g, [dx * 0.95, -h / 2 - 3, -1]);
  }
  return g;
}

function bloco(mats, mat, dims, pai, pos, rot) {
  const esc = esculpir({ ...dims, seg: dims.seg || [16, 12, 16] });
  const m = malha(esc.geo, null, mat);
  return colocar(m, pai, pos, rot);
}

// ---------- Banco dianteiro (motorista = passageiro) ----------
export function bancoDianteiro(mats) {
  const raiz = new THREE.Group();
  const P = mats.plastico, P2 = mats.plasticoFosco;

  // base plástica (carenagem), saia inferior e frente
  bloco(mats, P, { w: 52, h: 13, d: 52, r: 4 }, raiz, [0, 15.5, 0]);
  bloco(mats, P2, { w: 46, h: 9, d: 46, r: 3 }, raiz, [0, 4.5, -1]);
  bloco(mats, P2, { w: 30, h: 4, d: 6, r: 1.8 }, raiz, [0, 14, 24.5]); // recorte frontal
  // painel de comandos na lateral direita (+x)
  bloco(mats, P2, { w: 1.2, h: 6, d: 14, r: 0.6 }, raiz, [26.3, 15, 6]);
  for (const [z, raioB] of [[2, 1.6], [9, 1.3]]) {
    const b = malha(new THREE.CylinderGeometry(raioB, raioB, 1.2, 24), null, mats.metal);
    colocar(b, raiz, [26.9, 15, z], [0, 0, 90 * DEG]);
  }
  // cobertura da articulação do encosto e alavanca
  for (const s of [-1, 1]) bloco(mats, P, { w: 4, h: 15, d: 13, r: 2 }, raiz, [s * 26.5, 27, -20]);
  bloco(mats, P, { w: 2.5, h: 16, d: 3.5, r: 1.2 }, raiz, [29.5, 32, -13], [12 * DEG, 0, 0]);
  // fivela do cinto (lado interno, -x)
  bloco(mats, P, { w: 3, h: 9, d: 2.5, r: 1 }, raiz, [-27.5, 34, -14], [-20 * DEG, 0, 0]);
  bloco(mats, mats.vermelho, { w: 2.6, h: 1.6, d: 2.2, r: 0.6 }, raiz, [-27.5, 38.5, -15.6], [-20 * DEG, 0, 0]);

  // assento (deitado: face de uso para cima, local +y vira o fundo)
  const ass = assento(mats, { w: 54, h: 52, d: 13, insertos: [0], meia: 0.54, abaExt: (t) => 3.2 + 2.8 * t });
  colocar(ass, raiz, [0, 28, 1], [-90 * DEG, 0, 0]);

  // encosto inclinado ~14°
  const enc = colocar(new THREE.Group(), raiz, [0, 30, -21], [-14 * DEG, 0, 0]);
  const e = encosto(mats, {
    w: 54, h: 66, d: 12, insertos: [0], meia: 0.5, raioTopo: 13,
    abaExt: (t) => 3.2 + 3.0 * Math.sin(Math.PI * Math.min(1, t * 1.05)), costuras: [0.5, 0.72],
  });
  colocar(e, enc, [0, 31, 0]);
  apoioCabeca(enc, mats, 0, 80, -0.5, 31, 23);

  return { raiz };
}

// ---------- Banco traseiro (três lugares) ----------
export function bancoTraseiro(mats) {
  const raiz = new THREE.Group();
  const LUG = [-0.62, 0, 0.62];

  bloco(mats, mats.plasticoFosco, { w: 140, h: 21, d: 46, r: 3 }, raiz, [0, 10.5, -1]);
  for (const s of [-1, 1]) bloco(mats, mats.plasticoFosco, { w: 4, h: 14, d: 12, r: 2 }, raiz, [s * 74, 27, -20]);
  // fivelas entre os lugares
  for (const x of [-22, 22]) {
    bloco(mats, mats.plastico, { w: 3, h: 7, d: 2.5, r: 1 }, raiz, [x, 31, -18], [-25 * DEG, 0, 0]);
    bloco(mats, mats.vermelho, { w: 2.6, h: 1.5, d: 2.2, r: 0.6 }, raiz, [x, 34.5, -19.6], [-25 * DEG, 0, 0]);
  }

  const ass = assento(mats, { w: 146, h: 50, d: 12, insertos: LUG, meia: 0.24, abaExt: (t) => 2 + 1.6 * t, abaDiv: 1.2 });
  colocar(ass, raiz, [0, 26, 1], [-90 * DEG, 0, 0]);

  const enc = colocar(new THREE.Group(), raiz, [0, 28, -21], [-22 * DEG, 0, 0]);
  const e = encosto(mats, {
    w: 146, h: 60, d: 11, insertos: LUG, meia: 0.24, raioTopo: 12, bojoLateral: 0.02,
    abaExt: (t) => 2.6 + 1.6 * Math.sin(Math.PI * Math.min(1, t * 1.05)), abaDiv: 1.0, costuras: [0.5, 0.72],
  });
  colocar(e, enc, [0, 28, 0]);
  LUG.forEach((u, i) => apoioCabeca(enc, mats, u * 73, 69, -0.5, i === 1 ? 24 : 27, i === 1 ? 16 : 19));

  return { raiz };
}
