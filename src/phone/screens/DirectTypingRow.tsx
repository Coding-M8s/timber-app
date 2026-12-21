import { useState } from "react";
import { DIRECT_TYPING_TEXT, readDirectTyping, writeDirectTyping } from "../direct-typing";
import type { TextSizeStore } from "../platform";

/** "Type straight into the terminal" (issue 949) on the Settings screen, off at first. Kept on this phone at once, and nothing is sent to the desktop. */
export function DirectTypingRow({ store }: { store: TextSizeStore }) {
	const [on, setOn] = useState(() => readDirectTyping(store.get()));
	const change = () => {
		setOn(!on);
		store.set(writeDirectTyping(!on));
	};
	return (
		<section className="push-row" data-direct-typing={on ? "on" : "off"}>
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id="direct-typing-title">{DIRECT_TYPING_TEXT.title}</span>
					<span className="push-note" id="direct-typing-note">{DIRECT_TYPING_TEXT.note}</span>
				</div>
				<button type="button" role="switch" className="bot-switch" aria-labelledby="direct-typing-title" aria-describedby="direct-typing-note" aria-checked={on} onClick={change}>
					<span className="switch" data-on={on} aria-hidden="true" />
				</button>
			</div>
			{on && <p className="push-note" data-direct-typing="dictation">{DIRECT_TYPING_TEXT.dictation}</p>}
		</section>
	);
}
