import { DyadicSession, type DyadicSessionEvents, type DyadicSessionState } from "./session.js";

export interface GuardedChannelRequest {
  requesterId: string;
}

export interface DyadicGuardEvents extends DyadicSessionEvents {
  onRequestAccepted?: (requesterId: string) => void;
  onRequestRejected?: (requesterId: string, reason: "full" | "closed" | "self") => void;
}

/**
 * DyadicGuard wraps DyadicSession with network-intercept semantics.
 *
 * Usage:
 *   const guard = new DyadicGuard(localPeerId, events);
 *   const ok = guard.intercept({ requesterId: remotePeerId });
 *   if (!ok) { // send rejection signal to requester }
 */
export class DyadicGuard {
  private readonly _session: DyadicSession;
  private readonly _guardEvents: DyadicGuardEvents;

  constructor(ownerId: string, events: DyadicGuardEvents = {}) {
    this._guardEvents = events;
    this._session = new DyadicSession(ownerId, {
      onStateChange: events.onStateChange,
      onPartnerJoined: events.onPartnerJoined,
      onPartnerLeft: events.onPartnerLeft,
      onIntruderRejected: (id) => {
        events.onIntruderRejected?.(id);
        events.onRequestRejected?.(id, "full");
      },
    });
  }

  get session(): DyadicSession {
    return this._session;
  }

  get state(): DyadicSessionState {
    return this._session.state;
  }

  /**
   * Intercepts an incoming connection request.
   * Returns true if the requester is accepted as the second terminal.
   * Returns false and fires onRequestRejected if the session is already full.
   */
  intercept(request: GuardedChannelRequest): boolean {
    const { requesterId } = request;

    if (requesterId === this._session.ownerId) {
      this._guardEvents.onRequestRejected?.(requesterId, "self");
      return false;
    }

    if (this._session.state === "closed") {
      this._guardEvents.onRequestRejected?.(requesterId, "closed");
      return false;
    }

    if (this._session.state === "active") {
      // join() will fire onIntruderRejected, which calls onRequestRejected("full")
      return this._session.join(requesterId);
    }

    const accepted = this._session.join(requesterId);
    if (accepted) {
      this._guardEvents.onRequestAccepted?.(requesterId);
    }
    return accepted;
  }

  /**
   * Notifies the guard that a peer has disconnected.
   * If it was the partner, the session returns to waiting state.
   */
  peerLeft(peerId: string): void {
    this._session.leave(peerId);
  }

  close(): void {
    this._session.close();
  }
}
