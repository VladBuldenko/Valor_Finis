#!/usr/bin/env node
// Smoke test of a deployed STAGING backend: isolation, authentication, one account/expense round trip, cross-user
// isolation and one receipt upload. It writes synthetic records (and removes what it can), so it refuses any target that
// is not the approved staging entry. No URL, key, address, password or token is ever printed.
//
// Usage: node tools/qa/staging-smoke.mjs --register docs/mvp/qa-evidence/staging-register.md --staging STG-1
//        node tools/qa/staging-smoke.mjs --local          (loopback API and Auth only; rehearsal)
// Environment: EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (the values of the
// mobile staging build), QA_A_EMAIL, QA_A_PASSWORD, QA_B_EMAIL, QA_B_PASSWORD (the two synthetic staging users).
// Exit code 0 = every check passed; 1 = a check failed; 2 = refused to start.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 90_000; // a free instance can take about a minute to wake up
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function refuse(message) {
  console.error(`REFUSED: ${message}`);
  process.exit(2);
}

function argument(name) {
  const index = process.argv.indexOf(name);

  return index === -1 ? undefined : process.argv[index + 1];
}

const NAMES = [
  "EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "QA_A_EMAIL", "QA_A_PASSWORD", "QA_B_EMAIL", "QA_B_PASSWORD",
];
const missing = NAMES.filter((name) => !process.env[name]);

if (missing.length > 0) {
  refuse(`set ${missing.join(", ")}`);
}

const api = process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, "");
const auth = process.env.EXPO_PUBLIC_SUPABASE_URL.replace(/\/+$/, "");
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// --- target isolation: before any request ---------------------------------------------------------------------------
if (process.argv.includes("--local")) {
  for (const value of [api, auth]) {
    if (!LOOPBACK.has(new URL(value).hostname)) {
      refuse("--local accepts loopback addresses only");
    }
  }
} else {
  const register = argument("--register");
  const staging = argument("--staging");

  if (!register || !staging) {
    refuse("give --register and --staging (or --local for a loopback rehearsal)");
  }

  const helper = join(dirname(fileURLToPath(import.meta.url)), "staging-fingerprint.mjs");
  const checked = spawnSync(process.execPath, [helper, "--register", register, "--staging", staging], { stdio: "inherit" });

  if (checked.status !== 0) {
    refuse("the target is not verified as the approved staging environment");
  }
}

let failed = 0;

function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` (${detail})`}`);

  if (!ok) {
    failed += 1;
  }

  return ok;
}

async function request(base, path, { method = "GET", token, body, form, headers = {} } = {}) {
  const all = { ...headers };

  if (token) {
    all.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    all["Content-Type"] = "application/json";
  }

  // Redirects are refused: they could carry the token somewhere else.
  const response = await fetch(`${base}${path}`, {
    method,
    headers: all,
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  return { status: response.status, data };
}

async function signIn(email, password) {
  const { status, data } = await request(auth, "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: key },
    body: { email, password },
  });

  return { status, token: data?.access_token, userId: data?.user?.id };
}

async function main() {
  const health = await request(api, "/health");
  check("API answers /health", health.status === 200 && health.data?.status === "ok", `status ${health.status}`);

  const anonymous = await request(api, "/api/v1/accounts");
  check("a request without a token is refused", anonymous.status === 401, `status ${anonymous.status}`);

  const spoofed = await request(api, "/api/v1/accounts", { headers: { "X-User-Id": "00000000-0000-4000-8000-000000000001" } });
  const strict = check("the development user header is not accepted", spoofed.status === 401, `status ${spoofed.status}`);

  if (!strict) {
    throw new Error("the API is not in supabase authentication mode; nothing was written");
  }

  const a = await signIn(process.env.QA_A_EMAIL, process.env.QA_A_PASSWORD);
  const b = await signIn(process.env.QA_B_EMAIL, process.env.QA_B_PASSWORD);
  check("QA-A signs in", a.status === 200 && Boolean(a.token), `status ${a.status}`);
  check("QA-B signs in", b.status === 200 && Boolean(b.token), `status ${b.status}`);

  if (!a.token || !b.token || a.userId === b.userId) {
    throw new Error("two different signed-in users are required");
  }

  const run = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const today = new Date().toISOString().slice(0, 10);
  const balanceOf = async (id) => {
    const { data } = await request(api, "/api/v1/accounts", { token: a.token });

    return Number(data?.find((item) => item.id === id)?.current_balance);
  };

  const account = await request(api, "/api/v1/accounts", {
    method: "POST",
    token: a.token,
    body: { name: `SMOKE ${run}`, type: "checking", currency: "EUR", opening_balance: "100.00", opening_balance_date: today },
  });
  check("QA-A creates an account", account.status === 201, `status ${account.status}`);

  if (account.status !== 201) {
    return;
  }

  const expense = await request(api, "/api/v1/expenses", {
    method: "POST",
    token: a.token,
    body: { title: `SMOKE ${run}`, amount: "12.34", currency: "EUR", expense_date: today, account_id: account.data.id },
  });
  check("QA-A creates an expense on it", expense.status === 201, `status ${expense.status}`);
  check("the balance follows the expense", (await balanceOf(account.data.id)) === 87.66);

  if (expense.status === 201) {
    const read = await request(api, `/api/v1/expenses/${expense.data.id}`, { token: a.token });
    check("QA-A reads the expense back", read.status === 200 && Number(read.data?.amount) === 12.34, `status ${read.status}`);

    const foreign = await request(api, `/api/v1/expenses/${expense.data.id}`, { token: b.token });
    check("QA-B cannot read QA-A's expense", foreign.status === 404, `status ${foreign.status}`);
  }

  const others = await request(api, "/api/v1/accounts", { token: b.token });
  check(
    "QA-B does not see QA-A's account",
    others.status === 200 && !others.data.some((item) => item.id === account.data.id),
    `status ${others.status}`,
  );

  const [year, month] = today.split("-").map(Number);
  const overview = await request(api, `/api/v1/analytics/financial-overview?year=${year}&month=${month}`, { token: a.token });
  check("financial overview answers", overview.status === 200, `status ${overview.status}`);

  const form = new FormData();
  form.append("file", new Blob([PNG_1PX], { type: "image/png" }), "smoke.png");
  const receipt = await request(api, "/api/v1/receipts/upload", { method: "POST", token: a.token, form });
  check("QA-A uploads a receipt image", receipt.status === 201, `status ${receipt.status}`);

  if (receipt.status === 201) {
    const foreign = await request(api, `/api/v1/receipts/${receipt.data.id}`, { token: b.token });
    check("QA-B cannot read QA-A's receipt", foreign.status === 404, `status ${foreign.status}`);

    const removed = await request(api, `/api/v1/receipts/${receipt.data.id}`, { method: "DELETE", token: a.token });
    check("the receipt is removed", removed.status === 204, `status ${removed.status}`);
  }

  if (expense.status === 201) {
    const removed = await request(api, `/api/v1/expenses/${expense.data.id}`, { method: "DELETE", token: a.token });
    check("the expense is removed", removed.status === 204, `status ${removed.status}`);
    check("the balance is restored", (await balanceOf(account.data.id)) === 100);
  }

  // An account with ledger history cannot be deleted; the smoke account is archived instead.
  const archived = await request(api, `/api/v1/accounts/${account.data.id}`, {
    method: "PATCH",
    token: a.token,
    body: { status: "archived" },
  });
  check("the smoke account is archived", archived.status === 200, `status ${archived.status}`);
}

try {
  await main();
} catch (error) {
  // Only the error class is printed: network messages can contain host names.
  check("the run completed", false, error.cause?.code ?? (error.name === "Error" ? error.message : error.name));
}

console.log(failed === 0 ? "\nSMOKE: PASS" : `\nSMOKE: FAIL (${failed} check(s))`);
process.exit(failed === 0 ? 0 : 1);
