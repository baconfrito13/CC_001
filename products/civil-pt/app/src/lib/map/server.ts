import "server-only";
import { z } from "zod";
import { getMapService } from "./context";
import type { MapView } from "./service";

/**
 * What the map page reads. The query carries the user: a project that is not theirs is the same
 * as one that does not exist (the page answers 404 either way, US-02 criterion 6).
 */
export async function loadMapView(
  userId: string,
  projectId: string,
): Promise<MapView | null> {
  if (!z.uuid().safeParse(projectId).success) return null;
  return (await getMapService()).view({ userId, projectId });
}
