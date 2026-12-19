import { digest, randomHex, type RoomRecord } from "./room-signatures.js";
import { SealedIdeation, validIdea, type IdeationEvent } from "./sealed-ideation.js";

const format = "quantum-os/trial-registration/1";
type Forecast = { prediction: string; salt: string; startedAt: number };
type Registration = { format: typeof format; scope: string; opening: RoomRecord<IdeationEvent>; forecast: Forecast };

// Preserve the existing 128-bit nonce field. Independent randomness hides
// even a yes/no prediction from participants until the file is shared.
function commitment(scope: string, question: string, forecast: Forecast): string {
  return digest([format, scope, question, forecast]).slice(0, 32);
}

export function prepareTrial(scope: string, question: string, prediction: string, startedAt: number) {
  if (!validIdea(prediction)) throw Error("Enter a prediction of 1–512 UTF-8 bytes.");
  const forecast = { prediction, startedAt, salt: randomHex(32) };
  return { forecast, nonce: commitment(scope, question, forecast) };
}

export function verifyTrial(value: unknown, scope: string, signature: string): value is Registration {
  try {
    const r = value as Registration;
    if (r.format !== format || r.scope !== scope || r.opening.signature !== signature
      || r.opening.data.kind !== "open" || !new SealedIdeation(scope).ingest(r.opening)) return false;
    const { question, nonce, commitBy, revealBy } = r.opening.data;
    const f = r.forecast;
    return validIdea(f.prediction) && typeof f.salt === "string" && /^[a-f0-9]{64}$/.test(f.salt)
      && Number.isSafeInteger(f.startedAt) && f.startedAt === commitBy - (revealBy - commitBy)
      && nonce === commitment(scope, question, f);
  } catch { return false; }
}

export function trialFile(scope: string, opening: Registration["opening"], forecast: Forecast): string {
  // Only include the signed opening and its disclosure, never the room transcript.
  return JSON.stringify({ format, scope, opening, forecast }, null, 2);
}
