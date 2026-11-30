# LT7 Ponto Digital — Guia de Publicação GitHub, Cloudflare Pages e Firebase Spark

Este documento descreve a configuração oficial de publicação contínua e os dois ambientes (`main` para **Produção** e `develop` para **Testes**) sem alterar a arquitetura gratuita atual.

---

## 1. Arquitetura Oficial (Planos Gratuitos)

| Camada | Serviço | Plano / Custo | Responsabilidade |
| :--- | :--- | :--- | :--- |
| **Código-fonte e CI/CD** | GitHub (`main` e `develop`) | Gratuito | Repositório oficial, verificação automática (`npm test`, `tsc`, `eslint`, `vite build`) e gatilho de deploy. |
| **Frontend & PWA** | Cloudflare Pages | Gratuito | Hospedagem estática da pasta `dist/`, HTTPS automático, rotas SPA (`public/_redirects`) e cabeçalhos PWA (`public/_headers`). |
| **Banco de dados** | Firebase Cloud Firestore | Spark (Gratuito) | Persistência centralizada multiempresa (`ai-studio-e13acb56-78b4-4b71-b59c-21c81b4f52a7`). |
| **Autenticação** | Firebase Authentication | Spark (Gratuito) | Login de Superadmin, Administradores e Funcionários (`@username` e Google). |
| **Backend API** | Node.js / Express (`server.ts` / `render.yaml`) | Render / Node Free | Motor de cálculo de jornada, carimbo temporal das batidas, WebAuthn e envios Web Push. |

---

## 2. Ambientes e Branches

- **`main` (Produção):**
  - Versão oficial do LT7 Ponto Digital.
  - Endereço permanente no Cloudflare Pages (ex.: `https://<projeto>.pages.dev` ou domínio próprio).
- **`develop` (Testes / Pré-visualização):**
  - Endereço independente de pré-visualização no Cloudflare Pages (ex.: `https://develop.<projeto>.pages.dev`).
  - Permite abrir noutro computador ou telemóvel, fazer login e testar novas funcionalidades sem afetar a versão oficial em `main`.
  - Os dados permanecem centralizados no Cloud Firestore (nunca em `localStorage`).

> **Nota sobre isolamento completo entre Testes e Produção:**
> Por omissão, o ficheiro `firebase-applet-config.json` aponta para o projeto Firebase `gen-lang-client-0474916778` (database `ai-studio-e13acb56-78b4-4b71-b59c-21c81b4f52a7`). Dessa forma, o ambiente de testes já funciona de imediato em qualquer computador ou telemóvel com os dados centralizados no Firestore. Se desejar no futuro um banco separado exclusivamente para testes, basta criar um segundo projeto Spark gratuito no Firebase Console sem afetar a produção.

---

## 3. Passos para Ligar ao GitHub e Publicar (Render + Cloudflare Pages)

1. **Inicializar e enviar para o repositório GitHub oficial:**
   ```bash
   git init -b main
   git add .
   git commit -m "chore: prepara LT7 Ponto Digital para deploy GitHub, Render e Cloudflare Pages"
   git remote add origin https://github.com/<sua-conta>/<seu-repositorio>.git
   git push -u origin main
   git checkout -b develop
   git push -u origin develop
   ```
2. **Publicar o Backend Node.js (`server.ts`) no Render (via `render.yaml`):**
   - No painel **Render → New → Blueprint** (ou Web Service), ligue o repositório GitHub.
   - O `render.yaml` já configura `buildCommand: npm install && npm run build`, `startCommand: npm start` e `healthCheckPath: /api/health`.
   - Defina no Render `CORS_ALLOWED_ORIGINS` (e opcionalmente `FRONTEND_URL`) com os endereços HTTPS do Cloudflare Pages (ex.: `https://<projeto>.pages.dev,https://develop.<projeto>.pages.dev`).
   - Copie a URL HTTPS gerada pelo Render (ex.: `https://lt7-ponto-digital-api.onrender.com`) e valide `/api/health`.
3. **Conectar o repositório no Cloudflare Pages (Integração Nativa GitHub):**
   - Aceda a **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
   - Selecione o repositório GitHub do **LT7 Ponto Digital**.
   - Defina:
     - **Production branch:** `main`
     - **Build command:** `npm run build`
     - **Build output directory:** `dist`
     - **Node.js version:** `22` (variável `NODE_VERSION=22`)
   - Em **Branch deployments (Preview):** mantenha habilitado para a branch **`develop`**.
4. **Variáveis de Ambiente no Cloudflare Pages (Obrigatório para marcação de ponto, motor de horas e Web Push em domínio separado):**
   - **Production (`main`):** defina `VITE_API_BASE_URL` (com `E`) com o endereço HTTPS público do servidor `server.ts` no Render (sem barra `/` no final).
   - **Preview (`develop`):** defina `VITE_API_BASE_URL` com o endereço HTTPS do servidor `server.ts` de testes.
   - No servidor Node.js (`server.ts`), adicione todos os URLs externos em `CORS_ALLOWED_ORIGINS`, por exemplo:
     ```env
     CORS_ALLOWED_ORIGINS="https://<projeto>.pages.dev,https://develop.<projeto>.pages.dev"
     ```
   - Caso ocorra o erro `O servidor de API não devolveu JSON válido`, confirme que `VITE_API_BASE_URL` está definido antes do `npm run build` no Cloudflare Pages e que o servidor `server.ts` está em execução (`GET /api/health` devolve `{"status":"ok"}`).
4. **Domínios Autorizados no Firebase Authentication (Obrigatório para Login):**
   - Aceda à **Firebase Console → Projeto `gen-lang-client-0474916778` → Authentication → Settings → Authorized domains**.
   - Adicione os domínios externos de acesso (`<projeto>.pages.dev`, `develop.<projeto>.pages.dev`, URLs `*.run.app` e eventual domínio personalizado).

---

## 4. Fluxo Obrigatório de Verificação Antes de Commit/Push

Nunca execute commit nem push com erros. Antes de sincronizar qualquer atualização com `develop` ou `main`, execute:

```bash
npm run verify && npx eslint --max-warnings=0 firestore.rules && npm run format:check
```

O pipeline `.github/workflows/ci.yml` repete exatamente estas verificações automaticamente em ambos os branches (`main` e `develop`), impedindo publicação caso algum teste, verificação de tipos, lint ou build falhe.
