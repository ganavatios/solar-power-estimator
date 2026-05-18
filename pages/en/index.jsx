import Head from 'next/head'
import Calculator from '../../components/Calculator'

export default function EnPage() {
  return (
    <>
      <Head>
        <title>Solar Savings Calculator | GanaVatios</title>
        <meta name="description" content="Calculate the potential savings of a photovoltaic installation based on your location, installed power and electricity tariff." />
        <meta name="language" content="English" />
        <link rel="canonical" href="https://www.ganavatios.com/en/" />
        <link rel="alternate" hrefLang="es" href="https://www.ganavatios.com/es/" />
        <link rel="alternate" hrefLang="en" href="https://www.ganavatios.com/en/" />
        <link rel="alternate" hrefLang="x-default" href="https://www.ganavatios.com/en/" />
        <meta property="og:url" content="https://www.ganavatios.com/en/" />
        <meta property="og:title" content="Solar Savings Calculator | GanaVatios" />
        <meta property="og:description" content="Calculate the potential savings of a photovoltaic installation based on your location." />
        <meta property="og:image" content="https://www.ganavatios.com/logo.png" />
      </Head>
      <Calculator lang="en" />
    </>
  )
}
