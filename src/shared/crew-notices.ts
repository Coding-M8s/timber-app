/**
 * The notifications for what waits on the person in a crew run (issue 1514):
 * their words, and the rule that each thing is told once and taken back once
 * it is gone. What waits is ./crew-watch.ts's to say. Pure: the main process
 * and the mock engine keep one tracker for the desktop, and the main process
 * one for the phones.
 */
import type { Attention } from "./attention";
import { type AlertAction, type AlertRunner, type AlertRunnerDependencies, type AlertSettings, CREW_NOTICE_PREFIX, type StatusNotice, boardShown, createAlertRunner, folderName, wantsNotice, wantsSound } from "./status-notices";
import { displayText } from "./timber-record";

export type CrewNoticeKind = "plan" | "delegate" | "add" | "follow-up" | "question" | "race" | "stopped" | "merge";

/** One thing that waits on the person. */
export interface CrewNoticeItem {
	kind: CrewNoticeKind;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** What tells it apart from another of its kind in the repository. */
	key: string;
	/** Whose it is, such as a worker, for the kinds whose title names one. */
	who: string;
	/** What it is about. */
	text: string;
}

/** The most of an item's text a notification shows, in characters. */
const TEXT_LIMIT = 300;

const TITLES: Record<CrewNoticeKind, (who: string) => string> = {
	"plan": () => "A plan waits for your approval",
	"delegate": () => "The orchestrator asks to start another task",
	"add": () => "A session asks to add an issue to the plan",
	"follow-up": () => "A message waits for Send or Remove",
	"question": who => `${who} asks you a question`,
	"race": who => `Pick a winner for ${who}`,
	"stopped": who => `${who} stopped with no pull request`,
	"merge": who => `${who}'s pull request waits for you to merge`,
};

export const crewNoticeId = ({ repository, kind, key }: CrewNoticeItem): string => `${CREW_NOTICE_PREFIX}${JSON.stringify([repository, kind, key])}`;

export function crewNotice(item: CrewNoticeItem): StatusNotice {
	return {
		session: crewNoticeId(item),
		title: displayText(TITLES[item.kind](item.who), 200),
		body: `In ${folderName(item.repository)}: ${displayText(item.text, TEXT_LIMIT)}`,
	};
}

export interface CrewNoticeTracker {
	/**
	 * What to do now that these are all the things that wait, in every
	 * repository. One not told before is told, unless its repository's board is
	 * on screen; one gone, or whose board came on screen, is taken back.
	 */
	next(items: readonly CrewNoticeItem[], attention: Attention, settings: AlertSettings): AlertAction[];
	/** The ids of the notifications on screen. */
	held(): string[];
	/** Forget everything, such as for quitting. Answers a withdrawal for each notification on screen. */
	clear(): AlertAction[];
}

export function createCrewNoticeTracker(): CrewNoticeTracker {
	/** The ids told of, or not told as they were on screen, and whether each has a notification out. */
	const told = new Map<string, boolean>();

	function take(id: string): AlertAction[] {
		if (told.get(id) !== true) return [];
		told.set(id, false);
		return [{ kind: "withdraw", session: id }];
	}

	/** A new item. It follows the Needs you checkbox and sound, as a session that needs the person does. */
	function tell(item: CrewNoticeItem, shown: boolean, settings: AlertSettings): AlertAction[] {
		const id = crewNoticeId(item);
		const sound = settings.sounds["needs-you"];
		const show = !shown && wantsNotice(settings, "needs-you");
		told.set(id, show);
		if (show) return [{ kind: "show", notice: crewNotice(item), sound }];
		return !shown && wantsSound(settings, "needs-you") && sound !== null ? [{ kind: "sound", session: id, sound }] : [];
	}

	return {
		next(items, attention, settings) {
			const actions: AlertAction[] = [];
			const there = new Set<string>();
			for (const item of items) {
				const id = crewNoticeId(item);
				there.add(id);
				const shown = boardShown(item.repository, attention);
				if (!told.has(id)) actions.push(...tell(item, shown, settings));
				else if (shown || !wantsNotice(settings, "needs-you")) actions.push(...take(id));
			}
			for (const id of [...told.keys()]) {
				if (there.has(id)) continue;
				actions.push(...take(id));
				told.delete(id);
			}
			return actions;
		},
		held: () => [...told].filter(([, shown]) => shown).map(([id]) => id),
		clear() {
			const actions = [...told.keys()].flatMap(take);
			told.clear();
			return actions;
		},
	};
}

export interface CrewAlertRunner extends AlertRunner {
	/** These are now all the things that wait (see `CrewNoticeTracker.next`). */
	crew(items: readonly CrewNoticeItem[]): void;
}

/**
 * The status alerts and the crew notices as one runner: what reviews the one,
 * such as a board coming on screen or a saved setting, reviews the other, and
 * what is held or withdrawn at quit counts both.
 */
export function createCrewAlertRunner(dependencies: AlertRunnerDependencies): CrewAlertRunner {
	const { attention, settings, act } = dependencies;
	const runner = createAlertRunner(dependencies);
	const tracker = createCrewNoticeTracker();
	let waiting: readonly CrewNoticeItem[] = [];
	let stopped = false;
	const look = () => {
		if (!stopped) for (const action of tracker.next(waiting, attention(), settings())) act(action);
	};
	return {
		...runner,
		crew(items) {
			waiting = items;
			runner.review();
			look();
		},
		review() {
			runner.review();
			look();
		},
		held: () => [...runner.held(), ...tracker.held()],
		stop() {
			if (stopped) return;
			stopped = true;
			for (const action of tracker.clear()) act(action);
			runner.stop();
		},
	};
}
