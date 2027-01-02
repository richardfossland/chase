import type { TeacherMessage } from "@/lib/client/teacherMessages";
import { no } from "@/lib/locale/no";

const t = no.play;

/**
 * The teacher's messages, in the page flow above the buttons: it never covers the
 * safety banner, the SOS button or «Ring lærer».
 */
export function TeacherCard({ messages, onOk }: { messages: TeacherMessage[]; onOk: () => void }) {
  if (!messages.length) return null;
  return (
    <div className="rounded-2xl border-2 border-gold bg-ink-2 p-3 text-txt" role="alert" data-testid="teacher-message">
      <div className="max-h-[22dvh] overflow-y-auto">
        <p className="font-semibold text-gold-text">{t.message}</p>
        {messages.map((m) => (
          <p key={m.id} className="font-display text-2xl font-extrabold leading-tight [overflow-wrap:anywhere] [&+p]:mt-2">
            {m.text}
          </p>
        ))}
      </div>
      <button type="button" className="mt-2 min-h-12 w-full rounded-xl bg-white text-xl font-black text-on-accent" onClick={onOk} data-testid="teacher-ok">
        {t.messageOk}
      </button>
    </div>
  );
}
