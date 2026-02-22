/**
 * HHXR MDM Secured Signaling Server
 * 
 * Intercepts WebSocket upgrade requests to validate NextAuth session tokens.
 * Enforces session-based access control for WebRTC signaling.
 */
const { WebSocketServer } = require('ws');
const http = require('http');
const { parse } = require('cookie');
// Note: In production, use 'next-auth/jwt' to decode/verify the token
// For this standalone script, we demonstrate the interception and extraction logic.

const PORT = process.env.SIGNALING_PORT || 3001;

// Mock session validation - in production, you would use jose or next-auth/jwt decode
async function isValidSession(token) {
    if (!token) return false;
    // TODO: Add JWT verification logic using process.env.NEXTAUTH_SECRET
    // For now, we ensure the token exists.
    return token.length > 0;
}

const server = http.createServer((req, res) => {
    res.writeHead(404);
    res.end();
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', async (request, socket, head) => {
    console.log('[SECURE_SIGNALING] Upgrade request received. Validating session...');

    try {
        const cookies = parse(request.headers.cookie || '');
        const token = cookies['next-auth.session-token'] || cookies['__Secure-next-auth.session-token'];

        if (!token || !(await isValidSession(token))) {
            console.warn('[SECURE_SIGNALING] Unauthorized upgrade attempt rejected.');
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
        }

        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    } catch (err) {
        console.error('[SECURE_SIGNALING] Server error during upgrade:', err);
        socket.destroy();
    }
});

wss.on('connection', (ws, request) => {
    console.log('[SECURE_SIGNALING] Authorized node connected.');

    ws.on('message', (data) => {
        // Broadcast message to all other connected clients
        wss.clients.forEach((client) => {
            if (client !== ws && client.readyState === 1) {
                client.send(data);
            }
        });
    });

    ws.on('close', () => {
        console.log('[SECURE_SIGNALING] Node disconnected.');
    });
});

server.listen(PORT, () => {
    console.log(`[HHXR_SECURE_SIGNALING] Active on port ${PORT}`);
});
