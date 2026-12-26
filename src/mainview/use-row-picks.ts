import { useState } from "react";
import { type RowChoice, type RowChoices, withChoice, withCrewPicked } from "./dispatch-format";

/**
 * What a person chose in Dispatch, on the desktop or a phone: each issue's
 * choices, and the crew picked for this Dispatch alone, undefined for the
 * repository's own (issue 1237). `changed` runs with every choice.
 */
export function useRowPicks(changed: () => void) {
	const [choices, setChoices] = useState<RowChoices>({});
	const [crew, setCrew] = useState<string>();
	return {
		choices,
		crew,
		change(key: string, next: Partial<RowChoice>) {
			setChoices(current => withChoice(current, key, next));
			changed();
		},
		pickCrew(next: string) {
			setCrew(next);
			setChoices(withCrewPicked);
			changed();
		},
	};
}
