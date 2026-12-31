/**
 * The lookup of ../shared/executable-lookup.ts on this computer, with
 * `Bun.which`.
 */
import { readFileSync, statSync } from "node:fs";
import type { AgentSetting } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import { type ExecutableLookup, type ExecutableWords, type Which, findExecutableOn, locateAgentOn } from "../shared/executable-lookup";
import { LAUNCHER_TEXT_LIMIT, type LauncherFiles } from "../shared/windows-launcher";

/** With a full path, `Bun.which` only checks that it is an executable file. */
export const whichExecutable: Which = (name, searchPath) => Bun.which(name, { PATH: searchPath });

/** `findExecutableOn` this computer: see it for the rules. Nothing runs. */
export function findExecutable(executable: string, searchPath: string, words: ExecutableWords, otherNames: readonly string[] = []): ExecutableLookup {
	return findExecutableOn(whichExecutable, process.platform === "win32", executable, searchPath, words, otherNames);
}

/** The files of this computer, as a Windows launcher is read (../shared/windows-launcher.ts): nothing longer than a launcher is read. */
export const launcherFiles: Omit<LauncherFiles, "which"> = {
	isFile: path => {
		try {
			return statSync(path).isFile();
		} catch {
			return false;
		}
	},
	readText: path => {
		try {
			return statSync(path).size > LAUNCHER_TEXT_LIMIT ? null : readFileSync(path, "utf8");
		} catch {
			return null;
		}
	},
};

/** `locateAgentOn` this computer. `searchPath` is the PATH the app was started with. */
export function locateAgent(agent: AgentSetting, searchPath: string, windows: boolean): AgentLookup {
	return locateAgentOn(whichExecutable, windows, agent, searchPath, launcherFiles);
}
