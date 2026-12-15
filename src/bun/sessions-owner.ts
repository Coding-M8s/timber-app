import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { type Server, type Socket, connect, createServer } from "node:net";
import { posix, resolve } from "node:path";

/**
 * Which running copy of the app owns the saved sessions (issue 903). Copies
 * of the app share one sessions file: the dev channel and the installed one
 * share the settings folder, and an installer run over a running app starts
 * the new build beside the old one. Only the owner restores what the file
 * holds and writes it; another copy is a guest until the owner is gone.
 *
 * The owner listens on a local socket named after the file. The kernel frees
 * it when the owner's process ends, however it ends, so there is no lock to
 * go stale: on Linux the name is in the abstract namespace and leaves no
 * file, on Windows it is a named pipe, and elsewhere a socket file beside the
 * sessions file, removed when nothing answers on it. A guest stays connected
 * to the owner, and when that connection closes it claims the socket again.
 * Only Linux has been run.
 */

export interface SessionsOwner {
	/** Claim the sessions: true when this copy owns them, false when another running copy does. Never throws: a socket that cannot be made at all counts as owned, as before this existed. */
	claim(): Promise<boolean>;
	/** Whether this copy owns the sessions now. */
	owns(): boolean;
	/** Heard once a guest became the owner, after the copy that owned them ended. */
	onOwned(listener: () => void): void;
	/** Let go: stop listening, or stop waiting as a guest. */
	release(): void;
}

export interface SessionsOwnerOptions {
	/** The sessions file. */
	file: string;
	/** The socket's address; by default made from the file and the platform. */
	address?: string;
	platform?: string;
	/** How long a guest waits before it tries again after a failed connection, in milliseconds. */
	retry?: number;
	warn?: (message: string) => void;
}

/** The socket of the copy that owns the sessions of `file`. */
export function ownerAddress(file: string, platform: string = process.platform): string {
	const name = `timber-app-sessions-${createHash("sha256").update(resolve(file)).digest("hex").slice(0, 16)}`;
	if (platform === "linux") return `\0${name}`;
	if (platform === "win32") return `\\\\.\\pipe\\${name}`;
	// macOS and the rest of Unix: a path with their own separators, whatever runs this.
	return posix.join(posix.dirname(file), "sessions.sock");
}

/** How long a launch waits to learn whether another copy owns the sessions. */
const CLAIM_MILLISECONDS = 2000;

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** Listen on `address`: the server, "taken" when another copy listens there, or the error. */
function listen(address: string): Promise<Server | "taken" | Error> {
	return new Promise(settle => {
		const server = createServer();
		server.once("error", error => settle(codeOf(error) === "EADDRINUSE" ? "taken" : error));
		server.listen(address, () => settle(server));
	});
}

/** Connect to `address`: the socket, or the error. */
function reach(address: string): Promise<Socket | Error> {
	return new Promise(settle => {
		const socket = connect(address);
		socket.once("connect", () => {
			socket.removeAllListeners("error");
			settle(socket);
		});
		socket.once("error", error => settle(error));
	});
}

export function createSessionsOwner(options: SessionsOwnerOptions): SessionsOwner {
	const { file, platform = process.platform, retry = 10_000, warn = console.warn } = options;
	const address = options.address ?? ownerAddress(file, platform);
	/** A socket file can outlive its process; an abstract name or a pipe cannot. */
	const leavesFile = !address.startsWith("\0") && !address.startsWith("\\\\");
	let server: Server | null = null;
	let owner: Socket | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let released = false;
	/** True too when the socket could not be made at all, so the app works as it did before owners. */
	let owned = false;
	const accepted = new Set<Socket>();
	const listeners: (() => void)[] = [];

	function hold(made: Server): void {
		server = made;
		owned = true;
		// It never keeps the process alive by itself.
		made.unref();
		made.on("connection", socket => {
			accepted.add(socket);
			socket.on("error", () => undefined);
			socket.on("close", () => accepted.delete(socket));
		});
	}

	/** One try: own it, wait for the owner, or the error. */
	async function attempt(): Promise<"owned" | "guest" | Error> {
		const listened = await listen(address);
		if (listened instanceof Error) return listened;
		if (listened !== "taken") {
			hold(listened);
			return "owned";
		}
		const socket = await reach(address);
		if (!(socket instanceof Error)) {
			wait(socket);
			return "guest";
		}
		// Nothing answers on a socket file: its owner ended without removing it.
		if (leavesFile && (codeOf(socket) === "ECONNREFUSED" || codeOf(socket) === "ENOENT")) {
			rmSync(address, { force: true });
			const again = await listen(address);
			if (again instanceof Error) return again;
			if (again !== "taken") {
				hold(again);
				return "owned";
			}
		}
		later();
		return "guest";
	}

	/** As a guest: claim again when the owner's connection closes. */
	function wait(socket: Socket): void {
		owner = socket;
		socket.unref();
		socket.on("error", () => undefined);
		socket.once("close", () => {
			if (owner === socket) owner = null;
			void again();
		});
	}

	function later(): void {
		if (released || timer !== null) return;
		timer = setTimeout(() => {
			timer = null;
			void again();
		}, retry);
		timer.unref?.();
	}

	async function again(): Promise<void> {
		if (released || owned) return;
		const result = await attempt();
		if (result instanceof Error) {
			later();
			return;
		}
		if (result === "owned") for (const listener of listeners) listener();
	}

	return {
		async claim() {
			if (owned) return true;
			// The launch waits for this: a socket that never answers must not hold it.
			const result = await Promise.race([attempt(), Bun.sleep(CLAIM_MILLISECONDS).then(() => new Error(`no answer in ${CLAIM_MILLISECONDS} ms`))]);
			if (result instanceof Error) {
				warn(`Could not tell whether another copy of the app holds the saved sessions, so this one takes them: ${messageOf(result)}`);
				owned = true;
			}
			return owned;
		},
		owns: () => owned,
		onOwned(listener) {
			listeners.push(listener);
		},
		release() {
			released = true;
			if (timer !== null) clearTimeout(timer);
			timer = null;
			owner?.destroy();
			owner = null;
			for (const socket of accepted) socket.destroy();
			accepted.clear();
			if (server !== null) {
				server.close();
				if (leavesFile) rmSync(address, { force: true });
			}
			server = null;
			owned = false;
		},
	};
}
