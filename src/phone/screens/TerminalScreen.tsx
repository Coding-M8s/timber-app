import { type FormEvent, type PointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../shared/error-message";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type PhoneAppearance, appearanceTheme } from "../appearance";
import { type FollowState, terminalNotice, terminalSubtitle, terminalTakesInput, worktreeName } from "../phone-format";
import { FIELD_LIMIT, listeningLine } from "../dictation";
import type { BrowserDictation, TerminalDevice } from "../platform";
import { keyboardIsOpen } from "../keyboard";
import { SIDEWAYS_QUERY, wantsToLend } from "../sideways";
import { createTerminalFeed } from "../terminal-feed";
import { INTERRUPT, ROW_KEYS, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey, enterBytes, fieldChange, rowKeyBytes } from "../terminal-keys";
import { useDictation } from "../use-dictation";
import { useTerminalSelection } from "../use-terminal-selection";
import { useKeyboardInset } from "../use-keyboard-inset";
import { useLendColumns } from "../use-lend-columns";
import { useMedia } from "../use-media";
import { Chevron, MicrophoneIcon, type Status } from "./parts";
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
	/** The phone's dictation (issue 461), absent for no microphone button, and its clipboard (issue 810), absent to show the text to copy by hand. */
	device?: TerminalDevice | undefined;
	onBack: () => void;
}

export function TerminalScreen({ engine, worktree, session, status, appearance, device, onBack }: TerminalScreenProps) {
	const [drawing, setDrawing] = useState<TerminalDrawing | null>(null);
	const live = status !== "not-connected";
	// Stop also ends listening, so words heard before an interrupt are never sent after it by the quiet time.
	const stopListening = useRef<() => void>(() => undefined);
	const selection = useTerminalSelection(device?.clipboard, stopListening);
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
				<button type="button" className="stop" disabled={!takes} onClick={stop}>Stop</button>
			</header>
			{!live && <p className="terminal-notice" role="status">Not connected</p>}
			{notice !== null && <p className="terminal-notice" role="status">{notice}</p>}
			<TerminalView theme={theme} onReady={setDrawing} onSelect={selection.select} onMissed={selection.onMissed} />
			<SelectionFoot selection={selection}>
				<KeyRow disabled={!takes} send={send} drawing={drawing} dictation={device?.dictation} stopListening={stopListening} />
			</SelectionFoot>
		</main>
	);
}

/**
 * Follows the session while the page can, and again whenever the engine or the connection changes (each reconnect
 * makes a new engine): every part goes through one feed, so the screen shows one clean copy, never a part twice.
 */
function useFollow(engine: PhoneEngine, id: string, live: boolean, drawing: TerminalDrawing | null, refresh: number): FollowState {
	const [follow, setFollow] = useState<FollowState>({ kind: "waiting" });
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
			engine.unsubscribeTerminal(id);
		};
	}, [engine, id, live, feed, drawing, refresh]);
	return follow;
}

/** Keeps a tap on a key from taking focus off the field, so the phone's keyboard stays up. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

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
