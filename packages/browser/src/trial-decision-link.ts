// A3 portable link: a consent opener commits to one closed ideation view.
// It does not equate room signing identities, prove membership, or invent
// unanimous agreement. The 128-bit commitment fits the existing nonce ABI.
import { digest, randomHex, roomSigner, type RoomRecord } from "./room-signatures.js";
import { RoomConsent, consentId, type ConsentEvent, type ConsentPublicationEvidence } from "./room-consent.js";
import { SealedIdeation, type IdeationEvent } from "./sealed-ideation.js";
import { verifyTrial } from "./trial-registration.js";

type Store = Pick<Storage,"getItem"|"setItem">;
const HEX = /^[a-f0-9]{64}$/;
const ID = /^[a-f0-9]{24}$/;
const format = "qos-trial-decision-link/1";
type Link = { schema: typeof format; ideationScope: string; consentScope: string;
  records: RoomRecord<IdeationEvent>[]; proposal: string; salt: string };
const commitment = (link: Link) => digest(link).slice(0,32);
const keyFor = (scope: string,id: string) => "qos-trial-decision-link/1:"+scope+":"+id;

function checkedSource(link: Link) {
  if (!link || Object.keys(link).length!==6 || link.schema!==format ||
      typeof link.ideationScope!=="string" || !HEX.test(link.ideationScope) ||
      typeof link.consentScope!=="string" || !HEX.test(link.consentScope) ||
      typeof link.salt!=="string" || !HEX.test(link.salt) || !Array.isArray(link.records) || link.records.length!==3 ||
      new TextEncoder().encode(JSON.stringify(link)).length>250_000)
    throw Error("Invalid linked ideation evidence");
  const [opening,lock,closing] = link.records;
  if (opening?.data?.kind!=="open" || lock?.data?.kind!=="lock" ||
      closing?.data?.kind!=="close" || lock.data.id!==opening.data.id ||
      closing.data.id!==opening.data.id) throw Error("Invalid ideation snapshot order");
  const replay = new SealedIdeation(link.ideationScope);
  if (!link.records.every(r=>replay.ingest(r))) throw Error("Invalid signed ideation snapshot");
  const round = replay.rounds.get(opening.data.id);
  if (!round?.close || round.conflict || !round.close.data.reveals.some(r=>r.data.text===link.proposal))
    throw Error("Proposal is not an exact revealed idea");
  return opening;
}

export function openLinkedConsent(consent: RoomConsent, ideationScope: string,
    records: Iterable<RoomRecord<IdeationEvent>>, sourceId: string, proposal: string,
    seconds: number, seed: Uint8Array, store: Store,
    publish: (r: RoomRecord<ConsentEvent>)=>void, now=Date.now()) {
  const selected=[...records].filter(r=>r.data.id===sourceId &&
    ["open","lock","close"].includes(r.data.kind));
  const link: Link={schema:format,ideationScope,consentScope:consent.scope,
    records:structuredClone(selected),proposal,salt:randomHex(32)};
  checkedSource(link);
  const nonce=commitment(link);
  const id=consentId(consent.scope,roomSigner(seed,consent.scope).author,nonce);
  const key=keyFor(consent.scope,id);
  const serialized=JSON.stringify(link);
  if(store.getItem(key)!==null) throw Error("Decision link already exists");
  store.setItem(key,serialized);
  if(store.getItem(key)!==serialized) throw Error("Decision link could not be saved");
  return consent.open(proposal,seconds,seed,publish,now,nonce);
}

export interface LinkedDecisionEvidence {
  schema: "qos-linked-decision-evidence/1";
  link: Link;
  consent: ConsentPublicationEvidence;
  forecast: unknown | null;
  recordHash: string;
}
function checkLinked(link: Link, consent: ConsentPublicationEvidence, forecast: unknown|null) {
  const opening=checkedSource(link);
  if (!RoomConsent.verifyPublicationEvidence(consent) ||
      consent.scope!==link.consentScope ||
      consent.opening.data.nonce!==commitment(link) ||
      consent.opening.data.proposal!==link.proposal)
    throw Error("Consent opening does not bind this source");
  if (forecast!==null) {
    if (!verifyTrial(forecast,link.ideationScope,opening.signature) ||
        Object.keys(forecast).length!==4 || Object.keys(forecast.forecast).length!==3 ||
        digest(forecast.opening)!==digest(opening))
      throw Error("Forecast disclosure does not match the signed question");
  }
  return opening.data.id;
}
// Cheap presence check for periodically rebuilt cards. Verification happens
// when the user actually exports, not every three-second render.
export function hasDecisionLink(scope: string,id: string,store: Store): boolean {
  return HEX.test(scope)&&ID.test(id)&&store.getItem(keyFor(scope,id))!==null;
}
export function readDecisionLink(scope: string,id: string,store: Store): Link|null {
  if(!HEX.test(scope)||!ID.test(id)) throw Error("Invalid decision link scope");
  const raw=store.getItem(keyFor(scope,id));
  if(raw===null)return null;
  const link=JSON.parse(raw) as Link;
  checkedSource(link);
  if(link.consentScope!==scope) throw Error("Wrong decision link scope");
  return link;
}
export function buildLinkedDecisionEvidence(consent: RoomConsent,id: string,
    store: Store, forecast: unknown|null=null): LinkedDecisionEvidence {
  const closure=consent.publicationEvidence(id);
  const link=readDecisionLink(consent.scope,id,store);
  if(!closure||!link)throw Error("A linked, non-contested closure is required");
  checkLinked(link,closure,forecast);
  const content={schema:"qos-linked-decision-evidence/1" as const,link,consent:closure,forecast};
  return structuredClone({...content,recordHash:digest(content)});
}
export function verifyLinkedDecisionEvidence(value: unknown): value is LinkedDecisionEvidence {
  try {
    const e=value as LinkedDecisionEvidence;
    if(!e||Object.keys(e).length!==5||e.schema!=="qos-linked-decision-evidence/1"||
      !HEX.test(e.recordHash)||new TextEncoder().encode(JSON.stringify(e)).length>550_000) return false;
    checkLinked(e.link,e.consent,e.forecast);
    const {recordHash,...content}=e;
    return digest(content)===recordHash;
  }catch{return false;}
}
