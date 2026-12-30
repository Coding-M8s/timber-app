/**
 * The merge by structure as a program (issue 1538): `bun landing-merge-worker.js` reads one file's `MergeInput` as
 * JSON from standard input, and prints the `MergeAnswer` as JSON. A large file takes about a second to merge, which
 * the app's main process cannot spend: see ./landing-merge.ts.
 */
import { mergeFile } from "../shared/structural-merge";

if (import.meta.main) await Bun.write(Bun.stdout, JSON.stringify(mergeFile(await Bun.stdin.json())));
