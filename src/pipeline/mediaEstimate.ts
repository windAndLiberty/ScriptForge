export interface PreviewShotInput {
  id: string;
  visualAction: string;
  dialogue?: string;
  narration?: string;
  lookImages?: string[];
  locationImage?: string;
  propImages?: string[];
  previousLastFrame?: string;
  anchors?: string[];
}

export interface PreviewPlan {
  enabled: boolean;
  requestCount: number;
  overflowAssets: string[];
  prompt: string;
  body: {
    model: string;
    prompt: string;
    size: string;
    response_format: "b64_json";
  } | null;
  billedSeconds: 0;
}

const FORBIDDEN = "不要新增角色。no burned-in subtitles";

export function previewSelectionEnabled(shotCount: number) {
  return shotCount >= 3 && shotCount <= 8;
}

export function collectReferenceImages(shots: PreviewShotInput[]) {
  const images: string[] = [];
  for (const shot of shots) {
    images.push(...(shot.lookImages || []));
    if (shot.locationImage) images.push(shot.locationImage);
    images.push(...(shot.propImages || []));
    if (shot.previousLastFrame) images.push(shot.previousLastFrame);
  }
  return images;
}

export function planPreviewRequest(input: {
  licensed: boolean;
  imageModel: string;
  shots: PreviewShotInput[];
  narration: boolean;
  stylePrompt?: string;
  size?: string;
}): PreviewPlan {
  const images = collectReferenceImages(input.shots);
  const overflowAssets = images.slice(9);
  const lines = input.shots.map((shot) => {
    const spoken = input.narration ? shot.narration || "" : shot.dialogue || "";
    const anchors = (shot.anchors || []).join("；");
    return [shot.visualAction, spoken, anchors].filter(Boolean).join("\n");
  });
  const prompt = [
    input.stylePrompt || "",
    ...lines,
    FORBIDDEN,
  ]
    .filter(Boolean)
    .join("\n");
  const blocked =
    !input.licensed ||
    !input.imageModel.trim() ||
    !previewSelectionEnabled(input.shots.length) ||
    overflowAssets.length > 0;
  return {
    enabled: previewSelectionEnabled(input.shots.length),
    requestCount: blocked ? 0 : 1,
    overflowAssets,
    prompt,
    billedSeconds: 0,
    body: blocked
      ? null
      : {
          model: input.imageModel,
          prompt,
          size: input.size || "1024x1536",
          response_format: "b64_json",
        },
  };
}

export function videoPromptFromPreview(input: {
  prompt: string;
  previewAccepted: boolean;
  previewSkipped: boolean;
}) {
  if (input.previewSkipped || !input.previewAccepted) return input.prompt;
  return `${input.prompt}\n已接受该预演图。`;
}
