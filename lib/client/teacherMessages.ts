// Messages from the teacher stay on the screen until the pupil presses «OK».
// Game news has its own toast and can never replace them.

export type TeacherMessage = { id: number; text: string };

/** At most this many unread ones are shown; the oldest give way. */
export const MAX_UNREAD = 3;

/** Newest first. The same id (the server repeats a message for 120 s) is not added twice. */
export function addTeacherMessage(unread: TeacherMessage[], m: TeacherMessage): TeacherMessage[] {
  if (unread.some((x) => x.id === m.id)) return unread;
  return [{ id: m.id, text: m.text }, ...unread].slice(0, MAX_UNREAD);
}
