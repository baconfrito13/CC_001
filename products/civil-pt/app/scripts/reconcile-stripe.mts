/**
 * `npm run reconcile-stripe -- [--dias 7] [--aplicar]`
 *
 * Compare the events Stripe sent in the last days with the ones we handled, and (with
 * `--aplicar`) handle the missing ones, oldest first (runbook «Reconciliar com a Stripe»).
 * Stripe only keeps events for 30 days, so `--dias` goes up to 30. Handling is idempotent: running
 * it twice does nothing the second time. Needs the production environment.
 */
import { getBilling } from "../src/lib/billing/context.ts";
import { envelopeSchema } from "../src/lib/billing/stripe-schemas.ts";
import { HANDLED_EVENT_TYPES } from "../src/lib/billing/webhook.ts";
import { errorCode } from "../src/lib/core/logger.ts";
import { getDataStore } from "../src/lib/data/index.ts";
import { getEnv } from "../src/lib/env.ts";
import { planReconciliation, replayMissing } from "../src/lib/ops/reconcile.ts";
import { createStripe } from "../src/lib/stripe.ts";

const daysAt = process.argv.indexOf("--dias");
const days = daysAt === -1 ? 7 : Number(process.argv[daysAt + 1]);
const apply = process.argv.includes("--aplicar");
if (!Number.isInteger(days) || days < 1 || days > 30) {
  console.error(
    "--dias tem de ser um número inteiro de 1 a 30 (a Stripe só guarda eventos 30 dias).",
  );
  process.exit(2);
}

const env = getEnv();
const stripe = createStripe(env);
const store = await getDataStore();
if (!stripe || env.PAYMENTS_ADAPTER !== "stripe" || store.name !== "supabase") {
  console.error(
    "Precisa de PAYMENTS_ADAPTER=stripe, STRIPE_SECRET_KEY e DATA_ADAPTER=supabase. Carregue o ambiente de produção primeiro.",
  );
  process.exit(2);
}

const since = Math.floor(Date.now() / 1000) - days * 86_400;
const refs: { id: string; type: string; created: number }[] = [];
for await (const event of stripe.events.list({
  created: { gte: since },
  types: [...HANDLED_EVENT_TYPES],
  limit: 100,
})) {
  refs.push({ id: event.id, type: event.type, created: event.created });
}

const handled = new Set<string>();
for (let at = 0; at < refs.length; at += 500) {
  const ids = refs.slice(at, at + 500).map((ref) => ref.id);
  for (const id of await store.billing.handledEvents({ eventIds: ids })) handled.add(id);
}
const plan = planReconciliation(refs, handled);
console.log(
  `Eventos da Stripe nos últimos ${days} dias: ${plan.considered}. Tratados: ${plan.handled}. Em falta: ${plan.missing.length}.`,
);
for (const [type, count] of Object.entries(plan.missingByType))
  console.log(`  em falta: ${type} × ${count}`);

if (plan.missing.length === 0) {
  console.log("Os livros e a Stripe estão de acordo.");
  process.exit(0);
}
if (!apply) {
  console.log("Nada foi alterado. Repita com --aplicar para tratar os eventos em falta.");
  process.exit(1);
}

const { processor } = await getBilling();
const report = await replayMissing(
  plan,
  async (id) => {
    const event = await stripe.events.retrieve(id);
    return processor.handle(envelopeSchema.parse(JSON.parse(JSON.stringify(event))));
  },
  errorCode,
);
console.log(
  `Tratados: ${report.counts.handled}. Já tratados: ${report.counts.duplicate}. Ignorados: ${report.counts.ignored}. Falharam: ${report.counts.failed}.`,
);
for (const failure of report.failures)
  console.log(`  falhou ${failure.id}: ${failure.code}`);
process.exit(report.counts.failed === 0 ? 0 : 1);
