import { describe, expect, test } from "bun:test";
import { type Listener, type TableCall, TABLE_LAYOUTS, filledTable, listenersOf, listenersWith, windowsListeners } from "../src/bun/windows-listeners";
import { windowsSessionListeningPorts } from "../src/bun/session-ports";
import { type ProcessEntry, windowsProcesses } from "../src/bun/windows-processes";
import { until, windows } from "./support/runtime";

/** A table as `GetExtendedTcpTable` fills it for `family`: the count, then rows with only the port and the owner's id set. */
function madeTable(family: "ipv4" | "ipv6", rows: Listener[], count = rows.length): Uint8Array {
	const layout = TABLE_LAYOUTS[family];
	const buffer = new Uint8Array(4 + rows.length * layout.row);
	const view = new DataView(buffer.buffer);
	view.setUint32(0, count, true);
	rows.forEach((row, index) => {
		const at = 4 + index * layout.row;
		view.setUint16(at + layout.port, row.port, false);
		view.setUint32(at + layout.pid, row.pid, true);
	});
	return buffer;
}

describe("reading Windows' tables of listening sockets", () => {
	test("each row's port, in network order, and the id of the process that holds it", () => {
		expect(listenersOf(madeTable("ipv4", [{ pid: 4242, port: 5173 }, { pid: 7, port: 443 }]), "ipv4")).toEqual([{ pid: 4242, port: 5173 }, { pid: 7, port: 443 }]);
		expect(listenersOf(madeTable("ipv6", [{ pid: 4242, port: 3000 }]), "ipv6")).toEqual([{ pid: 4242, port: 3000 }]);
	});

	test("the system process's rows and port 0 are left out, and a count past the buffer gives the rows it holds", () => {
		expect(listenersOf(madeTable("ipv4", [{ pid: 0, port: 135 }, { pid: 9, port: 0 }, { pid: 9, port: 80 }]), "ipv4")).toEqual([{ pid: 9, port: 80 }]);
		expect(listenersOf(madeTable("ipv6", [{ pid: 9, port: 80 }], 1000), "ipv6")).toEqual([{ pid: 9, port: 80 }]);
		expect(listenersOf(new Uint8Array(2), "ipv4")).toEqual([]);
	});

	test("a table that does not fit is read again into a buffer of the size the system asked for, which the next read keeps", () => {
		const table = madeTable("ipv4", [{ pid: 1, port: 1 }, { pid: 2, port: 2 }]);
		const sizes: number[] = [];
		const call: TableCall = (buffer, size) => {
			sizes.push(size[0]!);
			if (buffer.length < table.length) {
				size[0] = table.length;
				return 122;
			}
			buffer.set(table);
			return 0;
		};
		const filled = filledTable(call, "ipv4", new Uint8Array(8));
		expect(filled!.length).toBeGreaterThanOrEqual(table.length);
		expect(sizes[0]).toBe(8);
		expect(filledTable(() => 87, "ipv4", new Uint8Array(8))).toBeNull();
	});

	test("both families are read, and only when neither can be is it null, as IPv6 can be off", () => {
		const kept = { ipv4: new Uint8Array(64), ipv6: new Uint8Array(128) };
		const ipv4Only: TableCall = (buffer, _size, family) => {
			if (family !== TABLE_LAYOUTS.ipv4.family) return 50;
			buffer.set(madeTable("ipv4", [{ pid: 3, port: 8080 }]));
			return 0;
		};
		expect(listenersWith(ipv4Only, kept)).toEqual([{ pid: 3, port: 8080 }]);
		expect(listenersWith(() => 50, kept)).toBeNull();
	});

	test("on another system there is nothing to read with", () => {
		expect(windowsListeners("linux")).toBeNull();
	});
});

describe("matching Windows' listeners to sessions", () => {
	const entry = (pid: number, parent: number, started: bigint | null = 10n): ProcessEntry => ({ pid, parent, name: "x.exe", started });
	const processes = (entries: ProcessEntry[]) => ({ list: () => entries, read: () => { throw new Error("Not read"); } });
	const sockets = (listeners: Listener[] | null) => ({ listeners: () => listeners });

	test("a session's ports are its shell's and its whole tree's, once each and in order, and none of another's", () => {
		const entries = [entry(100, 1), entry(101, 100), entry(102, 101), entry(200, 1), entry(300, 1, 5n), entry(301, 300, 4n)];
		const listeners = [{ pid: 102, port: 5173 }, { pid: 102, port: 5173 }, { pid: 100, port: 9229 }, { pid: 200, port: 3000 }, { pid: 301, port: 4000 }, { pid: 999, port: 80 }];
		const found = windowsSessionListeningPorts(
			[{ id: "a", pid: 100 }, { id: "b", pid: 200 }, { id: "c", pid: 300 }, { id: "gone", pid: 400 }],
			processes(entries), sockets(listeners),
		);
		// 301 started before 300, so its parent's id was another process's then.
		expect(found).toEqual(new Map([["a", [5173, 9229]], ["b", [3000]], ["c", []], ["gone", []]]));
	});

	test("nothing is listed when no session runs, and what cannot be read is null", () => {
		let listed = 0;
		const counting = { list: () => { listed += 1; return []; }, read: () => { throw new Error("Not read"); } };
		expect(windowsSessionListeningPorts([], counting, { listeners: () => { listed += 1; return []; } })).toEqual(new Map());
		expect(listed).toBe(0);
		expect(windowsSessionListeningPorts([{ id: "a", pid: 1 }], null, sockets([]))).toBeNull();
		expect(windowsSessionListeningPorts([{ id: "a", pid: 1 }], processes([]), null)).toBeNull();
		expect(windowsSessionListeningPorts([{ id: "a", pid: 1 }], processes([]), sockets(null))).toBeNull();
		expect(windowsSessionListeningPorts([{ id: "a", pid: 1 }], { list: () => null, read: () => { throw new Error("Not read"); } }, sockets([{ pid: 1, port: 80 }]))).toBeNull();
	});
});

// The real system calls, with a real server started two steps under a stand-in shell.
describe.skipIf(!windows)("ports of a real session on Windows", () => {
	test("this process's own listener is listed with its id, on IPv4 and IPv6", () => {
		const ipv4 = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
		const ipv6 = Bun.listen({ hostname: "::1", port: 0, socket: { data() {} } });
		try {
			const mine = windowsListeners()!.listeners()!.filter(listener => listener.pid === process.pid).map(listener => listener.port);
			expect(mine).toContain(ipv4.port);
			expect(mine).toContain(ipv6.port);
		} finally {
			ipv4.stop(true);
			ipv6.stop(true);
		}
	});

	test("a dev server started under a session's shell shows on that session, and goes away when it stops", async () => {
		const server = "const s = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('ok') }); console.log(s.port);";
		// The shell stands in for a terminal's; it starts the server and passes on what it prints.
		const shell = Bun.spawn([process.execPath, "-e", `const c = Bun.spawn([process.execPath, "-e", ${JSON.stringify(server)}], { stdout: "inherit", stdin: "ignore" }); await c.exited;`], { stdout: "pipe", stdin: "ignore" });
		try {
			const { value } = await shell.stdout.getReader().read();
			const port = Number(new TextDecoder().decode(value).trim());
			expect(port).toBeGreaterThan(0);
			const read = () => windowsSessionListeningPorts([{ id: "dev", pid: shell.pid }], windowsProcesses(), windowsListeners())?.get("dev");
			expect(await until(() => read()?.includes(port) ?? false)).toBe(true);
			const child = windowsProcesses()!.list()!.find(entry => entry.parent === shell.pid && entry.pid !== shell.pid)!;
			process.kill(child.pid);
			expect(await until(() => !(read()?.includes(port) ?? true))).toBe(true);
		} finally {
			shell.kill();
		}
	});
});
