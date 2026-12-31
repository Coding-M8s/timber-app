import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type PhoneHandlers, startPhoneBridge } from "../../src/bun/phone-bridge";
import { createPhonePairing, phoneFilePath } from "../../src/bun/phone-pairing";
import { PHONE_METHODS } from "../../src/shared/phone/methods";

/** Another computer's Timber, as far as pairing and asking reach: the real phone bridge on 127.0.0.1, over a folder of its own. */
export interface OtherComputer {
	/** A new link, as Connect a computer there copies it. */
	link(): string;
	origin: string;
	/** The computers and phones paired with it. */
	devices(): { name: string; kind: string; connected: boolean }[];
	/** Press Revoke there for every device. */
	revoke(): void;
	turnOff(): void;
	/** The page build it wants a hello of. */
	build: string;
	bridge: ReturnType<typeof startPhoneBridge>;
}

/** A computer that is only paired with and asked calls none of them, but the bridge wants each there. */
const handlers = Object.fromEntries(Object.entries(PHONE_METHODS).filter(([, entry]) => entry.kind === "engine").map(([method]) => [method, async () => null])) as unknown as PhoneHandlers;

export function startOtherComputer(folder: string, name: string): OtherComputer {
	const page = join(folder, name, "page");
	mkdirSync(page, { recursive: true });
	writeFileSync(join(page, "index.html"), "<!doctype html><title>Timber</title>");
	const build = `build-of-${name}`;
	writeFileSync(join(page, "phone-build.json"), JSON.stringify({ build }));
	const pairing = createPhonePairing({ file: phoneFilePath(join(folder, name, "settings.json")), desktopName: name });
	const bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder: page, handlers, log: () => {}, pairing });
	return {
		link: () => bridge.newOffer("computer").link,
		origin: `http://127.0.0.1:${bridge.port}`,
		devices: () => pairing.list().map(each => ({ name: each.name, kind: each.kind, connected: bridge.connectedIds().has(each.id) })),
		revoke: () => pairing.list().forEach(each => bridge.revoke(each.id)),
		turnOff: () => bridge.stop(),
		build,
		bridge,
	};
}
