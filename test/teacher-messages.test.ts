import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_UNREAD, addTeacherMessage, markMessagesRead, readMessageIds } from "@/lib/client/teacherMessages";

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

describe("messages the pupil has pressed OK on", () => {
  afterEach(() => vi.unstubAllGlobals());
  const storage = () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
    return m;
  };

  it("are remembered per session, across reloads", () => {
    storage();
    markMessagesRead("a", [1, 2]);
    markMessagesRead("a", [2, 3]);
    expect([...readMessageIds("a")]).toEqual([1, 2, 3]);
    expect(readMessageIds("b").size).toBe(0);
  });
  it("keeps only the newest ids", () => {
    storage();
    markMessagesRead("a", Array.from({ length: 250 }, (_, i) => i));
    const ids = readMessageIds("a");
    expect(ids.size).toBe(200);
    expect(ids.has(249)).toBe(true);
  });
  it("survives broken or missing storage", () => {
    storage().set("chase:read-msgs:a", "not json");
    expect(readMessageIds("a").size).toBe(0);
    vi.unstubAllGlobals();
    expect(() => markMessagesRead("a", [1])).not.toThrow();
  });
});
