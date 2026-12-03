import { describe, expect, it } from "vitest";
import storyBibleFixture from "../../fixtures/pipeline/story-bible.json";
import episodeContractFixture from "../../fixtures/pipeline/episode-contract.json";
import episodeDraftFixture from "../../fixtures/pipeline/episode-draft.json";
import qualityGateFixture from "../../fixtures/pipeline/quality-gate.json";
import storyboardFixture from "../../fixtures/pipeline/storyboard.json";
import {
  analysisCacheKey,
  emptyAnalysisCache,
  estimateOnlineRequests,
  readAnalysisCache,
  RunCancelledError,
  writeAnalysisCache,
} from "./runLedger";
import { routeForStage } from "./modelRouter";
import { runOnlinePipeline } from "./online";
import type {
  AdaptationOptions,
  CharacterProfile,
  NovelDocument,
} from "../domain";

describe("在线运行账本", () => {
  it("按请求上限估算，并标明不是账单", () => {
    const estimate = estimateOnlineRequests({
      chapterGroupCount: 3,
      uncachedChapterGroups: 3,
      episodeCount: 4,
    });
    expect(estimate.requestCount).toBe(20);
    expect(estimate.label).toBe("估算，按请求上限，不是账单");
  });

  it("已缓存的章节分组不计入抽取请求", () => {
    const estimate = estimateOnlineRequests({
      chapterGroupCount: 3,
      uncachedChapterGroups: 1,
      episodeCount: 4,
    });
    expect(estimate.requestCount).toBe(18);
  });

  it("五集产生两个终审窗口", () => {
    const estimate = estimateOnlineRequests({
      chapterGroupCount: 1,
      uncachedChapterGroups: 1,
      episodeCount: 5,
    });
    expect(estimate.windowCount).toBe(2);
    expect(estimate.requestCount).toBe(1 + 4 + 15 + 2);
  });

  it("缓存键随原文、提示词版本和模型名变化", async () => {
    const base = await analysisCacheKey({
      input: "第一章",
      promptVersion: "prompt-a",
      modelName: "flash-a",
    });
    expect(base).toHaveLength(64);
    expect(
      await analysisCacheKey({
        input: "第一章改",
        promptVersion: "prompt-a",
        modelName: "flash-a",
      }),
    ).not.toBe(base);
    expect(
      await analysisCacheKey({
        input: "第一章",
        promptVersion: "prompt-b",
        modelName: "flash-a",
      }),
    ).not.toBe(base);
    expect(
      await analysisCacheKey({
        input: "第一章",
        promptVersion: "prompt-a",
        modelName: "flash-b",
      }),
    ).not.toBe(base);
  });

  it("相同键命中缓存，改键后读不到", () => {
    const stored = writeAnalysisCache(emptyAnalysisCache(), "key-a", {
      summary: "事实",
    });
    expect(readAnalysisCache(stored, "key-a")).toEqual({ summary: "事实" });
    expect(readAnalysisCache(stored, "key-b")).toBeUndefined();
  });
});

describe("管线夹具", () => {
  it("故事圣经、分集契约、成稿、质量门和分镜可被读取", () => {
    const bible = storyBibleFixture;
    const contract = episodeContractFixture;
    const episode = episodeDraftFixture;
    const gate = qualityGateFixture;
    const storyboard = storyboardFixture;

    expect(bible.canonicalCharacters[0].id).toBe("character-lin");
    expect(bible.canonicalCharacters[0].scriptName).toBe("林昭");
    expect(contract.dominantConflict).toContain("旧印");
    expect(episode.scenes).toHaveLength(1);
    expect(episode.scenes[0].dialogue).toHaveLength(2);
    expect(gate.status).toBe("needs_review");
    expect(gate.issues[0].status).toBe("open");
    const duration = storyboard.episodes[0].shots.reduce(
      (sum: number, shot: { durationSeconds: number }) =>
        sum + shot.durationSeconds,
      0,
    );
    expect(duration).toBe(60);
  });
});

describe("模型阶段对照", () => {
  it("分镜和创作工序在阶段表中，且不由调用方改路由", () => {
    expect(routeForStage("storyboard_planning")).toBe("primary");
    expect(routeForStage("creative_generation")).toBe("primary");
    expect(routeForStage("creative_audit")).toBe("flash");
  });
});

const document: NovelDocument = {
  fileName: "test.txt",
  title: "测试故事",
  author: "测试者",
  intro: "",
  rawText: "程青从裂缝归来。",
  charCount: 20,
  chapters: [
    {
      id: "chapter-1",
      index: 1,
      title: "归宗",
      content: "程青从裂缝归来，要求查验宗门旧印。",
      charCount: 20,
    },
  ],
};

const characters: CharacterProfile[] = [
  {
    id: "character-1",
    sourceName: "程青",
    targetName: "程野",
    role: "核心主角",
    traits: ["克制"],
    occurrences: 4,
    locked: true,
    nameSource: "manual",
  },
];

const options: AdaptationOptions = {
  episodeCount: 2,
  durationSeconds: 60,
  scenesPerEpisode: 1,
  genre: "古装",
  tone: "悬疑",
  trendPreset: "精品爽剧",
};

function episodeCard(number: number, conflict: string) {
  return {
    number,
    title: number === 1 ? "袖中印泥" : "落锁之后",
    sourceChapterIds: ["chapter-1"],
    sceneCount: 1,
    openingHook: "剑锋抵住喉咙。",
    objective: "证明身份。",
    reversal: "印泥暴露。",
    endHook: "山门落锁。",
    dominantConflict: conflict,
    newInformation: ["顾川袖中有印泥"],
    visualHook: "剑锋抵喉",
    transitionFromPrevious: number === 1 ? "从抵达山门开始" : "验印后转入议事堂",
    activePropThreads: [],
    entryState: "被拦在门外",
    exitState: "顾川成为嫌疑人",
  };
}

function caller(calls: string[]) {
  return async <T,>(payload: { name: string }): Promise<T> => {
    calls.push(payload.name);
    if (payload.name === "chapter_analysis") {
      return {
        summary: "程野归宗验印。",
        facts: ["旧印被调换"],
        keyEvents: ["验印"],
        emotionalBeats: ["怀疑"],
        productionNotes: ["山门"],
      } as T;
    }
    if (payload.name === "story_bible") {
      return {
        premise: "程野追查被调换的旧印。",
        canonicalCharacters: [
          {
            id: "character-1",
            sourceNames: ["程青"],
            scriptName: "程野",
            role: "核心主角",
            relationships: ["与顾川互相怀疑"],
            evidenceChapterIds: ["chapter-1"],
          },
        ],
        worldRules: [
          {
            id: "rule-1",
            subject: "旧印",
            fact: "旧印被调换",
            cause: "有人阻止自证",
            evidenceChapterIds: ["chapter-1"],
          },
        ],
        propThreads: [],
        timeline: [
          {
            id: "event-1",
            order: 1,
            location: "山门",
            time: "日",
            participants: ["程野"],
            cause: "归宗",
            event: "验印",
            effect: "印泥暴露",
            evidenceChapterIds: ["chapter-1"],
          },
        ],
      } as T;
    }
    if (payload.name === "episode_outline") {
      return {
        logline: "程野以旧印反制指控。",
        genre: "古装",
        themes: ["身份"],
        sourceFacts: ["旧印被调换"],
        episodes: [
          episodeCard(1, "程野以验印反制冒名指控"),
          episodeCard(2, "程野追问印泥来源并逼顾川交印"),
        ],
      } as T;
    }
    if (payload.name.endsWith("_semantic_audit") || payload.name.startsWith("series_quality_")) {
      return { passed: true, score: 96, issues: [], repairBrief: [] } as T;
    }
    return {
      scenes: [
        {
          heading: "外景 山门 - 日",
          location: "山门",
          action:
            "剑锋贴住程野喉结。程野压下剑尖，把信物按上验印石。顾川袖口落下带血朱砂，山门落锁。",
          dialogue: [
            { speaker: "程野", text: "我若是假冒者，怎敢当众验旧印？" },
            { speaker: "顾川", text: "旧印百年前就失踪了，你拿什么验？" },
            { speaker: "程野", text: "拿你袖里的朱砂，验它沾的是谁的血。" },
            { speaker: "顾川", text: "一撮朱砂而已，凭什么指认我？" },
          ],
        },
      ],
    } as T;
  };
}

describe("在线管线的账本和候选", () => {
  it("取消确认时不发送任何模型请求", async () => {
    const calls: string[] = [];
    await expect(
      runOnlinePipeline({
        document,
        characters,
        options,
        callStructured: caller(calls),
        confirmEstimate: async () => false,
      }),
    ).rejects.toBeInstanceOf(RunCancelledError);
    expect(calls).toEqual([]);
  });

  it("第 1 集候选早于第 2 集起草", async () => {
    const calls: string[] = [];
    const seen: number[] = [];
    await runOnlinePipeline({
      document,
      characters,
      options,
      analysisModelName: "flash-a",
      callStructured: caller(calls),
      confirmEstimate: async () => true,
      onEpisodeCandidate: (episode) => {
        seen.push(episode.number);
        if (episode.number === 1) {
          expect(calls.some((name) => name.startsWith("episode_2"))).toBe(false);
        }
      },
    });
    expect(seen[0]).toBe(1);
    expect(seen).toContain(2);
  });

  it("相同原文第二次抽取不再请求章节分析", async () => {
    const firstCalls: string[] = [];
    const first = await runOnlinePipeline({
      document,
      characters,
      options: { ...options, episodeCount: 1 },
      analysisModelName: "flash-a",
      callStructured: caller(firstCalls),
      confirmEstimate: async () => true,
    });
    const secondCalls: string[] = [];
    await runOnlinePipeline({
      document,
      characters,
      options: { ...options, episodeCount: 1 },
      analysisModelName: "flash-a",
      analysisCache: first.analysisCache,
      callStructured: caller(secondCalls),
      confirmEstimate: async () => true,
    });
    expect(firstCalls.filter((name) => name === "chapter_analysis")).toHaveLength(1);
    expect(secondCalls.filter((name) => name === "chapter_analysis")).toHaveLength(0);
    expect(
      first.runLedger?.entries.some(
        (entry) => entry.stage === "extract" && entry.cacheHit,
      ),
    ).toBe(false);
  });
});
