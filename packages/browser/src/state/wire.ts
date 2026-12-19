// wire.ts — versioned envelope decoding at the boundary (C-WIRE, C-COMPAT).
//
// Messages are versioned envelopes. Decoding happens once here; interior code
// receives a typed value. Each kind declares how it treats unknown fields and
// unknown versions. Legacy envelopes without `v` are read as version 1.

export type UnknownFieldPolicy = "ignore" | "preserve" | "reject";
export type UnknownVersionPolicy = "refuse" | "ignore" | "preserve";

export interface WireKindSpec {
  kind: string;
  /** Highest version this build understands. */
  version: number;
  /** Optional known field list (excluding kind/v). Omit for open records. */
  fields?: readonly string[];
  unknownFields?: UnknownFieldPolicy;
  unknownVersion?: UnknownVersionPolicy;
}

export type WireDecodeResult =
  | {
      ok: true;
      kind: string;
      version: number;
      fields: Record<string, unknown>;
      unknownFields: string[];
      /** True when a newer version was preserved at the boundary for later handling. */
      preservedUnknownVersion?: boolean;
    }
  | { ok: false; reason: string; kind?: string; version?: number };

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function decodeWireEnvelope(
  raw: unknown,
  specs: ReadonlyMap<string, WireKindSpec> | Readonly<Record<string, WireKindSpec>>,
): WireDecodeResult {
  if (!isObject(raw)) return { ok: false, reason: "envelope is not an object" };
  const kind = raw.kind;
  if (typeof kind !== "string" || kind.length === 0) {
    return { ok: false, reason: "envelope has no kind" };
  }
  const spec = typeof (specs as ReadonlyMap<string, WireKindSpec>).get === "function"
    ? (specs as ReadonlyMap<string, WireKindSpec>).get(kind)
    : (specs as Readonly<Record<string, WireKindSpec>>)[kind];
  if (!spec) return { ok: false, reason: `unknown kind ${kind}`, kind };

  const version = raw.v === undefined ? 1 : raw.v;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    return { ok: false, reason: "invalid envelope version", kind };
  }

  if (version > spec.version) {
    const policy = spec.unknownVersion ?? "refuse";
    if (policy === "refuse") {
      return { ok: false, reason: `unsupported ${kind} version ${version}`, kind, version };
    }
    if (policy === "ignore") {
      return { ok: false, reason: `ignored ${kind} version ${version}`, kind, version };
    }
    // preserve: keep the whole envelope for a newer reader, report as preserved
    const fields: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key === "kind" || key === "v") continue;
      fields[key] = value;
    }
    return {
      ok: true,
      kind,
      version,
      fields,
      unknownFields: Object.keys(fields),
      preservedUnknownVersion: true,
    };
  }

  const known = spec.fields ? new Set(spec.fields) : null;
  const unknown: string[] = [];
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "kind" || key === "v") continue;
    if (known && !known.has(key)) unknown.push(key);
    fields[key] = value;
  }
  const fieldPolicy = spec.unknownFields ?? "ignore";
  if (unknown.length > 0 && fieldPolicy === "reject") {
    return { ok: false, reason: `unknown fields: ${unknown.join(", ")}`, kind, version };
  }
  if (fieldPolicy === "ignore") {
    for (const key of unknown) delete fields[key];
  }
  return { ok: true, kind, version, fields, unknownFields: unknown };
}
