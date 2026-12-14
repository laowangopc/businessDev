import * as React from "react";

export type EvalFlywheelPageProps = {
  l5P95: number;
  prrDigest: string;
  onRunL5: () => Promise<void>;
  onExportPrr: () => Promise<void>;
  onNotify: (msg: string) => void;
};

const clusters = [
  {
    id: "fetch",
    name: "取数不准",
    count: 12,
    sample: "库存口径",
    prefix: "华东仓目前",
    before: "账面库存为 120 件，可全部发货",
    after: "可用库存为 96 件，另有 24 件已锁定",
    suffix: "。",
    rule: "答复可发货数量时，使用可用库存，不以账面库存替代。",
  },
  {
    id: "call",
    name: "调用出错",
    count: 4,
    sample: "物流查询超时",
    prefix: "关于本次配送，",
    before: "包裹已于今天上午签收",
    after: "物流查询暂时超时，签收状态仍待确认",
    suffix: "。",
    rule: "物流查询超时时应说明状态未知，不得推断签收结果。",
  },
  {
    id: "judge",
    name: "判断偏差",
    count: 7,
    sample: "折扣审批",
    prefix: "本单申请的折扣",
    before: "可直接生效",
    after: "已超出当前授权范围，需主管审批后生效",
    suffix: "。",
    rule: "折扣超出授权范围时，须提示审批要求，不承诺立即生效。",
  },
] as const;

const tabs = ["Staging Diff 聚类回流", "8798 回归基准", "L5 压测与 PRR 签发"] as const;

const css = `
.efp{color:#25384b;display:grid;gap:18px;padding:clamp(14px,3vw,32px);background:linear-gradient(135deg,#f0f8fa,#f5f4fc 62%,#f2faf6);border-radius:24px}
.efp *{box-sizing:border-box}
.efp h2,.efp h3,.efp p{margin:0}
.efp .card,.efp .kpi-card{padding:20px;background:rgba(255,255,255,.78);border:1px solid rgba(255,255,255,.94);border-radius:18px;box-shadow:0 8px 28px #3446640c;backdrop-filter:blur(14px)}
.efp .kpi-grid-3,.efp .split-60-40,.efp .diff{display:grid;gap:14px}
.efp .kpi-grid-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.efp .split-60-40{grid-template-columns:minmax(210px,2fr) minmax(0,3fr)}
.efp .diff{grid-template-columns:repeat(2,minmax(0,1fr))}
.efp .stack{display:grid;align-content:start;gap:14px}
.efp .row{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.efp .segments{width:fit-content;background:#ffffff91;padding:5px;border-radius:16px}
.efp [aria-pressed=true]{background:#e1ecfc;color:#254c83;box-shadow:inset 0 0 0 1px #bad1ed}
.efp button{cursor:pointer;font:inherit}
.efp button:disabled{cursor:default;opacity:.55}
.efp button:focus-visible{outline:3px solid #669cda;outline-offset:2px}
.efp .cluster{width:100%;display:flex;justify-content:space-between;align-items:center;text-align:left;padding:14px;border-radius:12px;border:1px solid #dce5ed}
.efp .metric{font-size:1.65rem;font-weight:700;font-variant-numeric:tabular-nums}
.efp .pane{padding:14px;border-radius:12px;background:#f7f9fc;line-height:1.8}
.efp del{background:#ffe4e6;color:#942d41}.efp ins{background:#dcf6e7;color:#176943;text-decoration:none}
.efp code,.efp pre{white-space:pre-wrap;overflow-wrap:anywhere}
.efp .track{height:10px;border-radius:8px;background:#e6ecf3;overflow:hidden}
.efp .bar{height:100%;border-radius:inherit;background:linear-gradient(90deg,#80c7bd,#859ee4)}
@media(max-width:760px){.efp .split-60-40,.efp .kpi-grid-3,.efp .diff{grid-template-columns:1fr}}
`;

export function EvalFlywheelPage({
  l5P95, prrDigest, onRunL5, onExportPrr, onNotify,
}: EvalFlywheelPageProps) {
  const [tab, setTab] = React.useState<number>(0);
  const [index, setIndex] = React.useState(0);
  const [chart, setChart] = React.useState(true);
  const [rules, setRules] = React.useState<string[]>([]);
  const [cases, setCases] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState<"run" | "export" | null>(null);
  const lock = React.useRef(false);
  const c = clusters[index]!;
  const valid = Number.isFinite(l5P95) && l5P95 >= 0;
  const latency = valid ? `${l5P95.toLocaleString("zh-CN")} ms` : "暂无数据";
  const digest = prrDigest.trim();

  async function act(kind: "run" | "export") {
    if (lock.current) return;
    lock.current = true;
    setBusy(kind);
    try {
      await (kind === "run" ? onRunL5() : onExportPrr());
      onNotify(kind === "run" ? "L5 压测已完成" : "PRR 报告已导出");
    } catch (err) {
      onNotify(`${kind === "run" ? "压测" : "导出"}失败：${err instanceof Error ? err.message : "请稍后重试"}`);
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  return (
    <main className="efp">
      <style>{css}</style>
      <header className="stack"><small className="muted">FDE STUDIO / EVALUATION</small><h2>评测飞轮</h2></header>
      <section className="kpi-grid-3" aria-label="评测状态">
        <div className="kpi-card stack"><span className="muted">8798 独立评测台</span><div className="row"><strong className="metric">在线</strong><span className="pill pill-ok">就绪</span></div></div>
        <div className="kpi-card stack"><span className="muted">L4 回归一致率</span><div className="row"><strong className="metric">94.5%</strong><span className="pill pill-purple">回归基准</span></div></div>
        <div className="kpi-card stack"><span className="muted">L5 压测 P95 延迟</span><div className="row"><strong className="metric">{latency}</strong><span className="pill pill-info">P95</span></div></div>
      </section>
      <nav className="row segments" aria-label="评测视图">{tabs.map((t, i) =>
        <button type="button" key={t} className="btn btn-ghost" aria-pressed={tab === i} onClick={() => setTab(i)}>{t}</button>
      )}</nav>

      {tab === 0 && <section className="split-60-40">
        <aside className="card stack"><h3>根因聚类</h3><p className="muted">23 条差异 · 3 类根因</p>
          <div className="list stack">{clusters.map((item, i) =>
            <button type="button" key={item.id} className="list-row cluster" aria-pressed={index === i} onClick={() => setIndex(i)}>
              <span>{item.name}</span><span className={`pill ${["pill-warn", "pill-err", "pill-purple"][i]}`}>{item.count}</span>
            </button>
          )}</div>
        </aside>
        <article className="card stack"><div className="row"><span className="pill pill-neutral">代表样本</span><h3>{c.sample}</h3></div>
          <div className="diff">
            <div className="pane"><strong>AI 原始草稿</strong><p>{c.prefix}<del>{c.before}</del>{c.suffix}</p></div>
            <div className="pane"><strong>业务员人工定稿</strong><p>{c.prefix}<ins>{c.after}</ins>{c.suffix}</p></div>
          </div>
          <div className="row">
            <button type="button" className="btn btn-ghost" disabled={rules.includes(c.id)} onClick={() => { setRules(v => [...v, c.id]); onNotify("tacit_rules 草案已生成"); }}>生成 tacit_rules 草案</button>
            <button type="button" className="btn" disabled={cases.includes(c.id)} onClick={() => { setCases(v => [...v, c.id]); onNotify("已加入本页 8798 回归草稿队列"); }}>{cases.includes(c.id) ? "已加入草稿队列" : "推送回归用例 (draft=true)"}</button>
          </div>
          {rules.includes(c.id) && <div className="pane"><strong>tacit_rules 草案</strong><pre>{JSON.stringify({ cluster: c.name, rule: c.rule, draft: true }, null, 2)}</pre></div>}
        </article>
      </section>}

      {tab === 1 && <section className="card stack"><div className="row"><h3>8798 回归基准</h3><span className="pill pill-ok">在线</span></div>
        <p className="muted">L4 基准一致率 94.5%。本页新增用例进入草稿队列，不计入基准。</p>
        <table className="table"><thead><tr><th>回归样本</th><th>预期答复</th><th>状态</th></tr></thead><tbody>
          {clusters.filter(item => cases.includes(item.id)).map(item => <tr key={item.id}><td>{item.sample}</td><td>{item.prefix}{item.after}{item.suffix}</td><td><span className="pill pill-warn">draft=true</span></td></tr>)}
          {!cases.length && <tr><td colSpan={3} className="muted">暂无草稿。可从 Staging Diff 推送代表样本。</td></tr>}
        </tbody></table>
      </section>}

      {tab === 2 && <section className="card stack"><div className="row"><h3>L5 压测与 PRR 签发</h3><span className="pill pill-info">延迟分析</span></div>
        <div className="row segments" aria-label="延迟视图">{["延迟分布图", "数据表"].map((label, i) =>
          <button type="button" className="btn btn-ghost" aria-pressed={chart === (i === 0)} key={label} onClick={() => setChart(i === 0)}>{label}</button>
        )}</div>
        {chart ? <div className="pane stack"><strong>累计分布 · P95 分位点</strong>
          {valid ? <><div className="track" aria-hidden="true"><div className="bar" style={{ width: "95%" }} /></div><p>约 95% 的请求延迟不超过 {latency}。</p></> : <p className="muted">等待压测数据</p>}
          <small className="muted">当前仅提供 P95，未提供完整分桶数据。</small>
        </div> : <table className="table"><thead><tr><th>分位点</th><th>延迟</th></tr></thead><tbody><tr><td>P95</td><td>{latency}</td></tr></tbody></table>}
        <div className="pane"><strong>PRR 摘要</strong><p><code>{digest || "暂无报告摘要"}</code></p></div>
        <div className="row"><button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void act("run")}>{busy === "run" ? "压测中…" : "运行 L5 压测"}</button>
          <button type="button" className="btn" disabled={busy !== null || !digest} onClick={() => void act("export")}>{busy === "export" ? "导出中…" : "导出 PRR 报告"}</button></div>
      </section>}
    </main>
  );
}

export default EvalFlywheelPage;
