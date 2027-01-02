import { describe, expect, it } from "vitest";

import { MAX_UNREAD, addTeacherMessage } from "@/lib/client/teacherMessages";

describe("unread messages from the teacher", () => {
  it("keeps an unread message when a new one comes, newest first", () => {
    const a = addTeacherMessage([], { id: 1, text: "Kom hit" });
    const b = addTeacherMessage(a, { id: 2, text: "Nå" });
    expect(b.map((m) => m.text)).toEqual(["Nå", "Kom hit"]);
  });
  it("does not add the same message twice", () => {
    const a = addTeacherMessage([], { id: 1, text: "Kom hit" });
    expect(addTeacherMessage(a, { id: 1, text: "Kom hit" })).toBe(a);
  });
  it("is bounded", () => {
    let list = addTeacherMessage([], { id: 0, text: "0" });
    for (let i = 1; i < 10; i++) list = addTeacherMessage(list, { id: i, text: String(i) });
    expect(list).toHaveLength(MAX_UNREAD);
    expect(list[0].id).toBe(9);
  });
});
