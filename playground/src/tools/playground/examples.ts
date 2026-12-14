export interface Example {
    id: string;
    label: string;
    source: string;
    // Extra emit options for the LaTeX card only (symbols, vectors; see
    // the README's "Typeset output (LaTeX)" section). An example that
    // sets this gets a "Vector notation" toggle in the toolbar.
    latexOptions?: Record<string, unknown>;
}

// A small, deliberately varied set -- not trying to be exhaustive, just
// enough to show off different corners of fn`...` syntax (let-chains,
// ternaries, ^, multi-output) without overwhelming a first-time visitor.
// Body lines are indented 2 spaces deeper than the signature line, by
// convention (not required by the parser -- fn's whitespace is
// insignificant) -- matches emitters/exprsyntax.js's own printer output.
export const EXAMPLES: Example[] = [
    {
        id: "unit2d",
        label: "Unit vector 2D (multi-output: nx, ny)",
        source: `# Both components of the normalized vector (x, y) / |(x, y)|, with a
# (0, 0) fallback for the zero vector.
unitVector2(x, y):
  let mag = sqrt(x^2 + y^2);
  return {
    nx: mag > 0 ? x / mag : 0,
    ny: mag > 0 ? y / mag : 0
  };
`,
    },
    {
        id: "unit3dNotation",
        label: "Unit vector 3D (LaTeX vector notation)",
        source: `# The LaTeX card shows r-hat = r / |r| = (x / |r|, y / |r|, z / |r|) --
# the "symbols" and "vectors" LaTeX options only change the typeset
# output; the code in every other card is the plain scalar version.
# No zero-vector guard, so a guarded select does not get in the way of
# the middle vector step.
unitVector3(x, y, z):
  let mag = sqrt(x^2 + y^2 + z^2);
  return {
    nx: x / mag,
    ny: y / mag,
    nz: z / mag
  };
`,
        latexOptions: {
            symbols: { mag: "\\lVert\\mathbf{r}\\rVert" },
            vectors: {
                inputs: { r: ["x", "y", "z"] },
                outputs: { r: { accent: "hat", components: ["nx", "ny", "nz"] } },
                style: "bold",
            },
        },
    },
    {
        id: "fibonacci",
        label: "Fibonacci (closed form)",
        source: `# Binet's formula -- no loops in this grammar, so a closed form
# instead of the usual iterative version.
fib(n):
  let phi = (1 + sqrt(5)) / 2;
  let psi = (1 - sqrt(5)) / 2;
  return round((phi^n - psi^n) / sqrt(5));
`,
    },
    {
        id: "quadratic",
        label: "Quadratic formula (multi-output: both roots)",
        source: `quadraticRoots(a, b, c):
  let disc = sqrt(b^2 - 4 * a * c);
  return {
    root1: (-b + disc) / (2 * a),
    root2: (-b - disc) / (2 * a)
  };
`,
    },
    {
        id: "lerp",
        label: "Linear interpolation",
        source: `lerp(a, b, t):
  return (b - a) * t + a;
`,
    },
    {
        id: "clamp",
        label: "Clamp",
        source: `clamp(val, lo, hi):
  return val < lo ? lo : val > hi ? hi : val;
`,
    },
    {
        id: "haversine",
        label: "Haversine distance (great-circle, km)",
        source: `# Great-circle distance between two lat/lon points on a sphere of
# Earth's radius (6371 km) -- NYC to London is roughly 5570 km.
haversineDistance(lat1, lon1, lat2, lon2):
  let toRad = 0.017453292519943295;
  let dLat = (lat2 - lat1) * toRad;
  let dLon = (lon2 - lon1) * toRad;
  let a = sin(dLat / 2)^2 + cos(lat1 * toRad) * cos(lat2 * toRad) * sin(dLon / 2)^2;
  let c = 2 * atan2(sqrt(a), sqrt(1 - a));
  return 6371 * c;
`,
    },
    {
        id: "smoothstep",
        label: "Smoothstep",
        source: `# Classic graphics/shader easing curve -- 0 below edge0, 1 above
# edge1, smoothly interpolated (zero first derivative at both ends)
# in between.
smoothstep(edge0, edge1, x):
  let t = x < edge0 ? 0 : x > edge1 ? 1 : (x - edge0) / (edge1 - edge0);
  return t^2 * (3 - 2 * t);
`,
    },
    {
        id: "catmullRom",
        label: "Catmull-Rom spline (1 component)",
        source: `# Same formula samples/catmull-rom.js uses in the core library --
# passes exactly through p1 at t=0 and p2 at t=1.
catmullRom(p0, p1, p2, p3, t):
  let t2 = t * t;
  let t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - 3 * p2 + p3 - p0) * t3);
`,
    },
    {
        id: "cyclicElem",
        label: "Cyclic array index (wrapIndex)",
        source: `# Reads one element out of an array, wrapping around its ends --
# the motivating shape behind exprforge's "Array indexing" feature
# (see the root README): picking spline control points near the
# seam of a closed path without running off the array's bounds.
# Try it below with arr = "10, 20, 30, 40" and i = 5 -- wraps to
# index 1 (20), not an out-of-bounds error.
cyclicElem(arr: number[], m, i):
  return arr[wrapIndex(i, m)];
`,
    },
    {
        id: "sigmoid",
        label: "Sigmoid (logistic function)",
        source: `sigmoid(x):
  return 1 / (1 + exp(-x));
`,
    },
    {
        id: "normalize3",
        label: "Normalize 3D vector (multi-output: x, y, z)",
        source: `# Multi-output like math/index.js's normalize3() helper, but not
# identical: this one falls back to (0, 0, 0) for the zero vector,
# while the helper's default fallback is (0, 1, 0).
normalize3(x, y, z):
  let mag = sqrt(x^2 + y^2 + z^2);
  return {
    nx: mag > 0 ? x / mag : 0,
    ny: mag > 0 ? y / mag : 0,
    nz: mag > 0 ? z / mag : 0
  };
`,
    },
    {
        id: "cardano",
        label: "☠️ Cardano's cubic formula (all 3 roots, 16th century)",
        source: `# Cardano's formula (1545) -- the general closed-form solution to
# ax^3 + bx^2 + cx + d = 0. Legendary not just for its size: Cardano
# published Tartaglia's method after swearing not to, which is its own
# whole story.
#
# Real cube roots need sign(v) * abs(v)^(1/3), not v^(1/3) directly --
# a fractional power of a negative base is NaN in real arithmetic (no
# complex numbers in this grammar), so the sign has to be pulled out by
# hand first.
#
# All 5 outputs are pure arithmetic composition, no branching at all --
# root1 is the one guaranteed-real root; root2/root3 are a complex
# conjugate pair, split into real/imaginary parts since there's no
# complex number type here either. Verified against x^3-1=0 (roots are
# exactly the cube roots of unity: 1, -0.5+-0.866i) and cross-checked
# against Vieta's formulas (sum and product of all 3 roots, computed two
# completely independent ways) before trusting this.
#
cardanoAllRoots(a, b, c, d):
  let p = (3 * a * c - b^2) / (3 * a^2);
  let q = (2 * b^3 - 9 * a * b * c + 27 * a^2 * d) / (27 * a^3);
  let disc = (q / 2)^2 + (p / 3)^3;
  let sqrtDisc = sqrt(disc);
  let u = -(q / 2) + sqrtDisc;
  let v = -(q / 2) - sqrtDisc;
  let cbrtU = sign(u) * abs(u)^(1 / 3);
  let cbrtV = sign(v) * abs(v)^(1 / 3);
  let t1 = cbrtU + cbrtV;
  let shift = b / (3 * a);
  return {
    root1: t1 - shift,
    root2Real: -t1 / 2 - shift,
    root2Imag: (sqrt(3) / 2) * (cbrtU - cbrtV),
    root3Real: -t1 / 2 - shift,
    root3Imag: -(sqrt(3) / 2) * (cbrtU - cbrtV)
  };
`,
    },
    {
        id: "crossLength",
        label: "Cross product + length (multi-function buffer)",
        source: `# TWO definitions in one buffer -- crossLength references cross3
# by name below. That reference is inline-expanded at parse time,
# never a real function call in any emitted target -- see the
# README's "Macros and externs" section.
#
# "macro" vs "fn" decides what you actually get back: cross3 is a
# "macro" -- inlined into crossLength, but not independently
# runnable here, since it's only ever meant as an internal step.
# crossLength is "fn" -- the one real, standalone result, so it's
# the only tab shown below. Change cross3's line to "fn cross3(...)"
# to make it runnable on its own too.
macro cross3(ax, ay, az, bx, by, bz):
  let rx = ay * bz - az * by;
  let ry = az * bx - ax * bz;
  let rz = ax * by - ay * bx;
  return { rx, ry, rz };

fn crossLength(ax, ay, az, bx, by, bz):
  let c = cross3(ax, ay, az, bx, by, bz);
  return sqrt(c.rx^2 + c.ry^2 + c.rz^2);
`,
    },
];
