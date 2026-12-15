export const routes = {
  landing: '/',
  editor: '/editor',
  report: '/report',
} as const

export type AppRoute = (typeof routes)[keyof typeof routes]
