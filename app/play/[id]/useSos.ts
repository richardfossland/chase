"use client";

// The SOS sender bound to the page: it tries again at once when the network or
// the page is back, and stops when the session is over for this phone.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SOS_IDLE, SosSender, type SosSendState } from "@/lib/client/sosSend";

export function useSos(o: { send: () => Promise<unknown>; onSent: () => void; over: boolean }) {
  const [state, setState] = useState<SosSendState>(SOS_IDLE);
  const cb = useRef(o);
  useEffect(() => {
    cb.current = o;
  });
  const ref = useRef<SosSender | null>(null);
  const sender = useCallback(
    () => (ref.current ??= new SosSender({ send: () => cb.current.send(), onSent: () => cb.current.onSent(), onState: setState })),
    [],
  );

  useEffect(() => {
    const kick = () => ref.current?.kick();
    const onVis = () => {
      if (document.visibilityState === "visible") kick();
    };
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVis);
      ref.current?.reset();
    };
  }, []);

  useEffect(() => {
    if (o.over) ref.current?.reset();
  }, [o.over]);

  const controls = useMemo(
    () => ({
      fire: () => sender().fire(),
      retry: () => sender().retry(),
      confirm: () => sender().confirm(),
      reset: () => sender().reset(),
    }),
    [sender],
  );
  return { state, ...controls };
}
