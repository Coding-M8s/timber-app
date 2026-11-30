import type { Engine } from "../shared/engine";
import { messageOf } from "../shared/error-message";
import { type PortAddresses, checkPortAddress, readPortAddresses, withPortAddress } from "../shared/port-addresses";
import { overrideRepositoryPaths } from "./git-engine";
import type { SettingsHolder } from "./settings";

/** The templates as the interface reads them: only those of repositories in the list. */
const addressesOf = (current: { repositories: readonly { path: string }[]; portAddresses?: PortAddresses }): PortAddresses =>
	readPortAddresses(current.portAddresses, current.repositories.map(({ path }) => path));

/**
 * The address templates of repositories' ports (issue 514), kept in the
 * settings file by primary checkout. Every change takes its turn with the
 * other changes to the file. Nothing in a repository, its folder, or Timber's
 * config is touched. See `Engine.listPortAddresses` and `Engine.setPortAddress`.
 */
export function createPortAddresses(holder: SettingsHolder, environment: Record<string, string | undefined> = process.env): Pick<Engine, "listPortAddresses" | "setPortAddress"> {
	const overridden = () => overrideRepositoryPaths(environment) !== null;
	return {
		async listPortAddresses() {
			if (overridden()) return {};
			return addressesOf(await holder.current());
		},

		async setPortAddress(repository, requested) {
			if (overridden()) return { outcome: "overridden" };
			// The request as the bridge sent it, checked: its shape is never assumed.
			if (typeof repository !== "string" || repository === "" || (requested !== null && typeof requested !== "string")) {
				return { outcome: "failed", message: "The request for an address is not complete." };
			}
			const checked = checkPortAddress(requested ?? "");
			if (!checked.ok) return { outcome: "refused", message: checked.message };
			return holder.inTurn(async () => {
				const current = await holder.current();
				if (!current.repositories.some(entry => entry.path === repository)) return { outcome: "unknown" };
				const portAddresses = withPortAddress(addressesOf(current), repository, checked.template);
				try {
					await holder.save({ ...current, portAddresses });
				} catch (error) {
					return { outcome: "failed", message: `Could not save settings to ${holder.file}: ${messageOf(error)}` };
				}
				return { outcome: "saved", addresses: portAddresses };
			});
		},
	};
}
