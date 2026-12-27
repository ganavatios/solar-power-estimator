import { useState } from 'react'
import { useRouter } from 'next/router'

const WEBHOOKS = 'https://aytonetetonete-srv.ddns.net/webhook'

const CHATS = {
  es: { url: `${WEBHOOKS}/7feae892-e123-4423-9883-5005e92c312c/chat`, open: 'Abrir chat', close: 'Cerrar chat', title: 'Asistente energético' },
  en: { url: `${WEBHOOKS}/65d366cb-d188-4662-bee4-048cbafa4d5b/chat`, open: 'Open chat', close: 'Close chat', title: 'Energy assistant' },
}

export default function ChatBubble() {
  const { pathname } = useRouter()
  const chat = pathname.startsWith('/es') ? CHATS.es : CHATS.en
  const [isOpen, setIsOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)

  function toggle() {
    setIsOpen(open => !open)
    setHasOpened(true)
  }

  // z-[1100] keeps the chat above Leaflet's controls (z-index 1000)
  return (
    <>
      {/* Mounted on first open and then only hidden, so the conversation survives closing */}
      {hasOpened && (
        <div className={`${isOpen ? '' : 'hidden'} fixed bottom-20 right-4 z-[1100] w-[calc(100vw-2rem)] max-w-[400px] h-[calc(100dvh-6rem)] max-h-[600px] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl`}>
          {/* key: swap the iframe on language change; changing its src would add a browser history entry */}
          <iframe key={chat.url} src={chat.url} title={chat.title} allow="clipboard-write" className="w-full h-full border-0" />
        </div>
      )}

      <button type="button" onClick={toggle} aria-label={isOpen ? chat.close : chat.open} aria-expanded={isOpen}
        className="fixed bottom-4 right-4 z-[1100] flex h-14 w-14 items-center justify-center rounded-full bg-brand-green text-white shadow-lg transition-transform hover:scale-105">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7" aria-hidden="true">
          {isOpen
            ? <path d="M6 6l12 12M18 6L6 18" />
            : <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />}
        </svg>
      </button>
    </>
  )
}
