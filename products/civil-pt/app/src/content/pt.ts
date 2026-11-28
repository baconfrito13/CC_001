import type { Dictionary } from "./types";

/** European Portuguese (pt-PT). Avoid Brazilian forms: "utilizador", "ecrã", "equipa", "ficheiro". */
export const pt: Dictionary = {
  meta: {
    homeTitle: "Medição de plantas PDF e mapa de quantidades | {name}",
    description:
      "Mede plantas em PDF vetorial, mostra cada quantidade sobre o desenho e exporta o mapa de quantidades para Excel, com rasto até à folha. Pedir demonstração.",
    pricingTitle: "Preços: Passe por concurso ou ao mês | {name}",
    pricingDescription:
      "Passe por concurso ou subscrição mensal, em euros e sem fidelização. Escolha o lote de folhas que cabe no concurso. Preços sem IVA.",
    ogCaption: "Cada quantidade, com rasto até à folha",
  },
  a11y: {
    skipToContent: "Saltar para o conteúdo principal",
    primaryNav: "Navegação principal",
    footerNav: "Ligações legais e da empresa",
    languageNav: "Idioma",
    languageSwitchTo: "Mudar o idioma para {language}",
    homeLink: "{name} - página inicial",
    externalLink: "(abre num novo separador)",
  },
  nav: {
    features: "Funcionalidades",
    howItWorks: "Como funciona",
    pricing: "Preços",
    faq: "Perguntas frequentes",
    cta: "Pedir demonstração",
  },
  hero: {
    eyebrow: "Para quem orça pavimentos, arranjos exteriores e redes",
    title: "Cada quantidade, com rasto até à folha",
    subtitle:
      "O {name} lê plantas em PDF vetorial exportadas de CAD, mostra cada quantidade sobre o desenho para confirmar e exporta o mapa de quantidades para Excel.",
    primaryCta: "Pedir demonstração",
    secondaryCta: "Ver como funciona",
    note: "Só lê PDF vetorial exportado de CAD. Não lê DWG nem PDF digitalizado.",
  },
  problem: {
    title: "Medir à mão custa horas, e o número tem de se defender",
    intro: "Chega o concurso, o prazo começa a contar e as peças desenhadas vêm em PDF.",
    items: [
      {
        title: "Horas de medição manual",
        body: "Áreas de pavimento, lancis, valetas e tubagens medidos um a um, entre o PDF, o AutoCAD e o Excel, com o prazo a correr.",
      },
      {
        title: "Números difíceis de defender",
        body: "Dar um número ao diretor técnico ou ao fiscal sem saber de que desenho veio custa tempo e confiança.",
      },
      {
        title: "Prazos que não esperam",
        body: "Entregar mais propostas em menos tempo é fácil de pedir e difícil de cumprir sem deixar nada de fora.",
      },
    ],
  },
  features: {
    title: "O que o {name} faz",
    intro:
      "A geometria é lida do PDF e revista pelo utilizador, sobre o desenho, antes de qualquer exportação.",
    items: [
      {
        title: "Quantidades lidas do desenho",
        body: "Áreas, perímetros e comprimentos saem da geometria do PDF vetorial, convertidos para a escala da folha, sem medir à vista.",
      },
      {
        title: "Confirmação sobre o desenho",
        body: "Cada grupo de elementos fica realçado na folha. Aceita-se ou rejeita-se ali mesmo, na tabela ou pelo teclado.",
      },
      {
        title: "Excel com rasto",
        body: "O mapa segue em capítulos, artigos e unidades, com uma folha «Rasto» que liga cada quantidade à folha e ao grupo.",
      },
      {
        title: "Em português e em euros",
        body: "Interface em pt-PT, terminologia de medições e preços em euros, por concurso ou ao mês, sem fidelização.",
      },
      {
        title: "Ficheiros guardados na UE",
        body: "Os PDF ficam em armazenamento privado na UE e podem ser apagados. Nesta versão, as peças não seguem para nenhum fornecedor de IA.",
      },
      {
        title: "Diz o que não mede",
        body: "Imagens, digitalizados e DWG são recusados com uma mensagem clara. Volumes que dependem de perfis ficam de fora.",
      },
    ],
  },
  howItWorks: {
    title: "Como funciona",
    intro: "Do PDF ao mapa de quantidades em três passos.",
    steps: [
      {
        title: "Carregar o PDF",
        body: "Crie um projeto e carregue as peças desenhadas. O ficheiro segue direto para armazenamento privado.",
      },
      {
        title: "Confirmar no desenho",
        body: "Verifique a escala, reveja cada grupo sobre a folha e aceite ou rejeite. A revisão é sempre do utilizador.",
      },
      {
        title: "Exportar para Excel",
        body: "Atribua os grupos a artigos e exporte o mapa, com a folha «Rasto» para justificar cada quantidade.",
      },
    ],
  },
  pricing: {
    title: "Preços por concurso ou ao mês",
    intro:
      "Passe por concurso, com pagamento único, ou subscrição mensal. Em euros e sem fidelização.",
    teaserTitle: "Pague por concurso",
    teaserIntro:
      "Lotes de folhas a partir de {price}, sem IVA e sem subscrição obrigatória.",
    teaserCta: "Ver todos os preços",
    perMonth: "/ mês",
    perYear: "/ ano",
    oneTime: "pagamento único",
    free: "Grátis",
    mostPopular: "Recomendado",
    ctaCheckout: "Escolher {plan}",
    ctaWaitlist: "Pedir demonstração",
    ctaContact: "Falar connosco",
    redirecting: "A redirecionar para o pagamento...",
    checkoutError:
      "Não foi possível iniciar o pagamento. Tente novamente dentro de instantes.",
    checkoutNotConfigured:
      "O pagamento em linha ainda não está disponível. Peça uma demonstração e avisamos quando estiver.",
    checkoutSuccess:
      "Obrigado! Recebemos o pagamento e a confirmação segue dentro de momentos.",
    checkoutCancelled: "Pagamento cancelado. Não foi efetuada qualquer cobrança.",
    taxNote:
      "Preços em euros, sem IVA. O IVA aplicável, se existir, é indicado no pagamento.",
    included: "O que está incluído",
  },
  faq: {
    title: "Perguntas frequentes",
    intro: "Não encontra a resposta de que precisa? Escreva-nos e respondemos.",
    items: [
      {
        question: "Que ficheiros lê e o que mede?",
        answer:
          "Lê PDF vetorial exportado de CAD. Mede áreas, perímetros e comprimentos em planta (pavimentos, lancis, valetas, tubagens). Não lê DWG, imagens nem PDF digitalizado, e não mede volumes que dependem de perfis, cotas ou declives.",
      },
      {
        question: "Posso fiar-me nas quantidades?",
        answer:
          "A geometria é lida diretamente do PDF, mas a revisão é sempre do utilizador: cada grupo é confirmado sobre o desenho antes de exportar, e a folha «Rasto» do Excel mostra de onde vem cada número. O {name} não certifica medições.",
      },
      {
        question: "Usa inteligência artificial?",
        answer:
          "Nesta versão, não. A geometria é lida diretamente do PDF vetorial, sem estimativas de um modelo de IA, e as peças não são enviadas a nenhum fornecedor de IA.",
      },
      {
        question: "Onde ficam os meus ficheiros?",
        answer:
          "Em armazenamento privado na UE, acessível só à sua conta. Pode apagar um projeto a qualquer momento. Os ficheiros não são usados para treinar modelos de IA. Os detalhes estão na política de privacidade.",
      },
      {
        question: "Quanto custa e o IVA?",
        answer:
          "Os preços estão em euros e sem IVA, na página de preços. O IVA aplicável, se existir, é indicado no pagamento. Cada conta nova tem 5 folhas de avaliação, válidas 14 dias, sem cartão.",
      },
      {
        question: "Posso cancelar ou pedir reembolso?",
        answer:
          "A subscrição cancela-se em dois cliques e não há fidelização. Na primeira compra, reembolsa-se a pedido até 14 dias depois do pagamento: por inteiro se nenhuma folha foi usada, ou proporcionalmente às folhas por usar.",
      },
      {
        question: "Já uso Bluebeam ou CYPE Arquimedes. Para que serve?",
        answer:
          "O {name} não é software de orçamentação: não tem bases de preços nem exporta BC3 nesta versão. Serve para obter as quantidades de uma planta PDF vetorial, com rasto, e levá-las em Excel para a ferramenta que já usa.",
      },
      {
        question: "O apoio e a interface estão em português?",
        answer:
          "Sim. A interface, a terminologia e o apoio por e-mail são em português europeu. Existe também uma versão em inglês da interface.",
      },
    ],
  },
  cta: {
    title: "Veja uma folha sua medida no {name}",
    body: "Deixe o e-mail para pedir uma demonstração. Se quiser, usamos uma folha de um concurso seu.",
  },
  waitlist: {
    emailLabel: "Endereço de e-mail",
    emailPlaceholder: "nome@empresa.pt",
    submit: "Pedir demonstração",
    submitting: "A enviar...",
    consentPrefix: "Aceito que me contactem sobre este pedido de demonstração e li a ",
    consentLinkText: "política de privacidade",
    consentSuffix: ". Posso retirar o consentimento a qualquer momento.",
    errors: {
      emailRequired: "Indique o seu endereço de e-mail.",
      emailInvalid: "Indique um endereço de e-mail válido, por exemplo nome@exemplo.pt.",
      consentRequired: "Assinale a caixa para confirmar que concorda.",
      generic: "Ocorreu um erro. Tente novamente.",
      rateLimited: "Demasiadas tentativas. Aguarde alguns minutos e tente novamente.",
      unavailable:
        "A lista de espera está temporariamente indisponível. Tente mais tarde.",
      summary: "Corrija o seguinte:",
    },
    successTitle: "Pedido recebido",
    successBody: "Obrigado. Respondemos por e-mail para combinar a demonstração.",
  },
  consent: {
    regionLabel: "Preferências de cookies",
    title: "As suas escolhas de privacidade",
    body: "Gostaríamos de usar ferramentas de análise para perceber como o sítio é utilizado e melhorá-lo. Ficam desativadas, a menos que concorde. Pode mudar de ideias a qualquer momento.",
    policyLinkText: "Ler a política de cookies",
    accept: "Aceitar análise",
    reject: "Rejeitar análise",
    settings: "Definições de cookies",
  },
  footer: {
    blurb:
      "O {name} lê plantas em PDF vetorial e entrega o mapa de quantidades, com rasto até à folha. Feito em Portugal, em euros.",
    legalTitle: "Legal",
    contactTitle: "Contacto",
    copyright: "© {year} {company} · Todos os direitos reservados.",
    complaintsBook: "Livro de Reclamações",
    complaintsBookHint: "Livro de Reclamações eletrónico oficial",
    companyDetails: "Dados da empresa",
    vatLabel: "IVA",
    followTitle: "Siga-nos",
    withdraw: "Cancelar contrato (livre resolução)",
  },
  withdrawal: {
    metaDescription:
      "Exerça em linha o direito de livre resolução de um contrato celebrado como consumidor, no prazo de 14 dias e sem indicar o motivo.",
    title: "Cancelar contrato (livre resolução)",
    intro:
      "Se comprou o {name} como consumidor, pode resolver o contrato no prazo de 14 dias, sem indicar o motivo. Preencha este formulário para nos comunicar a sua decisão: não precisa de escrever um e-mail.",
    policyPrefix: "As condições e as exceções estão explicadas na nossa ",
    policyLinkText: "política de livre resolução",
    policySuffix: ".",
    nameLabel: "O seu nome",
    emailLabel: "Endereço de e-mail para o aviso de receção",
    referenceLabel: "Referência da encomenda ou do contrato",
    referenceHint:
      "Por exemplo, o número da encomenda ou da fatura que consta do e-mail de confirmação.",
    messageLabel: "Mensagem (opcional)",
    messageHint: "Não tem de indicar o motivo.",
    submit: "Confirmar livre resolução",
    submitting: "A enviar...",
    errors: {
      nameRequired: "Indique o seu nome.",
      emailRequired: "Indique o seu endereço de e-mail.",
      emailInvalid: "Indique um endereço de e-mail válido, por exemplo nome@exemplo.pt.",
      referenceRequired: "Indique a referência da encomenda ou do contrato.",
      tooLong: "Este texto é demasiado longo. Reduza-o, por favor.",
      generic: "Ocorreu um erro. Tente novamente.",
      rateLimited: "Demasiadas tentativas. Aguarde alguns minutos e tente novamente.",
      unavailable: "O formulário de livre resolução está temporariamente indisponível.",
      delivery:
        "Não foi possível registar a sua declaração. Envie-a, por favor, por e-mail para {email}. O seu direito de livre resolução não é afetado.",
      summary: "Corrija o seguinte:",
    },
    successTitle: "A sua livre resolução foi recebida",
    successBody: "Recebemos a sua declaração de livre resolução em {timestamp}.",
    successReference: "Referência do contrato: {reference}",
    successAck:
      "Será enviado um aviso de receção por e-mail para {email}. Guarde-o como prova.",
    email: {
      ackSubject: "{company}: recebemos a sua livre resolução ({reference})",
      ackBody:
        "Olá {name},\n\nConfirmamos que recebemos, em {timestamp}, a sua declaração de livre resolução do contrato.\n\nReferência do contrato: {reference}\n\nVamos tratar da sua livre resolução e reembolsar os pagamentos que efetuou sem demora injustificada e, o mais tardar, 14 dias após a receção da sua declaração, conforme descrito na nossa política de livre resolução: {policyUrl}\n\nSe não foi o próprio a fazer esta declaração, responda a este e-mail.\n\n{company}",
      notifySubject: "Livre resolução recebida: {reference} ({name})",
      notifyBody:
        "Um consumidor exerceu a livre resolução de um contrato através do sítio.\n\nRecebida em: {timestamp}\nNome: {name}\nE-mail: {email}\nReferência do contrato: {reference}\nMensagem: {message}\n\nVerifique que o aviso de receção foi enviado ao consumidor e reembolse no prazo de 14 dias a contar da data acima.",
    },
  },
  legal: {
    docs: {
      privacy: {
        label: "Política de Privacidade",
        description: "Como recolhemos e tratamos dados pessoais.",
      },
      terms: {
        label: "Termos e Condições",
        description: "As condições aplicáveis à utilização do serviço.",
      },
      cookies: {
        label: "Política de Cookies",
        description: "Que cookies e tecnologias semelhantes utilizamos.",
      },
      withdrawal: {
        label: "Direito de Livre Resolução",
        description: "O seu direito de cancelar uma compra no prazo de 14 dias.",
      },
      "legal-notice": {
        label: "Aviso Legal",
        description: "Quem somos e como nos contactar.",
      },
    },
    homeBreadcrumb: "Início",
    lastUpdated: "Última atualização",
    tableLabel: "Tabela (desliza para o lado em ecrãs pequenos)",
  },
  notFound: {
    title: "Página não encontrada",
    body: "A página que procura não existe ou foi movida.",
    home: "Voltar à página inicial",
  },
};
