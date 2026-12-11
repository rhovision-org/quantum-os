# Listener controller: a 2 × 2 × 2 experiment around the QuantumOS agent

**Status:** the eight-condition factorial controller is implemented and exercised by offline
tests. No API calls are made in CI. There is no claim of improved reasoning yet, and the item
bank/per-task verifiers are not frozen. PR #322 stays draft until that manifest is reviewed.

Tracking: [#390](https://github.com/rhovision-org/quantum-os/issues/390) (factorial framework),
[#388](https://github.com/rhovision-org/quantum-os/issues/388) (approved direction).

---

## 0. The point

The LLM remains the generative engine. The controller supplies the control state:

```text
prompt
  → open candidates
  → listener context + admitted memory
  → nearest unresolved candidate
  → evidence step
  → model selection or verifier-gated COMMIT
  → answer
```

Two mechanisms are under test:

1. **Listener-triggered memory admission** — a memory enters the active context only when its
   listener-relative distance reaches zero.
2. **Verifier-gated closure** — a candidate is committed only when a declared verifier accepts
   it, rather than because the model emitted `done: true`.

The 2 × 2 × 2 design tests those mechanisms and their interactions. This is an implementation of
the listener/closure architecture, not a claim that an LLM has feelings or that QLF explains its
weights.

---

## 1. Reuse the existing agent

QuantumOS already has the model path:

- `scripts/qos-cli/facilitator-advisor.mjs` — `makeAdvisor({ ai, backend, model })`;
- backends: `api` (Anthropic Messages API, `ANTHROPIC_API_KEY`) and `claude-code` (local
  `claude` CLI, existing login);
- `scripts/qos-cli/agent.mjs` — the room agent.

This PR adds a generic `complete({ system, prompt, maxTokens })` method to the same advisor. The
controller injects that method; there is no second model client. The mock LLM in the selftest is
only for deterministic offline checks.

```js
const advisor = makeAdvisor({ ai: true, backend: "claude-code" });
const result = await factorialArm({
  arm: "listener-multi-closure",
  llm: advisor,
  task,
  memories,
  verifier,
  budget: new Budget({ maxCalls: 6, maxTokens: 3000 }),
});
```

---

## 2. Controller contract

`scripts/qos-cli/listener-controller.mjs` exports:

- `Budget` — call and approximate token budget;
- `memoryDistance`, `retrieveMemories`, `admittedMemories` — conventional top-k retrieval versus
  listener-triggered admission;
- `FACTORIAL_ARMS`, `FACTORIAL_ALIASES`, `resolveArm`, `factorsFor` — the 2 × 2 × 2 design;
- `factorialArm` — run any canonical condition;
- `directArm` — the external no-retrieval baseline;
- named wrappers for every condition (`listenerArm`, `ragMultiArm`, `listenerMultiArm`,
  `ragClosureArm`, `ragMultiClosureArm`, `listenerClosureArm`, `controllerArm`);
- `parseCandidates`, `parseStep` — strict JSON parsing with a deterministic fallback.

Every factorial result reports:

```js
{
  arm,
  factors: { memory, candidates, closure },
  closureGate,
  committed,
  answer,
  events,
  retrieved,
  memoryAdmissions,
  budget: { calls, tokens },
  error
}
```

`closureGate: false` means the model selected the answer. `closureGate: true` means a verifier
had to accept it. The model's `done: true` is not enough for a closure arm.

---

## 3. The 2 × 2 × 2 design

| Factor | Level 0 | Level 1 |
|---|---|---|
| **A — Memory** | Conventional RAG | Listener-triggered recollection |
| **B — Candidates** | Single | Multiple, distance-scheduled |
| **C — Closure** | Model-selected answer | Verifier-gated commitment |

| Condition | A | B | C | Status |
|---|---|---|---|---|
| `rag-single` | RAG | single | model | existing arm B |
| `listener-single` | listener | single | model | **new** |
| `rag-multi` | RAG | multiple | model | **new** |
| `listener-multi` | listener | multiple | model | **new** |
| `rag-single-closure` | RAG | single | verifier | existing arm C |
| `listener-single-closure` | listener | single | verifier | existing arm D |
| `rag-multi-closure` | RAG | multiple | verifier | **new** |
| `listener-multi-closure` | listener | multiple | verifier | existing arm E |
| `direct` | none | single | model | external baseline, not factorial |

The earlier five-arm sequence was not a full factorial: it could measure `C−B`, `D−C` and `E−D`,
but it could not independently estimate A×B, A×C, B×C or A×B×C. The eight conditions now estimate:

- main effects: A, B, C
- pairwise interactions: AB, AC, BC
- joint interaction: ABC

The strongest QLF-specific question is the **A × B × C** interaction: does the complete listener
and closure relationship exceed the contributions of its components and pairwise interactions?

Aliases: `rag` → `rag-single`, `rag-closure` → `rag-single-closure`,
`listener-closure` → `listener-single-closure`, `controller` → `listener-multi-closure`.

### Frozen design parameters

These are fixed before scoring:

- `k = 3`;
- `maxCalls = 6`, `maxTokens = 3000`, `maxSteps = 4`;
- temperature `0`, or the provider's lowest deterministic setting;
- 3 repeated seeds per task;
- same model/version, task set, prompt format, retrieval corpus, and verifier per task;
- listener distance rule `max(0, 3 − |tokens(memory) ∩ tokens(listener)|)`;
- same budget cap for every condition; closure retries count against it;
- item bank, verifier declarations and analysis plan frozen in a manifest before scoring;
- no `memoryDistance` tuning after seeing which memories should have been recalled.

---

## 4. Outcome accounting

The internal verifier is **treatment C**, not an independent outcome evaluator. Every condition,
including no-gate conditions, must be scored by an independent evaluator.

Two primary quantities must be reported separately:

```text
verified accuracy = verified correct tasks / tasks

resource efficiency = verified correct tasks / tokens
                    = verified correct tasks / calls
```

The previous +5 threshold on `Q = verified / (tokens or calls)` mixed a proportion with a ratio
whose denominator changed by condition. The decision threshold must be stated as:

- +5 percentage points absolute in **verified accuracy**, or
- a preregistered standardised effect size,

with a paired 95% confidence interval excluding zero. Report tokens and calls per verified result
as separate secondary outcomes.

`scripts/qos-cli/factorial-metrics.mjs` provides:

- `summarize(rows)` — accuracy, Wilson interval, tokens, calls, and both efficiency ratios;
- `byArm(rows)` — per-condition summaries;
- `pairedDifference(rows, armA, armB)` — matched task/seed accuracy difference with a normal 95%
  interval;
- `scoreRow(...)` — the external evaluator's row shape.

Rows are `{ arm, taskId, seed, verified, tokens, calls }`. The module is descriptive; the final
analysis must follow the preregistered plan.

### Decomposition rule

- If **A (listener)** improves verified accuracy at matched B/C, listener admission matters.
- If **B (multiple candidates)** improves verified accuracy at matched A/C, candidate breadth
  matters.
- If **C (closure)** improves verified accuracy at matched A/B, verifier gating matters.
- If only the full `listener-multi-closure` condition improves, the advantage is relational and
  must be reported as an interaction, not as three independent feature wins.
- If a simpler condition matches the full controller at lower cost, use the simpler condition.
- Report negative results and failed interactions; they determine subsequent experiments.

The strongest falsifier remains:

> If the complete controller does not outperform the strongest conventional control at matched
> model, verifier, retry, token/call budget and memory corpus, or if its advantage disappears after
> controlling for additional inference, we do not claim that QLF closure improves LLM intelligence.

---

## 5. Preregistration manifest

The controller does not enforce the item bank by itself. `scripts/qos-cli/factorial-manifest.mjs`
validates a frozen manifest before scoring:

```json
{
  "schema": "qos.factorial/v1",
  "frozen": true,
  "preregisteredAt": "2026-12-02T00:00:00Z",
  "design": {
    "memory": ["rag", "listener"],
    "candidates": ["single", "multiple"],
    "closure": ["model", "verifier"]
  },
  "conditions": [
    "rag-single", "listener-single", "rag-multi", "listener-multi",
    "rag-single-closure", "listener-single-closure",
    "rag-multi-closure", "listener-multi-closure"
  ],
  "tasks": [
    {
      "id": "task-001",
      "prompt": "...",
      "verifier": { "kind": "tests", "command": "..." },
      "memories": []
    }
  ],
  "outcomes": ["verifiedAccuracy", "tokensPerVerified", "callsPerVerified"],
  "analysisPlan": "Paired contrasts at matched task and seed; report Wilson intervals and negatives."
}
```

Validate and get a stable digest:

```bash
node scripts/qos-cli/listener-controller.cli.mjs --manifest-check path/to/manifest.json
```

The digest is SHA-256 over canonical JSON and is the citation anchor for the run. A manifest with
`frozen: false`, missing conditions, duplicate IDs, missing verifiers or missing efficiency
outcomes is refused.

The template above is illustrative. The actual item bank, prompts, verifier declarations and
analysis plan must be authored and reviewed. **Do not collect scores before that freeze.**

---

## 6. Delayed relevance and task mix

Include tasks where an early memory is irrelevant to the initial prompt but becomes decisive after
a later clue changes the listener:

```text
d(M_i | B_0) > 0
later clue → d(M_i | B_t) = 0 → MEMORY_ADMIT(M_i)
```

This is the distinctive listener prediction. Ordinary recency windows should miss it; the listener
controller should recall it at the later step. The selftest exercises this path.

The main benchmark must include long-range memory, contradiction resolution, multi-step reasoning,
coding with executable tests, source-grounded research and formal/logical reasoning, plus easy tasks
where extra reasoning should not help. A QLF-repository benchmark may be a secondary development
set, not the sole benchmark.

---

## 7. Run it

Offline checks (no API, no login):

```bash
node --check scripts/qos-cli/listener-controller.mjs
node --check scripts/qos-cli/listener-controller.cli.mjs
node scripts/qos-cli/listener-controller.selftest.mjs
node scripts/qos-cli/factorial-metrics.selftest.mjs
node scripts/qos-cli/factorial-manifest.selftest.mjs
node scripts/qos-cli/facilitator-advisor.selftest.mjs
```

Print the design:

```bash
node scripts/qos-cli/listener-controller.cli.mjs --list-arms
```

Real runs reuse the same advisor:

```bash
for arm in rag-single listener-single rag-multi listener-multi \
           rag-single-closure listener-single-closure \
           rag-multi-closure listener-multi-closure; do
  node scripts/qos-cli/listener-controller.cli.mjs \
    --task "what is 2+2?" \
    --verify arithmetic \
    --backend claude-code \
    --memories memories.json \
    --max-calls 6 --max-tokens 3000 \
    --arm "$arm"
done
```

No-gate conditions may use `--verify none`; closure arms refuse to run without a verifier. The
external evaluator scores the answers separately; the CLI reports `metrics.verified: null` rather
than inventing an outcome.

---

## 8. What this slice does not do

- No API call in CI.
- No claim that reasoning or intelligence improves.
- No generic natural-language verifier. Each task needs a declared closure predicate: arithmetic
  recomputation, tests, source/contradiction checks, or a formal status gate.
- The design and all eight conditions are implemented, but the item bank and per-task verifiers are
  not frozen. **PR #322 stays draft until the manifest is reviewed.**
- No replacement of `agent.mjs` or the room advisor. A `--reason`/`/reason` room mode is a later
  integration.
- No training and no transformer change.
- No formal code-review approval. This is a methodological implementation, pending independent
  review and scoring.

## 9. Next

1. Author the frozen manifest: tasks, prompts, memories, verifiers, outcomes and analysis plan.
2. Review the manifest digest and publish it before any scoring.
3. Run all eight conditions with matched model, budget and seeds.
4. Score every condition with an independent evaluator.
5. Analyze main effects and interactions, report confidence intervals and negative results.
6. Let the observed relationships choose the next factorial triple; do not assume the full
   controller is superior.
