import { Download, Image, Mic, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ProductionPackage, StoredProject } from "./domain";
import { buildOfflineStoryboard, buildOnlineStoryboard, renderStoryboardMarkdown } from "./pipeline/storyboard";
import { generationAllowed } from "./pipeline/envCredentials";
import { runGenericVideoJobs } from "./pipeline/genericVideoJob";
import { planPreviewRequest, previewSelectionEnabled } from "./pipeline/mediaEstimate";
import type { PromptAsset } from "./promptAssets";

export function StoryboardWorkspace({ project, locale, settings, promptAssets, onPackage, onError, onNotice }: {
  project: StoredProject;
  locale: "zh-CN" | "en-US";
  settings: ModelSettings | null;
  promptAssets: PromptAsset[];
  onPackage: (value: ProductionPackage) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const zh = locale === "zh-CN";
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [episodeIndex, setEpisodeIndex] = useState(0);
  const [shotIndex, setShotIndex] = useState(0);
  const [mediaRunning, setMediaRunning] = useState("");
  const [keyframeUrl, setKeyframeUrl] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const story = project.productionPackage?.episodes[episodeIndex];
  const shot = story?.shots[shotIndex];
  const totalShots = useMemo(() => project.productionPackage?.episodes.reduce((sum, episode) => sum + episode.shots.length, 0) || 0, [project.productionPackage]);
  useEffect(() => {
    setKeyframeUrl(""); setVoiceUrl("");
    if (shot?.keyframePath) void window.desktopAPI!.readProjectMedia({ projectId: project.id, relativePath: shot.keyframePath }).then(setKeyframeUrl).catch(() => undefined);
    if (shot?.narrationPath) void window.desktopAPI!.readProjectMedia({ projectId: project.id, relativePath: shot.narrationPath }).then(setVoiceUrl).catch(() => undefined);
  }, [project.id, shot?.id, shot?.keyframePath, shot?.narrationPath]);

  const licensed = generationAllowed({ licensed: Boolean(settings?.licensed) });
  const generate = async () => {
    if (!project.result) return;
    if (!licensed) { onError(zh ? "未激活，不能开始生成" : "Activate the license before starting a generation"); return; }
    try {
      setRunning(true); setProgress(0); onError("");
      const online = Boolean(window.desktopAPI && settings?.hasApiKey && settings.hasFlashModel);
      const value = online
        ? await buildOnlineStoryboard({ result: project.result, characters: project.characters, durationSeconds: project.options.durationSeconds, locale, promptAssets, callStructured: window.desktopAPI!.callStructured, onProgress: (done, total) => setProgress(done / total * 100) })
        : buildOfflineStoryboard(project.result, project.characters, project.options.durationSeconds);
      onPackage(value); setEpisodeIndex(0); setShotIndex(0); setProgress(100);
      onNotice(zh ? "分镜制作包已保存在本地" : "Storyboard package saved locally");
    } catch (error) { onError(error instanceof Error ? error.message : "Storyboard generation failed."); }
    finally { setRunning(false); }
  };

  const updateShotMedia = (kind: "image" | "voice", path: string) => {
    if (!project.productionPackage || !story || !shot) return;
    const value = structuredClone(project.productionPackage);
    const target = value.episodes[episodeIndex].shots[shotIndex];
    if (kind === "image") target.keyframePath = path; else target.narrationPath = path;
    onPackage(value);
  };

  const previewShots = (story?.shots || []).slice(0, 8);
  const previewPlan = planPreviewRequest({
    licensed,
    imageModel: settings?.imageModel || "",
    narration: false,
    stylePrompt: story?.visualStyle,
    shots: previewShots.map((item) => ({ id: item.id, visualAction: item.visualAction, dialogue: item.dialogue, narration: item.narration })),
  });
  const image = async () => {
    if (!shot || !story) return;
    if (!licensed || !settings?.imageModel?.trim()) { onError(zh ? "未激活或图片模型名为空，请求数为 0" : "No image request was sent"); return; }
    try { setMediaRunning("image"); const path = await window.desktopAPI!.generateImage({ projectId: project.id, episodeId: String(story.episodeNumber), shotId: shot.id, prompt: `${shot.imagePrompt}\nAvoid: ${shot.negativePrompt}` }); updateShotMedia("image", path); onNotice(zh ? "首帧图片已保存到项目" : "Keyframe image saved to the project"); }
    catch (error) { onError(error instanceof Error ? error.message : "Image generation failed."); } finally { setMediaRunning(""); }
  };
  const voice = async () => {
    if (!shot || !story) return;
    if (!licensed) { onError(zh ? "未激活，不能开始生成" : "Activate the license before starting a generation"); return; }
    const text = shot.narration || shot.dialogue;
    if (!text) { onError(zh ? "当前镜头没有可合成的旁白或台词" : "This shot has no narration or dialogue to synthesize."); return; }
    try { setMediaRunning("voice"); const path = await window.desktopAPI!.synthesizeSpeech({ projectId: project.id, episodeId: String(story.episodeNumber), shotId: shot.id, text }); updateShotMedia("voice", path); onNotice(zh ? "语音已保存到项目" : "Voice audio saved to the project"); }
    catch (error) { onError(error instanceof Error ? error.message : "Speech generation failed."); } finally { setMediaRunning(""); }
  };
  const preview = async () => {
    if (!story || !project.productionPackage) return;
    if (previewPlan.requestCount === 0 || !previewPlan.body) {
      onError(previewPlan.overflowAssets.length
        ? (zh ? `图片请求数为 0：${previewPlan.overflowAssets.join("、")}` : "Image request count is 0")
        : (zh ? "预演需要连续 3 到 8 个镜头，并且已配置图片模型" : "Preview needs 3 to 8 shots and an image model"));
      return;
    }
    try {
      setMediaRunning("preview");
      const path = await window.desktopAPI!.generateImage({
        projectId: project.id,
        episodeId: String(story.episodeNumber),
        shotId: `${story.episodeNumber}-preview`,
        prompt: previewPlan.prompt,
        size: previewPlan.body.size,
      });
      const value = structuredClone(project.productionPackage);
      for (const item of previewShots) {
        const target = value.episodes[episodeIndex].shots.find((shotItem) => shotItem.id === item.id);
        if (!target) continue;
        target.previewPath = path;
        target.previewStatus = "candidate";
      }
      onPackage(value);
      onNotice(zh ? "预演图已写入候选" : "Preview image saved as a candidate");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Preview failed.");
    } finally {
      setMediaRunning("");
    }
  };
  const video = async () => {
    if (!story) return;
    const videoWithoutKey = settings?.authMode === "none";
    if (!licensed || !settings?.videoModel?.trim() || (!videoWithoutKey && !settings.videoEnvName?.trim())) {
      onError(zh ? "视频请求数为 0" : "No video request was sent");
      return;
    }
    const totalSeconds = story.shots.reduce((sum, item) => sum + item.durationSeconds, 0);
    const accepted = window.confirm(zh
      ? `生成 ${story.shots.length} 个镜头，合计 ${totalSeconds} 秒。费用付给所填供应商，不是剧擎售价。`
      : `Generate ${story.shots.length} shots, ${totalSeconds} seconds. This cost is paid to the provider you entered.`);
    if (!accepted || !window.desktopAPI?.createVideoJob || !window.desktopAPI.readVideoJob) return;
    try {
      setMediaRunning("video");
      if (!project.productionPackage) return;
      const value = structuredClone(project.productionPackage);
      const jobs = await runGenericVideoJobs({
        licensed,
        modelName: settings.videoModel,
        envName: settings.videoEnvName || "",
        authMode: settings.authMode,
        shots: story.shots.map((item) => ({
          shotId: item.id,
          seconds: item.durationSeconds,
          existingId: item.videoJobId,
        })),
        confirm: () => true,
        create: (item) => {
          const source = story.shots.find((shotItem) => shotItem.id === item.shotId);
          return window.desktopAPI!.createVideoJob({
            prompt: `${source?.visualAction || ""}\n不要新增角色\nno burned-in subtitles`,
            durationSeconds: item.seconds,
            aspectRatio: story.aspectRatio,
          });
        },
        fetchStatus: async (id, item) => {
          const status = await window.desktopAPI!.readVideoJob({
            id,
            projectId: project.id,
            episodeId: String(story.episodeNumber),
            shotId: item.shotId,
          });
          if (status.mediaPath) {
            const target = value.episodes[episodeIndex].shots.find((shotItem) => shotItem.id === item.shotId);
            if (target) {
              target.videoPath = status.mediaPath;
              target.videoStatus = "candidate";
            }
          }
          if (status.status !== "queued" && status.status !== "running" && status.status !== "succeeded" && status.status !== "failed") {
            throw new Error("视频状态无法识别");
          }
          return { status: status.status, error: status.error };
        },
      });
      for (const job of jobs.jobs) {
        const target = value.episodes[episodeIndex].shots.find((shotItem) => shotItem.id === job.shotId);
        if (!target) continue;
        if (job.id) target.videoJobId = job.id;
        if (job.status === "failed") target.videoStatus = "missing";
        else if (!target.videoPath) target.videoStatus = "candidate";
        if (job.error) target.productionNotes = job.error;
      }
      onPackage(value);
      onNotice(zh ? "视频任务已按已有编号续查" : "Video jobs resumed or created");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Video request failed.");
    } finally { setMediaRunning(""); }
  };
  const exportValue = async () => {
    if (!project.productionPackage) return;
    const path = await window.desktopAPI!.saveExport({ fileName: `${project.name} · Storyboard`, extension: "md", content: renderStoryboardMarkdown(project.productionPackage, project.name) });
    if (path) onNotice(path);
  };

  if (!project.productionPackage) return <div className="storyboard-empty"><Sparkles size={34}/><h2>{zh ? "尚未生成分镜" : "No storyboard generated"}</h2><p>{zh ? "离线模式也可生成完整文本分镜；图片与配音按需使用 BYOK 模型。" : "Offline mode can generate the complete text storyboard. Images and voice use optional BYOK models."}</p><button className="button primary" onClick={generate} disabled={running}>{running ? <RefreshCw className="spin" size={16}/> : <Sparkles size={16}/>} {zh ? "生成分镜" : "Generate Storyboard"}</button></div>;

  return <section className="storyboard-workspace">
    <div className="storyboard-summary"><div><span>PRODUCTION PACKAGE</span><h2>{zh ? "分镜制作包" : "Storyboard Production Package"}</h2></div><div><b>{totalShots}</b><small>{zh ? "镜头" : "shots"}</small></div><button className="button secondary" onClick={generate} disabled={running}><RefreshCw className={running ? "spin" : ""} size={15}/>{zh ? "重新生成" : "Regenerate"}</button><button className="button secondary" onClick={exportValue}><Download size={15}/>{zh ? "导出分镜" : "Export"}</button></div>
    {running && <div className="storyboard-progress"><span style={{width: `${progress}%`}}/></div>}
    <div className="storyboard-grid"><aside><h3>{zh ? "分集" : "EPISODES"}</h3>{project.productionPackage.episodes.map((episode, index) => <button key={episode.episodeNumber} className={episodeIndex === index ? "active" : ""} onClick={() => {setEpisodeIndex(index); setShotIndex(0);}}><b>EP {episode.episodeNumber}</b><span>{episode.title}</span><small>{episode.shots.length} {zh ? "镜" : "shots"}</small></button>)}</aside>
      <aside><h3>{zh ? "镜头" : "SHOTS"}</h3>{story?.shots.map((item, index) => <button key={item.id} className={shotIndex === index ? "active" : ""} onClick={() => setShotIndex(index)}><b>{item.number}</b><span>{item.title}</span><small>{item.durationSeconds.toFixed(1)}s</small></button>)}</aside>
      <main>{shot && <><div className="shot-heading"><div><span>SHOT {shot.number}</span><h2>{shot.title}</h2></div><b>{shot.durationSeconds.toFixed(1)}s</b></div><div className="shot-tags"><span>{shot.shotSize}</span><span>{shot.cameraMovement}</span><span>9:16</span></div>
        {[[zh?"构图":"Composition",shot.composition],[zh?"画面动作":"Visual action",shot.visualAction],[zh?"台词":"Dialogue",shot.dialogue],[zh?"旁白":"Narration",shot.narration],[zh?"声音":"Sound",shot.soundEffects],[zh?"连续性":"Continuity",shot.continuityNotes],[zh?"制作备注":"Production notes",shot.productionNotes],[zh?"首帧提示词":"Keyframe prompt",shot.imagePrompt],[zh?"反向提示词":"Negative prompt",shot.negativePrompt]].filter(([,value])=>value).map(([label,value])=><div className="shot-detail" key={label}><h3>{label}</h3><p>{value}</p></div>)}
        <div className="media-actions"><button onClick={image} disabled={mediaRunning === "image" || !settings?.imageModel || !licensed}><Image size={15}/>{mediaRunning === "image" ? (zh?"生成中":"Generating") : (zh?"生成首帧":"Generate Keyframe")}</button><button onClick={() => { void preview(); }} disabled={!previewSelectionEnabled(previewShots.length) || mediaRunning === "preview"}>{mediaRunning === "preview" ? (zh?"预演中":"Previewing") : (zh ? "预演" : "Preview")}</button><button onClick={voice} disabled={mediaRunning === "voice" || !settings?.speechModel || !licensed}><Mic size={15}/>{mediaRunning === "voice" ? (zh?"生成中":"Generating") : (zh?"生成语音":"Generate Voice")}</button><button onClick={video} disabled={mediaRunning === "video" || !licensed}>{zh ? "生成视频" : "Generate video"}</button></div>
        {(shot.keyframePath || shot.narrationPath) && <div className="media-preview">{keyframeUrl && <img src={keyframeUrl} alt={`${shot.title} keyframe`}/>} {voiceUrl && <audio src={voiceUrl} controls/>}<div className="media-paths">{shot.keyframePath && <span>{zh?"图片":"Image"}: {shot.keyframePath}</span>}{shot.narrationPath && <span>{zh?"语音":"Voice"}: {shot.narrationPath}</span>}</div></div>}
      </>}</main></div>
  </section>;
}
