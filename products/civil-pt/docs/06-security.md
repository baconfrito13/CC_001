# Auditoria de segurança, rondas 1 a 3 — Rastoplan (`civil-pt`)

> **Fase:** `qa` (secção de segurança) · **Rondas:** 1, 2 e 3 de 3 (profundidade `standard`; a 3.ª é a última) · a **ronda 3 está na secção R3** e prevalece sobre a ronda 2 (secção 0) e sobre o texto da ronda 1 (secções 1 a 9) · **Auditor:** `security-auditor` (independente do construtor) · **Datas:** 2026-11-28 (rondas 1 e 2) e 2026-11-29 (ronda 3) · **Âmbito:** `products/civil-pt/app` · **Referência:** `factory/checklists/security.md` (ASVS nível 1) e modelo de ameaças T-01 a T-16 de `docs/04-architecture.md` §11.
>
> **Resumo da ronda 3 (2026-11-29, `afe452e`):** 0 P0, 0 P1, **1 P2 novo (SEC-17)**, 15 P3 (os 13 da ronda 2 mais SEC-18 e SEC-19). O diff das correções da ronda 2 (`7dae602..afe452e`) não tem impacto de segurança: 81 linhas de produto, sem tocar em autenticação, dados, faturação, cabeçalhos, migrações nem dependências. O P2 novo **não vem desse diff**: é uma falha de idempotência do *webhook* da Stripe (a reclamação do evento é confirmada antes de o efeito ser aplicado e nada a repõe se o processo morrer ou se a libertação falhar), que as rondas anteriores marcaram «Pass (estático)»: o caminho revisto era o de o tratamento lançar um erro, não o de a recuperação falhar ou o processo morrer. Sem ele a ronda seria limpa. Critério de saída `standard` (zero P0/P1, ≤ 5 P2 com dono, última ronda sem P0/P1 novos): **cumprido do lado da segurança**; condições antes do `lancar` na secção R3.1.
>
> **Resumo da ronda 2:** 0 P0, 0 P1, **0 P2**, 13 P3. Os três P2 da ronda 1 (SEC-01, SEC-02, SEC-03) ficam fechados na parte explorável, por revisão estática; falta a confirmação por execução do isolamento de PDF no *build* de produção e na Vercel (verificação **V-01**, bloqueante para o lançamento). **Atualização (ronda de correção 2, construtor, 2026-11-29):** a V-01 foi verificada por execução no *build* de produção e nos ficheiros que o *build* manda enviar por função (secção 0.9); fica só o *runtime* da Vercel, no *smoke* de uma *preview* do `launch`. Aguarda re-verificação do auditor.
>
> **Método e limites desta ronda:** revisão **estática** de todo o código de servidor, das 8 migrações SQL, da configuração (`next.config.ts`, CSP, `env.ts`, `vercel.json`) e dos testes que prometem cobertura, mais `npm audit`, deteção de segredos no código e no histórico, e licenças. **Não** compilei, não arranquei servidores nem corri testes (a QA está a corri-los) e **não editei código**. Tudo o que depende de um pedido real (cabeçalhos com `curl`, ciclo de 100 pedidos, *bundle* do cliente, arranque em produção com adaptadores de teste) está marcado «por confirmar (dinâmico)» e listado na secção 8 para a QA executar. Árvore revista: `civil-pt` em `0e33e30` (HEAD do repositório à hora da escrita), Node v22.23.5, `next` 16.4.6, `react` 19.3.1, `pdfjs-dist` 6.5.438, `stripe` 23.2.0, `zod` 4.6.7.

## R3. Ronda 3: diff das correções da ronda 2, achados novos e estado final

> **Árvore:** `afe452e` («civil-pt: qa — fix round 2»), árvore limpa (`git status` vazio), 2026-11-29, Node v22.23.5, `next` 16.4.6, `react` 19.3.1, `pdfjs-dist` 6.5.438, `stripe` 23.2.0, `zod` 4.6.7. **Diff revisto:** `7dae602..afe452e` em `products/civil-pt`, 20 ficheiros: **7 de produto** (`src/lib/seo.ts`, `pricing/page.tsx`, `legal/[doc]/page.tsx`, `api/dev/state/route.ts`, `pdf-isolation/index.ts`, `scripts/verify-worker-build.mts`, `package.json`: +81/−9 linhas), 6 de testes (`tests/e2e/qa-d001-async-payment.spec.ts`, `qa-devices.spec.ts`, `qa-v01-worker-build.spec.ts`, `seo.spec.ts`, `tests/support/worker-build.ts`, `tests/unit/seo.test.ts`: 810 linhas) e 7 de documentação e estado (`README`s, `05-build`, `06-qa-report`, `06-security`, `lessons`, `product.json`). **Sem alterações** em `supabase/`, `package-lock.json`, `next.config.ts`, `csp.ts`, `env.ts`, `vercel.json`, `.env.example`, autenticação nem faturação (`git diff --name-only`).

### R3.1 Veredicto

**Sem P0 e sem P1. Um P2 novo (SEC-17) e dois P3 novos (SEC-18, SEC-19).** Nenhum deles vem do diff da ronda 2: vieram de reler o caminho de recuperação do *webhook* e as regras de negócio da devolução de crédito e do portal da Stripe, que as rondas 1 e 2 tinham dado como «Pass (estático)» sem perguntar o que acontece quando a própria recuperação falha.

| Severidade | Quantidade | IDs |
|---|---|---|
| P0 | 0 | — |
| P1 | 0 | — (V-01 por confirmar na Vercel: P1 se falhar) |
| **P2** | **1** | **SEC-17** (novo) |
| P3 | 15 | SEC-04 a SEC-16 (ronda 1 e 2; SEC-12 e SEC-15 ganham sub-pontos) · **SEC-18 e SEC-19** (novos) |

**Critério de saída `standard` do lado da segurança** (zero P0/P1 abertos, ≤ 5 P2 com dono e justificação, última ronda sem P0/P1 novos): **cumprido**. Não baixei a gravidade do SEC-17 para o conseguir: entre P2 e P3 ficou o nível mais alto (regra do playbook). O dono é o `fullstack-engineer` e a justificação para não bloquear o G2 é que o modo de teste não move dinheiro. **Condições que ficam para o `lancar`:**

1. **SEC-17 fechado antes de `PAYMENTS_LIVE=true`** (a correção é pequena: uma migração e três testes). Se o orquestrador ainda tiver uma ronda de correção, é o melhor uso dela.
2. **V-01, o *smoke* da *preview* da Vercel** (§0.9): P1 se o *worker* de PDF não arrancar lá.
3. SEC-13 (os 11 eventos do *webhook* na tarefa A) e SEC-19 (portal da Stripe sem troca de plano), ambos na tarefa do fundador.
4. Definições do Auth da Supabase da tarefa E (SEC-04, SEC-11) e `npm audit` repetido na véspera.

### R3.2 Método e limites

- Revisão **estática**. Li o diff completo (`git diff 7dae602..HEAD`), os ficheiros que ele toca e, **fora do diff**, o que ainda não tinha sido lido com a pergunta «e se isto falhar a meio»: `billing/{webhook,handlers,service,stripe-provider,stripe-schemas}.ts`, `ops/reconcile.ts`, `scripts/{reconcile-stripe,seed,erase-user}.mts`, `auth/{service,handlers,supabase,redirect,cookies,proxy}.ts`, `documents/{service,handlers,inspect}.ts`, `review/{handlers,service}.ts`, `map/handlers.ts`, `account/{handlers,service}.ts`, `processing/handlers.ts`, `pdf-isolation/*`, `http.ts`, `proxy.ts`, `next.config.ts`, `csp.ts`, `env.ts`, `storage/{supabase,paths}.ts`, as rotas `api/dev/*`, as páginas mock de pagamento, o modelo de email do Supabase e as migrações de `review`, `quantity_map`, `billing`, `ops` e as políticas de armazenamento de `init`.
- Corri: `npm audit --omit=dev --audit-level=high` e `npm audit --json`, `npm outdated --omit=dev`, `git grep` e `git log --all -G` com os padrões da *checklist*, verificação do *lockfile* e `grep` de `eval(`/`new Function(` no `pdfjs-dist` instalado. **Não** compilei, não arranquei servidores nem corri testes (a QA está a corri-los) e **não editei código**. Não há `.next` nesta árvore, por isso o `grep` do *bundle* do cliente (S-04) continua a ser o que a QA registou (§8 do `06-qa-report.md`: 0 JWT e nenhum `service_role` em `.next/static`).
- **`/security-review` não foi corrido como *skill*** (a ronda 2 e a QA também não): o diff da ronda 3 tem 81 linhas de produto e foi lido por inteiro; a `/code-review` de nível alto foi corrida pela QA na ronda 2 (`06-qa-report.md` §8). Fica registado como o resíduo que o playbook pede.
- O que depende de execução está nas verificações R3.6.

### R3.3 Revisão do diff `7dae602..afe452e`

| Ficheiro | O que muda | Risco | Veredicto |
|---|---|---|---|
| `lib/seo.ts`, `pricing/page.tsx`, `legal/[doc]/page.tsx` | `generateMetadata(…, parent)` e `await parent`: as imagens `og:image`/`twitter:image` que a *layout* já resolveu (URL com *hash*, tipo, tamanho, `alt`) passam para o objeto da página | nenhuma entrada do utilizador; nenhum *sink* novo; o `dangerouslySetInnerHTML` da página legal continua a ser o Markdown do repositório processado no *build*, sem alteração | **Pass** |
| `api/dev/state/route.ts` | novo `?isolation` devolve `{pdfIsolation}` | atrás de `devRoutesEnabled` (primeira linha do `GET`); 404 em produção; num *preview* mal configurado (SEC-12.1) só revela o modo de isolamento | **Pass** |
| `pdf-isolation/index.ts` | só um comentário (3 linhas) | nenhum | **Pass** |
| `package.json` | só os *scripts* `check` e `verify:build` | dependências e `package-lock.json` **iguais** (239 pacotes com `resolved`, todos de `registry.npmjs.org` e com `integrity`; nenhum pacote de produção com *script* de instalação) | **Pass** |
| `scripts/verify-worker-build.mts`, `tests/support/worker-build.ts` | prova do *build* (V-01): copia os ficheiros do rasto `.nft.json` de uma função para um `mkdtemp` em `os.tmpdir()` e arranca o *worker* a partir daí | só corre no CI e no `npm run check`; recusa ligações simbólicas absolutas e ficheiros fora da pasta da app (`copyTraced`); o processo filho recebe só `PATH` e `NODE_ENV`; `rmSync` apenas da sua própria pasta temporária; prazos de 40 s e 60 s; não vai no *bundle* (`tests/` e `scripts/` estão fora de `src/`) | **Pass** |
| `tests/e2e/qa-d001-async-payment.spec.ts` | assina eventos com o segredo da *mock* e com um errado (`whsec_not_the_secret_at_all`) | o segundo é um literal de teste (o `_` impede o padrão `whsec_[0-9A-Za-z]{16,}`), não é uma credencial | **Pass** |

### R3.4 V-01 reavaliada (o que a evidência do construtor prova e o que não prova)

Li o código da prova (`tests/support/worker-build.ts`, 334 linhas) em vez de aceitar a tabela da §0.9 como estava. **Não a repeti** (a QA corre o e2e). O raciocínio está certo e a prova **pode falhar**: `qa-v01-worker-build.spec.ts:61-73` deixa de fora o *chunk* do *worker*, um *chunk* de que ele depende e o `pdfjs-dist`, e exige que cada omissão faça a execução falhar. O que se verifica: o *chunk* existe, cada função cujo *bundle* o referencia lista-o no seu `.nft.json`, e o *worker* lê uma folha a partir só desses ficheiros copiados para uma pasta vazia. O servidor `output: "standalone"` movido para fora da árvore (26/26 e2e, segundo a §0.9) é o que exercita o *wrapper* real do Turbopack, que o *harness* só imita (`workerData.__turbopack_globals__: {}`).

- **Prova:** o *build* de produção do Next 16.4.6 emite o *worker*, o rasto de ficheiros que a Vercel lê inclui-o em cada função que o pode arrancar, e arranca só com esses ficheiros. Isto fecha o risco «o Turbopack não emite o *worker*» que a ronda 2 deixou aberto.
- **Não prova:** o *runtime* da Vercel (Node, 2 GB / 1 vCPU, `worker_threads` com `resourceLimits` sob a camada deles). Continua a ser o *smoke* de §0.9, **bloqueante do lançamento**, P1 se falhar (falha fechada, sem exposição de dados).
- **Subproduto útil para o SEC-15(f):** o *harness* arranca o *worker* com um ambiente de só `PATH` e `NODE_ENV`, e o caminho do *worker* (`pdf-isolation/worker.ts`, `engine/*`, `documents/inspect.ts`, `scale/*`) não tem nenhuma referência a `process.env` nem a `getEnv` (`grep` vazio). Logo, passar `env: { NODE_ENV: "production" }` ao `new Worker` é seguro e retira da *thread* as chaves de serviço, da Stripe, o `CRON_SECRET` e o `HASH_SALT`.

### R3.5 Achados novos

| ID | Sev. | Área | Título | Dono |
|---|---|---|---|---|
| **SEC-17** | **P2** | Pagamentos / integridade (W-01, T-02, T-13) | O *webhook* reclama o evento antes de o aplicar; se o processo morrer ou a libertação falhar, o pagamento fica sem folhas e o `reconcile-stripe` não o vê | `fullstack-engineer` (migração + código), `qa-engineer` fecha |
| SEC-18 | P3 | Lógica de negócio (T-07) | «Esta folha não funcionou» depois de exportar o mapa devolve o crédito e o cliente fica com o ficheiro | `fullstack-engineer` / `architect` |
| SEC-19 | P3 | Pagamentos / configuração | O direito de uma subscrição segue os metadados do *checkout*, não o preço que a Stripe cobra; depende da configuração do portal | fundador (tarefa A) + `fullstack-engineer` |
| SEC-12.5 | P3 | Configuração | `PROCESSING_MODE` por omissão é `inline` e a produção não o recusa | `devops` |
| SEC-15(g) | P3 | Abuso (T-07) | Falhar não custa nada: um PDF hostil é tempo de executor grátis, por conta | `fullstack-engineer` |

#### SEC-17 · P2 · O *webhook* reclama o evento antes de o aplicar e nada o repõe se o processo morrer ou se a libertação falhar

- **Área / ASVS:** Pagamentos e lógica de negócio (V11, V13); *checklist* W-01 («idempotência por id de evento»), ameaças T-02 e T-13.
- **Evidência:**
  - `billing/webhook.ts:463-483` (`handle`): `claimEvent` → `dispatch` → **só se `dispatch` lançar** corre `releaseEvent`. O `releaseEvent` não está protegido: se ele próprio lançar, o erro original perde-se e a reclamação fica.
  - `20261203100000_billing.sql:69-92`: `claim_event` faz `insert … on conflict do nothing` e `release_event` apaga; `data/rpc.ts:455-465`: cada uma é uma chamada HTTP separada ao PostgREST. O efeito (`linkCustomer`, `recordPurchase`, `grantLot`, …) são outras chamadas. **Não há transação comum nem arrendamento** (nenhum `finished_at`, nenhum prazo): uma reclamação existe para sempre.
  - `ops/reconcile.ts:31-37`, `scripts/reconcile-stripe.mts:51` e `handled_events` (`20261205100000_ops.sql:54-60`): consideram «tratado» **qualquer id presente em `stripe_events`**; e o repasse (`processor.handle`) começa pelo mesmo `claimEvent`, por isso devolve `duplicate`. A rede de segurança documentada não consegue repor um evento reclamado e não aplicado.
  - `tests/unit/billing-webhook.test.ts:~800-830` cobre «o tratamento falha → a reclamação é libertada → a repetição concede». **Não** cobre «o tratamento falha e a libertação também» nem «o processo morre entre a reclamação e o fim».
- **Caminho (sem atacante; só a Stripe assina eventos):**
  1. A Stripe entrega `checkout.session.completed` de um Passe pago.
  2. O servidor reclama o `event.id` (confirmado na base de dados).
  3. A base de dados ou a rede falham a meio do `dispatch` (uma Supabase em *brownout* é o caso típico: a falha que impede o `grantLot` impede também o `releaseEvent`), **ou** a função é terminada entre os passos 2 e o fim (limite de tempo, memória, reciclagem da instância, implantação).
  4. A resposta é 500 ou nenhuma; a Stripe repete mais tarde.
  5. A repetição encontra a reclamação e devolve `200 {"outcome":"duplicate"}`; a Stripe deixa de repetir.
  6. O cliente pagou, não tem folhas, não há nenhuma linha de erro nova, e o `reconcile-stripe` responde «Os livros e a Stripe estão de acordo». Só se descobre por reclamação do cliente ou comparando a Stripe com `purchases` à mão. Uma variante mais fina: o processo cai depois do `recordPurchase` e antes do `grantLot`, e fica uma compra sem lote.
- **Impacto:** dinheiro cobrado sem direito entregue, de forma silenciosa e sem o resgate previsto. É o mesmo efeito do SEC-01 (que foi P2), agora sem a condição «métodos tardios ativos»: vale para **qualquer** pagamento. Não é explorável por terceiros e a probabilidade por pagamento é baixa, mas é correlacionada com incidentes do fornecedor (quando acontece, acontece a vários clientes ao mesmo tempo). Rebaixar para P3 por ser raro seria trocar probabilidade por gravidade; ficou P2.
- **Correção (a mais pequena; os efeitos já são idempotentes por construção — um pagamento tem uma compra e uma compra tem um lote — por isso repetir é seguro):**
  1. `stripe_events.finished_at timestamptz` e uma função `finish_event(p_event)` chamada no fim de `handle` (com `try/catch` que só regista, porque o efeito já foi aplicado).
  2. `claim_event` devolve `claimed: true` também quando já existe uma reclamação **sem** `finished_at` e com `received_at < p_now − interval '10 minutes'` (arrendamento maior do que a duração máxima da função), renovando-a com `update … where finished_at is null and received_at < …`.
  3. `handled_events` (e o `handledEvents` em memória) só devolve ids com `finished_at`, para o `reconcile` os ver em falta.
  4. Proteger o `releaseEvent` com `try/catch` que preserva o erro original e regista `webhook_release_failed` (com 2, a falha deixa de ser fatal).
  5. Alerta em `ops/alerts` quando `count(stripe_events where finished_at is null and received_at < now() − 10 min) > 0`.
  Alternativa mais cara: uma função SQL por tipo de evento que reclama e aplica numa só transação.
- **Testes de regressão:** (1) unitário: o `grantLot` lança e o `releaseEvent` também → a repetição **depois do arrendamento** concede uma só vez; (2) contrato (memória, SQL em PGlite e Postgres real): reclamação sem `finish_event` → segunda reclamação imediata devolve `claimed:false`, passados 10 min devolve `true`, com `finish_event` nunca; `handled_events` não devolve o id por terminar; (3) e2e (`qa-d001`): variante em que o servidor falha o `grantLot` uma vez e a repetição assinada concede.
- **Dono:** `fullstack-engineer`; fecha o `qa-engineer`. **Estado:** aberto; **recomendado fechar antes de `PAYMENTS_LIVE=true`**.

#### SEC-18 · P3 · «Esta folha não funcionou» depois de exportar devolve o crédito e o cliente fica com o ficheiro

- **Evidência:** `return_sheet` (`20261201100000_review.sql:323`) só exige que nenhum grupo da folha esteja `confirmed`; `set_group_review` (`:192`) deixa passar de `confirmed` para `pending` ou `rejected` sem olhar para `article_id` nem para exportações; o mapa só conta grupos confirmados e de folhas não devolvidas (`quantity_map.sql:get_project_map`, `map/quantities.ts:112-113`), por isso uma exportação **anterior** não é afetada; o limite é `returns_used < 3` por lote (`init.sql:184, 632-636`).
- **Caminho:** conta com lote pago: processa uma folha (cobrada) → confirma os grupos → atribui a artigos → exporta o `.xlsx` → põe todos os grupos em «pendente» → «Esta folha não funcionou» → o crédito volta ao lote. Repetível até 3 vezes por lote (num Passe de 20, até 15 % das folhas). A versão sem exportar existe por desenho (US-05.7: as quantidades dos grupos pendentes veem-se no ecrã antes de devolver).
- **Impacto:** fuga de receita pequena, limitada e deliberada. Não toca em dados de terceiros.
- **Correção:** `return_sheet` recusa (`has_exported`) quando existe um `map_exports` do projeto posterior ao fim do processamento da folha, ou quando algum grupo da folha ainda tem `article_id`; `set_group_review` limpa o `article_id` quando o grupo deixa de estar `confirmed` (também evita um grupo não confirmado «pendurado» num artigo). Teste de contrato nos dois adaptadores.
- **Estado:** aberto; aceitável com justificação escrita se o fundador preferir a simplicidade.

#### SEC-19 · P3 · O direito de uma subscrição segue os metadados do *checkout*, não o preço cobrado

- **Evidência:** `billing/webhook.ts:240-243` e `:302` (`offerOf(meta.offer, "subscription")`: o plano e as folhas vêm dos metadados que o servidor pôs ao criar a sessão); `stripe-schemas.ts` não lê o preço do item da subscrição nem da linha da fatura; `stripe-provider.ts:92-100` (`billingPortal.sessions.create` sem `configuration`, vale a configuração por omissão do painel); `docs/05-build.md:43` (a tarefa A pede só «o portal com cancelamento ao fim do período»).
- **Caminho:** se o fundador ativar no portal «os clientes podem trocar de plano» (ou de quantidade), um cliente «Empresa» passa para um preço mais barato; a Stripe cobra o novo preço, mas os metadados da subscrição não mudam, e `onInvoicePaid` continua a conceder as folhas do plano caro. Com a configuração por omissão do portal (troca de plano desligada) não acontece.
- **Impacto:** fuga de receita, só por configuração do fundador; não é *bypass* de pagamento.
- **Correção:** (1) na tarefa A: «Portal de clientes: só cancelamento e métodos de pagamento; **desligar** troca de plano e de quantidade»; (2) defesa em profundidade: ler o preço do item da subscrição e da linha da fatura (confirmar o nome do campo na versão fixa da API) e, se não for o `STRIPE_PRICE_*` da oferta (`priceIdFor`), registar `subscription_price_mismatch` e não conceder (`UnprocessableEvent`) até alguém olhar.
- **Estado:** aberto.

**Acrescentos a achados existentes (sem ID novo):**

- **SEC-12.5 · `PROCESSING_MODE`.** O valor por omissão é `inline` (`env.ts:100`) e `productionProblems` não o recusa; `docs/05-build.md:43` e a arquitetura pedem `after` em produção, mas só por escrito. Em `inline`, o pedido «Processar» de um cliente corre `executor.drain()` (a fila inteira, de todas as contas) dentro do seu próprio pedido, até ao `maxDuration`. **Correção:** recusar `inline` em produção como já se faz com `PDF_ISOLATION=inline`, ou fazer de `after` o valor por omissão quando `NODE_ENV=production`.
- **SEC-15(g) · Falhar não custa nada.** `claim_next_sheet` limita a 3 folhas em processamento por conta (`processing_queue.sql:108`, `p_per_user`), uma folha que falha liberta a reserva (US-04, critério 4: «falha sem custo») e o limite de pedidos é 60/h (`process:<user>`). Um PDF de «bomba de formulários» passa o `finalize` (a inspeção não executa os operadores) e ocupa o executor até ao prazo do motor (240 s + 10 s) **sem custo para quem o carrega**. Uma só conta de avaliação mantém 3 lugares ocupados quase continuamente (até ~45 tentativas/h) e cada instância tem 2 lugares; os pedidos legítimos esperam, no pior caso, um ciclo de ~4 min (a fila é FIFO), e várias contas (3 novas por IP/dia; SEC-04 contorna isto) multiplicam o efeito. **Correção:** um disjuntor por conta: depois de 3 falhas `timeout` ou `too_many_vertices` em 24 h, `process` responde 429 com `Retry-After` durante 24 h e regista o evento; ou cobrar a folha a partir da 3.ª falha desse tipo. **V-02** passa a incluir este cenário (3 folhas hostis de uma conta + 1 normal de outra: a normal tem de acabar em menos de 60 s).
- **SEC-15(f).** A viabilidade está provada em R3.4: `env: { NODE_ENV: "production" }` ao criar o *worker*.

### R3.6 Estado de todos os achados e verificações pendentes

| ID | Sev. | Estado na ronda 3 |
|---|---|---|
| SEC-01, SEC-02 (retenção), SEC-03 | P2 → fechados | **Fechados** (rondas 2 e 1); nenhum dos ficheiros em causa mudou na ronda 3 |
| **SEC-17** | **P2** | **Novo, aberto**; fechar antes de `PAYMENTS_LIVE=true` |
| SEC-04 a SEC-11 | P3 | **Abertos, sem alteração** (`http.ts`, `auth/*`, `csp.ts`, `waitlist/*`, `billing/handlers.ts`, migrações: nenhum no diff) |
| SEC-12 | P3 | Aberto; **+ SEC-12.5** |
| SEC-13 | P3 | Aberto: `HUMAN_TASKS.md` continua sem a tarefa A (`grep -i "webhook\|async_payment"` vazio) |
| SEC-14 | P3 | Aberto, risco aceite |
| SEC-15 | P3 | Aberto; **+ (g)** e a evidência para (f) |
| SEC-16 | P3 | Aberto (`waitlist/handler.ts:22` e `withdrawal/handler.ts:22` iguais) |
| **SEC-18**, **SEC-19** | P3 | **Novos, abertos** |

| ID | Verificação por execução | Bloqueia |
|---|---|---|
| V-01 | *Smoke* da *preview* da Vercel (§0.9, passos 1 a 4) | **Sim: lançamento** (P1 se falhar) |
| V-02 | Capacidade num contentor de 1 vCPU / 2 GB, **mais** o cenário SEC-15(g) | Não (P2 se mostrar morte do processo ou *event loop* > 5 s) |
| V-03 | Migração `…206100000_retention.sql` antes do código novo | Não |
| V-04 | Segundo `PUT` ao mesmo URL de carregamento assinado | Não |
| **V-05** | Testes de contrato do SEC-17 em Postgres real (`npm run test:pg`) | Antes de `PAYMENTS_LIVE=true` |

### R3.7 Verificações repetidas nesta ronda (D-01, S-01 a S-03, Z-01, Z-06)

| Verificação | Comando / método | Resultado |
|---|---|---|
| Dependências (D-01) | `npm audit --omit=dev --audit-level=high` e `npm audit --json`, 2026-11-29 ≈ 00:55Z | `found 0 vulnerabilities`, exit 0; info 0, low 0, moderate 0, high 0, critical 0 (prod 44, dev 152, opcionais 137, *peer* 35, total 245) |
| Desatualizadas | `npm outdated --omit=dev` | só `marked` 18.1.0 → 18.3.0 (minor) e `@types/node` 22 → 26 (de propósito, segue o *runtime* Node 22); `next`, `react`, `stripe`, `zod`, `pdfjs-dist`, `@supabase/*` e `resend` na versão mais recente |
| *Lockfile* e cadeia (D-02, D-03) | leitura de `package-lock.json` | 239 pacotes com `resolved`, todos `registry.npmjs.org` e com `integrity`; nenhum de produção com `hasInstallScript`; `package-lock.json` fora do diff |
| `pdfjs-dist` sem `eval` | `grep -c "eval(\|new Function("` em `pdf.mjs` e `pdf.worker.mjs` | 0 e 0 (6.5.438) |
| Ficheiros de ambiente (S-01) | `git ls-files` e `git log --all --name-only` | só `app/.env.example` (sem valores atribuídos), hoje e na história |
| Segredos na árvore (S-02) | `git grep -nIE` com os padrões da *checklist* (Stripe, Anthropic, AWS, GitHub, Slack, chave privada, JWT) | só o literal de teste `sk_live_abcdefghijklmnop12345` (`tests/unit/ops-sentry.test.ts:238`) e documentação que o cita; nenhum JWT; as atribuições genéricas (`secret`, `token`, `password` ou `api_key` = texto de 12 ou mais caracteres) só dão duas constantes de teste inventadas em `tests/unit` (`billing-service.test.ts:233`, `workspace-handlers.test.ts:556`) |
| Segredos na história (S-03) | `git log --all -G'<padrões>' -- products/civil-pt` | 4 *commits*; as linhas encontradas são o mesmo literal de teste ou documentos que o citam |
| Chave de serviço só no servidor (Z-06) | `grep -rnE "SERVICE_ROLE\|service_role" src` | só `auth/index.ts:26`, `storage/index.ts:15`, `data/index.ts:21` (todos em módulos `server-only`) e `env.ts`; 25 módulos `server-only` |
| Inventário de rotas (Z-01), estático | 39 `route.ts` e os `handlers.ts` | **22** exigem sessão (`authorize`: origem 403 nas escritas, 401 sem sessão), **8** são públicas por desenho (4 de `auth`, `health`, `billing/founder`, `waitlist`, `withdrawal`), **2** só com `CRON_SECRET` em tempo constante, **1** só com assinatura Stripe sobre o corpo cru, **6** `api/dev/*` só em modo de teste (cada uma abre com `devRoutesEnabled`). Páginas `/app/*` que mostram dados (`projetos`, `projetos/[id]`, `folhas/[id]`, `mapa/[id]`, `conta`): cada uma chama `userFromCookies()` por si (a *layout* sozinha não chega, porque não volta a correr na navegação do cliente); `/app` só redireciona |
| `server actions`, SSRF, HTML | `grep` | nenhum `"use server"`; nenhum `fetch` do servidor a URL do utilizador (só Stripe/Resend/Sentry/*webhook* da lista de espera, de configuração); `dangerouslySetInnerHTML` só em `legal/[doc]/page.tsx` e `JsonLd.tsx` |
| Vistas, funções e políticas SQL (Z-04, Z-06) | leitura das 9 migrações e um *script* que percorre os `create function` | uma só vista (`sheet_lot_balances`) com `security_invoker = true`; nenhuma política de escrita em `storage.objects` (só `select` por dono, `init.sql:438-443`); **81 definições de função, todas com `search_path`**; as 9 migrações terminam com `revoke execute on all functions in schema public from public, anon, authenticated` e `alter default privileges … revoke execute` (`init.sql:948`); zero `using (true)` |

### R3.8 *Checklist* de segurança: itens cujo estado mudou na ronda 3

| ID | Ronda 2 | Ronda 3 |
|---|---|---|
| W-01 (*webhook*) | P\* | **P\*** assinatura e janela · **F (P2)** idempotência sob falha: SEC-17 |
| W-04 (limites de débito) | P (parcial) | P (parcial): + SEC-15(g) |
| I-05 (limites de ficheiros, tempo, memória) | P\* | P\* (V-01 provada no *build*; falta a Vercel) |
| T-02 (*webhook* forjado/repetido) | Mitigada | **Parcial**: autenticidade e repetição sim; recuperação de falha não (SEC-17) |
| T-07 (abuso económico) | Parcial | Parcial: + SEC-15(g), SEC-18 |
| T-13 (reembolso, disputa, pagamento tardio) | Mitigada (SEC-13) | Mitigada (SEC-13, SEC-17, SEC-19) |
| Todos os outros | — | Sem alteração (S-01 a S-03, D-01 a D-04, Z-01, Z-06 repetidos em R3.7) |

### R3.9 Notas de integridade da ronda 3

- Os únicos pedidos de rede foram `npm audit` e `npm outdated` (registo do npm); o resultado foi lido como dados. Não consultei páginas de terceiros nesta ronda e nenhum conteúdo obtido continha pedidos dirigidos a este trabalho.
- Escrevi só este ficheiro e o registo de lições; não toquei em código, testes, migrações, `HUMAN_TASKS.md` nem em `product.json` (SEC-13, SEC-17, SEC-18 e SEC-19 são para o orquestrador e o `fullstack-engineer`).
- A descrição do comportamento da Stripe e do Supabase (limites do portal, campos da API) vem do código e da documentação do repositório, não de uma consulta nova; onde o nome de um campo pode ter mudado com a versão da API, digo-o e peço confirmação na versão fixa.

---

## 0. Ronda 2: verificação das correções e revisão do código novo

> **Árvore:** `7dae602` («civil-pt: qa — fix round 1»), sem alterações por consolidar em `products/civil-pt`. **Diff revisto:** `0e33e30..7dae602`, 44 ficheiros, dos quais 19 de produto (`src/`, `supabase/`, `.env.example`, `playwright.config.ts`; 914 linhas) e o resto testes, *fixtures*, documentação e capturas. `package.json` e `package-lock.json` **não mudaram** desde a ronda 1.

### 0.1 Método e limites

- Revisão **estática** do diff completo e dos ficheiros que ele toca (`pdf-isolation/*`, `billing/webhook.ts`, `data/memory.ts`, `data/types.ts`, `env.ts`, `events.ts`, `ops/service.ts`, `documents/{context,service}.ts`, `processing/{context,executor}.ts`, `dev/payments/route.ts`, `20261206100000_retention.sql`) e dos testes que prometem cobri-los (`tests/engine/pdf-isolation.test.ts`, `tests/unit/billing-webhook.test.ts`, `tests/contract/ops.contract.ts`, `tests/unit/env.test.ts`, `tests/e2e/qa-t04-hostile-pdf.spec.ts`, `fixtures/abuse.ts`).
- Re-verificação de cada SEC aberto na ronda 1: um ficheiro que não aparece no diff está, por construção, na mesma situação da ronda 1.
- Repeti `npm audit` (produção e total) e a deteção de segredos no código, no histórico e no diff. Consultei duas fontes externas (limites das *functions* da Vercel; estado do suporte a `worker_threads` no Turbopack), tratadas como dados.
- **Não** compilei, não arranquei servidores nem corri testes (a QA está a corrê-los) e **não editei código**. **Não** corri `/security-review` nem `/code-review`: as ≈ 900 linhas de produto do diff foram lidas por inteiro à mão; a QA mantém o pedido do playbook de correr as duas *skills* no fecho.
- O que depende de execução está marcado «por confirmar» e listado em 0.5.

### 0.2 Veredicto

**Sem P0, sem P1 e sem P2 abertos.** As três correções pedidas na ronda 1 estão feitas e, lidas contra o código, fecham o caminho de exploração descrito:

- **SEC-01** (pagamento tardio): o evento `checkout.session.async_payment_succeeded` entra na mesma função que o `checkout.session.completed`; não pode conceder duas vezes em nenhuma ordem (a compra é única por pagamento e o lote por compra).
- **SEC-02** (retenção de `trial_grants`): a manutenção apaga, de hora a hora, os registos de contas eliminadas com mais de 12 meses; o texto da política (pt e en) coincide com o comportamento.
- **SEC-03** (PDF hostil): todo o pdf.js do servidor corre agora num *worker thread* que se termina ao fim de um prazo duro e de um teto de memória observado de fora; em produção, `PDF_ISOLATION=inline` recusa o arranque.

Restam 13 P3 (9 da ronda 1 sem alteração e 4 novos, SEC-13 a SEC-16, três deles resíduos dos P2 fechados) e duas verificações por execução. **A V-01 é a única que pode reabrir uma gravidade alta:** se o *worker* não arrancar no *build* de produção ou na Vercel, nenhum PDF pode ser carregado nem medido (falha fechada, sem exposição de dados, mas as histórias US-02 e US-04 ficam inutilizáveis, o que seria P1).

| Severidade | Quantidade | IDs |
|---|---|---|
| P0 | 0 | — |
| P1 | 0 | — (V-01 por confirmar: P1 se falhar) |
| P2 | 0 | — (SEC-01, SEC-02 e SEC-03 fechados) |
| P3 | 13 | SEC-04 a SEC-12 (ronda 1, sem alteração) · SEC-13 a SEC-16 (ronda 2) |

**Sobre a reclassificação do resto do SEC-02 (hash sem sal) para P3 (SEC-14):** a gravidade P2 da ronda 1 assentava no incumprimento do prazo prometido («a política promete 12 meses; o código não cumpre»). O reforço do *hash* era, no texto da própria ronda 1, a parte «opcional e melhor» da correção, e a política só promete «impressão digital (hash)». Não é uma baixa de gravidade para passar o portão: é separar duas coisas que a ronda 1 juntou.

### 0.3 Estado dos achados da ronda 1

| ID | Ronda 1 | Estado na ronda 2 | Evidência |
|---|---|---|---|
| SEC-01 | P2 | **Fechado (estático).** Resíduo operacional em **SEC-13** (P3) | `billing/webhook.ts:68-76` (`HANDLED_EVENT_TYPES` com os dois tipos novos), `:193-200` (sem concessão se `payment_status !== "paid"`), `:440-444` (`async_payment_succeeded` → `onCheckoutCompleted`; `async_payment_failed` → só *log*); `recordPurchase` com `stripeRef = payment_intent ?? session.id` e `on conflict (stripe_ref) do nothing` (`20261203100000_billing.sql:146`); `reconcile-stripe` usa a mesma lista (`ops/reconcile.ts:28`); `tests/unit/billing-webhook.test.ts`, bloco «D-001» (8 testes: `unpaid` não concede; confirmação concede uma vez, com 90 dias a contar da confirmação; duplicada; confirmação antes do checkout; falha; conta apagada; objeto inválido; lista de tipos) |
| SEC-02 | P2 | **Retenção fechada (estático).** O *hash* sem sal passa a **SEC-14** (P3) | `20261206100000_retention.sql` (mesma assinatura de `purge_counters(timestamptz)`, `security definer`, `search_path = ''`, `EXECUTE` só para `service_role`; apaga `user_id is null and created_at < p_now - interval '12 months'`); espelho em `data/memory.ts:135-148` (`monthsBefore`, também `<` estrito); `ops/service.ts` soma `trialGrants`; contrato `tests/contract/ops.contract.ts` («a trial fingerprint») corre em memória, em SQL no PGlite e em Postgres real (`tests/contract/{memory,sql}.test.ts`, `tests/pg/contract.test.ts`) com os limites exatos (no dia 12 meses fica; 1 ms depois vai; conta viva nunca; recente de outra conta eliminada fica); política `src/content/legal/{pt,en}/privacy.md` (linhas 28 e 78) já diz «até 12 meses depois da data em que a avaliação foi concedida» |
| SEC-03 | P2 | **Fechado na forma (estático); falta confirmação por execução (V-01).** Resíduos em **SEC-15** (P3) | `pdf-isolation/{index,worker,protocol,context}.ts`; `documents/context.ts` e `processing/context.ts` passam `getPdfIsolation()` ao serviço e ao executor; todos os outros pontos de entrada do pdf.js no servidor foram enumerados (`grep openPdf\|analyzeSheet\|inspectPdf`): só `scripts/` (operador, ficheiros próprios) ficam fora do isolamento; `env.ts:137-147, 247-249` (limites com mínimo e máximo, `PDF_INSPECT_SECONDS ≤ 55 < maxDuration 60` do `finalize`, `PROCESSING_BUDGET_SECONDS ≤ 280` + 10 s de folga `< 300` do `process`; `inline` recusado em produção); `fixtures/abuse.ts` e `tests/engine/pdf-isolation.test.ts` (a bomba de formulários, a bomba de texto, o teto de memória, o ciclo de páginas, a tabela `xref` de 5 milhões de linhas, 3000 formulários encaixados, o `event loop` medido com um temporizador de 50 ms) e `tests/e2e/qa-t04-hostile-pdf.spec.ts` (servidor de produção, `/api/health` a responder < 3 s e saldo intacto) |
| SEC-04 a SEC-12 | P3 | **Sem alteração.** Nenhum dos ficheiros em causa foi tocado (`http.ts`, `auth/service.ts`, `auth/supabase.ts`, `csp.ts`, `billing/handlers.ts`, `waitlist/*`, migrações `…150000` a `…205100000`); nenhuma migração nova revoga os *grants* de escrita (SEC-04) | `git diff --stat 0e33e30..7dae602 -- src supabase` |

Notas sobre os itens sem alteração, à luz do código novo:

- **SEC-12.1** ganha uma consequência: a recusa de `PDF_ISOLATION=inline` está *depois* de `if (override) return problems` (`env.ts:244-249`), por isso um *preview* com `ALLOW_TEST_ADAPTERS=true` posto por engano passa também a ler PDFs na *thread* do pedido. Mesma correção (recusar o *override* sempre que `VERCEL_ENV` esteja definido).
- A rota de teste nova `reset_founder_slots` (`api/dev/payments/route.ts:53, 97-102`) está atrás de `devRoutesEnabled` (os cinco adaptadores de teste) e só atua na memória: sem risco novo em produção, e o mesmo de SEC-12.1 num *preview* mal configurado.
- A janela de eventos em memória de 50 000 (`events.ts`, `TEST_MODE_EVENT_WINDOW`) só existe com `devRoutesEnabled`; em produção mantém-se o *buffer* pequeno.
- SEC-09 (sem teto de armazenamento) ganha um pormenor: um URL de carregamento assinado vale 2 h (`storage/supabase.ts`, constante `SUPABASE_UPLOAD_URL_SECONDS`) e, depois de `reject()` ou `abortUpload()` apagarem o objeto (`documents/service.ts`, `reject` e `discardObject`), o caminho fica livre: um novo `PUT` ao mesmo URL cria um objeto sem linha na base de dados, que nenhuma manutenção varre (só a eliminação do projeto ou da conta o faz). O `upsert` do URL assinado **não** foi confirmado (depende da definição do *token* no Storage da Supabase): confirmar na tarefa E com um segundo `PUT` ao mesmo URL (esperado: 409 e, depois de apagado, aceite). Continua P3, no mesmo teto de armazenamento por conta.

### 0.4 Código novo: o que foi verificado e está bem

| Área | Resultado | Evidência |
|---|---|---|
| Fronteira do *worker* | **Pass (estático)** | só dados simples atravessam (`pdf-isolation/protocol.ts`); os *bytes* são copiados e transferidos (`index.ts`, `job.bytes.slice()` e `postMessage(…, [bytes.buffer])`), o chamador mantém os seus (teste «leaves the caller's bytes alone»); o relógio `now` (função) é removido antes de enviar; erros do motor atravessam só como código (`worker.ts:failure`), qualquer outro é `internal` e o texto (≤ 300 caracteres) só vai para o `Error` local, nunca para o utilizador nem para o *logger* (`guarded` regista só `check`, `error_code`, `duration_ms`) |
| Falha fechada | **Pass (estático)** | prazo, memória ou saída inesperada do *worker* terminam o trabalho com erro (`finish` uma só vez, `terminate()` sempre); no carregamento (`inspect`) um *worker* parado vira `{ ok:false, reason:"type" }`, o ficheiro é rejeitado e o objeto apagado; no processamento a folha falha **sem custo** (livro-razão) e o erro tem o código do motor (`timeout`, `too_many_vertices`) |
| Limites configuráveis | **Pass** | `PDF_INSPECT_SECONDS` 1–55, `PROCESSING_BUDGET_SECONDS` 5–280, `PDF_MEMORY_MB` 256–8192, `PDF_ISOLATION` só `worker`/`inline`; `tests/unit/env.test.ts` cobre os limites e a recusa em produção |
| Opções do pdf.js no *worker* | **Pass** | o *worker* corre o mesmo `inspectPdf`/`analyzeSheet`, logo as mesmas `DOCUMENT_OPTIONS` (`enableXfa:false`, sem fontes do sistema, `useWorkerFetch:false`, `maxImageSize`); nenhuma rota de rede nova; sem dependências novas |
| Concessão de pagamentos | **Pass (estático)** | só com evento assinado e `payment_status === "paid"`; a identidade vem dos metadados que o servidor pôs (`checkoutMetadata`), validados com zod; conta apagada → `ErasedAccount` → `ignored`, sem repetição; o evento `unpaid` é reconhecido (a reclamação do `event.id` fica) e a confirmação, que é outro `event.id`, concede |
| Migração de retenção | **Pass (estático)** | `create or replace` com a **mesma** assinatura (não cria sobrecarga); preserva os dois `delete` anteriores; termina com `revoke … from public, anon, authenticated` e `grant … to service_role` |
| Retenção em memória/SQL | **Pass** | mesma regra (`<` estrito, 12 meses de calendário, UTC); `delete_account` já põe `trial_grants.user_id` a `null` (`20261204100000_account.sql`, FK `on delete set null`) |
| Dependências (D-01) | **Pass** | `npm audit --omit=dev --audit-level=high` → `found 0 vulnerabilities`, exit 0; `npm audit --json` → 0 em tudo (prod 44, dev 152, opcionais 137); `package*.json` iguais à ronda 1 |
| Segredos (S-01 a S-03) | **Pass** | `git ls-files` só tem `.env.example`, sem valores (`grep '^[A-Z_]+=.+'` vazio); `git grep` com os padrões da *checklist* só dá o literal de teste `sk_live_abcdefghijklmnop12345`; o histórico só tem os prefixos documentados (`sk_live_`, `sk_live_x`) em testes e comentários; o diff novo não acrescenta nenhum JWT nem `service_role` |
| Inalterados e re-lidos | **Pass** | autenticação (`auth/service.ts`, `handlers.ts`: a ligação do email usa `site.url`, nunca o `Host`); `isSameOrigin`; apagar conta exige o email escrito (`account/handlers.ts`); nomes de ficheiros de descarga ASCII por `slugOf`; `hasCronSecret` em tempo constante; *buckets* privados, 50 MiB e `application/pdf` (`init.sql:427-429`); normalização de email com `+tag` e pontos do Gmail (`normalize_email`) |

### 0.5 Novos achados (P3)

#### SEC-13 · P3 · O fecho operacional do SEC-01 ainda não está escrito em lado nenhum que o fundador siga

- **Evidência:** `HUMAN_TASKS.md` não tem a tarefa A (Stripe): `grep -i "webhook\|async_payment"` não devolve nada; `docs/05-build.md:581` pede ao orquestrador que acrescente os dois eventos ao passo (3) da tarefa A e `docs/05-build.md:792` mantém «só cartão» como recomendação; `docs/02-business.md:71` e `docs/04-architecture.md:357` ainda listam 9 eventos; só o `.env.example` (linhas 81-89) diz 11.
- **Caminho:** o fundador ativa Multibanco ou débito SEPA e cria o *endpoint* do *webhook* com os 9 eventos de `docs/02-business.md`; o Stripe nunca entrega `checkout.session.async_payment_succeeded` e volta a acontecer exatamente o SEC-01 (pago, sem folhas, sem alerta). O `reconcile-stripe` repõe-no, mas só quando alguém o corre.
- **Impacto:** dinheiro cobrado sem direito entregue, só com métodos tardios ativos. Código correto, processo por fechar.
- **Correção:** na tarefa A (criada pelo `launch`), pedir **os 11 eventos** (copiar de `HANDLED_EVENT_TYPES`) e «deixa só cartões ativos»; atualizar as duas passagens dos documentos; acrescentar uma linha à `launch-readiness` («o *endpoint* do *webhook* subscreve todos os tipos de `HANDLED_EVENT_TYPES`»); correr o `reconcile-stripe` (modo de leitura) na primeira semana.
- **Dono:** orquestrador/`devops-engineer` (documentos e tarefa do fundador). **Estado:** aberto.

#### SEC-14 · P3 · O *hash* do email em `trial_grants` é um SHA-256 sem sal (resto do SEC-02)

- **Evidência:** `20261128150000_init.sql:262` e `:736` (`encode(sha256(convert_to(normalize_email(p_email),'UTF8')),'hex')`); os contadores já usam `hmacRef` com `HASH_SALT` (`core/hash.ts`, `auth/service.ts`), os registos de avaliação não.
- **Caminho:** quem consiga ler a tabela (cópia de segurança, `service_role` comprometida) testa um dicionário de emails de empresas portuguesas e sabe quem já teve conta, até 12 meses depois de a eliminar. A tabela só é legível por `service_role`.
- **Impacto:** baixo; a minimização é pior do que o texto «impressão digital (hash) … sem o endereço» sugere a um leitor atento, mas a política não promete um *hash* com chave.
- **Correção (a decidir pelo `architect` e pelo `legal`):** HMAC com um segredo próprio, calculado no servidor e passado a `grant_trial` (`p_email_hash`); as linhas antigas não se podem re-calcular sem o email, por isso a mudança só vale para concessões novas (ou aceitar o risco e deixar a redação como está). Não bloqueia o G2.
- **Estado:** aberto, risco aceitável com justificação escrita.

#### SEC-15 · P3 · Isolamento de PDF: capacidade, justiça e paragem por memória (resíduos do SEC-03)

O isolamento fecha o caso grave (uma só conta congelar o servidor para todos). Fica por limitar o que uma conta hostil ainda consegue fazer **dentro** do isolamento. Nada disto foi medido: é leitura de código mais os limites publicados da plataforma (por omissão **2 GB e 1 vCPU** em Hobby e Pro; Pro pode subir para 4 GB e 2 vCPU: https://vercel.com/docs/functions/limitations, consultado a 2026-11-28).

- **(a) Memória.** `MAX_WORKERS = 4` (`pdf-isolation/context.ts:9`) e `maxOldGenerationSizeMb = PDF_MEMORY_MB = 1536` por *worker* (`index.ts:172-176`) somam 6 GB de teto de *heap* numa função de 2 GB; o que realmente protege é o vigia de RSS (`index.ts:150-165`, de 250 ms em 250 ms), que só pára **um** trabalho de cada vez, o mais antigo, e fica calmo 1,5 s (`CALM_AFTER_STOP_MS`). A taxa de alocação com 1 vCPU é limitada pelo CPU (o que atenua), mas a função ainda tem de aguentar 3 ou 4 bombas simultâneas. Cada *worker* também carrega o pdf.js de novo (custo de base por *thread* **por medir**).
- **(b) Dano colateral.** O critério «o mais antigo» pode parar a folha legítima de outro cliente quando uma bomba mais recente faz o processo passar o teto: a folha falha sem custo (US-04 critério 4) mas o cliente vê «falhou». O teste «a stopped job does not take a healthy one with it» só cobre o caso em que o trabalho saudável começa **depois** da bomba.
- **(c) Fila sem limite, sem prazo, sem justiça.** `acquire` (`index.ts:84-96`) aceita qualquer número de esperas, sem tempo-limite e sem quota por utilizador. O limite de 30 carregamentos/hora conta chamadas, não concorrência, e duas chamadas simultâneas de `finalize` ao mesmo documento correm ambas o `inspect` (a verificação `status === "ready"` precede o trabalho, `documents/service.ts`). Uma conta pode assim ocupar os 4 lugares durante até 20 s cada, e os `finalize` dos outros esperam até ao `maxDuration` de 60 s (504); os documentos ficam `pending_upload` e a manutenção apaga-os aos 10 min.
- **(d) CPU.** Com 1 vCPU, *threads* a 100 % partilham o processador com a *thread* do pedido: o `event loop` atrasa-se, não congela. O teste e2e que exige `/api/health` < 3 s prova «não congela» na máquina de teste, não a latência com 1 vCPU.
- **(e) Vigia por pacote de rota.** `getPdfIsolation()` guarda a instância num módulo (`context.ts`, `cached`); se os pacotes de rota não partilham o módulo (o próprio executor documenta isso e só partilha os lugares por `Symbol.for`), há um vigia, um `running` e um `calmUntil` por pacote: dois vigias podem reagir ao mesmo pico e parar um trabalho cada.
- **(f) Endurecimento barato.** O *worker* herda `process.env` inteiro (chave de serviço, Stripe, `CRON_SECRET`, `HASH_SALT`). Uma *thread* não é um *sandbox*: um defeito de corrupção de memória no pdf.js ainda chega ao processo. Passar `env: {}` ao `new Worker` (confirmar que `@/lib/engine` não lê variáveis) reduz o que um *bug* de JavaScript pode ler; manter `pdfjs-dist` exato e o teste de contrato que procura `eval(` e `new Function(`.
- **Correção (a mais pequena):** (1) `inspect` com no máximo 2 lugares e 1 por utilizador (`owner` no trabalho), fila com teto (p. ex. 8) e espera máxima (p. ex. 10 s) que responde 503 com `Retry-After`; (2) parar todos os trabalhos cujo crescimento de RSS desde o arranque seja ≥ `MIN_GROWTH_MB`, não só o mais antigo, e acrescentar um teste «bomba mais recente + folha normal mais antiga»; (3) *single-flight* no `finalize` (passar o documento a «a inspecionar» antes de ler); (4) `env: {}`; (5) subir a gravidade a P2 se o teste abaixo mostrar morte do processo por memória ou um intervalo do `event loop` > 5 s.
- **Teste de regressão (V-02):** num contentor `--cpus=1 --memory=2g` com o *build* de produção, 4 `finalize` simultâneos de `textBomb(22)` da mesma conta + um carregamento normal de outra conta: RSS máximo < 1,9 GB, o carregamento normal acaba em < 25 s e `/api/health` responde sempre em < 2 s.

#### SEC-16 · P3 · Lista de espera e levantamento registam por `console.error` com o objeto de erro (corrige a conclusão «Logs sem PII: Pass» da ronda 1)

- **Evidência:** `waitlist/handler.ts:22` e `:80`, `withdrawal/handler.ts:21-22` e `adapters.ts` (`logError(… ack.error.message)`): `console.error(message, error)` fora do `core/logger` (que só deixa passar uma lista de campos) e fora do filtro do Sentry (`ops/scrub.ts`); `WaitlistAdapterError.message` leva o texto devolvido pelo Resend.
- **Caminho:** quando o Resend falha, o texto e a *stack* do erro vão para os *logs* da Vercel sem filtro. Não observei o endereço dentro desse texto; um fornecedor pode reproduzi-lo. A lista de espera é pública e anónima; o levantamento está desligado (`sellsToConsumers: false`, `config/site.ts:214`).
- **Correção:** usar `logger.error("waitlist_adapter_failed", { route, error_code: errorCode(error) })` (e o equivalente no levantamento) e um teste que força um erro cuja mensagem contém um email e verifica que não sai nas linhas de *log*.
- **Estado:** aberto.

### 0.6 Verificações por execução (para a QA e para o `launch`)

| ID | Verificação | Porque | Bloqueia |
|---|---|---|---|
| **V-01** | O *worker* arranca no **build de produção** (`next start`) **e** numa *preview* da Vercel: `qa-t04-hostile-pdf.spec.ts` e um carregamento + processamento normais passam com `PDF_ISOLATION` por definir (= `worker`); numa *preview*, carregar e processar o PDF de exemplo; confirmar que o pacote do *worker* existe em `.next/server` | `pdf-isolation/index.ts:171` usa `new Worker(new URL("./worker.ts", import.meta.url))`. A semântica de `worker_threads` no Turbopack teve regressões na série 16 (um *commit* «Fix Turbopack worker_threads URL resolution (#93432)» diz que o padrão funcionava na 16.1.7 e partiu na 16.2.4 e na 16.3.0-canary.8; **não verifiquei** se a correção está na 16.4.6 deste produto) e há um *issue* sobre alojamento fora da Vercel (https://github.com/vercel/next.js/issues/86099); fontes e datas: pesquisa de 2026-11-28, não confirmadas contra o código do Next. O teste unitário usa um carregador de TypeScript, por isso **não** prova o caminho de produção | **Sim: lançamento** (P1 se falhar). **Ronda de correção 2: a parte local está feita e ficou em teste (0.9); resta o *smoke* na *preview* da Vercel** |
| V-02 | Teste de capacidade do SEC-15 num contentor de 1 vCPU / 2 GB | ver SEC-15 | Não (sobe a P2 se falhar) |
| V-03 | A migração `20261206100000_retention.sql` é aplicada **antes** do código novo | `purgedCountersSchema` passou a exigir `trial_grants` (`data/types.ts`): com o código novo e a função antiga, o passo `counters` da manutenção (de hora a hora) falha e a rota devolve 500 até a migração entrar; os outros passos correm na mesma (`maintenance.ts`, `step`). Pôr a ordem no *runbook* de implantação | Não |
| V-04 | Segundo `PUT` ao mesmo URL de carregamento assinado (tarefa E) | SEC-09, pormenor de 0.3 | Não |

Já confirmado por execução pela QA na ronda 1 e **não repetido** aqui: cabeçalhos e CORS, ciclos de 60 pedidos (429), 401/302/403 por rota, `?next=` externo, corpus de entradas hostis, `grep` do *bundle* sem segredos (`docs/06-qa-report.md` §8).

### 0.7 Checklist de segurança: itens cujo estado mudou

| ID | Ronda 1 | Ronda 2 |
|---|---|---|
| I-05 (limites de ficheiros, tempo e memória) | P (parcial) | **P\*** (isolamento e prazo duro; confirmar V-01; SEC-09, SEC-10 abertos) |
| W-01 (webhook) | P\* | **P\*** (SEC-01 fechado; SEC-13 no processo) |
| P-01 / P-03 (dados e retenção) | P (parcial) / P\* | **P** / **P\*** (retenção fechada; SEC-14 resta) |
| P-02 (sem PII nos *logs*) | P | **F (P3)**: SEC-16 |
| S-06 (adaptadores de teste em produção) | P\* | P\* (SEC-12.1 aberto; vale também para `PDF_ISOLATION`) |
| D-01 a D-04 | P | P (iguais; `npm audit` repetido: 0) |
| T-04 (PDF hostil, §5) | Parcial | **Mitigada (estático)**, a confirmar V-01 e V-02 |
| T-13 (pagamento tardio) | Mitigada com SEC-01 | **Mitigada**; SEC-13 |

Todos os restantes itens e ameaças mantêm o estado das secções 4 e 5.

### 0.8 Notas de integridade da ronda 2

- Nenhum conteúdo obtido na rede (documentação da Vercel, resultados de pesquisa) continha pedidos dirigidos a este trabalho; foram lidos como dados e só serviram para os dois factos citados.
- Não corri nenhuma ferramenta que escreva no repositório além deste ficheiro e do registo de lições; não toquei em código, testes, migrações nem em `HUMAN_TASKS.md` (o SEC-13 é para o orquestrador).

### 0.9 Ronda de correção 2 (construtor): V-01 verificada por execução

> Escrito por quem corrigiu (`fullstack-engineer`, 2026-11-29): **o auditor e a QA fecham, não eu.** Árvore: `7dae602` mais as alterações por consolidar em `products/civil-pt/app`. Next 16.4.6 (Turbopack), Node v22.23.5, `PDF_ISOLATION` **por definir** em todas as execuções abaixo (= `worker`, o único valor que a produção aceita).

**Resultado.** No *build* de produção do Next 16.4.6 o *worker* de PDF é emitido, é enviado com cada função que o pode arrancar e arranca só com esses ficheiros. **Não reproduzi a regressão do Turbopack** que a pesquisa de 2026-11-28 fazia temer (o *commit* #93432 e o *issue* #86099 não foram relidos; a prova aqui é empírica, sobre o *build* deste produto). O que nenhum teste local prova é o *runtime* da Vercel (secção «Fica por provar»).

| # | Verificação | Como | Resultado |
|---|---|---|---|
| 1 | O *chunk* do *worker* existe em `.next/server` | `npm run verify:build` | **2 *chunks***: `.next/server/chunks/[worker thread]-src_lib_pdf-isolation_worker_ts_13k1dmb8epu96._.js` (rotas) e `.next/server/chunks/ssr/[worker thread]-src_lib_pdf-isolation_worker_ts_1ad_c0f589qgu._.js` (páginas; o Turbopack gera um por camada) |
| 2 | Como o *bundle* o arranca | leitura do código gerado (`[root-of-the-server]__…js`) | `new Worker(__dirname + "/[worker thread]-….js", { resourceLimits, workerData: { __turbopack_globals__ } })`: o caminho é relativo à pasta do próprio *chunk*; não há `import.meta.url` nem TypeScript em tempo de execução. O `new URL("./worker.ts", import.meta.url)` do `index.ts` é reescrito pelo *bundler* |
| 3 | Cada função que o pode arrancar leva-o no rasto de ficheiros | `.next/server/**/*.nft.json`, a lista que o Next escreve para a plataforma montar cada função (a documentação do Next diz que a plataforma, por exemplo a Vercel, lê estes ficheiros: https://nextjs.org/docs/app/api-reference/config/next-config-js/output, lido em 2026-11-29) | **32 funções** referem o *worker* e **as 32 listam-no** (inclui `api/documents/[id]/finalize`, `api/sheets/[id]/process`, `api/internal/process-queue`). Os *chunks* de que ele depende, o *runtime* do Turbopack e o pacote `pdfjs-dist` também estão no rasto |
| 4 | Arranca só com os ficheiros do rasto | `runWorkerFromTracedFiles`: copia os ficheiros do rasto de uma função para uma pasta vazia fora do projeto (`/tmp`), com `NODE_ENV=production`, e arranca o *worker* com `fixtures/vector-a2.pdf` (`inspect` e `analyze`) | ✅ nas 3 funções que leem PDF e numa página (a que usa o *chunk* `ssr/`), em ≈ 3 s no total |
| 5 | O teste pode falhar | o mesmo, deixando de fora um ficheiro do rasto | ✅ 3 de 3 apanhadas: sem o *chunk* do *worker* → `Cannot find module`; sem um *chunk* de que ele depende → `ChunkLoadError`; sem `pdfjs-dist` → `Cannot find package 'pdfjs-dist-…'`. Também apanhados o *runtime* do Turbopack em falta e a ligação simbólica de `pdfjs-dist` em falta |
| 6 | Servidor mínimo, como o que a Vercel monta | cópia do projeto em `$SCRATCH` com `output: "standalone"` (só nessa cópia, `next.config.ts` do produto intacto), pasta de saída **movida para fora da árvore do projeto** (88 MB, 13 pacotes em `node_modules`, só os do rasto), `node server.js` com a configuração do e2e | `qa-t04-hostile-pdf` (2), `us-02-projects-upload` (14), `us-04-processing` (6) e `qa-v01-worker-build` (4): **26/26**. No *log*: 2 × `pdf_worker_stopped` (`inspect`, `timeout`, 8002 ms; `analyze`, `too_many_vertices`, 23 074 ms), só com `check`, `error_code` e `duration_ms` |
| 7 | O servidor do e2e usa mesmo o *worker* | `GET /api/dev/state?isolation` (só em modo de teste) | `{"pdfIsolation":"worker"}`, afirmado em `qa-v01-worker-build.spec.ts`: se alguém pôr `PDF_ISOLATION: "inline"` no `playwright.config.ts`, o teste falha em vez de a suite passar a provar nada |
| 8 | Carregamento e processamento normais no `next start` | `qa-v01-worker-build.spec.ts` (entra, cria projeto, carrega `plan(1)`, processa) e `us-02`, `us-04` | ✅ «Pronta», «3 grupos · 3 elementos» |

**Testes de regressão** (ficam na suite): `tests/e2e/qa-v01-worker-build.spec.ts` (4 testes: *chunk* e rasto; arranque a partir do rasto; o teste falha sem os ficheiros; carregamento e processamento normais com o modo `worker` confirmado) e `npm run verify:build`, agora dentro de `npm run check` logo a seguir ao `next build`: um *build* em que o *worker* deixe de ser emitido, de ser listado no rasto de uma função ou de arrancar com esses ficheiros **falha o `check`**. Código: `tests/support/worker-build.ts`, `scripts/verify-worker-build.mts`.

**Fica por provar (só no `launch`, com a conta e o *token* da Vercel do fundador; nenhuma sessão da fábrica os tem):**

1. Pôr uma *preview* no ar (`vercel deploy`, sem `--prod`) com Supabase, armazenamento e email reais de teste, **sem** definir `PDF_ISOLATION`.
2. Entrar com um email real, criar um projeto, carregar `app/fixtures/vector-a2.pdf`, escolher a escala 1:100 e carregar em «Processar»: a folha tem de chegar a «Pronta».
3. Nos *logs* da função (Vercel), nenhuma linha `pdf worker crashed` nem `pdf worker exited` e nenhum `Cannot find module … [worker thread]`; `pdf_worker_stopped` só aparece com um PDF hostil. Um *chunk* em falta falharia fechado: o carregamento daria erro e nenhum dado seria exposto, mas US-02 e US-04 ficariam inutilizáveis (P1).
4. Repetir o passo 2 com um PDF de ≈ 40 páginas, para ver a memória e o tempo do *worker* num contentor da Vercel (junta-se a V-02).

## 1. Veredicto (ronda 1)

> O estado atual está na secção 0. O texto abaixo é o da ronda 1, mantido como registo.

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
| Redirecionamentos (A-04, T-14, SR-14) | **Pass** | `auth/redirect.ts`: só `/(en\|pt)/(app\|pricing\|precos)…`, recusa `//`, `\`, `..`, controlo e a forma decodificada; usado em `otp`, `verify`, `confirm` e na página `entrar`; 303 com `Location` relativo |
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
| Segredos (S-01 a S-03) | **Pass** | `git ls-files \| grep .env` → só `.env.example` (sem valores); `.gitignore` cobre `.env*`; `git grep` com todos os padrões da *checklist* → só uma ocorrência, o literal de teste `sk_live_abcdefghijklmnop12345` em `tests/unit/ops-sentry.test.ts:238`; histórico (`git log --all -G`) → só esse mesmo literal; `MOCK_WEBHOOK_SECRET` (`whsec_rastoplan_mock_adapter_only`) e `DEV_*_SECRET` são constantes de modo de teste, recusadas em produção |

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
- **Estado (ronda 1):** aberto. Fechar antes do `lancar`. **Ronda 2: fechado no código** (opção (b) escolhida: os eventos assíncronos concedem pela mesma função); resíduo de processo em SEC-13.

### SEC-02 · P2 · `trial_grants` sem purga, sem sal, contra o prazo prometido na política

- **Área / ASVS:** Privacidade (checklist P-01, P-03; V14 proteção de dados).
- **Evidência:** `supabase/migrations/20261128150000_init.sql:262` (tabela `trial_grants`), `:736` (`encode(sha256(convert_to(normalize_email(p_email),'UTF8')),'hex')`: SHA-256 **sem sal**); `20261205100000_ops.sql:33-50` (`purge_counters` apaga só `rate_limits`, `auth_attempts`, `signup_ip_daily`: não toca `trial_grants`); `20261204100000_account.sql:109-130` (`delete_account` deixa a linha com `user_id` nulo); `docs/07-compliance.md` §7 e linha 62 («até 12 meses após a concessão»); política de privacidade `src/content/legal/pt/privacy.md:78` («durante o prazo indicado na secção 2»); `legal/ropa.md` R10.
- **Caminho:** a conta é apagada (US-15) e o *hash* do email fica **para sempre**: não há nenhum *job* que o apague. Um SHA-256 de um email normalizado reverte-se por dicionário (emails de empresas portuguesas são previsíveis), por isso continua a ser dado pessoal identificável de facto. A política promete 12 meses; o código não cumpre.
- **Impacto:** incumprimento do prazo de retenção publicado (RGPD art. 5.º(1)(e)) e minimização pior do que a documentada. Não é exploração técnica; é um defeito de conformidade com data limite (a política passa a ser pública no `lancar`).
- **Correção:** (1) acrescentar a `purge_counters` (ou a uma função própria chamada pela manutenção) `delete from public.trial_grants where user_id is null and created_at < p_now - interval '12 months'`, com teste de contrato (memória + SQL) e e2e de eliminação; (2) opcional e melhor: guardar um **HMAC** com um *pepper* (`app.trial_pepper` no PostgreSQL ou calcular o *hash* no servidor e passá-lo a `grant_trial`) em vez de SHA-256 simples; se não se fizer, manter a redação «impressão digital (hash)» que a política já usa. Pedir ao `legal` para confirmar o prazo.
- **Estado (ronda 1):** aberto. Dono: `fullstack-engineer` (código) e `legal` (confirmar texto). **Ronda 2: retenção fechada** (a parte 1 da correção); a parte 2 (HMAC) passa a SEC-14 (P3).

### SEC-03 · P2 · pdf.js no *event loop* do pedido, sem isolamento nem prazo duro (T-04)

- **Área / ASVS:** Ficheiros e disponibilidade (V12 ficheiros, V13 API; checklist I-05; ameaça T-04, SR-05).
- **Evidência:** `src/lib/engine/pdf.ts:15-17` (o *worker* do pdf.js é carregado como módulo e corre no **mesmo** *thread*, «fake worker»); `src/lib/engine/extract.ts:129-133, 171, 355` (prazo `deadlineMs` verificado só entre operações e a cada 1024 elementos); `src/lib/processing/executor.ts:34, 130` (`SHEET_BUDGET_MS = 240 000`); `tests/engine/extract.test.ts:285-299` (o prazo prova-se com um **relógio falso**, não com um ficheiro lento); `src/lib/documents/inspect.ts:53, 74` (`openPdf` + `getTextContent` por página **sem nenhum prazo**, dentro do pedido `finalize`, `maxDuration = 60`); `DOCUMENT_OPTIONS` em `pdf.ts:35-49` (sem `enableXfa`, sem fontes do sistema, `maxImageSize`: bem).
- **Caminho:** uma conta de avaliação (3 por IP/dia) envia um PDF estruturalmente patológico (grafo de páginas com ciclos, `xref` gigante, XObjects de formulário muito encadeados, fluxo de conteúdo enorme) que mantém o pdf.js ocupado dentro de uma única chamada síncrona. O prazo cooperativo não consegue interrompê-la; o `finalize` não tem prazo nenhum. Com a computação *Fluid* da Vercel, um *event loop* bloqueado atrasa **os pedidos de outros utilizadores no mesmo servidor** até ao `maxDuration` (60 s no `finalize`, 300 s no `process`). Limites existentes: 50 MB / 40 páginas, 30 carregamentos/h/utilizador, 3 folhas em paralelo/utilizador, 2 por instância.
- **Impacto:** negação de serviço parcial e custo de computação por uma conta autenticada; **não é execução de código** (pdf.js 6 já não usa `eval`; contrato testado em `tests/engine/contract.test.ts`). Não demonstrado por execução (esta ronda é estática).
- **Correção:** (1) correr `inspectPdf` e o `analyzeSheet` num `worker_threads` com `resourceLimits` e `terminate()` ao fim de um prazo duro (p. ex. 20 s no `finalize`, 240 s no processamento), ou num processo filho; (2) até lá, dar ao `finalize` um prazo cooperativo e limitar `getTextContent` a poucas páginas para a deteção de escala; (3) `PROCESSING_MAX_ELEMENTS` baixo por omissão para contas em avaliação.
- **Teste de regressão (para a QA, T-04):** fixtures de abuso mencionadas na arquitetura e **ainda inexistentes**: PDF truncado (já há), grafo de páginas cíclico, `xref` com milhares de entradas, 100 000 operadores num só fluxo, XObjects de formulário aninhados (≥ 50 níveis), imagem em linha enorme; medir tempo e RSS e verificar que a resposta de outro pedido simultâneo não passa de 1 s.
- **Estado (ronda 1):** aberto, **por verificar por execução** (QA). Aceitável como P2 com isolamento por *worker thread* antes do `lancar`. **Ronda 2: isolamento por *worker thread* feito e lido por inteiro; fechado no código**, com a V-01 por confirmar e os resíduos de capacidade em SEC-15.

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

Quando criares o projeto Supabase (tarefa E) e a conta Stripe (tarefa A), cinco pontos que o Claude não pode fazer por ti e que fecham achados (os 4 e 5 são da ronda 3):

1. **Stripe, métodos de pagamento:** deixa só **cartões** ativos (SEC-01). *Ronda 2:* o código já trata `async_payment_succeeded`; se um dia ativares Multibanco ou débito SEPA, o *endpoint* do *webhook* tem de subscrever os **11 eventos** de `HANDLED_EVENT_TYPES` (SEC-13).
2. **Supabase, Authentication:** ativa a proteção por CAPTCHA, em *Rate Limits* baixa «Verification requests» e «Sign-ups and sign-ins», confirma `otp_expiry = 600`, limita os URLs de redirecionamento a `https://<domínio>/**` (SEC-04).
3. **Supabase, gasto:** define um limite de gasto e alertas de armazenamento (SEC-09).
4. **Stripe, portal de clientes (ronda 3, SEC-19):** deixa só o cancelamento (ao fim do período) e a gestão de métodos de pagamento; **desliga** «os clientes podem trocar de plano» e a alteração de quantidade. O direito às folhas segue o plano escolhido no *checkout*, não o preço que a Stripe cobra depois.
5. **Antes de ligar pagamentos reais (ronda 3, SEC-17):** só passes `PAYMENTS_LIVE=true` depois de o Claude te dizer que o SEC-17 está fechado (uma falha a meio de um *webhook* pode deixar um pagamento sem folhas e sem aviso). Na primeira semana depois de lançar, corre `npm run reconcile-stripe` em modo de leitura (SEC-13).

## 10. Registo de rondas

| Ronda | Data | Tipo | P0 | P1 | P2 | P3 | Notas |
|---|---|---|---|---|---|---|---|
| 1 | 2026-11-28 | estática + `npm audit` | 0 | 0 | 3 | 9 | sem execução de código; pendentes os testes dinâmicos da secção 8 e `/security-review` |
| 2 | 2026-11-28 | estática do diff `0e33e30..7dae602` + `npm audit` + segredos | 0 | 0 | 0 | 13 | SEC-01, SEC-02 e SEC-03 fechados no código; novos SEC-13 a SEC-16 (P3); pendentes V-01 (worker no build de produção e na Vercel, bloqueante) e V-02; `/security-review` e `/code-review` por correr no fecho da QA |
| 3 | 2026-11-29 | estática do diff `7dae602..afe452e` + releitura do caminho de recuperação do *webhook*, da devolução de crédito e do portal + `npm audit` + segredos + inventário de rotas | 0 | 0 | **1** | 15 | **SEC-17 (P2, novo)**: reclamação do evento sem arrendamento, invisível ao `reconcile-stripe`; novos SEC-18 e SEC-19 (P3) e sub-pontos SEC-12.5 e SEC-15(g); o diff da ronda 2 não tem impacto de segurança; V-01 reavaliada (prova do *build* correta, falta o *runtime* da Vercel); critério de saída `standard` cumprido do lado da segurança, com SEC-17 a fechar antes de `PAYMENTS_LIVE=true` |
