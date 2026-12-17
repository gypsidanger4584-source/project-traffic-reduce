import { useState } from 'react'
import { EditorPage } from './pages/EditorPage'
import { ReportPage } from './pages/ReportPage'

type Page = 'editor' | 'report'
type Section = 'edit' | 'event'

export default function App() {
  const [page, setPage] = useState<Page>('editor')
  const [section, setSection] = useState<Section>('edit')
  const [panelOpen, setPanelOpen] = useState(true)
  const [layersOpen, setLayersOpen] = useState(false)

  return (
    <div className="app">
      <nav className="rail">
        <div className="mark">PTR</div>
        <button
          className={page === 'editor' && section === 'edit' ? 'on' : ''}
          onClick={() => {
            setPage('editor')
            setSection('edit')
          }}
          aria-label="편집"
          title="편집"
        >
          편
        </button>
        <button
          className={page === 'editor' && section === 'event' ? 'on' : ''}
          onClick={() => {
            setPage('editor')
            setSection('event')
          }}
          aria-label="이벤트"
          title="이벤트"
        >
          이
        </button>
        <button
          className={layersOpen ? 'on' : ''}
          onClick={() => {
            setPage('editor')
            setLayersOpen((open) => !open)
          }}
          aria-label="레이어"
          title="레이어"
        >
          레
        </button>
        <button className={page === 'report' ? 'on' : ''} onClick={() => setPage('report')} aria-label="보고" title="보고">
          보
        </button>
        <button className="rail-fold" type="button" onClick={() => setPanelOpen((open) => !open)} aria-label={panelOpen ? '패널 접기' : '패널 펴기'} title={panelOpen ? '패널 접기' : '패널 펴기'}>
          {panelOpen ? '‹' : '›'}
        </button>
      </nav>
      <div className="editor-slot" hidden={page !== 'editor'}>
        <EditorPage active={page === 'editor'} section={section} panelOpen={panelOpen} layersOpen={layersOpen} onToggleLayers={() => setLayersOpen((open) => !open)} />
      </div>
      {page === 'report' ? <ReportPage /> : null}
    </div>
  )
}