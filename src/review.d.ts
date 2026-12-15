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

export type ReviewColor = 'blue' | 'violet' | 'teal' | 'green' | 'orange' | 'pink' | 'amber' | 'slate';
export type ReviewBytes = Blob | ArrayBuffer | Uint8Array;

export interface OwnerReviewState {
  reactions: { note: string; emoji: string; op: 'add' | 'remove'; at: string }[];
  resolved: string[];
}

export interface ReviewLink {
  lid: string;
  rid: string;
  name: string;
  color: ReviewColor;
  url: string;
  createdAt: string;
  revoked: boolean;
  lastSeenAt: string | null;
  devices: string[];
}

export interface ReviewInboxOptions extends ReviewScope {
  /** Poll while visible. Defaults to 10000 milliseconds. */
  pollMs?: number;
  loadIndex?: () => Promise<readonly { receipt: string; size?: number; at?: string }[]>;
  /** Include the author's public alias to match reactions made on the guest page. */
  loadPacket?: (receipt: string) => Promise<ReviewBytes | { bytes: ReviewBytes; alias?: string | null }>;
  publishState?: (state: OwnerReviewState) => Promise<void>;
  links?: {
    list(): Promise<readonly ReviewLink[]>;
    create(input: { name: string; color: ReviewColor }): Promise<{ lid: string; rid: string; url: string; token: string }>;
    revoke(lid: string): Promise<void>;
  };
}

export interface ReviewHandle {
  ready: Promise<void>;
  destroy(): void;
}

export function mountGuestReview(options: GuestReviewOptions): ReviewHandle;
export function mountReviewInbox(options: ReviewInboxOptions): ReviewHandle;
