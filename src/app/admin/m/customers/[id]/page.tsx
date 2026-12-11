import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { findCustomerPackagesForAdmin } from "@/lib/packages";
import { getBranchByBookingIds } from "@/lib/membership";
import { branchCode } from "@/lib/branch-display";
import CustomerDetail from "./CustomerDetail";

export const revalidate = 30;

export default async function MobileCustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const customer = await prisma.customer.findUnique({
    where: { id },
    select: {
      id:         true,
      name:       true,
      nickname:   true,
      phone:      true,
      email:      true,
      gender:      true,
      dateOfBirth: true,
      lineUserId:  true,
      pictureUrl: true,
      notes:      true,
      photoUrls:  true,
      createdAt:  true,
      membership: {
        select: {
          id:                true,
          label:             true,
          activatedAt:       true,
          expiresAt:         true,
          usagesUsed:        true,
          usagesAllowed:     true,
          pendingActivation: true,
        },
      },
      membershipCycles: {
        orderBy: { startedAt: "desc" },
        take: 24,
        select: {
          id:            true,
          startedAt:     true,
          endedAt:       true,
          closedAt:      true,
          paidAmount:    true,
          paymentMethod: true,
          bookingsUsed:  true,
          bookingId:     true,
          notes:         true,
        },
      },
      _count: { select: { bookings: true } },
    },
  });

  if (!customer) notFound();

  const packages = await findCustomerPackagesForAdmin(id);

  // Derive the branch (S1/S2) each cycle / package was bought at, from the POS
  // booking that activated it. Manual entries (no booking) resolve to null.
  const branchByBooking = await getBranchByBookingIds([
    ...customer.membershipCycles.map(cy => cy.bookingId),
    ...packages.map(p => p.bookingId),
  ]);
  const codeForBooking = (bookingId: string | null) =>
    branchCode(bookingId ? branchByBooking.get(bookingId) : null);

  // Customer history (latest 50), with each row linking to mobile transaction detail.
  const recentBookings = await prisma.booking.findMany({
    where:   { customerId: id },
    orderBy: { date: "desc" },
    take:    50,
    select: {
      id:         true,
      date:       true,
      startTime:  true,
      endTime:    true,
      status:     true,
      totalPrice: true,
      branch:     { select: { name: true } },
      service:    { select: { nameTh: true } },
      staff:      { select: { name: true } },
      extraStaff: { select: { staff: { select: { name: true } } } },
    },
  });

  return (
    <CustomerDetail
      customer={{
        id:         customer.id,
        name:       customer.name,
        nickname:   customer.nickname,
        phone:      customer.phone,
        email:      customer.email,
        gender:      customer.gender,
        dateOfBirth: customer.dateOfBirth?.toISOString() ?? null,
        lineUserId:  customer.lineUserId,
        pictureUrl: customer.pictureUrl,
        notes:      customer.notes ?? null,
        photoUrls:  customer.photoUrls ?? null,
        bookingsCount: customer._count.bookings,
        membership: customer.membership ? {
          ...customer.membership,
          activatedAt: customer.membership.activatedAt.toISOString(),
          expiresAt:   customer.membership.expiresAt?.toISOString() ?? null,
        } : null,
        membershipCycles: customer.membershipCycles.map(cy => ({
          id:            cy.id,
          startedAt:     cy.startedAt.toISOString(),
          endedAt:       cy.endedAt.toISOString(),
          closedAt:      cy.closedAt?.toISOString() ?? null,
          paidAmount:    cy.paidAmount,
          paymentMethod: cy.paymentMethod,
          bookingsUsed:  cy.bookingsUsed,
          branchCode:    codeForBooking(cy.bookingId),
          notes:         cy.notes,
        })),
        packages: packages.map(p => ({
          id:                p.id,
          sku:               p.packageSku,
          nameTh:            p.spec.nameTh,
          startedAt:         p.startedAt.toISOString(),
          expiresAt:         p.expiresAt.toISOString(),
          usagesUsed:        p.usagesUsed,
          usageLimit:        p.usageLimit,
          usagesLeft:        p.usagesLeft,
          pendingActivation: p.pendingActivation,
          paidAmount:        p.paidAmount,
          branchCode:        codeForBooking(p.bookingId),
        })),
        recentBookings: recentBookings.map(b => ({
          id:         b.id,
          date:       b.date.toISOString(),
          startTime:  b.startTime,
          endTime:    b.endTime,
          status:     b.status,
          totalPrice: b.totalPrice,
          branchName: b.branch.name,
          serviceName: b.service.nameTh,
          // Primary stylist first, then anyone who worked the booking alongside
          // them. Deduped: some bookings list the primary stylist in extraStaff
          // too, which would otherwise render as "พร, พร".
          staffNames: [...new Set(
            [b.staff?.name, ...b.extraStaff.map(e => e.staff.name)].filter(Boolean) as string[],
          )],
        })),
      }}
    />
  );
}
