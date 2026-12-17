import { type RefObject, useEffect, useState } from "react";
import type { Repository } from "../shared/model";
import type { RepositoryGroups } from "../shared/repository-groups";
import { type PressTarget, type PressedPart, pressedPart } from "./press";
import { usePress } from "./use-press";

/**
 * The row or header of the Workspace list that a press and hold opened a sheet for (issue 912), as the list has it
 * now: `part` is null while no sheet is open, and the press goes away on its own once its worktree, repository, or
 * group leaves the list. `open` is also what a tap on a group's name calls. `onPress` runs first for a press and hold,
 * so the rest of that touch can be kept from pulling the list.
 */
export function usePressedPart(list: RefObject<HTMLElement | null>, repositories: readonly Repository[] | null, groups: RepositoryGroups, onPress: () => void) {
	const [pressed, setPressed] = useState<PressTarget | null>(null);
	usePress(list, target => {
		onPress();
		// The keyboard of a field that had it goes away with the sheet opening.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setPressed(target);
	});
	const part: PressedPart | null = pressed === null ? null : pressedPart(pressed, repositories, groups);
	useEffect(() => {
		if (pressed !== null && part === null) setPressed(null);
	}, [pressed, part]);
	return { part, open: setPressed, close: () => setPressed(null) };
}
