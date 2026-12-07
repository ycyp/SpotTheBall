/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  images: {
    unoptimized: true
  },
  transpilePackages: [
    "@collection-mania/core",
    "@collection-mania/database",
    "@collection-mania/media",
    "@collection-mania/usecases",
    "@collection-mania/backup",
    "@collection-mania/i18n",
    "@collection-mania/location",
    "@collection-mania/catalog",
    "uuid"
  ]
};

export default nextConfig;
