#!/usr/bin/env node

import http from 'node:http';
import https from 'node:https';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const rank = (p / 100) * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return sorted[low];
  const weight = rank - low;
  return sorted[low] * (1 - weight) + sorted[high] * weight;
}

function summarize(latencies, statusCounts, wallMs, concurrency) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const total = latencies.length;
  let ok = 0;
  let clientErr = 0;
  let serverErr = 0;
  let networkErr = 0;
  for (const [code, count] of Object.entries(statusCounts)) {
    if (code === 'NETWORK') networkErr += count;
    else if (code.startsWith('2')) ok += count;
    else if (code.startsWith('4')) clientErr += count;
    else serverErr += count;
  }
  const rps = wallMs > 0 ? (total / wallMs) * 1000 : 0;
  return {
    concurrency,
    total,
    ok,
    clientErr,
    serverErr,
    networkErr,
    errorRate: total > 0 ? (total - ok) / total : 0,
    wallMs: Math.round(wallMs),
    rps: Number(rps.toFixed(1)),
    p50: Math.round(percentile(sorted, 50)),
    p75: Math.round(percentile(sorted, 75)),
    p90: Math.round(percentile(sorted, 90)),
    p95: Math.round(percentile(sorted, 95)),
    p99: Math.round(percentile(sorted, 99)),
    max: total > 0 ? Math.round(sorted[sorted.length - 1]) : 0,
    statusCounts,
  };
}

function requestOnce(agent, target) {
  return new Promise((resolve) => {
    const started = process.hrtime.bigint();
    const req = target.client.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.path,
        method: target.method,
        agent,
        headers: target.headers,
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
          resolve({ status: String(res.statusCode), ms: elapsed });
        });
      }
    );
    req.on('error', () => {
      const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
      resolve({ status: 'NETWORK', ms: elapsed });
    });
    req.end();
  });
}

async function runStage(target, concurrency, durationMs, timeoutMs) {
  const agent = new target.client.Agent({ keepAlive: true, maxSockets: concurrency, timeout: timeoutMs });
  const latencies = [];
  const statusCounts = {};
  let stop = false;
  const deadline = Date.now() + durationMs;

  async function worker() {
    while (!stop) {
      if (Date.now() >= deadline) break;
      const result = await requestOnce(agent, target);
      latencies.push(result.ms);
      statusCounts[result.status] = (statusCounts[result.status] || 0) + 1;
    }
  }

  const startedAt = Date.now();
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const wallMs = Date.now() - startedAt;
  stop = true;
  agent.destroy();
  return summarize(latencies, statusCounts, wallMs, concurrency);
}

function buildTarget(url, method, headers) {
  const parsed = new URL(url);
  const client = parsed.protocol === 'https:' ? https : http;
  return {
    client,
    hostname: parsed.hostname,
    port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
    path: `${parsed.pathname}${parsed.search}`,
    method,
    headers: { connection: 'keep-alive', ...headers },
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const baseUrl = args.url || 'http://localhost:5000';
  const path = args.path || '/health';
  const method = (args.method || 'GET').toUpperCase();
  const stages = (args.stages || '10,25,50,100,200,300,500')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  const stageSeconds = Number(args.duration || 20);
  const warmupSeconds = Number(args.warmup || 5);
  const abortRate = Number(args.abort || 0.35);
  const timeoutMs = Number(args.timeout || 30000);
  const label = args.label || `${method} ${path}`;

  const url = `${baseUrl.replace(/\/$/, '')}${path}`;
  const target = buildTarget(url, method, {});

  console.log(JSON.stringify({ event: 'start', label, url, stages, stageSeconds, warmupSeconds, abortRate }));

  const results = [];
  let aborted = false;

  if (warmupSeconds > 0) {
    const warm = await runStage(target, 5, warmupSeconds * 1000, timeoutMs);
    console.log(JSON.stringify({ event: 'warmup', label, ...warm }));
  }

  for (const c of stages) {
    const stage = await runStage(target, c, stageSeconds * 1000, timeoutMs);
    results.push(stage);
    console.log(JSON.stringify({ event: 'stage', label, ...stage }));
    if (stage.total > 50 && stage.errorRate > abortRate) {
      console.log(JSON.stringify({ event: 'abort', label, concurrency: c, errorRate: stage.errorRate }));
      aborted = true;
      break;
    }
  }

  console.log(JSON.stringify({ event: 'summary', label, aborted, results }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: 'fatal', message: err.message }));
  process.exit(1);
});
