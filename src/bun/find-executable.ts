/**
 * The lookup of ../shared/executable-lookup.ts on this computer, with
 * `Bun.which`.
 */
import type { AgentSetting } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import { type ExecutableLookup, type ExecutableWords, type Which, findExecutableOn, locateAgentOn } from "../shared/executable-lookup";

/** With a full path, `Bun.which` only checks that it is an executable file. */
export const whichExecutable: Which = (name, searchPath) => Bun.which(name, { PATH: searchPath });

/** `findExecutableOn` this computer: see it for the rules. Nothing runs. */
export function findExecutable(executable: string, searchPath: string, words: ExecutableWords, otherNames: readonly string[] = []): ExecutableLookup {
	return findExecutableOn(whichExecutable, process.platform === "win32", executable, searchPath, words, otherNames);
}

/** `locateAgentOn` this computer. `searchPath` is the PATH the app was started with. */
export function locateAgent(agent: AgentSetting, searchPath: string, windows: boolean): AgentLookup {
	return locateAgentOn(whichExecutable, windows, agent, searchPath);
}
