import { contentMatches } from './sniff.js';

const bytes = (text: string) => Buffer.from(text, 'latin1');

describe('contentMatches', () => {
  it.each([
    ['image/png', '\x89PNG\r\n\x1a\n....'],
    ['image/jpeg', '\xff\xd8\xff\xe0'],
    ['image/gif', 'GIF89a'],
    ['image/webp', 'RIFF1234WEBP'],
    ['video/mp4', '\0\0\0\x20ftypisom'],
    ['video/webm', '\x1a\x45\xdf\xa3....B\x82\x84webm'],
    ['audio/mpeg', '\xff\xfb\x90'],
    ['audio/wav', 'RIFF1234WAVE'],
    ['application/pdf', '%PDF-1.7'],
    ['application/zip', 'PK\x03\x04'],
    ['text/plain', 'hello'],
  ])('accepts %s', (type, content) => {
    expect(contentMatches(type, bytes(content))).toBe(true);
  });

  it.each([
    ['a program as a picture', 'image/png', 'MZ\x90\0'],
    ['a program as text', 'text/plain', 'MZ hello'],
    ['HTML as a picture', 'image/jpeg', '<script>alert(1)</script>'],
    ['binary data as text', 'text/plain', 'abc\0def'],
    ['invalid UTF-8 as text', 'text/csv', 'a,\xff\xfe,b'],
    ['Matroska as WebM', 'video/webm', '\x1a\x45\xdf\xa3....matroska'],
    ['an unknown type', 'text/html', '<p>'],
    ['a name every object has', 'constructor', 'x'],
    ['nothing', 'image/png', ''],
  ])('refuses %s', (_, type, content) => {
    expect(contentMatches(type, bytes(content))).toBe(false);
  });

  it('forgives a character cut off at the end of the sample', () => {
    expect(contentMatches('text/plain', Buffer.from('ğ').subarray(0, 1))).toBe(true);
  });
});
