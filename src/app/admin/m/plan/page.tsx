import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { getCachedBranches } from "@/lib/branches-cache";
import { timeToMins } from "@/lib/capacity";
import { bangkokNowHm, bangkokTodayYmd } from "@/lib/desk";
import { PLAN_DURATIONS, PLAN_PEOPLE, PLAN_VIEWS, type PlanView } from "@/lib/plan-board";
import { loadPlanDays } from "@/lib/plan-load";
import { defaultBranchId } from "@/lib/utils";
import PlanBoard from "./PlanBoard";

export const metadata = { title: "ดูช่วงว่าง — err.day" };

const validDay = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : null);
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export default async function PlanPage({ searchParams }: {
  searchParams: Promise<{ branchId?: string; date?: string; from?: string; view?: string; dur?: string; people?: string }>;
}) {
  if (!(await getCurrentAdmin())) redirect("/admin/login?next=/admin/m/plan");
  const sp = await searchParams;
  const branches = await getCachedBranches();
  const branchId = branches.find((b) => b.id === sp.branchId)?.id ?? defaultBranchId(branches);

  // Seven days starting today, unless a day outside that week was asked for.
  const today = bangkokTodayYmd();
  const wanted = validDay(sp.date) ?? validDay(sp.from) ?? today;
  let from = validDay(sp.from) ?? today;
  if (wanted < from || wanted > addDays(from, 6)) from = wanted;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const dur = Number(sp.dur), people = Number(sp.people);

  return (
    <PlanBoard
      key={`${branchId}|${from}`}
      branches={branches}
      branchId={branchId}
      days={await loadPlanDays(branchId, dates)}
      prevFrom={from > today ? (addDays(from, -7) < today ? today : addDays(from, -7)) : null}
      nextFrom={addDays(from, 7)}
      today={today}
      serverNow={timeToMins(bangkokNowHm())}
      initial={{
        date: wanted,
        view: PLAN_VIEWS.some(([k]) => k === sp.view) ? (sp.view as PlanView) : "hours",
        dur: PLAN_DURATIONS.includes(dur) ? dur : PLAN_DURATIONS[0],
        people: PLAN_PEOPLE.includes(people) ? people : 1,
      }}
    />
  );
}
