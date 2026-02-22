/** @type {import('next').NextConfig} */

// Note: To enable offline service worker, install next-pwa: `npm install next-pwa`
import withPWAInit from 'next-pwa';

const withPWA = withPWAInit({
    dest: 'public',
    disable: process.env.NODE_ENV === 'development',
    register: true,
    skipWaiting: true,
    // Caching strategy for the offline-first experience
    runtimeCaching: [
        {
            urlPattern: /^https?.*/,
            handler: 'NetworkFirst',
            options: {
                cacheName: 'hhxr-offline-cache',
                expiration: {
                    maxEntries: 200,
                    maxAgeSeconds: 24 * 60 * 60 // 24 hours
                }
            }
        }
    ]
});

const nextConfig = {
    // Add other Next.js config here if needed
};

export default withPWA(nextConfig);
