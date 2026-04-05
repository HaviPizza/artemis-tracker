import {
  loadTrajectory,
  getTrajectory,
  getOrionState,
  getMoonPositionEME2000,
  getTrajectoryIndex,
  buildProjection,
  getMissionPhase,
} from "./ephemeris.js";

let canvas, ctx;
let overlay, octx;
let projection = null;
let projectedTrajectory = []; // pre-computed {x, y} for each vector
let lastRenderTime = 0;
const _initScale = window.visualViewport ? window.visualViewport.scale : 1;
let baseWidth = Math.round(window.innerWidth * _initScale);
let baseHeight = Math.round(window.innerHeight * _initScale);
let cachedScene = null;

let isLive = true;
let scrubTime = null; // unix seconds, used in manual slider mode
let slider = null;
let liveBtn = null;

// Body size scaling
// 1.0 = true scale relative to the trajectory coordinate space (km).
// Increase to make bodies more visible.
const BODY_SCALE = 1.0;

// Pixel to km multiplier
const KM_MULTIPLIER = 1.5;

async function init() {
  canvas = document.getElementById("tracker");
  ctx = canvas.getContext("2d");
  overlay = document.getElementById("overlay");
  octx = overlay.getContext("2d");

  resizeCanvas();
  window.addEventListener("resize", () => {
    // Skip layout recalc when the resize is caused by pinch zoom
    const vv = window.visualViewport;
    if (vv && Math.abs(vv.scale - 1) > 0.01) return;
    baseWidth = window.innerWidth;
    baseHeight = window.innerHeight;
    resizeCanvas();
    lastRenderTime = 0;
  });

  const traj = await loadTrajectory();
  projection = buildProjection(traj.vectors);

  // Pre-project all trajectory points
  projectedTrajectory = traj.vectors.map((v) =>
    projection.project(v.x, v.y, v.z),
  );

  requestAnimationFrame(render);

  slider = document.getElementById("time-slider");
  liveBtn = document.getElementById("live-btn");

  const minTime = traj.vectors[0].t;
  const maxTime = traj.vectors[traj.vectors.length - 1].t;
  slider.min = minTime;
  slider.max = maxTime;
  slider.step = 60;
  slider.value = Math.min(Math.max(Date.now() / 1000, minTime), maxTime);

  slider.addEventListener("input", () => {
    isLive = false;
    scrubTime = parseFloat(slider.value);
    updateLiveButton();
    lastRenderTime = 0;
  });

  liveBtn.addEventListener("click", () => {
    if (!isLive) {
      isLive = true;
      scrubTime = null;
      updateLiveButton();
      lastRenderTime = 0;
    }
  });

  updateLiveButton();
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  for (const c of [canvas, overlay]) {
    c.width = baseWidth * dpr;
    c.height = baseHeight * dpr;
    c.style.width = baseWidth + "px";
    c.style.height = baseHeight + "px";
  }
  ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx = overlay.getContext("2d");
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function pxPerKm() {
  const b = projection.bounds;
  const w = baseWidth;
  const h = baseHeight;
  if (h > w) {
    // After 90 deg CW rotation (portrait mode)
    // the trajectory x-range fills height and y-range fills width
    return Math.min(w / b.height, h / b.width) * KM_MULTIPLIER;
  }
  return Math.min(w, h) / Math.max(b.width, b.height) * KM_MULTIPLIER;
}

function worldToCanvas(wx, wy) {
  const b = projection.bounds;
  const w = baseWidth;
  const h = baseHeight;
  const scale = pxPerKm();

  let dx = wx - b.centerX;
  let dy = wy - b.centerY;

  // Check if portrait mode and rotate 90 degs (dx, dy) -> (dy, -dx)
  if (window.innerHeight > window.innerWidth) {
    const tmp = dx;
    dx = dy;
    dy = -tmp;
  }

  return {
    cx: w / 2 + dx * scale,
    cy: h / 2 - dy * scale,
  };
}

function render(timestamp) {
  requestAnimationFrame(render);

  // Recompute positions and redraw static scene at 1fps
  if (timestamp - lastRenderTime >= 1000) {
    lastRenderTime = timestamp;

    const now = isLive ? Date.now() / 1000 : scrubTime;

    if (isLive && slider) {
      const clampedNow = Math.min(Math.max(now, parseFloat(slider.min)), parseFloat(slider.max));
      slider.value = clampedNow;
    }
    const traj = getTrajectory();
    const orion = getOrionState(now);
    const moon3d = getMoonPositionEME2000(now);
    const moonProj = projection.project(moon3d.x, moon3d.y, moon3d.z);
    const orionProj = projection.project(orion.x, orion.y, orion.z);
    const earthProj = projection.project(0, 0, 0);
    const scale = pxPerKm();

    // Cache the scene so we can use the computed data in higher freq updates
    cachedScene = {
      orionPos: worldToCanvas(orionProj.x, orionProj.y),
      moonPos:  worldToCanvas(moonProj.x,  moonProj.y),
      earthPos: worldToCanvas(earthProj.x, earthProj.y),
      earthRadius: Math.max(2, BODY_SCALE * 6371 * scale),
      moonRadius:  Math.max(1, BODY_SCALE * 1737 * scale),
      currentIdx: getTrajectoryIndex(now),
    };

    updateHUD(orion, now, traj.launch);
    drawScene(cachedScene);
  }

  if (!cachedScene) return;

  drawOrionPulse(cachedScene.orionPos, timestamp);
}

function drawScene(scene) {
  const { orionPos, moonPos, earthPos, earthRadius, moonRadius, currentIdx } = scene;
  const w = baseWidth;
  const h = baseHeight;

  // 1. Background
  ctx.fillStyle = "#05070f";
  ctx.fillRect(0, 0, w, h);

  // 2. Moon orbital arc
  const moonArc = projection.moonArc;
  ctx.strokeStyle = "rgba(207, 171, 98, 0.3)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  for (let i = 0; i < moonArc.length; i++) {
    const p = worldToCanvas(moonArc[i].x, moonArc[i].y);
    if (i === 0) ctx.moveTo(p.cx, p.cy);
    else ctx.lineTo(p.cx, p.cy);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Earth to moon dashed line
  ctx.save();
  ctx.setLineDash([8, 12]);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(earthPos.cx, earthPos.cy);
  ctx.lineTo(moonPos.cx, moonPos.cy);
  ctx.stroke();
  ctx.restore();

  // 3b. Earth to trajectory-start dashed line (ascent data gap)
  ctx.save();
  ctx.setLineDash([3, 6]);
  ctx.strokeStyle = "rgba(100, 140, 200, 0.25)";
  ctx.lineWidth = 1;
  const trajStartC = worldToCanvas(projectedTrajectory[0].x, projectedTrajectory[0].y);
  ctx.beginPath();
  ctx.moveTo(earthPos.cx, earthPos.cy);
  ctx.lineTo(trajStartC.cx, trajStartC.cy);
  ctx.stroke();
  ctx.restore();

  // 4. Full trajectory (dim)
  ctx.strokeStyle = "rgba(100, 140, 200, 0.3)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < projectedTrajectory.length; i++) {
    const p = worldToCanvas(projectedTrajectory[i].x, projectedTrajectory[i].y);
    if (i === 0) ctx.moveTo(p.cx, p.cy);
    else ctx.lineTo(p.cx, p.cy);
  }
  ctx.stroke();

  // 5. Travelled portion (bright)
  if (currentIdx > 0) {
    ctx.strokeStyle = "rgba(140, 180, 255, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= currentIdx; i++) {
      const p = worldToCanvas(projectedTrajectory[i].x, projectedTrajectory[i].y);
      if (i === 0) ctx.moveTo(p.cx, p.cy);
      else ctx.lineTo(p.cx, p.cy);
    }
    ctx.lineTo(orionPos.cx, orionPos.cy);
    ctx.stroke();
  }

  // 6. Earth
  ctx.save();
  ctx.shadowBlur = 6;
  ctx.shadowColor = "#2255bb";
  const earthGrad = ctx.createRadialGradient(earthPos.cx, earthPos.cy, 0, earthPos.cx, earthPos.cy, earthRadius);
  earthGrad.addColorStop(0, "#5599ff");
  earthGrad.addColorStop(1, "#1c3567");
  ctx.fillStyle = earthGrad;
  ctx.beginPath();
  ctx.arc(earthPos.cx, earthPos.cy, earthRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "rgba(160, 190, 230, 0.6)";
  ctx.font = "11px monospace";
  ctx.fillText("Earth", earthPos.cx + 12, earthPos.cy + 4);

  // 7. Moon
  ctx.save();
  ctx.shadowBlur = 6;
  ctx.shadowColor = "#555555";
  const moonGrad = ctx.createRadialGradient(moonPos.cx, moonPos.cy, 0, moonPos.cx, moonPos.cy, moonRadius);
  moonGrad.addColorStop(0, "#cccccc");
  moonGrad.addColorStop(1, "#555555");
  ctx.fillStyle = moonGrad;
  ctx.beginPath();
  ctx.arc(moonPos.cx, moonPos.cy, moonRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "rgba(160, 190, 230, 0.6)";
  ctx.font = "11px monospace";
  ctx.fillText("Moon", moonPos.cx + 10, moonPos.cy + 4);

  // 8. Orion marker
  ctx.save();
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#ffaa55";
  ctx.fillStyle = "#ff9944";
  ctx.beginPath();
  ctx.arc(orionPos.cx, orionPos.cy, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "rgba(255, 170, 85, 0.8)";
  ctx.font = "11px monospace";
  ctx.fillText("Orion", orionPos.cx + 8, orionPos.cy - 8);
}

function drawOrionPulse(orionPos, timestamp) {
  const duration = 5000;
  const startRadius = 4;
  const endRadius = 12;

  const progress = (timestamp % duration) / duration;
  const radius = startRadius + (endRadius - startRadius) * progress;
  const alpha = 1 - progress;

  octx.clearRect(0, 0, baseWidth, baseHeight);
  octx.beginPath();
  octx.arc(orionPos.cx, orionPos.cy, radius, 0, Math.PI * 2);
  octx.strokeStyle = `rgba(255, 153, 68, ${alpha})`;
  octx.stroke();
}

function updateLiveButton() {
  if (!liveBtn) return;
  liveBtn.classList.toggle("is-live", isLive);
}

function updateHUD(orion, now, launchTime) {
  const met = now - launchTime;
  const phase = getMissionPhase(now, orion.distMoon);

  setText("met", formatMET(met));
  setText("phase", phase);
  setText("dist-earth", formatDistance(orion.distEarth));
  setText("dist-moon", formatDistance(orion.distMoon));
  setText("speed", orion.speed.toFixed(3) + " km/s");
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function formatMET(seconds) {
  if (seconds < 0) return "T-" + formatDuration(-seconds);
  return "T+" + formatDuration(seconds);
}

function formatDuration(s) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d > 0) parts.push(d + "d");
  parts.push(h + "h");
  parts.push(String(m).padStart(2, "0") + "m");
  return parts.join(" ");
}

function formatDistance(km) {
  return Math.round(km).toLocaleString("en-US") + " km";
}

init();
