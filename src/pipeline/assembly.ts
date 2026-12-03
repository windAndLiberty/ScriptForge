import type { Episode } from "../domain";

export interface AssemblyShot {
  id: string;
  number: number;
  status: "missing" | "candidate" | "accepted" | "stale";
  durationSeconds: number;
  bytes?: Uint8Array;
}

export interface EpisodeEditList {
  episodeNumber: number;
  acceptedShotIds: string[];
  gaps: string[];
}

export function buildEpisodeEdit(episodeNumber: number, shots: AssemblyShot[]): EpisodeEditList {
  const acceptedShotIds = shots
    .filter((shot) => shot.status === "accepted" && shot.bytes && shot.bytes.byteLength > 0)
    .map((shot) => shot.id);
  const gaps = shots
    .filter((shot) => !(shot.status === "accepted" && shot.bytes && shot.bytes.byteLength > 0))
    .map((shot) => shot.id);
  return { episodeNumber, acceptedShotIds, gaps };
}

export function assembleEpisode(input: {
  episodeNumber: number;
  shots: AssemblyShot[];
  ffmpegAvailable: boolean;
  encode?: (parts: Uint8Array[]) => Uint8Array;
}): { mp4: Uint8Array | null; edit: EpisodeEditList } {
  const edit = buildEpisodeEdit(input.episodeNumber, input.shots);
  if (edit.gaps.length || !input.ffmpegAvailable || !input.encode) return { mp4: null, edit };
  const parts = input.shots
    .filter((shot) => shot.status === "accepted")
    .map((shot) => shot.bytes || new Uint8Array());
  return { mp4: input.encode(parts), edit };
}

export function sceneCueDurations(episode: {
  runtime?: { estimatedSeconds?: number };
  scenes: Array<{ dialogue: Array<{ text: string }> }>;
}) {
  const total =
    episode.runtime?.estimatedSeconds && episode.runtime.estimatedSeconds > 0
      ? episode.runtime.estimatedSeconds
      : 60;
  if (!episode.scenes.length) return [];
  const weights = episode.scenes.map((scene) =>
    Math.max(
      1,
      scene.dialogue.reduce((sum, line) => sum + line.text.length, 0),
    ),
  );
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  const durations = weights.map((weight) => (weight / weightSum) * total);
  const drift = total - durations.reduce((sum, value) => sum + value, 0);
  durations[durations.length - 1] += drift;
  return durations;
}

const COMPLIANCE_ITEMS = ["版权", "改编授权", "备案", "平台规则", "AI 标识"];

export function complianceChecklist(checked: Record<string, boolean> = {}) {
  return [
    "# 合规核对",
    "",
    ...COMPLIANCE_ITEMS.map((item) => `- [${checked[item] ? "x" : " "}] ${item}`),
    "",
    "勾选不改变项目状态。",
  ].join("\n");
}

export function projectStatusAfterCompliance(
  status: string,
  _checked: Record<string, boolean>,
) {
  return status;
}

function srtTime(seconds: number) {
  const whole = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(whole / 3_600_000);
  const minutes = Math.floor((whole % 3_600_000) / 60_000);
  const secs = Math.floor((whole % 60_000) / 1000);
  const ms = whole % 1000;
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(ms, 3)}`;
}

export function renderSubtitles(
  shots: Array<{ durationSeconds: number; dialogue?: string; narration?: string }>,
) {
  let cursor = 0;
  const cues = shots
    .map((shot, index) => {
      const start = cursor;
      cursor += shot.durationSeconds;
      const text = (shot.dialogue || shot.narration || "").trim();
      if (!text) return "";
      return `${index + 1}\n${srtTime(start)} --> ${srtTime(cursor)}\n${text}\n`;
    })
    .filter(Boolean);
  return cues.join("\n");
}

export function hookLineForEpisode(input: {
  chosen?: string;
  openingAction?: string;
}) {
  if (input.chosen?.trim()) return input.chosen.trim();
  return (input.openingAction || "").trim();
}

export function buildDeliveryFiles(input: {
  projectName: string;
  episodes: Episode[];
  storyboardMarkdown: string;
  hooks?: Record<number, string | undefined>;
  openingActions?: Record<number, string | undefined>;
  openBlockers: boolean;
  edits?: Record<number, EpisodeEditList>;
  compliance?: Record<string, boolean>;
}) {
  const screenplay = input.episodes
    .map((episode) => episode.content)
    .join("\n\n");
  const hooks = input.episodes
    .map((episode) =>
      [
        `EP ${episode.number}`,
        hookLineForEpisode({
          chosen: input.hooks?.[episode.number],
          openingAction: input.openingActions?.[episode.number] || episode.openingHook,
        }),
      ].join("\n"),
    )
    .join("\n\n");
  const covers = input.episodes
    .map((episode) => {
      const fact = episode.contract?.newInformation?.[0] || episode.objective;
      return `EP ${episode.number}：${fact}`;
    })
    .join("\n");
  const openIssues = input.episodes.flatMap((episode) =>
    episode.semanticAudit?.issues.map((issue) => ({
      episode: episode.number,
      issue,
    })) || [],
  );
  const files: Record<string, string> = {
    "screenplay.md": screenplay,
    "storyboard.md": input.storyboardMarkdown,
    "subtitles.srt": input.episodes
      .map((episode) => {
        const durations = sceneCueDurations(episode);
        return renderSubtitles(
          episode.scenes.map((scene, index) => ({
            durationSeconds: durations[index] || 0,
            dialogue: scene.dialogue.map((line) => `${line.speaker}：${line.text}`).join("\n"),
          })),
        );
      })
      .join("\n"),
    "cover-lines.md": covers,
    "hooks.txt": hooks,
    "ai-label.txt": "AI 辅助生成，须经编剧、制片与合规人员复核",
    "open-issues.json": JSON.stringify(openIssues, null, 2),
    "compliance-checklist.md": complianceChecklist(input.compliance),
  };
  for (const [episodeNumber, edit] of Object.entries(input.edits || {})) {
    files[`production/episode-${episodeNumber}-edit.json`] = JSON.stringify(edit, null, 2);
  }
  return {
    folderName: input.openBlockers ? `${input.projectName}-needs-review` : input.projectName,
    files,
    projectStatus: input.openBlockers ? "needs_review" : "unchanged",
  };
}
