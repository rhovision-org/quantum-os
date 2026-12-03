// factorial-manifest.mjs — validate and digest a preregistered experiment manifest.
//
// The manifest freezes the item bank, per-task verifier and analysis plan before
// any scores are collected. The controller itself does not read this file; the
// manifest is evidence for the run and the digest is what reviewers can cite.

import { createHash } from "node:crypto";
import fs from "node:fs";

export const MANIFEST_SCHEMA = "qos.factorial/v1";

export const FACTORIAL_CONDITIONS = Object.freeze([
  "rag-single",
  "listener-single",
  "rag-multi",
  "listener-multi",
  "rag-single-closure",
  "listener-single-closure",
  "rag-multi-closure",
  "listener-multi-closure",
]);

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Stable SHA-256 over the manifest without a derived digest field. */
export function manifestDigest(manifest) {
  const copy = { ...manifest };
  delete copy.digest;
  return `sha256:${createHash("sha256").update(stable(copy)).digest("hex")}`;
}

export function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object") {
    return { ok: false, errors: ["manifest must be a JSON object"], digest: null };
  }
  if (manifest.schema !== MANIFEST_SCHEMA) errors.push(`schema must be ${MANIFEST_SCHEMA}`);
  if (manifest.frozen !== true) errors.push("frozen must be true before scoring");
  if (!manifest.preregisteredAt || Number.isNaN(Date.parse(manifest.preregisteredAt))) {
    errors.push("preregisteredAt must be an ISO date-time");
  }
  if (!manifest.design || typeof manifest.design !== "object") {
    errors.push("design is required");
  } else {
    for (const factor of ["memory", "candidates", "closure"]) {
      if (!Array.isArray(manifest.design[factor]) || manifest.design[factor].length !== 2) {
        errors.push(`design.${factor} must have exactly two levels`);
      }
    }
  }
  if (!Array.isArray(manifest.conditions)) {
    errors.push("conditions must list the eight factorial conditions");
  } else {
    const set = new Set(manifest.conditions);
    for (const condition of FACTORIAL_CONDITIONS) {
      if (!set.has(condition)) errors.push(`conditions is missing ${condition}`);
    }
    if (set.size !== manifest.conditions.length) errors.push("conditions contains duplicates");
  }
  if (!Array.isArray(manifest.tasks) || manifest.tasks.length === 0) {
    errors.push("tasks must be a non-empty frozen item bank");
  } else {
    const ids = new Set();
    manifest.tasks.forEach((task, index) => {
      const where = `tasks[${index}]`;
      if (!task || typeof task !== "object") {
        errors.push(`${where} must be an object`);
        return;
      }
      if (!task.id || typeof task.id !== "string") errors.push(`${where}.id is required`);
      else if (ids.has(task.id)) errors.push(`${where}.id is duplicated`);
      else ids.add(task.id);
      if (!task.prompt || typeof task.prompt !== "string") errors.push(`${where}.prompt is required`);
      if (!task.verifier || typeof task.verifier !== "object") {
        errors.push(`${where}.verifier is required`);
      } else if (!task.verifier.kind || typeof task.verifier.kind !== "string") {
        errors.push(`${where}.verifier.kind is required`);
      }
      if (task.memories != null && !Array.isArray(task.memories)) {
        errors.push(`${where}.memories must be an array when present`);
      }
    });
  }
  if (!Array.isArray(manifest.outcomes)) {
    errors.push("outcomes must be an array");
  } else {
    for (const outcome of ["verifiedAccuracy", "tokensPerVerified", "callsPerVerified"]) {
      if (!manifest.outcomes.includes(outcome)) errors.push(`outcomes is missing ${outcome}`);
    }
  }
  if (!manifest.analysisPlan || typeof manifest.analysisPlan !== "string") {
    errors.push("analysisPlan is required");
  }
  return { ok: errors.length === 0, errors, digest: manifestDigest(manifest) };
}

export function readManifest(file) {
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  return { manifest, ...validateManifest(manifest) };
}
