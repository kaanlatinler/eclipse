import type { ReportReason, ReportStatus } from '@eclipse/shared';

export const REASON_LABELS: Record<ReportReason, string> = {
  SPAM: 'Spam or a scam',
  HARASSMENT: 'Harassment or bullying',
  HATE: 'Hate',
  SEXUAL_CONTENT: 'Sexual content',
  VIOLENCE: 'Violence or threats',
  SELF_HARM: 'Self-harm or suicide',
  ILLEGAL: 'Something illegal',
  OTHER: 'Something else',
};

export const STATUS_LABELS: Record<ReportStatus, string> = {
  OPEN: 'Open',
  RESOLVED: 'Something was done',
  DISMISSED: 'Nothing had to be done',
};

const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const when = (time: string): string => format.format(new Date(time));
