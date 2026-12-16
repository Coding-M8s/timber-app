import { type FormEvent, type PointerEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../shared/error-message";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type ShownStatusKind, canBeSeen, shownStatus } from "../../shared/session-status";
import type { TerminalSession } from "../../shared/terminal";
import { type PhoneAppearance, appearanceTheme } from "../appearance";
import { type FollowState, terminalNotice, terminalSubtitle, terminalTakesInput, worktreeName } from "../phone-format";
import { FIELD_LIMIT, listeningLine } from "../dictation";
import type { BrowserDictation, TerminalDevice, TextSizeStore } from "../platform";
import { keyboardIsOpen, keyboardMark } from "../keyboard";
import { SIDEWAYS_QUERY, wantsToLend } from "../sideways";
import { createTerminalFeed } from "../terminal-feed";
import { DEFAULT_SIZE, type TextSizeChoice, biggerSize, canBigger, canSmaller, readTextSize, serializeTextSize, shownSizeText, smallerSize } from "../text-size";
import { type Held, INTERRUPT, ROW_KEYS, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey, agentRuns, enterWrites, fieldChange, pressKey } from "../terminal-keys";
import { type TypedOutput, createTerminalOutput } from "../terminal-output";
import { useAttachments, type Attachments } from "../use-attachments";
import { useDictation } from "../use-dictation";
import { useTerminalSelection } from "../use-terminal-selection";
import { useKeyboardInset } from "../use-keyboard-inset";
import { useLendColumns } from "../use-lend-columns";
import { useMedia } from "../use-media";
import { AttachButton, AttachmentPicker, AttachmentTray } from "./Attachments";
import { BranchButton, Chevron, ClearIcon, KeyboardIcon, MicrophoneIcon, type Status } from "./parts";
import { LinkSheet, useTerminalLinks } from "./LinkSheet";
import { SelectionFoot } from "./SelectionBar";
import { type TerminalDrawing, TerminalView } from "./TerminalView";

/**
 * One session on the phone (issue 450, see docs/phone.md): its scrollback
 * and then its live output in xterm, and a key row and a field for typing,
 * since typing straight into xterm is unreliable on phone keyboards. It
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
	const follow = useFollow(engine, session.id, live, drawing, selection.missed, seeableKind(session));
	const takes = terminalTakesInput(session, follow, live);
	const notice = terminalNotice(session, follow);
	const theme = appearanceTheme(appearance, useMedia("(prefers-color-scheme: dark)"));
	useSidewaysColumns(engine, session.id, drawing, takes, follow);
	// Everything typed goes through one output, which holds a late carriage return (issue 865) until it is due, or drops it.
	const out = useTypedOutput(engine, session.id, takes);
	const keyboard = useKeyboardInset();
	const files = useAttachments({ engine, live });
	const stop = () => {
		stopListening.current();
		out.send(INTERRUPT);
	};

	return (
		<main className="screen terminal-screen" data-screen="terminal" data-session={session.id} data-keyboard={keyboardMark(keyboard)} style={{ height: `calc(100dvh - ${keyboard}px)` }}>
			<TerminalTop worktree={worktree} session={session} live={live} notice={notice} takes={takes} size={size} onBack={onBack} stop={stop} onBranch={onBranch} />
			<TerminalView spot={device?.spot} theme={theme} textSize={size.choice} onTextSize={size.shown} onReady={setDrawing} onSelect={selection.select} onLink={links.open} onMissed={selection.onMissed} />
			<SelectionFoot selection={selection}>
				<KeyRow disabled={!takes} out={out} agent={agentRuns(session)} session={session.id} files={files} drawing={drawing} dictation={device?.dictation} stopListening={stopListening} keyboardOpen={keyboardIsOpen(keyboard)} focusField={more.focusField} />
			</SelectionFoot>
			<LinkSheet links={links} />
		</main>
	);
}

/** The header, with Back, the text size, Stop, and Branch, and under it the text size row and what keeps the session from being typed into. */
function TerminalTop({ worktree, session, live, notice, takes, size, onBack, stop, onBranch }: { worktree: Worktree; session: TerminalSession; live: boolean; notice: string | null; takes: boolean; size: ReturnType<typeof useTextSize>; onBack: () => void; stop: () => void; onBranch: () => void }) {
	return (
		<>
			<header className="header worktree-header terminal-header">
				<button type="button" className="back" aria-label={`Back to ${worktreeName(worktree)}`} onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="terminal-name">{session.name}</h1>
					<span className="row-detail terminal-subtitle">{terminalSubtitle(worktree, session)}</span>
				</div>
				<button type="button" className="text-size-open" aria-label="Text size" aria-expanded={size.open} aria-controls="text-size-row" onPointerDown={keepFocus} onClick={size.toggle}>Aa</button>
				<button type="button" className="stop" disabled={!takes} onClick={stop}>Stop</button>
				<BranchButton onOpen={onBranch} />
			</header>
			<TextSizeRow size={size} />
			<TerminalNotices live={live} notice={notice} />
		</>
	);
}

/** Turned sideways, the session gets the columns that fit (issue 862); a new answer to the subscribe is a new follow object. */
function useSidewaysColumns(engine: PhoneEngine, id: string, drawing: TerminalDrawing | null, takes: boolean, follow: Parameters<typeof useLendColumns>[4]): void {
	const sideways = useMedia(SIDEWAYS_QUERY);
	useLendColumns(engine, id, drawing, wantsToLend(sideways, takes), follow);
}

/** The screen's one output (see `createTerminalOutput`): a late carriage return is dropped when the screen goes, the session changes, or the keys turn off. */
function useTypedOutput(engine: PhoneEngine, id: string, takes: boolean): TypedOutput {
	const out = useMemo(() => createTerminalOutput(bytes => engine.writeTerminal(id, bytes)), [engine, id]);
	useEffect(() => () => out.cancel(), [out]);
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

/**
 * Follows the session while the page can, and again whenever the engine or the connection changes (each reconnect
 * makes a new engine): every part goes through one feed, so the screen shows one clean copy, never a part twice.
 * A session on screen is also a seen one (`useSeen`).
 */
function useFollow(engine: PhoneEngine, id: string, live: boolean, drawing: TerminalDrawing | null, refresh: number, seeable: ShownStatusKind | null): FollowState {
	const [follow, setFollow] = useState<FollowState>({ kind: "waiting" });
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
		// Asked before it pushes, the desktop is told whether this page shows the session, and a hidden page says no.
		const stopAsked = engine.onShownAsked(asked => {
			if (asked.id === id) engine.answerShown(asked.ask, document.visibilityState === "visible");
		});
		engine.subscribeTerminal(id).then(answer => {
			if (gone) return;
			if (answer.outcome === "subscribed") {
				// Sized first, so the scrollback is drawn at the pseudo terminal's own width.
				drawing.resize(answer.cols, answer.rows);
				feed.snapshot(answer);
				setFollow({ kind: "following" });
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
	return follow;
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

/** Keeps a tap on a key from taking focus off the field, so the phone's keyboard stays up. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

/**
 * The text size (issue 811): the choice, read from the phone once and written when it changes, the size xterm
 * reports it shows (a fit size has decimals and may be under 8), and whether the row of buttons is open. It works
 * with the session ended or the desktop gone: it only changes how the screen draws.
 */
function useTextSize(store: TextSizeStore | undefined) {
	const [choice, setChoice] = useState<TextSizeChoice>(() => readTextSize(store?.get() ?? null));
	const [px, setPx] = useState(choice.kind === "size" ? choice.px : DEFAULT_SIZE);
	const [open, setOpen] = useState(false);
	const choose = (next: TextSizeChoice) => {
		setChoice(next);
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
		toggle: () => setOpen(was => !was),
		smaller: () => choose({ kind: "size", px: smallerSize(px) }),
		bigger: () => choose({ kind: "size", px: biggerSize(px) }),
		useFit: () => {
			if (choice.kind !== "fit") choose({ kind: "fit" });
		},
	};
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

/** Everything the key row and the field need of the screen. */
interface KeyRowProps {
	disabled: boolean;
	out: TypedOutput;
	/** Whether an agent runs in the session, which decides how Enter sends text (see `enterWrites`). */
	agent: boolean;
	session: string;
	files: Attachments;
	drawing: TerminalDrawing | null;
	dictation: BrowserDictation | undefined;
	stopListening: RefObject<() => void>;
	keyboardOpen: boolean;
	/** Focus the field once, as soon as it takes typing. */
	focusField: boolean | undefined;
}

/** Focuses the field once, when it is `wanted` and first not `disabled`, and never again while the screen shows. */
function useFocusOnce(field: RefObject<HTMLInputElement | null>, wanted: boolean | undefined, disabled: boolean): void {
	const done = useRef(false);
	useEffect(() => {
		if (wanted !== true || disabled || done.current) return;
		done.current = true;
		field.current?.focus({ preventScroll: true });
	}, [field, wanted, disabled]);
}

/** The field's words once `sent` went: what was typed after them, or all of them when they were changed since. */
const withoutSent = (words: string, sent: string) => words.startsWith(sent) ? words.slice(sent.length) : words;

/** The key bar, and under it the field, the microphone where there is one, and Enter. */
function KeyRow({ disabled, out, agent, session, files, drawing, dictation, stopListening, keyboardOpen, focusField }: KeyRowProps) {
	const [held, setHeld] = useState<Held>(null);
	const [text, setText] = useState("");
	const field = useRef<HTMLInputElement>(null);
	useFocusOnce(field, focusField, disabled);
	// The field's text as of now, which dictation reads when its timer runs out.
	const current = useRef("");
	const put = (next: string) => {
		current.current = next;
		setText(next);
	};
	const submit = () => {
		if (files.items.length > 0) return void submitWithFiles();
		// An agent reads text and a carriage return in one write as a paste, so Enter is sent as its writes say (issue 865).
		out.submit(enterWrites(current.current, agent && drawing?.bracketedPaste() === true));
		put("");
		setHeld(null);
	};
	/**
	 * Enter with files: the desktop types the files and the text. Only a sent message clears the tray and the words
	 * it carried; words typed while it went stay. Anything else leaves both, with the reason in the tray.
	 */
	const submitWithFiles = async () => {
		// The desktop types these, not `out`, so a late carriage return still waiting goes first.
		out.submit([]);
		const sent = current.current;
		const outcome = await files.send(session, sent);
		if (!outcome.sent) return;
		put(withoutSent(current.current, sent));
		setHeld(null);
	};
	const voice = useDictation({ dictation, disabled, text: () => current.current, put, submit, started: () => setHeld(null) });
	stopListening.current = voice.stop;
	useEffect(() => {
		if (disabled) setHeld(null);
	}, [disabled]);

	const press = (key: RowKey) => {
		// A key of the row ends listening and keeps the words, as typing by hand does.
		voice.stop();
		const pressed = pressKey(key, held, drawing?.applicationCursor() ?? false);
		if (pressed.send !== null) out.send(pressed.send);
		setHeld(pressed.held);
	};
	const typed = (next: string) => {
		// Typing by hand while listening ends it and keeps what was typed.
		voice.stop();
		const change = fieldChange(text, next, held);
		if (change.send !== null) out.send(change.send);
		put(change.value);
		setHeld(null);
	};
	const enter = (event: FormEvent) => {
		event.preventDefault();
		if (disabled) return;
		voice.stop();
		submit();
	};
	// Emptied by hand: listening ends, the words are gone, nothing is sent, and the field keeps the focus it had.
	const clear = () => {
		voice.stop();
		put("");
	};
	// Hide is a blur. Show is a focus inside the tap, which iPhone needs; a field that kept focus after Android's back button is blurred first so it opens again.
	const toggleKeyboard = () => {
		const input = field.current;
		if (input === null) return;
		if (keyboardOpen) return input.blur();
		if (document.activeElement === input) input.blur();
		input.focus({ preventScroll: true });
	};
	const microphone = dictation?.available() === true;

	return (
		<div className="terminal-input">
			<KeyBar held={held} disabled={disabled} keyboardOpen={keyboardOpen} press={press} toggleKeyboard={toggleKeyboard} />
			<DictationLine voice={voice} />
			<AttachmentTray files={files} />
			<form className="input-row" onSubmit={enter}>
				<AttachButton files={files} disabled={disabled} />
				<label className="visually-hidden" htmlFor="terminal-field">Send to terminal</label>
				<FieldBox field={field} text={text} disabled={disabled} typed={typed} clear={clear} />
				{microphone && (
					<button
						type="button"
						className="mic"
						aria-label={voice.listening === null ? "Dictate" : "Recording. Tap to stop"}
						aria-pressed={voice.listening !== null}
						disabled={disabled}
						onPointerDown={keepFocus}
						onClick={voice.toggle}
					>
						<MicrophoneIcon />
					</button>
				)}
				<button type="submit" className="enter" disabled={disabled} onPointerDown={keepFocus}>Enter</button>
			</form>
			{/* After the field, which is positioned for its Clear button and would be drawn over the sheet. */}
			<AttachmentPicker files={files} />
		</div>
	);
}

/** What dictation is doing, or what went wrong, over the field. */
function DictationLine({ voice }: { voice: ReturnType<typeof useDictation> }) {
	const line = voice.listening === null ? voice.problem : listeningLine(voice.listening);
	if (line === null) return null;
	return <p className={voice.listening === null ? "dictation-line dictation-problem" : "dictation-line"} role="status">{line}</p>;
}

/** The keys, which scroll sideways, and pinned at the bar's right end, outside the scroller, the button for the phone's keyboard. */
function KeyBar({ held, disabled, keyboardOpen, press, toggleKeyboard }: { held: Held; disabled: boolean; keyboardOpen: boolean; press: (key: RowKey) => void; toggleKeyboard: () => void }) {
	return (
		<div className="key-bar">
			<div className="key-row" role="toolbar" aria-label="Keys">
				{ROW_KEYS.map(key => (
					<button
						key={key}
						type="button"
						className="key"
						data-key={key}
						aria-label={ROW_KEY_NAMES[key]}
						aria-pressed={key === "ctrl" || key === "alt" ? held === key : undefined}
						disabled={disabled}
						onPointerDown={keepFocus}
						onClick={() => press(key)}
					>
						{ROW_KEY_LABELS[key]}
					</button>
				))}
			</div>
			<button
				type="button"
				className="keyboard-toggle"
				aria-label={keyboardOpen ? "Hide keyboard" : "Show keyboard"}
				disabled={disabled}
				onPointerDown={keepFocus}
				onClick={toggleKeyboard}
			>
				<KeyboardIcon open={keyboardOpen} />
			</button>
		</div>
	);
}

/** The field, with the x that clears it inside its right end while it holds text. */
function FieldBox({ field, text, disabled, typed, clear }: { field: RefObject<HTMLInputElement | null>; text: string; disabled: boolean; typed: (next: string) => void; clear: () => void }) {
	return (
		<div className="input-field">
			<input
				id="terminal-field"
				ref={field}
				value={text}
				placeholder="Type, then Enter"
				disabled={disabled}
				maxLength={FIELD_LIMIT}
				autoCapitalize="off"
				autoCorrect="off"
				autoComplete="off"
				spellCheck={false}
				enterKeyHint="send"
				onChange={event => typed(event.target.value)}
			/>
			{text !== "" && (
				<button type="button" className="clear" aria-label="Clear" disabled={disabled} onPointerDown={keepFocus} onClick={clear}>
					<ClearIcon />
				</button>
			)}
		</div>
	);
}
