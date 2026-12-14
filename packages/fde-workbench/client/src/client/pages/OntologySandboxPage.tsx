import * as React from "react";

export type OntologySandboxPageProps = {
  domainId: string;
  onDomainChange: (v: string) => void;
  schemaObjs: Array<{
    id: string;
    properties: Array<{ name: string; materialized?: boolean }>;
  }>;
  onNotify: (msg: string) => void;
};

type Verdict = "HIT" | "MISS" | "UNKNOWN";
type Field = { objectId: string; name: string; materialized: boolean };
type SandboxCase = {
  label: string;
  record: Record<string, unknown>;
  expected: Verdict;
};

const SOURCE = "ipc_mfg_dd";
const badges: Record<Verdict, string> = {
  HIT: "pill-ok",
  MISS: "pill-neutral",
  UNKNOWN: "pill-warn",
};

function evaluate(record: Record<string, unknown>, key: string): Verdict {
  if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] == null) {
    return "UNKNOWN";
  }
  return record[key] === "READY" ? "HIT" : "MISS";
}

function recipeYaml(domain: string, fields: Field[]) {
  const lines = [
    "version: 1",
    `source_domain: ${JSON.stringify(SOURCE)}`,
    `replica_domain: ${JSON.stringify(domain)}`,
    "read_only: true",
    fields.length ? "allowlist:" : "allowlist: []",
  ];
  for (const field of fields) {
    lines.push(
      `  - object: ${JSON.stringify(field.objectId)}`,
      `    field: ${JSON.stringify(field.name)}`,
      "    operation: select",
    );
  }
  return lines.join("\n") + "\n";
}

const styles = `
.osp {color:#213548;background:linear-gradient(125deg,#eff8f7,#f5f7fd 62%,#eef3fc);border-radius:22px;padding:clamp(14px,2vw,30px);font:14px/1.55 system-ui,sans-serif}
.osp * {box-sizing:border-box}
.osp .card {background:rgba(255,255,255,.81);border:1px solid rgba(166,187,202,.35);border-radius:18px;padding:18px;box-shadow:0 8px 28px #3855710c;backdrop-filter:blur(14px);min-width:0}
.osp .danger-strip {border-top:3px solid #df5664;margin-bottom:16px}
.osp .row {display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.osp .spread {justify-content:space-between}
.osp .ide-3 {display:grid;grid-template-columns:minmax(170px,.85fr) minmax(300px,1.6fr) minmax(210px,1fr);gap:14px;align-items:start}
.osp h1,.osp h2,.osp h3 {line-height:1.3;margin:6px 0 12px}
.osp h1 {font-size:22px}.osp h2 {font-size:17px}.osp h3 {font-size:14px;overflow-wrap:anywhere}
.osp .muted {color:#607485}.osp small {letter-spacing:.08em}
.osp .input,.osp .btn {font:inherit;border-radius:9px;padding:7px 11px}
.osp .input {max-width:100%;border:1px solid #cbd8df;background:#ffffffd9}
.osp .btn {cursor:pointer;border:1px solid transparent;color:white;background:#247c77}
.osp .btn-ghost {color:#315166;background:#f3f7fa;border-color:#dce6ec}
.osp .btn:disabled {opacity:.5;cursor:not-allowed}
.osp .list-row {width:100%;margin:3px 0;text-align:left}
.osp [aria-pressed=true] {outline:2px solid #69b9af;outline-offset:-2px}
.osp .pill {display:inline-block;white-space:nowrap;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:650}
.osp .pill-ok {color:#137153;background:#dff5eb}.osp .pill-neutral {color:#596779;background:#edf0f3}
.osp .pill-warn {color:#985300;background:#fff0d4}.osp .pill-err {color:#aa3048;background:#ffeaed}
.osp .pill-info {color:#31698a;background:#e3f2fc}
.osp pre,.osp .rule {background:#f1f6f9;border-radius:10px;padding:12px;overflow:auto}
.osp pre {max-height:280px;font-size:12px}
.osp .table-wrap {overflow:auto;margin:14px 0}
.osp .table {width:100%;border-collapse:collapse;font-size:13px}
.osp .table td,.osp .table th {padding:9px 5px;text-align:left;border-bottom:1px solid #e1e9ed;white-space:nowrap}
.osp .gauge {display:block;width:142px;height:142px;margin:6px auto}
@media(max-width:900px){.osp .ide-3{grid-template-columns:1fr}}
`;

export default function OntologySandboxPage({
  domainId,
  onDomainChange,
  schemaObjs,
  onNotify,
}: OntologySandboxPageProps) {
  const inputId = React.useId();
  const [selected, setSelected] = React.useState<string | null>(null);
  const [run, setRun] = React.useState<{ scope: string; actual: Verdict[] } | null>(null);
  const fields = schemaObjs.flatMap(obj =>
    obj.properties.map(p => ({
      objectId: obj.id,
      name: p.name,
      materialized: p.materialized === true,
    })),
  );
  const fieldKey = (f: Field) => JSON.stringify([f.objectId, f.name]);
  const active = fields.find(f => fieldKey(f) === selected);
  const visible = active ? [active] : fields;
  const scope = JSON.stringify([domainId, visible]);
  const cases = visible.flatMap(field => {
    const fixtures: SandboxCase[] = [
      { label: "就绪", record: { [field.name]: "READY" }, expected: "HIT" },
      { label: "未就绪", record: { [field.name]: "IDLE" }, expected: "MISS" },
      { label: "字段缺失", record: {}, expected: "UNKNOWN" },
      { label: "显式空值", record: { [field.name]: null }, expected: "UNKNOWN" },
    ];
    return fixtures.map(test => ({ ...test, field }));
  });
  const actual = run?.scope === scope ? run.actual : undefined;
  const passed = cases.filter((c, i) => actual?.[i] === c.expected).length;
  const replica = domainId.trim();
  const validReplica = replica.length > 0 && replica.toLowerCase() !== SOURCE;
  const preview = recipeYaml(replica, visible.filter(f => f.materialized));

  function runSandbox() {
    const results = cases.map(c => evaluate(c.record, c.field.name));
    setRun({ scope, actual: results });
    const count = cases.filter((c, i) => results[i] === c.expected).length;
    onNotify(`三值沙箱完成：${count}/${cases.length} 个本地用例通过`);
  }

  function generate() {
    if (!validReplica) return;
    const url = URL.createObjectURL(new Blob([preview], { type: "application/yaml;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "query-recipes.yaml";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify("已生成 query-recipes.yaml，未修改源域");
  }

  return (
    <main className="osp">
      <style>{styles}</style>
      <header className="card danger-strip row spread">
        <div>
          <small className="muted">FDE STUDIO / ONTOLOGY</small>
          <h1>本体规则沙箱</h1>
          <span className="pill pill-err">{SOURCE} · 只读保护</span>
        </div>
        <div>
          <div className="row">
            <label htmlFor={inputId}>副本域</label>
            <input id={inputId} className="input" value={domainId}
              placeholder="ipc_mfg_dd_sandbox" aria-invalid={!validReplica}
              aria-describedby={`${inputId}-hint`}
              onChange={e => onDomainChange(e.currentTarget.value)} />
          </div>
          <small id={`${inputId}-hint`} className="muted">
            {validReplica ? "仅本地演练，不写回源域。" : "请输入与保护源域不同的副本域。"}
          </small>
        </div>
      </header>

      <div className="ide-3">
        <aside className="card">
          <small className="muted">01 / SCHEMA</small>
          <h2>物化字段树</h2>
          <button type="button" className="btn btn-ghost list-row" aria-pressed={!active}
            onClick={() => setSelected(null)}>全部字段 · {fields.length}</button>
          {schemaObjs.map(obj => (
            <section key={obj.id} className="list">
              <h3>{obj.id}</h3>
              {!obj.properties.length && <span className="muted">暂无字段</span>}
              {obj.properties.map(p => {
                const key = JSON.stringify([obj.id, p.name]);
                return (
                  <button key={key} type="button" className="btn btn-ghost list-row row spread"
                    aria-pressed={!!active && selected === key}
                    onClick={() => setSelected(selected === key ? null : key)}>
                    <span style={{ overflowWrap: "anywhere" }}>{p.name}</span>
                    <span className={`pill ${p.materialized ? "pill-ok" : "pill-neutral"}`}>
                      {p.materialized ? "物化" : "虚拟"}
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
        </aside>

        <section className="card">
          <small className="muted">02 / RULE LAB</small>
          <h2>三值规则沙箱演练台</h2>
          <p className="muted">使用本地模拟记录；缺失字段或空值返回 UNKNOWN。</p>
          <div className="rule"><code>value == "READY"</code></div>
          <p>筛选范围：<strong>{active ? `${active.objectId}.${active.name}` : "全部字段"}</strong></p>
          <div className="row spread">
            <button type="button" className="btn" disabled={!cases.length} onClick={runSandbox}>
              运行三值沙箱
            </button>
            <span aria-live="polite" className={`pill ${!actual ? "pill-info" : passed === cases.length ? "pill-ok" : "pill-err"}`}>
              通过率 {actual && cases.length ? `${Math.round(100 * passed / cases.length)}% · ${passed}/${cases.length}` : "—"}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr>{["字段", "用例", "输入值", "预期", "实测"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {cases.map((c, i) => (
                  <tr key={JSON.stringify([fieldKey(c.field), c.label])}>
                    <td>{c.field.objectId}.{c.field.name}</td>
                    <td>{c.label}</td>
                    <td><code>{JSON.stringify(c.record[c.field.name]) ?? "—"}</code></td>
                    <td><span className={`pill ${badges[c.expected]}`}>{c.expected}</span></td>
                    <td>{actual && actual[i]
                      ? <span className={`pill ${badges[actual[i]!]}`}>{actual[i]}</span>
                      : <span className="muted">待运行</span>}</td>
                  </tr>
                ))}
                {!cases.length && <tr><td colSpan={5} className="muted">暂无字段，无法生成用例。</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="card">
          <small className="muted">03 / GOVERNANCE</small>
          <h2>健康分仪表盘</h2>
          <svg className="gauge" viewBox="0 0 120 120" role="img" aria-label="健康分 98/100，0 阻塞项">
            <circle cx="60" cy="60" r="49" fill="none" stroke="#e3efed" strokeWidth="9" />
            <circle cx="60" cy="60" r="49" fill="none" stroke="#43ad96" strokeWidth="9"
              pathLength="100" strokeDasharray="98 2" transform="rotate(-90 60 60)" />
            <text x="60" y="61" textAnchor="middle" fill="#23534d" fontSize="23" fontWeight="700">98/100</text>
            <text x="60" y="80" textAnchor="middle" fill="#587269" fontSize="11">0 阻塞项</text>
          </svg>
          <h3>query-recipes.yaml</h3>
          <p className="muted">白名单仅收录当前筛选范围内的物化字段，仅允许查询。</p>
          <pre aria-label="白名单 YAML 预览"><code>{preview}</code></pre>
          <button type="button" className="btn" disabled={!validReplica} onClick={generate}>
            一键生成白名单
          </button>
        </aside>
      </div>
    </main>
  );
}
