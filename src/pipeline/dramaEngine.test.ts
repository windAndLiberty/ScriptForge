import { describe, expect, it } from "vitest";
import { productCopy } from "../i18n";
import { buildOfflineAdaptation } from "./offline";
import { parseNovelText } from "./ingest";
import { extractCharacters, resolveModelCharacterNames } from "./characters";
import { structuralRegressionFailures } from "./promptRegression";
import { chooseSkippedHook, filterColdOpens, selectColdOpen } from "./hookLab";
import { applySourceAnchorGate } from "./sourceAnchors";
import { applySelectionRewrite } from "./selectionRewrite";
import { voiceCardFromAccepted, voiceCardPrompt } from "./voiceCard";
import {
  SHIPPING_LICENSE_BYPASS,
  generationAllowed,
  modalityRequest,
  publicCredentialView,
  settingsJsonOmitsSecrets,
  validateEnvVarName,
} from "./envCredentials";
import {
  markLookReferenceChange,
  saveShotDurations,
  validateProductionAssets,
  type ProductionAssetLibrary,
} from "./productionAssets";
import { planPreviewRequest, previewSelectionEnabled } from "./mediaEstimate";
import { planReshoot, runGenericVideoJobs } from "./genericVideoJob";
import {
  assembleEpisode,
  buildDeliveryFiles,
  sceneCueDurations,
  complianceChecklist,
  projectStatusAfterCompliance,
  renderSubtitles,
} from "./assembly";
import { buildOfflineStoryboard } from "./storyboard";
import { episodeTransportSchema } from "./online";
import {
  isDeliveryComplete,
  openVolumeProject,
  transitionEpisodeReview,
} from "./reviewStates";
import type { AdaptationResult, QualityGateReport } from "../domain";

const library: ProductionAssetLibrary = {
  aspectRatio: "9:16",
  stylePrompt: "夜戏冷光",
  looks: [
    {
      lookId: "look-a",
      characterId: "lin",
      label: "布衣",
      episodeFrom: 1,
      episodeTo: 3,
      anchors: ["青布衣"],
      referenceImages: ["media/assets/lin-a.png"],
    },
  ],
  locations: [],
  props: [],
};

describe("钩子、锚点、重写和语气卡", () => {
  it("丢掉重复退婚和超时开场，保留 5 秒可见冲突", () => {
    const kept = filterColdOpens(
      [
        {
          id: "repeat",
          visibleAction: "再次把婚书摔在地上",
          spokenText: "这门亲我退定了",
          estimatedSeconds: 4,
          dominantConflict: "退婚",
          newInformation: [],
          visibleConflict: true,
        },
        {
          id: "slow",
          visibleAction: "两人在祠堂对峙很久",
          spokenText: "你听我解释",
          estimatedSeconds: 9,
          dominantConflict: "验印",
          newInformation: ["印角缺了"],
          visibleConflict: true,
        },
        {
          id: "empty",
          visibleAction: "",
          spokenText: "他想起往事",
          estimatedSeconds: 5,
          visibleConflict: false,
        },
        {
          id: "keep",
          visibleAction: "林昭把缺角旧印按上石案",
          spokenText: "真印缺一角",
          estimatedSeconds: 5,
          dominantConflict: "验印",
          newInformation: ["新印四角完整"],
          visibleConflict: true,
        },
      ],
      { dominantConflict: "退婚" },
    );
    expect(kept.map((item) => item.id)).toEqual(["keep"]);
  });

  it("跳过时选择最接近 5 秒、并列时 id 最小的开场", () => {
    const kept = [
      { id: "b", visibleAction: "推门", spokenText: "让开", estimatedSeconds: 6, visibleConflict: true },
      { id: "a", visibleAction: "按印", spokenText: "验", estimatedSeconds: 4, visibleConflict: true },
      { id: "c", visibleAction: "拔剑", spokenText: "站住", estimatedSeconds: 7, visibleConflict: true },
    ];
    expect(chooseSkippedHook(kept)?.id).toBe("a");
    expect(selectColdOpen(kept, { skip: true })?.id).toBe("a");
  });

  it("空原文锚点使成稿保持 needs_review", () => {
    const report: QualityGateReport = {
      version: "trusted-quality-gate-v1",
      status: "passed",
      deterministicScore: 90,
      auditedWindows: 1,
      repairAttempts: 0,
      acceptedRepairs: 0,
      openIssueCount: 0,
      issues: [],
      trace: [],
    };
    const gated = applySourceAnchorGate(report, [
      {
        id: "episode-1",
        number: 1,
        title: "缺角",
        sourceChapterIds: ["chapter-1"],
        openingHook: "推门",
        objective: "验印",
        reversal: "新印",
        endHook: "落锁",
        scenes: [
          {
            id: "episode-1-scene-1",
            heading: "内景 祠堂",
            location: "祠堂",
            action: "按印",
            dialogue: [{ speaker: "林昭", text: "真印缺一角。" }],
            sourceSpans: [],
          },
        ],
        content: "林昭按印。",
      },
    ]);
    expect(gated?.status).toBe("needs_review");
    expect(gated?.issues.some((issue) => issue.severity === "major" && issue.status === "open")).toBe(true);
    const grandfathered = applySourceAnchorGate(
      report,
      [
        {
          id: "episode-1",
          number: 1,
          title: "缺角",
          sourceChapterIds: ["chapter-1"],
          openingHook: "推门",
          objective: "验印",
          reversal: "新印",
          endHook: "落锁",
          scenes: [
            {
              id: "episode-1-scene-1",
              heading: "内景 祠堂",
              location: "祠堂",
              action: "按印",
              dialogue: [{ speaker: "林昭", text: "真印缺一角。" }],
            },
          ],
          content: "林昭按印。",
        },
      ],
      { exemptEpisodeNumbers: [1] },
    );
    expect(grandfathered?.status).toBe("passed");
    expect(grandfathered?.issues).toEqual([]);
  });

  it("含角色8的选区重写被丢弃，编辑区保持原样", () => {
    const editor = "林昭把缺角旧印按上石案。";
    const result = applySelectionRewrite({
      editorText: editor,
      selection: "缺角旧印",
      rewritten: "角色8递上的印",
      durationSeconds: 60,
    });
    expect(result.accepted).toBe(false);
    expect(result.editorText).toBe(editor);
    expect(result.candidate).toBeUndefined();
  });

  it("语气卡只收已接受文本，关闭后不进入提示词", () => {
    const card = voiceCardFromAccepted(["林昭说话很短。", ""]);
    expect(card.text).toContain("林昭说话很短。");
    expect(card.text).not.toContain("草稿里的感叹");
    expect(card.visibleToModel).toBe(true);
    expect(voiceCardPrompt(card)).toContain("林昭说话很短。");
    expect(voiceCardPrompt({ ...card, visibleToModel: false })).toBe("");
  });
});

describe("环境变量名和激活门", () => {
  it("拒绝密钥值和空白，只接受环境变量名", () => {
    expect(validateEnvVarName("sk-live-secret").ok).toBe(false);
    expect(validateEnvVarName("MY KEY").ok).toBe(false);
    expect(validateEnvVarName("1BAD").ok).toBe(false);
    expect(validateEnvVarName("SCRIPTFORGE_TEXT_API_KEY")).toEqual({
      ok: true,
      name: "SCRIPTFORGE_TEXT_API_KEY",
    });
  });

  it("未激活、模型名为空、环境变量未设置时请求数都是 0", () => {
    const settings = {
      textEnvName: "SCRIPTFORGE_TEXT_API_KEY",
      textModel: "writer",
      imageModel: "",
      speechModel: "tts",
      videoModel: "video",
      videoEnvName: "",
    };
    expect(
      modalityRequest({ licensed: false, modality: "text", settings, env: { SCRIPTFORGE_TEXT_API_KEY: "secret" } }).requestCount,
    ).toBe(0);
    expect(
      modalityRequest({ licensed: true, modality: "image", settings, env: { SCRIPTFORGE_TEXT_API_KEY: "secret" } }).requestCount,
    ).toBe(0);
    expect(
      modalityRequest({
        licensed: true,
        modality: "speech",
        settings: { ...settings, speechEnvName: "MISSING_SPEECH" },
        env: {},
        legacyKey: "legacy",
      }).requestCount,
    ).toBe(0);
    expect(
      modalityRequest({
        licensed: true,
        modality: "video",
        settings,
        env: { SCRIPTFORGE_TEXT_API_KEY: "secret" },
        legacyKey: "legacy",
      }).requestCount,
    ).toBe(0);
    expect(
      modalityRequest({
        licensed: true,
        modality: "text",
        authMode: "none",
        settings: { textModel: "writer", textEnvName: "" },
        env: {},
      }).requestCount,
    ).toBe(1);
    expect(
      modalityRequest({
        licensed: true,
        modality: "video",
        authMode: "none",
        settings: { videoModel: "video", videoEnvName: "" },
        env: {},
      }).requestCount,
    ).toBe(0);
    expect(generationAllowed({ licensed: false, devBypass: true })).toBe(false);
    expect(SHIPPING_LICENSE_BYPASS).toBe(false);
  });

  it("图片和语音留空时沿用文本变量名，设置 JSON 不含密钥和许可串", () => {
    const decision = modalityRequest({
      licensed: true,
      modality: "image",
      settings: { textEnvName: "SCRIPTFORGE_TEXT_API_KEY", imageModel: "image", imageEnvName: "" },
      env: { SCRIPTFORGE_TEXT_API_KEY: "secret" },
      legacyKey: "do-not-use",
    });
    expect(decision).toMatchObject({ requestCount: 1, source: "env", envName: "SCRIPTFORGE_TEXT_API_KEY" });
    const legacy = modalityRequest({
      licensed: true,
      modality: "text",
      settings: { textEnvName: "", textModel: "writer" },
      env: {},
      legacyKey: "stored-key",
    });
    expect(legacy).toMatchObject({ requestCount: 1, source: "legacy" });
    const named = modalityRequest({
      licensed: true,
      modality: "text",
      settings: { textEnvName: "SCRIPTFORGE_TEXT_API_KEY", textModel: "writer" },
      env: {},
      legacyKey: "stored-key",
    });
    expect(named.requestCount).toBe(0);
    const view = publicCredentialView({
      licensed: true,
      settings: { textEnvName: "SCRIPTFORGE_TEXT_API_KEY" },
      env: { SCRIPTFORGE_TEXT_API_KEY: "secret" },
    });
    expect(view.textEnvStatus).toBe("已设置");
    expect(JSON.stringify(view)).not.toContain("secret");
    expect(
      settingsJsonOmitsSecrets({
        textEnvName: "SCRIPTFORGE_TEXT_API_KEY",
        model: "writer",
        licensed: true,
      }),
    ).toBe(true);
  });
});

describe("成片资产、预演、视频、重拍和合成", () => {
  it("拒绝重叠形象区间，更换参考图后视频变陈旧但文件还在", () => {
    expect(
      validateProductionAssets({
        ...library,
        looks: [
          library.looks[0],
          { ...library.looks[0], lookId: "look-b", episodeFrom: 3, episodeTo: 5 },
        ],
      }).ok,
    ).toBe(false);
    const file = new Uint8Array([1, 2, 3]);
    const marked = markLookReferenceChange(
      [
        {
          shotId: "shot-1",
          lookIds: ["look-a"],
          previewStatus: "accepted",
          videoStatus: "accepted",
          videoPath: "media/shots/shot-1.mp4",
        },
      ],
      "look-a",
      { "media/shots/shot-1.mp4": file },
    );
    expect(marked.shots[0].videoStatus).toBe("stale");
    expect(marked.files["media/shots/shot-1.mp4"]).toBe(file);
  });

  it("预演参考图超过 9 张时图片请求数为 0，少于 3 镜不可用", () => {
    expect(previewSelectionEnabled(2)).toBe(false);
    const shots = Array.from({ length: 3 }, (_, index) => ({
      id: `shot-${index}`,
      visualAction: "推门",
      dialogue: "让开",
      lookImages: ["a.png", "b.png", "c.png", "d.png"],
    }));
    const plan = planPreviewRequest({
      licensed: true,
      imageModel: "image",
      shots,
      narration: false,
      stylePrompt: "冷光",
    });
    expect(plan.requestCount).toBe(0);
    expect(plan.overflowAssets.length).toBeGreaterThan(0);
    expect(plan.prompt).toContain("不要新增角色");
    expect(plan.prompt).toContain("no burned-in subtitles");
    expect(plan.body).toBeNull();
  });

  it("取消视频确认时请求数为 0，重拍不覆盖原字节", async () => {
    let creates = 0;
    const cancelled = await runGenericVideoJobs({
      licensed: true,
      modelName: "video",
      envName: "VIDEO_KEY",
      shots: [{ shotId: "shot-1", seconds: 4 }],
      confirm: async () => false,
      create: async () => {
        creates += 1;
        return { id: "job-1" };
      },
      fetchStatus: async () => ({ status: "succeeded" }),
    });
    expect(cancelled.requestCount).toBe(0);
    expect(creates).toBe(0);
    let resumedCreates = 0;
    const resumed = await runGenericVideoJobs({
      licensed: true,
      modelName: "video",
      envName: "VIDEO_KEY",
      shots: [{ shotId: "shot-1", seconds: 4, existingId: "job-kept" }],
      confirm: async () => true,
      create: async () => {
        resumedCreates += 1;
        return { id: "job-new" };
      },
      fetchStatus: async () => ({ status: "succeeded" }),
    });
    expect(resumedCreates).toBe(0);
    expect(resumed.jobs[0]?.id).toBe("job-kept");
    const original = new Uint8Array([9, 8, 7]);
    const before = original.slice();
    const reshoot = planReshoot({
      inPointMs: 1000,
      outPointMs: 3500,
      instruction: "只重拍落锁",
      lookAnchor: "青布衣",
      locationAnchor: "祠堂午后",
      original,
    });
    expect(reshoot.estimatedSeconds).toBe(3);
    expect(reshoot.prompt.startsWith("青布衣")).toBe(true);
    expect(Array.from(original)).toEqual(Array.from(before));
    expect(Array.from(reshoot.candidate)).not.toEqual(Array.from(original));
  });

  it("缺已接受镜头时不产生 mp4，清单点名缺口", () => {
    const result = assembleEpisode({
      episodeNumber: 1,
      ffmpegAvailable: true,
      shots: [
        { id: "shot-1", number: 1, status: "accepted", durationSeconds: 30, bytes: new Uint8Array([1]) },
        { id: "shot-2", number: 2, status: "missing", durationSeconds: 30 },
      ],
    });
    expect(result.mp4).toBeNull();
    expect(result.edit.gaps).toEqual(["shot-2"]);
    expect(saveShotDurations([24, 36], 60).ok).toBe(false);
    const saved = saveShotDurations([15, 15, 15, 15], 60);
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(saved.durations.reduce((sum, value) => sum + value, 0)).toBe(60);
      expect(saved.durations.every((value) => value >= 0.5 && value <= 15)).toBe(true);
    }
  });

  it("分镜时长之和仍等于集时长，合规五项默认未勾选且不改状态", () => {
    const story = {
      logline: "",
      genre: "古装",
      themes: [],
      sourceFacts: [],
      episodes: [
        {
          id: "episode-1",
          number: 1,
          title: "缺角",
          sourceChapterIds: [],
          openingHook: "推门",
          objective: "验印",
          reversal: "新印",
          endHook: "落锁",
          scenes: [
            {
              id: "scene-1",
              heading: "内景",
              location: "祠堂",
              action: "林昭推门。",
              dialogue: [{ speaker: "林昭", text: "真印缺一角。" }],
            },
          ],
          content: "林昭推门。",
        },
      ],
      quality: { score: 80, metrics: [], warnings: [], passed: true },
      generatedAt: "2026-12-03T00:00:00.000Z",
      mode: "offline",
    } satisfies AdaptationResult;
    const board = buildOfflineStoryboard(
      story,
      [{ id: "lin", sourceName: "林昭", targetName: "林昭", role: "主角", traits: [], occurrences: 1, locked: true }],
      60,
    );
    expect(board.episodes[0].shots.reduce((sum, shot) => sum + shot.durationSeconds, 0)).toBe(60);
    const checklist = complianceChecklist();
    expect(checklist.match(/- \[ \]/g)).toHaveLength(5);
    expect(projectStatusAfterCompliance("needs_review", { 版权: true })).toBe("needs_review");
    const srt = renderSubtitles([
      { durationSeconds: 24, dialogue: "甲" },
      { durationSeconds: 36, dialogue: "乙" },
    ]);
    expect(srt).toContain("00:01:00,000");
    const delivered = buildDeliveryFiles({
      projectName: "缺角",
      episodes: [{ ...story.episodes[0], runtime: { estimatedSeconds: 60, speechSeconds: 40, performanceSeconds: 10, transitionSeconds: 10, dialogueLines: 1, spokenCharacters: 6, longDialogueLines: 0, actionBeats: 1 } }],
      storyboardMarkdown: "",
      openBlockers: false,
    });
    expect(delivered.files["subtitles.srt"]).not.toContain("00:00:00,000 --> 00:00:00,000");
    expect(sceneCueDurations(story.episodes[0]).reduce((sum, value) => sum + value, 0)).toBe(60);
    const encoded = assembleEpisode({
      episodeNumber: 1,
      ffmpegAvailable: true,
      shots: [
        { id: "shot-1", number: 1, status: "accepted", durationSeconds: 30, bytes: new Uint8Array([1, 2]) },
        { id: "shot-2", number: 2, status: "accepted", durationSeconds: 30, bytes: new Uint8Array([3]) },
      ],
      encode: (parts) => new Uint8Array([parts.length]),
    });
    expect(Array.from(encoded.mp4 || [])).toEqual([2]);
    const unencoded = assembleEpisode({
      episodeNumber: 1,
      ffmpegAvailable: true,
      shots: [
        { id: "shot-1", number: 1, status: "accepted", durationSeconds: 60, bytes: new Uint8Array([1]) },
      ],
    });
    expect(unencoded.mp4).toBeNull();
    const schema = episodeTransportSchema() as {
      properties: { scenes: { items: { required: string[] } } };
    };
    expect(schema.properties.scenes.items.required).toContain("sourceSpans");
  });
});

describe("本机审稿和上一卷快照", () => {
  it("状态只能沿顺序前进，或退回草稿", () => {
    expect(transitionEpisodeReview("draft", "author_accepted")).toBe("author_accepted");
    expect(transitionEpisodeReview("author_accepted", "doctor_noted")).toBe("doctor_noted");
    expect(transitionEpisodeReview("doctor_noted", "producer_approved")).toBe("producer_approved");
    expect(transitionEpisodeReview("producer_approved", "draft")).toBe("draft");
    expect(() => transitionEpisodeReview("draft", "producer_approved")).toThrow();
    expect(() => transitionEpisodeReview("doctor_noted", "author_accepted")).toThrow();
  });

  it("制片勾选不能把未通过的质量门显示为完成", () => {
    expect(
      isDeliveryComplete({
        qualityPassed: false,
        gateStatus: "needs_review",
        openBlockerOrMajor: true,
        reviewState: "producer_approved",
      }),
    ).toBe(false);
  });

  it("缺少上一卷快照时项目仍能打开", () => {
    const opened = openVolumeProject({ previousSnapshotId: "volume-1", snapshotPresent: false });
    expect(opened.opened).toBe(true);
    expect(opened.warning).toBe("缺少上一卷快照");
  });
});

describe("提示词回归", () => {
  it("离线夹具不新增旧名、占位名、缺钩子或坏时长", () => {
    const text = `第1章 夜市\n江南站在夜市里吆喝：“便宜卖了！”\n王林踢翻摊位：“你也配跟我争？”`;
    const document = parseNovelText(text, "fixture.txt");
    const extracted = extractCharacters(document);
    const characters = resolveModelCharacterNames(
      extracted,
      extracted.map((character) => ({ sourceName: character.sourceName, targetName: character.targetName })),
    );
    const result = buildOfflineAdaptation(document, characters, {
      episodeCount: 1,
      durationSeconds: 60,
      scenesPerEpisode: 2,
      genre: "都市",
      tone: "轻喜",
      trendPreset: "精品爽剧",
    });
    expect(structuralRegressionFailures(result, characters)).toEqual([]);
    expect(productCopy.estimateLabelEnglish).toBe("Estimate, a request cap, not a bill.");
    expect(productCopy.providerPaid).toContain("付给所填供应商");
    expect(productCopy.buyout).toContain("买断价不包含模型调用");
  });
});
