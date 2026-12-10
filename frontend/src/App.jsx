import { useCallback, useState } from 'react'
import Intro from './components/Intro'
import Predictor from './components/Predictor'
import AdminMonitoring from './components/AdminMonitoring'
import './App.css'

export default function App() {
  const [screen, setScreen] = useState('intro') // intro | app | monitoring

  const openApp = useCallback(() => {
    setScreen('app')
    window.scrollTo(0, 0)
  }, [])

  const openIntro = useCallback(() => {
    setScreen('intro')
    window.scrollTo(0, 0)
  }, [])

  const openMonitoring = useCallback(() => {
    setScreen('monitoring')
    window.scrollTo(0, 0)
  }, [])

  return (
    <div key={screen} className={screen === 'intro' ? 'screen-enter' : undefined}>
      {screen === 'intro' && <Intro onStart={openApp} onMonitoring={openMonitoring} />}
      {screen === 'app' && <Predictor onBack={openIntro} />}
      {screen === 'monitoring' && <AdminMonitoring onBack={openIntro} />}
    </div>
  )
}
