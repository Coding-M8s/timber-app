import { listedIn } from "../../src/shared/listed-worktree";
import type { Repository, Worktree } from "../../src/shared/model";

/** A lookup for the mock terminals that lists only these worktrees, in any repository, each with its folder there. */
export const listsOnly = (...worktrees: Worktree[]) => (repository: string, path: string, consequence: string) =>
	listedIn({ available: true, failure: null, worktrees } as unknown as Repository, repository, path, consequence, () => true);
