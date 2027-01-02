// What a failed bootstrap means (api.me). Only the server saying «this phone has no
// session» ends it; a network hiccup or a busy server is tried again.

import { ApiError } from "@/lib/client/api";

export type BootFailure = "kicked" | "ended" | "lost" | "retry";

export function bootFailure(e: unknown): BootFailure {
  if (!(e instanceof ApiError)) return "retry";
  if (e.code === "kicked") return "kicked";
  if (e.code === "ended") return "ended";
  if (e.code === "auth" || e.code === "not_found") return "lost";
  // 0 = network or timeout; 429 = too many; 5xx = the server.
  return e.status === 0 || e.status === 429 || e.status >= 500 ? "retry" : "lost";
}

export const BOOT_RETRY_MS = [1000, 2000, 4000, 8000, 10_000] as const;
export const bootRetryMs = (attempt: number): number => BOOT_RETRY_MS[Math.min(attempt, BOOT_RETRY_MS.length - 1)];

/** Only a clear word from the server makes this phone forget who it is. */
export function forgetsPlayer(e: unknown): boolean {
  return e instanceof ApiError && (e.code === "auth" || e.code === "not_found" || e.code === "ended");
}
