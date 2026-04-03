#!/usr/bin/env node
// Converts a NASA CCSDS OEM ephemeris file (HTML-wrapped) into a compact JSON
// trajectory file for the Artemis II tracker.
//
// Usage: node scripts/process-ephemeris.js <path-to-oem.asc> [output.json]

import { readFileSync, writeFileSync } from "fs";

const INPUT = process.argv[2];
const OUTPUT = process.argv[3] || "data/orion.json";

if (!INPUT) {
  console.error("Usage: node scripts/process-ephemeris.js <oem-file> [output.json]");
  process.exit(1);
}

const raw = readFileSync(INPUT, "utf-8");

// 1. Extract content between <pre> and </pre> tags
const preMatch = raw.match(/<pre>([\s\S]*?)<\/pre>/i);
const text = preMatch ? preMatch[1] : raw;

// 2. Parse state vectors — lines starting with a date
const vectorRe =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/;

const allVectors = [];
for (const line of text.split("\n")) {
  const m = line.trim().match(vectorRe);
  if (!m) continue;
  const t = new Date(m[1] + "Z").getTime() / 1000; // UTC unix seconds
  allVectors.push({
    t,
    x: parseFloat(m[2]),
    y: parseFloat(m[3]),
    z: parseFloat(m[4]),
    vx: parseFloat(m[5]),
    vy: parseFloat(m[6]),
    vz: parseFloat(m[7]),
  });
}

console.log(`Parsed ${allVectors.length} state vectors`);
console.log(
  `  Start: ${new Date(allVectors[0].t * 1000).toISOString()}`,
);
console.log(
  `  End:   ${new Date(allVectors[allVectors.length - 1].t * 1000).toISOString()}`,
);

// 3. Downsample to ~10-minute intervals (600 s), always keeping first & last
const MIN_GAP = 600; // seconds
const sampled = [allVectors[0]];
for (let i = 1; i < allVectors.length - 1; i++) {
  if (allVectors[i].t - sampled[sampled.length - 1].t >= MIN_GAP) {
    sampled.push(allVectors[i]);
  }
}
sampled.push(allVectors[allVectors.length - 1]);

console.log(`Downsampled to ${sampled.length} vectors (${MIN_GAP}s min gap)`);

// 4. Round and write output
const round = (v, d) => parseFloat(v.toFixed(d));
const vectors = sampled.map((v) => ({
  t: round(v.t, 3),
  x: round(v.x, 2),
  y: round(v.y, 2),
  z: round(v.z, 2),
  vx: round(v.vx, 3),
  vy: round(v.vy, 3),
  vz: round(v.vz, 3),
}));

const output = {
  launch: 1775082900, // 2026-04-01T22:35:00Z
  vectors,
};

writeFileSync(OUTPUT, JSON.stringify(output));
const sizeKB = (Buffer.byteLength(JSON.stringify(output)) / 1024).toFixed(1);
console.log(`Wrote ${OUTPUT} (${sizeKB} KB, ${vectors.length} vectors)`);
