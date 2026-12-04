// Visualizador 3D de bancos automotivos
// Tudo o que a loja configura (dados da loja, materiais, partes, divisões do banco, combinação inicial)
// fica num bloco JSON dentro do próprio HTML (<script id="config">). A administração edita esse bloco
// e "Salvar" baixa uma cópia nova do arquivo com as mudanças embutidas.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { bancoDianteiro, bancoTraseiro } from "./modelos.js";
import { carregarConjunto, bancoDianteiroGLB, bancoTraseiroGLB, DIVISOES_PADRAO } from "./modelo-glb.js";
import { carregarExtra, bancoRecaro, bancoFiat500 } from "./modelo-extra.js";

// Modelo importado (GLB). No arquivo único ele vem embutido; se não carregar, usa os modelos gerados por código.
const ARQUIVO_MODELO = window.__GLB || "modelos/car_seat.glb";
let conjuntoGLB = null;
// outros bancos importados: só são baixados quando o cliente escolhe o modelo
const EXTRAS = {
  recaro: { arquivo: window.__GLB_RECARO || "modelos/recaro_speed.glb", montar: bancoRecaro },
  fiat500: { arquivo: window.__GLB_FIAT500 || "modelos/fiat_500.glb", montar: bancoFiat500 },
};
const dadosExtra = {};
const DICA_STATUS = document.getElementById("status")?.textContent || "";

const TIPOS = {
  encosto_cabeca:   { nome: "Apoio de cabeça",      cor: "#e6194b" },
  encosto_centro:   { nome: "Miolo do encosto",     cor: "#3cb44b" },
  encosto_laterais: { nome: "Laterais do encosto",  cor: "#4363d8" },
  assento_centro:   { nome: "Miolo do assento",     cor: "#f58231" },
  assento_laterais: { nome: "Laterais do assento",  cor: "#911eb4" },
  assento_frente:   { nome: "Frente do assento",    cor: "#46c3c8" },
  detalhes:         { nome: "Vivos / costuras",     cor: "#f032e6" },
  costas:           { nome: "Traseira do encosto",  cor: "#9a6324" },
  encosto_externo:  { nome: "Lateral externa do encosto", cor: "#bfef45" },
  assento_externo:  { nome: "Lateral externa do assento", cor: "#808000" },
};
const NOME_MODELO = { dianteiro: "Banco dianteiro", traseiro: "Banco traseiro", recaro: "Recaro Speed", fiat500: "Fiat 500 Abarth" };

// Aparência padrão por categoria de material (cada material pode ter brilho/relevo próprios)
const ACABAMENTO = {
  "Couro":     { brilho: 0.45, relevo: 1.0, veludo: 0 },
  "Perfurado": { brilho: 0.4,  relevo: 1.4, veludo: 0 },
  "Matelassê": { brilho: 0.45, relevo: 1.6, veludo: 0 },
  "Suede":     { brilho: 0.05, relevo: 0.6, veludo: 0.35 },
  "Tecido":    { brilho: 0.08, relevo: 1.2, veludo: 0.2 },
  "Courvin":   { brilho: 0.6,  relevo: 1.2, veludo: 0 },
};
const acabamento = (t) => {
  const base = ACABAMENTO[t?.categoria] || { brilho: 0.3, relevo: 1, veludo: 0 };
  return { brilho: t?.brilho ?? base.brilho, relevo: t?.relevo ?? base.relevo, veludo: base.veludo };
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const status = (msg, erro = false) => { $("status").textContent = msg; $("status").classList.toggle("erro", erro); };

// ---------- Configuração da loja ----------
const LOJA_PADRAO = {
  nome: "Norte Napas",
  subtitulo: "Visualizador de bancos: escolha os materiais e veja em 3D",
  cor: "#eead1b",
  logo: "marca/logo.png", // no arquivo único vem embutido na configuração
  whatsapp: "5563981057845",
  rodape: "",
  permitirFoto: true,
};
const INICIAL = { encosto_centro: "tecido-cinza-claro", assento_centro: "tecido-cinza-claro", assento_frente: "tecido-cinza-claro", detalhes: "couro-branco" };

let CFG = null;          // configuração em edição
let EMBUTIDO = false;    // true no arquivo único (dá para salvar uma cópia)
let PASTA = false;       // true no site do GitHub: materiais vêm da pasta materiais/ (materiais.json gerado)
const CAMPOS_AJUSTE = ["codigo", "largura_cm", "espelhar", "brilho", "relevo"];
// Administração do site publicado: só abre com a chave privada da loja no endereço (?admin=CHAVE).
// Aqui fica só a "impressão digital" (SHA-256) da chave; a chave em si não está no código.
const HASH_CHAVE_ADMIN = "a1784ad9a5c4c850636ed7fa61ca7d7889ba7610e6a4fddd7f2d6c9a9cd10196";
async function chaveAdminConfere(chave) {
  if (!chave || !crypto?.subtle) return false;
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chave.trim()));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("") === HASH_CHAVE_ADMIN;
}
let alterado = false;    // há mudanças da administração ainda não salvas

// ---------- GitHub (site publicado) ----------
// O dono conecta o site ao repositório com um token do GitHub (só dele, só para este repositório).
// O token fica guardado apenas no navegador do aparelho dele; sem token ninguém consegue gravar nada.
const API_GITHUB = window.__API_GITHUB || "https://api.github.com";
const REPO = location.hostname.endsWith(".github.io")
  ? `${location.hostname.split(".")[0]}/${location.pathname.split("/").filter(Boolean)[0]}`
  : "Danfet/norte-napas-visualizador";
const CHAVE_TOKEN = "norte-napas-token-github";
const gh = { token: null, login: null };
try { gh.token = localStorage.getItem(CHAVE_TOKEN); } catch {}

async function apiGitHub(metodo, caminho, corpo, token = gh.token) {
  const r = await fetch(`${API_GITHUB}${caminho}`, {
    method: metodo,
    cache: "no-store",
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 404 && metodo === "GET") return null;
  const dados = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) {
    const e = new Error(dados?.message || `GitHub respondeu ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return dados;
}
const caminhoApi = (arquivo) => `/repos/${REPO}/contents/${arquivo.split("/").map(encodeURIComponent).join("/")}`;
const paraBase64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const deBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

async function conectarGitHub(token) {
  const repo = await apiGitHub("GET", `/repos/${REPO}`, null, token);
  if (!repo) throw new Error("Esse token não tem acesso ao repositório " + REPO + ".");
  if (!repo.permissions?.push) throw new Error("Esse token só pode ler. Crie-o com permissão Contents: Read and write.");
  const eu = await apiGitHub("GET", "/user", null, token).catch(() => null);
  gh.token = token; gh.login = eu?.login || REPO.split("/")[0];
  try { localStorage.setItem(CHAVE_TOKEN, token); } catch {}
}
function desconectarGitHub() {
  gh.token = gh.login = null;
  try { localStorage.removeItem(CHAVE_TOKEN); } catch {}
}

// mesmo nome/identificador que ferramentas/montar_site.py gera a partir do nome do arquivo
const limparNome = (s) => String(s || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
const slugMaterial = (s) => s.normalize("NFD").replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "material";
const NOME_PROIBIDO = /[\/\\:*?"<>|]/;

// lê configuracao.json do repositório, aplica a mudança e grava de volta
async function mudarConfiguracaoRemota(mudar, mensagem) {
  const atual = await apiGitHub("GET", caminhoApi("configuracao.json"));
  const conf = atual ? JSON.parse(deBase64(atual.content)) : {};
  mudar(conf);
  await apiGitHub("PUT", caminhoApi("configuracao.json"), {
    message: mensagem,
    content: paraBase64(new TextEncoder().encode(JSON.stringify(conf, null, 2) + "\n")),
    ...(atual ? { sha: atual.sha } : {}),
  });
}

// acompanha o site publicado até a mudança aparecer (o GitHub leva 1–2 min para publicar)
let acompanhamento = 0;
function acompanharPublicacao(pronto, aoTerminar) {
  const meu = ++acompanhamento, inicio = Date.now();
  const tentar = async () => {
    if (meu !== acompanhamento) return;
    const lista = await fetch(`materiais.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (lista && pronto(lista)) return aoTerminar(true);
    if (Date.now() - inicio > 6 * 60e3) return aoTerminar(false);
    setTimeout(tentar, 15e3);
  };
  setTimeout(tentar, 20e3);
}

async function carregarConfig() {
  const el = $("config");
  let c;
  const lista = el ? null : await fetch("materiais.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (el) { EMBUTIDO = true; c = JSON.parse(el.textContent); }
  else if (lista) {
    // site publicado (GitHub): a lista de materiais vem das fotos da pasta materiais/;
    // combinação inicial, partes, divisões e ajustes dos materiais vêm de configuracao.json
    PASTA = true;
    c = await fetch("configuracao.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const ajustes = c.ajustes || {};
    c.materiais = lista.map((t) => ({ largura_cm: 20, espelhar: false, ...t, ...(ajustes[t.id] || {}) }));
    c.admin = await chaveAdminConfere(new URLSearchParams(location.search).get("admin"));
    if (c.admin && gh.token) await conectarGitHub(gh.token).catch((e) => { if (e.status === 401) desconectarGitHub(); else gh.login = REPO.split("/")[0]; });
  } else {
    // versão em pastas (desenvolvimento): lê o catálogo e as fotos da pasta tecidos/
    const tec = await fetch("tecidos/catalogo.json", { cache: "no-cache" }).then((r) => r.json());
    c = { admin: true, materiais: tec.map(({ arquivo, ...t }) => ({ ...t, imagem: "tecidos/" + arquivo })) };
  }
  // identidade da loja é fixa (não editável): só o logo vem embutido no arquivo único
  c.loja = { ...LOJA_PADRAO, logo: c.loja?.logo || LOJA_PADRAO.logo };
  c.materiais ||= [];
  c.partes ||= {};
  c.divisoes ||= {};
  c.padroes ||= {};
  // partes que não existem no banco dianteiro seguem a parte mais parecida dele
  const PARECIDA = { encosto_externo: "encosto_laterais", assento_externo: "assento_laterais", costas: "encosto_laterais" };
  for (const modelo of Object.keys(NOME_MODELO)) {
    if (c.padroes[modelo]) continue;
    // bancos importados sem combinação própria começam com a combinação do banco dianteiro
    const base = EXTRAS[modelo] ? c.padroes.dianteiro : null;
    c.padroes[modelo] = Object.fromEntries(Object.keys(TIPOS).map((id) => {
      const p = base && (base[id] || base[PARECIDA[id]] || base.encosto_laterais);
      return [id, p ? { ...p } : { material: INICIAL[id] || "tecido-grafite" }];
    }));
  }
  return c;
}

function marcarAlterado() { alterado = true; desenharAdminSalvar(); }
window.addEventListener("beforeunload", (e) => { if (alterado && CFG?.admin) { e.preventDefault(); e.returnValue = ""; } });

const estado = {
  modelo: "dianteiro",
  modelos: {},        // dianteiro/traseiro -> { raiz, alvo, raio, partes: { id: config }, ids: Set }
  velhas: {},         // partes guardadas quando o modelo é remontado (mantém a escolha do cliente)
  sel: null,          // id da parte selecionada
  fotos: [],          // fotos de teste ("+ Foto"), não vão para o arquivo salvo
  tecidoSel: null,
  categoria: "Todos",
  areas: false,
};
const listaTecidos = () => [...estado.fotos, ...CFG.materiais];
const acharMaterial = (id) => listaTecidos().find((t) => t.id === id);

// ---------- Partes (nomes, bloqueio, partes que seguem outra) ----------
const nomeParte = (id) => CFG.partes[id]?.nome?.trim() || TIPOS[id]?.nome || id;
const bloqueada = (id) => !!CFG.partes[id]?.bloqueada;
// "junto": a parte usa o mesmo material de outra (ex.: frente do assento igual ao miolo)
const dona = (id) => {
  const j = CFG.partes[id]?.junto;
  return j && j !== id && TIPOS[j] && !CFG.partes[j]?.junto ? j : id;
};

// ---------- Cena ----------
const area = $("area-3d");
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
// celular/tablet: menos pixels e sombra menor (pesa bem menos e quase não muda a imagem)
const LEVE = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency || 8) <= 4;
renderer.setPixelRatio(Math.min(LEVE ? 1.5 : 2, window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
area.appendChild(renderer.domElement);

const cena = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
cena.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const camera = new THREE.PerspectiveCamera(32, 1, 5, 3000);
const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;
controles.minPolarAngle = 0.15;
controles.maxPolarAngle = Math.PI / 2 - 0.02;
controles.autoRotateSpeed = 1.2;

const sol = new THREE.DirectionalLight(0xffffff, 1.6);
sol.position.set(120, 260, 180);
sol.castShadow = true;
sol.shadow.mapSize.setScalar(LEVE ? 1024 : 2048);
Object.assign(sol.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 10, far: 700 });
sol.shadow.bias = -0.0004;
sol.shadow.radius = 4;
cena.add(sol);
cena.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.35));

const chao = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.ShadowMaterial({ opacity: 0.22 }));
chao.rotation.x = -Math.PI / 2;
chao.receiveShadow = true;
cena.add(chao);

function redimensionar() {
  const w = area.clientWidth, h = area.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(redimensionar).observe(area);

// ---------- Materiais compartilhados ----------
const plastico = new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.55 });
const metal = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1, roughness: 0.22 });
const plasticoFosco = new THREE.MeshStandardMaterial({ color: 0x141415, roughness: 0.8 });
const vermelho = new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: 0.4 });
const materiaisArea = Object.fromEntries(Object.entries(TIPOS).map(([id, t]) => [id, new THREE.MeshStandardMaterial({ color: t.cor, roughness: 0.6 })]));

function novaConfig(id) {
  return {
    id,
    material: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(0x404040) }),
    tecido: null, escala: 1, rotacao: 0, relevo: 1, brilho: 0.45,
  };
}

function construir(nome) {
  if (estado.modelos[nome]) return estado.modelos[nome];
  const velhas = estado.velhas[nome] || {};
  delete estado.velhas[nome];
  const partes = {}, ids = new Set();
  const parte = (id) => {
    ids.add(id);
    const k = dona(id);
    return (partes[k] ||= velhas[k] || novaConfig(k)).material;
  };
  const mats = { plastico, plasticoFosco, metal, vermelho, parte };
  const m = EXTRAS[nome] ? EXTRAS[nome].montar(dadosExtra[nome], mats) : conjuntoGLB
    ? (nome === "dianteiro" ? bancoDianteiroGLB : bancoTraseiroGLB)(conjuntoGLB, mats, CFG.divisoes[nome])
    : (nome === "dianteiro" ? bancoDianteiro : bancoTraseiro)(mats);
  m.malhas = [];
  m.raiz.traverse((o) => { if (o.isMesh && (o.userData.parte || o.userData.partes)) m.malhas.push(o); });
  m.partes = partes;
  m.ids = ids;
  const caixa = new THREE.Box3().setFromObject(m.raiz);
  m.alvo = caixa.getCenter(new THREE.Vector3());
  m.raio = caixa.getSize(new THREE.Vector3()).length() / 2;
  m.raiz.visible = false;
  cena.add(m.raiz);
  estado.modelos[nome] = m;
  for (const cfg of Object.values(partes)) if (!cfg.tecido) aplicarPadraoParte(nome, cfg);
  return m;
}

// combinação inicial definida pela loja
function aplicarPadraoParte(nome, cfg) {
  const p = CFG.padroes[nome]?.[cfg.id] || {};
  const t = acharMaterial(p.material) || acharMaterial(INICIAL[cfg.id]) || acharMaterial("tecido-grafite") || CFG.materiais[0];
  cfg.escala = p.escala ?? 1;
  cfg.rotacao = p.rotacao ?? 0;
  if (p.relevo != null) { cfg.relevo = p.relevo; cfg.brilho = p.brilho ?? acabamento(t).brilho; return definirTecido(cfg, t, true); }
  return definirTecido(cfg, t);
}

// monta de novo (depois de mudar divisões ou partes que seguem outra), mantendo os materiais escolhidos
function remontar(nome, redesenharAdmin = true) {
  const m = estado.modelos[nome];
  if (!m) return;
  cena.remove(m.raiz);
  m.raiz.traverse((o) => o.geometry?.dispose());
  delete estado.modelos[nome];
  estado.velhas[nome] = m.partes;
  if (nome === estado.modelo) trocarModelo(nome, true, redesenharAdmin);
}

const modeloAtual = () => estado.modelos[estado.modelo];
const configSel = () => (estado.sel ? modeloAtual()?.partes[estado.sel] : null);

// ---------- Texturas ----------
const carregador = new THREE.TextureLoader();
const maxAniso = renderer.capabilities.getMaxAnisotropy();

async function texturasDe(t) {
  if (t.texturas) return t.texturas;
  t.texturas = (async () => {
    const mapa = await carregador.loadAsync(t.imagem);
    mapa.colorSpace = THREE.SRGBColorSpace;
    return { mapa, normal: mapaNormal(mapa.image) };
  })();
  return t.texturas;
}

// Gera um mapa de relevo (normal map) a partir dos claros/escuros da amostra
function mapaNormal(img) {
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  const w = Math.min(512, W0), h = Math.max(1, Math.round(w * H0 / W0));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const cx = c.getContext("2d", { willReadFrequently: true });
  cx.drawImage(img, 0, 0, w, h);
  const d = cx.getImageData(0, 0, w, h), px = d.data;
  const alt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) alt[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
  // amostra reduzida: o desnível por pixel cresce; compensa em parte para o relevo ficar parecido
  const forca = 2.5 * Math.sqrt(w / Math.min(1024, W0));
  for (let y = 0; y < h; y++) {
    const ya = ((y - 1 + h) % h) * w, yb = y * w, yc = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const xa = (x - 1 + w) % w, xc = (x + 1) % w;
      const dx = (alt[ya + xc] + 2 * alt[yb + xc] + alt[yc + xc]) - (alt[ya + xa] + 2 * alt[yb + xa] + alt[yc + xa]);
      const dy = (alt[yc + xa] + 2 * alt[yc + x] + alt[yc + xc]) - (alt[ya + xa] + 2 * alt[ya + x] + alt[ya + xc]);
      const nx = -dx * forca, ny = dy * forca, l = Math.hypot(nx, ny, 1);
      const o = (yb + x) * 4;
      px[o] = (nx / l * 0.5 + 0.5) * 255; px[o + 1] = (ny / l * 0.5 + 0.5) * 255; px[o + 2] = (1 / l * 0.5 + 0.5) * 255; px[o + 3] = 255;
    }
  }
  cx.putImageData(d, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function copiaTextura(base, cfg, t) {
  const tex = base.clone();
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = t.espelhar ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
  const larg = (t.largura_cm || 20) * cfg.escala;
  const img = base.image;
  const prop = (img.naturalHeight || img.height) / (img.naturalWidth || img.width) || 1;
  tex.repeat.set(1 / larg, 1 / (larg * prop));
  tex.rotation = (cfg.rotacao * Math.PI) / 180;
  tex.anisotropy = maxAniso;
  return tex;
}

async function definirTecido(cfg, t, manterAjustes = false) {
  if (!t) return;
  cfg.tecido = t;
  if (!manterAjustes) { const a = acabamento(t); cfg.brilho = a.brilho; cfg.relevo = a.relevo; }
  await atualizarMaterial(cfg);
}

async function atualizarMaterial(cfg) {
  const t = cfg.tecido;
  if (!t) return;
  const { mapa, normal } = await texturasDe(t);
  if (cfg.tecido !== t) return; // trocou enquanto carregava
  const m = cfg.material;
  m.map?.dispose(); m.normalMap?.dispose();
  m.map = copiaTextura(mapa, cfg, t);
  m.normalMap = copiaTextura(normal, cfg, t);
  m.normalScale.set(cfg.relevo, cfg.relevo);
  m.roughness = 0.95 - cfg.brilho * 0.7;
  m.clearcoat = cfg.brilho > 0.55 ? (cfg.brilho - 0.55) * 1.5 : 0;
  m.clearcoatRoughness = 0.35;
  m.sheen = acabamento(t).veludo;
  m.needsUpdate = true;
}

// todas as partes (dos dois bancos) que usam um material
const partesCom = (t) => Object.values(estado.modelos).flatMap((m) => Object.values(m.partes)).filter((c) => c.tecido === t);

// ---------- Câmera ----------
const VISTAS = { frente: [0, 0.28, 1], tresquartos: [0.78, 0.42, 0.9], lado: [1, 0.22, 0.02], tras: [-0.55, 0.45, -1] };
let animCam = null;
function irPara(vista, instantaneo = false) {
  const m = modeloAtual();
  const dir = new THREE.Vector3(...VISTAS[vista]).normalize();
  const meiaFov = (camera.fov * Math.PI) / 360;
  const dist = (m.raio / Math.sin(meiaFov)) * 1.05 / Math.min(1, camera.aspect);
  const destino = m.alvo.clone().add(dir.multiplyScalar(dist));
  document.querySelectorAll(".aba").forEach((b) => b.classList.toggle("ativa", b.dataset.vista === vista));
  if (instantaneo) { camera.position.copy(destino); controles.target.copy(m.alvo); return; }
  animCam = { de: camera.position.clone(), para: destino, alvoDe: controles.target.clone(), alvoPara: m.alvo.clone(), t0: performance.now() };
}
document.querySelectorAll(".aba").forEach((b) => b.addEventListener("click", () => irPara(b.dataset.vista)));
controles.addEventListener("start", () => { animCam = null; });

// ---------- Modelo ----------
let pronto = false; // só troca de modelo depois que o arquivo 3D terminou de carregar
function trocarModelo(nome, manterCamera = false, redesenharAdmin = true) {
  if (!pronto) return;
  if (EXTRAS[nome] && !dadosExtra[nome]) {
    status("Carregando o modelo 3D…");
    carregarExtra(EXTRAS[nome].arquivo)
      .then((d) => { dadosExtra[nome] = d; status(DICA_STATUS); trocarModelo(nome, manterCamera, redesenharAdmin); })
      .catch((e) => { console.error(e); status("Não consegui abrir este modelo 3D.", true); });
    return;
  }
  estado.modelo = nome;
  for (const [k, m] of Object.entries(estado.modelos)) m.raiz.visible = k === nome;
  construir(nome).raiz.visible = true;
  document.querySelectorAll(".modelo").forEach((b) => b.classList.toggle("ativo", b.dataset.modelo === nome));
  aplicarModoAreas();
  if (!modeloAtual().partes[estado.sel] || bloqueada(estado.sel)) estado.sel = null;
  if (!manterCamera) irPara("tresquartos", !animCam && !camera.position.lengthSq());
  atualizarListaPartes();
  atualizarControles();
  if (redesenharAdmin) desenharAdmin();
}
document.querySelectorAll(".modelo").forEach((b) => b.addEventListener("click", () => trocarModelo(b.dataset.modelo)));

// ---------- Seleção ----------
let destaque = null;
function selecionar(id) {
  estado.sel = id;
  destaque = id ? { id, t0: performance.now() } : null;
  atualizarListaPartes();
  atualizarControles();
}

const raio = new THREE.Raycaster(), ptr = new THREE.Vector2();
function parteSob(e) {
  if (!modeloAtual()) return null;
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raio.setFromCamera(ptr, camera);
  const hit = raio.intersectObject(modeloAtual().raiz, true).find((h) => h.object.visible);
  if (!hit) return null;
  const ud = hit.object.userData;
  const id = ud.partes ? ud.partes[hit.face?.materialIndex ?? 0] : ud.parte || null;
  if (!id) return null;
  const k = dona(id);
  return bloqueada(k) ? null : k;
}
let inicioToque = null;
renderer.domElement.addEventListener("pointerdown", (e) => { inicioToque = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!inicioToque || Math.hypot(e.clientX - inicioToque[0], e.clientY - inicioToque[1]) > 5) return;
  const id = parteSob(e);
  if (id) selecionar(id);
});
// cursor de "clicável" sobre o banco: no máximo ~12 testes por segundo (cada teste percorre o modelo todo)
let ultimoTeste = 0, testeAgendado = null;
renderer.domElement.addEventListener("pointermove", (e) => {
  if (e.buttons || e.pointerType !== "mouse") return;
  clearTimeout(testeAgendado);
  const testar = () => { ultimoTeste = performance.now(); renderer.domElement.style.cursor = parteSob(e) ? "pointer" : "grab"; };
  const falta = 80 - (performance.now() - ultimoTeste);
  if (falta <= 0) testar(); else testeAgendado = setTimeout(testar, falta);
});

// ---------- Interface ----------
function atualizarListaPartes() {
  const ul = $("lista-partes");
  ul.innerHTML = "";
  const m = modeloAtual();
  if (!m) return;
  for (const id of Object.keys(TIPOS)) {
    const cfg = m.partes[id];
    if (!cfg || bloqueada(id)) continue;
    const li = document.createElement("li");
    if (id === estado.sel) li.className = "sel";
    li.innerHTML = `<span class="cor" style="background:${TIPOS[id].cor}"></span>
      <span class="info"><div class="nome">${esc(nomeParte(id))}</div><div class="mat">${cfg.tecido ? esc(cfg.tecido.nome) : "—"}</div></span>
      <span class="mini" style="${cfg.tecido ? `background-image:url('${cfg.tecido.miniatura || cfg.tecido.imagem}')` : ""}"></span>`;
    li.onclick = () => selecionar(id);
    ul.appendChild(li);
  }
  $("aplicar-todas").disabled = !estado.tecidoSel;
}

const CONTROLES = [
  ["c-escala", "v-escala", "escala", (v) => v / 100, (c) => Math.round(c.escala * 100), (v) => `${v}%`],
  ["c-rotacao", "v-rotacao", "rotacao", (v) => +v, (c) => c.rotacao, (v) => `${v}°`],
  ["c-relevo", "v-relevo", "relevo", (v) => v / 100, (c) => Math.round(c.relevo * 100), (v) => `${v}%`],
  ["c-brilho", "v-brilho", "brilho", (v) => v / 100, (c) => Math.round(c.brilho * 100), (v) => `${v}%`],
];
for (const [inp, out, campo, conv, , fmt] of CONTROLES) {
  $(inp).addEventListener("input", (e) => {
    const cfg = configSel();
    if (!cfg) return;
    cfg[campo] = conv(e.target.value);
    $(out).textContent = fmt(e.target.value);
    atualizarMaterial(cfg);
  });
}

function atualizarControles() {
  const cfg = configSel();
  $("controles-parte").hidden = !cfg;
  if (!cfg) return;
  $("titulo-parte").textContent = nomeParte(cfg.id);
  for (const [inp, out, , , ler, fmt] of CONTROLES) { const v = ler(cfg); $(inp).value = v; $(out).textContent = fmt(v); }
}

function aplicarModoAreas() {
  $("areas").classList.toggle("ativo", estado.areas);
  for (const m of Object.values(estado.modelos)) for (const malha of m.malhas) {
    const mat = (id) => (estado.areas ? materiaisArea[dona(id)] : m.partes[dona(id)].material);
    const ud = malha.userData;
    malha.material = ud.partes ? ud.partes.map((id, i) => (id ? mat(id) : ud.fixos[i])) : mat(ud.parte);
  }
}
$("areas").onclick = () => { estado.areas = !estado.areas; aplicarModoAreas(); };
$("girar").onclick = () => { controles.autoRotate = !controles.autoRotate; $("girar").classList.toggle("ativo", controles.autoRotate); };

$("baixar").onclick = () => {
  const areas = estado.areas;
  if (areas) { estado.areas = false; aplicarModoAreas(); }
  renderer.render(cena, camera);
  const a = document.createElement("a");
  a.href = renderer.domElement.toDataURL("image/png");
  a.download = `banco-${estado.modelo}.png`;
  a.click();
  if (areas) { estado.areas = true; aplicarModoAreas(); }
};

$("aplicar-todas").onclick = async () => {
  const t = estado.tecidoSel;
  if (!t) return;
  await Promise.all(Object.values(modeloAtual().partes).filter((c) => !bloqueada(c.id)).map((cfg) => definirTecido(cfg, t)));
  atualizarListaPartes(); atualizarControles();
};

// Orçamento pelo WhatsApp: abre a conversa com a loja com uma mensagem simples
$("whatsapp").onclick = () => {
  const num = CFG.loja.whatsapp.replace(/\D/g, "");
  window.open(`https://wa.me/${num}?text=${encodeURIComponent("Olá, gostaria de fazer um orçamento")}`, "_blank", "noopener");
};

// ---------- Catálogo ----------
function desenharCatalogo() {
  const todos = listaTecidos();
  const cats = ["Todos", ...new Set(todos.map((t) => t.categoria || "Outros"))];
  if (!cats.includes(estado.categoria)) estado.categoria = "Todos";
  $("categorias").innerHTML = "";
  for (const c of cats) {
    const b = document.createElement("button");
    b.textContent = c;
    if (c === estado.categoria) b.className = "ativa";
    b.onclick = () => { estado.categoria = c; desenharCatalogo(); };
    $("categorias").appendChild(b);
  }
  const grade = $("grade-tecidos");
  grade.innerHTML = "";
  for (const t of todos) {
    if (estado.categoria !== "Todos" && (t.categoria || "Outros") !== estado.categoria) continue;
    const b = document.createElement("button");
    b.className = "tecido" + (t === estado.tecidoSel ? " sel" : "");
    b.title = [t.nome, t.codigo].filter(Boolean).join(" · ");
    b.innerHTML = `<img class="amostra" alt="" loading="lazy" decoding="async" src="${esc(t.miniatura || t.imagem)}"><div class="rotulo">${esc(t.nome)}${t.codigo ? `<small>${esc(t.codigo)}</small>` : ""}</div>`;
    b.onclick = () => escolherTecido(t);
    grade.appendChild(b);
  }
  if (!todos.length) grade.innerHTML = `<p class="lista-vazia">Nenhum material cadastrado.</p>`;
}

async function escolherTecido(t) {
  estado.tecidoSel = t;
  desenharCatalogo();
  const cfg = configSel();
  if (!cfg) { status("Selecione uma parte do banco (clicando nele ou na lista) para aplicar o material."); atualizarListaPartes(); return; }
  try { await definirTecido(cfg, t); status(`${nomeParte(cfg.id)}: ${t.nome}`); }
  catch (e) { console.error(e); status("Não foi possível abrir a imagem desse material.", true); }
  atualizarListaPartes(); atualizarControles();
}

// Reduz a foto para no máximo `max` px e converte para JPEG (ou PNG, para logos com transparência)
async function lerImagem(arquivo, max = 1024, tipo = "image/jpeg") {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL(tipo, 0.85);
  } finally { URL.revokeObjectURL(url); }
}

$("tecido-proprio").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const larg = prompt("Largura real aproximada da área mostrada na foto do material, em centímetros:", "20");
  const t = { id: "foto-" + Date.now(), nome: f.name.replace(/\.[^.]+$/, ""), categoria: "Minhas fotos", imagem: await lerImagem(f), largura_cm: Number(String(larg).replace(",", ".")) || 20, espelhar: false };
  estado.fotos.unshift(t);
  await escolherTecido(t);
});

// ---------- Aparência da loja ----------
function luminancia(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function aplicarLoja() {
  const l = CFG.loja;
  $("titulo-loja").textContent = l.nome || LOJA_PADRAO.nome;
  $("subtitulo-loja").textContent = l.subtitulo || "";
  document.title = l.nome || LOJA_PADRAO.nome;
  const raiz = document.documentElement.style;
  if (/^#[0-9a-f]{6}$/i.test(l.cor || "")) {
    raiz.setProperty("--destaque", l.cor);
    raiz.setProperty("--sobre-destaque", luminancia(l.cor) > 0.45 ? "#1b1407" : "#ffffff"); // texto legível sobre a cor
  }
  $("logo").innerHTML = l.logo ? `<img src="${l.logo}" alt="${esc(l.nome)}">` : "◧";
  $("logo").classList.toggle("com-imagem", !!l.logo);
  const lc = $("logo-carregando");
  if (lc) { lc.hidden = !l.logo; if (l.logo) lc.src = l.logo; }
  // logo horizontal (já traz o nome): mostra o logo maior e esconde o título em texto
  const marca = document.querySelector(".marca");
  marca.classList.remove("logo-larga");
  const img = $("logo").querySelector("img");
  if (img) {
    const medir = () => marca.classList.toggle("logo-larga", img.naturalWidth / img.naturalHeight > 1.6);
    img.complete ? medir() : img.addEventListener("load", medir, { once: true });
  }
  $("whatsapp").hidden = !l.whatsapp.replace(/\D/g, "");
  $("rodape").hidden = !l.rodape.trim();
  $("rodape").textContent = l.rodape;
  $("botao-foto").hidden = !l.permitirFoto;
  $("abrir-admin").hidden = !CFG.admin;
}

// ================= Administração =================
const admin = { aba: "materiais", aberto: null }; // aberto: id do material com o formulário aberto
const painel = $("admin");

function abrirAdmin(abrir = true) {
  painel.hidden = !abrir;
  document.body.classList.toggle("com-admin", abrir);
  if (abrir) desenharAdmin();
  setTimeout(redimensionar, 0);
}
$("abrir-admin").onclick = () => abrirAdmin(painel.hidden);
$("fechar-admin").onclick = () => abrirAdmin(false);
painel.querySelectorAll(".admin-abas button").forEach((b) => b.addEventListener("click", () => { admin.aba = b.dataset.aba; desenharAdmin(); }));

function desenharAdmin() {
  if (painel.hidden) return;
  painel.querySelectorAll(".admin-abas button").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === admin.aba));
  for (const s of painel.querySelectorAll(".admin-secao")) s.hidden = s.dataset.aba !== admin.aba;
  ({ materiais: desenharAdminMateriais, banco: desenharAdminBanco, salvar: desenharAdminSalvar })[admin.aba]();
}

// campo genérico: rótulo + input ligado a um objeto
function campo(rotulo, el, dica = "") {
  const l = document.createElement("label");
  l.className = "campo";
  l.innerHTML = `<span>${rotulo}</span>`;
  l.appendChild(el);
  if (dica) l.insertAdjacentHTML("beforeend", `<small>${dica}</small>`);
  return l;
}
function entrada(obj, chave, { tipo = "text", aoMudar, ...attrs } = {}) {
  const el = document.createElement(tipo === "textarea" ? "textarea" : "input");
  if (tipo !== "textarea") el.type = tipo;
  Object.assign(el, attrs);
  if (tipo === "checkbox") el.checked = !!obj[chave];
  else el.value = obj[chave] ?? "";
  el.addEventListener(tipo === "checkbox" || tipo === "color" ? "change" : "input", () => {
    obj[chave] = tipo === "checkbox" ? el.checked : tipo === "number" ? Number(el.value) : el.value;
    marcarAlterado();
    aoMudar?.();
  });
  return el;
}
function botao(texto, aoClicar, classe = "secundario") {
  const b = document.createElement("button");
  b.className = `botao pequeno ${classe}`;
  b.textContent = texto;
  b.onclick = aoClicar;
  return b;
}
function escolherArquivo(aceita, multiplo, aoEscolher) {
  const i = document.createElement("input");
  i.type = "file"; i.accept = aceita; i.multiple = multiplo;
  i.onchange = () => aoEscolher([...i.files]);
  i.click();
}

function rotuloCheck(input, texto) {
  const l = document.createElement("span");
  l.className = "check";
  l.append(input, document.createTextNode(" " + texto));
  return l;
}

// ---- Materiais ----
function materialMudou(t, { imagem = false, acabamentoMudou = false } = {}) {
  if (imagem) delete t.texturas;
  for (const cfg of partesCom(t)) {
    if (acabamentoMudou) { const a = acabamento(t); cfg.brilho = a.brilho; cfg.relevo = a.relevo; }
    atualizarMaterial(cfg);
  }
  marcarAlterado();
  desenharCatalogo();
  atualizarListaPartes(); atualizarControles();
}

function desenharAdminMateriais() {
  const s = painel.querySelector('[data-aba="materiais"].admin-secao');
  s.innerHTML = "";
  if (PASTA) s.append(caixaGitHub());
  else s.append(botao("+ Adicionar materiais (fotos)", () => escolherArquivo("image/*", true, async (arqs) => {
    let ultimo = null;
    for (const f of arqs) {
      ultimo = {
        id: "m-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        nome: f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
        categoria: estado.categoria !== "Todos" && estado.categoria !== "Minhas fotos" ? estado.categoria : "Couro",
        codigo: "", largura_cm: 20, espelhar: false, imagem: await lerImagem(f),
      };
      CFG.materiais.push(ultimo);
    }
    if (ultimo) admin.aberto = ultimo.id;
    marcarAlterado(); desenharCatalogo(); desenharAdminMateriais();
    painel.querySelector(".mat-item.aberto")?.scrollIntoView({ block: "nearest" });
  }), ""));
  if (!PASTA) s.insertAdjacentHTML("beforeend", `<p class="dica">Foto bem de frente, luz uniforme, sem sombra nem reflexo. Clique num material para editar.</p>`);
  const cats = [...new Set([...Object.keys(ACABAMENTO), ...CFG.materiais.map((t) => t.categoria).filter(Boolean)])];
  painel.querySelector("#lista-categorias").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");

  const ul = document.createElement("ul");
  ul.className = "mat-lista";
  CFG.materiais.forEach((t, i) => {
    const li = document.createElement("li");
    li.className = "mat-item" + (admin.aberto === t.id ? " aberto" : "");
    const cab = document.createElement("div");
    cab.className = "mat-cab";
    cab.innerHTML = `<span class="mini" style="background-image:url('${t.miniatura || t.imagem}')"></span><span class="info"><b>${esc(t.nome)}</b><small>${esc([t.categoria, t.codigo].filter(Boolean).join(" · "))}</small></span><span class="seta">${admin.aberto === t.id ? "▴" : "▾"}</span>`;
    cab.onclick = () => { admin.aberto = admin.aberto === t.id ? null : t.id; desenharAdminMateriais(); };
    li.append(cab);
    if (admin.aberto === t.id) li.append(formularioMaterial(t, i));
    ul.append(li);
  });
  s.append(ul);
}

// ---- Materiais no site publicado (GitHub) ----
const novo = { aberto: false, arquivo: null, imagem: null, nome: "", categoria: "", codigo: "", largura_cm: 20, enviando: false, aviso: "" };

function caixaGitHub() {
  const caixa = document.createElement("div");
  caixa.className = "caixa-github";
  if (!gh.token) {
    caixa.innerHTML = `
      <p class="dica"><b>Incluir e excluir materiais por aqui:</b> conecte este aparelho ao GitHub com o token do dono da loja.
      Basta fazer uma vez em cada aparelho. Sem o token ninguém consegue alterar o site.</p>`;
    const token = document.createElement("input");
    token.type = "password"; token.placeholder = "Cole o token (github_pat_...)"; token.autocomplete = "off"; token.spellcheck = false;
    const msg = document.createElement("p");
    msg.className = "alerta"; msg.hidden = true;
    const b = botao("Conectar", async () => {
      if (!token.value.trim()) return token.focus();
      b.disabled = true; b.textContent = "Conectando…";
      try { await conectarGitHub(token.value.trim()); desenharAdminMateriais(); desenharAdminSalvar(); }
      catch (e) { msg.hidden = false; msg.textContent = e.status === 401 ? "Token inválido ou vencido." : e.message; b.disabled = false; b.textContent = "Conectar"; }
    }, "");
    caixa.append(campo("Token do GitHub", token), msg, b);
    caixa.insertAdjacentHTML("beforeend", `<p class="dica">Sem conectar, dá para incluir ou excluir fotos direto na pasta <b>materiais</b> do GitHub.</p>`);
    return caixa;
  }
  const topo = document.createElement("div");
  topo.className = "linha-botoes";
  topo.innerHTML = `<span class="conectado">● Conectado ao GitHub (${esc(gh.login || "")})</span>`;
  topo.append(botao("Desconectar", () => { if (confirm("Desconectar este aparelho? Para incluir materiais de novo será preciso colar o token.")) { desconectarGitHub(); desenharAdminMateriais(); desenharAdminSalvar(); } }));
  caixa.append(topo);
  if (novo.aviso) caixa.insertAdjacentHTML("beforeend", `<p class="dica aviso-publicacao">${novo.aviso}</p>`);
  if (!novo.aberto) {
    caixa.append(botao("+ Adicionar material", () => { Object.assign(novo, { aberto: true, arquivo: null, imagem: null, nome: "", codigo: "", largura_cm: 20, categoria: estado.categoria !== "Todos" && estado.categoria !== "Minhas fotos" ? estado.categoria : "" }); desenharAdminMateriais(); }, ""));
    caixa.insertAdjacentHTML("beforeend", `<p class="dica">Clique num material da lista para ajustar ou excluir.</p>`);
    return caixa;
  }
  caixa.append(formularioNovoMaterial());
  return caixa;
}

// campo do formulário de material novo (não conta como mudança da configuração)
function entradaNovo(chave, { tipo = "text", ...attrs } = {}) {
  const el = document.createElement("input");
  el.type = tipo;
  Object.assign(el, attrs);
  el.value = novo[chave] ?? "";
  el.addEventListener("input", () => { novo[chave] = el.value; });
  return el;
}

function formularioNovoMaterial() {
  const f = document.createElement("div");
  f.className = "mat-form novo-material";
  f.insertAdjacentHTML("beforeend", `<h3>Novo material</h3>`);
  const previa = document.createElement("div");
  previa.className = "previa-foto";
  previa.innerHTML = novo.imagem ? `<img src="${novo.imagem}" alt="">` : `<span>Nenhuma foto escolhida</span>`;
  previa.onclick = () => escolher();
  const escolher = () => escolherArquivo("image/*", false, async ([arq]) => {
    if (!arq) return;
    novo.arquivo = arq;
    novo.imagem = await lerImagem(arq, 1600);
    if (!novo.nome) novo.nome = limparNome(arq.name.replace(/\.[^.]+$/, "").replace(/-/g, " "));
    desenharAdminMateriais();
  });
  f.append(previa, botao(novo.imagem ? "Trocar foto" : "Escolher foto", escolher, novo.imagem ? "secundario" : ""));
  const nome = entradaNovo("nome", { placeholder: "Ex.: Couro liso preto" });
  const cat = entradaNovo("categoria", { placeholder: "Ex.: Couro" });
  cat.setAttribute("list", "lista-categorias");
  f.append(
    campo("Nome do material", nome, "É o nome que o cliente vê."),
    campo("Categoria", cat, "Escolha da lista ou escreva uma nova."),
    campo("Código (opcional)", entradaNovo("codigo", { placeholder: "Ex.: CL-014" })),
    campo("Largura real da foto (cm)", entradaNovo("largura_cm", { tipo: "number", min: 1, max: 500, step: 0.5 }), "Quantos centímetros do material a foto mostra de um lado ao outro."),
  );
  const msg = document.createElement("p");
  msg.className = "alerta"; msg.hidden = true;
  const acoes = document.createElement("div");
  acoes.className = "linha-botoes";
  const salvar = botao(novo.enviando ? "Enviando…" : "Salvar no site", () => enviarNovoMaterial(msg, salvar), "");
  salvar.disabled = novo.enviando;
  acoes.append(salvar, botao("Cancelar", () => { novo.aberto = false; desenharAdminMateriais(); }));
  f.append(msg, acoes);
  return f;
}

async function enviarNovoMaterial(msg, b) {
  const erro = (t) => { msg.hidden = false; msg.textContent = t; };
  const nome = limparNome(novo.nome), categoria = limparNome(novo.categoria) || "Outros";
  if (!novo.imagem) return erro("Escolha a foto do material.");
  if (!nome) return erro("Escreva o nome do material.");
  if (NOME_PROIBIDO.test(nome) || NOME_PROIBIDO.test(categoria)) return erro('Nome e categoria não podem ter / \\ : * ? " < > |');
  const id = slugMaterial(nome);
  const repetido = CFG.materiais.find((t) => t.id === id || slugMaterial(t.nome) === id);
  if (repetido) return erro(`Já existe um material com esse nome: “${repetido.nome}” (${repetido.categoria}).`);
  const arquivo = `${categoria}/${nome}.jpg`;
  novo.enviando = true; b.disabled = true; b.textContent = "Enviando…";
  try {
    const bytes = Uint8Array.from(atob(novo.imagem.split(",")[1]), (c) => c.charCodeAt(0));
    await apiGitHub("PUT", caminhoApi("materiais/" + arquivo), { message: `Novo material: ${nome}`, content: paraBase64(bytes) });
    const largura = Number(novo.largura_cm) || 20, codigo = novo.codigo.trim();
    if (codigo || largura !== 20) {
      await mudarConfiguracaoRemota((c) => {
        c.ajustes ||= {};
        c.ajustes[id] = { ...(c.ajustes[id] || {}), ...(codigo ? { codigo } : {}), ...(largura !== 20 ? { largura_cm: largura } : {}) };
      }, `Ajustes do material: ${nome}`);
    }
    // já aparece aqui; para os clientes aparece quando o GitHub terminar de publicar
    const t = { id, nome, categoria, codigo, largura_cm: largura, espelhar: false, imagem: novo.imagem, arquivo };
    CFG.materiais.push(t);
    Object.assign(novo, { aberto: false, enviando: false, imagem: null, arquivo: null, aviso: `✔ “${esc(nome)}” foi salvo. Publicando para os clientes (1 a 2 minutos)…` });
    admin.aberto = null;
    desenharCatalogo(); desenharAdminMateriais();
    acompanharPublicacao((lista) => lista.some((m) => m.id === id), (ok) => {
      novo.aviso = ok ? `✔ “${esc(nome)}” já está no site para todos os clientes.` : `“${esc(nome)}” foi salvo, mas a publicação está demorando. Confira a aba Actions do GitHub.`;
      desenharAdminMateriais();
    });
  } catch (e) {
    novo.enviando = false; b.disabled = false; b.textContent = "Salvar no site";
    erro(e.status === 401 ? "O token venceu ou foi apagado. Desconecte e conecte de novo com um token novo." : e.status === 422 ? "Já existe uma foto com esse nome nessa categoria no GitHub." : "Não consegui salvar: " + e.message);
  }
}

async function excluirDoSite(t, b) {
  if (!confirm(`Excluir “${t.nome}” do site? Ele some para todos os clientes em 1 a 2 minutos.\n(O GitHub guarda o histórico, então dá para recuperar depois.)`)) return;
  b.disabled = true; b.textContent = "Excluindo…";
  try {
    const caminho = "materiais/" + t.arquivo;
    const atual = await apiGitHub("GET", caminhoApi(caminho));
    if (!atual) throw new Error("a foto não foi encontrada no GitHub (talvez já tenha sido apagada).");
    await apiGitHub("DELETE", caminhoApi(caminho), { message: `Excluir material: ${t.nome}`, sha: atual.sha });
    CFG.materiais.splice(CFG.materiais.indexOf(t), 1);
    const substituto = CFG.materiais[0];
    for (const cfg of partesCom(t)) definirTecido(cfg, substituto);
    if (estado.tecidoSel === t) estado.tecidoSel = null;
    admin.aberto = null;
    novo.aviso = `✔ “${esc(t.nome)}” foi excluído. Saindo do site para os clientes (1 a 2 minutos)…`;
    desenharCatalogo(); atualizarListaPartes(); desenharAdminMateriais();
    acompanharPublicacao((lista) => !lista.some((m) => m.id === t.id), (ok) => {
      novo.aviso = ok ? `✔ “${esc(t.nome)}” já saiu do site.` : `A exclusão de “${esc(t.nome)}” está demorando para publicar. Confira a aba Actions do GitHub.`;
      desenharAdminMateriais();
    });
  } catch (e) {
    b.disabled = false; b.textContent = "Excluir do site";
    alert(e.status === 401 ? "O token venceu ou foi apagado. Desconecte e conecte de novo." : "Não consegui excluir: " + e.message);
  }
}

function formularioMaterial(t, i) {
  const f = document.createElement("div");
  f.className = "mat-form";
  const atualizarCab = () => {
    const cab = painel.querySelector(".mat-item.aberto .info");
    if (cab) cab.innerHTML = `<b>${esc(t.nome)}</b><small>${esc([t.categoria, t.codigo].filter(Boolean).join(" · "))}</small>`;
  };
  if (!PASTA) {
    f.append(
      campo("Nome", entrada(t, "nome", { aoMudar: () => { materialMudou(t); atualizarCab(); } })),
      campo("Categoria", entrada(t, "categoria", { aoMudar: () => { materialMudou(t, { acabamentoMudou: t.brilho == null || t.relevo == null }); atualizarCab(); } }), "Escolha da lista ou escreva uma nova."),
    );
    f.lastChild.querySelector("input").setAttribute("list", "lista-categorias");
  }
  f.append(
    campo("Código", entrada(t, "codigo", { aoMudar: () => { materialMudou(t); atualizarCab(); } })),
    campo("Largura real da foto (cm)", entrada(t, "largura_cm", { tipo: "number", min: 1, max: 500, step: 0.5, aoMudar: () => materialMudou(t) }),
      "Quantos centímetros do material a foto mostra de um lado ao outro. Controla o tamanho do desenho no banco."),
  );
  f.append(campo("", rotuloCheck(entrada(t, "espelhar", { tipo: "checkbox", aoMudar: () => materialMudou(t) }), "Espelhar a foto nas emendas (esconde emendas visíveis)")));

  // brilho e relevo: automático pela categoria ou valor próprio
  for (const [chave, rotulo, max] of [["brilho", "Brilho", 100], ["relevo", "Relevo", 300]]) {
    const auto = document.createElement("input");
    auto.type = "checkbox";
    auto.checked = t[chave] == null;
    const r = document.createElement("input");
    r.type = "range"; r.min = 0; r.max = max;
    const out = document.createElement("output");
    const mostrar = () => { const v = Math.round(acabamento(t)[chave] * 100); r.value = v; out.textContent = auto.checked ? `automático (${v}%)` : `${v}%`; r.disabled = auto.checked; };
    auto.onchange = () => { if (auto.checked) delete t[chave]; else t[chave] = acabamento(t)[chave]; mostrar(); materialMudou(t, { acabamentoMudou: true }); };
    r.oninput = () => { t[chave] = r.value / 100; mostrar(); materialMudou(t, { acabamentoMudou: true }); };
    mostrar();
    const caixa = document.createElement("div");
    caixa.className = "faixa";
    caixa.append(r, rotuloCheck(auto, "automático"));
    const c = campo(rotulo, caixa);
    c.querySelector("span").append(" ", out);
    f.append(c);
  }

  const acoes = document.createElement("div");
  acoes.className = "linha-botoes";
  acoes.append(
    botao("Trocar foto", () => escolherArquivo("image/*", false, async ([arq]) => {
      if (!arq) return;
      t.imagem = await lerImagem(arq);
      delete t.miniatura;
      materialMudou(t, { imagem: true });
      desenharAdminMateriais();
    })),
    botao("↑", () => mover(i, -1)),
    botao("↓", () => mover(i, 1)),
    botao("Excluir", () => {
      if (!confirm(`Excluir o material “${t.nome}”?`)) return;
      CFG.materiais.splice(i, 1);
      const substituto = CFG.materiais[0];
      for (const cfg of partesCom(t)) definirTecido(cfg, substituto);
      if (estado.tecidoSel === t) estado.tecidoSel = null;
      admin.aberto = null;
      marcarAlterado(); desenharCatalogo(); atualizarListaPartes(); desenharAdminMateriais();
    }, "perigo"),
  );
  if (!PASTA) f.append(acoes);
  else if (gh.token && t.arquivo) {
    const linha = document.createElement("div");
    linha.className = "linha-botoes";
    const b = botao("Excluir do site", () => excluirDoSite(t, b), "perigo");
    linha.append(b);
    f.append(linha);
  }
  return f;
}
function mover(i, d) {
  const j = i + d;
  if (j < 0 || j >= CFG.materiais.length) return;
  [CFG.materiais[i], CFG.materiais[j]] = [CFG.materiais[j], CFG.materiais[i]];
  marcarAlterado(); desenharCatalogo(); desenharAdminMateriais();
}

// ---- Banco 3D ----
const DIVISOES_INFO = {
  dianteiro: [
    ["esq", "Costura do canto esquerdo da frente", 5, 25],
    ["dir", "Costura do canto direito da frente", 40, 60],
    ["topo", "Altura da costura da frente do assento", 50, 65],
  ],
  traseiro: [
    ["lado", "Costura dos cantos da frente (distância do centro)", 35, 55],
    ["topo", "Altura da costura da frente do assento", 48, 62],
  ],
};
let tempoRemontar = null;
function desenharAdminBanco() {
  const s = painel.querySelector('[data-aba="banco"].admin-secao');
  s.innerHTML = "";
  const nome = estado.modelo, m = modeloAtual();
  s.insertAdjacentHTML("beforeend", `<p class="dica">Editando: <b>${NOME_MODELO[nome]}</b>. Para editar o outro, troque o modelo no painel “Modelo”.</p>`);
  if (!m) return;

  // combinação inicial
  s.insertAdjacentHTML("beforeend", `<h3>Combinação inicial</h3><p class="dica">Monte o banco do jeito que ele deve aparecer quando o cliente abrir a página (materiais, escala, rotação, relevo e brilho de cada parte) e clique abaixo.</p>`);
  const lc = document.createElement("div");
  lc.className = "linha-botoes";
  lc.append(
    botao("Usar a montagem atual como inicial", () => {
      CFG.padroes[nome] = Object.fromEntries(Object.values(m.partes).filter((c) => c.tecido && !c.tecido.id.startsWith("foto-")).map((c) => [c.id, { material: c.tecido.id, escala: c.escala, rotacao: c.rotacao, relevo: c.relevo, brilho: c.brilho }]));
      marcarAlterado();
      status(`Combinação inicial do ${NOME_MODELO[nome].toLowerCase()} salva. Lembre de salvar o arquivo.`);
    }, ""),
    botao("Voltar para a inicial", async () => {
      await Promise.all(Object.values(m.partes).map((c) => aplicarPadraoParte(nome, c)));
      atualizarListaPartes(); atualizarControles();
    }),
  );
  s.append(lc);

  // partes
  s.insertAdjacentHTML("beforeend", `<h3>Partes</h3><p class="dica">Renomeie, junte uma parte com outra (passa a usar o mesmo material) ou bloqueie para o cliente não alterar (fica com o material da combinação inicial).</p>`);
  const presentes = Object.keys(TIPOS).filter((id) => m.ids.has(id));
  const tabela = document.createElement("div");
  tabela.className = "partes-admin";
  for (const id of presentes) {
    const p = (CFG.partes[id] ||= {});
    const linha = document.createElement("div");
    linha.className = "parte-admin";
    const nomeIn = entrada(p, "nome", { placeholder: TIPOS[id].nome, aoMudar: () => { atualizarListaPartes(); atualizarControles(); } });
    const junto = document.createElement("select");
    junto.innerHTML = `<option value="">Material próprio</option>` + presentes.filter((o) => o !== id && !CFG.partes[o]?.junto).map((o) => `<option value="${o}">Igual a: ${esc(nomeParte(o))}</option>`).join("");
    junto.value = p.junto && presentes.includes(p.junto) ? p.junto : "";
    junto.disabled = presentes.some((o) => CFG.partes[o]?.junto === id); // outra parte já segue esta
    junto.onchange = () => {
      if (junto.value) p.junto = junto.value; else delete p.junto;
      if (estado.sel === id) estado.sel = null;
      marcarAlterado(); remontar(nome);
    };
    const bloq = entrada(p, "bloqueada", { tipo: "checkbox", aoMudar: () => { if (estado.sel === id) selecionar(null); atualizarListaPartes(); } });
    linha.innerHTML = `<span class="cor" style="background:${TIPOS[id].cor}"></span>`;
    const corpo = document.createElement("div");
    corpo.className = "parte-corpo";
    corpo.append(nomeIn, junto, rotuloCheck(bloq, "Bloquear para o cliente"));
    linha.append(corpo);
    tabela.append(linha);
  }
  s.append(tabela);
  s.append(botao(estado.areas ? "Esconder cores das partes" : "Mostrar cada parte com uma cor", () => { estado.areas = !estado.areas; aplicarModoAreas(); desenharAdminBanco(); }));

  // divisões
  if (conjuntoGLB && DIVISOES_INFO[nome]) {
    s.insertAdjacentHTML("beforeend", `<h3>Divisões da frente do assento</h3><p class="dica">Move as linhas que separam a “Frente do assento” das laterais, em centímetros. Use “Mostrar cada parte com uma cor” para ver melhor.</p>`);
    const div = (CFG.divisoes[nome] ||= {});
    for (const [k, rotulo, min, max] of DIVISOES_INFO[nome]) {
      const r = document.createElement("input");
      r.type = "range"; r.min = min; r.max = max; r.step = 0.05;
      r.value = div[k] ?? DIVISOES_PADRAO[nome][k];
      const out = document.createElement("output");
      out.textContent = `${Number(r.value).toFixed(2)} cm`;
      r.oninput = () => {
        out.textContent = `${Number(r.value).toFixed(2)} cm`;
        div[k] = Number(r.value);
        marcarAlterado();
        clearTimeout(tempoRemontar);
        tempoRemontar = setTimeout(() => remontar(nome, false), 250);
      };
      const c = campo(rotulo, r);
      c.querySelector("span").append(" ", out);
      s.append(c);
    }
    s.append(botao("Restaurar divisões originais", () => { CFG.divisoes[nome] = {}; marcarAlterado(); remontar(nome); }));
  }
}

// ---- Salvar ----
function configParaSalvar(paraAdmin) {
  const CAMPOS = ["id", "nome", "categoria", "codigo", "largura_cm", "espelhar", "brilho", "relevo", "imagem"];
  return {
    versao: 1,
    admin: paraAdmin,
    loja: { logo: CFG.loja.logo },
    materiais: CFG.materiais.map((t) => Object.fromEntries(CAMPOS.filter((k) => t[k] != null).map((k) => [k, t[k]]))),
    padroes: CFG.padroes,
    partes: CFG.partes,
    divisoes: CFG.divisoes,
  };
}
function configuracaoDoSite() {
  const ajustes = {};
  for (const t of CFG.materiais) {
    const a = Object.fromEntries(CAMPOS_AJUSTE.filter((k) => t[k] != null && !(k === "largura_cm" && t[k] === 20) && !(k === "espelhar" && t[k] === false) && !(k === "codigo" && !t[k])).map((k) => [k, t[k]]));
    if (Object.keys(a).length) ajustes[t.id] = a;
  }
  return { padroes: CFG.padroes, partes: CFG.partes, divisoes: CFG.divisoes, ajustes };
}
function baixarConfiguracao() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(configuracaoDoSite(), null, 2)], { type: "application/json" }));
  a.download = "configuracao.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  alterado = false;
  desenharAdminSalvar();
}
function salvarArquivo(paraAdmin) {
  const fonte = window.__FONTE;
  const marca = '<script type="application/json" id="config">';
  const ini = fonte?.indexOf(marca) ?? -1;
  if (ini < 0) { alert("Salvar só funciona no arquivo HTML único."); return; }
  const fim = fonte.indexOf("<\/script>", ini);
  const json = JSON.stringify(configParaSalvar(paraAdmin)).replace(/</g, "\\u003c");
  let html = fonte.slice(0, ini) + marca + json + fonte.slice(fim);
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(CFG.loja.nome || LOJA_PADRAO.nome)}</title>`);
  const base = (CFG.loja.nome || "visualizador").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "visualizador";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  a.download = paraAdmin ? `${base}-administracao.html` : `${base}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  if (paraAdmin) alterado = false;
  desenharAdminSalvar();
}
function desenharAdminSalvar() {
  $("aviso-alterado").hidden = !alterado;
  if (painel.hidden || admin.aba !== "salvar") return;
  const s = painel.querySelector('[data-aba="salvar"].admin-secao');
  if (PASTA && gh.token) {
    s.innerHTML = `
      <p class="${alterado ? "alerta" : "dica"}">${alterado ? "Há mudanças ainda não salvas." : "Nenhuma mudança desde o último salvamento."}</p>
      <p class="dica">Grava no site a combinação inicial, as partes, as divisões e os ajustes dos materiais. Os clientes veem a mudança em 1 a 2 minutos.</p>`;
    const msg = document.createElement("p");
    msg.className = "dica";
    const b = botao("Salvar no site", async () => {
      b.disabled = true; b.textContent = "Salvando…";
      try {
        const nova = configuracaoDoSite();
        await mudarConfiguracaoRemota((c) => { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, nova); }, "Configuração atualizada pela administração do site");
        alterado = false;
        desenharAdminSalvar();
        painel.querySelector('[data-aba="salvar"].admin-secao').insertAdjacentHTML("beforeend", `<p class="dica aviso-publicacao">✔ Salvo. O site é atualizado para os clientes em 1 a 2 minutos.</p>`);
      } catch (e) {
        b.disabled = false; b.textContent = "Salvar no site";
        msg.className = "alerta"; msg.textContent = e.status === 401 ? "O token venceu ou foi apagado. Conecte de novo na aba Materiais." : "Não consegui salvar: " + e.message;
      }
    }, "");
    s.append(b, msg);
    s.insertAdjacentHTML("beforeend", `<p class="dica">Também dá para <a href="#" id="baixar-config">baixar o configuracao.json</a> e enviar pelo GitHub.</p>`);
    s.querySelector("#baixar-config").onclick = (e) => { e.preventDefault(); baixarConfiguracao(); };
    return;
  }
  if (PASTA) {
    s.innerHTML = `
      <p class="dica">Conecte ao GitHub na aba <b>Materiais</b> para salvar direto no site. Ou siga os passos abaixo.</p>
      <p class="${alterado ? "alerta" : "dica"}">${alterado ? "Há mudanças ainda não salvas." : "Nenhuma mudança desde o último salvamento."}</p>
      <p class="dica">Combinação inicial, partes, divisões e ajustes dos materiais ficam no arquivo <b>configuracao.json</b> do GitHub.</p>
      <ol class="dica passos"><li>Clique em “Baixar configuracao.json”.</li><li>No GitHub, abra o repositório → <b>Add file</b> → <b>Upload files</b>, arraste o arquivo baixado e clique em <b>Commit changes</b> (ele substitui o antigo).</li><li>Em 1 a 2 minutos o site é atualizado.</li></ol>`;
    s.append(botao("Baixar configuracao.json", baixarConfiguracao, ""));
    return;
  }
  s.innerHTML = `
    <p class="${alterado ? "alerta" : "dica"}">${alterado ? "Há mudanças ainda não salvas." : "Nenhuma mudança desde o último salvamento."}</p>
    ${EMBUTIDO ? "" : `<p class="alerta">Esta é a versão em pastas: gere o arquivo único para poder salvar.</p>`}
    <h3>1. Arquivo da loja (com administração)</h3>
    <p class="dica">Guarde este arquivo para fazer mudanças no futuro. Ele baixa um HTML novo — use-o no lugar do antigo.</p>`;
  s.append(botao("Salvar arquivo da loja", () => salvarArquivo(true), ""));
  s.insertAdjacentHTML("beforeend", `
    <h3>2. Arquivo para os clientes</h3>
    <p class="dica">Mesma página, com tudo o que foi configurado, mas sem o botão “Administrar”. É esse que se envia aos clientes ou se publica no site.</p>`);
  s.append(botao("Salvar arquivo para clientes", () => salvarArquivo(false), ""));
  s.insertAdjacentHTML("beforeend", `<p class="dica">Tamanho aproximado: ${((window.__FONTE?.length || 0) / 1e6).toFixed(1)} MB. Fotos novas são reduzidas automaticamente para não pesar.</p>`);
}

// ---------- Laço de desenho ----------
// Desenha só quando algo muda (arrastar, animação, material carregado...): parado, a cena não gasta
// processador nem bateria. Um quadro por segundo continua saindo por garantia.
let renderAte = 0, ultimoRender = 0, sombraDe = null, sombraAte = 0;
const pedirRender = (ms = 500) => { renderAte = Math.max(renderAte, performance.now() + ms); };
controles.addEventListener("change", () => pedirRender());
for (const ev of ["pointerdown", "pointerup", "wheel", "keydown", "input", "change", "click"]) window.addEventListener(ev, () => pedirRender(), true);
THREE.DefaultLoadingManager.onProgress = () => pedirRender(800);
new ResizeObserver(() => pedirRender()).observe(area);
renderer.shadowMap.autoUpdate = false; // a sombra só muda quando muda o banco

function animar(agora) {
  requestAnimationFrame(animar);
  if (animCam) {
    const k = Math.min(1, (agora - animCam.t0) / 700), e = 1 - (1 - k) ** 3;
    camera.position.lerpVectors(animCam.de, animCam.para, e);
    controles.target.lerpVectors(animCam.alvoDe, animCam.alvoPara, e);
    if (k >= 1) animCam = null;
  }
  const piscando = destaque && agora - destaque.t0 < 1300;
  const mexeu = controles.update();
  if (!(animCam || piscando || mexeu || controles.autoRotate || agora < renderAte || agora - ultimoRender > 1000)) return;
  ultimoRender = agora;
  // pisca suavemente a parte recém-selecionada
  for (const m of Object.values(estado.modelos)) for (const cfg of Object.values(m.partes)) cfg.material.emissive.setScalar(0);
  if (piscando && !estado.areas) {
    const dt = (agora - destaque.t0) / 1000;
    const cfg = modeloAtual()?.partes[destaque.id];
    if (dt < 1.2 && cfg) cfg.material.emissive.set(TIPOS[destaque.id].cor).multiplyScalar(0.35 * Math.sin(dt / 1.2 * Math.PI * 2) ** 2);
  }
  const raiz = modeloAtual()?.raiz;
  if (raiz !== sombraDe) { sombraDe = raiz; sombraAte = agora + 1500; }
  if (agora < sombraAte) renderer.shadowMap.needsUpdate = true;
  renderer.render(cena, camera);
}

async function iniciar() {
  try {
    CFG = await carregarConfig();
  } catch (e) {
    console.error(e);
    status("Não consegui carregar a configuração e o catálogo de materiais.", true);
    CFG = { admin: false, loja: { ...LOJA_PADRAO }, materiais: [], partes: {}, divisoes: {}, padroes: {} };
  }
  aplicarLoja();
  desenharCatalogo();
  try {
    conjuntoGLB = await carregarConjunto(ARQUIVO_MODELO);
  } catch (e) {
    console.error(e);
    status("Não consegui abrir o modelo 3D importado; usando o modelo genérico.", true);
  }
  pronto = true;
  redimensionar();
  trocarModelo("dianteiro");
  irPara("tresquartos", true);
  $("carregando").remove();
  requestAnimationFrame(animar);
}
iniciar();
