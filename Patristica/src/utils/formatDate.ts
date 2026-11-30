import { dateLocale, t } from '../i18n'

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatRelative(ts: number): string {
  const diff  = Date.now() - ts
  const mins  = Math.floor(diff / 60_000)
  const hours = Math.floor(diff / 3_600_000)
  const days  = Math.floor(diff / 86_400_000)
  if (mins < 1)   return t('time.justNow')
  if (mins < 60)  return t('time.minsAgo', { n: mins })
  if (hours < 24) return t('time.hoursAgo', { n: hours })
  if (days === 1) return t('time.yesterday')
  if (days < 7)   return t('time.daysAgo', { n: days })
  return formatDate(ts)
}
