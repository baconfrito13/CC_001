import { defineAccountContract } from "../contract/account.contract";
import { defineBillingContract } from "../contract/billing.contract";
import { createSqlHarness, type Harness } from "../contract/harness";
import { defineStoreContract } from "../contract/ledger.contract";
import { defineMapContract } from "../contract/map.contract";
import { defineOpsContract } from "../contract/ops.contract";
import { defineProcessingContract } from "../contract/processing.contract";
import { defineReviewContract } from "../contract/review.contract";
import { defineWorkspaceContract } from "../contract/workspace.contract";
import { createPgDatabase } from "../support/pg";

// The very same scenarios as memory.test.ts and sql.test.ts, on a real Postgres with a pool of
// real connections: here "parallel" means parallel.
defineStoreContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineWorkspaceContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineProcessingContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineReviewContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineMapContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineBillingContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineAccountContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});

defineOpsContract("real Postgres", async (): Promise<Harness> => {
  const database = await createPgDatabase();
  const harness = await createSqlHarness(database.pool);
  return {
    ...harness,
    label: "postgres",
    async close() {
      await database.close();
    },
  };
});
