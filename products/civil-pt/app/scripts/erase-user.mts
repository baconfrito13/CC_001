/**
 * `npm run erase-user -- --user <id> --email <address> [--ensaio]`
 *
 * Erase an account on request (runbook «Apagar uma conta a pedido», docs/runbooks). Runs with the
 * production environment (`SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, ...): see the runbook
 * for how to load it. `--ensaio` (dry run) says what would go without touching anything.
 */
import { getAccountService } from "../src/lib/account/context.ts";
import { getDataStore } from "../src/lib/data/index.ts";
import { eraseByOperator } from "../src/lib/ops/erase.ts";

function option(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

const userId = option("--user");
const email = option("--email");
const dryRun = process.argv.includes("--ensaio");

if (!userId || !email) {
  console.error(
    "Uso: npm run erase-user -- --user <id da conta> --email <email do pedido> [--ensaio]",
  );
  process.exit(2);
}

const store = await getDataStore();
if (store.name !== "supabase") {
  console.error(
    "Esta ferramenta só faz sentido com DATA_ADAPTER=supabase (a base de dados real). Carregue o ambiente de produção primeiro.",
  );
  process.exit(2);
}

const result = await eraseByOperator(
  { store, service: await getAccountService() },
  { userId, email, dryRun },
);
console.log(result.message);
process.exit(result.status === "erased" || result.status === "dry_run" ? 0 : 1);
