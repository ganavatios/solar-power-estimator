import { useEffect } from 'react'
import { useRouter } from 'next/router'

export default function Root() {
  const router = useRouter()

  useEffect(() => {
    const lang = navigator.language?.startsWith('es') ? 'es' : 'en'
    router.replace(`/${lang}/`)
  }, [router])

  return (
    <div className="flex items-center justify-center min-h-screen bg-gradient-to-br from-brand-green to-brand-blue">
      <div className="text-center text-white">
        <div className="w-12 h-12 border-4 border-white/30 border-t-white rounded-full animate-spin mx-auto mb-4" />
        <p className="text-sm opacity-80">Redirecting... / Redirigiendo...</p>
      </div>
    </div>
  )
}
