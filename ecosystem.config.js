module.exports = {
    apps: [
        {
            name: 'hhxr-pwa',
            script: 'npm',
            args: 'start',
            env: {
                NODE_ENV: 'production',
                PORT: 3000
            }
        },
        {
            name: 'hhxr-signaling',
            script: 'server.js',
            env: {
                NODE_ENV: 'production',
                SIGNALING_PORT: 3001
            }
        }
    ]
};
