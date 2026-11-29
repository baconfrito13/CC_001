# Relatório de QA e segurança — Rastoplan

> **Produto:** `civil-pt` · **Data:** 2026-11-29 (ronda 2; a ronda 1 é de 2026-11-28) · **Commit testado:** `7dae602` («civil-pt: qa — fix round 1»), com dois ficheiros de teste novos da QA por consolidar (`app/tests/e2e/qa-d001-async-payment.spec.ts`, `app/tests/e2e/qa-devices.spec.ts`); nenhum ficheiro de produto foi alterado pela QA · **Profundidade:** standard · **Rondas:** 2/3 · **Auditores:** `qa-engineer` (este relatório) e `security-auditor` (relatório próprio: [`06-security.md`](06-security.md), rondas 1 e 2), ambos independentes do construtor · **Depende de:** `05-build.md` (§5.12 descreve as correções), `04-architecture.md` §11

## 1. Veredicto

**APROVADO** para o portão G2 (parte de QA), **com uma condição de lançamento e um P2 aberto**. Não há nenhum P0 nem P1 aberto, a ronda 2 não encontrou nenhum P0/P1 novo e o único P2 aberto (D-006, `og:image` em preços e nas páginas legais) tem dono e correção pequena, dentro do limite do `standard` (≤ 5 P2). Os cinco defeitos que a ronda 1 mandou corrigir (D-001 a D-005) foram **re-verificados por quem não os corrigiu** e estão **fechados**: cada um com o teste que o apanhou, com a correção partida de propósito (3 de 3 mutações detetadas) e com a suite completa a seguir.

Números principais: instalação limpa (`npm ci`, 0 vulnerabilidades) e `npm run check` verdes (Biome 457 ficheiros, `tsc`, **1757** testes unitários, de contrato, de motor e de RLS em 93 ficheiros, *build* de produção); **271 testes e2e verdes** num servidor novo (256 do construtor e da QA da ronda 1, mais 15 desta ronda); **777/777** com `--repeat-each=3` num só servidor que fica de pé (a ronda 1 tinha 6 falhas em 753) e **20/20** no teste de teclado que era intermitente (antes 3 em 20); axe com **zero** violações graves ou críticas em todas as rotas, nos dois idiomas, em claro, escuro e contraste forçado, e agora também em emulação de iPhone 13 e Pixel 7; Lighthouse (mediana de 3) a **97 a 100** em desempenho e **100** nas outras três categorias; `npm audit --omit=dev` com 0 vulnerabilidades; sem segredos no repositório, no histórico nem no *bundle*.

**Condição de lançamento (não é defeito aberto, é verificação por fazer):** o isolamento de PDF (D-003) usa um `worker_thread` com `new Worker(new URL(...))`. Confirmei por execução que arranca e pára PDF hostil no *build* de produção local (`next start`, Turbopack emite os *chunks* `[worker thread]-src_lib_pdf-isolation_worker_ts…` e o e2e `qa-t04-hostile-pdf.spec.ts` passa), mas **não numa *preview* da Vercel** (V-01 do auditor, secção 8): se falhar aí, carregar e medir PDF deixa de funcionar (P1). Fica como verificação obrigatória do `launch`.

**Atualização da ronda de correção 2 (construtor, 2026-11-29; por re-verificar pela QA, que fecha):** a condição V-01 e o P2 D-006 foram tratados e têm teste de regressão. **V-01:** o *worker* foi provado no *build* de produção, nos ficheiros que o *build* manda enviar por função (arranca a partir de uma pasta vazia só com eles) e num servidor mínimo fora da árvore do projeto; o *chunk* existe e está no rasto das 32 funções que o podem arrancar; `npm run check` passou a falhar se isto partir (`06-security.md` §0.9). Só o *runtime* da Vercel continua por confirmar no `launch` (L-5): deixa de ser dúvida sobre o *bundle* e passa a ser um *smoke* de ≈ 10 minutos. **D-006:** `og:image` e `twitter:image` em preços e nas 4 páginas legais, em `pt` e `en`. Detalhe na secção 11, linha «fix 2».

**Maior risco residual (não é um defeito de código):** o motor de medição só foi exercitado com folhas sintéticas; o gate G-GEO sobre PDF reais de concursos continua inconclusivo (ADR 0006). Ver L-2. **O que o fundador ainda tem de verificar:** Safari, Firefox, telemóveis reais, pagamento real e entrega de email (secção 12). Os marcadores `[A PREENCHER PELO FUNDADOR]` no rodapé e nas páginas legais são as tarefas abertas HT-04 e HT-05 (bloqueiam o lançamento, não a QA).

| P0 abertos | P1 abertos | P2 abertos | P3 abertos | Axe graves/críticas | Lighthouse mínimo (mediana de 3, landing) | `npm audit` high/critical | Segredos no repo |
|---|---|---|---|---|---|---|---|
| 0 | 0 | 1 (D-006) | 21 | 0 | 99 (móvel, desempenho; as outras 3 categorias: 100) | 0 | 0 |

## 2. Ambiente e linha de base (ronda 0 da ronda 2)

| Item | Valor |
|---|---|
| Node / npm | v22.23.5 / 10.9.9 |
| Versões | next 16.4.6 · react 19.3.1 · typescript 7.0.2 · vitest 5.1.2 · @playwright/test 1.65.1 · @axe-core/playwright 4.14.1 · biome 2.5.15 · lighthouse 13.6.0 (instalado em `$SCRATCH`, ver lição) |
| Sistema de teste | sandbox cloud Linux; Chromium `/opt/pw-browsers/chromium`, `CHROMIUM_PATH` definido |
| Flags e adaptadores ativos | `ALLOW_TEST_ADAPTERS=true` (só no e2e e no servidor local), `DATA_ADAPTER=memory`, `AUTH_ADAPTER=mock`, `STORAGE_ADAPTER=memory`, `EMAIL_ADAPTER=console`, `PAYMENTS_ADAPTER=mock`, `PAYMENTS_LIVE=false`, `PROCESSING_MODE=after`, `PDF_ISOLATION` por definir (= `worker`, o de produção), `PDF_INSPECT_SECONDS=8`, `PROCESSING_BUDGET_SECONDS=30` (só no e2e), `AI_ENABLED=false`, analítica `plausible` com consentimento, `NEXT_PUBLIC_INDEXABLE=true` |
| Dados | contas, folhas de demonstração e PDF sintéticos gerados por *script*; nenhum dado pessoal real |
| Terceiros | todos simulados: Stripe (mock com eventos assinados de teste), Resend (consola), Supabase (memória e PGlite), Plausible (bloqueado até haver consentimento) |

Linha de base (`rm -rf node_modules .next && npm ci`, 0 vulnerabilidades): `npm run check` ✅ (`Checked 457 files … No fixes applied`; `Test Files 93 passed (93)`, `Tests 1757 passed (1757)`; `next build`) · `CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e` ✅ **256/256** em 6,6 min (antes de acrescentar os testes novos desta ronda) · build de produção ✅. Depois dos testes novos: `npm run lint` e `npm run typecheck` ✅ (459 ficheiros) e e2e completo ✅ **271/271** em 7,2 min.

## 3. Resultados por camada (pirâmide)

| Camada | Nº de testes | Passam | Falham | Saltados | Notas |
|---|---|---|---|---|---|
| Unitários, motor, contrato (memória contra SQL em PGlite) e RLS | 1757 em 93 ficheiros (`npm test`, dentro de `npm run check`) | 1757 | 0 | 0 | +36 face à ronda 1: 8 do webhook assíncrono, 6 da purga de `trial_grants`, 20 do isolamento de PDF (*worker* real), 2 de configuração. Cobertura de linhas em `src/lib` **não repetida** (ronda 1: 88,6 %, informativa) |
| Integração / API | incluída na linha acima (`tests/contract`, `tests/rls`, `*-handlers.test.ts`) mais as sondas diretas da QA (secção 8) | todas | 0 | 0 | 401/403/404/429 e webhook assinado/inválido provados contra o servidor de produção |
| Postgres 16 real (`npm run test:pg`) | — | — | — | não corrido | sem servidor Postgres na sandbox. **Lacuna L-3** (o contrato da purga corre em memória e em PGlite) |
| e2e (Playwright) | **271** (256 da ronda 1 + 3 `qa-d001-async-payment` + 12 `qa-devices`) | 271 | 0 | 0 | `--repeat-each=3` sobre os 259 existentes nessa altura: **777/777**, 20,0 min, num só servidor que fica de pé |

Proporção real ≈ 87 % unitários e de contrato, 13 % e2e. **Força dos testes** (partir as correções de propósito, restauradas a seguir com `git checkout`, `git status` limpo em `src/`):

| Mutação | Teste que a apanha | Resultado |
|---|---|---|
| D-001: tirar o `case "checkout.session.async_payment_succeeded"` de `billing/webhook.ts` | `tests/unit/billing-webhook.test.ts`, bloco «D-001» | **detetada**: 5 testes falham |
| D-002: `TRIAL_GRANT_RETENTION_MONTHS` 12 → 13 em `data/types.ts` | `tests/contract` (memória e SQL em PGlite) | **detetada**: 2 testes falham (de 417) |
| D-003: `inspect` deixa de transformar um *worker* parado em `{ok:false, reason:"type"}` | `tests/engine/pdf-isolation.test.ts` (*worker* real) | **detetada**: 4 testes falham (de 20) |

**Teste de repetição (flake)**, `npx playwright test --repeat-each=3` com o servidor de produção já de pé: **777 passam, 0 falham, 0 intermitentes**. `npx playwright test tests/e2e/us-05-review.spec.ts -g "answers the keyboard" --repeat-each=20 --workers=4`: **20/20**. D-004 e D-005 ficam fechados.

## 4. Rastreabilidade história → testes

Todos os e2e correm contra o servidor de produção local. Viewport por omissão do Playwright (1280×720); os 360 px das histórias aparecem no varrimento da QA (`qa-explore.spec.ts`, 360 / 768 / 1440 × `pt` / `en`) e os telemóveis emulados em `qa-devices.spec.ts` (iPhone 13: 390×664; Pixel 7: 412×839). Contagens recontadas a partir da lista da execução final (a tabela da ronda 1 tinha algumas desatualizadas).

| História | Prioridade | Testes e2e (ficheiro: nº) | Caminho de falha coberto | Idiomas | 360 px / telemóvel | Resultado |
|---|---|---|---|---|---|---|
| US-01 Entrar com o email | must | `us-01-sign-in.spec.ts`: 14 | email incompleto (US-01.4), código errado e bloqueio, *scanner* de email (US-01.3) | pt, en | varrimento + `qa-devices` | ✅ |
| US-02 Projeto, carregamento direto, apagar | must | `us-02-projects-upload.spec.ts`: 14 · `qa-t04-hostile-pdf.spec.ts`: 2 | `.dwg`, > 50 MB, > 40 páginas rejeitados; PDF hostil recusado sem derrubar o servidor | pt, en | varrimento | ✅ |
| US-03 Escala da folha | must | `us-03-scale.spec.ts`: 11 | sem texto de escala bloqueia «Processar» (US-03.2) | pt, en | varrimento | ✅ (US-03.3 agora repetível) |
| US-04 Motor vetorial e estado do processamento | must | `us-04-processing.spec.ts`: 6 (pt) + `qa-us-04-en.spec.ts`: 3 (en) | folha só imagem, PDF danificado, falha no processamento (nada é cobrado) | pt, en | varrimento | ✅ |
| US-05 Rever sobre a folha e pergunta de confiança | must | `us-05-review.spec.ts`: 25 | rejeitar e anular, folha devolvida, CSP, ficheiros em falta | pt, en | sim | ✅ (US-05.5 estável: 20/20) |
| US-06 Mapa de quantidades e Excel | must | `us-06-map.spec.ts`: 16 | exportação bloqueada sem atribuições, artigos sem designação | pt, en | sim | ✅ |
| US-08 Avaliação, lotes, quota e subscrição | must | `us-08-billing.spec.ts`: 13 · `us-08-quota.spec.ts`: 5 | pagamento falhado e graça, recusa de 2.ª subscrição, 6.ª folha da avaliação | pt, en | sim | ✅ (US-08.1 agora repetível) |
| US-12 Passe Concurso | must | `us-12-pass.spec.ts`: 13 · **`qa-d001-async-payment.spec.ts`: 3 (QA, ronda 2)** | evento repetido não duplica, reembolso parcial, **pagamento de confirmação tardia**, assinatura inválida | pt, en | sim | ✅ |
| US-11 Projeto de exemplo | should (feita) | `us-11-sample.spec.ts`: 6 | sem sessão responde 401 | pt, en | sim | ✅ |
| US-15 Exportar e apagar a conta | should (feita) | `us-15-account.spec.ts`: 7 | limites por hora, teclado | pt, en | sim | ✅ |
| Transversais | | `consent.spec.ts`: 10 · `legal.spec.ts`: 13 · `seo.spec.ts`: 10 · `waitlist.spec.ts`: 12 · `routing.spec.ts`: 14 · `foundation.spec.ts`: 6 · `smoke.spec.ts`: 9 · `withdrawal.spec.ts`: 6 · `a11y.spec.ts`: 17 · `a11y-routes.spec.ts`: 4 · `qa-explore.spec.ts`: 21 · `qa-devices.spec.ts`: 12 · `qa-v01-worker-build.spec.ts`: 4 (ronda de correção 2) | | pt, en | | ✅ |

Histórias must sem teste automatizado de ponta a ponta: **nenhuma**. As restantes *should* do PRD (US-07, 09, 10, 13, 14, 16, 17, 18) são *won't* por decisão do PRD §5.1.

Testes que a QA acrescentou nesta ronda (a manter na suite, passam no Biome e no `tsc`): `qa-d001-async-payment.spec.ts` (3) e `qa-devices.spec.ts` (12).

## 5. Acessibilidade (WCAG 2.2 AA)

| Cobertura | Idiomas | Viewport | Axe graves/críticas | Axe moderadas/menores | Teclado | Evidência |
|---|---|---|---|---|---|---|
| Todas as 15 rotas de `tests/support/routes.ts` em modo **claro e escuro** | pt, en | 1280 | **0** | 0 | ver abaixo | `a11y-routes.spec.ts` (4), `a11y.spec.ts` (17) |
| Varrimento: 9 páginas públicas + 5 com sessão | pt, en | 360 / 768 / 1440 | **0** | 0 | | `qa-explore.spec.ts` (12 testes de varrimento) |
| **Emulação de iPhone 13 e Pixel 7** (ronda 2): 4 páginas públicas e `/app/projetos`, `/app/conta`, `/pricing` com sessão | pt, en | 390 / 412 | **0** | 0 | toque no «Rejeitar» do banner | `qa-devices.spec.ts` (12 testes) |
| Contraste forçado e movimento reduzido nas 4 páginas principais | pt, en | 1280 | **0** | 0 | | `qa-explore.spec.ts › adaptations` |
| Estados não predefinidos: banner de consentimento, lista de espera com erros, «Em fila», «A processar», «Pronta», «Falhou» | pt, en | 1280 | **0** | 0 | | `a11y.spec.ts`, `qa-us-04-en.spec.ts` |

Manual e semiautomático (`factory/checklists/accessibility.md`):

| Item | Resultado |
|---|---|
| AX-01, AX-02 axe sem graves; moderadas ≤ 3 | ✅ 0 e 0 |
| AX-03 Lighthouse acessibilidade | ✅ 100 em `/pt`, `/en`, `/pt/pricing`, móvel e desktop (secção 6) |
| PE-04, PE-05 reflow a 320 px e espaçamento de texto | ✅ `qa-explore.spec.ts › adaptations` |
| PE-08 modo escuro e contraste forçado | ✅ axe a zero |
| OP-01, OP-02, OP-04 teclado, foco visível e banner operável por teclado | ✅ `qa-explore.spec.ts`, `consent.spec.ts`, `us-05-review.spec.ts` (US-05.5) |
| **OP-05 tamanho dos alvos (WCAG 2.5.8, ≥ 24×24 px)** (ronda 2) | ✅ em iPhone 13 e Pixel 7, nos dois idiomas, com as exceções do critério: a hiperligação do *skip link* (recortada até receber foco), as hiperligações dentro de texto corrido e o espaçamento (a caixa de consentimento da lista de espera mede 20×20 px mas passa pela exceção de espaçamento) |
| OP-09 `prefers-reduced-motion` | ✅ nenhuma animação infinita ativa |
| OP-07, UN-01, UN-03 título único, um `h1`, `lang`, erros anunciados | ✅ |
| Leitor de ecrã real (VoiceOver, NVDA) | **não verificado** (lacuna L-1) |

Itens `fail`: nenhum de acessibilidade. Observação P3 (D-019): em 360 px o cabeçalho ocupa ~145 px (público) e ~240 px (área com sessão) antes do conteúdo, sem menu recolhido.

## 6. Desempenho

Comando: `CHROME_PATH=/opt/pw-browsers/chromium lighthouse <url> --only-categories=performance,accessibility,best-practices,seo --chrome-flags="--headless=new --no-sandbox"` (3 execuções por página e perfil; `--preset=desktop` para desktop), contra o build de produção em `http://localhost:3100`, com o binário instalado em `$SCRATCH/lhbin` (`lighthouse` 13.6.0). `environment.benchmarkIndex` do anfitrião: 1344 a 1729 (mais rápido que os ≈ 1130 da página trivial de calibração do playbook, que fez 87 em móvel). Duas execuções desktop acabaram em `runtimeError NO_NAVSTART` (sem notas) e foram **repetidas, não contadas**. Dados em `$SCRATCH/r2/lh/*.json` (não vão para o git).

| Página | Perfil | Desempenho (3 runs → mediana) | Acessibilidade | Boas práticas | SEO | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| `/pt` | móvel | 100 / 99 / 97 → **99** | 100 | 100 | 100 | 0,9 s | 0 | 80 a 190 ms |
| `/en` | móvel | 100 / 100 / 99 → **100** | 100 | 100 | 100 | 0,9 s | 0 | 80 a 100 ms |
| `/pt` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,2 a 0,3 s | 0 | 0 a 10 ms |
| `/en` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,3 s | 0 | 10 a 50 ms |
| `/pt/pricing` | móvel | 97 / 98 / 95 → **97** | 100 | 100 | 100 | **2,4 a 2,5 s** | 0 | 80 a 150 ms |
| `/pt/pricing` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,3 s | 0 | 0 ms |

Todos os alvos cumpridos (≥ 90 em tudo; desktop ≥ 95; LCP ≤ 2,5 s; CLS ≤ 0,1; TBT ≤ 200 ms), iguais aos da ronda 1: o código de produto que muda a landing não mudou.

- Peso do 1.º carregamento da landing (`resource-summary`): 212 596 bytes em 19 pedidos; **JS 157 843 bytes transferidos em 9 pedidos** (≈ 154 KiB; guia ≤ 150 KB: ligeiramente acima, D-016, P3); documento 16 KB; CSS 8,7 KB; zero imagens, zero fontes, **zero pedidos de terceiros** antes do consentimento.
- `/pt/pricing` em móvel com LCP 2,4 a 2,5 s: no limite (D-017, P3).
- Carga de API (`autocannon`): não corrida (o produto não tem endpoint público de leitura relevante e a IA está dormente). `/api/health` respondeu 200 durante todos os e2e de PDF hostil em < 3 s.

## 7. SEO e consentimento (técnico)

Reverificado no servidor desta ronda.

| Verificação | Resultado | Evidência |
|---|---|---|
| `robots.txt` (permite `/`, bloqueia `/api/`, aponta o *sitemap*) e `sitemap.xml` com 12 URLs (6 páginas × 2 idiomas) | ✅ | `curl` a `/robots.txt` e `/sitemap.xml` (12 `<loc>`); `seo.spec.ts` |
| Título único (≤ 60) e descrição; um `h1`; `canonical` auto-referente; `hreflang` `en`, `pt-PT`, `x-default`; `<html lang>` | ✅ (descrições das 4 páginas legais curtas: D-018, P3) | `seo.spec.ts`, `qa-explore.spec.ts` |
| OG/Twitter e JSON-LD | ⚠️ home com `og:image` e `twitter:image` (`/pt/opengraph-image`) e JSON-LD válido; **`/pt/pricing`, `/en/pricing` e as 4 páginas legais estavam sem `og:image`** → **D-006 (P2)**. **Ronda de correção 2: corrigido** (as 12 URLs do *sitemap* têm uma `og:image` e uma `twitter:image`, absolutas, no idioma da página, que respondem 200 `image/png`); a re-verificar pela QA | antes: `curl -s localhost:3100/pt/pricing \| grep og:image` (vazio); depois: `seo.spec.ts` «every page in the sitemap has an Open Graph and a Twitter image that render» e `tests/unit/seo.test.ts` «social metadata keeps the image of the layout» |
| 404 real | ✅ `/pt/nada` e `/en/nada` → 404 | `curl -w '%{http_code}'` |
| Sem `noindex` com `NEXT_PUBLIC_INDEXABLE=true`; previsões com `X-Robots-Tag: noindex` | ✅ | `seo.spec.ts`, `indexing.test.ts` |
| **Zero pedidos a analítica e zero cookies antes do consentimento; aceitar → carrega; recusar → nada; decisão alterável no rodapé** | ✅ | `consent.spec.ts` (10), Lighthouse: 0 pedidos de terceiros; toque no «Rejeitar» em iPhone 13 e Pixel 7 (`qa-devices.spec.ts`) |
| Política de cookies = o que se observa | ✅ (ronda 1: 0 cookies e 0 chaves de `localStorage` antes de decidir; depois de «Rejeitar» só o cookie e a chave `consent`) | `consent.spec.ts`, `legal.spec.ts` (13) |
| Páginas legais (privacidade, termos, cookies, aviso legal) em `pt` e `en`, ligadas no rodapé, com Livro de Reclamações | ✅ | `legal.spec.ts`, varrimento QA |
| Sem função de livre resolução (B2B): `/withdraw` e `POST /api/withdrawal` → 404 | ✅ | `withdrawal.spec.ts` (6) |

## 8. Segurança (OWASP ASVS nível 1)

Auditoria independente em **[`06-security.md`](06-security.md)** (ronda 1 estática; **ronda 2, secção 0**: revisão do diff `0e33e30..7dae602`, 0 P0, 0 P1, **0 P2**, 13 P3; SEC-01, SEC-02 e SEC-03 fechados na parte explorável). A QA confirmou por execução, contra o *build* de produção local:

| Área (ASVS) | Verificação da QA (ronda 2) | Resultado | Defeitos |
|---|---|---|---|
| Dependências | `npm audit --omit=dev --audit-level=high`: `found 0 vulnerabilities`, exit 0; `npm outdated`: só menores/patch (biome, tailwind, marked) e `@types/node` 22 → 26 (de propósito, segue o *runtime*); `package*.json` iguais à ronda 1 | ✅ | |
| Segredos | `git ls-files \| grep .env` → só `.env.example`; `git grep` dos padrões → só o literal de teste `sk_live_abcdefghijklmnop12345` em `tests/unit/ops-sentry.test.ts:238`; `grep -rEl 'service_role\|sk_live\|sk-ant-' .next/static` vazio; 0 `*.map` e 0 JWT em `.next/static` | ✅ | |
| Autenticação e autorização | sem sessão: `/api/projects/<uuid>/sheets` e `/api/sheets/<uuid>/geometry-url` → 401; `/pt/app/projetos` → 302 para `/pt/entrar?next=%2Fpt%2Fapp%2Fprojetos`; escrita com `Origin: https://evil.example` → 403; `/api/internal/process-queue` POST sem segredo → 401, `/api/cron/maintenance` sem segredo → 401; RLS e IDOR em `tests/rls/rls.test.ts` (matriz por tabela e dois utilizadores) | ✅ | |
| Limites de débito | 40 pedidos a `/api/waitlist` com o mesmo IP: 5 × 400 e 35 × 429 (ronda 1: OTP 3 × 202 e 57 × 429; verificação bloqueia a partir do 5.º código errado) | ✅ | D-009, D-010 (P3) |
| Webhooks | **novo na ronda 2**, por HTTP no *build* de produção (`qa-d001-async-payment.spec.ts`): `checkout.session.completed` com `payment_status:"unpaid"` → 200 e saldo 0; `async_payment_succeeded` → 200 e saldo **60**; o mesmo evento repetido, um segundo evento do mesmo pagamento e um `completed` já pago → saldo continua 60; `async_payment_failed` → 200, nada concedido; assinatura com segredo errado → 400, nada concedido; sem assinatura → 400 | ✅ | |
| Cabeçalhos e CORS | `curl -sI`: HSTS 2 anos com subdomínios, `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, COOP, CSP completa (`object-src 'none'`, `frame-ancestors 'none'`, `connect-src` só o necessário; `unsafe-inline` em *script* e estilo = SEC-08), sem `X-Powered-By`; sem `Access-Control-*` com `Origin: https://evil.example` | ✅ | D-011 (P3) |
| **PDF hostil (T-04, D-003)** | e2e no *build* de produção, `qa-t04-hostile-pdf.spec.ts` (2 testes, estáveis 3 × 3): a bomba de texto no carregamento é recusada como «PDF que não conseguimos ler» ao prazo; a bomba de formulários no processamento falha a folha sem cobrar; `/api/health` responde em < 3 s durante os dois; no *log* do servidor, `pdf_worker_stopped` com só `check`, `error_code` e `duration_ms` (sem dados do cliente). **V-01 (*worker* arranca em produção): confirmado localmente**, `.next/server/chunks/[worker thread]-src_lib_pdf-isolation_worker_ts_….js` existe; **ronda de correção 2:** provado também a partir só dos ficheiros do rasto de cada função e num servidor mínimo (`qa-v01-worker-build.spec.ts`, `npm run verify:build`; `06-security.md` §0.9); **por confirmar só o *runtime* da Vercel** (L-5) | ✅ local e rasto; ⚠️ *runtime* da Vercel | D-022 (P3) |
| Retenção de `trial_grants` (D-002) | contratos «a trial fingerprint» em memória e em SQL (PGlite): no dia 12 meses fica, 1 ms depois vai, conta viva nunca; mutação 12 → 13 meses apanhada | ✅ (Postgres real: L-3) | D-021, D-027 (P3) |
| Entradas hostis | corpus (`<img onerror>`, `"><script>`, `' OR 1=1--`, `${7*7}{{7*7}}`, 5000 caracteres, byte nulo) no nome do projeto e 7 emails inválidos: nenhum 5xx, nada executado (`window.__xss` indefinido) | ✅ | |
| Logs e privacidade | `console.error(message, error)` na lista de espera e no levantamento fora do filtro de PII (SEC-16, revisão do auditor) | ⚠️ | D-023 (P3) |
| Configuração | `/api/health` revela só `status`, `version`, `db`; erros em `problem+json` sem *stack*; adaptadores de teste recusados em produção (`env.test.ts`, `foundation.spec.ts`); `PDF_ISOLATION=inline` recusado em produção | ✅ | D-015 (P3) |

**`/code-review` (nível high) sobre o diff das correções** (`0e33e30..7dae602`, `src/`, migrações e `playwright.config.ts`): 9 achados, **nenhum P0/P1**; cada um foi lido contra o código e triado: 5 são os resíduos que o auditor já tinha (SEC-15 a, b, c, e, e V-03) e entram em D-022 e D-027; 3 são novos e entram em D-024, D-025 e D-026; **1 descartado**: o `Array.shift()` da janela de 50 000 eventos só existe em modo de teste e mede **144 µs por evento** (sem efeito). `/security-review` não foi corrido como *skill*: a ronda 2 do `security-auditor` leu à mão as ≈ 900 linhas de produto do diff (ver `06-security.md` §0.1) e os seus achados estão nesta secção.

Ameaças do modelo (`04-architecture.md` §11): T-01, T-02, T-06, T-07, T-10 a T-14 e T-16 exercitadas na ronda 1 (✅); **T-04 (PDF hostil) agora exercitada por execução** (✅ local e a partir dos ficheiros do rasto; *runtime* da Vercel por fazer no `launch`); T-13 (pagamento tardio) ✅. **Não cobertas por execução:** T-05 (corrida do bloqueio, D-008, P3) e T-08 (Sentry real, sem DSN).

## 9. Teste exploratório

Capturas em `$SCRATCH/r2/shots/` (**84 imagens**: `pt` e `en` × 360, 768 e 1440 px × 14 rotas, públicas e com sessão, incluindo folha, mapa e conta). As principais foram revistas visualmente (landing `pt` a 360 px, revisão da folha a 1440 px, mapa `en` a 360 px): hierarquia clara, sem texto cortado nem sobreposto, CTA e título acima da dobra, tabela de grupos legível, banner de consentimento com «Rejeitar» e «Aceitar» de igual destaque. Em `docs/qa-screens/` ficam as 4 capturas principais da ronda 1 (as restantes são volumosas e não vão para o git). Verificações automáticas em cada rota (`qa-explore.spec.ts`, 21 testes, todos passam): sem *scroll* horizontal, sem erros na consola nem em `pageerror`, sem pedidos falhados nem respostas 5xx, sem `{{`, `lorem`, `TODO`, `(placeholder)`, `acme.example`, `undefined`, `[object Object]` ou `NaN`, um só `h1`, título presente, axe sem graves.

Marcadores do fundador (`[A PREENCHER PELO FUNDADOR]`, 3 ocorrências em páginas com rodapé): **esperados**, tarefas HT-04 e HT-05; bloqueiam o lançamento.

| Charter | Resultado | Defeitos |
|---|---|---|
| Visitante pela 1.ª vez (teste dos 5 segundos) | A promessa («Cada quantidade, com rasto até à folha»), o público e o limite (só PDF vetorial) ficam claros; botão «Pedir demonstração» acima da dobra | D-019 (P3) |
| Entradas hostis | corpus completo, 7 emails inválidos, corpos malformados: sempre 4xx | nenhum |
| Interromper o pagamento (duplo clique, repetir) | 4 `POST /process` em paralelo: debita exatamente 1 folha; **ronda 2:** o mesmo evento de pagamento entregue 2 e 3 vezes concede 60 folhas uma só vez | nenhum |
| Rede lenta, *offline* e respostas 500 | formulário de entrada mostra `role="alert"` e continua utilizável | nenhum |
| Conteúdo muito longo / vazio | nome de projeto com 5000 caracteres sem 5xx; estados vazios com texto e sem botões mortos | nenhum |
| Só teclado · zoom do navegador | foco visível em todas as paragens; reflow a 320 px sem *scroll* | nenhum |
| Trocar de idioma a meio do fluxo · sessão expirada | troca pt/en mantém a página; sessão ausente redireciona com `?next=` | nenhum |
| **Emulação de dispositivos (iPhone 13, Pixel 7)** (era L-1 na ronda 1, agora corrida) | 12 testes: sem *scroll* lateral, um `h1`, axe a zero, alvos ≥ 24 px com as exceções do critério, banner operável por toque, em `pt` e `en`, nas páginas públicas e com sessão. É emulação em Chromium: o motor do Safari **não** foi exercitado | nenhum |
| **PDF hostil e servidor vivo** (ronda 2) | ver secção 8 | nenhum |

Observação (não é defeito): o botão «Choose File / No file chosen» do carregamento é o controlo nativo do navegador e usa o idioma do navegador, não o da página.

## 10. Registo de defeitos

IDs `D-nnn` atribuídos pela QA; `SEC-nn` é o identificador do `06-security.md`. **Quem corrige não fecha:** a coluna «Estado» é da QA e cada fecho tem a verificação indicada. Sem severidades baixadas.

### 10.1 Fechados nesta ronda (verificados pela QA)

| ID | Sev | Área | Título | Verificação independente | Ronda | Estado |
|---|---|---|---|---|---|---|
| D-001 | P2 | pagamentos | Pagamentos de confirmação tardia (Multibanco, SEPA) cobravam e nunca concediam folhas (SEC-01) | Os 8 testes «D-001» passam; mutação (tirar o `case`) faz 5 falharem; **e2e novo por HTTP** `qa-d001-async-payment.spec.ts` (3 testes, 9/9 em `--repeat-each=3` e 3 × 3 na suite completa): unpaid 0 → confirmação 60 → repetida 60; falha 0; assinatura errada 400. Resíduos operacionais em D-020 | 1 → 2 | **fechado** |
| D-002 | P2 | privacy | `trial_grants` sem purga contra os 12 meses prometidos (SEC-02) | Contrato (memória e SQL em PGlite) no dia 12 meses e 1 ms depois; mutação 12 → 13 apanhada; migração lida (mesma assinatura, `service_role` apenas). Postgres real não corrido (L-3); *hash* sem sal em D-021; ordem migração → código em D-027 | 1 → 2 | **fechado** (ressalva L-3) |
| D-003 | P2 | segurança / disponibilidade | pdf.js no *event loop* do pedido, sem prazo duro (SEC-03, T-04) | `pdf-isolation.test.ts` (20, *worker* real) e `qa-t04-hostile-pdf.spec.ts` no *build* de produção (2 × 3 execuções); mutação apanhada (4 falham); `/api/health` < 3 s durante a bomba; *log* sem dados do cliente. V-01 só local. Resíduos em D-022 | 1 → 2 | **fechado** (condição V-01: provada localmente e a partir do rasto na ronda de correção 2, a re-verificar; falta só o *runtime* da Vercel, L-5) |
| D-004 | P2 | test / flaky | `US-05.5 … answers the keyboard` intermitente | 20/20 com `--repeat-each=20 --workers=4` (antes 3 em 20) e 3/3 dentro das 777 | 1 → 2 | **fechado** |
| D-005 | P2 | test / higiene | Quatro e2e não repetíveis no mesmo servidor | `--repeat-each=3` num servidor que fica de pé: **777/777** (antes 6 falhas em 753); a repetição apanhou ainda a janela de eventos de `US-01.1` (corrigida no builder) | 1 → 2 | **fechado** |

### 10.2 Abertos

| ID | Sev | Área | Título | Passos / esperado / obtido | Evidência | Ronda | Estado | Dono | Teste de regressão (sugerido) |
|---|---|---|---|---|---|---|---|---|---|
| D-006 | **P2** | seo | Preços e páginas legais não têm `og:image` | `curl -s localhost:3100/pt/pricing \| grep og:image` devolvia vazio (igual em `en` e nas 4 páginas legais; a home tem). **Esperado:** `og:image` absoluto em páginas partilháveis (SE-30). **Obtido:** o `openGraph` (e o `twitter`) de uma página substitui o objeto inteiro do segmento pai, imagens incluídas, e a imagem de `[locale]/opengraph-image.tsx` só se aplica ao segmento onde está o ficheiro. **Causa-raiz corrigida** (não o sintoma): `buildSocialMetadata` recebe agora o `parent` resolvido (`await parent` no `generateMetadata` de `pricing/page.tsx` e `legal/[doc]/page.tsx`) e reaproveita as imagens da *layout* (URL com *hash*, tipo, tamanho e `alt`), sem duplicar rotas nem fixar tamanhos | `curl` às 12 URLs (`pt` e `en`: home, preços, 4 documentos legais): uma `og:image` e uma `twitter:image` em cada, `/{pt,en}/opengraph-image?<hash>` | 1 | **corrigido na ronda de correção 2 (2026-11-29); a re-verificar pela QA** | `fullstack-engineer` (feito) | `tests/e2e/seo.spec.ts` «every page in the sitemap has an Open Graph and a Twitter image that render» (todas as URLs do *sitemap*: exatamente uma de cada, absolutas, no idioma da página, com largura 1200, altura 630 e `alt`; a imagem responde 200 `image/png` > 5 KB); `tests/unit/seo.test.ts` «social metadata keeps the image of the layout» (3 testes; tirar o `await parent` da página de preços faz falhar o teste das páginas) |
| D-007 | P3 | security | API pública do Supabase contorna limites da aplicação se a chave `anon` for conhecida (SEC-04) | `06-security.md` SEC-04; `grep` de JWT em `.next/static` → 0 | `06-security.md` | 1 | aberto | `devops` + fundador (tarefa E) | migração a revogar escrita de `authenticated` |
| D-008 | P3 | security | Corrida entre `attemptStatus` e `attemptFailed`; bloqueio abusável (SEC-05) | `06-security.md` SEC-05 | idem | 1 | aberto | `fullstack-engineer` | contagem atómica em SQL |
| D-009 | P3 | security | `getClientIp` confia no primeiro `X-Forwarded-For` fora da Vercel (SEC-06) | a QA fixa `x-forwarded-for` para isolar baldes | `src/lib/http.ts:10-13` | 1 | aberto | `fullstack-engineer` | teste com e sem `VERCEL` |
| D-010 | P3 | security | Lista de espera e levantamento com limitador por instância (SEC-07) | `06-security.md` | idem | 1 | aberto | `fullstack-engineer` | |
| D-011 | P3 | security | CSP com `unsafe-inline` (SEC-08) | `curl -sI` | cabeçalho CSP | 1 | aberto | `architect` | *nonce* |
| D-012 | P3 | security | Sem teto de armazenamento por conta (SEC-09) | `06-security.md` | idem | 1 | aberto | `architect` | |
| D-013 | P3 | security | Corpos lidos sem teto sem `Content-Length` (SEC-10) | `06-security.md` | idem | 1 | aberto | `fullstack-engineer` | |
| D-014 | P3 | security | `currentUser` trata qualquer erro de `getUser()` como anónimo (SEC-11) | `06-security.md` | idem | 1 | aberto | `devops` | |
| D-015 | P3 | security / config | `ALLOW_TEST_ADAPTERS` aceite em previsões Vercel; `/api/dev/*` lê códigos (SEC-12); vale também para `PDF_ISOLATION=inline` | neste servidor `/api/dev/state` responde 200 por estar nos adaptadores de teste (esperado só com `ALLOW_TEST_ADAPTERS=true`) | `06-security.md` §0.3 | 1 | aberto | `devops` | recusar o *override* com `VERCEL_ENV` ≠ `development` |
| D-016 | P3 | perf | JS da landing ≈ 154 KiB (> 150 KB, guia) | `resource-summary`: `script` 157 843 bytes em 9 pedidos | Lighthouse | 1 | aberto | growth/builder | orçamento de JS no CI |
| D-017 | P3 | perf | `/pt/pricing` móvel com LCP 2,4 a 2,5 s | 3 execuções, nota 95 a 98 | Lighthouse | 1 | aberto | growth/builder | |
| D-018 | P3 | seo | Meta descrições das 4 páginas legais curtas (31 a 49) | extração das 12 páginas | `curl` | 1 | aberto | growth | |
| D-019 | P3 | ux | Cabeçalho de ~145 px (público) e ~240 px (sessão) em 360 px sem menu recolhido | capturas `pt-360-*` | `docs/qa-screens/` | 1 | aberto | growth/builder | |
| D-020 | P3 | processo / pagamentos | O fecho operacional de D-001 não está escrito para o fundador (SEC-13) | `HUMAN_TASKS.md` não tem a tarefa do *webhook* com os **11** eventos de `HANDLED_EVENT_TYPES`; `02-business.md` e `04-architecture.md` ainda dizem 9; sem isso o Stripe nunca entrega `async_payment_succeeded` e o defeito volta | `06-security.md` SEC-13 | 2 | aberto | orquestrador / `devops` (antes do `launch`) | linha na `launch-readiness`; correr `reconcile-stripe` na 1.ª semana |
| D-021 | P3 | privacy | *Hash* do email em `trial_grants` é SHA-256 sem sal (SEC-14) | risco aceite pelo auditor; só `service_role` lê a tabela | `06-security.md` SEC-14 | 2 | aberto | `architect` + `legal` | HMAC com segredo próprio, só para concessões novas |
| D-022 | P3 | segurança / capacidade | Isolamento de PDF: sem limite de fila nem prazo de espera; pára o trabalho mais antigo e não o culpado; instância por pacote de rota; vaga libertada antes de a *thread* sair; *worker* herda `process.env` (SEC-15 e `/code-review`) | revisão estática e de código; **não medido** num contentor de 1 vCPU / 2 GB (V-02). Sobe a P2 se mostrar morte do processo por memória ou *event loop* > 5 s | `06-security.md` SEC-15; `src/lib/pdf-isolation/index.ts`, `context.ts` | 2 | aberto | `fullstack-engineer` | V-02; teste «bomba mais recente + folha normal mais antiga»; *single-flight* no `finalize` |
| D-023 | P3 | privacy / logs | Lista de espera e levantamento registam por `console.error` com o objeto de erro (SEC-16) | `waitlist/handler.ts:22,80` | `06-security.md` SEC-16 | 2 | aberto | `fullstack-engineer` | forçar erro com um email na mensagem e verificar que não sai nos *logs* |
| D-024 | P3 | robustez (latente) | `job.bytes.slice()` não copia se `bytes` for um `Buffer` (devolve uma vista) e o `postMessage` transfere o `ArrayBuffer` inteiro | reproduzido em Node: `Buffer.slice()` partilha memória, `Uint8Array.slice()` copia. **Não alcançável hoje:** os dois adaptadores de armazenamento devolvem `Uint8Array` | `src/lib/pdf-isolation/index.ts` | 2 | aberto | `fullstack-engineer` | copiar com `new Uint8Array(job.bytes)`; teste com um `Buffer` |
| D-025 | P3 | test | O servidor e2e usa prazos curtos (`PDF_INSPECT_SECONDS=8`, `PROCESSING_BUDGET_SECONDS=30`) para todos os testes | risco de falha por carga de CPU em CI lento; **não observado**: 777/777 e 271/271 | `playwright.config.ts` | 2 | aberto | `fullstack-engineer` | prazos mais largos para os testes que não são do PDF hostil, ou um projeto separado |
| D-026 | P3 | operação | `async_payment_failed` só regista um aviso sem referência | o operador não consegue ligar o *log* ao checkout falhado | `src/lib/billing/webhook.ts:~234` | 2 | aberto | `fullstack-engineer` | incluir o id da sessão (não é dado pessoal) e emitir evento |
| D-027 | P3 | implantação | `purgedCountersSchema` exige `trial_grants`: com o código novo e a função SQL antiga, o passo `counters` da manutenção falha até a migração entrar (V-03) | só afeta a ordem de implantação | `src/lib/data/types.ts` | 2 | aberto | `devops` | pôr «migração antes do código» no *runbook*, ou `.default(0)` no esquema |

Descartado na triagem: o custo do `Array.shift()` na janela de eventos de teste (144 µs por evento, só em modo de teste).

Histórico de severidade: nenhuma severidade foi baixada. A reclassificação de uma parte de SEC-02 para P3 (D-021) é do auditor e está justificada em `06-security.md` §0.2.

## 11. Rondas de correção

| Ronda | Âmbito testado | Novos P0 / P1 / P2 / P3 | Corrigidos | Abertos no fim (P0 / P1 / P2 / P3) | Ronda limpa? |
|---|---|---|---|---|---|
| 0 | linha de base: `npm ci`, `check`, 230 e2e | 0 / 0 / 0 / 0 | n/a | 0 / 0 / 0 / 0 | sim |
| 1 | completo (e2e + QA, axe, Lighthouse, SEO, consentimento, segurança, exploratório, `--repeat-each=3`, mutações) | 0 / 0 / 6 / 13 | 0 | 0 / 0 / 6 / 13 | não (6 P2 > 5) |
| fix 1 | `civil-pt: qa — fix round 1` (D-001 a D-005) | | | | |
| **fix 2** | ronda de correção 2 do construtor (2026-11-29): **V-01** (verificação, não defeito) e **D-006**. Instalação limpa: `rm -rf node_modules .next && npm ci` (0 vulnerabilidades), `npm run check` ✅ (Biome 462 ficheiros, `tsc`, **1760** testes em 93 ficheiros, *build*, `verify:build`), `npm run test:e2e` ✅ **276/276** em 7,3 min (271 + 1 de `seo.spec.ts` + 4 de `qa-v01-worker-build.spec.ts`), `--repeat-each=3` sobre `qa-v01`, `seo` e `qa-t04` ✅ **48/48**. Mutação: tirar o `await parent` da página de preços faz falhar o teste unitário novo; o teste de falta de ficheiros do rasto falha como previsto | n/a (corrigir não procura defeitos novos) | **D-006** (corrigido) e **V-01** (provada localmente e a partir do rasto) | a QA re-verifica e fecha; sem P0/P1; P2 passa a 0 quando a QA fechar D-006 | n/a |
| **2** | completo e re-verificação: `npm ci`, `check`, 256 e 271 e2e, `--repeat-each=3` (777/777), teclado ×20, axe, Lighthouse, SEO, consentimento, segurança dinâmica, PDF hostil, iPhone 13 e Pixel 7, 84 capturas, 3 mutações das correções, `/code-review` ao diff | **0 / 0 / 0 / 8** (D-020 a D-027, todos resíduos das correções ou do processo) | **5** (D-001 a D-005) | **0 / 0 / 1 / 21** | **sim**: nenhum P0/P1 novo e nenhum P2 novo; o P2 aberto (D-006) vem da ronda 1 |

**Ronda de correção 2 (construtor): o que mudou, por causa-raiz.**

- **V-01.** Causa: o *worker* de PDF só estava provado com um carregador de TypeScript, não com a saída do *build*. O Turbopack do Next 16.4.6 emite-o como *chunk* próprio (`[worker thread]-…js`, um para rotas e outro para páginas) e o *bundle* arranca-o com `new Worker(__dirname + "/[worker thread]-….js", …)`. Correção: a prova passou a fazer parte do *build*: `npm run verify:build` (dentro de `npm run check`, depois do `next build`) falha se o *chunk* não existir, se alguma função que o pode arrancar (32) não o listar no seu `.nft.json`, ou se o *worker* não ler uma folha quando arranca só com os ficheiros do rasto copiados para uma pasta vazia. Teste de regressão: `tests/e2e/qa-v01-worker-build.spec.ts` (4) com o código em `tests/support/worker-build.ts`; `GET /api/dev/state?isolation` (só em modo de teste) confirma que o servidor do e2e corre `worker`. Evidência adicional, de uma só vez e fora do repositório: servidor mínimo (`output: "standalone"` numa cópia, movido para fora da árvore, 88 MB), 26/26 nos e2e do PDF hostil, do carregamento e do processamento. Detalhe e passos do *smoke* na Vercel: `06-security.md` §0.9.
- **D-006.** Causa: um `openGraph` ou `twitter` definido por uma página substitui o objeto do segmento pai, imagens incluídas. Correção: `buildSocialMetadata` recebe o `parent` resolvido e reaproveita as imagens da *layout*; as páginas de preços e legais passam `await parent`. Testes de regressão: `tests/unit/seo.test.ts` (3) e `tests/e2e/seo.spec.ts` (todas as URLs do *sitemap*).
- **Não feito (fora do pedido):** D-015, D-022 a D-027 e os restantes P3 ficam como estavam.

Critério de saída `standard` (≤ 3 rondas, 0 P0/P1, ≤ 5 P2 com dono e justificação, última ronda sem novos P0/P1): **cumprido na ronda 2.** Não é necessária ronda 3, salvo se o construtor fechar D-006 (verificação de 5 minutos, `seo.spec.ts`) e a QA a quiser confirmar antes do `launch`.

## 12. Lacunas e riscos residuais

| # | Não verificado / risco | Porquê | Quem e quando verifica | Tarefa |
|---|---|---|---|---|
| L-1 | Safari, Firefox, telemóveis reais (iPhone, Android), leitor de ecrã real. **Emulação de iPhone 13 e Pixel 7 em Chromium: feita nesta ronda** | só Chromium na sandbox; a emulação não prova o motor WebKit | fundador antes do lançamento (10 min), a registar em `HUMAN_TASKS.md` pelo orquestrador | HT a criar |
| L-2 | **Correção das quantidades em plantas reais de concurso** (gate G-GEO inconclusivo, ADR 0006): o motor foi testado só com folhas sintéticas | PDF reais nunca entram no repositório | fundador com 2 a 3 PDF reais através de `npm run ggeo`; decisão de lançamento | HT a confirmar com o fundador |
| L-3 | `npm run test:pg` (Postgres 16 real) e o adaptador Supabase real não corridos pela QA (inclui a purga de `trial_grants` em SQL real) | sem servidor Postgres nem conta Supabase | `devops-engineer` na ligação ao projeto; QA do `launch` | tarefa E |
| L-4 | Pagamento real (Stripe *live* e métodos assíncronos reais), fatura, entrega de email (SPF/DKIM), Sentry real, analítica real | exigem contas, domínio e HT-04 a HT-07 | `09-launch` com *smoke test* (`BASE_URL=… npm run test:smoke`) | tarefas A, B, G, H |
| L-5 | **V-01, só o *runtime* da Vercel:** o isolamento de PDF numa *preview* (carregar e processar `app/fixtures/vector-a2.pdf`; sem `Cannot find module … [worker thread]` nos *logs*) e **V-02**: capacidade num contentor de 1 vCPU / 2 GB. **Ronda de correção 2:** o *build* de produção, os ficheiros que o *build* manda enviar por função e um servidor mínimo fora da árvore do projeto já foram provados (`06-security.md` §0.9); o que sobra é o *smoke* de ≈ 10 minutos com a conta e o *token* da Vercel do fundador (passos em §0.9) | só se pode fazer com a conta Vercel do fundador (nenhuma sessão da fábrica a tem) | `devops-engineer` / QA de lançamento, **bloqueia o lançamento** (V-01, P1 se falhar) | — |
| L-6 | Lighthouse contra o URL real (CDN, TLS, HTTP/2) e Core Web Vitals reais | só o build local foi medido | `devops-engineer` após a *preview*; depois `docs/10-growth.md` | — |
| L-7 | Carga (autocannon) e latência dos endpoints de processamento em *serverless* | sem endpoint público de leitura relevante | QA de lançamento | — |
| L-8 | `docs/09-launch.md` (runbook) ainda não existe; os 8 *runbooks* de `docs/runbooks/` existem | a fase `launch` está pendente | `devops-engineer` | — |
| L-9 | Marcadores `[A PREENCHER PELO FUNDADOR]` e `PENDING_FOUNDER` no rodapé e nas páginas legais | HT-04 e HT-05 abertas; um teste e2e falha de propósito se existirem num *build* de lançamento | fundador | HT-04, HT-05 |
| L-10 | Cobertura de linhas não recalculada depois do isolamento de PDF | informativa; sem quota | opcional no `launch` | — |

Defeitos P2/P3 adiados para o backlog de `10-growth`: D-016 a D-019.

## 13. Checklist G2 (parte de QA)

- [x] Zero P0/P1 abertos · [x] ≤ 5 P2 abertos com dono (1: D-006)
- [x] Axe sem graves/críticas (todas as rotas × idiomas × claro/escuro/contraste forçado × 3 larguras × 2 telemóveis emulados)
- [x] Lighthouse ≥ 90 nas 4 categorias na landing (mediana de 3, móvel e desktop, `pt` e `en`): 99 a 100
- [x] Páginas legais ativas em `pt` e `en`, ligadas no rodapé · [x] Consentimento antes de analítica verificado (`consent.spec.ts`)
- [x] Pagamentos de ponta a ponta em modo de teste (Passe, subscrição e **pagamento de confirmação tardia**, `us-08`, `us-12`, `qa-d001`)
- [x] Analítica e Sentry inertes sem variáveis de ambiente
- [ ] `docs/09-launch.md` em rascunho (L-8, a assinalar ao `devops-engineer`)
- [ ] Sem marcadores do fundador no *build* de produção: **depende de HT-04 e HT-05** (L-9)
- [x] `npm audit --omit=dev` sem high/critical · [x] sem segredos no repositório, no histórico nem no *bundle*
- [x] Suite estável: `--repeat-each=3` 777/777, sem intermitentes
- [ ] Verificações que só o fundador ou o `launch` podem fazer: V-01 no *runtime* da Vercel (L-5; o resto da V-01 está provado e protegido por `npm run check`), L-1, L-2, L-4

**Entregas para o orquestrador:** (1) acrescentar à tarefa A do fundador os 11 eventos do *webhook* e «só cartões ativos» (D-020); (2) registar em `HUMAN_TASKS.md` as verificações L-1 e L-2; (3) correr `factory.py set-phase civil-pt qa done --summary "2 rondas, P0/P1 abertos 0, P2 1 (D-006), axe 0, LH min 97 (pricing móvel; landing ≥ 99)"` e `validate` (a QA não alterou o estado da fase); (4) pôr V-01 (só o *smoke* na *preview*, passos em `06-security.md` §0.9) e V-03 no *runbook* de implantação.
