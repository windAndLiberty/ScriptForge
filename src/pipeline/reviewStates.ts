export type EpisodeReviewState =
  | "draft"
  | "author_accepted"
  | "doctor_noted"
  | "producer_approved";

const ORDER: EpisodeReviewState[] = [
  "draft",
  "author_accepted",
  "doctor_noted",
  "producer_approved",
];

export interface EpisodeReviewFile {
  episodes: Record<string, { state: EpisodeReviewState }>;
}

export function emptyEpisodeReviews(): EpisodeReviewFile {
  return { episodes: {} };
}

export function transitionEpisodeReview(
  current: EpisodeReviewState,
  next: EpisodeReviewState,
): EpisodeReviewState {
  if (next === current) return current;
  if (next === "draft") return "draft";
  const from = ORDER.indexOf(current);
  const to = ORDER.indexOf(next);
  if (to === from + 1) return next;
  throw new Error(`不能从 ${current} 迁到 ${next}`);
}

export function isDeliveryComplete(input: {
  qualityPassed: boolean;
  gateStatus?: "passed" | "needs_review";
  openBlockerOrMajor?: boolean;
  reviewState?: EpisodeReviewState;
}) {
  if (input.gateStatus === "needs_review") return false;
  if (input.openBlockerOrMajor) return false;
  return input.qualityPassed;
}

export function openVolumeProject(input: {
  previousSnapshotId?: string;
  snapshotPresent: boolean;
}) {
  if (!input.previousSnapshotId) return { opened: true as const, warning: "" };
  if (!input.snapshotPresent) {
    return { opened: true as const, warning: "缺少上一卷快照" };
  }
  return { opened: true as const, warning: "" };
}
