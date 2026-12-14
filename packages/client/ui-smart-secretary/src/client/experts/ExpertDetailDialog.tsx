/** One digital employee's detail dialog: identity, console facts, and its skills. */

import type { ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ExpertCard } from './expert-catalog.ts'
import css from './ExpertDetailDialog.module.css'

/**
 * Render an employee's detail dialog.
 * @param props.expert - the catalog record being shown.
 * @param props.t - the panel namespace translator.
 * @param props.onClose - dismissal request.
 * @param props.onUse - start a conversation under this expert's preset.
 * @returns the dialog.
 */
export function ExpertDetailDialog({ expert, t, onClose, onUse }: {
  expert: ExpertCard
  t: TranslateNS<'smartSecretary'>
  onClose: () => void
  onUse: () => void
}): ReactNode {
  return (
    <Modal
      open
      title={expert.name}
      closeLabel={t('experts.detail.close')}
      onClose={onClose}
      className={clsx(css.dialog)}
      footer={<Button variant="primary" onClick={onUse}>{t('experts.detail.use')}</Button>}
    >
      <div className={css.identity}>
        <span className={css.avatar}>{expert.name.slice(0, 1)}</span>
        <span className={css.usage}>{`${expert.code} · ${expert.department}`}</span>
      </div>
      <p className={css.summary}>{expert.summary}</p>
      {expert.persona === '' ? null : <p className={css.summary}>{expert.persona}</p>}
      <dl className={css.facts}>
        <Fact term={t('experts.detail.category')} value={expert.category} />
        <Fact term={t('experts.detail.status')} value={expert.status} />
        <Fact term={t('experts.detail.version')} value={expert.version} />
        <Fact term={t('experts.detail.updatedAt')} value={expert.updatedAt} />
        <Fact term={t('experts.detail.department')} value={expert.department} />
        <Fact term={t('experts.detail.owner')} value={expert.owner} />
      </dl>
      <h3 className={css.sectionHeading}>{t('experts.detail.skills')}</h3>
      <div className={css.tags}>
        {expert.skills.length === 0
          ? <span className={css.tag}>{t('experts.detail.skills.none')}</span>
          : expert.skills.map(skill => <span key={skill} className={css.tag}>{skill}</span>)}
      </div>
    </Modal>
  )
}

/** One term/value pair of the detail facts. */
function Fact({ term, value }: { term: string; value: string }): ReactNode {
  return (
    <div className={css.fact}>
      <dt className={css.term}>{term}</dt>
      <dd className={css.value}>{value}</dd>
    </div>
  )
}