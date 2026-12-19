// jobs.ts — owned async job cells with epochs and cancellation
// (P-JOB, P-EPOCH, P-CANCEL, P-FAIL, U-OPTIMISTIC).
//
// A job captures the scope/epoch (and optionally cell versions) it was started
// against. Completion, failure and cancellation are transitions of this cell;
// a late or stale result is reported as discarded and never applied. The job
// cell never mutates domain state: optimistic presentation reads the job's
// pending state, and an acknowledged or withdrawn job is reconciled by the
// owner's own transition.

import { sameRoomRef, type RoomRef } from "./scope.js";

export type JobStatus = "idle" | "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface JobBase {
  readonly status: JobStatus;
}

export interface JobRequest {
  readonly id: string;
  readonly epoch: number;
  readonly version: number;
  readonly room: RoomRef;
  readonly input: unknown;
  readonly startedAt: number;
}

export interface JobSnapshot<Res = unknown> {
  readonly status: JobStatus;
  readonly request?: JobRequest;
  readonly result?: Res;
  readonly error?: string;
  readonly reason?: string;
  readonly discarded: number;
}

export interface JobStart {
  readonly jobId: string;
  readonly epoch: number;
  readonly signal: AbortSignal;
}

export interface JobOptions {
  room: RoomRef;
  now?: () => number;
  /** Current scope epoch; increments on identity reset / room replacement. */
  epoch?: () => number;
  /** Optional captured versions (e.g. cell versions) the job depends on. */
  version?: () => number;
  idSource?: () => string;
  /** Called when a job is superseded/cancelled so a worker can stop. */
  onCancel?: (jobId: string, reason: string) => void;
  /** Optional live-scope check (e.g. RoomRegistry.isCurrent) for incarnation changes. */
  isScopeCurrent?: (room: RoomRef) => boolean;
}

export type JobCompletion = "applied" | "discarded";

export class JobCell<Res = unknown> {
  private status: JobStatus = "idle";
  private request: JobRequest | undefined;
  private result: Res | undefined;
  private error: string | undefined;
  private reason: string | undefined;
  private discarded = 0;
  private controller: AbortController | undefined;
  private seq = 0;
  private readonly now: () => number;
  private readonly epoch: () => number;
  private readonly version: () => number;
  private readonly idSource: () => string;

  constructor(private readonly options: JobOptions) {
    this.now = options.now ?? (() => 0);
    this.epoch = options.epoch ?? (() => 0);
    this.version = options.version ?? (() => 0);
    this.idSource = options.idSource ?? (() => `job-${++this.seq}`);
  }

  snapshot(): JobSnapshot<Res> {
    return {
      status: this.status,
      ...(this.request ? { request: this.request } : {}),
      ...(this.result !== undefined ? { result: this.result } : {}),
      ...(this.error !== undefined ? { error: this.error } : {}),
      ...(this.reason !== undefined ? { reason: this.reason } : {}),
      discarded: this.discarded,
    };
  }

  start(input: unknown): JobStart {
    // A new request supersedes an in-flight one: cancellation is state.
    if ((this.status === "queued" || this.status === "running") && this.request) {
      this.cancel(this.request.id, "superseded");
    }
    const jobId = this.idSource();
    const epoch = this.epoch();
    const request: JobRequest = {
      id: jobId,
      epoch,
      version: this.version(),
      room: this.options.room,
      input,
      startedAt: this.now(),
    };
    this.request = request;
    this.status = "running";
    this.result = undefined;
    this.error = undefined;
    this.reason = undefined;
    this.controller = new AbortController();
    return { jobId, epoch, signal: this.controller.signal };
  }

  private stale(jobId: string, epoch: number): boolean {
    const request = this.request;
    if (!request || request.id !== jobId) return true;
    if (request.epoch !== epoch) return true;
    if (!sameRoomRef(request.room, this.options.room)) return true;
    if (this.options.isScopeCurrent && !this.options.isScopeCurrent(request.room)) return true;
    if (this.epoch() !== request.epoch) return true;
    if (this.version() !== request.version) return true;
    return false;
  }

  succeed(jobId: string, epoch: number, result: Res): JobCompletion {
    if ((this.status !== "queued" && this.status !== "running") || this.stale(jobId, epoch)) {
      this.discarded++;
      return "discarded";
    }
    this.status = "succeeded";
    this.result = result;
    this.error = undefined;
    this.controller = undefined;
    return "applied";
  }

  fail(jobId: string, epoch: number, error: unknown): JobCompletion {
    if ((this.status !== "queued" && this.status !== "running") || this.stale(jobId, epoch)) {
      this.discarded++;
      return "discarded";
    }
    this.status = "failed";
    this.error = error instanceof Error ? error.message : String(error);
    this.controller = undefined;
    return "applied";
  }

  cancel(jobId?: string, reason = "cancelled"): boolean {
    if (this.status !== "queued" && this.status !== "running") return false;
    if (jobId && this.request?.id !== jobId) return false;
    this.status = "cancelled";
    this.reason = reason;
    this.error = undefined;
    const id = this.request?.id ?? "";
    this.controller?.abort();
    this.controller = undefined;
    this.options.onCancel?.(id, reason);
    return true;
  }

  /** Cancel an in-flight job when its scope is disposed/replaced. */
  dispose(reason = "scope-disposed"): boolean {
    return this.cancel(undefined, reason);
  }
}
