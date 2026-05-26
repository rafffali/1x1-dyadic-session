export type DyadicSessionState = "waiting" | "active" | "closed";

export interface DyadicSessionEvents {
  onStateChange?: (state: DyadicSessionState) => void;
  onPartnerJoined?: (partnerId: string) => void;
  onPartnerLeft?: (partnerId: string) => void;
  /** Fired when a third node tries to join — it is rejected immediately. */
  onIntruderRejected?: (intruderId: string) => void;
}

/**
 * DyadicSession enforces the exclusive two-terminal rule at the logical layer.
 *
 * State machine:
 *   waiting (1 node) → active (2 nodes) → waiting (one leaves) → closed (explicit)
 *
 * A third join attempt fires onIntruderRejected and returns false from join().
 * Once closed, the session is terminal and cannot be re-opened.
 */
export class DyadicSession {
  private readonly _ownerId: string;
  private _partnerId: string | null = null;
  private _state: DyadicSessionState = "waiting";
  private readonly _events: DyadicSessionEvents;
  readonly sessionId: string;

  constructor(ownerId: string, events: DyadicSessionEvents = {}) {
    this._ownerId = ownerId;
    this._events = events;
    this.sessionId = DyadicSession.deriveSessionId(ownerId, "");
  }

  get state(): DyadicSessionState {
    return this._state;
  }

  get ownerId(): string {
    return this._ownerId;
  }

  get partnerId(): string | null {
    return this._partnerId;
  }

  get nodeCount(): number {
    return this._partnerId !== null ? 2 : 1;
  }

  /**
   * Attempt to add a second terminal to the session.
   * Returns true if accepted, false if rejected (already full or closed).
   */
  join(candidateId: string): boolean {
    if (this._state === "closed") return false;

    if (candidateId === this._ownerId) return false;

    if (this._state === "active") {
      // Already two nodes — reject the intruder immediately
      this._events.onIntruderRejected?.(candidateId);
      return false;
    }

    this._partnerId = candidateId;
    this._setState("active");
    this._events.onPartnerJoined?.(candidateId);
    return true;
  }

  /**
   * Called when the partner disconnects. Returns the session to waiting state.
   */
  leave(leavingId: string): void {
    if (this._state === "closed") return;

    if (leavingId === this._partnerId) {
      const id = this._partnerId;
      this._partnerId = null;
      this._setState("waiting");
      this._events.onPartnerLeft?.(id);
    }
  }

  private _setState(next: DyadicSessionState): void {
    this._state = next;
    this._events.onStateChange?.(next);
  }

  /** Permanently closes the session. */
  close(): void {
    if (this._state !== "closed") {
      this._partnerId = null;
      this._setState("closed");
    }
  }

  /**
   * Derives a canonical session ID from two peer IDs.
   * Deterministic and symmetric: deriveSessionId(a, b) === deriveSessionId(b, a).
   */
  static deriveSessionId(peerA: string, peerB: string): string {
    const sorted = [peerA, peerB].sort();
    return `dyadic:${sorted[0]}:${sorted[1]}`;
  }
}
