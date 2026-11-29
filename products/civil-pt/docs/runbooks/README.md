# Runbooks de operação — Rastoplan

> Para quem está de serviço (o fundador, ou o Claude a pedido). Cada ficheiro é um procedimento curto: **quando usar**, **antes de começar**, **passos**, **como verificar** e **depois**. Escritos em pt-PT; os comandos e os nomes técnicos ficam em inglês como no código.
> Origem: `docs/04-architecture.md` secções 12 e 13 (observabilidade, cópias e recuperação). Construídos no slice S-08 de `docs/05-build.md`.

## Qual runbook abrir

| O que aconteceu | Runbook |
|---|---|
| Chegou um email «[Rastoplan] Alerta: …» | [05 · Fila presa e folhas a falhar](05-fila-presa-e-folhas-a-falhar.md) |
| O monitor de disponibilidade avisa que `/api/health` falha | [08 · Modelo de incidente](08-modelo-de-incidente.md), depois [01](01-deploy-e-reversao.md) ou [03](03-restauro-da-base-de-dados.md) conforme a causa |
| Um *deploy* correu mal | [01 · Deploy e reversão](01-deploy-e-reversao.md) |
| Uma chave foi exposta, ou é altura de as trocar | [02 · Rotação de segredos](02-rotacao-de-segredos.md) |
| Dados perdidos ou corrompidos na base de dados | [03 · Restauro da base de dados](03-restauro-da-base-de-dados.md) |
| Um cliente pagou e não tem folhas, ou o contrário | [04 · Reconciliar com a Stripe](04-reconciliar-com-a-stripe.md) |
| Um cliente pede para apagar a conta e não consegue usar o botão | [06 · Apagar uma conta a pedido](06-apagar-uma-conta-a-pedido.md) |
| A Stripe avisa de uma disputa (*chargeback*) | [07 · Disputa de pagamento](07-disputa-de-pagamento.md) |
| Qualquer incidente que afete clientes | [08 · Modelo de incidente](08-modelo-de-incidente.md) |

## Os alertas que a aplicação envia

A manutenção (`GET /api/cron/maintenance`, todos os minutos) avalia estas regras e, quando uma dispara, envia **um** email para o endereço de apoio (HT-05) e regista uma linha de erro `ops_alert` (que chega ao Sentry se `SENTRY_DSN` estiver definido). O mesmo alerta não se repete antes de 6 horas.

| Alerta | Dispara quando | Significado |
|---|---|---|
| `failure_rate` | mais de 3 % das folhas terminadas nas últimas 24 h falharam (com pelo menos 20 terminadas) | o motor ou o armazenamento estão a falhar, ou há um tipo de planta novo que ele não sabe ler |
| `stuck_sheets` | a manutenção teve de falhar folhas paradas em *processing* há mais de 5 min | um executor morreu a meio (reinício da função, limite de tempo) |
| `queue_stalled` | há uma folha à espera na fila há mais de 10 min | ninguém está a tirar folhas da fila: o *cron* não corre, ou o plano da Vercel não o permite |

Limites e prazos estão em `src/lib/ops/alerts.ts`; mudá-los exige código e testes.

## Regras que valem para todos

1. **Primeiro os clientes, depois a causa.** Se há folhas cobradas sem resultado, o saldo devolve-se (as falhas já o fazem sozinhas); se há um erro à vista, diz-se o que se sabe.
2. **Nunca colar chaves, códigos ou emails de clientes em chats, *issues* ou no repositório.** As chaves vivem nas variáveis de ambiente da Vercel e nas contas dos fornecedores.
3. **Registar.** Cada intervenção que muda dados (apagar uma conta, repor eventos) fica anotada com a data e o motivo, sem dados pessoais, no registo de operação do fundador.
4. **Depois de um incidente**, preencher o modelo (runbook 08) e, se aprendeu algo para a fábrica, registar uma lição com `factory.py lesson`.
