// Prints ONE secret to stdout for the bash driver (it captures it into a variable, never into argv or logs).
//   node lib/secret.mjs <network> deployer|relayer|eventPool
import { outPaths, readJson } from "./common.mjs";

const [network, who] = process.argv.slice(2);
const s = readJson(outPaths(network).secrets)[who];
if (!s?.secret) throw new Error(`no secret for ${who}`);
process.stdout.write(s.secret);
