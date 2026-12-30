/** The ways out of a block of code: what stands behind one may never run. Pure. */

import type { SyntaxNode } from "@lezer/common";

const JUMPS = new Set(["BreakStatement", "ReturnStatement", "ThrowStatement", "ContinueStatement"]);

/** Whether the statement itself goes elsewhere. */
export const jumps = (node: SyntaxNode): boolean => JUMPS.has(node.name);

/** Calls that end the program. Nothing in the code says so, so they are known by name. */
const ENDS_PROGRAM = /^(?:process\s*\??\.\s*(?:exit|abort|reallyExit)|Deno\s*\.\s*exit)$/;

/** Whether the node jumps, or is a call that never comes back. `text` is what the node was read from. */
export function leavesBlock(text: string, node: SyntaxNode): boolean {
	if (jumps(node)) return true;
	const callee = node.name === "CallExpression" ? node.firstChild : null;
	return callee !== null && ENDS_PROGRAM.test(text.slice(callee.from, callee.to));
}
