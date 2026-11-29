# 08 · Modelo de incidente

**Quando usar:** qualquer falha que afete clientes (indisponibilidade, dados errados, folhas cobradas sem resultado, pagamentos que não entram, fuga de dados). Preencher durante o incidente e acabar nas 48 horas seguintes. Guardar em `docs/incidentes/AAAA-MM-DD-título.md` (sem dados pessoais).

## Primeiros 15 minutos

1. **Confirmar** (`/api/health`, o painel da Vercel, o Sentry) e **dizer a hora** a que se percebeu.
2. **Conter**: reverter o último *deploy* (runbook 01), parar um *cron* ou uma função que faz estragos, ou revogar uma chave exposta (runbook 02).
3. **Avisar**: se clientes são afetados, uma mensagem curta no site ou por email (sem culpar ninguém, sem promessas de prazo que não se controlam).
4. **Fuga de dados pessoais?** Chamar o `legal`: a violação tem de ser comunicada à CNPD **em 72 horas** e, se houver risco elevado, às pessoas.

## Modelo

```markdown
# Incidente AAAA-MM-DD · <título curto>

- **Gravidade:** P1 (clientes sem serviço ou dinheiro/dados em risco) · P2 (parte do serviço degradada) · P3 (sem impacto em clientes)
- **Estado:** em curso / contido / resolvido
- **Quem esteve de serviço:**

## Impacto
Quem foi afetado, durante quanto tempo, de que maneira (número de contas e de folhas, nunca nomes).

## Linha do tempo (hora de Lisboa)
- hh:mm  o que se viu e como (alerta, cliente, monitor)
- hh:mm  o que se fez
- hh:mm  contido
- hh:mm  resolvido

## Causa
O que aconteceu de facto, em factos, e porque não foi apanhado antes.

## O que se fez para os clientes
Reembolsos, folhas devolvidas, emails enviados.

## Ações (cada uma com dono e data)
- [ ] corrigir a causa:
- [ ] apanhar mais cedo (teste, alerta, validação):
- [ ] atualizar um runbook:

## Lição para a fábrica
Uma frase sem dados pessoais, para `factory.py lesson` (erro a evitar, ou método que resultou).
```

## Depois

Fechar as ações, ligar o incidente ao *commit* que corrige, e rever o runbook usado: se faltou um passo, acrescentá-lo.
