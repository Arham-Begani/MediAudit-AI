/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The Gemini SDK is server-only; keep it out of the client bundle.
  serverExternalPackages: ["@google/genai"],
  // The preview-only benchmark route reads the synthetic bills at runtime.
  outputFileTracingIncludes: { "/api/bench": ["./data/*.txt", "./data/eob/*.txt"] },
};

export default nextConfig;
