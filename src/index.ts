export { DyadicSession } from "./session.js";
export type { DyadicSessionState, DyadicSessionEvents } from "./session.js";

export { DyadicGuard } from "./guard.js";
export type { DyadicGuardEvents, GuardedChannelRequest } from "./guard.js";

export const DYADIC_SESSION_VERSION = "1.0.0" as const;
