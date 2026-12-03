import type { Episode } from "../domain";
import { outputTokenLimitForStage } from "./modelRouter";
import { buildEpisodeAuditWindows } from "./qualityGate";

export type LedgerStage =
  | "extract"
  | "bible"
  | "plan"
  | "draft"
  | "audit"
  | "repair";

export interface LedgerEntry {
  stage: LedgerStage;
  inputHash: string;
  promptVersion: string;
  modelName: string;
  requestCount: number;
  outputTokens: number | null;
  durationMs: number;
  cacheHit: boolean;
}

export interface RunLedger {
  id: string;
  entries: LedgerEntry[];
}

export interface RunEstimate {
  chapterGroupCount: number;
  uncachedChapterGroups: number;
  episodeCount: number;
  windowCount: number;
  requestCount: number;
  outputTokenLimit: number;
  namesLocked: boolean;
  label: "估算，按请求上限，不是账单";
}

export interface AnalysisCache {
  entries: Record<string, unknown>;
}

export class RunCancelledError extends Error {
  constructor() {
    super("已取消本次运行");
    this.name = "RunCancelledError";
  }
}

export function emptyAnalysisCache(): AnalysisCache {
  return { entries: {} };
}

export async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function analysisCacheKey(input: {
  input: string;
  promptVersion: string;
  modelName: string;
}) {
  return sha256Hex(
    `${input.input}\n${input.promptVersion}\n${input.modelName}`,
  );
}

export function readAnalysisCache<T>(cache: AnalysisCache, key: string) {
  return cache.entries[key] as T | undefined;
}

export function writeAnalysisCache(
  cache: AnalysisCache,
  key: string,
  value: unknown,
): AnalysisCache {
  return { entries: { ...cache.entries, [key]: value } };
}

export function estimateOnlineRequests(input: {
  chapterGroupCount: number;
  uncachedChapterGroups: number;
  episodeCount: number;
  namesLocked?: boolean;
}): RunEstimate {
  const episodeCount = Math.max(0, Math.floor(input.episodeCount));
  const uncachedChapterGroups = Math.max(0, Math.floor(input.uncachedChapterGroups));
  const namesLocked = input.namesLocked !== false;
  const episodes = Array.from({ length: episodeCount }, (_, index) => ({
    number: index + 1,
  })) as Episode[];
  const windowCount = buildEpisodeAuditWindows(episodes).length;
  const naming = namesLocked ? 0 : 1;
  const tail = episodeCount > 0 ? episodeCount * 2 + windowCount : 0;
  const requestCount =
    naming +
    uncachedChapterGroups +
    2 +
    2 +
    episodeCount +
    episodeCount * 6 +
    windowCount +
    tail;
  const draftCycle =
    outputTokenLimitForStage("episode_draft") +
    outputTokenLimitForStage("episode_semantic_audit") +
    outputTokenLimitForStage("episode_repair") +
    outputTokenLimitForStage("episode_semantic_audit") +
    outputTokenLimitForStage("episode_repair") +
    outputTokenLimitForStage("episode_semantic_audit");
  const outputTokenLimit =
    naming * outputTokenLimitForStage("character_naming") +
    uncachedChapterGroups * outputTokenLimitForStage("chapter_analysis") +
    2 * outputTokenLimitForStage("story_bible") +
    2 * outputTokenLimitForStage("episode_outline") +
    episodeCount * outputTokenLimitForStage("episode_hook") +
    episodeCount * draftCycle +
    windowCount * outputTokenLimitForStage("series_quality_audit") +
    (episodeCount > 0
      ? episodeCount *
          (outputTokenLimitForStage("series_quality_repair") +
            outputTokenLimitForStage("episode_semantic_audit")) +
        windowCount * outputTokenLimitForStage("series_quality_audit")
      : 0);
  return {
    chapterGroupCount: input.chapterGroupCount,
    uncachedChapterGroups,
    episodeCount,
    windowCount,
    requestCount,
    outputTokenLimit,
    namesLocked,
    label: "估算，按请求上限，不是账单",
  };
}

export function providerUsageNote(
  entries: Array<{ outputTokens: number | null; requestCount: number; cacheHit?: boolean }>,
) {
  const missing = entries.some(
    (entry) => entry.requestCount > 0 && !entry.cacheHit && entry.outputTokens == null,
  );
  return missing ? "供应商未返回用量" : "";
}

export function sumLedgerRequests(entries: Array<{ requestCount: number }>) {
  return entries.reduce((total, entry) => total + entry.requestCount, 0);
}

export function projectPhaseAfterRunError(error: unknown): "failed" | "unchanged" {
  if (error instanceof RunCancelledError) return "unchanged";
  if (error instanceof Error && error.name === "RunCancelledError") return "unchanged";
  return "failed";
}
