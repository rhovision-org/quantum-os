// ui/polls.ts — pure projections for poll surfaces (poll card, sidebar list).
//
// These functions compute plain view models from a poll snapshot and a few
// view parameters; they never read storage, the DOM, or ambient app state.
// The painter uses the model, so the same poll renders the same semantic
// content regardless of appearance/tier.

import {
  decisionFor, liveCounts, resultsHiddenFor, sortedOptions, summarizeWinners, tally,
  type Poll, type PollMethod, type PollResult,
} from "../polls.js";

export interface PollCardContext {
  viewerPeerId: string;
  decisionRecorded(name: string): boolean;
  retracted?: boolean;
  /** How much of a group's poll this viewer may be shown (#484 step 8); absent = everything. */
  shown?: "all" | "count" | "nothing";
  /** A line saying who sees what, shown on a group's poll before anyone votes. */
  opennessNote?: string;
}

export interface PollOptionView {
  id: string;
  text: string;
  by: string;
  count: number;
  /** "?" while counts are hidden until the viewer votes; else the count. */
  countText: string;
  fraction: number;
  winner: boolean;
  voted: boolean;
  rank: number;
  rankLabel: string;
  voteLabel: string | null;
}

export interface PollCardView {
  kind: "card";
  id: string;
  question: string;
  method: PollMethod;
  methodBadge: string;
  badges: string[];
  options: PollOptionView[];
  canAddOption: boolean;
  footer: string;
  roundsText: string | null;
  canClearRanking: boolean;
  canLockNominations: boolean;
  canClose: boolean;
  decision: { name: string; text: string; recorded: boolean } | null;
  removeLabel: string;
}

export interface MissingPollCardView {
  kind: "missing";
  id: string;
  text: string;
}

export type PollCardProjection = PollCardView | MissingPollCardView;

const RANK_CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨"];

export function projectPollCard(poll: Poll | undefined, ctx: PollCardContext): PollCardProjection {
  if (!poll) {
    return {
      kind: "missing",
      id: "",
      text: ctx.retracted ? "🗳 poll removed" : "🗳 poll unavailable",
    };
  }
  const opts = sortedOptions(poll);
  // Hide-until-voted: before you vote, no option shows a count or a bar.
  const shown = ctx.shown ?? "all";
  const hidden = resultsHiddenFor(poll, ctx.viewerPeerId) || shown !== "all";
  const counts = hidden ? {} : liveCounts(poll);
  const maxCount = Math.max(1, ...Object.values(counts));
  const mine = poll.ballots[ctx.viewerPeerId] ?? [];
  const result: PollResult | null = poll.status === "closed" ? (poll.result ?? tally(poll)) : null;

  const badges: string[] = [poll.method === "ranked" ? "ranked-choice" : "approval"];
  if (poll.status === "closed") badges.push("closed");
  else if (!poll.nominationsLocked) badges.push("open for ideas");
  if (ctx.opennessNote) badges.push(ctx.opennessNote);
  if (poll.hideUntilVoted && poll.status === "open") badges.push(hidden ? "counts hidden until you vote" : "counts shown: you voted");

  const options: PollOptionView[] = opts.map((opt) => {
    const voted = mine.includes(opt.id);
    const isMine = voted;
    const rank = mine.indexOf(opt.id);
    return {
      id: opt.id,
      text: opt.text,
      by: opt.by,
      count: counts[opt.id] ?? 0,
      countText: hidden ? "?" : String(counts[opt.id] ?? 0),
      fraction: (counts[opt.id] ?? 0) / maxCount,
      winner: !!result && shown !== "nothing" && result.winners.includes(opt.id),
      voted,
      rank,
      rankLabel: poll.method === "ranked" && rank >= 0 ? (RANK_CIRCLED[rank] ?? `#${rank + 1}`) : "",
      voteLabel: poll.status !== "open"
        ? null
        : poll.method === "approval"
          ? (isMine ? "✓ approved" : "approve")
          : (isMine ? "ranked" : "rank"),
    };
  });

  let footer: string;
  if (shown === "nothing") {
    footer = poll.status === "closed" ? "decided — the group keeps the result within the group" : "being decided — the group shows non-members nothing yet";
  } else if (shown === "count") {
    footer = poll.status === "closed" && result
      ? `${summarizeWinners(poll, result)} · ${result.totalBallots} vote${result.totalBallots === 1 ? "" : "s"} — the group shows non-members the result and the count`
      : `${Object.keys(poll.ballots).length} answered so far — the group shows non-members only the count`;
  } else if (poll.status === "closed" && result) {
    footer = summarizeWinners(poll, result);
  } else if (mine.length > 0) {
    footer = "you voted: " + mine
      .map((id) => poll.options.find((o) => o.id === id)?.text ?? id)
      .join(poll.method === "ranked" ? " > " : ", ");
  } else if (opts.length > 0) {
    footer = (poll.method === "ranked"
      ? "click options in your order of preference"
      : "click every option you'd be happy with")
      + (hidden ? ` · ${Object.keys(poll.ballots).length} voted so far; the counts show once you vote (on your screen only: ballots are not secret)` : "");
  } else {
    footer = "no options yet — add the first one above";
  }

  let roundsText: string | null = null;
  if (shown === "all" && poll.status === "closed" && result && result.method === "ranked" && result.rounds.length > 1) {
    roundsText = result.rounds.map((r, k) => {
      const line = opts.map((o) => (r.counts[o.id] < 0 ? `${o.text}:✗` : `${o.text}:${r.counts[o.id] ?? 0}`)).join("  ");
      return `round ${k + 1}: ${line}${r.eliminated ? `  — out: ${poll.options.find((o) => o.id === r.eliminated)?.text ?? ""}` : ""}`;
    }).join("\n");
  }

  const isCreator = poll.creator === ctx.viewerPeerId;
  const decision = poll.status === "closed" ? (() => {
    const d = decisionFor(poll);
    return { name: d.name, text: d.text, recorded: ctx.decisionRecorded(d.name) };
  })() : null;

  return {
    kind: "card",
    id: poll.id,
    question: poll.question,
    method: poll.method,
    methodBadge: poll.method === "ranked" ? "ranked-choice" : "approval",
    badges,
    options,
    canAddOption: poll.status === "open" && !poll.nominationsLocked,
    footer,
    roundsText,
    canClearRanking: poll.status === "open" && poll.method === "ranked" && mine.length > 0,
    canLockNominations: poll.status === "open" && isCreator && !poll.nominationsLocked && opts.length > 0,
    canClose: poll.status === "open" && isCreator,
    decision,
    removeLabel: isCreator ? "remove" : "hide",
  };
}

export interface PollSidebarRow {
  id: string;
  label: string;
  title: string;
  status: Poll["status"];
  question: string;
  removeLabel: string;
  removeTitle: string;
}

export function projectPollSidebar(polls: Iterable<Poll>, viewerPeerId: string): PollSidebarRow[] {
  return [...polls]
    .sort((a, b) => (b.createdAt - a.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((poll) => {
      const ballots = Object.keys(poll.ballots).length;
      const label = `${poll.status === "open" ? "●" : "✓"} ${poll.question.slice(0, 24)} (${poll.options.length}◦ ${ballots}✓)`;
      return {
        id: poll.id,
        status: poll.status,
        question: poll.question,
        label,
        title: `${poll.method} · ${poll.options.map((o) => o.text).join(", ") || "no options yet"}`,
        removeLabel: poll.creator === viewerPeerId ? "remove" : "hide",
        removeTitle: poll.creator === viewerPeerId
          ? "retract this poll for everyone"
          : "hide this poll from your view",
      };
    });
}

/** One-line summary for /poll list. */
export function projectPollListLine(poll: Poll): string {
  return `${poll.status === "open" ? "●" : "✓"} ${poll.id}  "${poll.question}"  [${poll.method}]  `
    + `${poll.options.length} options · ${Object.keys(poll.ballots).length} ballots`;
}
