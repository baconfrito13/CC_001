# 06 · Apagar uma conta a pedido

**Quando usar:** um cliente pede por email para apagar a conta e não consegue, ou não quer, usar o botão «Apagar a conta» em `/pt/app/conta`. O prazo legal para responder a um pedido de privacidade é **1 mês**; a aplicação apaga em menos de 5 minutos.

## O que é apagado e o que fica

| Apagado | Fica, sem ligação à pessoa |
|---|---|
| projetos, documentos, folhas, grupos medidos, mapa de quantidades | compras e faturas (`purchases`): o prazo fiscal obriga a guardá-las; a conta apagada deixa de aparecer nelas |
| ficheiros PDF e pacotes de geometria no armazenamento | o identificador do cliente na Stripe (`deleted_customers`), só para reconhecer eventos que ainda cheguem |
| lotes de folhas, subscrição, ligação à Stripe, preço de lançamento | o *hash* do email da avaliação gratuita (para não haver uma segunda avaliação) |
| a conta de entrada (email) | uma linha de auditoria com um *hash* da conta (`account_deleted`), sem nome nem email |

A subscrição ativa é **cancelada na Stripe antes de apagar nada**; se a Stripe não responder, nada é apagado e repete-se mais tarde. As cópias diárias da base de dados expiram em 7 dias.

## Passos

1. **Confirmar quem pede.** O pedido tem de vir do email da conta (ou ser confirmado por esse email). Na dúvida, responder a esse endereço a pedir confirmação. Nunca apagar por um pedido de terceiros.
2. Obter o identificador da conta: Supabase → Authentication → Users → procurar o email → copiar o `id` (UUID).
3. Carregar o ambiente de produção na sessão (como no runbook 04, passo 1).
4. **Ensaio:** `npm run erase-user -- --user <id> --email <email do pedido> --ensaio`
   Diz quantos projetos e folhas seriam apagados e se há subscrição ativa ou uma disputa aberta. Nada é alterado.
5. Apagar: `npm run erase-user -- --user <id> --email <email do pedido>`
   O identificador e o email têm de coincidir; se não, recusa. O cliente recebe o email de confirmação.
6. Responder ao pedido a confirmar a data. Anotar no registo de pedidos de privacidade: data do pedido, data do apagamento, sem dados pessoais.

## Se recusar

| Mensagem | O que fazer |
|---|---|
| «O email não coincide» | conferir o `id` e o email; nunca forçar |
| «disputa de pagamento aberta» | esperar a resolução (runbook 07) e responder ao cliente dentro do prazo a explicar o motivo |
| «não foi possível cancelar a subscrição» | a Stripe não respondeu: repetir daqui a pouco; nada foi apagado |

## Exportar os dados em vez de apagar

O botão «Exportar os meus dados» em `/pt/app/conta` dá ao cliente um ficheiro JSON em segundos. Se o cliente não o consegue usar, o fundador pode pedir a exportação entrando com uma sessão do cliente **só com autorização escrita dele**; caso contrário, indicar o botão.
