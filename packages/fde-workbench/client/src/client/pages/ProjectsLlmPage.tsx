import { useEffect, useId, useRef, useState, type FormEvent } from "react";

export type ProjectTemplate = "retail_crm" | "credit_corp" | "npl_recovery" | "ecif_dws";
export type GateStatus = "pass" | "warn" | "fail" | "pending";

export interface StudioProject {
  id: string;
  name: string;
  domain: string;
  template: ProjectTemplate;
  /** 按 L0 至 L4 排列；缺失的门禁视为 pending。 */
  gates?: readonly GateStatus[];
  active?: boolean;
  protectedBlocks?: number;
}

export interface ProtocolSample {
  ttftMs: number | null;
  toolCalls: boolean | null;
}

export interface StudioProfile {
  id: string;
  name: string;
  slot: "Reasoning" | "Fast-Tool";
  online: boolean;
  /** 仅传入末四位，不要将完整凭据发送到浏览器。 */
  keyLast4?: string;
  ttftMs?: number | null;
  toolCalls?: boolean | null;
  /** 由宿主通过内网代理执行协议检测，并响应取消信号。 */
  probe?: (signal: AbortSignal) => Promise<ProtocolSample>;
}

export interface ProjectsLlmPageProps {
  projects: readonly StudioProject[];
  profiles: readonly StudioProfile[];
  onSelectProject: (project: StudioProject) => void;
  onRefresh: () => void | Promise<void>;
  onNotify: (message: string, kind: "success" | "info" | "error") => void;
}

const templates: Record<ProjectTemplate, string> = {
  retail_crm: "零售银行",
  credit_corp: "公司信贷",
  npl_recovery: "不良资产",
  ecif_dws: "客户信息",
};

const levels = [0, 1, 2, 3, 4] as const;
const slots = ["Reasoning", "Fast-Tool"] as const;
const gateStyles: Record<GateStatus, [string, string]> = {
  pass: ["#209974", "通过"],
  warn: ["#c18a24", "待复核"],
  fail: ["#d05565", "未通过"],
  pending: ["#aab5c5", "待检测"],
};

type ProbeState = {
  profile: StudioProfile;
  status: "running" | "ok" | "error";
  sample?: ProtocolSample;
  message?: string;
};

const styles = `
.fde-pl{display:grid;gap:20px;color:#23354c}
.fde-pl h1,.fde-pl h2,.fde-pl h3,.fde-pl p{margin:0}
.fde-pl h1{font-size:clamp(24px,3vw,34px);letter-spacing:-.04em}
.fde-pl h2{font-size:18px}.fde-pl h3{font-size:15px}
.fde-pl .kpi-grid-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.fde-pl .split-60-40{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:18px;align-items:start}
.fde-pl .card,.fde-pl .kpi-card{padding:20px;border:1px solid #dce5ef;border-radius:18px;background:linear-gradient(135deg,#ffffffed,#f4f9ffe0);backdrop-filter:blur(16px);box-shadow:0 8px 26px #264c7610}
.fde-pl .stack{display:grid;gap:14px;min-width:0}
.fde-pl .row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.fde-pl .spread{justify-content:space-between}
.fde-pl .kpi-value{font-size:29px;font-weight:680;font-variant-numeric:tabular-nums}
.fde-pl .item{padding:14px 0;border-top:1px solid #dfe7ef;overflow-wrap:anywhere}
.fde-pl .eyebrow{color:#62758f;font-size:11px;letter-spacing:.14em}
.fde-pl .grow{flex:1 1 150px;min-width:0}
.fde-pl .dot{width:9px;height:9px;border-radius:50%;display:inline-block}
.fde-pl .gate{display:inline-flex;gap:4px;align-items:center;font-size:11px;color:#56677b}
.fde-pl .input,.fde-pl .select{max-width:100%}
@media(max-width:880px){.fde-pl .split-60-40{grid-template-columns:1fr}.fde-pl .kpi-grid-4{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

export function ProjectsLlmPage({
  projects, profiles, onSelectProject, onRefresh, onNotify,
}: ProjectsLlmPageProps) {
  const uid = useId();
  const [local, setLocal] = useState<StudioProject[]>([]);
  const [query, setQuery] = useState("");
  const [domain, setDomain] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<ProjectTemplate>("retail_crm");
  const [refreshing, setRefreshing] = useState(false);
  const [probes, setProbes] = useState<Record<string, ProbeState>>({});
  const controllers = useRef(new Map<string, AbortController>());
  const alive = useRef(true);
  const seq = useRef(0);

  useEffect(() => {
    alive.current = true;
    const active = controllers.current;
    return () => {
      alive.current = false;
      active.forEach(c => c.abort());
      active.clear();
    };
  }, []);

  const all = [...local.filter(p => !projects.some(s => s.id === p.id)), ...projects];
  const domains = Array.from(new Set([...Object.values(templates), ...all.map(p => p.domain)]));
  const filtered = all.filter(p =>
    (!domain || domain === p.domain) &&
    p.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  );
  const checked = all.flatMap(p => levels.map(i => p.gates?.[i] ?? "pending"))
    .filter(g => g !== "pending");
  const kpis = [
    ["活跃项目", all.filter(p => p.active !== false).length, "当前工作区"],
    ["内网算力", `${profiles.filter(p => p.online).length} / ${profiles.length}`, "在线 / 已配置实例"],
    ["门禁通过率", checked.length ? `${Math.round(100 * checked.filter(g => g === "pass").length / checked.length)}%` : "—", "按已检测门禁统计"],
    ["保护域拦截", all.reduce((n, p) => n + (p.protectedBlocks ?? 0), 0), "累计拦截次数"],
  ] as const;

  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const title = name.trim();
    if (!title || all.some(p => p.name.toLocaleLowerCase() === title.toLocaleLowerCase())) {
      onNotify(title ? "项目名称已存在" : "请输入项目名称", "error");
      return;
    }
    const project: StudioProject = {
      id: `draft-${uid}-${Date.now()}-${++seq.current}`,
      name: title, template, domain: templates[template],
    };
    setLocal(prev => [project, ...prev]);
    setName(""); setQuery(""); setDomain(""); setCreating(false);
    onNotify("已在当前页面创建项目草稿", "success");
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await onRefresh();
      if (alive.current) onNotify("刷新完成", "success");
    } catch {
      if (alive.current) onNotify("刷新失败，请稍后重试", "error");
    } finally {
      if (alive.current) setRefreshing(false);
    }
  }

  async function probe(profile: StudioProfile) {
    const { id } = profile;
    if (!profile.online || !profile.probe || controllers.current.has(id)) return;
    const controller = new AbortController();
    controllers.current.set(id, controller);
    setProbes(prev => ({ ...prev, [id]: { profile, status: "running" } }));
    const deadline = window.setTimeout(() => controller.abort(), 3000);
    try {
      const cancelled = new Promise<never>((_, reject) =>
        controller.signal.addEventListener("abort", () => reject(new Error("abort")), { once: true })
      );
      const sample = await Promise.race([cancelled, profile.probe(controller.signal)]);
      if (alive.current) setProbes(prev => ({ ...prev, [id]: { profile, status: "ok", sample } }));
    } catch {
      const message = controller.signal.aborted ? "超时（3 秒）" : "探针失败";
      if (alive.current) setProbes(prev => ({ ...prev, [id]: { profile, status: "error", message } }));
    } finally {
      window.clearTimeout(deadline);
      controllers.current.delete(id);
    }
  }

  return (
    <main className="fde-pl">
      <style>{styles}</style>
      <header className="row spread">
        <div><span className="eyebrow">FDE STUDIO / WORKSPACE</span><h1>项目与内网算力</h1></div>
        <button type="button" className="btn btn-ghost" disabled={refreshing} onClick={refresh}>
          {refreshing ? "刷新中…" : "刷新"}
        </button>
      </header>
      <section className="kpi-grid-4" aria-label="工作区指标">
        {kpis.map(([label, value, note]) => (
          <article className="card kpi-card" key={label}>
            <h3>{label}</h3><div className="kpi-value">{value}</div><small className="muted">{note}</small>
          </article>
        ))}
      </section>
      <div className="split-60-40">
        <section className="card stack">
          <div className="row spread">
            <h2>项目工作区</h2>
            <button className="btn" type="button" aria-expanded={creating} onClick={() => setCreating(!creating)}>
              {creating ? "收起表单" : "新建项目"}
            </button>
          </div>
          {creating && (
            <form className="stack item" onSubmit={create}>
              <label className="stack">项目名称
                <input className="input" required maxLength={80} value={name} onChange={e => setName(e.target.value)} />
              </label>
              <label className="stack">银行领域模板
                <select className="select" value={template} onChange={e => setTemplate(e.target.value as ProjectTemplate)}>
                  {Object.entries(templates).map(([k, v]) => <option key={k} value={k}>{v} · {k}</option>)}
                </select>
              </label>
              <div className="row"><button type="submit" className="btn">创建草稿</button><small className="muted">草稿仅保留在当前页面</small></div>
            </form>
          )}
          <div className="row">
            <input className="input grow" type="search" aria-label="搜索项目名称" placeholder="搜索项目名称…" value={query} onChange={e => setQuery(e.target.value)} />
            <select className="select" aria-label="筛选银行领域" value={domain} onChange={e => setDomain(e.target.value)}>
              <option value="">全部银行领域</option>
              {domains.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="list">
            {filtered.map(p => (
              <article className="list-row item stack" key={p.id}>
                <div className="row spread"><h3>{p.name}</h3><span className="pill pill-info">{p.domain}</span></div>
                <small className="muted">{p.template}</small>
                <div className="row spread">
                  <div className="row">{levels.map(i => {
                    const [color, text] = gateStyles[p.gates?.[i] ?? "pending"];
                    return <span className="gate" key={i} aria-label={`L${i}：${text}`} title={`L${i}：${text}`}>
                      <i className="dot" style={{ backgroundColor: color }} />L{i}
                    </span>;
                  })}</div>
                  <button type="button" className="btn btn-ghost" onClick={() => onSelectProject(p)}>进入建模</button>
                </div>
              </article>
            ))}
            {!filtered.length && <p className="muted item">没有匹配的项目</p>}
          </div>
        </section>
        <aside className="card stack">
          <h2>内网算力与协议探针</h2>
          <p className="muted">按槽位检查首 Token 延迟与工具调用能力。</p>
          {slots.map(slot => (
            <section key={slot} className="stack">
              <h3><span className={`pill ${slot === "Reasoning" ? "pill-purple" : "pill-info"}`}>{slot}</span></h3>
              {!profiles.some(p => p.slot === slot) && <small className="muted">暂无已配置实例</small>}
              {profiles.filter(p => p.slot === slot).map(p => {
                const state = probes[p.id]?.profile === p ? probes[p.id] : undefined;
                const busy = state?.status === "running";
                const ttft = state?.sample ? state.sample.ttftMs : p.ttftMs;
                const tools = state?.sample ? state.sample.toolCalls : p.toolCalls;
                return (
                  <article className="item stack" key={p.id}>
                    <div className="row spread"><strong>{p.name}</strong><span className={`pill ${p.online ? "pill-ok" : "pill-neutral"}`}>{p.online ? "在线" : "离线"}</span></div>
                    <small className="muted">Key · {p.keyLast4 ? `•••• ${p.keyLast4.slice(-4)}` : "未提供"}</small>
                    <div className="row">
                      <span className="pill pill-neutral">TTFT · {ttft == null ? "未知" : `${ttft} ms`}</span>
                      <span className={`pill ${tools == null ? "pill-neutral" : tools ? "pill-ok" : "pill-warn"}`}>tool_calls · {tools == null ? "未知" : tools ? "支持" : "不支持"}</span>
                    </div>
                    <div className="row spread">
                      <button type="button" className="btn btn-ghost" disabled={busy || !p.online || !p.probe} onClick={() => probe(p)}>
                        {busy ? "探针中…" : "3秒探针"}
                      </button>
                      <span role="status" className={`pill ${busy ? "pill-info" : state?.status === "error" ? "pill-err" : state?.status === "ok" ? "pill-ok" : "pill-neutral"}`}>
                        {busy ? "正在检测协议…" : state?.message ?? (state?.status === "ok" ? "检测完成" : !p.online ? "实例离线" : p.probe ? "待检测" : "未接入探针")}
                      </span>
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
        </aside>
      </div>
    </main>
  );
}

export default ProjectsLlmPage;
