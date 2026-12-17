import { useCallback, useEffect, useRef, useState } from "react";
import type { FileChangesRequest } from "../shared/file-changes";
import type { PhoneEngine } from "../shared/phone/methods";
import { type ChangeLists, type ChangeOffer, NOTHING_READ, afterBase, afterUncommitted, baseAsked, listOf, needsBase, offerFor } from "./file-change-offer";

/** What the File screen's Diff button needs: the offer for a file, if any, and a way to read the lists again. */
export interface FileChangeOffer {
	offer: ChangeOffer | null;
	/** Every list the offer needs has answered (or failed), so no offer means there is none to come. */
	settled: boolean;
	/** Reads both lists again, as after the file's diff said it is no longer changed. */
	again: () => void;
}

/**
 * Reads the changes of a worktree, quietly, while a file is open (issue 915): the uncommitted ones, then, when the file
 * is not among them, those since the base. They are kept while the person steps to other files, and read again with
 * `reloadTick`. The file never waits on them and a read that fails only means no button. A list read for an older ask
 * is dropped when it answers, and a list read before stays until its replacement answers, so a re-read does not make
 * the Diff button vanish and come back.
 */
export function useFileChange(engine: PhoneEngine, repository: string, worktree: string, path: string | null, reloadTick: number): FileChangeOffer {
	const open = path !== null;
	const [lists, setLists] = useState<ChangeLists>(NOTHING_READ);
	const [again, setAgain] = useState(0);
	const generation = useRef(0);
	const asked = useRef(-1);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const read = useCallback(async (compare: FileChangesRequest["compare"]) => {
		const request: FileChangesRequest = { repository, worktree, compare };
		return listOf(request, await engine.readFileChanges(request).catch(() => null));
	}, [engine, repository, worktree]);

	// Closed, nothing is kept: the next file opened is judged by the lists read then.
	useEffect(() => {
		if (open) return;
		// A read still out for the file that was open is not waited for: its answer is dropped.
		generation.current += 1;
		asked.current = -1;
		setLists(NOTHING_READ);
	}, [open]);

	useEffect(() => {
		if (!open) return;
		generation.current += 1;
		const mine = generation.current;
		void read("uncommitted").then(uncommitted => {
			if (alive.current && generation.current === mine) setLists(before => afterUncommitted(before, uncommitted));
		});
	}, [open, read, reloadTick, again]);

	const wantsBase = open && needsBase(lists.uncommitted, path);
	useEffect(() => {
		if (!wantsBase || asked.current === generation.current) return;
		asked.current = generation.current;
		const mine = generation.current;
		setLists(baseAsked);
		void read("base").then(base => {
			if (alive.current && generation.current === mine) setLists(before => afterBase(before, base));
		});
	}, [wantsBase, read, lists.uncommitted]);

	const reread = useCallback(() => setAgain(tick => tick + 1), []);
	const settled = open && lists.answered.uncommitted && (!wantsBase || lists.answered.base);
	return { offer: open ? offerFor(lists.uncommitted, lists.base, path) : null, settled, again: reread };
}
