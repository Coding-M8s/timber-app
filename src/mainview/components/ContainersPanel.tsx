import { useEffect, useId, useMemo } from "react";
import { portAddressOf } from "../../shared/port-addresses";
import { PORTS_GAP_MILLISECONDS } from "../../shared/ports";
import type { Repository } from "../../shared/model";
import { sidebarOrderOf } from "../agent-worktree-rows";
import { CONTAINERS_CLOSE_LABEL, CONTAINERS_NO_WORKTREE, containersPanelModel } from "../containers-format";
import { worktreeLabel } from "../format";
import { useAppState, useStore } from "../store/react";
import { type AppState, selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { ContainersList } from "./ContainersList";
import { copyAddress } from "./PortButtons";
import { PanelEmpty, PanelLoading } from "./SidePanelStates";
import { SidePanelShell, useSidePanelFocus } from "./SidePanel";

/*
 * The side panel's Containers view (issue 1619): the Docker containers of
 * every worktree of the selected worktree's repository, running or not, and
 * the stray ones on this machine. It only reads.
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

function ContainersBody({ store, state, repository }: { store: AppStore; state: AppState; repository: Repository }) {
	const { arenas, agentParents, sidebarTags, layout, preferences } = state;
	const worktrees = useMemo(
		() => sidebarOrderOf({ arenas, agentParents, sidebarTags, layout, preferences }, repository).map(worktree => ({ path: worktree.path, canonicalPath: worktree.canonicalPath, label: worktreeLabel(worktree) })),
		[arenas, agentParents, sidebarTags, layout, preferences, repository],
	);
	const model = containersPanelModel(state.containers[repository.path], { worktrees, template: portAddressOf(state.portAddresses, repository.path), now: Date.now() });
	if (model.kind === "reading") return <PanelLoading label="Reading the containers" rows={6} />;
	if (model.kind === "problem") return <p className="containers-none" role="status">{model.message}</p>;
	return <ContainersList model={model} onOpen={address => void store.openLink(address)} onCopy={address => copyAddress(store, address)} />;
}

export function ContainersPanel() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	useSidePanelFocus("containers");
	const repository = selectedWorktree(state)?.repository ?? null;
	useContainersReading(store, repository);
	return (
		<SidePanelShell view="containers" className="containers-panel" bodyClassName="containers-panel-body" titleId={titleId} context={repository?.name ?? null} closeLabel={CONTAINERS_CLOSE_LABEL}>
			{repository === null
				? <PanelEmpty icon="containers" title="No worktree selected" text={CONTAINERS_NO_WORKTREE} />
				: (
					// Takes the keyboard when a key shows the view, so the arrow keys scroll the list.
					<div className="containers-view" tabIndex={-1} data-side-panel-focus="">
						<ContainersBody store={store} state={state} repository={repository} />
					</div>
				)}
		</SidePanelShell>
	);
}
