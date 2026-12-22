import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TerminalSession } from "../shared/terminal";
import type { CurrentDesktop } from "./current-desktop";
import { memoryDrafts } from "./file-drafts";
import { type KeptTyping, createKeptTyping } from "./kept-typing";
import type { PhonePlatform } from "./platform";
import { useKept } from "./use-kept";

/** What the demo's first agent has waiting, since the demo has no connection to lose. */
export const DEMO_KEPT_WORDS = "Also add a test for an empty list";

/** Gives the demo's first agent its waiting words. Answers whether there was one yet. */
export function addDemoWords(typing: KeptTyping, sessions: readonly Pick<TerminalSession, "id" | "kind">[]): boolean {
	const agent = sessions.find(session => session.kind === "agent");
	if (agent === undefined) return false;
	typing.edit(agent.id, { gone: "", text: DEMO_KEPT_WORDS });
	return true;
}

/**
 * The words typed while not connected (issue 1165, see ./kept-typing.ts): kept on this phone for the saved desktop, and
 * cleared when it is forgotten or another takes its place; the demo's own are in memory only.
 */
export function useKeptTyping(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean, sessions: readonly TerminalSession[]): { typing: KeptTyping; clear: () => void } {
	const [saved] = useState(() => createKeptTyping(platform.keptTyping));
	const [demo, setDemo] = useState(() => createKeptTyping(memoryDrafts()));
	const given = useRef<KeptTyping | null>(null);
	useKept(desktop, { forget: saved.clear, replaced: saved.clear, leaveDemo: () => setDemo(createKeptTyping(memoryDrafts())) });
	useEffect(() => {
		if (demoActive && given.current !== demo && addDemoWords(demo, sessions)) given.current = demo;
	}, [demoActive, demo, sessions]);
	const clear = () => {
		saved.clear();
		demo.clear();
	};
	return { typing: demoActive ? demo : saved, clear };
}

/** The words kept for one session, as they change. */
export const useKeptWords = (typing: KeptTyping, session: string): string =>
	useSyncExternalStore(typing.subscribe, () => typing.read(session), () => typing.read(session));
