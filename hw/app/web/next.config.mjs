/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['pg'],
  // ส่งชุดสูงสุด 30 ภาพ × 5 MB ผ่าน Route Handler (ไม่ใช้ Server Action)
  experimental: { middlewareClientMaxBodySize: '200mb' },
};

export default nextConfig;
