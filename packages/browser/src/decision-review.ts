import { roomSigner, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";

type Plan = { kind: "prediction"; close: string; prediction: string; date: string; at: number };
type Result = { kind: "outcome"; plan: string; outcome: string; at: number };
export type Review = { plan: RoomRecord<Plan>; result?: RoomRecord<Result> };

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const sentence = (v: unknown) => typeof v === "string" && v.trim().length > 0
  && !/[\x00-\x1f]/.test(v) && new TextEncoder().encode(v).length <= 512;

export function validReview(scope: string, value: unknown, author: string, close: string,
  closedAt: number, now: number): value is Review {
  if (!value || typeof value !== "object") return false;
  const { plan, result } = value as Review;
  if (!verifyRoomRecord<Plan>(scope, plan) || plan.author !== author) return false;
  const p = plan.data;
  if (!p || p.kind !== "prediction" || p.close !== close || !sentence(p.prediction)
    || !Number.isSafeInteger(p.at) || p.at < closedAt || p.at > now
    || typeof p.date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(p.date)) return false;
  const due = Date.parse(p.date + "T00:00:00Z");
  if (!Number.isFinite(due) || utcDay(due) !== p.date || due <= p.at) return false;
  if (result === undefined) return true;
  if (!verifyRoomRecord<Result>(scope, result) || result.author !== author) return false;
  const r = result.data;
  return !!r && r.kind === "outcome" && r.plan === plan.signature && sentence(r.outcome)
    && Number.isSafeInteger(r.at) && r.at >= due && r.at <= now;
}

export function signPlan(scope: string, seed: Uint8Array, close: string, prediction: string, date: string, at: number): Review {
  return { plan: roomSigner(seed, scope).sign<Plan>({ kind: "prediction", close, prediction, date, at }) };
}

export function signResult(scope: string, seed: Uint8Array, plan: Review["plan"], outcome: string, at: number): Review {
  return { plan, result: roomSigner(seed, scope).sign<Result>({ kind: "outcome", plan: plan.signature, outcome, at }) };
}
