export interface ReviewScope {
  projectKey: string;
  reviewId: string;
  buildId: string;
}

export interface GuestReviewOptions extends ReviewScope {
  receiver?: {
    /** Exact upload URL. HTTPS or loopback HTTP. */
    url: string;
    /** Private, expiring upload capability, sent only in the Authorization header. */
    token: string;
  };
}

export interface ReviewInboxOptions extends ReviewScope {
  /** Called only by Check inbox. Every input packet is validated before import. */
  loadPackets?: () => Promise<readonly unknown[]>;
}

export interface ReviewHandle {
  ready: Promise<void>;
  destroy(): void;
}

export function mountGuestReview(options: GuestReviewOptions): ReviewHandle;
export function mountReviewInbox(options: ReviewInboxOptions): ReviewHandle;
