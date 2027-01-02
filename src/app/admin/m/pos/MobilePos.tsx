"use client";

import { MEMBER_EXCEPT_WASH_SKU, memberPriceApplies, readMemberPricing, type MemberPricing } from "@/lib/member-scope";
import { HeldMembershipCheck } from "@/components/admin/HeldMembershipBanner";
import CheerPicker, { cheersPayload, type CheerLine } from "@/components/CheerPicker";
import CommissionPicker, { commissionPayload, commissionRows, NO_PICKS, type CommissionPicks } from "@/components/CommissionPicker";
import DiscountAmountInput from "@/components/DiscountAmountInput";
import CouponPicker, { couponDiscount, couponSaleLine, type PosCoupon } from "@/components/CouponPicker";
import type { CouponLine } from "@/lib/coupon-rules";
import { useState, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { bookingChanged } from "@/components/admin/RefreshAfterChange";
import {
  ArrowLeft, ShoppingBag, Plus, Minus, X, Check, Loader2, Tag,
  Sparkles, ChevronDown, AlertCircle, ReceiptText, PenLine,
} from "lucide-react";
import CustomerSearch, { type CustomerValue } from "@/components/CustomerSearch";
import ShopPrintButton from "@/components/ShopPrintButton";
import { getPromotionServicePrice } from "@/lib/promotions";
import { isVoucherSku, canSellForLater, expiryLabelTh, PREPAID_SKU } from "@/lib/voucher-skus";
import PrepaidToggle, { BuyAgainButton, type PrepaidChoice } from "@/components/PrepaidToggle";

interface Branch { id: string; name: string; }

interface SlimService {
  id:                    string;
  nameTh:                string;
  category:              string;
  memberPrice:           number | null;
  memberDiscountPercent: number;
  /** ค่าเชียร์ per unit (satang); 0 = none. */
  cheerSatang?: number;
  /** ค่าคอม per unit (satang); 0 = none. */
  commissionSatang?: number;
}

interface BS {
  id:        string;
  branchId:  string;
  serviceId: string;
  price:     number;
  duration:  number;
  isActive:  boolean;
  service:   SlimService;
}

interface ServiceAddon {
  id:     string;
  commissionSatang?: number;
  nameTh: string;
  price:  number;
}

interface CartItem {
  id:                 string;
  name:               string;
  basePrice:          number;
  price:              number;
  qty:                number;
  memberPrice:        number;
  isCustom?:          boolean;
  redeemPackageId?:   string;
  redeemPackageName?: string;
  /** Per-item manual discount in baht (not satang). */
  itemDiscountBaht?:  number;
  /** "ซื้อไว้ใช้ภายหลัง" — sold now as a prepaid ticket, not used today. */
  prepaid?:           PrepaidChoice;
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

interface MemberInfo {
  label:           string;
  isValid:         boolean;
  tierDiscountPct: number;
}

interface PrefillBooking {
  id:          string;
  branchId:    string;
  customer:    { id: string; name: string; phone: string };
  serviceId:   string;
  serviceName: string;
  totalPrice:  number;
  /** Server-resolved membership flag — price correct from first render. */
  isMember:    MemberPricing;
  /** Add-ons already attached to the booking (snapshot prices). */
  addons:      { addonId: string; name: string; price: number }[];
  /** Booked with this coupon code — the coupon is applied below, not as a manual discount. */
  couponCode?: string | null;
  staffId?: string | null;
  commission?: { handSetSatang: number | null };
}

interface Props {
  branches:               Branch[];
  activeBranchId:         string;
  branchServices:         BS[];
  addons:                 ServiceAddon[];
  prefillBooking?:        PrefillBooking | null;
  /** Server-preloaded packages for the prefill customer — eliminates the useEffect race */
  initialActivePackages?: ActivePackage[];
  /** Branch staff, for picking who earns ค่าเชียร์. */
  staff?: { id: string; name: string }[];
}

const PRIMARY = "#8B1D24";
const TEXT    = "#3B2A24";
const MUTED   = "#A08070";
const BORDER  = "#E8D8CC";

const CAT_ORDER = ["Membership", "บริการทั่วไป", "แพ็กเกจ", "PJOLI Treatment", "Davines Spa", "ย้อมผม Milbon Ordeve", "ย้อมผม NIGAO", "สินค้า"];

function formatPrice(satang: number) {
  return `฿${(satang / 100).toLocaleString()}`;
}

function applyDiscount(basePrice: number, pct: number): number {
  if (!pct) return basePrice;
  return Math.round(basePrice * (1 - pct / 100));
}

function getServiceMemberPrice(bs: BS): number {
  if (bs.service.memberPrice != null && bs.service.memberPrice > 0) return bs.service.memberPrice;
  return applyDiscount(bs.price, bs.service.memberDiscountPercent ?? 0);
}

function getServicePrices(bs: BS, isMember: MemberPricing) {
  const promo = getPromotionServicePrice(bs.serviceId, new Date(), isMember);
  const basePromo = getPromotionServicePrice(bs.serviceId, new Date(), false);
  return {
    basePrice: basePromo ?? bs.price,
    memberPrice: promo ?? getServiceMemberPrice(bs),
  };
}

export default function MobilePos({ branches, activeBranchId, branchServices, addons, prefillBooking, initialActivePackages, staff = [] }: Props) {
  const router = useRouter();
  const [cheerBy, setCheerBy] = useState<Record<string, string>>({});
  const [commissionBy, setCommissionBy] = useState<CommissionPicks>(NO_PICKS);
  const [coupon, setCoupon] = useState<PosCoupon | null>(null);
  const [customer, setCustomer] = useState<CustomerValue>(() => {
    if (prefillBooking) {
      return { id: prefillBooking.customer.id, name: prefillBooking.customer.name, phone: prefillBooking.customer.phone };
    }
    return { id: null, name: "", phone: "" };
  });
  const [memberInfo,     setMemberInfo]     = useState<MemberInfo | null>(null);
  const [memberRefresh, setMemberRefresh] = useState(0);
  const [activePackages, setActivePackages] = useState<ActivePackage[]>(() => initialActivePackages ?? []);
  const [hasMemberPricing, setHasMemberPricing] = useState<MemberPricing>(() => prefillBooking?.isMember ?? false);
  const [cart,           setCart]           = useState<CartItem[]>(() => {
    if (!prefillBooking) return [];

    const items: CartItem[] = [];
    const initPkgs = initialActivePackages ?? [];

    // Helper: pick the best package from the preloaded list for a given serviceId
    function pickInitialPkg(serviceId: string): ActivePackage | null {
      return initPkgs
        .filter(p => p.coversServiceIds.includes(serviceId))
        .filter(p => p.usageLimit === 0 || (p.usagesLeft ?? 0) > 0)
        .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime())[0] ?? null;
    }

    // ── Main service ────────────────────────────────────────────────
    const bs = branchServices.find(s => s.serviceId === prefillBooking.serviceId);
    if (bs) {
      const mPrice = getServiceMemberPrice(bs);
      const pkg    = pickInitialPkg(bs.serviceId);
      // Package coverage wins; any active package also unlocks member pricing
      // for services that are not redeemed from the package.
      items.push({
        id:                pkg ? `${bs.id}__pkg-${pkg.id}-0` : bs.id,
        name:              bs.service.nameTh,
        basePrice:         bs.price,
        price:             pkg ? 0 : (memberPriceApplies(prefillBooking.isMember, bs.serviceId) ? mPrice : bs.price),
        qty:               1,
        memberPrice:       mPrice,
        redeemPackageId:   pkg?.id,
        redeemPackageName: pkg?.nameTh,
      });
    } else {
      // Fallback: service not in branch catalogue (shouldn't normally happen)
      items.push({
        id:          `prefill-${prefillBooking.id}`,
        name:        prefillBooking.serviceName,
        basePrice:   prefillBooking.totalPrice,
        price:       prefillBooking.totalPrice,
        qty:         1,
        memberPrice: prefillBooking.totalPrice,
        isCustom:    true,
      });
    }

    // ── Add-ons from the booking ─────────────────────────────────────
    // Snapshot prices already reflect any member discount applied at booking time.
    for (const a of prefillBooking.addons) {
      items.push({
        id:          `addon-${a.addonId}`,
        name:        a.name,
        basePrice:   a.price,
        price:       a.price,
        qty:         1,
        memberPrice: a.price, // snapshot is authoritative; re-pricing effect won't change it
      });
    }

    return items;
  });
  const [fromBookingId] = useState<string | null>(prefillBooking?.id ?? null);
  const [showCart,       setShowCart]       = useState(prefillBooking != null);
  const [showBranchPicker, setShowBranchPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error,      setError]      = useState("");
  const pathname = usePathname();
  const [done,       setDone]       = useState(false);
  // Printed on the receipt; cash is the counter default.
  const [paymentMethod, setPaymentMethod] = useState("เงินสด");
  // Receipt issued by the last sale — drives the print link on the done screen.
  const [receipt, setReceipt] = useState<{ number: string; url: string } | null>(null);
  // When prefilled from a booking, carry over any discount the booking already had:
  //   booking.totalPrice is post-discount, while the cart re-prices from the catalog
  //   (bs.price / member price). The difference is the implicit bill-level discount.
  const [discountBaht, setDiscountBaht] = useState<number>(() => {
    // A code booking's lower total is the coupon, which CouponPicker applies itself.
    if (!prefillBooking || prefillBooking.couponCode) return 0;
    const bs      = branchServices.find(s => s.serviceId === prefillBooking.serviceId);
    const initPkgs = initialActivePackages ?? [];
    const hasPkg   = initPkgs.some(p => p.coversServiceIds.includes(prefillBooking.serviceId) && (p.usageLimit === 0 || (p.usagesLeft ?? 0) > 0));
    const servicePrice = hasPkg ? 0 : bs
      ? (memberPriceApplies(prefillBooking.isMember, bs.serviceId) ? getServiceMemberPrice(bs) : bs.price)
      : prefillBooking.totalPrice;
    const addonsTotal = prefillBooking.addons.reduce((s, a) => s + a.price, 0);
    const implied = (servicePrice + addonsTotal) - prefillBooking.totalPrice;
    return implied > 0 ? implied / 100 : 0;
  });
  const [discountingItemId, setDiscountingItemId] = useState<string | null>(null);
  // บริการพิเศษ — a one-off service typed in at the till (name + price).
  const [customOpen,  setCustomOpen]  = useState(false);
  const [customName,  setCustomName]  = useState("");
  const [customPrice, setCustomPrice] = useState("");

  const activeBranch = branches.find(b => b.id === activeBranchId);

  // Fetch membership when customer is selected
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
        if (data?.membership) {
          const m = data.membership;
          const today = new Date(); today.setUTCHours(0, 0, 0, 0);
          const expired = m.expiresAt && new Date(m.expiresAt) < today;
          const usedUp  = m.usagesAllowed > 0 && m.usagesUsed >= m.usagesAllowed;
          const valid   = !expired && !usedUp && !m.pendingActivation;
          setMemberInfo({
            label:           m.label ?? "สมาชิก",
            isValid:         valid,
            tierDiscountPct: m.tier?.discountPercent ?? 0,
          });
        } else {
          setMemberInfo(null);
        }
        setActivePackages(Array.isArray(data?.packages) ? data.packages : []);
      })
      .catch(() => { setMemberInfo(null); setActivePackages([]); setHasMemberPricing(false); });
  // memberRefresh: re-read membership after a held one is activated here.
  }, [customer.id, customer.phone, memberRefresh]);

  // When packages load (after customer selection), retroactively apply package
  // redemption to any matching cart items that were added before packages loaded.
  // This handles the walk-in path where the staff adds a service then selects customer.
  useEffect(() => {
    if (activePackages.length === 0) return;
    setCart(prev => {
      let changed = false;
      const next = prev.map(item => {
        if (item.redeemPackageId || item.isCustom || item.id.startsWith("addon-")) return item;
        // Find the branchService for this cart item
        const bs = branchServices.find(s => s.id === item.id);
        if (!bs) return item;
        const pkg = activePackages
          .filter(p => p.coversServiceIds.includes(bs.serviceId))
          .filter(p => {
            if (p.usageLimit === 0) return true;
            const claimedHere = prev.filter(c => c.redeemPackageId === p.id).length;
            return (p.usagesLeft ?? 0) - claimedHere > 0;
          })
          .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime())[0] ?? null;
        if (!pkg) return item;
        changed = true;
        return {
          ...item,
          id:                `${bs.id}__pkg-${pkg.id}-${prev.indexOf(item)}`,
          price:             0,
          redeemPackageId:   pkg.id,
          redeemPackageName: pkg.nameTh,
        };
      });
      return changed ? next : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePackages]);

  // Which branchService row corresponds to the membership SKU
  const MEMBERSHIP_SKU = "svc-membership-30d";
  const membershipBsId = useMemo(
    () => branchServices.find(bs => bs.serviceId === MEMBERSHIP_SKU)?.id ?? null,
    [branchServices],
  );
  // True when the cart itself contains a membership purchase (even before the customer
  // has an existing membership record), so we can apply member prices immediately.
  const cartHasMembership = useMemo(
    () => membershipBsId != null && cart.some(i => i.id === membershipBsId),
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
  // "Pay now, activate later": collect the ฿990 but park the membership as
  // pending. While holding, the paying visit gets NO member pricing (the
  // membership isn't active yet), so it must not count toward memberActive.
  const [holdMembership, setHoldMembership] = useState(false);
  const memberActive: MemberPricing = (cartHasMembership && !holdMembership) || hasMemberPricing;
  /** Member price for this cart row? The except-wash package leaves สระไดร์ at list price. */
  const rowIsMember = (item: { id: string }) =>
    memberPriceApplies(memberActive, branchServices.find(b => b.id === item.id.split("__")[0])?.serviceId);

  // Re-price cart whenever member-active status changes — an existing member
  // selected/deselected, a membership added to the cart, or the "hold" toggle
  // flipped (holding removes the member price from the paying visit).
  useEffect(() => {
    setCart(prev => prev.map(item => {
      if (item.isCustom) return item;
      if (item.redeemPackageId) return item;
      return { ...item, price: rowIsMember(item) ? item.memberPrice : item.basePrice };
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberActive]);

  // Pick the most-eligible package for a service
  function pickPackageFor(bs: BS, currentCart: CartItem[]): ActivePackage | null {
    const candidates = activePackages
      .filter(p => p.coversServiceIds.includes(bs.serviceId))
      .filter(p => {
        if (p.usageLimit === 0) return true;
        const claimedHere = currentCart.filter(c => c.redeemPackageId === p.id).length;
        const remaining = (p.usagesLeft ?? 0) - claimedHere;
        return remaining > 0;
      })
      .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
    return candidates[0] ?? null;
  }

  const addService = (bs: BS) => {
    const prices = getServicePrices(bs, memberActive);
    const isMembershipItem = bs.serviceId === MEMBERSHIP_SKU;
    setCart(prev => {
      const pkg = pickPackageFor(bs, prev);
      const rowId = pkg ? `${bs.id}__pkg-${pkg.id}-${prev.length}` : bs.id;
      if (!pkg) {
        const existing = prev.find(i => i.id === bs.id && !i.redeemPackageId);
        if (existing) return prev.map(i => i.id === bs.id && !i.redeemPackageId ? { ...i, qty: i.qty + 1 } : i);
      }
      const newItem: CartItem = {
        id:                rowId,
        name:              bs.service.nameTh,
        basePrice:         prices.basePrice,
        price:             pkg ? 0 : (memberPriceApplies(memberActive, bs.serviceId) ? prices.memberPrice : prices.basePrice),
        qty:               1,
        memberPrice:       prices.memberPrice,
        redeemPackageId:   pkg?.id,
        redeemPackageName: pkg?.nameTh,
      };
      const newCart = [...prev, newItem];
      // When adding a membership to the cart for a non-member, immediately
      // apply member pricing to all other service items already in the cart.
      if (isMembershipItem && !(memberInfo?.isValid)) {
        return newCart.map(item => {
          if (item.id === rowId) return item;           // membership itself — unchanged
          if (item.isCustom || item.redeemPackageId) return item;
          return { ...item, price: item.memberPrice };
        });
      }
      return newCart;
    });
    setShowCart(true);
  };

  /**
   * Off-menu service with a hand-entered name and price. Sent without a
   * branchServiceId, so the sale records it as a service line at exactly this
   * price — member pricing and packages never touch it.
   */
  const customPriceSatang = Math.round(parseFloat(customPrice) * 100);
  const customValid = customName.trim().length > 0 && Number.isFinite(customPriceSatang) && customPriceSatang > 0;
  const addCustom = () => {
    if (!customValid) return;
    setCart(prev => [...prev, {
      id:          `custom-${Date.now()}`,
      name:        customName.trim(),
      basePrice:   customPriceSatang,
      price:       customPriceSatang,
      qty:         1,
      memberPrice: customPriceSatang,
      isCustom:    true,
    }]);
    setCustomName("");
    setCustomPrice("");
    setCustomOpen(false);
    setShowCart(true);
  };

  const addAddon = (addon: ServiceAddon) => {
    const aid = `addon-${addon.id}`;
    const addonPct = memberInfo?.tierDiscountPct ?? 0;
    const addonMemberPrice = applyDiscount(addon.price, addonPct);
    setCart(prev => {
      const existing = prev.find(i => i.id === aid);
      if (existing) return prev.map(i => i.id === aid ? { ...i, qty: i.qty + 1 } : i);
      return [...prev, {
        id:          aid,
        name:        addon.nameTh,
        basePrice:   addon.price,
        price:       memberActive ? addonMemberPrice : addon.price,
        qty:         1,
        memberPrice: addonMemberPrice,
      }];
    });
  };

  const updateQty = (id: string, delta: number) => {
    setCart(prev =>
      prev.map(i => i.id === id ? { ...i, qty: i.qty + delta } : i).filter(i => i.qty > 0)
    );
  };

  const removeItem = (id: string) => setCart(prev => {
    const filtered = prev.filter(i => i.id !== id);
    // When removing the membership item from a non-member's cart, revert to base prices
    if (id === membershipBsId && !(memberInfo?.isValid)) {
      return filtered.map(item => {
        if (item.isCustom || item.redeemPackageId) return item;
        return { ...item, price: item.basePrice };
      });
    }
    return filtered;
  });

  const setItemDiscount = (id: string, baht: number) =>
    setCart(prev => prev.map(i => i.id === id ? { ...i, itemDiscountBaht: baht } : i));

  // Group services by category
  const grouped = useMemo(() => {
    const m = new Map<string, BS[]>();
    for (const bs of branchServices) {
      const cat = bs.service.category;
      if (!m.has(cat)) m.set(cat, []);
      m.get(cat)!.push(bs);
    }
    return CAT_ORDER
      .filter(c => m.has(c))
      .map(c => ({ category: c, services: m.get(c)! }))
      .concat(
        Array.from(m.keys())
          .filter(c => !CAT_ORDER.includes(c))
          .map(c => ({ category: c, services: m.get(c)! }))
      );
  }, [branchServices]);

  const subtotal = cart.reduce((s, i) => {
    const raw  = i.price * i.qty;
    const disc = Math.min(raw, Math.round((i.itemDiscountBaht ?? 0) * 100));
    return s + raw - disc;
  }, 0);
  const discountSatang = Math.min(subtotal, Math.round(discountBaht * 100));
  // Cart rows that earn ค่าคอม, and who did each.
  const commissionLines = commissionRows(cart, branchServices, addons);
  // Cart lines whose service pays ค่าเชียร์ (Davines Spa, PJOLI…).
  const cheerLines: CheerLine[] = cart.flatMap(i => {
    // Cheer for a prepaid ticket was earned when it was sold, not when it's used.
    if (i.redeemPackageId && activePackages.find(p => p.id === i.redeemPackageId)?.sku === PREPAID_SKU) return [];
    const bs = branchServices.find(b => b.id === i.id.split("__")[0]);
    const rate = bs?.service.cheerSatang ?? 0;
    return bs && rate > 0 ? [{ key: i.id, branchServiceId: bs.id, name: i.name, qty: i.qty, cheerSatang: rate }] : [];
  });
  // Coupons price off each row's own price (before manual discounts), same as the server.
  const couponLines: CouponLine[] = cart.map(i => {
    const bs = branchServices.find(b => b.id === i.id.split("__")[0]);
    return { serviceId: bs?.serviceId ?? null, category: bs?.service.category ?? null, amountSatang: i.price * i.qty };
  });
  const couponSatang = Math.min(couponDiscount(coupon, couponLines)?.discountSatang ?? 0, Math.max(0, subtotal - discountSatang));
  const total      = Math.max(0, subtotal - discountSatang - couponSatang);
  const cartCount  = cart.reduce((s, i) => s + i.qty, 0);

  const switchBranch = (id: string) => {
    setShowBranchPicker(false);
    router.replace(`/admin/m/pos?branchId=${id}`);
    router.refresh();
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
    if (cart.length === 0) return;
    if (!customer.name.trim()) {
      setError("กรุณาเลือกหรือเพิ่มลูกค้า");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      // One line per cart row carrying its own qty — the receipt needs
      // "2 x ฿250" rather than the same line repeated twice.
      const items = cart.map(i => {
        const isService = !i.isCustom && !i.id.startsWith("addon-");
        return {
          name:            i.name,
          price:           i.price,
          qty:             i.qty,
          branchServiceId: isService ? i.id.split("__")[0] : undefined,
          ...(i.id.startsWith("addon-") ? { addonId: i.id.slice("addon-".length) } : {}),
          redeemPackageId: i.redeemPackageId,
          ...(i.prepaid ? { prepaid: i.prepaid } : {}),
          ...(i.isCustom && !i.id.startsWith("prefill-") ? { custom: true } : {}),
        };
      });
      // Per-item discounts as negative line items
      for (const item of cart) {
        if ((item.itemDiscountBaht ?? 0) > 0) {
          const raw      = item.price * item.qty;
          const discSat  = Math.min(raw, Math.round(item.itemDiscountBaht! * 100));
          items.push({ name: `ส่วนลด (${item.name})`, price: -discSat, qty: 1, branchServiceId: undefined, redeemPackageId: undefined });
        }
      }
      // Bill-level discount
      if (discountSatang > 0) {
        items.push({ name: `ส่วนลดทั้งบิล`, price: -discountSatang, qty: 1, branchServiceId: undefined, redeemPackageId: undefined });
      }
      const couponItems = couponSaleLine(coupon, couponSatang);
      const res = await fetch("/api/pos/sale", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          branchId:      activeBranchId,
          customerName:  customer.name.trim(),
          customerPhone: customer.phone.trim() || undefined,
          items: [...items, ...couponItems],
          paymentMethod,
          cheers: cheersPayload(cheerLines, cheerBy),
          commission: commissionPayload(commissionLines, commissionBy),
          ...(fromBookingId ? { fromBookingId } : {}),
          ...(cartHasMembership && holdMembership ? { holdMembership: true } : {}),
          ...(cartHasHoldable && holdMembership ? { holdPackage: true } : {}),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "เช็คเอาท์ไม่สำเร็จ");
        setSubmitting(false);
        return;
      }
      const sale = await res.json().catch(() => null);
      setReceipt(sale?.receipt ?? null);
      bookingChanged(pathname);
      setDone(true);
      // The done screen now offers a receipt link, so it stays put until staff
      // dismiss it — auto-resetting after 1.5s would yank the link away.
    } catch {
      setError("เกิดข้อผิดพลาด กรุณาลองใหม่");
      setSubmitting(false);
    }
  };

  if (done) {
    const finish = () => {
      if (fromBookingId) {
        router.replace("/admin/m");
        router.refresh();
        return;
      }
      setDone(false);
      setReceipt(null);
      setCart([]);
      setCustomer({ id: null, name: "", phone: "" });
      setCoupon(null);
      setHoldMembership(false);
      setShowCart(false);
      setSubmitting(false);
      router.refresh();
    };

    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="text-center w-full max-w-xs">
          <div className="w-20 h-20 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: "#F0FDF4" }}>
            <Check size={40} style={{ color: "#16a34a" }} />
          </div>
          <p className="text-lg font-semibold" style={{ color: TEXT }}>ขายสำเร็จ</p>
          <p className="text-sm mt-1" style={{ color: MUTED }}>ยอดรวม {formatPrice(total)}</p>

          {receipt && (
            <div className="mt-5">
              {/* One tap → the branch's receipt printer. */}
              <ShopPrintButton
                receiptNumber={receipt.number}
                className="w-full py-3 rounded-2xl text-sm font-medium text-white"
                style={{ background: PRIMARY }}
              />
              {/* Same tab (not target="_blank") — this is a mobile PWA with no tab
                  bar, so a new tab has no visible way back. A real history entry
                  here means the receipt page's own back button works. */}
              <a
                href={receipt.url}
                className="mt-2 flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-medium"
                style={{ border: `1px solid ${BORDER}`, color: TEXT }}
              >
                <ReceiptText size={16} /> ดูใบเสร็จ {receipt.number}
              </a>
            </div>
          )}

          <button
            type="button"
            onClick={finish}
            className="mt-2 w-full py-3 rounded-2xl text-sm font-medium"
            style={{ border: `1px solid ${BORDER}`, color: TEXT }}
          >
            เสร็จสิ้น
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="pb-32" style={{ background: "#FDF7F2", minHeight: "100vh" }}>
      {/* Top bar */}
      <header className="sticky top-0 z-20 bg-white" style={{ borderBottom: `1px solid ${BORDER}` }}>
        <div className="px-4 py-3 flex items-center gap-2">
          <button onClick={() => router.push("/admin/m")} className="w-9 h-9 rounded-full flex items-center justify-center" style={{ color: TEXT }}>
            <ArrowLeft size={18} />
          </button>
          <h1 className="text-base font-medium flex-1" style={{ color: TEXT }}>POS</h1>
          <button
            onClick={() => setShowBranchPicker(true)}
            className="flex items-center gap-1 px-3 h-9 rounded-full text-xs font-medium"
            style={{ border: `1px solid ${BORDER}`, color: TEXT }}
          >
            <span className="truncate max-w-[140px]">{activeBranch?.name ?? "เลือกสาขา"}</span>
            <ChevronDown size={14} />
          </button>
        </div>
      </header>

      {/* From-booking banner */}
      {fromBookingId && (
        <div className="mx-4 mt-3 rounded-xl px-3 py-2 text-xs font-medium" style={{ background: "#FFF8F4", border: `1px solid ${BORDER}`, color: TEXT }}>
          📅 เช็คเอาท์จากการจอง — ข้อมูลถูกกรอกอัตโนมัติแล้ว
        </div>
      )}

      {/* Customer card */}
      <section className="px-4 py-3">
        <p className="text-xs mb-2 font-medium" style={{ color: MUTED }}>ลูกค้า</p>
        <CustomerSearch value={customer} onChange={c => { if (c.phone !== customer.phone) setCoupon(null); setCustomer(c); }} />
            {customer.id && (
              <div className="mt-2">
                <HeldMembershipCheck customerId={customer.id} onActivated={() => setMemberRefresh(n => n + 1)} />
              </div>
            )}
        {/* Existing-member badge */}
        {memberInfo && (
          <div
            className="mt-2 rounded-xl px-3 py-2 flex items-center gap-2"
            style={{
              background: memberInfo.isValid ? "#F0FDF4" : "#FFF8F4",
              border:     `1px solid ${memberInfo.isValid ? "#86EFAC" : BORDER}`,
            }}
          >
            <Tag size={14} style={{ color: memberInfo.isValid ? "#16a34a" : MUTED }} />
            <p className="text-xs font-semibold" style={{ color: memberInfo.isValid ? "#16a34a" : MUTED }}>
              {memberInfo.isValid ? `${memberInfo.label} — ราคาพิเศษสมาชิก` : `${memberInfo.label} (หมดอายุ / ใช้ครบ)`}
            </p>
          </div>
        )}
        {/* Banner when membership is being purchased in this bill (non-member).
            Suppressed while "hold" is on — member pricing doesn't apply then. */}
        {cartHasMembership && !(memberInfo?.isValid) && !holdMembership && (
          <div
            className="mt-2 rounded-xl px-3 py-2 flex items-center gap-2"
            style={{ background: "#F0FDF4", border: "1px solid #86EFAC" }}
          >
            <Sparkles size={14} style={{ color: "#16a34a" }} />
            <p className="text-xs font-semibold" style={{ color: "#16a34a" }}>
              ซื้อสมาชิกในบิลนี้ — ราคาสมาชิกใช้ได้ทันที ✓
            </p>
          </div>
        )}
        {activePackages.length > 0 && (
          <div className="mt-2 space-y-1">
            {activePackages.map(p => (
              <div key={p.id} className="rounded-xl px-3 py-2 flex items-center gap-2" style={{ background: "#EFF6FF", border: "1px solid #BFDBFE" }}>
                <Sparkles size={14} style={{ color: "#1D4ED8" }} />
                <p className="text-xs font-semibold flex-1" style={{ color: "#1D4ED8" }}>
                  {p.nameTh}{p.usagesLeft != null && ` — ยังใช้ได้อีก ${p.usagesLeft} ครั้ง จากทั้งหมด ${p.usageLimit} ครั้ง`}{isVoucherSku(p.sku) ? " · ซื้อไว้แล้ว ใช้ฟรี" : p.sku === MEMBER_EXCEPT_WASH_SKU ? "" : " · ได้ราคาสมาชิก"}{p.sku === PREPAID_SKU ? ` · ${expiryLabelTh(p.expiresAt)}` : ""}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Service catalog */}
      <section className="px-4 py-2 space-y-4">
        {/* บริการพิเศษ — off-menu service, name and price typed in */}
        {customOpen ? (
          <div className="rounded-xl p-3 space-y-2" style={{ background: "white", border: `1.5px solid ${PRIMARY}` }}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold flex items-center gap-1.5" style={{ color: TEXT }}>
                <PenLine size={14} style={{ color: PRIMARY }} /> บริการพิเศษ
              </p>
              <button onClick={() => setCustomOpen(false)} className="p-1" style={{ color: MUTED }} aria-label="ปิด">
                <X size={16} />
              </button>
            </div>
            <input
              autoFocus
              type="text"
              value={customName}
              onChange={e => setCustomName(e.target.value)}
              placeholder="ชื่อบริการ เช่น ทำสีแฟชั่นพิเศษ"
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{ border: `1px solid ${BORDER}`, color: TEXT }}
            />
            <div className="flex gap-2">
              <div className="flex-1 flex items-center rounded-lg px-3" style={{ border: `1px solid ${BORDER}` }}>
                <span className="text-sm" style={{ color: MUTED }}>฿</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={customPrice}
                  onChange={e => setCustomPrice(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addCustom()}
                  placeholder="ราคา"
                  className="flex-1 py-2.5 pl-1.5 text-sm outline-none bg-transparent"
                  style={{ color: TEXT }}
                />
              </div>
              <button
                onClick={addCustom}
                disabled={!customValid}
                className="px-5 rounded-lg text-sm font-semibold text-white disabled:opacity-40"
                style={{ background: PRIMARY }}
              >
                เพิ่ม
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setCustomOpen(true)}
            className="w-full rounded-xl p-3 flex items-center gap-2.5 text-left active:scale-[0.98] transition-transform"
            style={{ background: "white", border: `1.5px dashed ${PRIMARY}` }}
          >
            <span className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: "#FFF3ED", color: PRIMARY }}>
              <PenLine size={16} />
            </span>
            <span>
              <span className="block text-sm font-semibold" style={{ color: PRIMARY }}>บริการพิเศษ</span>
              <span className="block text-[11px]" style={{ color: MUTED }}>นอกเมนู — กรอกชื่อและราคาเอง</span>
            </span>
          </button>
        )}

        {grouped.map(({ category, services }) => (
          <div key={category}>
            <p className="text-[11px] uppercase tracking-widest mb-2 font-semibold" style={{ color: MUTED }}>
              {category}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {services.map(bs => {
                const mPrice = getServiceMemberPrice(bs);
                const showMember = memberPriceApplies(memberActive, bs.serviceId) && mPrice < bs.price;
                return (
                  <button
                    key={bs.id}
                    onClick={() => addService(bs)}
                    className="text-left rounded-xl p-3 active:scale-95 transition-transform"
                    style={{ background: "white", border: `1px solid ${BORDER}` }}
                  >
                    <p className="text-sm font-medium leading-tight" style={{ color: TEXT }}>{bs.service.nameTh}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: MUTED }}>{bs.duration} นาที</p>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      {showMember ? (
                        <>
                          <span className="text-xs line-through" style={{ color: MUTED }}>{formatPrice(bs.price)}</span>
                          <span className="text-sm font-semibold" style={{ color: "#16a34a" }}>{formatPrice(mPrice)}</span>
                        </>
                      ) : (
                        <span className="text-sm font-semibold" style={{ color: PRIMARY }}>{formatPrice(bs.price)}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {/* Add-ons */}
        {addons.length > 0 && (
          <div>
            <p className="text-[11px] uppercase tracking-widest mb-2 font-semibold" style={{ color: MUTED }}>
              บริการเสริม
            </p>
            <div className="grid grid-cols-2 gap-2">
              {addons.map(a => (
                <button
                  key={a.id}
                  onClick={() => addAddon(a)}
                  className="text-left rounded-xl p-3 active:scale-95 transition-transform"
                  style={{ background: "white", border: `1px solid ${BORDER}` }}
                >
                  <p className="text-sm font-medium leading-tight" style={{ color: TEXT }}>{a.nameTh}</p>
                  <p className="text-sm font-semibold mt-1.5" style={{ color: PRIMARY }}>{formatPrice(a.price)}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Floating cart button */}
      {cart.length > 0 && !showCart && (
        <button
          onClick={() => setShowCart(true)}
          className="fixed bottom-6 left-4 right-4 max-w-md mx-auto py-3.5 rounded-2xl shadow-lg flex items-center justify-between px-5 text-white"
          style={{ background: PRIMARY }}
        >
          <span className="flex items-center gap-2">
            <ShoppingBag size={18} />
            <span className="text-sm font-semibold">{cartCount} รายการ</span>
          </span>
          <span className="text-base font-bold">{formatPrice(total)}</span>
        </button>
      )}

      {/* Cart bottom sheet */}
      {showCart && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center"
          style={{ background: "rgba(0,0,0,0.5)" }}
          onClick={() => !submitting && setShowCart(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-2xl max-h-[85vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${BORDER}` }}>
              <p className="font-medium" style={{ color: TEXT }}>ตะกร้าสินค้า</p>
              <button onClick={() => !submitting && setShowCart(false)} className="p-1" style={{ color: MUTED }}>
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {cart.length === 0 ? (
                <p className="text-sm text-center py-10" style={{ color: MUTED }}>ยังไม่มีรายการ</p>
              ) : (
                <ul className="space-y-2">
                  {cart.map(item => {
                    const raw          = item.price * item.qty;
                    const itemDiscSat  = Math.min(raw, Math.round((item.itemDiscountBaht ?? 0) * 100));
                    const itemTotal    = raw - itemDiscSat;
                    const isDiscounting = discountingItemId === item.id;
                    return (
                    <li
                      key={item.id}
                      className="rounded-xl p-3"
                      style={{ background: item.redeemPackageId ? "#EFF6FF" : item.prepaid ? "#FFFBEB" : "#FAF5F0" }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium" style={{ color: TEXT }}>{item.name}</p>
                          {item.redeemPackageId && (
                            <p className="text-[11px] mt-0.5 font-semibold" style={{ color: "#1D4ED8" }}>
                              ใช้สิทธิ์ {item.redeemPackageName} — ฟรี
                            </p>
                          )}
                          {!item.redeemPackageId && item.price < item.basePrice && (
                            <p className="text-[11px] mt-0.5" style={{ color: "#16a34a" }}>
                              ราคาสมาชิก (ปกติ {formatPrice(item.basePrice)})
                            </p>
                          )}
                          {(() => {
                            const bs = branchServices.find(b => b.id === item.id.split("__")[0]);
                            if (!bs || item.isCustom || !canSellForLater(bs.serviceId, bs.service.category)) return null;
                            if (item.redeemPackageId) return <BuyAgainButton onClick={() => addPrepaidCopy(item.id)} />;
                            return (
                              <PrepaidToggle value={item.prepaid} onChange={v => setPrepaid(item.id, v)}
                                blockedReason={!item.prepaid && !customer.phone.trim() ? "เลือกลูกค้าก่อน" : undefined} />
                            );
                          })()}
                        </div>
                        <button onClick={() => removeItem(item.id)} className="p-1" style={{ color: MUTED }}>
                          <X size={14} />
                        </button>
                      </div>
                      <div className="flex items-center justify-between mt-2">
                        {/* Qty controls */}
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => updateQty(item.id, -1)}
                            className="w-7 h-7 rounded-full flex items-center justify-center"
                            style={{ background: "white", border: `1px solid ${BORDER}`, color: TEXT }}
                          >
                            <Minus size={12} />
                          </button>
                          <span className="text-sm font-medium w-6 text-center" style={{ color: TEXT }}>{item.qty}</span>
                          <button
                            onClick={() => updateQty(item.id, 1)}
                            className="w-7 h-7 rounded-full flex items-center justify-center"
                            style={{ background: "white", border: `1px solid ${BORDER}`, color: TEXT }}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                        {/* Price + per-item discount trigger */}
                        <div className="flex items-center gap-2">
                          {itemDiscSat > 0 ? (
                            <div className="text-right">
                              <p className="text-[11px] line-through leading-tight" style={{ color: MUTED }}>{formatPrice(raw)}</p>
                              <p className="text-sm font-semibold leading-tight" style={{ color: TEXT }}>{formatPrice(itemTotal)}</p>
                            </div>
                          ) : (
                            <p className="text-sm font-semibold" style={{ color: TEXT }}>{formatPrice(raw)}</p>
                          )}
                          {!item.redeemPackageId && (
                            <button
                              onClick={() => setDiscountingItemId(isDiscounting ? null : item.id)}
                              className="text-[11px] font-medium px-2 py-1 rounded-lg"
                              style={{
                                background: isDiscounting ? PRIMARY : "white",
                                color:      isDiscounting ? "white" : PRIMARY,
                                border:     `1px solid ${isDiscounting ? PRIMARY : BORDER}`,
                              }}
                            >
                              {itemDiscSat > 0 && !isDiscounting ? `-฿${item.itemDiscountBaht}` : "ส่วนลด"}
                            </button>
                          )}
                        </div>
                      </div>
                      {/* Inline per-item discount input */}
                      {isDiscounting && (
                        <div
                          className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2"
                          style={{ background: "#FFFBF5", border: `1px solid ${BORDER}` }}
                        >
                          <span className="text-xs" style={{ color: MUTED }}>ส่วนลด</span>
                          <DiscountAmountInput
                            baseSatang={item.price * item.qty}
                            valueBaht={item.itemDiscountBaht ?? 0}
                            onChange={baht => setItemDiscount(item.id, baht)}
                            autoFocus
                            onKeyDown={e => e.key === "Enter" && setDiscountingItemId(null)}
                            className="flex-1 min-w-0 text-sm outline-none bg-transparent"
                            style={{ color: TEXT }}
                          />
                          {(item.itemDiscountBaht ?? 0) > 0 && (
                            <button
                              onClick={() => { setItemDiscount(item.id, 0); }}
                              className="text-xs"
                              style={{ color: MUTED }}
                            >ล้าง</button>
                          )}
                          <button
                            onClick={() => setDiscountingItemId(null)}
                            className="text-xs font-semibold"
                            style={{ color: PRIMARY }}
                          >ตกลง</button>
                        </div>
                      )}
                    </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-3">
                <CommissionPicker lines={commissionLines} staff={staff} primaryStaffId={prefillBooking?.staffId ?? null}
                  handSetSatang={prefillBooking?.commission?.handSetSatang ?? null} value={commissionBy} onChange={setCommissionBy} />
              </div>
            </div>

            <div className="px-5 py-4" style={{ borderTop: `1px solid ${BORDER}` }}>
              {error && (
                <div className="flex items-center gap-2 rounded-xl px-3 py-2 mb-3 text-sm" style={{ background: "#FEF2F2", color: "#991b1b" }}>
                  <AlertCircle size={14} /> {error}
                </div>
              )}
              <CheerPicker lines={cheerLines} staff={staff} value={cheerBy} onChange={setCheerBy} />
              {/* Bill-level discount input */}
              <div className="flex items-center gap-2 mb-3 rounded-xl px-3 py-2" style={{ border: `1px solid ${BORDER}` }}>
                <span className="text-xs" style={{ color: MUTED }}>ส่วนลดทั้งบิล</span>
                <DiscountAmountInput
                  baseSatang={subtotal}
                  valueBaht={discountBaht}
                  onChange={setDiscountBaht}
                  className="flex-1 min-w-0 text-sm outline-none bg-transparent"
                  style={{ color: TEXT }}
                />
                {discountBaht > 0 && (
                  <button onClick={() => setDiscountBaht(0)} className="text-xs" style={{ color: MUTED }}>ล้าง</button>
                )}
              </div>
              <div className="mb-3">
                <CouponPicker phone={customer.id ? customer.phone : ""} lines={couponLines} value={coupon} onChange={setCoupon}
                  autoCode={customer.id === prefillBooking?.customer.id ? prefillBooking?.couponCode : null} />
              </div>
              {couponSatang > 0 && (
                <div className="flex items-center justify-between mb-1 text-xs" style={{ color: "#C2410C" }}>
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
                    border: `1.5px solid ${holdMembership ? "#166534" : BORDER}`,
                    background: holdMembership ? "#F0FDF4" : "white",
                  }}
                >
                  <div
                    className="w-5 h-5 rounded-md flex-shrink-0 flex items-center justify-center mt-0.5"
                    style={{ background: holdMembership ? "#166534" : "white", border: `1.5px solid ${holdMembership ? "#166534" : BORDER}` }}
                  >
                    {holdMembership && <Check size={13} color="white" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold" style={{ color: holdMembership ? "#166534" : TEXT }}>
                      รับเงินก่อน เปิดใช้งานภายหลัง
                    </p>
                    <p className="text-xs mt-0.5" style={{ color: MUTED }}>
                      เก็บเงินวันนี้ แต่ยังไม่เริ่มนับวันและยังไม่ตัดครั้ง — กดเปิดใช้งานตอนลูกค้ามาใช้ครั้งแรก (สิทธิ์จะยังไม่มีผลวันนี้)
                    </p>
                  </div>
                </button>
              )}
              {discountSatang > 0 && (
                <div className="flex items-center justify-between mb-1 text-xs" style={{ color: MUTED }}>
                  <span>ก่อนส่วนลดทั้งบิล</span>
                  <span>{formatPrice(subtotal)}</span>
                </div>
              )}
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm" style={{ color: MUTED }}>ยอดรวม</p>
                <p className="text-xl font-bold" style={{ color: TEXT }}>{formatPrice(total)}</p>
              </div>
              {/* Payment method — printed on the receipt. */}
              <div className="flex gap-1.5 mb-2">
                {["เงินสด", "โอน", "บัตร"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className="flex-1 py-2.5 rounded-xl text-xs font-medium"
                    style={paymentMethod === m
                      ? { background: PRIMARY, color: "#fff" }
                      : { background: "#fff", color: TEXT, border: `1.5px solid ${BORDER}` }}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                onClick={checkout}
                disabled={submitting || cart.length === 0 || !customer.name}
                className="w-full py-3.5 rounded-xl text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                style={{ background: PRIMARY }}
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                {submitting ? "กำลังบันทึก..." : "ชำระเงิน"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Branch picker */}
      {showBranchPicker && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center"
          style={{ background: "rgba(0,0,0,0.4)" }}
          onClick={() => setShowBranchPicker(false)}
        >
          <div className="w-full max-w-md bg-white rounded-t-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${BORDER}` }}>
              <p className="font-medium" style={{ color: TEXT }}>เลือกสาขา</p>
              <button onClick={() => setShowBranchPicker(false)} className="p-1" style={{ color: MUTED }}>
                <X size={18} />
              </button>
            </div>
            <ul className="p-3">
              {branches.map(b => (
                <li key={b.id}>
                  <button
                    onClick={() => switchBranch(b.id)}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-xl"
                    style={{
                      background: b.id === activeBranchId ? "#FFF8F4" : "transparent",
                      color: TEXT,
                    }}
                  >
                    <span className="text-sm">{b.name}</span>
                    {b.id === activeBranchId && <Check size={16} style={{ color: PRIMARY }} />}
                  </button>
                </li>
              ))}
            </ul>
            <div className="h-4" />
          </div>
        </div>
      )}
    </main>
  );
}
