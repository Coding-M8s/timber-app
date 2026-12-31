import type { ListedContainer } from "../shared/containers";

// On its own: the rail's counts are in the phone's first script, and the Containers view's words are loaded later.

/** How many of the containers in no worktree run without being marked Expected. */
export function unexpectedCount(containers: readonly Pick<ListedContainer, "name" | "state">[], expected: readonly string[]): number {
	return containers.filter(container => container.state === "running" && !expected.includes(container.name)).length;
}
