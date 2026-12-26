import { useCallback, useRef, useState } from "react";
import type { Engine } from "../shared/engine";
import { messageOf } from "../shared/error-message";
import type { ArenaModelSuggestions } from "./arena-models-format";

type ModelLists = Readonly<Record<string, ArenaModelSuggestions>>;

/**
 * The lists with a tool's read under way or answered. A list already read
 * stays while it is read again and when that read does not answer: without it,
 * a model whose level is part of its name would start as another one.
 */
export function withModelRead(lists: ModelLists, tool: string, answer: ArenaModelSuggestions): ModelLists {
	const kept = lists[tool]?.state === "listed" && (answer.state === "reading" || answer.state === "failed");
	return kept ? lists : { ...lists, [tool]: answer };
}

/** The tools asked about so far, of one `list`. */
export interface AskedModels {
	list: Engine["listArenaModels"];
	tools: Set<string>;
}

/**
 * Asks `list` about each tool of `tools`, space separated, that it was not
 * asked about yet. Another `list` than the last is asked about them again, and
 * an answer of the one before it is dropped. A read that did not answer is a
 * failed list.
 */
export function askModels(asked: { current: AskedModels }, { repository, tools, list }: { repository: string; tools: string; list: Engine["listArenaModels"] }, keep: (tool: string, answer: ArenaModelSuggestions) => void): void {
	if (asked.current.list !== list) asked.current = { list, tools: new Set() };
	const mine = asked.current;
	for (const tool of tools.split(" ")) {
		if (tool === "" || mine.tools.has(tool)) continue;
		mine.tools.add(tool);
		keep(tool, { state: "reading" });
		void list({ repository, tool })
			.catch((error: unknown) => ({ state: "failed" as const, message: messageOf(error) }))
			.then(answer => {
				if (asked.current === mine) keep(tool, answer);
			});
	}
}

/**
 * Timber's model lists, read once for each arena tool asked for, as the Arena
 * mode reads them. `read` takes the tools the fields on screen have, space
 * separated, from an effect; typing never waits for them. Another `list`, as
 * a phone's next connection gives, reads them again (`askModels`). With no
 * repository, none is read.
 */
export function useModelReads(repository: string | null, list: Engine["listArenaModels"]) {
	const [lists, setLists] = useState<ModelLists>({});
	const asked = useRef<AskedModels>({ list, tools: new Set() });
	const read = useCallback((tools: string) => {
		if (repository !== null) askModels(asked, { repository, tools, list }, (tool, answer) => setLists(current => withModelRead(current, tool, answer)));
	}, [list, repository]);
	return { lists, read };
}
