import type { QuestionScreen } from "../shared/agent-question";

/**
 * Which sessions the Orchestration board follows (issue 1093). A phone may follow only a few terminals at once
 * (`MAX_SUBSCRIPTIONS`), and more cards than that can be in view, so the first ones in view are followed and the
 * next waits until one leaves. Following starts with the session's whole scrollback, so nothing is followed until the
 * board has rested for a moment, and one is asked for after another. Pure over `follow`, so it is tested without a
 * terminal.
 */

/** How long the cards in view stay the same before they are followed: a board scrolled past asks for nothing. */
export const REST_MS = 300;

/** A followed session's screen, as far as its agent's question is read from it (issue 1236): the terminal, and the last part drawn on it. */
export type LineScreen = QuestionScreen & { seq(): number | null };

/**
 * Follow one session, telling `draw` its last lines and calling `begun` once its first answer came, whatever it was.
 * `offer` gets its screen once there is one. Answers how to stop.
 */
export type FollowSession = (id: string, draw: (text: string) => void, begun: () => void, offer?: (screen: LineScreen) => void) => () => void;

export interface ScreenPoolOptions {
	limit: number;
	follow: FollowSession;
	draw: (id: string, text: string) => void;
	/** A followed session's screen, and null once it is not followed. */
	screen?: (id: string, screen: LineScreen | null) => void;
	/** Run `act` after a wait. Answers how to call it off. */
	later?: (act: () => void, milliseconds: number) => () => void;
}

export interface ScreenPool {
	/** The sessions whose cards are in view now, in the board's order. */
	show(ids: readonly string[]): void;
	/** Stop following every one, at once. */
	stop(): void;
}

const laterByTimer = (act: () => void, milliseconds: number) => {
	const timer = setTimeout(act, milliseconds);
	return () => clearTimeout(timer);
};

export function createScreenPool({ limit, follow, draw, screen = () => {}, later = laterByTimer }: ScreenPoolOptions): ScreenPool {
	const followed = new Map<string, () => void>();
	let wanted: readonly string[] = [];
	/** The session whose first answer has not come. */
	let starting: string | null = null;
	let callOff = () => {};

	const end = (id: string) => {
		followed.get(id)?.();
		followed.delete(id);
		screen(id, null);
		if (starting === id) starting = null;
	};
	const startNext = () => {
		if (starting !== null) return;
		const next = wanted.find(id => !followed.has(id));
		if (next === undefined) return;
		starting = next;
		followed.set(next, follow(next, text => draw(next, text), () => {
			if (starting !== next) return;
			starting = null;
			startNext();
		}, offered => screen(next, offered)));
	};
	return {
		show(ids) {
			callOff();
			callOff = later(() => {
				wanted = ids.slice(0, limit);
				for (const id of [...followed.keys()]) if (!wanted.includes(id)) end(id);
				startNext();
			}, REST_MS);
		},
		stop() {
			callOff();
			wanted = [];
			for (const id of [...followed.keys()]) end(id);
		},
	};
}
