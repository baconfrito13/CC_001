import "server-only";
import { z } from "zod";
import { getReviewService } from "./context";
import type { ReviewView } from "./dto";

/**
 * What the review page reads. The query carries the user: a sheet that is not theirs is the same
 * as one that does not exist (the page answers 404 either way, US-02 criterion 6).
 */
export async function loadReviewView(
  userId: string,
  sheetId: string,
): Promise<ReviewView | null> {
  if (!z.uuid().safeParse(sheetId).success) return null;
  return (await getReviewService()).view({ userId, sheetId });
}
