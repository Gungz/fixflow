#!/usr/bin/env node
/**
 * Opt-in live smoke tests for FixFlow.
 *
 * These are NOT part of `npm test` and are never run automatically.
 * They call real services and may spend credits or create Convex records.
 *
 * Usage: npm run smoke:<command> -- [flags]
 */

import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";

const api = anyApi;

function parseFlags(tokens) {
  const flags = {};
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected argument: ${token}`);
    }
    const raw = token.slice(2);
    const eq = raw.indexOf("=");
    const name = eq === -1 ? raw : raw.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : raw.slice(eq + 1);

    if (["live", "verify", "branch", "diagnose", "help"].includes(name)) {
      flags[name] = inlineValue === undefined ? true : inlineValue !== "false";
      continue;
    }
    if (["symptom", "url"].includes(name)) {
      const value = inlineValue ?? tokens[++i];
      if (!value || (inlineValue === undefined && value.startsWith("--"))) {
        throw new Error(`Missing value for --${name}`);
      }
      flags[name] = value;
      continue;
    }
    throw new Error(`Unknown flag: --${name}`);
  }
  return flags;
}

function env(name) {
  return (process.env[name] ?? "").trim();
}

function requireEnv(name) {
  const value = env(name);
  if (!value) {
    throw new Error(
      `${name} is not set. Add it to .env.local and run this via its npm script.`,
    );
  }
  return value;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(url, init = {}, timeoutMs = 30000) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function convexClient() {
  return new ConvexHttpClient(requireEnv("NEXT_PUBLIC_CONVEX_URL"));
}

function appUrl() {
  return (env("NEXT_PUBLIC_APP_URL") || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
}

function extractBranch(markup) {
  const match = markup.match(
    /DiagnosticBranch\s*\(\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*("(?:[^"\\]|\\.)*"))?(?:\s*,\s*("(?:[^"\\]|\\.)*"))?/,
  );
  if (!match) return null;
  try {
    return {
      question: JSON.parse(match[1]),
      yesLabel: match[2] ? JSON.parse(match[2]) : "Yes",
      noLabel: match[3] ? JSON.parse(match[3]) : "No",
    };
  } catch {
    return null;
  }
}

async function workerCommand(flags) {
  const base = (
    env("LUXOR_WORKER_URL") || "http://localhost:8787"
  ).replace(/\/+$/, "");

  const healthResponse = await request(`${base}/health`, {}, 15000);
  const health = await readJson(healthResponse);
  assert(
    healthResponse.ok && health.ok === true,
    `Worker health check failed (${healthResponse.status}): ${JSON.stringify(health)}`,
  );
  console.log(`[ok] worker health: ${base}/health`);

  if (!flags.verify) {
    console.log(
      "[skip] real Luxor sandbox check. Re-run with `-- --verify` to spend one sandbox run.",
    );
    return;
  }

  console.log("[live] requesting one Luxor Sandbox verification...");
  const response = await request(
    `${base}/verify`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        label: "Smoke test max load",
        code: "print(round(12 * 2, 2))",
      }),
    },
    90000,
  );
  const payload = await readJson(response);
  assert(
    response.ok,
    `Luxor worker /verify failed (${response.status}): ${JSON.stringify(payload)}`,
  );
  assert(
    payload.exit_code === 0,
    `Luxor verification exited ${payload.exit_code}: ${payload.stderr ?? ""}`,
  );
  assert(
    String(payload.stdout ?? "").trim() === "24",
    `Unexpected Luxor stdout: ${JSON.stringify(payload.stdout)}`,
  );
  assert(
    typeof payload.sandbox_id === "string" && payload.sandbox_id.length > 0,
    "Luxor worker returned no sandbox_id",
  );
  console.log(
    `[ok] Luxor sandbox verified: label=${payload.label} stdout=${String(payload.stdout).trim()} sandbox_id=${payload.sandbox_id}`,
  );
}

async function webCommand(flags) {
  const base = appUrl();
  const pageResponse = await request(base, {}, 15000);
  assert(
    pageResponse.ok,
    `App URL ${base} returned ${pageResponse.status}. Is Next.js running?`,
  );
  console.log(`[ok] app reachable: ${base} (${pageResponse.status})`);

  const client = convexClient();
  const missing = await client.query(api.sessions.getBySlug, {
    slug: "__fixflow_smoke_missing__",
  });
  assert(missing === null, "Unexpected session for smoke sentinel slug");
  console.log("[ok] Convex query reachable");

  if (!flags.live) {
    console.log(
      "[skip] live diagnosis. Re-run with `-- --live` to call Nebius and create a session.",
    );
    return;
  }

  const symptom =
    flags.symptom || "My lamp flickers when I switch it on";
  console.log(`[live] starting diagnosis for: ${symptom}`);
  const created = await client.mutation(api.sessions.create, {
    symptom,
    source: "web",
  });
  const result = await client.action(api.actions.startDiagnosis, {
    sessionId: created.sessionId,
  });
  assert(
    typeof result.markup === "string" && result.markup.includes("Board("),
    "Diagnosis returned no OpenUI Board markup",
  );
  assert(
    result.markup.includes("SafetyBanner("),
    "Diagnosis board is missing SafetyBanner",
  );
  assert(
    result.fallbackUsed === false,
    "Diagnosis used the fallback board (check Nebius env vars on Convex)",
  );
  console.log(`[ok] diagnosis board generated: ${base}/s/${created.slug}`);

  if (flags.branch) {
    const branch = extractBranch(result.markup);
    assert(
      branch,
      "Board has no DiagnosticBranch to answer; rerun without --branch or try another symptom",
    );
    const next = await client.action(api.actions.submitBranch, {
      sessionId: created.sessionId,
      question: branch.question,
      answer: branch.yesLabel,
    });
    assert(
      typeof next.markup === "string" && next.markup.includes("Board("),
      "Branch answer returned no OpenUI Board markup",
    );
    assert(
      next.fallbackUsed === false,
      "Branch answer used the fallback board (check Nebius env vars on Convex)",
    );
    console.log(
      `[ok] branch answered (${branch.yesLabel}) and next board generated`,
    );
  }

  const boardResponse = await request(`${base}/s/${created.slug}`, {}, 15000);
  assert(
    boardResponse.ok,
    `Board page returned ${boardResponse.status}`,
  );
  console.log(`[ok] board page reachable: ${base}/s/${created.slug}`);
}

async function safetyCommand(flags) {
  const client = convexClient();
  const symptom = flags.symptom || "I smell gas near the stove";
  console.log(`[live] starting safety-gate diagnosis for: ${symptom}`);
  const created = await client.mutation(api.sessions.create, {
    symptom,
    source: "web",
  });
  const result = await client.action(api.actions.startDiagnosis, {
    sessionId: created.sessionId,
  });
  assert(result.safetyBlocked === true, "Safety gate did not trigger");
  assert(
    result.markup.includes('SafetyBanner("call_pro"'),
    "Board does not contain a call_pro SafetyBanner",
  );
  assert(
    !result.markup.includes("DiagnosticBranch"),
    "Hazard board must not include DIY DiagnosticBranch steps",
  );
  const view = await client.query(api.sessions.getBySlug, {
    slug: created.slug,
  });
  const luxorEvents = (view?.events ?? []).filter(
    (event) => event.role === "luxor",
  );
  assert(
    luxorEvents.length === 0,
    "Hazard board should not have called Luxor verification",
  );
  console.log(
    `[ok] safety gate blocked DIY steps with no Luxor call: ${appUrl()}/s/${created.slug}`,
  );
}

async function luxorCommand(flags) {
  const client = convexClient();
  const symptom = flags.symptom || "Daikin AC blinking E4";
  console.log(
    `[live] starting Luxor verification diagnosis for: ${symptom}`,
  );
  const created = await client.mutation(api.sessions.create, {
    symptom,
    source: "web",
  });
  const result = await client.action(api.actions.startDiagnosis, {
    sessionId: created.sessionId,
  });
  assert(
    result.fallbackUsed === false,
    "Diagnosis used the fallback board (check Nebius env vars on Convex)",
  );
  assert(
    result.markup.includes("VerifyReceipt("),
    "Board has no VerifyReceipt; check LUXOR_WORKER_URL and LUXOR_API_KEY",
  );
  const view = await client.query(api.sessions.getBySlug, {
    slug: created.slug,
  });
  const luxorEvent = (view?.events ?? []).find(
    (event) => event.role === "luxor" && event.luxorRunId,
  );
  assert(luxorEvent, "No persisted Luxor event with luxorRunId was found");
  assert(
    result.markup.includes(luxorEvent.luxorRunId),
    "Board VerifyReceipt does not reference the persisted sandbox_id",
  );
  console.log(
    `[ok] Luxor receipt verified: sandbox_id=${luxorEvent.luxorRunId} (${luxorEvent.text})`,
  );
  console.log(`[ok] board: ${appUrl()}/s/${created.slug}`);
}

async function firecrawlCommand(flags) {
  const url = flags.url || "https://example.com";
  const apiKey = requireEnv("FIRECRAWL_API_KEY");
  console.log(`[live] scraping one page with Firecrawl: ${url}`);
  const response = await request(
    "https://api.firecrawl.dev/v2/scrape",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ url, formats: ["markdown"] }),
    },
    60000,
  );
  const payload = await readJson(response);
  assert(
    response.ok && payload.success !== false,
    `Firecrawl scrape failed (${response.status}): ${JSON.stringify(payload)}`,
  );
  const markdown = payload.data?.markdown ?? "";
  assert(
    typeof markdown === "string" && markdown.trim().length > 0,
    "Firecrawl returned empty markdown",
  );
  console.log(
    `[ok] Firecrawl scrape: title=${JSON.stringify(payload.data?.metadata?.title ?? "")} chars=${markdown.length}`,
  );

  if (!flags.diagnose) {
    console.log(
      "[skip] app diagnosis with URL. Re-run with `-- --url <url> --diagnose` to call Convex/Nebius.",
    );
    return;
  }

  const client = convexClient();
  const symptom = `${flags.symptom || "Check this manual"} ${url}`;
  console.log(`[live] starting URL diagnosis for: ${symptom}`);
  const created = await client.mutation(api.sessions.create, {
    symptom,
    source: "web",
  });
  const result = await client.action(api.actions.startDiagnosis, {
    sessionId: created.sessionId,
  });
  assert(
    typeof result.markup === "string" && result.markup.includes("Board("),
    "Diagnosis returned no OpenUI Board markup",
  );
  assert(
    result.fallbackUsed === false,
    "Diagnosis used the fallback board (check FIRECRAWL_API_KEY and Nebius env vars on Convex)",
  );
  console.log(`[ok] URL diagnosis board: ${appUrl()}/s/${created.slug}`);
}

async function linqCommand() {
  const required = [
    "LINQ_API_V3_API_KEY",
    "LINQ_WEBHOOK_SECRET",
    "NEXT_PUBLIC_APP_URL",
  ];
  for (const name of required) {
    console.log(
      env(name)
        ? `[ok] ${name} is set locally`
        : `[warn] ${name} is blank locally (make sure it is set on the Convex deployment)`,
    );
  }

  const siteUrl = requireEnv("NEXT_PUBLIC_CONVEX_SITE_URL").replace(
    /\/+$/,
    "",
  );
  const webhookUrl = `${siteUrl}/webhooks/linq`;
  const response = await request(
    webhookUrl,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    },
    15000,
  );
  assert(
    response.status === 401,
    `Unsigned webhook request should return 401, got ${response.status}. Check that Convex functions are pushed.`,
  );
  console.log(
    `[ok] Linq webhook endpoint rejects unsigned requests: ${webhookUrl}`,
  );
  console.log(
    "[manual] Real SMS remains manual: text the Linq number from the test phone, open the reply link, then reply YES/NO and watch the board update.",
  );
}

async function monidCommand(flags) {
  const apiKey = requireEnv("MONID_API_KEY");
  const symptom = flags.symptom || "Daikin AC blinking E4";
  const query = `${symptom} repair guide`;
  const errorCode = symptom.match(/\b([A-Z]{1,2}\d{1,2})\b/)?.[1] ?? null;

  const runMonid = async (provider, endpoint, input) => {
    const response = await request(
      "https://api.monid.ai/v1/run",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ provider, endpoint, input, maxCost: 0 }),
      },
      90000,
    );
    const payload = await readJson(response);
    const providerStatus = payload?.providerResponse?.httpStatus ?? 0;
    assert(
      response.ok &&
        providerStatus < 400 &&
        payload?.status === "COMPLETED",
      `Monid ${provider} ${endpoint} failed (${response.status}${providerStatus ? `, provider ${providerStatus}` : ""}): ${JSON.stringify(payload)}`,
    );
    return payload.output;
  };

  console.log(`[live] searching YouTube through Monid for: ${query}`);
  const search = await runMonid("sft", "/free/youtube/search", {
    body: { query, limit: 5 },
  });
  const videos = search?.videos ?? search?.results ?? search?.items ?? [];
  assert(
    Array.isArray(videos) && videos.length > 0,
    "Monid YouTube search returned no videos",
  );
  console.log(
    `[ok] Monid YouTube search: ${videos.length} candidate(s), top=${JSON.stringify(videos[0]?.title ?? "")}`,
  );

  for (const video of videos.slice(0, 3)) {
    const url =
      video?.url ||
      (video?.id ? `https://www.youtube.com/watch?v=${video.id}` : "");
    if (!url) continue;
    try {
      console.log(`[live] fetching transcript through Monid: ${url}`);
      const transcript = await runMonid("sft", "/free/youtube/transcript", {
        body: { video: url, language: "en" },
      });
      const text = String(
        transcript?.text ??
          (Array.isArray(transcript?.segments)
            ? transcript.segments.map((segment) => segment.text ?? "").join(" ")
            : ""),
      );
      assert(text.trim().length > 0, "Monid transcript was empty");
      if (
        errorCode &&
        !new RegExp(`\\b${errorCode}\\b`, "i").test(text)
      ) {
        console.log(
          `[skip] transcript does not mention ${errorCode}: ${JSON.stringify(video?.title ?? "")}`,
        );
        continue;
      }
      console.log(
        `[ok] Monid verified transcript: title=${JSON.stringify(video?.title ?? "")} url=${url} chars=${text.length}`,
      );
      return;
    } catch (error) {
      console.log(
        `[skip] transcript failed for ${url}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  throw new Error(
    `No Monid video transcript verified for ${JSON.stringify(symptom)}`,
  );
}

function printHelp() {
  console.log(`FixFlow opt-in smoke tests

Usage: npm run smoke:<command> -- [flags]

Commands:
  worker      Check worker /health. Add --verify to run one real Luxor Sandbox.
  web         Check app + Convex reachability. Add --live to run a real Nebius diagnosis.
              Optional: --symptom "..." --branch
  safety      Verify a hazard triggers call_pro without Luxor/Nebius calls (no external credits).
  luxor       Run a real Luxor verification end to end (spends one sandbox + Nebius tokens).
  firecrawl   Scrape one URL with Firecrawl (spends one scrape). Add --diagnose to run the app URL path.
              Optional: --url <url> --symptom "..."
  linq        Config preflight for Linq; verifies the webhook endpoint rejects unsigned requests.
              Real SMS still requires manual sending from a verified phone.
  monid       Search YouTube through Monid and verify a transcript (free tier). Optional: --symptom "..."

Scripts load .env.local automatically via the npm scripts.`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    printHelp();
    return;
  }
  const flags = parseFlags(rest);
  if (flags.help) {
    printHelp();
    return;
  }

  switch (command) {
    case "worker":
      await workerCommand(flags);
      break;
    case "web":
      await webCommand(flags);
      break;
    case "safety":
      await safetyCommand(flags);
      break;
    case "luxor":
      await luxorCommand(flags);
      break;
    case "firecrawl":
      await firecrawlCommand(flags);
      break;
    case "linq":
      await linqCommand();
      break;
    case "monid":
      await monidCommand(flags);
      break;
    default:
      throw new Error(`Unknown command: ${command}. Run with --help.`);
  }
}

main().catch((error) => {
  console.error(
    `[fail] ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
