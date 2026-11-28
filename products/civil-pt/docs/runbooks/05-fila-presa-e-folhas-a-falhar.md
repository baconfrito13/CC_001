# 05 · Fila presa e folhas a falhar

**Quando usar:** chegou um alerta `failure_rate`, `stuck_sheets` ou `queue_stalled` (README), ou um cliente diz que «a folha não sai de “A processar”».

## Como a fila funciona

«Processar» reserva a folha do saldo e põe-na em fila numa só operação. O executor corre depois da resposta (`PROCESSING_MODE=after`) e a cada minuto pelo *cron* da manutenção, que também **falha as folhas paradas em *processing* há mais de 5 minutos e devolve-as ao saldo**. Uma folha recusada (planta digitalizada, estilo dominante) ou falhada **nunca cobra**.

## `queue_stalled`: a fila não anda

1. Confirmar que o *cron* corre: Vercel → Project → Cron Jobs: a última execução de `/api/cron/maintenance` tem de ser de há menos de 2 minutos. O plano tem de ser **Pro**.
2. Forçar uma passagem:
   `curl -s -H "Authorization: Bearer $CRON_SECRET" https://<domínio>/api/cron/maintenance`
   A resposta é JSON: `processedSheets` (folhas processadas agora), `sweptSheets` (folhas paradas que falhou), `alerts`.
3. Se responde 401: o `CRON_SECRET` da Vercel não é o que o *cron* envia (runbook 02). Se responde 500: ver os registos da Vercel, linha `maintenance_failed` com o campo `check` (`uploads`, `processing`, `billing`, `alerts`, `counters`).
4. Se `PROCESSING_MODE` não é `after` em produção, os pedidos esperam pela folha (até 90 s); definir `after` e fazer *redeploy*.

## `stuck_sheets`: um executor morreu

Nada a fazer para as folhas: já foram falhadas e devolvidas ao saldo, e o cliente pode voltar a carregar em «Processar». Procurar a causa: registos da Vercel à hora do alerta (limite de tempo da função, falta de memória: uma planta com muitos elementos). Se se repete com a mesma planta, ver `PROCESSING_MAX_ELEMENTS` e o ADR 0005.

## `failure_rate`: muitas falhas

1. Ver as causas: nos registos, procurar `sheet_processing_failed` e o campo `reason` (códigos fixos, nunca texto do cliente): `storage_missing` (ficheiro em falta no armazenamento), `internal` (erro nosso), `too_many_elements` e semelhantes (limites do motor).
2. `storage_missing` em massa: o armazenamento da Supabase está com problemas ou um restauro apagou ficheiros (runbook 03).
3. `internal` em massa: ver o Sentry (se configurado), a hora do primeiro erro e o último *deploy*; reverter se coincidir (runbook 01).
4. Uma só planta a falhar muitas vezes não é um problema do sistema: responder ao cliente a explicar o motivo (estas falhas não cobram).

## Folha presa que a manutenção não apanhou

Só em último caso, e só com a chave de serviço: em SQL, `select public.sweep_stuck_sheets(now() - interval '5 minutes', 100, now());` (falha e devolve ao saldo, no máximo 100, as folhas em *processing* há mais de 5 minutos: é a mesma função que a manutenção chama). Não alterar o estado das folhas à mão.

## Depois

Se o alerta voltar em menos de 24 h, abrir o incidente (runbook 08).
