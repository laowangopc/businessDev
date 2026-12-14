import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../packages/fde-workbench/client/src/client/fde-studio-tw.css'
import '../packages/fde-workbench/client/src/client/fde-shell-theme.css'
import './shell.css'
import { App } from './App.tsx'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
