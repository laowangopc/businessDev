/**
 * Case pool of the accountability-determination employee: pool statistics, the
 * filters the table applies, and the case table whose rows open the report.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { PANEL_IDS, type PanelProps } from '../contract/panel.ts'
import type { NplState } from '../contract/npl-store.ts'
import {
  EMPLOYEES,
  NPL_CASES,
  NPL_STATS,
  WORKPAGE_EMPLOYEE,
  type NplCase,
  type NplVerdict,
} from '../demo-data.ts'
import type { SmartSecretaryKey } from '../locales.ts'
import { PanelPage } from '../PanelPage.tsx'
import css from './NplResponsibilityPage.module.css'

/** The `t` seat the panel hands down, reused by the dialogs below. */
type Translate = PanelProps['t']

/** Verdict wording, shared by the table badge and the filter options. */
const VERDICT_KEYS = {
  exempt: 'experts.verdict.exempt',
  liable: 'experts.verdict.liable',
  manual: 'experts.verdict.manual',
} as const satisfies Record<NplVerdict, string>

/** 程序阶段 options, in flow order. */
const STAGES: readonly string[] = ['尽职调查', '尽职评议', '责任认定', '结论送达']

/** Rows per page the reader can pick. */
const PAGE_SIZES: readonly number[] = [5, 10, 20]

/** The verdict wording an undetermined case shows instead of a conclusion. */
const PENDING_KEY: SmartSecretaryKey = 'experts.verdict.pending'

/** Whether one case is determined: what the case data records, or a run made here. */
function isDetermined(item: NplCase, state: NplState): boolean {
  return item.determined || state.determined.includes(item.code)
}

/** The person carrying 主要责任, as the row's owner column records them. */
function primaryOwner(item: NplCase): string {
  const owner = item.persons.find(person => person.level === '主要责任') ?? item.persons[0]
  return owner === undefined ? '—' : `${owner.name} · ${owner.role}`
}

/** The steps the determination run walks through, in order. */
const EXEC_STEPS: readonly SmartSecretaryKey[] = [
  'experts.page.exec.step1',
  'experts.page.exec.step2',
  'experts.page.exec.step3',
]

/** How long one run step takes, in ms. */
const EXEC_STEP_MS = 850

/** How long the settled verdict stays on screen before the report opens, in ms. */
const EXEC_HANDOFF_MS = 1300

/** Badge tone per verdict. */
const VERDICT_TONES: Record<NplVerdict, string | undefined> = {
  exempt: css.toneOk,
  liable: css.toneBad,
  manual: css.toneWarn,
}

/**
 * Render the determination pool.
 * @param props - the panel seat, `t`, and the panel face.
 * @returns the case pool page, or nothing when the library record is missing.
 */
export function NplResponsibilityPage(props: PanelProps): ReactNode {
  const { t, openPanel, pool } = props
  const applied = pool.useNpl()
  // The inputs are drafts: they only reach the pool when the reader queries, and
  // they start from the applied filters so a return from a report keeps them.
  const [keyword, setKeyword] = useState(applied.keyword)
  const [verdict, setVerdict] = useState<NplVerdict | ''>(applied.verdict)
  const [stage, setStage] = useState(applied.stage)
  const [pageSize, setPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const [running, setRunning] = useState<NplCase | undefined>(undefined)
  const record = EMPLOYEES.find(employee => employee.name === WORKPAGE_EMPLOYEE)
  if (record === undefined) return null

  const rows = NPL_CASES.filter(item => matches(item, applied))
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pageCount)
  const pageNumbers = Array.from({ length: pageCount }, (_, index) => index + 1)
  const paged = rows.slice((current - 1) * pageSize, current * pageSize)
  const openReport = (code: string): void => {
    pool.selectCase(code)
    openPanel(PANEL_IDS.nplReport)
  }

  return (
    <PanelPage
      eyebrow={t('experts.page.eyebrow')}
      heading={record.name}
      intro={record.summary}
    >
      <div className={css.stats}>
        <Stat label={t('experts.page.stat.total')} value={NPL_STATS.total} tone={css.statInfo} />
        <Stat label={t('experts.page.stat.exempt')} value={NPL_STATS.exempt} tone={css.statOk} />
        <Stat label={t('experts.page.stat.liable')} value={NPL_STATS.liable} tone={css.statBad} />
        <Stat label={t('experts.page.stat.manual')} value={NPL_STATS.manual} tone={css.statWarn} />
      </div>

      <section className={css.card}>
        <div className={css.filters}>
          <Field label={t('experts.page.filter.keyword')}>
            <Input
              value={keyword}
              placeholder={t('experts.page.filter.keyword')}
              onChange={event => { setKeyword(event.target.value) }}
            />
          </Field>
          <Field label={t('experts.page.filter.verdict')}>
            <select
              className={css.select}
              value={verdict}
              onChange={event => { setVerdict(event.target.value as NplVerdict | '') }}
            >
              <option value="">{t('experts.page.filter.all')}</option>
              {(Object.keys(VERDICT_KEYS) as NplVerdict[]).map(key => (
                <option key={key} value={key}>{t(VERDICT_KEYS[key])}</option>
              ))}
            </select>
          </Field>
          <Field label={t('experts.page.filter.stage')}>
            <select
              className={css.select}
              value={stage}
              onChange={event => { setStage(event.target.value) }}
            >
              <option value="">{t('experts.page.filter.all')}</option>
              {STAGES.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </Field>
          <div className={css.filterActions}>
            <Button
              variant="ghost"
              className={clsx(css.queryBtn)}
              onClick={() => { pool.applyFilters(keyword, verdict, stage) }}
            >
              {t('experts.page.filter.query')}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setKeyword('')
                setVerdict('')
                setStage('')
                pool.resetFilters()
              }}
            >
              {t('experts.page.filter.reset')}
            </Button>
          </div>
        </div>
      </section>

      <section className={css.card}>
        <header className={css.cardHead}>
          <h2 className={css.cardTitle}>{t('experts.page.cases.title')}</h2>
          <span className={css.cardUnit}>{t('experts.page.cases.unit', { count: rows.length })}</span>
        </header>
        {rows.length === 0
          ? (
            <p className={css.empty}>
              <svg className={css.emptyMark} viewBox="0 0 24 24" width="28" height="28" fill="none" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.6" />
                <path d="M15.5 15.5 20 20" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {t('experts.page.cases.empty')}
            </p>
          )
          : (
            <>
              <div className={css.tableScroll}>
                <table className={css.table}>
                  <thead>
                    <tr>
                      <th scope="col">{t('experts.page.cases.code')}</th>
                      <th scope="col">{t('experts.page.cases.customer')}</th>
                      <th scope="col">
                        {t('experts.page.cases.amount')}
                        <span className={css.thUnit}>{t('experts.page.cases.amountUnit')}</span>
                      </th>
                      <th scope="col">{t('experts.page.cases.overdue')}</th>
                      <th scope="col">{t('experts.page.cases.cause')}</th>
                      <th scope="col">{t('experts.page.cases.verdict')}</th>
                      <th scope="col">{t('experts.page.cases.primary')}</th>
                      <th scope="col">{t('experts.page.cases.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.map(item => {
                      // Until a case is determined the pool shows the run entry only:
                      // no conclusion, no owner, and no report to open yet.
                      const settled = isDetermined(item, applied)
                      return (
                        <tr key={item.code}>
                          <td className={css.cellCode}>{item.code}</td>
                          <td className={css.cellCustomer}>{item.customer}</td>
                          <td className={css.cellNum}>{item.outstanding.toLocaleString()}</td>
                          <td className={css.cellNum}>{item.overdueDays}</td>
                          <td>{item.cause}</td>
                          <td>
                            <span className={clsx(css.badge, settled ? VERDICT_TONES[item.verdict] : css.toneInfo)}>
                              <span className={css.badgeDot} aria-hidden="true" />
                              {settled ? t(VERDICT_KEYS[item.verdict]) : t(PENDING_KEY)}
                            </span>
                          </td>
                          <td>{settled ? primaryOwner(item) : '—'}</td>
                          <td>
                            <div className={css.rowActions}>
                              <Button size="sm" variant="outline" onClick={() => { setRunning(item) }}>
                                {t('experts.page.cases.run')}
                              </Button>
                              {settled
                                ? (
                                  <Button size="sm" variant="ghost" onClick={() => { openReport(item.code) }}>
                                    {t('experts.page.cases.report')}
                                  </Button>
                                )
                                : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <footer className={css.pager}>
                <span className={css.pagerInfo}>
                  {t('experts.page.pager.summary', { count: rows.length, page: current, pages: pageCount })}
                </span>
                <div className={css.pagerControls}>
                  <label className={css.pagerSize}>
                    <span className={css.pagerSizeLabel}>{t('experts.page.pager.size')}</span>
                    <select
                      className={css.select}
                      value={pageSize}
                      onChange={event => {
                        setPageSize(Number(event.target.value))
                        setPage(1)
                      }}
                    >
                      {PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
                    </select>
                  </label>
                  <button
                    type="button"
                    className={css.pagerBtn}
                    disabled={current === 1}
                    aria-label={t('experts.page.pager.prev')}
                    onClick={() => { setPage(current - 1) }}
                  >
                    <Chevron direction="left" />
                  </button>
                  {pageNumbers.map(number => (
                    <button
                      key={number}
                      type="button"
                      className={clsx(css.pagerBtn, number === current && css.pagerActive)}
                      aria-current={number === current ? 'page' : undefined}
                      onClick={() => { setPage(number) }}
                    >
                      {number}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={css.pagerBtn}
                    disabled={current === pageCount}
                    aria-label={t('experts.page.pager.next')}
                    onClick={() => { setPage(current + 1) }}
                  >
                    <Chevron direction="right" />
                  </button>
                </div>
              </footer>
            </>
          )}
      </section>

      {running === undefined
        ? null
        : (
          <ExecDialog
            t={t}
            item={running}
            onReport={() => {
              pool.markDetermined(running.code)
              openReport(running.code)
            }}
            onClose={() => { setRunning(undefined) }}
          />
        )}
    </PanelPage>
  )
}

/** Whether one case passes the applied filters. */
function matches(item: NplCase, state: NplState): boolean {
  const keyword = state.keyword.trim()
  if (keyword !== '' && !item.customer.includes(keyword) && !item.code.includes(keyword)) return false
  // An undetermined case carries no conclusion yet, so a verdict filter skips it.
  if (state.verdict !== '' && (!isDetermined(item, state) || item.verdict !== state.verdict)) return false
  if (state.stage !== '' && item.stage !== state.stage) return false
  return true
}

/** One pool statistic. */
function Stat({ label, value, tone }: { label: string; value: number; tone: string | undefined }): ReactNode {
  return (
    <div className={clsx(css.stat, tone)}>
      <span className={css.statValue}>{value}</span>
      <span className={css.statLabel}>{label}</span>
    </div>
  )
}

/** One labelled filter field. */
function Field({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <label className={css.field}>
      <span className={css.fieldLabel}>{label}</span>
      {children}
    </label>
  )
}

/** The pager's previous/next affordance. */
function Chevron({ direction }: { direction: 'left' | 'right' }): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
      <path
        d={direction === 'left' ? 'M10 3.5 5.5 8 10 12.5' : 'M6 3.5 10.5 8 6 12.5'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * The determination run: a waiting dialog that walks the engine's steps and
 * settles on the case's verdict, from which the report can be opened.
 */
function ExecDialog({
  t, item, onReport, onClose,
}: {
  t: Translate
  item: NplCase
  onReport: () => void
  onClose: () => void
}): ReactNode {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (step >= EXEC_STEPS.length) return
    const timer = window.setTimeout(() => { setStep(value => value + 1) }, EXEC_STEP_MS)
    return () => { window.clearTimeout(timer) }
  }, [step])
  const done = step >= EXEC_STEPS.length

  // The parent rebuilds its callback every render, so the handoff goes through
  // a ref: the timer must fire once per run, not restart on every paint.
  const report = useRef(onReport)
  useEffect(() => { report.current = onReport })

  // Once the run settles the reader lands on the report itself; the pause only
  // gives the verdict a beat to register before the panel swaps.
  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => { report.current() }, EXEC_HANDOFF_MS)
    return () => { window.clearTimeout(timer) }
  }, [done])

  return (
    <Modal open onClose={onClose} title={t('experts.page.exec.title')} className={clsx(css.execDialog)} headless>
      <div className={css.exec}>
        <div className={css.execHead}>
          <Robot done={done} />
          <div className={css.execCopy}>
            <h2 className={css.execTitle}>{t('experts.page.exec.title')}</h2>
            <p className={css.execText} role="status">
              {done ? t('experts.page.exec.done') : t('experts.page.exec.running')}
            </p>
          </div>
        </div>
        <ol className={css.execSteps}>
          {EXEC_STEPS.map((key, index) => (
            <li
              key={key}
              className={clsx(css.execStep, index < step && css.execStepDone, index === step && css.execStepActive)}
            >
              <span className={css.execStepMark} aria-hidden="true">{index < step ? '✓' : index + 1}</span>
              <span>{t(key)}</span>
            </li>
          ))}
        </ol>
        {done
          ? (
            <div className={css.execVerdict}>
              <span className={clsx(css.badge, VERDICT_TONES[item.verdict])}>
                <span className={css.badgeDot} aria-hidden="true" />
                {t(VERDICT_KEYS[item.verdict])}
              </span>
              <span className={css.execCase}>{item.customer} · {item.code}</span>
            </div>
          )
          : (
            <div className={css.execActions}>
              <Button variant="ghost" onClick={onClose}>{t('experts.page.exec.close')}</Button>
            </div>
          )}
      </div>
    </Modal>
  )
}

/** The little robot that keeps the reader company while the run is under way. */
function Robot({ done }: { done: boolean }): ReactNode {
  return (
    <svg
      className={clsx(css.robot, done && css.robotDone)}
      viewBox="0 0 64 64"
      width="56"
      height="56"
      fill="none"
      aria-hidden="true"
    >
      <circle className={css.robotAntenna} cx="32" cy="7.5" r="3" fill="currentColor" />
      <path d="M32 10.5v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M11 26v7M53 26v7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="14" y="16.5" width="36" height="27" rx="9" stroke="currentColor" strokeWidth="1.8" />
      <circle className={css.robotEye} cx="24.5" cy="28.5" r="3.2" fill="currentColor" />
      <circle className={css.robotEye} cx="39.5" cy="28.5" r="3.2" fill="currentColor" />
      <path
        d={done ? 'M25.5 35.5q6.5 5.5 13 0' : 'M26.5 37h11'}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path d="M23 43.5v4.5M41 43.5v4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="20" y="47.5" width="24" height="10.5" rx="4.5" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}
