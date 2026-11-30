BEGIN;

-- Reverse the extra milliseconds-to-seconds scaling in the Instagram webhook.
UPDATE conversations
SET "lastMessageAt" = to_timestamp(EXTRACT(EPOCH FROM "lastMessageAt") / 1000) AT TIME ZONE 'UTC'
WHERE platform = 'Instagram'
  AND "lastMessageAt" >= TIMESTAMP '10000-01-01'
  AND isfinite("lastMessageAt");

UPDATE messages
SET message_time = to_timestamp(EXTRACT(EPOCH FROM message_time) / 1000) AT TIME ZONE 'UTC'
WHERE platform = 'Instagram'
  AND message_time >= TIMESTAMP '10000-01-01'
  AND isfinite(message_time);

COMMIT;
