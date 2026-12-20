import { agentById } from "../../shared/agent-registry";
import type { AgentBrand } from "../../shared/session-status";

/**
 * An agent's official mark, from the agent registry (`mark` in
 * src/shared/agent-registry.ts, which says where each was taken from):
 * Claude's spark for Claude Code, OpenAI's mark for Codex, Cursor's cube,
 * Antigravity's mark, Grok's mark, OpenCode's mark, GitHub's Copilot mark, Qwen Code's mark,
 * Amp's wordmark, and Pi's mark.
 * They are the makers' trademarks, shown only to say which agent a session
 * runs. Hidden from assistive technology: the agent's name is always in
 * words beside it or in a description. The phone draws the same marks
 * larger (`size`).
 */
export function AgentIcon({ brand, size = 12 }: { brand: AgentBrand; size?: number }) {
	const mark = agentById(brand).mark;
	return (
		<svg className={`agent-icon agent-icon-${brand}`} aria-hidden="true" width={size} height={size} viewBox={mark.viewBox}>
			{mark.paths.map((path, index) => (
				<path key={index} d={path.d} fill={mark.fill} {...(path.fillRule ? { fillRule: path.fillRule, clipRule: path.fillRule } : {})} {...(path.opacity !== undefined ? { fillOpacity: path.opacity } : {})} />
			))}
		</svg>
	);
}
