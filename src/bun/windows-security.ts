import { FFIType, type Pointer, dlopen, ptr, read, toArrayBuffer } from "bun:ffi";
import { privateAccessList, privateTo } from "./sddl";

/*
 * Who may open the session host's pipe, folder, and token file on Windows,
 * where mode bits mean nothing (see "Windows: the private connection" in
 * docs/decision-kept-sessions.md). Bun cannot give `Bun.listen` an access
 * list, so the host opens its own pipe through these calls right after it
 * listens and sets one: the system and the person alone. Only the system's
 * own DLLs are called. Loaded on first use, and only on Windows.
 */

/** What the host's files and pipe need of Windows' access lists. */
export interface WindowsSecurity {
	/** The person's SID, as text. */
	user: string;
	/** Leave a file or folder to the system and the person alone. Throws when Windows refuses. */
	protect(path: string, folder: boolean): void;
	/** Leave a pipe that this process listens on to the system and the person alone. Throws when Windows refuses. */
	protectPipe(path: string): void;
	/** A file's or folder's owner and access list as SDDL, or null when it cannot be read. */
	securityOf(path: string): string | null;
	/** Whether only the person (and the system, and Administrators) can open the file or folder. */
	isPrivate(path: string): boolean;
}

const TOKEN_QUERY = 0x8;
const TOKEN_USER = 1;
const WRITE_DAC = 0x40000;
const READ_CONTROL = 0x20000;
const OPEN_EXISTING = 3;
const SE_FILE_OBJECT = 1;
const SE_KERNEL_OBJECT = 6;
const OWNER_SECURITY_INFORMATION = 0x1;
const DACL_SECURITY_INFORMATION = 0x4;
const PROTECTED_DACL_SECURITY_INFORMATION = 0x80000000;
const SDDL_REVISION_1 = 1;
const INVALID_HANDLE = -1n;

function loadLibraries() {
	const kernel32 = dlopen("kernel32.dll", {
		GetCurrentProcess: { args: [], returns: FFIType.i64 },
		CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.i64 },
		CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
		GetLastError: { args: [], returns: FFIType.u32 },
		LocalFree: { args: [FFIType.u64], returns: FFIType.u64 },
	});
	const advapi32 = dlopen("advapi32.dll", {
		OpenProcessToken: { args: [FFIType.i64, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
		GetTokenInformation: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
		ConvertSidToStringSidW: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
		ConvertStringSecurityDescriptorToSecurityDescriptorW: { args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		GetSecurityDescriptorDacl: { args: [FFIType.u64, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		SetSecurityInfo: { args: [FFIType.i64, FFIType.u32, FFIType.u32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64], returns: FFIType.u32 },
		SetNamedSecurityInfoW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64], returns: FFIType.u32 },
		GetNamedSecurityInfoW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.u32 },
		ConvertSecurityDescriptorToStringSecurityDescriptorW: { args: [FFIType.u64, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
	});
	return { kernel32: kernel32.symbols, advapi32: advapi32.symbols };
}

type Libraries = ReturnType<typeof loadLibraries>;

/** Text as Windows' wide strings take it, ending in NUL. */
const wide = (text: string) => Buffer.from(`${text}\0`, "utf16le");

/** A NUL-ended wide string at an address. */
function wideAt(address: bigint): string {
	const pointer = Number(address) as Pointer;
	let length = 0;
	while (read.u16(pointer, length * 2) !== 0) length += 1;
	return Buffer.from(toArrayBuffer(pointer, 0, length * 2)).toString("utf16le");
}

function userOf(libraries: Libraries): string {
	const { kernel32, advapi32 } = libraries;
	const token = new BigInt64Array(1);
	if (!advapi32.OpenProcessToken(kernel32.GetCurrentProcess(), TOKEN_QUERY, ptr(token))) throw new Error(`Windows did not say who runs this process (error ${kernel32.GetLastError()}).`);
	try {
		const buffer = new BigUint64Array(64);
		const length = new Uint32Array(1);
		if (!advapi32.GetTokenInformation(token[0]!, TOKEN_USER, ptr(buffer), buffer.byteLength, ptr(length))) throw new Error(`Windows did not say who runs this process (error ${kernel32.GetLastError()}).`);
		// TOKEN_USER starts with the address of the SID.
		const text = new BigUint64Array(1);
		if (!advapi32.ConvertSidToStringSidW(buffer[0]!, ptr(text))) throw new Error(`Windows did not give the SID of this user (error ${kernel32.GetLastError()}).`);
		try {
			return wideAt(text[0]!);
		} finally {
			kernel32.LocalFree(text[0]!);
		}
	} finally {
		kernel32.CloseHandle(token[0]!);
	}
}

/** Run `use` with the access list of `sddl`, freed after. */
function withAccessList<T>(libraries: Libraries, sddl: string, use: (list: bigint) => T): T {
	const { kernel32, advapi32 } = libraries;
	const descriptor = new BigUint64Array(1);
	if (!advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW(ptr(wide(sddl)), SDDL_REVISION_1, ptr(descriptor), null)) throw new Error(`Windows did not read an access list (error ${kernel32.GetLastError()}).`);
	try {
		const present = new Int32Array(1);
		const defaulted = new Int32Array(1);
		const list = new BigUint64Array(1);
		if (!advapi32.GetSecurityDescriptorDacl(descriptor[0]!, ptr(present), ptr(list), ptr(defaulted)) || present[0] === 0) throw new Error("Windows did not read an access list.");
		return use(list[0]!);
	} finally {
		kernel32.LocalFree(descriptor[0]!);
	}
}

const PRIVATE_WRITE = DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION;

function createSecurity(libraries: Libraries): WindowsSecurity {
	const { kernel32, advapi32 } = libraries;
	const user = userOf(libraries);
	function securityOf(path: string): string | null {
		const descriptor = new BigUint64Array(1);
		const which = OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION;
		if (advapi32.GetNamedSecurityInfoW(ptr(wide(path)), SE_FILE_OBJECT, which, null, null, null, null, ptr(descriptor)) !== 0) return null;
		try {
			const text = new BigUint64Array(1);
			const length = new Uint32Array(1);
			if (!advapi32.ConvertSecurityDescriptorToStringSecurityDescriptorW(descriptor[0]!, SDDL_REVISION_1, which, ptr(text), ptr(length))) return null;
			try {
				return wideAt(text[0]!);
			} finally {
				kernel32.LocalFree(text[0]!);
			}
		} finally {
			kernel32.LocalFree(descriptor[0]!);
		}
	}
	return {
		user,
		protect(path, folder) {
			const code = withAccessList(libraries, privateAccessList(user, folder), list => advapi32.SetNamedSecurityInfoW(ptr(wide(path)), SE_FILE_OBJECT, PRIVATE_WRITE, 0n, 0n, list, 0n));
			if (code !== 0) throw new Error(`Windows did not make ${path} private (error ${code}).`);
		},
		protectPipe(path) {
			// A connection of this process's own, which may change who can open the pipe: every instance has the one list.
			const handle = kernel32.CreateFileW(ptr(wide(path)), WRITE_DAC | READ_CONTROL, 0, null, OPEN_EXISTING, 0, null);
			if (handle === INVALID_HANDLE || handle === 0n) throw new Error(`The session host could not open its own pipe to make it private (error ${kernel32.GetLastError()}).`);
			try {
				const code = withAccessList(libraries, privateAccessList(user, false), list => advapi32.SetSecurityInfo(handle, SE_KERNEL_OBJECT, PRIVATE_WRITE, 0n, 0n, list, 0n));
				if (code !== 0) throw new Error(`Windows did not make the session host's pipe private (error ${code}).`);
			} finally {
				kernel32.CloseHandle(handle);
			}
		},
		securityOf,
		isPrivate(path) {
			const sddl = securityOf(path);
			return sddl !== null && privateTo(sddl, user);
		},
	};
}

let made: WindowsSecurity | null = null;

/** The calls above, made once. Throws where they cannot be loaded, as anywhere but Windows. */
export function windowsSecurity(): WindowsSecurity {
	made ??= createSecurity(loadLibraries());
	return made;
}
