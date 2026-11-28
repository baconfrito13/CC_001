import type { Locale } from "@/config/site";

/**
 * Copy of billing (slice S-07): the extra words of the pricing page, the account page ("Conta") and
 * the two test-mode pages that stand in for Stripe's. The quoted PRD strings are exact in pt:
 * «Não tem folhas disponíveis. Compre um Passe ou escolha um plano para continuar.», «O pagamento
 * falhou. Atualize o cartão até {date}; o acesso mantém-se até lá.», «A conta está suspensa por
 * uma disputa de pagamento. Contacte o apoio.», the lot line «{n} folhas válidas até {date}» and
 * «Preço de lançamento: €79/mês para as primeiras 10 empresas». `Record<Locale, BillingCopy>`
 * makes a missing key a type error and tests/unit/content-app.test.ts compares keys and
 * placeholders.
 */

export interface BillingCopy {
  pricing: {
    resuming: string;
    resumeFailed: string;
    /** "{price}" is the number only (79); "{slots}" the number of launch places. */
    founderNotice: string;
    vatSuffix: string;
    errors: {
      generic: string;
      rateLimited: string;
      alreadySubscribed: string;
      manage: string;
    };
    cancelled: string;
  };
  account: {
    metaTitle: string;
    title: string;
    intro: string;
    payment: { confirmed: string; confirming: string };
    balance: {
      title: string;
      /** "{n}" sheets can be used right now. */
      available: string;
      none: string;
      buy: string;
      /** "{n}" sheets, "{date}" the day they stop being valid. */
      lot: string;
      origins: { trial: string; subscription: string; pass: string };
      frozen: string;
      support: string;
    };
    subscription: {
      title: string;
      none: string;
      plan: string;
      status: { active: string; past_due: string; canceled: string };
      renews: string;
      ends: string;
      pastDue: string;
      canceled: string;
      founder: string;
      manage: string;
      managing: string;
      portalError: string;
      choose: string;
    };
    purchases: {
      title: string;
      empty: string;
      caption: string;
      headers: { date: string; item: string; amount: string; status: string };
      pass: string;
      subscription: string;
      excludingVat: string;
      statuses: { paid: string; refunded: string; disputed: string };
    };
  };
  mock: {
    banner: string;
    checkout: {
      metaTitle: string;
      title: string;
      summary: string;
      amount: string;
      vat: string;
      card: string;
      cardHint: string;
      expiry: string;
      cvc: string;
      vatId: string;
      vatIdHint: string;
      pay: string;
      paying: string;
      declined: string;
      unknownSession: string;
      back: string;
    };
    portal: {
      metaTitle: string;
      title: string;
      plan: string;
      renews: string;
      endsAt: string;
      cancel: string;
      reasonLabel: string;
      reasons: {
        too_expensive: string;
        unused: string;
        missing_features: string;
        other: string;
      };
      confirm: string;
      keep: string;
      cancelling: string;
      scheduled: string;
      back: string;
      unknownCustomer: string;
    };
  };
}

const pt: BillingCopy = {
  pricing: {
    resuming: "A abrir o pagamento da sua escolha…",
    resumeFailed: "Não foi possível retomar o pagamento. Escolha de novo.",
    founderNotice: "Preço de lançamento: €{price}/mês para as primeiras {slots} empresas",
    vatSuffix: "+ IVA",
    errors: {
      generic:
        "Não foi possível iniciar o pagamento. Tente novamente dentro de instantes.",
      rateLimited: "Demasiados pedidos de pagamento. Tente novamente dentro de uma hora.",
      alreadySubscribed:
        "Já tem uma subscrição ativa. Altere-a ou cancele-a na página da conta.",
      manage: "Ir para a conta",
    },
    cancelled: "Pagamento cancelado. Não foi efetuada qualquer cobrança.",
  },
  account: {
    metaTitle: "Conta e folhas",
    title: "Conta e folhas",
    intro:
      "As folhas que pode usar, até quando valem, a sua subscrição e as suas compras.",
    payment: {
      confirmed: "Pagamento recebido. As folhas já estão na sua conta.",
      confirming: "A confirmar o pagamento… As folhas aparecem aqui em segundos.",
    },
    balance: {
      title: "Folhas",
      available: "{n} folhas disponíveis",
      none: "Não tem folhas disponíveis. Compre um Passe ou escolha um plano para continuar.",
      buy: "Ver Passes e planos",
      lot: "{n} folhas válidas até {date}",
      origins: {
        trial: "Avaliação gratuita",
        subscription: "Subscrição",
        pass: "Passe",
      },
      frozen: "A conta está suspensa por uma disputa de pagamento. Contacte o apoio.",
      support: "Contactar o apoio",
    },
    subscription: {
      title: "Subscrição",
      none: "Não tem subscrição. Pode comprar um Passe por concurso, sem fidelização.",
      plan: "Plano {plan}",
      status: { active: "Ativa", past_due: "Em atraso", canceled: "Cancelada" },
      renews: "Renova a {date}.",
      ends: "Termina a {date}: o acesso e as folhas mantêm-se até lá.",
      pastDue:
        "O pagamento falhou. Atualize o cartão até {date}; o acesso mantém-se até lá.",
      canceled:
        "A subscrição está cancelada. As folhas já pagas continuam utilizáveis até à sua validade.",
      founder: "Preço de lançamento mantido enquanto a subscrição estiver ativa.",
      manage: "Gerir subscrição",
      managing: "A abrir o portal…",
      portalError:
        "Não foi possível abrir o portal. Tente novamente dentro de instantes.",
      choose: "Escolher um plano",
    },
    purchases: {
      title: "Compras",
      empty: "Ainda não há compras.",
      caption: "As suas compras, da mais recente para a mais antiga",
      headers: { date: "Data", item: "Compra", amount: "Valor", status: "Estado" },
      pass: "Passe {size}",
      subscription: "Subscrição {plan}",
      excludingVat: "sem IVA",
      statuses: { paid: "Pago", refunded: "Reembolsado", disputed: "Em disputa" },
    },
  },
  mock: {
    banner:
      "Ambiente de teste: esta página substitui a do Stripe e nenhum pagamento é real.",
    checkout: {
      metaTitle: "Pagamento de teste",
      title: "Pagamento de teste",
      summary: "{offer}",
      amount: "Valor sem IVA: {amount}",
      vat: "IVA: {amount}",
      card: "Número do cartão",
      cardHint: "Cartão de teste: 4242 4242 4242 4242",
      expiry: "Validade (MM/AA)",
      cvc: "CVC",
      vatId: "NIF-IVA",
      vatIdHint: "Qualquer valor de teste, por exemplo PT123456789.",
      pay: "Pagar {amount}",
      paying: "A pagar…",
      declined: "O cartão foi recusado. Use o cartão de teste 4242 4242 4242 4242.",
      unknownSession: "Esta sessão de pagamento não existe ou já foi paga.",
      back: "Voltar aos preços",
    },
    portal: {
      metaTitle: "Portal do cliente de teste",
      title: "Portal do cliente de teste",
      plan: "Plano {plan}",
      renews: "Renova a {date}.",
      endsAt: "A subscrição termina a {date}.",
      cancel: "Cancelar subscrição",
      reasonLabel: "Porque cancela?",
      reasons: {
        too_expensive: "É caro demais",
        unused: "Não a uso",
        missing_features: "Faltam funcionalidades",
        other: "Outro motivo",
      },
      confirm: "Confirmar o cancelamento",
      keep: "Manter a subscrição",
      cancelling: "A cancelar…",
      scheduled: "Cancelamento registado.",
      back: "Voltar à conta",
      unknownCustomer: "Este cliente não tem subscrição.",
    },
  },
};

const en: BillingCopy = {
  pricing: {
    resuming: "Opening the payment for your choice…",
    resumeFailed: "Could not resume the payment. Choose again.",
    founderNotice: "Launch price: €{price}/month for the first {slots} companies",
    vatSuffix: "+ VAT",
    errors: {
      generic: "Could not start the payment. Try again in a moment.",
      rateLimited: "Too many payment requests. Try again in an hour.",
      alreadySubscribed:
        "You already have an active subscription. Change or cancel it on the account page.",
      manage: "Go to the account",
    },
    cancelled: "Payment cancelled. You were not charged.",
  },
  account: {
    metaTitle: "Account and sheets",
    title: "Account and sheets",
    intro:
      "The sheets you can use, until when they are valid, your subscription and your purchases.",
    payment: {
      confirmed: "Payment received. The sheets are in your account.",
      confirming: "Confirming the payment… The sheets will appear here in seconds.",
    },
    balance: {
      title: "Sheets",
      available: "{n} sheets available",
      none: "You have no sheets available. Buy a Pass or choose a plan to continue.",
      buy: "See Passes and plans",
      lot: "{n} sheets valid until {date}",
      origins: {
        trial: "Free trial",
        subscription: "Subscription",
        pass: "Pass",
      },
      frozen: "The account is suspended because of a payment dispute. Contact support.",
      support: "Contact support",
    },
    subscription: {
      title: "Subscription",
      none: "You have no subscription. You can buy a Pass per tender, with no commitment.",
      plan: "{plan} plan",
      status: { active: "Active", past_due: "Overdue", canceled: "Cancelled" },
      renews: "Renews on {date}.",
      ends: "Ends on {date}: access and your sheets stay until then.",
      pastDue:
        "The payment failed. Update your card by {date}; access continues until then.",
      canceled:
        "The subscription is cancelled. Sheets already paid for stay usable until they expire.",
      founder: "Launch price kept while the subscription is active.",
      manage: "Manage subscription",
      managing: "Opening the portal…",
      portalError: "Could not open the portal. Try again in a moment.",
      choose: "Choose a plan",
    },
    purchases: {
      title: "Purchases",
      empty: "No purchases yet.",
      caption: "Your purchases, newest first",
      headers: { date: "Date", item: "Purchase", amount: "Amount", status: "Status" },
      pass: "Pass {size}",
      subscription: "{plan} subscription",
      excludingVat: "excl. VAT",
      statuses: { paid: "Paid", refunded: "Refunded", disputed: "Disputed" },
    },
  },
  mock: {
    banner: "Test environment: this page stands in for Stripe's and no payment is real.",
    checkout: {
      metaTitle: "Test payment",
      title: "Test payment",
      summary: "{offer}",
      amount: "Amount excl. VAT: {amount}",
      vat: "VAT: {amount}",
      card: "Card number",
      cardHint: "Test card: 4242 4242 4242 4242",
      expiry: "Expiry (MM/YY)",
      cvc: "CVC",
      vatId: "VAT number",
      vatIdHint: "Any test value, for example PT123456789.",
      pay: "Pay {amount}",
      paying: "Paying…",
      declined: "The card was declined. Use the test card 4242 4242 4242 4242.",
      unknownSession: "This payment session does not exist or has already been paid.",
      back: "Back to the prices",
    },
    portal: {
      metaTitle: "Test customer portal",
      title: "Test customer portal",
      plan: "{plan} plan",
      renews: "Renews on {date}.",
      endsAt: "The subscription ends on {date}.",
      cancel: "Cancel subscription",
      reasonLabel: "Why are you cancelling?",
      reasons: {
        too_expensive: "It is too expensive",
        unused: "I do not use it",
        missing_features: "Features are missing",
        other: "Another reason",
      },
      confirm: "Confirm the cancellation",
      keep: "Keep the subscription",
      cancelling: "Cancelling…",
      scheduled: "Cancellation recorded.",
      back: "Back to the account",
      unknownCustomer: "This customer has no subscription.",
    },
  },
};

export const billingCopy: Record<Locale, BillingCopy> = { en, pt };
