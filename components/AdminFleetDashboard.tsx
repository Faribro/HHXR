'use client';

import { useEffect, useRef, useState } from 'react';
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import { chunkArrayBuffer } from '@/lib/webrtc-chunks';

export default function AdminFleetDashboard() {
    const playerRef = useRef<HTMLDivElement>(null);
    const rrPlayerInstance = useRef<any>(null);
    const peerConnection = useRef<RTCPeerConnection | null>(null);
    const controlChannel = useRef<RTCDataChannel | null>(null);
    const wsSignaling = useRef<WebSocket | null>(null);
    const [connectionState, setConnectionState] = useState('DISCONNECTED');

    useEffect(() => {
        // 1. Establish Signaling
        const wsUrl = process.env.NEXT_PUBLIC_SIGNALING_SERVER || 'wss://hhxr-tb.duckdns.org/ws';
        wsSignaling.current = new WebSocket(wsUrl);

        wsSignaling.current.onmessage = async (event) => {
            const message = JSON.parse(event.data);

            if (message.type === 'answer') {
                await peerConnection.current?.setRemoteDescription(new RTCSessionDescription(message.sdp));
            } else if (message.type === 'candidate') {
                await peerConnection.current?.addIceCandidate(new RTCIceCandidate(message.candidate));
            }
        };

        // 2. Initialize WebRTC connection to Target
        peerConnection.current = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });

        peerConnection.current.onicecandidate = (event) => {
            if (event.candidate) {
                wsSignaling.current?.send(JSON.stringify({ type: 'candidate', candidate: event.candidate }));
            }
        };

        peerConnection.current.onconnectionstatechange = () => {
            setConnectionState(peerConnection.current?.connectionState || 'UNKNOWN');
        };

        // 3. Virtual Remote Control (Sender)
        controlChannel.current = peerConnection.current.createDataChannel('control-channel');

        // 4. Silent Screen Mirroring (Receiver)
        peerConnection.current.ondatachannel = (event) => {
            if (event.channel.label === 'rrweb-stream') {
                const events: any[] = [];

                if (playerRef.current && !rrPlayerInstance.current) {
                    rrPlayerInstance.current = new rrwebPlayer({
                        target: playerRef.current,
                        props: {
                            events,
                            liveMode: true,
                            showController: false,
                            width: 375, // Mobile width
                            height: 812, // Mobile height
                        },
                    });
                }

                event.channel.onmessage = (e) => {
                    const mutationEvent = JSON.parse(e.data);
                    rrPlayerInstance.current?.addEvent(mutationEvent);
                };
            }
        };

        // Create Offer
        const initiateConnection = async () => {
            const offer = await peerConnection.current?.createOffer();
            await peerConnection.current?.setLocalDescription(offer);
            wsSignaling.current?.send(JSON.stringify({ type: 'offer', sdp: offer }));
        };

        wsSignaling.current.onopen = initiateConnection;

        return () => {
            peerConnection.current?.close();
            wsSignaling.current?.close();
        };
    }, []);

    const handleReplayClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!controlChannel.current || controlChannel.current.readyState !== 'open') return;

        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        controlChannel.current.send(JSON.stringify({
            type: 'synthetic_click',
            x,
            y
        }));
    };

    const sendFileToTarget = async (file: File) => {
        if (!controlChannel.current || controlChannel.current.readyState !== 'open') return;

        for await (const { header, chunk } of chunkArrayBuffer(file)) {
            controlChannel.current.send(header);
            controlChannel.current.send(chunk);
        }
        console.log(`[ADMIN] Sent file ${file.name} in chunks.`);
    };

    const toggleLock = (lock: boolean) => {
        wsSignaling.current?.send(JSON.stringify({
            command: lock ? 'lock_device' : 'unlock_device'
        }));
    };

    return (
        <div className="flex h-screen bg-[#050812] text-white font-mono p-8 overflow-hidden">
            {/* Sidebar Controls */}
            <div className="w-1/3 flex flex-col gap-6 pr-8 border-r border-[#0284c7]/30">
                <header>
                    <h2 className="text-2xl font-bold text-[#0284c7] tracking-tighter mb-1">[ FLEET COMMAND ]</h2>
                    <div className="flex items-center gap-2 text-xs">
                        <span className={`w-2 h-2 rounded-full ${connectionState === 'connected' ? 'bg-green-500' : 'bg-red-500 animate-pulse'}`} />
                        <span className="opacity-50 uppercase">{connectionState}</span>
                    </div>
                </header>

                <section className="flex flex-col gap-2">
                    <p className="text-sm opacity-70">HYBRID_MDM_LOCK_SYSTEM</p>
                    <button
                        className="border border-red-500 text-red-500 hover:bg-red-500/20 p-4 transition-all uppercase font-bold"
                        onClick={() => toggleLock(true)}
                    >
                        ENGAGE DEVICE LOCK
                    </button>
                    <button
                        className="border border-[#0284c7] text-[#0284c7] hover:bg-[#0284c7]/20 p-4 transition-all uppercase text-xs"
                        onClick={() => toggleLock(false)}
                    >
                        RELEASE_OVERRIDE
                    </button>
                </section>

                <section className="border border-[#0284c7]/30 p-6 bg-[#0284c7]/5">
                    <h3 className="text-sm text-[#0284c7] font-bold mb-4 uppercase">VIRTUAL FS INJECTION</h3>
                    <p className="text-xs mb-4 opacity-70">Queue binary buffer for remote IDB write.</p>
                    <input
                        type="file"
                        onChange={(e) => e.target.files && sendFileToTarget(e.target.files[0])}
                        className="text-xs file:bg-transparent file:border file:border-[#0284c7] file:text-[#0284c7] file:px-2 file:py-1 file:mr-4 file:hover:bg-[#0284c7]/10"
                    />
                </section>

                <section className="mt-auto">
                    <p className="text-[10px] opacity-30">HHXR_OS // BUILD_2026.02.22</p>
                </section>
            </div>

            {/* Replay Display */}
            <div className="w-2/3 flex flex-col items-center justify-center bg-black/20">
                <div className="mb-4 text-xs tracking-widest text-[#0284c7]/50 uppercase">LIVE_TELEMETRY_STREAM</div>
                <div
                    className="border-2 border-[#0284c7] rounded-[3rem] overflow-hidden cursor-crosshair relative shadow-[0_0_50px_rgba(2,132,199,0.1)]"
                    onClick={handleReplayClick}
                    style={{ width: 375, height: 812 }}
                >
                    <div ref={playerRef} className="pointer-events-none scale-[1.0] origin-top" />
                </div>
            </div>
        </div>
    );
}
