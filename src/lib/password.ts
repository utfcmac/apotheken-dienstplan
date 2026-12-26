/** Passwoerter verschluesseln und pruefen, ohne das Hauptprogramm aufzuhalten. */
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { ApiError } from "./errors";

type Job = { resolve: (result: never) => void; reject: (error: Error) => void };
type Checker = { worker: Worker; jobs: Map<number, Job> };

/** Jede Pruefung dauert etwa eine Drittelsekunde; laenger als ein paar Sekunden soll niemand warten. */
const MAX_WAITING = 20;
const store = globalThis as { __passwortThread?: Checker };
let next = 0;

function checker(): Checker {
  if (store.__passwortThread) return store.__passwortThread;
  const worker = new Worker(join(/* turbopackIgnore: true */ process.cwd(), "workers", "passwort.mjs")), current: Checker = { worker, jobs: new Map() };
  worker.on("message", ({ id, result }) => {
    current.jobs.get(id)?.resolve(result as never);
    current.jobs.delete(id);
    if (!current.jobs.size) worker.unref();
  });
  // Nach einem Absturz startet die naechste Anfrage einen neuen Thread.
  const ended = (error: Error) => {
    if (store.__passwortThread === current) store.__passwortThread = undefined;
    for (const job of current.jobs.values()) job.reject(error);
    current.jobs.clear();
  };
  worker.on("error", ended);
  worker.on("exit", () => ended(new Error("Passwortpruefung wurde unerwartet beendet")));
  worker.unref();
  return store.__passwortThread = current;
}

export const OVERLOADED = "Der Server ist gerade ausgelastet. Bitte in einer Minute erneut versuchen.";

function run<T>(data: { password: string; hash?: string }): Promise<T> {
  const { worker, jobs } = checker();
  if (jobs.size >= MAX_WAITING) return Promise.reject(new ApiError(OVERLOADED, 503));
  return new Promise<T>((resolve, reject) => {
    const id = next++;
    jobs.set(id, { resolve: resolve as Job["resolve"], reject });
    worker.ref();
    worker.postMessage({ id, ...data });
  });
}

export const hashPassword = (password: string) => run<string>({ password });
export const passwordMatches = (password: string, hash: string) => run<boolean>({ password, hash });
