import { type FormEvent, type PointerEvent, useCallback, useEffect, useMemo, useState } from "react";
import { messageOf } from "../../shared/error-message";
import type { Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type PhoneAppearance, appearanceTheme } from "../appearance";
import { type FollowState, terminalNotice, terminalSubtitle, terminalTakesInput, worktreeName } from "../phone-format";
import { createTerminalFeed } from "../terminal-feed";
import { INTERRUPT, ROW_KEYS, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey, enterBytes, fieldChange, rowKeyBytes } from "../terminal-keys";
import { Chevron, type Status } from "./parts";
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
	onBack: () => void;
}

export function TerminalScreen({ engine, worktree, session, status, appearance, onBack }: TerminalScreenProps) {
	const [drawing, setDrawing] = useState<TerminalDrawing | null>(null);
	const live = status !== "not-connected";
	const follow = useFollow(engine, session.id, live, drawing);
	const takes = terminalTakesInput(session, follow, live);
	const notice = terminalNotice(session, follow);
	const theme = appearanceTheme(appearance, useSystemDark());
	const send = useCallback((bytes: string) => engine.writeTerminal(session.id, bytes), [engine, session.id]);
	const keyboard = useKeyboardInset();

	return (
		<main className="screen terminal-screen" data-screen="terminal" data-session={session.id} style={{ height: `calc(100dvh - ${keyboard}px)` }}>
			<header className="header worktree-header terminal-header">
				<button type="button" className="back" aria-label={`Back to ${worktreeName(worktree)}`} onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="terminal-name">{session.name}</h1>
					<span className="row-detail terminal-subtitle">{terminalSubtitle(worktree, session)}</span>
				</div>
				<button type="button" className="stop" disabled={!takes} onClick={() => send(INTERRUPT)}>Stop</button>
			</header>
			{!live && <p className="terminal-notice" role="status">Not connected</p>}
			{notice !== null && <p className="terminal-notice" role="status">{notice}</p>}
			<TerminalView theme={theme} onReady={setDrawing} />
			<KeyRow disabled={!takes} send={send} drawing={drawing} />
		</main>
	);
}

/**
 * Follows the session while the page can, and again whenever the engine or the connection changes (each reconnect
 * makes a new engine): every part goes through one feed, so the screen shows one clean copy, never a part twice.
 */
function useFollow(engine: PhoneEngine, id: string, live: boolean, drawing: TerminalDrawing | null): FollowState {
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
	}, [engine, id, live, feed, drawing]);
	return follow;
}

/** Whether the phone is set to dark, for System, as it changes. */
function useSystemDark(): boolean {
	const query = "(prefers-color-scheme: dark)";
	const [dark, setDark] = useState(() => matchMedia(query).matches);
	useEffect(() => {
		const media = matchMedia(query);
		const changed = () => setDark(media.matches);
		media.addEventListener("change", changed);
		return () => media.removeEventListener("change", changed);
	}, []);
	return dark;
}

/**
 * How much of the screen the phone's keyboard covers, so the screen ends above it and the field stays in sight:
 * the layout's height less the visible part's, which phones shrink for the keyboard.
 */
function useKeyboardInset(): number {
	const [inset, setInset] = useState(0);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const changed = () => setInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
		viewport.addEventListener("resize", changed);
		viewport.addEventListener("scroll", changed);
		changed();
		return () => {
			viewport.removeEventListener("resize", changed);
			viewport.removeEventListener("scroll", changed);
		};
	}, []);
	return inset;
}

/** Keeps a tap on a key from taking focus off the field, so the phone's keyboard stays up. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

/** The key row, which scrolls sideways, and under it the field and Enter. */
function KeyRow({ disabled, send, drawing }: { disabled: boolean; send: (bytes: string) => void; drawing: TerminalDrawing | null }) {
	const [ctrl, setCtrl] = useState(false);
	const [text, setText] = useState("");
	useEffect(() => {
		if (disabled) setCtrl(false);
	}, [disabled]);

	const press = (key: RowKey) => {
		if (key === "ctrl") return setCtrl(held => !held);
		const bytes = rowKeyBytes(key, drawing?.applicationCursor() ?? false);
		if (bytes !== null) send(bytes);
		setCtrl(false);
	};
	const typed = (next: string) => {
		const change = fieldChange(text, next, ctrl);
		if (change.send !== null) send(change.send);
		setText(change.value);
		setCtrl(change.ctrlHeld);
	};
	const enter = (event: FormEvent) => {
		event.preventDefault();
		if (disabled) return;
		send(enterBytes(text));
		setText("");
		setCtrl(false);
	};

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
			<form className="input-row" onSubmit={enter}>
				<label className="visually-hidden" htmlFor="terminal-field">Send to terminal</label>
				<input
					id="terminal-field"
					value={text}
					placeholder="Type, then Enter"
					disabled={disabled}
					maxLength={4096}
					autoCapitalize="off"
					autoCorrect="off"
					autoComplete="off"
					spellCheck={false}
					enterKeyHint="send"
					onChange={event => typed(event.target.value)}
				/>
				<button type="submit" className="enter" disabled={disabled} onPointerDown={keepFocus}>Enter</button>
			</form>
		</div>
	);
}
