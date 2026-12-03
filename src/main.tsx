import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './ash-ui.css'
import './visual-system.css'
import './combat-status.css'
import App from './App.tsx'
import { useGame, spawnEnemies } from './store'

// 仅开发期暴露 store 与少量引擎入口，便于用无头浏览器对具体场景做确定性验证（生产构建会被剔除）
if (import.meta.env.DEV) {
  const w = window as unknown as { __game?: typeof useGame; __lab?: unknown }
  w.__game = useGame
  // 用真实的 spawnEnemies 造遭遇战，避免验证脚本自己拼敌人数据
  w.__lab = { spawnEnemies }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
