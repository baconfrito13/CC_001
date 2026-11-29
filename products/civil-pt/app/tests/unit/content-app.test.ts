import { describe, expect, it } from "vitest";
import { accountCopy } from "@/content/app/account";
import { authCopy } from "@/content/app/auth";
import { billingCopy } from "@/content/app/billing";
import { mapCopy } from "@/content/app/map";
import { projectsCopy } from "@/content/app/projects";
import { reviewCopy } from "@/content/app/review";

function flatten(value: unknown, prefix = "", out: Record<string, string> = {}) {
  if (typeof value === "string") out[prefix] = value;
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value))
      flatten(item, prefix ? `${prefix}.${key}` : key, out);
  } else throw new Error(`Unexpected value at ${prefix}`);
  return out;
}

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each([
  ["auth", authCopy],
  ["projects", projectsCopy],
  ["review", reviewCopy],
  ["map", mapCopy],
  ["billing", billingCopy],
  ["account", accountCopy],
] as const)("%s copy (en and pt)", (_name, copy) => {
  const en = flatten(copy.en);
  const pt = flatten(copy.pt);

  it("has the same keys in both languages", () => {
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
  });

  it("has no empty strings", () => {
    for (const [key, value] of [...Object.entries(en), ...Object.entries(pt)]) {
      expect(value.trim().length, key).toBeGreaterThan(0);
    }
  });

  it("uses the same {placeholders} in both languages", () => {
    for (const key of Object.keys(en)) {
      expect(placeholders(pt[key] ?? ""), key).toEqual(placeholders(en[key] ?? ""));
    }
  });
});

describe("the exact messages of the PRD (pt-PT)", () => {
  it("US-01 and US-02 and US-03", () => {
    expect(authCopy.pt.login.invalidEmail).toBe("Introduza um endereço de email válido.");
    expect(authCopy.pt.login.codeExpired).toBe(
      "Este código expirou ou já foi usado. Peça um novo.",
    );
    expect(authCopy.pt.login.tooManyAttempts).toBe(
      "Demasiadas tentativas. Peça um novo código dentro de 15 minutos.",
    );
    expect(projectsCopy.pt.project.rejected).toBe(
      "Só são aceites ficheiros PDF até 50 MB e 40 páginas.",
    );
    expect(projectsCopy.pt.project.interrupted).toBe(
      "O carregamento foi interrompido. Tente de novo.",
    );
    expect(projectsCopy.pt.scale.notDetected).toBe(
      "Escala não detetada. Escolha a escala para continuar.",
    );
    expect(authCopy.pt.confirm.button).toBe("Entrar");
    expect(authCopy.pt.confirm.title).toBe("Confirmar entrada");
  });
});

describe("the exact messages of the PRD for the review (pt-PT)", () => {
  it("US-05: the counter, the trust question with its three answers and the return button", () => {
    expect(reviewCopy.pt.progress).toBe("{confirmed} de {total} confirmados");
    expect(reviewCopy.pt.trust.title).toBe(
      "As quantidades coincidem com o que mediria à mão?",
    );
    expect([
      reviewCopy.pt.trust.yes,
      reviewCopy.pt.trust.almost,
      reviewCopy.pt.trust.no,
    ]).toEqual(["Sim", "Quase", "Não"]);
    expect(reviewCopy.pt.returnCredit.button).toBe("Esta folha não funcionou");
    expect(reviewCopy.pt.returned.badge.toLowerCase()).toBe("sem grupos válidos");
    expect(reviewCopy.pt.table.states.confirmed.toLowerCase()).toBe("confirmado");
    expect(reviewCopy.pt.undo.button).toBe("Anular");
    expect(reviewCopy.pt.table.accept).toBe("Aceitar");
  });
});

describe("the exact messages of the PRD for the quantity map (pt-PT)", () => {
  it("US-06: the two reasons the export is blocked and the names of the two sheets", () => {
    expect(mapCopy.pt.export.nothingAssigned).toBe(
      "Atribua pelo menos uma medição a um artigo.",
    );
    expect(mapCopy.pt.export.missingTitles.replace("{n}", "2")).toBe(
      "Falta a designação em 2 artigos.",
    );
    expect(mapCopy.pt.export.missingTitlesOne).toBe("Falta a designação em 1 artigo.");
    expect(mapCopy.pt.workbook.mapSheet).toBe("Mapa de Quantidades");
    expect(mapCopy.pt.workbook.traceSheet).toBe("Rasto");
    expect([
      mapCopy.pt.workbook.map.article,
      mapCopy.pt.workbook.map.title,
      mapCopy.pt.workbook.map.unit,
      mapCopy.pt.workbook.map.quantity,
    ]).toEqual(["Artigo", "Designação", "Un.", "Quantidade"]);
    expect([
      mapCopy.pt.workbook.trace.article,
      mapCopy.pt.workbook.trace.sheet,
      mapCopy.pt.workbook.trace.group,
      mapCopy.pt.workbook.trace.quantity,
      mapCopy.pt.workbook.trace.state,
    ]).toEqual(["Artigo", "Folha", "Grupo", "Quantidade", "Estado"]);
  });

  it("the Excel names are valid sheet names (at most 31 characters, none of []:*?/\\)", () => {
    for (const locale of ["en", "pt"] as const) {
      for (const name of [
        mapCopy[locale].workbook.mapSheet,
        mapCopy[locale].workbook.traceSheet,
      ]) {
        expect(name.length).toBeLessThanOrEqual(31);
        expect(name).not.toMatch(/[[\]:*?/\\]/);
      }
    }
  });
});

describe("the exact messages of the PRD (pt-PT): billing", () => {
  it("US-08 criteria 5, 8 and 12 and the launch offer", () => {
    expect(billingCopy.pt.account.balance.none).toBe(
      "Não tem folhas disponíveis. Compre um Passe ou escolha um plano para continuar.",
    );
    expect(billingCopy.pt.account.subscription.pastDue).toBe(
      "O pagamento falhou. Atualize o cartão até {date}; o acesso mantém-se até lá.",
    );
    expect(billingCopy.pt.account.balance.frozen).toBe(
      "A conta está suspensa por uma disputa de pagamento. Contacte o apoio.",
    );
    expect(billingCopy.pt.account.balance.lot).toBe("{n} folhas válidas até {date}");
    expect(billingCopy.pt.pricing.founderNotice).toBe(
      "Preço de lançamento: €{price}/mês para as primeiras {slots} empresas",
    );
  });

  it("the no-sheets message is the one the processing page shows (US-08 criterion 5)", () => {
    expect(billingCopy.pt.account.balance.none).toBe(
      projectsCopy.pt.process.refused.noBalance,
    );
    expect(billingCopy.en.account.balance.none).toBe(
      projectsCopy.en.process.refused.noBalance,
    );
  });
});
