import { PROMPT_ENTER_MILLISECONDS } from "../../src/shared/agent-prompt";

/** Wait until the Enter that follows a paste has gone, or would have. */
export const pastEnter = () => Bun.sleep(PROMPT_ENTER_MILLISECONDS + 50);
