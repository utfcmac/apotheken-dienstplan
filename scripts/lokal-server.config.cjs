/* global module, __dirname */
/** PM2-Eintrag fuer den lokalen Betrieb, siehe ANLEITUNG.md, Abschnitt "Auf dem eigenen Mac". */
module.exports = {
    apps: [
        {
            name: "apotheken-dienstplan",
            script: "scripts/lokal-server.sh",
            interpreter: "none",
            cwd: `${__dirname}/..`,
            max_restarts: 5,
            min_uptime: "20s",
            restart_delay: 5000,
        },
    ],
};
