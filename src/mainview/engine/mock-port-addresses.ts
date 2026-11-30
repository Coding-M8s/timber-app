/**
 * The address templates of repositories' ports (issue 514) as the mock acts
 * them out, in memory, by the same rules as the main process (see
 * src/bun/port-addresses.ts): a template is checked again before it is
 * saved, a repository not in the list is `unknown`, and one that leaves the
 * list loses its template.
 */
import type { Engine } from "../../shared/engine";
import { type PortAddresses, checkPortAddress, withPortAddress } from "../../shared/port-addresses";

export function createMockPortAddresses(knows: (repository: string) => boolean): Pick<Engine, "listPortAddresses" | "setPortAddress"> & { forgetPortAddress(repository: string): void } {
	let addresses: PortAddresses = {};
	return {
		listPortAddresses: async () => ({ ...addresses }),
		async setPortAddress(repository, template) {
			const checked = checkPortAddress(template ?? "");
			if (!checked.ok) return { outcome: "refused", message: checked.message };
			if (!knows(repository)) return { outcome: "unknown" };
			addresses = withPortAddress(addresses, repository, checked.template);
			return { outcome: "saved", addresses: { ...addresses } };
		},
		forgetPortAddress(repository) {
			addresses = withPortAddress(addresses, repository, null);
		},
	};
}
