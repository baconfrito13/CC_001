# 03 · Restauro da base de dados

**Quando usar:** linhas apagadas ou corrompidas por um erro, uma migração ou um incidente, que não se corrigem à mão.

## O que existe (docs/04-architecture.md secção 13)

- Cópias diárias geridas pela Supabase (plano Pro), guardadas **7 dias**. Sem recuperação a um ponto no tempo (PITR). **Perda máxima de dados: até 24 h. Tempo de recuperação alvo: 4 h.**
- Ficheiros (`uploads`, `geometry`): **sem cópia**. O cliente conserva o original (perde-se a folha, volta a carregar-se); os pacotes de geometria regeneram-se processando outra vez, sem nova cobrança.
- O livro-razão de compras e folhas reconstrói-se a partir da Stripe: ver o runbook 04.

## Antes de começar

1. Decidir se é mesmo um restauro: um erro de uma só tabela corrige-se melhor com SQL à mão depois de restaurar **num projeto novo** e copiar as linhas.
2. **Nunca restaurar por cima de produção sem antes restaurar para um projeto novo e conferir.** Um restauro por cima apaga o que entrou desde a cópia.
3. Avisar os clientes afetados (runbook 08).

## Passos

1. Supabase → Database → Backups: escolher a cópia mais recente anterior ao erro (verificar o caminho atual no painel) e restaurar **para um projeto novo**.
2. Nesse projeto, conferir o que faltava: contagens de `projects`, `sheets`, `sheet_lots`, `purchases`; as últimas linhas de `purchases`.
3. Copiar para produção só as linhas que faltam (`pg_dump --data-only --table=…` e `psql`), por ordem de dependência: `projects`, `documents`, `sheets`, `sheet_groups`, `map_nodes`, depois o livro-razão.
4. O que entrou **depois** da cópia e se perdeu (compras, folhas gastas) refaz-se com o runbook 04: `npm run reconcile-stripe -- --dias 7 --aplicar`.
5. Se os ficheiros dos projetos restaurados faltarem no armazenamento, as folhas ficam «sem ficheiro»: pedir aos clientes que voltem a carregar a planta.

## Como verificar

`/api/health` verde; um cliente de teste abre um projeto e vê o saldo certo; `npm run reconcile-stripe -- --dias 30` diz «os livros e a Stripe estão de acordo».

## Teste de restauro

Antes do *go-live* e depois **de três em três meses** (tarefa J do fundador): restaurar a cópia mais recente num projeto novo, correr `npm run reconcile-stripe` contra ele e apagar o projeto. Anotar a data e quanto demorou.
