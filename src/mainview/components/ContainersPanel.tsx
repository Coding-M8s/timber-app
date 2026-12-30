import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { portAddressOf } from "../../shared/port-addresses";
import { PORTS_GAP_MILLISECONDS } from "../../shared/ports";
import type { Repository } from "../../shared/model";
import { sidebarOrderOf } from "../agent-worktree-rows";
import { CONTAINERS_CLOSE_LABEL, CONTAINERS_NO_WORKTREE, type ContainerMenuSubject, chooseFromContainerMenu, containersPanelModel } from "../containers-format";
import { worktreeLabel } from "../format";
import { isWindows } from "../platform";
import { useAppState, useStore } from "../store/react";
import { type AppState, selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { type OpenRowMenu, openRowMenu } from "../worktree-menu-format";
import { underBox } from "./ChopsPanel";
import { ContainersList, containerMenuButton } from "./ContainersList";
import { PanelEmpty, PanelLoading } from "./SidePanelStates";
import { SidePanelShell, useSidePanelFocus } from "./SidePanel";
import { WorktreeMenu } from "./WorktreeMenu";

/*
 * The side panel's Containers view (issue 1619): the Docker containers of
 * every worktree of the selected worktree's repository, running or not, and
 * those in none, with the menus that act on them (issue 1620).
 */

/** A little over the engine's gap, so each read is a new one. */
const READ_EVERY = PORTS_GAP_MILLISECONDS + 250;

/** Reads while the view is drawn: at once, whenever the repository reloads, and every few seconds. The engine reads nothing while the window is hidden. */
function useContainersReading(store: AppStore, repository: Repository | null): void {
	const path = repository?.path ?? null;
	useEffect(() => {
		if (path !== null) void store.readContainers(path);
	}, [store, path, repository]);
	useEffect(() => {
		if (path === null) return;
		const timer = setInterval(() => void store.readContainers(path), READ_EVERY);
		return () => clearInterval(timer);
	}, [store, path]);
}

/** The narrowest a menu is drawn (see WorktreeMenu.css). */
const MENU_WIDTH = 180;

/** Where a menu opens without the pointer: under a worktree's name, or under ⋯ and ending where it ends, over the list. */
function underButton(subject: ContainerMenuSubject): OpenRowMenu<ContainerMenuSubject>["at"] {
	const button = containerMenuButton(subject.name);
	const box = button?.getBoundingClientRect();
	return box && button!.classList.contains("containers-more") ? { left: box.right - MENU_WIDTH, top: box.bottom } : underBox(box);
}

/** The menu of a container or a group: drawn beside the panel's body, so the list does not cut it. */
function useContainerMenu(store: AppStore, repository: string | null) {
	const [open, setOpen] = useState<OpenRowMenu<ContainerMenuSubject> | null>(null);
	const show = (subject: ContainerMenuSubject, at: OpenRowMenu<ContainerMenuSubject>["at"] | null) => setOpen(now => openRowMenu(now, subject, at, underButton(subject)));
	const menu: ReactNode = open !== null && repository !== null && (
		<WorktreeMenu
			label={`Actions for ${open.row.label}`}
			items={open.row.entries.map(({ action: _action, label, note = null, disabled = false, ...look }) => ({ id: label, label, disabled, note, description: look.tooltip ?? null, ...look }))}
			at={open.at}
			onClose={focusBack => {
				setOpen(null);
				if (focusBack) containerMenuButton(open.row.name)?.focus();
			}}
			onChoose={id => void chooseFromContainerMenu(store, repository, open.row, id)}
		/>
	);
	const run = (subject: ContainerMenuSubject, label: string) => {
		if (repository !== null) void chooseFromContainerMenu(store, repository, subject, label);
	};
	return { show, run, menu, menuOf: open?.row.name ?? null };
}

function ContainersBody({ store, state, repository, menu }: { store: AppStore; state: AppState; repository: Repository; menu: ReturnType<typeof useContainerMenu> }) {
	const { arenas, agentParents, sidebarTags, layout, preferences } = state;
	const worktrees = useMemo(
		() => sidebarOrderOf({ arenas, agentParents, sidebarTags, layout, preferences }, repository).map(worktree => ({ path: worktree.path, canonicalPath: worktree.canonicalPath, label: worktreeLabel(worktree) })),
		[arenas, agentParents, sidebarTags, layout, preferences, repository],
	);
	const model = containersPanelModel(state.containers[repository.path], { worktrees, template: portAddressOf(state.portAddresses, repository.path), expected: layout.expectedContainers, now: Date.now(), windows: isWindows(), acting: state.containerActions, problems: state.containerProblems });
	if (model.kind === "reading") return <PanelLoading label="Reading the containers" rows={6} />;
	if (model.kind === "problem") return <p className="containers-none" role="status">{model.message}</p>;
	return (
		<ContainersList
			// Which groups are folded is each repository's own.
			key={repository.path}
			model={model}
			onOpen={address => void store.openLink(address)}
			onMenu={menu.show}
			onRun={menu.run}
			menuOf={menu.menuOf}
			onExpected={(name, expected) => store.setContainerExpected(name, expected)}
			onDismiss={group => store.dismissContainerProblem(group)}
		/>
	);
}

export function ContainersPanel() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	useSidePanelFocus("containers");
	const repository = selectedWorktree(state)?.repository ?? null;
	useContainersReading(store, repository);
	const menu = useContainerMenu(store, repository?.path ?? null);
	return (
		<SidePanelShell view="containers" className="containers-panel" bodyClassName="containers-panel-body" titleId={titleId} context={repository?.name ?? null} closeLabel={CONTAINERS_CLOSE_LABEL} extra={menu.menu}>
			{repository === null
				? <PanelEmpty icon="containers" title="No worktree selected" text={CONTAINERS_NO_WORKTREE} />
				: (
					// Takes the keyboard when a key shows the view, so the arrow keys scroll the list.
					<div className="containers-view" tabIndex={-1} data-side-panel-focus="">
						<ContainersBody store={store} state={state} repository={repository} menu={menu} />
					</div>
				)}
		</SidePanelShell>
	);
}
