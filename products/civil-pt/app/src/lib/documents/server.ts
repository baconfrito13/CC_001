import "server-only";
import { z } from "zod";
import { getDataStore } from "@/lib/data";
import type { ProjectRecord, ProjectSummary } from "@/lib/data/types";
import { getDocumentsService } from "./context";
import { type PublicDocument, toPublicDocument } from "./dto";

/** What the pages of the signed-in area read. Every query carries the user: nobody else's rows. */

export async function loadProjectList(userId: string): Promise<ProjectSummary[]> {
  const store = await getDataStore();
  return store.workspace.listProjects({ userId });
}

export interface ProjectView {
  project: ProjectRecord;
  documents: PublicDocument[];
  /** An upload of this project never finished and was cleaned up just now (US-02 criterion 4). */
  interrupted: boolean;
}

/**
 * A project and its finished documents, or null when it does not exist or is not the user's
 * (the page answers 404 either way, US-02 criterion 6). Uploads that never finished and are
 * older than the 10 minute window are removed here, and reported once.
 */
export async function loadProjectView(
  userId: string,
  projectId: string,
): Promise<ProjectView | null> {
  if (!z.uuid().safeParse(projectId).success) return null;
  const store = await getDataStore();
  const project = await store.workspace.getProject({ userId, projectId });
  if (!project) return null;

  const reaped = await (await getDocumentsService()).reapInterrupted({
    userId,
    projectId,
  });
  const documents = await store.workspace.listDocuments({ userId, projectId });
  return {
    project,
    documents: documents.filter((d) => d.status === "ready").map(toPublicDocument),
    interrupted: reaped > 0,
  };
}
