import { type FormEvent, type PointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../shared/error-message";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type PhoneAppearance, appearanceTheme } from "../appearance";
import { type FollowState, terminalNotice, terminalSubtitle, terminalTakesInput, worktreeName } from "../phone-format";
import { FIELD_LIMIT, listeningLine } from "../dictation";
import type { BrowserDictation, TerminalDevice, TextSizeStore } from "../platform";
import { keyboardIsOpen } from "../keyboard";
import { SIDEWAYS_QUERY, wantsToLend } from "../sideways";
import { createTerminalFeed } from "../terminal-feed";
import { DEFAULT_SIZE, type TextSizeChoice, biggerSize, canBigger, canSmaller, readTextSize, serializeTextSize, shownSizeText, smallerSize } from "../text-size";
import { INTERRUPT, ROW_KEYS, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey, enterBytes, fieldChange, rowKeyBytes } from "../terminal-keys";
import { useDictation } from "../use-dictation";
import { useTerminalSelection } from "../use-terminal-selection";
import { useKeyboardInset } from "../use-keyboard-inset";
import { useLendColumns } from "../use-lend-columns";
import { useMedia } from "../use-media";
import { Chevron, MicrophoneIcon, type Status } from "./parts";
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
}

export function TerminalScreen({ engine, worktree, session, status, appearance, device, onBack }: TerminalScreenProps) {
	const [drawing, setDrawing] = useState<TerminalDrawing | null>(null);
	const size = useTextSize(device?.textSize);
	const live = status !== "not-connected";
	// Stop also ends listening, so words heard before an interrupt are never sent after it by the quiet time.
	const stopListening = useRef<() => void>(() => undefined);
	const selection = useTerminalSelection(device?.clipboard, stopListening);
	const links = useTerminalLinks();
	const follow = useFollow(engine, session.id, live, drawing, selection.missed);
	const takes = terminalTakesInput(session, follow, live);
	const notice = terminalNotice(session, follow);
	const theme = appearanceTheme(appearance, useMedia("(prefers-color-scheme: dark)"));
	// Turned sideways, the session gets the columns that fit (issue 862); a new answer to the subscribe is a new follow object.
	const sideways = useMedia(SIDEWAYS_QUERY);
	useLendColumns(engine, session.id, drawing, wantsToLend(sideways, takes), follow);
	const send = useCallback((bytes: string) => engine.writeTerminal(session.id, bytes), [engine, session.id]);
	const keyboard = useKeyboardInset();
	const stop = () => {
		stopListening.current();
		send(INTERRUPT);
	};

	return (
		<main className="screen terminal-screen" data-screen="terminal" data-session={session.id} data-keyboard={keyboardIsOpen(keyboard) ? "open" : undefined} style={{ height: `calc(100dvh - ${keyboard}px)` }}>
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
			</header>
			<TextSizeRow size={size} />
			<Notices live={live} notice={notice} />
			<TerminalView theme={theme} textSize={size.choice} onTextSize={size.shown} onReady={setDrawing} onSelect={selection.select} onLink={links.open} onMissed={selection.onMissed} />
			<SelectionFoot selection={selection}>
				<KeyRow disabled={!takes} send={send} drawing={drawing} dictation={device?.dictation} stopListening={stopListening} />
			</SelectionFoot>
			<LinkSheet links={links} />
		</main>
	);
}

/** The lines under the header: "Not connected", and how the session ended or why it cannot be followed. */
function Notices({ live, notice }: { live: boolean; notice: string | null }) {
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
function useFollow(engine: PhoneEngine, id: string, live: boolean, drawing: TerminalDrawing | null, refresh: number): FollowState {
	const [follow, setFollow] = useState<FollowState>({ kind: "waiting" });
	useSeen(engine, id, live);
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

/**
 * Tells the desktop this phone shows the session (issue 827), so its notification goes from every phone: on open, after
 * each reconnect (a new engine), and each time the page comes back to the front, never while the page is hidden.
 */
function useSeen(engine: PhoneEngine, id: string, live: boolean): void {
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

/** The key row, which scrolls sideways, and under it the field, the microphone where there is one, and Enter. */
function KeyRow({ disabled, send, drawing, dictation, stopListening }: { disabled: boolean; send: (bytes: string) => void; drawing: TerminalDrawing | null; dictation: BrowserDictation | undefined; stopListening: RefObject<() => void> }) {
	const [ctrl, setCtrl] = useState(false);
	const [text, setText] = useState("");
	// The field's text as of now, which dictation reads when its timer runs out.
	const current = useRef("");
	const put = (next: string) => {
		current.current = next;
		setText(next);
	};
	const submit = () => {
		send(enterBytes(current.current));
		put("");
		setCtrl(false);
	};
	const voice = useDictation({ dictation, disabled, text: () => current.current, put, submit, started: () => setCtrl(false) });
	stopListening.current = voice.stop;
	useEffect(() => {
		if (disabled) setCtrl(false);
	}, [disabled]);

	const press = (key: RowKey) => {
		// A key of the row ends listening and keeps the words, as typing by hand does.
		voice.stop();
		if (key === "ctrl") return setCtrl(held => !held);
		const bytes = rowKeyBytes(key, drawing?.applicationCursor() ?? false);
		if (bytes !== null) send(bytes);
		setCtrl(false);
	};
	const typed = (next: string) => {
		// Typing by hand while listening ends it and keeps what was typed.
		voice.stop();
		const change = fieldChange(text, next, ctrl);
		if (change.send !== null) send(change.send);
		put(change.value);
		setCtrl(change.ctrlHeld);
	};
	const enter = (event: FormEvent) => {
		event.preventDefault();
		if (disabled) return;
		voice.stop();
		submit();
	};
	const line = voice.listening === null ? voice.problem : listeningLine(voice.listening);
	const microphone = dictation?.available() === true;

	return (
		<div className="terminal-input">
			<div className="key-row" role="toolbar" aria-label="Keys">
				{ROW_KEYS.map(key => (
					<button
						key={key}
						type="button"
						className="key"
						data-key={key}
						aria-label={ROW_KEY_NAMES[key]}
						aria-pressed={key === "ctrl" ? ctrl : undefined}
						disabled={disabled}
						onPointerDown={keepFocus}
						onClick={() => press(key)}
					>
						{ROW_KEY_LABELS[key]}
					</button>
				))}
			</div>
			{line !== null && <p className={voice.listening === null ? "dictation-line dictation-problem" : "dictation-line"} role="status">{line}</p>}
			<form className="input-row" onSubmit={enter}>
				<label className="visually-hidden" htmlFor="terminal-field">Send to terminal</label>
				<input
					id="terminal-field"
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
				{microphone && (
					<button
						type="button"
						className="mic"
						aria-label={voice.listening === null ? "Dictate" : "Stop dictating"}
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
		</div>
	);
}
