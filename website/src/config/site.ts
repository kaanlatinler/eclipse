/** Everything about Eclipse that may change without a change of the design. */
export const site = {
  name: 'Eclipse',
  /**
   * The address of this website, such as https://example.com, given at build time. Without it the
   * build tells search engines to stay away, because it could not name the right address.
   */
  url: process.env.SITE_URL?.replace(/\/+$/, '') || null,
  repository: 'https://github.com/kaanlatinler/eclipse',
  /** Shown on the support, community and legal pages once it is here. */
  supportEmail: null as string | null,
  /** An invitation to the official server in Eclipse. */
  communityInvite: null as string | null,
  /** Official accounts. Add only those that exist. */
  social: [{ name: 'GitHub', url: 'https://github.com/kaanlatinler/eclipse' }],
} as const;

export const links = {
  issues: `${site.repository}/issues`,
  newIssue: `${site.repository}/issues/new`,
  releases: `${site.repository}/releases`,
  security: `${site.repository}/blob/main/docs/SECURITY.md`,
} as const;
