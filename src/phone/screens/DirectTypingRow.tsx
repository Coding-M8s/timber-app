import { DIRECT_TYPING_TEXT, readDirectTyping, writeDirectTyping } from "../direct-typing";
import type { TextSizeStore } from "../platform";
import { SwitchRow, useKeptSwitch } from "./SwitchRow";

/** "Type straight into the terminal" (issue 949) on the Settings screen, off at first. */
export function DirectTypingRow({ store }: { store: TextSizeStore }) {
	const { on, change } = useKeptSwitch(store, readDirectTyping, writeDirectTyping);
	return (
		<SwitchRow name="direct-typing" words={DIRECT_TYPING_TEXT} on={on} change={change}>
			{on && <p className="push-note" data-direct-typing="dictation">{DIRECT_TYPING_TEXT.dictation}</p>}
		</SwitchRow>
	);
}
