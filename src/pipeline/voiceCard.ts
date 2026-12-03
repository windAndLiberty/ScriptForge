export interface VoiceCard {
  text: string;
  visibleToModel: boolean;
}

export function voiceCardFromAccepted(parts: Array<string | null | undefined>): VoiceCard {
  const text = parts
    .map((part) => (part || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 800);
  return { text, visibleToModel: true };
}

export function voiceCardPrompt(card: VoiceCard | null | undefined) {
  if (!card?.visibleToModel || !card.text.trim()) return "";
  return `【系列语气卡】\n${card.text.trim()}`;
}

export function draftUsesVoiceCard(prompt: string, card: VoiceCard | null | undefined) {
  const section = voiceCardPrompt(card);
  if (!section) return !prompt.includes("【系列语气卡】");
  return prompt.includes(card?.text.trim() || section);
}
