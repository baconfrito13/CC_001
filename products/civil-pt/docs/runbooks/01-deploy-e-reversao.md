# 01 · Deploy e reversão

**Quando usar:** publicar uma versão nova, ou desfazer uma que partiu algo em produção.

## Antes de começar

- Só se faz *deploy* de produção através de `/lancar` ou de um pedido explícito do fundador (`go_live: approval`). Um PR só dá pré-visualização.
- A Vercel tem de estar no plano **Pro** (o plano Hobby é não comercial e só aceita *crons* diários; o `vercel.json` agenda a manutenção todos os minutos).
- As migrações da base de dados vão **antes** da aplicação: `supabase db push --linked` (ver `supabase/migrations/`). Uma migração que remove ou renomeia algo faz-se em duas fases (acrescentar → *deploy* → remover).

## Passos: publicar

1. No ramo a publicar: `npm ci && npm run check && npm run test:e2e` (tudo verde, a partir de uma instalação limpa).
2. Aplicar as migrações novas (se houver): `supabase db push --linked`.
3. `vercel deploy --prod` (ou o *merge* que a Vercel já liga ao ramo de produção).
4. Verificar (abaixo).

## Passos: reverter

1. Identificar o último *deploy* bom: painel da Vercel → Deployments, ou `vercel ls`.
2. `vercel rollback <url-do-deploy-bom>` (a reversão é imediata e não reconstrói). Verificar o comando no `vercel --help` da versão instalada.
3. Se a versão má trazia uma migração: **não** a desfazer à pressa. Como as migrações acrescentam antes de remover, a versão antiga costuma continuar a funcionar com o esquema novo. Se não funcionar, ver o runbook 03.
4. Verificar (abaixo) e abrir o incidente (runbook 08).

## Como verificar

- `curl -s https://<domínio>/api/health` devolve `{"status":"ok",…}` com `db` a verde.
- Entrar com a conta de teste do fundador, abrir um projeto, abrir `/pt/app/conta`.
- `curl -s -H "Authorization: Bearer $CRON_SECRET" https://<domínio>/api/cron/maintenance` devolve JSON (200) com `alerts: []`.
- Sentry (se configurado): sem erros novos na versão.

## Depois

Anotar no registo: versão, hora, quem, e se houve reversão e porquê.
