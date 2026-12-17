import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { makeRig } from "./helpers/motion-rig.mjs";
import { studio, duration, manual } from "./helpers/studio.mjs";
import { controls } from "./helpers/studio-generation.mjs";
import { scripts } from "./helpers/movement-fixtures.mjs";
import { unseen } from "./helpers/movement-unseen.mjs";
import { planSchema } from "../server/src/plan-schema.ts";

const root = "test-results/stage5/";
const read = id => JSON.parse(readFileSync(root + id + ".json"));
const plans = read("programs"), evidence = { samples: {}, viewer: {} };
const fixtures = new Map(Object.values({...scripts, ...unseen}));
const {generate, sample} = controls(root);
await studio(async (_,prompt) => JSON.stringify({result:fixtures.get(prompt)}),async ({page}) => {
  for(const [id,[prompt,intent]] of Object.entries({natural6:scripts.natural6, flow:scripts.flow, dance:scripts.dance,...unseen})){
    const r=await generate(page,prompt);
    assert.equal(r.status,200);
    assert.deepEqual(r.plan,plans[id]);
    await duration(page,intent.duration);
    const times=[.62,1,.2,0].map(t=>t*intent.duration);
    const frames=await sample(page,times);
    await page.getByRole("button",{name:"Manual JSON",exact:true}).click();
    await manual(page,read("natural4"));
    await duration(page,4);
    await manual(page,plans[id]);
    await duration(page,intent.duration);
    assert.deepEqual(await sample(page,times),frames);
    evidence.viewer[id]=times;
  }
});
const rig=makeRig();
for(const [id,plan] of Object.entries(plans)){
 const expected=JSON.parse(gunzipSync(readFileSync(root+"solved/"+id+".gz")));
 rig.load(planSchema.parse(plan));
 for(const pose of expected){
    const actual=rig.sample(pose.t,false);
    assert.deepEqual(actual.p,pose.p,id+" positions "+pose.t);
    assert.deepEqual(actual.q,pose.q,id+" rotations "+pose.t);
 }
 evidence.samples[id]=expected.length;
 console.log(id,expected.length);
}
writeFileSync(root+"replay.json",JSON.stringify(evidence,null,2));
