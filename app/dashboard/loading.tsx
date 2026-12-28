export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 sm:p-6">
      <div className="max-w-[1320px] mx-auto space-y-5 animate-pulse">
        {/* Top bar skeleton */}
        <div
          className="h-14 w-full bg-white"
          style={{ border: "2px solid #0F172A", boxShadow: "3px 3px 0 #0F172A" }}
        />
        {/* Cascade train strip skeleton */}
        <div
          className="h-[190px] w-full bg-slate-200 rounded-2xl"
          style={{ border: "1.5px solid #0F172A" }}
        />
        {/* Main content skeleton */}
        <div
          className="h-[420px] w-full bg-white"
          style={{ border: "2px solid #0F172A", boxShadow: "4px 4px 0 #0F172A" }}
        />
      </div>
    </div>
  );
}
