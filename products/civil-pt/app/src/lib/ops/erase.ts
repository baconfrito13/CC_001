import type { AccountService } from "@/lib/account/service";
import type { DataStore } from "@/lib/data/types";

/**
 * Erasing an account by hand (`npm run erase-user`, runbook «Apagar uma conta a pedido»): for the
 * person who asked by email and cannot or will not use the button, within the legal month. It is
 * the same code as the button (the subscription is cancelled first, then the files, then the
 * rows, then the confirmation email) with two differences: the operator names the account by its
 * id AND the email the person wrote from, and the two must agree; and a dry run says what would
 * go without touching anything.
 */

export type EraseStatus =
  | "erased"
  | "dry_run"
  | "not_found"
  | "email_mismatch"
  | "frozen"
  | "provider_unavailable"
  | "rate_limited";

export interface EraseResult {
  status: EraseStatus;
  /** One line for the operator (pt-PT). Never contains the email or the id. */
  message: string;
}

export interface EraseDeps {
  store: DataStore;
  service: Pick<AccountService, "deleteAccount">;
}

const sameEmail = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export async function eraseByOperator(
  deps: EraseDeps,
  input: { userId: string; email: string; dryRun: boolean },
): Promise<EraseResult> {
  const contact = await deps.store.billing.contact({ userId: input.userId });
  if (!contact) {
    return {
      status: "not_found",
      message: "Não existe nenhuma conta com esse identificador.",
    };
  }
  if (!sameEmail(contact.email, input.email)) {
    return {
      status: "email_mismatch",
      message:
        "O email não coincide com o da conta. Confirme o identificador e o email do pedido antes de apagar.",
    };
  }

  if (input.dryRun) {
    const projects = await deps.store.workspace.listProjects({ userId: input.userId });
    const { subscription } = await deps.store.billing.overview({
      userId: input.userId,
      limit: 0,
    });
    const balance = await deps.store.ledger.balance({
      userId: input.userId,
      now: new Date(),
    });
    const sheets = projects.reduce((sum, project) => sum + project.sheetCount, 0);
    const subscribed = subscription !== null && subscription.status !== "canceled";
    return {
      status: "dry_run",
      message: [
        `Ensaio: seria apagada a conta com ${projects.length} projeto(s) e ${sheets} folha(s).`,
        subscribed
          ? "Tem uma subscrição ativa: seria cancelada na Stripe antes de apagar."
          : "Não tem subscrição ativa.",
        balance.frozen
          ? "ATENÇÃO: tem uma disputa de pagamento aberta; o apagamento seria recusado."
          : `Folhas ainda utilizáveis que se perdem: ${balance.available}.`,
        "Nada foi apagado. Repita sem --ensaio para apagar.",
      ].join(" "),
    };
  }

  const result = await deps.service.deleteAccount({
    userId: input.userId,
    email: contact.email,
    locale: contact.locale,
    confirmEmail: input.email,
  });
  if (result.ok) {
    return {
      status: "erased",
      message:
        "Conta apagada: dados, ficheiros e subscrição removidos, email de confirmação enviado. Registe a data do pedido e a data do apagamento no registo de pedidos de privacidade.",
    };
  }
  switch (result.reason) {
    case "frozen":
      return {
        status: "frozen",
        message:
          "A conta tem uma disputa de pagamento aberta e não pode ser apagada até ser resolvida (runbook «Disputa de pagamento»). Responda ao cliente dentro do prazo legal a explicar o motivo.",
      };
    case "provider_unavailable":
      return {
        status: "provider_unavailable",
        message:
          "Não foi possível cancelar a subscrição na Stripe. Nada foi apagado; repita daqui a pouco.",
      };
    case "rate_limited":
      return {
        status: "rate_limited",
        message: "Demasiadas tentativas numa hora. Repita daqui a pouco.",
      };
    case "not_found":
      return { status: "not_found", message: "A conta já não existe." };
    case "email_mismatch":
      return {
        status: "email_mismatch",
        message: "O email não coincide com o da conta.",
      };
  }
}
