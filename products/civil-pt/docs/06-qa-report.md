# Relatório de QA e segurança — Rastoplan

> **Produto:** `civil-pt` · **Data:** 2026-11-28 · **Commit testado:** `214fb60` (código da aplicação, sem alterações pela QA; a árvore de trabalho ganhou apenas dois ficheiros de teste da QA) · **Profundidade:** standard · **Rondas:** 1/3 · **Auditores:** `qa-engineer` (este relatório) e `security-auditor` (relatório próprio: [`06-security.md`](06-security.md)), ambos independentes do construtor · **Depende de:** `05-build.md`, `04-architecture.md` §11

## 1. Veredicto

**REPROVADO nesta ronda 1** para o portão G2 (parte de QA), **por critério de saída e não por defeito bloqueante**: não há nenhum P0 nem P1 aberto, mas há **6 defeitos P2 abertos** e o critério `standard` admite no máximo 5 (e só com dono e justificação). Cada um tem dono e correção sugerida na secção 10. Uma ronda 2 que feche os P2 D-001 a D-006 deixa o produto em condições de passar.

O que foi testado e os números principais: instalação limpa (`npm ci`), `npm run check` verde (lint, `tsc`, 1721 testes unitários, de contrato, de motor e de RLS em 92 ficheiros, build de produção); 230 testes e2e verdes na linha de base e 254 no conjunto final (os 24 novos são da QA); axe com **zero** violações graves ou críticas em todas as rotas, nos dois idiomas, em claro, escuro e contraste forçado; Lighthouse (mediana de 3) a **98 a 100** em desempenho e **100** em acessibilidade, boas práticas e SEO; `npm audit --omit=dev` com 0 vulnerabilidades; sem segredos no repositório, no histórico nem no *bundle*; 3 de 3 mutações deliberadas detetadas. O produto é bom: os defeitos encontrados são sobretudo de higiene de testes, de pagamentos assíncronos que só existem se o fundador os ativar, de privacidade (retenção) e de resiliência a PDF hostil.

**Maior risco residual (não é um defeito de código):** o motor de medição (US-04) só foi exercitado com folhas sintéticas. O gate G-GEO sobre PDF reais de concursos continua inconclusivo (ADR 0006): a correção das quantidades em plantas reais não está provada por nenhum teste desta ronda. Ver secção 12.

**O que o fundador ainda tem de verificar:** Safari e Firefox, telemóveis reais, pagamento real e entrega de email (secção 12). Os marcadores `[A PREENCHER PELO FUNDADOR]` visíveis no rodapé e nas páginas legais são as tarefas abertas HT-04 e HT-05 (bloqueiam o lançamento, não a QA).

| P0 abertos | P1 abertos | P2 abertos | P3 abertos | Axe graves/críticas | Lighthouse mínimo (mediana de 3, landing) | `npm audit` high/critical | Segredos no repo |
|---|---|---|---|---|---|---|---|
| 0 | 0 | 6 | 13 | 0 | 99 (desempenho; as outras 3 categorias: 100) | 0 | 0 |

## 2. Ambiente e linha de base (ronda 0)

| Item | Valor |
|---|---|
| Node / npm | v22.23.5 / 10.9.9 |
| Versões | next 16.4.6 · react 19.3.1 · typescript 7.0.2 · vitest 5.1.2 · @playwright/test 1.65.1 · @axe-core/playwright 4.14.1 · lighthouse 13.6.0 (`npx lighthouse@latest`) |
| Sistema de teste | sandbox cloud Linux; Chromium `/opt/pw-browsers/chromium` (Chrome for Testing 158.0.8127.36), `CHROMIUM_PATH` definido |
| Flags e adaptadores ativos | `ALLOW_TEST_ADAPTERS=true` (só no e2e e no servidor local), `DATA_ADAPTER=memory`, `AUTH_ADAPTER=mock`, `STORAGE_ADAPTER=memory`, `EMAIL_ADAPTER=console`, `PAYMENTS_ADAPTER=mock`, `PAYMENTS_LIVE=false`, `PROCESSING_MODE=after`, `AI_ENABLED=false`, analítica `plausible` (com consentimento), `NEXT_PUBLIC_INDEXABLE=true` |
| Dados | contas e folhas de demonstração e PDF sintéticos gerados por *script*; nenhum dado pessoal real |
| Terceiros | todos simulados: Stripe (mock com eventos assinados de teste), Resend (consola), Supabase (memória e PGlite), Plausible (bloqueado até haver consentimento) |

Linha de base (clean install: `rm -rf node_modules .next && npm ci`, 0 vulnerabilidades): `npm run check` ✅ (Biome 338 ficheiros, `tsc`, 92 ficheiros e 1721 testes, `next build`) · `CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e` ✅ **230/230** em 4,6 min · build de produção ✅.

Ressalva da última execução completa (com os testes novos): **253/254**, a falha é o teste intermitente D-004. Ver secção 3.

## 3. Resultados por camada (pirâmide)

| Camada | Nº de testes | Passam | Falham | Saltados | Notas |
|---|---|---|---|---|---|
| Unitários, motor, contrato (memória contra SQL em PGlite) e RLS | 1721 em 92 ficheiros (`npm test`) | 1721 | 0 | 0 | cobertura de linhas em `src/lib`: **88,6 %** (informativa); `data` 97 %, `engine` 97 %, `ops` 97 %, `map` 94,5 %, `billing` 90 %, `auth` 82 %; `viewer` 40,6 % e `pdf-client` 0 % são código de navegador (canvas, pdf.js) exercitado só pelo e2e |
| Integração / API | incluída na linha acima (`tests/contract`, `tests/rls`, `*-handlers.test.ts`) e as sondas diretas da QA (secção 8) | todas | 0 | 0 | 200/400/401/403/404/429 cobertos nos *handlers* e provados contra o servidor: 401 sem sessão, 403 com origem alheia, 429 na lista de espera, no OTP e na verificação |
| Postgres 16 real (`npm run test:pg`) | — | — | — | não corrido | precisa de servidor Postgres (`PG_TEST_URL`); não há servidor na sandbox. **Lacuna L-3** |
| e2e (Playwright) | 254 (230 do construtor + 21 de `qa-explore.spec.ts` + 3 de `qa-us-04-en.spec.ts`) | 253 | 1 (D-004) | 0 | `--repeat-each=3` sobre o conjunto de 251: **745 passam, 6 falham** (D-004 e D-005), ver abaixo |

Proporção real ≈ 87 % unitários e de contrato, 13 % e2e (a camada de API está dentro dos primeiros): mais pesada em baixo do que o alvo 70/20/10, por escolha do construtor (contratos executáveis em memória e em SQL) e sem risco aparente.

**Força dos testes (partir 3 funções de propósito), `npx vitest run` completo em cada uma, restaurada a seguir (`git status` limpo):**

| Mutação | Resultado |
|---|---|
| `src/lib/billing/rules.ts`: reembolso `Math.floor` → `Math.ceil` | detetada: 2 testes falham |
| `src/lib/map/quantities.ts`: unidade m² passa a usar o perímetro | detetada: 14 testes falham |
| `src/lib/billing/rules.ts`: validade do lote +1 dia | detetada: 4 testes falham |

**Teste de repetição (flake), `npx playwright test --repeat-each=3`, 753 execuções, 745 passam, 6 falham em 2 causas distintas:**

1. **D-005**: três testes não são repetíveis no mesmo servidor porque dependem de estado global do servidor em memória: `US-03.3` (a escala da folha 1 da Ana fica 1:200 depois da 1.ª repetição), `US-08.1` (os 10 lugares do preço de fundador são globais e ficam tomados) e dois testes da lista de espera (`validates input`, `rate limits repeated requests from one IP`) que partilham o balde do mesmo IP. O `docs/05-build.md` §2 já avisa que um servidor que fica de pé mantém a memória; a regra da QA é que um teste que só passa à primeira não é um teste estável (P2).
2. **D-004**: `US-05.5 … the sheet itself answers the keyboard` falha de forma intermitente: 3 em 20 execuções com 4 *workers* e 1 em 1 na execução completa final. Causa provável (do teste, não do produto): `zoomed` é lido sem `expect.poll` logo a seguir ao 2.º `+`, antes de o enquadramento o aplicar; o `-` seguinte repõe exatamente esse valor e a comparação `< zoomed` falha (`Expected < 0.64256, Received 0.64256`). Correção: esperar com `poll` que a escala ultrapasse `fit * 1.8` antes de ler `zoomed`.

## 4. Rastreabilidade história → testes

Todos os testes e2e das histórias correm com o servidor de produção local. Viewport por omissão do Playwright (Desktop Chrome, 1280×720); os 360 px e 390 px das histórias aparecem onde indicado e, para todas as páginas, no varrimento da QA (`qa-explore.spec.ts`, 360 / 768 / 1440 × `pt` / `en`).

| História | Prioridade | Testes e2e (ficheiro: nº) | Caminho de falha coberto | Idiomas | 360 px | Resultado |
|---|---|---|---|---|---|---|
| US-01 Entrar com o email | must | `us-01-sign-in.spec.ts`: 14 | email incompleto (US-01.4), código errado e bloqueio, *scanner* de email (US-01.3) | pt, en | varrimento QA | ✅ |
| US-02 Projeto, carregamento direto, apagar | must | `us-02-projects-upload.spec.ts`: 13 | `.dwg`, > 50 MB, > 40 páginas rejeitados (US-02.3) | pt, en | varrimento QA | ✅ |
| US-03 Escala da folha | must | `us-03-scale.spec.ts`: 11 | sem texto de escala bloqueia «Processar» (US-03.2) | pt, en | varrimento QA | ✅ (US-03.3 não é repetível, D-005) |
| US-04 Motor vetorial e estado do processamento | must | `us-04-processing.spec.ts`: 6 (pt) + **`qa-us-04-en.spec.ts`: 3 (QA, en)** | folha só imagem, PDF danificado, falha no processamento (nada é cobrado) | pt, en | varrimento QA | ✅ (**lacuna de idioma fechada pela QA**: o construtor só tinha pt) |
| US-05 Rever sobre a folha e pergunta de confiança | must | `us-05-review.spec.ts`: 25 | rejeitar e anular, folha devolvida, CSP, ficheiros em falta | pt, en | sim | ✅ (US-05.5 intermitente, D-004) |
| US-06 Mapa de quantidades e Excel | must | `us-06-map.spec.ts`: 16 | exportação bloqueada sem atribuições (US-06.3), artigos sem designação | pt, en | sim | ✅ |
| US-08 Avaliação, lotes, quota e subscrição | must | `us-08-billing.spec.ts`: 13 · `us-08-quota.spec.ts`: 5 | pagamento falhado e graça (US-08.8), recusa de 2.ª subscrição, 6.ª folha da avaliação | pt, en | sim | ✅ (US-08.1 não é repetível, D-005) |
| US-12 Passe Concurso | must | `us-12-pass.spec.ts`: 13 | evento repetido não duplica (US-12.2), reembolso parcial (US-12.4) | pt, en | sim | ✅ |
| US-11 Projeto de exemplo | should (feita) | `us-11-sample.spec.ts`: 6 | sem sessão responde 401 | pt, en | sim | ✅ |
| US-15 Exportar e apagar a conta | should (feita) | `us-15-account.spec.ts`: 7 | limites por hora, teclado | pt, en | sim | ✅ |
| Transversais | | `consent.spec.ts`: 10 · `legal.spec.ts`: 6 · `seo.spec.ts`: 9 · `waitlist.spec.ts`: 12 · `routing.spec.ts`: 13 · `foundation.spec.ts`: 6 · `smoke.spec.ts`: 8 · `withdrawal.spec.ts`: 4 · `a11y.spec.ts`: 7 · `a11y-routes.spec.ts`: 1 (4 execuções) | | pt, en | | ✅ |

Histórias must sem teste automatizado de ponta a ponta: **nenhuma**. As restantes *should* do PRD (US-07, 09, 10, 13, 14, 16, 17, 18) são *won't* por decisão do PRD §5.1 e não foram testadas.

Testes que a QA acrescentou (ficheiros em `app/tests/e2e/`, a manter na suite): `qa-explore.spec.ts` (varrimento `@qa`, charters e adaptações WCAG, 21 testes) e `qa-us-04-en.spec.ts` (3 testes). Ambos passam no Biome e no `tsc`.

## 5. Acessibilidade (WCAG 2.2 AA)

| Cobertura | Idiomas | Viewport | Axe graves/críticas | Axe moderadas/menores | Teclado | Evidência |
|---|---|---|---|---|---|---|
| Todas as 15 rotas de `tests/support/routes.ts` (públicas e com sessão, incl. revisão de folha, mapa, conta, pagamento de teste, 404) em modo **claro e escuro** | pt, en | 1280 | **0** | 0 (o conjunto de etiquetas inclui `best-practice`) | ver abaixo | `a11y-routes.spec.ts` (4 execuções, passam), `a11y.spec.ts` (7) |
| Varrimento da QA: 9 páginas públicas + 5 páginas com sessão × `pt`/`en` × **360, 768 e 1440 px** | pt, en | 360 / 768 / 1440 | **0** | 0 | | `qa-explore.spec.ts` (12 testes de varrimento) |
| **Contraste forçado** + movimento reduzido nas 4 páginas principais | pt, en | 1280 | **0** | 0 | | `qa-explore.spec.ts › adaptations` |
| Estados não predefinidos: banner de consentimento aberto e depois de responder, formulário da lista de espera com erros, estados «Em fila», «A processar», «Pronta», «Falhou» | pt, en | 1280 | **0** | 0 | | `a11y.spec.ts`, `qa-us-04-en.spec.ts` |

Manual e semiautomático (checklist `factory/checklists/accessibility.md`):

| Item | Resultado |
|---|---|
| AX-01, AX-02 axe sem graves; moderadas ≤ 3 | ✅ 0 e 0 |
| AX-03 Lighthouse acessibilidade | ✅ 100 em `/pt`, `/en`, `/pt/pricing`, mobile e desktop (secção 6) |
| PE-04 reflow a 320 px sem *scroll* horizontal | ✅ `/`, `/pricing`, `/entrar`, `/legal/privacy` em pt e en (`qa-explore.spec.ts › adaptations`) |
| PE-05 espaçamento de texto do WCAG (linha 1,5, letras 0,12 em, palavras 0,16 em, parágrafo 2 em) | ✅ sem *scroll* horizontal a 320 px com o CSS injetado |
| PE-08 modo escuro e contraste forçado | ✅ axe a zero nos dois |
| OP-01, OP-02 teclado e foco visível | ✅ 14 paragens no banner e no cabeçalho a 360 px, todas com indicador de foco; Tab, Enter, `R`, `Ctrl+Z` e a pergunta de confiança só com o teclado (`us-05-review.spec.ts`, US-05.5: sem nenhuma violação de qualquer gravidade) |
| OP-04 banner de consentimento operável por teclado | ✅ `consent.spec.ts` e QA: Enter em «Rejeitar» fecha-o |
| OP-09 `prefers-reduced-motion` | ✅ nenhuma animação infinita ativa com `reduce` |
| OP-07 `<title>` único por rota e idioma, um `h1` por página | ✅ 6 páginas públicas × 2 idiomas (12 títulos, 23 a 57 caracteres) sem repetidos e 9 rotas públicas por idioma no varrimento; 1 `h1` em todas as páginas do varrimento |
| UN-01 `<html lang>` | ✅ `en` e `pt-PT` |
| UN-03 erros anunciados e associados | ✅ `waitlist.spec.ts`, `us-01-sign-in.spec.ts` (`role="alert"` visível nos erros de rede e de 500 no charter da QA) |
| Leitor de ecrã real (VoiceOver, NVDA) | **não verificado** (lacuna L-1) |

Itens `fail`: nenhum de acessibilidade. Observação P3 (D-019): em ecrãs de 360 px o cabeçalho ocupa cerca de 145 px (público) e 240 px (área com sessão) antes do conteúdo, sem menu recolhido.

## 6. Desempenho

Comando: `CHROME_PATH=/opt/pw-browsers/chromium npx --yes lighthouse@latest <url> --only-categories=performance,accessibility,best-practices,seo --chrome-flags="--headless=new --no-sandbox"` (3 execuções por página e perfil; `--preset=desktop` para desktop), contra o build de produção em `http://localhost:3100`. `environment.benchmarkIndex` do anfitrião: 1440 a 2045 (a nota de calibração do playbook indica ≈ 1130 numa página trivial que fez 87 em desempenho móvel; aqui o anfitrião foi mais rápido e o ruído foi baixo).

| Página | Perfil | Desempenho (3 runs → mediana) | Acessibilidade | Boas práticas | SEO | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| `/pt` | móvel | 100 / 99 / 98 → **99** | 100 | 100 | 100 | 0,9 s | 0 | 90 a 160 ms |
| `/en` | móvel | 100 / 99 / 99 → **99** | 100 | 100 | 100 | 0,9 s | 0 | 80 a 100 ms |
| `/pt` | desktop | 100 / 100 / 100 → **100** (1 run com `NO_NAVSTART`, repetida) | 100 | 100 | 100 | 0,3 s | 0 | 0 ms |
| `/pt/pricing` | móvel | 98 / 95 / 98 → **98** | 100 | 100 | 100 | **2,3 a 2,5 s** | 0 | 70 a 170 ms |
| `/pt/pricing` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,2 a 0,3 s | 0 | 0 a 10 ms |

Todos os alvos cumpridos (≥ 90 em tudo; desktop ≥ 95; LCP ≤ 2,5 s; CLS ≤ 0,1; TBT ≤ 200 ms). Registos de dados em `$SCRATCH/lh/*.json` (não vão para o git).

- Peso do 1.º carregamento da landing: 208 KiB em 19 pedidos; **JS 157 843 bytes transferidos em 9 pedidos** (≈ 154 KiB; guia ≤ 150 KB gzip: ligeiramente acima, D-016, P3); documento 16 KB; CSS 8,7 KB; zero imagens, zero fontes externas, zero pedidos de terceiros antes do consentimento.
- `/pt/pricing` em móvel tem o LCP no limite (2,3 a 2,5 s) apesar da nota 95 a 98: D-017 (P3), regista-se para não degradar.
- Carga de API (`autocannon`): **não corrida** por não haver pontos de API de leitura públicos relevantes (o produto é `ai-app` com IA dormente, sem endpoint de IA). `/api/health` respondeu 200 com `{"status":"ok","version":"0.1.0","db":"ok"}`. Há 50 000 elementos a 300 ms no e2e do construtor (US-05.6).

## 7. SEO e consentimento (técnico)

| Verificação | Resultado | Evidência |
|---|---|---|
| `robots.txt` (permite `/`, bloqueia `/api/`, aponta o *sitemap*) e `sitemap.xml` com as 12 URLs (6 páginas × 2 idiomas, incluindo as 4 legais) e `xhtml:link` recíprocos | ✅ | `curl -s localhost:3100/robots.txt`, `/sitemap.xml`; `seo.spec.ts` |
| Título único (≤ 60 caracteres; 23 a 57 medidos) e descrição; um `h1` | ✅ títulos; ⚠️ descrições das 4 páginas legais têm 31 a 49 caracteres (D-018, P3); home 150 a 155, preços 126 a 131 | script de extração sobre as 12 páginas |
| `canonical` auto-referente e absoluto; `hreflang` `en`, `pt-PT`, `x-default` recíprocos em todas as páginas | ✅ | `curl` + script; `<html lang>` `en` / `pt-PT` |
| OG/Twitter e JSON-LD válidos | ⚠️ home: `og:image` presente (`/pt/opengraph-image` responde 200 `image/png`) e JSON-LD `FAQPage`, `SoftwareApplication`, `Organization`, `WebSite` válidos; **preços e páginas legais não têm `og:image`** (os seus `openGraph` não herdam a imagem) → **D-006 (P2)** | `curl -s …/pt/pricing \| grep og:` |
| 404 real | ✅ `/pt/nada` → 404 (e a página de 404 tem um `h1` e passa axe) | `curl -w '%{http_code}'` |
| Sem `noindex` com `NEXT_PUBLIC_INDEXABLE=true`; sem a variável, as previsões enviam `X-Robots-Tag: noindex, nofollow` | ✅ | `seo.spec.ts`, `indexing.test.ts` |
| **Zero pedidos a analítica e zero cookies de analítica antes do consentimento; aceitar → carrega; recusar → nada; decisão alterável no rodapé; `track()` só depois do consentimento** | ✅ | `consent.spec.ts` (10 testes), Lighthouse: 0 pedidos de terceiros no 1.º carregamento |
| Política de cookies = o que se observa | ✅ observado com um navegador novo em `/pt`: antes de decidir, **0 cookies, 0 chaves de `localStorage` e pedidos só a `localhost:3100`**; depois de «Rejeitar», só o cookie `consent` e a chave `consent` (a política de cookies descreve a escolha de consentimento a 180 dias); a tabela da política é verificada contra o código em `docs/05-build.md` §7.4 | script Playwright de 2026-11-28; `consent.spec.ts`, `legal.spec.ts` |
| Páginas legais (privacidade, termos, cookies, aviso legal) em `pt` e `en`, ligadas no rodapé de todas as páginas, com Livro de Reclamações | ✅ as 4 páginas legais respondem 200 em `pt` e em `en` | `legal.spec.ts`, varrimento QA |
| Consumidores: sem função de livre resolução (B2B) | ✅ `/withdraw` e `POST /api/withdrawal` respondem 404 | `withdrawal.spec.ts` |

## 8. Segurança (OWASP ASVS nível 1)

A auditoria completa, independente do construtor, está em **[`06-security.md`](06-security.md)** (revisão estática de todo o servidor, das 8 migrações SQL, da CSP e dos testes; 0 P0, 0 P1, 3 P2, 9 P3). A QA **confirmou por execução** o que aquela ronda deixou «por confirmar» e fez as seguintes sondas dinâmicas contra o build de produção local:

| Área (ASVS) | Verificação da QA | Resultado | Defeitos |
|---|---|---|---|
| Dependências | `npm audit --omit=dev --audit-level=high`: `found 0 vulnerabilities`, exit 0; `npm outdated`: só menores/patch e `@types/node` 22 → 26 (de propósito, segue o *runtime*) | ✅ | |
| Segredos (S-01 a S-04) | `git ls-files \| grep .env` → só `.env.example`; `git grep` dos padrões `sk_live/whsec/sk-ant/AKIA/PRIVATE KEY` → só o literal de teste `sk_live_abcdefghijklmnop12345` em `tests/unit/ops-sentry.test.ts:238`; `git log --all -S'sk_live'` → só os *commits* desse mesmo teste; `grep -rEl 'service_role\|sk_live\|sk-ant-' .next/static` → vazio; sem `*.map` em `.next/static` | ✅ | |
| Autenticação e autorização | sem sessão: `/api/projects/<uuid>/sheets` e `/api/sheets/<uuid>/geometry-url` → 401; `/pt/app/projetos` → 302 para `/pt/entrar?next=…`; escrita com `Origin: https://evil.example` → 403; `?next=https://evil.example` não redireciona para fora; `/api/internal/process-queue` sem segredo → 401. IDOR e RLS: matriz por tabela e teste de dois utilizadores em `tests/rls/rls.test.ts` (32 testes, passam) e `403/404` por origem alheia nos *handlers* | ✅ | |
| Limites de débito e abuso | 60 pedidos a `/api/auth/otp` com o mesmo IP: 3 × 202 e 57 × 429; 60 a `/api/waitlist`: 5 × 400 e 55 × 429; 12 códigos errados em `/api/auth/verify`: bloqueio 429 a partir do 5.º | ✅ | (SEC-05, SEC-06, SEC-07 são P3 do auditor) |
| Entradas hostis | corpus (`<img onerror>`, `"><script>`, `' OR 1=1--`, `${7*7}{{7*7}}`, 5000 caracteres, byte nulo) no nome do projeto: nenhum 5xx, nada executado, nada refletido sem escapar (`window.__xss` indefinido); 7 emails inválidos no OTP e 12 sondas com corpos e identificadores malformados, campos extra (`role`, `user_id`, `amount`), webhook sem assinatura: sempre 4xx, nunca 5xx | ✅ | |
| Cabeçalhos e transporte | `curl -sI`: HSTS 2 anos com subdomínios, `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, COOP, CSP completa (`object-src 'none'`, `frame-ancestors 'none'`, `connect-src` só o necessário), sem `X-Powered-By`; **sem** `Access-Control-*` com `Origin: https://evil.example` | ✅ (CSP com `unsafe-inline` = SEC-08, P3) | D-014 |
| Webhooks | assinatura inválida → 4xx (`waitlist.spec.ts` e `billing-handlers.test.ts`), tolerância 300 s, evento repetido idempotente (`us-12-pass.spec.ts` US-12.2), pagamento só com `payment_status=paid` | ✅ | **D-001** (SEC-01: faltam os eventos assíncronos) |
| Lógica de negócio | preço só vem do servidor (`CheckoutSchema` só aceita `offer`); `amount` extra ignorado; livro-razão com concorrência provada em Postgres 16 real pelo construtor (`tests/pg`, **não repetido pela QA**) | ✅ com a ressalva L-3 | |
| Logs e privacidade | registos e Sentry sem dados pessoais (testes `ops-sentry`, `core-logger`); exportar e apagar conta provados em `us-15-account.spec.ts`; **`trial_grants` guarda hash sem purga contra os 12 meses prometidos** | ⚠️ | **D-002** (SEC-02) |
| Configuração | `/api/health` revela só `status`, `version`, `db`; erros em `problem+json` sem *stack*; adaptadores de teste recusados em produção (`foundation.spec.ts`, `env.test.ts`, `instrumentation.test.ts`); `/api/dev/*` só existe com os cinco adaptadores de teste (neste servidor de QA responde; em produção o arranque falha antes) | ✅ | D-015 (SEC-12) |
| PDF hostil (T-04) | revisão estática do auditor: pdf.js corre no *event loop* do pedido, sem *worker thread* com prazo duro | ⚠️ **não exercitado por execução** (as *fixtures* de abuso pedidas pelo auditor ainda não existem) | **D-003** (SEC-03) |

`/security-review` e `/code-review` sobre o diff completo do produto **não foram executados nesta ronda** (o produto é inteiro um diff de várias centenas de ficheiros e o `security-auditor` fez a revisão estática equivalente); a correr na ronda 2 sobre o diff das correções de D-001 a D-003 (L-5).

Ameaças do modelo (`04-architecture.md` §11) exercitadas: T-01 (RLS, caminhos do armazenamento), T-02 (webhook), T-06 (livro-razão), T-07 (limites), T-10 (adaptadores de teste em produção), T-11 (fórmulas no Excel), T-12 (XSS por nome de ficheiro), T-13 (preço vindo do cliente), T-14 (origem e redirecionamentos), T-16 (rotas internas): ✅. **Não cobertas por execução:** T-04 (PDF hostil, D-003), T-05 (corrida do bloqueio, SEC-05) e T-08 (Sentry real, sem DSN).

## 9. Teste exploratório

Capturas em `$SCRATCH/shots/` (146 imagens: `pt` e `en` × 360, 768 e 1440 px × 14 rotas) — as principais foram revistas visualmente, em `docs/qa-screens/` ficam 4 (as outras são volumosas e não vão para o git). Verificações automáticas em cada rota (`qa-explore.spec.ts`): sem *scroll* horizontal, sem erros na consola nem em `pageerror`, sem pedidos falhados nem respostas 5xx, sem `{{`, `lorem`, `TODO`, `(placeholder)`, `acme.example`, `undefined`, `[object Object]` ou `NaN`, `h1` único, título presente, axe sem graves. Todas passam nos 12 testes do varrimento.

Marcadores do fundador observados em todas as páginas com rodapé (3 ocorrências de `[A PREENCHER PELO FUNDADOR]`): **esperados**, são as tarefas abertas HT-04 e HT-05; bloqueiam o lançamento, não são defeito de código.

| Charter | Resultado | Defeitos |
|---|---|---|
| Visitante pela 1.ª vez (teste dos 5 segundos), `/pt` a 360 e 1440 px | O título («Cada quantidade, com rasto até à folha»), a promessa e o botão «Pedir demonstração» estão acima da dobra, com o banner de consentimento a cobrir o corpo do texto até se responder; o público (orçamentistas de pavimentos, arranjos exteriores e redes) e o limite («só lê PDF vetorial exportado de CAD, não lê DWG») ficam claros. Banner com «Rejeitar» e «Aceitar» de igual destaque | D-019 (P3, cabeçalho alto em móvel) |
| Entradas hostis em todos os formulários e rotas | Corpus completo nos nomes de projeto, 7 emails inválidos no OTP, 12 corpos malformados: sempre 4xx, nada executa | nenhum |
| Interromper o pagamento (duplo clique, repetir) | 4 `POST /process` em paralelo para a mesma folha: aceites ou recusados (200/202/409/429), **debita exatamente 1 folha** (livro-razão idempotente) | nenhum |
| Rede lenta, *offline* e respostas 500 | Com `/api/auth/otp` a responder 500 e depois com a rede desligada, o formulário de entrada mostra um `role="alert"` e continua utilizável; nenhum *stack* nem `TypeError` no ecrã | nenhum |
| Conteúdo muito longo / vazio | nome de projeto com 5000 caracteres aceite ou recusado sem 5xx; estados vazios («Ainda não há capítulos», «Ainda não há compras», «Nenhum grupo realçado») com texto e sem botões mortos | nenhum |
| Só teclado · zoom do navegador | 14 paragens com foco visível no banner e no cabeçalho a 360 px; reflow a 320 px sem *scroll*; espaçamento de texto do WCAG sem perda | nenhum |
| Trocar de idioma a meio do fluxo · sessão expirada · dois separadores | Troca pt/en mantém a página (`routing.spec.ts`, 13 testes); sessão ausente redireciona com `?next=` e regressa (`us-01`, US-01.7) | nenhum |
| Emulação de dispositivos (iPhone 13, Pixel 7) | **Não corrida** nesta ronda; cobertura de 360 px por viewport em todas as páginas | L-1 |

Observação (não é defeito): o botão «Choose File / No file chosen» do carregamento é o controlo nativo do navegador e assume o idioma do navegador, não o da página (nas capturas, Chromium em inglês).

## 10. Registo de defeitos

IDs `D-nnn` atribuídos pela QA; `SEC-nn` é o identificador provisório do `06-security.md` (a severidade é a do auditor). Estado: **aberto** em todos (ronda 1). A correção e o teste de regressão são tarefa do construtor (`fullstack-engineer`), com verificação por outra pessoa.

| ID | Sev | Área | Título | Passos / esperado / obtido | Evidência | Ronda | Estado | Correção (commit) | Teste de regressão (sugerido) |
|---|---|---|---|---|---|---|---|---|---|
| D-001 | P2 | security / pagamentos | Pagamentos de confirmação tardia (Multibanco, SEPA, …) cobram e nunca concedem folhas (SEC-01) | Ativar um método assíncrono no painel Stripe; o cliente paga; `checkout.session.completed` chega com `payment_status != "paid"`. **Esperado:** quando o pagamento fica confirmado, o lote é concedido. **Obtido:** `webhook.ts:191` devolve sem fazer nada e não há tratamento de `checkout.session.async_payment_succeeded` (`grep async_payment src/lib/billing` vazio). Só ocorre se o fundador ativar esses métodos | `06-security.md` SEC-01; `src/lib/billing/webhook.ts:191` | 1 | aberto | | `billing-webhook.test.ts`: evento assíncrono pendente + `async_payment_succeeded` concede 1 lote; repetido não duplica. Alternativa até haver correção: limitar o Checkout a `card` e registar a decisão em `HUMAN_TASKS` |
| D-002 | P2 | privacy | `trial_grants` guarda SHA-256 sem sal e sem purga, contra o prazo de 12 meses prometido (SEC-02) | **Esperado:** os registos de avaliação desaparecem aos 12 meses, como diz a Política de Privacidade. **Obtido:** nenhuma purga no *cron* de manutenção | `06-security.md` SEC-02 | 1 | aberto | | Contrato: com relógio injetado, `trial_grants` com > 12 meses é purgado pelo passo de manutenção; texto legal e `ropa.md` alinhados |
| D-003 | P2 | security / disponibilidade | pdf.js no *event loop* do pedido, sem prazo duro nem isolamento (SEC-03, T-04) | Conta de avaliação carrega um PDF estruturalmente patológico (grafo de páginas cíclico, `xref` enorme, XObjects de formulário aninhados): o pedido de outros utilizadores no mesmo servidor atrasa até 60 s (`finalize`) ou 300 s (`process`). **Não demonstrado por execução** (revisão estática) | `06-security.md` SEC-03; `src/lib/engine/pdf.ts:15-17`; `src/lib/documents/inspect.ts:53,74` | 1 | aberto | | `tests/engine`: *fixtures* de abuso (ciclo, `xref`, 100 000 operadores, 50 níveis de XObject) com tempo e RSS medidos; correr em `worker_threads` com `terminate()` ao fim de um prazo; outro pedido simultâneo ≤ 1 s |
| D-004 | P2 | test / flaky | `US-05.5 … the sheet itself answers the keyboard` é intermitente | `npx playwright test tests/e2e/us-05-review.spec.ts -g "the sheet itself answers the keyboard" --repeat-each=20 --workers=4`: 3 falham em 20; na execução completa final falhou 1. **Esperado:** passa sempre. **Obtido:** `Expected < 0.64256, Received 0.64256` na linha 442. Causa: `zoomed` lido sem `poll` antes de o 2.º `+` ser aplicado | `app/tests/e2e/us-05-review.spec.ts:437-442`; execuções de 2026-11-28 | 1 | aberto | | Esperar com `expect.poll(scale).toBeGreaterThan(fit * 1.8)` antes de ler `zoomed`; repetir `--repeat-each=20` sem falhas |
| D-005 | P2 | test / hygiene | Quatro testes e2e não são repetíveis no mesmo servidor (estado global em memória) | `npx playwright test --repeat-each=3`: falham `us-03-scale.spec.ts:186` (escala 1:200 deixada pela repetição anterior), `us-08-billing.spec.ts:46` (10 lugares de fundador globais), `waitlist.spec.ts:108` e `:139` (429 do balde do mesmo IP). **Esperado:** cada teste é independente da ordem e do número de execuções | `$SCRATCH/flake.log`; `docs/05-build.md` §2 (o aviso já existe) | 1 | aberto | | Conta de demonstração própria por teste no US-03.3; `reset` do estado de fundador/`/api/dev/*` antes do US-08.1; `clientIp()` único por teste na lista de espera; repetir `--repeat-each=3` sem falhas |
| D-006 | P2 | seo | Preços e páginas legais não têm `og:image` | `curl -s localhost:3100/pt/pricing \| grep og:` mostra `og:title/description/url/locale/type` e `twitter:card` mas nenhum `og:image`, e o mesmo em `en` e nas 4 páginas legais; na home, `og:image` existe. **Esperado:** `og:image` 1200×630 absoluto em páginas partilháveis (SE-30). **Obtido:** o `openGraph` de cada página substitui o do segmento e perde a imagem | extração das 12 páginas, secção 7 | 1 | aberto | | `seo.spec.ts`: `/{en,pt}/pricing` com `og:image` que responde 200 `image/png`; reutilizar `opengraph-image` do `[locale]` nos `generateMetadata` |
| D-007 | P3 | security | A API pública do Supabase contorna os limites da aplicação se a chave `anon` for conhecida (SEC-04) | Ver `06-security.md` SEC-04; `grep` de JWT no *bundle* não é conclusivo aqui (a chave não foi definida neste build) | `06-security.md` | 1 | aberto | | Migração a revogar escrita de `authenticated` em `projects`, `map_nodes`, `sheet_groups`, `profiles`; tarefa E do fundador |
| D-008 | P3 | security | Corrida entre `attemptStatus` e `attemptFailed`; bloqueio abusável; `rotateCode` por verificar (SEC-05) | `06-security.md` SEC-05 | `06-security.md` | 1 | aberto | | Contagem atómica em SQL; teste de concorrência |
| D-009 | P3 | security | `getClientIp` confia no primeiro `X-Forwarded-For` fora da Vercel (SEC-06) | Neste teste a QA fixou `x-forwarded-for` para isolar baldes, o que prova a confiança no cabeçalho | `06-security.md`; `src/lib/http.ts:10-13` | 1 | aberto | | Teste com e sem `VERCEL` |
| D-010 | P3 | security / abuse | Lista de espera e levantamento com limitador por instância; emails de terceiros sem dupla confirmação (SEC-07) | `06-security.md` SEC-07 | `06-security.md` | 1 | aberto | | |
| D-011 | P3 | security | CSP com `script-src 'unsafe-inline'` e `style-src 'unsafe-inline'` (SEC-08) | Confirmado com `curl -sI` | cabeçalho `Content-Security-Policy` (secção 8) | 1 | aberto | | Migrar para *nonce* (decisão de arquitetura) |
| D-012 | P3 | security / custo | Sem teto de armazenamento por conta (SEC-09) | `06-security.md` SEC-09 | `06-security.md` | 1 | aberto | | |
| D-013 | P3 | security | `readJsonBody` e `webhook` lêem o corpo sem teto sem `Content-Length` (SEC-10) | `06-security.md` SEC-10 | `06-security.md` | 1 | aberto | | |
| D-014 | P3 | security | `currentUser` trata qualquer erro de `getUser()` como anónimo; limites de Auth da Supabase por confirmar (SEC-11) | `06-security.md` SEC-11 | `06-security.md` | 1 | aberto | | |
| D-015 | P3 | security / config | `ALLOW_TEST_ADAPTERS` aceite em previsões Vercel; `/api/dev/*` lê códigos; `/api/billing/founder` sem limite; `?escolha=` abre pagamento sozinho (SEC-12) | Neste servidor de QA, `/api/dev/state` responde 200 sem sessão por estar nos adaptadores de teste, o que é esperado só com `ALLOW_TEST_ADAPTERS=true` | `06-security.md`; `curl localhost:3100/api/dev/state` | 1 | aberto | | Recusar `ALLOW_TEST_ADAPTERS` em qualquer `VERCEL_ENV` ≠ `development` |
| D-016 | P3 | perf | JS da landing ≈ 154 KiB transferidos (> 150 KB, guia) | `jq` ao `resource-summary` de `lh/pt-mobile-1.json`: `script` 157 843 bytes em 9 pedidos | Lighthouse | 1 | aberto | | Orçamento de JS no CI; rever componentes cliente do banner e do formulário |
| D-017 | P3 | perf | `/pt/pricing` em móvel com LCP 2,3 a 2,5 s (no limite) | 3 execuções: 2,3 s, 2,5 s, 2,4 s; nota 95 a 98 | Lighthouse `lh/pricing-mobile-*.json` | 1 | aberto | | Reduzir o conteúdo acima da dobra ou pré-carregar o elemento LCP |
| D-018 | P3 | seo | Meta descrições das 4 páginas legais curtas (31 a 49 caracteres) | `/pt/legal/legal-notice`: 32 caracteres. **Esperado:** descrição específica (checklist: > 50). **Obtido:** frase genérica de uma linha | extração das 12 páginas | 1 | aberto | | |
| D-019 | P3 | ux | Em 360 px o cabeçalho ocupa ~145 px (público) e ~240 px (área com sessão) sem menu recolhido | `docs/qa-screens/01-…`, `04-…` | capturas `pt-360-*` | 1 | aberto | | |

Histórico de severidade: nenhuma severidade foi baixada. **D-004 e D-005 não são defeitos do produto**, mas a regra da QA (zero tolerância a intermitência) fixa-os em P2.

## 11. Rondas de correção

| Ronda | Âmbito testado | Novos P0 / P1 / P2 / P3 | Corrigidos | Abertos no fim (P0 / P1 / P2 / P3) | Ronda limpa? |
|---|---|---|---|---|---|
| 0 | linha de base: `npm ci`, `check`, 230 e2e | 0 / 0 / 0 / 0 | n/a | 0 / 0 / 0 / 0 | sim |
| 1 | completo: e2e + QA, axe, Lighthouse, SEO, consentimento, segurança dinâmica e estática, exploratório, `--repeat-each=3`, mutações | 0 / 0 / 6 / 13 | 0 | **0 / 0 / 6 / 13** | **não** (6 P2 > 5) |

Critério de saída `standard` (≤ 3 rondas, 0 P0/P1, ≤ 5 P2 com dono e justificação, última ronda sem novos P0/P1): **não cumprido na ronda 1** (só o limite de P2). **Plano para a ronda 2**: fechar D-001 a D-006 (todos de correção pequena), repetir `--repeat-each=3` e `--repeat-each=20` no teste de teclado, exercitar o D-003 com *fixtures* de abuso, e executar `/security-review` e `/code-review` sobre o diff.

## 12. Lacunas e riscos residuais

| # | Não verificado / risco | Porquê | Quem e quando verifica | Tarefa |
|---|---|---|---|---|
| L-1 | Safari, Firefox, telemóveis reais (iPhone, Android), leitor de ecrã real | só Chromium na sandbox; a emulação de dispositivos não foi corrida | fundador antes do lançamento; QA de lançamento | a registar em `HUMAN_TASKS.md` pelo orquestrador, 10 min |
| L-2 | **Correção das quantidades em plantas reais de concurso** (gate G-GEO inconclusivo, ADR 0006): o motor foi testado só com folhas sintéticas | PDF reais nunca entram no repositório | fundador com 2 a 3 PDF reais de concursos através de `npm run ggeo`; decisão de lançamento | HT a confirmar com o fundador |
| L-3 | `npm run test:pg` (Postgres 16 real) e o adaptador Supabase real (`DATA_ADAPTER=supabase`) não corridos pela QA | sem servidor Postgres nem conta Supabase | `devops-engineer` na ligação ao projeto Supabase; QA do `launch` | tarefa E |
| L-4 | Pagamento real (Stripe em modo *live* e métodos assíncronos), emissão de fatura, entrega de email (Resend, DNS, SPF/DKIM), Sentry real, analítica real | exigem contas, domínio e tarefas HT-04 a HT-07 por fazer | `09-launch` com *smoke test* (`BASE_URL=… npm run test:smoke`) | tarefas A, B, G, H |
| L-5 | `/security-review` e `/code-review` sobre o diff completo | produto inteiro seria um diff gigante; o auditor fez a revisão estática | ronda 2, sobre o diff das correções | — |
| L-6 | Lighthouse contra o URL real (CDN, TLS, HTTP/2) e dos Core Web Vitals reais | só o build local foi medido | `devops-engineer` após o *deploy* de previsão; depois `docs/10-growth.md` | — |
| L-7 | Carga (autocannon) e latência até ao primeiro *byte* dos endpoints de processamento em *serverless* | não há endpoint público de leitura relevante; a Vercel Fluid não existe aqui | QA de lançamento | — |
| L-8 | `docs/09-launch.md` (runbook de lançamento) ainda não existe; os 8 *runbooks* de `docs/runbooks/` existem | a fase `launch` está pendente | `devops-engineer` | — |
| L-9 | Marcadores `[A PREENCHER PELO FUNDADOR]` e `PENDING_FOUNDER` no rodapé e nas páginas legais | tarefas HT-04 e HT-05 abertas | fundador; um teste e2e falha de propósito quando existirem num *build* de lançamento | HT-04, HT-05 |

Defeitos P2/P3 adiados para o backlog de `10-growth`: D-016 a D-019 (desempenho, SEO e UX de cabeçalho).

## 13. Checklist G2 (parte de QA)

- [ ] Zero P0/P1 abertos: **sim** (0 e 0) · [ ] **≤ 5 P2 abertos com dono: não** (6; D-001 a D-006)
- [x] Axe sem graves/críticas (todas as rotas × idiomas × claro/escuro/contraste forçado × 3 larguras)
- [x] Lighthouse ≥ 90 nas 4 categorias na landing (mediana de 3, móvel e desktop, `pt` e `en`): 99 a 100
- [x] Páginas legais ativas em `pt` e `en`, ligadas no rodapé · [x] Consentimento antes de analítica verificado (`consent.spec.ts`)
- [x] Pagamentos de ponta a ponta em modo de teste (Passe e subscrição com eventos assinados, `us-08`, `us-12`) · [ ] pagamentos assíncronos (D-001)
- [x] Analítica e Sentry inertes sem variáveis de ambiente (testes `ops-sentry`, `analytics`, `consent`) · [ ] `docs/09-launch.md` em rascunho (L-8, a assinalar ao `devops-engineer`)
- [ ] Sem marcadores do fundador no *build* de produção: **depende de HT-04 e HT-05** (L-9)
- [x] `npm audit --omit=dev` sem high/critical · [x] sem segredos no repositório, no histórico nem no *bundle*
- [ ] Verificações que só o fundador pode fazer: L-1, L-2, L-4
