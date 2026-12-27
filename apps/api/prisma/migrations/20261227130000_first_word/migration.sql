-- Who has written in a conversation. Decides whether the other person can answer.
ALTER TABLE "direct_conversation_members" ADD COLUMN "wroteAt" TIMESTAMPTZ(3);
