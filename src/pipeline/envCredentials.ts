export const ENV_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const SHIPPING_LICENSE_BYPASS = false;

export type Modality = "text" | "image" | "speech" | "video";

export interface EnvCredentialSettings {
  textEnvName?: string;
  imageEnvName?: string;
  speechEnvName?: string;
  videoEnvName?: string;
  textModel?: string;
  imageModel?: string;
  speechModel?: string;
  videoModel?: string;
}

export class UnlicensedError extends Error {
  constructor() {
    super("未激活，不能开始生成");
    this.name = "UnlicensedError";
  }
}

export class MissingEnvVarError extends Error {
  readonly envName: string;
  constructor(envName: string) {
    super(`未读取到环境变量 ${envName}`);
    this.name = "MissingEnvVarError";
    this.envName = envName;
  }
}

export function generationAllowed(input: { licensed: boolean; devBypass?: boolean }) {
  if (input.devBypass === true && SHIPPING_LICENSE_BYPASS) return true;
  return input.licensed === true;
}

export function validateEnvVarName(value: string):
  | { ok: true; name: string }
  | { ok: false; reason: "secret" | "pattern" } {
  if (value.startsWith("sk-") || /\s/.test(value)) {
    return { ok: false, reason: "secret" };
  }
  const name = value.trim();
  if (!name) return { ok: true, name: "" };
  if (!ENV_VAR_NAME.test(name)) return { ok: false, reason: "pattern" };
  return { ok: true, name };
}

export function effectiveEnvName(
  modality: Modality,
  settings: EnvCredentialSettings,
) {
  const text = (settings.textEnvName || "").trim();
  if (modality === "text") return text;
  if (modality === "video") return (settings.videoEnvName || "").trim();
  const specific = (modality === "image" ? settings.imageEnvName : settings.speechEnvName) || "";
  return specific.trim() || text;
}

export function modelNameFor(modality: Modality, settings: EnvCredentialSettings) {
  if (modality === "text") return (settings.textModel || "").trim();
  if (modality === "image") return (settings.imageModel || "").trim();
  if (modality === "speech") return (settings.speechModel || "").trim();
  return (settings.videoModel || "").trim();
}

export function modalityRequest(input: {
  licensed: boolean;
  modality: Modality;
  settings: EnvCredentialSettings;
  env?: Record<string, string | undefined>;
  legacyKey?: string;
  authMode?: string;
}) {
  if (!generationAllowed({ licensed: input.licensed })) {
    return { requestCount: 0 as const, reason: "unlicensed" as const };
  }
  const modelName = modelNameFor(input.modality, input.settings);
  if (!modelName) return { requestCount: 0 as const, reason: "empty-model" as const };
  if (input.authMode === "none" && input.modality !== "video") {
    return { requestCount: 1 as const, reason: "none" as const, source: "none" as const };
  }
  const envName = effectiveEnvName(input.modality, input.settings);
  if (input.modality === "video" && !envName) {
    return { requestCount: 0 as const, reason: "empty-video-env" as const };
  }
  if (envName) {
    const value = input.env?.[envName];
    if (!value) {
      return {
        requestCount: 0 as const,
        reason: "missing-env" as const,
        envName,
        error: `未读取到环境变量 ${envName}`,
      };
    }
    return {
      requestCount: 1 as const,
      reason: "env" as const,
      envName,
      source: "env" as const,
    };
  }
  if (input.legacyKey) {
    return { requestCount: 1 as const, reason: "legacy" as const, source: "legacy" as const };
  }
  return { requestCount: 0 as const, reason: "missing-key" as const };
}

export function publicCredentialView(input: {
  settings: EnvCredentialSettings;
  env?: Record<string, string | undefined>;
  legacyKey?: string;
  licensed: boolean;
}) {
  const textName = (input.settings.textEnvName || "").trim();
  const legacyAllowed = !textName && Boolean(input.legacyKey);
  const status = (name: string) => {
    if (!name) return legacyAllowed ? "已设置" : "未设置";
    return input.env?.[name] ? "已设置" : "未设置";
  };
  return {
    textEnvName: textName,
    imageEnvName: (input.settings.imageEnvName || "").trim(),
    speechEnvName: (input.settings.speechEnvName || "").trim(),
    videoEnvName: (input.settings.videoEnvName || "").trim(),
    textEnvStatus: status(textName),
    imageEnvStatus: status(effectiveEnvName("image", input.settings)),
    speechEnvStatus: status(effectiveEnvName("speech", input.settings)),
    videoEnvStatus: (input.settings.videoEnvName || "").trim()
      ? status((input.settings.videoEnvName || "").trim())
      : "未设置",
    licensed: input.licensed,
  };
}

export function settingsJsonOmitsSecrets(value: unknown) {
  const json = JSON.stringify(value);
  return !/sk-[A-Za-z0-9]/.test(json) && !/"license"\s*:/.test(json) && !/"apiKey"\s*:/.test(json);
}

export function assertCanGenerate(licensed: boolean) {
  if (!generationAllowed({ licensed })) throw new UnlicensedError();
}
