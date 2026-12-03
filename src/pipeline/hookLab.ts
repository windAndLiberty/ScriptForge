export interface ColdOpen {
  id: string;
  visibleAction: string;
  spokenText: string;
  estimatedSeconds: number;
  dominantConflict?: string;
  newInformation?: string[];
  visibleConflict?: boolean;
}

export interface ChosenColdOpen extends ColdOpen {
  skipped: boolean;
}

function hasVisibleConflict(item: ColdOpen) {
  if (item.visibleConflict === false) return false;
  return Boolean(item.visibleAction.trim());
}

export function filterColdOpens(
  candidates: ColdOpen[] | undefined,
  previous?: { dominantConflict?: string },
) {
  const kept: ColdOpen[] = [];
  for (const item of candidates || []) {
    if (!item?.id || !Number.isFinite(item.estimatedSeconds)) continue;
    if (item.estimatedSeconds > 8) continue;
    if (!hasVisibleConflict(item)) continue;
    const sameConflict =
      Boolean(previous?.dominantConflict) &&
      item.dominantConflict === previous?.dominantConflict &&
      !(item.newInformation || []).some((fact) => fact.trim());
    if (sameConflict) continue;
    kept.push(item);
    if (kept.length === 3) break;
  }
  return kept;
}

export function chooseSkippedHook(candidates: ColdOpen[]) {
  if (!candidates.length) return null;
  return [...candidates].sort((left, right) => {
    const distance = Math.abs(left.estimatedSeconds - 5) - Math.abs(right.estimatedSeconds - 5);
    if (distance !== 0) return distance;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  })[0];
}

export function selectColdOpen(
  candidates: ColdOpen[] | undefined,
  options: {
    previous?: { dominantConflict?: string };
    selectedId?: string;
    skip?: boolean;
  } = {},
): ChosenColdOpen | null {
  const kept = filterColdOpens(candidates, options.previous);
  if (!kept.length) return null;
  if (!options.skip && options.selectedId) {
    const selected = kept.find((item) => item.id === options.selectedId);
    if (selected) return { ...selected, skipped: false };
  }
  const skipped = chooseSkippedHook(kept);
  return skipped ? { ...skipped, skipped: true } : null;
}

export function openingDirective(hook: Pick<ColdOpen, "visibleAction" | "spokenText"> | null) {
  if (!hook) return "";
  return `采用这条冷开场，不要另起一条。可见动作：${hook.visibleAction}。开口：${hook.spokenText}`;
}

export function readColdOpenCandidates(value: unknown): ColdOpen[] {
  if (!value || typeof value !== "object") return [];
  const candidates = (value as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates)) return [];
  return candidates.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Partial<ColdOpen>;
    if (typeof record.id !== "string") return [];
    return [
      {
        id: record.id,
        visibleAction: String(record.visibleAction || ""),
        spokenText: String(record.spokenText || ""),
        estimatedSeconds: Number(record.estimatedSeconds),
        dominantConflict:
          typeof record.dominantConflict === "string" ? record.dominantConflict : undefined,
        newInformation: Array.isArray(record.newInformation)
          ? record.newInformation.filter((fact): fact is string => typeof fact === "string")
          : undefined,
        visibleConflict:
          typeof record.visibleConflict === "boolean" ? record.visibleConflict : undefined,
      },
    ];
  });
}
