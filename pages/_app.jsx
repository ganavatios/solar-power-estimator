import '../styles/globals.css'
import 'leaflet/dist/leaflet.css'
import ChatBubble from '../components/ChatBubble'

export default function App({ Component, pageProps }) {
  return (
    <>
      <Component {...pageProps} />
      <ChatBubble />
    </>
  )
}
