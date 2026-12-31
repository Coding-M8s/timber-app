import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { type ActedContainer, type ContainerWork, endContainerWork, namedInWords, startContainerWork } from "../mainview/container-action-format";
import type { ContainerAction, ContainersResult } from "../shared/containers";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { PORTS_GAP_MILLISECONDS } from "../shared/ports";
import { endingsOver } from "./containers-plan";
import type { Status } from "./screens/parts";
import { type Read, useRead, useReadAgain } from "./use-read";

/** A little over the desktop's gap, so each read is a new one, as the window's view asks. */
export const CONTAINERS_READ_EVERY = PORTS_GAP_MILLISECONDS + 250;

/** A read, with how many actions had ended when it was asked. */
interface Answered {
	after: number;
	answer: ContainersResult;
}

/** An action that ended and waits for a read asked after it, so no row goes back to how it was for a moment. */
interface Ending {
	at: number;
	containers: readonly ActedContainer[];
	problem: string | null;
}

/** The Containers view's state, held by the Worktree screen so it survives opening a session. */
export interface ContainersState extends ContainerWork {
	read: Read<Answered>;
	load: () => void;
	connected: boolean;
	/** Run one Docker action, as the sheet showed it. */
	act: (action: ContainerAction, containers: readonly ActedContainer[]) => void;
	/** Put away what went wrong in a group. */
	dismiss: (group: string) => void;
	scrollTop: MutableRefObject<number>;
}

interface ContainersInput {
	engine: PhoneEngine;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The view is the one shown. Nothing is read while it is not. */
	shown: boolean;
	status: Status;
}

/**
 * A repository's containers on a phone (issue 1621): read when the view opens,
 * every few seconds while it shows and the page is in front, and once the phone
 * is connected again. An action goes on at the desktop when the phone drops, so
 * what the phone then hears says it may still have run.
 */
export function useContainers({ engine, repository, shown, status }: ContainersInput): ContainersState {
	const ended = useRef(0);
	/** `ended` as it was when the latest read that failed was asked. */
	const failedAfter = useRef(0);
	const [read, load, loadQuiet] = useRead(useCallback(async (): Promise<Answered> => {
		const after = ended.current;
		try {
			return { after, answer: await engine.readContainers({ repository }) };
		} catch (error) {
			failedAfter.current = after;
			throw error;
		}
	}, [engine, repository]));
	const connected = status === "connected" || status === "demo";
	useEffect(() => {
		if (shown) load();
	}, [shown, load]);
	useEffect(() => {
		if (!shown || !connected) return;
		const timer = setInterval(() => {
			if (document.visibilityState !== "hidden") loadQuiet();
		}, CONTAINERS_READ_EVERY);
		return () => clearInterval(timer);
	}, [shown, connected, loadQuiet]);
	const again = useCallback(() => {
		if (shown && connected) loadQuiet();
	}, [shown, connected, loadQuiet]);
	useReadAgain(connected, again);

	const [work, setWork] = useState<ContainerWork>({ containerActions: {}, containerProblems: {} });
	/** As `work`, for what asks between two renders. */
	const latest = useRef(work);
	const change = useCallback((next: ContainerWork) => {
		latest.current = next;
		setWork(next);
	}, []);
	const [endings, setEndings] = useState<readonly Ending[]>([]);
	useEffect(() => {
		const over = endingsOver(endings, read.result?.after ?? null, read.problem === null ? null : failedAfter.current);
		if (over.length === 0) return;
		change(over.reduce((now, ending) => endContainerWork(now, ending.containers, ending.problem), latest.current));
		setEndings(waiting => waiting.filter(ending => !over.includes(ending)));
	}, [read, endings, change]);

	const act = (action: ContainerAction, asked: readonly ActedContainer[]) => {
		const { containers, work: next } = startContainerWork(latest.current, action, asked);
		if (containers.length === 0) return;
		change(next);
		const end = (problem: string | null) => {
			const at = ++ended.current;
			setEndings(waiting => [...waiting, { at, containers, problem }]);
			loadQuiet();
		};
		engine.actOnContainers({ repository, action, ids: containers.map(container => container.id) }).then(
			result => end(result.message === null ? null : namedInWords(result.message, containers)),
			(error: unknown) => end(messageOf(error)),
		);
	};
	const dismiss = (group: string) => {
		const { [group]: _put, ...containerProblems } = latest.current.containerProblems;
		change({ ...latest.current, containerProblems });
	};
	const scrollTop = useRef(0);
	return { ...work, read, load, connected, act, dismiss, scrollTop };
}
