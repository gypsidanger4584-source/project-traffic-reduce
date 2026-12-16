import { useState } from 'react'
import { EditorPage } from './pages/EditorPage'
import { ReportPage } from './pages/ReportPage'

type Page = 'editor' | 'report'

export default function App() {
  const [page, setPage] = useState<Page>('editor')

  return (
    <div className="app">
      <nav className="rail">
        <div className="mark">PTR</div>
        <button className={page === 'editor' ? 'on' : ''} onClick={() => setPage('editor')} aria-label="편집">
          편집
        </button>
        <button className={page === 'report' ? 'on' : ''} onClick={() => setPage('report')} aria-label="보고서">
          보고
        </button>
      </nav>
      <div className="editor-slot" hidden={page !== 'editor'}>
        <EditorPage active={page === 'editor'} />
      </div>
      {page === 'report' ? <ReportPage /> : null}
    </div>
  )
}