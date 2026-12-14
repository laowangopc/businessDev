/**
 * The determination pool's shared state: the filters the case table applies and
 * the case whose report is open. Shared through the panel face so returning from
 * a report keeps the filters the reader had set.
 */

import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { NplVerdict } from '../demo-data.ts'

/** Filter and selection state of the determination pool. */
export type NplState = {
  /** 客户名称或事项编号 keyword; empty means no keyword filter. */
  keyword: string
  /** 认定结论 filter; empty means every verdict. */
  verdict: NplVerdict | ''
  /** 程序阶段 filter; empty means every stage. */
  stage: string
  /** Case number whose report is open; empty until a row is opened. */
  caseCode: string
  /** Case numbers the reader has run a determination on, so the pool keeps them settled. */
  determined: readonly string[]
}

/** Writes the pool pages may perform. */
export type NplActions = {
  /** Apply the three filters at once, as the query button does. */
  applyFilters: (draft: NplState, keyword: string, verdict: NplVerdict | '', stage: string) => void
  /** Clear every filter. */
  resetFilters: (draft: NplState) => void
  /** Remember which case report is open. */
  selectCase: (draft: NplState, code: string) => void
  /** Mark one case as determined, which stops the pool offering a run on it. */
  markDetermined: (draft: NplState, code: string) => void
}

/** The determination store handle the assembly point constructs its one instance from. */
export type NplStoreHandle = EngineStoreHandle<NplState, NplActions>

/**
 * Create the determination pool store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createNplStore(): NplStoreHandle {
  return defineStore({
    init: (): NplState => ({ keyword: '', verdict: '', stage: '', caseCode: '', determined: [] }),
    persist: 'dsh.smart-secretary.npl.v2',
    actions: {
      applyFilters: (d, keyword, verdict, stage) => {
        d.keyword = keyword
        d.verdict = verdict
        d.stage = stage
      },
      resetFilters: (d) => {
        d.keyword = ''
        d.verdict = ''
        d.stage = ''
      },
      selectCase: (d, code) => { d.caseCode = code },
      markDetermined: (d, code) => {
        if (!d.determined.includes(code)) d.determined = [...d.determined, code]
      },
    },
  })
}
