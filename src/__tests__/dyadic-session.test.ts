import { describe, it, expect, vi } from "vitest";
import { DyadicSession, DyadicGuard } from "../index.js";

const PEER_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const PEER_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const PEER_C = "cccccccc-cccc-cccc-cccc-cccccccccccc"; // intruder / ghost device

// ── DyadicSession — state machine ───────────────────────────────────────────

describe("DyadicSession — state machine", () => {
  it("starts in waiting state with 1 node", () => {
    const sess = new DyadicSession(PEER_A);
    expect(sess.state).toBe("waiting");
    expect(sess.nodeCount).toBe(1);
    expect(sess.partnerId).toBeNull();
  });

  it("transitions to active when partner joins", () => {
    const stateChanges: string[] = [];
    const sess = new DyadicSession(PEER_A, {
      onStateChange: (s) => stateChanges.push(s),
    });
    const ok = sess.join(PEER_B);
    expect(ok).toBe(true);
    expect(sess.state).toBe("active");
    expect(sess.nodeCount).toBe(2);
    expect(sess.partnerId).toBe(PEER_B);
    expect(stateChanges).toContain("active");
  });

  it("returns to waiting when partner leaves", () => {
    const stateChanges: string[] = [];
    const sess = new DyadicSession(PEER_A, {
      onStateChange: (s) => stateChanges.push(s),
    });
    sess.join(PEER_B);
    sess.leave(PEER_B);
    expect(sess.state).toBe("waiting");
    expect(sess.nodeCount).toBe(1);
    expect(sess.partnerId).toBeNull();
    expect(stateChanges).toEqual(["active", "waiting"]);
  });

  it("transitions to closed via close()", () => {
    const sess = new DyadicSession(PEER_A);
    sess.join(PEER_B);
    sess.close();
    expect(sess.state).toBe("closed");
  });

  it("closed state is terminal — join returns false after close", () => {
    const sess = new DyadicSession(PEER_A);
    sess.close();
    expect(sess.join(PEER_B)).toBe(false);
  });
});

// ── DyadicSession — two-terminal enforcement ─────────────────────────────────

describe("DyadicSession — two-terminal rule", () => {
  it("rejects a third peer when session is active", () => {
    const rejected: string[] = [];
    const sess = new DyadicSession(PEER_A, {
      onIntruderRejected: (id) => rejected.push(id),
    });
    sess.join(PEER_B);

    const ok = sess.join(PEER_C);

    expect(ok).toBe(false);
    expect(rejected).toContain(PEER_C);
    expect(sess.partnerId).toBe(PEER_B); // original partner unchanged
    expect(sess.nodeCount).toBe(2);
  });

  it("X-13 ghost device scenario: third device is banned instantly", () => {
    const intruders: string[] = [];
    const sess = new DyadicSession(PEER_A, {
      onIntruderRejected: (id) => intruders.push(id),
    });
    sess.join(PEER_B);

    // PEER_C is a ghost device attempting to intrude
    const result = sess.join(PEER_C);

    expect(result).toBe(false);
    expect(intruders).toHaveLength(1);
    expect(intruders[0]).toBe(PEER_C);
    expect(sess.state).toBe("active");
    expect(sess.partnerId).toBe(PEER_B);
  });

  it("multiple ghost devices are all rejected individually", () => {
    const intruders: string[] = [];
    const sess = new DyadicSession(PEER_A, {
      onIntruderRejected: (id) => intruders.push(id),
    });
    sess.join(PEER_B);

    const GHOST_1 = "ghost-1";
    const GHOST_2 = "ghost-2";
    const GHOST_3 = "ghost-3";

    sess.join(GHOST_1);
    sess.join(GHOST_2);
    sess.join(GHOST_3);

    expect(intruders).toEqual([GHOST_1, GHOST_2, GHOST_3]);
    expect(sess.nodeCount).toBe(2);
    expect(sess.partnerId).toBe(PEER_B);
  });

  it("does not allow owner to join itself", () => {
    const sess = new DyadicSession(PEER_A);
    expect(sess.join(PEER_A)).toBe(false);
    expect(sess.state).toBe("waiting");
  });

  it("leave from unknown peer has no effect", () => {
    const partnerLeft: string[] = [];
    const sess = new DyadicSession(PEER_A, {
      onPartnerLeft: (id) => partnerLeft.push(id),
    });
    sess.join(PEER_B);
    sess.leave(PEER_C); // PEER_C is not the partner
    expect(sess.state).toBe("active");
    expect(partnerLeft).toHaveLength(0);
  });

  it("leave after close is a no-op", () => {
    const sess = new DyadicSession(PEER_A);
    sess.join(PEER_B);
    sess.close();
    // Should not throw
    expect(() => sess.leave(PEER_B)).not.toThrow();
    expect(sess.state).toBe("closed");
  });
});

// ── DyadicSession — event callbacks ─────────────────────────────────────────

describe("DyadicSession — event callbacks", () => {
  it("fires onPartnerJoined with partner ID", () => {
    const joined: string[] = [];
    const sess = new DyadicSession(PEER_A, { onPartnerJoined: (id) => joined.push(id) });
    sess.join(PEER_B);
    expect(joined).toEqual([PEER_B]);
  });

  it("fires onPartnerLeft with partner ID", () => {
    const left: string[] = [];
    const sess = new DyadicSession(PEER_A, { onPartnerLeft: (id) => left.push(id) });
    sess.join(PEER_B);
    sess.leave(PEER_B);
    expect(left).toEqual([PEER_B]);
  });

  it("all event callbacks are optional (no throws with empty events)", () => {
    const sess = new DyadicSession(PEER_A);
    sess.join(PEER_B);
    sess.join(PEER_C); // intruder — should not throw
    sess.leave(PEER_B);
    sess.close();
  });
});

// ── DyadicSession — session ID ────────────────────────────────────────────────

describe("DyadicSession.deriveSessionId", () => {
  it("is symmetric: (A,B) === (B,A)", () => {
    expect(DyadicSession.deriveSessionId(PEER_A, PEER_B)).toBe(
      DyadicSession.deriveSessionId(PEER_B, PEER_A),
    );
  });

  it("different pairs produce different IDs", () => {
    expect(DyadicSession.deriveSessionId(PEER_A, PEER_B)).not.toBe(
      DyadicSession.deriveSessionId(PEER_A, PEER_C),
    );
  });

  it("deterministic across calls", () => {
    const id1 = DyadicSession.deriveSessionId(PEER_A, PEER_B);
    const id2 = DyadicSession.deriveSessionId(PEER_A, PEER_B);
    expect(id1).toBe(id2);
  });

  it("starts with dyadic: prefix", () => {
    expect(DyadicSession.deriveSessionId(PEER_A, PEER_B)).toMatch(/^dyadic:/);
  });
});

// ── DyadicGuard — network intercept layer ────────────────────────────────────

describe("DyadicGuard — intercept", () => {
  it("accepts first peer request and fires onRequestAccepted", () => {
    const accepted: string[] = [];
    const guard = new DyadicGuard(PEER_A, { onRequestAccepted: (id) => accepted.push(id) });

    expect(guard.intercept({ requesterId: PEER_B })).toBe(true);
    expect(accepted).toEqual([PEER_B]);
    expect(guard.state).toBe("active");
  });

  it("rejects intruder and fires onRequestRejected with reason 'full'", () => {
    const rejected: Array<[string, string]> = [];
    const guard = new DyadicGuard(PEER_A, {
      onRequestRejected: (id, reason) => rejected.push([id, reason]),
    });

    guard.intercept({ requesterId: PEER_B });
    guard.intercept({ requesterId: PEER_C }); // ghost device

    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toEqual([PEER_C, "full"]);
  });

  it("X-13 full scenario: session active, ghost C tries to join, is rejected", () => {
    const intruders: string[] = [];
    const stateChanges: string[] = [];
    const guard = new DyadicGuard(PEER_A, {
      onIntruderRejected: (id) => intruders.push(id),
      onStateChange: (s) => stateChanges.push(s),
    });

    // Normal pairing
    guard.intercept({ requesterId: PEER_B });
    expect(guard.state).toBe("active");

    // Ghost device intrusion attempt
    const ghostResult = guard.intercept({ requesterId: PEER_C });

    expect(ghostResult).toBe(false);
    expect(intruders).toEqual([PEER_C]);
    expect(guard.session.partnerId).toBe(PEER_B);
    expect(guard.state).toBe("active");
    // State did NOT change due to ghost attempt
    expect(stateChanges.filter((s) => s === "waiting")).toHaveLength(0);
  });

  it("rejects self-connection with reason 'self'", () => {
    const rejected: Array<[string, string]> = [];
    const guard = new DyadicGuard(PEER_A, {
      onRequestRejected: (id, reason) => rejected.push([id, reason]),
    });

    guard.intercept({ requesterId: PEER_A });

    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toEqual([PEER_A, "self"]);
  });

  it("rejects all after close with reason 'closed'", () => {
    const rejected: Array<[string, string]> = [];
    const guard = new DyadicGuard(PEER_A, {
      onRequestRejected: (id, reason) => rejected.push([id, reason]),
    });
    guard.close();

    guard.intercept({ requesterId: PEER_B });

    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toEqual([PEER_B, "closed"]);
  });

  it("peerLeft returns session to waiting after partner disconnects", () => {
    const states: string[] = [];
    const guard = new DyadicGuard(PEER_A, { onStateChange: (s) => states.push(s) });
    guard.intercept({ requesterId: PEER_B });
    guard.peerLeft(PEER_B);

    expect(guard.state).toBe("waiting");
    expect(states).toEqual(["active", "waiting"]);
  });

  it("re-pairing works after partner leaves", () => {
    const guard = new DyadicGuard(PEER_A);
    guard.intercept({ requesterId: PEER_B });
    guard.peerLeft(PEER_B);

    // Session returns to waiting — a new partner can join
    const ok = guard.intercept({ requesterId: PEER_C });
    expect(ok).toBe(true);
    expect(guard.session.partnerId).toBe(PEER_C);
    expect(guard.state).toBe("active");
  });
});
