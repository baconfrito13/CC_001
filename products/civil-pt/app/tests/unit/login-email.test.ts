import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  loginSubject,
  renderLoginEmail,
  supabaseLoginTemplate,
  supabaseSubjects,
} from "@/emails/login";

const TEMPLATE = path.join(import.meta.dirname, "../../supabase/templates/login.html");
const link =
  "https://rastoplan.test/pt/auth/confirm?token_hash=abc123&type=email&next=%2Fpt%2Fapp";

describe("the sign-in email (US-01.1)", () => {
  it("carries the 6-digit code and the link, in plain text and in HTML", () => {
    const email = renderLoginEmail({ locale: "pt", code: "042917", link });
    expect(email.subject).toBe("O seu código de entrada no Rastoplan: 042917");
    expect(email.text).toContain("    042917\n");
    expect(email.text).toContain(link);
    expect(email.html).toContain("042917");
    expect(email.html).toContain('lang="pt-PT"');
    // in HTML the `&` of the address is escaped, so the link survives any parser
    expect(email.html).toContain("token_hash=abc123&amp;type=email&amp;next=%2Fpt%2Fapp");
    expect(email.html).not.toContain("token_hash=abc123&type=email");
  });

  it("is written in English for the English interface", () => {
    const email = renderLoginEmail({
      locale: "en",
      code: "123456",
      link: link.replace("/pt/", "/en/"),
    });
    expect(email.subject).toBe("Your Rastoplan sign-in code: 123456");
    expect(email.text).toContain("Your code to sign in to Rastoplan is:");
    expect(email.html).toContain('lang="en"');
  });

  it("states that the code lasts 10 minutes and works once, and what to do if it was not asked for", () => {
    const text = renderLoginEmail({ locale: "pt", code: "111111", link }).text;
    expect(text).toContain("10 minutos");
    expect(text).toContain("uma vez");
    expect(text).toContain("Se não pediu este código");
    expect(loginSubject("en", "000000")).toContain("000000");
  });

  it("never lets a hostile address or code break out of the HTML", () => {
    const html = renderLoginEmail({
      locale: "pt",
      code: "123456",
      link: 'https://x.test/"><script>alert(1)</script>',
    }).html;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("the Supabase template (founder task E)", () => {
  const template = supabaseLoginTemplate();

  it("uses Supabase's variables for the code and the link, never a fixed value", () => {
    expect(template).toContain("{{ .Token }}");
    expect(template).toContain(
      "{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=email",
    );
    expect(template).not.toMatch(/\b\d{6}\b/);
  });

  it("holds both languages, chosen by the locale the app stores with the account", () => {
    expect(template).toContain('{{ if eq (index .Data "locale") "en" }}');
    expect(template).toContain("{{ else }}");
    expect(template.match(/<html /g)).toHaveLength(2);
    expect(template).toContain('lang="en"');
    expect(template).toContain('lang="pt-PT"');
    // balanced Go template actions
    const opens = (template.match(/\{\{ if /g) ?? []).length;
    const ends = (template.match(/\{\{ end \}\}/g) ?? []).length;
    expect(opens).toBe(ends);
  });

  it("gives the subjects to type into the dashboard", () => {
    expect(supabaseSubjects()).toEqual({
      pt: "O seu código de entrada no Rastoplan: {{ .Token }}",
      en: "Your Rastoplan sign-in code: {{ .Token }}",
    });
  });

  it("is the committed file supabase/templates/login.html (npm run emails regenerates it)", () => {
    if (process.env.UPDATE_TEMPLATES === "1") writeFileSync(TEMPLATE, template);
    expect(existsSync(TEMPLATE)).toBe(true);
    expect(readFileSync(TEMPLATE, "utf8")).toBe(template);
  });
});
