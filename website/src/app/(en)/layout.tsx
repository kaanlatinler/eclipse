import type { ReactNode } from 'react';
import type { Viewport } from 'next';
import { Document } from '@/components/document';
import { sharedMetadata } from '@/lib/metadata';
import '../globals.css';

export const metadata = sharedMetadata;
export const viewport: Viewport = { themeColor: '#0e0d12', colorScheme: 'dark' };

export default function Layout({ children }: { children: ReactNode }) {
  return <Document locale="en">{children}</Document>;
}
