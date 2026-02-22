/**
 * WebRTC Data Channel has a maximum message size (typically 16KB to 64KB depending on browser).
 * These utilities help chunk large ArrayBuffers and reassemble them on the receiver side.
 */

const CHUNK_SIZE = 16384; // 16KB chunks are safe for most browsers

interface ChunkHeader {
    id: string;
    index: number;
    total: number;
    name: string;
    type: string;
}

export async function* chunkArrayBuffer(file: File): AsyncGenerator<{ header: string; chunk: ArrayBuffer }> {
    const id = Math.random().toString(36).substring(7);
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

    for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(file.size, start + CHUNK_SIZE);
        const chunk = await file.slice(start, end).arrayBuffer();

        const header: ChunkHeader = {
            id,
            index: i,
            total: totalChunks,
            name: file.name,
            type: file.type
        };

        yield {
            header: JSON.stringify(header),
            chunk
        };
    }
}

export class ChunkReassembler {
    private chunks: Map<string, ArrayBuffer[]> = new Map();
    private receivedCount: Map<string, number> = new Map();

    assemble(headerStr: string, chunk: ArrayBuffer): { name: string; type: string; buffer: ArrayBuffer } | null {
        const header: ChunkHeader = JSON.parse(headerStr);

        if (!this.chunks.has(header.id)) {
            this.chunks.set(header.id, new Array(header.total));
            this.receivedCount.set(header.id, 0);
        }

        const fileChunks = this.chunks.get(header.id)!;
        if (!fileChunks[header.index]) {
            fileChunks[header.index] = chunk;
            this.receivedCount.set(header.id, this.receivedCount.get(header.id)! + 1);
        }

        if (this.receivedCount.get(header.id) === header.total) {
            const fullBuffer = this.concatenateChunks(fileChunks);
            this.chunks.delete(header.id);
            this.receivedCount.delete(header.id);
            return {
                name: header.name,
                type: header.type,
                buffer: fullBuffer
            };
        }

        return null;
    }

    private concatenateChunks(chunks: ArrayBuffer[]): ArrayBuffer {
        const totalLength = chunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
        const result = new Uint8Array(totalLength);
        let offset = 0;
        for (const chunk of chunks) {
            result.set(new Uint8Array(chunk), offset);
            offset += chunk.byteLength;
        }
        return result.buffer;
    }
}
