import { defineAccountContract } from "./account.contract";
import { defineBillingContract } from "./billing.contract";
import { createSqlHarness } from "./harness";
import { defineStoreContract } from "./ledger.contract";
import { defineMapContract } from "./map.contract";
import { defineOpsContract } from "./ops.contract";
import { defineProcessingContract } from "./processing.contract";
import { defineReviewContract } from "./review.contract";
import { defineWorkspaceContract } from "./workspace.contract";

defineStoreContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineWorkspaceContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineProcessingContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineReviewContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineMapContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineBillingContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineAccountContract("sql (supabase migration on PGlite)", () => createSqlHarness());
defineOpsContract("sql (supabase migration on PGlite)", () => createSqlHarness());
