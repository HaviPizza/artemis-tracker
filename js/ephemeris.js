let trajectory = null; // { launch, vectors[] }
let apogeeTime = null; // unix time of maximum Earth distance

export async function loadTrajectory() {
  const resp = await fetch("data/orion.json");
  trajectory = await resp.json();

  // Find the vector with the greatest distance from Earth
  const v = trajectory.vectors;
  let maxDist = -Infinity, maxIdx = 0;
  for (let i = 0; i < v.length; i++) {
    const d = v[i].x ** 2 + v[i].y ** 2 + v[i].z ** 2;
    if (d > maxDist) { maxDist = d; maxIdx = i; }
  }
  apogeeTime = v[maxIdx].t;

  return trajectory;
}

export function getTrajectory() {
  return trajectory;
}

export function getOrionState(unixTime) {
  const v = trajectory.vectors;
  const n = v.length;

  // Clamp to data range
  if (unixTime <= v[0].t) return makeState(v[0], unixTime, true);
  if (unixTime >= v[n - 1].t) return makeState(v[n - 1], unixTime, true);

  // Binary search for bracketing pair
  let lo = 0,
    hi = n - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (v[mid].t <= unixTime) lo = mid;
    else hi = mid;
  }

  const a = v[lo],
    b = v[hi];
  const alpha = (unixTime - a.t) / (b.t - a.t);

  return makeState(
    {
      x: a.x + alpha * (b.x - a.x),
      y: a.y + alpha * (b.y - a.y),
      z: a.z + alpha * (b.z - a.z),
      vx: a.vx + alpha * (b.vx - a.vx),
      vy: a.vy + alpha * (b.vy - a.vy),
      vz: a.vz + alpha * (b.vz - a.vz),
      t: unixTime,
    },
    unixTime,
    false,
  );
}

function makeState(pt, unixTime, clamped) {
  const speed = Math.sqrt(pt.vx ** 2 + pt.vy ** 2 + pt.vz ** 2);
  const distEarth = Math.sqrt(pt.x ** 2 + pt.y ** 2 + pt.z ** 2);
  const moon = getMoonPositionEME2000(unixTime);
  const dx = pt.x - moon.x,
    dy = pt.y - moon.y,
    dz = pt.z - moon.z;
  const distMoon = Math.sqrt(dx ** 2 + dy ** 2 + dz ** 2);
  return { x: pt.x, y: pt.y, z: pt.z, speed, distEarth, distMoon, clamped };
}

// Find the index of the last vector at or before unixTime
export function getTrajectoryIndex(unixTime) {
  const v = trajectory.vectors;
  if (unixTime <= v[0].t) return 0;
  if (unixTime >= v[v.length - 1].t) return v.length - 1;
  let lo = 0,
    hi = v.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (v[mid].t <= unixTime) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Moon position (Meeus Chapter 47, simplified)

const DEG = Math.PI / 180;

export function getMoonPositionEME2000(unixTime) {
  // Julian data from unix timestamp
  const JD = unixTime / 86400 + 2440587.5;
  const T = (JD - 2451545.0) / 36525.0;
  const T2 = T * T;
  const T3 = T2 * T;
  const T4 = T3 * T;

  // Fundamental arguments (degrees)
  let Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000;
  let D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000;
  let M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000;
  let Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000;
  let F = 93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000;

  // Normalize to 0-360
  Lp = ((Lp % 360) + 360) % 360;
  D = ((D % 360) + 360) % 360;
  M = ((M % 360) + 360) % 360;
  Mp = ((Mp % 360) + 360) % 360;
  F = ((F % 360) + 360) % 360;

  // Eccentricity correction
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const E2 = E * E;

  // Convert to radians
  const Dr = D * DEG,
    Mr = M * DEG,
    Mpr = Mp * DEG,
    Fr = F * DEG;

  // Periodic terms for longitude (Σl) and distance (Σr)
  // [D, M, Mp, F, sinCoeff, cosCoeff]
  const LR_TERMS = [
    [0, 0, 1, 0, 6288774, -20905355],
    [2, 0, -1, 0, 1274027, -3699111],
    [2, 0, 0, 0, 658314, -2955968],
    [0, 0, 2, 0, 213618, -569925],
    [0, 1, 0, 0, -185116, 48888],
    [0, 0, 0, 2, -114332, -3149],
    [2, 0, -2, 0, 58793, 246158],
    [2, -1, -1, 0, 57066, -152138],
    [2, 0, 1, 0, 53322, -170733],
    [2, -1, 0, 0, 45758, -204586],
    [0, 1, -1, 0, -40923, -129620],
    [1, 0, 0, 0, -34720, 108743],
    [0, 1, 1, 0, -30383, 104755],
  ];

  // Periodic terms for latitude (Σb)
  // [D, M, Mp, F, sinCoeff]
  const B_TERMS = [
    [0, 0, 0, 1, 5128122],
    [0, 0, 1, 1, 280602],
    [0, 0, 1, -1, 277693],
    [2, 0, 0, -1, 173237],
    [2, 0, -1, 1, 55413],
    [2, 0, -1, -1, 46271],
    [2, 0, 0, 1, 32573],
    [0, 0, 2, 1, 17198],
    [2, 0, 1, -1, 9266],
    [0, 0, 2, -1, 8822],
  ];

  let sumL = 0,
    sumR = 0;
  for (const [d, m, mp, f, sl, cr] of LR_TERMS) {
    const arg = d * Dr + m * Mr + mp * Mpr + f * Fr;
    let eCorr = 1;
    if (Math.abs(m) === 1) eCorr = E;
    else if (Math.abs(m) === 2) eCorr = E2;
    sumL += sl * eCorr * Math.sin(arg);
    sumR += cr * eCorr * Math.cos(arg);
  }

  let sumB = 0;
  for (const [d, m, mp, f, sb] of B_TERMS) {
    const arg = d * Dr + m * Mr + mp * Mpr + f * Fr;
    let eCorr = 1;
    if (Math.abs(m) === 1) eCorr = E;
    else if (Math.abs(m) === 2) eCorr = E2;
    sumB += sb * eCorr * Math.sin(arg);
  }

  // Ecliptic coordinates
  const lambda = (Lp + sumL / 1000000) * DEG; // radians
  const beta = (sumB / 1000000) * DEG; // radians
  const dist = 385000.56 + sumR / 1000; // km

  // Ecliptic Cartesian
  const xEcl = dist * Math.cos(beta) * Math.cos(lambda);
  const yEcl = dist * Math.cos(beta) * Math.sin(lambda);
  const zEcl = dist * Math.sin(beta);

  // Rotate ecliptic to equatorial J2000 (obliquity ~23.4393 deg)
  const eps = 23.4392911 * DEG;
  const cosE = Math.cos(eps),
    sinE = Math.sin(eps);

  return {
    x: xEcl,
    y: yEcl * cosE - zEcl * sinE,
    z: yEcl * sinE + zEcl * cosE,
  };
}

// 3D to 2D projection
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function normalize(v) {
  const len = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function buildProjection(vectors) {
  const n = vectors.length;
  const i1 = Math.floor(n * 0.25);
  const i2 = Math.floor(n * 0.75);
  const p1 = [vectors[i1].x, vectors[i1].y, vectors[i1].z];
  const p2 = [vectors[i2].x, vectors[i2].y, vectors[i2].z];

  // Orbital plane normal
  const normal = normalize(cross(p1, p2));

  // Orthonormal basis in the orbital plane
  let e1 = normalize(p1);
  let e2 = cross(normal, e1);

  // Find moon position at closest approach and rotate
  // so it appears to the right on screen
  const midTime = (vectors[0].t + vectors[n - 1].t) / 2;
  const moonMid = getMoonPositionEME2000(midTime);
  const moonX = dot([moonMid.x, moonMid.y, moonMid.z], e1);
  const moonY = dot([moonMid.x, moonMid.y, moonMid.z], e2);
  const angle = Math.atan2(moonY, moonX);
  // Rotate so moon is at angle 0 (right side)
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  function project(x, y, z) {
    const px = dot([x, y, z], e1);
    const py = dot([x, y, z], e2);
    return {
      x: px * cosA + py * sinA,
      y: -px * sinA + py * cosA,
    };
  }

  // Pre-compute moon orbital arc (one point per hour across mission)
  const moonArc = [];
  const tStart = vectors[0].t;
  const tEnd = vectors[n - 1].t;
  const HOUR = 3600;
  for (let t = tStart; t <= tEnd; t += HOUR) {
    const m = getMoonPositionEME2000(t);
    const p = project(m.x, m.y, m.z);
    moonArc.push({ t, x: p.x, y: p.y });
  }

  // Compute bounds over trajectory + moon arc + earth
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;

  function expandBounds(px, py) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  for (const v of vectors) {
    const p = project(v.x, v.y, v.z);
    expandBounds(p.x, p.y);
  }
  for (const p of moonArc) {
    expandBounds(p.x, p.y);
  }
  const earthP = project(0, 0, 0);
  expandBounds(earthP.x, earthP.y);

  // Add padding
  const pad = 0.1;
  const w = maxX - minX,
    h = maxY - minY;
  minX -= w * pad;
  maxX += w * pad;
  minY -= h * pad;
  maxY += h * pad;

  return {
    project,
    moonArc,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      width: maxX - minX,
      height: maxY - minY,
    },
  };
}

// Mission phase detection
export function getMissionPhase(unixTime, distMoon) {
  if (!trajectory) return "Loading...";
  const v = trajectory.vectors;

  if (unixTime < trajectory.launch) return "Pre-Launch";
  if (unixTime < v[0].t) return "Ascent & TLI";
  if (unixTime > v[v.length - 1].t) return "Entry & Splashdown";

  if (distMoon < 20000) return "Lunar Flyby";

  if (unixTime < apogeeTime) return "Outbound Transit";
  return "Return Transit";
}
