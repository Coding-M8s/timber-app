import { useEffect, useState } from "react";
import { describeContainerCommand } from "../../shared/containers";
import type { Repository } from "../../shared/model";
import { type ActedContainer, type ContainerChoice, VOLUMES_KEPT, actingWord, chooseContainers, describeActionSubmit, describeActionTitle, sameWorktree } from "../container-action-format";
import { worktreeLabel } from "../format";
import { isWindows } from "../platform";
import { useAppState, useStore } from "../store/react";
import type { DialogRequest } from "../store/state";
import { OperationDialog } from "./OperationDialog";

type ContainerActionRequest = Extract<DialogRequest, { kind: "container-action" }>;

/** The containers to act on, from a read made as the dialog opened, then kept: a later read never changes what the person agrees to. Null while it reads. */
function useChoice({ repository, action, target }: ContainerActionRequest): ContainerChoice | null {
	const store = useStore();
	const [choice, setChoice] = useState<ContainerChoice | null>(null);
	useEffect(() => {
		let open = true;
		void store.readContainers(repository).then(() => {
			const { containers, layout } = store.getState();
			if (open) setChoice(chooseContainers(containers[repository], action, target, { expected: layout.expectedContainers, windows: isWindows() }));
		});
		return () => {
			open = false;
		};
	}, []);
	return choice;
}

/** What the dialog says: that it reads, why nothing can run, or the containers. */
function ChoiceBody({ action, choice }: Pick<ContainerActionViewProps, "action" | "choice">) {
	if (choice === null) return <p className="dialog-note" role="status">Reading the containers</p>;
	if (!choice.ok) return <p className="dialog-note" role="status">{choice.message}</p>;
	return (
		<>
			{action === "remove" && <p className="dialog-note">{VOLUMES_KEPT}</p>}
			<ul className="discard-files" aria-label="Containers" tabIndex={0}>{choice.containers.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
		</>
	);
}

export interface ContainerActionViewProps extends Pick<ContainerActionRequest, "action" | "target"> {
	/** The name of the worktree the target is, or null. */
	worktree: string | null;
	/** Null while the containers are read. */
	choice: ContainerChoice | null;
	onRun: (containers: readonly ActedContainer[]) => void;
	onClose: () => void;
}

/** How the dialog looks. Stateless, so it can be drawn without a window. */
export function ContainerActionView({ action, target, worktree, choice, onRun, onClose }: ContainerActionViewProps) {
	const containers = choice?.ok ? choice.containers : [];
	return (
		<OperationDialog
			kind="container-action"
			title={describeActionTitle(action, target, worktree, containers)}
			command={containers.length === 0 ? null : describeContainerCommand(action, containers.map(container => container.id))}
			submission={{ running: false, failure: null }}
			submitLabel={describeActionSubmit(action, containers.length)}
			runningLabel={actingWord(action)}
			failureTitle="Docker did not run"
			canSubmit={containers.length > 0}
			destructive={action === "remove"}
			cancelLabel={choice?.ok === false ? "Close" : "Cancel"}
			onSubmit={() => onRun(containers)}
			onClose={onClose}
		>
			<ChoiceBody action={action} choice={choice} />
		</OperationDialog>
	);
}

/** The name of the worktree a target is, as the sidebar has it, or null when it is not one, or is not listed. */
export function targetWorktree(repositories: readonly Repository[], { repository, target }: Pick<ContainerActionRequest, "repository" | "target">): string | null {
	if (target.kind !== "worktree") return null;
	const worktree = repositories.find(listed => listed.path === repository)?.worktrees.find(listed => sameWorktree(listed, target));
	return worktree ? worktreeLabel(worktree) : null;
}

/**
 * Lists the containers an action takes and the exact Docker command, before it
 * runs: always for Remove, and for an action on several. It closes at once,
 * and the rows of the Containers view say how it goes.
 */
export function ContainerActionDialog({ request }: { request: ContainerActionRequest }) {
	const store = useStore();
	const { repositories } = useAppState();
	const choice = useChoice(request);
	const { repository, action, target } = request;
	return (
		<ContainerActionView
			action={action}
			target={target}
			worktree={targetWorktree(repositories, request)}
			choice={choice}
			onRun={containers => {
				store.closeDialog();
				void store.actOnContainers({ repository, action, containers });
			}}
			onClose={() => store.closeDialog()}
		/>
	);
}
