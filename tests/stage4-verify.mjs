import { verify } from "./helpers/verify-choreography.mjs";
import { scripts, chain } from "./helpers/choreography-fixtures.mjs";
import { invalid } from "./helpers/choreography-fixtures.mjs";
await verify("test-results/stage4/", scripts, invalid, chain, false);
