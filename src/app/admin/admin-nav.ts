import {
  Calendar, CalendarClock, CreditCard, History, LayoutDashboard, MessageCircle, Package, Receipt,
  Scissors, Settings, ShoppingCart, Ticket, UserCog, Users, Wallet, type LucideIcon,
} from "lucide-react";

/** Pages that belong together share one menu entry and show as tabs at the top. */
export interface AdminTab { href: string; label: string; ownerOnly?: boolean }
export interface AdminMenuItem { href: string; label: string; icon: LucideIcon; ownerOnly?: boolean; tabs?: AdminTab[] }

/** Desktop admin menu. To add a page, first look for an entry it can be a tab of. */
export const ADMIN_MENU: { title: string; items: AdminMenuItem[] }[] = [
  { title: "หน้าร้าน", items: [
    { href: "/admin", label: "ภาพรวม", icon: LayoutDashboard, tabs: [
      { href: "/admin", label: "ภาพรวม" },
      { href: "/admin/live", label: "หน้าร้านตอนนี้" },
    ] },
    { href: "/admin/calendar", label: "ปฏิทินจอง", icon: Calendar },
    { href: "/admin/pos", label: "ขายหน้าร้าน (POS)", icon: ShoppingCart },
    { href: "/admin/inbox", label: "แชทลูกค้า", icon: MessageCircle },
  ] },
  { title: "ลูกค้าและบริการ", items: [
    { href: "/admin/customers", label: "ลูกค้า", icon: Users },
    { href: "/admin/membership", label: "สมาชิก", icon: CreditCard },
    { href: "/admin/coupons", label: "คูปอง", icon: Ticket },
    { href: "/admin/services", label: "บริการและราคา", icon: Scissors, tabs: [
      { href: "/admin/services", label: "บริการ" },
      { href: "/admin/addons", label: "บริการเสริม" },
    ] },
  ] },
  { title: "ทีมงาน", items: [
    { href: "/admin/staff", label: "พนักงาน", icon: UserCog },
    { href: "/admin/shifts", label: "ตารางงาน", icon: CalendarClock },
    { href: "/admin/payroll", label: "เงินเดือนและค่ามือ", icon: Wallet, ownerOnly: true, tabs: [
      { href: "/admin/payroll", label: "ค่าตอบแทน" },
      { href: "/admin/payroll/attendance", label: "เวลาเข้า–ออก" },
      { href: "/admin/payslips", label: "สลิปเงินเดือน" },
    ] },
  ] },
  { title: "เงินและของ", items: [
    { href: "/admin/history", label: "ประวัติการขาย", icon: History },
    { href: "/admin/expenses", label: "รายจ่าย", icon: Receipt, tabs: [
      { href: "/admin/expenses", label: "รายจ่าย" },
      { href: "/admin/payees", label: "ผู้รับเงิน" },
    ] },
    { href: "/admin/stock", label: "สต็อก", icon: Package, tabs: [
      { href: "/admin/stock", label: "สต็อก" },
      { href: "/admin/stock/send", label: "ย้ายสินค้า" },
      { href: "/admin/restock", label: "ของที่ต้องเติม" },
    ] },
  ] },
  { title: "ระบบ", items: [
    { href: "/admin/settings", label: "ตั้งค่า", icon: Settings, tabs: [
      { href: "/admin/settings", label: "ร้านและสาขา" },
      { href: "/admin/capacity", label: "จำนวนคิวออนไลน์" },
      { href: "/admin/printers", label: "เครื่องพิมพ์", ownerOnly: true },
      { href: "/admin/notifications", label: "ประวัติส่ง LINE" },
      { href: "/admin/users", label: "ผู้ใช้ระบบ", ownerOnly: true },
      { href: "/admin/ai", label: "สั่งงานผ่าน AI", ownerOnly: true },
    ] },
  ] },
];

const under = (pathname: string, href: string) =>
  href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(href + "/");

export const isActiveItem = (item: AdminMenuItem, pathname: string) =>
  [item.href, ...(item.tabs ?? []).map(t => t.href)].some(h => under(pathname, h));

/** Tabs to show above a page: only on the tab pages themselves, not on their sub-pages. */
export function tabsFor(pathname: string, owner: boolean): AdminTab[] {
  const item = ADMIN_MENU.flatMap(g => g.items).find(i => i.tabs?.some(t => t.href === pathname));
  if (!item?.tabs || (item.ownerOnly && !owner)) return [];
  const tabs = item.tabs.filter(t => owner || !t.ownerOnly);
  return tabs.length > 1 ? tabs : [];
}
