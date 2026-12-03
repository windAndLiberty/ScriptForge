import type { AdaptationResult, CharacterProfile } from "../domain";

const PLACEHOLDER = /(?:角色|人物|主角|配角|男主|女主|男配|女配)\s*\d+/u;

export function structuralRegressionFailures(
  result: AdaptationResult,
  characters: CharacterProfile[],
) {
  const failures: string[] = [];
  const text = result.episodes.map((episode) => episode.content).join("\n");
  if (PLACEHOLDER.test(text)) failures.push("placeholder");
  for (const character of characters) {
    if (
      character.sourceName &&
      character.sourceName !== character.targetName &&
      text.includes(character.sourceName)
    ) {
      failures.push(`old-name:${character.sourceName}`);
    }
  }
  for (const episode of result.episodes) {
    if (!episode.openingHook || !episode.endHook) failures.push(`hook:${episode.number}`);
    if (!episode.scenes.length) failures.push(`scenes:${episode.number}`);
  }
  if (!result.quality.metrics.some((metric) => metric.id === "duration")) {
    failures.push("duration");
  }
  return failures;
}
