import { type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { messageOf } from "../../shared/error-message";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type ShownStatusKind, canBeSeen, shownStatus } from "../../shared/session-status";
import { type TerminalSession, agentRuns, runningAgent } from "../../shared/terminal";
import type { Theme } from "../../shared/theme";
import { EditIcon } from "../../mainview/components/ChopIcons";
import { type PhoneAppearance, appearanceTheme } from "../appearance";
import { type FollowState, terminalNotice, terminalSubtitle, terminalTakesInput, worktreeName } from "../phone-format";
import type { TerminalDevice, TextSizeStore } from "../platform";
import { openMark, partStyle, showKeyboard } from "../keyboard";
import { createTerminalFeed, drawSubscribed } from "../terminal-feed";
import { DEFAULT_SIZE, type TextSizeChoice, biggerSize, canBigger, canSmaller, readTextSize, serializeTextSize, shownSizeText, smallerSize } from "../text-size";
import { INTERRUPT } from "../terminal-keys";
import { readSwitch } from "../terminal-switches";
import type { Arrows } from "../cursor-move";
import { type HeldOutput, createTerminalOutput } from "../terminal-output";
import { asksForSecret, useHiddenInput } from "../hidden-input";
import { useAttachments } from "../use-attachments";
import { useTerminalSelection } from "../use-terminal-selection";
import { useVisiblePart } from "../use-visible-part";
import { useMedia } from "../use-media";
import { showsQuestion } from "../../shared/question-taps";
import { type TapAnswerView, useTapAnswer } from "../use-tap-answer";
import { AnswerButtons, AnswerList } from "./AnswerButtons";
import type { DirectInputProps } from "../use-direct-input";
import { DirectKeys } from "./DirectKeys";
import { keepFocus } from "./KeyBar";
import { BranchButton, Chevron, HeaderButtons, type Status } from "./parts";
import { LinkSheet, useTerminalLinks } from "./LinkSheet";
import { useRenameSheet } from "./RenameSheet";
import { SelectionFoot } from "./SelectionBar";
import { type SwitchedOn, type TerminalDrawing, type TerminalTaps, TerminalView } from "./TerminalView";

/**
 * One session on the phone (issue 450, see docs/phone.md): its scrollback
 * and then its live output in xterm, and one key row. A tap on the terminal
 * opens the phone's keyboard, which types at the terminal's own cursor
 * (./DirectKeys.tsx, issues 949 and 1157). It
 * follows the session through `subscribeTerminal` while connected, and again
 * after every reconnect, which draws one clean snapshot. Stop sends Ctrl-C.
 * An ended session says how it ended and takes no more input; the Worktree
 * screen goes back from a session closed on the desktop.
 */

export interface TerminalScreenProps {
	engine: PhoneEngine;
	worktree: Worktree;
	session: TerminalSession;
	status: Status;
	appearance: PhoneAppearance;
	/**
	 * The phone's dictation (issue 461), absent for no microphone button, its clipboard (issue 810), absent to show the
	 * text to copy by hand, and where it keeps the text size (issue 811), absent for not kept.
	 */
	device?: TerminalDevice | undefined;
	onBack: () => void;
	/** Open the Branch sheet (issue 807): the header's Branch button. */
	onBranch: () => void;
	/**
	 * The session was just started from the start sheet (issue 950): its field takes the focus once it can be typed in, so it
	 * is ready to type in. An iPhone raises its keyboard only for a focus inside a tap, so there the field is focused
	 * and the keyboard button still raises the keyboard.
	 */
	focusField?: boolean | undefined;
}

export function TerminalScreen({ engine, worktree, session, status, appearance, device, onBack, onBranch, ...more }: TerminalScreenProps) {
	const [drawing, setDrawing] = useState<TerminalDrawing | null>(null);
	const size = useTextSize(device?.textSize);
	const live = status !== "not-connected";
	// Stop also ends listening, so words heard before an interrupt are never sent after it by the quiet time.
	const stopListening = useRef<() => void>(() => undefined);
	const selection = useTerminalSelection(device?.clipboard, stopListening);
	const links = useTerminalLinks();
	const { follow, seq, takes, disabled, keep } = useSessionInput({ engine, session, device, live, drawing, refresh: selection.missed });
	const notice = terminalNotice(session, follow);
	const theme = appearanceTheme(appearance, useMedia("(prefers-color-scheme: dark)"));
	const switches = switchesOf(device, session);
	const { out, tapping, beforeAnswer } = useAnswering({ engine, session, takes, drawing, seq, stopListening });
	const files = useAttachments({ engine, live });
	const typing = useTyping();
	const stop = () => {
		typing.stopped.current();
		out.send(INTERRUPT);
		// Last: words heard and typed into the terminal wait at its cursor, and the interrupt would clear them.
		stopListening.current();
	};
	const renaming = useRenameSheet(engine, [session], live);
	// Under Settings or a sheet nothing listens, and no text stays selected: a switch changed there may draw the terminal anew.
	const leaveTerminal = () => {
		stopListening.current();
		selection.cancel();
	};

	return (
		<main className="screen terminal-screen" data-screen="terminal" data-session={session.id} data-keyboard={openMark(typing.keyboardOpen)} style={typing.style}>
			<TerminalTop worktree={worktree} session={session} live={live} notice={notice} takes={takes} size={size} onBack={onBack} stop={stop} onBranch={onBranch} onSettings={leaveTerminal} onRename={() => {
				leaveTerminal();
				renaming.open(session.id);
			}} />
			<ShownTerminal
				// xterm takes the switch as it is made, so a change of it makes it anew (issue 1192).
				key={String(switches.tapMoves)}
				switches={switches}
				spot={device?.spot} theme={theme} size={size} drawing={drawing} onReady={setDrawing} selection={selection}
				taps={{ onLink: links.open, onTap: typing.onTap, onWheel: wheelOf(engine, session.id, takes), onClick: clickOf(session, takes, drawing, out), aim: aimOf(tapping, typing) }}
			/>
			<SelectionFoot selection={selection}>
				{/* Why a tap on a choice did not all go, also with the buttons off. */}
				<AnswerList question={null} disabled note={tapping.note} answer={() => undefined} />
				<AnswerButtons store={device?.answers} engine={engine} session={session} takes={takes} drawing={drawing} seq={seq} before={beforeAnswer} />
				<DirectKeys
					engine={engine} session={session} disabled={disabled} keep={keep} out={out} files={files} drawing={drawing} dictation={device?.dictation} clipboard={device?.clipboard} keyRow={device?.keyRow}
					stopListening={stopListening} stopped={typing.stopped} moved={typing.moved} field={typing.field} keyboardOpen={typing.keyboardOpen} focusField={more.focusField}
				/>
			</SelectionFoot>
			<LinkSheet links={links} />
			{renaming.sheet}
		</main>
	);
}

/**
 * What is typed and what answers: everything typed goes through one output, which holds a late carriage return (issue
 * 865) until it is due, or drops it. A tap on a choice of the agent's question answers it (issue 1209), with the answer
 * buttons on or off, and typing gives up the taps that still wait.
 */
function useAnswering({ engine, session, takes, drawing, seq, stopListening }: { engine: PhoneEngine; session: TerminalSession; takes: boolean; drawing: TerminalDrawing | null; seq: () => number | null; stopListening: RefObject<() => void> }) {
	const givenUp = useRef<() => void>(() => undefined);
	const out = useTypedOutput(engine, session.id, takes, drawing, givenUp);
	/** What goes before an answer: words still being heard stop, and a late Return goes. */
	const beforeAnswer = () => {
		stopListening.current();
		out.flush();
		drawing?.sent();
	};
	const tapping = useTapAnswer({ engine, session, takes, drawing, seq, before: beforeAnswer, hold: () => out.hold() });
	givenUp.current = tapping.typed;
	return { out, tapping, beforeAnswer };
}

/** What a swipe over a program that takes the mouse wheel writes with (issue 1160). Not the screen's output, which would send a Return that waits too early: a turn of the wheel is nothing typed. */
const wheelOf = (engine: PhoneEngine, id: string, takes: boolean) => takes ? (bytes: string) => engine.writeTerminal(id, bytes) : undefined;

/** A tap on a choice of the agent's question, which opens the keyboard where the choice takes typed text. */
const aimOf = (tapping: TapAnswerView, typing: { field: RefObject<HTMLTextAreaElement | null>; keyboardOpen: boolean }): TerminalTaps["aim"] => cell => {
	const choice = tapping.aim(cell);
	return choice && (lifted => choice(lifted, () => showKeyboard(typing.field.current, typing.keyboardOpen)));
};

/**
 * What a tap over a program that asked for the mouse writes its click with (issue 1209). None while the agent says that
 * it waits, nor while the screen shows a question it has not said yet: a click there would answer it unchecked.
 */
function clickOf(session: TerminalSession, takes: boolean, drawing: TerminalDrawing | null, out: HeldOutput): ((bytes: string) => void) | undefined {
	if (!takes || session.status?.state === "blocked") return undefined;
	return bytes => {
		const screen = drawing?.screen() ?? null;
		if (screen !== null && !showsQuestion(runningAgent(session), screen)) out.send(bytes);
	};
}

interface ShownTerminalProps {
	switches: SwitchedOn;
	spot: TerminalDevice["spot"];
	theme: Theme;
	size: ReturnType<typeof useTextSize>;
	drawing: TerminalDrawing | null;
	onReady: (drawing: TerminalDrawing | null) => void;
	selection: ReturnType<typeof useTerminalSelection>;
	taps: Pick<TerminalTaps, "onLink" | "onTap" | "onWheel" | "onClick" | "aim">;
}

/** The terminal, and over it the buttons back to the fitted size and to the newest line (issue 1160), which go while text is selected. */
function ShownTerminal({ switches, spot, theme, size, drawing, onReady, selection, taps }: ShownTerminalProps) {
	const [away, setAway] = useState(false);
	const [typed, setTyped] = useState<string | null>(null);
	return (
		<>
			{!selection.selecting && size.pinchedHere && <FitButton fit={size.useFit} />}
			<TerminalView
				switches={switches} spot={spot} theme={theme} textSize={size.choice} onTextSize={size.shown} onReady={onReady} onSelect={selection.select}
				taps={{ ...taps, onPinched: size.pinched, onAway: setAway, onTypedLine: setTyped }} onMissed={selection.onMissed}
			/>
			{(away || typed !== null) && !selection.selecting && <NewestButton go={() => drawing?.toNewest()} line={typed} />}
		</>
	);
}

/** What the screen does for typing (issue 949): it fills the visible part of the page, a tap focuses the hidden field, and Stop tells the typing. */
function useTyping() {
	const field = useRef<HTMLTextAreaElement>(null);
	const stopped = useRef<() => void>(() => undefined);
	const moved = useRef<(arrows: Arrows) => void>(() => undefined);
	const part = useVisiblePart();
	const onTap = (arrows: Arrows | null) => {
		showKeyboard(field.current, part.open);
		if (arrows !== null) moved.current(arrows);
	};
	return { field, stopped, moved, keyboardOpen: part.open, style: partStyle(part), onTap };
}

/** The header, with Back, the text size, Stop, and Branch, and under it the text size row and what keeps the session from being typed into. */
function TerminalTop({ worktree, session, live, notice, takes, size, onBack, stop, onBranch, onSettings, onRename }: { worktree: Worktree; session: TerminalSession; live: boolean; notice: string | null; takes: boolean; size: ReturnType<typeof useTextSize>; onBack: () => void; stop: () => void; onBranch: () => void; onSettings: () => void; onRename: () => void }) {
	return (
		<>
			<header className="header worktree-header terminal-header">
				<button type="button" className="back" aria-label={`Back to ${worktreeName(worktree)}`} onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="terminal-name">
						<button type="button" className="terminal-rename" aria-label={`Rename ${session.name}`} title={`Rename ${session.name}`} onClick={onRename}>
							<span>{session.name}</span>
							<EditIcon />
						</button>
					</h1>
					<span className="row-detail terminal-subtitle">{terminalSubtitle(worktree, session)}</span>
				</div>
				<button type="button" className="text-size-open" aria-label="Text size" aria-expanded={size.open} aria-controls="text-size-row" onPointerDown={keepFocus} onClick={size.toggle}>Aa</button>
				<button type="button" className="stop" disabled={!takes} onClick={stop}>Stop</button>
				<BranchButton onOpen={onBranch} />
				<HeaderButtons before={onSettings} />
			</header>
			<TextSizeRow size={size} />
			<TerminalNotices live={live} notice={notice} />
		</>
	);
}

/** What the phone's switch (issue 1161) asks of the terminal. */
export function switchesOf(device: Pick<TerminalDevice, "tapCursor"> | undefined, session: TerminalSession): SwitchedOn {
	return { agent: agentRuns(session), agentId: runningAgent(session), tapMoves: readSwitch(device?.tapCursor?.get()) };
}

/** The screen's one output (see `createTerminalOutput`): a late carriage return is dropped when the screen goes, the session changes, or the keys turn off. */
function useTypedOutput(engine: PhoneEngine, id: string, takes: boolean, drawing: TerminalDrawing | null, typed: RefObject<() => void>): HeldOutput {
	const shown = useRef(drawing);
	shown.current = drawing;
	const out = useMemo(() => createTerminalOutput(bytes => {
		typed.current();
		engine.writeTerminal(id, bytes);
		shown.current?.sent();
	}), [engine, id]);
	useEffect(() => () => void out.cancel(), [out]);
	useEffect(() => {
		if (!takes) out.cancel();
	}, [takes, out]);
	return out;
}

function TerminalNotices({ live, notice }: { live: boolean; notice: string | null }) {
	return (
		<>
			{!live && <p className="terminal-notice" role="status">Not connected</p>}
			{notice !== null && <p className="terminal-notice" role="status">{notice}</p>}
		</>
	);
}

interface Followed {
	follow: FollowState;
	/** The engine whose copy the screen last drew, or null before the first. A reconnect makes another. */
	by: PhoneEngine | null;
	/** The number of the last output part on the screen, or null when there is none. */
	seq: () => number | null;
}

interface SessionInputParts {
	engine: PhoneEngine;
	session: TerminalSession;
	device: Pick<TerminalDevice, "keepTyping" | "typing"> | undefined;
	live: boolean;
	drawing: TerminalDrawing | null;
	refresh: number;
}

interface SessionInput extends Pick<DirectInputProps, "disabled" | "keep">, Pick<Followed, "follow" | "seq"> {
	/** Whether the session can be typed into. */
	takes: boolean;
}

/**
 * Follows the session, and says whether the keys are off and what of the typing is kept meanwhile (issue 1165). With the switch on, the terminal is
 * typed into only once it is drawn again after a reconnect. Nothing is kept before the screen drew the session once,
 * since only then it is known that no password is asked for.
 */
function useSessionInput({ engine, session, device, live, drawing, refresh }: SessionInputParts): SessionInput {
	const { follow, by, seq } = useFollow(engine, session.id, live, drawing, refresh, seeableKind(session));
	const takes = terminalTakesInput(session, follow, live);
	const typing = readSwitch(device?.keepTyping?.get()) ? device?.typing : undefined;
	const ready = takes && by === engine;
	const hidden = useHiddenInput(engine, session.id, typing !== undefined && ready);
	if (typing === undefined) return { follow, seq, takes, disabled: !takes, keep: undefined };
	const keeping = keepsTyping({ ready, live, running: session.state.kind === "running", follow: follow.kind, hidden: hidden.current, before: drawing?.beforeCursor() ?? "" });
	return { follow, seq, takes, disabled: !ready, keep: { typing, keeping } };
}

/** Whether what is typed now is kept: the session runs, the connection is lost or just coming back, and the program hides nothing (`hidden` is null while that is not known). */
export function keepsTyping({ ready, live, running, follow, hidden, before }: { ready: boolean; live: boolean; running: boolean; follow: FollowState["kind"]; hidden: boolean | null; before: string }): boolean {
	const comingBack = follow === "waiting" || follow === "following";
	return !ready && running && (!live || comingBack) && hidden === false && !asksForSecret(before);
}

/**
 * Follows the session while the page can, and again whenever the engine or the connection changes (each reconnect
 * makes a new engine): every part goes through one feed, so the screen shows one clean copy, never a part twice.
 * A session on screen is also a seen one (`useSeen`).
 */
function useFollow(engine: PhoneEngine, id: string, live: boolean, drawing: TerminalDrawing | null, refresh: number, seeable: ShownStatusKind | null): Followed {
	const [follow, setFollow] = useState<FollowState>({ kind: "waiting" });
	const [by, setBy] = useState<PhoneEngine | null>(null);
	useSeen(engine, id, live, seeable);
	const feed = useMemo(() => drawing === null ? null : createTerminalFeed(drawing), [drawing]);
	useEffect(() => {
		if (!live || feed === null || drawing === null) return;
		let gone = false;
		feed.begin();
		setFollow({ kind: "waiting" });
		const stopOutput = engine.onTerminalOutput(part => {
			if (part.id === id) feed.part(part);
		});
		const stopSize = engine.onTerminalSize(size => {
			if (size.id === id) drawing.resize(size.cols, size.rows);
		});
		// Asked before it pushes or alerts, the desktop is told whether this page shows the session, and a hidden page says no.
		const stopAsked = engine.onShownAsked(asked => {
			if (asked.id === id) engine.answerShown(asked.ask, document.visibilityState === "visible");
		});
		engine.subscribeTerminal(id).then(answer => {
			if (gone) return;
			if (answer.outcome === "subscribed") {
				void drawSubscribed({ drawing, feed, answer, gone: () => gone, drawn: () => {
					setFollow({ kind: "following" });
					setBy(engine);
				} });
			} else setFollow(answer.outcome === "gone" ? { kind: "gone" } : { kind: "unsupported", message: answer.message });
		}, (error: unknown) => {
			if (!gone) setFollow({ kind: "failed", message: messageOf(error) });
		});
		return () => {
			gone = true;
			stopOutput();
			stopSize();
			stopAsked();
			engine.unsubscribeTerminal(id);
		};
	}, [engine, id, live, feed, drawing, refresh]);
	return { follow, by, seq: () => feed?.seq() ?? null };
}

/** The state a session shows when it is one that can be seen (Done, Error, or crashed), or null. */
function seeableKind(session: TerminalSession): ShownStatusKind | null {
	const { kind } = shownStatus(session);
	return canBeSeen(kind) ? kind : null;
}

/**
 * Tells the desktop this phone shows the session (issue 827), so its notification goes from every phone: on open, after
 * each reconnect (a new engine), and each time the page comes back to the front, never while the page is hidden. It
 * also tells again when the session's state turns into another one that can be seen (`seeable`, issue 815) while the
 * screen shows, since the desktop keeps a read mark only for Done, Error, and crashed; no other change tells again.
 */
function useSeen(engine: PhoneEngine, id: string, live: boolean, seeable: ShownStatusKind | null): void {
	const wasSeeable = useRef(seeable);
	useEffect(() => {
		const before = wasSeeable.current;
		wasSeeable.current = seeable;
		if (live && seeable !== null && seeable !== before && document.visibilityState === "visible") engine.seeTerminal(id);
	}, [seeable]);
	useEffect(() => {
		if (!live) return;
		const see = () => {
			if (document.visibilityState === "visible") engine.seeTerminal(id);
		};
		see();
		document.addEventListener("visibilitychange", see);
		return () => document.removeEventListener("visibilitychange", see);
	}, [engine, id, live]);
}

/**
 * The text size (issue 811): the choice, read from the phone once and written when it changes, the size xterm
 * reports it shows (a fit size has decimals and may be under 8), and whether the row of buttons is open. It works
 * with the session ended or the desktop gone: it only changes how the screen draws. A pinch chooses a size too (issue
 * 954), and until another is chosen here a button over the terminal goes back to the fitted one (issue 1160).
 */
function useTextSize(store: TextSizeStore | undefined) {
	const [choice, setChoice] = useState<TextSizeChoice>(() => readTextSize(store?.get() ?? null));
	const [px, setPx] = useState(choice.kind === "size" ? choice.px : DEFAULT_SIZE);
	const [open, setOpen] = useState(false);
	const [pinchedHere, setPinchedHere] = useState(false);
	const choose = (next: TextSizeChoice, byPinch = false) => {
		setChoice(next);
		setPinchedHere(byPinch);
		// At once, not when xterm reports it: a second quick tap counts from this size. A fit size is only known from xterm.
		if (next.kind === "size") setPx(next.px);
		store?.set(serializeTextSize(next));
	};
	return {
		choice,
		px,
		open,
		fit: choice.kind === "fit",
		shown: setPx,
		pinchedHere,
		pinched: (size: number) => choose({ kind: "size", px: size }, true),
		toggle: () => setOpen(was => !was),
		smaller: () => choose({ kind: "size", px: smallerSize(px) }),
		bigger: () => choose({ kind: "size", px: biggerSize(px) }),
		useFit: () => {
			if (choice.kind !== "fit") choose({ kind: "fit" });
		},
	};
}

/** Over the terminal's top right after a pinch: one tap back to the size that fits (issue 1160). */
export function FitButton({ fit }: { fit: () => void }) {
	return (
		<div className="terminal-over">
			<button type="button" className="terminal-fit" onPointerDown={keepFocus} onClick={fit}>Fit to width</button>
		</div>
	);
}

/**
 * Over the terminal's bottom right while the person reads back: one tap to the newest line (issue 1160). With `line`,
 * what is typed out of view (issue 1491), it is a bar over the bottom that shows the line's end.
 */
export function NewestButton({ go, line = null }: { go: () => void; line?: string | null }) {
	const shows = useId();
	return (
		<div className="terminal-over">
			<button type="button" className={line === null ? "terminal-newest" : "terminal-newest terminal-typed"} aria-label="Go to the newest line" aria-describedby={line === null ? undefined : shows} onPointerDown={keepFocus} onClick={go}>
				{line !== null && <span className="terminal-typed-line" id={shows}><span>{line}</span></span>}
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
			</button>
		</div>
	);
}

/** The row under the header: smaller, the size now, bigger, and Fit to width, each 44px or more, none taking focus from the field. */
function TextSizeRow({ size }: { size: ReturnType<typeof useTextSize> }) {
	if (!size.open) return null;
	return (
		<div className="text-size-row" id="text-size-row" role="group" aria-label="Text size">
			<button type="button" className="text-size-button" data-text-size="smaller" aria-label="Smaller text" disabled={!canSmaller(size.px)} onPointerDown={keepFocus} onClick={size.smaller}>
				<span className="text-size-small" aria-hidden="true">A</span>
				<span aria-hidden="true">-</span>
			</button>
			<span className="text-size-now" role="status">{shownSizeText(size.px)}</span>
			<button type="button" className="text-size-button" data-text-size="bigger" aria-label="Bigger text" disabled={!canBigger(size.px)} onPointerDown={keepFocus} onClick={size.bigger}>
				<span className="text-size-big" aria-hidden="true">A</span>
				<span aria-hidden="true">+</span>
			</button>
			<button type="button" className="text-size-fit" data-text-size="fit" aria-pressed={size.fit} onPointerDown={keepFocus} onClick={size.useFit}>Fit to width</button>
		</div>
	);
}
