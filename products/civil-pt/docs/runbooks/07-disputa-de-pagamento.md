# 07 · Disputa de pagamento (chargeback)

**Quando usar:** a Stripe avisa por email de uma disputa (`charge.dispute.created`).

## O que a aplicação faz sozinha

Ao receber o evento **congela a conta** do cliente: não se reservam folhas e `/pt/app/conta` mostra «A conta está suspensa por uma disputa de pagamento. Contacte o apoio.». A conta **não pode ser apagada** enquanto a disputa estiver aberta (as provas têm de ficar). Quando a disputa se fecha: se **ganha**, a conta descongela; se **perdida**, trata-se como um reembolso total (as folhas por usar são retiradas) e a conta descongela.

## Passos

1. Stripe → Payments → Disputes → abrir a disputa; **o prazo para responder está lá** (normalmente 7 a 21 dias, verificar).
2. Juntar provas: a fatura, o registo de que as folhas foram entregues (`/pt/app/conta` do cliente com as folhas usadas e as datas), os Termos que o cliente aceitou, e a troca de emails.
3. Entregar a resposta na Stripe dentro do prazo.
4. Escrever ao cliente por email, com calma: pode haver um engano (cartão usado por outra pessoa, subscrição que ele julgava cancelada). Se ele preferir um reembolso, fazê-lo na Stripe: a aplicação retira as folhas por usar na proporção.
5. Depois do fecho, `npm run reconcile-stripe -- --dias 14` deve dizer que os livros e a Stripe estão de acordo (runbook 04).

## Prevenção

O descritivo da fatura e o email de recibo da Stripe têm de identificar o produto (HT-04/HT-05); o portal de cliente permite cancelar a subscrição em dois cliques, o que evita a maior parte das disputas.
