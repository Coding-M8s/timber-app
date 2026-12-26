/**
 * How WebKitGTK draws the window on Linux. Two settings, each read once at
 * start: how it hands finished frames to the window (through DMA-BUF, its
 * default, or by copying them through shared memory), which is smoother
 * depends on the machine; and whether it composites with the graphics card
 * at all (issue 902). Everything here is pure.
 */

/** The person's choice: decide by the graphics found, or always on, or always off. */
export const DMABUF_CHOICES = ["auto", "on", "off"] as const;
export type DmabufChoice = typeof DMABUF_CHOICES[number];

/** The variable WebKitGTK reads when it starts. "1" turns the DMA-BUF renderer off. */
export const DMABUF_VARIABLE = "WEBKIT_DISABLE_DMABUF_RENDERER";

/**
 * The variable WebKitGTK reads when it starts. Any value but "0" turns GPU
 * compositing off: the page is then drawn in one piece, without the layers
 * that scroll on their own thread.
 */
export const COMPOSITING_VARIABLE = "WEBKIT_DISABLE_COMPOSITING_MODE";

/** The PCI vendor id of Intel, as Linux writes it in /sys/class/drm/renderD and then a number, /device/vendor. */
export const INTEL_VENDOR = "0x8086";

export function readDmabufChoice(value: unknown): DmabufChoice | undefined {
	return DMABUF_CHOICES.includes(value as DmabufChoice) ? value as DmabufChoice : undefined;
}

/** What the app did about the renderer when it started. */
export type RenderingStatus =
	/** Not Linux: WebKitGTK is not used, so there is nothing to choose. */
	| { applies: false }
	| {
		applies: true;
		/** Whether the DMA-BUF renderer is on in this run. */
		dmabuf: boolean;
		/** What decided it: the environment variable set before start, the saved choice, or Auto by the graphics found. */
		decidedBy: "variable" | "choice" | "auto";
		/** The choice that was saved when the app started. */
		choice: DmabufChoice;
		/** GPU compositing in this run, and what decided it, as for the renderer. */
		compositing: CompositingStatus;
	};

/** Whether GPU compositing is on in this run, what decided it, and the choice saved when the app started. */
export interface CompositingStatus {
	on: boolean;
	decidedBy: "variable" | "choice";
	choice: boolean;
}

/** The choices saved for how WebKitGTK draws. */
export interface RenderingChoices {
	dmabuf: DmabufChoice;
	/** Whether GPU compositing stays on, WebKitGTK's default. */
	compositing: boolean;
}

/** Whether WebKitGTK turns a feature off for this value of its variable: any value but "0", an empty one included. */
const turnsOff = (value: string) => value !== "0";

/** GPU compositing: the variable set before start wins, then the saved choice. */
function decideCompositing(environment: Record<string, string | undefined>, choice: boolean): { status: CompositingStatus; variables: Record<string, string> } {
	const preset = environment[COMPOSITING_VARIABLE];
	if (preset !== undefined) return { status: { on: !turnsOff(preset), decidedBy: "variable", choice }, variables: {} };
	return { status: { on: choice, decidedBy: "choice", choice }, variables: choice ? {} : { [COMPOSITING_VARIABLE]: "1" } };
}

/**
 * What Auto picks for these graphics devices, given by PCI vendor id. Off
 * only when every device is Intel: there the DMA-BUF renderer lagged, and
 * copying was smooth, while the working mark still turned every frame. A
 * later measurement was mixed, and the rule stayed (issue 1210;
 * docs/architecture.md). With any other device, or none found, WebKitGTK's own
 * default stays, which was smooth on a machine with Intel and NVIDIA graphics.
 */
export function autoDmabuf(vendors: readonly string[]): boolean {
	const intelOnly = vendors.length > 0 && vendors.every(vendor => vendor.trim().toLowerCase() === INTEL_VENDOR);
	return !intelOnly;
}

/**
 * Decide how WebKitGTK draws at start, and the variables to set for it. For
 * each setting, a value of its variable already in the environment wins,
 * even an empty one, so it can still be tried from a terminal. Then the saved
 * choice, and for the renderer's Auto the graphics devices, read only when
 * needed.
 */
export function decideRendering(
	platform: NodeJS.Platform,
	environment: Record<string, string | undefined>,
	choices: RenderingChoices,
	vendors: () => readonly string[],
): { status: RenderingStatus; variables: Record<string, string> } {
	if (platform !== "linux") return { status: { applies: false }, variables: {} };
	const { dmabuf: choice } = choices;
	const compositing = decideCompositing(environment, choices.compositing);
	const preset = environment[DMABUF_VARIABLE];
	if (preset !== undefined) {
		return { status: { applies: true, dmabuf: !turnsOff(preset), decidedBy: "variable", choice, compositing: compositing.status }, variables: compositing.variables };
	}
	const dmabuf = choice === "auto" ? autoDmabuf(vendors()) : choice === "on";
	const status: RenderingStatus = { applies: true, dmabuf, decidedBy: choice === "auto" ? "auto" : "choice", choice, compositing: compositing.status };
	return { status, variables: { ...(dmabuf ? {} : { [DMABUF_VARIABLE]: "1" }), ...compositing.variables } };
}
