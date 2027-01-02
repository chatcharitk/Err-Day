"use client";

import { MEMBER_EXCEPT_WASH_SKU, memberPriceApplies, readMemberPricing, type MemberPricing } from "@/lib/member-scope";
import { usePathname } from "next/navigation";
import { bookingChanged } from "@/components/admin/RefreshAfterChange";
import { HeldMembershipCheck } from "@/components/admin/HeldMembershipBanner";
import CheerPicker, { cheersPayload, type CheerLine } from "@/components/CheerPicker";
import CommissionPicker, { commissionPayload, commissionRows, NO_PICKS, type CommissionPicks } from "@/components/CommissionPicker";
import DiscountAmountInput from "@/components/DiscountAmountInput";
import CouponPicker, { couponDiscount, couponSaleLine, type PosCoupon } from "@/components/CouponPicker";
import type { CouponLine } from "@/lib/coupon-rules";
import { useState, useEffect, useMemo } from "react";
import { Plus, Minus, Trash2, Check, ShoppingBag, PenLine, X, CreditCard, Tag, Package as PackageIcon, ReceiptText } from "lucide-react";
import type { Branch, BranchService, Service, ServiceAddon } from "@/generated/prisma/client";
import CustomerSearch, { type CustomerValue } from "@/components/CustomerSearch";
import ShopPrintButton from "@/components/ShopPrintButton";
import { getPromotionServicePrice } from "@/lib/promotions";
import { isVoucherSku, canSellForLater, expiryLabelTh, PREPAID_SKU } from "@/lib/voucher-skus";
import PrepaidToggle, { BuyAgainButton, type PrepaidChoice } from "@/components/PrepaidToggle";

type BS = BranchService & { service: Service };

interface CartItem {
  id: string;
  name: string;
  basePrice: number;      // original price before any discount (satang)
  price: number;          // actual price (may be member-discounted or 0 from package) (satang)
  qty: number;
  /** The price to use when member is active (satang). Equals basePrice if no discount. */
  memberPrice: number;
  isCustom?: boolean;
  /** When set, this item is being redeemed against an active package (free). */
  redeemPackageId?: string;
  /** When redeemed, label of the package (e.g. "Buffet 30 วัน"). Shown in cart row. */
  redeemPackageName?: string;
  /** "ซื้อไว้ใช้ภายหลัง" — sold now as a prepaid ticket, not used today. */
  prepaid?: PrepaidChoice;
}

interface ActivePackage {
  id:               string;
  sku:              string;
  nameTh:           string;
  coversServiceIds: string[];
  expiresAt:        string;
  usagesUsed:       number;
  usageLimit:       number;
  usagesLeft:       number | null;
}

interface PrefillBooking {
  id: string;
  branchId: string;
  customer: { id: string; name: string; phone: string };
  serviceId: string;
  serviceName: string;
  totalPrice: number;
  /** Booked with this coupon code — CouponPicker applies it automatically. */
  couponCode?: string | null;
  staffId?: string | null;
  commission?: { handSetSatang: number | null };
}

interface MemberInfo {
  label: string;
  isValid: boolean;
  // Flat tier-level discount (0 when no tier). Used for add-ons.
  tierDiscountPct: number;
}

interface PrefillCustomer {
  id:    string | null;
  name:  string;
  phone: string;
}

interface Props {
  branches: Branch[];
  activeBranchId: string;
  branchServices: BS[];
  addons: ServiceAddon[];
  prefillBooking?: PrefillBooking | null;
  /** Pre-select a customer (e.g. from the pending membership tab). */
  prefillCustomer?: PrefillCustomer | null;
  /** If provided, auto-add the BranchService whose service.id equals this SKU when the terminal loads. */
  addSku?: string | null;
  /** Branch staff, for picking who earns ค่าเชียร์. */
  staff?: { id: string; name: string }[];
}

function formatPrice(satang: number) {
  return `฿${(satang / 100).toLocaleString()}`;
}

function applyDiscount(basePrice: number, pct: number): number {
  if (!pct) return basePrice;
  return Math.round(basePrice * (1 - pct / 100));
}

/** Returns the effective member price for a branch service (satang).
 *  Prefers the net fixed memberPrice over the percentage discount. */
function getServiceMemberPrice(bs: BS): number {
  const svc = bs.service as Service & { memberPrice?: number | null };
  if (svc.memberPrice != null && svc.memberPrice > 0) return svc.memberPrice;
  const pct = svc.memberDiscountPercent ?? 0;
  return applyDiscount(bs.price, pct);
}

function getServicePrices(bs: BS, isMember: MemberPricing) {
  const promo = getPromotionServicePrice(bs.serviceId, new Date(), isMember);
  const basePromo = getPromotionServicePrice(bs.serviceId, new Date(), false);
  return {
    basePrice: basePromo ?? bs.price,
    memberPrice: promo ?? getServiceMemberPrice(bs),
  };
}

// Categories rendered BEFORE add-ons (Membership shown first as a highlighted CTA)
const CATS_BEFORE_ADDONS = ["Membership", "บริการทั่วไป", "แพ็กเกจ"];
// Categories rendered AFTER add-ons
const CATS_AFTER_ADDONS  = ["PJOLI Treatment", "Davines Spa", "ย้อมผม Milbon Ordeve", "ย้อมผม NIGAO", "สินค้า"];

export default function PosTerminal({ branches, activeBranchId, branchServices, addons, prefillBooking, prefillCustomer, addSku, staff = [] }: Props) {
  const [cheerBy, setCheerBy] = useState<Record<string, string>>({});
  const [commissionBy, setCommissionBy] = useState<CommissionPicks>(NO_PICKS);
  const [coupon, setCoupon] = useState<PosCoupon | null>(null);
  const [cart, setCart] = useState<CartItem[]>(() => {
    if (prefillBooking) {
      // Find the real BranchService so member re-pricing can work
      const bs = branchServices.find(s => s.serviceId === prefillBooking.serviceId);
      if (bs) {
        const mPrice = getServiceMemberPrice(bs);
        return [{
          id:          bs.id,
          name:        bs.service.nameTh,
          basePrice:   bs.price,
          price:       bs.price,
          qty:         1,
          memberPrice: mPrice,
        }];
      }
      // Fallback if service no longer exists in catalog
      return [{
        id: `prefill-${prefillBooking.id}`,
        name: prefillBooking.serviceName,
        basePrice: prefillBooking.totalPrice,
        price: prefillBooking.totalPrice,
        qty: 1,
        memberPrice: prefillBooking.totalPrice,
        isCustom: true,
      }];
    }
    return [];
  });
  const [customer, setCustomer] = useState<CustomerValue>(() => {
    if (prefillBooking) {
      return { id: prefillBooking.customer.id, name: prefillBooking.customer.name, phone: prefillBooking.customer.phone };
    }
    if (prefillCustomer) {
      return { id: prefillCustomer.id, name: prefillCustomer.name, phone: prefillCustomer.phone };
    }
    return { id: null, name: "", phone: "" };
  });

  const [fromBookingId] = useState<string | null>(prefillBooking?.id ?? null);
  const [memberInfo, setMemberInfo] = useState<MemberInfo | null>(null);
  const [memberRefresh, setMemberRefresh] = useState(0);
  const [activePackages, setActivePackages] = useState<ActivePackage[]>([]);
  const [hasMemberPricing, setHasMemberPricing] = useState<MemberPricing>(false);

  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const pathname = usePathname();
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [discountBaht, setDiscountBaht] = useState(0);
  const [lastCustomerPhone, setLastCustomerPhone] = useState<string | null>(null);
  const [showMemberPrompt, setShowMemberPrompt] = useState(false);
  // "Pay now, activate later" for a membership in the cart.
  const [holdMembership, setHoldMembership] = useState(false);
  // Printed on the receipt; cash is the counter default.
  const [paymentMethod, setPaymentMethod] = useState("เงินสด");
  // Receipt issued by the last sale — drives the print link on the done screen.
  const [receipt, setReceipt] = useState<{ number: string; url: string } | null>(null);

  const MEMBERSHIP_SKU = "svc-membership-30d";
  const membershipBsId = useMemo(
    () => branchServices.find(bs => bs.serviceId === MEMBERSHIP_SKU)?.id ?? null,
    [branchServices],
  );
  const cartHasMembership = useMemo(
    () => membershipBsId != null && cart.some(i => i.id.split("__")[0] === membershipBsId),
    [cart, membershipBsId],
  );
  // Buffet and the 5-visit pack can also be paid now and switched on at the first visit.
  const holdableBsIds = useMemo(
    () => new Set(branchServices.filter(bs => bs.serviceId === "svc-buffet" || bs.serviceId === "svc-pkg5").map(bs => bs.id)),
    [branchServices],
  );
  const cartHasHoldable = useMemo(
    () => cart.some(i => holdableBsIds.has(i.id.split("__")[0])),
    [cart, holdableBsIds],
  );

  const customerName  = customer.name;
  const customerPhone = customer.phone;
  const clearCustomer = () => {
    setCoupon(null);
    setCustomer({ id: null, name: "", phone: "" });
    setMemberInfo(null);
    setActivePackages([]);
    setHasMemberPricing(false);
  };

  // ── Fetch membership whenever a known customer is selected ──
  useEffect(() => {
    if (!customer.id || !customer.phone) {
      setMemberInfo(null);
      setActivePackages([]);
      setHasMemberPricing(false);
      return;
    }
    setHasMemberPricing(false);
    fetch(`/api/membership?phone=${encodeURIComponent(customer.phone)}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        setHasMemberPricing(readMemberPricing(data?.hasMemberPricing));
        // Membership block
        if (data?.membership) {
          const m = data.membership;
          const today = new Date(); today.setUTCHours(0, 0, 0, 0);
          const expired = m.expiresAt && new Date(m.expiresAt) < today;
          const usedUp  = m.usagesAllowed > 0 && m.usagesUsed >= m.usagesAllowed;
          const valid   = !expired && !usedUp;
          const tierPct: number = m.tier?.discountPercent ?? 0;
          setMemberInfo({ label: m.label ?? "สมาชิก", isValid: valid, tierDiscountPct: tierPct });
        } else {
          setMemberInfo(null);
        }
        // Packages block
        setActivePackages(Array.isArray(data?.packages) ? data.packages : []);
      })
      .catch(() => { setMemberInfo(null); setActivePackages([]); setHasMemberPricing(false); });
  // memberRefresh: re-read membership after a held one is activated here.
  }, [customer.id, customer.phone, memberRefresh]);

  // When the customer's packages load, use them on matching items already in
  // the cart — e.g. a booking opened from the calendar for "คิดเงิน", where
  // the service is in the cart before the customer's vouchers are known.
  useEffect(() => {
    if (activePackages.length === 0) return;
    setCart(prev => {
      let changed = false;
      const next = prev.map((item, idx) => {
        if (item.redeemPackageId || item.isCustom || item.qty !== 1 || item.id.startsWith("addon-")) return item;
        const bs = branchServices.find(s => s.id === item.id);
        if (!bs) return item;
        const pkg = pickPackageFor(bs, prev);
        if (!pkg) return item;
        changed = true;
        return { ...item, id: `${bs.id}__pkg-${pkg.id}-${idx}`, price: 0, redeemPackageId: pkg.id, redeemPackageName: pkg.nameTh };
      });
      return changed ? next : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePackages]);

  // ── Auto-add a service by SKU (used when navigating from pending membership tab) ──
  const [autoAdded, setAutoAdded] = useState(false);
  useEffect(() => {
    if (!addSku || autoAdded || branchServices.length === 0 || prefillBooking) return;
    const bs = branchServices.find(s => s.serviceId === addSku);
    if (!bs) return;
    setAutoAdded(true);
    setCart(prev => {
      if (prev.length > 0) return prev; // don't overwrite if cart already has items
      const mPrice = getServiceMemberPrice(bs);
      return [{
        id:          bs.id,
        name:        bs.service.nameTh,
        basePrice:   bs.price,
        price:       bs.price,
        qty:         1,
        memberPrice: mPrice,
      }];
    });
  }, [addSku, autoAdded, branchServices, prefillBooking]);

  const memberActive = hasMemberPricing;
  /** Member price for this cart row? The except-wash package leaves สระไดร์ at list price. */
  const rowIsMember = (item: { id: string }) =>
    memberPriceApplies(memberActive, branchServices.find(b => b.id === item.id.split("__")[0])?.serviceId);

  // ── Re-price cart items when member status changes ──
  useEffect(() => {
    setCart(prev => prev.map(item => {
      if (item.isCustom) return item;
      if (item.redeemPackageId) return item; // redemption stays at ฿0
      return { ...item, price: rowIsMember(item) ? item.memberPrice : item.basePrice };
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMemberPricing]);

  // ── Category helpers ──
  const catsBeforeAddons = CATS_BEFORE_ADDONS.filter(c =>
    branchServices.some(bs => bs.service.category === c)
  );
  const catsAfterAddons = CATS_AFTER_ADDONS.filter(c =>
    branchServices.some(bs => bs.service.category === c)
  );

  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  // Cart rows that earn ค่าคอม, and who did each.
  const commissionLines = commissionRows(cart, branchServices, addons);
  // Cart lines whose service pays ค่าเชียร์ (Davines Spa, PJOLI…).
  const cheerLines: CheerLine[] = cart.flatMap(i => {
    if (i.redeemPackageId && activePackages.find(p => p.id === i.redeemPackageId)?.sku === PREPAID_SKU) return [];
    const bs = branchServices.find(b => b.id === i.id.split("__")[0]);
    return bs && bs.service.cheerSatang > 0
      ? [{ key: i.id, branchServiceId: bs.id, name: i.name, qty: i.qty, cheerSatang: bs.service.cheerSatang }]
      : [];
  });
  const discountSatang = Math.min(subtotal, Math.round(discountBaht * 100));
  // What a coupon can see of each cart row (service + category decide eligibility).
  const couponLines: CouponLine[] = cart.map(i => {
    const bs = branchServices.find(b => b.id === i.id.split("__")[0]);
    return { serviceId: bs?.serviceId ?? null, category: bs?.service.category ?? null, amountSatang: i.price * i.qty };
  });
  const couponSatang = Math.min(couponDiscount(coupon, couponLines)?.discountSatang ?? 0, Math.max(0, subtotal - discountSatang));
  const total = Math.max(0, subtotal - discountSatang - couponSatang);
  /**
   * Pick the active package most-eligible to redeem against this service.
   * Already-claimed packages in the current cart are NOT picked again unless
   * they have remaining capacity (each line redeems exactly 1 usage).
   */
  function pickPackageFor(bs: BS, currentCart: CartItem[]): ActivePackage | null {
    const candidates = activePackages
      .filter(p => p.coversServiceIds.includes(bs.serviceId))
      .filter(p => {
        if (p.usageLimit === 0) return true; // unlimited
        const claimedHere = currentCart.filter(c => c.redeemPackageId === p.id).length;
        const remaining = (p.usagesLeft ?? 0) - claimedHere;
        return remaining > 0;
      })
      .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
    return candidates[0] ?? null;
  }

  // ── Cart operations ──
  const addService = (bs: BS) => {
    const prices = getServicePrices(bs, memberActive);
    setCart(prev => {
      const pkg = pickPackageFor(bs, prev);
      // Cart row id includes redemption marker so two redemptions are separate lines
      const rowId = pkg ? `${bs.id}__pkg-${pkg.id}-${prev.length}` : bs.id;
      // Stack qty for non-redemption lines only
      if (!pkg) {
        const existing = prev.find(i => i.id === bs.id && !i.redeemPackageId);
        if (existing) return prev.map(i => i.id === bs.id && !i.redeemPackageId ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, {
        id: rowId,
        name: bs.service.nameTh,
        basePrice: prices.basePrice,
        price: pkg ? 0 : (memberPriceApplies(memberActive, bs.serviceId) ? prices.memberPrice : prices.basePrice),
        qty: 1,
        memberPrice: prices.memberPrice,
        redeemPackageId:   pkg?.id,
        redeemPackageName: pkg?.nameTh,
      }];
    });
  };

  const addAddon = (addon: ServiceAddon) => {
    const aid = `addon-${addon.id}`;
    // Add-ons use tier-level discount (if any); no per-addon net price
    const addonPct = memberInfo?.tierDiscountPct ?? 0;
    const addonMemberPrice = applyDiscount(addon.price, addonPct);
    setCart(prev => {
      const existing = prev.find(i => i.id === aid);
      if (existing) return prev.map(i => i.id === aid ? { ...i, qty: i.qty + 1 } : i);
      return [...prev, {
        id: aid,
        name: addon.nameTh,
        basePrice: addon.price,
        price: memberActive ? addonMemberPrice : addon.price,
        qty: 1,
        memberPrice: addonMemberPrice,
      }];
    });
  };

  const addCustom = () => {
    const price = Math.round(parseFloat(customPrice) * 100);
    if (!customName.trim() || isNaN(price) || price <= 0) return;
    const id = `custom-${Date.now()}`;
    setCart(prev => [...prev, { id, name: customName.trim(), basePrice: price, price, qty: 1, memberPrice: price, isCustom: true }]);
    setCustomName("");
    setCustomPrice("");
    setShowCustomForm(false);
  };

  const updateQty = (id: string, delta: number) => {
    setCart(prev =>
      prev.map(i => i.id === id ? { ...i, qty: i.qty + delta } : i).filter(i => i.qty > 0)
    );
  };

  const removeItem = (id: string) => setCart(prev => prev.filter(i => i.id !== id));

  /** Cancel a package redemption on a cart row — restore normal pricing. */
  const undoRedemption = (id: string) => {
    setCart(prev => prev.map(i => {
      if (i.id !== id) return i;
      return {
        ...i,
        price: rowIsMember(i) ? i.memberPrice : i.basePrice,
        redeemPackageId:   undefined,
        redeemPackageName: undefined,
      };
    }));
  };

  /** Switch a cart row to / from "ซื้อไว้ใช้ภายหลัง" (merging with a matching row). */
  const setPrepaid = (id: string, v: PrepaidChoice | undefined) => {
    setCart(prev => {
      const row = prev.find(i => i.id === id);
      if (!row) return prev;
      const baseId = id.split("__")[0];
      if (row.prepaid && v) return prev.map(i => i.id === id ? { ...i, prepaid: v } : i); // expiry change
      const newId = v ? `${baseId}__prepaid` : baseId;
      const updated: CartItem = {
        ...row, id: newId, prepaid: v,
        price: rowIsMember(row) ? row.memberPrice : row.basePrice,
        redeemPackageId: undefined, redeemPackageName: undefined,
      };
      const rest = prev.filter(i => i.id !== id);
      const twin = rest.find(i => i.id === newId);
      return twin ? rest.map(i => i.id === newId ? { ...i, qty: i.qty + row.qty } : i) : [...rest, updated];
    });
  };

  /** Today's visit uses a ticket and the customer buys another one: add a
   *  separate "buy for later" line, leaving the row that redeems today as is. */
  const addPrepaidCopy = (rowId: string) => {
    const baseId = rowId.split("__")[0];
    const bs = branchServices.find(b => b.id === baseId);
    if (!bs) return;
    const prices = getServicePrices(bs, memberActive);
    const id = `${baseId}__prepaid`;
    setCart(prev => prev.some(i => i.id === id)
      ? prev.map(i => i.id === id ? { ...i, qty: i.qty + 1 } : i)
      : [...prev, {
          id, name: bs.service.nameTh, qty: 1, prepaid: { days: null },
          basePrice: prices.basePrice, memberPrice: prices.memberPrice,
          price: memberPriceApplies(memberActive, bs.serviceId) ? prices.memberPrice : prices.basePrice,
        }]);
  };

  const checkout = async () => {
    if (cart.length === 0 || !customerName.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/pos/sale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: activeBranchId,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim() || undefined,
          cheers: cheersPayload(cheerLines, cheerBy),
          commission: commissionPayload(commissionLines, commissionBy),
          items: [
            // One line per cart row carrying its own qty — the receipt needs
            // "2 x ฿250", not the same line twice.
            ...cart.map(i => {
              // Strip any redemption marker suffix from the row id to recover
              // the underlying BranchService.id for the API.
              const baseId = i.id.split("__")[0];
              const isService = !i.isCustom
                && !baseId.startsWith("addon-")
                && !baseId.startsWith("prefill-")
                && !baseId.startsWith("custom-");
              return {
                name:            i.name,
                price:           i.price,
                qty:             i.qty,
                branchServiceId: isService ? baseId : undefined,
                ...(baseId.startsWith("addon-") ? { addonId: baseId.slice("addon-".length) } : {}),
                redeemPackageId: i.redeemPackageId,
                ...(i.prepaid ? { prepaid: i.prepaid } : {}),
                ...(i.isCustom && !i.id.startsWith("prefill-") ? { custom: true } : {}),
              };
            }),
            ...(discountSatang > 0 ? [{ name: "ส่วนลด", price: -discountSatang, qty: 1, branchServiceId: undefined, redeemPackageId: undefined }] : []),
            ...couponSaleLine(coupon, couponSatang),
          ],
          paymentMethod,
          ...(fromBookingId ? { fromBookingId } : {}),
          ...(cartHasMembership && holdMembership ? { holdMembership: true } : {}),
          ...(cartHasHoldable && holdMembership ? { holdPackage: true } : {}),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(typeof d.error === "string" ? d.error : "");
      }
      // Keep the receipt link so the cashier can print or hand over the QR.
      const sale = await res.json().catch(() => null);
      setReceipt(sale?.receipt ?? null);
      setLastCustomerPhone(customerPhone.trim() || null);
      bookingChanged(pathname);
      setDone(true);
      setShowMemberPrompt(!!customerPhone.trim());
      setHoldMembership(false);
      setTimeout(() => {
        setDone(false);
        setShowMemberPrompt(false);
        setCart([]);
        clearCustomer();
        setLastCustomerPhone(null);
      }, 6000);
    } catch (e) {
      setError((e instanceof Error && e.message) || "เกิดข้อผิดพลาด กรุณาลองใหม่");
    } finally {
      setLoading(false);
    }
  };

  // ── Shared service category section renderer ──
  function renderCategory(cat: string) {
    const items = branchServices.filter(bs => bs.service.category === cat);
    if (!items.length) return null;
    return (
      <div key={cat} className="mb-6">
        <div className="flex items-center gap-2 mb-3">
          <div className="h-px flex-1" style={{ backgroundColor: "#D6BCAE" }} />
          <p className="text-xs font-semibold uppercase tracking-widest px-2" style={{ color: "#8B1D24" }}>{cat}</p>
          <div className="h-px flex-1" style={{ backgroundColor: "#D6BCAE" }} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {items.map(bs => {
            const inCart = cart.some(i => i.id === bs.id || i.id.startsWith(`${bs.id}__`));
            const memberPriceNet = getServiceMemberPrice(bs);
            const forMember = memberPriceApplies(memberActive, bs.serviceId);
            const discPrice = forMember ? memberPriceNet : bs.price;
            const hasDiscount = forMember && memberPriceNet < bs.price;
            return (
              <button
                key={bs.id}
                onClick={() => addService(bs)}
                className="text-left p-3 rounded-xl border-2 transition-all hover:border-[#8B1D24]"
                style={{
                  borderColor:     inCart ? "#8B1D24" : "#E8D8CC",
                  backgroundColor: inCart ? "#FFF0E8" : "white",
                }}
              >
                <p className="text-sm font-medium leading-tight" style={{ color: "#3B2A24" }}>
                  {bs.service.nameTh}
                </p>
                <p className="text-xs mt-1" style={{ color: "#A08070" }}>{bs.duration} นาที</p>
                {hasDiscount ? (
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs line-through" style={{ color: "#C4B0A4" }}>{formatPrice(bs.price)}</p>
                    <p className="font-semibold text-sm" style={{ color: "#16a34a" }}>{formatPrice(discPrice)}</p>
                  </div>
                ) : (
                  <p className="font-semibold mt-1" style={{ color: "#8B1D24" }}>{formatPrice(bs.price)}</p>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col">
      {/* Header */}
      <div className="px-6 py-4 flex items-center justify-between bg-white" style={{ borderBottom: "1px solid #E8D8CC" }}>
        <div>
          <p className="text-xs uppercase tracking-widest" style={{ color: "#765D50" }}>POS</p>
          <h1 className="font-medium text-sm" style={{ color: "#3B2A24" }}>ขายหน้าร้าน</h1>
        </div>
        <div className="flex gap-2">
          {branches.map(b => (
            <a
              key={b.id}
              href={`/admin/pos?branchId=${b.id}`}
              className="text-xs px-3 py-1.5 rounded-full transition-colors"
              style={
                b.id === activeBranchId
                  ? { backgroundColor: "#8B1D24", color: "white", border: "1px solid #8B1D24" }
                  : { backgroundColor: "white", color: "#765D50", border: "1px solid #E8D8CC" }
              }
            >
              {b.name.replace("err.day ", "")}
            </a>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── LEFT: Service Menu ── */}
        <div className="flex-1 overflow-y-auto px-6 py-6" style={{ backgroundColor: "#FDF8F3" }}>
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-medium" style={{ color: "#3B2A24" }}>รายการบริการ</h2>
            <button
              onClick={() => setShowCustomForm(v => !v)}
              className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border-2 transition-colors"
              style={{ borderColor: "#8B1D24", color: "#8B1D24" }}
            >
              <PenLine className="w-3.5 h-3.5" />
              เพิ่มรายการพิเศษ
            </button>
          </div>

          {/* Custom item form */}
          {showCustomForm && (
            <div className="mb-6 p-4 rounded-xl border-2" style={{ borderColor: "#8B1D24", backgroundColor: "white" }}>
              <p className="text-sm font-medium mb-3" style={{ color: "#3B2A24" }}>เพิ่มรายการพิเศษ / Add Custom Order</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="ชื่อรายการ"
                  value={customName}
                  onChange={e => setCustomName(e.target.value)}
                  className="flex-1 border rounded-lg px-3 py-2 text-sm outline-none"
                  style={{ borderColor: "#D6BCAE" }}
                />
                <input
                  type="number"
                  placeholder="ราคา (฿)"
                  value={customPrice}
                  onChange={e => setCustomPrice(e.target.value)}
                  className="w-28 border rounded-lg px-3 py-2 text-sm outline-none"
                  style={{ borderColor: "#D6BCAE" }}
                  onKeyDown={e => e.key === "Enter" && addCustom()}
                />
                <button onClick={addCustom} className="px-3 py-2 rounded-lg text-white text-sm" style={{ backgroundColor: "#8B1D24" }}>
                  เพิ่ม
                </button>
                <button onClick={() => setShowCustomForm(false)} className="px-2 py-2 rounded-lg" style={{ color: "#A08070" }}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Categories BEFORE add-ons */}
          {catsBeforeAddons.map(cat => renderCategory(cat))}

          {/* ── Add-Ons section ── */}
          {addons.length > 0 && (
            <div className="mb-6">
              <div className="flex items-center gap-2 mb-3">
                <div className="h-px flex-1" style={{ backgroundColor: "#D6BCAE" }} />
                <p className="text-xs font-semibold uppercase tracking-widest px-2" style={{ color: "#8B1D24" }}>
                  บริการเสริม / Add-Ons
                </p>
                <div className="h-px flex-1" style={{ backgroundColor: "#D6BCAE" }} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {addons.map(addon => {
                  const inCart = cart.some(i => i.id === `addon-${addon.id}`);
                  const addonPct = memberActive ? (memberInfo?.tierDiscountPct ?? 0) : 0;
                  const discPrice = applyDiscount(addon.price, addonPct);
                  const hasDiscount = addonPct > 0 && discPrice < addon.price;
                  return (
                    <button
                      key={addon.id}
                      onClick={() => addAddon(addon)}
                      className="text-left p-3 rounded-xl border-2 transition-all hover:border-[#8B1D24]"
                      style={{
                        borderColor:     inCart ? "#8B1D24" : "#E8D8CC",
                        backgroundColor: inCart ? "#FFF0E8" : "white",
                      }}
                    >
                      <p className="text-sm font-medium leading-tight" style={{ color: "#3B2A24" }}>{addon.nameTh}</p>
                      {addon.name !== addon.nameTh && (
                        <p className="text-xs mt-0.5" style={{ color: "#A08070" }}>{addon.name}</p>
                      )}
                      {hasDiscount ? (
                        <div className="mt-1 flex items-center gap-1.5">
                          <p className="text-xs line-through" style={{ color: "#C4B0A4" }}>{formatPrice(addon.price)}</p>
                          <p className="font-semibold text-sm" style={{ color: "#16a34a" }}>{formatPrice(discPrice)}</p>
                        </div>
                      ) : (
                        <p className="font-semibold mt-1" style={{ color: "#8B1D24" }}>{formatPrice(addon.price)}</p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Categories AFTER add-ons */}
          {catsAfterAddons.map(cat => renderCategory(cat))}
        </div>

        {/* ── RIGHT: Order ── */}
        <div className="w-80 flex flex-col border-l overflow-y-auto" style={{ borderColor: "#E8D8CC", backgroundColor: "white" }}>

          {/* Prefill banner */}
          {fromBookingId && (
            <div className="px-5 pt-4 pb-0">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium"
                style={{ background: "#FFF0E8", color: "#8B1D24", border: "1px solid #E8D8CC" }}>
                📅 เช็คเอาท์จากการจอง — ข้อมูลถูกกรอกอัตโนมัติแล้ว
              </div>
            </div>
          )}

          {/* Customer */}
          <div className="px-5 pt-5 pb-4" style={{ borderBottom: "1px solid #F0E4D8" }}>
            <p className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: "#8B1D24" }}>ลูกค้า</p>
            <CustomerSearch value={customer} onChange={c => { if (c.phone !== customer.phone) setCoupon(null); setCustomer(c); if (!c.id) setMemberInfo(null); }} />
            {customer.id && (
              <div className="mt-2">
                <HeldMembershipCheck customerId={customer.id} onActivated={() => setMemberRefresh(n => n + 1)} />
              </div>
            )}

            {/* Member badge */}
            {memberInfo && (
              <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-xl"
                style={{
                  background: memberInfo.isValid ? "#F0FDF4" : "#FFF8F4",
                  border:     `1px solid ${memberInfo.isValid ? "#86EFAC" : "#E8D8CC"}`,
                }}>
                <Tag className="w-3.5 h-3.5 flex-shrink-0" style={{ color: memberInfo.isValid ? "#16a34a" : "#A08070" }} />
                <p className="text-xs font-semibold" style={{ color: memberInfo.isValid ? "#16a34a" : "#A08070" }}>
                  {memberInfo.isValid
                    ? `${memberInfo.label} — ราคาพิเศษสมาชิก`
                    : `${memberInfo.label} (หมดอายุ / ใช้ครบแล้ว)`}
                </p>
              </div>
            )}

            {/* Active packages banner */}
            {activePackages.map(p => (
              <div key={p.id} className="mt-2 flex items-center gap-2 px-3 py-2 rounded-xl"
                style={{ background: "#EFF6FF", border: "1px solid #BFDBFE" }}>
                <PackageIcon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: "#2563EB" }} />
                <p className="text-xs font-semibold flex-1" style={{ color: "#1E40AF" }}>
                  {p.nameTh} {p.usagesLeft !== null ? `· ยังใช้ได้อีก ${p.usagesLeft} ครั้ง จากทั้งหมด ${p.usageLimit} ครั้ง` : p.sku === MEMBER_EXCEPT_WASH_SKU ? "" : "· ไม่จำกัด"}{isVoucherSku(p.sku) ? " · ซื้อไว้แล้ว ใช้ฟรี" : p.sku === MEMBER_EXCEPT_WASH_SKU ? "" : " · ได้ราคาสมาชิก"}{p.sku === PREPAID_SKU ? ` · ${expiryLabelTh(p.expiresAt)}` : ""}
                </p>
              </div>
            ))}
          </div>

          {/* Cart items — grows with the cart; only the column scrolls. A second
              scroll box in here traps the swipe on the iPad. */}
          <div className="flex-1 shrink-0 basis-auto px-5 py-4">
            <p className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: "#8B1D24" }}>
              รายการ {cart.length > 0 && `(${cart.reduce((s, i) => s + i.qty, 0)})`}
            </p>
            {cart.length === 0 ? (
              <div className="flex flex-col items-center py-8 gap-2" style={{ color: "#D6BCAE" }}>
                <ShoppingBag className="w-8 h-8" />
                <p className="text-sm" style={{ color: "#A08070" }}>ยังไม่มีรายการ</p>
              </div>
            ) : (
              <div className="space-y-2">
                {cart.map(item => (
                  <div key={item.id} className="p-3 rounded-xl" style={{ backgroundColor: item.redeemPackageId ? "#EFF6FF" : item.prepaid ? "#FFFBEB" : "#F9F4F0" }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium leading-tight" style={{ color: "#3B2A24" }}>{item.name}</p>
                        {item.redeemPackageId && (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <PackageIcon className="w-3 h-3" style={{ color: "#2563EB" }} />
                            <p className="text-[10px] font-semibold" style={{ color: "#2563EB" }}>
                              ใช้สิทธิ์ {item.redeemPackageName} — ฟรี
                            </p>
                            <button
                              onClick={() => undoRedemption(item.id)}
                              className="text-[10px] underline ml-1"
                              style={{ color: "#6B5245" }}
                              title="ไม่ใช้สิทธิ์ — คิดราคาปกติ"
                            >
                              ไม่ใช้สิทธิ์
                            </button>
                          </div>
                        )}
                        {(() => {
                          const bs = branchServices.find(b => b.id === item.id.split("__")[0]);
                          if (!bs || item.isCustom || !canSellForLater(bs.serviceId, bs.service.category)) return null;
                          if (item.redeemPackageId) return <BuyAgainButton onClick={() => addPrepaidCopy(item.id)} />;
                          return (
                            <PrepaidToggle value={item.prepaid} onChange={v => setPrepaid(item.id, v)}
                              blockedReason={!item.prepaid && !customerPhone.trim() ? "เลือกลูกค้าก่อน" : undefined} />
                          );
                        })()}
                      </div>
                      <button onClick={() => removeItem(item.id)} style={{ color: "#C4B0A4" }}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center gap-2">
                        <button onClick={() => updateQty(item.id, -1)}
                          className="w-6 h-6 rounded-full flex items-center justify-center"
                          style={{ backgroundColor: "#E8D8CC" }}>
                          <Minus className="w-3 h-3" style={{ color: "#6B5245" }} />
                        </button>
                        <span className="text-sm font-medium w-5 text-center" style={{ color: "#3B2A24" }}>{item.qty}</span>
                        <button onClick={() => updateQty(item.id, 1)}
                          className="w-6 h-6 rounded-full flex items-center justify-center"
                          style={{ backgroundColor: "#E8D8CC" }}>
                          <Plus className="w-3 h-3" style={{ color: "#6B5245" }} />
                        </button>
                      </div>
                      <div className="text-right">
                        {!item.isCustom && item.price < item.basePrice && (
                          <p className="text-xs line-through leading-none" style={{ color: "#C4B0A4" }}>
                            {formatPrice(item.basePrice * item.qty)}
                          </p>
                        )}
                        <p className="font-semibold text-sm" style={{ color: item.price < item.basePrice ? "#16a34a" : "#8B1D24" }}>
                          {formatPrice(item.price * item.qty)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Total + Checkout */}
          <div className="px-5 py-5" style={{ borderTop: "1px solid #F0E4D8" }}>
            {/* Savings — split between package redemption and member discount */}
            {(() => {
              const packageSavings = cart
                .filter(i => i.redeemPackageId)
                .reduce((s, i) => s + i.basePrice * i.qty, 0);
              const memberSavings = cart
                .filter(i => !i.redeemPackageId && !i.isCustom && i.price < i.basePrice)
                .reduce((s, i) => s + (i.basePrice - i.price) * i.qty, 0);
              return (
                <>
                  {packageSavings > 0 && (
                    <div className="flex justify-between text-xs mb-1.5" style={{ color: "#2563EB" }}>
                      <span>ใช้สิทธิ์แพ็กเกจ</span>
                      <span>-{formatPrice(packageSavings)}</span>
                    </div>
                  )}
                  {memberSavings > 0 && (
                    <div className="flex justify-between text-xs mb-1.5" style={{ color: "#16a34a" }}>
                      <span>ส่วนลดสมาชิก</span>
                      <span>-{formatPrice(memberSavings)}</span>
                    </div>
                  )}
                </>
              );
            })()}
            <CheerPicker lines={cheerLines} staff={staff} value={cheerBy} onChange={setCheerBy} />
            <CommissionPicker lines={commissionLines} staff={staff} primaryStaffId={prefillBooking?.staffId ?? null}
              handSetSatang={prefillBooking?.commission?.handSetSatang ?? null} value={commissionBy} onChange={setCommissionBy} />
            {/* Manual discount */}
            <div className="flex items-center gap-2 mb-3 rounded-xl px-3 py-2" style={{ border: "1px solid #D6BCAE", background: "white" }}>
              <span className="text-xs" style={{ color: "#A08070" }}>ส่วนลด</span>
              <DiscountAmountInput
                baseSatang={subtotal}
                valueBaht={discountBaht}
                onChange={setDiscountBaht}
                className="flex-1 min-w-0 text-sm outline-none bg-transparent"
                style={{ color: "#3B2A24" }}
              />
              {discountBaht > 0 && (
                <button onClick={() => setDiscountBaht(0)} className="text-xs" style={{ color: "#A08070" }}>ล้าง</button>
              )}
            </div>
            {discountSatang > 0 && (
              <div className="flex justify-between text-xs mb-1.5" style={{ color: "#16a34a" }}>
                <span>ส่วนลดที่กรอก</span>
                <span>-{formatPrice(discountSatang)}</span>
              </div>
            )}
            <div className="mb-3">
              <CouponPicker phone={customer.id ? customerPhone : ""} lines={couponLines} value={coupon} onChange={setCoupon}
                autoCode={customer.id === prefillBooking?.customer.id ? prefillBooking?.couponCode : null} />
            </div>
            {couponSatang > 0 && (
              <div className="flex justify-between text-xs mb-1.5" style={{ color: "#C2410C" }}>
                <span>คูปอง {coupon?.campaign.name}</span>
                <span>-{formatPrice(couponSatang)}</span>
              </div>
            )}
            {/* Pay-now / activate-later toggle — only when a membership is in the cart */}
            {(cartHasMembership || cartHasHoldable) && (
              <button
                type="button"
                onClick={() => setHoldMembership(v => !v)}
                className="w-full flex items-start gap-3 rounded-xl px-3 py-2.5 mb-3 text-left"
                style={{
                  border: `1.5px solid ${holdMembership ? "#166534" : "#D6BCAE"}`,
                  background: holdMembership ? "#F0FDF4" : "white",
                }}
              >
                <div
                  className="w-5 h-5 rounded-md flex-shrink-0 flex items-center justify-center mt-0.5"
                  style={{ background: holdMembership ? "#166534" : "white", border: `1.5px solid ${holdMembership ? "#166534" : "#D6BCAE"}` }}
                >
                  {holdMembership && <Check size={13} color="white" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold" style={{ color: holdMembership ? "#166534" : "#3B2A24" }}>
                    รับเงินก่อน เปิดใช้งานภายหลัง
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: "#A08070" }}>
                    เก็บเงินวันนี้ แต่ยังไม่เริ่มนับวันและยังไม่ตัดครั้ง — กดเปิดใช้งานตอนลูกค้ามาใช้ครั้งแรก
                  </p>
                </div>
              </button>
            )}
            <div className="flex justify-between items-center mb-4">
              <span className="font-medium" style={{ color: "#5C4A42" }}>ยอดรวมทั้งหมด</span>
              <span className="font-bold text-2xl" style={{ color: "#8B1D24" }}>{formatPrice(total)}</span>
            </div>

            {error && <p className="text-red-500 text-xs mb-2">{error}</p>}

            {done ? (
              <div className="space-y-2">
                <div className="flex items-center justify-center gap-2 py-3 rounded-xl text-white text-sm font-medium" style={{ backgroundColor: "#22c55e" }}>
                  <Check className="w-4 h-4" /> บันทึกเรียบร้อย!
                </div>
                {receipt && (
                  <>
                    <ShopPrintButton
                      receiptNumber={receipt.number}
                      className="w-full py-2.5 rounded-xl text-sm font-medium text-white"
                      style={{ background: "#3B2A24" }}
                    />
                    <a
                      href={receipt.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium border"
                      style={{ borderColor: "#D6BCAE", color: "#3B2A24", background: "white" }}
                    >
                      <ReceiptText className="w-4 h-4" /> ดูใบเสร็จ {receipt.number}
                    </a>
                  </>
                )}
                {showMemberPrompt && lastCustomerPhone && (
                  <a
                    href={`/admin/customers?phone=${encodeURIComponent(lastCustomerPhone)}`}
                    className="flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium border-2"
                    style={{ borderColor: "#8B1D24", color: "#8B1D24", background: "white" }}
                  >
                    <CreditCard className="w-4 h-4" /> ลงทะเบียนสมาชิก
                  </a>
                )}
              </div>
            ) : (
              <>
                {/* Payment method — printed on the receipt. */}
                <div className="flex gap-1.5 mb-2">
                  {["เงินสด", "โอน", "บัตร"].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className="flex-1 py-2 rounded-xl text-xs font-medium transition-colors"
                      style={paymentMethod === m
                        ? { background: "#8B1D24", color: "#fff" }
                        : { background: "#fff", color: "#5C4A42", border: "1.5px solid #E8D8CC" }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <button
                  onClick={checkout}
                  disabled={loading || cart.length === 0 || !customerName.trim()}
                  className="w-full py-3 rounded-xl text-white font-medium text-base transition-opacity disabled:opacity-40"
                  style={{ backgroundColor: "#8B1D24" }}
                >
                  {loading ? "กำลังบันทึก..." : "ชำระเงิน / Checkout"}
                </button>
              </>
            )}
            <p className="text-xs text-center mt-2" style={{ color: "#A08070" }}>
              {cart.length === 0 ? "เพิ่มรายการก่อนชำระเงิน" : !customerName.trim() ? "กรุณาระบุชื่อลูกค้า" : `${cart.reduce((s, i) => s + i.qty, 0)} รายการ`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
