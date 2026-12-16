import { type MutableRefObject, useCallback, useEffect, useRef } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import { type Read, useRead, useReadAgain } from "./use-read";
import { type RepositoryWorkflows, readRepositoryWorkflows } from "./workflow-plan";

/** A repository's workflows as read, held by the Worktree screen so they and the place in the list survive opening a session. */
export interface Workflows {
	read: Read<RepositoryWorkflows>;
	refresh: () => void;
	scrollTop: MutableRefObject<number>;
}

const NOTHING = () => undefined;

/**
 * Reads a repository's workflows and its default agent (issue 918) when `shown` turns on, and again, quietly, when the
 * desktop says the saved agents or the repository's default agent changed, and with every reload of the workspace, as
 * after a reconnect. The desktop tells of no change to a workflow, so an edit there shows at the next read.
 */
export function useWorkflows(engine: PhoneEngine, repository: string, shown: boolean, reloadTick: number): Workflows {
	const scrollTop = useRef(0);
	const [read, load, loadQuiet] = useRead(useCallback(() => readRepositoryWorkflows(engine, repository), [engine, repository]));
	useEffect(() => {
		if (!shown) return;
		const stops = [engine.onAgentsChanged(loadQuiet), engine.onChopOptionsChanged(loadQuiet)];
		load();
		return () => {
			for (const stop of stops) stop();
		};
	}, [engine, shown, load, loadQuiet]);
	useReadAgain(reloadTick, shown ? loadQuiet : NOTHING);
	return { read, refresh: load, scrollTop };
}
