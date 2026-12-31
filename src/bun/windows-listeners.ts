import { FFIType, dlopen } from "bun:ffi";

/**
 * The TCP ports that processes listen on, on Windows, read-only and in this
 * process through the system's own call (`GetExtendedTcpTable` of
 * iphlpapi.dll), never by starting a program such as `netstat`. Windows has
 * no /proc/net/tcp: one call per address family lists every listening
 * socket with the id of the process that holds it. Two calls per read, IPv4
 * and IPv6, into buffers kept between reads.
 */

/** A listening socket and the process that holds it. */
export interface Listener {
	pid: number;
	port: number;
}

/** What reads the listeners: the system's own call in the app, and a stand-in in tests. */
export interface ListenerSystem {
	/** Every listening TCP socket now, IPv4 and IPv6, or null when neither table can be read. */
	listeners(): Listener[] | null;
}

/** Where things are in a MIB_TCPTABLE_OWNER_PID and a MIB_TCP6TABLE_OWNER_PID: the count, then rows of this size, with the local port and the owner's id at these offsets. */
export const TABLE_LAYOUTS = {
	ipv4: { family: 2, row: 24, port: 8, pid: 20 },
	ipv6: { family: 23, row: 56, port: 20, pid: 52 },
} as const;

export type Family = keyof typeof TABLE_LAYOUTS;

/** The table's rows start after its count, a DWORD. */
const ROWS_AT = 4;

/**
 * The listeners in a table `GetExtendedTcpTable` filled for `family`, with
 * `TCP_TABLE_OWNER_PID_LISTENER`, which holds only listening sockets. The
 * port is in network order in the first two bytes of its field. A table cut
 * short gives the rows it holds.
 */
export function listenersOf(buffer: Uint8Array, family: Family): Listener[] {
	const layout = TABLE_LAYOUTS[family];
	const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
	if (buffer.length < ROWS_AT) return [];
	const count = Math.min(view.getUint32(0, true), Math.floor((buffer.length - ROWS_AT) / layout.row));
	const listeners: Listener[] = [];
	for (let index = 0; index < count; index += 1) {
		const at = ROWS_AT + index * layout.row;
		const port = view.getUint16(at + layout.port, false);
		const pid = view.getUint32(at + layout.pid, true);
		if (port !== 0 && pid !== 0) listeners.push({ pid, port });
	}
	return listeners;
}

const TCP_TABLE_OWNER_PID_LISTENER = 3;
const NO_ERROR = 0;
const ERROR_INSUFFICIENT_BUFFER = 122;
/** Room for some sockets opened between asking the size and filling it. */
const MORE_ROOM = 4096;

/** Calls `GetExtendedTcpTable(table, size, sorted, family, class, 0)` and gives its result. */
export type TableCall = (buffer: Uint8Array, size: Uint32Array, family: number) => number;

/**
 * The table of `family`, read into `kept` when it fits, else into a bigger
 * buffer that the next read keeps; null when the system says no. Gives the
 * buffer it filled, as `kept` for the next read.
 */
export function filledTable(call: TableCall, family: Family, kept: Uint8Array): Uint8Array | null {
	let buffer = kept;
	for (let attempt = 0; attempt < 4; attempt += 1) {
		const size = new Uint32Array([buffer.length]);
		const result = call(buffer, size, TABLE_LAYOUTS[family].family);
		if (result === NO_ERROR) return buffer;
		if (result !== ERROR_INSUFFICIENT_BUFFER) return null;
		buffer = new Uint8Array(Math.max(size[0]!, buffer.length) + MORE_ROOM);
	}
	return null;
}

function openCall(): TableCall {
	const iphlpapi = dlopen("iphlpapi.dll", {
		GetExtendedTcpTable: { args: [FFIType.ptr, FFIType.ptr, FFIType.i32, FFIType.u32, FFIType.u32, FFIType.u32], returns: FFIType.u32 },
	});
	const { GetExtendedTcpTable } = iphlpapi.symbols;
	return (buffer, size, family) => GetExtendedTcpTable(buffer, size, 0, family, TCP_TABLE_OWNER_PID_LISTENER, 0);
}

/** The listeners of both families, each table read into its own kept buffer; null when neither could be read, as IPv6 can be off. */
export function listenersWith(call: TableCall, kept: Record<Family, Uint8Array>): Listener[] | null {
	const found: Listener[] = [];
	let read = false;
	for (const family of ["ipv4", "ipv6"] as const) {
		const filled = filledTable(call, family, kept[family]);
		if (filled === null) continue;
		kept[family] = filled;
		read = true;
		found.push(...listenersOf(filled, family));
	}
	return read ? found : null;
}

let call: TableCall | null | undefined;

/** The system's call, loaded at the first use, or null where it cannot be. */
function loadedCall(): TableCall | null {
	if (call === undefined) {
		try {
			call = openCall();
		} catch {
			call = null;
		}
	}
	return call;
}

/** The buffers the tables are read into, kept between reads: a few dozen listeners fit in the first ones. */
const kept: Record<Family, Uint8Array> = { ipv4: new Uint8Array(4096), ipv6: new Uint8Array(4096) };

/**
 * The listening sockets of this Windows machine, read with the system's own
 * call, or null on any other system or where it cannot be loaded.
 */
export function windowsListeners(platform: NodeJS.Platform = process.platform): ListenerSystem | null {
	const loaded = platform === "win32" ? loadedCall() : null;
	return loaded === null ? null : { listeners: () => listenersWith(loaded, kept) };
}
