import { unseen } from "./helpers/movement-unseen.mjs";
import { writeFileSync } from "node:fs";
import { verify } from "./helpers/verify-choreography.mjs";
import { scripts, chain } from "./helpers/movement-fixtures.mjs";
import { invalid } from "./helpers/choreography-fixtures.mjs";
writeFileSync("test-results/stage5/fresh.json", JSON.stringify(unseen, null, 2));
await verify("test-results/stage5/", scripts, invalid, chain, true);
