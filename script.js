const EPS = 1e-9;
const BIG_M = 1_000_000;

const varCountInput = document.getElementById("varCount");
const constraintCountInput = document.getElementById("constraintCount");
const objectiveTypeInput = document.getElementById("objectiveType");
const inputArea = document.getElementById("inputArea");
const resultArea = document.getElementById("resultArea");

function fmt(value) {
    if (Math.abs(value) < 1e-8) return "0";
    const rounded = Math.round(value * 1_000_000) / 1_000_000;
    return String(rounded).replace(".", ",");
}

function createInputTable(n = Number(varCountInput.value), m = Number(constraintCountInput.value)) {
    let html = '<div class="table-wrap"><table class="table-input"><thead><tr><th>Елемент</th>';
    for (let j = 1; j <= n; j++) html += `<th>x${j}</th>`;
    html += "<th>Знак</th><th>Права частина</th></tr></thead><tbody>";

    html += "<tr><td><b>Цільова функція</b></td>";
    for (let j = 0; j < n; j++) html += `<td><input class="obj" type="number" step="any" value="0"></td>`;
    html += '<td colspan="2"><b>F → <span id="targetLabel">max</span></b></td></tr>';

    for (let i = 0; i < m; i++) {
        html += `<tr><td><b>Обмеження ${i + 1}</b></td>`;
        for (let j = 0; j < n; j++)
            html += `<td><input class="coef" data-row="${i}" data-col="${j}" type="number" step="any" value="0"></td>`;
        html += `<td><select class="sign" data-row="${i}">
      <option value="<=">≤</option>
      <option value=">=">≥</option>
      <option value="=">=</option>
    </select></td>`;
        html += `<td><input class="rhs" data-row="${i}" type="number" step="any" value="0"></td></tr>`;
    }

    html += "</tbody></table></div>";
    inputArea.innerHTML = html;
    document.getElementById("targetLabel").textContent = objectiveTypeInput.value;
}

function readProblem() {
    const n = Number(varCountInput.value);
    const m = Number(constraintCountInput.value);
    const objInputs = [...document.querySelectorAll(".obj")];
    const c = objInputs.map((input) => Number(input.value));
    const constraints = [];

    for (let i = 0; i < m; i++) {
        const row = [];
        for (let j = 0; j < n; j++) {
            const cell = document.querySelector(`.coef[data-row="${i}"][data-col="${j}"]`);
            row.push(Number(cell.value));
        }
        const sign = document.querySelector(`.sign[data-row="${i}"]`).value;
        const rhs = Number(document.querySelector(`.rhs[data-row="${i}"]`).value);
        constraints.push({ coeffs: row, sign, rhs });
    }

    return { n, m, type: objectiveTypeInput.value, c, constraints };
}

function setProblem({ type, c, constraints }) {
    objectiveTypeInput.value = type;
    varCountInput.value = c.length;
    constraintCountInput.value = constraints.length;
    createInputTable(c.length, constraints.length);

    document.querySelectorAll(".obj").forEach((input, idx) => (input.value = c[idx]));
    constraints.forEach((constraint, i) => {
        constraint.coeffs.forEach((value, j) => {
            document.querySelector(`.coef[data-row="${i}"][data-col="${j}"]`).value = value;
        });
        document.querySelector(`.sign[data-row="${i}"]`).value = constraint.sign;
        document.querySelector(`.rhs[data-row="${i}"]`).value = constraint.rhs;
    });

    resultArea.innerHTML = '<div class="notice ok">Дані варіанта №6 з ЛР №1 завантажено.</div>';
}

function cloneRows(rows) {
    return rows.map((row) => row.slice());
}

function buildBigMTableau(problem) {
    const { n, c, constraints, type } = problem;
    const originalC = c.slice();
    const maxC = type === "max" ? c.slice() : c.map((v) => -v);

    const varNames = [];
    const costs = [];
    for (let j = 0; j < n; j++) {
        varNames.push(`x${j + 1}`);
        costs.push(maxC[j]);
    }

    const rows = [];
    const basis = [];
    const artificial = [];
    let slackCounter = 1;
    let surplusCounter = 1;
    let artificialCounter = 1;

    function addVariable(name, cost, coeffInCurrentRow, currentRow) {
        for (const row of rows) row.splice(row.length - 1, 0, 0);
        currentRow.splice(currentRow.length - 1, 0, coeffInCurrentRow);
        varNames.push(name);
        costs.push(cost);
        return varNames.length - 1;
    }

    constraints.forEach((constraint) => {
        let coeffs = constraint.coeffs.slice();
        let sign = constraint.sign;
        let rhs = constraint.rhs;

        if (rhs < 0) {
            coeffs = coeffs.map((v) => -v);
            rhs = -rhs;
            if (sign === "<=") sign = ">=";
            else if (sign === ">=") sign = "<=";
        }

        const row = new Array(varNames.length + 1).fill(0);
        for (let j = 0; j < n; j++) row[j] = coeffs[j];
        row[row.length - 1] = rhs;

        if (sign === "<=") {
            const idx = addVariable(`s${slackCounter++}`, 0, 1, row);
            basis.push(idx);
        } else if (sign === ">=") {
            addVariable(`u${surplusCounter++}`, 0, -1, row);
            const idx = addVariable(`a${artificialCounter++}`, -BIG_M, 1, row);
            artificial.push(idx);
            basis.push(idx);
        } else {
            const idx = addVariable(`a${artificialCounter++}`, -BIG_M, 1, row);
            artificial.push(idx);
            basis.push(idx);
        }

        rows.push(row);
    });

    const objectiveRow = new Array(varNames.length + 1).fill(0);
    for (let j = 0; j < varNames.length; j++) objectiveRow[j] = -costs[j];

    for (let i = 0; i < rows.length; i++) {
        const cb = costs[basis[i]];
        for (let j = 0; j < objectiveRow.length; j++) {
            objectiveRow[j] += cb * rows[i][j];
        }
    }

    return { varNames, costs, rows, basis, objectiveRow, artificial, originalC, type, n };
}

function makeSnapshot(label, tableau, pivot = null) {
    return {
        label,
        varNames: tableau.varNames.slice(),
        basis: tableau.basis.slice(),
        rows: cloneRows(tableau.rows),
        objectiveRow: tableau.objectiveRow.slice(),
        pivot,
    };
}

function solveBigM(problem) {
    const tableau = buildBigMTableau(problem);
    const snapshots = [makeSnapshot("Початкова М-таблиця", tableau)];

    let status = "optimal";
    let message = "";

    for (let iter = 1; iter <= 100; iter++) {
        let entering = -1;
        let minValue = -EPS;

        for (let j = 0; j < tableau.varNames.length; j++) {
            if (tableau.objectiveRow[j] < minValue) {
                minValue = tableau.objectiveRow[j];
                entering = j;
            }
        }

        if (entering === -1) break;

        let leaving = -1;
        let bestRatio = Infinity;

        for (let i = 0; i < tableau.rows.length; i++) {
            const colValue = tableau.rows[i][entering];
            const rhs = tableau.rows[i][tableau.rows[i].length - 1];
            if (colValue > EPS) {
                const ratio = rhs / colValue;
                if (ratio < bestRatio - EPS) {
                    bestRatio = ratio;
                    leaving = i;
                }
            }
        }

        if (leaving === -1) {
            status = "unbounded";
            message = "Цільова функція необмежена.";
            break;
        }

        const pivotValue = tableau.rows[leaving][entering];
        for (let j = 0; j < tableau.rows[leaving].length; j++) {
            tableau.rows[leaving][j] /= pivotValue;
        }

        for (let i = 0; i < tableau.rows.length; i++) {
            if (i === leaving) continue;
            const factor = tableau.rows[i][entering];
            for (let j = 0; j < tableau.rows[i].length; j++) {
                tableau.rows[i][j] -= factor * tableau.rows[leaving][j];
            }
        }

        const objectiveFactor = tableau.objectiveRow[entering];
        for (let j = 0; j < tableau.objectiveRow.length; j++) {
            tableau.objectiveRow[j] -= objectiveFactor * tableau.rows[leaving][j];
        }

        tableau.basis[leaving] = entering;
        snapshots.push(
            makeSnapshot(`Ітерація ${iter}`, tableau, {
                entering: tableau.varNames[entering],
                leavingRow: leaving + 1,
                pivotValue,
            }),
        );
    }

    const solution = new Array(problem.n).fill(0);
    for (let i = 0; i < tableau.rows.length; i++) {
        const basicVar = tableau.basis[i];
        if (basicVar < problem.n) solution[basicVar] = tableau.rows[i][tableau.rows[i].length - 1];
    }

    const artificialValues = tableau.artificial.map((index) => {
        let value = 0;
        for (let i = 0; i < tableau.rows.length; i++) {
            if (tableau.basis[i] === index) value = tableau.rows[i][tableau.rows[i].length - 1];
        }
        return value;
    });

    if (artificialValues.some((value) => value > 1e-6)) {
        status = "infeasible";
        message = "Допустимого розв’язку не існує.";
    }

    const directValue = problem.c.reduce((sum, value, idx) => sum + value * solution[idx], 0);

    const basicSet = new Set(tableau.basis);
    const hasAlternative = tableau.varNames.some((_, idx) => {
        if (basicSet.has(idx)) return false;
        if (idx >= problem.n) return false;
        return Math.abs(tableau.objectiveRow[idx]) < 1e-7;
    });

    snapshots.push(makeSnapshot("Оптимальна М-таблиця", tableau));

    return { status, message, solution, objectiveValue: directValue, snapshots, hasAlternative, tableau };
}

function renderModel(problem) {
    const obj = problem.c
        .map((coef, idx) => `${fmt(coef)}x${idx + 1}`)
        .join(" + ")
        .replace(/\+ -/g, "- ");
    let html = `<div class="formula"><b>Математична модель:</b><br>F = ${obj} → ${problem.type}<br>`;
    problem.constraints.forEach((constraint) => {
        const left = constraint.coeffs
            .map((coef, idx) => `${fmt(coef)}x${idx + 1}`)
            .join(" + ")
            .replace(/\+ -/g, "- ");
        const sign = constraint.sign === "<=" ? "≤" : constraint.sign === ">=" ? "≥" : "=";
        html += `${left} ${sign} ${fmt(constraint.rhs)}<br>`;
    });
    html += `x<sub>j</sub> ≥ 0</div>`;
    return html;
}

function renderTable(snapshot) {
    const headers = ["Базис", ...snapshot.varNames, "RHS"];
    let html = '<div class="table-wrap"><table><thead><tr>';
    headers.forEach((h) => (html += `<th>${h}</th>`));
    html += "</tr></thead><tbody>";

    snapshot.rows.forEach((row, i) => {
        html += `<tr><td><b>${snapshot.varNames[snapshot.basis[i]]}</b></td>`;
        row.forEach((value) => (html += `<td>${fmt(value)}</td>`));
        html += "</tr>";
    });

    html += "<tr><td><b>F</b></td>";
    snapshot.objectiveRow.forEach((value) => (html += `<td><b>${fmt(value)}</b></td>`));
    html += "</tr></tbody></table></div>";
    return html;
}

function renderSolution(problem, result) {
    if (result.status !== "optimal") {
        return `<div class="notice warn">${result.message}</div>`;
    }

    let html = '<div class="result-grid">';
    result.solution.forEach((value, idx) => {
        html += `<div class="result-box"><b>x${idx + 1}</b><br>${fmt(value)}</div>`;
    });
    html += `<div class="result-box"><b>F${problem.type === "max" ? "max" : "min"}</b><br>${fmt(result.objectiveValue)}</div>`;
    html += "</div>";

    if (result.hasAlternative) {
        html +=
            '<div class="notice ok">Виявлено ознаку альтернативного оптимуму: існує більше одного оптимального розв’язку.</div>';
    }

    return html;
}

function solveAndRender() {
    const problem = readProblem();
    const result = solveBigM(problem);

    let html = renderModel(problem);
    html += renderSolution(problem, result);
    html += "<h3>М-таблиці</h3>";
    result.snapshots.forEach((snapshot, idx) => {
        const pivotInfo = snapshot.pivot
            ? `<div class="small muted">Вхідна змінна: ${snapshot.pivot.entering}; ведучий рядок: ${snapshot.pivot.leavingRow}; ведучий елемент: ${fmt(snapshot.pivot.pivotValue)}</div>`
            : "";
        html += `<div class="iteration-title">${idx + 1}. ${snapshot.label}</div>${pivotInfo}${renderTable(snapshot)}`;
    });

    resultArea.classList.remove("muted");
    resultArea.innerHTML = html;
}

function loadLab1Variant6() {
    setProblem({
        type: "max",
        c: [1, 1],
        constraints: [
            { coeffs: [1, -4], sign: "<=", rhs: 4 },
            { coeffs: [3, -1], sign: ">=", rhs: 0 },
            { coeffs: [1, 1], sign: "<=", rhs: 4 },
        ],
    });
}

document.getElementById("buildTable").addEventListener("click", () => {
    createInputTable();
    resultArea.innerHTML = "Дані ще не розраховано.";
    resultArea.classList.add("muted");
});

document.getElementById("solveTask").addEventListener("click", solveAndRender);
document.getElementById("loadVariant").addEventListener("click", loadLab1Variant6);
document.getElementById("clearResults").addEventListener("click", () => {
    resultArea.innerHTML = "Дані ще не розраховано.";
    resultArea.classList.add("muted");
});
objectiveTypeInput.addEventListener("change", () => {
    const target = document.getElementById("targetLabel");
    if (target) target.textContent = objectiveTypeInput.value;
});

createInputTable();

if (typeof module !== "undefined") {
    module.exports = { solveBigM, buildBigMTableau };
}
