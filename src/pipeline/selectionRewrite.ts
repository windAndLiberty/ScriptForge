import { isGenericCharacterName } from "./characters";

const PLACEHOLDER = /(?:角色|人物|主角|配角|男主|女主|男配|女配)\s*\d+/u;

export interface RewriteDecision {
  accepted: boolean;
  editorText: string;
  candidate?: string;
  reasons: string[];
}

function readableLength(value: string) {
  return Array.from(value).filter((character) => /[\p{L}\p{N}]/u).length;
}

function sentences(value: string) {
  return value
    .split(/[。！？!?]/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function precheckSelectionRewrite(input: {
  rewritten: string;
  episodeText: string;
  durationSeconds: number;
  sourceNames?: string[];
}) {
  const reasons: string[] = [];
  if (PLACEHOLDER.test(input.rewritten) || isGenericCharacterName(input.rewritten.trim())) {
    reasons.push("placeholder");
  }
  for (const name of input.sourceNames || []) {
    if (name && input.rewritten.includes(name)) reasons.push("rename-residue");
  }
  if (sentences(input.rewritten).some((sentence) => readableLength(sentence) > 18)) {
    reasons.push("line-length");
  }
  const spoken = readableLength(input.episodeText);
  const estimatedSeconds = Math.max(1, Math.round(spoken / 4));
  const ceiling = Math.max(input.durationSeconds * 2, input.durationSeconds + 30);
  if (estimatedSeconds > ceiling) reasons.push("duration");
  return { ok: reasons.length === 0, reasons };
}

export function applySelectionRewrite(input: {
  editorText: string;
  selection: string;
  rewritten: string;
  durationSeconds: number;
  sourceNames?: string[];
}): RewriteDecision {
  const next = input.selection
    ? input.editorText.replace(input.selection, input.rewritten)
    : input.editorText;
  const check = precheckSelectionRewrite({
    rewritten: input.rewritten,
    episodeText: next,
    durationSeconds: input.durationSeconds,
    sourceNames: input.sourceNames,
  });
  if (!check.ok) {
    return { accepted: false, editorText: input.editorText, reasons: check.reasons };
  }
  return {
    accepted: true,
    editorText: input.editorText,
    candidate: next,
    reasons: [],
  };
}
