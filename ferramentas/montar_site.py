"""Monta o site publicado a partir do repositório.

- Copia a pasta site/ e o configuracao.json para a saída.
- Lê todas as fotos da pasta materiais/ (.jpg, .jpeg, .png, .webp):
    * o nome do arquivo (sem a extensão) vira o nome do material;
    * a subpasta vira a categoria (ex.: materiais/Couro/Couro liso preto.jpg → categoria "Couro").
      Fotos soltas direto em materiais/ entram na categoria "Outros".
- Reduz cada foto para no máximo 1024 px (JPEG) para o site carregar rápido, gera uma
  miniatura de 256 px para a lista de materiais e grava materiais.json com a lista.

O GitHub roda este script sozinho a cada mudança (veja .github/workflows/publicar.yml).
Para testar no computador:  python ferramentas/montar_site.py  (precisa do Pillow: pip install pillow)
"""
import hashlib, json, re, shutil, sys, unicodedata
from pathlib import Path
from PIL import Image, ImageOps

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / "_site"
EXTENSOES = {".jpg", ".jpeg", ".png", ".webp"}
ORDEM_CATEGORIAS = ["Couro", "Perfurado", "Matelassê", "Suede", "Tecido", "Courvin"]
LADO_MAX = 1024
LADO_MINI = 256


def sem_acento(texto):
    return unicodedata.normalize("NFD", texto).encode("ascii", "ignore").decode()


def slug(texto):
    return re.sub(r"[^a-z0-9]+", "-", sem_acento(texto).lower()).strip("-") or "material"


def chave_ordem(texto):
    return sem_acento(texto).lower()


def main():
    if SAIDA.exists():
        shutil.rmtree(SAIDA)
    shutil.copytree(RAIZ / "site", SAIDA)
    config = RAIZ / "configuracao.json"
    if config.exists():
        shutil.copy(config, SAIDA / "configuracao.json")

    pasta = RAIZ / "materiais"
    destino = SAIDA / "materiais"
    (destino / "mini").mkdir(parents=True, exist_ok=True)
    fotos = sorted(p for p in pasta.rglob("*") if p.is_file() and p.suffix.lower() in EXTENSOES and not p.name.startswith("."))

    materiais, usados, avisos = [], set(), []
    for foto in fotos:
        rel = foto.relative_to(pasta)
        categoria = rel.parts[0] if len(rel.parts) > 1 else "Outros"
        nome = re.sub(r"\s+", " ", foto.stem.replace("_", " ")).strip()
        ident = slug(nome)
        if ident in usados:  # dois arquivos com o mesmo nome em categorias diferentes
            ident = f"{ident}-{slug(categoria)}"
            avisos.append(f"Nome repetido: {rel} (use nomes diferentes para não confundir os clientes)")
        usados.add(ident)
        try:
            with Image.open(foto) as im:
                im = ImageOps.exif_transpose(im)
                if im.mode in ("RGBA", "LA", "P"):
                    im = im.convert("RGBA")
                    fundo = Image.new("RGB", im.size, (255, 255, 255))
                    fundo.paste(im, mask=im.split()[-1])
                    im = fundo
                im = im.convert("RGB")
                im.thumbnail((LADO_MAX, LADO_MAX), Image.LANCZOS)
                dados = im.tobytes()
                arquivo = f"{ident}-{hashlib.sha1(dados).hexdigest()[:8]}.jpg"
                im.save(destino / arquivo, "JPEG", quality=85, optimize=True, progressive=True)
                im.thumbnail((LADO_MINI, LADO_MINI), Image.LANCZOS)
                im.save(destino / "mini" / arquivo, "JPEG", quality=80, optimize=True)
        except Exception as e:  # foto corrompida ou formato estranho: pula e avisa
            avisos.append(f"Não consegui abrir {rel}: {e}")
            continue
        materiais.append({"id": ident, "nome": nome, "categoria": categoria, "imagem": f"materiais/{arquivo}", "miniatura": f"materiais/mini/{arquivo}", "arquivo": rel.as_posix()})

    pos = {c: i for i, c in enumerate(ORDEM_CATEGORIAS)}
    materiais.sort(key=lambda m: (pos.get(m["categoria"], len(pos)), chave_ordem(m["categoria"]), chave_ordem(m["nome"])))
    (SAIDA / "materiais.json").write_text(json.dumps(materiais, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"{len(materiais)} materiais publicados em {SAIDA}")
    for a in avisos:
        print("AVISO:", a)


if __name__ == "__main__":
    main()
