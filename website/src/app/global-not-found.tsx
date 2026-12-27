import type { Metadata, Viewport } from 'next';
import { Action } from '@/components/action';
import { Document } from '@/components/document';
import { Mark } from '@/components/mark';
import { site } from '@/config/site';
import { contentOf, pathTo } from '@/content';
import './globals.css';

const { notFound } = contentOf('en').common;
export const metadata: Metadata = {
  title: `${notFound.title} | ${site.name}`,
  robots: { index: false },
};
export const viewport: Viewport = { themeColor: '#0e0d12', colorScheme: 'dark' };

export default function NotFound() {
  return (
    <Document locale="en">
      <div className="wrap grid min-h-[70vh] content-center py-24">
        <Mark phase="apart" className="mb-10 size-28" />
        <h1 className="text-title">{notFound.title}</h1>
        <p className="text-muted text-lead mt-5">{notFound.text}</p>
        <Action href={pathTo('en', 'home')} className="mt-8 justify-self-start">
          {notFound.back}
        </Action>
      </div>
    </Document>
  );
}
