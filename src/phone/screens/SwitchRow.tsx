import { type ReactNode, useState } from "react";
import type { TextSizeStore } from "../platform";

/** A switch of the phone's own, on or off as its store holds it: the kept "on" is on, anything else is off. Kept at once, and nothing is sent to the desktop. */
export function useKeptSwitch(store: TextSizeStore, read: (value: string | null) => boolean, write: (on: boolean) => string) {
	const [on, setOn] = useState(() => read(store.get()));
	const change = () => {
		setOn(!on);
		store.set(write(!on));
	};
	return { on, change };
}

/** A switch on the Settings screen with its title and note, marked `data-<name>`, and under it what `children` add. */
export function SwitchRow({ name, words, on, change, children }: { name: string; words: { title: string; note: string }; on: boolean; change: () => void; children?: ReactNode }) {
	return (
		<section className="push-row" {...{ [`data-${name}`]: on ? "on" : "off" }}>
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id={`${name}-title`}>{words.title}</span>
					<span className="push-note" id={`${name}-note`}>{words.note}</span>
				</div>
				<button type="button" role="switch" className="bot-switch" aria-labelledby={`${name}-title`} aria-describedby={`${name}-note`} aria-checked={on} onClick={change}>
					<span className="switch" data-on={on} aria-hidden="true" />
				</button>
			</div>
			{children}
		</section>
	);
}
