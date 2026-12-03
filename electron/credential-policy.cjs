const ENV_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SHIPPING_LICENSE_BYPASS = false;

function generationAllowed(input) {
  if (input.devBypass === true && SHIPPING_LICENSE_BYPASS) return true;
  return input.licensed === true;
}

function validateEnvVarName(value) {
  const raw = String(value ?? "");
  if (raw.startsWith("sk-") || /\s/.test(raw)) return { ok: false, reason: "secret" };
  const name = raw.trim();
  if (!name) return { ok: true, name: "" };
  if (!ENV_VAR_NAME.test(name)) return { ok: false, reason: "pattern" };
  return { ok: true, name };
}

function effectiveEnvName(modality, settings) {
  const text = String(settings.textEnvName || "").trim();
  if (modality === "text") return text;
  if (modality === "video") return String(settings.videoEnvName || "").trim();
  const specific = String(
    modality === "image" ? settings.imageEnvName || "" : settings.speechEnvName || "",
  ).trim();
  return specific || text;
}

function modelNameFor(modality, settings) {
  if (modality === "text") return String(settings.textModel || "").trim();
  if (modality === "image") return String(settings.imageModel || "").trim();
  if (modality === "speech") return String(settings.speechModel || "").trim();
  return String(settings.videoModel || "").trim();
}

function modalityRequest(input) {
  if (!generationAllowed({ licensed: input.licensed })) {
    return { requestCount: 0, reason: "unlicensed" };
  }
  const modelName = modelNameFor(input.modality, input.settings);
  if (!modelName) return { requestCount: 0, reason: "empty-model" };
  if (input.authMode === "none" && input.modality !== "video") {
    return { requestCount: 1, reason: "none", source: "none" };
  }
  const envName = effectiveEnvName(input.modality, input.settings);
  if (input.modality === "video" && !envName) {
    return { requestCount: 0, reason: "empty-video-env" };
  }
  if (envName) {
    const value = input.env?.[envName];
    if (!value) {
      return {
        requestCount: 0,
        reason: "missing-env",
        envName,
        error: `未读取到环境变量 ${envName}`,
      };
    }
    return { requestCount: 1, reason: "env", envName, source: "env" };
  }
  if (input.legacyKey) return { requestCount: 1, reason: "legacy", source: "legacy" };
  return { requestCount: 0, reason: "missing-key" };
}

function publicCredentialView(input) {
  const textName = String(input.settings.textEnvName || "").trim();
  const legacyAllowed = !textName && Boolean(input.legacyKey);
  const status = (name) => {
    if (!name) return legacyAllowed ? "已设置" : "未设置";
    return input.env?.[name] ? "已设置" : "未设置";
  };
  const imageName = effectiveEnvName("image", input.settings);
  const speechName = effectiveEnvName("speech", input.settings);
  const videoName = String(input.settings.videoEnvName || "").trim();
  return {
    textEnvName: textName,
    imageEnvName: String(input.settings.imageEnvName || "").trim(),
    speechEnvName: String(input.settings.speechEnvName || "").trim(),
    videoEnvName: videoName,
    textEnvStatus: status(textName),
    imageEnvStatus: status(imageName),
    speechEnvStatus: status(speechName),
    videoEnvStatus: videoName ? status(videoName) : "未设置",
    licensed: input.licensed,
  };
}

module.exports = {
  ENV_VAR_NAME,
  SHIPPING_LICENSE_BYPASS,
  generationAllowed,
  validateEnvVarName,
  effectiveEnvName,
  modelNameFor,
  modalityRequest,
  publicCredentialView,
};
