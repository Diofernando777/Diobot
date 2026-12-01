const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const puppeteer = require('puppeteer');

function getBrowserPath() {
    if (process.platform === 'win32') {
        const winPaths = [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
        ];
        return winPaths.find(p => fs.existsSync(p));
    }

    const headlessDir = path.join(__dirname, '..', '.cache', 'puppeteer', 'chrome-headless-shell');
    if (fs.existsSync(headlessDir)) {
        const versions = fs.readdirSync(headlessDir);
        for (const v of versions) {
            const bin = path.join(headlessDir, v, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
            if (fs.existsSync(bin)) return bin;
        }
    }

    const chromeDir = path.join(__dirname, '..', '.cache', 'puppeteer', 'chrome');
    if (fs.existsSync(chromeDir)) {
        const versions = fs.readdirSync(chromeDir);
        for (const v of versions) {
            const chromeBin = path.join(chromeDir, v, 'chrome-linux64', 'chrome');
            if (fs.existsSync(chromeBin)) return chromeBin;
        }
    }

    return process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
}

async function ejecutarNota(sock, msg, content, from) {
    let browser;
    const browserPath = getBrowserPath();
    try {
        console.log("DEBUG CHROME PATH:", browserPath);

        browser = await puppeteer.launch({
            executablePath: browserPath,
            headless: process.platform === 'win32' ? true : 'shell',
            dumpio: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-gpu',
                '--disable-software-rasterizer',
                '--disable-extensions',
                '--disable-background-networking',
                '--disable-default-apps',
                '--disable-sync',
                '--metrics-recording-only',
                '--mute-audio',
                '--no-first-run',
                '--renderer-process-limit=1',
                '--js-flags=--max-old-space-size=128'
            ]
        });
        const page = await browser.newPage();
        
        const htmlPath = path.join(__dirname, '../assets/paginas/notas/nota.html');
        const textoParam = encodeURIComponent(content.slice(5).trim());
        const fileUrl = pathToFileURL(htmlPath).href;
        const url = `${fileUrl}?texto=${textoParam}`;

        await page.goto(url, { waitUntil: 'networkidle0' });
        await page.setViewport({ width: 400, height: 400 });
        
        const screenshot = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 400 } });
        await browser.close();

        const imageBuffer = Buffer.from(screenshot);
        await sock.sendMessage(from, { image: imageBuffer }, { quoted: msg });
    } catch (e) {
        if (browser) await browser.close();
        console.error("❌ ERROR NOTA:", e);

        if (process.platform === 'linux' && browserPath) {
            try {
                const versionOut = execFileSync(browserPath, ['--version', '--no-sandbox'], { encoding: 'utf8' });
                console.log("DEBUG --version:", versionOut);
            } catch (errBin) {
                console.error("DEBUG ERROR DIRECTO BINARIO:", {
                    status: errBin.status,
                    signal: errBin.signal,
                    stderr: errBin.stderr?.toString(),
                    stdout: errBin.stdout?.toString()
                });
            }
        }

        await sock.sendMessage(from, { text: "Fallo épicamente la nota" });
    }
}

module.exports = { ejecutarNota };