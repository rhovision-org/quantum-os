// selftest: the person role factory (`--role person`), MyBot.md's bot for anyone.
// Run: node agent-roles.selftest.mjs
import { ROLES, personRole, personCommand, trustPersona } from "./agent-roles.mjs";

let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };

ok(personCommand("Ann Smith") === "ann", "the command is the first name, lowercased");
ok(personCommand("José María") === "jose", "accents are dropped from the command");
const ann = personRole({ person: "Ann Smith" });
ok(ann.cmd === "ann" && ann.name === "annbot", "defaults: /ann, annbot");
ok(ann.person === "Ann Smith" && /Ann Smith/.test(ann.blurb), "the blurb names whose bot it is");
ok(/not Ann Smith themselves/.test(ann.persona), "the persona says it is not the person");
ok(/Never invent/.test(ann.persona) && /cannot make promises/.test(ann.persona), "facts-only and no-authority rules are in the persona");
ok(/REMEMBER:/.test(ann.persona) && ann.visitorMemory, "what visitors say goes to the review list");
ok(!/Jim|QLF|jimscarver/.test(ann.persona), "none of Jim's own details leak into another person's bot");
ok(ann.sourceLabel === "person-story" && /<person-story>/.test(ann.persona), "the story is fenced as data under its own label");
ok(Array.isArray(ann.source) && ann.source.length === 0, "no default source: only what --source names");
ok(/alone with one person, you answer their messages directly/.test(ann.persona) && /\/ann ask <question>/.test(ann.persona) && /@annbot/.test(ann.persona),
  "the persona states the one-person room rule with its own command and name");
ok(/Alone with one person, you answer their messages directly/.test(ROLES.jim.persona) && /\/jim ask <question>/.test(ROLES.jim.persona),
  "the jim persona states the one-person room rule");
ok(ann.persona.includes(trustPersona("Ann Smith")) && ROLES.jim.persona.includes(trustPersona("Jim")),
  "every person's bot, Jim's included, carries the same trust goal and limits");
ok(/Suggest, never push/.test(ann.persona) && /Never decide for them/.test(ann.persona) && /Never tell anyone whom to trust/.test(ann.persona),
  "the trust goal suggests, never decides, and never says whom to trust");
ok(/everyone starts with zero trust/.test(ann.persona) && /usually means someone is new, not that they did anything wrong/.test(ann.persona),
  "the bot explains that zero trust means new, not bad");
ok(!/trust in each other/.test(ROLES.facilitator.persona ?? ""), "the trust goal is for bots that speak for a person, not the working roles");
const b = personRole({ person: "Ann Smith", cmd: "annie", name: "Annie's bot" });
ok(b.cmd === "annie" && b.name === "Annie's bot", "--cmd and --name override the defaults");
ok(throws(() => personRole({}), /--person/), "no person, no bot");
ok(throws(() => personRole({ person: "Jim Smith" }), /jim role/), "a command another role owns is refused");
ok(throws(() => personRole({ person: "Scribe Jones" }), /scribe role/), "a role name is refused as a command too");
ok(throws(() => personRole({ person: "李" }), /can't be a command/), "a name with no usable letters asks for --cmd");
ok(!("person" in ROLES), "the person role is built per run, not registered");
ok(ROLES.jim.person === "Jim" && ROLES.jim.pronoun.they === "he", "the jim role keeps its own name and pronouns");

console.log(fail ? `\n${fail} FAILED` : "\nagent-roles selftest: all passed");
process.exit(fail ? 1 : 0);
