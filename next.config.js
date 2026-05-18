/** @type {import('next').NextConfig} */
const nextConfig = {
  trailingSlash: true,
  reactStrictMode: true,
  allowedDevOrigins: ['192.168.18.0/24'],
}

module.exports = nextConfig
