// exprforge/test/latex-emitter.test.js
//
// The LaTeX target has no compiler to run its output through and can't
// round-trip back into an AST (unlike emitters/exprsyntax.js), so it's
// covered three ways:
//
//   1. Exact-string checks for every node type, every built-in primitive,
//      every cmp() operator, and every mulSymbol value (plus each case
//      where "implicit" must fall back to \cdot). Static, always run.
//   2. A real KaTeX parse (strict mode) of every sample's output, using a
//      `katex` CLI found on PATH -- a system tool exactly like tsc is for
//      TypeScript (see test/conformance.test.js's TOOLS), never a project
//      dependency. Skipped when katex isn't installed; CI's test-latex.yml
//      installs it and runs this with EXPRFORGE_TEST_TARGETS=LaTeX.
//      The math wraps (inline/display/equation) are parsed the same way
//      after unwrapping.
//   3. A real pdflatex compile of every sample in wrap "document" mode
//      (KaTeX can't parse a whole document). Skipped without pdflatex.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { v, num, call, cmp, select, letIn, outputs, idx, add, sub, mul, div, neg } = require("../ast.js");
const { PRIMITIVE_ARITY } = require("../primitives.js");
const emitters = require("../emitters/registry.js");
const { tmpDir } = require("./harness-util.js");

const latex = emitters.latex;

function tex(body, params = ["x", "y"], opts = undefined) {
    const out = latex.emitFunction({ name: "f", params, body }, undefined, opts);
    const marker = "\\right) = ";
    const at = out.indexOf(marker);
    assert.ok(out.startsWith("f\\left(") && at > 0 && !out.includes("aligned"), `expected single-line function output, got:\n${out}`);
    return out.slice(at + marker.length).replace(/\n$/, "");
}

const x = v("x");
const y = v("y");

// --- primitives ------------------------------------------------------------

const PRIMITIVE_CASES = {
    sqrt: [[x], "\\sqrt{x}"],
    abs: [[x], "\\left\\lvert x \\right\\rvert"],
    sin: [[x], "\\sin\\left(x\\right)"],
    cos: [[x], "\\cos\\left(x\\right)"],
    tan: [[x], "\\tan\\left(x\\right)"],
    asin: [[x], "\\arcsin\\left(x\\right)"],
    acos: [[x], "\\arccos\\left(x\\right)"],
    atan: [[x], "\\arctan\\left(x\\right)"],
    log: [[x], "\\ln\\left(x\\right)"],
    log2: [[x], "\\log_{2}\\left(x\\right)"],
    log10: [[x], "\\log_{10}\\left(x\\right)"],
    exp: [[x], "e^{x}"],
    floor: [[x], "\\left\\lfloor x \\right\\rfloor"],
    ceil: [[x], "\\left\\lceil x \\right\\rceil"],
    round: [[x], "\\operatorname{round}\\left(x\\right)"],
    trunc: [[x], "\\operatorname{trunc}\\left(x\\right)"],
    sign: [[x], "\\operatorname{sgn}\\left(x\\right)"],
    pow: [[x, y], "x^{y}"],
    atan2: [[y, x], "\\operatorname{atan2}\\left(y, x\\right)"],
    min: [[x, y], "\\min\\left(x, y\\right)"],
    max: [[x, y], "\\max\\left(x, y\\right)"],
    hypot: [[x, y], "\\sqrt{x^{2} + y^{2}}"],
    wrapIndex: [[x, y], "x \\bmod y"],
    clampIndex: [[x, y, num(9)], "\\operatorname{clamp}\\left(x, y, 9\\right)"],
};

test("every built-in primitive has a LaTeX rendering (this table covers PRIMITIVE_ARITY exactly)", () => {
    assert.deepStrictEqual(Object.keys(PRIMITIVE_CASES).sort(), Object.keys(PRIMITIVE_ARITY).sort());
});

for (const [name, [args, expected]] of Object.entries(PRIMITIVE_CASES)) {
    test(`primitive ${name} renders as ${expected}`, () => {
        assert.strictEqual(tex(call(name, ...args)), expected);
    });
}

test("an unknown call still throws base.js's own error", () => {
    assert.throws(() => tex(call("notAThing", x)), /no mapping for Math function "notAThing"/);
});

// --- precedence / parentheses ----------------------------------------------

test("parentheses only where notation needs them", () => {
    const cases = [
        [add(x, mul(num(2), y)), "x + 2 y"],
        [mul(add(x, y), sub(x, y)), "\\left(x + y\\right) \\left(x - y\\right)"],
        [sub(x, add(x, y)), "x - \\left(x + y\\right)"],
        [sub(add(x, y), x), "x + y - x"],
        [add(x, num(-5)), "x + \\left(-5\\right)"],
        [mul(num(-5), x), "-5 x"],
        [neg(x), "-x"],
        [neg(add(x, y)), "-\\left(x + y\\right)"],
        [mul(x, neg(y)), "x \\left(-y\\right)"],
        [div(add(x, y), sub(x, y)), "\\frac{x + y}{x - y}"],
        [call("pow", add(x, num(1)), num(2)), "\\left(x + 1\\right)^{2}"],
        [call("pow", call("pow", x, num(2)), num(3)), "\\left(x^{2}\\right)^{3}"],
        [call("pow", div(x, y), num(2)), "\\left(\\frac{x}{y}\\right)^{2}"],
        [call("pow", x, add(x, y)), "x^{x + y}"],
        [call("pow", num(-2), x), "\\left(-2\\right)^{x}"],
        [add(call("wrapIndex", x, num(4)), num(1)), "\\left(x \\bmod 4\\right) + 1"],
        [call("wrapIndex", add(x, num(1)), num(4)), "\\left(x + 1\\right) \\bmod 4"],
        [call("sqrt", add(x, y)), "\\sqrt{x + y}"],
    ];
    for (const [body, expected] of cases) assert.strictEqual(tex(body), expected);
});

// --- multiplication: mulSymbol ---------------------------------------------

test('mulSymbol "implicit" (default) juxtaposes where safe', () => {
    assert.strictEqual(tex(mul(num(2), x)), "2 x");
    assert.strictEqual(tex(mul(x, y)), "x y");
    assert.strictEqual(tex(mul(num(2), call("sin", x))), "2 \\sin\\left(x\\right)");
    assert.strictEqual(tex(mul(num(2), x), undefined, { mulSymbol: "implicit" }), "2 x");
});

test('mulSymbol "implicit" falls back to \\cdot wherever juxtaposition would misread', () => {
    // two numbers: never "23"
    assert.strictEqual(tex(mul(num(2), num(3))), "2 \\cdot 3");
    // number after a variable
    assert.strictEqual(tex(mul(x, num(2))), "x \\cdot 2");
    // numeric coefficient before a fraction: never a mixed number
    assert.strictEqual(tex(mul(num(2), div(num(1), num(3)))), "2 \\cdot \\frac{1}{3}");
    // multi-letter identifiers on either side
    assert.strictEqual(tex(mul(v("rate"), v("time")), ["rate", "time"]), "\\mathit{rate} \\cdot \\mathit{time}");
    assert.strictEqual(tex(mul(x, v("rate")), ["x", "rate"]), "x \\cdot \\mathit{rate}");
    // a cases block on either side
    const sel = select(cmp(x, ">", num(0)), x, num(0));
    assert.match(tex(mul(sel, y)), /\\end\{cases\} \\cdot y$/);
    assert.match(tex(mul(y, sel)), /^y \\cdot \\begin\{cases\}/);
    // a scientific-notation factor (starts with a digit)
    assert.strictEqual(tex(mul(x, num(1.5e-9))), "x \\cdot 1.5 \\times 10^{-9}");
});

test('mulSymbol "cdot" and "times" use that symbol everywhere', () => {
    assert.strictEqual(tex(mul(num(2), x), undefined, { mulSymbol: "cdot" }), "2 \\cdot x");
    assert.strictEqual(tex(mul(x, y), undefined, { mulSymbol: "cdot" }), "x \\cdot y");
    assert.strictEqual(tex(mul(num(2), x), undefined, { mulSymbol: "times" }), "2 \\times x");
    assert.strictEqual(tex(mul(x, y), undefined, { mulSymbol: "times" }), "x \\times y");
});

test("scientific notation always uses \\times, whatever mulSymbol is", () => {
    for (const mulSymbol of ["implicit", "cdot", "times"]) {
        assert.strictEqual(tex(num(1.5e-9), undefined, { mulSymbol }), "1.5 \\times 10^{-9}");
    }
});

test("an unknown mulSymbol throws a clear error", () => {
    assert.throws(() => tex(mul(x, y), undefined, { mulSymbol: "star" }), /unknown mulSymbol "star"/);
});

test("mulSymbol does not leak between calls", () => {
    tex(mul(x, y), undefined, { mulSymbol: "times" });
    assert.strictEqual(tex(mul(x, y)), "x y");
});

// --- numbers ---------------------------------------------------------------

test("number literals", () => {
    const cases = [
        [0, "0"],
        [42, "42"],
        [0.5, "0.5"],
        [-3, "-3"],
        [1e-9, "10^{-9}"],
        [1.5e-9, "1.5 \\times 10^{-9}"],
        [1e21, "10^{21}"],
        [-2.5e30, "-2.5 \\times 10^{30}"],
    ];
    for (const [value, expected] of cases) assert.strictEqual(tex(num(value)), expected, `num(${value})`);
});

// --- identifiers -----------------------------------------------------------

test("identifiers", () => {
    const cases = [
        ["x", "x"],
        ["alpha", "\\alpha"],
        ["Gamma", "\\Gamma"],
        // No \Alpha in standard LaTeX -- falls through to \mathit.
        ["Alpha", "\\mathit{Alpha}"],
        ["x1", "x_{1}"],
        ["x_1", "x_{1}"],
        ["x_i", "x_{i}"],
        ["v_max", "v_{\\mathrm{max}}"],
        ["theta_0", "\\theta_{0}"],
        ["rate", "\\mathit{rate}"],
        ["rLen", "\\mathit{rLen}"],
        ["a_b_c", "a_{\\mathrm{b\\_c}}"],
    ];
    for (const [name, expected] of cases) assert.strictEqual(tex(v(name), [name]), expected, name);
});

test("greekLetters: false renders Greek names as ordinary identifiers", () => {
    assert.strictEqual(tex(v("theta"), ["theta"], { greekLetters: false }), "\\mathit{theta}");
    assert.strictEqual(tex(v("pi_0"), ["pi_0"], { greekLetters: false }), "\\mathit{pi}_{0}");
    assert.strictEqual(tex(v("theta"), ["theta"], { greekLetters: true }), "\\theta");
    assert.strictEqual(tex(v("theta"), ["theta"]), "\\theta");
});

test("greekLetters must be a boolean", () => {
    assert.throws(() => tex(v("x"), ["x"], { greekLetters: "no" }), /greekLetters must be true or false/);
});

test("names that would render identically fall back to their literal spelling", () => {
    // x1 and x_1 would both be x_{1}: both spelled out instead, everywhere
    // they appear (signature and body), so they stay distinguishable.
    assert.strictEqual(
        latex.emitFunction({ name: "f", params: ["x1", "x_1"], body: add(v("x1"), v("x_1")) }),
        "f\\left(\\mathit{x1}, \\mathit{x\\_1}\\right) = \\mathit{x1} + \\mathit{x\\_1}\n",
    );
    // Non-colliding names in the same function keep their usual rendering.
    assert.strictEqual(
        tex(add(add(v("x1"), v("x_1")), v("y2")), ["x1", "x_1", "y2"]),
        "\\mathit{x1} + \\mathit{x\\_1} + y_{2}",
    );
    // A let name colliding with a param is caught too.
    assert.strictEqual(
        latex.emitFunction({ name: "f", params: ["theta1"], body: letIn("theta_1", mul(num(2), v("theta1")), v("theta_1")) }),
        "\\begin{aligned}\n  \\mathit{theta\\_1} &= 2 \\cdot \\mathit{theta1} \\\\\n  f\\left(\\mathit{theta1}\\right) &= \\mathit{theta\\_1}\n\\end{aligned}\n",
    );
    // No collision, no change.
    assert.strictEqual(tex(v("x1"), ["x1"]), "x_{1}");
});

test("function names: single letter plain, otherwise \\operatorname", () => {
    assert.strictEqual(latex.emitFunction({ name: "g", params: ["x"], body: x }), "g\\left(x\\right) = x\n");
    assert.strictEqual(
        latex.emitFunction({ name: "dot_3", params: [], body: num(1) }),
        "\\operatorname{dot\\_3}\\left(\\right) = 1\n",
    );
});

// --- select / cmp ----------------------------------------------------------

const CMP_CASES = { ">": ">", "<": "<", ">=": "\\geq", "<=": "\\leq", "==": "=", "!=": "\\neq" };

for (const [op, spelled] of Object.entries(CMP_CASES)) {
    test(`cmp "${op}" renders as ${spelled} inside a cases block`, () => {
        assert.strictEqual(
            tex(select(cmp(x, op, num(5)), num(1), num(0))),
            `\\begin{cases} 1 & \\text{if } x ${spelled} 5 \\\\ 0 & \\text{otherwise} \\end{cases}`,
        );
    });
}

test("an else-chain of selects flattens into one cases block", () => {
    const body = select(cmp(x, ">", num(0)), num(1), select(cmp(x, "<", num(0)), num(-1), num(0)));
    assert.strictEqual(
        tex(body),
        "\\begin{cases} 1 & \\text{if } x > 0 \\\\ -1 & \\text{if } x < 0 \\\\ 0 & \\text{otherwise} \\end{cases}",
    );
});

test("a cmp outside a select still throws base.js's own error", () => {
    assert.throws(() => tex(add(cmp(x, ">", y), num(1))), /"cmp" is only valid inside a select/);
});

// --- index / let / outputs -------------------------------------------------

test("index renders as a subscript", () => {
    const fnDef = { name: "f", params: ["t", "i"], paramTypes: { t: "number[]" }, body: idx(v("t"), v("i")) };
    assert.strictEqual(latex.emitFunction(fnDef), "f\\left(t, i\\right) = t_{i}\n");
    const wrapped = { ...fnDef, body: idx(v("t"), call("wrapIndex", v("i"), num(4))) };
    assert.strictEqual(latex.emitFunction(wrapped), "f\\left(t, i\\right) = t_{i \\bmod 4}\n");
    const subscripted = { name: "f", params: ["t_1", "i"], paramTypes: { t_1: "number[]" }, body: idx(v("t_1"), v("i")) };
    assert.strictEqual(latex.emitFunction(subscripted), "f\\left(t_{1}, i\\right) = {t_{1}}_{i}\n");
});

test("let bindings become an aligned block of definitions", () => {
    const fnDef = { name: "f", params: ["x", "y"], body: letIn("d", sub(x, y), mul(v("d"), x)) };
    assert.strictEqual(
        latex.emitFunction(fnDef),
        "\\begin{aligned}\n  d &= x - y \\\\\n  f\\left(x, y\\right) &= d x\n\\end{aligned}\n",
    );
});

test("outputs render each field as its own function of the parameters", () => {
    const fnDef = { name: "frame", params: ["t"], body: letIn("s", mul(num(2), v("t")), outputs({ a: v("s"), bVal: add(v("s"), num(1)) })) };
    assert.strictEqual(
        latex.emitFunction(fnDef),
        "\\begin{aligned}\n  s &= 2 t \\\\\n  a\\left(t\\right) &= s \\\\\n  \\mathit{bVal}\\left(t\\right) &= s + 1\n\\end{aligned}\n",
    );
});

// --- wrap -------------------------------------------------------------------

const WRAP_SINGLE = { name: "f", params: ["x"], body: mul(num(2), v("x")) };
const WRAP_ALIGNED = { name: "f", params: ["x", "y"], body: letIn("d", sub(x, y), mul(v("d"), x)) };
const WRAP_SUITE = { name: "frame", params: ["t"], body: outputs({ a: v("t"), b: add(v("t"), num(1)) }) };

const WRAP_EXPECTED = {
    none: {
        single: "f\\left(x\\right) = 2 x\n",
        aligned: "\\begin{aligned}\n  d &= x - y \\\\\n  f\\left(x, y\\right) &= d x\n\\end{aligned}\n",
        suite: "\\begin{aligned}\n  a\\left(t\\right) &= t \\\\\n  b\\left(t\\right) &= t + 1\n\\end{aligned}\n",
    },
    inline: {
        single: "$f\\left(x\\right) = 2 x$\n",
        aligned: "$\\begin{aligned}\n  d &= x - y \\\\\n  f\\left(x, y\\right) &= d x\n\\end{aligned}$\n",
        suite: "$\\begin{aligned}\n  a\\left(t\\right) &= t \\\\\n  b\\left(t\\right) &= t + 1\n\\end{aligned}$\n",
    },
    display: {
        single: "$$\nf\\left(x\\right) = 2 x\n$$\n",
        aligned: "$$\n\\begin{aligned}\n  d &= x - y \\\\\n  f\\left(x, y\\right) &= d x\n\\end{aligned}\n$$\n",
        suite: "$$\n\\begin{aligned}\n  a\\left(t\\right) &= t \\\\\n  b\\left(t\\right) &= t + 1\n\\end{aligned}\n$$\n",
    },
    equation: {
        single: "\\begin{equation}\nf\\left(x\\right) = 2 x\n\\end{equation}\n",
        aligned:
            "\\begin{equation}\n\\begin{aligned}\n  d &= x - y \\\\\n  f\\left(x, y\\right) &= d x\n\\end{aligned}\n\\end{equation}\n",
        suite:
            "\\begin{equation}\n\\begin{aligned}\n  a\\left(t\\right) &= t \\\\\n  b\\left(t\\right) &= t + 1\n\\end{aligned}\n\\end{equation}\n",
    },
    document: {
        single:
            "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\[\nf\\left(x\\right) = 2 x\n\\]\n\\end{document}\n",
        aligned:
            "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\[\n\\begin{aligned}\n  d &= x - y \\\\\n  f\\left(x, y\\right) &= d x\n\\end{aligned}\n\\]\n\\end{document}\n",
        suite:
            "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\[\n\\begin{aligned}\n  a\\left(t\\right) &= t \\\\\n  b\\left(t\\right) &= t + 1\n\\end{aligned}\n\\]\n\\end{document}\n",
    },
};

for (const [wrap, expected] of Object.entries(WRAP_EXPECTED)) {
    test(`wrap "${wrap}": exact output for a single-line function, an aligned function and a suite`, () => {
        const opts = { wrap };
        assert.strictEqual(latex.emitFunction(WRAP_SINGLE, undefined, opts), expected.single);
        assert.strictEqual(latex.emitFunction(WRAP_ALIGNED, undefined, opts), expected.aligned);
        assert.strictEqual(latex.emitFunction(WRAP_SUITE, undefined, opts), expected.suite);
    });
}

test('wrap defaults to "none" and covers exactly the documented values', () => {
    assert.deepStrictEqual(Object.keys(WRAP_EXPECTED), ["none", "inline", "display", "equation", "document"]);
    assert.strictEqual(latex.emitFunction(WRAP_ALIGNED), latex.emitFunction(WRAP_ALIGNED, undefined, { wrap: "none" }));
});

test("an unknown wrap value throws a clear error", () => {
    for (const bad of ["bogus", "", "Display", 1, true]) {
        assert.throws(
            () => latex.emitFunction(WRAP_SINGLE, undefined, { wrap: bad }),
            /unknown wrap .* expected one of: none, inline, display, equation, document/,
            `wrap=${JSON.stringify(bad)}`,
        );
    }
});

test("wrap composes with mulSymbol and the collision fallback", () => {
    const fnDef = { name: "f", params: ["x1", "x_1"], body: mul(v("x1"), v("x_1")) };
    const bare = latex.emitFunction(fnDef, undefined, { mulSymbol: "cdot" });
    assert.strictEqual(latex.emitFunction(fnDef, undefined, { mulSymbol: "cdot", wrap: "display" }), `$$\n${bare}$$\n`);
});

// --- real KaTeX parse of every sample ---------------------------------------

function hasTool(cmd, args) {
    try {
        execFileSync(cmd, args, { stdio: "ignore" });
        return true;
    } catch {
        return false;
    }
}

const TARGET_FILTER = process.env.EXPRFORGE_TEST_TARGETS
    ? new Set(process.env.EXPRFORGE_TEST_TARGETS.split(",").map((s) => s.trim()))
    : null;
const KATEX = hasTool("katex", ["--version"]);
const katexSkip = TARGET_FILTER && !TARGET_FILTER.has("LaTeX")
    ? "EXPRFORGE_TEST_TARGETS excludes LaTeX"
    : !KATEX && "katex CLI not available";

function isFnDef(x) {
    return x && typeof x === "object" && typeof x.name === "string" && Array.isArray(x.params) && x.body;
}

function sampleFnDefs() {
    const dir = path.join(__dirname, "..", "samples");
    const defs = [];
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort()) {
        for (const exported of Object.values(require(path.join(dir, file)))) {
            for (const def of Array.isArray(exported) ? exported : [exported]) {
                if (isFnDef(def)) defs.push([`${file}:${def.name}`, def]);
            }
        }
    }
    return defs;
}

function katexParse(source) {
    execFileSync("katex", ["--display-mode", "--strict"], { input: source, stdio: ["pipe", "ignore", "pipe"] });
}

function innerMath(source, wrap) {
    const unwrap = {
        inline: /^\$([\s\S]*)\$\n$/,
        display: /^\$\$\n([\s\S]*)\$\$\n$/,
        equation: /^\\begin\{equation\}\n([\s\S]*)\\end\{equation\}\n$/,
    }[wrap];
    const m = unwrap.exec(source);
    assert.ok(m, `${wrap} output not in the expected shape:\n${source}`);
    return m[1];
}

test("every sample's LaTeX output parses in KaTeX (strict), for every mulSymbol", { skip: katexSkip }, () => {
    const defs = sampleFnDefs();
    assert.ok(defs.length >= 15, `expected to find the samples, found ${defs.length}`);
    for (const [label, def] of defs) {
        for (const mulSymbol of ["implicit", "cdot", "times"]) {
            const source = latex.emitFunction(def, undefined, { mulSymbol });
            assert.doesNotThrow(() => katexParse(source), `${label} (mulSymbol=${mulSymbol}) failed to parse:\n${source}`);
        }
    }
});

test("every sample's math-mode wrap parses in KaTeX once unwrapped", { skip: katexSkip }, () => {
    for (const [label, def] of sampleFnDefs()) {
        for (const wrap of ["inline", "display", "equation"]) {
            const inner = innerMath(latex.emitFunction(def, undefined, { wrap }), wrap);
            assert.doesNotThrow(() => katexParse(inner), `${label} (wrap=${wrap}) failed to parse:\n${inner}`);
        }
    }
});

// KaTeX cannot parse a whole document, so "document" mode is checked with a
// real pdflatex run instead: every sample must compile cleanly and produce
// a PDF. Skipped when pdflatex isn't on PATH; CI's test-latex.yml installs
// TeX Live and runs this with EXPRFORGE_TEST_TARGETS=LaTeX.
const PDFLATEX = hasTool("pdflatex", ["--version"]);
const pdflatexSkip = TARGET_FILTER && !TARGET_FILTER.has("LaTeX")
    ? "EXPRFORGE_TEST_TARGETS excludes LaTeX"
    : !PDFLATEX && "pdflatex not available";

// Overfull \hbox warnings are layout notes, not failures: a long formula is
// emitted on one line (the emitter does no line breaking), so a few samples
// legitimately run past the margin. They are reported as diagnostics only.
const LOG_PROBLEMS = /^(!|.*(Undefined control sequence|LaTeX Error|Package .* Error|Missing .* inserted|File .* not found)).*$/m;

function relevantLogLines(log) {
    const lines = log.split("\n");
    const out = [];
    lines.forEach((line, i) => {
        if (LOG_PROBLEMS.test(line)) out.push(...lines.slice(i, i + 3));
    });
    return out.length ? out.join("\n") : lines.slice(-20).join("\n");
}

function compileDocument(dir, name, source) {
    const texPath = path.join(dir, `${name}.tex`);
    fs.writeFileSync(texPath, source);
    let failure = null;
    try {
        execFileSync("pdflatex", ["-interaction=nonstopmode", "-halt-on-error", `${name}.tex`], {
            cwd: dir,
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 60000,
        });
    } catch (err) {
        failure = `pdflatex exited abnormally: ${err.message.split("\n")[0]}`;
    }
    const logPath = path.join(dir, `${name}.log`);
    const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
    const pdfOk = fs.existsSync(path.join(dir, `${name}.pdf`));
    const problems = log.split("\n").filter((l) => /Undefined control sequence|LaTeX Error|Package .* Error|File .* not found|Missing .* inserted/.test(l));
    const overfull = log.split("\n").filter((l) => l.startsWith("Overfull")).length;
    return { ok: !failure && pdfOk && problems.length === 0, failure, pdfOk, log, problems, overfull };
}

test('every sample compiles with pdflatex in wrap "document" mode', { skip: pdflatexSkip }, (t) => {
    const defs = sampleFnDefs();
    assert.ok(defs.length >= 15, `expected to find the samples, found ${defs.length}`);
    const dir = tmpDir("exprforge-latex-");
    try {
        defs.forEach(([label, def], i) => {
            const source = latex.emitFunction(def, undefined, { wrap: "document" });
            const res = compileDocument(dir, `sample${i}`, source);
            if (res.overfull) t.diagnostic(`${label}: ${res.overfull} overfull hbox warning(s) (long single-line formula)`);
            assert.ok(
                res.ok,
                `${label} failed to compile${res.failure ? ` (${res.failure})` : ""}${res.pdfOk ? "" : "; no PDF produced"}:\n${relevantLogLines(res.log)}\n--- source ---\n${source}`,
            );
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

// ---------------------------------------------------------------------------
// normalize3 rendering (generated names, squares, repeated guards, field
// access)
// ---------------------------------------------------------------------------

const { fn: fnTag } = require("../index.js");
const { normalize3, len3 } = require("../math/index.js");

const xyz = ["x", "y", "z"];
const NORMALIZED_X = fnTag`g(x, y, z):
  let n = normalize3(x, y, z);
  return n.x;`;

test("normalize3: the generated length name renders as \\ell, not as its counter", () => {
    assert.strictEqual(
        latex.emitFunction(NORMALIZED_X),
        [
            "\\begin{aligned}",
            "  \\ell &= \\sqrt{x^{2} + y^{2} + z^{2}} \\\\",
            "  n_{x} &= \\begin{cases} \\frac{x}{\\ell} & \\text{if } \\left\\lvert \\ell \\right\\rvert > 0.000001 \\\\ 0 & \\text{otherwise} \\end{cases} \\\\",
            "  n_{y} &= \\begin{cases} \\frac{y}{\\ell} & \\text{if } \\left\\lvert \\ell \\right\\rvert > 0.000001 \\\\ 1 & \\text{otherwise} \\end{cases} \\\\",
            "  n_{z} &= \\begin{cases} \\frac{z}{\\ell} & \\text{if } \\left\\lvert \\ell \\right\\rvert > 0.000001 \\\\ 0 & \\text{otherwise} \\end{cases} \\\\",
            "  g\\left(x, y, z\\right) &= n_{x}",
            "\\end{aligned}",
            "",
        ].join("\n"),
    );
});

test("normalize3: two calls in one function get numbered \\ell_{1}, \\ell_{2}", () => {
    const def = fnTag`g(a, b, c, d, e, f):
  let p = normalize3(a, b, c);
  let q = normalize3(d, e, f);
  return p.x + q.x;`;
    const out = latex.emitFunction(def);
    assert.ok(out.includes("\\ell_{1} &= \\sqrt{a^{2} + b^{2} + c^{2}}"), out);
    assert.ok(out.includes("\\ell_{2} &= \\sqrt{d^{2} + e^{2} + f^{2}}"), out);
    assert.ok(!out.includes("efMathNrmLen"), out);
});

test("a product of two identical factors renders as a square; other products are unchanged", () => {
    assert.strictEqual(tex(mul(x, x)), "x^{2}");
    assert.strictEqual(tex(mul(add(x, y), add(x, y))), "\\left(x + y\\right)^{2}");
    assert.strictEqual(tex(mul(x, y)), "x y");
    assert.strictEqual(tex(mul(num(2), num(2))), "2 \\cdot 2");
    assert.strictEqual(tex(call("sqrt", len3(x, y, v("z"))), ["x", "y", "z"]), "\\sqrt{\\sqrt{x^{2} + y^{2} + z^{2}}}");
});

test("a select repeating its enclosing condition collapses to the branch that condition picks", () => {
    const c = cmp(x, ">", num(0));
    assert.strictEqual(tex(select(c, select(c, y, num(7)), num(1))), "\\begin{cases} y & \\text{if } x > 0 \\\\ 1 & \\text{otherwise} \\end{cases}");
    assert.strictEqual(tex(select(c, num(1), select(c, num(7), y))), "\\begin{cases} 1 & \\text{if } x > 0 \\\\ y & \\text{otherwise} \\end{cases}");
    const d = cmp(y, ">", num(0));
    assert.strictEqual(
        tex(select(c, num(1), select(d, num(2), select(c, num(3), num(4))))),
        "\\begin{cases} 1 & \\text{if } x > 0 \\\\ 2 & \\text{if } y > 0 \\\\ 4 & \\text{otherwise} \\end{cases}",
    );
    const other = cmp(x, "<", num(0));
    assert.strictEqual(
        tex(select(c, select(other, num(5), num(6)), num(1))),
        "\\begin{cases} \\begin{cases} 5 & \\text{if } x < 0 \\\\ 6 & \\text{otherwise} \\end{cases} & \\text{if } x > 0 \\\\ 1 & \\text{otherwise} \\end{cases}",
    );
});

test("field access on a multi-output result renders as a plain subscript, and still tells apart a name that collides with it", () => {
    const def = fnTag`g(n_x, y, z):
  let n = normalize3(n_x, y, z);
  return n.x + n_x;`;
    const out = latex.emitFunction(def);
    assert.ok(out.includes("\\mathit{n\\_\\_x}"), out);
    assert.ok(out.includes("\\mathit{n\\_x}"), out);
});

// ---------------------------------------------------------------------------
// symbols option
// ---------------------------------------------------------------------------

const UNIT_3D = fnTag`unit(x, y, z):
  let mag = sqrt(x^2 + y^2 + z^2);
  return { nx: x / mag, ny: y / mag, nz: z / mag };`;
const NORM_SYMBOL = "\\lVert\\mathbf{r}\\rVert";

test("symbols: overrides a let name in its definition and in every body that uses it", () => {
    assert.strictEqual(
        latex.emitFunction(UNIT_3D, undefined, { symbols: { mag: NORM_SYMBOL } }),
        [
            "\\begin{aligned}",
            "  \\lVert\\mathbf{r}\\rVert &= \\sqrt{x^{2} + y^{2} + z^{2}} \\\\",
            "  \\mathit{nx}\\left(x, y, z\\right) &= \\frac{x}{\\lVert\\mathbf{r}\\rVert} \\\\",
            "  \\mathit{ny}\\left(x, y, z\\right) &= \\frac{y}{\\lVert\\mathbf{r}\\rVert} \\\\",
            "  \\mathit{nz}\\left(x, y, z\\right) &= \\frac{z}{\\lVert\\mathbf{r}\\rVert}",
            "\\end{aligned}",
            "",
        ].join("\n"),
    );
});

test("symbols: applies to parameters and output names, and wins over Greek mapping", () => {
    const def = { name: "f", params: ["a", "theta"], body: outputs({ out: add(v("a"), v("theta")) }) };
    assert.strictEqual(
        latex.emitFunction(def, undefined, { symbols: { a: "A_0", theta: "\\vartheta", out: "\\Omega_{o}" } }),
        "\\begin{aligned}\n  \\Omega_{o}\\left(A_0, \\vartheta\\right) &= A_0 + \\vartheta\n\\end{aligned}\n",
    );
});

test("symbols: a multi-token override is never juxtaposed with another factor; a single symbol is", () => {
    const def = { name: "f", params: ["a", "b"], body: mul(v("a"), v("b")) };
    assert.strictEqual(latex.emitFunction(def, undefined, { symbols: { a: "\\lVert a \\rVert" } }), "f\\left(\\lVert a \\rVert, b\\right) = \\lVert a \\rVert \\cdot b\n");
    assert.strictEqual(latex.emitFunction(def, undefined, { symbols: { a: "\\kappa" } }), "f\\left(\\kappa, b\\right) = \\kappa b\n");
});

test("symbols: names without an override are untouched, and other targets ignore the option", () => {
    assert.strictEqual(latex.emitFunction(UNIT_3D, undefined, { symbols: {} }), latex.emitFunction(UNIT_3D));
    assert.strictEqual(emitters.js.emitFunction(UNIT_3D, undefined, { symbols: { mag: NORM_SYMBOL } }), emitters.js.emitFunction(UNIT_3D));
});

test("symbols: rejects anything but an object of non-empty strings", () => {
    for (const bad of [null, "mag", ["mag"], 3]) {
        assert.throws(() => latex.emitFunction(UNIT_3D, undefined, { symbols: bad }), /symbols must be an object/);
    }
    assert.throws(() => latex.emitFunction(UNIT_3D, undefined, { symbols: { mag: 3 } }), /symbols\.mag must be a non-empty LaTeX string/);
    assert.throws(() => latex.emitFunction(UNIT_3D, undefined, { symbols: { mag: "  " } }), /symbols\.mag must be a non-empty LaTeX string/);
});

// ---------------------------------------------------------------------------
// vectors option
// ---------------------------------------------------------------------------

const VECTORS = {
    inputs: { r: xyz },
    outputs: { r: { accent: "hat", components: ["nx", "ny", "nz"] } },
};
const SYMBOLS = { mag: NORM_SYMBOL };
const TUPLE =
    "\\left(\\frac{x}{\\lVert\\mathbf{r}\\rVert}, \\frac{y}{\\lVert\\mathbf{r}\\rVert}, \\frac{z}{\\lVert\\mathbf{r}\\rVert}\\right)";

test("vectors: a unit-vector suite becomes one equation with the vector step in the middle", () => {
    assert.strictEqual(
        latex.emitFunction(UNIT_3D, undefined, { symbols: SYMBOLS, vectors: VECTORS }),
        `\\begin{aligned}\n  \\lVert\\mathbf{r}\\rVert &= \\sqrt{x^{2} + y^{2} + z^{2}} \\\\\n  \\hat{\\mathbf{r}} &= \\frac{\\mathbf{r}}{\\lVert\\mathbf{r}\\rVert} = ${TUPLE}\n\\end{aligned}\n`,
    );
});

test('vectors: style "arrow" uses \\vec for every vector symbol, "bold" is the default', () => {
    const arrow = latex.emitFunction(UNIT_3D, undefined, { symbols: SYMBOLS, vectors: { ...VECTORS, style: "arrow" } });
    assert.ok(arrow.includes(`\\hat{\\vec{r}} &= \\frac{\\vec{r}}{\\lVert\\mathbf{r}\\rVert} = ${TUPLE}`), arrow);
    const bold = latex.emitFunction(UNIT_3D, undefined, { symbols: SYMBOLS, vectors: { ...VECTORS, style: "bold" } });
    assert.strictEqual(bold, latex.emitFunction(UNIT_3D, undefined, { symbols: SYMBOLS, vectors: VECTORS }));
});

test("vectors: an input group replaces its components in the signature of a single-output function", () => {
    const def = fnTag`len(x, y, z, k):
  return k * sqrt(x^2 + y^2 + z^2);`;
    assert.strictEqual(
        latex.emitFunction(def, undefined, { vectors: { inputs: { r: xyz } } }),
        "\\operatorname{len}\\left(\\mathbf{r}, k\\right) = k \\sqrt{x^{2} + y^{2} + z^{2}}\n",
    );
    assert.strictEqual(
        latex.emitFunction(def, undefined, { vectors: { inputs: { pos: xyz }, style: "arrow" } }),
        "\\operatorname{len}\\left(\\vec{\\mathit{pos}}, k\\right) = k \\sqrt{x^{2} + y^{2} + z^{2}}\n",
    );
});

test("vectors: the middle step is left out when it would not be justified", () => {
    const guarded = fnTag`g(x, y, z):
  let n = normalize3(x, y, z);
  return { a: n.x, b: n.y, c: n.z };`;
    const out = latex.emitFunction(guarded, undefined, { vectors: { inputs: { r: xyz }, outputs: { u: { accent: "hat", components: ["a", "b", "c"] } } } });
    assert.ok(out.includes("\\hat{\\mathbf{u}} &= \\left(n_{x}, n_{y}, n_{z}\\right)"), out);
    assert.ok(!out.includes("\\frac{\\mathbf{r}}"), out);

    const mixedDenominators = fnTag`h(x, y, z):
  return { a: x / 2, b: y / 3, c: z / 2 };`;
    const mixed = latex.emitFunction(mixedDenominators, undefined, { vectors: { inputs: { r: xyz }, outputs: { u: ["a", "b", "c"] } } });
    assert.ok(mixed.includes("\\mathbf{u} &= \\left(\\frac{x}{2}, \\frac{y}{3}, \\frac{z}{2}\\right)"), mixed);

    const wrongOrder = fnTag`h(x, y, z):
  return { a: y / 2, b: x / 2, c: z / 2 };`;
    const swapped = latex.emitFunction(wrongOrder, undefined, { vectors: { inputs: { r: xyz }, outputs: { u: ["a", "b", "c"] } } });
    assert.ok(!swapped.includes("\\frac{\\mathbf{r}}"), swapped);
});

test("vectors: outputs outside any group keep their own line, and accents map to their commands", () => {
    const def = fnTag`h(x, y):
  return { a: x + 1, b: y + 1, total: x + y };`;
    for (const [accent, cmd] of [["hat", "\\hat"], ["bar", "\\bar"], ["tilde", "\\tilde"], ["dot", "\\dot"]]) {
        const out = latex.emitFunction(def, undefined, { vectors: { outputs: { w: { accent, components: ["a", "b"] } } } });
        assert.strictEqual(
            out,
            `\\begin{aligned}\n  ${cmd}{\\mathbf{w}} &= \\left(x + 1, y + 1\\right) \\\\\n  \\mathit{total}\\left(x, y\\right) &= x + y\n\\end{aligned}\n`,
        );
    }
    const plain = latex.emitFunction(def, undefined, { vectors: { outputs: { w: ["a", "b"] } } });
    assert.ok(plain.includes("  \\mathbf{w} &= \\left(x + 1, y + 1\\right)"), plain);
});

test("vectors: groups that match none of a function are ignored, partial matches throw", () => {
    const def = fnTag`h(x, y):
  return { a: x + 1, b: y + 1 };`;
    assert.strictEqual(
        latex.emitFunction(def, undefined, { vectors: { inputs: { r: ["p", "q", "s"] }, outputs: { u: ["p", "q"] } } }),
        latex.emitFunction(def),
    );
    assert.throws(() => latex.emitFunction(def, undefined, { vectors: { inputs: { r: ["x", "y", "z"] } } }), /vector "r" in h has only some of its inputs \(missing z\)/);
    assert.throws(() => latex.emitFunction(def, undefined, { vectors: { outputs: { u: ["a", "q"] } } }), /vector "u" in h has only some of its outputs \(missing q\)/);
});

test("vectors: rejects malformed configuration", () => {
    const bad = (vectors, pattern) => assert.throws(() => latex.emitFunction(UNIT_3D, undefined, { vectors }), pattern);
    bad(null, /vectors must be an object/);
    bad({ inputz: {} }, /unknown vectors option "inputz"/);
    bad({ style: "fancy" }, /unknown vectors\.style "fancy"/);
    bad({ inputs: { r: ["x"] } }, /vectors\.inputs\.r\.? ?must be an array of at least two distinct identifier names/);
    bad({ inputs: { r: ["x", "x"] } }, /at least two distinct/);
    bad({ inputs: { r: ["x", "y"], s: ["y", "z"] } }, /"y" appears in both vectors\.inputs\.r and vectors\.inputs\.s/);
    bad({ outputs: { u: { components: ["nx", "ny"], accent: "wide" } } }, /unknown vectors\.outputs\.u\.accent "wide"/);
    bad({ outputs: { u: 5 } }, /must be an array of components or \{ components, accent \}/);
});

test("vectors and symbols apply across every function of an emitFile document", () => {
    const other = fnTag`dist(x, y, z):
  return sqrt(x^2 + y^2 + z^2);`;
    const out = emitters.latex.emitFile([UNIT_3D, other], undefined, { wrap: "document", symbols: SYMBOLS, vectors: VECTORS });
    assert.ok(out.includes("\\hat{\\mathbf{r}} &= \\frac{\\mathbf{r}}"), out);
    assert.ok(out.includes("\\operatorname{dist}\\left(\\mathbf{r}\\right) = \\sqrt{x^{2} + y^{2} + z^{2}}"), out);
});

// Every notation fixture below is also parsed by a real KaTeX and compiled
// by a real pdflatex when those are installed (CI installs both).
const NOTATION_CASES = [
    ["unit vector, bold", UNIT_3D, { symbols: SYMBOLS, vectors: VECTORS }],
    ["unit vector, arrow", UNIT_3D, { symbols: SYMBOLS, vectors: { ...VECTORS, style: "arrow" } }],
    ["symbols only", UNIT_3D, { symbols: SYMBOLS }],
    ["normalize3 field access", NORMALIZED_X, {}],
    ["normalize3 grouped", fnTag`g(x, y, z):
  let n = normalize3(x, y, z);
  return { a: n.x, b: n.y, c: n.z };`, { vectors: { inputs: { r: xyz }, outputs: { u: { accent: "hat", components: ["a", "b", "c"] } } } }],
    ["accents", fnTag`h(x, y):
  return { a: x + 1, b: y + 1 };`, { vectors: { inputs: { p: ["x", "y"] }, outputs: { w: { accent: "tilde", components: ["a", "b"] } } } }],
];

test("vector-notation output parses in KaTeX (strict), bare and in every math wrap", { skip: katexSkip }, () => {
    for (const [label, def, opts] of NOTATION_CASES) {
        assert.doesNotThrow(() => katexParse(latex.emitFunction(def, undefined, opts)), `${label} failed to parse`);
        for (const wrap of ["inline", "display", "equation"]) {
            const inner = innerMath(latex.emitFunction(def, undefined, { ...opts, wrap }), wrap);
            assert.doesNotThrow(() => katexParse(inner), `${label} (wrap=${wrap}) failed to parse:\n${inner}`);
        }
    }
});

test('vector-notation output compiles with pdflatex in wrap "document" mode', { skip: pdflatexSkip }, () => {
    const dir = tmpDir("exprforge-latex-notation-");
    try {
        NOTATION_CASES.forEach(([label, def, opts], i) => {
            const source = latex.emitFunction(def, undefined, { ...opts, wrap: "document" });
            const res = compileDocument(dir, `notation${i}`, source);
            assert.ok(res.ok, `${label} failed to compile:\n${relevantLogLines(res.log)}\n--- source ---\n${source}`);
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
