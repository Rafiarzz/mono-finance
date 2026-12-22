/**
 * MONO FINANCE — Google Sheets → Supabase sync
 * Bound this script to the converted Google Spreadsheet.
 *
 * Script Properties required:
 *   SUPABASE_SYNC_URL   = https://<project-ref>.supabase.co/functions/v1/sheets-sync
 *   GOOGLE_SYNC_SECRET  = same value configured as Supabase Edge Function secret
 */

const MF = {
  SHEET_SETTINGS: "Pengaturan",
  SHEET_NOTES: "Catatan",
  SHEET_FOOD: "Rincian Makanan",
  NOTES_START_ROW: 8,
  NOTES_END_ROW: 207,
  CATEGORY_START_ROW: 11,
  CATEGORY_END_ROW: 18,
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("MONO FINANCE")
    .addItem("Sync sekarang", "syncToSupabase")
    .addItem("Pasang trigger otomatis", "installFinanceTriggers")
    .addToUi();
}

function installFinanceTriggers() {
  const ss = SpreadsheetApp.getActive();
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(t => {
    if (["handleFinanceEdit", "scheduledFinanceSync"].includes(t.getHandlerFunction())) {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger("handleFinanceEdit")
    .forSpreadsheet(ss)
    .onEdit()
    .create();

  // Backup sync in case an edit-trigger execution fails or changes are made by formulas.
  ScriptApp.newTrigger("scheduledFinanceSync")
    .timeBased()
    .everyMinutes(5)
    .create();

  SpreadsheetApp.getUi().alert("Trigger MONO FINANCE berhasil dipasang. Edit spreadsheet akan memicu sync; backup berjalan tiap 5 menit.");
}

function handleFinanceEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName();
  const row = e.range.getRow();
  const col = e.range.getColumn();
  let relevant = false;

  if (name === MF.SHEET_NOTES) {
    relevant = row >= MF.NOTES_START_ROW && row <= MF.NOTES_END_ROW && col >= 3 && col <= 11;
  } else if (name === MF.SHEET_SETTINGS) {
    relevant = (row >= 4 && row <= 6 && col === 3) ||
      (row >= MF.CATEGORY_START_ROW && row <= MF.CATEGORY_END_ROW && col >= 2 && col <= 3);
  } else if (name === MF.SHEET_FOOD) {
    relevant = row >= 2 && row <= 20 && col >= 2 && col <= 4;
  }

  if (relevant) syncToSupabase();
}

function scheduledFinanceSync() {
  syncToSupabase();
}

function syncToSupabase() {
  const props = PropertiesService.getScriptProperties();
  const endpoint = props.getProperty("SUPABASE_SYNC_URL");
  const secret = props.getProperty("GOOGLE_SYNC_SECRET");
  if (!endpoint || !secret) throw new Error("Set SUPABASE_SYNC_URL dan GOOGLE_SYNC_SECRET di Project Settings → Script Properties.");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settings = ss.getSheetByName(MF.SHEET_SETTINGS);
  const notes = ss.getSheetByName(MF.SHEET_NOTES);
  const food = ss.getSheetByName(MF.SHEET_FOOD);
  if (!settings || !notes) throw new Error("Sheet Pengaturan atau Catatan tidak ditemukan.");

  const monthValue = settings.getRange("C4").getValue();
  const budgetMonth = formatDate(monthValue, ss.getSpreadsheetTimeZone()).slice(0, 7) + "-01";
  const monthlyBudget = toNumber(settings.getRange("C5").getValue());
  const warningThreshold = toNumber(settings.getRange("C6").getValue()) || 0.8;

  const categoryRows = settings.getRange(`B${MF.CATEGORY_START_ROW}:E${MF.CATEGORY_END_ROW}`).getValues();
  const categoryBudgets = categoryRows
    .filter(r => String(r[0] || "").trim())
    .map(r => ({
      category: String(r[0]).trim(),
      allocation: toNumber(r[1]),
      description: String(r[3] || "").trim(),
    }));

  const rawRows = notes.getRange(`C${MF.NOTES_START_ROW}:K${MF.NOTES_END_ROW}`).getValues();
  const formulas = notes.getRange(`C${MF.NOTES_START_ROW}:K${MF.NOTES_END_ROW}`).getFormulas();
  const transactions = [];
  rawRows.forEach((r, index) => {
    const [date, item, category, quantity, unitPrice, total, status, priority, note] = r;
    if (!String(item || "").trim()) return;
    const rowFormulas = formulas[index];
    transactions.push({
      row_number: MF.NOTES_START_ROW + index,
      date: date instanceof Date ? formatDate(date, ss.getSpreadsheetTimeZone()) : "",
      item: String(item).trim(),
      category: String(category || "").trim(),
      quantity: toNumber(quantity) || 1,
      unit_price: toNumber(unitPrice),
      total: toNumber(total) || (toNumber(quantity) || 1) * toNumber(unitPrice),
      status: String(status || "").trim(),
      priority: String(priority || "").trim(),
      // K10 in the uploaded workbook contains a formula, not a note; formula cells are omitted.
      notes: rowFormulas[8] ? "" : String(note || "").trim(),
    });
  });

  const foodItems = [];
  if (food) {
    const foodRows = food.getRange("B3:D20").getValues();
    foodRows.forEach((r, i) => {
      const [item, planned, actual] = r;
      if (!String(item || "").trim()) return;
      foodItems.push({
        row_number: i + 3,
        item: String(item).trim(),
        planned: toNumber(planned),
        actual: toNumber(actual),
      });
    });
  }

  const payload = {
    budget_month: budgetMonth,
    monthly_budget: monthlyBudget,
    warning_threshold: warningThreshold,
    category_budgets: categoryBudgets,
    transactions,
    food_items: foodItems,
    source_updated_at: new Date().toISOString(),
  };

  const response = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    headers: { "x-sync-secret": secret },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  const code = response.getResponseCode();
  const body = response.getContentText();
  if (code < 200 || code >= 300) {
    console.error(`MONO sync failed (${code}): ${body}`);
    throw new Error(`Supabase sync failed (${code}). Check Apps Script Executions.`);
  }
  console.log(`MONO sync success: ${body}`);
}

function formatDate(value, timezone) {
  if (!(value instanceof Date) || isNaN(value.getTime())) return "";
  return Utilities.formatDate(value, timezone || "Asia/Jakarta", "yyyy-MM-dd");
}

function toNumber(value) {
  if (typeof value === "number") return value;
  if (value === null || value === "") return 0;
  const parsed = Number(String(value).replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}
