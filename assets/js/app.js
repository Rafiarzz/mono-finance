import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
} from "./config.js";

const $ = (id) => document.getElementById(id);

const supabaseConfigured =
  Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) &&
  !SUPABASE_URL.includes("YOUR-PROJECT") &&
  !SUPABASE_PUBLISHABLE_KEY.includes("YOUR_SUPABASE");

const supabase = supabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;

console.log("Supabase URL:", SUPABASE_URL);
console.log("Publishable Key Loaded:", Boolean(SUPABASE_PUBLISHABLE_KEY));

let currentUser = null;
let currentSnapshot = null;
let categoryChart = null;
let dailyChart = null;
let realtimeChannel = null;

// Auto logout setelah 10 menit tanpa aktivitas
const IDLE_TIMEOUT = 10 * 60 * 1000;
let idleTimer = null;
let lastActivity = Date.now();

function resetIdleTimer() {
  if (!currentUser) return;

  lastActivity = Date.now();
  clearTimeout(idleTimer);

  idleTimer = setTimeout(() => {
    logoutForInactivity();
  }, IDLE_TIMEOUT);
}

async function logoutForInactivity() {
  if (!currentUser) return;

  // Periksa lagi agar timer yang terlambat tidak logout terlalu cepat
  const elapsed = Date.now() - lastActivity;

  if (elapsed < IDLE_TIMEOUT) {
    idleTimer = setTimeout(
      logoutForInactivity,
      IDLE_TIMEOUT - elapsed
    );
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
  clearTimeout(idleTimer);
  showLogin();
}

// Deteksi aktivitas pengguna
["pointerdown", "keydown", "scroll", "touchstart", "mousemove"].forEach(event => {
  document.addEventListener(event, resetIdleTimer, { passive: true });
});

// Cek kembali saat pengguna kembali ke tab
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && currentUser) {
    if (Date.now() - lastActivity >= IDLE_TIMEOUT) {
      logoutForInactivity();
    } else {
      resetIdleTimer();
    }
  }
});
let currentUser = null;
let currentSnapshot = null;
let categoryChart = null;
let dailyChart = null;
let realtimeChannel = null;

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
function monthDays(date) { return new Date(date.getFullYear(), date.getMonth()+1, 0).getDate(); }
function derive(snapshot) {
  const transactions = Array.isArray(snapshot.transactions) ? snapshot.transactions : [];
  const categories = Array.isArray(snapshot.category_budgets) ? snapshot.category_budgets : [];
  const budget = Number(snapshot.monthly_budget || 0);
  const warning = Number(snapshot.warning_threshold ?? 0.8);
  const committed = transactions.reduce((s,t)=>s+Number(t.total||0),0);
  const actual = transactions.filter(t=>String(t.status||"").toLowerCase()==="sudah dibeli").reduce((s,t)=>s+Number(t.total||0),0);
  const planned = transactions.filter(t=>String(t.status||"").toLowerCase()==="rencana").reduce((s,t)=>s+Number(t.total||0),0);
  const available = budget-committed;
  const usage = budget > 0 ? committed/budget : 0;
  const period = snapshot.budget_month ? new Date(`${snapshot.budget_month}T00:00:00`) : new Date();
  const today = new Date();
  const sameMonth = today.getFullYear()===period.getFullYear() && today.getMonth()===period.getMonth();
  const futureMonth = period > new Date(today.getFullYear(),today.getMonth(),1);
  const daysLeft = sameMonth ? Math.max(0, monthDays(period)-today.getDate()+1) : futureMonth ? monthDays(period) : 0;
  const daily = daysLeft > 0 ? Math.max(0,available)/daysLeft : 0;
  const state = budget <= 0 ? "neutral" : available < 0 ? "bad" : usage >= warning ? "warn" : "good";
  const catData = categories.map(c=>{
    const used = transactions.filter(t=>String(t.category||"").trim()===String(c.category||"").trim()).reduce((s,t)=>s+Number(t.total||0),0);
    return {...c, used, remaining:Number(c.allocation||0)-used};
  });
  const byDay = {};
  transactions.forEach(t=>{
    if (!t.date) return;
    const key=String(t.date).slice(0,10);
    if (!byDay[key]) byDay[key]={actual:0,planned:0};
    if (String(t.status||"").toLowerCase()==="sudah dibeli") byDay[key].actual+=Number(t.total||0);
    else if (String(t.status||"").toLowerCase()==="rencana") byDay[key].planned+=Number(t.total||0);
  });
  return {transactions,categories:catData,budget,warning,committed,actual,planned,available,usage,daily,daysLeft,state,byDay};
}
function render(snapshot) {
  currentSnapshot=snapshot;
  const d=derive(snapshot);
  const period = snapshot.budget_month ? new Date(`${snapshot.budget_month}T00:00:00`) : new Date();
  $("monthLabel").textContent = new Intl.DateTimeFormat("en-US",{month:"short",year:"numeric"}).format(period).toUpperCase();
  $("greeting").textContent = greeting();
  $("availableBudget").textContent = money(d.available);
  $("usageText").textContent = `${(d.usage*100).toFixed(1).replace(".",",")}% used`;
  $("spentText").textContent = `Committed: ${money(d.committed)}`;
  $("budgetText").textContent = `Budget: ${money(d.budget)}`;
  $("budgetProgress").style.width = `${Math.min(100,Math.max(0,d.usage*100))}%`;
  $("budgetProgress").className = `progress-fill ${d.state}`;
  $("warningMarker").style.left = `${Math.min(100,Math.max(0,d.warning*100))}%`;
  const pill=$("healthPill");
  pill.className=`pill ${d.state==="good"?"pill-good":d.state==="warn"?"pill-warn":d.state==="bad"?"pill-bad":"pill-neutral"}`;
  pill.textContent=d.state==="good"?"ON TRACK":d.state==="warn"?"NEAR LIMIT":d.state==="bad"?"OVER BUDGET":"SET BUDGET";
  $("budgetMessage").textContent=d.state==="bad"
    ? `Budget terlampaui ${money(Math.abs(d.available))}. Tunda transaksi opsional dan evaluasi rencana berikutnya.`
    : d.state==="warn" ? `Perhatian: ${(d.usage*100).toFixed(1)}% budget sudah terpakai/teralokasi. Sisa ${money(d.available)}.`
    : d.state==="good" ? `Masih ada ${money(d.available)} yang belum dialokasikan. Tetap cek kebutuhan sebelum membeli.`
    : "Isi total budget di sheet Pengaturan untuk mengaktifkan indikator.";
  $("dailyLimit").textContent=money(d.daily);
  $("daysLeft").textContent=d.daysLeft>0?`${d.daysLeft} hari tersisa dalam periode ini`:"Periode bulan ini sudah berakhir.";
  $("actualSpending").textContent=money(d.actual);
  $("plannedSpending").textContent=money(d.planned);
  $("transactionCount").textContent=number(d.transactions.length);
  $("transactionTotal").textContent=`${d.transactions.length} items`;
  renderCategories(d);
  renderDaily(d);
  renderTransactions(d.transactions);
  $("lastSynced").textContent=`Last sync ${snapshot.updated_at ? new Date(snapshot.updated_at).toLocaleString("id-ID") : "—"}`;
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
  const period=currentSnapshot.budget_month?new Date(`${currentSnapshot.budget_month}T00:00:00`):new Date();
  const days=monthDays(period), labels=Array.from({length:days},(_,i)=>String(i+1));
  const actual=labels.map((_,i)=>{const key=`${period.getFullYear()}-${String(period.getMonth()+1).padStart(2,"0")}-${String(i+1).padStart(2,"0")}`;return d.byDay[key]?.actual||0;});
  const planned=labels.map((_,i)=>{const key=`${period.getFullYear()}-${String(period.getMonth()+1).padStart(2,"0")}-${String(i+1).padStart(2,"0")}`;return d.byDay[key]?.planned||0;});
  if(dailyChart)dailyChart.destroy();
  dailyChart=new Chart($("dailyChart"),{type:"bar",data:{labels,datasets:[{label:"Sudah dibeli",data:actual,backgroundColor:"#72d6a0",borderRadius:4,stack:"spend"},{label:"Rencana",data:planned,backgroundColor:"#e8c46b",borderRadius:4,stack:"spend"}]},options:{responsive:true,maintainAspectRatio:false,scales:{x:{stacked:true,grid:{display:false},ticks:{color:"#858d99",maxTicksLimit:10,font:{size:9}}},y:{stacked:true,grid:{color:"rgba(255,255,255,.06)"},ticks:{color:"#858d99",font:{size:9},callback:(v)=>v>=1000000?`${(v/1000000).toFixed(1)}jt`:v>=1000?`${Math.round(v/1000)}k`:v}}},plugins:{legend:{labels:{color:"#aab1bd",boxWidth:8,font:{size:9}}},tooltip:{callbacks:{label:(ctx)=>`${ctx.dataset.label}: ${money(ctx.raw)}`}}}}});
}
function renderTransactions(transactions) {
  const sorted=[...transactions].sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")) || Number(b.row_number||0)-Number(a.row_number||0)).slice(0,8);
  $("transactionRows").innerHTML=sorted.length?sorted.map(t=>{
    const isActual=String(t.status||"").toLowerCase()==="sudah dibeli";
    return `<tr><td>${esc(t.item||"Tanpa nama")}</td><td>${esc(t.category||"—")}</td><td>${dateLabel(t.date)}</td><td><span class="status-tag ${isActual?"actual":"planned"}">${esc(t.status||"Belum diisi")}</span></td><td class="amount">${money(t.total)}</td></tr>`;
  }).join(""):'<tr><td colspan="5" class="empty-state">Belum ada transaksi di periode ini.</td></tr>';
}
async function loadSnapshot() {
  if(!supabase||!currentUser)return;
  setConnection(true,"Syncing");
  const {data,error}=await supabase.from("finance_snapshots").select("*").eq("user_id",currentUser.id).maybeSingle();
  if(error)throw error;
  if(!data){setConnection(false,"No data");showToast("Belum ada snapshot. Jalankan sync dari Google Sheets.");return;}
  render(data);setConnection(true,"Live");
}
function subscribeRealtime() {
  if(!supabase||!currentUser)return;
  if(realtimeChannel)supabase.removeChannel(realtimeChannel);
  realtimeChannel=supabase.channel(`finance-${currentUser.id}`)
    .on("postgres_changes",{event:"*",schema:"public",table:"finance_snapshots",filter:`user_id=eq.${currentUser.id}`},payload=>{
      if(payload.new?.user_id===currentUser.id){render(payload.new);setConnection(true,"Live");}
    }).subscribe(status=>{
      if(status==="SUBSCRIBED")setConnection(true,"Live");
      if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")setConnection(false,"Reconnecting");
    });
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

  if (realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  await supabase.auth.signOut();

  currentUser = null;
  currentSnapshot = null;
  showLogin();
});
$("refreshButton").addEventListener("click",async()=>{
  try{await loadSnapshot();showToast("Dashboard refreshed.");}catch(e){setConnection(false,"Sync error");showToast(e.message);}
});
if(!supabaseConfigured){$("loginError").textContent="Setup diperlukan: isi SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY di assets/js/config.js.";}
else{
  supabase.auth.getSession().then(async({data})=>{if(data.session){try{await startSession(data.session);}catch(e){setConnection(false,"Load error");showToast(e.message);}}});
  supabase.auth.onAuthStateChange(async(event,session)=>{
    if(event==="SIGNED_OUT"){currentUser=null;showLogin();}
    if(event==="TOKEN_REFRESHED"&&session)currentUser=session.user;
  });
}
