/**
 * What can be downloaded. The newest version comes first. What changed in a version is text, and
 * is in `content/<language>/changelog.ts`. README.md says how to add a release.
 */

export const PLATFORMS = ['windows', 'macos', 'linux'] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface ReleaseFile {
  platform: Platform;
  architecture: 'x64' | 'arm64';
  format: 'exe' | 'dmg' | 'AppImage' | 'deb';
  /** Where the file really is. */
  url: string;
  bytes: number;
  /** From SHA256SUMS of the release. */
  sha256: string;
}

export interface Release {
  version: string;
  channel: 'stable' | 'beta';
  /** Such as 2027-01-31. Null as long as the version is not public. */
  date: string | null;
  files: readonly ReleaseFile[];
}

export const releases: readonly Release[] = [
  // Built and tested, but no installer of it has been published yet.
  { version: '0.1.0', channel: 'stable', date: null, files: [] },
];

export const isPublic = ({ date, files }: Release): boolean => date !== null && files.length > 0;

/** The version that people get, or undefined as long as there is none. */
export const latest = (all: readonly Release[] = releases): Release | undefined =>
  all.find((release) => release.channel === 'stable' && isPublic(release));

/** What the app is built for. The systems are those that its Electron version supports. */
export const requirements: Record<
  Platform,
  { system: string; architectures: readonly ('x64' | 'arm64')[]; formats: readonly string[] }
> = {
  windows: { system: 'Windows 10', architectures: ['x64'], formats: ['exe'] },
  macos: { system: 'macOS 13 Ventura', architectures: ['arm64', 'x64'], formats: ['dmg'] },
  linux: { system: 'Ubuntu, Debian, Fedora', architectures: ['x64'], formats: ['AppImage', 'deb'] },
};
