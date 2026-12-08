/**
 * The brand package: the name, the logo and the strings a fork replaces.
 *
 * The AGPL covers the rest of the repository. This package is
 * LicenseRef-10x-Brand. The host is the only importer, and it passes these
 * strings into the surfaces, so replacing this directory rebrands a fork.
 *
 * Copyright (c) 2026 1617289 B.C. Ltd. is the notice on every AGPL file too.
 * Licensing decision D3 records it as the working holder, pending counsel.
 */

export const COPYRIGHT_HOLDER = "1617289 B.C. Ltd.";
export const COPYRIGHT = "Copyright (c) 2026 1617289 B.C. Ltd.";

/** Upstream repository. SOURCE_URL replaces this for a modified build. */
export const REPOSITORY = "https://github.com/Parallel79/10x-wiki";

export const brand = {
  /** First part of the wordmark. The header styles it on its own. */
  markLead: "10x",
  /** Rest of the wordmark, after markLead. */
  markRest: "Wiki",
  /** Short name, as in "your 10x Wiki". */
  productName: "10x Wiki",
  /** Name of this AGPL build (licensing decision D2). */
  editionName: "10x Wiki Community Edition",
  copyright: COPYRIGHT,
  holder: COPYRIGHT_HOLDER,
  repository: REPOSITORY,
  licenseId: "AGPL-3.0-only",
} as const;

export interface LicenceNotice {
  readonly markLead: string;
  readonly markRest: string;
  readonly productName: string;
  readonly editionName: string;
  readonly copyright: string;
  readonly licenseId: string;
  readonly licenseUrl: string;
  readonly noticeUrl: string;
  readonly sourceUrl: string;
  readonly commercialUrl: string;
}

/**
 * URL of the source tree for this build.
 *
 * Unset `override` (the Worker's SOURCE_URL) points at the upstream tag
 * `v<version>`. The fragment is `git rev-parse HEAD^{tree}` for the build,
 * so the link names both the version and the tree. A modifier sets
 * SOURCE_URL to their own tree root: a URL where LICENSE, NOTICE and
 * COMMERCIAL-LICENSE.md are that URL plus the file name.
 */
export function sourceUrl(version: string, tree: string, override?: string | null): string {
  const custom = override?.trim().replace(/\/$/, "") ?? "";
  if (/^https?:\/\//i.test(custom)) return custom;
  return `${REPOSITORY}/tree/v${version}#${tree}`;
}

/** A file inside the source tree `sourceUrl` points at. */
export function sourceFile(source: string, file: string): string {
  const hashAt = source.indexOf("#");
  const base = (hashAt === -1 ? source : source.slice(0, hashAt)).replace(/\/$/, "");
  return `${base}/${file}`;
}

/** The notice the footer, the About page and the source routes show. */
export function licenceNotice(version: string, tree: string, override?: string | null): LicenceNotice {
  const source = sourceUrl(version, tree, override);
  return {
    markLead: brand.markLead,
    markRest: brand.markRest,
    productName: brand.productName,
    editionName: brand.editionName,
    copyright: brand.copyright,
    licenseId: brand.licenseId,
    licenseUrl: sourceFile(source, "LICENSE"),
    noticeUrl: sourceFile(source, "NOTICE"),
    sourceUrl: source,
    commercialUrl: sourceFile(source, "COMMERCIAL-LICENSE.md"),
  };
}
