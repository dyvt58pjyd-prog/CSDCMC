import crypto from "node:crypto";
import { Pool } from "pg";

// Module-scope pool: Neon Functions reuse isolates across requests.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 15_000,
});
pool.on("error", (err) => {
  console.error("clinicpulse pool error:", err);
});

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a, "utf8").digest();
  const hb = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

function todayYmd(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export default async function clinicpulse(request: Request): Promise<Response> {
  const expectedSecret = process.env.CLINIC_PULSE_SECRET?.trim() ?? "";
  if (!expectedSecret) {
    return Response.json({ error: "Function secret is not configured" }, { status: 503 });
  }
  const provided = request.headers.get("x-clinic-secret")?.trim() ?? "";
  if (!provided || !safeEqual(provided, expectedSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const dateParam = url.searchParams.get("date")?.trim();
    const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayYmd();

    const [patientsRes, visitsRes, alertsRes] = await Promise.all([
      pool.query<{ count: string }>("SELECT count(*)::text AS count FROM patients"),
      pool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM visits WHERE visit_date = $1",
        [date],
      ),
      pool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM clinic_alerts WHERE status = 'active'",
      ),
    ]);

    return Response.json({
      ok: true,
      date,
      metrics: {
        registeredPatients: Number(patientsRes.rows[0]?.count ?? 0),
        todayVisits: Number(visitsRes.rows[0]?.count ?? 0),
        activeIntercomAlerts: Number(alertsRes.rows[0]?.count ?? 0),
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("clinicpulse error:", error);
    return Response.json({ error: "clinicpulse failed" }, { status: 500 });
  }
}
