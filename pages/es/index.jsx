import Head from 'next/head'
import Calculator from '../../components/Calculator'

export default function EsPage() {
  return (
    <>
      <Head>
        <title>Calculadora de Ahorro Solar | GanaVatios</title>
        <meta name="description" content="Calcula el ahorro potencial de una instalación fotovoltaica según tu ubicación, potencia instalada y tarifa eléctrica." />
        <meta name="language" content="Spanish" />
        <link rel="canonical" href="https://www.ganavatios.com/es/" />
        <link rel="alternate" hrefLang="es" href="https://www.ganavatios.com/es/" />
        <link rel="alternate" hrefLang="en" href="https://www.ganavatios.com/en/" />
        <link rel="alternate" hrefLang="x-default" href="https://www.ganavatios.com/en/" />
        <meta property="og:url" content="https://www.ganavatios.com/es/" />
        <meta property="og:title" content="Calculadora de Ahorro Solar | GanaVatios" />
        <meta property="og:description" content="Calcula el ahorro potencial de una instalación fotovoltaica según tu ubicación." />
        <meta property="og:image" content="https://www.ganavatios.com/logo.png" />
      </Head>
      <Calculator lang="es" />
    </>
  )
}
