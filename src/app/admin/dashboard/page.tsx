import { Suspense } from "react";
import { redirect } from "next/navigation";
import AdminDashboardClient from "@/components/admin/AdminDashboardClient";
import { getSession } from "@/lib/auth";

async function AdminDashboardAuthGate() {
  const session = await getSession();
  if (!session) {
    redirect("/admin/login");
  }
  return <AdminDashboardClient />;
}

export default function AdminDashboardPage() {
  return (
    <Suspense
      fallback={
        <main
          style={{ minHeight: "100vh", background: "#060b16" }}
          aria-busy="true"
        />
      }
    >
      <AdminDashboardAuthGate />
    </Suspense>
  );
}
