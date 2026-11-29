import type { PhoneHandlers } from "../../src/bun/phone-bridge";
import { DEFAULT_TAGS, emptySidebarTags } from "../../src/shared/worktree-tags";

/** Stand-ins for the phone's reads a test does not look at: no tags of worktrees, the default tags, and no repository to read again. */
export const otherReads: Pick<PhoneHandlers, "listSidebarTags" | "listTags" | "loadRepository"> = {
	listSidebarTags: async () => emptySidebarTags(),
	listTags: async () => [...DEFAULT_TAGS],
	loadRepository: async () => null,
};
