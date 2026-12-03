export interface CharacterLook {
  lookId: string;
  characterId: string;
  label: string;
  episodeFrom: number;
  episodeTo: number;
  anchors: string[];
  referenceImages: string[];
  voiceId?: string;
}

export interface LocationAsset {
  locationId: string;
  label: string;
  timeOfDay: string;
  storyState: string;
  anchors: string[];
  referenceImage?: string;
}

export interface PropAsset {
  propId: string;
  label: string;
  referenceImage?: string;
}

export interface ProductionAssetLibrary {
  looks: CharacterLook[];
  locations: LocationAsset[];
  props: PropAsset[];
  aspectRatio: "9:16" | "16:9";
  stylePrompt: string;
}

export type MediaStatus = "missing" | "candidate" | "accepted" | "stale";

export interface ShotMediaRef {
  shotId: string;
  lookIds: string[];
  previewStatus: MediaStatus;
  videoStatus: MediaStatus;
  videoPath?: string;
}

const ASSET_ROOT = "media/assets/";

export function referencePathAllowed(relativePath: string) {
  const normalized = relativePath.replace(/\\/g, "/");
  return normalized.startsWith(ASSET_ROOT) && !normalized.includes("..");
}

export function validateProductionAssets(library: ProductionAssetLibrary):
  | { ok: true; library: ProductionAssetLibrary }
  | { ok: false; reason: string } {
  if (library.aspectRatio !== "9:16" && library.aspectRatio !== "16:9") {
    return { ok: false, reason: "画幅只允许 9:16 或 16:9" };
  }
  if ([...library.stylePrompt].length > 200) {
    return { ok: false, reason: "风格提示超过 200 字" };
  }
  const ranges = new Map<string, Array<[number, number]>>();
  for (const look of library.looks) {
    if (look.episodeTo < look.episodeFrom) {
      return { ok: false, reason: "形象集数区间无效" };
    }
    if (look.anchors.length > 4 || look.referenceImages.length > 4) {
      return { ok: false, reason: "形象锚点或参考图超过 4 条" };
    }
    if (look.referenceImages.some((path) => !referencePathAllowed(path))) {
      return { ok: false, reason: "参考图必须放在 media/assets/ 内" };
    }
    const existing = ranges.get(look.characterId) || [];
    const overlaps = existing.some(
      ([from, to]) => look.episodeFrom <= to && from <= look.episodeTo,
    );
    if (overlaps) return { ok: false, reason: "同一角色的形象集数区间重叠" };
    existing.push([look.episodeFrom, look.episodeTo]);
    ranges.set(look.characterId, existing);
  }
  for (const location of library.locations) {
    if (location.referenceImage && !referencePathAllowed(location.referenceImage)) {
      return { ok: false, reason: "参考图必须放在 media/assets/ 内" };
    }
  }
  for (const prop of library.props) {
    if (prop.referenceImage && !referencePathAllowed(prop.referenceImage)) {
      return { ok: false, reason: "参考图必须放在 media/assets/ 内" };
    }
  }
  return {
    ok: true,
    library: { ...library, stylePrompt: library.stylePrompt.slice(0, 200) },
  };
}

export function markLookReferenceChange<T extends ShotMediaRef>(
  shots: T[],
  lookId: string,
  files: Record<string, Uint8Array>,
) {
  const next = shots.map((shot) =>
    shot.lookIds.includes(lookId)
      ? {
          ...shot,
          previewStatus: shot.previewStatus === "missing" ? "missing" : "stale",
          videoStatus: shot.videoStatus === "missing" ? "missing" : "stale",
        }
      : shot,
  );
  return { shots: next, files };
}

export function saveShotDurations(durations: number[], episodeDuration: number):
  | { ok: true; durations: number[] }
  | { ok: false; reason: string } {
  const count = durations.length;
  if (!count) return { ok: false, reason: "没有镜头" };
  if (episodeDuration < count * 0.5 || episodeDuration > count * 15) {
    return { ok: false, reason: "镜头时长无法同时落在 0.5–15 秒并等于集时长" };
  }
  const safe = durations.map((value) => Math.min(15, Math.max(0.5, value || 0.5)));
  const sum = safe.reduce((total, value) => total + value, 0) || 1;
  const scaled = safe.map((value) => Math.round((value / sum) * episodeDuration * 2) / 2);
  let drift = Math.round((episodeDuration - scaled.reduce((total, value) => total + value, 0)) * 2) / 2;
  for (let index = scaled.length - 1; index >= 0 && drift !== 0; index -= 1) {
    const room = drift > 0 ? 15 - scaled[index] : scaled[index] - 0.5;
    const step = Math.sign(drift) * Math.min(Math.abs(drift), room);
    scaled[index] = Math.round((scaled[index] + step) * 2) / 2;
    drift = Math.round((drift - step) * 2) / 2;
  }
  if (scaled.some((value) => value < 0.5 || value > 15)) {
    return { ok: false, reason: "镜头时长无法同时落在 0.5–15 秒并等于集时长" };
  }
  const total = Math.round(scaled.reduce((sum, value) => sum + value, 0) * 2) / 2;
  if (total !== episodeDuration) {
    return { ok: false, reason: "镜头时长无法同时落在 0.5–15 秒并等于集时长" };
  }
  return { ok: true, durations: scaled };
}
