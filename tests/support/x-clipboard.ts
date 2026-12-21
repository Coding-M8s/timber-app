import { CString, FFIType, dlopen, ptr } from "bun:ffi";
import { spawn } from "node:child_process";
import { writeSync } from "node:fs";

/**
 * The clipboard of the X display in DISPLAY, as another program sees it, for
 * the desktop tests (docs/architecture.md, "The desktop test"). Each call is
 * a process of its own that uses GTK, which the app needs too, so nothing
 * more is installed, and the app's own clipboard code has no part in it.
 *   bun tests/support/x-clipboard.ts read       print the text on the clipboard as JSON (null for none)
 *   bun tests/support/x-clipboard.ts own TEXT   put the text there, and keep it there until stopped
 */
const environment = () => {
	const { WAYLAND_DISPLAY: _wayland, ...rest } = process.env;
	return { ...rest, GDK_BACKEND: "x11" };
};

/** The text on the clipboard, or null when there is none. */
export async function readXClipboard(): Promise<string | null> {
	const reader = Bun.spawn([process.execPath, import.meta.path, "read"], { env: environment(), stdout: "pipe", stderr: "pipe", timeout: 10_000 });
	const [text, errors, code] = await Promise.all([new Response(reader.stdout).text(), new Response(reader.stderr).text(), reader.exited]);
	if (code !== 0) throw new Error(`The clipboard could not be read: ${errors}`);
	return JSON.parse(text) as string | null;
}

/** Put a text on the clipboard. It stays until another program copies, or `stop`. */
export async function ownXClipboard(text: string): Promise<{ stop(): void }> {
	const owner = spawn(process.execPath, [import.meta.path, "own", text], { env: environment(), stdio: ["ignore", "pipe", "inherit"] });
	await new Promise<void>((resolve, reject) => {
		owner.stdout.once("data", () => resolve());
		owner.once("exit", code => reject(new Error(`The clipboard's owner ended with ${code}.`)));
	});
	return { stop: () => void owner.kill("SIGKILL") };
}

function main(action: string | undefined, text = ""): void {
	const gtk = dlopen("libgtk-3.so.0", {
		gtk_init_check: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		gdk_atom_intern: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.ptr },
		gtk_clipboard_get: { args: [FFIType.ptr], returns: FFIType.ptr },
		gtk_clipboard_wait_for_text: { args: [FFIType.ptr], returns: FFIType.ptr },
		gtk_clipboard_set_text: { args: [FFIType.ptr, FFIType.ptr, FFIType.i32], returns: FFIType.void },
		gdk_display_get_default: { args: [], returns: FFIType.ptr },
		gdk_display_sync: { args: [FFIType.ptr], returns: FFIType.void },
		gtk_main: { args: [], returns: FFIType.void },
	}).symbols;
	if (gtk.gtk_init_check(null, null) === 0) throw new Error("GTK could not open the display.");
	const clipboard = gtk.gtk_clipboard_get(gtk.gdk_atom_intern(ptr(Buffer.from("CLIPBOARD\0")), 0));
	if (action === "read") {
		const found = gtk.gtk_clipboard_wait_for_text(clipboard);
		writeSync(1, JSON.stringify(found === null ? null : new CString(found).toString()));
		return;
	}
	const bytes = Buffer.from(`${text}\0`);
	gtk.gtk_clipboard_set_text(clipboard, ptr(bytes), bytes.length - 1);
	gtk.gdk_display_sync(gtk.gdk_display_get_default());
	writeSync(1, "ready");
	// Answers the programs that paste, until this process is stopped.
	gtk.gtk_main();
}

if (import.meta.main) main(process.argv[2], process.argv[3]);
