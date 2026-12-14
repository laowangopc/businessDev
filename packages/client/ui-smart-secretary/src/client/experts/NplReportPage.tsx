/**
 * Determination report of one case: the verdict, the persons held responsible,
 * the disposition, the grounds, the deduction reference, the liability chain,
 * the opinion, the procedure trail, and the similar cases.
 * Opened from a case row; the pool holds which case is open.
 */

import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { PANEL_IDS, type PanelProps } from '../contract/panel.ts'
import {
  EMPLOYEES,
  NPL_CASES,
  NPL_PHASES,
  WORKPAGE_EMPLOYEE,
  type NplCase,
  type NplDutyState,
  type NplVerdict,
} from '../demo-data.ts'
import type { SmartSecretaryKey } from '../locales.ts'
import { PanelPage } from '../PanelPage.tsx'
import css from './NplReportPage.module.css'

/** Verdict wording, shared by the headline badge and the split block. */
const VERDICT_KEYS = {
  exempt: 'experts.verdict.exempt',
  liable: 'experts.verdict.liable',
  manual: 'experts.verdict.manual',
} as const satisfies Record<NplVerdict, string>

/** Chain wording per 履职状态. */
const STATE_KEYS = {
  due: 'experts.report.chain.due',
  weak: 'experts.report.chain.weak',
  liable: 'experts.report.chain.liable',
  exempt: 'experts.report.chain.exempt',
} as const satisfies Record<NplDutyState, string>

/** Dot tone per 履职状态. */
const STATE_TONES: Record<NplDutyState, string | undefined> = {
  due: css.toneOk,
  weak: css.toneWarn,
  liable: css.toneBad,
  exempt: css.toneOk,
}

/** Badge tone per verdict. */
const VERDICT_TONES: Record<NplVerdict, string | undefined> = {
  exempt: css.toneOk,
  liable: css.toneBad,
  manual: css.toneWarn,
}

/** Bar tone per 责任档次, as the case data records it. */
const LEVEL_TONES: Record<string, string | undefined> = {
  主要责任: css.fillBad,
  次要责任: css.fillWarn,
  领导责任: css.fillInfo,
  管理责任: css.fillInfo,
}

/** The `t` seat the panel hands down, reused by the appeal dialog below. */
type Translate = PanelProps['t']

/** 申辩事项 the appellant can raise, in the order the form lists them. */
const APPEAL_ITEMS: readonly SmartSecretaryKey[] = [
  'experts.report.appeal.item.fact',
  'experts.report.appeal.item.level',
  'experts.report.appeal.item.sanction',
  'experts.report.appeal.item.evidence',
  'experts.report.appeal.item.procedure',
]

/** One filed appeal, as the form captures it and the record table repeats it. */
interface AppealRecord {
  /** 申辩人员工号，姓名按案件责任人现势解析，避免存冗余显示串. */
  employeeId: string
  /** 申辩事项，保存为文案键，便于按语种重放. */
  items: readonly SmartSecretaryKey[]
  points: string
  proof: string
  /** 提交日期. */
  date: string
}

/** One rendered appeal row: 案卷预置记录与本次提交统一成同一视图模型. */
interface AppealRow {
  person: string
  /** 申辩事项，已按当前语种展开. */
  items: readonly string[]
  points: string
  proof: string
  date: string
  status: string
  /** 复核是否已办结，决定状态标记的着色. */
  closed: boolean
  review: string
}

/** Glyph per verdict. */
const VERDICT_GLYPHS: Record<NplVerdict, GlyphKind> = {
  exempt: 'check',
  liable: 'alert',
  manual: 'question',
}

/** Glyph per 履职状态. */
const STATE_GLYPHS: Record<NplDutyState, GlyphKind> = {
  due: 'check',
  weak: 'alert',
  liable: 'cross',
  exempt: 'check',
}

/** The stroke glyphs this page draws. */
type GlyphKind = 'check' | 'cross' | 'alert' | 'question'

/**
 * Render one case's determination report.
 * @param props - the panel seat, `t`, and the panel face.
 * @returns the report page, or nothing when the case is missing.
 */
export function NplReportPage(props: PanelProps): ReactNode {
  const { t, openPanel, pool } = props
  const { caseCode } = pool.useNpl()
  const [appealOpen, setAppealOpen] = useState(false)
  const [filed, setFiled] = useState<readonly AppealRecord[]>([])
  const record = EMPLOYEES.find(employee => employee.name === WORKPAGE_EMPLOYEE)
  const item = NPL_CASES.find(entry => entry.code === caseCode)
  if (record === undefined || item === undefined) return null

  const evidence = item.chain
    .filter(link => link.state !== 'liable')
    .map(link => ({
      stage: link.stage,
      role: link.role,
      due: link.due,
      tip: link.due === '尽职' ? t('experts.report.evidence.ready') : t('experts.report.evidence.needed'),
    }))
  const total = item.similarExempt + item.similarLiable
  const exemptRatio = total === 0 ? 0 : Math.round((item.similarExempt / total) * 100)

  // This session's filings come first, then what the case already records; both
  // are rendered as one row model so the table has a single shape.
  const appeals: readonly AppealRow[] = [
    ...filed.map(entry => ({
      person: appellantName(entry, item),
      items: entry.items.map(key => t(key)),
      points: entry.points,
      proof: entry.proof === '' ? t('experts.report.appeal.proof.none') : entry.proof,
      date: entry.date,
      status: t('experts.report.appeals.pending'),
      closed: false,
      review: '—',
    })),
    ...item.appeals.map(entry => ({
      ...entry,
      proof: entry.proof === '' ? t('experts.report.appeal.proof.none') : entry.proof,
      review: entry.review === '' ? '—' : entry.review,
    })),
  ]

  /** Write the opinion to a text file so it can leave the console for filing. */
  const exportOpinion = (): void => {
    const text = [
      `${t('experts.report.opinion')} · ${item.customer}（${item.code}）`,
      ...item.opinion,
    ].join('\n\n')
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${item.code}.txt`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <PanelPage
      eyebrow={t('experts.page.eyebrow')}
      heading={record.name}
      intro={`${item.customer} · ${item.code}`}
      aside={(
        <Button variant="outline" onClick={() => { openPanel(PANEL_IDS.npl) }}>
          {t('experts.report.back')}
        </Button>
      )}
    >
      <section className={css.card}>
        <div className={clsx(css.verdictHero, VERDICT_TONES[item.verdict])}>
          <span className={css.verdictMark}><Glyph kind={VERDICT_GLYPHS[item.verdict]} /></span>
          <div className={css.verdictCopy}>
            <p className={css.verdictLabel}>{t('experts.report.conclusion')}</p>
            <p className={css.verdictText}>{t(VERDICT_KEYS[item.verdict])}</p>
          </div>
          <div className={css.verdictMetrics}>
            <Metric label={t('experts.page.cases.amount')} value={item.outstanding.toLocaleString()} />
            <Metric label={t('experts.page.cases.overdue')} value={String(item.overdueDays)} />
            <Metric label={t('experts.report.severity')} value={item.severity} />
          </div>
        </div>
        <dl className={css.facts}>
          <Fact term={t('experts.report.grade')} value={item.grade} />
          <Fact term={t('experts.page.cases.stage')} value={item.stage} />
          <Fact term={t('experts.page.cases.cause')} value={item.cause} />
          <Fact term={t('experts.page.cases.determinedAt')} value={item.determinedAt} />
          <Fact term={t('experts.page.cases.customer')} value={`${item.customer}（${item.customerId}）`} />
        </dl>
      </section>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.report.persons')}</h2>
          {item.persons.length === 0
            ? null
            : <span className={css.cardUnit}>{t('experts.report.persons.unit', { count: item.persons.length })}</span>}
        </header>
        {item.persons.length === 0
          ? (
            <p className={css.empty}>
              {t(item.verdict === 'exempt' ? 'experts.report.persons.exempt' : 'experts.report.persons.manual')}
            </p>
          )
          : (
            <div className={css.tableScroll}>
              <table className={css.table}>
                <thead>
                  <tr>
                    <th scope="col">{t('experts.report.persons.name')}</th>
                    <th scope="col">{t('experts.report.persons.employeeId')}</th>
                    <th scope="col">{t('experts.report.persons.post')}</th>
                    <th scope="col">{t('experts.report.persons.employ')}</th>
                    <th scope="col">{t('experts.report.persons.duty')}</th>
                    <th scope="col">{t('experts.report.persons.type')}</th>
                    <th scope="col">{t('experts.report.persons.level')}</th>
                  </tr>
                </thead>
                <tbody>
                  {item.persons.map(person => (
                    <tr key={person.employeeId}>
                      <td>{person.name}</td>
                      <td>{person.employeeId}</td>
                      <td className={css.cellBreak}>{`${person.department} · ${person.role}`}</td>
                      <td className={css.cellBreak}>{person.employState}</td>
                      <td>{person.duty}</td>
                      <td>{person.responsibilityType}</td>
                      <td>{person.level}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      <div className={clsx(css.pairRow, css.pairRowReverse)}>
        <section className={css.card}>
          <header className={css.cardHead}>
            <h2 className={css.cardTitle}>{t('experts.report.sanction')}</h2>
          </header>
          <dl className={css.facts}>
            <Fact term={t('experts.report.sanction.administrative')} value={item.sanction.administrative} />
            <Fact term={t('experts.report.sanction.economic')} value={item.sanction.economic} />
            <Fact term={t('experts.report.sanction.organizational')} value={item.sanction.organizational} />
            <Fact term={t('experts.report.sanction.referral')} value={item.sanction.referral} />
          </dl>
          {item.persons.length === 0
            ? null
            : (
              <div className={css.sanctionFoot}>
                {appeals.length === 0
                  ? null
                  : (
                    <span className={css.appealState}>
                      {t('experts.report.appeal.done', { count: appeals.length, date: appeals[0]?.date ?? '' })}
                    </span>
                  )}
                <Button variant="outline" size="sm" onClick={() => { setAppealOpen(true) }}>
                  {t('experts.report.appeal')}
                </Button>
              </div>
            )}
        </section>

        <section className={css.card}>
          <header className={css.cardHead}>
            <h2 className={css.cardTitle}>{t('experts.report.basis')}</h2>
          </header>
          <ul className={css.basisList}>
            {item.basis.map(entry => (
              <li key={entry.clause} className={css.basisItem}>
                <p className={css.basisClause}>{entry.clause}</p>
                <p className={css.basisFact}>{entry.fact}</p>
                <p className={css.basisEvidence}>{`${t('experts.report.basis.evidence')} · ${entry.evidence}`}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.report.ratio')}</h2>
        </header>
        {item.persons.length === 0
          ? (
            <p className={css.empty}>
              {t(item.verdict === 'exempt' ? 'experts.report.ratio.none' : 'experts.report.ratio.manual')}
            </p>
          )
          : (
            <div className={css.bars}>
              <div className={css.ratioStack} aria-hidden="true">
                {item.persons.map(person => (
                  <span
                    key={person.employeeId}
                    className={clsx(css.ratioSeg, LEVEL_TONES[person.level])}
                    style={{ width: `${person.ratio}%` }}
                  />
                ))}
              </div>
              {item.persons.map(person => (
                <Bar
                  key={person.employeeId}
                  label={person.level}
                  role={`${person.name} · ${person.role}`}
                  ratio={person.ratio}
                  tone={LEVEL_TONES[person.level]}
                />
              ))}
            </div>
          )}
        <p className={css.note}>{t('experts.report.ratio.note')}</p>
      </section>

      <div className={css.pairRow}>
        <section className={css.card}>
          <header className={css.cardHead}>
            <h2 className={css.cardTitle}>{t('experts.report.opinion')}</h2>
            <div className={css.cardAction}>
              <Button variant="outline" size="sm" onClick={exportOpinion}>
                {t('experts.report.opinion.export')}
              </Button>
            </div>
          </header>
          <div className={css.opinionScroll}>
            <div className={css.opinion}>
              {item.opinion.map(paragraph => {
                const cut = paragraph.indexOf('：')
                return (
                  <div key={paragraph} className={css.paragraph}>
                    {cut === -1 ? null : <p className={css.paragraphLabel}>{paragraph.slice(0, cut)}</p>}
                    <p className={css.paragraphBody}>{cut === -1 ? paragraph : paragraph.slice(cut + 1)}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section className={css.card}>
          <header className={css.cardHead}>
            <h2 className={css.cardTitle}>{t('experts.report.chain')}</h2>
          </header>
          <ol className={css.chain}>
            {item.chain.map(link => (
              <li key={link.stage} className={css.chainNode}>
                <span className={clsx(css.dot, STATE_TONES[link.state])}>
                  <Glyph kind={STATE_GLYPHS[link.state]} />
                </span>
                <div className={css.chainBody}>
                  <div className={css.chainTitleRow}>
                    <span className={css.chainTitle}>{link.stage}</span>
                    {link.firstFailure && <span className={css.tagBad}>{t('experts.report.chain.firstFailure')}</span>}
                    {link.blockable && <span className={css.tagWarn}>{t('experts.report.chain.blockable')}</span>}
                  </div>
                  <p className={css.chainDesc}>
                    {t('experts.report.chain.detail', {
                      role: link.role,
                      due: link.due,
                      state: t(STATE_KEYS[link.state]),
                    })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <p className={css.note}>{t('experts.report.chain.note')}</p>
        </section>
      </div>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.report.procedure')}</h2>
        </header>
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">{t('experts.report.procedure.phase')}</th>
                <th scope="col">{t('experts.report.procedure.focus')}</th>
                <th scope="col">{t('experts.report.procedure.conclusion')}</th>
              </tr>
            </thead>
            <tbody>
              {NPL_PHASES.map((phase, index) => (
                <tr key={phase.phase}>
                  <td>{phase.phase}</td>
                  <td className={css.cellWrap}>{phase.focus}</td>
                  <td>{item.phaseConclusions[index] ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={css.trails}>
          <p className={css.trail}>{item.recusal}</p>
          <p className={css.trail}>{item.signoff}</p>
        </div>
      </section>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.report.evidence')}</h2>
        </header>
        <p className={css.lead}>{t('experts.report.evidence.stance')}</p>
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">{t('experts.report.evidence.role')}</th>
                <th scope="col">{t('experts.report.evidence.due')}</th>
                <th scope="col">{t('experts.report.evidence.tip')}</th>
              </tr>
            </thead>
            <tbody>
              {evidence.map(link => (
                <tr key={link.stage}>
                  <td>{link.role}</td>
                  <td>{link.due}</td>
                  <td className={css.cellWrap}>{link.tip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.report.similar')}</h2>
        </header>
        <dl className={css.facts}>
          <Fact term={t('experts.report.similar.cause')} value={item.cause} />
          <Fact
            term={t('experts.report.similar.distribution')}
            value={t('experts.report.similar.distributionValue', { exempt: item.similarExempt, liable: item.similarLiable })}
          />
          <Fact
            term={t('experts.report.similar.tendency')}
            value={t('experts.report.similar.tendencyValue', { ratio: exemptRatio })}
          />
          <Fact term={t('experts.report.similar.key')} value={item.similarKey} />
        </dl>
        <p className={css.note}>{t('experts.report.similar.note')}</p>
      </section>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.report.appeals')}</h2>
          {appeals.length === 0
            ? null
            : <span className={css.cardUnit}>{t('experts.report.appeals.count', { count: appeals.length })}</span>}
        </header>
        <p className={css.lead}>{t('experts.report.appeals.desc')}</p>
        {appeals.length === 0
          ? (
            <div className={css.appealEmpty}>
              <p className={css.appealEmptyTitle}>{t('experts.report.appeals.empty')}</p>
              <p className={css.appealEmptyHint}>{t('experts.report.appeals.emptyHint')}</p>
            </div>
          )
          : (
            <div className={css.tableScroll}>
              <table className={css.table}>
                <thead>
                  <tr>
                    <th scope="col">{t('experts.report.appeals.index')}</th>
                    <th scope="col">{t('experts.report.appeal.person')}</th>
                    <th scope="col">{t('experts.report.appeal.items')}</th>
                    <th scope="col">{t('experts.report.appeal.points')}</th>
                    <th scope="col">{t('experts.report.appeal.proof')}</th>
                    <th scope="col">{t('experts.report.appeals.date')}</th>
                    <th scope="col">{t('experts.report.appeals.status')}</th>
                    <th scope="col">{t('experts.report.appeals.review')}</th>
                  </tr>
                </thead>
                <tbody>
                  {appeals.map((row, index) => (
                    <tr key={`${row.person}-${row.date}-${String(index)}`}>
                      <td>{index + 1}</td>
                      <td className={css.cellBreak}>{row.person}</td>
                      <td className={css.cellBreak}>
                        {row.items.map(ground => (
                          <span key={ground} className={css.appealTag}>{ground}</span>
                        ))}
                      </td>
                      <td className={css.cellWrap}>{row.points}</td>
                      <td className={css.cellWrap}>{row.proof}</td>
                      <td>{row.date}</td>
                      <td>
                        <span className={clsx(css.tagBase, row.closed ? css.tagOk : css.tagWarn)}>{row.status}</span>
                      </td>
                      <td className={css.cellWrap}>{row.review}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>

      {appealOpen && (
        <AppealDialog
          t={t}
          item={item}
          onClose={() => { setAppealOpen(false) }}
          onSubmit={next => {
            setFiled(current => [next, ...current])
            setAppealOpen(false)
          }}
        />
      )}
    </PanelPage>
  )
}

/**
 * The appeal a person held responsible files against the determination: who
 * appeals, on which grounds, the statement, any supporting material, and the
 * truthfulness pledge — the record the committee reviews and the trail keeps.
 */
function AppealDialog({ t, item, onClose, onSubmit }: {
  t: Translate
  item: NplCase
  onClose: () => void
  onSubmit: (next: AppealRecord) => void
}): ReactNode {
  const [appellant, setAppellant] = useState(item.persons[0]?.employeeId ?? '')
  const [items, setItems] = useState<readonly SmartSecretaryKey[]>([])
  const [points, setPoints] = useState('')
  const [proof, setProof] = useState('')
  const [pledged, setPledged] = useState(false)
  const [error, setError] = useState<'' | 'item' | 'points' | 'pledge'>('')

  /** Toggle one ground without disturbing the others. */
  const toggle = (key: SmartSecretaryKey): void => {
    setItems(current => current.includes(key) ? current.filter(entry => entry !== key) : [...current, key])
  }

  /** Hold the appeal to the three things the committee cannot review without. */
  const submit = (): void => {
    if (items.length === 0) {
      setError('item')
      return
    }
    if (points.trim().length < 10) {
      setError('points')
      return
    }
    if (!pledged) {
      setError('pledge')
      return
    }
    onSubmit({
      employeeId: appellant,
      items,
      points: points.trim(),
      proof: proof.trim(),
      date: today(),
    })
  }

  return (
    <Modal
      open
      title={t('experts.report.appeal')}
      description={t('experts.report.appeal.desc')}
      closeLabel={t('experts.report.appeal.cancel')}
      onClose={onClose}
      className={clsx(css.appealDialog)}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('experts.report.appeal.cancel')}</Button>
          <Button variant="primary" onClick={submit}>{t('experts.report.appeal.submit')}</Button>
        </>
      )}
    >
      <div className={css.appealForm}>
        <div className={css.appealField}>
          <span className={css.appealLabel}>{t('experts.report.appeal.person')}</span>
          <select
            className={css.appealSelect}
            value={appellant}
            onChange={event => { setAppellant(event.target.value) }}
          >
            {item.persons.map(entry => (
              <option key={entry.employeeId} value={entry.employeeId}>
                {`${entry.name}（${entry.employeeId}）· ${entry.level}`}
              </option>
            ))}
          </select>
        </div>

        <div className={css.appealField}>
          <span className={css.appealLabel}>{t('experts.report.appeal.items')}</span>
          <div className={css.appealItems}>
            {APPEAL_ITEMS.map(key => (
              <label key={key} className={clsx(css.appealItem, items.includes(key) && css.appealItemOn)}>
                <input
                  type="checkbox"
                  checked={items.includes(key)}
                  onChange={() => { toggle(key) }}
                />
                {t(key)}
              </label>
            ))}
          </div>
          {error === 'item' && <p className={css.appealErr}>{t('experts.report.appeal.err.item')}</p>}
        </div>

        <div className={css.appealField}>
          <span className={css.appealLabel}>{t('experts.report.appeal.points')}</span>
          <textarea
            className={css.appealArea}
            value={points}
            placeholder={t('experts.report.appeal.pointsPlaceholder')}
            onChange={event => { setPoints(event.target.value) }}
          />
          {error === 'points' && <p className={css.appealErr}>{t('experts.report.appeal.err.points')}</p>}
        </div>

        <div className={css.appealField}>
          <span className={css.appealLabel}>{t('experts.report.appeal.proof')}</span>
          <input
            className={css.appealSelect}
            value={proof}
            placeholder={t('experts.report.appeal.proofPlaceholder')}
            onChange={event => { setProof(event.target.value) }}
          />
        </div>

        <label className={css.appealPledge}>
          <input
            type="checkbox"
            checked={pledged}
            onChange={() => { setPledged(value => !value) }}
          />
          <span>{t('experts.report.appeal.pledge')}</span>
        </label>
        {error === 'pledge' && <p className={css.appealErr}>{t('experts.report.appeal.err.pledge')}</p>}
      </div>
    </Modal>
  )
}

/** Today as the appeal trail records it. */
function today(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** The appellant as the trail names them: 姓名（员工号）. */
function appellantName(appeal: AppealRecord, item: NplCase): string {
  const person = item.persons.find(entry => entry.employeeId === appeal.employeeId)
  return person === undefined ? appeal.employeeId : `${person.name}（${person.employeeId}）`
}

/** One term/value pair of a facts grid. */
function Fact({ term, value }: { term: string; value: string }): ReactNode {
  return (
    <div className={css.fact}>
      <dt className={css.term}>{term}</dt>
      <dd className={css.value}>{value}</dd>
    </div>
  )
}

/** One row of the deduction reference: level and person, bar, percentage. */
function Bar({ label, role, ratio, tone }: {
  label: string
  role: string
  ratio: number
  tone: string | undefined
}): ReactNode {
  return (
    <div className={css.barRow}>
      <span className={css.barLabel}>
        <span className={clsx(css.barDot, tone)} aria-hidden="true" />
        {`${label} · ${role}`}
      </span>
      <span className={css.barTrack}>
        <span className={clsx(css.barFill, tone)} style={{ width: `${ratio}%` }} />
      </span>
      <span className={css.barValue}>{`${ratio}%`}</span>
    </div>
  )
}

/** One headline figure of the verdict strip. */
function Metric({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className={css.metric}>
      <span className={css.metricLabel}>{label}</span>
      <span className={css.metricValue}>{value}</span>
    </div>
  )
}

/** One inline stroke glyph; a single visual language instead of text marks. */
function Glyph({ kind }: { kind: GlyphKind }): ReactNode {
  if (kind === 'check') {
    return (
      <svg viewBox="0 0 16 16" width="100%" height="100%" fill="none" aria-hidden="true">
        <path d="M3.4 8.4l3.1 3.1 6.1-6.9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  if (kind === 'cross') {
    return (
      <svg viewBox="0 0 16 16" width="100%" height="100%" fill="none" aria-hidden="true">
        <path d="M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    )
  }
  if (kind === 'alert') {
    return (
      <svg viewBox="0 0 16 16" width="100%" height="100%" fill="none" aria-hidden="true">
        <path d="M8 2.6l5.9 10.1H2.1z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8 6.4v2.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="8" cy="11.2" r="0.85" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 16 16" width="100%" height="100%" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.9" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 6.4a1.5 1.5 0 1 1 1.6 2v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="11.3" r="0.85" fill="currentColor" />
    </svg>
  )
}
