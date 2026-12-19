// Shared by browsers and the headless room-memory carrier. Crypto providers
// use the same signed-room-record format on each runtime.
const KEY_HEX = /^[0-9a-f]{64}$/;
const ORDER = { invite: 0, decline: 1, accept: 2, remove: 3, exit: 4, succeed: 5 };
const MAX_DEFERRED = 64;
export const MEMBERSHIP_RECEIPT = /^[0-9a-f]{128}$/;
export const MEMBERSHIP_BATCH = 32;
const less = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const present = (value, limit) =>
  typeof value === "string" && value.length > 0 && value.length <= limit;
const peerId = (value) =>
  present(value, 256) && !["__proto__", "prototype", "constructor"].includes(value);
const hash = (value, pattern) => typeof value === "string" && pattern.test(value);
export const membershipScope = (room) => "group-membership:" + room;
export const signedGroupId = (id) => id.startsWith("grp-v1-");

export function createMembershipProtocol({ digest, verifyRoomRecord }) {
  function rootId(root) {
    return "grp-v1-" + digest([root.author, root.data.nonce]).slice(0, 24);
  }

  /** @returns {import("./gov.js").Group | null} */
  function groupFromRoot(room, id, raw) {
    const d = raw?.data;
    if (!d || d.kind !== "root" || Object.keys(d).length !== 6 || !hash(d.nonce, /^[0-9a-f]{32}$/) || !peerId(d.peer) || !present(d.name, 240) ||
        !present(d.label, 128) || !Number.isSafeInteger(d.createdAt) || d.createdAt < 0 || !verifyRoomRecord(membershipScope(room), raw) || rootId(raw) !== id) return null;
    /** @type {import("./gov.js").Member} */
    const founder = { peerId: d.peer, label: d.label, role: "admin", at: d.createdAt,
      roomKey: raw.author, admission: raw.signature };
    return { id, name: d.name, creator: d.peer, creatorLabel: d.label, createdAt: d.createdAt,
      members: { [d.peer]: founder }, delegations: {}, issues: [], membership: { root: raw, records: [] } };
  }

  function allowedRecord(room, group, value) {
    const d = value?.data;
    if (!d || d.group !== group || !Number.isSafeInteger(d.seq) ||
        d.seq < 1 || d.seq > 1_000_000_000) return false;
    const valid = () => verifyRoomRecord(membershipScope(room), value);
    switch (d.op) {
      case "invite":
        return Object.keys(d).length === 8 && hash(d.target, KEY_HEX) && peerId(d.peer) && present(d.label, 128) &&
          (d.role === "admin" || d.role === "member") && (d.after === "" || hash(d.after, MEMBERSHIP_RECEIPT)) && valid();
      case "accept":
      case "decline":
        return Object.keys(d).length === 4 && hash(d.invite, MEMBERSHIP_RECEIPT) && valid();
      case "remove":
        return Object.keys(d).length === 4 && hash(d.target, KEY_HEX) && valid();
      case "exit":
        return Object.keys(d).length === 3 && valid();
      case "succeed":
        return Object.keys(d).length === 5 && hash(d.target, KEY_HEX) &&
          hash(d.snapshot, KEY_HEX) && valid();
      default:
        return false;
    }
  }

  // A no-admin succession vote binds the exact active seats, including
  // admission receipts. No creator privilege, unsigned legacy seat, or
  // previous membership may silently count.
  function succession(group, seats) {
    if ([...seats.values()].some(m => m.role === "admin") || seats.size < 2 ||
        [...seats].some(([key,m]) => !hash(key, KEY_HEX) || !hash(m.admission, MEMBERSHIP_RECEIPT))) return null;
    const entries = [...seats].map(([key,m]) => [key,m.admission]).sort((a,b)=>less(a[0],b[0]));
    return {snapshot:digest(["qos/no-admin-succession/1",group,entries]),
      threshold:Math.max(2,Math.ceil(2*entries.length/3))};
  }

  function replay(log, existing, records, group) {
    const seats = new Map();
    const departures = new Map();
    const pending = new Map();
    const applied = [];
    const waiting = [];
    const votes = new Map();
    const metadata = new Map(Object.values(existing).filter(m => m.roomKey).map(m => [m.roomKey, m]));
    const root = log.root;
    if (root) {
      seats.set(root.author, { peerId: root.data.peer, label: root.data.label, role: "admin", at: root.data.createdAt,
        roomKey: root.author, admission: root.signature });
    }
    for (const member of Object.values(log.baseline ?? {})) {
      seats.set(member.roomKey ?? member.peerId, { ...member });
    }
    let seq = 0;
    for (const record of records.slice().sort((a, b) => a.data.seq - b.data.seq ||
        ORDER[a.data.op] - ORDER[b.data.op] || less(a.signature, b.signature))) {
      const d = record.data;
      const me = seats.get(record.author);
      if (d.op === "invite") {
        if (me?.role !== "admin" || d.target === record.author || d.after !== (departures.get(d.target) ?? "")) continue;
        const current = seats.get(d.target);
        if (current && (current.role === "admin" || d.role !== "admin")) continue;
        pending.set(record.signature, record);
      } else if (d.op === "accept" || d.op === "decline") {
        const offer = pending.get(d.invite);
        if (!offer || offer.data.target !== record.author || offer.data.seq >= d.seq ||
            offer.data.after !== (departures.get(record.author) ?? "")) continue;
        if (d.op === "accept") {
          if (me && (me.role === "admin" || offer.data.role !== "admin")) continue;
          const peer = offer.data.peer;
          const displaced = [...seats.entries()].find(([key, member]) => key !== record.author && member.peerId === peer);
          if (displaced && displaced[1].roomKey) continue;
          if (displaced) seats.delete(displaced[0]);
          seats.set(record.author, { peerId: peer, label: offer.data.label, role: offer.data.role, at: d.seq,
            roomKey: record.author, admission: me?.admission ?? record.signature });
        }
        pending.delete(d.invite);
      } else if (d.op === "succeed") {
        const policy = succession(group,seats);
        if (!me || !seats.has(d.target)) continue;
        if (!policy || d.snapshot !== policy.snapshot) {
          // A vote can arrive before the last admin's exit. Keep evidence,
          // not authority, until the bound membership snapshot is replayed.
          waiting.push(record);
          continue;
        }
        const byAuthor = votes.get(d.snapshot) ?? new Map();
        const previous = byAuthor.get(record.author);
        // Conflicting votes never create an extra vote. An observed earlier
        // vote is immutable for this snapshot in canonical replay.
        if (previous !== undefined) continue;
        byAuthor.set(record.author,d.target);
        votes.set(d.snapshot,byAuthor);
        const supporters = [...byAuthor].filter(([key,target])=>seats.has(key)&&target===d.target);
        if (supporters.length >= policy.threshold && byAuthor.get(d.target) === d.target) {
          const member = seats.get(d.target);
          seats.set(d.target,{...member,role:"admin"});
        }
      } else {
        const subject = d.op === "exit" ? record.author : d.target;
        if (d.op === "remove" && (me?.role !== "admin" || subject === root?.author)) continue;
        if (!seats.delete(subject)) {
          // A valid self-exit may overtake the acceptance it terminates.
          // It never grants authority while waiting for that earlier event.
          if (d.op === "exit" && !departures.has(subject)) waiting.push(record);
          continue;
        }
        departures.set(subject, record.signature);
        for (const [id, invite] of pending) {
          if (invite.data.target === subject || invite.author === subject) pending.delete(id);
        }
      }
      seq = Math.max(seq, d.seq);
      applied.push(record);
    }
    const members = Object.create(null);
    for (const [author, member] of seats) {
      const current = metadata.get(author);
      const keep = current && (current.admission === member.admission || !current.admission);
      const merged = keep ? { ...member, peerId: current.peerId, anchor: current.anchor, revAddr: current.revAddr } : member;
      if (!Object.hasOwn(members, merged.peerId)) members[merged.peerId] = merged;
    }
    return { members, pending, departures, applied, waiting, seq,
      succession: succession(group,seats) };
  }

  /** Legacy groups anchor their existing roster on the first voluntary operation. */
  function legacyMembership(group) {
    return { baseline: Object.fromEntries(Object.entries(group.members)
      .map(([id, member]) => [id, { ...member, role: id === group.creator ? "admin" : member.role }])), records: [] };
  }

  function bindMembershipPeer(group, peer, key) {
    if (!peerId(peer) || !KEY_HEX.test(key)) return false;
    const member = group.members[peer];
    if (!member || member.roomKey === key || member.roomKey) return false;
    member.roomKey = key;
    const baseline = group.membership?.baseline?.[peer];
    if (baseline && !baseline.roomKey) baseline.roomKey = key;
    return true;
  }

  function nextMembershipAction(group, key) {
    const log = group.membership ?? legacyMembership(group);
    const state = replay(log, group.members, log.records, group.id);
    const pending = [...state.pending.values()].filter(r => r.data.target === key)
      .sort((a, b) => b.data.seq - a.data.seq || less(a.signature, b.signature));
    return { seq: state.seq + 1, pending, succession:state.succession,
      departed: (target) => state.departures.get(target) ?? "" };
  }

  function mergeMembership(group, room, incoming, live = true) {
    if (live && incoming.length > MEMBERSHIP_BATCH) return false;
    const log = group.membership ?? legacyMembership(group);
    const priorDeferred = log.deferred ?? [];
    const records = new Map([...log.records,...priorDeferred].map(r => [r.signature, r]));
    const before = records.size;
    for (const raw of incoming) {
      if (allowedRecord(room, group.id, raw) && !records.has(raw.signature)) records.set(raw.signature, raw);
    }
    if (records.size === before) return false;
    const projection = replay(log, group.members, [...records.values()], group.id);
    // Retain bounded, independently verified but not admitted evidence.
    // Missing causal records can arrive later or via a room-memory carrier.
    // A deferred receipt is never an active seat, vote, or delegation.
    const candidates = [...projection.waiting, ...[...records.values()].filter(r =>
      (r.data.op==="accept"||r.data.op==="decline") && !records.has(r.data.invite))];
    const deferred = [...new Map(candidates.map(r=>[r.signature,r])).values()]
      .sort((a,b)=>less(a.signature,b.signature)).slice(0,MAX_DEFERRED);
    const ids = list => list.map(r=>r.signature).join();
    if (ids(projection.applied) === ids(log.records) && ids(deferred) === ids(priorDeferred)) return false;
    log.records = projection.applied;
    log.deferred = deferred;
    group.membership = log;
    group.members = projection.members;
    pruneDelegations(group);
    return true;
  }

  function delegationApplies(group, from, d) {
    const author = group.members[from];
    const target = group.members[d.delegate];
    return !!author && !!target && from !== d.delegate &&
      author.admission === d.fromAdmission && target.admission === d.toAdmission;
  }

  function pruneDelegations(group) {
    for (const [id, d] of Object.entries(group.delegations)) {
      if (!delegationApplies(group, id, d)) delete group.delegations[id];
    }
    for (const [id, rows] of Object.entries(group.topicDelegations ?? {})) {
      for (const [from, d] of Object.entries(rows)) if (!delegationApplies(group, from, d)) delete rows[from];
      if (!Object.keys(rows).length) delete group.topicDelegations[id];
    }
  }

  function mergeMembershipSnapshot(group, room, records) {
    return Array.isArray(records) && mergeMembership(group, room, records, false);
  }

  return { rootId, groupFromRoot, bindMembershipPeer, nextMembershipAction,
    mergeMembership, mergeMembershipSnapshot, delegationApplies, pruneDelegations };
}
