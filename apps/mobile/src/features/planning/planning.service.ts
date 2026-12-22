import { apiRequest } from "../../api/api-client";
import type { IntegratedPlanning } from "./planning.types";

/**
 * Returns the integrated financial plan (VF-GOALS-PLANNING-002C3).
 *
 * Read-only and advisory: GET /api/v1/goals/integrated-planning joins the recorded
 * history, the future obligations and the Goal installments. It writes nothing, so it
 * is safe to repeat. Every figure is the backend's; the app never recalculates it.
 *
 * Parameters:
 * - signal: optional AbortSignal, so the query can be cancelled.
 */
export async function getIntegratedPlanning(signal?: AbortSignal): Promise<IntegratedPlanning> {
  return apiRequest<IntegratedPlanning>("/api/v1/goals/integrated-planning", { signal });
}
