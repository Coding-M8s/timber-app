import type { IDisposable, Terminal } from "@xterm/xterm";

/**
 * The mouse wheel as the phone's terminal tells it to a program that scrolls by itself (issue 1160, see docs/phone.md).
 * xterm would write these reports, but on the phone it only shows output (`disableStdin`), and it does not say in which
 * form the program asked for them. So that is read here from the output, and nothing is told to a program that did not ask.
 */

/** How a program asked for mouse reports: a character for each number, or the numbers written out, by cells or by pixels. */
export type WheelForm = "characters" | "cells" | "pixels";

/** Where the finger is on xterm's screen: the cell, counted from 1, and the pixel. */
export interface WheelPoint {
	col: number;
	row: number;
	x: number;
	y: number;
}

/** The last column and row the oldest form can say in one byte, as what the phone types is sent as text. */
const LAST_CHARACTER = 127 - 32;
const character = (value: number) => String.fromCharCode(Math.min(value, LAST_CHARACTER) + 32);

const BUTTON = { up: 64, down: 65 } as const;

/** One turn of the wheel at a point, as xterm reports it. */
export function wheelReport(form: WheelForm, way: "up" | "down", { col, row, x, y }: WheelPoint): string {
	const button = BUTTON[way];
	if (form === "characters") return `\x1b[M${String.fromCharCode(button + 32)}${character(col)}${character(row)}`;
	const [across, down] = form === "pixels" ? [x, y] : [col, row];
	return `\x1b[<${button};${across};${down}M`;
}

/** The left button going down and up at a cell, as xterm reports them. */
const CLICK = { cells: ["\x1b[<0;", "M", "m"] } as const;

/**
 * A left click at a cell, counted from 1 (issue 1209), or null for a program that asked for no mouse, or for a click
 * that cannot be said truly: in pixels, as the phone's pixels are not the program's, and past the last column or row
 * the oldest form can say. The oldest tracking hears only the press.
 */
export function clickReport(form: WheelForm, tracking: Terminal["modes"]["mouseTrackingMode"], { col, row }: { col: number; row: number }): string | null {
	if (tracking === "none" || form === "pixels") return null;
	const release = tracking !== "x10";
	if (form === "cells") {
		const [start, down, up] = CLICK.cells;
		return `${start}${col};${row}${down}${release ? `${start}${col};${row}${up}` : ""}`;
	}
	if (col > LAST_CHARACTER || row > LAST_CHARACTER) return null;
	const at = `${character(col)}${character(row)}`;
	return `\x1b[M${character(0)}${at}${release ? `\x1b[M${character(3)}${at}` : ""}`;
}

/** A cell of the program's screen, or null for no such cell. */
export type ProgramCell = { row: number; col: number } | null;

/** Clicks the program's cell under a tap (issue 1209), the same one as the finger went down and up, where it asked for the mouse. */
export function clickAt(down: ProgramCell, lifted: ProgramCell, program: { modes(): Terminal["modes"]; form(): WheelForm; write: ((bytes: string) => void) | undefined }): void {
	if (program.write === undefined || down === null || lifted?.row !== down.row || lifted.col !== down.col) return;
	const bytes = clickReport(program.form(), program.modes().mouseTrackingMode, { col: down.col + 1, row: down.row + 1 });
	if (bytes !== null) program.write(bytes);
}

/** Whether a program asked for the wheel: every kind of mouse tracking but the oldest, which knows only presses. */
export const takesWheel = (tracking: Terminal["modes"]["mouseTrackingMode"]): boolean => tracking !== "none" && tracking !== "x10";

/** Rows of travel to one turn of the wheel: most programs scroll about this many for each. */
const ROWS_A_TURN = 3;

/** The whole turns in `pixels` of travel, and what is left for the next. */
export function wheelTurns(pixels: number, rowHeight: number): { turns: number; left: number } {
	const turn = rowHeight * ROWS_A_TURN;
	if (!(turn > 0)) return { turns: 0, left: 0 };
	const turns = Math.trunc(pixels / turn);
	return { turns, left: pixels - turns * turn };
}

/** The part of xterm that hears a sequence as it is read. */
type Heard = Pick<Terminal["parser"], "registerCsiHandler" | "registerEscHandler">;

const FORMS = new Map<number, WheelForm>([[1006, "cells"], [1016, "pixels"]]);

/** Follows the form the program asked for, as xterm does: the last one set, and characters again once one is turned off or the terminal is reset. */
export function watchWheelForm(parser: Heard): { form(): WheelForm; dispose(): void } {
	let form: WheelForm = "characters";
	/** Hears `?<mode>h` or `?<mode>l` and leaves it for xterm. */
	const mode = (final: "h" | "l", to: (asked: WheelForm) => WheelForm): IDisposable => parser.registerCsiHandler({ prefix: "?", final }, params => {
		for (const param of params) {
			const asked = typeof param === "number" ? FORMS.get(param) : undefined;
			if (asked !== undefined) form = to(asked);
		}
		return false;
	});
	const heard = [
		mode("h", asked => asked),
		mode("l", () => "characters"),
		parser.registerEscHandler({ final: "c" }, () => {
			form = "characters";
			return false;
		}),
	];
	return { form: () => form, dispose: () => heard.forEach(each => each.dispose()) };
}
