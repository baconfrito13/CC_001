import type { Locale } from "@/config/site";

/**
 * Copy of the account's own data (slice S-08): the sample project (US-11), exporting the data and
 * erasing the account (US-15), and the email that says the account is gone. pt is European
 * Portuguese; `Record<Locale, AccountCopy>` makes a missing key a type error and
 * tests/unit/content-app.test.ts compares keys and placeholders.
 */

export interface AccountCopy {
  sample: {
    /** The name of the sample project: it is a real project of the account, deleted like any. */
    projectName: string;
    /** The file name shown for the sample sheet's PDF. */
    fileName: string;
    heading: string;
    text: string;
    open: string;
    opening: string;
    /** Shown on the project page of the sample, so nobody mistakes it for their own plan. */
    badge: string;
    errors: { generic: string; rateLimited: string };
  };
  data: {
    title: string;
    intro: string;
    export: {
      title: string;
      text: string;
      button: string;
      working: string;
      done: string;
      fileName: string;
      errors: { generic: string; rateLimited: string };
    };
    erase: {
      title: string;
      /** What is erased and what is not. */
      text: string;
      /** The consequences, one line each. */
      consequences: string[];
      /** "{email}" is the account's email: the person types it to confirm. */
      confirmLabel: string;
      confirmHint: string;
      button: string;
      working: string;
      /** "{email}" is where the confirmation was sent. */
      done: string;
      home: string;
      errors: {
        generic: string;
        mismatch: string;
        rateLimited: string;
        frozen: string;
        provider: string;
      };
    };
  };
  email: {
    subject: string;
    /** "{name}" the product, "{support}" the support address. */
    body: string;
    kept: string;
    help: string;
  };
}

export const accountCopy: Record<Locale, AccountCopy> = {
  pt: {
    sample: {
      projectName: "Projeto de exemplo",
      fileName: "planta-exemplo.pdf",
      heading: "Quer ver como funciona antes de carregar uma planta?",
      text: "Abra um projeto de exemplo já medido: uma folha sintética com 8 grupos para rever, atribuir ao mapa de quantidades e exportar para Excel. Não gasta nenhuma folha da sua conta.",
      open: "Abrir projeto de exemplo",
      opening: "A abrir o exemplo…",
      badge: "Projeto de exemplo (planta sintética, não gasta folhas)",
      errors: {
        generic: "Não foi possível abrir o exemplo. Tente novamente.",
        rateLimited: "Pediu o exemplo muitas vezes. Tente novamente daqui a pouco.",
      },
    },
    data: {
      title: "Os seus dados",
      intro:
        "Pode levar uma cópia de tudo o que guardámos sobre si, ou apagar a conta, quando quiser.",
      export: {
        title: "Exportar os meus dados",
        text: "Recebe um ficheiro JSON com os seus projetos, folhas, grupos medidos, linhas do mapa de quantidades, folhas disponíveis e compras. Os PDF originais ficam com uma ligação de descarga válida durante 10 minutos.",
        button: "Exportar os meus dados",
        working: "A preparar a exportação…",
        done: "Exportação descarregada.",
        fileName: "rastoplan-dados.json",
        errors: {
          generic: "Não foi possível exportar os dados. Tente novamente.",
          rateLimited: "Pediu a exportação muitas vezes. Tente novamente daqui a pouco.",
        },
      },
      erase: {
        title: "Apagar a conta",
        text: "Apagar a conta remove os seus projetos, os PDF carregados e todos os dados associados. Não há maneira de os recuperar.",
        consequences: [
          "A subscrição ativa, se existir, é cancelada de imediato.",
          "As folhas ainda por usar perdem-se.",
          "As faturas e os registos de pagamento ficam guardados pelo prazo que a lei fiscal exige, sem o ligar a si.",
        ],
        confirmLabel: "Escreva {email} para confirmar",
        confirmHint: "É o endereço com que entra na conta.",
        button: "Apagar a conta para sempre",
        working: "A apagar a conta…",
        done: "A sua conta foi apagada. Enviámos um email de confirmação para {email}.",
        home: "Voltar ao início",
        errors: {
          generic: "Não foi possível apagar a conta. Tente novamente.",
          mismatch: "O email não coincide com o da conta.",
          rateLimited: "Tentou demasiadas vezes. Tente novamente daqui a pouco.",
          frozen:
            "A conta está suspensa por uma disputa de pagamento e não pode ser apagada até ser resolvida. Contacte o apoio.",
          provider:
            "Não conseguimos cancelar a subscrição neste momento. Nada foi apagado; tente novamente daqui a pouco.",
        },
      },
    },
    email: {
      subject: "A sua conta {name} foi apagada",
      body: "Olá,\n\nConfirmamos que a sua conta {name} foi apagada: os projetos, os PDF carregados e os dados associados foram removidos e a subscrição, se existia, foi cancelada.",
      kept: "As cópias de segurança da base de dados expiram em 7 dias. As faturas e os registos de pagamento ficam guardados pelo prazo da lei fiscal, sem ligação a si.",
      help: "Se não foi você, ou precisa de ajuda, escreva para {support}.",
    },
  },
  en: {
    sample: {
      projectName: "Sample project",
      fileName: "sample-plan.pdf",
      heading: "Want to see how it works before uploading a plan?",
      text: "Open a sample project that is already measured: a synthetic sheet with 8 groups to review, assign to the quantity map and export to Excel. It does not use any of your sheets.",
      open: "Open the sample project",
      opening: "Opening the sample…",
      badge: "Sample project (synthetic plan, uses no sheets)",
      errors: {
        generic: "The sample could not be opened. Please try again.",
        rateLimited: "You asked for the sample too many times. Please try again shortly.",
      },
    },
    data: {
      title: "Your data",
      intro:
        "You can take a copy of everything we keep about you, or delete the account, whenever you want.",
      export: {
        title: "Export my data",
        text: "You get a JSON file with your projects, sheets, measured groups, quantity map lines, available sheets and purchases. The original PDFs come with a download link that is valid for 10 minutes.",
        button: "Export my data",
        working: "Preparing the export…",
        done: "Export downloaded.",
        fileName: "rastoplan-data.json",
        errors: {
          generic: "The data could not be exported. Please try again.",
          rateLimited:
            "You asked for the export too many times. Please try again shortly.",
        },
      },
      erase: {
        title: "Delete the account",
        text: "Deleting the account removes your projects, the PDFs you uploaded and all the data tied to them. There is no way to get them back.",
        consequences: [
          "An active subscription, if you have one, is cancelled immediately.",
          "Sheets you have not used yet are lost.",
          "Invoices and payment records are kept for as long as tax law requires, with no link to you.",
        ],
        confirmLabel: "Type {email} to confirm",
        confirmHint: "It is the address you sign in with.",
        button: "Delete the account for good",
        working: "Deleting the account…",
        done: "Your account was deleted. We sent a confirmation email to {email}.",
        home: "Back to the home page",
        errors: {
          generic: "The account could not be deleted. Please try again.",
          mismatch: "The email does not match the account's.",
          rateLimited: "You tried too many times. Please try again shortly.",
          frozen:
            "The account is suspended because of a payment dispute and cannot be deleted until it is settled. Please contact support.",
          provider:
            "We could not cancel the subscription right now. Nothing was deleted; please try again shortly.",
        },
      },
    },
    email: {
      subject: "Your {name} account was deleted",
      body: "Hello,\n\nWe confirm that your {name} account was deleted: the projects, the PDFs you uploaded and the data tied to them were removed, and the subscription, if there was one, was cancelled.",
      kept: "Database backups expire within 7 days. Invoices and payment records are kept for as long as tax law requires, with no link to you.",
      help: "If this was not you, or you need help, write to {support}.",
    },
  },
};
