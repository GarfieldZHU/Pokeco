// Experimental PMTiles source. Coalesce adjacent requests made in the same turn.
// Cancel shared I/O only when all consumers have left.
export class TerrainRangeSource {
    readonly url: string;
    pending: {signal?: AbortSignal; start: number; end: number; etag?: string; resolve: (r: {data: ArrayBuffer; etag: string}) => void; reject: (e: unknown) => void}[] = [];

    constructor(url: string) { this.url = url; }
    getKey() { return this.url; }

    async read(start: number, end: number, etag?: string, signal?: AbortSignal) {
        const response = await fetch(this.url, {signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(2000)]) : AbortSignal.timeout(2000), headers: {Range: 'bytes=' + start + '-' + (end - 1)}});
        const tag = response.headers.get('etag');
        const range = response.headers.get('content-range');
        const total = Number(range?.split('/')[1]);
        if (response.status !== 206 || !tag || (etag && tag !== etag) ||
            !Number.isSafeInteger(total) || total < end || range !== 'bytes ' + start + '-' + (end - 1) + '/' + total) {
            await response.body?.cancel();
            throw Error('Invalid terrain range or archive changed');
        }
        const data = await response.arrayBuffer();
        if (data.byteLength !== end - start) throw Error('Truncated terrain range');
        return {data, etag: tag};
    }

    getBytes(start: number, length: number, signal?: AbortSignal, etag?: string) {
        const end = start + length;
        if (signal?.aborted) return Promise.reject(signal.reason);
        return new Promise<{data: ArrayBuffer; etag: string}>((resolve, reject) => {
            this.pending.push({signal, start, end, etag, resolve, reject});
            if (this.pending.length === 1) queueMicrotask(() => this.flush());
        });
    }

    flush() {
        const batch = this.pending.sort((a,b) => a.start - b.start);
        this.pending = [];
        for (let i = 0; i < batch.length;) {
            const first = batch[i];
            const {start, etag} = first;
            let end = first.end;
            let j = i + 1;
            while (j < batch.length && batch[j].etag === etag && batch[j].start <= end && batch[j].end - start <= 512 * 1024) {
                end = Math.max(end, batch[j++].end);
            }
            const group = batch.slice(i,j);
            const controller = new AbortController();
            const detach = group.map(part => {
                const abort = () => {
                    part.reject(part.signal?.reason);
                    if (group.every(p => p.signal?.aborted)) controller.abort();
                };
                if (part.signal?.aborted) abort();
                else part.signal?.addEventListener('abort', abort);
                return () => part.signal?.removeEventListener('abort', abort);
            });
            this.read(start,end,etag,controller.signal).then(r => {
                for (const part of group) part.resolve({etag: r.etag, data: r.data.slice(part.start-start,part.end-start)});
            }).catch(error => { for (const part of group) part.reject(error); }).finally(() => detach.forEach(remove => remove()));
            i = j;
        }
    }
}
