import { defineAccountContract } from "./account.contract";
import { defineBillingContract } from "./billing.contract";
import { createMemoryHarness } from "./harness";
import { defineStoreContract } from "./ledger.contract";
import { defineMapContract } from "./map.contract";
import { defineOpsContract } from "./ops.contract";
import { defineProcessingContract } from "./processing.contract";
import { defineReviewContract } from "./review.contract";
import { defineWorkspaceContract } from "./workspace.contract";

defineStoreContract("memory", async () => createMemoryHarness());
defineWorkspaceContract("memory", async () => createMemoryHarness());
defineProcessingContract("memory", async () => createMemoryHarness());
defineReviewContract("memory", async () => createMemoryHarness());
defineMapContract("memory", async () => createMemoryHarness());
defineBillingContract("memory", async () => createMemoryHarness());
defineAccountContract("memory", async () => createMemoryHarness());
defineOpsContract("memory", async () => createMemoryHarness());
