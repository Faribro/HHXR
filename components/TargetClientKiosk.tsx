'use client';

import { useEffect, useRef, useState } from 'react';
import * as rrweb from 'rrweb';
import { openDB } from 'idb';
import { ChunkReassembler } from '@/lib/webrtc-chunks';

// 1. Hibernation Lifecycle Hook
function useDeviceLifecycle(
    onWake: () => void,
    onHibernate: () => void
) {
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                onHibernate();
            } else if (document.visibilityState === 'visible') {
                onWake();
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, [onWake, onHibernate]);
}

export default function TargetClientKiosk() {
    const [isLocked, setIsLocked] = useState(false);
    const peerConnection = useRef<RTCPeerConnection | null>(null);
    const wsSignaling = useRef<WebSocket | null>(null);
    const rrwebStopFn = useRef<(() => void) | null>(null);
    const reassembler = useRef(new ChunkReassembler());

    const connectSignalingAndWebRTC = () => {
        // 1. Establish Signaling (Mock URL - Replace with actual signaling server)
        const wsUrl = process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:8080';
        wsSignaling.current = new WebSocket(wsUrl);

        wsSignaling.current.onmessage = async (event) => {
            const message = JSON.parse(event.data);

            // 4. Remote Lock Override
            if (message.command === 'lock_device') {
                setIsLocked(true);
                return;
            }
            if (message.command === 'unlock_device') {
                setIsLocked(false);
                return;
            }

            // WebRTC SDP Offer/Answer Handshake logic
            if (message.type === 'offer') {
                await peerConnection.current?.setRemoteDescription(new RTCSessionDescription(message.sdp));
                const answer = await peerConnection.current?.createAnswer();
                await peerConnection.current?.setLocalDescription(answer);
                wsSignaling.current?.send(JSON.stringify({ type: 'answer', sdp: answer }));
            } else if (message.type === 'candidate') {
                await peerConnection.current?.addIceCandidate(new RTCIceCandidate(message.candidate));
            }
        };

        peerConnection.current = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });

        peerConnection.current.onicecandidate = (event) => {
            if (event.candidate) {
                wsSignaling.current?.send(JSON.stringify({ type: 'candidate', candidate: event.candidate }));
            }
        };

        // Handle incoming Data Channels from Admin
        peerConnection.current.ondatachannel = (event) => {
            const channel = event.channel;

            let lastHeader: string | null = null;

            channel.onmessage = async (e) => {
                // 5. Virtual File System (Chunks to IndexedDB)
                if (typeof e.data === 'string' && e.data.startsWith('{')) {
                    // Assume it's a JSON header
                    lastHeader = e.data;
                } else if (e.data instanceof ArrayBuffer && lastHeader) {
                    const result = reassembler.current.assemble(lastHeader, e.data);
                    if (result) {
                        const db = await openDB('FleetStorage', 1, {
                            upgrade(db) { db.createObjectStore('files'); },
                        });
                        await db.put('files', result.buffer, `remote_file_${Date.now()}_${result.name}`);
                        console.log(`[SYSTEM: VIRTUAL FS] File ${result.name} received and saved.`);
                        lastHeader = null;
                    }
                }

                // 3. Virtual Remote Control (Synthetic DOM Events)
                else if (typeof e.data === 'string') {
                    try {
                        const cmd = JSON.parse(e.data);
                        if (cmd.type === 'synthetic_click' && !isLocked) {
                            const targetElement = document.elementFromPoint(cmd.x, cmd.y) as HTMLElement;
                            if (targetElement) {
                                targetElement.click();
                                console.log(`[SYSTEM: REMOTE CONTROL] Click executed at ${cmd.x}, ${cmd.y}`);
                            }
                        }
                    } catch (err) {
                        // Not a command packet
                    }
                }
            };
        };

        // 2. Silent Screen Mirroring (rrweb over WebRTC)
        const streamChannel = peerConnection.current.createDataChannel('rrweb-stream', {
            ordered: true,
        });

        streamChannel.onopen = () => {
            const stopFn = rrweb.record({
                emit(event) {
                    if (streamChannel.readyState === 'open') {
                        streamChannel.send(JSON.stringify(event));
                    }
                },
            });
            rrwebStopFn.current = stopFn || null;
        };
    };

    const disconnectAll = () => {
        if (rrwebStopFn.current) rrwebStopFn.current();
        if (peerConnection.current) peerConnection.current.close();
        if (wsSignaling.current) wsSignaling.current.close();
    };

    useDeviceLifecycle(
        () => {
            console.log('[SYSTEM: WAKE] Re-establishing telemetry and connections.');
            connectSignalingAndWebRTC();
        },
        () => {
            console.log('[SYSTEM: HIBERNATE] Shutting down to prevent aggressive GC.');
            disconnectAll();
        }
    );

    return (
        <div className="relative w-full h-screen bg-[#050812] text-[#0284c7] overflow-hidden">
            <div className="p-8 flex flex-col items-center justify-center h-full">
                <h1 className="text-3xl font-bold mb-4 tracking-tighter">[ HHXR TB ACTIVE KIOSK ]</h1>
                <div className="grid grid-cols-2 gap-4">
                    <button
                        onClick={() => alert('Action A Triggered')}
                        className="p-4 border border-[#0284c7] hover:bg-[#0284c7]/10 transition-colors"
                    >
                        ACTION_01
                    </button>
                    <button
                        onClick={() => alert('Action B Triggered')}
                        className="p-4 border border-[#0284c7] hover:bg-[#0284c7]/10 transition-colors"
                    >
                        ACTION_02
                    </button>
                </div>
                <p className="mt-8 text-sm opacity-50 font-mono">MDM_AGENT_CONNECTED: {peerConnection.current?.connectionState || 'IDLE'}</p>
            </div>

            {/* 4. Remote Lock Override UI */}
            {isLocked && (
                <div className="absolute inset-0 z-[9999] bg-black/95 flex flex-col items-center justify-center pointer-events-auto touch-none">
                    <div className="border-2 border-red-500 p-8 text-center">
                        <h1 className="text-red-500 font-mono text-4xl tracking-widest animate-pulse mb-4">
                            [ LOCKED BY ADMIN ]
                        </h1>
                        <p className="text-red-500/50 font-mono">REMOTE OVERRIDE ACTIVE</p>
                    </div>
                </div>
            )}
        </div>
    );
}
