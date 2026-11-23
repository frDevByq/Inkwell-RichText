import { createInkwellDoc } from '@inkwell/react'
import { androidPort, createChannel, createMockPortPair, nativePersistence } from '@inkwell/webview'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startMockNative } from './mockNative'
import './host.css'

// 有 Android 桥用真实端口；否则（普通浏览器）用内存端口，另一端起模拟 native
function hostPort() {
  const real = androidPort()
  if (real) return real
  const [web, nativeSide] = createMockPortPair()
  startMockNative(nativeSide)
  return web
}

const channel = createChannel(hostPort())

const docId = new URLSearchParams(location.search).get('doc') ?? 'default'
const doc = createInkwellDoc({ id: docId, persistence: nativePersistence(channel) })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App channel={channel} doc={doc} />
  </StrictMode>,
)
