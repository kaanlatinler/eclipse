/**
 * What the legal pages need to know. Null is shown on the page as a marked gap, and as long as one
 * is left, or nobody has reviewed the texts, both pages say that they are drafts.
 */
export const legal = {
  /** The person or company that runs Eclipse, with its legal form. */
  operator: null as string | null,
  address: null as string | null,
  /** For questions about personal data. */
  privacyEmail: null as string | null,
  /** Who stores and processes data for the operator, and in which country. */
  processors: null as string | null,
  /** How long backups are kept, in words. */
  backupRetention: null as string | null,
  /** How long the web server keeps its access logs, in words. */
  logRetention: 'two weeks' as string | null,
  minimumAge: null as string | null,
  /** The law that applies, and the place of jurisdiction. */
  governingLaw: null as string | null,
  /** Such as 2027-01-31. */
  effectiveDate: null as string | null,
  /** True once a lawyer has read both texts. */
  reviewed: false as boolean,
};
export type LegalGap = Exclude<keyof typeof legal, 'reviewed'>;

/** The pages that nobody should find in a search as long as they are drafts. */
export const LEGAL_PAGES: readonly string[] = ['privacy', 'terms'];

export const isDraft = (): boolean =>
  !legal.reviewed || Object.values(legal).some((value) => value === null);
