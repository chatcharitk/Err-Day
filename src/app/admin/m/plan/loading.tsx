export default function Loading() {
  return (
    <main className="animate-pulse p-4 space-y-3" aria-label="กำลังโหลด">
      {[40, 40, 64, 180, 320].map((h, i) => (
        <div key={i} className="rounded-xl" style={{ height: h, background: "#F5EBE4" }} />
      ))}
    </main>
  );
}
