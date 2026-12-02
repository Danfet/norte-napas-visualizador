# Norte Napas — Visualizador de Bancos

Site onde o cliente escolhe os materiais de cada parte do banco e vê o resultado em 3D.
Ele fica salvo na nuvem (GitHub) e se publica sozinho: **qualquer foto enviada ou apagada na pasta
`materiais` aparece ou some do site em 1 a 2 minutos**, sem precisar mexer em código.

---

## Como os materiais funcionam

```
materiais/
├── Couro/
│   ├── Couro liso preto.jpg       → material "Couro liso preto", categoria "Couro"
│   └── Couro liso caramelo.png
├── Suede/
│   └── Suede grafite.jpeg
└── Napa/                          → criar uma pasta nova cria uma categoria nova
    └── Napa verde musgo.jpg
```

- **Nome do material = nome do arquivo** (sem o `.jpg`/`.png`). Escreva do jeito que o cliente deve ver,
  com espaços e acentos: `Couro liso preto.jpg`.
- **Categoria = nome da pasta** onde a foto está. Foto solta direto em `materiais/` entra em "Outros".
- Aceita **.jpg, .jpeg, .png e .webp**. Pode ser foto grande do celular: o site reduz sozinho.
- Não use `/` no nome do arquivo e evite dois materiais com o mesmo nome.

**Dica de foto:** bem de frente, luz uniforme, sem sombra e sem reflexo, mostrando uns 20 × 20 cm do material.

---

## Parte 1 — Colocar no ar (uma vez só)

### 1. Criar a conta e o repositório
1. Crie uma conta grátis em **github.com** (botão *Sign up*).
2. No canto superior direito clique em **+** → **New repository**.
3. *Repository name*: `norte-napas-visualizador`.
4. Marque **Public** (o GitHub Pages grátis exige repositório público).
5. Clique em **Create repository**.

### 2. Enviar os arquivos
1. Na página do repositório recém-criado, clique no link **uploading an existing file**
   (ou **Add file → Upload files**).
2. Abra a pasta `norte-napas-visualizador` no computador, **selecione tudo o que está dentro dela**
   (`.github`, `ferramentas`, `materiais`, `site`, `configuracao.json`, `LEIA-ME.md`, `.gitignore`)
   e arraste para a página do GitHub.
3. Espere terminar de carregar e clique em **Commit changes**.
4. Confira se apareceu a pasta **`.github`** na lista de arquivos do repositório.
   Se ela **não** aparecer (alguns navegadores não enviam pastas que começam com ponto):
   - **Add file → Create new file**;
   - no nome do arquivo digite `.github/workflows/publicar.yml`;
   - copie todo o conteúdo do arquivo `.github/workflows/publicar.yml` do computador (abra com o Bloco de Notas) e cole;
   - **Commit changes**.

### 3. Ligar o site (GitHub Pages)
1. No repositório, clique em **Settings** (engrenagem) → no menu à esquerda, **Pages**.
2. Em **Build and deployment → Source**, escolha **GitHub Actions**.
3. Vá na aba **Actions** do repositório. Se a publicação "Publicar site" estiver vermelha (falhou porque o
   Pages ainda não estava ligado), clique nela → **Re-run all jobs**. Se não houver nenhuma, clique em
   **Publicar site** → **Run workflow** → **Run workflow**.
4. Quando ficar verde (✔, cerca de 1 minuto), o site estará em:

   **`https://SEU-USUARIO.github.io/norte-napas-visualizador/`**

   (troque `SEU-USUARIO` pelo seu nome de usuário do GitHub). Esse é o link para mandar aos clientes.

---

## Parte 2 — Dia a dia

### Incluir materiais
1. No repositório, entre em **materiais** → na pasta da categoria (ex.: **Couro**).
2. **Add file → Upload files** → arraste as fotos → **Commit changes**.
3. Em 1 a 2 minutos o material aparece no site (recarregue a página).

**Categoria nova:** dentro de `materiais`, clique em **Add file → Upload files** e arraste uma **pasta**
do computador com o nome da categoria (ex.: uma pasta `Napa` com as fotos dentro).

### Excluir materiais
1. Abra a foto em `materiais/...`.
2. Clique nos **três pontinhos (…)** no canto direito → **Delete file** → **Commit changes**.
3. Em 1 a 2 minutos ele some do site.

### Trocar o nome ou a foto de um material
Exclua a foto antiga e envie a nova com o nome certo.
(Se aquele material era usado na combinação inicial, ajuste de novo a combinação — veja abaixo.)

### Acompanhar a publicação
Aba **Actions**: amarelo = publicando, verde ✔ = no ar, vermelho ✖ = deu erro (clique para ver o motivo;
geralmente é uma foto corrompida — apague e envie de novo).

---

## Parte 3 — Ajustes finos (opcional)

Abra o site com a **chave privada de administração** no final do endereço:

`https://SEU-USUARIO.github.io/norte-napas-visualizador/?admin=SUA-CHAVE`

A chave foi entregue separadamente (arquivo `CHAVE-ADMIN-PRIVADA.txt`, que **não** vai para o GitHub).
Não compartilhe esse link. Sem a chave certa o botão não aparece. E mesmo com o painel aberto, nada muda
no site sem enviar o arquivo para o GitHub — o que só a conta dona do repositório consegue fazer.

Aparece o botão **⚙ Administrar**:

- **Materiais:** código do produto, largura real da foto em cm (controla o tamanho do desenho no banco),
  espelhamento, brilho e relevo de cada material.
- **Banco 3D:** combinação inicial (monte o banco e clique em "Usar a montagem atual como inicial"),
  nomes das partes, juntar partes, bloquear partes e posição das costuras.
- **Salvar:** clique em **Baixar configuracao.json** e envie esse arquivo para a **raiz** do repositório
  (**Add file → Upload files** na página inicial do repositório → **Commit changes**). Ele substitui o antigo
  e o site atualiza em 1 a 2 minutos.

---

## O que tem no repositório

| Pasta/arquivo | Para que serve | Mexer? |
|---|---|---|
| `materiais/` | Fotos dos materiais (uma pasta por categoria) | **Sim** — o dia a dia é aqui |
| `configuracao.json` | Combinação inicial, partes, costuras e ajustes dos materiais | Só pelo botão Salvar da administração |
| `site/` | O visualizador (página, 3D, logo) | Não |
| `ferramentas/` | Script que prepara as fotos e monta o site | Não |
| `.github/workflows/` | Publicação automática no GitHub Pages | Não |

**Quem pode mudar o site:** só a conta dona do repositório. Repositório público pode ser *visto* por
qualquer um, mas não alterado. Não adicione colaboradores em **Settings → Collaborators** se quiser
continuar sendo o único administrador.

O histórico fica todo guardado: em qualquer arquivo, **History** mostra as versões anteriores, e dá para
recuperar uma foto apagada por engano.

Modelo 3D "Car Seat" por sknikhil1818 (Sketchfab), licença CC BY 4.0.
