"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { collectedIds, fortuneById, fortuneDay, fortuneStreak, type FortuneDraws } from "@/lib/hair-fortune";

/**
 * The customer's opened cards, kept on this phone (localStorage, per LINE user).
 * The snapshot includes the Bangkok day, so a hub left open overnight offers the
 * new day's card when the customer comes back to it.
 */
const EVENT = "errday-hair-fortune";
const memory = new Map<string, string>(); // only for phones that refuse storage

const keyOf = (userId: string) => `errday-hair-fortune:${userId}`;

function read(userId: string): string {
  const held = memory.get(userId);
  if (held) return held;
  try { return localStorage.getItem(keyOf(userId)) ?? "{}"; } catch { return "{}"; }
}

function parse(raw: string): FortuneDraws {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, id]) => fortuneById(String(id)))) as FortuneDraws;
  } catch { return {}; }
}

function subscribe(notify: () => void) {
  window.addEventListener(EVENT, notify);
  window.addEventListener("storage", notify);
  document.addEventListener("visibilitychange", notify);
  const midnight = window.setInterval(notify, 30_000); // notices the new day
  return () => {
    window.clearInterval(midnight);
    window.removeEventListener(EVENT, notify);
    window.removeEventListener("storage", notify);
    document.removeEventListener("visibilitychange", notify);
  };
}

export function useHairFortune(userId: string | undefined) {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (userId ? `${fortuneDay()}|${read(userId)}` : ""),
    () => "",
  );

  const state = useMemo(() => {
    const today = snapshot.slice(0, 10);
    const draws = parse(snapshot.slice(11));
    return {
      today,
      draws,
      card: fortuneById(draws[today]),
      streak: today ? fortuneStreak(draws, today) : 0,
      collected: collectedIds(draws),
    };
  }, [snapshot]);

  /** Keep the card for the day it was dealt. The first one opened that day stays. */
  const open = useCallback((cardId: string, day: string) => {
    if (!userId) return;
    const draws = parse(read(userId));
    if (draws[day]) return;
    const raw = JSON.stringify({ ...draws, [day]: cardId });
    try { localStorage.setItem(keyOf(userId), raw); memory.delete(userId); } catch { memory.set(userId, raw); }
    window.dispatchEvent(new Event(EVENT));
  }, [userId]);

  return { ...state, open };
}

export type HairFortuneState = ReturnType<typeof useHairFortune>;
