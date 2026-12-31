/** Connects the API with the WhatsApp worker of the same process, without asking the database all the time. */
export const worker: { wake: (() => void) | null } = { wake: null };
/** False on a host without an always-running server, such as Vercel. */
export const workerRunning = () => worker.wake !== null;
export const wakeWorker = () => worker.wake?.();
