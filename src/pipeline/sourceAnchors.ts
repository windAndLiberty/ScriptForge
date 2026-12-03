import type { Episode, QualityGateIssue, QualityGateReport, ScriptScene } from "../domain";

export interface SourceSpan {
  chapterId: string;
  startParagraph: number;
  endParagraph: number;
}

export function sceneHasSourceAnchor(scene: { sourceSpans?: SourceSpan[] }) {
  return Boolean(
    scene.sourceSpans?.some(
      (span) =>
        span.chapterId.trim() &&
        Number.isInteger(span.startParagraph) &&
        Number.isInteger(span.endParagraph) &&
        span.endParagraph >= span.startParagraph,
    ),
  );
}

export function sourceAnchorIssues(episodes: Episode[]): QualityGateIssue[] {
  const issues: QualityGateIssue[] = [];
  for (const episode of episodes) {
    episode.scenes.forEach((scene, index) => {
      if (sceneHasSourceAnchor(scene)) return;
      issues.push({
        id: `source-anchor-${episode.number}-${index + 1}`,
        severity: "major",
        category: "source_fidelity",
        episodeNumbers: [episode.number],
        evidence: `${scene.id || `episode-${episode.number}-scene-${index + 1}`} 缺少原文锚点`,
        repairInstruction: "为该场补上章节与段落范围",
        status: "open",
      });
    });
  }
  return issues;
}

export function applySourceAnchorGate(
  report: QualityGateReport | undefined,
  episodes: Episode[],
  options?: { exemptEpisodeNumbers?: number[] },
): QualityGateReport | undefined {
  const exempt = new Set(options?.exemptEpisodeNumbers ?? []);
  const issues = sourceAnchorIssues(
    episodes.filter((episode) => !exempt.has(episode.number)),
  );
  if (!report || !issues.length) return report;
  const merged = [...report.issues, ...issues];
  const openIssueCount = merged.filter((issue) => issue.status === "open").length;
  return {
    ...report,
    status: "needs_review",
    openIssueCount,
    issues: merged,
  };
}

export function scrollTargetForScene(scene: ScriptScene | { sourceSpans?: SourceSpan[] }) {
  const span = scene.sourceSpans?.find((item) => item.chapterId.trim());
  if (!span) return null;
  return {
    chapterId: span.chapterId,
    startParagraph: span.startParagraph,
    endParagraph: span.endParagraph,
    label: "缺少原文锚点" as const,
  };
}
