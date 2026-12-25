// Rechnet in einem eigenen Thread, damit die Anwendung waehrenddessen antwortet.
import { parentPort, workerData } from "node:worker_threads";
import highsLoader from "highs";

const highs = await highsLoader();
const { Status, Columns } = highs.solve(workerData.model, { time_limit: workerData.seconds, mip_rel_gap: 0.005 });
parentPort.postMessage({ status: Status, values: Object.fromEntries(Object.entries(Columns).map(([name, c]) => [name, c.Primal ?? 0])) });
