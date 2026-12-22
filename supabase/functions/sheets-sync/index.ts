import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedSecret = Deno.env.get("GOOGLE_SYNC_SECRET");
  const suppliedSecret = req.headers.get("x-sync-secret");
  if (!expectedSecret || !suppliedSecret || suppliedSecret !== expectedSecret) {
    return json({ error: "Unauthorized sync request" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const ownerId = Deno.env.get("FINANCE_OWNER_USER_ID");
  if (!supabaseUrl || !serviceKey || !ownerId) {
    return json({ error: "Server secrets are not configured" }, 500);
  }

  try {
    const body = await req.json();
    if (!body || !body.budget_month || !Array.isArray(body.transactions) || !Array.isArray(body.category_budgets)) {
      return json({ error: "Invalid snapshot payload" }, 400);
    }

    const threshold = Number(body.warning_threshold ?? 0.8);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      return json({ error: "warning_threshold must be between 0 and 1" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const snapshot = {
      user_id: ownerId,
      budget_month: body.budget_month,
      monthly_budget: Number(body.monthly_budget || 0),
      warning_threshold: threshold,
      category_budgets: body.category_budgets,
      transactions: body.transactions,
      food_items: Array.isArray(body.food_items) ? body.food_items : [],
      source_updated_at: body.source_updated_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error } = await admin.from("finance_snapshots").upsert(snapshot, { onConflict: "user_id" });
    if (error) throw error;
    return json({ ok: true, transaction_count: snapshot.transactions.length, updated_at: snapshot.updated_at }, 200);
  } catch (error) {
    console.error(error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
