import { type ActedContainer, type ContainerChoice, VOLUMES_KEPT, chooseContainers, describeActionSubmit, describeActionTitle, sameWorktree, type ContainerActionTarget } from "../mainview/container-action-format";
import { type ContainerMenuEntry, type ContainersPanelModel, containersPanelModel } from "../mainview/containers-format";
import { type ContainerAction, type ContainersResult, describeContainerCommand } from "../shared/containers";
import type { Worktree } from "../shared/model";
import { MAX_ACTED_CONTAINERS, TOO_MANY_CONTAINERS } from "../shared/phone/container-params";
import { PERMISSION_REFUSED } from "../shared/phone/settings";
import type { ActionRow } from "./action-plan";
import { worktreeName } from "./phone-format";

/**
 * What the phone's Containers view does differently from the window's (issue
 * 1621), without React. The list, its words, and what each action takes are the
 * window's own (../mainview/containers-format.ts and container-action-format.ts).
 */

/** Why nothing is done to all unlinked containers at once when the desktop did not say which are Expected. */
export const UNKNOWN_EXPECTED = "The desktop did not say which of these are marked Expected, so none is acted on from here.";

/** What a phone knows of a read besides what it lists. */
export interface PhoneContainersParts {
	/** The repository's worktrees, in the order the Workspace list shows them. */
	worktrees: readonly Worktree[];
	now: number;
	acting: Readonly<Record<string, ContainerAction>>;
	problems: Readonly<Record<string, string>>;
}

/**
 * The window's model of a read, for a phone: no port opens, as its address is
 * the desktop's own, and the unlinked ones have no actions on all of them while
 * the desktop did not say which are Expected.
 */
export function phoneContainersModel(result: ContainersResult | undefined, { worktrees, now, acting, problems }: PhoneContainersParts): ContainersPanelModel {
	const desktop = result?.outcome === "read" ? result.desktop : undefined;
	const model = containersPanelModel(result, {
		worktrees: worktrees.map(worktree => ({ path: worktree.path, canonicalPath: worktree.canonicalPath, label: worktreeName(worktree) })),
		template: null,
		opens: false,
		expected: desktop?.expected ?? [],
		windows: desktop?.windows ?? false,
		now,
		acting,
		problems,
	});
	return model.kind === "listed" && desktop === undefined ? { ...model, menu: [] } : model;
}

/** A menu's entries as a sheet's rows. One that is off says why, which the window may say in a tooltip. */
export function menuRows(entries: readonly ContainerMenuEntry[], removal: boolean): ActionRow<string>[] {
	return entries.map(({ label, action, note, tooltip, disabled, danger }) => {
		const refused = !removal && (action.kind === "ask" || action.kind === "act") && action.action === "remove" ? PERMISSION_REFUSED.removal : null;
		return { id: label, label, blocker: disabled ? note ?? tooltip ?? null : refused, ...(danger ? { danger } : {}) };
	});
}

/** An action picked, before it runs: on containers already named, or on a target whose containers are read first. */
export type Picked = { action: ContainerAction } & ({ containers: readonly ActedContainer[] } | { target: ContainerActionTarget });

const targetOf = (picked: Picked): ContainerActionTarget => {
	if ("target" in picked) return picked.target;
	const [first] = picked.containers;
	return picked.containers.length === 1 || first!.group === null ? { kind: "container", id: first!.id } : { kind: "worktree", path: first!.group, canonicalPath: null };
};

/** The containers an action takes, from a read made for it when they were not named. */
export function pickedContainers(picked: Picked, result: ContainersResult | undefined): ContainerChoice {
	if ("containers" in picked) return { ok: true, containers: [...picked.containers] };
	const desktop = result?.outcome === "read" ? result.desktop : undefined;
	if (result?.outcome === "read" && desktop === undefined && picked.target.kind === "unlinked") return { ok: false, message: UNKNOWN_EXPECTED };
	return chooseContainers(result, picked.action, picked.target, { expected: desktop?.expected ?? [], windows: desktop?.windows ?? false });
}

/**
 * The ended actions a read has overtaken, whose rows may stop saying what they
 * are doing: each read is numbered by how many actions had ended when it was
 * asked. `answered` is that number of the latest answer, `failed` of the read
 * that failed, if the latest one did. A read asked before an action ended
 * releases nothing, so no row goes back to how it was for a moment.
 */
export function endingsOver<T extends { at: number }>(endings: readonly T[], answered: number | null, failed: number | null): T[] {
	return endings.filter(ending => (answered !== null && answered >= ending.at) || (failed !== null && failed >= ending.at));
}

/** Why an action cannot run yet, or null. */
function whyOff(action: ContainerAction, choice: ContainerChoice | null, removal: boolean): string | null {
	if (choice === null) return "Reading the containers";
	if (!choice.ok) return choice.message;
	if (action === "remove" && !removal) return PERMISSION_REFUSED.removal;
	return choice.containers.length > MAX_ACTED_CONTAINERS ? TOO_MANY_CONTAINERS : null;
}

/** What the sheet of an action shows before it runs, in the words of the window's dialog. `choice` is null while it reads. */
export function actionSheet(picked: Picked, choice: ContainerChoice | null, worktrees: readonly Worktree[], removal: boolean) {
	const { action } = picked;
	const containers = choice?.ok ? choice.containers : [];
	const target = targetOf(picked);
	const worktree = target.kind === "worktree" ? worktrees.find(listed => sameWorktree(listed, target)) : undefined;
	return {
		title: describeActionTitle(action, target, worktree ? worktreeName(worktree) : null, containers),
		notes: action === "remove" && containers.length > 0 ? [VOLUMES_KEPT] : [],
		containers,
		command: containers.length === 0 ? null : describeContainerCommand(action, containers.map(container => container.id)),
		blocker: whyOff(action, choice, removal),
		runLabel: describeActionSubmit(action, containers.length),
		danger: action === "remove",
	};
}
