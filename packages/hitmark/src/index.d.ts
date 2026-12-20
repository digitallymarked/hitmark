export interface MountHitmarkOptions {
  /** Stable non-empty namespace within the current origin; omit to use legacy data. */
  projectKey?: string;
  /** Off by default. `true` uses http://127.0.0.1:4999; a string is an explicit base URL. */
  companion?: boolean | string | null;
  /** Register targets before restoring the selected target from storage. */
  targets?: readonly CopyTarget[];
}

export interface Attachment {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly source?: 'paste' | 'drop' | 'file' | 'capture' | 'clip';
  readonly width?: number;
  readonly height?: number;
  readonly duration?: number;
  readonly pages?: number;
  readonly text?: string;
  readonly textTruncated?: boolean;
  readonly textBytes?: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
}

export interface ElementDetails {
  readonly selector: string;
  readonly tag: string;
  readonly id: string;
  readonly classes: readonly string[];
  readonly attrs: Readonly<Record<string, string>>;
  readonly text: string;
}

export interface TextEditDetails {
  readonly before: string;
  readonly after: string;
  readonly nodeBefore: string;
  readonly nodeAfter: string;
  readonly attr: 'value' | 'placeholder' | null;
  readonly textIndex: number | null;
  readonly html?: string;
  readonly segment?: { readonly before: string; readonly after: string };
}

interface AnnotationBase {
  readonly id: string;
  readonly route?: string;
  readonly note: string;
  readonly created: number;
  readonly number?: number;
  readonly changed?: number;
  readonly resolved?: number;
  readonly copiedAt?: number;
  readonly detached?: boolean;
  readonly legacy?: boolean;
  readonly attachments: readonly Attachment[];
  readonly targets: readonly ElementDetails[];
}

export type Annotation = AnnotationBase & (
  | { readonly kind: 'point'; readonly point: Point }
  | { readonly kind: 'area'; readonly area: Point & { readonly w: number; readonly h: number } }
  | { readonly kind: 'element' }
  | { readonly kind: 'text'; readonly edit: TextEditDetails }
);

export interface PageMetadata {
  readonly url: string;
  readonly route: string;
  readonly title: string;
  readonly viewport: { readonly width: number; readonly height: number; readonly dpr: number };
  readonly scroll: { readonly x: number; readonly y: number };
  readonly colorScheme?: 'dark' | 'light';
  readonly capturedAt?: string;
}

export interface CopyRecord {
  readonly target: string;
  readonly label: string;
  readonly at: number;
  readonly detail: string;
  readonly scope?: 'new' | 'all';
  readonly n: number;
}

export interface Batch {
  readonly id: string;
  readonly pageKey: string;
  readonly status: 'draft' | 'round';
  readonly round: number;
  readonly nextNumber?: number;
  readonly created: number;
  readonly page?: PageMetadata;
  readonly scope?: 'new' | 'all';
  readonly copiedAt?: number | null;
  readonly completedAt?: number;
  readonly copies?: readonly CopyRecord[];
  readonly annotations: readonly Annotation[];
}

export interface CopyOptions {
  /** @deprecated Copies include all open notes. Both legacy values remain accepted. */
  scope?: 'new' | 'all';
  allowBlank?: boolean;
  force?: boolean;
}

export interface CopyResult {
  /** False means delivery failed. Hitmark does not mark notes copied or resolve them. The error uses detail or, if absent, message. */
  ok?: boolean;
  message: string;
  detail?: string;
  saved?: string;
  warn?: boolean;
}

export interface FormatOptions {
  pathFor?: (name: string) => string;
}

export interface TargetFile {
  name: string;
  type: string;
  att: Attachment;
  blob: Blob;
}

export interface CompanionHealth {
  ok: boolean;
  disabled?: boolean;
  platform?: string;
  version?: string;
  inboxDir?: string;
  pasteboardFiles?: boolean;
  at: number;
}

export interface CompanionSaveResult {
  ok: true;
  dir: string;
  notesPath: string;
  files: string[];
  missing: string[];
  markdownAbs: string;
  pasteboard?: { ok: boolean; readBack?: string[]; error?: string };
}

export interface CopyTargetContext {
  readonly signal: AbortSignal;
  readonly batch: Batch;
  readonly names: ReadonlyMap<string, string>;
  readonly slug: string;
  readonly stamp: string;
  markdown(options?: FormatOptions & { attachmentsMissing?: boolean; inlineImages?: boolean }): string;
  html(options?: FormatOptions & { srcFor?: (name: string) => string | null }): string;
  json(options?: FormatOptions): string;
  files(): Promise<TargetFile[]>;
  getBlob(attachment: Pick<Attachment, 'id'>): Promise<Blob | undefined>;
  readonly clipboard: {
    /** Call before the first await in a user gesture. Slow values may be promises. */
    write(items: Record<string, Blob | string | PromiseLike<Blob | string>>): Promise<void>;
  };
  readonly companion: {
    url: string | null;
    check(): Promise<CompanionHealth>;
    save(options?: { pasteboard?: boolean }): Promise<CompanionSaveResult>;
  };
  download(blob: Blob, name: string): void;
}

export interface CopyTarget {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  finishes?: boolean;
  requires?: 'companion' | 'companion-mac' | null;
  /** Await delivery. Throw, reject or return ok: false on failure. Returning void signals success. */
  run(context: CopyTargetContext): CopyResult | void | Promise<CopyResult | void>;
}

export interface HitmarkHandle {
  readonly version: string;
  /** Legacy inspection escape hatch; internal instance methods are not SDK API. */
  readonly instance: { readonly host: HTMLElement };
  readonly ready: Promise<void>;
  readonly lastResult: (Partial<CopyResult> & { target: string }) | undefined;
  open(): void;
  close(): void;
  toggle(): void;
  show(): void;
  hide(): void;
  setAnnotationsHidden(hidden: boolean): void;
  destroy(): void;
  batch(): Batch;
  history(): readonly Batch[];
  getMarkdown(): string;
  getJSON(): string;
  copy(targetId?: string, options?: CopyOptions): Promise<CopyResult | void>;
  round(): { round: number; copied: boolean; copies: number };
  resolve(noteNumber: number): Promise<number>;
  resolveAll(): Promise<number>;
  resolveCopied(signatures: ReadonlyMap<string, string>): Promise<number>;
  copySignature(note: Annotation): string;
  /** @deprecated Use resolveAll(). */
  completeRound(): Promise<number>;
  checkTargets(): void;
  targets(): readonly Readonly<Required<CopyTarget>>[];
  registerTarget(target: CopyTarget): () => void;
  getBlob(id: string): Promise<Blob | undefined>;
  selectorFor(element: Element): string;
}

/** Browser-only mount; call after the body exists. Importing the module itself is SSR-safe. */
export function mountHitmark(options?: MountHitmarkOptions): HitmarkHandle;
