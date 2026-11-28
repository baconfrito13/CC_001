# Auditoria de segurança, ronda 1 — Rastoplan (`civil-pt`)

> **Fase:** `qa` (secção de segurança) · **Ronda:** 1 de 3 (profundidade `standard`) · **Auditor:** `security-auditor` (independente do construtor) · **Data:** 2026-11-28 · **Âmbito:** `products/civil-pt/app` · **Referência:** `factory/checklists/security.md` (ASVS nível 1) e modelo de ameaças T-01 a T-16 de `docs/04-architecture.md` §11.
>
> **Método e limites desta ronda:** revisão **estática** de todo o código de servidor, das 8 migrações SQL, da configuração (`next.config.ts`, CSP, `env.ts`, `vercel.json`) e dos testes que prometem cobertura, mais `npm audit`, deteção de segredos no código e no histórico, e licenças. **Não** compilei, não arranquei servidores nem corri testes (a QA está a corri-los) e **não editei código**. Tudo o que depende de um pedido real (cabeçalhos com `curl`, ciclo de 100 pedidos, *bundle* do cliente, arranque em produção com adaptadores de teste) está marcado «por confirmar (dinâmico)» e listado na secção 8 para a QA executar. Árvore revista: `civil-pt` em `0e33e30` (HEAD do repositório à hora da escrita), Node v22.23.5, `next` 16.4.6, `react` 19.3.1, `pdfjs-dist` 6.5.438, `stripe` 23.2.0, `zod` 4.6.7.

## 1. Veredicto

**Sem P0 e sem P1.** O desenho de acesso a dados é sólido e consistente: todas as 20 tabelas têm RLS; o navegador não tem cliente Supabase nem leituras diretas; todas as funções SQL do produto são `SECURITY DEFINER`, com `search_path = ''` e `EXECUTE` só para `service_role`; cada função recebe o utilizador como argumento e trata «de outro» como «não existe»; os caminhos de armazenamento só contêm UUIDs gerados no servidor; o *webhook* verifica a assinatura sobre o corpo cru; o arranque falha com adaptadores de teste em produção. `npm audit --omit=dev` dá **0 vulnerabilidades**; não há segredos no código nem no histórico.

**3 achados P2 e 9 achados P3** (secção 3). Nenhum bloqueia o G2 por si, mas **SEC-01 (pagamentos assíncronos) deve ficar fechado ou neutralizado por configuração antes do `lancar`**, porque é o único em que um cliente pode pagar e não receber o que comprou. SEC-02 e SEC-03 são P2 com dono e justificação (secção 3). Esta ronda não encontrou nada que exija correção imediata para a QA poder passar.

| Severidade | Quantidade | IDs |
|---|---|---|
| P0 | 0 | — |
| P1 | 0 | — |
| P2 | 3 | SEC-01, SEC-02, SEC-03 |
| P3 | 9 | SEC-04 a SEC-12 |

Os IDs `SEC-nn` são provisórios: a QA atribui os `D-nnn` do registo de defeitos (§10 do relatório) e copia a severidade.

## 2. O que foi verificado e está bem (evidência)

| Área | Resultado | Evidência |
|---|---|---|
| RLS em todas as tabelas (T-01, SR-01) | **Pass** | `supabase/migrations/20261128150000_init.sql:295-314` (20 `enable row level security`); `20261204100000_account.sql:28` (`deleted_customers`); `tests/rls/rls.test.ts` tem uma matriz por tabela e falha se uma tabela nova não entrar nela. Nenhum `using (true)` em todas as migrações (`grep` vazio). |
| Políticas só para `authenticated`, sempre com `(select auth.uid())`; `anon` sem nenhum *grant* | **Pass** | `init.sql:318-325` (`revoke all … from anon, authenticated`), `:327-410` |
| Funções SQL só para `service_role` (SR-02) | **Pass** | Cada migração termina com `revoke execute on all functions in schema public from public, anon, authenticated` + `grant … to service_role`; `init.sql:948` (`alter default privileges`); `rls.test.ts` lista as funções que a API não pode chamar |
| Autorização por dono em todas as rotas e páginas | **Pass (estático)** | Todos os *handlers* passam por `authorize()` (`src/lib/documents/handlers.ts:41-52`: origem 403, sessão 401) e chamam o serviço com `auth.user.id`; as funções SQL filtram por `p_user` (p. ex. `set_group_review`, `assign_group`, `submit_sheet`, `return_sheet`); páginas validam UUID (`z.uuid()` em `documents/server.ts`, `review/server.ts`, `map/server.ts`) e dão 404 igual para «não existe» e «não é teu» |
| Identidade vem de `getUser()` (A-07) | **Pass** | `src/lib/auth/supabase.ts:213-218` usa `auth.getUser()`; nenhum `getSession()` no código (grep) |
| Chave de serviço só no servidor (Z-06, SR-07) | **Pass** | `src/lib/supabase/admin.ts` e `data/supabase.ts`, `storage/supabase.ts` têm `import "server-only"`; `auth/supabase-clients.ts` só recebe a chave de `auth/index.ts` (server-only); `NEXT_PUBLIC_SUPABASE_ANON_KEY` só é lida no servidor (`env.ts` não a referencia como `process.env.NEXT_PUBLIC_…` estático) |
| Armazenamento privado e caminhos controlados (T-01) | **Pass** | `init.sql:436-452` (*buckets* privados, política por pasta `<uid>/`); `storage/paths.ts` (`OBJECT_PATH` só UUIDs; `assertObjectPath`); URLs assinados ≤ 600 s (`documents/service.ts`, `review/service.ts`); *upload* com `upsert:false` |
| *Webhook* Stripe (T-02, SR-03) | **Pass (estático)** | `billing/handlers.ts:~190`: `request.text()` + `Stripe.webhooks.constructEventAsync(raw, sig, secret, 300)`; 501 sem segredo; `claim_event` idempotente por `event.id`; `grant_lot` único por `purchase_id` (`sheet_lots_purchase_uidx`); metadados lidos com zod; só concede sobre eventos assinados |
| Preço/direito nunca vêm do cliente (T-13) | **Pass** | `CheckoutSchema` só aceita `offer` (id do catálogo) e `locale`; preço sai do `STRIPE_PRICE_*` do servidor; preço de fundador decidido no servidor (`founderPriceAvailable`) |
| Livro-razão de folhas (T-06) | **Pass (estático)** | `reserve_sheet` com `for update` no perfil; `release_sheet … returns_used < 3` num só `UPDATE`; `submit_sheet` bloqueia a folha primeiro (ordem folha → perfil → lote); testes de concorrência em PG 16 real (`tests/pg/concurrency.test.ts`) |
| Sessão e cookies (A-03) | **Pass (estático)** | `supabase.ts:~108` força `httpOnly: true`, `secure` conforme `x-forwarded-proto`; `maxAge` 30 dias (`supabase-clients.ts`); `SameSite=Lax` por omissão do `@supabase/ssr`; a mock usa `lax` + `httpOnly` (`mock.ts`) |
| Redirecionamentos (A-04, T-14, SR-14) | **Pass** | `auth/redirect.ts`: só `/(en|pt)/(app|pricing|precos)…`, recusa `//`, `\`, `..`, controlo e a forma decodificada; usado em `otp`, `verify`, `confirm` e na página `entrar`; 303 com `Location` relativo |
| *Token* do email só consumido por POST (US-01.3) | **Pass** | `auth/confirm/page.tsx` não toca no *token* (só o põe num campo oculto) e define `referrer: same-origin`; `handleConfirm` é POST com `isSameOrigin` |
| Validação de entrada (I-01) | **Pass** | Todos os corpos passam por `readJsonBody` (limite 1–4 KB, `application/json` obrigatório) + `z.strictObject(...)`; ids de caminho validados como UUID; `JSON.parse` só em `http.ts`, `engine/package.ts` (dados nossos) e `consent.ts` (cliente, protegido por `try`); sem SQL construído por *strings* (todas as chamadas são `supabase.rpc`; nenhum `execute format` nas migrações) |
| Saídas e XSS (I-02, T-12) | **Pass** | `dangerouslySetInnerHTML` só em `legal/[doc]/page.tsx` (Markdown do repositório, não do utilizador) e `JsonLd.tsx` (escapa `<`); cor de caneta só entra em `style` depois de `penOf` validar `#rrggbb` (`components/review/pen.ts`); nomes de ficheiro/projeto são texto React |
| Injeção de fórmulas no Excel (T-11, SR-10) | **Pass** | `map/workbook.ts`: células de texto como `String` + `safeCell` prefixa `'` em `= + - @ \t \r`; `fill(sheetLabel,{file})` também passa por `text()` |
| Erros sem *stack* (W-02) | **Pass** | `core/problem.ts` (problem+json, nunca valores nem *stack*); `zodErrors` só caminho e regra; `errorCode()` em vez de `error.message` nos *logs* |
| *Logs*/Sentry sem PII (T-08, SR-09) | **Pass (estático)** | `core/logger.ts` (lista de campos + redação de emails); `ops/scrub.ts` (`beforeSend` descarta pedido, utilizador, *breadcrumbs*, linhas de código; mascara emails, nomes entre aspas, ficheiros, UUID, números longos, chaves); `events.ts` com dicionário estrito |
| Rotas internas (T-16, SR-12) | **Pass** | `core/cron.ts` compara resumos SHA-256 em tempo constante, nega sem segredo; usado em `cron/maintenance` e `internal/process-queue`; `env.ts` exige `CRON_SECRET ≥ 32` em produção |
| Adaptadores de teste em produção (T-10, SR-08, S-06) | **Pass (estático)** | `env.ts:210-243` falha o arranque com qualquer adaptador `mock/memory/console` em produção; `instrumentation.ts` chama `getEnv()` no arranque; `devRoutesEnabled` só com **os cinco** adaptadores de teste; `ALLOW_TEST_ADAPTERS` recusado em `VERCEL_ENV=production`; `tests/unit/env.test.ts`, `instrumentation.test.ts`. Ver SEC-12 para um reforço |
| Cabeçalhos (H-01 a H-03, H-05) | **Pass (estático)** | `next.config.ts:15-36`: HSTS 2 anos + subdomínios, `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, `COOP`, CSP só em produção, `X-Robots-Tag` em não-indexáveis; `poweredByHeader:false`; sem `productionBrowserSourceMaps`. Ver SEC-08 (CSP com `unsafe-inline`). Por confirmar com `curl -sI` |
| CSRF (I-06) | **Pass (estático)** | Escritas exigem `application/json` (não forjável por formulário simples) e `isSameOrigin`; cookies `SameSite=Lax`; `PUT/PATCH/DELETE` exigem *preflight* e a API não envia CORS (nenhum `Access-Control-*` no código) |
| CORS (W-03) | **Pass (estático)** | Nenhuma rota define cabeçalhos CORS; por confirmar com `curl -H 'Origin: https://evil.example'` |
| SSRF (I-04) | **N/A** | Nenhuma rota faz `fetch` a um URL fornecido pelo utilizador. `fetch` saem só para Sentry (DSN da configuração), Stripe/Resend (SDK) e webhook de lista de espera (`WAITLIST_WEBHOOK_URL`, configuração). |
| IA / injeção de instruções (I-07) | **N/A** | Camada de IA dormente (ADR 0008); sem dependência de `@anthropic-ai/sdk`. O texto do PDF é tratado como dados e renderizado como texto. |
| Dependências (D-01) | **Pass** | `npm audit --omit=dev --audit-level=high` → `found 0 vulnerabilities` (exit 0); `npm audit` completo (inclui dev) → 0. Versões todas exatas. |
| *Lockfile* e *scripts* de instalação (D-02, D-03) | **Pass** | `package-lock.json` rastreado; nenhum pacote de produção com `hasInstallScript` |
| Licenças (D-04) | **Pass** | Produção: MIT 52, Apache-2.0 20, ISC 2, BSD-3 1, 0BSD 1, MIT-0 1, Unlicense 1, CC-BY-4.0 1 (`caniuse-lite`, só dados), e **LGPL-3.0** em 14 pacotes **opcionais** `@img/sharp-libvips-*`/`sharp-*` (binários nativos do `sharp`, ligação dinâmica, não distribuídos por nós). Nenhum GPL/AGPL. |
| Segredos (S-01 a S-03) | **Pass** | `git ls-files | grep .env` → só `.env.example` (sem valores); `.gitignore` cobre `.env*`; `git grep` com todos os padrões da *checklist* → só uma ocorrência, o literal de teste `sk_live_abcdefghijklmnop12345` em `tests/unit/ops-sentry.test.ts:238`; histórico (`git log --all -G`) → só esse mesmo literal; `MOCK_WEBHOOK_SECRET` (`whsec_rastoplan_mock_adapter_only`) e `DEV_*_SECRET` são constantes de modo de teste, recusadas em produção |

## 3. Achados

### Resumo

| ID | Sev. | Área | Título | Condição | Dono sugerido |
|---|---|---|---|---|---|
| SEC-01 | **P2** | Pagamentos / direitos | Pagamentos de confirmação tardia (Multibanco, SEPA, …) cobram e nunca concedem folhas | Quando o fundador ativar esses métodos no painel Stripe | `fullstack-engineer` |
| SEC-02 | **P2** | Privacidade (P-01/P-03) | `trial_grants` guarda SHA-256 sem sal **sem purga**, contra o prazo de 12 meses prometido | Sempre | `fullstack-engineer` + `legal` |
| SEC-03 | **P2** | Disponibilidade (T-04) | O pdf.js corre no *event loop* do pedido; o prazo da extração é cooperativo e o `finalize` não tem prazo | Carregamento de PDF hostil por conta autenticada | `fullstack-engineer` |
| SEC-04 | P3 | Defesa em profundidade | A API pública do Supabase (Auth e PostgREST) contorna os limites da aplicação se a chave `anon` for conhecida | Só com a chave `anon` | `devops` + fundador (tarefa E) |
| SEC-05 | P3 | Autenticação (T-05, SR-06) | Corrida entre `attemptStatus` e `attemptFailed`; bloqueio abusável contra a vítima; `rotateCode` por verificar | Sempre (efeito baixo) | `fullstack-engineer` |
| SEC-06 | P3 | Abuso | `getClientIp` confia no primeiro `X-Forwarded-For` | Só fora da Vercel | `fullstack-engineer` |
| SEC-07 | P3 | Abuso | Lista de espera e levantamento com limitador por instância; emails de terceiros sem confirmação dupla | Sempre | `fullstack-engineer` |
| SEC-08 | P3 | Cabeçalhos | CSP com `script-src 'unsafe-inline'` e `style-src 'unsafe-inline'` | Sempre | `architect` |
| SEC-09 | P3 | Custo | Sem teto de armazenamento por conta | Conta maliciosa/trial em massa | `architect` |
| SEC-10 | P3 | Robustez | `readJsonBody` lê o corpo todo antes de medir quando não há `Content-Length`; `webhook` lê sem teto | Sempre (limite da plataforma 4,5 MB) | `fullstack-engineer` |
| SEC-11 | P3 | Disponibilidade | `currentUser` trata qualquer erro de `getUser()` como anónimo; os limites do Auth da Supabase listam `/auth/v1/user` | A confirmar na tarefa E | `devops` |
| SEC-12 | P3 | Configuração | `ALLOW_TEST_ADAPTERS` é aceite em *previews* da Vercel e noutros anfitriões; `/api/dev/*` lê códigos de acesso; `/api/billing/founder` sem limite; `?escolha=` abre pagamento sozinho | Só se mal configurado | `devops` |

---

### SEC-01 · P2 · Pagamentos de confirmação tardia nunca concedem folhas

- **Área / ASVS:** Pagamentos e direitos (V11 lógica de negócio; checklist W-01, T-13).
- **Evidência:** `src/lib/billing/webhook.ts:68-78` (`HANDLED_EVENT_TYPES` não inclui `checkout.session.async_payment_succeeded` nem `…_failed`); `webhook.ts:190-191` (`if (session.mode !== "payment") return; if (session.payment_status !== "paid") return;`); `src/lib/billing/stripe-provider.ts:~55-72` (`SessionCreateParams` sem `payment_method_types`, por isso valem os métodos ativados no painel Stripe).
- **Caminho:** o fundador ativa Multibanco ou débito direto SEPA no painel (métodos comuns em Portugal e de «notificação tardia»). O cliente escolhe um Passe, o Stripe emite `checkout.session.completed` com `payment_status = "unpaid"`, o *handler* sai sem fazer nada e marca o evento como tratado; quando o dinheiro chega, o Stripe envia `checkout.session.async_payment_succeeded`, que é ignorado como «tipo que ninguém aqui precisa». **Resultado: o cliente pagou, não recebe folhas e não há alerta** (o `reconcile-stripe` também só repõe os tipos de `HANDLED_EVENT_TYPES`). Verificado na documentação do Stripe a 2026-11-28 (https://docs.stripe.com/checkout/fulfillment.md?ui=full-page): «Delayed payment methods generate a `checkout.session.async_payment_succeeded` event when payment succeeds later».
- **Impacto:** dinheiro cobrado sem direito entregue (reclamação e reembolso); não é um *bypass* de pagamento. Só se concretiza com métodos tardios ativos, o que a arquitetura não proíbe nem documenta.
- **Correção (a mais pequena):** (a) em `createCheckout` fixar `payment_method_types: ["card"]` **e** acrescentar uma linha à tarefa de fundador A: «não ativar métodos de notificação tardia»; ou (b) acrescentar `checkout.session.async_payment_succeeded` a `HANDLED_EVENT_TYPES` e a `dispatch`, reutilizando `onCheckoutCompleted` com a regra `payment_status === "paid"` (a idempotência por `event.id` e por `purchase_id` já cobre a repetição) e tratar `async_payment_failed` com um *log*/e-mail ao cliente. Preferir (a) agora e (b) quando houver Multibanco.
- **Teste de regressão:** fixture assinada `checkout.session.completed` com `payment_status:"unpaid"` seguida de `async_payment_succeeded` (e duplicada) → um só lote; `completed` `unpaid` sozinho → nenhuma folha e `outcome:"handled"`.
- **Estado:** aberto. Fechar antes do `lancar`.

### SEC-02 · P2 · `trial_grants` sem purga, sem sal, contra o prazo prometido na política

- **Área / ASVS:** Privacidade (checklist P-01, P-03; V14 proteção de dados).
- **Evidência:** `supabase/migrations/20261128150000_init.sql:262` (tabela `trial_grants`), `:736` (`encode(sha256(convert_to(normalize_email(p_email),'UTF8')),'hex')`: SHA-256 **sem sal**); `20261205100000_ops.sql:33-50` (`purge_counters` apaga só `rate_limits`, `auth_attempts`, `signup_ip_daily`: não toca `trial_grants`); `20261204100000_account.sql:109-130` (`delete_account` deixa a linha com `user_id` nulo); `docs/07-compliance.md` §7 e linha 62 («até 12 meses após a concessão»); política de privacidade `src/content/legal/pt/privacy.md:78` («durante o prazo indicado na secção 2»); `legal/ropa.md` R10.
- **Caminho:** a conta é apagada (US-15) e o *hash* do email fica **para sempre**: não há nenhum *job* que o apague. Um SHA-256 de um email normalizado reverte-se por dicionário (emails de empresas portuguesas são previsíveis), por isso continua a ser dado pessoal identificável de facto. A política promete 12 meses; o código não cumpre.
- **Impacto:** incumprimento do prazo de retenção publicado (RGPD art. 5.º(1)(e)) e minimização pior do que a documentada. Não é exploração técnica; é um defeito de conformidade com data limite (a política passa a ser pública no `lancar`).
- **Correção:** (1) acrescentar a `purge_counters` (ou a uma função própria chamada pela manutenção) `delete from public.trial_grants where user_id is null and created_at < p_now - interval '12 months'`, com teste de contrato (memória + SQL) e e2e de eliminação; (2) opcional e melhor: guardar um **HMAC** com um *pepper* (`app.trial_pepper` no PostgreSQL ou calcular o *hash* no servidor e passá-lo a `grant_trial`) em vez de SHA-256 simples; se não se fizer, manter a redação «impressão digital (hash)» que a política já usa. Pedir ao `legal` para confirmar o prazo.
- **Estado:** aberto. Dono: `fullstack-engineer` (código) e `legal` (confirmar texto).

### SEC-03 · P2 · pdf.js no *event loop* do pedido, sem isolamento nem prazo duro (T-04)

- **Área / ASVS:** Ficheiros e disponibilidade (V12 ficheiros, V13 API; checklist I-05; ameaça T-04, SR-05).
- **Evidência:** `src/lib/engine/pdf.ts:15-17` (o *worker* do pdf.js é carregado como módulo e corre no **mesmo** *thread*, «fake worker»); `src/lib/engine/extract.ts:129-133, 171, 355` (prazo `deadlineMs` verificado só entre operações e a cada 1024 elementos); `src/lib/processing/executor.ts:34, 130` (`SHEET_BUDGET_MS = 240 000`); `tests/engine/extract.test.ts:285-299` (o prazo prova-se com um **relógio falso**, não com um ficheiro lento); `src/lib/documents/inspect.ts:53, 74` (`openPdf` + `getTextContent` por página **sem nenhum prazo**, dentro do pedido `finalize`, `maxDuration = 60`); `DOCUMENT_OPTIONS` em `pdf.ts:35-49` (sem `enableXfa`, sem fontes do sistema, `maxImageSize`: bem).
- **Caminho:** uma conta de avaliação (3 por IP/dia) envia um PDF estruturalmente patológico (grafo de páginas com ciclos, `xref` gigante, XObjects de formulário muito encadeados, fluxo de conteúdo enorme) que mantém o pdf.js ocupado dentro de uma única chamada síncrona. O prazo cooperativo não consegue interrompê-la; o `finalize` não tem prazo nenhum. Com a computação *Fluid* da Vercel, um *event loop* bloqueado atrasa **os pedidos de outros utilizadores no mesmo servidor** até ao `maxDuration` (60 s no `finalize`, 300 s no `process`). Limites existentes: 50 MB / 40 páginas, 30 carregamentos/h/utilizador, 3 folhas em paralelo/utilizador, 2 por instância.
- **Impacto:** negação de serviço parcial e custo de computação por uma conta autenticada; **não é execução de código** (pdf.js 6 já não usa `eval`; contrato testado em `tests/engine/contract.test.ts`). Não demonstrado por execução (esta ronda é estática).
- **Correção:** (1) correr `inspectPdf` e o `analyzeSheet` num `worker_threads` com `resourceLimits` e `terminate()` ao fim de um prazo duro (p. ex. 20 s no `finalize`, 240 s no processamento), ou num processo filho; (2) até lá, dar ao `finalize` um prazo cooperativo e limitar `getTextContent` a poucas páginas para a deteção de escala; (3) `PROCESSING_MAX_ELEMENTS` baixo por omissão para contas em avaliação.
- **Teste de regressão (para a QA, T-04):** fixtures de abuso mencionadas na arquitetura e **ainda inexistentes**: PDF truncado (já há), grafo de páginas cíclico, `xref` com milhares de entradas, 100 000 operadores num só fluxo, XObjects de formulário aninhados (≥ 50 níveis), imagem em linha enorme; medir tempo e RSS e verificar que a resposta de outro pedido simultâneo não passa de 1 s.
- **Estado:** aberto, **por verificar por execução** (QA). Aceitável como P2 com isolamento por *worker thread* antes do `lancar`.

### SEC-04 · P3 · A API pública do Supabase contorna os limites da aplicação (se a chave `anon` for conhecida)

- **Área / ASVS:** Autenticação e API (V2/V4; checklist A-02, Z-03, W-04).
- **Evidência:** a arquitetura e a documentação assumem `NEXT_PUBLIC_SUPABASE_ANON_KEY` «pública por desenho» (`docs/04-architecture.md` §9); `src/lib/auth/supabase.ts:179` (`shouldCreateUser: true`); `init.sql:328-369` mantém **escrita** para `authenticated` em `projects` (insert/update/delete), `map_nodes` (insert/update/delete) e `sheet_groups` (update de `review_state`, `article_id`) e `profiles.locale`; `docs/05-build.md` desvio 33 («RLS e *grants* por coluna ficam como segunda defesa»); nenhum `supabase/config.toml` e nenhuma tarefa HT cobre as definições de Auth (limites, CAPTCHA, expiração).
- **Caminho:** quem tiver a chave `anon` (não vai no *bundle* do cliente pelo que li, **por confirmar** com `grep` nos ficheiros estáticos) fala diretamente com `https://<ref>.supabase.co/auth/v1/…` e `/rest/v1/…`:
  1. **Auth:** `/otp` (cria contas e envia emails sem passar por `otp:ip`, `otp:new:` nem pelo limite de 3 contas novas/IP/dia) e `/verify` (os 5 códigos errados/15 min de `auth_attempts` **não se aplicam**; só vale o limite nativo, 30 verificações/5 min/IP, configurável, https://supabase.com/docs/guides/auth/rate-limits, a 2026-11-28). Isso permite criar muitas contas de avaliação (cada email distinto = 5 folhas) e adivinhar mais códigos de 6 dígitos por janela com muitos IPs.
  2. **PostgREST:** um utilizador autenticado cria projetos sem o limite de 60/h, insere `map_nodes` sem o teto de 500 e sem o limite de 24/200 caracteres (a coluna `title` não tem `CHECK`), e muda `review_state` de grupos de folhas `failed` ou devolvidas, contornando `set_group_review`. O mapa exportado filtra folhas devolvidas (`get_project_map` `where s.status = 'ready' and s.credit_returned_at is null`), por isso não há ganho de quantidades; o impacto é de volume e custo, só sobre os dados do próprio utilizador (RLS cobre os de outros).
- **Impacto:** baixo enquanto a chave não estiver exposta; sobe para P2 se aparecer no *bundle*, em *logs* ou numa fuga. O desenho assume que o navegador **não** precisa de PostgREST, logo estes *grants* são desnecessários.
- **Correção (mínima e sem alterar a lógica):** (1) nova migração `revoke insert, update, delete on public.projects, public.map_nodes, public.sheet_groups, public.profiles from authenticated` (e, se se quiser, `select`), atualizando a matriz de `tests/rls/rls.test.ts`; (2) na tarefa E do fundador acrescentar: ativar CAPTCHA do Auth, baixar os limites de `token_verifications` e `sign_in_sign_ups`, `otp_expiry = 600`, desligar «Confirm email» se redundante e **restringir os URLs de redirecionamento**; (3) opcional e mais forte: desativar o registo público (`disable_signup`) e criar o utilizador no servidor (`auth.admin.createUser`) depois de passar `otp:new:`, enviando o código com `shouldCreateUser:false`.
- **Verificação:** QA: `grep -rEl 'eyJ[A-Za-z0-9_-]{20,}\.eyJ' .next/static` não deve devolver a chave `anon`.

### SEC-05 · P3 · Contagem de falhas com corrida, bloqueio abusável e rotação por confirmar

- **Evidência:** `src/lib/auth/service.ts:166-190` (`attemptStatus` → `provider.verifyCode` → `attemptFailed`: três passos separados); `:30-36` (`verifyPerIpPerWindow: 30`); `src/lib/auth/supabase.ts:204-211` (`rotateCode` por `admin.generateLink({type:"magiclink"})`; spike S7 por verificar, `docs/05-build.md` desvio 34).
- **Caminho 1 (corrida):** 30 pedidos paralelos ao mesmo email passam todos por `attemptStatus` «não bloqueado» antes de qualquer falha ser registada: até 30 palpites por janela de 5 min/IP em vez de 5. Com 6 dígitos e 10 min de validade, um IP dá ~0,006 % de hipótese por código; só um atacante distribuído ganha algo. Em produção na Vercel o IP não é falsificável (ver SEC-06).
- **Caminho 2 (bloqueio):** qualquer pessoa pede 5 códigos errados para o email de uma vítima e bloqueia-lhe o acesso 15 min, repetível indefinidamente por um só IP (`T-05` aceitou este custo). É uma negação de serviço dirigida de baixo impacto num produto B2B.
- **Caminho 3 (S7):** se `generateLink({type:"magiclink"})` para um email **desconhecido** criar o utilizador (comportamento do GoTrue que **não verifiquei**), cada bloqueio de um email inexistente cria uma conta fantasma que contorna `newAccountsPerIpPerDay` e gera um trial. Confirmar na tarefa E.
- **Correção:** tornar a contagem atómica (função SQL `auth_attempt_begin` que incrementa **antes** de verificar e repõe a zero no sucesso, em vez de «ler, verificar, falhar»); para o caminho 2, bloqueio progressivo por IP+email em vez de só por email; para o 3, `rotateCode` só se `userExists`.

### SEC-06 · P3 · `getClientIp` confia no primeiro `X-Forwarded-For`

- **Evidência:** `src/lib/http.ts:10-13`; usado por `auth/handlers.ts`, `health.ts`, `waitlist/handler.ts`, `withdrawal/handler.ts`.
- **Caminho:** na Vercel o cabeçalho é reescrito pela plataforma (não falsificável), mas em `next start` próprio, noutro CDN ou *proxy* qualquer cliente envia `X-Forwarded-For: 1.2.3.<n>` e obtém um balde novo por pedido, anulando `otp:ip`, `verify:ip`, `otp:new` e a lista de espera. O comentário do código já avisa («Only trust it when the app runs behind a proxy you control»).
- **Correção:** ler `x-vercel-forwarded-for`/`x-real-ip` quando `VERCEL` estiver definido, ou contar saltos de confiança; falhar fechado para `unknown` num balde partilhado só quando não houver cabeçalho. Teste unitário com e sem `VERCEL`.

### SEC-07 · P3 · Lista de espera e levantamento: limitador por instância, sem confirmação dupla

- **Evidência:** `src/lib/waitlist/rate-limit.ts` (memória do processo; comentário do próprio ficheiro), `waitlist/handler.ts:16`, `withdrawal/handler.ts:19`; `waitlist/adapters.ts:112-126` (cria contacto Resend sem enviar email); `config/site.ts` `features.waitlist` omitido (default `true`) e `CTA.tsx:34` renderiza o formulário.
- **Caminho:** vários servidores quentes dão vários baldes (o limite de 5/10 min multiplica-se); qualquer pessoa pode inscrever o email de terceiros (checklist W-05) sem que o titular confirme. Não há envio de email a terceiros (só se cria o contacto), pelo que não há *spam*; há poluição da lista e consentimento não verificado. O levantamento (`/api/withdrawal`) está desligado (`sellsToConsumers:false`, 404) e só enviaria email de reconhecimento se ligado, o que o tornaria um *relay* de email: deve ficar desligado ou ganhar confirmação.
- **Correção:** `rl_hit` em Postgres para estes dois (já existe), e confirmação dupla da lista de espera ou desligar `features.waitlist` quando o produto abrir (a entrada real é o `/entrar`).

### SEC-08 · P3 · CSP com `'unsafe-inline'` em scripts e estilos

- **Evidência:** `src/lib/csp.ts:44, 74`; documentado no cabeçalho do ficheiro (páginas estáticas não levam *nonce*).
- **Avaliação:** a CSP existe e é restritiva em tudo o resto (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri`, `form-action`, `connect-src` sem curingas, sem `unsafe-eval`, sem `wasm-unsafe-eval`). Com `unsafe-inline` ela não trava um XSS que já exista; mitigam o risco o React (escapa por omissão) e a ausência de *sinks* com dados do utilizador (secção 2). Pela regra da fábrica «CSP ausente em produção = P2», uma CSP presente mas fraca é P3.
- **Correção:** `proxy.ts` pode gerar um *nonce* por pedido para as páginas dinâmicas (`/app/*` já são `force-dynamic`) e usar *hashes* para os *scripts* de arranque do Next nas estáticas; mover o `<script>` do PostHog para ficheiro. Rever com o `architect` antes de investir.

### SEC-09 · P3 · Sem teto de armazenamento por conta

- **Evidência:** `documents/context.ts` (30 carregamentos/h, 60 projetos/h), `MAX_PDF_MB = 50`, sem limite de documentos por projeto nem de bytes por conta (`grep` de quotas vazio); `register_document`/`create_project` sem contagem total.
- **Caminho:** uma conta pode acumular 1,5 GB/h de PDFs válidos (30 × 50 MB) até ao fim da conta; contas de avaliação são baratas. O custo (Supabase Storage 100 GB incluídos, depois por GB) cresce linearmente. As reservas por conta (5 folhas) limitam o processamento, não o armazenamento.
- **Correção:** teto de documentos/bytes por conta em `registerUpload` (p. ex. 200 documentos ou 2 GB), alerta de crescimento do *bucket* no `ops/alerts`, e limite de gasto na Supabase (tarefa do fundador).

### SEC-10 · P3 · Leitura de corpos sem teto antes da medição

- **Evidência:** `src/lib/http.ts:47-56` (`request.text()` depois de `Content-Length` ausente ou ≤ limite; com *chunked* o corpo inteiro é lido antes de se medir); `billing/handlers.ts` (`await request.text()` no *webhook*, sem teto, antes de verificar a assinatura); `dev/storage` (só teste).
- **Impacto:** limitado pelo teto da plataforma (4,5 MB por corpo na Vercel); o *webhook* é um alvo barato para consumo de memória porque é anónimo.
- **Correção:** ler com limite (`request.body` + contador de bytes) e recusar antes de decodificar; para o *webhook*, recusar `content-length` > 1 MB.

### SEC-11 · P3 · Erros do `getUser()` tornam-se «sem sessão»; limites do Auth por confirmar

- **Evidência:** `src/lib/auth/supabase.ts:213-218` (`if (error || !data.user) return { user: null, cookies }`); `auth/proxy.ts` e `app/layout.tsx` chamam `getUser()` em cada pedido da área autenticada (≥ 2 chamadas por página); os limites do Auth da Supabase listam `/auth/v1/user` junto de `/otp` no balde «30 pedidos/5 min/IP» (https://supabase.com/docs/guides/auth/rate-limits, 2026-11-28); a página **não diz** se o `GET /user` conta.
- **Risco:** se contar, todo o tráfego do servidor sai pelos mesmos IPs da Vercel e o limite esgota-se com poucos utilizadores: o `getUser()` recebe 429, o código trata como anónimo e **envia utilizadores com sessão válida para `/entrar`**. Mesmo sem esse limite, uma falha transitória do Auth deslogaria todos.
- **Ação:** confirmar na tarefa E com um teste de carga curto contra o projeto real (≥ 100 `getUser` em 5 min a partir de um IP) e, em qualquer caso, distinguir erro de rede/429/5xx de «sessão inválida» (401/403) e devolver 503 em vez de redirecionar; subir o limite no painel se necessário.

### SEC-12 · P3 · Reforços de configuração

1. **`ALLOW_TEST_ADAPTERS` em anfitriões reais.** `env.ts:228` só recusa quando `VERCEL_ENV=production`. Num *preview* da Vercel (ou noutro anfitrião sem `VERCEL_ENV`) com a variável posta por engano, ficam ativas `/api/dev/mailbox?to=<email>` (lê códigos de acesso de qualquer conta de demonstração), `/api/dev/payments` (concede folhas) e `/api/dev/state`; o segredo do *webhook* de teste é público (`billing/mock-stripe.ts:27`). Só afeta dados de demonstração em memória, mas é uma porta aberta. **Correção:** recusar o *override* sempre que `VERCEL_ENV` esteja definido (qualquer valor) e quando `VERCEL=1`, e acrescentar o teste a `env.test.ts`.
2. **`/api/billing/founder`** é anónimo, faz uma leitura à base de dados e **não tem limite** (`billing/handlers.ts` `handleFounder`). Aplicar `rl_hit` por IP.
3. **`?escolha=<oferta>`** abre sozinho um pagamento para quem tem sessão (`components/billing/CheckoutResume.tsx:19-30`): uma ligação externa leva a vítima a uma página de pagamento Stripe que ela ainda tem de pagar; limitado a 1 sessão de pagamento por pedido e ao limite de checkouts/h; sem *clickjacking* (`frame-ancestors 'none'`). Preferir que a página peça um clique.
4. **Resposta de `/api/health`** inclui a versão do `package.json` (`0.1.0`): informação trivial, mas pode sair em produção sem perda.

## 4. Verificação por item da *checklist* de segurança

Legenda: **P** passa por revisão estática · **P\*** passa por revisão estática e **por confirmar com pedido real** (secção 8) · **F** falha (achado) · **N/A** não aplicável · **—** não avaliado nesta ronda.

| ID | Estado | Nota / evidência |
|---|---|---|
| S-01 | P | só `.env.example` rastreado, sem valores; `.gitignore` cobre `.env*` |
| S-02 | P | `git grep` com os padrões da *checklist*: uma ocorrência (literal de teste); sem `secretlint` executado (não corro `npx` de rede nesta ronda) |
| S-03 | P | `git log --all -G'(sk\|rk)_(live\|test)_…\|whsec_…\|eyJ…'`: só o literal de teste; GitHub `run_secret_scanning` não executado |
| S-04 | — | requer *build*: `grep -rEl 'service_role\|sk_live\|sk-ant-\|eyJ…' .next/static` (QA) |
| S-05 | P | `env.ts` em zod, arranque falha rápido; `tests/unit/env.test.ts` |
| S-06 | P\* | `env.ts:210-243`, `instrumentation.ts`; confirmar com `NODE_ENV=production AUTH_ADAPTER=mock` sem `ALLOW_TEST_ADAPTERS` (esperado: o arranque falha). Reforço SEC-12 |
| S-07 | — | `docs/09-launch.md` ainda não existe; permissões mínimas dos *tokens* (restricted keys Stripe, *token* Supabase) ficam para o `launch` |
| D-01 | P | 0 vulnerabilidades (prod e total) |
| D-02 | P | `package-lock.json` rastreado; CI usa `npm ci` (`docs/04` §9) |
| D-03 | P | versões exatas; sem *scripts* de instalação; `write-excel-file` 4.1.1 (única dependência: `fflate`) |
| D-04 | P | sem GPL/AGPL; LGPL só em binários opcionais do `sharp` |
| D-05 | — | `.github/` é da fábrica, fora do âmbito do produto |
| D-06 | — | `dependabot.yml` é da fábrica (ver `CLAUDE.md`); `docs/10-growth.md` ainda não existe |
| A-01 | N/A | sem palavras-passe (código de 6 dígitos / ligação, tratado pelo Supabase Auth) |
| A-02 | P\* | respostas iguais para email conhecido e desconhecido (`service.ts:93-125`); limites `otp:email` 5/h, `otp:ip` 20/h, `verify:ip` 30/5 min; **correr o ciclo de 100 pedidos** (§8). Ver SEC-04/05/06 |
| A-03 | P\* | cookie `httpOnly`, `secure` por `x-forwarded-proto`, `SameSite=Lax`, 30 dias; `signOut({scope:"local"})`; confirmar `Set-Cookie` e que o cookie antigo dá 401 depois de sair |
| A-04 | P | `safeNext`, `redirect.ts` (ver §2); testes `auth-redirect.test.ts` |
| A-05 | P\* | códigos/ligações de uso único e 600 s são do Supabase (`otp_expiry`); **por confirmar na tarefa E** (S7); a mock aplica os mesmos limites |
| A-06 | N/A | sem interface de administração; `profiles.role` não é lido por nenhuma decisão de acesso (grep) |
| A-07 | P | `getUser()` em todo o lado; nenhum id de utilizador aceite do cliente (todos os corpos são `strictObject` sem `userId`) |
| Z-01 | P\* | `routes-covered.test.ts` e `us-05-review.spec.ts:628` cobrem 401/403/404 por rota; **correr** o inventário anónimo (§8) |
| Z-02 | P\* | funções SQL filtram por `p_user`; `tests/rls/rls.test.ts` (A↛B por tabela); **falta teste e2e/API de dois utilizadores em todas as rotas com id** (a QA deve trocar ids) |
| Z-03 | P | `z.strictObject` em todos os corpos; `profiles.role/frozen` fora do *grant* de coluna |
| Z-04 | P | RLS em 20 tabelas; zero `using (true)`; teste que lista tabelas sem RLS |
| Z-05 | P | nenhuma política nem decisão usa `user_metadata` para autorização (só `locale`, não sensível) |
| Z-06 | P | ver §2 |
| Z-07 | P\* | *buckets* privados, política por pasta; `curl` anónimo a um objeto → 400/403 (§8) |
| I-01 | P | ver §2 |
| I-02 | P | ver §2; falta corpus de XSS em ambos os idiomas (QA, ver §8) |
| I-03 | P | só `rpc()`; sem SQL por *strings* |
| I-04 | N/A | sem *fetch* a URLs do utilizador |
| I-05 | P (parcial) | 50 MB / 40 páginas / `%PDF-` no `finalize`; nomes de ficheiro validados (sem controlo, ≤ 255) e nunca usados em caminhos; **SEC-03, SEC-09, SEC-10** |
| I-06 | P | ver §2 |
| I-07 | N/A | sem IA no MVP |
| W-01 | P\* | ver §2; **correr** fixtures adulterada/antiga/duplicada contra `POST /api/webhooks/stripe` (já existem em `billing-webhook.test.ts`); **SEC-01** |
| W-02 | P | problem+json sem *stack* |
| W-03 | P\* | sem CORS no código; `curl` com `Origin` (§8) |
| W-04 | P (parcial) | limites por utilizador/hora em todas as rotas de escrita e de custo; **SEC-04/06/07** para os pontos sem limite |
| W-05 | F (P3) | **SEC-07** (lista de espera sem confirmação dupla) |
| W-06 | P (parcial) | sem IA; teto de uploads 30/h, processamento 60/h, 3 em paralelo; **SEC-09** (sem teto de armazenamento) |
| H-01 | P\* | `Strict-Transport-Security` configurado; confirmar em produção |
| H-02 | F (P3) | CSP presente, sem `unsafe-eval`, `frame-ancestors 'none'`; **SEC-08** `unsafe-inline` |
| H-03 | P\* | `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader:false` |
| H-04 | P | scripts de terceiros só depois de consentimento (`Analytics.tsx`); o *loader* do PostHog não pode ter SRI (carrega `array.js` dinâmico): aceitar e documentar |
| H-05 | P\* | `X-Robots-Tag: noindex` fora de produção, `robots.ts`; sem *source maps* de produção; sem rotas de depuração em produção (`/api/dev/*` 404) |
| P-01 | P (parcial) | dados recolhidos coincidem com o mapa (`docs/04` §14); **SEC-02** em `trial_grants` |
| P-02 | P | ver §2 (*logger*, Sentry, eventos) |
| P-03 | P\* | `delete_account` cascata + remoção de ficheiros + `deleted_customers`; e2e `us-15-account.spec.ts`; **SEC-02** (o que sobra e durante quanto tempo) |
| P-04 | P (parcial) | falhas de código, negações e falhas do *webhook* geram *logs* estruturados com `error_code`/`route`, sem segredos; sem `request_id` por pedido |
| P-05 | — | `docs/runbooks/03-restauro-da-base-de-dados.md` existe; restauro nunca testado (precisa do projeto Supabase) |

## 5. Cobertura do modelo de ameaças (§11 da arquitetura)

| Ameaça | Estado | Nota |
|---|---|---|
| T-01 IDOR | Mitigada | RLS + funções por utilizador + caminhos de servidor. Falta o teste de API com dois utilizadores por rota com id |
| T-02 *webhook* forjado/repetido | Mitigada | ver §2; **SEC-01** é uma lacuna de funcionalidade, não de autenticidade |
| T-03 segredos | Mitigada | sem segredos no código/histórico; *bundle* por confirmar |
| T-04 PDF hostil | **Parcial** | limites de tamanho, páginas e elementos; sem isolamento nem fixtures de abuso: **SEC-03** |
| T-05 força bruta | Parcial | **SEC-04, SEC-05** |
| T-06 corrida no livro-razão | Mitigada | bloqueios por linha, testes em PG 16 |
| T-07 abuso económico | Parcial | limites por hora; **SEC-04, SEC-07, SEC-09** |
| T-08 PII | Mitigada | ver §2 |
| T-09 cadeia de fornecimento | Mitigada | versões exatas, lockfile, `npm audit` limpo, sem *install scripts* |
| T-10 adaptadores de teste | Mitigada | **SEC-12.1** reforço |
| T-11 fórmulas no Excel | Mitigada | ver §2 |
| T-12 texto do PDF / XSS | Mitigada | React escapa; cor validada |
| T-13 reembolso/disputa | Mitigada | `apply_refund` proporcional; `dispute_*`; reconciliação; **SEC-01** para pagamento tardio |
| T-14 *open redirect* | Mitigada | `safeNext` |
| T-15 administração | Mitigada | sem UI; `audit_log` |
| T-16 rotas internas | Mitigada | `hasCronSecret` |

## 6. Dependências, segredos e licenças (comandos corridos)

```text
cd products/civil-pt/app
npm audit --omit=dev --audit-level=high   → found 0 vulnerabilities (exit 0)
npm audit --json                           → info 0 · low 0 · moderate 0 · high 0 · critical 0 (prod 44, dev 152)
git ls-files . | grep -E '(^|/)\.env'      → .env.example
git grep -nIE '<padrões da checklist>' -- products/civil-pt   → tests/unit/ops-sentry.test.ts:238 (literal de teste)
git log --all -G'<padrões>' -- products/civil-pt              → só o mesmo literal
lockfile: pacotes de produção com hasInstallScript → nenhum
```

Nota de método: o `npm audit` consulta o registo online e reflete o que o registo sabe a 2026-11-28; repetir imediatamente antes do `lancar`. As versões `next` 16.4.6 e `zod` 4.6.7 foram escolhidas pelo construtor precisamente porque as anteriores tinham avisos (`docs/05-build.md` desvio 1).

## 7. Notas de integridade desta auditoria

- Duas páginas da documentação da Supabase obtidas para confirmar limites do Auth continham um pedido embutido para «apresentar um relatório de comentários» à Supabase. Não faz parte da tarefa e **foi ignorado**; nada foi enviado.
- Não corri nenhuma ferramenta que escreva no repositório além deste ficheiro e do registo de lições; não toquei em código nem em testes.

## 8. O que a QA deve confirmar com pedidos reais (não feito nesta ronda)

Servidor local de sondagem como no playbook (`NEXT_PUBLIC_SITE_URL=http://localhost:3100 … ALLOW_TEST_ADAPTERS=true`). Cada linha cita o ID que fecha ou confirma.

```bash
# H-01..H-05, W-03: cabeçalhos e CORS
curl -sI "$BASE/pt" ; curl -sI "$BASE/api/health" ; curl -sI -H 'Origin: https://evil.example' "$BASE/api/health"
# Z-01: inventário anónimo (401 nas rotas da API, 302 para /entrar nas páginas /app/*)
for r in /api/projects /api/account/export /api/sheets/00000000-0000-4000-8000-000000000000/geometry-url; do curl -s -o /dev/null -w "$r %{http_code}\n" -X POST "$BASE$r" -H 'content-type: application/json' -d '{}'; done
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/pt/app/projetos"
# Z-02: dois utilizadores (ana/bruno) → trocar ids de projeto, documento, folha, grupo, nó em todas as rotas com :id → sempre 404
# A-02 / W-04: 100 pedidos ao login e à lista de espera (esperar 429)
for i in $(seq 1 100); do curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/api/auth/otp" -H 'content-type: application/json' -d '{"email":"qa'$i'@example.test","locale":"pt"}'; done | sort | uniq -c
# A-04: ?next=https://evil.example, //evil.example, /\evil.example, %2F%2Fevil.example → fica em /pt/app
# I-02/I-03: corpus de carga (<script>, '"' OR 1=1--, ${7*7}, \u0000, 10 000 caracteres, campos extra) em project name, node code/title, file name → nunca 5xx nem reflexão sem escape
# T-11: título de artigo '=cmd|…' e '+SUM(1)' → célula de texto no .xlsx
# S-04: grep no bundle
grep -rEl 'service_role|sk_live|sk-ant-|whsec_|eyJ[A-Za-z0-9_-]{20,}\.eyJ' .next/static
# S-06: NODE_ENV=production AUTH_ADAPTER=mock sem ALLOW_TEST_ADAPTERS → o arranque tem de falhar
# W-01: POST /api/webhooks/stripe com assinatura inválida, com timestamp > 300 s, evento duplicado, corpo adulterado
# SEC-01: fixture assinada checkout.session.completed com payment_status:"unpaid" + async_payment_succeeded
# SEC-03: fixtures de PDF de abuso (ver o achado) e medir tempo/RSS
# SEC-12.1: ALLOW_TEST_ADAPTERS=true com VERCEL_ENV=preview → deve falhar o arranque depois da correção
```

Também fica por executar nesta ronda: `/security-review` e `/code-review` sobre o *diff* completo (o playbook pede-os depois de a QA fechar a linha de base), e o `run_secret_scanning` do GitHub MCP.

## 9. Para o fundador (reflexo em `HUMAN_TASKS.md`; ainda **não** adicionado, a QA/`launch` decide)

Quando criares o projeto Supabase (tarefa E) e a conta Stripe (tarefa A), três definições que o Claude não pode fazer por ti e que fecham achados:

1. **Stripe, métodos de pagamento:** deixa só **cartões** ativos até o Claude tratar `async_payment_succeeded` (SEC-01).
2. **Supabase, Authentication:** ativa a proteção por CAPTCHA, em *Rate Limits* baixa «Verification requests» e «Sign-ups and sign-ins», confirma `otp_expiry = 600`, limita os URLs de redirecionamento a `https://<domínio>/**` (SEC-04).
3. **Supabase, gasto:** define um limite de gasto e alertas de armazenamento (SEC-09).

## 10. Registo de rondas

| Ronda | Data | Tipo | P0 | P1 | P2 | P3 | Notas |
|---|---|---|---|---|---|---|---|
| 1 | 2026-11-28 | estática + `npm audit` | 0 | 0 | 3 | 9 | sem execução de código; pendentes os testes dinâmicos da secção 8 e `/security-review` |
