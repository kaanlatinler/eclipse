import { Fragment, type ReactNode } from 'react';
import { MENTION, type Message } from '@eclipse/shared';

type Mentions = Pick<Message, 'mentions' | 'mentionsEveryone'>;

const BLOCK = /```\n?([\s\S]+?)\n?```/;
const INLINE = /`([^`\n]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*|(https?:\/\/[^\s<>"]+)/;

/**
 * What somebody wrote, as React nodes: never as HTML. Knows links, mentions, bold text and code.
 * A link always shows where it goes.
 */
export function RichText({ content, ...mentions }: { content: string } & Mentions) {
  return split(
    content,
    BLOCK,
    ([, code]) => (
      <pre className="bg-penumbra border-line my-1.5 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-[13px]">
        {code}
      </pre>
    ),
    (text) => <Inline text={text} mentions={mentions} />,
  );
}

function Inline({ text, mentions }: { text: string; mentions: Mentions }) {
  return split(
    text,
    INLINE,
    ([, code, bold, address]) => {
      if (code)
        return <code className="bg-raised rounded px-1 py-0.5 font-mono text-[13px]">{code}</code>;
      if (bold) {
        return (
          <strong>
            <Inline text={bold} mentions={mentions} />
          </strong>
        );
      }
      return <Link address={address ?? ''} />;
    },
    (rest) => <Mentioned text={rest} {...mentions} />,
  );
}

function Link({ address }: { address: string }) {
  const [, link = address, after = ''] = /^(.*?)([.,;:!?'*_)\]}]*)$/s.exec(address) ?? [];
  if (!URL.canParse(link)) return address;
  return (
    <>
      <a
        href={link}
        target="_blank"
        rel="noreferrer"
        className="text-violet-bright break-all underline-offset-2 hover:underline"
      >
        {link}
      </a>
      {after}
    </>
  );
}

function Mentioned({ text, mentions, mentionsEveryone }: { text: string } & Mentions) {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(MENTION)) {
    const name = (match[1] ?? '').replace(/\.+$/, '');
    const person = mentions.find(({ username }) => username === name.toLowerCase());
    const everyone = mentionsEveryone && name.toLowerCase() === 'everyone';
    if (!person && !everyone) continue;
    parts.push(
      text.slice(end, match.index),
      <span
        key={match.index}
        title={person && `@${person.username}`}
        className="bg-violet/20 text-violet-bright rounded px-1 font-medium"
      >
        @{person?.name ?? 'everyone'}
      </span>,
    );
    end = match.index + 1 + name.length;
  }
  return [...parts, text.slice(end)];
}

/** Renders each match one way and the text between matches another way. */
function split(
  text: string,
  pattern: RegExp,
  matched: (match: RegExpExecArray) => ReactNode,
  between: (text: string) => ReactNode,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(new RegExp(pattern, 'g'))) {
    if (match.index > end) {
      nodes.push(<Fragment key={end}>{between(text.slice(end, match.index))}</Fragment>);
    }
    nodes.push(<Fragment key={`match ${match.index}`}>{matched(match)}</Fragment>);
    end = match.index + match[0].length;
  }
  if (end < text.length) nodes.push(<Fragment key={end}>{between(text.slice(end))}</Fragment>);
  return nodes;
}
