import type { ContainerAction, ContainersActionRequest, ContainersRequest } from "../containers";
import { isContainerId } from "../ports";
import { asRecord, only, path } from "./action-params";

/** The most containers one action of a phone names, so its request stays well under a message's 64 KiB. */
export const MAX_ACTED_CONTAINERS = 500;

/** Why a phone cannot act on so many at once, which its sheet says before Run. */
export const TOO_MANY_CONTAINERS = `More than ${MAX_ACTED_CONTAINERS} containers cannot be acted on from here at once. Do it on the desktop.`;

const ACTIONS: readonly ContainerAction[] = ["start", "stop", "restart", "remove"];

const isAction = (value: unknown): value is ContainerAction => (ACTIONS as readonly unknown[]).includes(value);

/** Reads what a phone sent to list a repository's containers (issue 1621). A bad shape throws an Error, which the bridge answers as an error. */
export function readContainersParams(params: unknown): ContainersRequest {
	const record = asRecord(params, "the containers");
	only(record, ["repository"], "the containers");
	return { repository: path(record, "repository") };
}

/**
 * Reads what a phone sent to act on containers: a repository, one of four
 * actions, and ids as Docker gives them. So a request can carry no name, no
 * option, and no volume flag. Which ids may be named is the main process's to
 * check (../../bun/containers.ts).
 */
export function readContainerActionParams(params: unknown): ContainersActionRequest {
	const record = asRecord(params, "a container action");
	only(record, ["repository", "action", "ids"], "a container action");
	const { action, ids } = record;
	if (!isAction(action)) throw new Error("The request needs action as start, stop, restart, or remove.");
	if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_ACTED_CONTAINERS || !ids.every(id => typeof id === "string" && isContainerId(id))) {
		throw new Error(`The request needs ids as 1 to ${MAX_ACTED_CONTAINERS} container ids.`);
	}
	return { repository: path(record, "repository"), action, ids: ids as string[] };
}

/** Remove takes something away, so it needs the permission that Done and Discard do. */
export const containerActionPermission = (params: unknown): "removal" | null => ((params as ContainersActionRequest).action === "remove" ? "removal" : null);
