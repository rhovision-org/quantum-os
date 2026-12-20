// These tests change expectations while leaving the real signed history intact.
// Require the intended refusal. A build failure, crash or missing input cannot pass.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdirSync,readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";

const [binary,base]=process.argv.slice(2);
const original=JSON.parse(readFileSync("fixture.json","utf8"));
const cases=[
  ["wrong-registry-uri",f=>{f.installs[1].uri=f.installs[0].uri+"x";}],
  ["wrong-install-term",f=>{f.installs[1].target.term=f.installs[0].target.term;}],
  ["wrong-opening-result",f=>{f.expected[1]+="-other";}],
  ["wrong-genesis",f=>{f.genesis="00".repeat(32);}],
  ["wrong-opening-root",f=>{f.expectedPost="00".repeat(32);}],
];
const refused=[];
for(const [name,change] of cases){
  const input=structuredClone(original);
  change(input);
  const cwd=resolve(name);
  mkdirSync(cwd);
  writeFileSync(cwd+"/fixture.json",JSON.stringify(input));
  const r=spawnSync(binary,["run","-s","--dev-mode","--no-upnp","--data-dir",cwd+"/empty",
    "--bonds-file",base+"/scripts/localnet/bonds.txt","--wallets-file",base+"/scripts/localnet/wallet.txt"],
    {cwd,encoding:"utf8",timeout:60000});
  assert.ifError(r.error);
  assert.equal(r.status,1,r.stderr);
  assert(r.stderr.includes("REFUSED "+name),r.stderr);
  assert(!existsSync(cwd+"/replay.json"));
  refused.push(name);
}
writeFileSync("refusals.json",JSON.stringify(refused)+"\n");
console.log("PASS fixture refusals",refused);
