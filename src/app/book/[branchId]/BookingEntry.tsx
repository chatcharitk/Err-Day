"use client";

import { useState, useSyncExternalStore } from "react";
import type { Branch, BranchService, Service, ServiceAddon } from "@/generated/prisma/client";
import { useLang } from "@/components/LanguageProvider";
import BookingFlow from "./BookingFlow";
import GroupFlow from "./GroupFlow";
import { PersonIcon, PeopleIcon, GiftPersonIcon } from "./group-icons";

export type Who = "solo" | "group" | "friend";

interface Props {
  branch: Branch;
  branchServices: (BranchService & { service: Service })[];
  addons: ServiceAddon[];
}

const MODES: { id: Who; th: string; en: string; Icon: typeof PersonIcon }[] = [
  { id: "solo",   th: "มาคนเดียว",    en: "Just me",       Icon: PersonIcon },
  { id: "group",  th: "มากับเพื่อน",   en: "With friends",  Icon: PeopleIcon },
  { id: "friend", th: "จองให้เพื่อน",  en: "For a friend",  Icon: GiftPersonIcon },
];

const noSubscribe = () => () => {};

/** Booking page: who is coming decides between the ordinary flow and the group one. */
export default function BookingEntry(props: Props) {
  const { lang } = useLang();
  // ?who=group survives the trip to LINE sign-in. Read on the client: the page is cached.
  const asked = useSyncExternalStore(noSubscribe, () => new URLSearchParams(window.location.search).get("who"), () => null);
  const [picked, setPicked] = useState<Who | null>(null);
  const who: Who = picked ?? (asked === "group" || asked === "friend" ? asked : "solo");

  const modes = (
    <div className="grid grid-cols-3 gap-2 mb-5">
      {MODES.map(({ id, Icon, ...label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={who === id}
          onClick={() => setPicked(id)}
          className="rounded-2xl border-2 px-1.5 py-2.5 text-sm font-medium leading-tight"
          style={who === id
            ? { borderColor: "#B52F3A", backgroundColor: "#FFF1EE", color: "#9B2530" }
            : { borderColor: "#EADDD4", backgroundColor: "white", color: "#45352F" }}
        >
          <Icon className="h-8 mx-auto mb-1.5 max-w-full" />
          {label[lang]}
        </button>
      ))}
    </div>
  );

  return who === "solo"
    ? <BookingFlow {...props} modeSlot={modes} />
    : <GroupFlow key={who} {...props} attending={who === "group"} modeSlot={modes} />;
}
