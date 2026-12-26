// Prueft und verschluesselt Passwoerter in einem eigenen Thread. Das dauert mit
// Absicht; im Hauptprogramm wuerde solange niemand sonst eine Antwort bekommen.
import { parentPort } from "node:worker_threads";
import bcrypt from "bcryptjs";

parentPort.on("message", ({ id, password, hash }) => {
  parentPort.postMessage({ id, result: hash ? bcrypt.compareSync(password, hash) : bcrypt.hashSync(password, 12) });
});
