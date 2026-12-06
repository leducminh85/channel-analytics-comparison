import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev server is also opened through this domain; without it Next blocks its scripts there
  // and pages stop working (the login form posts as plain HTML).
  allowedDevOrigins: ["test.wevic.vn"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com" },
      {
        protocol: "https",
        hostname: "yt3.ggpht.com",
      },
      {
        protocol: "https",
        hostname: "yt3.googleusercontent.com",
      },
    ],
  },
};

export default nextConfig;
