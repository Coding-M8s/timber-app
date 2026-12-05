import type { Engine, RepositoryRemote } from "../../shared/engine";
import { parseReviewLink, withoutCredentials } from "../../shared/review-link";

/** The part of the engine about remotes and review links handed over by the operating system (issue 676). */
export type RemoteCapabilities = Pick<Engine, "listRemotes" | "takeReviewLink" | "onReviewLinkArrived">;

export interface RemoteControls {
	/** Replace a repository's remotes, by the path of its primary checkout, as `git remote -v` would list them. */
	setRemotes(path: string, remotes: RepositoryRemote[]): void;
	/** A `timber://` link clicked on macOS, as the main process would hand it over: kept only when it reads. */
	arriveReviewLink(url: string): void;
}

/** The sample repositories' remotes: one on ssh, the rest on https. */
const SAMPLE_REMOTES: Record<string, RepositoryRemote[]> = {
	"/work/timber": [{ name: "origin", url: "git@github.com:coding-m8s/timber.git" }],
	"/work/api-server": [{ name: "origin", url: "https://github.com/acme/api-server.git" }],
	"/work/billing": [{ name: "origin", url: "https://bitbucket.org/acme/billing.git" }],
	"/work/storefront": [{ name: "origin", url: "https://github.com/acme/storefront.git" }, { name: "upstream", url: "https://github.com/shop-co/storefront.git" }],
};

export function createMockRemotes(options: { knows: (path: string) => boolean }): RemoteCapabilities & RemoteControls {
	const remotes = new Map(Object.entries(SAMPLE_REMOTES));
	const listeners = new Set<() => void>();
	let waiting: string | null = null;
	return {
		async listRemotes(path) {
			if (!options.knows(path)) return [];
			return (remotes.get(path) ?? []).map(remote => ({ name: remote.name, url: withoutCredentials(remote.url) }));
		},
		async takeReviewLink() {
			const link = waiting;
			waiting = null;
			return link;
		},
		onReviewLinkArrived(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		setRemotes(path, list) {
			remotes.set(path, structuredClone(list));
		},
		arriveReviewLink(url) {
			if (!parseReviewLink(url).ok) return;
			waiting = url.trim();
			for (const listener of [...listeners]) listener();
		},
	};
}
