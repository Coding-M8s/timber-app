import { useLayoutEffect, useRef } from "react";
import type { KeptTyping } from "../kept-typing";
import { useKeptWords } from "../use-kept-typing";
import { keepFocus } from "./KeyBar";

export interface KeptLineProps {
	typing: KeptTyping;
	session: string;
	/** Type these at the terminal's cursor, or null while it cannot be typed into. */
	send: ((words: string) => void) | null;
}

/** Over the keys: what was typed while not connected (issue 1165), and once connected again one tap to type it in the terminal. */
export function KeptLine({ typing, session, send }: KeptLineProps) {
	const words = useKeptWords(typing, session);
	const box = useRef<HTMLParagraphElement>(null);
	// The end shows, where the typing goes on.
	useLayoutEffect(() => {
		if (box.current !== null) box.current.scrollTop = box.current.scrollHeight;
	}, [words]);
	if (words === "") return null;
	const sendNow = () => {
		// Not kept any more before a letter of it goes.
		const taken = typing.take(session);
		if (taken !== "") send?.(taken);
	};
	return (
		<div className="kept-line" role="group" aria-label="Not sent yet">
			<div className="kept-text">
				<span className="kept-note" role="status">{typing.unsaved() ? "Not sent yet. This phone could not save it, so it goes when this page closes." : "Not sent yet"}</span>
				<p className="kept-words" ref={box}>{words}</p>
			</div>
			{send !== null && <button type="button" className="key kept-send" data-kept="send" onPointerDown={keepFocus} onClick={sendNow}>Send</button>}
			<button type="button" className="key" data-kept="discard" onPointerDown={keepFocus} onClick={() => typing.take(session)}>Discard</button>
		</div>
	);
}
