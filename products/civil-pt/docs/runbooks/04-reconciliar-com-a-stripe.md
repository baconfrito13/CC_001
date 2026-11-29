# 04 · Reconciliar com a Stripe

**Quando usar:** um cliente diz que pagou e não tem folhas (ou foi reembolsado e ainda as tem); o *endpoint* de webhooks esteve em baixo; depois de um restauro da base de dados; todos os meses, por rotina.

## Como funciona

Só o webhook da Stripe concede folhas. Cada evento é tratado **uma só vez** (idempotente por `event.id`, por pagamento e por lote), por isso repetir um evento é seguro. A reconciliação compara os eventos que a Stripe enviou nos últimos dias com os que a base de dados registou e trata só os que faltam, do mais antigo para o mais recente.

A Stripe só guarda eventos **30 dias**: reconciliar com mais atraso exige conferir à mão pelas faturas.

## Passos

1. Carregar o ambiente de produção na sessão (nunca num ficheiro no repositório). Com a Vercel: `vercel env pull .env.production.local --environment=production`, `set -a; . ./.env.production.local; set +a`, e apagar o ficheiro no fim. É preciso `DATA_ADAPTER=supabase`, `PAYMENTS_ADAPTER=stripe`, `STRIPE_SECRET_KEY` e `SUPABASE_SERVICE_ROLE_KEY`.
2. Ver o que falta, sem alterar nada:
   `npm run reconcile-stripe -- --dias 7`
   A saída diz quantos eventos a Stripe enviou, quantos estão tratados e quantos faltam, por tipo.
3. Se faltam eventos, tratá-los:
   `npm run reconcile-stripe -- --dias 7 --aplicar`
   Repetir o comando dá «os livros e a Stripe estão de acordo». Se algum **falhou**, a saída diz o identificador e um código curto: ver os registos da Vercel (linha `webhook_failed`) e voltar a correr.
4. Para um cliente concreto: ver `/pt/app/conta` dele (saldo e lotes, com a conta de administração) e comparar com a Stripe → Customers → Payments.

## Casos que a reconciliação **não** resolve

- Pagamento feito com um cartão que a Stripe depois anulou sem evento: ver a Stripe → Disputes (runbook 07).
- Folhas oferecidas por cortesia: não vêm da Stripe; criam-se com um lote de origem `pass` e registo no `audit_log` (nunca editar saldos à mão).
- Eventos com mais de 30 dias: conferir faturas e conceder o lote em falta com o mesmo procedimento de cortesia.

## Depois

Anotar no registo a data, os dias reconciliados e quantos eventos se trataram. Se houve eventos em falta, perguntar porquê: *endpoint* em baixo (runbook 01), segredo do webhook trocado (runbook 02).
