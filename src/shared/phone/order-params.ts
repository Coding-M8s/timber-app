import { limited, only, asRecord, path } from "./action-params";

/**
 * Reads what a phone sent for the calls that move things in the sidebar
 * (issue 913): the order of the repositories, the order of a repository's
 * worktrees, a repository put in a group, and a group moved. Each must be
 * exactly what the phone's own move makes, so a repeated path, an empty
 * order, or a key that is not named here is refused with a reason. The main
 * process then treats what is not listed as it does for the window. Pure; a
 * bad shape throws an Error, which the bridge answers as an error without
 * calling the handler.
 */

/**
 * The most an order's paths may be together, in UTF-8 bytes of their JSON. Well inside one message once sealed, which
 * is written in base64: over `MAX_MESSAGE_BYTES` the bridge would close the socket instead of answering.
 */
export const MAX_ORDER_BYTES = 40_000;

/** The longest group id a phone may name. The app makes them as UUIDs. */
const MAX_GROUP_ID_LENGTH = 200;

/** Whether an order is short enough for a phone to send. */
export const orderFits = (order: readonly string[]): boolean => new TextEncoder().encode(JSON.stringify(order)).length <= MAX_ORDER_BYTES;

/** The paths of an order: at least one, each a path, none twice. */
function readOrder(record: Record<string, unknown>): string[] {
	const { order } = record;
	if (!Array.isArray(order) || order.length === 0) throw new Error("The request needs order as a list of paths that is not empty.");
	const paths = order.map(each => path({ order: each }, "order"));
	if (new Set(paths).size !== paths.length) throw new Error("The request names a path twice in order.");
	if (!orderFits(paths)) throw new Error(`The request needs order of at most ${MAX_ORDER_BYTES} bytes.`);
	return paths;
}

/** A group's id, or null for none. */
function groupOrNull(record: Record<string, unknown>, key: string): string | null {
	return record[key] === null ? null : limited(record, key, MAX_GROUP_ID_LENGTH);
}

/** A new order of the repositories, as `Engine.reorderRepositories` takes it. */
export function readRepositoryOrderParams(params: unknown): { order: string[] } {
	const record = asRecord(params, "an order of repositories");
	only(record, ["order"], "an order of repositories");
	return { order: readOrder(record) };
}

/** A new order of one repository's worktrees, as `Engine.reorderWorktrees` takes it. */
export function readWorktreeOrderParams(params: unknown): { repository: string; order: string[] } {
	const record = asRecord(params, "an order of worktrees");
	only(record, ["repository", "order"], "an order of worktrees");
	return { repository: path(record, "repository"), order: readOrder(record) };
}

/** A repository put in a group, or with null taken out of any, with the whole new order, as `Engine.placeRepository` takes it. */
export function readPlaceRepositoryParams(params: unknown): { path: string; group: string | null; order: string[] } {
	const record = asRecord(params, "a repository's place");
	only(record, ["path", "group", "order"], "a repository's place");
	return { path: path(record, "path"), group: groupOrNull(record, "group"), order: readOrder(record) };
}

/** A group moved inside another, or with null to the top level, before one of the groups there, or with null to their end, as `Engine.moveRepositoryGroup` takes it. */
export function readMoveGroupParams(params: unknown): { id: string; parent: string | null; before: string | null } {
	const record = asRecord(params, "a group's place");
	only(record, ["id", "parent", "before"], "a group's place");
	return { id: limited(record, "id", MAX_GROUP_ID_LENGTH), parent: groupOrNull(record, "parent"), before: groupOrNull(record, "before") };
}
