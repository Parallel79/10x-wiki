// The release scripts/build-release.mjs packs into release.generated.js (not committed). Same shape as the installer's.
export declare const PACKED: {
  readonly version: string;
  readonly assetVersion?: string;
  readonly mainModule: string;
  readonly modules: readonly { readonly name: string; readonly content: string; readonly type: "application/javascript+module" }[];
  readonly assets: readonly { readonly path: string; readonly b64: string; readonly contentType: string }[];
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  readonly exports: Record<string, unknown>;
  readonly durableObjects: readonly { readonly name: string; readonly class_name: string }[];
  readonly assetConfig?: Record<string, unknown>;
  readonly observability?: Record<string, unknown>;
};
