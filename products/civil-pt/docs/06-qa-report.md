# Relatório de QA e segurança — Rastoplan

> **Produto:** `civil-pt` · **Data:** 2026-11-29 (ronda 3, a última; a ronda 1 é de 2026-11-28 e a ronda 2 de 2026-11-29) · **Commit testado:** `afe452e` («civil-pt: qa — fix round 2», árvore limpa no arranque) para a bateria completa; **re-verificado em `8031f59`** (HEAD no fim da ronda: o `565dfc2` do construtor/auditor mexeu em `src/lib/pdf-isolation/index.ts` e no seu teste depois do meu *build*, só para registar *porque* um *worker* parou; ver secção 2) · **Profundidade:** standard · **Rondas:** 3/3 · **Auditores:** `qa-engineer` (este relatório) e `security-auditor` (relatório próprio: [`06-security.md`](06-security.md), rondas 1, 2 e 3 — secção R3), ambos independentes do construtor · **Depende de:** `05-build.md`, `04-architecture.md` §11

## 1. Veredicto

**APROVADO** para o portão G2 (parte de QA), **com duas condições para o `launch` e dois P2 abertos**. Não há nenhum P0 nem P1 aberto, a ronda 3 não encontrou nenhum P0/P1 novo e os dois P2 abertos têm dono e correção pequena, dentro do limite do `standard` (≤ 5 P2). Os dois defeitos que vinham da ronda 2 para esta (**D-006**, `og:image` em preços e nas páginas legais, e a verificação **V-01**, o *worker* de PDF no *build* de produção) foram **re-verificados por quem não os corrigiu**: D-006 está **fechado** (12 de 12 URLs do *sitemap* com `og:image` e `twitter:image` que respondem 200 `image/png`; duas mutações partem os testes) e V-01 está provada no *build* de produção e nos ficheiros de cada função (fica só o *runtime* da Vercel, L-5).

**Dois P2 novos nesta ronda, ambos de «e se isto falhar a meio»:**

- **D-028 (P2, = SEC-17 do auditor, reproduzido pela QA):** o *webhook* da Stripe reclama o evento antes de o aplicar. Se a base de dados falhar a meio e a libertação da reclamação também falhar (ou o processo morrer), a repetição da Stripe recebe `duplicate`, o cliente pagou e fica com **0 folhas**, e o `reconcile-stripe` considera-o tratado. Reproduzi com um teste descartável: `recordPurchase` e `releaseEvent` a falhar uma vez → `FIRST=threw: db still down RETRY=duplicate AVAILABLE=0`. Não é explorável por terceiros e o modo de teste não move dinheiro, por isso **não bloqueia o G2**, mas **bloqueia `PAYMENTS_LIVE=true`**.
- **D-029 (P2, descoberto pelo `--repeat-each=3`):** um artigo do mapa de quantidades **apaga o que a pessoa escreveu enquanto o guardar anterior ainda está em curso** (o estado da linha é reposto com a resposta do servidor) e mostra «Guardado» por um guardar vazio. É defeito de produto (perda silenciosa de texto em ligações lentas) e é a causa do único teste intermitente da suite (`US-06.5`, 1 em 828; 2 em 30 em repetição isolada; determinístico com o `PATCH` atrasado 1,5 s).

Números principais: instalação limpa (`npm ci`, 0 vulnerabilidades) e `npm run check` verdes (Biome 462 ficheiros, `tsc`, **1760** testes unitários, de contrato, de motor e de RLS em 93 ficheiros, *build* de produção, `verify:build`); **276 testes e2e verdes** em 8,2 min no `afe452e` e **276/276 outra vez** no `8031f59` (7,9 min); `--repeat-each=3`: **827/828**, com **1 falha** (D-029); axe com **zero** violações graves ou críticas em todas as rotas, nos dois idiomas, em claro, escuro e contraste forçado e em emulação de iPhone 13 e Pixel 7; Lighthouse (mediana de 3) a **99 a 100** em desempenho na landing, **100** nas outras três categorias em todas as páginas medidas; `npm audit --omit=dev` com 0 vulnerabilidades; sem segredos no repositório, no histórico nem no *bundle*.

**Condições de lançamento (não são defeitos de código por corrigir nesta fase):** (1) **D-028 fechado antes de `PAYMENTS_LIVE=true`** (correção: uma migração e três testes, `06-security.md` R3.5); (2) **V-01 no *runtime* da Vercel** (*smoke* de ≈ 10 minutos numa *preview*, `06-security.md` §0.9; P1 se o *worker* não arrancar lá).

**Maior risco residual (não é um defeito de código):** o motor de medição só foi exercitado com folhas sintéticas; o gate G-GEO sobre PDF reais de concursos continua inconclusivo (ADR 0006), ver L-2. **O que o fundador ainda tem de verificar:** Safari, Firefox, telemóveis reais, pagamento real e entrega de email (secção 12). Os marcadores `[A PREENCHER PELO FUNDADOR]` no rodapé e nas páginas legais são as tarefas abertas HT-04 e HT-05 (bloqueiam o lançamento, não a QA).

| P0 abertos | P1 abertos | P2 abertos | P3 abertos | Axe graves/críticas | Lighthouse mínimo (mediana de 3, landing) | `npm audit` high/critical | Segredos no repo |
|---|---|---|---|---|---|---|---|
| 0 | 0 | 2 (D-028, D-029) | 24 | 0 | 99 (móvel, desempenho; as outras 3 categorias: 100) | 0 | 0 |

## 2. Ambiente e linha de base (ronda 3)

| Item | Valor |
|---|---|
| Node / npm | v22.23.5 / 10.9.9 |
| Versões | next 16.4.6 · react 19.3.1 · typescript 7.0.2 · vitest 5.1.2 · @playwright/test 1.65.1 · @axe-core/playwright 4.14.1 · biome 2.5.15 · lighthouse 13.6.0 (instalado em `$SCRATCH/lhbin`) |
| Sistema de teste | sandbox cloud Linux; Chromium `/opt/pw-browsers/chromium`, `CHROMIUM_PATH` definido |
| Flags e adaptadores ativos | `ALLOW_TEST_ADAPTERS=true` (só no e2e e no servidor local), `DATA_ADAPTER=memory`, `AUTH_ADAPTER=mock`, `STORAGE_ADAPTER=memory`, `EMAIL_ADAPTER=console`, `PAYMENTS_ADAPTER=mock`, `PAYMENTS_LIVE=false`, `PROCESSING_MODE=after`, `PDF_ISOLATION` por definir (= `worker`, o de produção; confirmado por `GET /api/dev/state?isolation` no `qa-v01`), `PDF_INSPECT_SECONDS=8`, `PROCESSING_BUDGET_SECONDS=30` (só no e2e), `AI_ENABLED=false`, analítica `plausible` com consentimento, `NEXT_PUBLIC_INDEXABLE=true` |
| Dados | contas, folhas de demonstração e PDF sintéticos gerados por *script*; nenhum dado pessoal real |
| Terceiros | todos simulados: Stripe (mock com eventos assinados de teste), Resend (consola), Supabase (memória e PGlite), Plausible (bloqueado até haver consentimento) |

**Âmbito exato do que testei.** Bateria completa (instalação limpa, `check`, e2e, `--repeat-each=3`, Lighthouse, sondas, capturas, mutações) contra o *build* de `afe452e`, feito às 00:55Z com a árvore limpa. Durante a ronda, outros agentes fizeram dois *commits* (`565dfc2`, `8031f59`): o único de produto muda `src/lib/pdf-isolation/index.ts` (um campo `status` de três palavras fixas no *log* `pdf_worker_stopped`, sem alterar prazos, limites nem fronteira de dados) e o seu teste. **Re-verifiquei o HEAD `8031f59`**: `npm run lint` e `npm run typecheck` ✅, `npm test` ✅ **1760/1760**, e2e completo ✅ **276/276** com um *build* novo, `npm run verify:build` ✅ (32 funções, todas com o *worker* no rasto). Não repeti Lighthouse, `--repeat-each=3` nem as sondas nesse HEAD (a alteração não toca em páginas nem em rotas).

Linha de base (`rm -rf node_modules .next && npm ci`, 0 vulnerabilidades, 134 pacotes): `npm run check` ✅ (`Checked 462 files … No fixes applied`; `Test Files 93 passed (93)`, `Tests 1760 passed (1760)`; `next build`; `verify:build`) · `CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e` ✅ **276/276** em 8,2 min · build de produção ✅.

## 3. Resultados por camada (pirâmide)

| Camada | Nº de testes | Passam | Falham | Saltados | Notas |
|---|---|---|---|---|---|
| Unitários, motor, contrato (memória contra SQL em PGlite) e RLS | 1760 em 93 ficheiros (`npm test`, dentro de `npm run check`) | 1760 | 0 | 0 | +3 face à ronda 2 (os de `seo.test.ts`, D-006). Cobertura de linhas em `src/lib` **não repetida** (ronda 1: 88,6 %, informativa) |
| Integração / API | incluída na linha acima (`tests/contract`, `tests/rls`, `*-handlers.test.ts`) mais as sondas diretas da QA (secção 8) | todas | 0 | 0 | 401/403/404/429 e webhook assinado/inválido provados contra o servidor de produção |
| Postgres 16 real (`npm run test:pg`) | — | — | — | não corrido | sem servidor Postgres na sandbox. **Lacuna L-3** (inclui os contratos que o SEC-17 vai exigir, V-05) |
| e2e (Playwright) | **276** | 276 | 0 | 0 | 8,2 min (`afe452e`) e 7,9 min (`8031f59`) |
| e2e com `--repeat-each=3` (um só servidor que fica de pé) | 828 | **827** | **1** (`US-06.5`, **D-029**) | 0 | 23,7 min. Ronda 2: 777/777 (259 testes). A repetição apanhou um defeito de produto, não ruído |

Proporção real ≈ 87 % unitários e de contrato, 13 % e2e.

**Força dos testes** (a correção partida de propósito, restaurada com `git checkout`, `git status` limpo em `src/` depois):

| Mutação | Teste que a apanha | Resultado |
|---|---|---|
| D-006: tirar o `await parent` de `pricing/page.tsx` | `tests/unit/seo.test.ts` «is used by the pricing page and by every published legal page» | **detetada**: 1 falha em 17 |
| D-006: tirar do `buildSocialMetadata` a passagem das `images` do *layout* | `seo.test.ts` (2 testes) | **detetada**: 2 falhas em 17 |
| V-01 | `npm run verify:build` e `qa-v01-worker-build.spec.ts` já falham quando falta o *chunk*, uma dependência ou o `pdfjs-dist` (ronda de correção 2: 3 de 3). Repeti a corrida do `verify:build` no *build* novo, 4 funções, todas `ok` | ✅ (não repeti as omissões, só a corrida) |

**Teste de repetição (flake).** `npx playwright test --repeat-each=3` com o servidor de produção já de pé: **827 passam, 1 falha**. A falha: `us-06-map.spec.ts:401` («US-06.5 … the count follows what is typed»), `expect(export-button).toBeEnabled()` na linha 438. Isolei: `--repeat-each=30 --workers=4` só nesse teste, **2 falhas em 30**. **Causa (provada por execução):** o teste faz `fill("   ")` + `Guardar` e, sem esperar pelo fim desse pedido, `fill("Valeta")` + `Guardar`; quando a resposta do primeiro chega, `ArticleRow` repõe o rascunho com a versão do servidor (`useEffect(() => setDraft(saved), [saved])`, `StructureEditor.tsx`), o título volta a `""`, o segundo «Guardar» já não tem nada a alterar (`patch` vazio) e mostra «Guardado» sem pedir nada. Com um teste descartável que atrasa o `PATCH` 1,5 s, o campo mostra «Valeta» e, quando a resposta chega, passa a `""` (apaguei o teste: não ficou no repositório). É o **D-029**: defeito de produto (perda de texto digitado) com um teste que o revela de forma intermitente; o teste **não foi enfraquecido nem repetido até ficar verde**.

## 4. Rastreabilidade história → testes

Todos os e2e correm contra o servidor de produção local. Viewport por omissão do Playwright (1280×720); os 360 px das histórias aparecem no varrimento da QA (`qa-explore.spec.ts`, 360 / 768 / 1440 × `pt` / `en`) e os telemóveis emulados em `qa-devices.spec.ts` (iPhone 13: 390×664; Pixel 7: 412×839). Contagens recontadas da lista da execução desta ronda.

| História | Prioridade | Testes e2e (ficheiro: nº) | Caminho de falha coberto | Idiomas | 360 px / telemóvel | Resultado |
|---|---|---|---|---|---|---|
| US-01 Entrar com o email | must | `us-01-sign-in.spec.ts`: 14 | email incompleto (US-01.4), código errado e bloqueio, *scanner* de email (US-01.3) | pt, en | varrimento + `qa-devices` | ✅ |
| US-02 Projeto, carregamento direto, apagar | must | `us-02-projects-upload.spec.ts`: 14 · `qa-t04-hostile-pdf.spec.ts`: 2 | `.dwg`, > 50 MB, > 40 páginas rejeitados; PDF hostil recusado sem derrubar o servidor | pt, en | varrimento | ✅ |
| US-03 Escala da folha | must | `us-03-scale.spec.ts`: 11 | sem texto de escala bloqueia «Processar» (US-03.2) | pt, en | varrimento | ✅ |
| US-04 Motor vetorial e estado do processamento | must | `us-04-processing.spec.ts`: 6 (pt) + `qa-us-04-en.spec.ts`: 3 (en) · `qa-v01-worker-build.spec.ts`: 4 | folha só imagem, PDF danificado, falha no processamento (nada é cobrado) | pt, en | varrimento | ✅ |
| US-05 Rever sobre a folha e pergunta de confiança | must | `us-05-review.spec.ts`: 25 | rejeitar e anular, folha devolvida, CSP, ficheiros em falta | pt, en | sim | ✅ |
| US-06 Mapa de quantidades e Excel | must | `us-06-map.spec.ts`: 16 | exportação bloqueada sem atribuições, artigos sem designação | pt, en | sim | ✅ com **D-029** (`US-06.5` intermitente: o defeito é do produto) |
| US-08 Avaliação, lotes, quota e subscrição | must | `us-08-billing.spec.ts`: 13 · `us-08-quota.spec.ts`: 5 | pagamento falhado e graça, recusa de 2.ª subscrição, 6.ª folha da avaliação | pt, en | sim | ✅ |
| US-12 Passe Concurso | must | `us-12-pass.spec.ts`: 13 · `qa-d001-async-payment.spec.ts`: 3 | evento repetido não duplica, reembolso parcial, pagamento de confirmação tardia, assinatura inválida. **Falha a meio do tratamento + falha da libertação: sem teste** (D-028) | pt, en | sim | ✅ no caminho feliz e nos de falha listados; **⚠️ D-028** |
| US-11 Projeto de exemplo | should (feita) | `us-11-sample.spec.ts`: 6 | sem sessão responde 401 | pt, en | sim | ✅ |
| US-15 Exportar e apagar a conta | should (feita) | `us-15-account.spec.ts`: 7 | limites por hora, teclado | pt, en | sim | ✅ |
| Transversais | | `consent.spec.ts`: 10 · `legal.spec.ts`: 13 · `seo.spec.ts`: 10 · `waitlist.spec.ts`: 12 · `routing.spec.ts`: 14 · `foundation.spec.ts`: 6 · `smoke.spec.ts`: 9 · `withdrawal.spec.ts`: 6 · `a11y.spec.ts`: 17 · `a11y-routes.spec.ts`: 4 · `qa-explore.spec.ts`: 21 · `qa-devices.spec.ts`: 12 | | pt, en | | ✅ |

Histórias must sem teste automatizado de ponta a ponta: **nenhuma**. As restantes *should* do PRD (US-07, 09, 10, 13, 14, 16, 17, 18) são *won't* por decisão do PRD §5.1.

## 5. Acessibilidade (WCAG 2.2 AA)

| Cobertura | Idiomas | Viewport | Axe graves/críticas | Axe moderadas/menores | Teclado | Evidência |
|---|---|---|---|---|---|---|
| Todas as 15 rotas de `tests/support/routes.ts` em modo **claro e escuro** | pt, en | 1280 | **0** | 0 | ver abaixo | `a11y-routes.spec.ts` (4), `a11y.spec.ts` (17) |
| Varrimento: 9 páginas públicas + 5 com sessão | pt, en | 360 / 768 / 1440 | **0** | 0 | | `qa-explore.spec.ts` (12 testes de varrimento) |
| Emulação de iPhone 13 e Pixel 7: 4 páginas públicas e `/app/projetos`, `/app/conta`, `/pricing` com sessão | pt, en | 390 / 412 | **0** | 0 | toque no «Rejeitar» do banner | `qa-devices.spec.ts` (12 testes) |
| Contraste forçado e movimento reduzido nas 4 páginas principais | pt, en | 1280 | **0** | 0 | | `qa-explore.spec.ts › adaptations` |
| Estados não predefinidos: banner de consentimento, lista de espera com erros, «Em fila», «A processar», «Pronta», «Falhou» | pt, en | 1280 | **0** | 0 | | `a11y.spec.ts`, `qa-us-04-en.spec.ts` |

Manual e semiautomático (`factory/checklists/accessibility.md`):

| Item | Resultado |
|---|---|
| AX-01, AX-02 axe sem graves; moderadas ≤ 3 | ✅ 0 e 0 (todos os 276 e2e passam, incluindo os de axe, em ambos os HEAD testados) |
| AX-03 Lighthouse acessibilidade | ✅ 100 em `/pt`, `/en`, `/pt/pricing`, `/en/pricing` e `/pt/legal/privacy`, móvel e desktop (secção 6) |
| PE-04, PE-05 reflow a 320 px e espaçamento de texto | ✅ `qa-explore.spec.ts › adaptations` |
| PE-08 modo escuro e contraste forçado | ✅ axe a zero |
| OP-01, OP-02, OP-04 teclado, foco visível e banner operável por teclado | ✅ `qa-explore.spec.ts`, `consent.spec.ts`, `us-05-review.spec.ts` |
| OP-05 tamanho dos alvos (WCAG 2.5.8, ≥ 24×24 px) | ✅ em iPhone 13 e Pixel 7, nos dois idiomas, com as exceções do critério |
| OP-09 `prefers-reduced-motion` | ✅ nenhuma animação infinita ativa |
| OP-07, UN-01, UN-03 título único, um `h1`, `lang`, erros anunciados | ✅ (as 12 páginas do *sitemap*: títulos únicos de 23 a 58 caracteres) |
| RO-02 mensagens de estado | ⚠️ ver D-029: a mensagem «Guardado» do artigo aparece depois de um guardar que não gravou nada |
| Leitor de ecrã real (VoiceOver, NVDA) | **não verificado** (lacuna L-1) |

Itens `fail` de acessibilidade por axe: nenhum. Observação P3 (D-019): em 360 px o cabeçalho ocupa ~145 px (público) e ~240 px (área com sessão) antes do conteúdo, sem menu recolhido.

## 6. Desempenho

Comando: `CHROME_PATH=/opt/pw-browsers/chromium $SCRATCH/lhbin/node_modules/.bin/lighthouse <url> --only-categories=performance,accessibility,best-practices,seo --chrome-flags="--headless=new --no-sandbox"` (3 execuções por página e perfil, `--preset=desktop` para desktop), contra o *build* de produção de `afe452e` em `http://localhost:3100`. `environment.benchmarkIndex` do anfitrião: 1368 a 1753 (mais rápido que os ≈ 1130 da página trivial de calibração do playbook, que fez 87 em móvel). Uma execução desktop acabou em `runtimeError` e foi **repetida, não contada**. Dados em `$SCRATCH/r3/lh/*.json` (não vão para o git).

| Página | Perfil | Desempenho (3 runs → mediana) | Acessibilidade | Boas práticas | SEO | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| `/pt` | móvel | 99 / 99 / 99 → **99** | 100 | 100 | 100 | 0,9 s | 0 | 90 ms |
| `/en` | móvel | 97 / 99 / 99 → **99** | 100 | 100 | 100 | 0,9 a 1,0 s | 0 | 130 a 210 ms (mediana 140) |
| `/pt` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,3 s | 0 | 0 a 40 ms |
| `/en` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,3 s | 0 | 0 a 10 ms |
| `/pt/pricing` | móvel | 96 / 94 / 93 → **94** | 100 | 100 | 100 | **2,5 / 2,7 / 2,8 s** | 0 | 140 a 180 ms |
| `/en/pricing` | móvel | 98 / 96 / 97 → **97** | 100 | 100 | 100 | 2,4 a 2,5 s | 0 | 70 a 130 ms |
| `/pt/pricing` | desktop | 100 / 100 / 100 → **100** | 100 | 100 | 100 | 0,3 s | 0 | 10 a 20 ms |
| `/pt/legal/privacy` | móvel | 96 / 96 / 96 → **96** | 100 | 100 | 100 | 0,9 s | 0 | **220 a 230 ms** |

Alvos da landing cumpridos (≥ 90 em tudo; desktop ≥ 95; LCP ≤ 2,5 s; CLS ≤ 0,1; TBT ≤ 200 ms; mediana). Duas observações P3, sem baixar nenhuma gravidade: o **LCP de `/pt/pricing` em móvel está acima de 2,5 s** (mediana 2,7 s, nota 94; D-017 atualizado; na ronda 2 estava em 2,4 a 2,5 s: o código da página só mudou no `await parent` dos metadados, por isso atribuo a diferença à variância do anfitrião, que já vinha dos 95 a 98), e o **TBT da página legal em móvel é 220 a 230 ms** (D-032, novo; a página é um documento longo, nota 96).

- Peso do 1.º carregamento da landing (`resource-summary`): 212 912 bytes; **JS 157 843 bytes transferidos** (≈ 154 KiB; guia ≤ 150 KB: ligeiramente acima, D-016, P3); documento 16 KB; CSS 8,7 KB; zero imagens, zero fontes, **zero pedidos de terceiros** antes do consentimento.
- Carga de API (`autocannon`): não corrida (o produto não tem endpoint público de leitura relevante e a IA está dormente).

## 7. SEO e consentimento (técnico)

Reverificado no servidor desta ronda (`curl` às 12 URLs do *sitemap*).

| Verificação | Resultado | Evidência |
|---|---|---|
| `robots.txt` (permite `/`, bloqueia `/api/`, aponta o *sitemap*) e `sitemap.xml` com 12 URLs (6 páginas × 2 idiomas) | ✅ | `curl` a `/robots.txt` e `/sitemap.xml`; `seo.spec.ts` |
| Título único (≤ 60) e descrição; um `h1`; `canonical` auto-referente; `hreflang` `en`, `pt-PT`, `x-default` recíprocos; `<html lang>` | ✅ (descrições das 4 páginas legais curtas, 31 a 55 caracteres: D-018, P3) | `curl`, `seo.spec.ts`, `qa-explore.spec.ts` |
| **OG/Twitter (D-006)** | ✅ **fechado**: as 12 URLs têm exatamente 1 `og:image` e 1 `twitter:image`, absolutas, no idioma da página (`/{pt,en}/opengraph-image?<hash>`), a imagem responde **200 `image/png`** (50 832 bytes em `en`, 56 640 em `pt`); `og:image:width` 1200, `height` 630, `alt`. JSON-LD válido na home (Organization, WebSite, SoftwareApplication, FAQPage) | `for u in $(sitemap) … curl` (tabela em `$SCRATCH/r3/`), `seo.spec.ts` «every page in the sitemap has an Open Graph and a Twitter image that render», `tests/unit/seo.test.ts` |
| 404 real | ✅ `/pt/nada`, `/en/nada`, `/pt/legal/xyz`, `/pt/legal/withdrawal`, `/pt/withdraw`, `/api/nada` → 404; `/pt/pricing/` → 308 para `/pt/pricing` | `curl -w '%{http_code}'` |
| Sem `noindex` com `NEXT_PUBLIC_INDEXABLE=true`; previsões com `X-Robots-Tag: noindex` | ✅ | `seo.spec.ts`, `indexing.test.ts` |
| **Zero pedidos a analítica e zero cookies antes do consentimento; aceitar → carrega; recusar → nada; decisão alterável no rodapé** | ✅ | `consent.spec.ts` (10), Lighthouse: 0 pedidos de terceiros; toque no «Rejeitar» em iPhone 13 e Pixel 7 |
| Política de cookies = o que se observa | ✅ | `consent.spec.ts`, `legal.spec.ts` (13) |
| Páginas legais (privacidade, termos, cookies, aviso legal) em `pt` e `en`, ligadas no rodapé, com Livro de Reclamações | ✅ | `legal.spec.ts`, varrimento QA |
| Sem função de livre resolução (B2B): `/withdraw` e `POST /api/withdrawal` → 404 | ✅ | `withdrawal.spec.ts` (6) |

## 8. Segurança (OWASP ASVS nível 1)

Auditoria independente em **[`06-security.md`](06-security.md)** (ronda 1 estática; ronda 2, secção 0; **ronda 3, secção R3**, sobre `afe452e`: 0 P0, 0 P1, **1 P2 novo (SEC-17)**, 15 P3). A QA confirmou por execução, contra o *build* de produção local desta ronda:

| Área (ASVS) | Verificação da QA (ronda 3) | Resultado | Defeitos |
|---|---|---|---|
| Dependências | `npm audit --omit=dev --audit-level=high`: `found 0 vulnerabilities`, exit 0 (também depois de `npm ci`) | ✅ | |
| Segredos | `git ls-files \| grep .env` → vazio (só `.env.example`); `git grep` dos padrões → só o literal de teste `sk_live_abcdefghijklmnop12345` em `tests/unit/ops-sentry.test.ts:238`; `grep -rEl 'service_role\|sk_live\|sk-ant-' .next/static` vazio; 0 `*.map` em `.next/static` | ✅ | |
| Autenticação e autorização | sem sessão: `/api/projects/<uuid>/sheets` e `/api/sheets/<uuid>/geometry-url` → 401; `/pt/app/projetos` → 302 para `/pt/entrar?next=%2Fpt%2Fapp%2Fprojetos`; escrita com `Origin: https://evil.example` → 403; `/api/cron/maintenance` sem segredo → 401, `POST /api/internal/process-queue` sem segredo → 401; RLS e IDOR em `tests/rls/rls.test.ts` (matriz por tabela e dois utilizadores) | ✅ | |
| Limites de débito | 40 pedidos a `/api/waitlist` com o mesmo IP: 5 × 400 e 35 × 429 | ✅ | D-009, D-010 (P3) |
| Webhooks (assinatura, repetição) | sem assinatura → 400; assinatura inválida → 400; `qa-d001-async-payment.spec.ts` (3): `unpaid` não concede, confirmação tardia concede 60 uma vez, repetida não duplica, segredo errado 400 | ✅ | |
| **Webhooks (falha a meio)** | **reproduzido por execução** com um teste descartável: `recordPurchase` e `releaseEvent` lançam; a repetição do mesmo evento devolve `duplicate` e o saldo do cliente fica em 0 (`FIRST=threw: db still down RETRY=duplicate AVAILABLE=0`). Código: `billing/webhook.ts:463-483` | ❌ | **D-028 (P2, SEC-17)** |
| Cabeçalhos e CORS | `curl -sI`: HSTS 2 anos com subdomínios, `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, COOP, CSP completa (`object-src 'none'`, `frame-ancestors 'none'`, `connect-src` só o necessário; `unsafe-inline` em *script* e estilo = SEC-08), sem `X-Powered-By`; sem `Access-Control-*` com `Origin: https://evil.example` | ✅ | D-011 (P3) |
| PDF hostil (T-04, D-003) | `qa-t04-hostile-pdf.spec.ts` (2) passa no *build* de produção; `verify:build` no `check` e no HEAD final | ✅ local e rasto; ⚠️ *runtime* da Vercel | D-022 (P3) |
| Retenção de `trial_grants` (D-002) | contratos em memória e em SQL (PGlite) passam | ✅ (Postgres real: L-3) | D-021, D-027 (P3) |
| Entradas hostis | 4 emails/corpos hostis (`<script>@x.test`, `' OR 1=1--`, `a@b`, vazio) e JSON malformado → sempre 400; corpus completo das rondas 1 e 2 (nome de projeto com 5000 caracteres, `${7*7}{{7*7}}`, byte nulo) sem 5xx nem execução | ✅ | |
| Logs e privacidade | `console.error(message, error)` na lista de espera e no levantamento fora do filtro de PII (SEC-16) | ⚠️ | D-023 (P3) |
| Configuração | `/api/health` revela só `status`, `version`, `db`; erros em `problem+json` sem *stack*; adaptadores de teste recusados em produção (`env.test.ts`, `foundation.spec.ts`); `PDF_ISOLATION=inline` recusado em produção; `PROCESSING_MODE=inline` **não** é recusado em produção (SEC-12.5) | ✅ / ⚠️ | D-015 (P3, alargado) |
| Lógica de negócio | «Esta folha não funcionou» depois de exportar devolve o crédito (SEC-18); troca de plano no portal da Stripe concede as folhas do plano antigo (SEC-19) | ⚠️ (leitura estática do auditor, não repeti por execução) | D-030, D-031 (P3) |

**`/security-review` e `/code-review` nesta ronda:** não corri as duas *skills* sobre o diff `7dae602..afe452e`: são 81 linhas de produto (`seo.ts`, duas páginas, a rota `dev/state`, um comentário em `pdf-isolation` e *scripts* do `check`), que o auditor leu por inteiro (`06-security.md` R3.3: «Pass» em todas) e eu reli (`git diff`). O `/code-review` de nível alto da ronda 2 sobre o diff anterior está na versão anterior deste relatório (9 achados, nenhum P0/P1, todos triados). Fica como lacuna registada (L-11) e não como defeito.

Ameaças do modelo (`04-architecture.md` §11): T-01, T-02, T-06, T-07, T-10 a T-14 e T-16 exercitadas na ronda 1; T-04 exercitada por execução na ronda 2; **T-02/T-13 agora «parcial»**: autenticidade e repetição ✅, recuperação de falha ❌ (D-028). **Não cobertas por execução:** T-05 (corrida do bloqueio, D-008, P3) e T-08 (Sentry real, sem DSN).

## 9. Teste exploratório

Capturas em `$SCRATCH/r3/shots/` (**84 imagens**: `pt` e `en` × 360, 768 e 1440 px × 14 rotas, públicas e com sessão, incluindo folha, mapa e conta; geradas pelo `qa-explore.spec.ts` com `QA_SHOTS`) e `$SCRATCH/r3/shots2/` (as mesmas, do HEAD `8031f59`). Revi visualmente: landing `en` a 1440 px, landing `pt` a 360 px, preços `pt` a 360 px, mapa `en` a 360 px, revisão da folha `pt` a 360 px e a página 404 `pt` a 1440 px. Hierarquia clara, CTA e título acima da dobra, tabela de grupos e artigos legível, sem texto cortado nem sobreposto, banner de consentimento com «Rejeitar» e «Aceitar» de igual destaque (nas capturas de página inteira o banner fixo aparece sobre o conteúdo, é um efeito da captura). Em `docs/qa-screens/` ficam as 4 capturas principais da ronda 1 (as restantes são volumosas e não vão para o git). Verificações automáticas em cada rota (`qa-explore.spec.ts`, 21 testes, todos passam): sem *scroll* horizontal, sem erros na consola nem em `pageerror`, sem pedidos falhados nem respostas 5xx, sem `{{`, `lorem`, `TODO`, `(placeholder)`, `acme.example`, `undefined`, `[object Object]` ou `NaN`, um só `h1`, título presente, axe sem graves.

Marcadores do fundador (`[A PREENCHER PELO FUNDADOR]`, nas páginas com rodapé): **esperados**, tarefas HT-04 e HT-05; bloqueiam o lançamento.

| Charter | Resultado | Defeitos |
|---|---|---|
| Visitante pela 1.ª vez (teste dos 5 segundos) | A promessa («Cada quantidade, com rasto até à folha»), o público e o limite (só PDF vetorial) ficam claros; botão «Pedir demonstração» acima da dobra | D-019 (P3) |
| Entradas hostis | corpus completo, emails inválidos, corpos malformados: sempre 4xx | nenhum |
| Interromper o pagamento (duplo clique, repetir, falha do servidor a meio) | 4 `POST /process` em paralelo debitam 1 folha; o mesmo evento de pagamento entregue 2 e 3 vezes concede 60 folhas uma só vez; **evento que falha a meio e cuja libertação falha deixa o cliente sem folhas** | **D-028** |
| **Escrever enquanto uma gravação anterior está em curso** (novo) | o artigo do mapa perde o que a pessoa escreveu quando a resposta chega, e mostra «Guardado» | **D-029** |
| Rede lenta, *offline* e respostas 500 | formulário de entrada mostra `role="alert"` e continua utilizável; o mapa: ver D-029 | D-029 |
| Conteúdo muito longo / vazio | estados vazios com texto e sem botões mortos; nome de projeto com 5000 caracteres sem 5xx | nenhum |
| Só teclado · zoom do navegador | foco visível em todas as paragens; reflow a 320 px sem *scroll* | nenhum |
| Trocar de idioma a meio do fluxo · sessão expirada | troca pt/en mantém a página; sessão ausente redireciona com `?next=` | nenhum |
| Emulação de dispositivos (iPhone 13, Pixel 7) | 12 testes: sem *scroll* lateral, um `h1`, axe a zero, alvos ≥ 24 px, banner operável por toque, em `pt` e `en`. É emulação em Chromium: o motor do Safari **não** foi exercitado | nenhum |
| PDF hostil e servidor vivo | `qa-t04-hostile-pdf.spec.ts` passa (3 × 3 na ronda 2; 1 × 2 nesta) | nenhum |

Observação (não é defeito): o botão «Choose File / No file chosen» do carregamento é o controlo nativo do navegador e usa o idioma do navegador, não o da página.

## 10. Registo de defeitos

IDs `D-nnn` atribuídos pela QA; `SEC-nn` é o identificador do `06-security.md`. **Quem corrige não fecha:** a coluna «Estado» é da QA e cada fecho tem a verificação indicada. Sem severidades baixadas.

### 10.1 Fechados (verificados pela QA)

| ID | Sev | Área | Título | Verificação independente | Ronda | Estado |
|---|---|---|---|---|---|---|
| D-001 | P2 | pagamentos | Pagamentos de confirmação tardia (Multibanco, SEPA) cobravam e nunca concediam folhas (SEC-01) | testes «D-001» + e2e `qa-d001-async-payment.spec.ts` (3); mutação apanhada. Resíduos em D-020 e **D-028** | 1 → 2 | **fechado** |
| D-002 | P2 | privacy | `trial_grants` sem purga contra os 12 meses prometidos (SEC-02) | contratos em memória e em SQL; mutação 12 → 13 apanhada (Postgres real: L-3) | 1 → 2 | **fechado** (ressalva L-3) |
| D-003 | P2 | segurança / disponibilidade | pdf.js no *event loop* do pedido, sem prazo duro (SEC-03, T-04) | `pdf-isolation.test.ts` (20, *worker* real) e `qa-t04-hostile-pdf.spec.ts`; mutação apanhada | 1 → 2 | **fechado** (V-01: *runtime* da Vercel por confirmar, L-5) |
| D-004 | P2 | test / flaky | `US-05.5 … answers the keyboard` intermitente | 20/20 com `--repeat-each=20 --workers=4`; nas 828 desta ronda, 0 falhas | 1 → 2 | **fechado** |
| D-005 | P2 | test / higiene | Quatro e2e não repetíveis no mesmo servidor | `--repeat-each=3` num servidor que fica de pé: 777/777 (ronda 2); 827/828 nesta, a falha é outra (D-029) | 1 → 2 | **fechado** |
| **D-006** | P2 | seo | Preços e páginas legais não têm `og:image` | **ronda 3:** `curl` às 12 URLs do *sitemap*: 12 com 1 `og:image` e 1 `twitter:image`, absolutas, no idioma da página, imagem 200 `image/png`; `seo.spec.ts` e `seo.test.ts` passam; **2 mutações** apanhadas (1 e 2 testes a falhar); e2e 276/276 | 1 → 3 | **fechado** |

### 10.2 Abertos

| ID | Sev | Área | Título | Passos / esperado / obtido | Evidência | Ronda | Estado | Dono | Teste de regressão (sugerido) |
|---|---|---|---|---|---|---|---|---|---|
| **D-028** | **P2** | pagamentos / integridade (SEC-17) | O *webhook* reclama o evento antes de o aplicar; se o tratamento e a libertação da reclamação falharem (ou o processo morrer), o pagamento fica sem folhas e o `reconcile-stripe` não o vê | **Passos:** entregar um `checkout.session.completed` de um Passe pago com `recordPurchase` e `releaseEvent` a lançar; repetir o mesmo evento. **Esperado:** a repetição aplica o efeito (os efeitos são idempotentes por construção). **Obtido:** a repetição responde `duplicate`, saldo 0, nenhum erro novo, e o `reconcile` (que conta qualquer id em `stripe_events`) diz que está tudo certo. **Causa-raiz:** `billing/webhook.ts:463-483`: `claimEvent` → `dispatch` → `releaseEvent` só se `dispatch` lançar e sem proteção (se ele lançar perde-se o erro original); a reclamação não tem prazo nem estado «terminado». **Correção proposta** (auditor, `06-security.md` R3.5): `finished_at` + `finish_event`, arrendamento de 10 min na reclamação, `handled_events` só com `finished_at`, `releaseEvent` protegido, alerta | teste descartável da QA (apagado): `FIRST=threw: db still down RETRY=duplicate AVAILABLE=0`; `06-security.md` R3.5 | 3 | **aberto; bloqueia `PAYMENTS_LIVE=true`** (não bloqueia o G2: o modo de teste não move dinheiro). Se o orquestrador ainda tiver uma ronda de correção, é o melhor uso dela | `fullstack-engineer` (migração + código); a QA fecha | unitário (os dois a lançar → repetição depois do arrendamento concede uma vez); contrato em memória, PGlite e Postgres real (V-05); e2e `qa-d001` com falha única do `grantLot` |
| **D-029** | **P2** | ux / funcional + teste intermitente | Um artigo do mapa apaga o que se escreveu enquanto o guardar anterior está em curso e mostra «Guardado» por um guardar vazio | **Passos:** no mapa, num artigo em branco, escrever `   ` e «Guardar»; sem esperar, escrever `Valeta`. **Esperado:** o texto digitado depois mantém-se e é gravado. **Obtido:** quando a resposta do 1.º guardar chega, o campo volta a `""`; o 2.º «Guardar» não tem alterações (`patch` vazio), mostra «Guardado» e o artigo continua sem designação (exportação bloqueada). **Causa-raiz:** `components/map/StructureEditor.tsx`, `ArticleRow`: `useEffect(() => setDraft(saved), [saved])` repõe todo o rascunho com a versão do servidor depois de cada gravação, mesmo que a pessoa tenha editado entretanto. Em redes lentas é perda de texto real; no e2e é a intermitência de `US-06.5` | `repeat3.log`: 1 falha em 828 (`us-06-map.spec.ts:438`); `--repeat-each=30 --workers=4`: 2 em 30; teste descartável com `PATCH` atrasado 1,5 s: o campo passa de `Valeta` a `""` (determinístico, apagado) | 3 | **aberto** (P2: degradado, com contorno: voltar a escrever) | `fullstack-engineer` | e2e: atrasar o `PATCH` 1,5 s, escrever durante o voo e esperar que o valor fique; unitário do estado da linha (só repor os campos que a pessoa não tocou desde o início da gravação); e `US-06.5` a esperar pelo fim do 1.º guardar. **Não** repetir o teste até passar |
| D-007 | P3 | security | API pública do Supabase contorna limites da aplicação se a chave `anon` for conhecida (SEC-04) | `06-security.md` SEC-04; `grep` de JWT em `.next/static` → 0 | `06-security.md` | 1 | aberto | `devops` + fundador (tarefa E) | migração a revogar escrita de `authenticated` |
| D-008 | P3 | security | Corrida entre `attemptStatus` e `attemptFailed`; bloqueio abusável (SEC-05) | `06-security.md` SEC-05 | idem | 1 | aberto | `fullstack-engineer` | contagem atómica em SQL |
| D-009 | P3 | security | `getClientIp` confia no primeiro `X-Forwarded-For` fora da Vercel (SEC-06) | a QA fixa `x-forwarded-for` para isolar baldes | `src/lib/http.ts:10-13` | 1 | aberto | `fullstack-engineer` | teste com e sem `VERCEL` |
| D-010 | P3 | security | Lista de espera e levantamento com limitador por instância (SEC-07) | `06-security.md` | idem | 1 | aberto | `fullstack-engineer` | |
| D-011 | P3 | security | CSP com `unsafe-inline` (SEC-08) | `curl -sI` | cabeçalho CSP | 1 | aberto | `architect` | *nonce* |
| D-012 | P3 | security | Sem teto de armazenamento por conta (SEC-09) | `06-security.md` | idem | 1 | aberto | `architect` | |
| D-013 | P3 | security | Corpos lidos sem teto sem `Content-Length` (SEC-10) | `06-security.md` | idem | 1 | aberto | `fullstack-engineer` | |
| D-014 | P3 | security | `currentUser` trata qualquer erro de `getUser()` como anónimo (SEC-11) | `06-security.md` | idem | 1 | aberto | `devops` | |
| D-015 | P3 | security / config | `ALLOW_TEST_ADAPTERS` aceite em previsões Vercel; `/api/dev/*` lê códigos (SEC-12); vale também para `PDF_ISOLATION=inline` e, ronda 3, **`PROCESSING_MODE=inline` não é recusado em produção (SEC-12.5)** | neste servidor `/api/dev/state` responde 200 por estar nos adaptadores de teste (esperado só com `ALLOW_TEST_ADAPTERS=true`) | `06-security.md` §0.3, R3.5 | 1 | aberto | `devops` | recusar o *override* com `VERCEL_ENV` ≠ `development`; recusar `inline` em produção |
| D-016 | P3 | perf | JS da landing ≈ 154 KiB (> 150 KB, guia) | `resource-summary`: `script` 157 843 bytes | Lighthouse | 1 | aberto | growth/builder | orçamento de JS no CI |
| D-017 | P3 | perf | `/pt/pricing` móvel com LCP acima do alvo: **mediana 2,7 s** (2,5 / 2,7 / 2,8), nota 94 (ronda 2: 2,4 a 2,5 s) | 3 execuções; `/en/pricing` 2,4 a 2,5 s | Lighthouse (`$SCRATCH/r3/lh`) | 1 → 3 | aberto | growth/builder | orçamento de LCP em `/pricing` |
| D-018 | P3 | seo | Meta descrições das 4 páginas legais curtas (31 a 55) | extração das 12 páginas | `curl` | 1 | aberto | growth | |
| D-019 | P3 | ux | Cabeçalho de ~145 px (público) e ~240 px (sessão) em 360 px sem menu recolhido | capturas `pt-360-*` | `docs/qa-screens/` | 1 | aberto | growth/builder | |
| D-020 | P3 | processo / pagamentos | O fecho operacional de D-001 não está escrito para o fundador (SEC-13) | `HUMAN_TASKS.md` continua sem a tarefa do *webhook* com os **11** eventos de `HANDLED_EVENT_TYPES` | `06-security.md` SEC-13 | 2 | aberto | orquestrador / `devops` (antes do `launch`) | linha na `launch-readiness`; correr `reconcile-stripe` na 1.ª semana |
| D-021 | P3 | privacy | *Hash* do email em `trial_grants` é SHA-256 sem sal (SEC-14) | risco aceite pelo auditor | `06-security.md` SEC-14 | 2 | aberto | `architect` + `legal` | HMAC com segredo próprio |
| D-022 | P3 | segurança / capacidade | Isolamento de PDF: sem limite de fila nem prazo de espera; instância por pacote de rota; *worker* herda `process.env`; **ronda 3: falhar não custa nada (SEC-15g)**, o `env: { NODE_ENV }` do *worker* é viável (R3.4) | revisão estática; **não medido** em 1 vCPU / 2 GB (V-02) | `06-security.md` SEC-15, R3.5 | 2 | aberto | `fullstack-engineer` | V-02; disjuntor por conta; `env` mínimo no *worker* |
| D-023 | P3 | privacy / logs | Lista de espera e levantamento registam por `console.error` com o objeto de erro (SEC-16) | `waitlist/handler.ts:22,80` | `06-security.md` SEC-16 | 2 | aberto | `fullstack-engineer` | forçar erro com um email na mensagem e verificar que não sai nos *logs* |
| D-024 | P3 | robustez (latente) | `job.bytes.slice()` não copia se `bytes` for um `Buffer` | reproduzido em Node; não alcançável hoje | `src/lib/pdf-isolation/index.ts` | 2 | aberto | `fullstack-engineer` | `new Uint8Array(job.bytes)`; teste com `Buffer` |
| D-025 | P3 | test | O servidor e2e usa prazos curtos (`PDF_INSPECT_SECONDS=8`, `PROCESSING_BUDGET_SECONDS=30`) para todos os testes | **não observado** em 276/276 (duas vezes) e 827/828 | `playwright.config.ts` | 2 | aberto | `fullstack-engineer` | prazos mais largos fora do PDF hostil |
| D-026 | P3 | operação | `async_payment_failed` só regista um aviso sem referência | sem como ligar o *log* ao checkout falhado | `src/lib/billing/webhook.ts:~234` | 2 | aberto | `fullstack-engineer` | incluir o id da sessão |
| D-027 | P3 | implantação | `purgedCountersSchema` exige `trial_grants`: com o código novo e a função SQL antiga, o passo `counters` falha até a migração entrar (V-03) | só afeta a ordem de implantação | `src/lib/data/types.ts` | 2 | aberto | `devops` | «migração antes do código» no *runbook* |
| **D-030** | P3 | lógica de negócio | «Esta folha não funcionou» depois de exportar o mapa devolve o crédito e o cliente fica com o ficheiro (SEC-18) | caminho no `06-security.md` R3.5; até 3 devoluções por lote | `06-security.md` SEC-18 | 3 | aberto | `fullstack-engineer` / `architect` | `return_sheet` recusa se houve exportação posterior |
| **D-031** | P3 | pagamentos / configuração | O direito de uma subscrição segue os metadados do *checkout*, não o preço cobrado; depende de o portal da Stripe permitir trocar de plano (SEC-19) | `06-security.md` R3.5 | `06-security.md` SEC-19 | 3 | aberto | fundador (tarefa A) + `fullstack-engineer` | tarefa A: portal sem troca de plano; `subscription_price_mismatch` |
| **D-032** | P3 | perf | TBT de `/pt/legal/privacy` em móvel: 220 a 230 ms (alvo ≤ 200 ms), nota 96 | 3 execuções | Lighthouse (`$SCRATCH/r3/lh/legal-mobile-*.json`) | 3 | aberto | growth/builder | orçamento de TBT nas páginas legais |

Descartado na triagem (ronda 2): o custo do `Array.shift()` na janela de eventos de teste (144 µs por evento, só em modo de teste).

Histórico de severidade: nenhuma severidade foi baixada. O SEC-17 ficou P2 (o auditor aplicou a regra do nível mais alto entre P2 e P3; eu reproduzi o efeito e mantive P2: sem atacante, modo de teste e perda recuperável com reembolso ou concessão manual; **deixa de ser aceitável assim que `PAYMENTS_LIVE=true`**, por isso a correção é pré-requisito do pagamento real). A reclassificação de uma parte de SEC-02 para P3 (D-021) é do auditor (`06-security.md` §0.2).

## 11. Rondas de correção

| Ronda | Âmbito testado | Novos P0 / P1 / P2 / P3 | Corrigidos | Abertos no fim (P0 / P1 / P2 / P3) | Ronda limpa? |
|---|---|---|---|---|---|
| 0 | linha de base: `npm ci`, `check`, 230 e2e | 0 / 0 / 0 / 0 | n/a | 0 / 0 / 0 / 0 | sim |
| 1 | completo (e2e + QA, axe, Lighthouse, SEO, consentimento, segurança, exploratório, `--repeat-each=3`, mutações) | 0 / 0 / 6 / 13 | 0 | 0 / 0 / 6 / 13 | não (6 P2 > 5) |
| fix 1 | `civil-pt: qa — fix round 1` (D-001 a D-005) | | | | |
| 2 | completo e re-verificação (777/777, teclado ×20, axe, Lighthouse, SEO, consentimento, segurança dinâmica, PDF hostil, iPhone 13 e Pixel 7, 84 capturas, mutações, `/code-review`) | 0 / 0 / 0 / 8 | 5 (D-001 a D-005) | 0 / 0 / 1 / 21 | sim |
| fix 2 | `civil-pt: qa — fix round 2` (V-01 e D-006) | n/a | D-006 e V-01 (por re-verificar) | | |
| **3** | **completo e re-verificação:** `npm ci`, `check`, 276 e2e (duas vezes: `afe452e` e `8031f59`), `--repeat-each=3` (827/828), `--repeat-each=30` do teste intermitente, axe, Lighthouse (8 páginas/perfis × 3), SEO das 12 URLs, consentimento, sondas de segurança, 84 capturas revistas, mutações de D-006, reprodução do SEC-17 | **0 / 0 / 2 / 3** (D-028, D-029; D-030, D-031, D-032) | **D-006** (V-01 provada, resta a Vercel) | **0 / 0 / 2 / 24** | **sim quanto a P0/P1** (nenhum novo); 2 P2 novos, dentro do limite de 5 |

Critério de saída `standard` (≤ 3 rondas, 0 P0/P1, ≤ 5 P2 com dono e justificação, última ronda sem novos P0/P1): **cumprido na ronda 3**, que é a última. Não há ronda 4. Se o orquestrador tiver margem, a melhor aposta é fechar **D-028** (pré-requisito de pagamento real) e **D-029** (perda de texto; o teste de regressão já está descrito) e pedir uma re-verificação curta à QA; sem isso seguem para o `launch` e para `docs/10-growth.md` com o dono indicado.

## 12. Lacunas e riscos residuais

| # | Não verificado / risco | Porquê | Quem e quando verifica | Tarefa |
|---|---|---|---|---|
| L-1 | Safari, Firefox, telemóveis reais (iPhone, Android), leitor de ecrã real. Emulação de iPhone 13 e Pixel 7 em Chromium: feita | só Chromium na sandbox; a emulação não prova o motor WebKit | fundador antes do lançamento (10 min), a registar em `HUMAN_TASKS.md` pelo orquestrador | HT a criar |
| L-2 | **Correção das quantidades em plantas reais de concurso** (gate G-GEO inconclusivo, ADR 0006): o motor foi testado só com folhas sintéticas | PDF reais nunca entram no repositório | fundador com 2 a 3 PDF reais através de `npm run ggeo`; decisão de lançamento | HT a confirmar com o fundador |
| L-3 | `npm run test:pg` (Postgres 16 real) e o adaptador Supabase real não corridos pela QA (inclui a purga de `trial_grants` e, depois de corrigido, os contratos do SEC-17, V-05) | sem servidor Postgres nem conta Supabase | `devops-engineer` na ligação ao projeto; QA do `launch` | tarefa E |
| L-4 | Pagamento real (Stripe *live* e métodos assíncronos reais), fatura, entrega de email (SPF/DKIM), Sentry real, analítica real | exigem contas, domínio e HT-04 a HT-07 | `09-launch` com *smoke test* (`BASE_URL=… npm run test:smoke`) | tarefas A, B, G, H |
| L-5 | **V-01, só o *runtime* da Vercel** (carregar e processar `app/fixtures/vector-a2.pdf` numa *preview*; sem `Cannot find module … [worker thread]` nos *logs*) e **V-02** (capacidade em 1 vCPU / 2 GB, mais o cenário SEC-15g). O *build* de produção, os ficheiros por função e um servidor mínimo fora da árvore já estão provados | só se pode fazer com a conta Vercel do fundador | `devops-engineer` / QA de lançamento, **bloqueia o lançamento** (V-01, P1 se falhar) | — |
| L-6 | Lighthouse contra o URL real (CDN, TLS, HTTP/2) e Core Web Vitals reais | só o *build* local foi medido | `devops-engineer` após a *preview*; depois `docs/10-growth.md` | — |
| L-7 | Carga (autocannon) e latência dos endpoints de processamento em *serverless* | sem endpoint público de leitura relevante | QA de lançamento | — |
| L-8 | `docs/09-launch.md` (runbook) ainda não existe; os 8 *runbooks* de `docs/runbooks/` existem | a fase `launch` está pendente | `devops-engineer` | — |
| L-9 | Marcadores `[A PREENCHER PELO FUNDADOR]` e `PENDING_FOUNDER` no rodapé e nas páginas legais | HT-04 e HT-05 abertas; um teste e2e falha de propósito se existirem num *build* de lançamento | fundador | HT-04, HT-05 |
| L-10 | Cobertura de linhas não recalculada depois do isolamento de PDF | informativa; sem quota | opcional no `launch` | — |
| L-11 | `/security-review` e `/code-review` como *skills* não corridas sobre o diff da ronda 3 (81 linhas de produto, lidas à mão pelo auditor e pela QA) | o diff é pequeno e foi lido por inteiro; a ronda 2 correu `/code-review` ao diff anterior | opcional no `launch` | — |
| L-12 | Lighthouse e `--repeat-each=3` não repetidos no HEAD `8031f59` (só unitários, e2e completo, `lint`, `typecheck`, `verify:build`) | a alteração desse HEAD é só um campo de *log* no isolamento de PDF | — | — |

Defeitos P2/P3 adiados para o backlog de `10-growth`: D-016 a D-019, D-032.

## 13. Checklist G2 (parte de QA)

- [x] Zero P0/P1 abertos · [x] ≤ 5 P2 abertos com dono (2: D-028, D-029)
- [x] Axe sem graves/críticas (todas as rotas × idiomas × claro/escuro/contraste forçado × 3 larguras × 2 telemóveis emulados)
- [x] Lighthouse ≥ 90 nas 4 categorias na landing (mediana de 3, móvel e desktop, `pt` e `en`): 99 a 100 (preços móvel: 94 a 97; páginas legais: 96)
- [x] Páginas legais ativas em `pt` e `en`, ligadas no rodapé · [x] Consentimento antes de analítica verificado (`consent.spec.ts`)
- [x] Pagamentos de ponta a ponta em modo de teste (Passe, subscrição e pagamento de confirmação tardia, `us-08`, `us-12`, `qa-d001`) · [ ] **recuperação de falha do *webhook* (D-028): pré-requisito de `PAYMENTS_LIVE=true`**
- [x] Analítica e Sentry inertes sem variáveis de ambiente
- [ ] `docs/09-launch.md` em rascunho (L-8, a assinalar ao `devops-engineer`)
- [ ] Sem marcadores do fundador no *build* de produção: **depende de HT-04 e HT-05** (L-9)
- [x] `npm audit --omit=dev` sem high/critical · [x] sem segredos no repositório, no histórico nem no *bundle*
- [~] Suite estável: e2e 276/276 duas vezes; `--repeat-each=3` 827/828, a falha é o D-029 (defeito de produto, aberto, não mascarado)
- [ ] Verificações que só o fundador ou o `launch` podem fazer: V-01 no *runtime* da Vercel (L-5), L-1, L-2, L-4

**Entregas para o orquestrador:** (1) acrescentar à tarefa A do fundador os 11 eventos do *webhook*, «só cartões ativos» e «portal sem troca de plano» (D-020, D-031); (2) registar em `HUMAN_TASKS.md` as verificações L-1 e L-2; (3) decidir se gasta uma ronda de correção em **D-028** e **D-029** antes do `launch`; se não, ficam com dono e D-028 como bloqueio de `PAYMENTS_LIVE`; (4) correr `factory.py set-phase civil-pt qa done --summary "3 rondas, P0/P1 abertos 0, P2 2 (D-028, D-029), axe 0, LH min 94 (preços móvel; landing ≥ 99)"` e `validate` (a QA não alterou o estado da fase); (5) pôr V-01 (só o *smoke* na *preview*, passos em `06-security.md` §0.9), V-03 e V-05 no *runbook* de implantação.
