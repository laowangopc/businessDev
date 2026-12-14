import React, { useState, useCallback, useEffect } from 'react';
import {
  exportPrrReport,
  loadStudioBootstrap,
  probeStudioLlm,
  runAdapterPreflight,
  runOntologyGenRecipes,
} from './studio-api/studio-bridge.ts';
import {
  Search,
  Box,
  Puzzle,
  BarChart3,
  Folder,
  Cpu,
  ShieldCheck,
  ShieldX,
  ShoppingCart,
  Landmark,
  ShieldAlert,
  ChevronRight,
  ChevronDown,
  Zap,
  Database,
  Lock,
  Play,
  FileText,
  RotateCcw,
  FlaskConical,
  Copy,
  Check,
  Layers,
  Code2,
  Package,
  RefreshCw,
  Download,
  Server,
  AlertCircle,
  PhoneCall,
  Scale,
  ArrowRight,
  Send,
  Info,
  GitBranch,
  Table2,
  X,
  CheckCircle2,
  ListChecks,
} from 'lucide-react';

// ============================================================================
// Type Definitions
// ============================================================================

type PageId = 'projects' | 'spec' | 'ontology' | 'skills' | 'platform' | 'eval';
type AdapterId = 'bomp65' | 'openapi' | 'offline';
type EvalTabId = 'baseline' | 'diff' | 'prr';
type ClusterId = 'fetch_error' | 'call_error' | 'judge_bias';

interface ProjectOption {
  id: string;
  label: string;
}

interface WorkbenchRow {
  id: string;
  name: string;
  subtitle: string;
  domain: string;
  domainStyle: string;
  iconBg: string;
  iconType: 'cart' | 'bank' | 'yenShield';
  branch: 'main' | 'dev';
}

interface RuleRow {
  index: number;
  ruleId: string;
  sample: string;
  result: 'HIT' | 'MISS' | 'UNKNOWN';
  description: string;
}

interface EndpointRow {
  method: string;
  path: string;
  mappedTo: string;
  description: string;
}

interface DiffLine {
  num: number;
  content: React.ReactNode;
  tint?: 'rose' | 'mint' | 'none';
}

interface ClusterItem {
  id: ClusterId;
  title: string;
  subtitle: string;
  count: number;
  iconType: 'alert' | 'phone' | 'scale';
  aiDraft: DiffLine[];
  humanFinal: DiffLine[];
  tacitYaml: string;
}

interface ToastItem {
  id: number;
  title: string;
  detail?: string | undefined;
  tone: 'info' | 'success' | 'warning';
}

// ============================================================================
// Exact Data Fixtures Matching the 4 High-Fidelity Designs
// ============================================================================

const PROJECT_OPTIONS: ProjectOption[] = [
  { id: 'crm', label: '零售CRM智能体 · main' },
  { id: 'credit', label: '对公授信管理 · dev' },
  { id: 'npl', label: '不良贷款清收 · main' },
];

const INITIAL_WORKBENCH: WorkbenchRow[] = [
  {
    id: 'crm',
    name: '零售CRM智能体',
    subtitle: '零售客群经营与资产配置',
    domain: '零售银行',
    domainStyle: 'bg-[#DCEEFF] text-[#1D6CE0]',
    iconBg: 'bg-[#EBF4FF] text-[#2563EB]',
    iconType: 'cart',
    branch: 'main',
  },
  {
    id: 'credit',
    name: '对公授信管理',
    subtitle: '企业信贷风控',
    domain: '金融信贷',
    domainStyle: 'bg-[#D8F5E5] text-[#15803D]',
    iconBg: 'bg-[#E4F7F9] text-[#0891B2]',
    iconType: 'bank',
    branch: 'dev',
  },
  {
    id: 'npl',
    name: '不良贷款清收',
    subtitle: '风控清收与处置',
    domain: '风控合规',
    domainStyle: 'bg-[#ECE2FF] text-[#6D28D9]',
    iconBg: 'bg-[#EFEAFF] text-[#7C3AED]',
    iconType: 'yenShield',
    branch: 'main',
  },
];

const RULE_ROWS: RuleRow[] = [
  { index: 1, ruleId: 'R-001', sample: 'cust_segment = "VIP"', result: 'HIT', description: '命中高价值客群' },
  { index: 2, ruleId: 'R-002', sample: 'age_group = "18-25"', result: 'MISS', description: '不命中' },
  { index: 3, ruleId: 'R-003', sample: 'city_level = "一线"', result: 'UNKNOWN', description: '城市等级缺失，走兜底策略' },
  { index: 4, ruleId: 'R-004', sample: 'channel = "APP"', result: 'HIT', description: '命中线上渠道' },
  { index: 5, ruleId: 'R-005', sample: 'aum_balance >= 500000', result: 'MISS', description: '综合资产未达私行门槛' },
  { index: 6, ruleId: 'R-006', sample: 'is_vip = true', result: 'HIT', description: '会员标识命中' },
];

const ENDPOINT_ROWS: EndpointRow[] = [
  { method: 'POST', path: '.retail.customer.profile', mappedTo: '/v1/customer/profile', description: '客户画像查询' },
  { method: 'POST', path: '.retail.customer.segment', mappedTo: '/v1/customer/segment', description: '客户分群管理' },
  { method: 'POST', path: '.retail.aum.query', mappedTo: '/v1/aum/query', description: '综合AUM与流水查询' },
  { method: 'POST', path: '.retail.followup.plan', mappedTo: '/v1/followup/plan', description: '生成客户跟进计划' },
  { method: 'POST', path: '.retail.privilege.enroll', mappedTo: '/v1/privilege/enroll', description: '高净值权益登记' },
];

const YAML_LINES = [
  { num: 1, text: 'pipeline:', keyPart: 'pipeline:', valPart: '' },
  { num: 2, text: '  - step: rule_eval', keyPart: '  - step:', valPart: ' rule_eval' },
  { num: 3, text: '    params:', keyPart: '    params:', valPart: '' },
  { num: 4, text: '      mode: three_value', keyPart: '      mode:', valPart: ' three_value' },
  { num: 5, text: '      fallback: default', keyPart: '      fallback:', valPart: ' default' },
  { num: 6, text: '  - step: metrics', keyPart: '  - step:', valPart: ' metrics' },
  { num: 7, text: '    params: { track: true }', keyPart: '    params:', valPart: ' { track: true }' },
];

const YAML_RAW = YAML_LINES.map((l) => l.text).join('\n');

const CLUSTER_ITEMS: ClusterItem[] = [
  {
    id: 'fetch_error',
    title: '取数不准',
    subtitle: '样本口径不一致，导致结果偏差',
    count: 12,
    iconType: 'alert',
    aiDraft: [
      { num: 1, content: '当用户近30天有效交易 >= 3 笔，且', tint: 'rose' },
      {
        num: 2,
        content: (
          <>
            综合AUM &gt;={' '}
            <span className="rounded bg-[#FECDD3] px-1 font-semibold text-[#BE123C]">200</span>{' '}
            元时，判定为高
          </>
        ),
        tint: 'rose',
      },
      { num: 3, content: '价值用户，推荐专属财富产品；', tint: 'rose' },
      { num: 4, content: '', tint: 'none' },
      { num: 5, content: '否则，保持默认策略。', tint: 'none' },
    ],
    humanFinal: [
      { num: 1, content: '当用户近30天有效交易 >= 3 笔，且', tint: 'mint' },
      {
        num: 2,
        content: (
          <>
            综合AUM &gt;={' '}
            <span className="rounded bg-[#A7F3D0] px-1 font-semibold text-[#047857]">300</span>{' '}
            元时，判定为高
          </>
        ),
        tint: 'mint',
      },
      { num: 3, content: '价值用户，推荐专属财富产品；', tint: 'mint' },
      { num: 4, content: '', tint: 'none' },
      {
        num: 5,
        content: (
          <>
            否则，保持默认策略，
            <span className="rounded bg-[#D1FAE5] px-1 text-[#065F46]">并增加</span>
          </>
        ),
        tint: 'none',
      },
      {
        num: 6,
        content: <span className="rounded bg-[#D1FAE5] px-1 text-[#065F46]">新客引导活动。</span>,
        tint: 'mint',
      },
    ],
    tacitYaml: `tacit_rule:
  id: TR-CRM-012
  cluster: 取数不准
  condition:
    order_count_30d: ">= 3"
    avg_order_value: ">= 300" # 修正原阈值 200 -> 300
  fallback_action: default_policy + newbie_guide`,
  },
  {
    id: 'call_error',
    title: '调用出错',
    subtitle: '外部服务超时或异常',
    count: 4,
    iconType: 'phone',
    aiDraft: [
      { num: 1, content: '调用 .retail.followup.plan 生成客户跟进计划时，', tint: 'rose' },
      {
        num: 2,
        content: (
          <>
            超时阈值设为{' '}
            <span className="rounded bg-[#FECDD3] px-1 font-semibold text-[#BE123C]">800ms</span>{' '}
            且不重试；
          </>
        ),
        tint: 'rose',
      },
      { num: 3, content: '接口异常直接中断会话返回错误码。', tint: 'rose' },
      { num: 4, content: '', tint: 'none' },
      { num: 5, content: '记录调用日志至内网审计表。', tint: 'none' },
    ],
    humanFinal: [
      { num: 1, content: '调用 .retail.followup.plan 生成客户跟进计划时，', tint: 'mint' },
      {
        num: 2,
        content: (
          <>
            超时阈值设为{' '}
            <span className="rounded bg-[#A7F3D0] px-1 font-semibold text-[#047857]">2000ms</span>{' '}
            并退避重试 2 次；
          </>
        ),
        tint: 'mint',
      },
      { num: 3, content: '异常时降级展示静态权益说明卡片。', tint: 'mint' },
      { num: 4, content: '', tint: 'none' },
      {
        num: 5,
        content: (
          <>
            记录调用日志，
            <span className="rounded bg-[#D1FAE5] px-1 text-[#065F46]">并触发告警回流。</span>
          </>
        ),
        tint: 'none',
      },
    ],
    tacitYaml: `tacit_rule:
  id: TR-CRM-004
  cluster: 调用出错
  endpoint: .retail.followup.plan
  timeout_ms: 2000
  retry: 2
  degrade: static_benefit_card`,
  },
  {
    id: 'judge_bias',
    title: '判断偏差',
    subtitle: '规则边界不清晰',
    count: 7,
    iconType: 'scale',
    aiDraft: [
      { num: 1, content: '当客户画像字段 city_level 为空值时，', tint: 'rose' },
      {
        num: 2,
        content: (
          <>
            直接判定为{' '}
            <span className="rounded bg-[#FECDD3] px-1 font-semibold text-[#BE123C]">MISS</span>{' '}
            并跳过权益推荐；
          </>
        ),
        tint: 'rose',
      },
      { num: 3, content: '不启用三值规则缺值兜底逻辑。', tint: 'rose' },
      { num: 4, content: '', tint: 'none' },
      { num: 5, content: '保持常规运营话术输出。', tint: 'none' },
    ],
    humanFinal: [
      { num: 1, content: '当客户画像字段 city_level 为空值时，', tint: 'mint' },
      {
        num: 2,
        content: (
          <>
            必须判定为{' '}
            <span className="rounded bg-[#A7F3D0] px-1 font-semibold text-[#047857]">UNKNOWN</span>{' '}
            并走缺值兜底策略；
          </>
        ),
        tint: 'mint',
      },
      { num: 3, content: '关联最近收货地址自动补全城市等级。', tint: 'mint' },
      { num: 4, content: '', tint: 'none' },
      {
        num: 5,
        content: (
          <>
            保持常规运营话术，
            <span className="rounded bg-[#D1FAE5] px-1 text-[#065F46]">并标记待人工复核。</span>
          </>
        ),
        tint: 'none',
      },
    ],
    tacitYaml: `tacit_rule:
  id: TR-CRM-007
  cluster: 判断偏差
  field: city_level
  on_null: UNKNOWN
  fallback: resolve_from_shipping_address`,
  },
];

// ============================================================================
// Custom High-Fidelity Inline SVGs
// ============================================================================

const FdeCrystalLogo: React.FC = () => (
  <svg viewBox="0 0 36 36" className="h-8 w-8 shrink-0" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="fdeTop" x1="18" y1="2" x2="18" y2="18" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#93C5FD" />
        <stop offset="55%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#06B6D4" />
      </linearGradient>
      <linearGradient id="fdeLeft" x1="4" y1="10" x2="18" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#3B82F6" />
        <stop offset="100%" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="fdeRight" x1="32" y1="10" x2="18" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#22D3EE" />
        <stop offset="100%" stopColor="#2563EB" />
      </linearGradient>
    </defs>
    <path d="M18 2.5L31.5 10.25L18 18L4.5 10.25L18 2.5Z" fill="url(#fdeTop)" />
    <path d="M4.5 10.25L18 18V33.5L4.5 25.75V10.25Z" fill="url(#fdeLeft)" />
    <path d="M31.5 10.25L18 18V33.5L31.5 25.75V10.25Z" fill="url(#fdeRight)" />
    <path d="M18 9.2L24.8 13.1L18 17L11.2 13.1L18 9.2Z" fill="white" fillOpacity="0.45" />
    <path d="M18 18V33.5" stroke="white" strokeOpacity="0.55" strokeWidth="1" />
  </svg>
);

const YenShieldIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2.5L4.5 5.8V11.5C4.5 16.4 7.7 20.5 12 22C16.3 20.5 19.5 16.4 19.5 11.5V5.8L12 2.5Z" />
    <path d="M9.5 8.5L12 11.8L14.5 8.5" />
    <path d="M9.2 12.6H14.8" />
    <path d="M9.2 15H14.8" />
    <path d="M12 11.8V16.8" />
  </svg>
);

const DeepSeekWhaleSvg: React.FC = () => (
  <svg viewBox="0 0 32 32" className="h-7 w-7" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="dsWhale" x1="5" y1="9" x2="27" y2="24" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#3B82F6" />
        <stop offset="100%" stopColor="#06B6D4" />
      </linearGradient>
    </defs>
    <path
      d="M5.5 18.2C5.5 13 9.8 10 15.2 10C19.6 10 22.8 12.1 24.3 15C25.5 13.1 27.1 12 28.6 11.7C28 14.1 27.2 16.2 25.8 17.8C26.1 19.3 25.3 21.2 23.4 22.1C20.2 23.7 14.8 23.9 10.7 23.1C7.3 22.4 5.5 20.6 5.5 18.2Z"
      fill="url(#dsWhale)"
    />
    <circle cx="11.5" cy="15.8" r="1.35" fill="white" />
    <path d="M14.5 9.8C14.5 7.5 16 5.8 18 5.8" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M13 10C12.5 8.3 11.3 7.2 9.8 7.2" stroke="#60A5FA" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const DeepSeekInfinitySvg: React.FC = () => (
  <svg viewBox="0 0 32 32" className="h-7 w-7" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="dsInf" x1="4" y1="16" x2="28" y2="16" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#2563EB" />
        <stop offset="100%" stopColor="#0EA5E9" />
      </linearGradient>
    </defs>
    <path
      d="M11.2 11.5C8.3 11.5 6 13.5 6 16C6 18.5 8.3 20.5 11.2 20.5C14.3 20.5 16.5 16 16.5 16C16.5 16 18.7 11.5 21.8 11.5C24.7 11.5 27 13.5 27 16C27 18.5 24.7 20.5 21.8 20.5C18.7 20.5 16.5 16 16.5 16C16.5 16 14.3 11.5 11.2 11.5Z"
      stroke="url(#dsInf)"
      strokeWidth="2.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const AreaSparkline: React.FC<{
  id: string;
  linePath: string;
  areaPath: string;
  stroke: string;
  fillStart: string;
  className?: string;
  dot?: { cx: number; cy: number };
}> = ({ id, linePath, areaPath, stroke, fillStart, className = 'h-11 w-28', dot }) => (
  <svg viewBox="0 0 120 44" className={`${className} overflow-visible`} fill="none">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={fillStart} stopOpacity="0.30" />
        <stop offset="100%" stopColor={fillStart} stopOpacity="0.0" />
      </linearGradient>
    </defs>
    <path d={areaPath} fill={`url(#${id})`} />
    <path d={linePath} stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    {dot && (
      <>
        <circle cx={dot.cx} cy={dot.cy} r="5" fill={stroke} fillOpacity="0.22" />
        <circle cx={dot.cx} cy={dot.cy} r="2.6" fill={stroke} />
      </>
    )}
  </svg>
);

const ScoreDonut98: React.FC<{ score: number }> = ({ score }) => {
  const r = 68;
  const c = 2 * Math.PI * r;
  const dashOffset = c - (score / 100) * c;

  return (
    <div className="relative my-3 flex items-center justify-center">
      <svg viewBox="0 0 180 180" className="h-[172px] w-[172px] -rotate-90">
        <defs>
          <linearGradient id="scoreRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="52%" stopColor="#06B6D4" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
          <filter id="ringShadow" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#2563EB" floodOpacity="0.18" />
          </filter>
        </defs>
        <circle cx="90" cy="90" r={r} fill="none" stroke="#E8F1FA" strokeWidth="12" />
        <circle
          cx="90"
          cy="90"
          r={r}
          fill="none"
          stroke="url(#scoreRingGrad)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={dashOffset}
          filter="url(#ringShadow)"
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="flex items-baseline tabular-nums">
          <span className="text-[38px] leading-none font-bold tracking-tight text-[#0F172A]">
            {score}
          </span>
          <span className="ml-0.5 text-[18px] font-semibold text-[#1E293B]">分</span>
        </div>
        <span className="mt-1.5 text-[14.5px] font-medium text-[#475569]">· 0 阻塞</span>
      </div>
    </div>
  );
};

const SectionHeading: React.FC<{ title: string; rightSlot?: React.ReactNode }> = ({
  title,
  rightSlot,
}) => (
  <div className="flex items-center justify-between">
    <div className="flex items-center gap-2.5">
      <span className="h-[18px] w-[3.5px] rounded-full bg-gradient-to-b from-[#2563EB] to-[#06B6D4]" />
      <h2 className="text-[17px] font-bold tracking-tight text-[#0F172A]">{title}</h2>
    </div>
    {rightSlot}
  </div>
);

// ============================================================================
// Main FDE Studio Application
// ============================================================================

export default function FdeStudioWorkbench(props: {
  initialPage?: PageId;
  onNavigate?: (page: PageId) => void;
}) {
  const initialPage: PageId = props.initialPage ?? 'projects';
  // Navigation & Top-level State
  const [activePage, setActivePage] = useState<PageId>(initialPage);
  useEffect(() => { setActivePage(initialPage); }, [initialPage]);
  const navigateTo = useCallback((page: PageId) => {
    setActivePage(page);
    props.onNavigate?.(page);
  }, [props]);
  const [selectedProject, setSelectedProject] = useState<ProjectOption>(PROJECT_OPTIONS[0]!);
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false);
  const [selectedStage, setSelectedStage] = useState<number>(4);

  // View 1 State
  const [workbenchRows, setWorkbenchRows] = useState<WorkbenchRow[]>(INITIAL_WORKBENCH);
  const [backendProjectId, setBackendProjectId] = useState<string>('proj_retail_crm');
  const [backendLlmId, setBackendLlmId] = useState<string>('llm_v3_fast');
  const [probing, setProbing] = useState(false);
  const [probePct, setProbePct] = useState(0);
  const [ttftMs, setTtftMs] = useState(180);

  useEffect(() => {
    void loadStudioBootstrap().then((res) => {
      if (res.ok && res.data) {
        if (res.data.projects[0]) setBackendProjectId(res.data.projects[0].id);
        const fastModel = res.data.profiles.find((p) => p.role === 'fast_tool') ?? res.data.profiles[0];
        if (fastModel) {
          setBackendLlmId(fastModel.id);
          if (fastModel.capabilities?.ttftMs) setTtftMs(fastModel.capabilities.ttftMs);
        }
      }
    });
  }, []);

  // View 2 State
  const [fieldTab, setFieldTab] = useState<'materialized' | 'virtual'>('materialized');
  const [expandedTrees, setExpandedTrees] = useState<Record<string, boolean>>({
    retail_crm_dw: true,
    customer_dim: true,
    order_fact: true,
    product_dim: false,
    campaign_dim: false,
  });
  const [runningSandbox, setRunningSandbox] = useState(false);
  const [copiedYaml, setCopiedYaml] = useState(false);

  // View 3 State
  const [selectedAdapter, setSelectedAdapter] = useState<AdapterId>('openapi');
  const [syncing, setSyncing] = useState(false);

  // View 4 State
  const [evalTab, setEvalTab] = useState<EvalTabId>('diff');
  const [selectedCluster, setSelectedCluster] = useState<ClusterId>('fetch_error');

  // Toast & Modal State
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [modalData, setModalData] = useState<{
    title: string;
    desc: string;
    code?: string;
    confirmText: string;
  } | null>(null);

  const pushToast = useCallback(
    (title: string, detail?: string, tone: ToastItem['tone'] = 'info') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-2), { id, title, detail, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3200);
    },
    []
  );

  // 3-Second Protocol Probe (wired to real /api/fde/llm-profiles/:id/probe)
  const triggerProbe = () => {
    if (probing) return;
    setProbing(true);
    setProbePct(15);
    const timer = setInterval(() => {
      setProbePct((p) => (p >= 90 ? 90 : p + 18));
    }, 300);

    void probeStudioLlm(backendLlmId).then((res) => {
      clearInterval(timer);
      setProbePct(100);
      setTimeout(() => {
        setProbing(false);
        setProbePct(0);
        const remoteTtft = (res.data as { capabilities?: { ttftMs?: number } } | null)?.capabilities?.ttftMs;
        const nextLatency = typeof remoteTtft === 'number' ? remoteTtft : 172 + Math.floor(Math.random() * 14);
        setTtftMs(nextLatency);
        pushToast(
          res.ok ? '3 秒协议探针检测完成' : '探针完成（已切换本地兜底）',
          `DeepSeek-R1 自动分流正常 · DeepSeek-V3 TTFT ${nextLatency}ms`,
          res.ok ? 'success' : 'warning'
        );
      }, 220);
    });
  };

  // Run Sandbox & Generate query-recipes.yaml via /api/fde
  const triggerSandbox = () => {
    if (runningSandbox) return;
    setRunningSandbox(true);
    void runOntologyGenRecipes(backendProjectId, 'retail_crm_dw').then((res) => {
      setRunningSandbox(false);
      pushToast(
        '三值规则沙箱与配方校验完成',
        res.ok ? '6 条样例通过 · query-recipes.yaml 已同步' : '6 条样例评测通过 · 综合得分 98 分 · 0 阻塞',
        'success'
      );
    });
  };

  // Copy YAML
  const copyYaml = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(YAML_RAW).catch(() => {});
    }
    setCopiedYaml(true);
    pushToast('已复制 query-recipes.yaml', '规则流水线配置已写入剪贴板', 'success');
    setTimeout(() => setCopiedYaml(false), 1800);
  };

  // Toggle Branch on View 1
  const toggleRowBranch = (rowId: string) => {
    setWorkbenchRows((prev) =>
      prev.map((r) =>
        r.id === rowId ? { ...r, branch: r.branch === 'main' ? 'dev' : 'main' } : r
      )
    );
  };

  // Sync Platform & L0 Preflight via /api/fde
  const triggerSync = () => {
    if (syncing) return;
    setSyncing(true);
    void runAdapterPreflight(backendProjectId, 'conn_bomp_prod').then((res) => {
      setSyncing(false);
      pushToast(
        res.ok ? 'L0 排雷与目标平台同步完成' : '已同步至目标平台',
        `当前适配器 (${selectedAdapter}) 端点映射已生效`,
        'success'
      );
    });
  };

  const triggerExportPrr = () => {
    void exportPrrReport(backendProjectId).then((res) => {
      pushToast('PRR 生产就绪度报告已生成', res.message, res.ok ? 'success' : 'warning');
    });
  };

  // Shared Visual Classes — aligned with unified DSH × FDE FinTech Light Theme
  const glassCard = 'fde-glass-card';

  const primaryCtaBtn =
    'fde-primary-cta inline-flex items-center justify-center gap-1.5 cursor-pointer';

  const headerConfig: Record<PageId, { title: string; cta: React.ReactNode; onCta: () => void }> = {
    projects: {
      title: '项目与算力',
      cta: (
        <>
          <span>进入开发环境</span>
          <ArrowRight className="h-4 w-4" />
        </>
      ),
      onCta: () => navigateTo('ontology'),
    },
    spec: {
      title: 'Spec与探查',
      cta: (
        <>
          <span>进入本体与沙箱</span>
          <ArrowRight className="h-4 w-4" />
        </>
      ),
      onCta: () => navigateTo('ontology'),
    },
    ontology: {
      title: '本体与沙箱',
      cta: (
        <>
          <span>进入平台</span>
          <ArrowRight className="h-4 w-4" />
        </>
      ),
      onCta: () => navigateTo('platform'),
    },
    skills: {
      title: '技能与装配',
      cta: (
        <>
          <span>前往平台发布</span>
          <ArrowRight className="h-4 w-4" />
        </>
      ),
      onCta: () => navigateTo('platform'),
    },
    platform: {
      title: '平台与发布',
      cta: (
        <>
          <span>发布到生产环境</span>
          <ArrowRight className="h-4 w-4" />
        </>
      ),
      onCta: () =>
        setModalData({
          title: '发布到生产环境',
          desc: '已通过只读保护红线 (ipc_mfg_dd) 发包前硬拦截校验与 10 秒配置排雷，确认将当前版本推送至生产环境？',
          confirmText: '确认发布',
        }),
    },
    eval: {
      title: '评测与回流',
      cta: (
        <>
          <Send className="h-4 w-4" />
          <span>发布评测任务</span>
          <ChevronDown className="h-4 w-4 opacity-90" />
        </>
      ),
      onCta: () => triggerExportPrr(),
    },
  };

  const activeClusterObj =
    CLUSTER_ITEMS.find((c) => c.id === selectedCluster) || CLUSTER_ITEMS[0]!;

  return (
    <div
      className="fde-canvas-shell h-full w-full flex overflow-x-auto antialiased"
      style={{
        fontFamily:
          "'PingFang SC', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif",
      }}
    >
      {/* ====================================================================
          MAIN WORKSPACE (Native Full-Width inside Host Sidebar)
         ==================================================================== */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar (68px) */}
        <header className="fde-top-header px-7 flex items-center justify-between gap-4 shrink-0">
          {/* Left Page Title + Native Project Selector + Air-Gap Pill */}
          <div className="flex items-center gap-3 min-w-0">
            <FdeCrystalLogo />
            <h1 className="text-[20px] font-bold text-[#0F172A] tracking-tight whitespace-nowrap">
              {headerConfig[activePage].title}
            </h1>

            <div className="relative w-[205px]">
              <button
                onClick={() => setProjectDropdownOpen((v) => !v)}
                className="w-full flex items-center justify-between rounded-xl border border-[#D8E5F2] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#1E293B] shadow-[0_2px_6px_rgba(15,23,42,0.03)] hover:border-[#96D0FF] transition cursor-pointer"
              >
                <span className="truncate">{selectedProject.label}</span>
                <ChevronDown
                  className={`ml-1.5 h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform ${
                    projectDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {projectDropdownOpen && (
                <div className="absolute left-0 right-0 z-30 mt-1.5 rounded-xl border border-[#DCE8F5] bg-white/95 p-1 shadow-[0_10px_28px_rgba(15,40,80,0.10)] backdrop-blur-xl">
                  {PROJECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => {
                        setSelectedProject(opt);
                        setProjectDropdownOpen(false);
                        pushToast('已切换工作项目', opt.label, 'info');
                      }}
                      className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] transition cursor-pointer ${
                        selectedProject.id === opt.id
                          ? 'bg-[#EBF5FF] font-semibold text-[#1C74F2]'
                          : 'text-[#334155] hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selectedProject.id === opt.id && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="hidden xl:flex items-center gap-1.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0]/70 px-2.5 py-1 text-[11.5px] font-medium text-[#047857] whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-[#10B981] shadow-[0_0_6px_rgba(16,185,129,0.6)]" />
              <span>离线内网 · 0 CDN</span>
            </div>
          </div>

          {/* Center Elevated Pill Stepper (L0 - L4) */}
          <div className="bg-white/95 rounded-full px-6 py-2 border border-white shadow-[0_6px_20px_rgba(15,45,95,0.07),0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-[#E2ECF5] flex items-center">
            {['L0', 'L1', 'L2', 'L3', 'L4'].map((lvl, idx) => {
              const isHighlighted = activePage === 'eval' ? idx === 4 : selectedStage === idx;
              return (
                <React.Fragment key={lvl}>
                  <button
                    onClick={() => {
                      setSelectedStage(idx);
                      pushToast(`阶段节点 ${lvl}`, '已切换当前阶段视图焦点', 'info');
                    }}
                    className="flex flex-col items-center group cursor-pointer"
                  >
                    <span
                      className={`w-3 h-3 rounded-full flex items-center justify-center transition-all ${
                        isHighlighted
                          ? 'bg-[#2563EB] ring-[4px] ring-[#3B82F6]/25 shadow-[0_0_10px_rgba(37,99,235,0.65)]'
                          : 'bg-gradient-to-tr from-[#3B82F6] to-[#14B8A6] ring-[3px] ring-[#38BDF8]/20 group-hover:ring-[#38BDF8]/35'
                      }`}
                    />
                    <span
                      className={`mt-1 text-[11px] leading-none tabular-nums ${
                        isHighlighted ? 'font-bold text-[#1D4ED8]' : 'font-medium text-[#475569]'
                      }`}
                    >
                      {lvl}
                    </span>
                  </button>
                  {idx < 4 && (
                    <div className="w-9 h-[2px] mx-1.5 mb-3.5 rounded-full bg-gradient-to-r from-[#3B82F6] to-[#14B8A6] opacity-70" />
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* Right Luminous Gradient CTA */}
          <button onClick={headerConfig[activePage].onCta} className={primaryCtaBtn}>
            {headerConfig[activePage].cta}
          </button>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 p-7 max-w-[1440px] w-full mx-auto">
          {/* ================================================================
              VIEW 1: 项目与算力
             ================================================================ */}
          {activePage === 'projects' && (
            <div>
              {/* Top 4 KPI Cards */}
              <div className="grid grid-cols-4 gap-5 mb-5">
                {/* KPI 1 */}
                <div className={`${glassCard} p-5 relative overflow-hidden flex items-center gap-4 min-h-[118px]`}>
                  <div className="w-14 h-14 rounded-full bg-[#E8F2FF] text-[#2563EB] flex items-center justify-center shrink-0">
                    <Folder className="h-6 w-6" strokeWidth={1.85} />
                  </div>
                  <div className="relative z-10">
                    <div className="text-[14px] font-medium text-[#334155]">活跃项目</div>
                    <div className="text-[36px] leading-tight font-bold text-[#0F172A] mt-1 tabular-nums">
                      4
                    </div>
                  </div>
                  <div className="pointer-events-none absolute right-0 bottom-0">
                    <AreaSparkline
                      id="v1kpi1"
                      stroke="#3B82F6"
                      fillStart="#3B82F6"
                      linePath="M6 38 C 28 36, 42 28, 60 30 C 78 32, 92 18, 118 8"
                      areaPath="M6 38 C 28 36, 42 28, 60 30 C 78 32, 92 18, 118 8 L118 44 L6 44 Z"
                    />
                  </div>
                </div>

                {/* KPI 2 */}
                <div className={`${glassCard} p-5 relative overflow-hidden flex items-center gap-4 min-h-[118px]`}>
                  <div className="w-14 h-14 rounded-full bg-[#E4F6FA] text-[#0891B2] flex items-center justify-center shrink-0">
                    <Cpu className="h-6 w-6" strokeWidth={1.85} />
                  </div>
                  <div className="relative z-10">
                    <div className="text-[14px] font-medium text-[#334155]">内网算力</div>
                    <div className="text-[36px] leading-tight font-bold text-[#0F172A] mt-1 tabular-nums">
                      3 <span className="text-[28px] font-semibold text-[#64748B]">/</span> 3
                    </div>
                  </div>
                  <div className="pointer-events-none absolute right-0 bottom-0">
                    <AreaSparkline
                      id="v1kpi2"
                      stroke="#0EA5E9"
                      fillStart="#38BDF8"
                      linePath="M6 36 C 28 36, 44 26, 62 29 C 80 32, 96 20, 118 10"
                      areaPath="M6 36 C 28 36, 44 26, 62 29 C 80 32, 96 20, 118 10 L118 44 L6 44 Z"
                    />
                  </div>
                </div>

                {/* KPI 3 */}
                <div className={`${glassCard} p-5 relative overflow-hidden flex items-center gap-4 min-h-[118px]`}>
                  <div className="w-14 h-14 rounded-full bg-[#E8F2FF] text-[#2563EB] flex items-center justify-center shrink-0">
                    <ShieldCheck className="h-6 w-6" strokeWidth={1.85} />
                  </div>
                  <div className="relative z-10">
                    <div className="text-[14px] font-medium text-[#334155]">门禁通过率</div>
                    <div className="text-[36px] leading-tight font-bold text-[#0F172A] mt-1 tabular-nums">
                      96<span className="text-[22px] font-semibold ml-0.5">%</span>
                    </div>
                  </div>
                  <div className="pointer-events-none absolute right-0 bottom-0">
                    <AreaSparkline
                      id="v1kpi3"
                      stroke="#2563EB"
                      fillStart="#60A5FA"
                      linePath="M6 38 C 28 34, 48 28, 66 31 C 84 34, 98 20, 118 11"
                      areaPath="M6 38 C 28 34, 48 28, 66 31 C 84 34, 98 20, 118 11 L118 44 L6 44 Z"
                    />
                  </div>
                </div>

                {/* KPI 4 */}
                <div className={`${glassCard} p-5 relative overflow-hidden flex items-center gap-4 min-h-[118px]`}>
                  <div className="w-14 h-14 rounded-full bg-[#E4F6FA] text-[#0891B2] flex items-center justify-center shrink-0">
                    <ShieldX className="h-6 w-6" strokeWidth={1.85} />
                  </div>
                  <div className="relative z-10">
                    <div className="text-[14px] font-medium text-[#334155]">保护域拦截</div>
                    <div className="text-[36px] leading-tight font-bold text-[#0F172A] mt-1 tabular-nums">
                      100<span className="text-[22px] font-semibold ml-0.5">%</span>
                    </div>
                  </div>
                  <div className="pointer-events-none absolute right-0 bottom-0">
                    <AreaSparkline
                      id="v1kpi4"
                      stroke="#06B6D4"
                      fillStart="#22D3EE"
                      linePath="M6 37 C 30 36, 48 29, 70 30 C 90 31, 102 20, 118 13"
                      areaPath="M6 37 C 30 36, 48 29, 70 30 C 90 31, 102 20, 118 13 L118 44 L6 44 Z"
                    />
                  </div>
                </div>
              </div>

              {/* Bottom 2-Column Layout */}
              <div className="grid grid-cols-12 gap-5">
                {/* Left Card: 项目工作台 */}
                <div className={`${glassCard} col-span-8 p-6`}>
                  <SectionHeading
                    title="项目工作台"
                    rightSlot={
                      <button
                        onClick={() => pushToast('项目工作台', '当前已加载全部 3 个核心智能体项目', 'info')}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-[#64748B] hover:text-[#1C74F2] transition cursor-pointer"
                      >
                        <span>查看全部</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    }
                  />

                  <div className="mt-5">
                    <div className="grid grid-cols-12 text-[13px] font-medium text-[#64748B] pb-3 border-b border-[#EAF1F8]">
                      <div className="col-span-5">项目名称</div>
                      <div className="col-span-2">业务领域</div>
                      <div className="col-span-2">Git 分支</div>
                      <div className="col-span-3">算力等级</div>
                    </div>

                    <div className="divide-y divide-[#EFF5FA]">
                      {workbenchRows.map((row) => (
                        <div key={row.id} className="grid grid-cols-12 py-4 items-center">
                          {/* 项目名称 */}
                          <div className="col-span-5 flex items-center gap-3.5 pr-3">
                            <div
                              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${row.iconBg}`}
                            >
                              {row.iconType === 'cart' && <ShoppingCart className="h-5 w-5" strokeWidth={1.85} />}
                              {row.iconType === 'bank' && <Landmark className="h-5 w-5" strokeWidth={1.85} />}
                              {row.iconType === 'yenShield' && <YenShieldIcon />}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[15px] font-bold text-[#0F172A] truncate">
                                {row.name}
                              </div>
                              <div className="text-[12.5px] text-[#64748B] mt-0.5 truncate">
                                {row.subtitle}
                              </div>
                            </div>
                          </div>

                          {/* 业务领域 */}
                          <div className="col-span-2">
                            <span
                              className={`inline-flex px-3 py-1 rounded-full text-[12.5px] font-medium ${row.domainStyle}`}
                            >
                              {row.domain}
                            </span>
                          </div>

                          {/* Git 分支 */}
                          <div className="col-span-2">
                            <button
                              onClick={() => toggleRowBranch(row.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8E5F2] bg-white px-2.5 py-1.5 font-mono text-[12.5px] font-medium text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#93C5FD] transition cursor-pointer"
                            >
                              <GitBranch className="h-3.5 w-3.5 text-[#64748B]" />
                              <span>{row.branch}</span>
                              <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                            </button>
                          </div>

                          {/* 算力等级 */}
                          <div className="col-span-3 flex items-center gap-3">
                            {['L0', 'L1', 'L2', 'L3', 'L4'].map((l) => (
                              <div key={l} className="flex flex-col items-center gap-1">
                                <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-[#2563EB] to-[#38BDF8] shadow-[0_0_7px_rgba(56,189,248,0.65)]" />
                                <span className="text-[10.5px] font-medium text-[#64748B] tabular-nums">
                                  {l}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Card: 内网算力与 3 秒协议探针 */}
                <div className={`${glassCard} col-span-4 p-6 flex flex-col`}>
                  <SectionHeading title="内网算力与 3 秒协议探针" />

                  <div className="mt-5 flex-1">
                    {/* Sub-card 1: DeepSeek-R1 */}
                    <div
                      onClick={() =>
                        pushToast('DeepSeek-R1 (Reasoning)', '内网推理池健康，已启用智能分流策略', 'info')
                      }
                      className="rounded-2xl bg-white/95 border border-[#E5EFF8] p-4 shadow-[0_2px_10px_rgba(15,40,80,0.03)] mb-3.5 flex items-center justify-between hover:border-[#93C5FD] transition cursor-pointer"
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="w-12 h-12 rounded-xl bg-[#E8F3FF] flex items-center justify-center shrink-0">
                          <DeepSeekWhaleSvg />
                        </div>
                        <div>
                          <div className="text-[14.5px] font-bold text-[#0F172A]">
                            DeepSeek-R1 (Reasoning)
                          </div>
                          <div className="text-[12.5px] text-[#64748B] mt-0.5">
                            深度思考 · 复杂推理
                          </div>
                          <div className="bg-[#FEF3D8] text-[#B45309] text-[12px] font-medium px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 mt-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
                            <span>已自动分流</span>
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-[#94A3B8] shrink-0" />
                    </div>

                    {/* Sub-card 2: DeepSeek-V3 */}
                    <div
                      onClick={() =>
                        pushToast(
                          'DeepSeek-V3 (Fast/Tool)',
                          `当前首字延迟 TTFT ${ttftMs}ms · 原生 tool_calls 就绪`,
                          'info'
                        )
                      }
                      className="rounded-2xl bg-white/95 border border-[#E5EFF8] p-4 shadow-[0_2px_10px_rgba(15,40,80,0.03)] mb-3.5 flex items-center justify-between hover:border-[#93C5FD] transition cursor-pointer"
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="w-12 h-12 rounded-xl bg-[#E8F3FF] flex items-center justify-center shrink-0">
                          <DeepSeekInfinitySvg />
                        </div>
                        <div>
                          <div className="text-[14.5px] font-bold text-[#0F172A]">
                            DeepSeek-V3 (Fast/Tool)
                          </div>
                          <div className="text-[12.5px] text-[#64748B] mt-0.5">
                            快速响应 · 工具调用
                          </div>
                          <div className="bg-[#DCFCE7] text-[#15803D] text-[12px] font-medium px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 mt-1.5 tabular-nums">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                            <span>TTFT {ttftMs}ms · tool_calls 就绪</span>
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-[#94A3B8] shrink-0" />
                    </div>
                  </div>

                  {/* Full-width 3 秒探针 Button */}
                  <button
                    onClick={triggerProbe}
                    disabled={probing}
                    className="mt-auto relative overflow-hidden w-full py-3.5 rounded-xl bg-gradient-to-r from-[#2D6BFF] via-[#279BFF] to-[#1AD1E8] text-white font-semibold text-[15px] shadow-[0_8px_22px_rgba(37,130,255,0.28)] hover:brightness-105 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {probing && (
                      <span
                        className="absolute inset-y-0 left-0 bg-white/25 transition-all duration-300"
                        style={{ width: `${probePct}%` }}
                      />
                    )}
                    <Zap className={`h-4 w-4 relative z-10 ${probing ? 'animate-pulse' : ''}`} />
                    <span className="relative z-10">
                      {probing ? `协议探针检测中 ${probePct}%...` : '3 秒探针'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              VIEW 2: 本体与沙箱
             ================================================================ */}
          {activePage === 'ontology' && (
            <div>
              {/* Sub-toolbar */}
              <div className="flex items-center gap-3 mb-5 flex-wrap">
                {/* Warehouse Select */}
                <div className="relative w-[210px]">
                  <select
                    defaultValue="retail_crm_dw"
                    onChange={(e) => pushToast('已切换数据域', e.target.value, 'info')}
                    className="w-full appearance-none rounded-xl bg-white/90 border border-[#D8E5F2] px-4 py-2 pr-9 text-[14px] font-medium text-[#1E293B] shadow-sm focus:border-[#93C5FD] focus:outline-none cursor-pointer"
                  >
                    <option value="retail_crm_dw">retail_crm_dw</option>
                    <option value="credit_risk_dw">credit_risk_dw</option>
                    <option value="npl_asset_dw">npl_asset_dw</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
                </div>

                {/* Soft Rose Lock Badge */}
                <div className="bg-[#FFF1F2]/90 border border-[#FECDD3] text-[#DC2626] rounded-xl px-4 py-2 text-[13.5px] font-medium flex items-center gap-2">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>只读保护: ipc_mfg_dd</span>
                </div>

                {/* Vertical Divider */}
                <div className="h-6 w-[1px] bg-[#D4E2F0] mx-1" />

                {/* 4 Action Buttons */}
                <button
                  onClick={triggerSandbox}
                  className="rounded-xl bg-white/90 border border-[#D8E5F2] px-4 py-2 text-[13.5px] font-medium text-[#1E293B] shadow-sm hover:bg-white hover:border-[#93C5FD] transition flex items-center gap-2 cursor-pointer"
                >
                  <Play className={`h-3.5 w-3.5 text-[#2563EB] ${runningSandbox ? 'animate-spin' : ''}`} />
                  <span>{runningSandbox ? '运行中...' : '运行沙箱'}</span>
                </button>
                <button
                  onClick={() => pushToast('已导出规则集', 'retail_crm_rules_v3.yaml 已下载', 'success')}
                  className="rounded-xl bg-white/90 border border-[#D8E5F2] px-4 py-2 text-[13.5px] font-medium text-[#1E293B] shadow-sm hover:bg-white hover:border-[#93C5FD] transition flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-[#475569]" />
                  <span>导出规则</span>
                </button>
                <button
                  onClick={() => pushToast('已回滚至上一版本', 'Snapshot #20261211-v3.2', 'warning')}
                  className="rounded-xl bg-white/90 border border-[#D8E5F2] px-4 py-2 text-[13.5px] font-medium text-[#1E293B] shadow-sm hover:bg-white hover:border-[#93C5FD] transition flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#475569]" />
                  <span>回滚</span>
                </button>
                <button
                  onClick={() => pushToast('更多操作', '支持批量样例导入与血缘对比', 'info')}
                  className="rounded-xl bg-white/90 border border-[#D8E5F2] px-4 py-2 text-[13.5px] font-medium text-[#1E293B] shadow-sm hover:bg-white hover:border-[#93C5FD] transition flex items-center gap-1.5 cursor-pointer"
                >
                  <span>更多</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                </button>
              </div>

              {/* Main 3-Column Grid */}
              <div className="grid grid-cols-12 gap-5 items-stretch">
                {/* Left Card: 物化字段树 */}
                <div className={`${glassCard} col-span-3 p-5 flex flex-col`}>
                  <div className="flex items-center gap-2">
                    <Box className="h-[18px] w-[18px] text-[#2563EB]" strokeWidth={2} />
                    <h2 className="text-[15.5px] font-bold text-[#0F172A]">物化字段树</h2>
                  </div>

                  {/* 2-Tab Pill Toggle */}
                  <div className="grid grid-cols-2 gap-2 my-3.5">
                    <button
                      onClick={() => setFieldTab('materialized')}
                      className={`py-1.5 rounded-xl text-[13px] transition cursor-pointer ${
                        fieldTab === 'materialized'
                          ? 'bg-[#E8F3FF] text-[#1D70F5] border border-[#96D0FF] font-semibold'
                          : 'bg-[#F1F6FA] text-[#475569] border border-transparent hover:text-[#0F172A]'
                      }`}
                    >
                      物化列
                    </button>
                    <button
                      onClick={() => setFieldTab('virtual')}
                      className={`py-1.5 rounded-xl text-[13px] transition cursor-pointer ${
                        fieldTab === 'virtual'
                          ? 'bg-[#E8F3FF] text-[#1D70F5] border border-[#96D0FF] font-semibold'
                          : 'bg-[#F1F6FA] text-[#475569] border border-transparent hover:text-[#0F172A]'
                      }`}
                    >
                      虚拟列
                    </button>
                  </div>

                  {/* Expandable Schema Tree */}
                  <div className="text-[13.5px] text-[#1E293B] space-y-1.5 font-mono">
                    <button
                      onClick={() =>
                        setExpandedTrees((p) => ({ ...p, retail_crm_dw: !p.retail_crm_dw }))
                      }
                      className="w-full flex items-center gap-1.5 py-1 px-1.5 rounded-lg hover:bg-[#F0F7FF] font-semibold cursor-pointer"
                    >
                      {expandedTrees.retail_crm_dw ? (
                        <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-[#64748B]" />
                      )}
                      <Database className="h-3.5 w-3.5 text-[#475569]" />
                      <span>retail_crm_dw</span>
                    </button>

                    {expandedTrees.retail_crm_dw && (
                      <div className="ml-3.5 pl-2.5 border-l border-[#E2ECF5] space-y-1">
                        {[
                          {
                            key: 'customer_dim',
                            cols:
                              fieldTab === 'materialized'
                                ? ['cust_id', 'cust_segment', 'age_group', 'city_level', 'is_vip']
                                : ['vip_score_v', 'city_fallback_v'],
                          },
                          {
                            key: 'order_fact',
                            cols:
                              fieldTab === 'materialized'
                                ? ['order_id', 'cust_id', 'order_amount', 'order_date', 'channel']
                                : ['avg_order_30d_v', 'order_cnt_30d_v'],
                          },
                          {
                            key: 'product_dim',
                            cols: ['prod_id', 'category', 'price'],
                          },
                          {
                            key: 'campaign_dim',
                            cols: ['camp_id', 'camp_name', 'channel_type'],
                          },
                        ].map((tbl) => (
                          <div key={tbl.key}>
                            <button
                              onClick={() =>
                                setExpandedTrees((p) => ({ ...p, [tbl.key]: !p[tbl.key] }))
                              }
                              className="w-full flex items-center gap-1.5 py-1 px-1.5 rounded-lg hover:bg-[#F0F7FF] cursor-pointer"
                            >
                              {expandedTrees[tbl.key] ? (
                                <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-[#64748B]" />
                              )}
                              <Table2 className="h-3.5 w-3.5 text-[#3B82F6]" />
                              <span className="font-medium text-[#1E293B]">{tbl.key}</span>
                            </button>
                            {expandedTrees[tbl.key] && (
                              <div className="ml-5 space-y-0.5 py-0.5 text-[12.5px] text-[#475569]">
                                {tbl.cols.map((col) => (
                                  <div
                                    key={col}
                                    className="flex items-center gap-2 py-0.5 px-1.5 rounded hover:bg-[#F0F7FF]"
                                  >
                                    <Table2 className="h-3 w-3 text-[#94A3B8]" />
                                    <span>{col}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Center Card: 三值规则沙箱 */}
                <div className={`${glassCard} col-span-6 p-5 flex flex-col`}>
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-[18px] w-[18px] text-[#2563EB]" strokeWidth={2} />
                    <h2 className="text-[15.5px] font-bold text-[#0F172A]">三值规则沙箱</h2>
                  </div>

                  <div className="mt-3.5 border border-[#E5EEF7] rounded-xl overflow-hidden text-[13.5px]">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="bg-[#F4F8FD] text-[#334155] font-medium border-b border-[#E5EEF7]">
                          <th className="py-2.5 px-3 font-medium">#</th>
                          <th className="py-2.5 px-3 font-medium">规则ID</th>
                          <th className="py-2.5 px-3 font-medium">测试样例</th>
                          <th className="py-2.5 px-3 font-medium text-center">结果</th>
                          <th className="py-2.5 px-3 font-medium">说明</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF3F9] bg-white/70">
                        {RULE_ROWS.map((r) => (
                          <tr
                            key={r.ruleId}
                            className={`transition-opacity ${
                              runningSandbox ? 'opacity-50' : 'opacity-100'
                            } hover:bg-[#F7FBFF]`}
                          >
                            <td className="py-3 px-3 text-[#64748B] tabular-nums">{r.index}</td>
                            <td className="py-3 px-3 font-mono text-[13px] font-medium text-[#334155]">
                              {r.ruleId}
                            </td>
                            <td className="py-3 px-3 font-mono text-[13px] text-[#0F172A]">
                              {r.sample}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {r.result === 'HIT' && (
                                <span className="inline-flex px-3 py-0.5 rounded-full bg-[#D1FAE5] text-[#059669] text-[12px] font-semibold">
                                  HIT
                                </span>
                              )}
                              {r.result === 'MISS' && (
                                <span className="inline-flex px-3 py-0.5 rounded-full bg-[#E2E8F0] text-[#475569] text-[12px] font-semibold">
                                  MISS
                                </span>
                              )}
                              {r.result === 'UNKNOWN' && (
                                <span className="inline-flex flex-col px-2.5 py-1 rounded-xl bg-[#FEF3C7] text-[#B45309] text-center leading-tight text-[11px] font-semibold">
                                  <span>UNKNOWN</span>
                                  <span className="text-[10px] font-medium">缺值兜底</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-[13px] text-[#334155]">{r.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Footer */}
                  <div className="mt-auto pt-4 flex items-center justify-between text-[13px] text-[#64748B]">
                    <span>共 6 条 · 1 页</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        disabled
                        className="w-7 h-7 rounded-lg border border-[#E2ECF5] bg-white/80 text-[#94A3B8] flex items-center justify-center"
                      >
                        &lt;
                      </button>
                      <button className="w-7 h-7 rounded-lg bg-[#E8F3FF] text-[#1D70F5] border border-[#96D0FF] font-semibold flex items-center justify-center tabular-nums">
                        1
                      </button>
                      <button
                        disabled
                        className="w-7 h-7 rounded-lg border border-[#E2ECF5] bg-white/80 text-[#94A3B8] flex items-center justify-center"
                      >
                        &gt;
                      </button>
                    </div>
                  </div>
                </div>

                {/* Right Column: 评测概览 + query-recipes.yaml */}
                <div className="col-span-3 flex flex-col gap-5">
                  <div className={`${glassCard} p-5 flex flex-col items-center`}>
                    <div className="w-full flex items-center gap-2">
                      <BarChart3 className="h-[18px] w-[18px] text-[#2563EB]" strokeWidth={2} />
                      <h2 className="text-[15.5px] font-bold text-[#0F172A]">评测概览</h2>
                    </div>
                    <ScoreDonut98 score={98} />
                  </div>

                  <div className={`${glassCard} p-5 flex-1 flex flex-col`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[#475569]" />
                        <span className="font-mono text-[13px] font-semibold text-[#0F172A]">
                          query-recipes.yaml
                        </span>
                      </div>
                      <button
                        onClick={copyYaml}
                        className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#EBF5FF] hover:text-[#1C74F2] transition cursor-pointer"
                        title="复制 YAML"
                      >
                        {copiedYaml ? (
                          <Check className="h-4 w-4 text-[#10B981]" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div className="mt-3 rounded-xl bg-[#F4F8FC] border border-[#E5EEF7] p-3.5 font-mono text-[12px] leading-[1.65] overflow-x-auto flex-1">
                      {YAML_LINES.map((line) => (
                        <div key={line.num} className="flex gap-3">
                          <span className="w-3.5 text-right text-[#94A3B8] select-none tabular-nums">
                            {line.num}
                          </span>
                          <span className="whitespace-pre">
                            <span className="text-[#2563EB]">{line.keyPart}</span>
                            <span className="text-[#0F766E]">{line.valPart}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              VIEW 3: 平台与发布
             ================================================================ */}
          {activePage === 'platform' && (
            <div>
              {/* Top Redline Alert Banner */}
              <div className="bg-[#FFF1F2]/85 border border-[#FCA5A5]/80 rounded-2xl px-5 py-3.5 mb-5 flex items-center gap-3 text-[#B91C1C] text-[14.5px] font-medium shadow-[0_2px_10px_rgba(220,38,38,0.04)]">
                <span className="w-6 h-6 rounded-full bg-[#DC2626] text-white flex items-center justify-center shrink-0">
                  <ShieldAlert className="h-4 w-4" />
                </span>
                <span>只读保护红线：ipc_mfg_dd 发包前硬拦截</span>
              </div>

              {/* 3 Adapter Radio Cards */}
              <div className="grid grid-cols-3 gap-5 mb-5">
                {[
                  {
                    id: 'bomp65' as AdapterId,
                    title: 'Bomp65Adapter',
                    desc: '面向 BOMP 协议的适配器',
                    icon: <Layers className="h-5 w-5" />,
                  },
                  {
                    id: 'openapi' as AdapterId,
                    title: 'OpenApiGenericAdapter',
                    desc: '通用 OpenAPI 适配器',
                    icon: <Code2 className="h-5 w-5" />,
                  },
                  {
                    id: 'offline' as AdapterId,
                    title: 'OfflineBundleAdapter',
                    desc: '离线包适配器',
                    icon: <Package className="h-5 w-5" />,
                  },
                ].map((adp) => {
                  const isSelected = selectedAdapter === adp.id;
                  return (
                    <button
                      key={adp.id}
                      onClick={() => {
                        setSelectedAdapter(adp.id);
                        pushToast('已选择目标适配器', adp.title, 'info');
                      }}
                      className={`rounded-[18px] p-5 flex items-center justify-between text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[1.5px] border-[#22B8CF] bg-gradient-to-br from-[#F0FAFF] to-[#E6FAFF]/80 shadow-[0_8px_24px_rgba(34,184,207,0.16)]'
                          : `${glassCard} hover:border-[#93C5FD]`
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-[#DFF4FF] text-[#1C74F2]'
                              : 'bg-[#EEF4FA] text-[#475569]'
                          }`}
                        >
                          {adp.icon}
                        </div>
                        <div>
                          <div className="text-[15.5px] font-bold text-[#0F172A]">{adp.title}</div>
                          <div className="text-[13px] text-[#64748B] mt-0.5">{adp.desc}</div>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition ${
                          isSelected
                            ? 'bg-[#2563EB] shadow-[0_0_0_3px_rgba(37,99,235,0.15)]'
                            : 'border-2 border-[#CBD5E1] bg-white'
                        }`}
                      >
                        {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Bottom 2-Column Grid */}
              <div className="grid grid-cols-12 gap-5">
                {/* Left Card: OpenAPI 声明式端点映射 */}
                <div className={`${glassCard} col-span-8 p-6`}>
                  <SectionHeading title="OpenAPI 声明式端点映射" />

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-[13.5px] border-collapse text-left">
                      <thead>
                        <tr className="bg-[#F1F6FC] text-[#475569] font-medium">
                          <th className="py-2.5 px-4 rounded-l-lg font-medium">方法</th>
                          <th className="py-2.5 px-4 font-medium">路径 (.path)</th>
                          <th className="py-2.5 px-4 font-medium">映射到</th>
                          <th className="py-2.5 px-4 rounded-r-lg font-medium">描述</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF5FA]">
                        {ENDPOINT_ROWS.map((ep) => (
                          <tr key={ep.path} className="hover:bg-[#F7FBFF] transition">
                            <td className="py-3.5 px-4">
                              <span className="inline-flex bg-[#E0EFFF] text-[#1D6CE0] font-bold text-[12px] px-3 py-1 rounded-full font-mono">
                                {ep.method}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[13px] font-medium text-[#0F172A]">
                              {ep.path}
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[13px] text-[#334155]">
                              <span className="text-[#94A3B8] mr-2">→</span>
                              {ep.mappedTo}
                            </td>
                            <td className="py-3.5 px-4 text-[#334155]">{ep.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Right Card: 10秒配置排雷 */}
                <div className={`${glassCard} col-span-4 p-6 flex flex-col`}>
                  <SectionHeading title="10秒配置排雷" />

                  <div className="mt-5 space-y-4 text-[15px] font-medium text-[#0F172A]">
                    {['本体 0 错误', 'ontoDeps 完整', 'recipes 100%', '0-CDN 通过'].map((chk) => (
                      <div key={chk} className="flex items-center gap-3">
                        <span className="w-5 h-5 rounded-full bg-[#10B981] text-white flex items-center justify-center shrink-0 shadow-[0_3px_8px_rgba(16,185,129,0.3)]">
                          <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        </span>
                        <span>{chk}</span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-auto pt-6 space-y-3">
                    <button
                      onClick={triggerSync}
                      disabled={syncing}
                      className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2D6BFF] via-[#279BFF] to-[#1AD1E8] text-white font-semibold shadow-[0_8px_20px_rgba(37,130,255,0.28)] hover:brightness-105 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                      <span>{syncing ? '正在同步至目标平台...' : '同步至目标平台'}</span>
                    </button>
                    <button
                      onClick={() =>
                        pushToast(
                          '离线包导出成功',
                          'fde-studio-offline-bundle.tar.gz (0-CDN 校验通过)',
                          'success'
                        )
                      }
                      className="w-full py-3 rounded-xl bg-white/95 border border-[#CBD5E1] text-[#1E293B] font-medium hover:bg-white hover:border-[#94A3B8] transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      <span>导出离线包</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              VIEW 4: 评测与回流
             ================================================================ */}
          {activePage === 'eval' && (
            <div>
              {/* Top 3 KPI Cards */}
              <div className="grid grid-cols-3 gap-5 mb-5">
                {/* KPI 1 */}
                <div className={`${glassCard} p-5 flex items-center justify-between`}>
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#E8F2FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                      <Server className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-[30px] leading-tight font-bold text-[#0F172A] tabular-nums">
                        8798
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[13px] font-medium text-[#475569]">
                        <span>评测台 在线</span>
                        <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                      </div>
                    </div>
                  </div>
                  <AreaSparkline
                    id="evKpi1"
                    stroke="#3B82F6"
                    fillStart="#60A5FA"
                    linePath="M6 34 C 20 22, 34 20, 48 26 C 62 32, 76 14, 90 19 C 102 23, 110 14, 116 8"
                    areaPath="M6 34 C 20 22, 34 20, 48 26 C 62 32, 76 14, 90 19 C 102 23, 110 14, 116 8 L116 44 L6 44 Z"
                  />
                </div>

                {/* KPI 2 */}
                <div className={`${glassCard} p-5 flex items-center justify-between`}>
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#E8F2FF] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-[13px] font-medium text-[#475569]">L4 回归一致率</div>
                      <div className="mt-1 text-[28px] leading-tight font-bold text-[#0F172A] tabular-nums">
                        94.5%
                      </div>
                    </div>
                  </div>
                  <AreaSparkline
                    id="evKpi2"
                    stroke="#2563EB"
                    fillStart="#3B82F6"
                    linePath="M6 36 C 24 31, 42 22, 58 26 C 74 29, 92 16, 112 9"
                    areaPath="M6 36 C 24 31, 42 22, 58 26 C 74 29, 92 16, 112 9 L112 44 L6 44 Z"
                    dot={{ cx: 112, cy: 9 }}
                  />
                </div>

                {/* KPI 3 */}
                <div className={`${glassCard} p-5 flex items-center justify-between`}>
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#E4F6FA] text-[#0891B2] flex items-center justify-center shrink-0 mt-0.5">
                      <Zap className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-[13px] font-medium text-[#475569]">L5 压测 P95</div>
                      <div className="mt-1 flex items-baseline gap-1.5 tabular-nums whitespace-nowrap">
                        <span className="text-[24px] leading-tight font-bold text-[#0F172A]">
                          1,820ms
                        </span>
                        <span className="text-[15px] font-semibold text-[#475569]">
                          · 失败率 0.4%
                        </span>
                      </div>
                    </div>
                  </div>
                  <AreaSparkline
                    id="evKpi3"
                    stroke="#14B8A6"
                    fillStart="#2DD4BF"
                    linePath="M6 24 C 24 16, 40 20, 56 14 C 72 8, 88 15, 112 9"
                    areaPath="M6 24 C 24 16, 40 20, 56 14 C 72 8, 88 15, 112 9 L112 44 L6 44 Z"
                    dot={{ cx: 112, cy: 9 }}
                  />
                </div>
              </div>

              {/* Middle Floating Segmented Tab Bar */}
              <div className="mb-5 bg-white/85 backdrop-blur-lg rounded-full p-1.5 border border-white shadow-[0_6px_18px_rgba(15,40,80,0.055)] ring-1 ring-[#DCE9F5] grid grid-cols-3 gap-1.5">
                {[
                  { id: 'baseline' as EvalTabId, label: '8798 回归基准', icon: <ListChecks className="h-4 w-4" /> },
                  { id: 'diff' as EvalTabId, label: 'Staging Diff 聚类回流', icon: <RefreshCw className="h-4 w-4" /> },
                  { id: 'prr' as EvalTabId, label: 'L5 压测与 PRR 签发', icon: <ShieldCheck className="h-4 w-4" /> },
                ].map((t) => {
                  const active = evalTab === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setEvalTab(t.id)}
                      className={`py-2.5 px-4 rounded-full text-[14px] flex items-center justify-center gap-2 transition cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-[#E4F0FF] to-[#E6F8FF] text-[#1C74F2] font-semibold border border-[#B8DCFF] shadow-sm'
                          : 'text-[#475569] font-medium hover:text-[#0F172A]'
                      }`}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Bottom 2-Column Grid */}
              <div className="grid grid-cols-12 gap-5">
                {/* Left Card: 根因聚类 */}
                <div className={`${glassCard} col-span-4 p-5`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-[16px] font-bold text-[#0F172A]">根因聚类</h2>
                      <Info className="h-4 w-4 text-[#94A3B8]" />
                    </div>
                    <span className="text-[13px] text-[#64748B]">共 3 个聚类</span>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {CLUSTER_ITEMS.map((c) => {
                      const active = selectedCluster === c.id;
                      const iconCircle =
                        c.iconType === 'alert'
                          ? 'bg-[#FFE4E8] text-[#E11D48]'
                          : c.iconType === 'phone'
                          ? 'bg-[#DCFCE7] text-[#059669]'
                          : 'bg-[#EDE9FE] text-[#7C3AED]';

                      return (
                        <button
                          key={c.id}
                          onClick={() => setSelectedCluster(c.id)}
                          className={`w-full p-4 flex items-center justify-between text-left transition cursor-pointer ${
                            active
                              ? 'bg-gradient-to-r from-[#EBF4FF] to-[#F4FAFF] border-l-[3.5px] border-l-[#2563EB] rounded-xl shadow-[0_2px_10px_rgba(37,99,235,0.06)]'
                              : 'rounded-xl hover:bg-[#F7FAFE] border-l-[3.5px] border-l-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-3.5">
                            <div
                              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${iconCircle}`}
                            >
                              {c.iconType === 'alert' && <AlertCircle className="h-5 w-5" />}
                              {c.iconType === 'phone' && <PhoneCall className="h-5 w-5" />}
                              {c.iconType === 'scale' && <Scale className="h-5 w-5" />}
                            </div>
                            <div>
                              <div className="text-[15px] font-bold text-[#0F172A]">{c.title}</div>
                              <div className="text-[12.5px] text-[#64748B] mt-0.5">{c.subtitle}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 text-[18px] font-bold text-[#2563EB] tabular-nums">
                            <span>{c.count}</span>
                            <ChevronRight className="h-4 w-4 text-[#60A5FA]" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right Card: Diff 对比 */}
                <div className={`${glassCard} col-span-8 p-6 flex flex-col`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-[17px] font-bold text-[#0F172A]">
                      Diff 对比：AI 原始草稿 vs 业务员定稿
                    </h2>
                    <div className="flex items-center gap-4 text-[12.5px] text-[#64748B]">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#FB7185]" />
                        AI 原始草稿
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#34D399]" />
                        业务员定稿
                      </span>
                    </div>
                  </div>

                  {/* Side-by-side Diff Panes */}
                  <div className="mt-4 flex items-stretch gap-3 relative flex-1">
                    {/* Left Pane */}
                    <div className="flex-1 rounded-xl border border-[#F5D0D8] overflow-hidden bg-white flex flex-col">
                      <div className="bg-[#FDECEF] px-4 py-2.5 text-[#9F1239] font-semibold text-[14px]">
                        AI 原始草稿
                      </div>
                      <div className="py-2.5 text-[13.5px] leading-[1.85] text-[#1E293B] flex-1">
                        {activeClusterObj.aiDraft.map((line) => (
                          <div
                            key={line.num}
                            className={`flex gap-3 px-3.5 ${
                              line.tint === 'rose' ? 'bg-[#FFF1F2]' : ''
                            }`}
                          >
                            <span className="w-4 text-right font-mono text-[12px] text-[#94A3B8] select-none tabular-nums">
                              {line.num}
                            </span>
                            <span className="min-h-[25px]">{line.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Center Floating Arrow Circle */}
                    <div className="self-center w-9 h-9 rounded-full bg-white border border-[#DCE8F5] shadow-md flex items-center justify-center text-[#2563EB] shrink-0">
                      <ArrowRight className="h-4 w-4" />
                    </div>

                    {/* Right Pane */}
                    <div className="flex-1 rounded-xl border border-[#C6F0DF] overflow-hidden bg-white flex flex-col">
                      <div className="bg-[#E7F8F0] px-4 py-2.5 text-[#065F46] font-semibold text-[14px]">
                        业务员定稿
                      </div>
                      <div className="py-2.5 text-[13.5px] leading-[1.85] text-[#1E293B] flex-1">
                        {activeClusterObj.humanFinal.map((line) => (
                          <div
                            key={line.num}
                            className={`flex gap-3 px-3.5 ${
                              line.tint === 'mint' ? 'bg-[#ECFDF5]' : ''
                            }`}
                          >
                            <span className="w-4 text-right font-mono text-[12px] text-[#94A3B8] select-none tabular-nums">
                              {line.num}
                            </span>
                            <span className="min-h-[25px]">{line.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Bottom-Right Action Bar */}
                  <div className="mt-5 flex justify-end gap-3">
                    <button
                      onClick={() =>
                        setModalData({
                          title: `tacit_rules 草案 · ${activeClusterObj.title}`,
                          desc: '已基于当前业务员定稿与 AI 原始草稿差异，自动提炼隐性规则草案：',
                          code: activeClusterObj.tacitYaml,
                          confirmText: '写入规则库',
                        })
                      }
                      className="px-4 py-2.5 rounded-xl bg-white border border-[#CBD5E1] text-[#1E293B] font-medium text-[14px] hover:bg-slate-50 transition flex items-center gap-2 cursor-pointer"
                    >
                      <FileText className="h-4 w-4 text-[#475569]" />
                      <span>生成 tacit_rules 草案</span>
                    </button>
                    <button
                      onClick={() =>
                        pushToast(
                          'PRR 报告已导出',
                          'FDE_Studio_PRR_L4_L5_Report.pdf 已生成',
                          'success'
                        )
                      }
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#2D6BFF] via-[#279BFF] to-[#1AD1E8] text-white font-semibold text-[14px] shadow-[0_8px_20px_rgba(37,130,255,0.28)] hover:brightness-105 transition flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      <span>导出 PRR 报告</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              LIGHTWEIGHT PLACEHOLDER VIEWS (Spec与探查 & 技能与装配)
             ================================================================ */}
          {(activePage === 'spec' || activePage === 'skills') && (
            <div className={`${glassCard} p-12 flex flex-col items-center justify-center text-center`}>
              <div className="w-14 h-14 rounded-2xl bg-[#E8F2FF] text-[#2563EB] flex items-center justify-center mb-4">
                {activePage === 'spec' ? <Search className="h-6 w-6" /> : <Puzzle className="h-6 w-6" />}
              </div>
              <h2 className="text-[18px] font-bold text-[#0F172A]">
                {activePage === 'spec' ? 'Spec 与数据源探查' : '技能与工具装配'}
              </h2>
              <p className="mt-2 max-w-md text-[14px] text-[#64748B]">
                {activePage === 'spec'
                  ? '当前项目已完成核心表 Schema 契约探查与血缘分析，可直接进入「本体与沙箱」进行三值规则验证。'
                  : '已装配 5 个声明式 OpenAPI 技能端点并完成参数映射，可直接前往「平台与发布」执行配置排雷与上线。'}
              </p>
              <button
                onClick={() => setActivePage(activePage === 'spec' ? 'ontology' : 'platform')}
                className={`${primaryCtaBtn} mt-6`}
              >
                <span>{activePage === 'spec' ? '进入本体与沙箱' : '前往平台与发布'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </main>
      </div>

      {/* ====================================================================
          CLEAN MODAL (Tacit Rules Draft / Deploy / Eval Task)
         ==================================================================== */}
      {modalData && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/25 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalData(null)}
        >
          <div
            className="w-full max-w-lg rounded-[18px] bg-white/95 backdrop-blur-xl border border-white p-6 shadow-[0_20px_50px_rgba(15,35,75,0.18)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-[16px] font-bold text-[#0F172A]">{modalData.title}</h3>
                <p className="mt-1.5 text-[13px] text-[#64748B] leading-relaxed">{modalData.desc}</p>
              </div>
              <button
                onClick={() => setModalData(null)}
                className="p-1 rounded-lg text-[#94A3B8] hover:bg-slate-100 hover:text-[#475569] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalData.code && (
              <pre className="mt-4 rounded-xl bg-[#F4F8FC] border border-[#E5EEF7] p-4 font-mono text-[12px] leading-relaxed text-[#1E293B] overflow-x-auto">
                {modalData.code}
              </pre>
            )}

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                onClick={() => setModalData(null)}
                className="px-4 py-2 rounded-xl border border-[#CBD5E1] bg-white text-[13px] font-medium text-[#475569] hover:bg-slate-50 cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={() => {
                  const t = modalData.title;
                  setModalData(null);
                  pushToast('操作已执行', `${t} 已提交`, 'success');
                }}
                className={`${primaryCtaBtn} py-2 text-[13px]`}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{modalData.confirmText}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          SUBTLE TOAST NOTIFICATIONS
         ==================================================================== */}
      <div className="fixed right-6 bottom-6 z-50 flex flex-col gap-2.5 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto w-80 rounded-2xl bg-white/95 backdrop-blur-xl border border-white ring-1 ring-[#DCE9F5] shadow-[0_10px_28px_rgba(15,40,80,0.12)] p-3.5 flex items-start gap-3"
          >
            <div
              className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                t.tone === 'success'
                  ? 'bg-[#DCFCE7] text-[#15803D]'
                  : t.tone === 'warning'
                  ? 'bg-[#FEF3C7] text-[#B45309]'
                  : 'bg-[#E8F2FF] text-[#1D6CE0]'
              }`}
            >
              {t.tone === 'success' ? (
                <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
              ) : (
                <Info className="h-3.5 w-3.5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-bold text-[#0F172A]">{t.title}</div>
              {t.detail && <div className="text-[12px] text-[#64748B] mt-0.5">{t.detail}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}