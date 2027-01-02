// Messages from the teacher stay on the screen until the pupil presses «OK».
// Game news has its own toast and can never replace them.

export type TeacherMessage = { id: number; text: string };

/** At most this many unread ones are shown; the oldest give way. */
export const MAX_UNREAD = 3;

/** Newest first. The same id (the server repeats a message for 10 min) is not added twice. */
export function addTeacherMessage(unread: TeacherMessage[], m: TeacherMessage): TeacherMessage[] {
  if (unread.some((x) => x.id === m.id)) return unread;
  return [{ id: m.id, text: m.text }, ...unread].slice(0, MAX_UNREAD);
}

// The server keeps sending a message for 10 min, so what the pupil has pressed «OK» on is
// kept on the phone: a reload must not bring it back. Ids only, never the text.

const READ_KEY = (sessionId: string) => `chase:read-msgs:${sessionId}`;
const MAX_READ = 200;

export function readMessageIds(sessionId: string): Set<number> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(READ_KEY(sessionId)) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is number => typeof x === "number") : []);
  } catch {
    return new Set();
  }
}

export function markMessagesRead(sessionId: string, ids: Iterable<number>): void {
  try {
    const all = new Set([...readMessageIds(sessionId), ...ids]);
    localStorage.setItem(READ_KEY(sessionId), JSON.stringify([...all].slice(-MAX_READ)));
  } catch {
    /* no storage: the message can come back after a reload */
  }
}
