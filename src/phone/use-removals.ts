import { useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { Repository } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { EndedRemovals, PhoneRemovals, RemovalRow, StartRemovals } from "../shared/removals";
import { type HeldRemovals, NO_REMOVALS, followRemovals, removalRows } from "./removals";
import { isWriteUnknown } from "./socket-engine";

export interface PhoneRemovalsView {
	/** What waits to be removed or is being removed, by anyone. */
	rows: readonly RemovalRow[];
	/** How this phone's own runs ended, until they are dismissed. */
	ended: readonly EndedRemovals[];
	/** Why the last Remove started nothing, or may not have. */
	problem: string | null;
	/** What this phone's Done said of a review that was not deleted (issue 1531), until dismissed. */
	notes: readonly string[];
	start: (request: StartRemovals) => void;
	dismiss: (id: string) => void;
	dismissProblem: () => void;
	note: (text: string) => void;
	dismissNote: (at: number) => void;
}

/**
 * The desktop's removals as a phone follows them (issue 1346): read when it connects, then told. `onRead` reads a
 * repository again. `desktop` names whose they are, or is null while no desktop is held: what was held of one goes when
 * another takes its place.
 */
export function useRemovals(engine: PhoneEngine | null, desktop: string | null, repositories: readonly Repository[] | null, onRead: (repository: string) => void): PhoneRemovalsView {
	const held = useRef<HeldRemovals>(NO_REMOVALS);
	const dismissed = useRef(new Set<string>());
	const page = useRef({ repositories, onRead });
	page.current = { repositories, onRead };
	const [drawn, draw] = useState(0);
	const [problem, setProblem] = useState<string | null>(null);
	const [notes, setNotes] = useState<readonly string[]>([]);
	const find = (path: string) => page.current.repositories?.find(repository => repository.path === path);
	const of = useRef(desktop);
	if (desktop !== null && desktop !== of.current) {
		if (of.current !== null) {
			held.current = NO_REMOVALS;
			dismissed.current = new Set();
			setProblem(null);
			setNotes([]);
		}
		of.current = desktop;
	}

	useEffect(() => {
		if (engine === null) return;
		let live = true;
		let heard = false;
		const take = (told: PhoneRemovals) => {
			// One dismissed while the desktop could not be told is told again, and dismissed again.
			for (const run of told.ended) if (dismissed.current.has(run.id)) void engine.dismissRemovals(run.id).catch(() => undefined);
			const next = followRemovals(held.current, told, find);
			held.current = next.held;
			draw(count => count + 1);
			for (const path of next.read) page.current.onRead(path);
		};
		const off = engine.onRemovalsChanged(told => {
			heard = true;
			take(told);
		});
		// An event that came first is newer than this answer. A read that fails is asked again at the next connect.
		void engine.readRemovals().then(told => {
			if (live && !heard) take(told);
		}, () => undefined);
		return () => {
			live = false;
			off();
		};
	}, [engine]);

	const rows = useMemo(() => removalRows(held.current, find), [drawn, repositories]);
	return {
		rows,
		ended: held.current.told.ended.filter(run => !dismissed.current.has(run.id)),
		problem,
		start(request) {
			setProblem(null);
			engine?.startRemovals(request).then(result => {
				if (result.outcome === "refused") setProblem(`Nothing was removed. ${result.message}`);
			}, (error: unknown) => {
				const message = messageOf(error);
				setProblem(isWriteUnknown(message) ? "No answer from the desktop, so the removals may have started. The list shows them if they did." : `Nothing was removed. ${message}`);
			});
		},
		dismiss(id) {
			dismissed.current.add(id);
			draw(count => count + 1);
			void engine?.dismissRemovals(id).catch(() => undefined);
		},
		dismissProblem: () => setProblem(null),
		notes,
		note: text => setNotes(held => [...held, text]),
		dismissNote: at => setNotes(held => held.filter((_, index) => index !== at)),
	};
}
