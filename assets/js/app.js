import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const supabaseConfigured = !SUPABASE_URL.includes("YOUR-PROJECT") &&
  !SUPABASE_PUBLISHABLE_KEY.includes("YOUR_SUPABASE");
const supabase = supabaseConfigured ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) : null;
let currentUser = null;
let currentSnapshot = null;
let categoryChart = null;
let dailyChart = null;
let realtimeChannel = null;
let currentPaydayCycle = null;

// Auto logout setelah 10 menit tanpa aktivitas.
const IDLE_TIMEOUT = 10 * 60 * 1000;
let idleTimer = null;
let lastActivity = Date.now();

function resetIdleTimer() {
  if (!currentUser) return;
  lastActivity = Date.now();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(logoutForInactivity, IDLE_TIMEOUT);
}

async function logoutForInactivity() {
  if (!currentUser) return;
  const elapsed = Date.now() - lastActivity;
  if (elapsed < IDLE_TIMEOUT) {
    idleTimer = setTimeout(logoutForInactivity, IDLE_TIMEOUT - elapsed);
    return;
  }
  showToast("Sesi berakhir karena tidak ada aktivitas.");
  if (realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  await supabase.auth.signOut();
  currentUser = null;
  currentSnapshot = null;
  currentPaydayCycle = null;
  clearTimeout(idleTimer);
  showLogin();
}

["pointerdown", "keydown", "scroll", "touchstart", "mousemove"].forEach(event => {
  document.addEventListener(event, resetIdleTimer, { passive: true });
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && currentUser) {
    if (Date.now() - lastActivity >= IDLE_TIMEOUT) logoutForInactivity();
    else resetIdleTimer();
  }
});

const money = (value) => new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", maximumFractionDigits: 0
}).format(Number(value || 0));
const number = (value) => new Intl.NumberFormat("id-ID").format(Number(value || 0));
const dateLabel = (value) => {
  if (!value) return "—";
  const d = new Date(`${String(value).slice(0,10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "—" : new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short"}).format(d);
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function showToast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2600);
}
function setConnection(ok, text) {
  $("connectionText").textContent = text;
  $("connectionDot").parentElement.classList.toggle("offline", !ok);
  $("connectionDot").style.background = ok ? "var(--green)" : "var(--red)";
}
function greeting() {
  const h = new Date().getHours();
  return h < 11 ? "Good morning." : h < 15 ? "Good afternoon." : h < 19 ? "Good evening." : "Good night.";
}
function parseLocalDate(value) {
  if (!value) return null;
  const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}
function localISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function addDays(date, amount) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + amount);
  return result;
}
function dayDifference(from, to) {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86400000);
}
function derive(snapshot, cycle) {
  const allTransactions = Array.isArray(snapshot.transactions) ? snapshot.transactions : [];
  const transactions = cycle
    ? allTransactions.filter(t => t.date && String(t.date).slice(0, 10) >= cycle.start_date && String(t.date).slice(0, 10) < cycle.expected_next_payday)
    : [];
  const categories = Array.isArray(snapshot.category_budgets) ? snapshot.category_budgets : [];
  const budget = Number(cycle?.budget_amount ?? snapshot.monthly_budget ?? 0);
  const warning = Number(snapshot.warning_threshold ?? 0.8);
  const committed = transactions.reduce((sum, t) => sum + Number(t.total || 0), 0);
  const actual = transactions.filter(t => String(t.status || "").toLowerCase() === "sudah dibeli").reduce((sum, t) => sum + Number(t.total || 0), 0);
  const planned = transactions.filter(t => String(t.status || "").toLowerCase() === "rencana").reduce((sum, t) => sum + Number(t.total || 0), 0);
  const available = budget - committed;
  const usage = budget > 0 ? committed / budget : 0;
  const today = parseLocalDate(localISO(new Date()));
  const nextPayday = cycle ? parseLocalDate(cycle.expected_next_payday) : null;
  const daysLeft = nextPayday ? Math.max(0, dayDifference(today, nextPayday)) : 0;
  const daily = daysLeft > 0 ? Math.max(0, available) / daysLeft : 0;
  const state = !cycle || budget <= 0 ? "neutral" : available < 0 ? "bad" : usage >= warning ? "warn" : "good";
  const catData = categories.map(c => {
    const used = transactions.filter(t => String(t.category || "").trim() === String(c.category || "").trim()).reduce((sum, t) => sum + Number(t.total || 0), 0);
    return { ...c, used, remaining: Number(c.allocation || 0) - used };
  });
  const byDay = {};
  transactions.forEach(t => {
    if (!t.date) return;
    const key = String(t.date).slice(0, 10);
    if (!byDay[key]) byDay[key] = { actual: 0, planned: 0 };
    if (String(t.status || "").toLowerCase() === "sudah dibeli") byDay[key].actual += Number(t.total || 0);
    else if (String(t.status || "").toLowerCase() === "rencana") byDay[key].planned += Number(t.total || 0);
  });
  return { transactions, categories: catData, budget, warning, committed, actual, planned, available, usage, daily, daysLeft, state, byDay, cycle };
}
function render(snapshot) {
  currentSnapshot = snapshot;
  const d = derive(snapshot, currentPaydayCycle);
  const startDate = currentPaydayCycle ? parseLocalDate(currentPaydayCycle.start_date) : null;
  const nextDate = currentPaydayCycle ? parseLocalDate(currentPaydayCycle.expected_next_payday) : null;
  $("monthLabel").textContent = currentPaydayCycle
    ? `${dateLabel(currentPaydayCycle.start_date).toUpperCase()} — ${dateLabel(localISO(addDays(nextDate, -1))).toUpperCase()}`
    : "PAYDAY SETUP REQUIRED";
  $("greeting").textContent = greeting();
  $("availableBudget").textContent = money(d.available);
  $("usageText").textContent = `${(d.usage * 100).toFixed(1).replace(".", ",")}% used`;
  $("spentText").textContent = `Committed: ${money(d.committed)}`;
  $("budgetText").textContent = `Budget: ${money(d.budget)}`;
  $("budgetProgress").style.width = `${Math.min(100, Math.max(0, d.usage * 100))}%`;
  $("budgetProgress").className = `progress-fill ${d.state}`;
  $("warningMarker").style.left = `${Math.min(100, Math.max(0, d.warning * 100))}%`;
  const pill = $("healthPill");
  pill.className = `pill ${d.state === "good" ? "pill-good" : d.state === "warn" ? "pill-warn" : d.state === "bad" ? "pill-bad" : "pill-neutral"}`;
  pill.textContent = !currentPaydayCycle ? "SET PAYDAY" : d.state === "good" ? "ON TRACK" : d.state === "warn" ? "NEAR LIMIT" : d.state === "bad" ? "OVER BUDGET" : "SET BUDGET";
  $("budgetMessage").textContent = !currentPaydayCycle
    ? "Catat tanggal saat gaji benar-benar masuk untuk memulai siklus anggaran pertamamu."
    : d.state === "bad" ? `Budget terlampaui ${money(Math.abs(d.available))}. Tunda transaksi opsional dan evaluasi rencana berikutnya.`
    : d.state === "warn" ? `Perhatian: ${(d.usage * 100).toFixed(1)}% budget sudah terpakai/teralokasi. Sisa ${money(d.available)}.`
    : d.state === "good" ? `Masih ada ${money(d.available)} yang belum dialokasikan. Tetap cek kebutuhan sebelum membeli.`
    : "Isi total budget di sheet Pengaturan untuk mengaktifkan indikator.";
  $("dailyLimit").textContent = money(d.daily);
  $("daysLeft").textContent = currentPaydayCycle
    ? (d.daysLeft > 0 ? `${d.daysLeft} hari sampai estimasi gajian berikutnya (${dateLabel(currentPaydayCycle.expected_next_payday)})` : "Estimasi payday sudah tiba. Catat gaji saat benar-benar masuk.")
    : "Belum ada siklus gajian aktif.";
 $("actualSpending").textContent = money(d.actual);
 $("plannedSpending").textContent = money(d.planned);
 // Saldo aktual dari Catatan!K5 melalui finance_snapshots
 $("actualBalance").textContent =
   snapshot.actual_balance == null
     ? "Belum tersinkron"
     : money(snapshot.actual_balance);
  $("transactionCount").textContent = number(d.transactions.length);
  $("transactionTotal").textContent = `${d.transactions.length} items`;
  $("paydayButton").textContent = currentPaydayCycle ? "＋ Gaji Masuk" : "＋ Mulai Siklus Gaji";
  $("paydayCycleMeta").textContent = currentPaydayCycle
    ? `Gaji terakhir ${dateLabel(currentPaydayCycle.start_date)} · Estimasi berikutnya ${dateLabel(currentPaydayCycle.expected_next_payday)}`
    : "Default payday setiap tanggal 25 · siklus dimulai saat gaji dikonfirmasi.";
  renderCategories(d);
  renderDaily(d);
  renderTransactions(d.transactions);
  $("lastSynced").textContent = `Last sync ${snapshot.updated_at ? new Date(snapshot.updated_at).toLocaleString("id-ID") : "—"}`;
}
function renderCategories(d) {
  const sorted=[...d.categories].sort((a,b)=>b.used-a.used);
  const labels=sorted.map(x=>x.category);
  const values=sorted.map(x=>x.used);
  const colors=["#72d6a0","#86b9ff","#b7a0ff","#e8c46b","#e78cae","#79c9d2","#a9b0bb","#d28b6d"];
  if (categoryChart) categoryChart.destroy();
  categoryChart=new Chart($("categoryChart"),{type:"doughnut",data:{labels,datasets:[{data:values,backgroundColor:colors,borderColor:"#1b1e24",borderWidth:3,hoverOffset:5}]},options:{responsive:true,maintainAspectRatio:false,cutout:"70%",plugins:{legend:{display:false},tooltip:{callbacks:{label:(ctx)=>`${ctx.label}: ${money(ctx.raw)}`}}}}});
  $("categoryLegend").innerHTML=sorted.length?sorted.map((c,i)=>`<div class="category-row"><span class="category-swatch" style="background:${colors[i%colors.length]}"></span><span class="category-name">${esc(c.category)}</span><span class="category-value">${money(c.used)} / ${money(c.allocation)}</span></div>`).join(""):'<div class="empty-state">Belum ada alokasi kategori.</div>';
}
function renderDaily(d) {
  const startDate = currentPaydayCycle ? parseLocalDate(currentPaydayCycle.start_date) : null;
  const endDate = currentPaydayCycle ? addDays(parseLocalDate(currentPaydayCycle.expected_next_payday), -1) : null;
  const labels = [];
  const actual = [];
  const planned = [];
  if (startDate && endDate) {
    for (let date = new Date(startDate); date <= endDate; date = addDays(date, 1)) {
      const key = localISO(date);
      labels.push(`${date.getDate()} ${new Intl.DateTimeFormat("id-ID", { month: "short" }).format(date)}`);
      actual.push(d.byDay[key]?.actual || 0);
      planned.push(d.byDay[key]?.planned || 0);
    }
  }
  if (dailyChart) dailyChart.destroy();
  dailyChart = new Chart($("dailyChart"), {
    type: "bar",
    data: { labels, datasets: [
      { label: "Sudah dibeli", data: actual, backgroundColor: "#72d6a0", borderRadius: 4, stack: "spend" },
      { label: "Rencana", data: planned, backgroundColor: "#e8c46b", borderRadius: 4, stack: "spend" }
    ] },
    options: { responsive: true, maintainAspectRatio: false, scales: {
      x: { stacked: true, grid: { display: false }, ticks: { color: "#858d99", maxTicksLimit: 10, font: { size: 9 } } },
      y: { stacked: true, grid: { color: "rgba(255,255,255,.06)" }, ticks: { color: "#858d99", font: { size: 9 }, callback: v => v >= 1000000 ? `${(v / 1000000).toFixed(1)}jt` : v >= 1000 ? `${Math.round(v / 1000)}k` : v } }
    }, plugins: { legend: { labels: { color: "#aab1bd", boxWidth: 8, font: { size: 9 } } }, tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${money(ctx.raw)}` } } } }
  });
}
function renderTransactions(transactions) {
  const sorted=[...transactions].sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")) || Number(b.row_number||0)-Number(a.row_number||0)).slice(0,10);
  $("transactionRows").innerHTML=sorted.length?sorted.map(t=>{
    const isActual=String(t.status||"").toLowerCase()==="sudah dibeli";
    return `<tr><td>${esc(t.item||"Tanpa nama")}</td><td>${esc(t.category||"—")}</td><td>${dateLabel(t.date)}</td><td><span class="status-tag ${isActual?"actual":"planned"}">${esc(t.status||"Belum diisi")}</span></td><td class="amount">${money(t.total)}</td></tr>`;
  }).join(""):'<tr><td colspan="5" class="empty-state">Belum ada transaksi di periode ini.</td></tr>';
}
async function loadSnapshot() {
  if(!supabase||!currentUser)return;
  setConnection(true,"Syncing");
  const [{ data, error }, { data: cycle, error: cycleError }] = await Promise.all([
    supabase.from("finance_snapshots").select("*").eq("user_id", currentUser.id).maybeSingle(),
    supabase.from("finance_payday_cycles").select("*").eq("user_id", currentUser.id).eq("status", "active").order("start_date", { ascending: false }).limit(1).maybeSingle()
  ]);
  if (error) throw error;
  if (cycleError) throw cycleError;
  currentPaydayCycle = cycle || null;
  if (!data) { setConnection(false, "No data"); showToast("Belum ada snapshot. Jalankan sync dari Google Sheets."); return; }
  render(data); setConnection(true, "Live");
}
function subscribeRealtime() {
  if (!supabase || !currentUser) return;
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase.channel(`finance-${currentUser.id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "finance_snapshots", filter: `user_id=eq.${currentUser.id}` }, payload => {
      if (payload.new?.user_id === currentUser.id) { render(payload.new); setConnection(true, "Live"); }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "finance_payday_cycles", filter: `user_id=eq.${currentUser.id}` }, async () => {
      try { await loadSnapshot(); } catch (error) { showToast(error.message); }
    })
    .subscribe(status => {
      if (status === "SUBSCRIBED") setConnection(true, "Live");
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setConnection(false, "Reconnecting");
    });
}

async function confirmPayday() {
  if (!currentUser) return;
  const dateInput = $("actualPaydayDate");
  const actualDate = dateInput.value;
  if (!actualDate) { showToast("Pilih tanggal gaji masuk terlebih dahulu."); return; }
  const today = localISO(new Date());
  if (actualDate > today) { showToast("Tanggal gaji masuk tidak boleh di masa depan."); return; }
  const button = $("confirmPaydayButton");
  button.disabled = true;
  button.textContent = "Menyimpan…";
  try {
    const { data, error } = await supabase.rpc("start_payday_cycle", { p_actual_payday: actualDate });
    if (error) throw error;
    currentPaydayCycle = Array.isArray(data) ? data[0] : data;
    $("paydayDialog").close();
    await loadSnapshot();
    showToast("Siklus gaji berhasil diperbarui.");
  } catch (error) {
    showToast(`Gagal menyimpan payday: ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = "Konfirmasi Gaji Masuk";
  }
}
function showDashboard(){$("loginView").classList.add("hidden");$("dashboardView").classList.remove("hidden");}
function showLogin(){$("dashboardView").classList.add("hidden");$("loginView").classList.remove("hidden");}
async function startSession(session) {
  currentUser = session.user;
  showDashboard();
  resetIdleTimer();
  await loadSnapshot();
  subscribeRealtime();
}
$("loginForm").addEventListener("submit",async e=>{
  e.preventDefault();
  $("loginError").textContent="";
  if(!supabase){$("loginError").textContent="Isi konfigurasi Supabase di assets/js/config.js terlebih dahulu.";return;}
  const button=$("loginButton");button.disabled=true;button.textContent="Signing in…";
  const {data,error}=await supabase.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});
  button.disabled=false;button.innerHTML='Sign in <span>↗</span>';
  if(error){$("loginError").textContent=error.message;return;}
  try{await startSession(data.session);}catch(err){$("loginError").textContent=err.message;}
});
$("logoutButton").addEventListener("click", async () => {
  clearTimeout(idleTimer);
  if (realtimeChannel) { await supabase.removeChannel(realtimeChannel); realtimeChannel = null; }
  await supabase.auth.signOut();
  currentUser = null; currentSnapshot = null; currentPaydayCycle = null;
  showLogin();
});
$("refreshButton").addEventListener("click",async()=>{
  try{await loadSnapshot();showToast("Dashboard refreshed.");}catch(e){setConnection(false,"Sync error");showToast(e.message);}
});
$("paydayButton").addEventListener("click", () => {
  $("actualPaydayDate").value = localISO(new Date());
  if (typeof $("paydayDialog").showModal === "function") $("paydayDialog").showModal();
  else $("paydayDialog").setAttribute("open", "");
});
$("paydayForm").addEventListener("submit", event => {
  event.preventDefault();
  confirmPayday();
});
$("cancelPaydayButton").addEventListener("click", () => $("paydayDialog").close());

if(!supabaseConfigured){$("loginError").textContent="Setup diperlukan: isi SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di assets/js/config.js.";}
else{
  supabase.auth.getSession().then(async({data})=>{if(data.session){try{await startSession(data.session);}catch(e){setConnection(false,"Load error");showToast(e.message);}}});
  supabase.auth.onAuthStateChange(async(event,session)=>{
    if(event==="SIGNED_OUT"){currentUser=null;showLogin();}
    if(event==="TOKEN_REFRESHED"&&session)currentUser=session.user;
  });
}
