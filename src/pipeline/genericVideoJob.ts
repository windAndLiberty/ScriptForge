export type VideoJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface GenericVideoShot {
  shotId: string;
  seconds: number;
  existingId?: string;
}

export interface GenericVideoResult {
  shotId: string;
  id?: string;
  status: VideoJobStatus | "skipped";
  error?: string;
  created: boolean;
}

export async function runGenericVideoJobs(input: {
  licensed: boolean;
  modelName: string;
  envName: string;
  authMode?: string;
  shots: GenericVideoShot[];
  confirm: (summary: { shotCount: number; totalSeconds: number }) => Promise<boolean> | boolean;
  create: (shot: GenericVideoShot) => Promise<{ id: string }>;
  fetchStatus: (id: string, shot: GenericVideoShot) => Promise<{ status: VideoJobStatus; error?: string }>;
  concurrency?: number;
}): Promise<{ requestCount: number; createCount: number; jobs: GenericVideoResult[] }> {
  const totalSeconds = input.shots.reduce((sum, shot) => sum + shot.seconds, 0);
  if (
    !input.licensed ||
    !input.modelName.trim() ||
    (input.authMode !== "none" && !input.envName.trim())
  ) {
    return { requestCount: 0, createCount: 0, jobs: [] };
  }
  const accepted = await input.confirm({
    shotCount: input.shots.length,
    totalSeconds,
  });
  if (!accepted) return { requestCount: 0, createCount: 0, jobs: [] };

  const concurrency = Math.max(1, Math.min(3, input.concurrency ?? 3));
  const jobs: GenericVideoResult[] = new Array(input.shots.length);
  let cursor = 0;
  let createCount = 0;

  async function worker() {
    while (cursor < input.shots.length) {
      const index = cursor;
      cursor += 1;
      const shot = input.shots[index];
      try {
        let id = shot.existingId;
        let created = false;
        if (!id) {
          const createdJob = await input.create(shot);
          id = createdJob.id;
          created = true;
          createCount += 1;
        }
        const status = await input.fetchStatus(id, shot);
        jobs[index] = {
          shotId: shot.shotId,
          id,
          status: status.status,
          error: status.error,
          created,
        };
      } catch (error) {
        jobs[index] = {
          shotId: shot.shotId,
          id: shot.existingId,
          status: "failed",
          error: error instanceof Error ? error.message : "视频任务失败",
          created: false,
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, input.shots.length) }, () => worker()));
  return { requestCount: input.shots.length, createCount, jobs };
}

export function reshootEstimateSeconds(inPointMs: number, outPointMs: number) {
  return Math.ceil((outPointMs - inPointMs) / 1000);
}

export function planReshoot(input: {
  inPointMs: number;
  outPointMs: number;
  instruction: string;
  lookAnchor: string;
  locationAnchor: string;
  original: Uint8Array;
}): { estimatedSeconds: number; prompt: string; original: Uint8Array; candidate: Uint8Array } {
  if ([...input.instruction].length > 500) {
    throw new Error("重拍指令超过 500 字");
  }
  const prompt = `${input.lookAnchor}\n${input.locationAnchor}\n${input.instruction}`;
  const candidate = new Uint8Array(input.original.byteLength + 1);
  candidate.set(input.original);
  candidate[candidate.length - 1] = 1;
  return {
    estimatedSeconds: reshootEstimateSeconds(input.inPointMs, input.outPointMs),
    prompt,
    original: input.original,
    candidate,
  };
}
