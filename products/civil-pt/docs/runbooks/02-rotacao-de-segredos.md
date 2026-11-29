# 02 · Rotação de segredos

**Quando usar:** uma chave pode ter sido exposta (mensagem, captura de ecrã, repositório), alguém saiu da equipa, ou é a rotina anual. Em caso de exposição, fazer **já**.

## Os segredos e onde nascem

| Variável | Onde se gera | Efeito de a trocar |
|---|---|---|
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys (chave restrita) | pagamentos e portal param até o novo valor estar na Vercel |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Developers → Webhooks → o *endpoint* → rodar segredo | os webhooks falham a assinatura até o novo valor estar na Vercel; a Stripe repete os eventos |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project settings → API (verificar o nome atual da chave) | **tudo** o que fala com a base de dados no servidor falha até ser trocada |
| `CRON_SECRET` | `openssl rand -hex 32` | a manutenção e a fila interna recusam o *cron* até o valor novo estar na Vercel |
| `HASH_SALT` | `openssl rand -hex 32` | os contadores de limite e de códigos recomeçam (inofensivo); referências nos registos mudam |
| `RESEND_API_KEY` | Resend → API Keys | os emails (códigos de entrada, avisos) param até ao valor novo |
| `SENTRY_DSN` | Sentry → Client Keys | o envio de erros pára até ao valor novo |

## Passos (um segredo de cada vez)

1. Gerar o valor novo no fornecedor **sem** apagar o antigo, quando o fornecedor o permite (Stripe e Resend permitem duas chaves).
2. Vercel → Project → Settings → Environment Variables: substituir o valor em *Production* (e em *Preview*, se existir).
3. Fazer *redeploy* (as variáveis só entram num *deploy* novo): `vercel redeploy` ou um *deploy* normal (runbook 01).
4. Verificar (abaixo).
5. Só então apagar/revogar o valor antigo no fornecedor.

## Como verificar

- `STRIPE_*`: Stripe → Webhooks → o *endpoint* → «Send test webhook» e ver 200; fazer uma compra de teste em modo de teste.
- `SUPABASE_SERVICE_ROLE_KEY`: `/api/health` com `db` verde.
- `CRON_SECRET`: o comando de verificação do runbook 01 devolve 200 (e 401 sem o cabeçalho).
- `RESEND_API_KEY`: pedir um código de entrada com uma conta de teste.

## Se a chave foi exposta

Revogar primeiro (passo 5 antes dos outros) e aceitar uma breve paragem; depois repor. Pesquisar o histórico do Git (`git log -S<início da chave>`) e, se estiver lá, tratar como incidente (runbook 08) e avisar o legal se houver dados pessoais em risco: o prazo de comunicação de uma violação à CNPD é de 72 horas.
