import type { Episode } from "../domain";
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
}): RunEstimate {
  const episodeCount = Math.max(0, Math.floor(input.episodeCount));
  const episodes = Array.from({ length: episodeCount }, (_, index) => ({
    number: index + 1,
  })) as Episode[];
  const windowCount = buildEpisodeAuditWindows(episodes).length;
  const requestCount =
    Math.max(0, input.uncachedChapterGroups) +
    2 +
    2 +
    episodeCount * 3 +
    windowCount;
  return {
    chapterGroupCount: input.chapterGroupCount,
    uncachedChapterGroups: input.uncachedChapterGroups,
    episodeCount,
    windowCount,
    requestCount,
    label: "估算，按请求上限，不是账单",
  };
}
