# Lançamento — Rastoplan

> **Slug:** `civil-pt` · **Estado:** `preparação` (sem pré-visualização: faltam as credenciais, ver §1) · **Go-live:** aprovação do fundador (`go_live: approval`) · **Pré-visualização:** ainda não existe · **Produção:** ainda não existe · **Atualizado em:** 2026-11-29

## 1. Resumo para o fundador

- **Pronto:** tudo o que se pode preparar sem contas. O *build* de produção compila (`npm run build`), o `verify:build` confirma que o *worker* de PDF segue em todas as 32 funções, o arranque em produção **recusa** adaptadores de teste (verificado: o servidor devolve 500 e lista as 4 variáveis em falta), e o teste de fumo de produção (`npm run test:smoke`, 9 testes) passa contra um `next start` local. Os 8 *runbooks* de operação já existem em `docs/runbooks/`. Este documento é o *runbook* do lançamento: ambientes, variáveis, DNS, email, monitorização, pagamentos, reversão e calendário.
- **Não foi feita nenhuma pré-visualização:** `factory.py doctor` mostra **nenhum** token no ambiente (`VERCEL_TOKEN`, `SUPABASE_ACCESS_TOKEN`, `STRIPE_SECRET_KEY`, `RESEND_API_KEY`, `CLOUDFLARE_API_TOKEN`, `SENTRY_AUTH_TOKEN`: todos em falta). Sem eles não há onde pôr a aplicação nem a base de dados, por isso a verificação **V-01** (o *worker* de PDF no *runtime* da Vercel, P1 se falhar) e a verificação do Supabase real (L-3) **continuam por fazer**. Nada disto bloqueia a preparação; bloqueia o lançamento.
- **À espera de ti:** 🔴 HT-01, HT-04, HT-05, HT-06, HT-10, HT-11, HT-12, HT-13, HT-14, HT-15 e HT-19 (a aprovação); 🟡 HT-02, HT-07, HT-08, HT-16, HT-17, HT-18 e HT-20; 🟢 HT-03, HT-09 e HT-21. Cada uma ≤ 5 min; o caminho mais curto até à primeira pré-visualização é **HT-10 + HT-11 + HT-12** (≈ 13 min) e depois HT-01 + HT-13 (≈ 7 min) para o domínio. Lista completa em §14 e em `HUMAN_TASKS.md`.
- **Custo mensal novo (preços verificados em 2026-11-29):** Vercel Pro **20 USD/mês** (por lugar; começa quando subscreves, HT-10, porque o *cron* de manutenção a cada minuto não corre no Hobby) + Supabase Pro **25 USD/mês** (só no go-live, HT-19; a pré-visualização usa o plano gratuito) + domínio ≈ 17 USD no 1.º ano. Resend (3 000 emails/mês, 100/dia), Sentry, PostHog, Better Stack e Cloudflare (DNS e *Email Routing*) a 0. **Total ≈ 45 USD/mês ≈ 41 €** + uso acima dos créditos (≈ 0 até ~300 contas ativas, `docs/04-architecture.md` §10): dentro do teto de 50 €/mês de `FOUNDER.md`. Antes do go-live só custa a Vercel Pro (≈ 18 €/mês).
- **Data possível de lançamento:** não antes de **≈ 7 dias depois de fechadas as tarefas 🔴** (a Stripe pode demorar dias em verificação) **e** de três correções de código que o Claude faz com `/continuar` (§2, F-1 a F-3). O calendário de `docs/08-gtm.md` propõe **L = 2027-02-02 (terça-feira)**, condicionado aos portões do GTM; se tudo ficar pronto antes, o lançamento pode adiantar; se um portão falhar, as datas deslocam-se em bloco.

## 2. Portão G2 e pré-requisitos

- [x] `docs/06-qa-report.md` sem P0/P1 abertos (3 rondas; 0 P0, 0 P1, 2 P2: D-028 e D-029) · [ ] `factory/checklists/launch-readiness.md`: ainda tem linhas por fechar (as da §13 abaixo e as dependentes de contas)
- [ ] Páginas legais ativas em `pt` e `en` **sem marcadores**: hoje o rodapé e as páginas legais mostram `[A PREENCHER PELO FUNDADOR]` (HT-04, HT-05); um teste e2e falha de propósito se existirem num *build* de lançamento
- [x] Pagamentos de ponta a ponta em **modo de teste** (adaptador `mock`) · [ ] com a Stripe real em modo de teste (depende de HT-14)

**Trabalho de código pendente do Claude** (não são tarefas do fundador; fazem-se com `/continuar` numa ronda curta, antes do go-live):

| ID | O quê | Porquê | Bloqueia |
|---|---|---|---|
| F-1 | Fechar **D-028 / SEC-17**: uma migração e três testes (`06-security.md` R3.5) e, depois, `npm run test:pg` num Postgres 16 real (V-05) | um cliente pode pagar e ficar com 0 folhas se a base de dados falhar a meio do *webhook* e a libertação da reclamação também falhar | `PAYMENTS_LIVE=true` |
| F-2 | Fechar **D-029** (o artigo do mapa apaga o que se escreve enquanto o guardar anterior está em curso) | perda silenciosa de texto em ligações lentas | recomendado antes de anunciar |
| F-3 | **Interruptor do checkout.** A aplicação **não tem** `CHECKOUT_ENABLED`: com `PAYMENTS_ADAPTER=stripe` e chave `sk_test_` o checkout de produção corre em modo de teste da Stripe (nenhum dinheiro mexe-se, mas a página de preços «vende»). Acrescentar a bandeira (preços e botões passam a «pedir demonstração/avaliação gratuita») e usá-la como lista de espera e como reversão | permite lançar com a avaliação gratuita enquanto a Stripe verifica a conta, e reverter só o pagamento sem reverter o *deploy* | recomendado; sem ela, só se lança quando a Stripe estiver ativa (HT-15) |
| F-4 | `playwright.config.ts`: suportar o segredo de contorno da proteção de *deployments* da Vercel (cabeçalho `x-vercel-protection-bypass`) para o `test:smoke` correr contra pré-visualizações protegidas | sem isto o teste de fumo recebe a página de autenticação da Vercel | só a automatização da pré-visualização |

## 3. Ambientes e alojamento

| Ambiente | Plataforma | URL | Dados/chaves | Notas |
|---|---|---|---|---|
| Local | máquina / sessão | `http://localhost:3000` | `.env.local` de teste, adaptadores `memory`/`mock`/`console` | `npm run dev`; nenhum dado real |
| Pré-visualização | Vercel Pro (região `fra1`), uma por ramo (`produto/civil-pt`) | `*.vercel.app` (a registar em `links.preview`) | **projeto Supabase gratuito separado** (Frankfurt), Stripe `sk_test_`, `PAYMENTS_LIVE=false`, Resend com o remetente de teste do próprio Resend (só entrega ao email da conta) | `noindex` (automático fora de produção); não envia emails a pessoas reais |
| Produção | Vercel Pro `fra1` + Supabase Pro `eu-central-1` | `https://rastoplan.com` (HT-01) | projeto Supabase de produção (Pro), Stripe `sk_live_` só depois de HT-15, F-1 e HT-17 | indexação desligada até T0 (§4) |

**Plano de alojamento e custo:** Vercel **Pro** (20 USD/mês por lugar, crédito de 20 USD de uso incluído; preço lido em https://vercel.com/pricing a 2026-11-29) com licença comercial: o Hobby é não comercial (https://vercel.com/docs/limits/fair-use-guidelines, lido a 2026-10-08) e o `vercel.json` agenda `/api/cron/maintenance` **todos os minutos**, que o Hobby recusa (`docs/runbooks/01-deploy-e-reversao.md`) ✔. Supabase **Pro** (25 USD/mês; o gratuito pausa ao fim de 1 semana sem uso e não tem cópias; https://supabase.com/pricing, lido a 2026-11-29) só em produção. Decisão: ADR 0002 (região) e `docs/04-architecture.md` §9. **Deployment Protection:** manter ativa nas pré-visualizações (só o fundador as vê); para o teste de fumo automático usar o segredo de contorno (F-4), nunca desligar a proteção.

## 4. Variáveis de ambiente (apenas nomes)

Fonte: `app/.env.example` e `app/src/lib/env.ts` (validação no arranque; **em produção o servidor recusa arrancar** com `DATA_ADAPTER=memory`, `STORAGE_ADAPTER=memory`, `AUTH_ADAPTER=mock`, `EMAIL_ADAPTER=console`, `PAYMENTS_ADAPTER=mock`, `PDF_ISOLATION=inline`, ou sem `CRON_SECRET`/`HASH_SALT`; uma chave `sk_live_` sem `PAYMENTS_LIVE=true` também é recusada, e vice-versa). `NEXT_PUBLIC_*` são lidas **no *build***: mudar → novo *deploy*. Segredos marcam-se como sensíveis (`vercel env add … --sensitive`); nunca vão para ficheiros do repositório. Datas de criação dos segredos a registar em §16 para a rotação (`docs/runbooks/02-rotacao-de-segredos.md`).

| Nome | Pública/segredo | Onde é usada | Pré-visualização | Produção | Quem fornece |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | pública | canónicos, hreflang, *sitemap*, OG, ligações dos emails, retornos da Stripe | URL estável do ramo (ver nota) | `https://rastoplan.com` | Claude |
| `NEXT_PUBLIC_INDEXABLE` | pública | liga/desliga a indexação | por omissão `noindex` | **`false` até T0**; `true` + novo *deploy* no T0 | Claude |
| `DATA_ADAPTER`, `STORAGE_ADAPTER`, `AUTH_ADAPTER` | pública | onde vivem dados, ficheiros e sessões | `supabase` | `supabase` | Claude |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | pública (RLS protege) | cliente de autenticação | projeto de pré-visualização | projeto de produção | Claude (via `SUPABASE_ACCESS_TOKEN`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **segredo** | acesso do servidor (contorna RLS; só em módulos `server-only`) | pré-visualização | produção | Claude (via token) |
| `EMAIL_ADAPTER`, `EMAIL_FROM`, `RESEND_FROM` | pública | códigos de entrada e avisos | `resend`; remetente de teste do Resend | `resend`; `Rastoplan <nao-responder@rastoplan.com>` | Claude |
| `RESEND_API_KEY` | **segredo** | envio de email e contactos | chave do fundador (HT-12) | a mesma, ou outra com permissão de envio | fundador |
| `WAITLIST_ADAPTER`, `RESEND_SEGMENT_ID` | pública | pedidos de demonstração (a API responde 503 em produção sem adaptador) | `resend` | `resend` | Claude |
| `PAYMENTS_ADAPTER` | pública | Stripe real ou simulada | `stripe` | `stripe` | Claude |
| `PAYMENTS_LIVE` | pública | dinheiro real | `false` | `false` até HT-15, F-1 e HT-17; depois `true` | Claude (após aprovação) |
| `STRIPE_SECRET_KEY` | **segredo** | Checkout, Billing, Portal | `sk_test_…` (HT-14) | `sk_live_…` (HT-15) | fundador |
| `STRIPE_WEBHOOK_SECRET` | **segredo** | assinatura dos eventos | `whsec_` do endpoint de teste | `whsec_` do endpoint *live* | Claude (teste); fundador (*live*, mostrado uma só vez) |
| `STRIPE_PRICE_PASS_20`, `_PASS_60`, `_PASS_150`, `STRIPE_PRICE_SUB_INDEPENDENTE`, `_SUB_EMPRESA`, `_SUB_EMPRESA_FUNDADOR`, `_SUB_GABINETE` | pública | 7 preços em EUR **sem IVA** (59/129/249 únicos; 49/99/79/199 mensais) | ids de teste | ids *live* (criados com o mesmo *script*, idempotente) | Claude |
| `TAX_MODE` (`exempt` ou `stripe_tax`), `SHOW_VAT_SUFFIX` | pública | regime de IVA | `exempt`, `false` | decididos em HT-04 | Claude (após HT-04) |
| `PROCESSING_MODE` | pública | processamento depois da resposta (`after`) | `after` | `after` | Claude |
| `CRON_SECRET`, `HASH_SALT` | **segredo** | cron de manutenção e *hash* com sal dos *logs* | gerados (`openssl rand -hex 32`) | gerados, diferentes dos da pré-visualização | Claude |
| `NEXT_PUBLIC_ANALYTICS_PROVIDER`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | pública | analítica com consentimento (PostHog UE) | `none` | `posthog`, `https://eu.i.posthog.com` | fundador (chave, HT-08) |
| `SENTRY_DSN` | pública (não crítica) | envio de erros sem PII (`src/lib/ops/scrub.ts`) | vazio | definido (HT-08) | fundador |
| `PDF_ISOLATION`, `ALLOW_TEST_ADAPTERS` | — | **nunca definir** (`worker` é o padrão; `ALLOW_TEST_ADAPTERS` é só do e2e) | por definir | por definir | — |
| Limites (`MAX_PDF_MB=50`, `MAX_PDF_PAGES=40`, `TRIAL_SHEETS=5`, `TRIAL_DAYS=14`, `LOT_VALIDITY_DAYS=90`, `GRACE_DAYS=7`, `FOUNDER_PRICE_SLOTS=10`, `UPLOADS_PER_HOUR=30`, …) | pública | regras do produto | por omissão | por omissão | — |

**Nota sobre `NEXT_PUBLIC_SITE_URL` em pré-visualização:** a variável é fixada no *build*; o URL único de cada *deploy* só se conhece depois. Usar o *alias* estável do ramo (`<projeto>-git-produto-civil-pt-<equipa>.vercel.app`, que `vercel inspect` mostra) como valor e construir de novo uma vez. **Verificação:** `vercel env ls production` (só nomes) e um *deploy* que arranque (`/api/health` com `db: ok`).

## 5. Domínio e DNS

- **Domínio:** `rastoplan.com` · **Registador:** Cloudflare Registrar (preço de renovação a confirmar no ecrã; 17 USD no 1.º ano segundo `generate-domain-names` a 2026-11-28; limite do projeto ≤ 35 €/ano) · **DNS em:** Cloudflare (o fundador cria um *token* de DNS em HT-13 e o Claude aplica tudo; sem *token* o fundador cola cada registo à mão, ≈ 10 min) · **Canónico:** apex `rastoplan.com`, com `www` a redirecionar 308 para o apex. `links.domain` só se preenche depois de o fundador confirmar a compra (HT-01).
- **Os valores dos registos vêm da plataforma, nunca de memória.** Esta tabela fixa **o que** se cria; o Claude escreve aqui o valor exato, a data e o resultado de cada verificação quando os criar (valores públicos por natureza).

| Para quê | Tipo | Nome | Valor | TTL | Como se obtém / nota |
|---|---|---|---|---|---|
| Aplicação (apex) | A (ou CNAME *flattened*) | `@` | *o que `vercel domains inspect rastoplan.com` mostrar* | Auto | **DNS apenas, nuvem cinzenta** (sem *proxy* da Cloudflare à frente da Vercel) |
| Aplicação (www) | CNAME | `www` | *idem* | Auto | DNS apenas; a Vercel faz o 308 para o apex |
| Verificação do domínio (se pedida) | TXT | *o que a Vercel indicar* | *idem* | Auto | só aparece se o domínio já estiver noutro projeto |
| Envio (Resend): retorno | MX | `send` | *o que o Resend mostrar* (prioridade 10) | Auto | região **UE** ao criar o domínio no Resend; o SPF do envio vive em `send`, por isso não colide com o do apex |
| Envio (Resend): SPF | TXT | `send` | *o que o Resend mostrar* | Auto | um só SPF por nome |
| Envio (Resend): DKIM | TXT | `resend._domainkey` | *o que o Resend mostrar* | Auto | esperar `verified` (minutos a horas) |
| DMARC | TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@rastoplan.com;` | Auto | `p=none` desde o dia em que o envio arranca; subir para `quarantine` após 2 a 4 semanas limpas, depois `reject` |
| Receção (Cloudflare Email Routing) | MX ×3 + TXT SPF do apex | `@` | *o que o Cloudflare mostrar no onboarding* | Auto | o Email Routing é dono do MX do apex: **não** acrescentar outro MX nem outro SPF no apex |
| Google Search Console | TXT | `@` | *o que o Google indicar* | Auto | o fundador faz o início de sessão (HT-21); o Claude acrescenta o TXT |

- [ ] Registos A/CNAME verificados (`vercel domains verify rastoplan.com`) · [ ] HTTPS válido e redirecionamentos (`http→https`, `www→apex`; `curl -sI https://rastoplan.com` com `strict-transport-security`) · [ ] `NEXT_PUBLIC_SITE_URL`, hreflang, OG e *sitemap* atualizados (novo *build*) · [ ] URLs de redirecionamento do Supabase Auth: *Site URL* e `https://rastoplan.com/**` (e o *alias* da pré-visualização no projeto de pré-visualização)
- **Decisão do remetente:** `Rastoplan <nao-responder@rastoplan.com>` (o que o código, os testes e `.env.example` já usam). O Resend usa o subdomínio `send` para o retorno e o SPF, por isso o apex fica livre para o Email Routing. O produto só envia email **transacional** (códigos, avisos); a prospeção é manual do fundador (`marketing/launch/outbound.md`), nunca pelo Resend. Se um dia houver *newsletters*, abrir outro subdomínio para essa corrente.

## 6. Email

- **Envio (Resend):** domínio `rastoplan.com` (região UE), plano gratuito (3 000/mês e **100/dia**: suficiente para códigos de entrada; passar a Pro, 20 USD/mês, ao aproximar-se de ≈ 500 contas ativas ou de um pico de lançamento) · [ ] SPF · [ ] DKIM · [ ] MX de retorno · [ ] DMARC `p=none` desde a data do 1.º envio, a registar em §16 (subir para `quarantine` após 2–4 semanas limpas)
- **SMTP do Supabase Auth:** o Supabase envia os códigos e as ligações de entrada pelo SMTP do Resend (domínio verificado), com o modelo `supabase/templates/login.html` (gerado por `npm run emails`), os assuntos de `supabaseSubjects()` e validade do código de 600 s. O Claude configura-o pela API de gestão do Supabase com o `SUPABASE_ACCESS_TOKEN`; depois confirma as variáveis `{{ .Token }}`, `{{ .TokenHash }}`, `{{ .RedirectTo }}`, `{{ .Data.locale }}` no email real (limitação 20 de `docs/05-build.md`, P1 antes do lançamento).
- **Receção (Cloudflare Email Routing, gratuito):** `ola@`, `apoio@`, `privacidade@` (os que o site e as páginas legais já prometem) e `dmarc@` → um destino verificado pelo fundador (HT-05) · [ ] destino verificado
- [ ] Teste Gmail e Outlook: «Mostrar original» com `spf=pass dkim=pass dmarc=pass` e sem *spam*; alertas internos (`ops_alert`) chegam a `apoio@`

## 7. Analítica, pesquisa e erros

- **Analítica:** PostHog UE **com consentimento** (nada carrega antes de «Aceitar»; ADR 0007, sem Plausible). Eventos a ver chegar: `page_view`, `signup`/primeira folha, `checkout_started`, `purchase`. Verificação: com o Playwright aceitar o banner, abrir início e preços e conferir no painel do PostHog UE; recusar e confirmar que **nenhum** pedido sai. Dependência: HT-08 (DPA assinado, IP descartado, retenção ≤ 14 meses). Até lá `NEXT_PUBLIC_ANALYTICS_PROVIDER=none`.
- **Sentry:** região **UE (Germany)**, sem IP, retenção ≤ 30 dias (como diz a Política de Privacidade). O envio é feito sem SDK (`src/lib/ops/*`; `SENTRY_DSN`); o *build* não usa `SENTRY_AUTH_TOKEN` (não há *source maps* enviados). Verificação: provocar um erro de teste **só na pré-visualização** e confirmar que chega só com *template* de rota e tipo de erro, sem email nem corpo de pedido; regra de alerta «novo problema» → email. Dependência: HT-08.
- **Search Console:** propriedade de domínio (TXT na Cloudflare), submeter `https://rastoplan.com/sitemap.xml`; importar para o Bing Webmaster Tools; pedir indexação da página inicial **depois** do T0. (HT-21, 🟢)
- [ ] Eventos reais recebidos · [ ] consentimento respeitado em produção · [ ] Search Console + *sitemap* · [ ] Sentry: erro de teste recebido, alerta por email, sem PII
- **Orçamento de erros:** depois do lançamento, qualquer exceção não tratada no *checkout*, no *webhook* ou na entrada é P0.

## 8. Monitorização e cópias de segurança

- **Disponibilidade:** Better Stack (gratuito; os termos do UptimeRobot gratuito são para uso pessoal, evitar num produto comercial). Monitores (HT-18): (1) `https://rastoplan.com/api/health` com palavra-chave `"status":"ok"` (verifica também a base de dados e responde sem segredos); (2) início `/pt` e `/en` (200); (3) `/pt/precos` (200); (4) SSL e expiração do domínio; (5) *heartbeat* do cron de manutenção, via o alerta interno `queue_stalled`. Alertas para o email do fundador.
- **Alertas da própria aplicação:** `failure_rate`, `stuck_sheets` e `queue_stalled` chegam por email a `apoio@` (`docs/runbooks/README.md`), avaliados a cada minuto pelo cron de manutenção. **Nenhum funciona se a Vercel não estiver no Pro** (o cron seria recusado): verificar a 1.ª execução em *Cron Jobs* no painel da Vercel.
- **Cópias:** Supabase **Pro** (7 cópias diárias; o gratuito não tem). RPO 24 h, RTO 4 h. Opcional: `supabase db dump` semanal por GitHub Actions para armazenamento privado (`SUPABASE_DB_URL`, nunca no repositório). **Ensaio de restauro** num projeto descartável antes do lançamento (`docs/runbooks/03-restauro-da-base-de-dados.md`): [ ] feito (data e duração a registar em §16). O histórico de pagamentos vive na Stripe: exportar clientes e subscrições mensalmente.
- **Limites de gasto:** confirmar o *spend cap* do Supabase e a gestão de gastos da Vercel (HT-19).

## 9. Pagamentos: lista de go-live

Ordem obrigatória; parar à primeira falha (`factory/playbooks/monetization.md`). Stripe **direto** (ADR 0004), 7 preços sem IVA, IVA conforme HT-04.

- [x] Compra → *webhook* → folhas → recibo → reembolso → cancelamento em **modo de teste com a Stripe simulada** (e2e `us-08`, `us-12`, `qa-d001`; pagamento de confirmação tardia incluído)
- [ ] Idem com a **Stripe real em modo de teste** numa pré-visualização, duas vezes: Passe 20 com `4242 4242 4242 4242`, subscrição Empresa, um cartão recusado (`4000 0000 0000 0341`, confirmar no painel da Stripe), reembolso (as folhas saem) e cancelamento no portal (depende de HT-14)
- [ ] **Endpoint de teste** `https://<pré-visualização>/api/webhooks/stripe` com os **11 eventos**: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`; resposta 2xx ao evento de teste (501 = segredos em falta; 400 = assinatura inválida). Portal: cancelar ao fim do período, atualizar cartão, **sem troca de plano** (D-031), recolher o motivo; cancelamento automático por falha de cobrança desligado ou a 7 dias; **só cartões ativos** (D-020: Multibanco/SEPA exigem os dois eventos *async* e não estão ligados)
- [ ] **D-028 / SEC-17 fechado (F-1)** e V-05 corrido em Postgres real: **pré-requisito de `PAYMENTS_LIVE=true`**
- [ ] Conta Stripe verificada (HT-15; pode demorar dias) e estatuto fiscal decidido (HT-04: `TAX_MODE`, «+ IVA»)
- [ ] Produtos e preços *live* criados com o mesmo *script* idempotente (7 `price_…`), descritor da fatura «RASTOPLAN», email de apoio, ligações aos Termos e à Privacidade nas definições públicas (HT-07)
- [ ] Endpoint *live* registado com os 11 eventos; `STRIPE_WEBHOOK_SECRET` *live* definido no ambiente (fundador, nunca no chat)
- [ ] Chaves *live* **só em produção**, `PAYMENTS_LIVE=true`, novo *deploy*; `grep` do *build* e do pacote do cliente por `sk_live`, `whsec_`, `service_role` (tem de dar vazio)
- [ ] **Compra real mínima** com o cartão do fundador (Passe 20, 59 € + IVA se aplicável; HT-17) e **reembolso**; verificar folhas, recibo, evento `purchase` e a saída das folhas; as taxas da Stripe não são devolvidas (custo ≈ 1 a 2 €)
- [ ] Faturação: certificada e conforme HT-04 — **confirmar com um contabilista certificado**; reembolsos: o fundador faz no painel da Stripe, SLA 48 h, resposta-modelo em `marketing/email/` e `docs/runbooks/04-reconciliar-com-a-stripe.md` e `07-disputa-de-pagamento.md`

## 10. Lojas (apps e extensões)

Não aplicável: o Rastoplan é uma aplicação web (`type: ai-app`, receita `web-saas`). Sem App Store, Google Play nem lojas de extensões.

## 11. Runbook T-7 → T+7

**L (T0) = 2027-02-02, proposta condicionada** (`docs/08-gtm.md` §12; as publicações e o *outbound* estão em `marketing/launch/schedule.md`, tarefas GTM-xx, todas ações do fundador). Antes do T-14 ainda há a **fase de contas** (batch A), que não tem data fixa: é o que marca o lançamento. Segunda-feira ou terça, nunca sexta à noite. A reversão está testada na pré-visualização antes do T-1 (§12).

| Quando | Ação | Quem | Verificação | Feito |
|---|---|---|---|---|
| T-14 e antes | **Lote A:** HT-01, HT-04, HT-05, HT-06, HT-10 a HT-15 fechadas; tokens no ambiente (SETUP.md §5) | Fundador | `factory.py doctor` mostra os tokens; HT 🔴 fechadas | ☐ |
| T-14 | Claude cria os dois projetos Supabase, aplica as 9 migrações (`supabase db push --dry-run` e depois `db push`), configura Auth/SMTP, faz a **1.ª pré-visualização** e corre **V-01** (`06-security.md` §0.9: carregar `app/fixtures/vector-a2.pdf`, escala 1:100, «Processar» → «Pronta»; sem `pdf worker crashed`/`Cannot find module … [worker thread]` nos *logs*; repetir com PDF de ≈ 40 páginas para V-02) | Claude | `docs/06-security.md` §0.9 passos 1 a 4 | ☐ |
| T-14 | F-1 a F-4 (código) com `/continuar`; `npm run check` e e2e a partir de `npm ci` | Claude | tudo verde | ☐ |
| T-10 | DNS e email: registos da §5, Resend `verified`, Email Routing, DMARC `p=none`; teste Gmail/Outlook | Claude | `spf/dkim/dmarc=pass` | ☐ |
| T-10 | Stripe em modo de teste: preços, *webhook*, portal; compra, recusa, reembolso, cancelamento, 2× | Claude | §9 | ☐ |
| T-7 | Congelar âmbito (só correções); HT-16 (Safari/iPhone/Android) e HT-20 (PDF reais) feitas; monitores verdes; checklist de lançamento repetida | Claude + fundador | `factory/checklists/launch-readiness.md` | ☐ |
| T-5 | HT 🔴 todas fechadas; Stripe ativa (HT-15) ou decisão de lançar só com avaliação gratuita (F-3) | Fundador | `HUMAN_TASKS.md` | ☐ |
| T-3 | Ensaio geral: pré-visualização com a configuração de produção em modo de teste, ensaio de restauro, `npm run erase-user -- … --ensaio`, `npm run reconcile-stripe`, carga leve no caminho do *checkout* | Claude | e2e + Lighthouse (landing ≥ 99; preços ≥ 94) | ☐ |
| T-2 | Revisão final de texto e legais (sem marcadores); *kits* de lançamento e UTM finalizados com o domínio final; caixa `apoio@` testada | Claude | ligações válidas; `links.csv` sem `{{domain}}` | ☐ |
| T-1 | **Deploy de produção sem anunciar** (`vercel deploy --prod`, com `NEXT_PUBLIC_INDEXABLE=false`); teste de fumo; analítica/Sentry/monitores; HT-17 (compra real e reembolso); cópia de segurança tirada | Claude + fundador | §13 | ☐ |
| T-1 | **HT-19:** Supabase Pro pago e aprovação do lançamento («lançar») | Fundador | resposta no chat | ☐ |
| T0 | Aprovação recebida → `NEXT_PUBLIC_INDEXABLE=true` + novo *deploy*; `PAYMENTS_LIVE=true` só se tudo da §9 estiver feito; publicações às horas de `schedule.md` (08:30 Lisboa) | Fundador + Claude | erros, *checkout*, respostas | ☐ |
| T0 +1 h / +4 h / +24 h | Teste de fumo, métricas (visitas, entradas, primeiras folhas, compras, erros do Sentry, disponibilidade), registo de respostas | Claude | números em §15 | ☐ |
| T+1 | Agradecimentos; corrigir os 3 principais problemas; atualizar a FAQ | Claude + fundador | | ☐ |
| T+3 | Rever os canais contra os testes de `docs/08-gtm.md` e aplicar *stop-losses* | Claude | | ☐ |
| T+7 | Retrospetiva (`docs/lessons.md`), passar a `growth` (`set-phase growth in_progress`) | Claude | `/crescer` | ☐ |

## 12. Plano de reversão

- **Gatilhos:** o *checkout* ou a entrada falham > 5 min · erros > 2× o normal durante 10 min · corrupção de dados · problema legal ou de segurança · alerta `queue_stalled` ou `failure_rate` que não se explica em 15 min.
- **Passos:**
  1. **Código:** `vercel rollback <url-do-deploy-bom>` (imediato, não reconstrói; confirmar a sintaxe com `npx vercel@latest rollback --help`). As migrações são aditivas (expandir/contrair), por isso a versão anterior continua a funcionar com o esquema novo: **não** se faz migração «para baixo»; só se restaura a base de dados em caso de corrupção (`docs/runbooks/03-restauro-da-base-de-dados.md`).
  2. **Pagamentos:** hoje **não existe** `CHECKOUT_ENABLED` (F-3). Até existir: na Stripe, desativar o endpoint *live* só se for para parar de conceder folhas (os eventos ficam por reenviar, depois corre-se `npm run reconcile-stripe`), ou voltar à chave de teste com `PAYMENTS_LIVE=false` e novo *deploy* (o arranque recusa uma combinação incoerente). Com F-3: `CHECKOUT_ENABLED=false` e novo *deploy* → preços e botões passam a avaliação gratuita.
  3. Parar as publicações e o *outbound* agendados (`schedule.md`) e avisar quem já respondeu.
  4. Avisar o fundador (pt-PT, curto) e abrir o incidente (`docs/runbooks/08-modelo-de-incidente.md`).
  5. Lição em `docs/lessons.md`.
- **Deploy bom conhecido:** a registar em §16 a cada deploy (nenhum ainda)
- **Dados e pessoas:** se houve dados pessoais expostos, registar na violação (CNPD em 72 h; clientes B2B em 48 h; `docs/07-compliance.md`).

## 13. Teste de fumo em produção

Comando (só leitura, não compra nada): `BASE_URL=https://rastoplan.com CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:smoke` (em `products/civil-pt/app`). Os 9 testes passam hoje contra um `next start` local. Cobre: `/api/health` (200, `no-store`, `db: ok`, sem configuração à vista), `/en` e `/pt` (idioma, um só `h1`), `/` → 307 para o idioma, as 8 páginas legais sem marcadores `{{ }}`, banner de consentimento, `robots.txt` e `sitemap.xml`, cabeçalhos de segurança, 404 real. **A acrescentar à mão em cada execução** (o que o teste automático não cobre):

- [ ] Todos os idiomas · [ ] entrar com um email de teste e receber o código (entrega real) · [ ] criar projeto, carregar `app/fixtures/vector-a2.pdf`, escala, «Processar» → «Pronta» (**V-01**) · [ ] preços (com «+ IVA» conforme HT-04) · [ ] o botão de compra redireciona para a Stripe (parar antes de pagar) · [ ] páginas legais sem `[A PREENCHER PELO FUNDADOR]` nem `PENDING_FOUNDER` · [ ] `robots`/`sitemap`/404 · [ ] cabeçalhos de segurança · [ ] evento de analítica depois de aceitar · [ ] `curl -s -H "Authorization: Bearer $CRON_SECRET" https://rastoplan.com/api/cron/maintenance` devolve 200 com `alerts: []` · [ ] Lighthouse móvel ≥ 90 (desempenho) e ≥ 95 (acessibilidade e SEO) no URL real (L-6)
- Correr no T0, +1 h, +24 h e depois de cada *deploy* de produção.

## 14. Tarefas do fundador em lote

Detalhe, links e valores a colar em `HUMAN_TASKS.md`. As ações públicas do T0 (publicar, enviar mensagens, submeter diretórios) não são tarefas HT: estão no calendário `marketing/launch/schedule.md` (GTM-01 a GTM-xx), uma a uma, com hora.

| Lote | Tarefas | Tempo |
|---|---|---|
| **A · T-14 contas e dinheiro 🔴** | HT-01 domínio · HT-04 contabilista (entidade, IVA, faturas) · HT-05 dados públicos e caixas de correio · HT-06 Livro de Reclamações · HT-10 Vercel Pro e token · HT-11 Supabase e token · HT-12 Resend e chave · HT-13 token de DNS da Cloudflare · HT-14 Stripe: conta e chave de teste · HT-15 Stripe: ativar a conta | ≈ 45 min |
| **B · T-5 verificar e aprovar 🟡** | HT-02 contas sociais · HT-07 DPA dos fornecedores · HT-08 PostHog e Sentry · HT-16 testar em Safari e telemóveis · HT-17 compra real e reembolso · HT-18 monitor de disponibilidade · HT-20 plantas reais · **HT-19 pagar o Supabase Pro e aprovar o lançamento 🔴** | ≈ 40 min |
| **C · T0 e depois 🟢** | HT-03 marca · HT-09 advogado · HT-21 Search Console · publicações de `schedule.md` | ≈ 13 min + as de `schedule.md` |

## 15. Métricas das primeiras 24 horas

| Métrica | Valor | Nota |
|---|---|---|
| Visitantes · entradas · primeiras folhas · compras · erros do Sentry · tempo de atividade | a preencher no T0 | só depois do go-live |

## 16. Registo de deploys

| Data | Ambiente | ID/URL | Resultado |
|---|---|---|---|
| 2026-11-29 | local (sessão da fábrica) | `npm run build` + `verify:build` em `25e229f` | ✅ compila; 32 funções com o *worker* no rasto, o *worker* lê a folha só com os ficheiros do rasto |
| 2026-11-29 | local (sessão da fábrica) | arranque em produção sem configuração | ✅ **recusa** (500; `DATA_ADAPTER=memory`, `STORAGE_ADAPTER=memory`, `AUTH_ADAPTER=mock`, `EMAIL_ADAPTER=console`: «test adapter, not allowed in production») |
| 2026-11-29 | local (sessão da fábrica) | `next start` com `ALLOW_TEST_ADAPTERS=true` + `npm run test:smoke` | ✅ 9/9 |
| 2026-11-29 | pré-visualização / produção | — | **não feito:** sem `VERCEL_TOKEN` nem `SUPABASE_ACCESS_TOKEN` (HT-10, HT-11) |

**Datas de criação dos segredos (rotação):** nenhum criado ainda.

## 17. Lições

Registadas com `factory.py lesson civil-pt --phase launch …`; o `/melhorar` junta as que se generalizam. Desta fase: ver `docs/lessons.md`.
