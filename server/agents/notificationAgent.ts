import { db } from '../db.ts';
import type { NotificationRecord } from '../../src/shared/types.ts';

export async function runNotificationAgent(
  entries: Array<Omit<NotificationRecord, 'id' | 'created_at' | 'is_read'>>
): Promise<{ sentCount: number; durationMs: number }> {
  const start = Date.now();
  let sentCount = 0;
  for (const entry of entries) {
    await db.createNotification(entry);
    sentCount++;
  }
  return { sentCount, durationMs: Date.now() - start };
}
