/** Shapes shared by the AI tools. Money goes out in baht, days are Bangkok days. */
import * as z from "zod";
import { validDay } from "@/lib/finance-math";
import { ToolError } from "./lookup";

export interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** Set on tools that change something: `destructive` ones replace or remove what was there, `sendsLine` ones message people. */
  write?: { destructive?: boolean; sendsLine?: boolean };
  run(args: z.infer<S>): Promise<unknown>;
}
/** Keeps each tool's own argument types, then lets them share one list. */
export const tool = <S extends z.ZodObject>(t: Tool<S>) => t as unknown as Tool;

export const branchArg = z.string().trim().min(1).max(60).describe("sukhumvit (สาขา 1 สุขุมวิท), bangna (สาขา 2 บางนา) or centralworld (สาขา 3 เซ็นทรัลเวิลด์)");
export const ymdArg = z.string().refine(validDay, "ใช้รูปแบบ YYYY-MM-DD").describe("YYYY-MM-DD, Bangkok day, ค.ศ.");
export const hmArg = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ใช้รูปแบบ HH:MM").describe("HH:MM, 24-hour");

export const baht = (satang: number) => Math.round(satang) / 100;
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const clock = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 16);
export const nowMinutes = () => { const [h, m] = clock().split(":").map(Number); return h * 60 + m; };

/** Bookings, shifts and expenses are stored at noon of their day. */
export function range(from: string, to: string, maxDays = 1) {
  const gte = new Date(from + "T00:00:00Z"), lte = new Date(to + "T23:59:59.999Z");
  if (lte < gte) throw new ToolError("วันสิ้นสุดอยู่ก่อนวันเริ่ม");
  if (lte.getTime() - gte.getTime() > maxDays * 86400000) throw new ToolError(`ดูได้ครั้งละไม่เกิน ${maxDays} วัน`);
  return { gte, lte };
}
