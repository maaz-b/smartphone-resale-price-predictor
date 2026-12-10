import { useCallback, useEffect, useState } from 'react'
import Intro from './components/Intro'
import Predictor from './components/Predictor'
import AdminMonitoring from './components/AdminMonitoring'
import './App.css'

const BASE = import.meta.env.BASE_URL

function getScreenFromURL() {
  const path = window.location.pathname.replace(BASE, '').replace(/\/$/, '')
  if (path === 'admin-monitoring') return 'monitoring'
  if (path === 'app') return 'app'
  return 'intro'
}

export default function App() {
  const [screen, setScreen] = useState(getScreenFromURL)

  useEffect(() => {
    const onPop = () => setScreen(getScreenFromURL())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = (path) => {
    window.history.pushState({}, '', BASE + path)
    setScreen(getScreenFromURL())
    window.scrollTo(0, 0)
  }

  const openApp = useCallback(() => navigate('app'), [])
  const openIntro = useCallback(() => navigate(''), [])
  const openMonitoring = useCallback(() => navigate('admin-monitoring'), [])

  return (
    <div key={screen} className={screen === 'intro' ? 'screen-enter' : undefined}>
      {screen === 'intro' && <Intro onStart={openApp} onMonitoring={openMonitoring} />}
      {screen === 'app' && <Predictor onBack={openIntro} />}
      {screen === 'monitoring' && <AdminMonitoring onBack={openIntro} />}
    </div>
  )
}
